// Read-only Phase A inventory. This script contains SELECT statements only.
const path = require('node:path');
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || path.resolve(__dirname, '../.env'), quiet: true });
const oracledb = require('oracledb');

async function main() {
  const connection = await oracledb.getConnection({
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectString: process.env.DB_CONNECT_STRING
  });
  try {
    const options = { outFormat: oracledb.OUT_FORMAT_OBJECT };
    const [context, objects, columns, constraints, keys, indexes, sequences, privileges, shops, users, customerCount, errors] = await Promise.all([
      connection.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA, SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, options),
      connection.execute(`SELECT OBJECT_NAME, OBJECT_TYPE, STATUS FROM USER_OBJECTS WHERE OBJECT_TYPE IN ('TABLE','VIEW','SEQUENCE','FUNCTION','PROCEDURE','PACKAGE','PACKAGE BODY','TRIGGER') ORDER BY OBJECT_TYPE,OBJECT_NAME`, {}, options),
      connection.execute(`SELECT TABLE_NAME,COLUMN_ID,COLUMN_NAME,DATA_TYPE,DATA_LENGTH,DATA_PRECISION,DATA_SCALE,NULLABLE,DATA_DEFAULT FROM USER_TAB_COLUMNS ORDER BY TABLE_NAME,COLUMN_ID`, {}, options),
      connection.execute(`SELECT TABLE_NAME,CONSTRAINT_NAME,CONSTRAINT_TYPE,STATUS,VALIDATED,R_OWNER,R_CONSTRAINT_NAME,SEARCH_CONDITION FROM USER_CONSTRAINTS ORDER BY TABLE_NAME,CONSTRAINT_NAME`, {}, options),
      connection.execute(`SELECT TABLE_NAME,CONSTRAINT_NAME,COLUMN_NAME,POSITION FROM USER_CONS_COLUMNS ORDER BY TABLE_NAME,CONSTRAINT_NAME,POSITION`, {}, options),
      connection.execute(`SELECT TABLE_NAME,INDEX_NAME,UNIQUENESS,STATUS FROM USER_INDEXES ORDER BY TABLE_NAME,INDEX_NAME`, {}, options),
      connection.execute(`SELECT SEQUENCE_NAME,MIN_VALUE,MAX_VALUE,INCREMENT_BY,CACHE_SIZE,CYCLE_FLAG,ORDER_FLAG FROM USER_SEQUENCES ORDER BY SEQUENCE_NAME`, {}, options),
      connection.execute(`SELECT PRIVILEGE FROM SESSION_PRIVS WHERE PRIVILEGE IN ('CREATE SESSION','CREATE TABLE','CREATE SEQUENCE','CREATE PROCEDURE','CREATE TRIGGER','CREATE VIEW','CREATE TYPE','CREATE ANY TABLE','ALTER ANY TABLE','DROP ANY TABLE','SELECT ANY TABLE','INSERT ANY TABLE','UPDATE ANY TABLE','DELETE ANY TABLE','UNLIMITED TABLESPACE') ORDER BY PRIVILEGE`, {}, options),
      connection.execute(`SELECT SHOP_ID,STATUS FROM SDMS_SHOPS ORDER BY SHOP_ID`, {}, options),
      connection.execute(`SELECT U.USER_ID,R.ROLE_CODE,U.SHOP_ID,U.STATUS FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID ORDER BY U.USER_ID`, {}, options),
      connection.execute(`SELECT COUNT(*) CUSTOMER_COUNT FROM SDMS_CUSTOMERS`, {}, options),
      connection.execute(`SELECT NAME,TYPE,SEQUENCE,LINE,POSITION,TEXT FROM USER_ERRORS ORDER BY NAME,TYPE,SEQUENCE`, {}, options)
    ]);
    const result = {
      context: context.rows[0], objects: objects.rows, columns: columns.rows,
      constraints: constraints.rows, constraintColumns: keys.rows, indexes: indexes.rows,
      sequences: sequences.rows, relevantSessionPrivileges: privileges.rows.map(row => row.PRIVILEGE), errors: errors.rows,
      existingShops: shops.rows, existingUsers: users.rows, existingCustomerCount: customerCount.rows[0].CUSTOMER_COUNT
    };
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await connection.close();
  }
}

main().catch(error => {
  console.error(`Read-only Oracle inventory failed (${error.code || error.name}).`);
  process.exitCode = 1;
});
