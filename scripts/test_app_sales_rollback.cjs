// Controlled Oracle integration test: writes one sale in a transaction, verifies the
// idempotent retry path, then rolls all rows and stock changes back.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const crypto = require('node:crypto');
const oracledb = require('oracledb');
const options = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function main() {
  const c = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
  let rolledBack = false;
  try {
    const actorId = Number(process.env.SDMS_TEST_ACTOR_ID || 42);
    const context = (await c.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, options)).rows[0];
    assert(context.CURRENT_SCHEMA === 'SMARTDISCOUNT' && String(context.SERVICE_NAME).toLowerCase() === 'xepdb1', 'Test refused outside SMARTDISCOUNT/XEPDB1.');
    const actor = (await c.execute(`SELECT U.USER_ID,U.SHOP_ID,U.FULL_NAME,R.ROLE_CODE FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID JOIN SDMS_SHOPS S ON S.SHOP_ID=U.SHOP_ID WHERE U.USER_ID=:actorId AND R.ROLE_CODE IN ('CASHIER','SHOP_MANAGER') AND U.STATUS='ACTIVE' AND S.STATUS='ACTIVE'`, { actorId }, options)).rows[0];
    assert(actor, 'Approved active cashier or manager/shop fixture is unavailable.');
    const product = (await c.execute(`SELECT CATALOG_PRODUCT_ID,PRODUCT_NAME,UNIT_PRICE,TRACK_INVENTORY,STOCK_QUANTITY FROM APP_PRODUCTS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE' AND UNIT_PRICE>0 AND (TRACK_INVENTORY='N' OR STOCK_QUANTITY>=1) ORDER BY CATALOG_PRODUCT_ID FETCH FIRST 1 ROW ONLY`, { shopId: actor.SHOP_ID }, options)).rows[0];
    assert(product, 'No active, saleable shop product is available for a rollback test.');
    const currency = (await c.execute(`SELECT SETTING_VALUE FROM APP_SYSTEM_SETTINGS WHERE SETTING_KEY='OPERATIONAL_CURRENCY_CODE'`, {}, options)).rows[0]?.SETTING_VALUE;
    assert(currency === 'RWF', 'Approved operational currency setting is not RWF.');

    const clientTransactionId = `rollback-test-${crypto.randomUUID()}`;
    const request = { clientTransactionId, customerId: null, paymentMethod: 'Card', amountReceived: Number(product.UNIT_PRICE), items: [{ productId: Number(product.CATALOG_PRODUCT_ID), quantity: 1 }] };
    const callSale = async () => {
      const result = await c.execute(`BEGIN APP_PKG_SALES.PROCESS_SALE(:requestJson,:actorUserId,:shopId,:resultJson); END;`, {
        requestJson: { val: JSON.stringify(request), type: oracledb.CLOB }, actorUserId: actor.USER_ID, shopId: actor.SHOP_ID,
        resultJson: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 4000 }
      });
      return JSON.parse(result.outBinds.resultJson);
    };
    const first = await callSale();
    const retry = await callSale();
    assert(first.saleId === retry.saleId && first.receiptNumber === retry.receiptNumber, 'Idempotent retry returned a different sale or receipt.');
    const counts = (await c.execute(`SELECT (SELECT COUNT(*) FROM APP_SALES WHERE CLIENT_TRANSACTION_ID=:tx) SALES,(SELECT COUNT(*) FROM APP_SALE_DETAILS WHERE SALE_ID=:saleId) DETAILS,(SELECT COUNT(*) FROM APP_PAYMENTS WHERE SALE_ID=:saleId) PAYMENTS,(SELECT COUNT(*) FROM APP_AUDIT_LOG WHERE RELATED_SALE_ID=:saleId AND ACTION_CODE='SALE') AUDITS,(SELECT COUNT(*) FROM APP_STOCK_MOVEMENTS WHERE REFERENCE_TYPE='APP_SALE' AND REFERENCE_KEY=:tx) MOVEMENTS FROM DUAL`, { tx: clientTransactionId, saleId: first.saleId }, options)).rows[0];
    assert(Number(counts.SALES) === 1 && Number(counts.DETAILS) === 1 && Number(counts.PAYMENTS) === 1 && Number(counts.AUDITS) === 1, 'Sale transaction did not create exactly one sale, detail, payment and audit event.');
    assert(Number(counts.MOVEMENTS) === (product.TRACK_INVENTORY === 'Y' ? 1 : 0), 'Stock movement count does not match inventory tracking.');
    const stock = (await c.execute(`SELECT STOCK_QUANTITY FROM APP_PRODUCTS WHERE CATALOG_PRODUCT_ID=:id`, { id: product.CATALOG_PRODUCT_ID }, options)).rows[0].STOCK_QUANTITY;
    if (product.TRACK_INVENTORY === 'Y') assert(Number(stock) === Number(product.STOCK_QUANTITY) - 1, 'Tracked stock was not reduced by exactly one.');
    await c.rollback(); rolledBack = true;
    const after = (await c.execute(`SELECT (SELECT COUNT(*) FROM APP_SALES WHERE CLIENT_TRANSACTION_ID=:tx) SALES,(SELECT STOCK_QUANTITY FROM APP_PRODUCTS WHERE CATALOG_PRODUCT_ID=:productId) STOCK FROM DUAL`, { tx: clientTransactionId, productId: product.CATALOG_PRODUCT_ID }, options)).rows[0];
    assert(Number(after.SALES) === 0, 'Test sale remained after rollback.');
    assert(Number(after.STOCK) === Number(product.STOCK_QUANTITY), 'Product stock was not restored by rollback.');
    const monthEnds = (await c.execute(`SELECT APP_FN_COMPLETED_MONTHS(DATE '2026-01-30',DATE '2026-02-27') BEFORE_CLAMPED_MONTH,APP_FN_COMPLETED_MONTHS(DATE '2026-01-30',DATE '2026-02-28') AT_CLAMPED_MONTH FROM DUAL`, {}, options)).rows[0];
    assert(Number(monthEnds.BEFORE_CLAMPED_MONTH) === 0 && Number(monthEnds.AT_CLAMPED_MONTH) === 1, 'Oracle calendar-month calculation failed month-end clamping.');
    console.log(JSON.stringify({ context, actorUserId: Number(actor.USER_ID), role: actor.ROLE_CODE, shopId: Number(actor.SHOP_ID), testProductId: Number(product.CATALOG_PRODUCT_ID), idempotentRetry: true, relatedRowsVerified: counts, stockRestoredByRollback: true, monthEndClamping: monthEnds, transactionRolledBack: true, clientTransactionId }, null, 2));
  } finally {
    if (!rolledBack) await c.rollback().catch(() => {});
    await c.close();
  }
}

main().catch(error => {
  console.error(`Rollback-controlled APP sales test failed (${error.code || error.name}): ${error.message}`);
  process.exitCode = 1;
});
