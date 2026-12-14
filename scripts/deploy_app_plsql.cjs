require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const oracledb = require('oracledb');

const root = path.resolve(__dirname, '../database/sql/17_APP_PLSQL');
const files = [
  '01_app_fn_membership_discount.sql',
  '02_app_fn_discount_amount.sql',
  '03_app_fn_final_sale_total.sql',
  '04_app_fn_sale_subtotal.sql',
  '05_app_fn_product_stock.sql',
  '06_app_fn_membership_eligible.sql',
  '07_app_pkg_rules_spec.sql',
  '08_app_pkg_rules_body.sql',
  '09_app_pkg_operations_spec.sql',
  '10_app_pkg_operations_body.sql',
  '16_app_pkg_maintenance_spec.sql',
  '17_app_pkg_maintenance_body.sql',
  '11_app_views.sql'
];
const expectedTables = [
  'APP_CATEGORIES','APP_CUSTOMERS','APP_PRODUCTS','APP_SUPPLIERS','APP_MEMBERSHIPS',
  'APP_DISCOUNT_RULE_SETS','APP_DISCOUNT_RULES','APP_DISCOUNT_RULE_EXCLUSIONS',
  'APP_SALES','APP_SALE_DETAILS','APP_DISCOUNT_APPLICATIONS','APP_PAYMENTS',
  'APP_STOCK_MOVEMENTS','APP_AUDIT_LOG','APP_SYSTEM_SETTINGS','APP_NOTIFICATIONS',
  'APP_MIGRATION_RUNS','APP_MIGRATION_ID_MAP'
];
const expectedNames = [
  'APP_FN_MEMBERSHIP_DISCOUNT','APP_FN_DISCOUNT_AMOUNT','APP_FN_FINAL_SALE_TOTAL',
  'APP_FN_SALE_SUBTOTAL','APP_FN_PRODUCT_STOCK','APP_FN_MEMBERSHIP_ELIGIBLE',
  'APP_PKG_RULES','APP_PKG_OPERATIONS','APP_PKG_MAINTENANCE','APP_V_SALES_BY_SHOP','APP_V_MONTHLY_SALES',
  'APP_V_LOW_STOCK','APP_V_MEMBERSHIP_DISTRIBUTION','APP_V_SALE_RECEIPT'
];
const apply = process.argv.includes('--apply');
const assert = (ok, message) => { if (!ok) throw new Error(message); };

async function statements(file) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  return source.split(/^\s*\/\s*$/m).map(x => x.trim()).filter(Boolean)
    .map(x => /^CREATE\s+OR\s+REPLACE\s+VIEW\b/i.test(x) ? x.replace(/;\s*$/, '').trim() : x).filter(Boolean);
}

async function main() {
  const connection = await oracledb.getConnection({
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectString: process.env.DB_CONNECT_STRING
  });
  const report = { mode: apply ? 'APPLY_NEW_APP_OBJECTS' : 'PREFLIGHT_ONLY', compiled: [], context: null };
  try {
    report.context = (await connection.execute("SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0];
    assert(report.context.CURRENT_SCHEMA === 'SMARTDISCOUNT' && String(report.context.SERVICE_NAME).toLowerCase() === 'xepdb1', 'Refusing deployment outside SMARTDISCOUNT/XEPDB1.');
    const tables = (await connection.execute("SELECT TABLE_NAME FROM USER_TABLES WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!'", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows.map(x => x.TABLE_NAME).sort();
    assert(JSON.stringify(tables) === JSON.stringify([...expectedTables].sort()), 'The live APP table set differs from the approved 18-table schema.');
    const fk = (await connection.execute("SELECT COUNT(*) N FROM USER_CONSTRAINTS WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!' AND CONSTRAINT_TYPE='R' AND STATUS='ENABLED' AND VALIDATED='VALIDATED'", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].N;
    assert(Number(fk) === 31, `Expected 31 enabled validated APP foreign keys; found ${fk}.`);
    const required = (await connection.execute("SELECT COUNT(*) N FROM USER_OBJECTS WHERE (OBJECT_NAME='APP_FN_COMPLETED_MONTHS' AND OBJECT_TYPE='FUNCTION' AND STATUS='VALID') OR (OBJECT_NAME='APP_PKG_SALES' AND OBJECT_TYPE='PACKAGE' AND STATUS='VALID')", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].N;
    assert(Number(required) === 2, 'Required live APP_FN_COMPLETED_MONTHS or APP_PKG_SALES is missing or invalid.');
    const before = (await connection.execute(`SELECT COUNT(*) N FROM USER_OBJECTS WHERE OBJECT_NAME IN (${expectedNames.map((_, i) => `:n${i}`).join(',')})`, Object.fromEntries(expectedNames.map((n, i) => [`n${i}`, n])), { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].N;
    report.existingTargetObjects = Number(before);
    report.scriptFiles = files;
    if (apply) {
      for (const file of files) {
        for (const sql of await statements(file)) {
          const match = sql.match(/CREATE\s+OR\s+REPLACE\s+(PACKAGE\s+BODY|PACKAGE|FUNCTION|VIEW)\s+([A-Z0-9_$#]+)/i);
          assert(match, `Unexpected SQL statement in ${file}; expected CREATE OR REPLACE only.`);
          const type = match[1].toUpperCase();
          const name = match[2].toUpperCase();
          await connection.execute(sql);
          const errors = (await connection.execute('SELECT LINE,POSITION,TEXT FROM USER_ERRORS WHERE NAME=:name AND TYPE=:type ORDER BY SEQUENCE', { name, type }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows;
          if (errors.length) throw new Error(`${name} compilation failed: ${JSON.stringify(errors)}`);
          report.compiled.push(name);
        }
      }
      const final = await connection.execute(`SELECT OBJECT_NAME,OBJECT_TYPE,STATUS FROM USER_OBJECTS WHERE OBJECT_NAME IN (${expectedNames.map((_, i) => `:n${i}`).join(',')}) ORDER BY OBJECT_NAME,OBJECT_TYPE`, Object.fromEntries(expectedNames.map((n, i) => [`n${i}`, n])), { outFormat: oracledb.OUT_FORMAT_OBJECT });
      const invalid = final.rows.filter(x => x.STATUS !== 'VALID');
      assert(final.rows.length === 17 && invalid.length === 0, `Unexpected APP object statuses: ${JSON.stringify(final.rows)}`);
      report.expectedTotalValidAppObjects = final.rows.length + 3;
      report.finalObjects = final.rows;
      report.tablesAndDataUntouched = true;
    }
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await connection.close();
  }
}

main().catch(error => {
  console.error(`APP PL/SQL deployment stopped safely (${error.code || error.name}): ${error.message}`);
  process.exitCode = 1;
});
