// Read-only category/brand audit for the APP product catalogue. Prints aggregate labels only.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const oracledb = require('oracledb');

async function main() {
  const db = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
  try {
    const options = { outFormat: oracledb.OUT_FORMAT_OBJECT };
    const target = (await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') SCHEMA_NAME,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, options)).rows[0];
    if (target.SCHEMA_NAME !== 'SMARTDISCOUNT' || String(target.SERVICE_NAME).toLowerCase() !== 'xepdb1') throw new Error('Refusing to audit outside SMARTDISCOUNT/XEPDB1.');
    const [categories, brands, totals, suppliers, triggers, columns, requiredLabels] = await Promise.all([
      db.execute(`SELECT DISTINCT NVL(P.DEPARTMENT,C.NAME) DEPARTMENT FROM APP_PRODUCTS P LEFT JOIN APP_CATEGORIES C ON C.CATEGORY_ID=P.CATEGORY_ID ORDER BY 1`, {}, options),
      db.execute(`SELECT DISTINCT BRAND FROM APP_PRODUCTS ORDER BY BRAND`, {}, options),
      db.execute(`SELECT COUNT(*) PRODUCT_COUNT,COUNT(DISTINCT CATALOG_PRODUCT_ID) DISTINCT_IDS,COUNT(DISTINCT SKU) DISTINCT_SKUS,COUNT(DISTINCT BARCODE) DISTINCT_BARCODES,SUM(CASE WHEN DEMO_SEED='Y' THEN 1 ELSE 0 END) DEMO_SEEDED_COUNT,SUM(CASE WHEN NVL(DEMO_SEED,'N')<>'Y' THEN 1 ELSE 0 END) NONDEMO_COUNT FROM APP_PRODUCTS`, {}, options),
      db.execute(`SELECT COUNT(*) SUPPLIER_COUNT FROM APP_SUPPLIERS`, {}, options),
      db.execute(`SELECT TRIGGER_NAME,STATUS,TRIGGERING_EVENT,TRIGGER_TYPE FROM USER_TRIGGERS WHERE TABLE_NAME='APP_PRODUCTS' ORDER BY TRIGGER_NAME`, {}, options),
      db.execute(`SELECT COLUMN_NAME,DATA_TYPE,NULLABLE FROM USER_TAB_COLUMNS WHERE TABLE_NAME='APP_PRODUCTS' ORDER BY COLUMN_ID`, {}, options),
      db.execute(`SELECT PRODUCT_NAME,COUNT(*) ROW_COUNT FROM APP_PRODUCTS WHERE PRODUCT_NAME IN ('All-purpose cleaner (1 L)','Apples (kg)','Baby diapers (pack)','Bananas (kg)','Bathing soap (bar)','Beans (kg)','Beef (kg)','Biscuits (pack)','Bottled water (1.5 L)','Bread (loaf)','Butter (250 g)','Canned peas (400 g)') GROUP BY PRODUCT_NAME ORDER BY PRODUCT_NAME`, {}, options)
    ]);
    console.log(JSON.stringify({ target, totals: { ...totals.rows[0], ...suppliers.rows[0] }, departments: categories.rows.map(row => row.DEPARTMENT), currentBrands: brands.rows.map(row => row.BRAND), requestedEnglishProductLabelsPresent: requiredLabels.rows.map(row => row.PRODUCT_NAME), productColumns: columns.rows, productTriggers: triggers.rows, readOnly: true }, null, 2));
  } finally { await db.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
