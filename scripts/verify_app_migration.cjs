// Read-only verification of the completed APP mock-data migration.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
require('dotenv').config({path:process.env.SDMS_ENV_FILE||path.resolve(__dirname,'../.env'),quiet:true});
const oracledb=require('oracledb');
const sourcePath=path.resolve(process.env.SDMS_MOCK_DATA_FILE||path.join(__dirname,'../data/sdms-demo-data.json'));
const raw=fs.readFileSync(sourcePath),data=JSON.parse(raw),hash=crypto.createHash('sha256').update(raw).digest('hex');
const approved='631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5';
const review=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../docs/SDMS_PHASE_A_SALE_ID_REVIEW_2026-12-11.json'),'utf8'));
const expected={APP_CATEGORIES:20,APP_CUSTOMERS:240,APP_PRODUCTS:240,APP_SUPPLIERS:0,APP_MEMBERSHIPS:240,APP_DISCOUNT_RULE_SETS:1,APP_DISCOUNT_RULES:5,APP_DISCOUNT_RULE_EXCLUSIONS:0,APP_SALES:323,APP_SALE_DETAILS:788,APP_DISCOUNT_APPLICATIONS:253,APP_PAYMENTS:323,APP_STOCK_MOVEMENTS:0,APP_AUDIT_LOG:324,APP_NOTIFICATIONS:0,APP_SYSTEM_SETTINGS:1,APP_MIGRATION_RUNS:1,APP_MIGRATION_ID_MAP:2758};
async function main(){
 if(hash!==approved||hash!==review.sourceSha256)throw Error('Source hash does not match the approved migration/review.');
 const c=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});
 try{
  const opts={outFormat:oracledb.OUT_FORMAT_OBJECT};
  const context=(await c.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`,{},opts)).rows[0];
  if(context.CURRENT_SCHEMA!=='SMARTDISCOUNT'||String(context.SERVICE_NAME).toLowerCase()!=='xepdb1')throw Error('Unexpected Oracle target.');
  const counts={};for(const table of Object.keys(expected))counts[table]=(await c.execute(`SELECT COUNT(*) N FROM ${table}`,{},opts)).rows[0].N;
  const run=(await c.execute(`SELECT RUN_ID,MIGRATION_NAME,SOURCE_SHA256,RUN_STATUS,DBMS_LOB.SUBSTR(ENTITY_COUNTS,4000,1) ENTITY_COUNTS,ERROR_SUMMARY FROM APP_MIGRATION_RUNS WHERE RUN_ID=1`,{},opts)).rows[0];
  const fks=(await c.execute(`SELECT CONSTRAINT_NAME,STATUS,VALIDATED FROM USER_CONSTRAINTS WHERE TABLE_NAME LIKE 'APP!_%' ESCAPE '!' AND CONSTRAINT_TYPE='R'`,{},opts)).rows;
  const txBinds=Object.fromEntries(data.sales.map((sale,i)=>[`tx${i}`,sale.clientTransactionId]));const txPlaceholders=data.sales.map((_,i)=>`:tx${i}`).join(',');
  const sales=(await c.execute(`SELECT SALE_ID,SOURCE_SALE_ID,RECEIPT_NUMBER,CLIENT_TRANSACTION_ID,SUBTOTAL,DISCOUNT_AMOUNT,TOTAL_AMOUNT FROM APP_SALES WHERE CLIENT_TRANSACTION_ID IN (${txPlaceholders}) ORDER BY CLIENT_TRANSACTION_ID`,txBinds,opts)).rows;
  const saleByTx=new Map(sales.map(x=>[x.CLIENT_TRANSACTION_ID,x]));
  if(saleByTx.size!==data.sales.length)throw Error('Sale client transaction IDs are missing or duplicated.');
  const mappings=[];for(const source of data.sales){const actual=saleByTx.get(source.clientTransactionId),expectedSale=review.rows.find(x=>x.clientTransactionId===source.clientTransactionId);if(!actual||!expectedSale||Number(actual.SALE_ID)!==Number(expectedSale.targetSaleId)||Number(actual.SOURCE_SALE_ID)!==Number(source.saleId)||actual.RECEIPT_NUMBER!==source.receiptNumber)throw Error(`Sale mapping mismatch for ${source.clientTransactionId}.`);mappings.push({sourceSaleId:source.saleId,targetSaleId:actual.SALE_ID,clientTransactionId:source.clientTransactionId});}
  const receipts=(await c.execute(`SELECT RECEIPT_NUMBER,COUNT(*) N FROM APP_SALES GROUP BY RECEIPT_NUMBER HAVING COUNT(*)>1 ORDER BY RECEIPT_NUMBER`,{},opts)).rows;
  const expectedReceipts=review.duplicateReceipts.map(x=>`${x.receiptNumber}:${x.count}`).sort();
  if(expectedReceipts.some(expectedPair=>!receipts.some(actual=>`${actual.RECEIPT_NUMBER}:${actual.N}`===expectedPair)))throw Error('An approved duplicate receipt pair is missing or has changed.');
  const relationChecks=(await c.execute(`SELECT 'DETAILS_WITHOUT_SALE' CHECK_NAME,COUNT(*) N FROM APP_SALE_DETAILS D LEFT JOIN APP_SALES S ON S.SALE_ID=D.SALE_ID WHERE S.SALE_ID IS NULL UNION ALL SELECT 'PAYMENTS_WITHOUT_SALE',COUNT(*) FROM APP_PAYMENTS P LEFT JOIN APP_SALES S ON S.SALE_ID=P.SALE_ID WHERE S.SALE_ID IS NULL UNION ALL SELECT 'SALES_WITHOUT_PAYMENT',COUNT(*) FROM APP_SALES S LEFT JOIN APP_PAYMENTS P ON P.SALE_ID=S.SALE_ID WHERE P.SALE_ID IS NULL UNION ALL SELECT 'DISCOUNTS_WITHOUT_SALE',COUNT(*) FROM APP_DISCOUNT_APPLICATIONS D LEFT JOIN APP_SALES S ON S.SALE_ID=D.SALE_ID WHERE S.SALE_ID IS NULL UNION ALL SELECT 'AUDITS_WITHOUT_SALE',COUNT(*) FROM APP_AUDIT_LOG A LEFT JOIN APP_SALES S ON S.SALE_ID=A.RELATED_SALE_ID WHERE A.TABLE_NAME='SDMS_SALES' AND S.SALE_ID IS NULL`,{},opts)).rows;
  const saleIds=sales.map(x=>Number(x.SALE_ID)),saleBinds=Object.fromEntries(saleIds.map((id,i)=>[`sale${i}`,id])),salePlaceholders=saleIds.map((_,i)=>`:sale${i}`).join(',');
  const totals=(await c.execute(`SELECT S.SALE_ID,S.SUBTOTAL,S.DISCOUNT_AMOUNT,S.TOTAL_AMOUNT,NVL(SUM(D.LINE_SUBTOTAL),0) LINE_SUBTOTAL,NVL(SUM(D.DISCOUNT_AMOUNT),0) LINE_DISCOUNT,NVL(SUM(D.LINE_TOTAL),0) LINE_TOTAL,COUNT(D.SALE_DETAIL_ID) DETAIL_COUNT FROM APP_SALES S LEFT JOIN APP_SALE_DETAILS D ON D.SALE_ID=S.SALE_ID WHERE S.SALE_ID IN (${salePlaceholders}) GROUP BY S.SALE_ID,S.SUBTOTAL,S.DISCOUNT_AMOUNT,S.TOTAL_AMOUNT`,saleBinds,opts)).rows;
  if(totals.some(x=>Number(x.DETAIL_COUNT)===0||Math.abs(Number(x.SUBTOTAL)-Number(x.LINE_SUBTOTAL))>.01||Math.abs(Number(x.DISCOUNT_AMOUNT)-Number(x.LINE_DISCOUNT))>.01||Math.abs(Number(x.TOTAL_AMOUNT)-Number(x.LINE_TOTAL))>.01))throw Error('One or more sale totals do not reconcile to details.');
  const payments=(await c.execute(`SELECT S.CLIENT_TRANSACTION_ID,P.SALE_ID,P.PAYMENT_METHOD,P.AMOUNT_RECEIVED,P.CHANGE_AMOUNT,P.CURRENCY_CODE,P.PAYMENT_STATUS FROM APP_PAYMENTS P JOIN APP_SALES S ON S.SALE_ID=P.SALE_ID WHERE S.SALE_ID IN (${salePlaceholders})`,saleBinds,opts)).rows;
  const paymentByTx=new Map(payments.map(x=>[x.CLIENT_TRANSACTION_ID,x]));if(paymentByTx.size!==data.sales.length)throw Error('Payment count or sale association is incorrect.');
  for(const s of data.sales){const p=paymentByTx.get(s.clientTransactionId),target=review.rows.find(x=>x.clientTransactionId===s.clientTransactionId)?.targetSaleId;if(!p||Number(p.SALE_ID)!==Number(target)||p.PAYMENT_METHOD!==s.paymentMethod||Math.abs(Number(p.AMOUNT_RECEIVED)-Number(s.amountReceived))>.005||Math.abs(Number(p.CHANGE_AMOUNT)-Number(s.changeAmount))>.005||String(p.CURRENCY_CODE).trim()!==s.currencyCode||p.PAYMENT_STATUS!==s.status)throw Error(`Payment association differs for ${s.clientTransactionId}.`);}
  const mapStats=(await c.execute(`SELECT COUNT(*) N,COUNT(DISTINCT SOURCE_ENTITY||':'||SOURCE_KEY) DISTINCT_SOURCE_KEYS,COUNT(DISTINCT TARGET_ENTITY||':'||TARGET_ID) DISTINCT_TARGETS FROM APP_MIGRATION_ID_MAP WHERE RUN_ID=1`,{},opts)).rows[0];
  const result={readOnly:true,context,sourceSha256:hash,run,counts,expected,foreignKeys:{count:fks.length,enabledValidated:fks.filter(x=>x.STATUS==='ENABLED'&&x.VALIDATED==='VALIDATED').length},maps:mapStats,duplicateReceiptPairs:receipts,saleMappingCount:mappings.length,duplicateSaleSourceIds:[201,202,203].map(id=>({sourceSaleId:id,mappings:mappings.filter(x=>Number(x.sourceSaleId)===id)})),relationshipChecks:relationChecks,totalsChecked:totals.length,paymentsChecked:payments.length,passed:run?.RUN_STATUS==='COMPLETED'&&run?.SOURCE_SHA256===hash&&fks.length===31&&fks.every(x=>x.STATUS==='ENABLED'&&x.VALIDATED==='VALIDATED')&&Object.entries(expected).every(([k,n])=>Number(counts[k])>=n)&&Number(mapStats.N)===2758&&Number(mapStats.DISTINCT_SOURCE_KEYS)===2758&&Number(mapStats.DISTINCT_TARGETS)===2758&&relationChecks.every(x=>Number(x.N)===0)};
  console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=1;
 }finally{await c.close();}
}
main().catch(e=>{console.error(`Read-only migration verification failed (${e.code||e.name}): ${e.message}`);process.exitCode=1;});
