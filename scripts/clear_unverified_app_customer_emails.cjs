// Clear reserved example.test addresses from operational customers; do not synthesize contacts.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const oracledb=require('oracledb');
async function main(){
 const db=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});let committed=false;
 try{
  const out={outFormat:oracledb.OUT_FORMAT_OBJECT};
  const target=(await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') S,SYS_CONTEXT('USERENV','SERVICE_NAME') P FROM DUAL`,{},out)).rows[0];
  if(target.S!=='SMARTDISCOUNT'||String(target.P).toLowerCase()!=='xepdb1')throw Error('Refusing correction outside SMARTDISCOUNT/XEPDB1.');
  const rows=(await db.execute(`SELECT CUSTOMER_ID,EMAIL FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID`,{},out)).rows;
  const contacts=rows.filter(r=>r.EMAIL!=null);
  if(contacts.some(r=>!String(r.EMAIL).trim().toLowerCase().endsWith('@example.test')))throw Error('Refusing correction because a non-example.test address exists; review it individually.');
  const ids=rows.map(r=>String(r.CUSTOMER_ID));
  const refs=(await db.execute(`SELECT (SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID IS NOT NULL) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_SALES WHERE CUSTOMER_ID IS NOT NULL) SALES,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS WHERE CUSTOMER_ID IS NOT NULL) DISCOUNTS FROM DUAL`,{},out)).rows[0];
  await db.execute('SAVEPOINT clear_sample_emails');
  try{
   const result=await db.execute(`UPDATE APP_CUSTOMERS SET EMAIL=NULL,UPDATED_AT=SYSTIMESTAMP WHERE LOWER(EMAIL) LIKE '%@example.test'`);
   if(result.rowsAffected!==contacts.length)throw Error('Updated row count does not match the preflight email count.');
   const after=(await db.execute(`SELECT CUSTOMER_ID,EMAIL FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID`,{},out)).rows;
   if(after.length!==ids.length||after.some((r,i)=>String(r.CUSTOMER_ID)!==ids[i]))throw Error('Customer ID set changed.');
   if(after.some(r=>r.EMAIL!=null))throw Error('Some sample emails remain after correction.');
   const refsAfter=(await db.execute(`SELECT (SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID IS NOT NULL) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_SALES WHERE CUSTOMER_ID IS NOT NULL) SALES,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS WHERE CUSTOMER_ID IS NOT NULL) DISCOUNTS FROM DUAL`,{},out)).rows[0];
   if(JSON.stringify(Object.values(refs))!==JSON.stringify(Object.values(refsAfter)))throw Error('Customer relationship reference counts changed.');
   await db.commit();committed=true;
   console.log(JSON.stringify({target:`${target.S}/${target.P}`,customersReviewed:rows.length,unverifiedExampleEmailsCleared:result.rowsAffected,emailsPendingVerification:after.filter(r=>r.EMAIL==null).length,customerIdsPreserved:true,relationshipCountsPreserved:true,committed:true}));
  }catch(e){await db.rollback();throw e;}
 }finally{if(!committed)await db.rollback().catch(()=>{});await db.close();}
}
main().catch(e=>{console.error(`Customer email correction rolled back (${e.code||e.name}): ${e.message}`);process.exitCode=1;});
