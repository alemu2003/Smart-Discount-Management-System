// Reversible APP_PRODUCTS demo-brand standardization. Requires explicit --apply.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const oracledb = require('oracledb');
const { productDisplayName, sampleBrandForCategory, SAMPLE_BRAND_BY_CATEGORY } = require('./lib/sampleMasterData.cjs');

const TARGET = Object.freeze({ SCHEMA_NAME: 'SMARTDISCOUNT', SERVICE_NAME: 'xepdb1' });
const BACKUP_DIR = path.resolve(__dirname, '../data');
const opts = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const deptKey = value => String(value || '').trim().toLowerCase();
const comparable = value => value instanceof Date ? value.getTime() : value;

async function connect() {
  const db = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
  const ctx = (await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') SCHEMA_NAME,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, opts)).rows[0];
  if (ctx.SCHEMA_NAME !== TARGET.SCHEMA_NAME || String(ctx.SERVICE_NAME).toLowerCase() !== TARGET.SERVICE_NAME) {
    await db.close();
    throw new Error('Refusing to access any database except SMARTDISCOUNT/XEPDB1.');
  }
  return { db, ctx };
}

async function load(db) {
  return (await db.execute(`SELECT P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,P.DEPARTMENT,C.NAME CATEGORY_NAME,P.BRAND,P.DEMO_SEED,P.SHOP_ID,P.CATEGORY_ID,P.SKU,P.BARCODE,P.UNIT_PRICE,P.COST_PRICE,P.STOCK_QUANTITY,P.REORDER_LEVEL,P.TRACK_INVENTORY,P.STATUS,P.DESCRIPTION,P.COMMODITY,P.UNIT_OF_MEASURE,P.CREATED_AT,P.UPDATED_AT FROM APP_PRODUCTS P LEFT JOIN APP_CATEGORIES C ON C.CATEGORY_ID=P.CATEGORY_ID ORDER BY P.CATALOG_PRODUCT_ID`, {}, opts)).rows;
}

function plan(rows) {
  if (rows.length !== 240 || rows.some(r => r.DEMO_SEED !== 'Y')) throw new Error('Preflight stopped: expected exactly 240 demo-seeded products and no non-demo records.');
  if (new Set(rows.map(r => String(r.CATALOG_PRODUCT_ID))).size !== rows.length) throw new Error('Duplicate product IDs found.');
  return rows.map(row => {
    const category = deptKey(row.DEPARTMENT || row.CATEGORY_NAME), brand = sampleBrandForCategory(category);
    if (!row.PRODUCT_NAME || !row.COMMODITY || !row.UNIT_OF_MEASURE || row.PRODUCT_NAME !== productDisplayName(row.COMMODITY, row.UNIT_OF_MEASURE)) throw new Error(`Product ${row.CATALOG_PRODUCT_ID} name does not match its inspected commodity and unit.`);
    return { id: Number(row.CATALOG_PRODUCT_ID), oldBrand: row.BRAND, brand, category };
  });
}

async function rollback(db, file) {
  const backupPath = path.resolve(file);
  if (path.dirname(backupPath) !== BACKUP_DIR || !path.basename(backupPath).startsWith('sdms-brand-standardization-backup-')) throw new Error('Rollback file must be a product-brand backup inside data/.');
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  if (backup.target !== 'SMARTDISCOUNT/XEPDB1' || !Array.isArray(backup.products) || backup.products.length !== 240) throw new Error('Invalid backup target or product set.');
  const rows = await load(db), current = new Map(rows.map(r => [Number(r.CATALOG_PRODUCT_ID), r]));
  for (const item of backup.products) if (current.get(item.id)?.BRAND !== item.after) throw new Error(`Rollback stopped because current brand state changed for product ${item.id}.`);
  const countsBefore = await productCounts(db);
  try {
    for (const item of backup.products) {
      const result = await db.execute(`UPDATE APP_PRODUCTS SET BRAND=:brand WHERE CATALOG_PRODUCT_ID=:id AND BRAND=:currentBrand AND DEMO_SEED='Y'`, { brand: item.before, id: item.id, currentBrand: item.after });
      if (result.rowsAffected !== 1) throw new Error(`Rollback update affected ${result.rowsAffected} rows for product ${item.id}.`);
    }
    await verifyStable(db, countsBefore);
    const restored = await load(db), restoredById = new Map(restored.map(r => [Number(r.CATALOG_PRODUCT_ID), r]));
    for (const item of backup.products) if (restoredById.get(item.id)?.BRAND !== item.before) throw new Error(`Rollback verification failed for product ${item.id}.`);
    await db.commit();
    console.log(JSON.stringify({ action: 'rollback', productsRestored: backup.products.length, appProductRowsPreserved: true, supplierRowsPreserved: true, committed: true }));
  } catch (error) { await db.rollback(); throw error; }
}

async function productCounts(db) {
  return (await db.execute(`SELECT
    (SELECT COUNT(*) FROM APP_PRODUCTS) PRODUCT_COUNT,
    (SELECT COUNT(DISTINCT CATALOG_PRODUCT_ID) FROM APP_PRODUCTS) ID_COUNT,
    (SELECT COUNT(DISTINCT SKU) FROM APP_PRODUCTS) SKU_COUNT,
    (SELECT COUNT(DISTINCT BARCODE) FROM APP_PRODUCTS) BARCODE_COUNT,
    (SELECT COUNT(*) FROM APP_SALE_DETAILS) SALE_DETAIL_COUNT,
    (SELECT COUNT(*) FROM APP_SALES) SALE_COUNT,
    (SELECT COUNT(*) FROM APP_PAYMENTS) PAYMENT_COUNT,
    (SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS) DISCOUNT_APPLICATION_COUNT,
    (SELECT COUNT(*) FROM APP_DISCOUNT_RULE_EXCLUSIONS) EXCLUSION_COUNT,
    (SELECT COUNT(*) FROM APP_STOCK_MOVEMENTS) STOCK_MOVEMENT_COUNT,
    (SELECT COUNT(*) FROM APP_MEMBERSHIPS) MEMBERSHIP_COUNT,
    (SELECT COUNT(*) FROM APP_AUDIT_LOG) AUDIT_COUNT,
    (SELECT COUNT(*) FROM APP_NOTIFICATIONS) NOTIFICATION_COUNT,
    (SELECT COUNT(*) FROM APP_SYSTEM_SETTINGS) SETTING_COUNT,
    (SELECT COUNT(*) FROM APP_MIGRATION_RUNS) MIGRATION_RUN_COUNT,
    (SELECT COUNT(*) FROM APP_MIGRATION_ID_MAP) ID_MAP_COUNT,
    (SELECT COUNT(*) FROM APP_SUPPLIERS) SUPPLIER_COUNT,
    (SELECT COUNT(*) FROM APP_CATEGORIES) CATEGORY_COUNT,
    (SELECT COUNT(*) FROM SDMS_SHOPS) SHOP_COUNT,
    (SELECT COUNT(*) FROM SDMS_USERS) USER_COUNT FROM DUAL`, {}, opts)).rows[0];
}

async function verifyStable(db, before) {
  const after = await productCounts(db);
  for (const key of Object.keys(before)) if (Number(after[key]) !== Number(before[key])) throw new Error(`Product count/identifier verification failed: ${key}.`);
  return after;
}

async function apply(db, ctx) {
  const before = await load(db), changes = plan(before), countsBefore = await productCounts(db);
  const backup = { version: 1, target: `${ctx.SCHEMA_NAME}/${ctx.SERVICE_NAME}`, createdAt: new Date().toISOString(), products: changes.map(x => ({ id: x.id, before: x.oldBrand, after: x.brand })) };
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `sdms-brand-standardization-backup-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomUUID().slice(0, 8)}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 2), { flag: 'wx' });
  try {
    for (const item of changes) {
      if (item.oldBrand === item.brand) continue;
      const result = await db.execute(`UPDATE APP_PRODUCTS SET BRAND=:brand WHERE CATALOG_PRODUCT_ID=:id AND DEMO_SEED='Y' AND BRAND=:oldBrand`, { brand: item.brand, id: item.id, oldBrand: item.oldBrand });
      if (result.rowsAffected !== 1) throw new Error(`Brand update affected ${result.rowsAffected} rows for product ${item.id}.`);
    }
    const after = await load(db), afterById = new Map(after.map(r => [Number(r.CATALOG_PRODUCT_ID), r]));
    for (let index = 0; index < before.length; index++) {
      const old = before[index], next = afterById.get(Number(old.CATALOG_PRODUCT_ID)), expected = changes[index];
      if (!next || next.BRAND !== expected.brand) throw new Error(`Brand mapping verification failed for product ${expected.id}.`);
      for (const field of ['PRODUCT_NAME','DEPARTMENT','CATEGORY_NAME','SHOP_ID','CATEGORY_ID','SKU','BARCODE','UNIT_PRICE','COST_PRICE','STOCK_QUANTITY','REORDER_LEVEL','TRACK_INVENTORY','STATUS','DESCRIPTION','COMMODITY','UNIT_OF_MEASURE','CREATED_AT','DEMO_SEED']) if (comparable(next[field]) !== comparable(old[field])) throw new Error(`Unexpected ${field} change detected for product ${expected.id}.`);
      if (!next.UPDATED_AT) throw new Error(`Product timestamp trigger did not set UPDATED_AT for product ${expected.id}.`);
    }
    const unchangedCounts = await verifyStable(db, countsBefore);
    await db.commit();
    console.log(JSON.stringify({ action: 'standardize', target: `${ctx.SCHEMA_NAME}/${ctx.SERVICE_NAME}`, productsReviewed: before.length, productBrandsUpdated: changes.filter((x,i) => x.oldBrand !== x.brand).length, fictionalBrandNames: [...new Set(changes.map(x => x.brand))].sort(), categoriesCovered: [...new Set(changes.map(x => x.category))].sort(), productIdsSkusBarcodesPricesStockAndRelationshipsPreserved: true, saleDetailsAndSupplierRecordsPreserved: true, unchangedCounts, updatedAtTrigger: 'APP_TRG_PRODUCTS_UPDATED_AT sets UPDATED_AT on each brand update', rollbackBackup: path.relative(path.resolve(__dirname, '..'), file).replaceAll('\\', '/'), committed: true }));
  } catch (error) { await db.rollback(); try { fs.unlinkSync(file); } catch {} throw error; }
}

async function main() {
  const mode = process.argv[2];
  if (mode !== '--preflight' && mode !== '--apply' && mode !== '--rollback') throw new Error('Choose --preflight, explicit --apply, or --rollback <backup path>.');
  if (mode === '--rollback' && !process.argv[3]) throw new Error('Pass the backup path after --rollback.');
  const { db, ctx } = await connect();
  try {
    if (mode === '--rollback') await rollback(db, process.argv[3]);
    else if (mode === '--preflight') {
      const rows = await load(db), changes = plan(rows), counts = await productCounts(db);
      const suppliers = (await db.execute(`SELECT COUNT(*) SUPPLIER_COUNT FROM APP_SUPPLIERS`, {}, opts)).rows[0].SUPPLIER_COUNT;
      console.log(JSON.stringify({ action: 'preflight', target: `${ctx.SCHEMA_NAME}/${ctx.SERVICE_NAME}`, productsReviewed: rows.length, productCountAndIdsPreserved: Number(counts.PRODUCT_COUNT) === rows.length && Number(counts.ID_COUNT) === rows.length, nonDemoRows: 0, namesMatchCommodityAndUnit: true, mapping: Object.fromEntries([...new Set(changes.map(x => x.category))].sort().map(category => [category, SAMPLE_BRAND_BY_CATEGORY[category]])), brandsToApply: [...new Set(changes.map(x => x.brand))].sort(), suppliers, noDml: true }, null, 2));
    }
    else await apply(db, ctx);
  } finally { await db.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
