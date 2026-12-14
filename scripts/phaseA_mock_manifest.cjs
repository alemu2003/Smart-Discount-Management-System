// Read-only source manifest and integrity check for Phase A.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sourcePath = path.resolve(process.env.SDMS_MOCK_DATA_FILE || path.join(__dirname, '../data/sdms-demo-data.json'));
const raw = fs.readFileSync(sourcePath);
const data = JSON.parse(raw);
const entities = ['shops','users','categories','products','customers','memberships','rulesets','rules','exclusions','sales','saleDetails','discountApplications','auditLog','settings'];
const idFields = {shops:'shopId',categories:'categoryId',products:'catalogProductId',customers:'customerId',memberships:'membershipId',rulesets:'ruleSetId',rules:'ruleId',sales:'saleId',saleDetails:'saleDetailId',discountApplications:'applicationId',auditLog:'auditId'};
const duplicateValues = (rows, field) => {
  const values = new Map();
  for (const row of rows) { const value = row[field]; values.set(value, (values.get(value) || 0) + 1); }
  return [...values].filter(([, count]) => count > 1).map(([value, count]) => ({value, count}));
};
const duplicateComposite = (rows, fields) => {
  const counts=new Map(); for(const row of rows){const key=fields.map(field=>row[field]).join('|');counts.set(key,(counts.get(key)||0)+1);}
  return [...counts].filter(([,count])=>count>1).map(([value,count])=>({value,count}));
};
const maxLength = (rows, field) => Math.max(0,...rows.map(row=>String(row[field]??'').length));
const idStats = Object.fromEntries(Object.entries(idFields).map(([entity, field]) => {
  const rows = data[entity] || [], ids = rows.map(row => row[field]);
  return [entity, {count:rows.length,min:ids.length?Math.min(...ids):null,max:ids.length?Math.max(...ids):null,duplicateIds:duplicateValues(rows,field)}];
}));
const shops = new Set(data.shops.map(row => row.shopId));
const users = new Set(data.users.map(row => row.userId));
const customers = new Set(data.customers.map(row => row.customerId));
const categories = new Set(data.categories.map(row => row.categoryId));
const products = new Set(data.products.map(row => row.catalogProductId));
const memberships = new Set(data.memberships.map(row => row.membershipId));
const rulesets = new Set(data.rulesets.map(row => row.ruleSetId));
const sales = new Set(data.sales.map(row => row.saleId));
const broken = [];
for (const row of data.products) if (!shops.has(row.shopId) || !categories.has(row.categoryId)) broken.push({entity:'products',id:row.catalogProductId});
for (const row of data.memberships) if (!customers.has(row.customerId) || !shops.has(row.shopId)) broken.push({entity:'memberships',id:row.membershipId});
for (const row of data.sales) if (!shops.has(row.shopId) || !users.has(row.cashierUserId) || row.customerId && !customers.has(row.customerId) || row.membershipId && !memberships.has(row.membershipId) || row.ruleSetId && !rulesets.has(row.ruleSetId)) broken.push({entity:'sales',id:row.clientTransactionId});
for (const row of data.saleDetails) if (!products.has(row.catalogProductId)) broken.push({entity:'saleDetails',id:row.saleDetailId});
for (const row of data.discountApplications) if (!sales.has(row.saleId) || !customers.has(row.customerId) || !memberships.has(row.membershipId) || !rulesets.has(row.ruleSetId)) broken.push({entity:'discountApplications',id:row.applicationId});
const detailClaims = new Map();
for (const sale of data.sales) for (const detailId of sale.detailIds || []) detailClaims.set(detailId, (detailClaims.get(detailId) || 0) + 1);
const detailOwnerIssues = {
  missing: data.sales.reduce((count,sale)=>count+(sale.detailIds||[]).filter(id=>!data.saleDetails.some(detail=>detail.saleDetailId===id)).length,0),
  unclaimed: data.saleDetails.filter(detail=>!detailClaims.has(detail.saleDetailId)).length,
  multiplyClaimed: [...detailClaims.values()].filter(count=>count!==1).length
};
const totalsMismatches=[];
for (const sale of data.sales) {
  const lines=(sale.detailIds||[]).map(id=>data.saleDetails.find(detail=>detail.saleDetailId===id)).filter(Boolean);
  const sum=field=>Math.round(lines.reduce((value,line)=>value+Number(line[field]||0),0)*100)/100;
  if (Math.abs(sum('lineSubtotal')-sale.subtotal)>.01 || Math.abs(sum('discountAmount')-sale.discountAmount)>.01 || Math.abs(sum('lineTotal')-sale.totalAmount)>.01) totalsMismatches.push(sale.clientTransactionId);
}
const result = {
  sourceFile:path.relative(path.resolve(__dirname,'..'),sourcePath),sha256:crypto.createHash('sha256').update(raw).digest('hex'),
  metadata:data.metadata,counts:Object.fromEntries(entities.map(entity=>[entity,data[entity]?.length||0])),idStats,
  uniqueness:{categoryNames:duplicateValues(data.categories,'name'),customerCodes:duplicateValues(data.customers,'customerCode'),customerEmails:duplicateValues(data.customers,'email'),customerPhones:duplicateValues(data.customers,'phone'),membershipNumbers:duplicateValues(data.memberships,'membershipNumber'),ruleSetSequence:duplicateComposite(data.rules,['ruleSetId','sequence']),productSkus:duplicateValues(data.products,'sku'),productBarcodes:duplicateValues(data.products,'barcode'),saleClientTransactionIds:duplicateValues(data.sales,'clientTransactionId'),saleReceipts:duplicateValues(data.sales,'receiptNumber')},
  maxFieldLengths:{customerCode:maxLength(data.customers,'customerCode'),customerFirstName:maxLength(data.customers,'firstName'),customerLastName:maxLength(data.customers,'lastName'),customerFullName:maxLength(data.customers,'fullName'),phone:maxLength(data.customers,'phone'),email:maxLength(data.customers,'email'),country:maxLength(data.customers,'country'),city:maxLength(data.customers,'city'),address:maxLength(data.customers,'address'),sku:maxLength(data.products,'sku'),barcode:maxLength(data.products,'barcode'),productName:maxLength(data.products,'productName'),description:maxLength(data.products,'description'),membershipNumber:maxLength(data.memberships,'membershipNumber'),receiptNumber:maxLength(data.sales,'receiptNumber'),clientTransactionId:maxLength(data.sales,'clientTransactionId'),cashierName:maxLength(data.sales,'cashierName'),auditRowKey:maxLength(data.auditLog,'rowKey'),settingKey:maxLength(Array.isArray(data.settings)?data.settings:Object.entries(data.settings||{}).map(([settingKey])=>({settingKey})),'settingKey')},
  salesByStatus:Object.fromEntries([...new Set(data.sales.map(sale=>sale.status))].map(status=>[status,data.sales.filter(sale=>sale.status===status).length])),
  references:{brokenCount:broken.length,broken,detailOwnerIssues},totalsMismatches,
  externalReferences:{shopIds:[...new Set(data.shops.map(row=>row.shopId))],cashierAndAuditUserIds:[...new Set([...data.sales.map(row=>row.cashierUserId),...data.auditLog.map(row=>row.actorUserId)].filter(Boolean))]},
  staleNextIds:Object.fromEntries(Object.entries(idFields).filter(([entity,field])=>Number(data.nextIds?.[entity.replace(/s$/,'')])<Math.max(...data[entity].map(row=>row[field]))).map(([entity,field])=>[entity,{next:data.nextIds?.[entity.replace(/s$/,'')],max:Math.max(...data[entity].map(row=>row[field]))}]))
};
console.log(JSON.stringify(result,null,2));
