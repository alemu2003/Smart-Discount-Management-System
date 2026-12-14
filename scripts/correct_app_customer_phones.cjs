// Transactional correction of invalid APP_CUSTOMERS phone values.
// Valid values are normalized to E.164; invalid values are cleared, never guessed.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs=require('node:fs');const path=require('node:path');const oracledb=require('oracledb');
const {parsePhoneNumberFromString}=require('libphonenumber-js/max');
const countries=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../backend/src/countries.json'),'utf8'));
const byName=new Map(countries.map(c=>[String(c.name).trim().toLowerCase(),c]));
async function main(){
 const db=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});
 let committed=false;
 try{
  const out={outFormat:oracledb.OUT_FORMAT_OBJECT};
  const ctx=(await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') S,SYS_CONTEXT('USERENV','SERVICE_NAME') P FROM DUAL`,{},out)).rows[0];
  if(ctx.S!=='SMARTDISCOUNT'||String(ctx.P).toLowerCase()!=='xepdb1')throw Error('Refusing correction outside SMARTDISCOUNT/XEPDB1.');
  const rows=(await db.execute(`SELECT CUSTOMER_ID,PHONE,COUNTRY FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID`,{},out)).rows;
  const customerIds=rows.map(r=>String(r.CUSTOMER_ID));
  const before=(await db.execute(`SELECT (SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID IS NOT NULL) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_SALES WHERE CUSTOMER_ID IS NOT NULL) SALES,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS WHERE CUSTOMER_ID IS NOT NULL) DISCOUNTS FROM DUAL`,{},out)).rows[0];
  const changes=[];
  for(const row of rows){
   const country=byName.get(String(row.COUNTRY||'').trim().toLowerCase());
   let parsed;try{parsed=row.PHONE?parsePhoneNumberFromString(String(row.PHONE).trim(),country?.code):null}catch{}
   if(!parsed||!parsed.isValid()||(country?.code&&parsed.country&&parsed.country!==country.code)){
    if(row.PHONE)changes.push({id:row.CUSTOMER_ID,value:null});
   }else if(parsed.format('E.164')!==String(row.PHONE).trim())changes.push({id:row.CUSTOMER_ID,value:parsed.format('E.164')});
  }
  await db.execute('SAVEPOINT customer_phone_correction');
  try{
   for(const change of changes)await db.execute(`UPDATE APP_CUSTOMERS SET PHONE=:phone,UPDATED_AT=SYSTIMESTAMP WHERE CUSTOMER_ID=:id`,{phone:change.value,id:change.id});
   const after=(await db.execute(`SELECT CUSTOMER_ID,PHONE,COUNTRY FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID`,{},out)).rows;
   if(after.length!==customerIds.length||after.some((r,i)=>String(r.CUSTOMER_ID)!==customerIds[i]))throw Error('Customer ID set changed during correction.');
   let badPhone=0;
   for(const row of after){if(!row.PHONE)continue;const country=byName.get(String(row.COUNTRY||'').trim().toLowerCase());let parsed;try{parsed=parsePhoneNumberFromString(String(row.PHONE),country?.code)}catch{}if(!parsed||!parsed.isValid()||parsed.format('E.164')!==row.PHONE||(country?.code&&parsed.country&&parsed.country!==country.code))badPhone++;}
   if(badPhone)throw Error(`Post-update validation found ${badPhone} invalid or noncanonical phones.`);
   const afterRefs=(await db.execute(`SELECT (SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID IS NOT NULL) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_SALES WHERE CUSTOMER_ID IS NOT NULL) SALES,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS WHERE CUSTOMER_ID IS NOT NULL) DISCOUNTS FROM DUAL`,{},out)).rows[0];
   if(JSON.stringify(Object.values(before))!==JSON.stringify(Object.values(afterRefs)))throw Error('Customer relationship reference counts changed.');
   const emailAudit=(await db.execute(`SELECT COUNT(*) TOTAL,COUNT(EMAIL) EMAILS,COUNT(DISTINCT LOWER(EMAIL)) UNIQUE_EMAILS FROM APP_CUSTOMERS`,{},out)).rows[0];
   if(emailAudit.TOTAL!==after.length||emailAudit.EMAILS!==emailAudit.UNIQUE_EMAILS)throw Error('Email completeness or uniqueness validation failed.');
   await db.commit();committed=true;
   console.log(JSON.stringify({target:`${ctx.S}/${ctx.P}`,customersReviewed:rows.length,phoneRowsChanged:changes.length,invalidPhoneValuesCleared:changes.filter(x=>x.value===null).length,validPhoneValuesNormalized:changes.filter(x=>x.value!==null).length,invalidPhonesAfter:badPhone,emailRows:emailAudit.EMAILS,uniqueEmails:emailAudit.UNIQUE_EMAILS,customerIdsPreserved:true,relationshipCountsPreserved:true,committed:true},null,2));
  }catch(error){await db.rollback();throw error;}
 }finally{if(!committed)await db.rollback().catch(()=>{});await db.close();}
}
main().catch(e=>{console.error(`Customer phone correction rolled back (${e.code||e.name}): ${e.message}`);process.exitCode=1;});
