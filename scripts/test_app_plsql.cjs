require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const crypto = require('node:crypto');
const oracledb = require('oracledb');
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const opts = { outFormat: oracledb.OUT_FORMAT_OBJECT };

async function main() {
  const c = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
  let rolledBack = false;
  const tag = crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
  try {
    const context = (await c.execute("SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL", {}, opts)).rows[0];
    assert(context.CURRENT_SCHEMA === 'SMARTDISCOUNT' && String(context.SERVICE_NAME).toLowerCase() === 'xepdb1', 'Test refused outside SMARTDISCOUNT/XEPDB1.');
    const actors = (await c.execute("SELECT R.ROLE_CODE,U.USER_ID,U.SHOP_ID FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID WHERE U.STATUS='ACTIVE' AND R.ROLE_CODE IN ('CENTRAL_ADMIN','SHOP_MANAGER') ORDER BY CASE R.ROLE_CODE WHEN 'CENTRAL_ADMIN' THEN 1 ELSE 2 END", {}, opts)).rows;
    const admin = actors.find(x => x.ROLE_CODE === 'CENTRAL_ADMIN');
    const manager = actors.find(x => x.ROLE_CODE === 'SHOP_MANAGER' && x.SHOP_ID != null);
    assert(admin && manager, 'Active Central Admin and Shop Manager fixtures are required.');
    const shop = Number(manager.SHOP_ID);
    const categories = (await c.execute("SELECT CATEGORY_ID FROM APP_CATEGORIES WHERE STATUS='ACTIVE' ORDER BY CATEGORY_ID FETCH FIRST 1 ROW ONLY", {}, opts)).rows[0];
    const customer = (await c.execute("SELECT CUSTOMER_ID FROM APP_CUSTOMERS WHERE STATUS='ACTIVE' ORDER BY CUSTOMER_ID FETCH FIRST 1 ROW ONLY", {}, opts)).rows[0];
    assert(categories && customer, 'Active APP category/customer fixture is unavailable.');

    const tiers = [[0,0],[5,0],[6,1],[11,1],[12,2],[23,2],[24,3],[35,3],[36,4],[600,4]];
    for (const [months, expected] of tiers) {
      const row = (await c.execute('SELECT APP_FN_MEMBERSHIP_DISCOUNT(:months) RATE FROM DUAL', { months }, opts)).rows[0];
      assert(Number(row.RATE) === expected, `Membership tier failed at ${months} months.`);
    }
    const monthEnds = (await c.execute("SELECT APP_FN_COMPLETED_MONTHS(DATE '2026-01-30',DATE '2026-02-27') BEFORE_CLAMP,APP_FN_COMPLETED_MONTHS(DATE '2026-01-30',DATE '2026-02-28') AT_CLAMP FROM DUAL", {}, opts)).rows[0];
    assert(Number(monthEnds.BEFORE_CLAMP) === 0 && Number(monthEnds.AT_CLAMP) === 1, 'Calendar-month end clamping failed.');
    const money = (await c.execute('SELECT APP_FN_DISCOUNT_AMOUNT(100,2) DISCOUNT,APP_FN_FINAL_SALE_TOTAL(100,2) TOTAL FROM DUAL', {}, opts)).rows[0];
    assert(Number(money.DISCOUNT) === 2 && Number(money.TOTAL) === 98, 'Financial helper test failed.');
    const invalidMoney = await c.execute('SELECT APP_FN_FINAL_SALE_TOTAL(10,11) FROM DUAL').then(() => false).catch(e => e.code === 'ORA-20303');
    assert(invalidMoney, 'Invalid sale discount was not rejected.');

    const policyRates = [];
    for (const months of [0,6,12,24,36]) {
      const result = await c.execute(`BEGIN APP_PKG_RULES.GET_MEMBERSHIP_RULE(:shop,TRUNC(SYSDATE),:months,:rate,:rule,:setId); END;`, {
        shop, months, rate: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        rule: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, setId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
      });
      policyRates.push(Number(result.outBinds.rate));
    }
    assert(JSON.stringify(policyRates) === JSON.stringify([0,1,2,3,4]), 'Active membership rule lookup failed to resolve all configured tiers.');
    const countsBefore = (await c.execute('SELECT (SELECT COUNT(*) FROM APP_CUSTOMERS) CUSTOMERS,(SELECT COUNT(*) FROM APP_CATEGORIES) CATEGORIES,(SELECT COUNT(*) FROM APP_PRODUCTS) PRODUCTS,(SELECT COUNT(*) FROM APP_SUPPLIERS) SUPPLIERS,(SELECT COUNT(*) FROM APP_MEMBERSHIPS) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_DISCOUNT_RULE_SETS) RULE_SETS,(SELECT COUNT(*) FROM APP_DISCOUNT_RULES) RULES,(SELECT COUNT(*) FROM APP_DISCOUNT_RULE_EXCLUSIONS) EXCLUSIONS,(SELECT COUNT(*) FROM APP_SALES) SALES,(SELECT COUNT(*) FROM APP_SALE_DETAILS) DETAILS,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS) DISCOUNT_APPLICATIONS,(SELECT COUNT(*) FROM APP_PAYMENTS) PAYMENTS,(SELECT COUNT(*) FROM APP_STOCK_MOVEMENTS) MOVEMENTS,(SELECT COUNT(*) FROM APP_AUDIT_LOG) AUDITS,(SELECT COUNT(*) FROM APP_NOTIFICATIONS) NOTIFICATIONS,(SELECT COUNT(*) FROM APP_SYSTEM_SETTINGS) SETTINGS,(SELECT COUNT(*) FROM APP_MIGRATION_RUNS) MIGRATION_RUNS,(SELECT COUNT(*) FROM APP_MIGRATION_ID_MAP) ID_MAPS FROM DUAL', {}, opts)).rows[0];
    const stockBeforeRow = (await c.execute("SELECT CATALOG_PRODUCT_ID,STOCK_QUANTITY FROM APP_PRODUCTS WHERE SHOP_ID=:shop AND STATUS='ACTIVE' AND TRACK_INVENTORY='Y' ORDER BY CATALOG_PRODUCT_ID FETCH FIRST 1 ROW ONLY", { shop }, opts)).rows[0];
    assert(stockBeforeRow, 'No active inventory tracked product exists for stock movement test.');
    const stockBefore = Number(stockBeforeRow.STOCK_QUANTITY);

    const call = async (plsql, binds) => c.execute(`BEGIN ${plsql}; END;`, binds);
    const customerOut = { dir: oracledb.BIND_OUT, type: oracledb.NUMBER };
    let savedCustomer = (await call('APP_PKG_MAINTENANCE.SAVE_CUSTOMER(:actor,:id,:full,:phone,:email,:country,:city,:address,:status,:saved)', {
      actor: admin.USER_ID, id: { val: null, type: oracledb.NUMBER }, full: `PLSQL Test ${tag}`, phone: null, email: `plsql-${tag.toLowerCase()}@example.invalid`, country: null, city: null, address: null, status: 'ACTIVE', saved: customerOut
    })).outBinds.saved;
    const savedCategory = (await call('APP_PKG_MAINTENANCE.SAVE_CATEGORY(:actor,:id,:name,:description,:status,:saved)', {
      actor: admin.USER_ID, id: { val: null, type: oracledb.NUMBER }, name: `PLSQL-${tag}`, description: 'Rollback-only procedure test', status: 'ACTIVE', saved: customerOut
    })).outBinds.saved;
    const savedProduct = (await call('APP_PKG_MAINTENANCE.SAVE_PRODUCT(:actor,:id,:shop,:sku,:barcode,:name,:category,:department,:commodity,:brand,:description,:uom,:price,:cost,:stock,:reorder,:track,:status,:saved)', {
      actor: manager.USER_ID, id: { val: null, type: oracledb.NUMBER }, shop, sku: `PLSQL-${tag}`, barcode: `PLSQL-${tag}`, name: `PLSQL Test ${tag}`, category: savedCategory,
      department: 'Test', commodity: 'Test', brand: 'Test', description: 'Rollback-only procedure test', uom: 'EA', price: 10, cost: 5, stock: 0, reorder: 1, track: 'Y', status: 'ACTIVE', saved: customerOut
    })).outBinds.saved;
    const savedSupplier = (await call('APP_PKG_MAINTENANCE.SAVE_SUPPLIER(:actor,:id,:code,:name,:contact,:email,:phone,:country,:city,:address,:notes,:status,:saved)', {
      actor: admin.USER_ID, id: { val: null, type: oracledb.NUMBER }, code: `PLSQL-${tag}`, name: `PLSQL Test ${tag}`, contact: null, email: null, phone: null, country: null, city: null, address: null, notes: 'Rollback-only procedure test', status: 'ACTIVE', saved: customerOut
    })).outBinds.saved;
    const savedMembership = (await call('APP_PKG_MAINTENANCE.SAVE_MEMBERSHIP(:actor,:id,:customer,:shop,:start,:end,:status,:saved)', {
      actor: manager.USER_ID, id: { val: null, type: oracledb.NUMBER }, customer: savedCustomer, shop, start: new Date('2026-01-01T00:00:00Z'), end: null, status: 'INACTIVE', saved: customerOut
    })).outBinds.saved;

    const ruleSetId = (await call('APP_PKG_MAINTENANCE.CREATE_RULE_SET(:actor,:shop,:fromDate,:toDate,:setId)', {
      actor: manager.USER_ID, shop, fromDate: null, toDate: null, setId: customerOut
    })).outBinds.setId;
    const tierRows = [[0,5,0],[6,11,1],[12,23,2],[24,35,3],[36,null,4]];
    const ruleIds = [];
    for (let i=0;i<tierRows.length;i++) {
      const [min,max,rate] = tierRows[i];
      ruleIds.push((await call('APP_PKG_MAINTENANCE.SAVE_MEMBERSHIP_RULE(:actor,:rule,:setId,:sequence,:min,:max,:rate,:saved)', {
        actor: manager.USER_ID, rule: { val: null, type: oracledb.NUMBER }, setId: ruleSetId, sequence: i+1, min, max, rate, saved: customerOut
      })).outBinds.saved);
    }
    await call('APP_PKG_MAINTENANCE.SET_RULE_EXCLUSION(:actor,:rule,:product,:action,:reason)', { actor: manager.USER_ID, rule: ruleIds[0], product: savedProduct, action: 'ADD', reason: 'Rollback-only rule exclusion test' });
    await call('APP_PKG_MAINTENANCE.SET_RULE_EXCLUSION(:actor,:rule,:product,:action,:reason)', { actor: manager.USER_ID, rule: ruleIds[0], product: savedProduct, action: 'REMOVE', reason: null });
    await call('APP_PKG_MAINTENANCE.SET_RULE_SET_STATUS(:actor,:setId,:status)', { actor: manager.USER_ID, setId: ruleSetId, status: 'ACTIVE' });
    const override = await c.execute('BEGIN APP_PKG_RULES.GET_MEMBERSHIP_RULE(:shop,TRUNC(SYSDATE),12,:rate,:rule,:setId); END;', {
      shop, rate: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, rule: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, setId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
    });
    assert(Number(override.outBinds.rate) === 2 && Number(override.outBinds.setId) === Number(ruleSetId), 'Complete shop-specific policy did not take precedence.');
    await call('APP_PKG_MAINTENANCE.SET_RULE_SET_STATUS(:actor,:setId,:status)', { actor: manager.USER_ID, setId: ruleSetId, status: 'INACTIVE' });
    const globalFallback = await c.execute('BEGIN APP_PKG_RULES.GET_MEMBERSHIP_RULE(:shop,TRUNC(SYSDATE),12,:rate,:rule,:setId); END;', {
      shop, rate: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, rule: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, setId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
    });
    assert(Number(globalFallback.outBinds.rate) === 2 && Number(globalFallback.outBinds.setId) !== Number(ruleSetId), 'Global policy did not replace the inactive shop override as a whole.');

    let movementId;
    const movement = await c.execute(`BEGIN APP_PKG_OPERATIONS.RECORD_STOCK_MOVEMENT(:actor,:shop,:product,'ADJUSTMENT',0.001,NULL,'TEST','${tag}','Rollback-only PLSQL test',:movement,:qty); END;`, {
      actor: manager.USER_ID, shop, product: stockBeforeRow.CATALOG_PRODUCT_ID,
      movement: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, qty: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
    });
    movementId = movement.outBinds.movement;
    assert(Number(movement.outBinds.qty) === stockBefore + 0.001, 'Stock movement package returned an incorrect resulting balance.');
    const notification = await c.execute(`BEGIN APP_PKG_OPERATIONS.CREATE_NOTIFICATION(:actor,:recipient,:shop,'PLSQL_TEST','INFO','Rollback test','This notification is rolled back.','APP_PLSQL_TEST',:key,:id); END;`, {
      actor: admin.USER_ID, recipient: manager.USER_ID, shop, key: tag, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
    });
    const summary = await c.execute('BEGIN APP_PKG_OPERATIONS.GET_SHOP_SUMMARY(:actor,:shop,DATE \'2000-01-01\',DATE \'2100-12-31\',:sales,:revenue,:discounts,:products,:low); END;', {
      actor: manager.USER_ID, shop, sales: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, revenue: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      discounts: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, products: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, low: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
    });
    const trend = await c.execute('BEGIN APP_PKG_OPERATIONS.OPEN_SALES_TREND(:actor,:shop,DATE \'2000-01-01\',DATE \'2100-12-31\',:rows); END;', {
      actor: manager.USER_ID, shop, rows: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR }
    });
    const trendRows = await trend.outBinds.rows.getRows(1000);
    await trend.outBinds.rows.close();
    const deniedScope = await c.execute('BEGIN APP_PKG_OPERATIONS.GET_SHOP_SUMMARY(:actor,:otherShop,DATE \'2000-01-01\',DATE \'2100-12-31\',:sales,:revenue,:discounts,:products,:low); END;', {
      actor: manager.USER_ID, otherShop: Number(shop)+100000,
      sales: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, revenue: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, discounts: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, products: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }, low: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
    }).then(() => false).catch(e => e.code === 'ORA-20321' || e.code === 'ORA-20322');
    assert(deniedScope, 'Shop Manager was not denied an out-of-scope dashboard request.');

    await c.rollback(); rolledBack = true;
    const after = (await c.execute('SELECT (SELECT COUNT(*) FROM APP_CUSTOMERS) CUSTOMERS,(SELECT COUNT(*) FROM APP_CATEGORIES) CATEGORIES,(SELECT COUNT(*) FROM APP_PRODUCTS) PRODUCTS,(SELECT COUNT(*) FROM APP_SUPPLIERS) SUPPLIERS,(SELECT COUNT(*) FROM APP_MEMBERSHIPS) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_DISCOUNT_RULE_SETS) RULE_SETS,(SELECT COUNT(*) FROM APP_DISCOUNT_RULES) RULES,(SELECT COUNT(*) FROM APP_DISCOUNT_RULE_EXCLUSIONS) EXCLUSIONS,(SELECT COUNT(*) FROM APP_SALES) SALES,(SELECT COUNT(*) FROM APP_SALE_DETAILS) DETAILS,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS) DISCOUNT_APPLICATIONS,(SELECT COUNT(*) FROM APP_PAYMENTS) PAYMENTS,(SELECT COUNT(*) FROM APP_STOCK_MOVEMENTS) MOVEMENTS,(SELECT COUNT(*) FROM APP_AUDIT_LOG) AUDITS,(SELECT COUNT(*) FROM APP_NOTIFICATIONS) NOTIFICATIONS,(SELECT COUNT(*) FROM APP_SYSTEM_SETTINGS) SETTINGS,(SELECT COUNT(*) FROM APP_MIGRATION_RUNS) MIGRATION_RUNS,(SELECT COUNT(*) FROM APP_MIGRATION_ID_MAP) ID_MAPS FROM DUAL', {}, opts)).rows[0];
    assert(JSON.stringify(after) === JSON.stringify(countsBefore), 'APP table counts changed after rolling back the PL/SQL procedure tests.');
    assert(Number((await c.execute('SELECT APP_FN_PRODUCT_STOCK(:product,:shop) QTY FROM DUAL', { product: stockBeforeRow.CATALOG_PRODUCT_ID, shop }, opts)).rows[0].QTY) === stockBefore, 'Product stock was not restored by rollback.');
    console.log(JSON.stringify({ context, functions: 'passed membership tiers, month clamping, financial helpers and rule lookup', shopRuleOverride: 'passed complete override precedence and whole-set global fallback', procedures: ['customer','category','product','supplier','membership','rule set','discount rule','rule exclusion','stock movement','notification','dashboard summary','sales trend'], shopScopeDenied: true, rollbackRestoredAllTableCounts: true, rollbackRestoredStock: true, testRecordsCommitted: false }, null, 2));
  } finally {
    if (!rolledBack) await c.rollback().catch(() => {});
    await c.close();
  }
}
main().catch(error => { console.error(`APP PL/SQL rollback test failed safely (${error.code || error.name}): ${error.message}`); process.exitCode = 1; });
