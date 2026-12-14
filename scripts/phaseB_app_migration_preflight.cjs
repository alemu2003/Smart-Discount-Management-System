// Read-only SMARTDISCOUNT APP migration preflight. SELECT statements only.
const path=require('node:path');
const fs=require('node:fs');
const crypto=require('node:crypto');
require('dotenv').config({path:process.env.SDMS_ENV_FILE||path.resolve(__dirname,'../.env'),quiet:true});
const oracledb=require('oracledb');
const expected=['APP_CUSTOMERS','APP_CATEGORIES','APP_PRODUCTS','APP_SUPPLIERS','APP_MEMBERSHIPS','APP_DISCOUNT_RULE_SETS','APP_DISCOUNT_RULES','APP_DISCOUNT_RULE_EXCLUSIONS','APP_SALES','APP_SALE_DETAILS','APP_DISCOUNT_APPLICATIONS','APP_PAYMENTS','APP_STOCK_MOVEMENTS','APP_AUDIT_LOG','APP_NOTIFICATIONS','APP_SYSTEM_SETTINGS','APP_MIGRATION_RUNS','APP_MIGRATION_ID_MAP'];
const expectedSequences=['APP_SEQ_CUSTOMER','APP_SEQ_CATEGORY','APP_SEQ_PRODUCT','APP_SEQ_SUPPLIER','APP_SEQ_MEMBERSHIP','APP_SEQ_RULE_SET','APP_SEQ_RULE','APP_SEQ_RULE_EXCLUSION','APP_SEQ_SALE','APP_SEQ_SALE_DETAIL','APP_SEQ_DISCOUNT_APP','APP_SEQ_PAYMENT','APP_SEQ_STOCK_MOVEMENT','APP_SEQ_AUDIT','APP_SEQ_NOTIFICATION','APP_SEQ_MIGRATION_RUN','APP_SEQ_MIGRATION_MAP'];
const expectedNamedIndexes=['APP_IX_CUSTOMER_NAME','APP_IX_CUSTOMER_CONTACT','APP_IX_CUSTOMER_LOCATION','APP_IX_PRODUCT_SHOP_STATUS','APP_IX_PRODUCT_CATEGORY','APP_IX_PRODUCT_NAME','APP_IX_SUPPLIER_NAME','APP_IX_MEM_CUSTOMER','APP_IX_MEM_SHOP','APP_IX_RULESET_SCOPE','APP_IX_RULES_SET','APP_IX_EXCLUSION_PRODUCT','APP_IX_MOVEMENT_PRODUCT','APP_IX_MOVEMENT_SHOP','APP_IX_MOVEMENT_REFERENCE','APP_IX_SALES_DATE','APP_IX_SALES_SHOP_DATE','APP_IX_SALES_CUSTOMER','APP_IX_SALES_CASHIER','APP_IX_SALES_SOURCE_ID','APP_IX_DETAILS_SALE','APP_IX_DETAILS_PRODUCT','APP_IX_DISCOUNT_SALE','APP_IX_AUDIT_EVENT','APP_IX_AUDIT_ACTOR','APP_IX_NOTIFICATION_RECIPIENT','APP_IX_NOTIFICATION_SHOP','APP_IX_MAP_RUN'];
const sourcePath=path.resolve(process.env.SDMS_MOCK_DATA_FILE||path.join(__dirname,'../data/sdms-demo-data.json'));
const sourceRaw=fs.readFileSync(sourcePath);const source=JSON.parse(sourceRaw);const sourceHash=crypto.createHash('sha256').update(sourceRaw).digest('hex');
const manifest=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../docs/SDMS_PHASE_A_MOCK_MANIFEST_2026-12-11.json'),'utf8'));
async function main(){
 const c=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});
 try{
  const options={outFormat:oracledb.OUT_FORMAT_OBJECT};
  const [context,objects,columns,constraints,constraintColumns,indexes,sequences]=await Promise.all([
   c.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME,SYS_CONTEXT('USERENV','DB_NAME') DB_NAME,SYS_CONTEXT('USERENV','CON_NAME') PDB_NAME FROM DUAL`,{},options),
   c.execute(`SELECT OBJECT_NAME,OBJECT_TYPE,STATUS FROM USER_OBJECTS WHERE OBJECT_NAME LIKE 'APP!_%' ESCAPE '!' ORDER BY OBJECT_TYPE,OBJECT_NAME`,{},options),
   c.execute(`SELECT TABLE_NAME,COLUMN_ID,COLUMN_NAME,DATA_TYPE,DATA_LENGTH,DATA_PRECISION,DATA_SCALE,NULLABLE,DATA_DEFAULT FROM USER_TAB_COLUMNS WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!' ORDER BY TABLE_NAME,COLUMN_ID`,{},options),
   c.execute(`SELECT C.TABLE_NAME,C.CONSTRAINT_NAME,C.CONSTRAINT_TYPE,C.STATUS,C.VALIDATED,C.R_OWNER,C.R_CONSTRAINT_NAME,C.DELETE_RULE,P.TABLE_NAME REFERENCED_TABLE FROM USER_CONSTRAINTS C LEFT JOIN ALL_CONSTRAINTS P ON P.OWNER=C.R_OWNER AND P.CONSTRAINT_NAME=C.R_CONSTRAINT_NAME WHERE C.TABLE_NAME LIKE 'APP!_%' ESCAPE '!' ORDER BY C.TABLE_NAME,C.CONSTRAINT_NAME`,{},options),
   c.execute(`SELECT TABLE_NAME,CONSTRAINT_NAME,COLUMN_NAME,POSITION FROM USER_CONS_COLUMNS WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!' ORDER BY TABLE_NAME,CONSTRAINT_NAME,POSITION`,{},options),
   c.execute(`SELECT TABLE_NAME,INDEX_NAME,UNIQUENESS,STATUS FROM USER_INDEXES WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!' ORDER BY TABLE_NAME,INDEX_NAME`,{},options),
   c.execute(`SELECT SEQUENCE_NAME,MIN_VALUE,MAX_VALUE,INCREMENT_BY,CACHE_SIZE,CYCLE_FLAG,ORDER_FLAG FROM USER_SEQUENCES WHERE SEQUENCE_NAME LIKE 'APP!_%' ESCAPE '!' ORDER BY SEQUENCE_NAME`,{},options)
  ]);
  const tableNames=new Set(objects.rows.filter(x=>x.OBJECT_TYPE==='TABLE').map(x=>x.OBJECT_NAME));
  const sourceShopIds=[...new Set(source.shops.map(x=>Number(x.shopId)))],sourceUserIds=[...new Set([...source.sales.map(x=>x.cashierUserId),...source.auditLog.map(x=>x.actorUserId)].filter(x=>x!=null).map(Number))];
  const bindIds=ids=>Object.fromEntries(ids.map((id,i)=>[`id${i}`,id]));
  const shops=await c.execute(`SELECT SHOP_ID,STATUS FROM SDMS_SHOPS WHERE SHOP_ID IN (${sourceShopIds.map((_,i)=>`:id${i}`).join(',')})`,bindIds(sourceShopIds),options);
  const users=await c.execute(`SELECT USER_ID,STATUS FROM SDMS_USERS WHERE USER_ID IN (${sourceUserIds.map((_,i)=>`:id${i}`).join(',')})`,bindIds(sourceUserIds),options);
  const counts={};
  for(const name of expected) if(tableNames.has(name)){const r=await c.execute(`SELECT COUNT(*) N FROM ${name}`,{},options);counts[name]=r.rows[0].N;} else counts[name]=null;
  let migrationRuns=[]; let mapSummary=[];
  if(tableNames.has('APP_MIGRATION_RUNS')){const r=await c.execute(`SELECT RUN_ID,MIGRATION_NAME,SOURCE_SHA256,RUN_STATUS,STARTED_AT,FINISHED_AT,DBMS_LOB.SUBSTR(ENTITY_COUNTS,4000,1) ENTITY_COUNTS,ERROR_SUMMARY FROM APP_MIGRATION_RUNS ORDER BY RUN_ID`,{},options);migrationRuns=r.rows;}
  if(tableNames.has('APP_MIGRATION_ID_MAP')){const r=await c.execute(`SELECT RUN_ID,SOURCE_ENTITY,COUNT(*) ROW_COUNT,COUNT(DISTINCT SOURCE_KEY) DISTINCT_SOURCE_KEYS,COUNT(DISTINCT TARGET_ID) DISTINCT_TARGET_IDS FROM APP_MIGRATION_ID_MAP GROUP BY RUN_ID,SOURCE_ENTITY ORDER BY RUN_ID,SOURCE_ENTITY`,{},options);mapSummary=r.rows;}
  const backupViews={};
  for(const [name,sql] of Object.entries({
   database:`SELECT DBID,NAME,DB_UNIQUE_NAME,OPEN_MODE,LOG_MODE,FLASHBACK_ON FROM V$DATABASE`,
   backupSets:`SELECT COUNT(*) BACKUP_SET_COUNT,MAX(COMPLETION_TIME) LAST_BACKUP_TIME FROM V$BACKUP_SET`,
   rmanJobs:`SELECT INPUT_TYPE,STATUS,START_TIME,END_TIME,OUTPUT_BYTES FROM (SELECT INPUT_TYPE,STATUS,START_TIME,END_TIME,OUTPUT_BYTES FROM V$RMAN_BACKUP_JOB_DETAILS ORDER BY START_TIME DESC) WHERE ROWNUM<=10`
  }))try{const r=await c.execute(sql,{},options);backupViews[name]=r.rows;}catch(e){backupViews[name]={unavailable:e.code||e.name,message:e.message};}
  const missing=expected.filter(x=>!tableNames.has(x));
  const extras=[...tableNames].filter(x=>!expected.includes(x));
  const expectedPartialTables={APP_CATEGORIES:20,APP_CUSTOMERS:240,APP_PRODUCTS:240,APP_SUPPLIERS:0,APP_MEMBERSHIPS:240,APP_DISCOUNT_RULE_SETS:1,APP_DISCOUNT_RULES:5,APP_DISCOUNT_RULE_EXCLUSIONS:0,APP_SALES:0,APP_SALE_DETAILS:0,APP_DISCOUNT_APPLICATIONS:0,APP_PAYMENTS:0,APP_STOCK_MOVEMENTS:0,APP_AUDIT_LOG:0,APP_NOTIFICATIONS:0,APP_SYSTEM_SETTINGS:0,APP_MIGRATION_RUNS:1,APP_MIGRATION_ID_MAP:746};
  const expectedMapRows={CATEGORY:20,CUSTOMER:240,PRODUCT:240,MEMBERSHIP:240,RULE_SET:1,RULE:5};
  let storedProgress={},storedError={};try{storedProgress=JSON.parse(migrationRuns[0]?.ENTITY_COUNTS||'{}');}catch{}try{storedError=JSON.parse(migrationRuns[0]?.ERROR_SUMMARY||'{}');}catch{}
  const expectedProgress={CATEGORIES:20,CUSTOMERS:240,PRODUCTS:240,MEMBERSHIPS:240,RULE_SETS:1,RULES:5};
  const fkRows=constraints.rows.filter(x=>x.CONSTRAINT_TYPE==='R');
  const resumeCheck={runId1Exists:migrationRuns.length===1&&Number(migrationRuns[0]?.RUN_ID)===1,runStatusFailed:migrationRuns[0]?.RUN_STATUS==='FAILED',runHashMatches:migrationRuns[0]?.SOURCE_SHA256===sourceHash,partialTableCountsMatch:Object.entries(expectedPartialTables).every(([k,v])=>Number(counts[k])===v),mapGroupsMatch:mapSummary.length===Object.keys(expectedMapRows).length&&mapSummary.every(x=>Number(x.RUN_ID)===1&&Number(x.ROW_COUNT)===expectedMapRows[x.SOURCE_ENTITY]&&Number(x.DISTINCT_SOURCE_KEYS)===expectedMapRows[x.SOURCE_ENTITY]&&Number(x.DISTINCT_TARGET_IDS)===expectedMapRows[x.SOURCE_ENTITY]),storedProgressMatches:Object.entries(expectedProgress).every(([k,v])=>storedProgress[k]?.status==='COMPLETED'&&Number(storedProgress[k]?.expected)===v&&Number(storedProgress[k]?.inserted)+Number(storedProgress[k]?.alreadyMapped)===v)&&Object.keys(storedProgress).length===Object.keys(expectedProgress).length,storedFailureMatches:storedError.failedEntity==='SALES'&&/ORA-01400.*DISCOUNT_PERCENT/s.test(storedError.message||''),activeShopRefs:sourceShopIds.every(id=>shops.rows.some(x=>Number(x.SHOP_ID)===id&&x.STATUS==='ACTIVE')),activeActorRefs:sourceUserIds.every(id=>users.rows.some(x=>Number(x.USER_ID)===id&&x.STATUS==='ACTIVE')),all18TablesPresent:missing.length===0&&extras.length===0,all31ForeignKeysValid:fkRows.length===31&&fkRows.every(x=>x.STATUS==='ENABLED'&&x.VALIDATED==='VALIDATED'),allSequencesPresent:sequences.rows.length===17&&expectedSequences.every(n=>sequences.rows.some(x=>x.SEQUENCE_NAME===n)),allNamedIndexesValid:expectedNamedIndexes.every(n=>indexes.rows.some(x=>x.INDEX_NAME===n&&x.STATUS==='VALID'))};
  resumeCheck.passed=Object.values(resumeCheck).every(Boolean);
  console.log(JSON.stringify({readOnly:true,source:{path:sourcePath,sha256:sourceHash,manifestSha256:manifest.sha256,hashMatchesApproved:sourceHash==='631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5'&&sourceHash===manifest.sha256},context:context.rows[0],expectedTableCount:expected.length,foundExpectedTableCount:expected.length-missing.length,missingTables:missing,otherAppTables:extras,objects:objects.rows,columns:columns.rows,constraints:constraints.rows,constraintColumns:constraintColumns.rows,indexes:indexes.rows,sequences:sequences.rows,tableCounts:counts,migrationRuns,migrationMapSummary:mapSummary,sourceShopIds,sourceShopRows:shops.rows,sourceUserIds,sourceUserRows:users.rows,resumeCheck,backupViews},null,2));
 }finally{await c.close();}
}
main().catch(e=>{console.error(`Read-only APP preflight failed (${e.code||e.name}): ${e.message}`);process.exitCode=1;});
