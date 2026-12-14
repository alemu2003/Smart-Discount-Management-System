// Read-only Oracle trigger inventory; --write-files exports exact DBMS_METADATA DDL to database/sql.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const oracledb = require('oracledb');
oracledb.fetchAsString = [oracledb.CLOB];

const sqlRoot = path.resolve(__dirname, '../database/sql');
const triggerDir = path.join(sqlRoot, '06_TRIGGERS');
const out = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const normalize = value => String(value || '').replace(/\s+/g, ' ').trim().toUpperCase();
async function main() {
  const writeFiles = process.argv.includes('--write-files');
  const db = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
  try {
    const target = (await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') SCHEMA_NAME,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, out)).rows[0];
    if (target.SCHEMA_NAME !== 'SMARTDISCOUNT' || String(target.SERVICE_NAME).toLowerCase() !== 'xepdb1') throw new Error('Refusing any schema/service other than SMARTDISCOUNT/XEPDB1.');
    await db.execute(`BEGIN DBMS_METADATA.SET_TRANSFORM_PARAM(DBMS_METADATA.SESSION_TRANSFORM,'SQLTERMINATOR',TRUE); END;`);
    const rows = (await db.execute(`SELECT T.TRIGGER_NAME,T.TABLE_NAME,T.STATUS,T.TRIGGER_TYPE,T.TRIGGERING_EVENT,T.DESCRIPTION,T.TRIGGER_BODY,T.WHEN_CLAUSE,O.STATUS COMPILATION_STATUS,TO_CHAR(O.CREATED,'YYYY-MM-DD HH24:MI:SS') CREATED_AT,TO_CHAR(O.LAST_DDL_TIME,'YYYY-MM-DD HH24:MI:SS') LAST_DDL_TIME,(SELECT COUNT(*) FROM USER_ERRORS E WHERE E.TYPE='TRIGGER' AND E.NAME=T.TRIGGER_NAME) ERROR_COUNT FROM USER_TRIGGERS T JOIN USER_OBJECTS O ON O.OBJECT_NAME=T.TRIGGER_NAME AND O.OBJECT_TYPE='TRIGGER' ORDER BY T.TRIGGER_NAME`, {}, out)).rows;
    const combinedPath = path.join(sqlRoot, '18_APP_TRIGGERS', '01_app_triggers.sql');
    const combined = fs.readFileSync(combinedPath, 'utf8');
    const compared = [];
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const ddl = (await db.execute(`SELECT DBMS_METADATA.GET_DDL('TRIGGER',:triggerName,USER) DDL FROM DUAL`, { triggerName: row.TRIGGER_NAME }, out)).rows[0].DDL;
      const actual = String(ddl);
      const filename = `${String(index + 1).padStart(2, '0')}_${row.TRIGGER_NAME.toLowerCase()}.sql`;
      const filePath = path.join(triggerDir, filename);
      const match = combined.match(new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+TRIGGER\\s+${row.TRIGGER_NAME}\\b([\\s\\S]*?)\\n\\s*/`, 'i'));
      const fileSource = match ? `CREATE OR REPLACE TRIGGER ${row.TRIGGER_NAME}${match[1]}` : null;
      const bodyFromSource = fileSource?.match(/(?:DECLARE|BEGIN)[\s\S]*END;\s*$/i)?.[0];
      const headingFromSource = fileSource?.match(/^CREATE\s+OR\s+REPLACE\s+TRIGGER\s+[^\r\n]+([\s\S]*?)(?=DECLARE|BEGIN)/i)?.[1];
      const headingFromOracle = String(row.DESCRIPTION || '').split(/\r?\n/).slice(1).join(' ');
      const sourceMatchesOracle = Boolean(bodyFromSource && headingFromSource && normalize(bodyFromSource) === normalize(row.TRIGGER_BODY) && normalize(headingFromSource) === normalize(headingFromOracle));
      const { TRIGGER_BODY, ...metadata } = row;
      compared.push({ ...metadata, sourceFile: filename, sourceFileExistsBefore: fs.existsSync(filePath), existingCombinedSourceFound: Boolean(match), combinedSourceMatchesOracle: sourceMatchesOracle, ddl: actual });
      if (writeFiles) {
        const header = `-- Actual SMARTDISCOUNT.XEPDB1 DDL extracted with DBMS_METADATA.GET_DDL.\n-- Trigger: ${row.TRIGGER_NAME}; table: ${row.TABLE_NAME}; timing: ${row.TRIGGER_TYPE}; event: ${row.TRIGGERING_EVENT}.\n-- Enabled status: ${row.STATUS}; compilation status: ${row.COMPILATION_STATUS}; USER_ERRORS rows: ${row.ERROR_COUNT}.\n-- Purpose: ${String(row.DESCRIPTION || '').replace(/\r?\n/g, ' ').trim()}\n-- Source extraction is documentation only; do not execute without a separate reviewed deployment approval.\n`;
        const contents = `${header}${actual.trim()}\n`;
        if (fs.existsSync(filePath)) {
          const prior = fs.readFileSync(filePath, 'utf8');
          if (!prior.includes(actual.trim())) throw new Error(`Refusing to overwrite ${filename}; it differs from the current Oracle DDL.`);
        } else fs.writeFileSync(filePath, contents, { flag: 'wx' });
      }
    }
    const result = { target, triggerCount: rows.length, triggers: compared.map(({ ddl, ...metadata }) => metadata), allEnabled: rows.every(row => row.STATUS === 'ENABLED'), allValid: rows.every(row => row.COMPILATION_STATUS === 'VALID' && Number(row.ERROR_COUNT) === 0), allExistingCombinedSourcesMatchOracle: compared.every(row => row.combinedSourceMatchesOracle), filesWritten: writeFiles ? compared.map(row => row.sourceFile) : [] };
    console.log(JSON.stringify(result, null, 2));
    if (writeFiles && compared.some(row => !row.combinedSourceMatchesOracle)) process.exitCode = 2;
  } finally { await db.close(); }
}
main().catch(error => { console.error(`Trigger extraction stopped safely (${error.code || error.name}): ${error.message}`); process.exitCode = 1; });
