// Installs only APP_FN_COMPLETED_MONTHS and APP_PKG_SALES from the reviewed SQL files.
// Does not execute the schema or data migration scripts.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || path.resolve(__dirname, '../.env'), quiet: true });
const oracledb = require('oracledb');

const sqlDir = path.resolve(__dirname, '../database/sql/16_APP_OPERATIONAL');
const readDdl = name => fs.readFileSync(path.join(sqlDir, name), 'utf8').replace(/^\s*\/\s*$/gm, '').trim();
const options = { outFormat: oracledb.OUT_FORMAT_OBJECT };

async function main() {
  const connection = await oracledb.getConnection({
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectString: process.env.DB_CONNECT_STRING
  });
  try {
    const context = (await connection.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, options)).rows[0];
    if (context.CURRENT_SCHEMA !== 'SMARTDISCOUNT' || String(context.SERVICE_NAME).toLowerCase() !== 'xepdb1') {
      throw new Error('Refusing to install outside SMARTDISCOUNT on XEPDB1.');
    }
    const tables = (await connection.execute(`SELECT COUNT(*) TOTAL FROM USER_TABLES WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!'`, {}, options)).rows[0].TOTAL;
    if (Number(tables) !== 18) throw new Error(`Expected the 18 approved APP tables; found ${tables}.`);
    const conflicts = (await connection.execute(`SELECT OBJECT_NAME,OBJECT_TYPE FROM USER_OBJECTS WHERE OBJECT_NAME IN ('APP_FN_COMPLETED_MONTHS','APP_PKG_SALES')`, {}, options)).rows;
    const allowed = new Set(['APP_FN_COMPLETED_MONTHS:FUNCTION','APP_PKG_SALES:PACKAGE','APP_PKG_SALES:PACKAGE BODY']);
    for (const item of conflicts) if (!allowed.has(`${item.OBJECT_NAME}:${item.OBJECT_TYPE}`)) throw new Error(`Unexpected object type conflicts with reviewed APP installation: ${item.OBJECT_NAME} ${item.OBJECT_TYPE}.`);

    for (const file of ['01_app_fn_completed_months.sql','02_app_pkg_sales_spec.sql','03_app_pkg_sales_body.sql']) {
      await connection.execute(readDdl(file));
    }
    const objects = (await connection.execute(`SELECT OBJECT_NAME,OBJECT_TYPE,STATUS FROM USER_OBJECTS WHERE OBJECT_NAME IN ('APP_FN_COMPLETED_MONTHS','APP_PKG_SALES') ORDER BY OBJECT_TYPE,OBJECT_NAME`, {}, options)).rows;
    const errors = (await connection.execute(`SELECT NAME,TYPE,LINE,POSITION,TEXT FROM USER_ERRORS WHERE NAME IN ('APP_FN_COMPLETED_MONTHS','APP_PKG_SALES') ORDER BY NAME,TYPE,SEQUENCE`, {}, options)).rows;
    if (objects.length !== 3 || objects.some(item => item.STATUS !== 'VALID') || errors.length) {
      throw new Error(`APP business object verification failed (${objects.length} objects; ${errors.length} compilation errors).`);
    }
    console.log(JSON.stringify({ context, approvedAppTableCount: Number(tables), installedObjects: objects, compilationErrors: errors, dmlExecuted: false }, null, 2));
  } finally {
    await connection.close();
  }
}

main().catch(error => {
  console.error(`APP operational object installation failed (${error.code || error.name}): ${error.message}`);
  process.exitCode = 1;
});
