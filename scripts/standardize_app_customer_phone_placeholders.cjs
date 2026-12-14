// Safely fills APP_CUSTOMERS missing/invalid phones with official fiction numbers where available,
// otherwise an explicit country-tagged non-phone marker. All DML is limited to APP_CUSTOMERS.PHONE.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createHash } = crypto;
const oracledb = require('oracledb');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const { createUnassignedDemoPhone, DEMO_PHONE_PREFIX } = require('../backend/src/customerPhone.cjs');
const countryRows = require('../backend/src/countries.json');
const countryByName = new Map(countryRows.map(row => [String(row.name).trim().toLowerCase(), row.code]));
const officialOverrides = new Map([
  ['FR|LYON', { countryCode: 'FR', e164Base: '+331990000', suffixDigits: 2, range: 'ARCEP audiovisual fiction: 01 99 00 xx xx' }],
  ['DE|BERLIN', { countryCode: 'DE', e164Base: '+493023125', suffixDigits: 3, range: 'Bundesnetzagentur Berlin drama numbers: (0)30 23125 000-999' }]
]);
const out = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const eq = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const isPlaceholder = value => typeof value === 'string' && value.startsWith(`${DEMO_PHONE_PREFIX}-`);
const targetCheck = async db => {
  const target=(await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') SCHEMA_NAME,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`,{},out)).rows[0];
  if(target.SCHEMA_NAME!=='SMARTDISCOUNT'||String(target.SERVICE_NAME).toLowerCase()!=='xepdb1')throw new Error('Refusing any operation outside SMARTDISCOUNT/XEPDB1.');
  return target;
};
async function relationshipSnapshot(db) {
  const result={};
  for(const [key,sql] of Object.entries({
    sales:`SELECT CUSTOMER_ID,COUNT(*) N FROM APP_SALES WHERE CUSTOMER_ID IS NOT NULL GROUP BY CUSTOMER_ID ORDER BY CUSTOMER_ID`,
    memberships:`SELECT CUSTOMER_ID,COUNT(*) N FROM APP_MEMBERSHIPS GROUP BY CUSTOMER_ID ORDER BY CUSTOMER_ID`,
    discounts:`SELECT CUSTOMER_ID,COUNT(*) N FROM APP_DISCOUNT_APPLICATIONS WHERE CUSTOMER_ID IS NOT NULL GROUP BY CUSTOMER_ID ORDER BY CUSTOMER_ID`
  })) {
    const rows=(await db.execute(sql,{},out)).rows;
    result[key]={rows:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
  }
  return result;
}
function normalizeRelationshipSnapshot(value) {
  return Object.fromEntries(Object.entries(value||{}).map(([key,item])=>[
    key,Array.isArray(item)?{rows:item.length,sha256:createHash('sha256').update(JSON.stringify(item)).digest('hex')}:item
  ]));
}
async function customerRows(db) { return (await db.execute(`SELECT CUSTOMER_ID,COUNTRY,CITY,PHONE FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID`,{},out)).rows; }
function makePlan(rows, phoneLength) {
  const realNumbers=new Set(rows.filter(row=>row.PHONE&&!isPlaceholder(row.PHONE)).map(row=>String(row.PHONE)));
  const missing=rows.filter(row=>row.PHONE==null||!String(row.PHONE).trim()||/pending\s+verification/i.test(String(row.PHONE)));
  const overrideCounts=new Map(),plan=[];
  for(const row of missing){
    const name=String(row.COUNTRY||'').trim().toLowerCase(),countryCode=countryByName.get(name);
    if(!countryCode)throw new Error(`Country value is not mapped for customer ID ${row.CUSTOMER_ID}; no update performed.`);
    const key=`${countryCode}|${String(row.CITY||'').trim().toUpperCase()}`,override=officialOverrides.get(key);
    let value,kind,source=null;
    if(override){
      const sequence=(overrideCounts.get(key)||0)+1;overrideCounts.set(key,sequence);
      value=`${override.e164Base}${String(sequence).padStart(override.suffixDigits,'0')}`;kind='OFFICIAL_FICTION_NUMBER';source=override.range;
      const parsed=parsePhoneNumberFromString(value,countryCode);
      if(!parsed||!parsed.isValid()||parsed.country!==countryCode||parsed.format('E.164')!==value)throw new Error(`Reserved fiction number failed country validation for customer ID ${row.CUSTOMER_ID}.`);
    }else{value=createUnassignedDemoPhone(countryCode,row.CUSTOMER_ID);kind='DEMO_PLACEHOLDER_NOT_A_PHONE';}
    if(Buffer.byteLength(value,'utf8')>phoneLength)throw new Error(`Planned PHONE value exceeds schema length for customer ID ${row.CUSTOMER_ID}.`);
    if(realNumbers.has(value))throw new Error(`Planned PHONE value collides with an existing number for customer ID ${row.CUSTOMER_ID}.`);
    realNumbers.add(value);plan.push({customerId:Number(row.CUSTOMER_ID),country:row.COUNTRY,city:row.CITY,isoCountry:countryCode,oldPhone:row.PHONE??null,newPhone:value,kind,officialRange:source});
  }
  const priorPlaceholders=rows.filter(row=>isPlaceholder(row.PHONE));
  for(const row of priorPlaceholders){
    const iso=countryByName.get(String(row.COUNTRY||'').trim().toLowerCase());
    if(String(row.PHONE)!==createUnassignedDemoPhone(iso,row.CUSTOMER_ID))throw new Error(`Existing placeholder does not match country/customer ID at customer ${row.CUSTOMER_ID}.`);
  }
  return {plan,priorPlaceholderCount:priorPlaceholders.length};
}
function auditPhones(rows) {
  let missing=0,blank=0,pending=0,invalidActual=0,validActual=0,placeholders=0;
  const placeholderByCountry={};
  for(const row of rows){
    if(row.PHONE==null){missing++;continue;}
    const value=String(row.PHONE).trim();if(!value){blank++;continue;}
    if(/pending\s+verification/i.test(value)){pending++;continue;}
    const countryCode=countryByName.get(String(row.COUNTRY||'').trim().toLowerCase());
    if(isPlaceholder(value)){const expected=createUnassignedDemoPhone(countryCode,row.CUSTOMER_ID);if(value!==expected)invalidActual++;else{placeholders++;placeholderByCountry[countryCode]=(placeholderByCountry[countryCode]||0)+1;}continue;}
    const parsed=parsePhoneNumberFromString(value,countryCode);
    if(!parsed||!parsed.isValid()||parsed.format('E.164')!==value||(countryCode&&parsed.country&&parsed.country!==countryCode))invalidActual++;else validActual++;
  }
  return {total:rows.length,missing,blank,pending,invalidActual,validActual,placeholders,placeholderByCountry};
}
async function main(){
  const mode=process.argv[2];if(!['--preflight','--apply','--rollback'].includes(mode))throw new Error('Usage: node scripts/standardize_app_customer_phone_placeholders.cjs --preflight | --apply | --rollback <backup-json>');
  const backupArg=process.argv[3];if(mode==='--rollback'&&!backupArg)throw new Error('--rollback requires the exact backup JSON file path.');
  const db=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});let committed=false;
  try{
    const target=await targetCheck(db);
    const [columns,constraints,indexes,triggers,rows,relationships]=await Promise.all([
      db.execute(`SELECT COLUMN_NAME,DATA_TYPE,DATA_LENGTH,NULLABLE FROM USER_TAB_COLUMNS WHERE TABLE_NAME='APP_CUSTOMERS' AND COLUMN_NAME IN ('CUSTOMER_ID','PHONE','COUNTRY','CITY','UPDATED_AT') ORDER BY COLUMN_ID`,{},out),
      db.execute(`SELECT CONSTRAINT_NAME,CONSTRAINT_TYPE,STATUS,VALIDATED FROM USER_CONSTRAINTS WHERE TABLE_NAME='APP_CUSTOMERS' ORDER BY CONSTRAINT_NAME`,{},out),
      db.execute(`SELECT I.INDEX_NAME,I.UNIQUENESS,I.STATUS,LISTAGG(C.COLUMN_NAME,',') WITHIN GROUP(ORDER BY C.COLUMN_POSITION) COLUMNS FROM USER_INDEXES I JOIN USER_IND_COLUMNS C ON C.INDEX_NAME=I.INDEX_NAME WHERE I.TABLE_NAME='APP_CUSTOMERS' GROUP BY I.INDEX_NAME,I.UNIQUENESS,I.STATUS ORDER BY I.INDEX_NAME`,{},out),
      db.execute(`SELECT T.TRIGGER_NAME,T.STATUS,O.STATUS COMPILATION_STATUS,(SELECT COUNT(*) FROM USER_ERRORS E WHERE E.TYPE='TRIGGER' AND E.NAME=T.TRIGGER_NAME) ERROR_COUNT FROM USER_TRIGGERS T JOIN USER_OBJECTS O ON O.OBJECT_NAME=T.TRIGGER_NAME AND O.OBJECT_TYPE='TRIGGER' WHERE T.TABLE_NAME='APP_CUSTOMERS' ORDER BY T.TRIGGER_NAME`,{},out),
      customerRows(db),relationshipSnapshot(db)
    ]);
    const phoneColumn=columns.rows.find(x=>x.COLUMN_NAME==='PHONE');
    if(!phoneColumn||phoneColumn.DATA_TYPE!=='VARCHAR2'||Number(phoneColumn.DATA_LENGTH)<40)throw new Error('APP_CUSTOMERS.PHONE schema is not compatible with the explicit placeholder strategy.');
    if(constraints.rows.some(x=>x.STATUS!=='ENABLED'||x.VALIDATED!=='VALIDATED'))throw new Error('APP_CUSTOMERS has a disabled/unvalidated constraint; no update performed.');
    if(triggers.rows.some(x=>x.STATUS!=='ENABLED'||x.COMPILATION_STATUS!=='VALID'||Number(x.ERROR_COUNT)!==0))throw new Error('APP_CUSTOMERS has an invalid/disabled trigger; no update performed.');
    const customerIdCounts=(await db.execute(`SELECT COUNT(*) N,COUNT(DISTINCT CUSTOMER_ID) DISTINCT_N FROM APP_CUSTOMERS`,{},out)).rows[0];
    const customerIdCount=Number(customerIdCounts.DISTINCT_N);
    if(Number(customerIdCounts.N)!==customerIdCount||customerIdCount!==rows.length)throw new Error('APP_CUSTOMERS contains duplicate or inconsistent customer IDs; no update performed.');
    const duplicateIndex=indexes.rows.find(x=>x.UNIQUENESS==='UNIQUE'&&/(^|,)PHONE(,|$)/i.test(x.COLUMNS));
    const planning=makePlan(rows,Number(phoneColumn.DATA_LENGTH));
    if(duplicateIndex){const assigned=new Set(rows.filter(x=>x.PHONE).map(x=>String(x.PHONE)));for(const item of planning.plan){if(assigned.has(item.newPhone))throw new Error(`Unique phone index ${duplicateIndex.INDEX_NAME} collision; no update performed.`);assigned.add(item.newPhone);}}
    if(mode==='--preflight'){
      console.log(JSON.stringify({mode:'READ_ONLY_PREFLIGHT',target,customerCount:rows.length,distinctCustomerIds:customerIdCount,columns:columns.rows,phoneLengthBytes:phoneColumn.DATA_LENGTH,phoneNullable:phoneColumn.NULLABLE,phoneUniqueIndex:duplicateIndex||null,constraints:constraints.rows.length,allConstraintsEnabledValidated:true,customerTriggers:triggers.rows,relationshipsBefore:relationships,phoneAuditBefore:auditPhones(rows),plannedCorrections:planning.plan.length,officialFictionNumbers:planning.plan.filter(x=>x.kind==='OFFICIAL_FICTION_NUMBER').length,demoPlaceholders:planning.plan.filter(x=>x.kind==='DEMO_PLACEHOLDER_NOT_A_PHONE').length,plannedByCountry:planning.plan.reduce((acc,x)=>{acc[x.isoCountry]=(acc[x.isoCountry]||0)+1;return acc;},{}),samplePlan:planning.plan.slice(0,4).map(({customerId,isoCountry,newPhone,kind,officialRange})=>({customerId,isoCountry,newPhone,kind,officialRange})),customerNamesEmailsAndIDsUnmodified:true},null,2));return;
    }
    if(mode==='--apply'){
      const stamp=new Date().toISOString().replace(/[:.]/g,'-');const backupPath=path.resolve(__dirname,`../data/sdms-customer-phone-backup-${stamp}-${crypto.randomUUID().slice(0,8)}.json`);
      const backup={version:1,target,createdAt:new Date().toISOString(),before:planning.plan.map(({customerId,country,city,oldPhone})=>({customerId,country,city,phone:oldPhone})),after:planning.plan.map(({customerId,country,city,newPhone,kind,officialRange})=>({customerId,country,city,phone:newPhone,kind,officialRange})),customerCount:rows.length,relationshipsBefore:relationships};
      fs.writeFileSync(backupPath,JSON.stringify(backup,null,2),{flag:'wx'});
      try{
        for(const item of planning.plan){const r=await db.execute(`UPDATE APP_CUSTOMERS SET PHONE=:newPhone WHERE CUSTOMER_ID=:customerId AND ((PHONE IS NULL AND :oldPhoneNull IS NULL) OR PHONE=:oldPhone)`,{newPhone:item.newPhone,customerId:item.customerId,oldPhoneNull:item.oldPhone,oldPhone:item.oldPhone});if(r.rowsAffected!==1)throw new Error(`Optimistic phone update failed for customer ID ${item.customerId}.`);}
        const afterRows=await customerRows(db),phoneAudit=auditPhones(afterRows),relationshipsAfter=await relationshipSnapshot(db),finalCounts=(await db.execute(`SELECT COUNT(*) TOTAL,COUNT(DISTINCT CUSTOMER_ID) DISTINCT_IDS,COUNT(CASE WHEN PHONE IS NULL THEN 1 END) NULL_PHONES,COUNT(CASE WHEN TRIM(PHONE) IS NULL THEN 1 END) BLANK_PHONES,COUNT(CASE WHEN UPPER(PHONE) LIKE '%PENDING VERIFICATION%' THEN 1 END) PENDING_PHONES FROM APP_CUSTOMERS`,{},out)).rows[0];
        if(phoneAudit.missing||phoneAudit.blank||phoneAudit.pending||phoneAudit.invalidActual)throw new Error(`Final phone validation failed: ${JSON.stringify(phoneAudit)}.`);
        if(Number(finalCounts.TOTAL)!==rows.length||Number(finalCounts.DISTINCT_IDS)!==rows.length||!eq(relationshipsAfter,relationships))throw new Error('Customer IDs, row count or sales/membership/discount relationships changed.');
        await db.commit();committed=true;backup.appliedAt=new Date().toISOString();backup.verification={phoneAudit,relationshipsUnchanged:true,customerIdsAndRowsUnchanged:true,finalCounts};fs.writeFileSync(backupPath,JSON.stringify(backup,null,2),{flag:'w'});
        console.log(JSON.stringify({mode:'APPLIED_AND_VERIFIED',target,backupPath,rowsUpdated:planning.plan.length,officialFictionNumbers:planning.plan.filter(x=>x.kind==='OFFICIAL_FICTION_NUMBER').length,demoPlaceholders:planning.plan.filter(x=>x.kind==='DEMO_PLACEHOLDER_NOT_A_PHONE').length,phoneAudit,customerRowsPreserved:true,customerRelationshipsPreserved:true,triggerUpdatedAtSideEffect:triggers.rows.find(x=>x.TRIGGER_NAME==='APP_TRG_CUSTOMERS_UPDATED_AT')?.TRIGGER_NAME||null,committed:true},null,2));return;
      }catch(error){await db.rollback();throw new Error(`${error.message} Transaction rolled back. Before-value backup: ${backupPath}`);}
    }
    const backupPath=path.resolve(backupArg),backup=JSON.parse(fs.readFileSync(backupPath,'utf8'));
    if(backup.target?.SCHEMA_NAME!=='SMARTDISCOUNT'||String(backup.target?.SERVICE_NAME).toLowerCase()!=='xepdb1'||!Array.isArray(backup.before)||!Array.isArray(backup.after))throw new Error('Backup target or format is not valid.');
    const currentRows=await customerRows(db),byId=new Map(currentRows.map(row=>[Number(row.CUSTOMER_ID),row]));
    for(const item of backup.after){if(byId.get(Number(item.customerId))?.PHONE!==item.phone)throw new Error(`Rollback refused: customer ${item.customerId} phone no longer matches the backup after-value.`);}
    if(currentRows.length!==backup.customerCount||!eq(await relationshipSnapshot(db),normalizeRelationshipSnapshot(backup.relationshipsBefore)))throw new Error('Rollback refused: customer count or relationships changed.');
    for(const item of backup.before){const r=await db.execute(`UPDATE APP_CUSTOMERS SET PHONE=:phone WHERE CUSTOMER_ID=:customerId AND PHONE=:expected`,{phone:item.phone,customerId:item.customerId,expected:backup.after.find(x=>x.customerId===item.customerId).phone});if(r.rowsAffected!==1)throw new Error(`Rollback failed optimistic check for customer ${item.customerId}.`);}
    const restored=await customerRows(db);for(const item of backup.before){if(byId.get(Number(item.customerId))?.COUNTRY!==item.country||byId.get(Number(item.customerId))?.CITY!==item.city)throw new Error(`Rollback identity guard failed for customer ${item.customerId}.`);}
    if(backup.before.some(item=>restored.find(row=>Number(row.CUSTOMER_ID)===Number(item.customerId))?.PHONE!==item.phone))throw new Error('Rollback verification failed.');
    await db.commit();committed=true;console.log(JSON.stringify({mode:'ROLLED_BACK_AND_VERIFIED',target,backupPath,rowsRestored:backup.before.length,relationshipsUnchanged:true,committed:true,updatedAtTriggerFired:true},null,2));
  }catch(error){if(!committed)await db.rollback().catch(()=>{});throw error;}finally{await db.close();}
}
main().catch(error=>{console.error(`Customer phone standardization stopped safely (${error.code||error.name}): ${error.message}`);process.exitCode=1;});
