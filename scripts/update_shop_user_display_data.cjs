// Reversible, narrowly scoped display-data update for SMARTDISCOUNT/XEPDB1.
// Run with --preflight before --apply. Rollback requires a backup JSON path.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const oracledb = require('oracledb');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');

const shops = [
  { code: '001', name: 'Manhattan Fresh Market', address: '101 Demo Market Street, New York, NY, United States', phone: '+12125550101', country: 'US' },
  { code: '002', name: 'Westbridge Supermarket', address: '102 Sample Market Road, London, United Kingdom', phone: '+442079460001', country: 'GB' },
  { code: '003', name: 'Marché Bellevue', address: '103 Rue de la Démonstration, Lyon, France', phone: '+33465710001', country: 'FR' },
  { code: '004', name: 'Rhine Valley Supermarket', address: '104 Demo Handelsstraße, Berlin, Germany', phone: '+493023125001', country: 'DE' },
  { code: '005', name: 'Costa Verde Supermarket', address: '105 Calle Mercado de Demostración, Madrid, Spain', phone: null, country: 'ES' }
];
const users = [
  { username: 'admin', fullName: 'Alex Morgan', role: 'CENTRAL_ADMIN', expectedShopCode: null },
  { username: 'manager', fullName: 'Daniel Carter', role: 'SHOP_MANAGER', expectedShopCode: '001' },
  { username: 'cashier', fullName: 'Jean Dupont', role: 'CASHIER', expectedShopCode: '001' }
];
const targetCustomers = [
  { fullName: 'Alice Brown', country: 'Burundi', city: 'Bujumbura', email: 'alice.brown@gmail.com', iso: 'BI' },
  { fullName: 'Alice Johnson', country: 'Ghana', city: 'Accra', email: 'alice.johnson@yahoo.com', iso: 'GH' },
  { fullName: 'Alice Miller', country: 'Zambia', city: 'Lusaka', email: 'alice.miller@yahoo.com', iso: 'ZM' },
  { fullName: 'Alice Smith', country: 'Rwanda', city: 'Musanze', email: 'alice.smith@gmail.com', iso: 'RW' },
  { fullName: 'Alice Davis', country: 'Senegal', city: 'Dakar', email: 'alice.davis@gmail.com', iso: 'SN' }
];
const out = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const normalize = value => value instanceof Date ? value.toISOString() : value == null ? null : String(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function requirePhone(number, country) {
  const parsed = parsePhoneNumberFromString(number, country);
  if (!parsed || !parsed.isValid() || parsed.country !== country || parsed.format('E.164') !== number) throw new Error(`Phone metadata validation failed for country ${country}.`);
  return { e164: number, parsedCountry: parsed.country, valid: parsed.isValid(), sourceReservedRange: true };
}
async function connect() {
  return oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
}
async function verifyTarget(db) {
  const target = (await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') SCHEMA_NAME,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, out)).rows[0];
  if (target.SCHEMA_NAME !== 'SMARTDISCOUNT' || String(target.SERVICE_NAME).toLowerCase() !== 'xepdb1') throw new Error('Refusing any operation outside SMARTDISCOUNT/XEPDB1.');
  return target;
}
async function collect(db) {
  const columns = (await db.execute(`SELECT TABLE_NAME,COLUMN_NAME,DATA_TYPE,DATA_LENGTH,NULLABLE FROM USER_TAB_COLUMNS WHERE TABLE_NAME IN ('SDMS_SHOPS','SDMS_USERS','SDMS_ROLES','APP_CUSTOMERS') ORDER BY TABLE_NAME,COLUMN_ID`, {}, out)).rows;
  const expected = { SDMS_SHOPS: ['SHOP_ID','SHOP_CODE','SHOP_NAME','ADDRESS','PHONE','STATUS','CREATED_AT'], SDMS_USERS: ['USER_ID','USERNAME','FULL_NAME','ROLE_ID','SHOP_ID','STATUS','CREATED_AT','PASSWORD_HASH'], SDMS_ROLES: ['ROLE_ID','ROLE_CODE'], APP_CUSTOMERS: ['CUSTOMER_ID','FULL_NAME','PHONE','COUNTRY','CITY','EMAIL','STATUS'] };
  for (const [table, required] of Object.entries(expected)) {
    const present = new Set(columns.filter(row => row.TABLE_NAME === table).map(row => row.COLUMN_NAME));
    if (required.some(column => !present.has(column))) throw new Error(`Unexpected schema: required columns missing in ${table}.`);
  }
  const [shopRows, userRows, customerRows, counts, refs, fkRows, triggers] = await Promise.all([
    db.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS,CREATED_AT FROM SDMS_SHOPS ORDER BY SHOP_CODE`, {}, out),
    db.execute(`SELECT U.USER_ID,U.USERNAME,U.FULL_NAME,U.ROLE_ID,R.ROLE_CODE,U.SHOP_ID,U.STATUS,U.CREATED_AT FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID WHERE LOWER(U.USERNAME) IN ('admin','manager','cashier') ORDER BY LOWER(U.USERNAME)`, {}, out),
    db.execute(`SELECT CUSTOMER_ID,FULL_NAME,COUNTRY,CITY,EMAIL,PHONE,STATUS FROM APP_CUSTOMERS WHERE LOWER(FULL_NAME) IN ('alice brown','alice johnson','alice miller','alice smith','alice davis') ORDER BY LOWER(FULL_NAME)`, {}, out),
    db.execute(`SELECT (SELECT COUNT(*) FROM SDMS_SHOPS) SHOP_COUNT,(SELECT COUNT(*) FROM SDMS_USERS) USER_COUNT,(SELECT COUNT(*) FROM APP_CUSTOMERS) CUSTOMER_COUNT,(SELECT COUNT(*) FROM APP_SUPPLIERS) SUPPLIER_COUNT,(SELECT COUNT(*) FROM APP_SALES) SALE_COUNT,(SELECT COUNT(*) FROM APP_SALE_DETAILS) DETAIL_COUNT,(SELECT COUNT(*) FROM APP_MEMBERSHIPS) MEMBERSHIP_COUNT,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS) DISCOUNT_COUNT,(SELECT COUNT(*) FROM APP_PAYMENTS) PAYMENT_COUNT,(SELECT COUNT(*) FROM APP_STOCK_MOVEMENTS) MOVEMENT_COUNT FROM DUAL`, {}, out),
    db.execute(`SELECT S.SHOP_CODE,(SELECT COUNT(*) FROM APP_SALES X WHERE X.SHOP_ID=S.SHOP_ID) SALES,(SELECT COUNT(*) FROM APP_PRODUCTS X WHERE X.SHOP_ID=S.SHOP_ID) PRODUCTS,(SELECT COUNT(*) FROM APP_MEMBERSHIPS X WHERE X.SHOP_ID=S.SHOP_ID) MEMBERSHIPS FROM SDMS_SHOPS S ORDER BY S.SHOP_CODE`, {}, out),
    db.execute(`SELECT TABLE_NAME,CONSTRAINT_NAME,STATUS,VALIDATED FROM USER_CONSTRAINTS WHERE TABLE_NAME IN ('SDMS_SHOPS','SDMS_USERS','APP_CUSTOMERS') AND CONSTRAINT_TYPE='R' ORDER BY TABLE_NAME,CONSTRAINT_NAME`, {}, out),
    db.execute(`SELECT TABLE_NAME,TRIGGER_NAME,STATUS,TRIGGERING_EVENT FROM USER_TRIGGERS WHERE TABLE_NAME IN ('SDMS_SHOPS','SDMS_USERS','APP_CUSTOMERS') ORDER BY TABLE_NAME,TRIGGER_NAME`, {}, out)
  ]);
  if (shopRows.rows.length !== 5 || !same(shopRows.rows.map(row => String(row.SHOP_CODE)), shops.map(row => row.code))) throw new Error('Expected exactly shop codes 001–005; no update performed.');
  if (userRows.rows.length !== 3 || !same(userRows.rows.map(row => row.USERNAME.toLowerCase()), users.map(row => row.username).sort())) throw new Error('Expected exactly the three named accounts; no update performed.');
  const shopByCode = new Map(shopRows.rows.map(row => [String(row.SHOP_CODE), row]));
  if (userRows.rows.find(row => row.USERNAME.toLowerCase() === 'admin').SHOP_ID != null) throw new Error('Central Admin unexpectedly has a shop assignment.');
  for (const spec of users.filter(row => row.expectedShopCode)) {
    const user = userRows.rows.find(row => row.USERNAME.toLowerCase() === spec.username);
    if (user.ROLE_CODE !== spec.role || String(user.SHOP_ID) !== String(shopByCode.get(spec.expectedShopCode).SHOP_ID)) throw new Error(`${spec.username} role/shop assignment differs from approved precondition.`);
  }
  if (userRows.rows.find(row => row.USERNAME.toLowerCase() === 'admin').ROLE_CODE !== 'CENTRAL_ADMIN' || userRows.rows.find(row => row.USERNAME.toLowerCase() === 'manager').ROLE_CODE !== 'SHOP_MANAGER' || userRows.rows.find(row => row.USERNAME.toLowerCase() === 'cashier').ROLE_CODE !== 'CASHIER') throw new Error('Role mapping differs from approved precondition.');
  if (customerRows.rows.length !== targetCustomers.length) throw new Error('Expected the five exact Alice records; no customer update performed.');
  for (const spec of targetCustomers) {
    const row = customerRows.rows.find(record => record.FULL_NAME === spec.fullName);
    if (!row || row.COUNTRY !== spec.country || row.CITY !== spec.city || row.EMAIL.toLowerCase() !== spec.email) throw new Error(`Customer identity mismatch for ${spec.fullName}; no customer update performed.`);
  }
  const aliceDavis = customerRows.rows.find(row => row.FULL_NAME === 'Alice Davis');
  const parsedDavis = aliceDavis.PHONE && parsePhoneNumberFromString(aliceDavis.PHONE, 'SN');
  const davisPhoneValid = Boolean(parsedDavis && parsedDavis.isValid() && parsedDavis.country === 'SN' && parsedDavis.format('E.164') === aliceDavis.PHONE);
  const currentUsers = userRows.rows.map(row => ({ id: row.USER_ID, username: row.USERNAME, fullName: row.FULL_NAME, roleId: row.ROLE_ID, role: row.ROLE_CODE, shopId: row.SHOP_ID == null ? null : row.SHOP_ID, status: row.STATUS, createdAt: normalize(row.CREATED_AT) }));
  const currentShops = shopRows.rows.map(row => ({ id: row.SHOP_ID, code: String(row.SHOP_CODE), name: row.SHOP_NAME, address: row.ADDRESS, phone: row.PHONE, status: row.STATUS, createdAt: normalize(row.CREATED_AT) }));
  const customers = customerRows.rows.map(row => ({ id: row.CUSTOMER_ID, fullName: row.FULL_NAME, country: row.COUNTRY, city: row.CITY, email: row.EMAIL, phone: row.PHONE, status: row.STATUS }));
  return { columns, shops: currentShops, users: currentUsers, customers, counts: counts.rows[0], shopReferenceCounts: refs.rows, foreignKeys: fkRows.rows, triggers: triggers.rows, customerAliceDavisPhoneValid: davisPhoneValid };
}
function buildAfter(before) {
  return {
    shops: before.shops.map(row => { const spec = shops.find(shop => shop.code === row.code); return { ...row, name: spec.name, address: spec.address, phone: spec.phone }; }),
    users: before.users.map(row => { const spec = users.find(user => user.username === row.username.toLowerCase()); return { ...row, fullName: spec.fullName }; })
  };
}
function validateShopPhones() {
  return shops.map(shop => shop.phone ? { code: shop.code, cityCountry: shop.address.slice(shop.address.indexOf(',') + 2), ...requirePhone(shop.phone, shop.country) } : { code: shop.code, cityCountry: 'Madrid, Spain', e164: null, parsedCountry: null, valid: null, sourceReservedRange: false, note: 'No official Spain drama/test range was established; PHONE remains NULL.' });
}
async function main() {
  const [mode, backupArg] = process.argv.slice(2);
  if (!['--preflight','--apply','--rollback'].includes(mode)) throw new Error('Usage: node scripts/update_shop_user_display_data.cjs --preflight | --apply | --rollback <backup-json>');
  if (mode === '--rollback' && !backupArg) throw new Error('--rollback requires the exact backup JSON path.');
  const db = await connect(); let committed = false;
  try {
    const target = await verifyTarget(db);
    const before = await collect(db);
    if (before.foreignKeys.some(row => row.STATUS !== 'ENABLED' || row.VALIDATED !== 'VALIDATED')) throw new Error('One or more relevant foreign keys are not enabled and validated.');
    if (!before.customerAliceDavisPhoneValid) throw new Error('Alice Davis phone failed Senegal E.164 validation; preserving it and stopping as requested.');
    const after = buildAfter(before);
    if (mode === '--preflight') {
      console.log(JSON.stringify({ mode: 'READ_ONLY_PREFLIGHT', target, shopChangeCount: 5, userFullNameChangeCount: 3, customerPhoneUpdates: 0, customerPhonesRetainedNull: targetCustomers.filter(x => x.fullName !== 'Alice Davis').map(x => x.fullName), aliceDavisPhonePreservedAndValid: true, proposedShops: after.shops.map(({code,name,address,phone}) => ({code,name,address,phone})), proposedUsers: after.users.map(({username,fullName,role,shopId}) => ({username,fullName,role,shopId})), counts: before.counts, shopReferenceCounts: before.shopReferenceCounts, foreignKeys: before.foreignKeys, triggers: before.triggers, countryAwarePhoneValidation: validateShopPhones(), noPasswordColumnsRead: true }, null, 2));
      return;
    }
    if (mode === '--apply') {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.resolve(__dirname, `../data/sdms-display-update-backup-${stamp}-${crypto.randomUUID().slice(0,8)}.json`);
      const backup = { version: 1, target, createdAt: new Date().toISOString(), before: { shops: before.shops, users: before.users }, after, preservedCounts: before.counts, preservedShopReferenceCounts: before.shopReferenceCounts };
      fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2), { flag: 'wx' });
      try {
        for (const desired of after.shops) {
          const original = before.shops.find(row => row.code === desired.code);
          await db.execute(`UPDATE SDMS_SHOPS SET SHOP_NAME=:name,ADDRESS=:address,PHONE=:phone WHERE SHOP_ID=:id AND SHOP_CODE=:code AND SHOP_NAME=:oldName AND NVL(ADDRESS,CHR(1))=NVL(:oldAddress,CHR(1)) AND NVL(PHONE,CHR(1))=NVL(:oldPhone,CHR(1))`, { name: desired.name, address: desired.address, phone: desired.phone, id: desired.id, code: desired.code, oldName: original.name, oldAddress: original.address, oldPhone: original.phone });
        }
        for (const desired of after.users) {
          const original = before.users.find(row => row.username.toLowerCase() === desired.username.toLowerCase());
          await db.execute(`UPDATE SDMS_USERS SET FULL_NAME=:fullName WHERE USER_ID=:id AND USERNAME=:username AND FULL_NAME=:oldFullName AND ROLE_ID=:roleId AND ((SHOP_ID=:shopId) OR (SHOP_ID IS NULL AND :shopId IS NULL))`, { fullName: desired.fullName, id: desired.id, username: desired.username, oldFullName: original.fullName, roleId: original.roleId, shopId: original.shopId });
        }
        const current = await collect(db);
        if (!same(current.shops, after.shops) || !same(current.users, after.users)) throw new Error('Post-update display rows differ from the prepared values.');
        if (!same(current.counts, before.counts) || !same(current.shopReferenceCounts, before.shopReferenceCounts)) throw new Error('Record counts or shop relationships changed.');
        if (!current.customerAliceDavisPhoneValid || !same(current.customers, before.customers)) throw new Error('Customer rows changed or Senegalese phone validation failed.');
        await db.commit(); committed = true;
        backup.appliedAt = new Date().toISOString(); backup.verified = { shopRows: current.shops.length, userRows: current.users.length, customerRowsUnchanged: true, countsUnchanged: true, shopReferencesUnchanged: true };
        fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2), { flag: 'w' });
        console.log(JSON.stringify({ mode: 'APPLIED_AND_VERIFIED', target, backupPath, shopsUpdated: 5, usersUpdated: 3, customerRowsUpdated: 0, namesAndValues: { shops: after.shops.map(({code,name,address,phone}) => ({code,name,address,phone})), users: after.users.map(({username,fullName}) => ({username,fullName})) }, customersUnchanged: true, countsUnchanged: true, shopReferencesUnchanged: true, preservedCounts: current.counts, countryAwarePhoneValidation: validateShopPhones(), committed: true }, null, 2));
        return;
      } catch (error) {
        await db.rollback();
        throw new Error(`${error.message} Transaction rolled back. Pre-update backup: ${backupPath}`);
      }
    }
    const backupPath = path.resolve(backupArg); const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    if (backup.target?.SCHEMA_NAME !== 'SMARTDISCOUNT' || String(backup.target?.SERVICE_NAME).toLowerCase() !== 'xepdb1' || !backup.before || !backup.after) throw new Error('Backup target or format is not accepted.');
    if (!same(before.shops, backup.after.shops) || !same(before.users, backup.after.users)) throw new Error('Current records do not exactly match backup after-state; rollback refused to avoid overwriting later changes.');
    if (!same(before.counts, backup.preservedCounts) || !same(before.shopReferenceCounts, backup.preservedShopReferenceCounts)) throw new Error('Current counts or shop references differ from backup; rollback refused.');
    for (const original of backup.before.shops) await db.execute(`UPDATE SDMS_SHOPS SET SHOP_NAME=:name,ADDRESS=:address,PHONE=:phone WHERE SHOP_ID=:id AND SHOP_CODE=:code`, { name: original.name, address: original.address, phone: original.phone, id: original.id, code: original.code });
    for (const original of backup.before.users) await db.execute(`UPDATE SDMS_USERS SET FULL_NAME=:fullName WHERE USER_ID=:id AND USERNAME=:username`, { fullName: original.fullName, id: original.id, username: original.username });
    const restored = await collect(db);
    if (!same(restored.shops, backup.before.shops) || !same(restored.users, backup.before.users) || !same(restored.counts, backup.preservedCounts) || !same(restored.shopReferenceCounts, backup.preservedShopReferenceCounts)) throw new Error('Rollback verification failed.');
    await db.commit(); committed = true;
    console.log(JSON.stringify({ mode: 'ROLLED_BACK_AND_VERIFIED', target, backupPath, shopsRestored: restored.shops.length, usersRestored: restored.users.length, countsUnchanged: true, shopReferencesUnchanged: true, committed: true }, null, 2));
  } catch (error) {
    if (!committed) await db.rollback().catch(() => {});
    throw error;
  } finally { await db.close(); }
}
main().catch(error => { console.error(`Display-data operation stopped safely (${error.code || error.name}): ${error.message}`); process.exitCode = 1; });
