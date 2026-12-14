// Install the case-insensitive email uniqueness guard after a read-only duplicate check.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const oracledb=require('oracledb');
async function main(){
 const db=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});
 try{
  const out={outFormat:oracledb.OUT_FORMAT_OBJECT};
  const target=(await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') S,SYS_CONTEXT('USERENV','SERVICE_NAME') P FROM DUAL`,{},out)).rows[0];
  if(target.S!=='SMARTDISCOUNT'||String(target.P).toLowerCase()!=='xepdb1')throw Error('Refusing to change an index outside SMARTDISCOUNT/XEPDB1.');
  const duplicate=(await db.execute(`SELECT COUNT(*) N FROM (SELECT LOWER(EMAIL) E FROM APP_CUSTOMERS WHERE EMAIL IS NOT NULL GROUP BY LOWER(EMAIL) HAVING COUNT(*)>1)`,{},out)).rows[0].N;
  if(Number(duplicate))throw Error(`Refusing index creation: ${duplicate} case-insensitive duplicate email groups exist.`);
  const existing=(await db.execute(`SELECT INDEX_NAME,UNIQUENESS,STATUS FROM USER_INDEXES WHERE INDEX_NAME='APP_UQ_CUSTOMER_EMAIL_CI'`,{},out)).rows[0];
  if(existing){if(existing.UNIQUENESS!=='UNIQUE'||existing.STATUS!=='VALID')throw Error('Index name already exists with an unexpected definition.');console.log(JSON.stringify({target:`${target.S}/${target.P}`,index:existing,created:false,emailsUnique:true}));return;}
  await db.execute(`CREATE UNIQUE INDEX APP_UQ_CUSTOMER_EMAIL_CI ON APP_CUSTOMERS (LOWER(EMAIL))`);
  const verified=(await db.execute(`SELECT INDEX_NAME,UNIQUENESS,STATUS FROM USER_INDEXES WHERE INDEX_NAME='APP_UQ_CUSTOMER_EMAIL_CI'`,{},out)).rows[0];
  if(!verified||verified.UNIQUENESS!=='UNIQUE'||verified.STATUS!=='VALID')throw Error('Created index did not validate as unique and valid.');
  console.log(JSON.stringify({target:`${target.S}/${target.P}`,index:verified,created:true,emailsUnique:true}));
 }finally{await db.close();}
}
main().catch(e=>{console.error(`Customer email uniqueness guard failed (${e.code||e.name}): ${e.message}`);process.exitCode=1;});
