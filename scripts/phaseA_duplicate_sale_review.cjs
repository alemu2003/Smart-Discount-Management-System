// Read-only review of every source sale and its child/event associations.
const fs=require('node:fs'); const path=require('node:path');
const d=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../data/sdms-demo-data.json'),'utf8'));
const sales=[...d.sales].sort((a,b)=>a.saleId-b.saleId||a.clientTransactionId.localeCompare(b.clientTransactionId));
const groups=new Map(); for(const sale of sales){const k=String(sale.saleId);groups.set(k,[...(groups.get(k)||[]),sale]);}
let next=Math.max(...sales.map(x=>x.saleId));
const rows=sales.map(s=>{
 const siblings=groups.get(String(s.saleId));
 const rank=siblings.findIndex(x=>x.clientTransactionId===s.clientTransactionId);
 const targetSaleId=rank===0?s.saleId:++next;
 const detailIds=[...(s.detailIds||[])];
 const discounts=d.discountApplications.filter(x=>x.saleId===s.saleId&&x.customerId===s.customerId&&x.membershipId===s.membershipId&&x.demoSeed===s.demoSeed);
 const saleAudit=d.auditLog.filter(x=>x.tableName==='SDMS_SALES'&&x.rowKey===String(s.saleId)&&x.demoSeed===s.demoSeed&&x.actorUserId===s.cashierUserId);
 return {sourceSaleId:s.saleId,targetSaleId,clientTransactionId:s.clientTransactionId,receiptNumber:s.receiptNumber,demoSeed:s.demoSeed,
  saleDetailIds:detailIds,discountApplicationIds:discounts.map(x=>x.applicationId),auditIds:saleAudit.map(x=>x.auditId),
  payment:{paymentMethod:s.paymentMethod,amountReceived:s.amountReceived,changeAmount:s.changeAmount,currencyCode:s.currencyCode,status:s.status},
  associationReview:{detailCountMatches:detailIds.every(id=>d.saleDetails.some(x=>x.saleDetailId===id&&x.saleId===s.saleId)),discountMatchCount:discounts.length,auditMatchCount:saleAudit.length}};
});
const out={sourceSha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'../data/sdms-demo-data.json'))).digest('hex'),salesCount:rows.length,distinctTargetIds:new Set(rows.map(x=>x.targetSaleId)).size,duplicateSourceIds:[...groups].filter(([,v])=>v.length>1).map(([sourceSaleId,v])=>({sourceSaleId,count:v.length,transactions:v.map(x=>x.clientTransactionId)})),duplicateReceipts:[...new Map(rows.map(x=>[x.receiptNumber,rows.filter(y=>y.receiptNumber===x.receiptNumber).length])).entries()].filter(([,n])=>n>1).map(([receiptNumber,count])=>({receiptNumber,count})),associationIssueCount:rows.filter(x=>!x.associationReview.detailCountMatches||x.associationReview.discountMatchCount>1||x.associationReview.auditMatchCount>1).length,rows};
console.log(JSON.stringify(out,null,2));
