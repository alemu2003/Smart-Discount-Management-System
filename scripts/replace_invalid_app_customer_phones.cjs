require('dotenv').config({ quiet: true });
const oracledb = require('oracledb');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const countries = require('../backend/src/countries.json');
const seeds = require('../backend/src/seed-phone-numbers.json');

const byName = new Map(countries.map(country => [country.name.trim().toLowerCase(), country]));
const phoneFor = (value, iso) => {
  try { return parsePhoneNumberFromString(String(value || ''), iso); } catch { return null; }
};
const invalidPhone = row => {
  const value = String(row.PHONE || '').trim();
  if (!value || value.includes('DEMO-PHONE-NOT-ASSIGNED')) return true;
  const country = byName.get(String(row.COUNTRY || '').trim().toLowerCase());
  const parsed = phoneFor(value, country?.code);
  if (parsed?.isPossible() && parsed.country === country?.code && parsed.format('E.164') === value && (seeds[row.COUNTRY] || []).includes(value)) return false;
  return !parsed || !parsed.isValid() || parsed.format('E.164') !== value || Boolean(country?.code && parsed.country && parsed.country !== country.code);
};

async function main() {
  let connection;
  try {
    connection = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
    const out = { outFormat: oracledb.OUT_FORMAT_OBJECT };
    const target = (await connection.execute("SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') SCHEMA_NAME,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL", {}, out)).rows[0];
    if (target.SCHEMA_NAME !== 'SMARTDISCOUNT' || String(target.SERVICE_NAME).toLowerCase() !== 'xepdb1') throw new Error('Unexpected Oracle target.');
    const rows = (await connection.execute('SELECT CUSTOMER_ID,FULL_NAME,COUNTRY,CITY,PHONE,STATUS,DEMO_SEED FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID FOR UPDATE', {}, out)).rows;
    const invalid = rows.filter(invalidPhone);
    const used = new Set(rows.filter(row => !invalidPhone(row) && row.PHONE).map(row => String(row.PHONE)));
    const plan = [];
    for (const row of invalid) {
      if (Number(row.CUSTOMER_ID) === 210) continue; // Explicitly preserve Julien Dupont pending approved replacement.
      const country = byName.get(String(row.COUNTRY || '').trim().toLowerCase());
      if (!country) throw new Error(`Country is unmapped for customer ${row.CUSTOMER_ID}.`);
      const options = seeds[row.COUNTRY] || [];
      const phone = options.find(candidate => {
        const parsed = phoneFor(candidate, country.code);
        return !used.has(candidate) && parsed?.isPossible() && parsed.country === country.code && parsed.format('E.164') === candidate;
      });
      if (!phone) throw new Error(`No unique country-format demo phone is available for customer ${row.CUSTOMER_ID}.`);
      used.add(phone);
      plan.push({ id: Number(row.CUSTOMER_ID), name: row.FULL_NAME, country: row.COUNTRY, oldPhone: row.PHONE ?? null, newPhone: phone });
    }
    if (invalid.length !== 131 || plan.length !== 130 || new Set(plan.map(row => row.newPhone)).size !== plan.length) throw new Error(`Preview guard failed: invalid=${invalid.length}, updates=${plan.length}.`);
    if (!invalid.some(row => Number(row.CUSTOMER_ID) === 210 && row.FULL_NAME === 'Julien Dupont')) throw new Error('Expected protected Julien Dupont row was not found.');
    const membership = (await connection.execute('SELECT MEMBERSHIP_ID,CUSTOMER_ID,STATUS,SHOP_ID FROM APP_MEMBERSHIPS WHERE MEMBERSHIP_ID=210', {}, out)).rows[0];
    if (!membership || Number(membership.CUSTOMER_ID) !== 210 || membership.STATUS !== 'INACTIVE') throw new Error('Membership 210 does not match the expected protected record.');
    const deps = (await connection.execute('SELECT (SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID=210) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_SALES WHERE CUSTOMER_ID=210) SALES,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS WHERE CUSTOMER_ID=210) DISCOUNTS FROM DUAL', {}, out)).rows[0];
    console.log(JSON.stringify({ phase: 'PREVIEW', totalCustomers: rows.length, invalidCount: invalid.length, updateCount: plan.length, skipped: invalid.filter(row => Number(row.CUSTOMER_ID) === 210).map(row => ({ id: row.CUSTOMER_ID, name: row.FULL_NAME, country: row.COUNTRY, phone: row.PHONE, reason: 'Retained pending approved replacement; membership 210 preserved.' })), dependenciesFor210: deps, preview: plan }, null, 2));

    for (const row of plan) {
      const result = await connection.execute('UPDATE APP_CUSTOMERS SET PHONE=:newPhone WHERE CUSTOMER_ID=:id AND PHONE=:oldPhone', { id: row.id, oldPhone: row.oldPhone, newPhone: row.newPhone });
      if (result.rowsAffected !== 1) throw new Error(`Phone update guard failed for customer ${row.id}.`);
    }
    const after = (await connection.execute('SELECT CUSTOMER_ID,PHONE FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID', {}, out)).rows;
    const byId = new Map(after.map(row => [Number(row.CUSTOMER_ID), row.PHONE]));
    for (const row of plan) if (byId.get(row.id) !== row.newPhone) throw new Error(`Phone verification failed for customer ${row.id}.`);
    if (after.filter(row => String(row.PHONE || '').includes('DEMO-PHONE-NOT-ASSIGNED')).length !== 1 || String(byId.get(210)) !== String(invalid.find(row => Number(row.CUSTOMER_ID) === 210).PHONE)) throw new Error('Placeholder preservation verification failed.');
    const membershipAfter = (await connection.execute('SELECT MEMBERSHIP_ID,CUSTOMER_ID,STATUS,SHOP_ID FROM APP_MEMBERSHIPS WHERE MEMBERSHIP_ID=210', {}, out)).rows[0];
    if (JSON.stringify(membershipAfter) !== JSON.stringify(membership)) throw new Error('Membership 210 changed during phone update.');
    await connection.commit();
    console.log(JSON.stringify({ phase: 'COMMITTED', updated: plan.length, remainingPlaceholderCount: 1, protectedCustomerId: 210, membership210Preserved: true }, null, 2));
  } catch (error) {
    if (connection) await connection.rollback();
    console.error(error.stack || error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.close();
  }
}

main();
