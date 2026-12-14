// Reversible, APP-only standardization for rows explicitly flagged DEMO_SEED='Y'.
require('dotenv').config({path:process.env.SDMS_ENV_FILE||require('node:path').resolve(__dirname,'../.env'),quiet:true});
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const oracledb=require('oracledb');
const countryRows=require('../backend/src/countries.json');const seedPhones=require('../backend/src/seed-phone-numbers.json');
const {parsePhoneNumberFromString}=require('libphonenumber-js/max');
const {uniqueSampleCustomers,productDisplayName}=require('./lib/sampleMasterData.cjs');
const out={outFormat:oracledb.OUT_FORMAT_OBJECT};const backupRoot=path.resolve(__dirname,'../data');
function customerRefs(row){return ['MEMBERSHIPS','SALES','DISCOUNTS'].map(k=>Number(row[k]||0))}
async function refs(db){return (await db.execute(`SELECT (SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID IS NOT NULL) MEMBERSHIPS,(SELECT COUNT(*) FROM APP_SALES WHERE CUSTOMER_ID IS NOT NULL) SALES,(SELECT COUNT(*) FROM APP_DISCOUNT_APPLICATIONS WHERE CUSTOMER_ID IS NOT NULL) DISCOUNTS FROM DUAL`,{},out)).rows[0]}
async function counts(db){return (await db.execute(`SELECT (SELECT COUNT(*) FROM APP_CUSTOMERS) CUSTOMERS,(SELECT COUNT(*) FROM APP_PRODUCTS) PRODUCTS,(SELECT COUNT(*) FROM APP_SALE_DETAILS) DETAILS,(SELECT COUNT(*) FROM APP_STOCK_MOVEMENTS) MOVEMENTS,(SELECT COUNT(*) FROM APP_DISCOUNT_RULE_EXCLUSIONS) EXCLUSIONS FROM DUAL`,{},out)).rows[0]}
async function loadMasters(db){
 const [customers,products,categories,users,shops,detailSnapshots]=await Promise.all([
  db.execute(`SELECT CUSTOMER_ID,FIRST_NAME,LAST_NAME,FULL_NAME,EMAIL,PHONE,COUNTRY,DEMO_SEED FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID`,{},out),
  db.execute(`SELECT CATALOG_PRODUCT_ID,PRODUCT_NAME,DEPARTMENT,COMMODITY,DESCRIPTION,UNIT_OF_MEASURE,BRAND,CATEGORY_ID,SHOP_ID,SKU,BARCODE,UNIT_PRICE,COST_PRICE,STOCK_QUANTITY,REORDER_LEVEL,TRACK_INVENTORY,STATUS,DEMO_SEED FROM APP_PRODUCTS ORDER BY CATALOG_PRODUCT_ID`,{},out),
  db.execute(`SELECT CATEGORY_ID,NAME,DESCRIPTION,STATUS FROM APP_CATEGORIES ORDER BY CATEGORY_ID`,{},out),
  db.execute(`SELECT USER_ID,ROLE_ID,SHOP_ID,USERNAME,STATUS FROM SDMS_USERS ORDER BY USER_ID`,{},out),
  db.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,STATUS FROM SDMS_SHOPS ORDER BY SHOP_ID`,{},out),
  db.execute(`SELECT SALE_DETAIL_ID,PRODUCT_NAME_SNAPSHOT FROM APP_SALE_DETAILS ORDER BY SALE_DETAIL_ID`,{},out)
 ]);return {customers:customers.rows,products:products.rows,categories:categories.rows,users:users.rows,shops:shops.rows,detailSnapshots:detailSnapshots.rows};
}
function checkRows(target){
 if(target.customers.length!==240||target.customers.some(x=>x.DEMO_SEED!=='Y'))throw Error('Refusing: every target customer must be one of the 240 explicitly seeded demo customers.');
 if(target.products.length!==240||target.products.some(x=>x.DEMO_SEED!=='Y'))throw Error('Refusing: every target product must be one of the 240 explicitly seeded demo products.');
 if(target.customers.some(x=>x.EMAIL!=null))throw Error('Refusing: a customer email is already present; preserve and verify non-placeholder addresses before continuing.');
 if(target.products.some(x=>!x.COMMODITY||!x.UNIT_OF_MEASURE||!x.DESCRIPTION))throw Error('Refusing: some products lack source fields needed to create an English display label.');
 const seeds=new Set(Object.values(seedPhones).flat());const byName=new Map(countryRows.map(x=>[x.name.toLowerCase(),x.code]));
 for(const row of target.customers){if(!row.PHONE)continue;if(!seeds.has(String(row.PHONE)))throw Error('Refusing: a retained customer phone is not present in the approved fictional sample-phone source.');let parsed;try{parsed=parsePhoneNumberFromString(String(row.PHONE),byName.get(String(row.COUNTRY||'').toLowerCase()))}catch{}if(!parsed||!parsed.isValid()||parsed.format('E.164')!==row.PHONE)throw Error('Refusing: a retained sample phone failed its country-aware E.164 validation.');}
 if(target.categories.some(row=>!row.NAME||!row.DESCRIPTION))throw Error('Refusing: category source descriptions are incomplete.');
}
async function main(){
 const db=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});let committed=false,backupPath=null;
 try{
  const context=(await db.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') S,SYS_CONTEXT('USERENV','SERVICE_NAME') P FROM DUAL`,{},out)).rows[0];if(context.S!=='SMARTDISCOUNT'||String(context.P).toLowerCase()!=='xepdb1')throw Error('Refusing to change a database other than SMARTDISCOUNT/XEPDB1.');
  if(process.argv.includes('--rollback')){
   const arg=process.argv[process.argv.indexOf('--rollback')+1];if(!arg)throw Error('Pass a backup JSON path after --rollback.');backupPath=path.resolve(arg);if(path.dirname(backupPath)!==backupRoot||!path.basename(backupPath).startsWith('sdms-master-standardization-backup-'))throw Error('Rollback backup must be an SDMS master standardization backup inside data/.');
   const backup=JSON.parse(fs.readFileSync(backupPath,'utf8')),current=await loadMasters(db);if(backup.target!=='SMARTDISCOUNT/XEPDB1')throw Error('Backup target mismatch.');
   const byCustomer=new Map(current.customers.map(x=>[String(x.CUSTOMER_ID),x])),byProduct=new Map(current.products.map(x=>[String(x.CATALOG_PRODUCT_ID),x]));
   for(const x of backup.customers){const r=byCustomer.get(String(x.id));if(!r||r.FULL_NAME!==x.after.fullName||r.EMAIL!==x.after.email||r.PHONE!==x.before.phone)throw Error('Rollback stopped: customer state no longer matches the saved standardization output.');}
   for(const x of backup.products){const r=byProduct.get(String(x.id));if(!r||r.PRODUCT_NAME!==x.after.productName)throw Error('Rollback stopped: product state no longer matches the saved standardization output.');}
   const beforeRefs=await refs(db),beforeCounts=await counts(db);await db.execute('SAVEPOINT sample_master_rollback');
   try{for(const x of backup.customers)await db.execute(`UPDATE APP_CUSTOMERS SET FIRST_NAME=:firstName,LAST_NAME=:lastName,FULL_NAME=:fullName,EMAIL=:email,UPDATED_AT=SYSTIMESTAMP WHERE CUSTOMER_ID=:id`,{id:x.id,firstName:x.before.firstName,lastName:x.before.lastName,fullName:x.before.fullName,email:x.before.email});for(const x of backup.products)await db.execute(`UPDATE APP_PRODUCTS SET PRODUCT_NAME=:name,UPDATED_AT=SYSTIMESTAMP WHERE CATALOG_PRODUCT_ID=:id`,{id:x.id,name:x.before.productName});
    const after=await loadMasters(db),r=await refs(db),c=await counts(db);if(after.customers.length!==byCustomer.size||after.products.length!==byProduct.size||after.customers.some(x=>x.DEMO_SEED!=='Y')||after.products.some(x=>x.DEMO_SEED!=='Y'))throw Error('Rollback validation failed: master row identity/counts changed.');if(JSON.stringify(customerRefs(beforeRefs))!==JSON.stringify(customerRefs(r))||JSON.stringify(Object.values(beforeCounts))!==JSON.stringify(Object.values(c)))throw Error('Rollback validation failed: relationship or table counts changed.');
    await db.commit();committed=true;console.log(JSON.stringify({action:'rollback',customersRestored:backup.customers.length,productsRestored:backup.products.length,customerIdsPreserved:true,productIdsPreserved:true,relationshipCountsPreserved:true,historicalSaleSnapshotsPreserved:true,committed:true}));
   }catch(e){await db.rollback();throw e;}return;
  }
  const before=await loadMasters(db);checkRows(before);
  if(before.categories.length!==20||before.categories.some(x=>/[\u0400-\u04FF]/.test(x.NAME)))throw Error('Refusing: category set is not the reviewed English seed set.');
  const customers=uniqueSampleCustomers(before.customers.length,[]);const plannedCustomers=before.customers.map((row,i)=>({row,next:customers[i]}));const plannedProducts=before.products.map(row=>({row,name:productDisplayName(row.COMMODITY,row.UNIT_OF_MEASURE)}));
  if(new Set(customers.map(x=>x.email.toLowerCase())).size!==customers.length||customers.some(x=>!['gmail.com','yahoo.com'].includes(x.email.split('@')[1])))throw Error('Generated sample emails are not unique or use an unapproved domain.');
  const customerIds=before.customers.map(x=>String(x.CUSTOMER_ID)),productIds=before.products.map(x=>String(x.CATALOG_PRODUCT_ID)),beforeRefs=await refs(db),beforeCounts=await counts(db);
  const timestamp=new Date().toISOString().replace(/[-:.TZ]/g,'').slice(0,14),backup={version:1,target:'SMARTDISCOUNT/XEPDB1',createdAt:new Date().toISOString(),customers:plannedCustomers.map(({row,next})=>({id:row.CUSTOMER_ID,before:{firstName:row.FIRST_NAME,lastName:row.LAST_NAME,fullName:row.FULL_NAME,email:row.EMAIL,phone:row.PHONE},after:{firstName:next.firstName,lastName:next.lastName,fullName:next.fullName,email:next.email}})),products:plannedProducts.map(({row,name})=>({id:row.CATALOG_PRODUCT_ID,before:{productName:row.PRODUCT_NAME},after:{productName:name}}))};
  fs.mkdirSync(backupRoot,{recursive:true});backupPath=path.join(backupRoot,`sdms-master-standardization-backup-${timestamp}-${crypto.randomUUID().slice(0,8)}.json`);fs.writeFileSync(backupPath,JSON.stringify(backup,null,2),{flag:'wx'});
  await db.execute('SAVEPOINT sample_master_standardization');
  try{
   for(const {row,next} of plannedCustomers)await db.execute(`UPDATE APP_CUSTOMERS SET FIRST_NAME=:firstName,LAST_NAME=:lastName,FULL_NAME=:fullName,EMAIL=:email,UPDATED_AT=SYSTIMESTAMP WHERE CUSTOMER_ID=:id AND DEMO_SEED='Y'`,{id:row.CUSTOMER_ID,firstName:next.firstName,lastName:next.lastName,fullName:next.fullName,email:next.email});
   for(const {row,name} of plannedProducts)await db.execute(`UPDATE APP_PRODUCTS SET PRODUCT_NAME=:name,UPDATED_AT=SYSTIMESTAMP WHERE CATALOG_PRODUCT_ID=:id AND DEMO_SEED='Y'`,{id:row.CATALOG_PRODUCT_ID,name});
   const after=await loadMasters(db),afterRefs=await refs(db),afterCounts=await counts(db);if(after.customers.length!==customerIds.length||after.customers.some((x,i)=>String(x.CUSTOMER_ID)!==customerIds[i]))throw Error('Customer ID set changed.');if(after.products.length!==productIds.length||after.products.some((x,i)=>String(x.CATALOG_PRODUCT_ID)!==productIds[i]))throw Error('Product ID set changed.');
   if(after.customers.some((x,i)=>x.FULL_NAME!==customers[i].fullName||x.FIRST_NAME!==customers[i].firstName||x.LAST_NAME!==customers[i].lastName||x.EMAIL!==customers[i].email||x.PHONE!==before.customers[i].PHONE))throw Error('Customer contact/name verification failed.');
   const emailSet=new Set(after.customers.map(x=>String(x.EMAIL).toLowerCase()));if(emailSet.size!==after.customers.length||after.customers.some(x=>!/^.+@(?:gmail\.com|yahoo\.com)$/.test(x.EMAIL)))throw Error('Customer email uniqueness or domain verification failed.');
   if(after.products.some((x,i)=>x.PRODUCT_NAME!==plannedProducts[i].name||x.BRAND!==before.products[i].BRAND||x.COMMODITY!==before.products[i].COMMODITY||x.UNIT_OF_MEASURE!==before.products[i].UNIT_OF_MEASURE||x.CATEGORY_ID!==before.products[i].CATEGORY_ID||x.SHOP_ID!==before.products[i].SHOP_ID||x.SKU!==before.products[i].SKU||x.BARCODE!==before.products[i].BARCODE||x.UNIT_PRICE!==before.products[i].UNIT_PRICE||x.COST_PRICE!==before.products[i].COST_PRICE||x.STOCK_QUANTITY!==before.products[i].STOCK_QUANTITY||x.REORDER_LEVEL!==before.products[i].REORDER_LEVEL))throw Error('Product relationship, code, price, stock, or identity verification failed.');
   if(JSON.stringify(customerRefs(beforeRefs))!==JSON.stringify(customerRefs(afterRefs))||JSON.stringify(Object.values(beforeCounts))!==JSON.stringify(Object.values(afterCounts)))throw Error('Customer/product relationship or operational table counts changed.');
   if(JSON.stringify(before.categories)!==JSON.stringify(after.categories)||JSON.stringify(before.users)!==JSON.stringify(after.users)||JSON.stringify(before.shops)!==JSON.stringify(after.shops)||JSON.stringify(before.detailSnapshots)!==JSON.stringify(after.detailSnapshots))throw Error('Category, authentication, shop, or historical sale snapshot data changed.');
   await db.commit();committed=true;
   const phoneNonNull=after.customers.filter(x=>x.PHONE).length;console.log(JSON.stringify({action:'standardize',target:`${context.S}/${context.P}`,customersReviewed:before.customers.length,customerNamesAndEmailsUpdated:plannedCustomers.length,englishSampleNames:customers.filter(x=>x.locale==='English').length,frenchSampleNames:customers.filter(x=>x.locale==='French').length,generatedUnverifiedEmails:customers.length,domains:['gmail.com','yahoo.com'],samplePhonesRetained:phoneNonNull,phonesPendingVerification:after.customers.length-phoneNonNull,productNamesReviewed:before.products.length,productDisplayNamesUpdated:plannedProducts.filter(x=>x.name!==x.row.PRODUCT_NAME).length,productNameSetSize:new Set(plannedProducts.map(x=>x.name)).size,brandsAndProductSpecsPreserved:true,categoryNamesChanged:0,userDisplayNamesChanged:0,authenticationAndShopDataPreserved:true,foreignKeyAndRowCountsPreserved:true,historicalSaleSnapshotsPreserved:true,rollbackBackup:path.relative(path.resolve(__dirname,'..'),backupPath).replaceAll('\\','/'),committed:true}));
  }catch(e){await db.rollback();try{fs.unlinkSync(backupPath)}catch{}throw e;}
 }finally{if(!committed)await db.rollback().catch(()=>{});await db.close();}
}
main().catch(e=>{console.error(`Sample master-data standardization stopped safely (${e.code||e.name}): ${e.message}`);process.exitCode=1;});
