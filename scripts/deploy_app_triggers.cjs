require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const oracledb = require('oracledb');

const file = path.resolve(__dirname, '../database/sql/18_APP_TRIGGERS/01_app_triggers.sql');
const names = [
  'APP_TRG_CUSTOMERS_UPDATED_AT','APP_TRG_PRODUCTS_UPDATED_AT','APP_TRG_SALE_DETAIL_VALIDATE',
  'APP_TRG_STOCK_MOVEMENT_VALIDATE','APP_TRG_DISCOUNT_APPLICATION_VALIDATE'
];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const out = { mode: process.argv.includes('--apply') ? 'ADD_TRIGGERS_AND_ROLLBACK_TEST' : 'READ_ONLY_PREFLIGHT', target: 'SMARTDISCOUNT/XEPDB1', triggerNames: names };

function triggerStatements() {
  return fs.readFileSync(file, 'utf8').split(/\r?\n\/\r?\n/).map(part => part.trim())
    .map(part => part.slice(part.search(/CREATE\s+OR\s+REPLACE\s+TRIGGER\b/i)).trim())
    .filter(part => /^CREATE\s+OR\s+REPLACE\s+TRIGGER\b/i.test(part));
}

async function count(connection, sql, binds = {}) {
  return Number((await connection.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].N);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const connection = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
  try {
    const context = (await connection.execute("SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0];
    out.schema = context.CURRENT_SCHEMA; out.service = context.SERVICE_NAME;
    assert(context.CURRENT_SCHEMA === 'SMARTDISCOUNT' && String(context.SERVICE_NAME).toLowerCase() === 'xepdb1', 'Refusing operation outside SMARTDISCOUNT/XEPDB1.');
    const tableCount = await count(connection, "SELECT COUNT(*) N FROM USER_TABLES WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!'");
    const fkCount = await count(connection, "SELECT COUNT(*) N FROM USER_CONSTRAINTS WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!' AND CONSTRAINT_TYPE='R' AND STATUS='ENABLED' AND VALIDATED='VALIDATED'");
    assert(tableCount === 18 && fkCount === 31, `Expected 18 APP tables and 31 validated foreign keys; found ${tableCount} tables, ${fkCount} keys.`);
    const columnCount = await count(connection, `SELECT COUNT(*) N FROM USER_TAB_COLUMNS WHERE (TABLE_NAME='APP_CUSTOMERS' AND COLUMN_NAME IN ('UPDATED_AT')) OR (TABLE_NAME='APP_PRODUCTS' AND COLUMN_NAME IN ('UPDATED_AT')) OR (TABLE_NAME='APP_SALE_DETAILS' AND COLUMN_NAME IN ('QUANTITY','UNIT_PRICE','LINE_SUBTOTAL')) OR (TABLE_NAME='APP_STOCK_MOVEMENTS' AND COLUMN_NAME IN ('MOVEMENT_TYPE','QUANTITY_DELTA')) OR (TABLE_NAME='APP_DISCOUNT_APPLICATIONS' AND COLUMN_NAME IN ('SALE_ID','CUSTOMER_ID','MEMBERSHIP_ID','RULE_SET_ID','DISCOUNT_PERCENT','DISCOUNT_AMOUNT'))`);
    assert(columnCount === 13, `Required trigger columns are missing; expected 13, found ${columnCount}.`);
    const existingObjects = (await connection.execute(`SELECT OBJECT_NAME,OBJECT_TYPE,STATUS FROM USER_OBJECTS WHERE OBJECT_NAME IN (${names.map((_,i)=>`:n${i}`).join(',')}) ORDER BY OBJECT_NAME`, Object.fromEntries(names.map((name,index)=>[`n${index}`,name])), { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows;
    const conflicts = existingObjects.length;
    const alreadyInstalled = conflicts === names.length && existingObjects.every(row => row.OBJECT_TYPE === 'TRIGGER' && row.STATUS === 'VALID');
    // Existing names are intentionally not replaced; allow a retry only when the complete set is valid.
    assert(conflicts === 0 || alreadyInstalled, `Trigger name conflict or partial deployment: ${JSON.stringify(existingObjects)}`);

    const invalidDetails = await count(connection, `SELECT COUNT(*) N FROM APP_SALE_DETAILS WHERE QUANTITY<=0 OR UNIT_PRICE<0 OR LINE_SUBTOTAL<>ROUND(QUANTITY*UNIT_PRICE,2)`);
    const invalidMovements = await count(connection, `SELECT COUNT(*) N FROM APP_STOCK_MOVEMENTS WHERE (MOVEMENT_TYPE IN ('RECEIPT','RETURN','TRANSFER_IN','OPENING_BALANCE') AND QUANTITY_DELTA<=0) OR (MOVEMENT_TYPE IN ('SALE','TRANSFER_OUT') AND QUANTITY_DELTA>=0)`);
    const invalidDiscounts = await count(connection, `SELECT COUNT(*) N FROM APP_DISCOUNT_APPLICATIONS D JOIN APP_SALES S ON S.SALE_ID=D.SALE_ID JOIN APP_MEMBERSHIPS M ON M.MEMBERSHIP_ID=D.MEMBERSHIP_ID WHERE S.CUSTOMER_ID IS NULL OR S.CUSTOMER_ID<>D.CUSTOMER_ID OR M.CUSTOMER_ID<>D.CUSTOMER_ID OR S.MEMBERSHIP_ID IS NULL OR S.MEMBERSHIP_ID<>D.MEMBERSHIP_ID OR S.RULE_SET_ID IS NULL OR S.RULE_SET_ID<>D.RULE_SET_ID OR S.DISCOUNT_PERCENT<>D.DISCOUNT_PERCENT OR S.DISCOUNT_AMOUNT<>D.DISCOUNT_AMOUNT`);
    out.preexistingDataValidation = { invalidSaleDetails: invalidDetails, invalidStockMovements: invalidMovements, invalidDiscountApplications: invalidDiscounts };
    assert(invalidDetails === 0 && invalidMovements === 0 && invalidDiscounts === 0, 'Existing APP rows violate a proposed trigger invariant; no DDL was executed.');
    out.preflight = { appTables: tableCount, enabledValidatedForeignKeys: fkCount, requiredColumns: columnCount, triggerNameConflicts: conflicts, completeValidTriggerSetAlreadyInstalled: alreadyInstalled };
    if (!apply) { console.log(JSON.stringify(out, null, 2)); return; }

    const beforeCounts = {};
    for (const table of ['APP_CUSTOMERS','APP_PRODUCTS','APP_SALE_DETAILS','APP_STOCK_MOVEMENTS','APP_DISCOUNT_APPLICATIONS']) beforeCounts[table] = await count(connection, `SELECT COUNT(*) N FROM ${table}`);
    const statements = triggerStatements();
    assert(statements.length === names.length, `Expected ${names.length} trigger definitions, found ${statements.length}.`);
    out.created = alreadyInstalled ? existingObjects.map(row => ({ name: row.OBJECT_NAME, status: row.STATUS, action: 'verified existing; not replaced' })) : [];
    if (!alreadyInstalled) for (const sql of statements) {
      const triggerName = sql.match(/^CREATE\s+OR\s+REPLACE\s+TRIGGER\s+([A-Z0-9_$#]+)/i)?.[1]?.toUpperCase();
      assert(names.includes(triggerName), 'Unexpected trigger definition in deployment script.');
      await connection.execute(sql);
      const errors = (await connection.execute('SELECT LINE,POSITION,TEXT FROM USER_ERRORS WHERE NAME=:name AND TYPE=\'TRIGGER\' ORDER BY SEQUENCE', { name: triggerName }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows;
      assert(errors.length === 0, `${triggerName} compilation errors: ${JSON.stringify(errors)}`);
      const status = (await connection.execute("SELECT STATUS FROM USER_OBJECTS WHERE OBJECT_NAME=:name AND OBJECT_TYPE='TRIGGER'", { name: triggerName }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0]?.STATUS;
      assert(status === 'VALID', `${triggerName} status is ${status || 'missing'}.`);
      out.created.push({ name: triggerName, status });
    }
    out.rollbackTests = [];
    const expectError = async (label, sql, binds, expected) => {
      try { await connection.execute(sql, binds); throw new Error(`${label} unexpectedly accepted invalid test values.`); }
      catch (error) { if (error.message.includes('unexpectedly accepted')) throw error; assert(String(error.message).includes(expected), `${label} expected ${expected}; received ${error.message}`); out.rollbackTests.push({ name: label, result: 'rejected as expected', oracleCode: expected }); }
    };

    const customer = (await connection.execute('SELECT CUSTOMER_ID FROM APP_CUSTOMERS FETCH FIRST 1 ROWS ONLY', {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0];
    const product = (await connection.execute('SELECT CATALOG_PRODUCT_ID,SHOP_ID,STOCK_QUANTITY FROM APP_PRODUCTS FETCH FIRST 1 ROWS ONLY', {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0];
    const detail = (await connection.execute(`SELECT D.SALE_ID,D.CATALOG_PRODUCT_ID,D.PRODUCT_NAME_SNAPSHOT,D.UNIT_PRICE FROM APP_SALE_DETAILS D FETCH FIRST 1 ROWS ONLY`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0];
    const discount = (await connection.execute(`SELECT SALE_ID,CUSTOMER_ID,MEMBERSHIP_ID,COMPLETED_MONTHS,TIER,DISCOUNT_PERCENT,DISCOUNT_AMOUNT,RULE_SET_ID,DEMO_SEED FROM APP_DISCOUNT_APPLICATIONS FETCH FIRST 1 ROWS ONLY`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0];
    assert(customer && product && detail && discount, 'Rollback behavior tests require at least one customer, product, sale detail and discount application.');

    await connection.execute('UPDATE APP_CUSTOMERS SET UPDATED_AT=NULL WHERE CUSTOMER_ID=:id', { id: customer.CUSTOMER_ID });
    const customerTime = (await connection.execute('SELECT UPDATED_AT FROM APP_CUSTOMERS WHERE CUSTOMER_ID=:id', { id: customer.CUSTOMER_ID }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].UPDATED_AT;
    assert(customerTime, 'Customer update timestamp trigger did not set UPDATED_AT.'); out.rollbackTests.push({ name: 'customer updated timestamp', result: 'passed' });
    await connection.execute('UPDATE APP_PRODUCTS SET UPDATED_AT=NULL WHERE CATALOG_PRODUCT_ID=:id', { id: product.CATALOG_PRODUCT_ID });
    const productTime = (await connection.execute('SELECT UPDATED_AT FROM APP_PRODUCTS WHERE CATALOG_PRODUCT_ID=:id', { id: product.CATALOG_PRODUCT_ID }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].UPDATED_AT;
    assert(productTime, 'Product update timestamp trigger did not set UPDATED_AT.'); out.rollbackTests.push({ name: 'product updated timestamp', result: 'passed' });

    const subtotal = Number(detail.UNIT_PRICE), lineBinds = { saleId: detail.SALE_ID, productId: detail.CATALOG_PRODUCT_ID, name: detail.PRODUCT_NAME_SNAPSHOT, unit: detail.UNIT_PRICE, subtotal };
    await connection.execute(`INSERT INTO APP_SALE_DETAILS(SALE_DETAIL_ID,SALE_ID,CATALOG_PRODUCT_ID,PRODUCT_NAME_SNAPSHOT,QUANTITY,UNIT_PRICE,LINE_SUBTOTAL,DISCOUNT_PERCENT,DISCOUNT_AMOUNT,LINE_TOTAL) VALUES(APP_SEQ_SALE_DETAIL.NEXTVAL,:saleId,:productId,:name,1,:unit,:subtotal,0,0,:subtotal)`, lineBinds);
    out.rollbackTests.push({ name: 'sale detail arithmetic accepted', result: 'passed' });
    const invalidLineBinds = { ...lineBinds, bad: subtotal + 1 }; delete invalidLineBinds.subtotal;
    await expectError('sale detail arithmetic rejected', `INSERT INTO APP_SALE_DETAILS(SALE_DETAIL_ID,SALE_ID,CATALOG_PRODUCT_ID,PRODUCT_NAME_SNAPSHOT,QUANTITY,UNIT_PRICE,LINE_SUBTOTAL,DISCOUNT_PERCENT,DISCOUNT_AMOUNT,LINE_TOTAL) VALUES(APP_SEQ_SALE_DETAIL.NEXTVAL,:saleId,:productId,:name,1,:unit,:bad,0,0,:bad)`, invalidLineBinds, 'ORA-20061');

    const before = Number(product.STOCK_QUANTITY), delta = 1;
    await connection.execute(`INSERT INTO APP_STOCK_MOVEMENTS(MOVEMENT_ID,CATALOG_PRODUCT_ID,SHOP_ID,MOVEMENT_TYPE,QUANTITY_DELTA,QUANTITY_BEFORE,QUANTITY_AFTER) VALUES(APP_SEQ_STOCK_MOVEMENT.NEXTVAL,:product,:shop,'ADJUSTMENT',:delta,:beforeQty,:afterQty)`, { product: product.CATALOG_PRODUCT_ID, shop: product.SHOP_ID, delta, beforeQty: before, afterQty: before + delta });
    out.rollbackTests.push({ name: 'stock movement valid adjustment accepted', result: 'passed' });
    await expectError('stock movement direction rejected', `INSERT INTO APP_STOCK_MOVEMENTS(MOVEMENT_ID,CATALOG_PRODUCT_ID,SHOP_ID,MOVEMENT_TYPE,QUANTITY_DELTA,QUANTITY_BEFORE,QUANTITY_AFTER) VALUES(APP_SEQ_STOCK_MOVEMENT.NEXTVAL,:product,:shop,'SALE',:delta,:beforeQty,:afterQty)`, { product: product.CATALOG_PRODUCT_ID, shop: product.SHOP_ID, delta, beforeQty: before, afterQty: before + delta }, 'ORA-20064');

    await connection.execute(`INSERT INTO APP_DISCOUNT_APPLICATIONS(APPLICATION_ID,SALE_ID,CUSTOMER_ID,MEMBERSHIP_ID,COMPLETED_MONTHS,TIER,DISCOUNT_PERCENT,DISCOUNT_AMOUNT,RULE_SET_ID,APPLIED_AT,DEMO_SEED) VALUES(APP_SEQ_DISCOUNT_APP.NEXTVAL,:sale,:customer,:membership,:months,:tier,:percent,:amount,:ruleset,SYSTIMESTAMP,:seed)`, { sale: discount.SALE_ID, customer: discount.CUSTOMER_ID, membership: discount.MEMBERSHIP_ID, months: discount.COMPLETED_MONTHS, tier: discount.TIER, percent: discount.DISCOUNT_PERCENT, amount: discount.DISCOUNT_AMOUNT, ruleset: discount.RULE_SET_ID, seed: discount.DEMO_SEED });
    out.rollbackTests.push({ name: 'discount application consistent linkage accepted', result: 'passed' });
    await expectError('discount application mismatch rejected', `INSERT INTO APP_DISCOUNT_APPLICATIONS(APPLICATION_ID,SALE_ID,CUSTOMER_ID,MEMBERSHIP_ID,COMPLETED_MONTHS,TIER,DISCOUNT_PERCENT,DISCOUNT_AMOUNT,RULE_SET_ID,APPLIED_AT,DEMO_SEED) VALUES(APP_SEQ_DISCOUNT_APP.NEXTVAL,:sale,:customer,:membership,:months,:tier,:percent,:amount,:ruleset,SYSTIMESTAMP,:seed)`, { sale: discount.SALE_ID, customer: discount.CUSTOMER_ID, membership: discount.MEMBERSHIP_ID, months: discount.COMPLETED_MONTHS, tier: discount.TIER, percent: discount.DISCOUNT_PERCENT, amount: Number(discount.DISCOUNT_AMOUNT) + 1, ruleset: discount.RULE_SET_ID, seed: discount.DEMO_SEED }, 'ORA-20062');

    await connection.rollback(); out.transactionRolledBack = true;
    const afterCounts = {};
    for (const table of Object.keys(beforeCounts)) afterCounts[table] = await count(connection, `SELECT COUNT(*) N FROM ${table}`);
    assert(JSON.stringify(beforeCounts) === JSON.stringify(afterCounts), `APP row counts changed after rollback tests: ${JSON.stringify({ beforeCounts, afterCounts })}`);
    out.rowCountsUnchangedAfterRollback = true; out.testRowCounts = { before: beforeCounts, after: afterCounts };
    out.finalStatuses = (await connection.execute(`SELECT OBJECT_NAME,STATUS FROM USER_OBJECTS WHERE OBJECT_TYPE='TRIGGER' AND OBJECT_NAME IN (${names.map((_,i)=>`:n${i}`).join(',')}) ORDER BY OBJECT_NAME`, Object.fromEntries(names.map((name,index)=>[`n${index}`,name])), { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows;
    assert(out.finalStatuses.length === names.length && out.finalStatuses.every(row => row.STATUS === 'VALID'), 'One or more APP triggers are missing or invalid after trigger tests.');
    console.log(JSON.stringify(out, null, 2));
  } finally { try { await connection.rollback(); } catch { /* connection may not have an active transaction */ } await connection.close(); }
}

main().catch(error => { console.error(`APP trigger deployment/test stopped safely (${error.code || error.name}): ${error.message}`); process.exitCode = 1; });
