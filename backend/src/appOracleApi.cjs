const crypto = require('node:crypto');
const {parsePhoneNumberFromString}=require('libphonenumber-js/max');
const { normalizeCustomerPhone } = require('./customerPhone.cjs');
const customerCountryRows=require('./countries.json');
const customerCountryByName=new Map(customerCountryRows.map(row=>[String(row.name).trim().toLowerCase(),row]));
const POLICY = Object.freeze([
  { sequence: 1, min: 0, max: 5, percent: 0 },
  { sequence: 2, min: 6, max: 11, percent: 1 },
  { sequence: 3, min: 12, max: 23, percent: 2 },
  { sequence: 4, min: 24, max: 35, percent: 3 },
  { sequence: 5, min: 36, max: 999, percent: 4 }
]);

const ROLES = new Set(['CENTRAL_ADMIN', 'SHOP_MANAGER', 'CASHIER']);
const ALLOWED_REPORTS = {
  CENTRAL_ADMIN: new Set(['sales','discounts','memberships','customers','products','shops','cashiers','payments']),
  SHOP_MANAGER: new Set(['sales','discounts','memberships','customers','products','shops','cashiers','payments']),
  CASHIER: new Set(['sales','payments'])
};
const out = { outFormat: require('oracledb').OUT_FORMAT_OBJECT };
const n = value => Number(value ?? 0);
const dateOnly = value => value ? new Date(value).toISOString().slice(0,10) : null;
const intParam = (value, fallback, min=1, max=500) => Math.min(max,Math.max(min,Number.isInteger(Number(value))?Number(value):fallback));
const today = () => new Date().toISOString().slice(0,10);
const round2 = value => Math.round((Number(value)+Number.EPSILON)*100)/100;

function routeKind(path, method) {
  if (path==='/admin/dashboard'&&method==='GET') return 'admin-dashboard';
  if (path==='/dashboard'&&method==='GET') return 'shop-dashboard';
  if (path==='/analytics'&&method==='GET') return 'analytics';
  if (path==='/reports'&&method==='GET') return 'reports';
  if (path==='/settings'&&['GET','PUT','POST'].includes(method)) return 'settings';
  if (path==='/notifications'&&method==='GET') return 'notifications';
  if (/^\/notifications\/\d+$/.test(path)&&method==='PUT') return 'notification-read';
  if (path==='/admin/audit'&&method==='GET') return 'audit-list';
  if (path==='/admin/stock-movements'&&method==='GET') return 'stock-list';
  if (path==='/admin/payments'&&method==='GET') return 'payment-list';
  if (path==='/admin/shops'&&method==='GET') return 'shops-list';
  if (path==='/admin/shops'&&method==='POST') return 'shops-write';
  if (/^\/admin\/shops\/\d+$/.test(path)&&method==='GET') return 'shops-detail';
  if (/^\/admin\/shops\/\d+$/.test(path)&&['PUT','PATCH','DELETE'].includes(method)) return 'shops-write';
  if (/^\/admin\/shops\/\d+\/status$/.test(path)&&method==='PATCH') return 'shops-write';
  if (path==='/admin/sales'&&method==='GET') return 'sales';
  if (path==='/admin/categories'&&['GET','POST','PUT'].includes(method)||/^\/admin\/categories\/\d+$/.test(path)) return 'categories';
  if (path==='/admin/catalog-products'&&['GET','POST'].includes(method)||/^\/admin\/catalog-products\/\d+$/.test(path)) return 'catalog-products';
  if (path==='/admin/customers'&&['GET','POST'].includes(method)||/^\/admin\/customers\/\d+$/.test(path)) return 'customers';
  if (path==='/admin/memberships'&&['GET','POST'].includes(method)||/^\/admin\/memberships\/\d+$/.test(path)) return 'memberships';
  if (path==='/admin/discount-rule-sets'&&['GET','POST'].includes(method)||/^\/admin\/discount-rule-sets\/\d+$/.test(path)) return 'discount-sets';
  if (path==='/admin/discount-rules'&&method==='GET'||/^\/admin\/discount-rules\/\d+$/.test(path)) return 'discount-rules';
  if (/^\/shop\/resources\/[a-z-]+(?:\/\d+)?$/.test(path)) return 'shop-resource';
  if (path==='/shop/sales/quote'&&method==='POST') return 'sale-quote';
  if (path==='/shop/sales'&&method==='POST') return 'sale-create';
  return null;
}

function createAppOracleHandler({pool,authenticateToken,mode}) {
  return function appOracleHandler(req,res,next) {
    if (mode!=='ORACLE') return next();
    const kind=routeKind(req.path,req.method);
    if (!kind) return next();
    return authenticateToken(req,res,()=>handle(kind,req,res,pool).catch(error=>{
      console.error(`APP Oracle ${kind} failed:`,kind.startsWith('shops-')?(error.code||'SHOP_OPERATION_FAILED'):error.message);
      if (res.headersSent) return;
      if (error.status) return res.status(error.status).json({message:error.message});
      if (error.errorNum===1) return res.status(409).json({message:kind==='shops-write'?'That shop code is already in use. Choose a different code.':'A record with the same unique value already exists.'});
      if (error.errorNum===2292&&kind==='shops-write') return res.status(409).json({message:'Shop cannot be permanently deleted because related users or operational records still reference it. Deactivate it to preserve its history.'});
      if (error.errorNum===2291||error.errorNum===2292) return res.status(409).json({message:'The selected related record is unavailable or still in use.'});
      if (/^(?:NJS-|DPI-|ORA-(?:01012|03113|03114|12154|12170|12514|12541|12543|12545))/.test(String(error.code||''))) return res.status(503).json({message:'Oracle database connection is unavailable. Check the server connection and try again.'});
      if (kind==='sale-quote'&&error.errorNum>=20310&&error.errorNum<=20315) return res.status(409).json({message:'Oracle could not resolve a valid active membership discount policy for this shop. Ask an authorized manager to review the rule set.'});
      if (error.errorNum>=20201&&error.errorNum<=20299) return res.status(400).json({message:error.message.replace(/^ORA-\d+:\s*/, '')});
      return res.status(500).json({message:'Oracle could not complete the operational request.'});
    }));
  };
}

function fail(status,message){const e=new Error(message);e.status=status;throw e;}
function needAdmin(user){if(user.ROLE_CODE!=='CENTRAL_ADMIN')fail(403,'Only Central Admin can manage this resource.');}
function appScope(user,requestedShopId){
  if(!ROLES.has(user.ROLE_CODE))fail(403,'This role cannot access operational data.');
  if(user.ROLE_CODE==='CENTRAL_ADMIN'){
    if(requestedShopId==null||requestedShopId==='')return null;
    const shopId=Number(requestedShopId);if(!Number.isInteger(shopId)||shopId<1)fail(400,'Choose a valid shop.');return shopId;
  }
  const assigned=Number(user.SHOP_ID);if(!Number.isInteger(assigned)||assigned<1)fail(403,'Your account has no assigned shop.');return assigned;
}
function pageValues(query){return {page:intParam(query.page,1,1,100000),pageSize:intParam(query.pageSize,50,1,500)};}
async function queryPage(c,fromSql,binds,query,orderSql){
  const {page,pageSize}=pageValues(query),offset=(page-1)*pageSize;
  const total=(await c.execute(`SELECT COUNT(*) TOTAL FROM (${fromSql}) Q`,binds,out)).rows[0].TOTAL;
  const rows=(await c.execute(`${fromSql} ${orderSql} OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,{...binds,offset,pageSize},out)).rows;
  return {rows,total,page,pageSize,source:'Oracle operational records',isDemo:false};
}
async function audit(c,user,action,table,key,relatedSaleId=null){
  await c.execute(`INSERT INTO APP_AUDIT_LOG(AUDIT_ID,EVENT_AT,ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,RELATED_SALE_ID,DEMO_SEED) VALUES(APP_SEQ_AUDIT.NEXTVAL,SYSTIMESTAMP,:actor,:action,:tableName,:rowKey,:saleId,'N')`,{actor:user.USER_ID,action,tableName:table,rowKey:String(key),saleId:relatedSaleId});
}
async function finish(c){await c.commit();}
async function mutate(pool,fn){const c=await pool.getConnection();try{const result=await fn(c);await finish(c);return result;}catch(e){await c.rollback();throw e;}finally{await c.close();}}
async function quoteSale(c,user,body={}){
  const shopId=Number(user.SHOP_ID);
  if(!Number.isSafeInteger(shopId)||shopId<1)fail(403,'Your account has no assigned shop.');
  const activeShop=(await c.execute(`SELECT SHOP_ID FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId},out)).rows[0];
  if(!activeShop)fail(409,'Your assigned shop is inactive or unavailable.');
  if(!Array.isArray(body.items)||body.items.length>50)fail(400,'A sale quote supports up to 50 product lines.');
  const quantities=new Map();
  for(const line of body.items){
    const productId=Number(line?.productId),quantity=Number(line?.quantity);
    if(!Number.isSafeInteger(productId)||productId<1||!Number.isFinite(quantity)||quantity<=0||quantity>999999999||Math.round(quantity*1000)!==quantity*1000)fail(400,'Each sale line needs a valid product and a positive quantity with at most three decimal places.');
    quantities.set(productId,(quantities.get(productId)||0)+quantity);
  }
  const customerId=body.customerId==null||body.customerId===''?null:Number(body.customerId);
  if(customerId!==null&&(!Number.isSafeInteger(customerId)||customerId<1))fail(400,'Choose a valid operational customer.');
  let status='Not Registered',membership=null,duration=null,reason=customerId?'This customer has no membership record for the assigned shop.':'Select a customer to check membership eligibility.',discountRate=0,ruleId=null,ruleSetId=null,policy=null;
  if(customerId!==null){
    const customer=(await c.execute(`SELECT CUSTOMER_ID,STATUS FROM APP_CUSTOMERS WHERE CUSTOMER_ID=:customerId`,{customerId},out)).rows[0];
    if(!customer)fail(404,'The selected operational customer was not found.');
    if(customer.STATUS!=='ACTIVE')fail(409,'An inactive or suspended customer cannot be used for a new sale.');
    const memberships=(await c.execute(`SELECT MEMBERSHIP_ID,START_DATE,END_DATE,STATUS,CASE WHEN STATUS='ACTIVE' AND START_DATE<=TRUNC(SYSDATE) AND (END_DATE IS NULL OR END_DATE>=TRUNC(SYSDATE)) THEN 'Y' ELSE 'N' END IS_CURRENT FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID=:customerId AND SHOP_ID=:shopId ORDER BY START_DATE DESC,MEMBERSHIP_ID DESC`,{customerId,shopId},out)).rows;
    const current=memberships.filter(row=>row.IS_CURRENT==='Y');
    if(current.length>1)fail(409,'More than one active membership matches this customer and shop. Ask an authorized manager to resolve the records.');
    if(current.length===1){
      membership=current[0];status='Active';
      duration=Number((await c.execute(`SELECT APP_FN_COMPLETED_MONTHS(:startDate,TRUNC(SYSDATE)) MONTHS FROM DUAL`,{startDate:membership.START_DATE},out)).rows[0].MONTHS);
      const shopPolicy=(await c.execute(`SELECT COUNT(*) SET_COUNT,MIN(RULE_SET_ID) RULE_SET_ID FROM APP_DISCOUNT_RULE_SETS WHERE RULE_TYPE='MEMBERSHIP' AND SHOP_ID=:shopId AND STATUS='ACTIVE' AND (EFFECTIVE_FROM IS NULL OR EFFECTIVE_FROM<=TRUNC(SYSDATE)) AND (EFFECTIVE_TO IS NULL OR EFFECTIVE_TO>=TRUNC(SYSDATE))`,{shopId},out)).rows[0];
      if(Number(shopPolicy.SET_COUNT)>1)fail(409,'More than one active shop membership policy matches today. Ask an authorized manager to resolve the overlap.');
      const rules=await c.execute(`BEGIN APP_PKG_RULES.GET_MEMBERSHIP_RULE(:shopId,TRUNC(SYSDATE),:months,:rate,:ruleId,:ruleSetId); END;`,{shopId,months:duration,rate:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER},ruleId:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER},ruleSetId:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER}});
      discountRate=Number(rules.outBinds.rate);ruleId=Number(rules.outBinds.ruleId);ruleSetId=Number(rules.outBinds.ruleSetId);
      if(Number(shopPolicy.SET_COUNT)===1&&ruleSetId!==Number(shopPolicy.RULE_SET_ID))fail(409,'The active shop membership rule set is incomplete. The current checkout package cannot safely apply the global fallback; an authorized administrator must complete or deactivate the shop rule set.');
      const tier=(await c.execute(`SELECT MIN_MONTHS,MAX_MONTHS FROM APP_DISCOUNT_RULES WHERE RULE_ID=:ruleId AND RULE_SET_ID=:ruleSetId`,{ruleId,ruleSetId},out)).rows[0];
      policy={min:Number(tier.MIN_MONTHS),max:tier.MAX_MONTHS==null?null:Number(tier.MAX_MONTHS),rate:discountRate};
      reason=discountRate>0?'Eligible products receive the active Oracle membership discount.':'The active Oracle membership policy assigns no discount at the current duration tier.';
    }else if(memberships.length){
      membership=memberships[0];const end=membership.END_DATE?new Date(membership.END_DATE):null;
      status=membership.STATUS==='EXPIRED'||end&&end.getTime()<Date.now()?'Expired':'Inactive';
      reason=status==='Expired'?'Membership has expired.':'Membership is not currently active for this shop.';
    }
  }
  const lineQuotes=[];
  for(const [productId,quantity] of quantities){
    const product=(await c.execute(`SELECT CATALOG_PRODUCT_ID,PRODUCT_NAME,SKU,BARCODE,UNIT_PRICE,STOCK_QUANTITY,TRACK_INVENTORY,STATUS FROM APP_PRODUCTS WHERE CATALOG_PRODUCT_ID=:productId AND SHOP_ID=:shopId`,{productId,shopId},out)).rows[0];
    if(!product||product.STATUS!=='ACTIVE')fail(409,'A selected product is inactive or does not belong to your assigned shop. Refresh the catalogue and try again.');
    if(product.TRACK_INVENTORY==='Y'&&Number(product.STOCK_QUANTITY)<quantity)fail(409,`Insufficient current Oracle stock for ${product.PRODUCT_NAME}. Refresh stock and adjust the basket.`);
    const excluded=ruleId==null?0:Number((await c.execute(`SELECT COUNT(*) N FROM APP_DISCOUNT_RULE_EXCLUSIONS WHERE RULE_ID=:ruleId AND CATALOG_PRODUCT_ID=:productId`,{ruleId,productId},out)).rows[0].N);
    const rate=ruleId!=null&&excluded===0?discountRate:0;
    const amounts=(await c.execute(`SELECT ROUND(:quantity*:price,2) LINE_SUBTOTAL,ROUND(ROUND(:quantity*:price,2)*:rate/100,2) DISCOUNT_AMOUNT FROM DUAL`,{quantity,price:product.UNIT_PRICE,rate},out)).rows[0];
    lineQuotes.push({productId,product:product.PRODUCT_NAME,sku:product.SKU,barcode:product.BARCODE,quantity,unitPrice:Number(product.UNIT_PRICE),stock:product.TRACK_INVENTORY==='Y'?Number(product.STOCK_QUANTITY):null,lineSubtotal:Number(amounts.LINE_SUBTOTAL),discountAmount:Number(amounts.DISCOUNT_AMOUNT),excluded:excluded>0});
  }
  let totals={SUBTOTAL:0,ELIGIBLE_SUBTOTAL:0,DISCOUNT_AMOUNT:0};
  if(lineQuotes.length){
    const binds={},subtotalTerms=[],eligibleTerms=[],discountTerms=[];
    lineQuotes.forEach((line,index)=>{binds[`s${index}`]=line.lineSubtotal;binds[`e${index}`]=line.excluded?0:line.lineSubtotal;binds[`d${index}`]=line.discountAmount;subtotalTerms.push(`:s${index}`);eligibleTerms.push(`:e${index}`);discountTerms.push(`:d${index}`);});
    totals=(await c.execute(`SELECT ${subtotalTerms.join('+')} SUBTOTAL,${eligibleTerms.join('+')} ELIGIBLE_SUBTOTAL,${discountTerms.join('+')} DISCOUNT_AMOUNT FROM DUAL`,binds,out)).rows[0];
  }
  const subtotal=Number(totals.SUBTOTAL),discountAmount=Number(totals.DISCOUNT_AMOUNT);
  return {status,membership:membership?{start:dateOnly(membership.START_DATE),end:dateOnly(membership.END_DATE)}:null,duration,reason,subtotal,eligibleSubtotal:Number(totals.ELIGIBLE_SUBTOTAL),discountRate,discountAmount,total:round2(subtotal-discountAmount),policy,policyWarning:'',excludedLines:lineQuotes.filter(line=>line.excluded).map(line=>line.productId),items:lineQuotes.map(({excluded,...line})=>line),source:'Oracle APP_PKG_RULES and APP operational records',isDemo:false};
}
function activeStatus(value,allowed=['ACTIVE','INACTIVE']){const status=String(value||'ACTIVE').trim().toUpperCase();if(!allowed.includes(status))fail(400,'Choose a supported record status.');return status;}
function isoDate(value,required=false){if(!value){if(required)fail(400,'A valid date is required.');return null;}const s=String(value),date=new Date(`${s}T00:00:00Z`);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==s)fail(400,'Enter a valid date.');return s;}
function isAllowedShopResource(user,name){
  const role=user.ROLE_CODE;
  if(role==='CENTRAL_ADMIN')return true;
  const allowed={SHOP_MANAGER:new Set(['customers','memberships','catalog-products','categories','sales','discount-rules','payments','stock-movements']),CASHIER:new Set(['customers','memberships','catalog-products','categories','sales','payments'])};
  return Boolean(allowed[role]?.has(name));
}
async function listShops(c,query={}){
  const status=String(query.status||'').trim().toUpperCase()||null;
  if(status&&!['ACTIVE','INACTIVE'].includes(status))fail(400,'Choose Active, Inactive, or All statuses.');
  const search=String(query.search||'').trim().toLowerCase();
  if(search.length>120)fail(400,'Shop search must be 120 characters or fewer.');
  const term=search?`%${search}%`:null;
  const sql=`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS,CREATED_AT FROM SDMS_SHOPS WHERE (:status IS NULL OR STATUS=:status) AND (:term IS NULL OR LOWER(SHOP_CODE) LIKE :term OR LOWER(SHOP_NAME) LIKE :term OR LOWER(NVL(ADDRESS,'')) LIKE :term OR LOWER(NVL(PHONE,'')) LIKE :term)`;
  const result=await queryPage(c,sql,{status,term},query,'ORDER BY SHOP_NAME,SHOP_ID');
  const summary=(await c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_SHOPS`,{},out)).rows[0];
  return {...result,summary:{total:n(summary.TOTAL),active:n(summary.ACTIVE),inactive:n(summary.INACTIVE)},source:'Oracle shops',isDemo:false};
}
function shopInput(body={}){
  const allowed=new Set(['shopCode','shopName','address','phone','status']);
  if(Object.keys(body).some(key=>!allowed.has(key)))fail(400,'Only shop code, name, address, phone, and status are supported.');
  const shopCode=String(body.shopCode??'').trim().toUpperCase();
  const shopName=String(body.shopName??'').trim();
  const address=String(body.address??'').trim()||null;
  const phone=String(body.phone??'').trim()||null;
  const status=activeStatus(body.status);
  const bytes=value=>Buffer.byteLength(value,'utf8');
  if(!shopCode||bytes(shopCode)>30||!/^[A-Z0-9][A-Z0-9_-]*$/.test(shopCode))fail(400,'Enter a shop code of up to 30 bytes using letters, numbers, hyphens, or underscores.');
  if(!shopName||bytes(shopName)>150)fail(400,'Shop name is required and must be 150 bytes or fewer in the database character set.');
  if(address&&bytes(address)>300)fail(400,'Address must be 300 bytes or fewer in the database character set.');
  if(phone&&(bytes(phone)>30||!/^[+0-9().\-\s]+$/.test(phone)||phone.replace(/\D/g,'').length<7))fail(400,'Enter a valid phone number of up to 30 bytes, or leave it blank.');
  return {shopCode,shopName,address,phone,status};
}
async function shopDependencies(c,id){
  return (await c.execute(`SELECT
    (SELECT COUNT(*) FROM SDMS_USERS WHERE SHOP_ID=:id) USER_ASSIGNMENTS,
    (SELECT COUNT(*) FROM APP_DISCOUNT_RULE_SETS WHERE SHOP_ID=:id) DISCOUNT_RULE_SETS,
    (SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE SHOP_ID=:id) MEMBERSHIPS,
    (SELECT COUNT(*) FROM APP_NOTIFICATIONS WHERE SHOP_ID=:id) NOTIFICATIONS,
    (SELECT COUNT(*) FROM APP_PRODUCTS WHERE SHOP_ID=:id) PRODUCTS,
    (SELECT COUNT(*) FROM APP_SALES WHERE SHOP_ID=:id) SALES,
    (SELECT COUNT(*) FROM APP_STOCK_MOVEMENTS WHERE SHOP_ID=:id) STOCK_MOVEMENTS
    FROM DUAL`,{id},out)).rows[0];
}
async function assertActiveShop(c,id){
  const active=(await c.execute(`SELECT SHOP_ID FROM SDMS_SHOPS WHERE SHOP_ID=:id AND STATUS='ACTIVE' FOR UPDATE`,{id},out)).rows[0];
  if(!active)fail(409,'The selected shop is inactive or unavailable. Reactivate it before assigning new operational records.');
}
function shopDependencyMessage(counts){
  const labels={USER_ASSIGNMENTS:'assigned users',DISCOUNT_RULE_SETS:'discount rule sets',MEMBERSHIPS:'memberships',NOTIFICATIONS:'notifications',PRODUCTS:'products',SALES:'sales',STOCK_MOVEMENTS:'stock movements'};
  const inUse=Object.entries(labels).filter(([key])=>n(counts[key])>0).map(([key,label])=>`${n(counts[key])} ${label}`);
  return inUse.length?`Shop cannot be permanently deleted because it is referenced by ${inUse.join(', ')}. Deactivate it to preserve its history.`:'';
}
async function listCustomers(c,user,query,search){
  const shop=appScope(user,query.shopId),term=`%${String(search||'').trim().toLowerCase()}%`;
  let where=`(:shopId IS NULL OR EXISTS(SELECT 1 FROM APP_MEMBERSHIPS M WHERE M.CUSTOMER_ID=C.CUSTOMER_ID AND M.SHOP_ID=:shopId) OR EXISTS(SELECT 1 FROM APP_SALES S WHERE S.CUSTOMER_ID=C.CUSTOMER_ID AND S.SHOP_ID=:shopId)) AND (:term='%%' OR LOWER(C.FULL_NAME) LIKE :term OR LOWER(NVL(C.PHONE,'')) LIKE :term OR LOWER(NVL(C.EMAIL,'')) LIKE :term OR TO_CHAR(C.CUSTOMER_ID) LIKE :term)`;
  if(user.ROLE_CODE==='CASHIER')where+=` AND EXISTS(SELECT 1 FROM APP_SALES S WHERE S.CUSTOMER_ID=C.CUSTOMER_ID AND S.SHOP_ID=:shopId AND S.CASHIER_USER_ID=:cashierId)`;
  const binds={shopId:shop,term,...(user.ROLE_CODE==='CASHIER'?{cashierId:Number(user.USER_ID)}:{})};
  return queryPage(c,`SELECT C.CUSTOMER_ID,C.CUSTOMER_CODE,C.FIRST_NAME,C.LAST_NAME,C.FULL_NAME,C.PHONE,C.EMAIL,C.COUNTRY,C.CITY,C.ADDRESS,C.STATUS,C.DEMO_SEED,C.REGISTRATION_DATE,C.CREATED_AT,C.UPDATED_AT FROM APP_CUSTOMERS C WHERE ${where}`,binds,query,'ORDER BY C.FULL_NAME,C.CUSTOMER_ID');
}
async function listProducts(c,user,query,search){
  const shop=appScope(user,query.shopId),term=`%${String(search||'').trim().toLowerCase()}%`;
  const sql=`SELECT P.CATALOG_PRODUCT_ID,P.SHOP_ID,P.SKU,P.BARCODE,P.PRODUCT_NAME,P.CATEGORY_ID,C.NAME CATEGORY_NAME,P.DEPARTMENT,P.COMMODITY,P.BRAND,P.DESCRIPTION,P.UNIT_OF_MEASURE,P.UNIT_PRICE,P.COST_PRICE,P.STOCK_QUANTITY,P.REORDER_LEVEL,P.TRACK_INVENTORY,P.STATUS,P.CREATED_AT,P.UPDATED_AT,SH.SHOP_NAME FROM APP_PRODUCTS P JOIN APP_CATEGORIES C ON C.CATEGORY_ID=P.CATEGORY_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=P.SHOP_ID WHERE (:shopId IS NULL OR P.SHOP_ID=:shopId) AND (:term='%%' OR LOWER(P.PRODUCT_NAME) LIKE :term OR LOWER(NVL(P.BRAND,'')) LIKE :term OR LOWER(P.SKU) LIKE :term OR LOWER(NVL(P.BARCODE,'')) LIKE :term OR TO_CHAR(P.CATALOG_PRODUCT_ID) LIKE :term)`;
  return queryPage(c,sql,{shopId:shop,term},query,'ORDER BY P.PRODUCT_NAME,P.CATALOG_PRODUCT_ID');
}
async function listMemberships(c,user,query){
  const shop=appScope(user,query.shopId),term=`%${String(query.search||'').trim().toLowerCase()}%`;
  const sql=`SELECT M.MEMBERSHIP_ID,M.MEMBERSHIP_NUMBER,M.CUSTOMER_ID,C.FULL_NAME CUSTOMER_NAME,M.SHOP_ID,SH.SHOP_NAME,M.START_DATE,M.END_DATE,M.COMPLETED_MONTHS_AT_SEED,M.STATUS,M.CREATED_AT,M.UPDATED_AT FROM APP_MEMBERSHIPS M JOIN APP_CUSTOMERS C ON C.CUSTOMER_ID=M.CUSTOMER_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=M.SHOP_ID WHERE (:shopId IS NULL OR M.SHOP_ID=:shopId) AND (:term='%%' OR LOWER(C.FULL_NAME) LIKE :term OR TO_CHAR(M.MEMBERSHIP_ID) LIKE :term OR LOWER(M.MEMBERSHIP_NUMBER) LIKE :term) AND (:status IS NULL OR M.STATUS=:status)`;
  return queryPage(c,sql,{shopId:shop,term,status:query.status?String(query.status).toUpperCase():null},query,'ORDER BY M.START_DATE DESC,M.MEMBERSHIP_ID DESC');
}
async function listRules(c,user,query){
  const shop=appScope(user,query.shopId),sql=`SELECT R.RULE_ID,R.RULE_SET_ID,R.RULE_TYPE,R.SEQUENCE_NO,R.MIN_MONTHS,R.MAX_MONTHS,R.DISCOUNT_PERCENT,R.CREATED_AT,S.SHOP_ID,SH.SHOP_NAME,S.STATUS,S.EFFECTIVE_FROM,S.EFFECTIVE_TO,(SELECT LISTAGG(TO_CHAR(E.CATALOG_PRODUCT_ID),',') WITHIN GROUP(ORDER BY E.CATALOG_PRODUCT_ID) FROM APP_DISCOUNT_RULE_EXCLUSIONS E WHERE E.RULE_ID=R.RULE_ID) EXCLUDED_PRODUCTS FROM APP_DISCOUNT_RULES R JOIN APP_DISCOUNT_RULE_SETS S ON S.RULE_SET_ID=R.RULE_SET_ID LEFT JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID WHERE (:shopId IS NULL OR S.SHOP_ID IS NULL OR S.SHOP_ID=:shopId) AND (:status IS NULL OR S.STATUS=:status)`;
  return queryPage(c,sql,{shopId:shop,status:query.status?String(query.status).toUpperCase():null},query,'ORDER BY S.SHOP_ID NULLS FIRST,R.SEQUENCE_NO');
}
async function listSales(c,user,query){
  const shop=appScope(user,query.shopId),term=`%${String(query.search||'').trim().toLowerCase()}%`;
  const sql=`SELECT S.SALE_ID,S.RECEIPT_NUMBER,S.CLIENT_TRANSACTION_ID,S.SHOP_ID,SH.SHOP_NAME,S.CUSTOMER_ID,NVL(C.FULL_NAME,'Walk-in customer') CUSTOMER_NAME,C.PHONE CUSTOMER_PHONE,S.CASHIER_USER_ID,NVL(U.FULL_NAME,S.CASHIER_NAME) CASHIER_NAME,S.SALE_DATE,S.SUBTOTAL,S.DISCOUNT_TYPE,S.DISCOUNT_PERCENT,S.DISCOUNT_AMOUNT,S.TOTAL_AMOUNT,S.CURRENCY_CODE,S.STATUS,P.PAYMENT_METHOD,P.AMOUNT_RECEIVED,P.CHANGE_AMOUNT FROM APP_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID LEFT JOIN APP_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID LEFT JOIN APP_PAYMENTS P ON P.SALE_ID=S.SALE_ID WHERE (:shopId IS NULL OR S.SHOP_ID=:shopId) AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId) AND (:term='%%' OR LOWER(S.RECEIPT_NUMBER) LIKE :term OR LOWER(S.CLIENT_TRANSACTION_ID) LIKE :term OR LOWER(NVL(C.FULL_NAME,'')) LIKE :term)`;
  return queryPage(c,sql,{shopId:shop,cashierId:user.ROLE_CODE==='CASHIER'?Number(user.USER_ID):null,term},query,'ORDER BY S.SALE_DATE DESC,S.SALE_ID DESC');
}
async function listCategories(c,user,query){
  const shop=appScope(user,query.shopId),sql=`SELECT C.CATEGORY_ID,C.NAME,C.DESCRIPTION,C.STATUS,C.CREATED_AT,C.UPDATED_AT,(SELECT COUNT(*) FROM APP_PRODUCTS P WHERE P.CATEGORY_ID=C.CATEGORY_ID AND (:shopId IS NULL OR P.SHOP_ID=:shopId)) PRODUCT_COUNT FROM APP_CATEGORIES C WHERE (:term='%%' OR LOWER(C.NAME) LIKE :term OR LOWER(NVL(C.DESCRIPTION,'')) LIKE :term)`;
  return queryPage(c,sql,{shopId:shop,term:`%${String(query.search||'').trim().toLowerCase()}%`},query,'ORDER BY C.NAME,C.CATEGORY_ID');
}
async function listPayments(c,user,query){
  const shop=appScope(user,query.shopId),cashier=user.ROLE_CODE==='CASHIER'?Number(user.USER_ID):null;
  const sql=`SELECT P.PAYMENT_ID,P.SALE_ID,S.RECEIPT_NUMBER,S.SHOP_ID,SH.SHOP_NAME,S.CUSTOMER_ID,NVL(C.FULL_NAME,'Walk-in customer') CUSTOMER_NAME,S.CASHIER_USER_ID,NVL(U.FULL_NAME,S.CASHIER_NAME) CASHIER_NAME,P.PAYMENT_METHOD,P.AMOUNT_RECEIVED,P.CHANGE_AMOUNT,P.CURRENCY_CODE,P.PAYMENT_STATUS,P.CREATED_AT FROM APP_PAYMENTS P JOIN APP_SALES S ON S.SALE_ID=P.SALE_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID LEFT JOIN APP_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID WHERE (:shopId IS NULL OR S.SHOP_ID=:shopId) AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId)`;
  return queryPage(c,sql,{shopId:shop,cashierId:cashier},query,'ORDER BY P.CREATED_AT DESC,P.PAYMENT_ID DESC');
}
async function listStockMovements(c,user,query){
  const shop=appScope(user,query.shopId);
  const sql=`SELECT M.MOVEMENT_ID,M.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,M.SHOP_ID,SH.SHOP_NAME,M.SUPPLIER_ID,M.ACTOR_USER_ID,U.FULL_NAME ACTOR_NAME,M.MOVEMENT_TYPE,M.QUANTITY_DELTA,M.QUANTITY_BEFORE,M.QUANTITY_AFTER,M.UNIT_COST,M.REFERENCE_TYPE,M.REFERENCE_KEY,M.REASON,M.CREATED_AT FROM APP_STOCK_MOVEMENTS M JOIN APP_PRODUCTS P ON P.CATALOG_PRODUCT_ID=M.CATALOG_PRODUCT_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=M.SHOP_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=M.ACTOR_USER_ID WHERE (:shopId IS NULL OR M.SHOP_ID=:shopId)`;
  return queryPage(c,sql,{shopId:shop},query,'ORDER BY M.CREATED_AT DESC,M.MOVEMENT_ID DESC');
}
async function listAudit(c,query){
  const sql=`SELECT A.AUDIT_ID,A.EVENT_AT,A.ACTOR_USER_ID,U.FULL_NAME ACTOR_NAME,A.ACTION_CODE,A.TABLE_NAME,A.ROW_KEY,A.RELATED_SALE_ID FROM APP_AUDIT_LOG A LEFT JOIN SDMS_USERS U ON U.USER_ID=A.ACTOR_USER_ID`;
  return queryPage(c,sql,{},query,'ORDER BY A.EVENT_AT DESC,A.AUDIT_ID DESC');
}

async function handle(kind,req,res,pool){
  const user=req.user||{},q=req.query||{},p=req.path,method=req.method;
  let c;
  try{
    c=await pool.getConnection();c.callTimeout=15000;
    if(kind==='shops-list'){
      needAdmin(user);return res.json(await listShops(c,q));
    }
    if(kind==='shops-detail'){
      needAdmin(user);const id=Number(p.split('/').pop());if(!Number.isSafeInteger(id)||id<1)fail(400,'Choose a valid shop.');
      const row=(await c.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS,CREATED_AT FROM SDMS_SHOPS WHERE SHOP_ID=:id`,{id},out)).rows[0];
      if(!row)fail(404,'Shop not found.');return res.json({shop:row,source:'Oracle shops',isDemo:false});
    }
    if(kind==='shops-write'){
      needAdmin(user);
      const idMatch=p.match(/^\/admin\/shops\/(\d+)/),id=idMatch?Number(idMatch[1]):null;
      if(id!==null&&(!Number.isSafeInteger(id)||id<1))fail(400,'Choose a valid shop.');
      if(method==='POST'||method==='PUT'){
        const input=shopInput(req.body);
        const result=await mutate(pool,async tx=>{
          const duplicateSql=method==='POST'?`SELECT SHOP_ID FROM SDMS_SHOPS WHERE UPPER(SHOP_CODE)=:code`:`SELECT SHOP_ID FROM SDMS_SHOPS WHERE UPPER(SHOP_CODE)=:code AND SHOP_ID<>:id`;
          const duplicate=(await tx.execute(duplicateSql,{code:input.shopCode,...(id?{id}:{})},out)).rows[0];
          if(duplicate)fail(409,'That shop code is already in use. Choose a different code.');
          let shopId=id;
          if(method==='POST'){
            const inserted=await tx.execute(`INSERT INTO SDMS_SHOPS(SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS) VALUES(:code,:name,:address,:phone,:status) RETURNING SHOP_ID INTO :id`,{code:input.shopCode,name:input.shopName,address:input.address,phone:input.phone,status:input.status,id:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER}});
            shopId=Number(inserted.outBinds.id[0]);
          }else{
            const updated=await tx.execute(`UPDATE SDMS_SHOPS SET SHOP_CODE=:code,SHOP_NAME=:name,ADDRESS=:address,PHONE=:phone,STATUS=:status WHERE SHOP_ID=:id`,{code:input.shopCode,name:input.shopName,address:input.address,phone:input.phone,status:input.status,id:shopId});
            if(!updated.rowsAffected)fail(404,'Shop not found.');
          }
          await audit(tx,user,method==='POST'?'INSERT':'UPDATE','SDMS_SHOPS',shopId);
          return (await tx.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS,CREATED_AT FROM SDMS_SHOPS WHERE SHOP_ID=:id`,{id:shopId},out)).rows[0];
        });
        return res.status(method==='POST'?201:200).json({message:method==='POST'?'Shop created in Oracle.':'Shop updated in Oracle.',shop:result,isDemo:false});
      }
      if(method==='PATCH'&&!p.endsWith('/status')){
        if(!Number.isSafeInteger(id)||id<1)fail(400,'Choose a valid shop.');
        const body=req.body||{},allowed=new Set(['shopCode','shopName','address','phone','status']);
        if(Object.keys(body).some(key=>!allowed.has(key)))fail(400,'Only shop code, name, address, phone, and status may be changed.');
        if(!Object.keys(body).length)fail(400,'Provide at least one shop field to change.');
        const result=await mutate(pool,async tx=>{
          const current=(await tx.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS,CREATED_AT FROM SDMS_SHOPS WHERE SHOP_ID=:id FOR UPDATE`,{id},out)).rows[0];
          if(!current)fail(404,'Shop not found.');
          const merged={shopCode:current.SHOP_CODE,shopName:current.SHOP_NAME,address:current.ADDRESS,phone:current.PHONE,status:current.STATUS,...body};
          const input=shopInput(merged);
          const values={shopCode:input.shopCode,shopName:input.shopName,address:input.address,phone:input.phone,status:input.status};
          const prior={shopCode:current.SHOP_CODE,shopName:current.SHOP_NAME,address:current.ADDRESS,phone:current.PHONE,status:current.STATUS};
          const changed=Object.keys(body).filter(key=>values[key]!==prior[key]);
          if(!changed.length)return current;
          if(changed.includes('shopCode')){
            const duplicate=(await tx.execute(`SELECT SHOP_ID FROM SDMS_SHOPS WHERE UPPER(SHOP_CODE)=:code AND SHOP_ID<>:id`,{code:input.shopCode,id},out)).rows[0];
            if(duplicate)fail(409,'That shop code is already in use. Choose a different code.');
          }
          const columns={shopCode:'SHOP_CODE',shopName:'SHOP_NAME',address:'ADDRESS',phone:'PHONE',status:'STATUS'};
          const binds={id};
          const assignments=changed.map(key=>{binds[key]=values[key];return `${columns[key]}=:${key}`});
          await tx.execute(`UPDATE SDMS_SHOPS SET ${assignments.join(',')} WHERE SHOP_ID=:id`,binds);
          await audit(tx,user,'UPDATE','SDMS_SHOPS',id);
          return (await tx.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS,CREATED_AT FROM SDMS_SHOPS WHERE SHOP_ID=:id`,{id},out)).rows[0];
        });
        return res.json({message:'Shop updated in Oracle.',shop:result,isDemo:false});
      }
      if(method==='PATCH'){
        if(!Number.isSafeInteger(id)||id<1)fail(400,'Choose a valid shop.');if(!req.body||req.body.status==null)fail(400,'Choose Active or Inactive.');const status=activeStatus(req.body.status);
        if(Object.keys(req.body||{}).some(key=>key!=='status'))fail(400,'Only shop status may be changed on this endpoint.');
        const row=await mutate(pool,async tx=>{
          const current=(await tx.execute(`SELECT STATUS FROM SDMS_SHOPS WHERE SHOP_ID=:id FOR UPDATE`,{id},out)).rows[0];if(!current)fail(404,'Shop not found.');
          if(current.STATUS!==status){await tx.execute(`UPDATE SDMS_SHOPS SET STATUS=:status WHERE SHOP_ID=:id`,{status,id});await audit(tx,user,'UPDATE','SDMS_SHOPS',id);}
          return (await tx.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS,CREATED_AT FROM SDMS_SHOPS WHERE SHOP_ID=:id`,{id},out)).rows[0];
        });
        return res.json({message:status==='ACTIVE'?'Shop reactivated in Oracle.':'Shop deactivated in Oracle.',shop:row,isDemo:false});
      }
      if(method==='DELETE'){
        if(!Number.isSafeInteger(id)||id<1)fail(400,'Choose a valid shop.');
        await mutate(pool,async tx=>{
          const current=(await tx.execute(`SELECT SHOP_ID FROM SDMS_SHOPS WHERE SHOP_ID=:id FOR UPDATE`,{id},out)).rows[0];if(!current)fail(404,'Shop not found.');
          const dependencies=await shopDependencies(tx,id),message=shopDependencyMessage(dependencies);if(message)fail(409,message);
          await tx.execute(`DELETE FROM SDMS_SHOPS WHERE SHOP_ID=:id`,{id});await audit(tx,user,'DELETE','SDMS_SHOPS',id);
        });
        return res.json({message:'Shop permanently deleted from Oracle.',isDemo:false});
      }
      return res.status(405).json({message:'Unsupported shop operation.'});
    }
    if(kind==='sales'){
      needAdmin(user);return res.json(await listSales(c,user,q));
    }
    if(kind==='payment-list'){
      needAdmin(user);return res.json(await listPayments(c,user,q));
    }
    if(kind==='stock-list'){
      needAdmin(user);return res.json(await listStockMovements(c,user,q));
    }
    if(kind==='audit-list'){
      needAdmin(user);return res.json(await listAudit(c,q));
    }
    if(kind==='notifications'){
      if(!ROLES.has(user.ROLE_CODE))fail(403,'Authentication is required.');
      const page=intParam(q.page,1,1,100000),pageSize=intParam(q.pageSize,50,1,100),offset=(page-1)*pageSize;
      const total=(await c.execute(`SELECT COUNT(*) TOTAL FROM APP_NOTIFICATIONS WHERE RECIPIENT_USER_ID=:userId`,{userId:user.USER_ID},out)).rows[0].TOTAL;
      const unreadCount=(await c.execute(`SELECT COUNT(*) TOTAL FROM APP_NOTIFICATIONS WHERE RECIPIENT_USER_ID=:userId AND STATUS='UNREAD'`,{userId:user.USER_ID},out)).rows[0].TOTAL;
      const rows=(await c.execute(`SELECT NOTIFICATION_ID,SHOP_ID,NOTIFICATION_TYPE,SEVERITY,TITLE,MESSAGE,SOURCE_ENTITY,SOURCE_KEY,STATUS,CREATED_AT,READ_AT,RESOLVED_AT FROM APP_NOTIFICATIONS WHERE RECIPIENT_USER_ID=:userId ORDER BY CREATED_AT DESC,NOTIFICATION_ID DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,{userId:user.USER_ID,offset,pageSize},out)).rows;
      return res.json({rows,total,unreadCount:Number(unreadCount),page,pageSize,source:'Oracle notifications',isDemo:false});
    }
    if(kind==='notification-read'){
      if(!ROLES.has(user.ROLE_CODE))fail(403,'Authentication is required.');const id=Number(p.split('/').pop());
      const result=await mutate(pool,async tx=>{const r=await tx.execute(`UPDATE APP_NOTIFICATIONS SET STATUS=CASE WHEN STATUS='UNREAD' THEN 'READ' ELSE STATUS END,READ_AT=COALESCE(READ_AT,SYSTIMESTAMP) WHERE NOTIFICATION_ID=:id AND RECIPIENT_USER_ID=:userId`,{id,userId:user.USER_ID});if(!r.rowsAffected)fail(404,'Notification not found.');return true;});return res.json({message:'Notification marked as read.',isDemo:false});
    }
    if(kind==='settings'){
      if(method==='GET'){if(!ROLES.has(user.ROLE_CODE))fail(403,'Authentication is required.');const settings=(await c.execute(`SELECT SETTING_KEY,SETTING_VALUE,VALUE_FORMAT,DESCRIPTION,UPDATED_AT FROM APP_SYSTEM_SETTINGS ORDER BY SETTING_KEY`,{},out)).rows;return res.json({settings,source:'Oracle operational settings',isDemo:false});}
      needAdmin(user);const key=String(req.body.settingKey||'').trim(),value=String(req.body.settingValue??'');if(key!=='OPERATIONAL_CURRENCY_CODE'||value!=='RWF')fail(400,'Only the approved RWF operational currency setting is writable.');
      const result=await mutate(pool,async tx=>{const r=await tx.execute(`UPDATE APP_SYSTEM_SETTINGS SET SETTING_VALUE=:value,UPDATED_AT=SYSTIMESTAMP WHERE SETTING_KEY=:key`,{value,key});if(!r.rowsAffected)fail(404,'Operational currency setting is not installed.');await audit(tx,user,'UPDATE','APP_SYSTEM_SETTINGS',key);return true;});return res.json({message:'Operational setting saved.',isDemo:false});
    }
    if(kind==='categories'){
      const id=Number(p.split('/').pop());if(p.startsWith('/admin'))needAdmin(user);else if(!isAllowedShopResource(user,'categories'))fail(403,'Your role cannot access categories.');
      if(method==='GET')return res.json(await listCategories(c,user,q));
      if(user.ROLE_CODE!=='CENTRAL_ADMIN')fail(403,'Only Central Admin can change the shared category list.');
      if(method==='DELETE'){const result=await mutate(pool,async tx=>{const x=await tx.execute(`UPDATE APP_CATEGORIES SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE CATEGORY_ID=:id`,{id});if(!x.rowsAffected)fail(404,'Category not found.');await audit(tx,user,'UPDATE','APP_CATEGORIES',id);return true;});return res.json({message:'Category deactivated in Oracle.',isDemo:false});}
      const name=String(req.body.name||'').trim(),description=String(req.body.description||'').trim(),status=activeStatus(req.body.status);if(!name)fail(400,'Category name is required.');
      const result=await mutate(pool,async tx=>{let categoryId=id;if(method==='POST'){const x=await tx.execute(`INSERT INTO APP_CATEGORIES(CATEGORY_ID,NAME,DESCRIPTION,STATUS,DEMO_SEED) VALUES(APP_SEQ_CATEGORY.NEXTVAL,:name,:description,:status,'N') RETURNING CATEGORY_ID INTO :id`,{name,description,status,id:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER}});categoryId=x.outBinds.id[0];}else {const x=await tx.execute(`UPDATE APP_CATEGORIES SET NAME=:name,DESCRIPTION=:description,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE CATEGORY_ID=:id`,{name,description,status,id});if(!x.rowsAffected)fail(404,'Category not found.');}await audit(tx,user,method==='POST'?'INSERT':'UPDATE','APP_CATEGORIES',categoryId);return categoryId;});return res.status(method==='POST'?201:200).json({message:'Category saved in Oracle.',categoryId:result,isDemo:false});
    }
    if(kind==='catalog-products'){
      if(p.startsWith('/admin'))needAdmin(user);else if(!isAllowedShopResource(user,'catalog-products'))fail(403,'Your role cannot access the product catalogue.');
      if(method==='GET')return res.json(await listProducts(c,user,q,q.search));
      if(user.ROLE_CODE==='CASHIER')fail(403,'Cashiers can view the product catalogue but cannot change products or stock.');
      const id=Number(p.split('/').pop());
      if(method==='DELETE'){const shop=appScope(user,q.shopId),result=await mutate(pool,async tx=>{const r=await tx.execute(`UPDATE APP_PRODUCTS SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE CATALOG_PRODUCT_ID=:id AND (:shopId IS NULL OR SHOP_ID=:shopId)`,{id,shopId:shop});if(!r.rowsAffected)fail(404,'Product not found.');await audit(tx,user,'UPDATE','APP_PRODUCTS',id);return true;});return res.json({message:'Product deactivated; sale history is preserved.',isDemo:false});}
      const b=req.body||{},shopId=appScope(user,b.shopId??q.shopId),productName=String(b.productName||b.name||'').trim(),sku=String(b.sku||'').trim(),categoryId=Number(b.categoryId),price=Number(b.unitPrice),cost=Number(b.costPrice),track=b.trackInventory===false?'N':'Y',stock=track==='Y'?Number(b.stockQuantity):0,reorder=track==='Y'?Number(b.reorderLevel??0):0,status=activeStatus(b.status);
      if(!Number.isInteger(shopId)||!productName||!sku||!Number.isInteger(categoryId)||!Number.isFinite(price)||price<=0||!Number.isFinite(cost)||cost<0||cost>=price||!Number.isFinite(stock)||stock<0||!Number.isFinite(reorder)||reorder<0)fail(400,'Enter a product name, shop, category, SKU, valid cost and selling price, and valid inventory values.');
      if(method==='POST'){
      const result=await mutate(pool,async tx=>{await assertActiveShop(tx,shopId);const x=await tx.execute(`INSERT INTO APP_PRODUCTS(CATALOG_PRODUCT_ID,SHOP_ID,SKU,BARCODE,PRODUCT_NAME,CATEGORY_ID,DEPARTMENT,COMMODITY,BRAND,DESCRIPTION,UNIT_OF_MEASURE,UNIT_PRICE,COST_PRICE,STOCK_QUANTITY,REORDER_LEVEL,TRACK_INVENTORY,STATUS,DEMO_SEED) VALUES(APP_SEQ_PRODUCT.NEXTVAL,:shopId,:sku,:barcode,:name,:categoryId,:department,:commodity,:brand,:description,:uom,:price,:cost,:stock,:reorder,:track,:status,'N') RETURNING CATALOG_PRODUCT_ID INTO :id`,{shopId,sku,barcode:b.barcode||null,name:productName,categoryId,department:b.department||null,commodity:b.commodity||null,brand:b.brand||null,description:b.description||null,uom:b.unitOfMeasure||null,price,cost,stock,reorder,track,status,id:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER}});const productId=x.outBinds.id[0];if(track==='Y'&&stock>0)await tx.execute(`INSERT INTO APP_STOCK_MOVEMENTS(MOVEMENT_ID,CATALOG_PRODUCT_ID,SHOP_ID,ACTOR_USER_ID,MOVEMENT_TYPE,QUANTITY_DELTA,QUANTITY_BEFORE,QUANTITY_AFTER,UNIT_COST,REFERENCE_TYPE,REFERENCE_KEY,REASON) VALUES(APP_SEQ_STOCK_MOVEMENT.NEXTVAL,:id,:shopId,:actor,'OPENING_BALANCE',:qty,0,:qty,:cost,'APP_PRODUCT',TO_CHAR(:id),'Initial stock entered on product creation')`,{id:productId,shopId,actor:user.USER_ID,qty:stock,cost});await audit(tx,user,'INSERT','APP_PRODUCTS',productId);return productId;});return res.status(201).json({message:'Product created in Oracle.',product:{CATALOG_PRODUCT_ID:result,SHOP_ID:shopId,PRODUCT_NAME:productName,SKU:sku,UNIT_PRICE:price,STOCK_QUANTITY:stock,STATUS:status},isDemo:false});
      }
      if(method==='PUT'){
        const result=await mutate(pool,async tx=>{await assertActiveShop(tx,shopId);const old=(await tx.execute(`SELECT STOCK_QUANTITY,TRACK_INVENTORY,SHOP_ID FROM APP_PRODUCTS WHERE CATALOG_PRODUCT_ID=:id FOR UPDATE`,{id},out)).rows[0];if(!old)fail(404,'Product not found.');if(user.ROLE_CODE!=='CENTRAL_ADMIN'&&Number(old.SHOP_ID)!==shopId)fail(403,'Product must remain in your assigned shop.');if(old.TRACK_INVENTORY==='Y'&&track==='N'&&n(old.STOCK_QUANTITY)>0)fail(409,'Reduce tracked stock to zero before disabling inventory tracking.');const r=await tx.execute(`UPDATE APP_PRODUCTS SET SHOP_ID=:shopId,SKU=:sku,BARCODE=:barcode,PRODUCT_NAME=:name,CATEGORY_ID=:categoryId,DEPARTMENT=:department,COMMODITY=:commodity,BRAND=:brand,DESCRIPTION=:description,UNIT_OF_MEASURE=:uom,UNIT_PRICE=:price,COST_PRICE=:cost,STOCK_QUANTITY=:stock,REORDER_LEVEL=:reorder,TRACK_INVENTORY=:track,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE CATALOG_PRODUCT_ID=:id`,{id,shopId,sku,barcode:b.barcode||null,name:productName,categoryId,department:b.department||null,commodity:b.commodity||null,brand:b.brand||null,description:b.description||null,uom:b.unitOfMeasure||null,price,cost,stock,reorder,track,status});const before=old.TRACK_INVENTORY==='Y'?n(old.STOCK_QUANTITY):0,after=track==='Y'?stock:0,delta=after-before;if(delta!==0)await tx.execute(`INSERT INTO APP_STOCK_MOVEMENTS(MOVEMENT_ID,CATALOG_PRODUCT_ID,SHOP_ID,ACTOR_USER_ID,MOVEMENT_TYPE,QUANTITY_DELTA,QUANTITY_BEFORE,QUANTITY_AFTER,UNIT_COST,REFERENCE_TYPE,REFERENCE_KEY,REASON) VALUES(APP_SEQ_STOCK_MOVEMENT.NEXTVAL,:id,:shop,:actor,'ADJUSTMENT',:delta,:beforeQty,:afterQty,:cost,'APP_PRODUCT',TO_CHAR(:id),'Product stock adjusted by authorized user')`,{id,shop:shopId,actor:user.USER_ID,delta,beforeQty:before,afterQty:after,cost});await audit(tx,user,'UPDATE','APP_PRODUCTS',id);return true;});return res.json({message:'Product updated in Oracle.',isDemo:false});
      }
    }
    if(kind==='customers'){
      if(p.startsWith('/admin'))needAdmin(user);else if(!isAllowedShopResource(user,'customers'))fail(403,'Your role cannot access customers.');
      if(method==='GET')return res.json(await listCustomers(c,user,q,q.search));
      if(user.ROLE_CODE==='CASHIER')fail(403,'Cashiers can search customers for sales but cannot change customer records.');
      const id=Number(p.split('/').pop()),b=req.body||{},full=String(b.fullName||[b.firstName,b.lastName].filter(Boolean).join(' ')).trim(),phoneInput=String(b.phone||'').trim(),emailInput=String(b.email||'').trim(),email=emailInput?emailInput.toLowerCase():null,status=activeStatus(b.status,['ACTIVE','INACTIVE','SUSPENDED']);if(email&&(!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email)||Buffer.byteLength(email,'utf8')>320))fail(400,'Enter a valid email address.');const country=customerCountryByName.get(String(b.country||'').trim().toLowerCase());let phone=null,isDemoPhonePlaceholder=false;if(phoneInput){try{const normalized=normalizeCustomerPhone(phoneInput,country?.code,{allowExistingDemoPlaceholder:method==='PUT',allowInternalDemo:method==='PUT',customerId:id});phone=normalized.phone;isDemoPhonePlaceholder=normalized.isDemoPlaceholder;}catch(error){fail(400,error.message);}}
      const shopId=appScope(user,b.shopId);if(['PUT','DELETE'].includes(method)&&user.ROLE_CODE!=='CENTRAL_ADMIN'){const owned=await c.execute(`SELECT CASE WHEN EXISTS(SELECT 1 FROM APP_MEMBERSHIPS WHERE CUSTOMER_ID=:id AND SHOP_ID=:shopId) OR EXISTS(SELECT 1 FROM APP_SALES WHERE CUSTOMER_ID=:id AND SHOP_ID=:shopId) THEN 1 ELSE 0 END OWNED FROM DUAL`,{id,shopId},out);if(!owned.rows[0].OWNED)fail(404,'Customer is not available in your assigned shop.');}
      if(method==='DELETE'){const result=await mutate(pool,async tx=>{const x=await tx.execute(`UPDATE APP_CUSTOMERS SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE CUSTOMER_ID=:id`,{id});if(!x.rowsAffected)fail(404,'Customer not found.');await audit(tx,user,'UPDATE','APP_CUSTOMERS',id);return true;});return res.json({message:'Customer deactivated in Oracle.',isDemo:false});}
      if(!full)fail(400,'Customer full name is required.');
      const result=await mutate(pool,async tx=>{let customerId=id;if(email){const duplicate=await tx.execute(`SELECT COUNT(*) N FROM APP_CUSTOMERS WHERE LOWER(EMAIL)=:email AND (:id IS NULL OR CUSTOMER_ID<>:id)`,{email,id:method==='POST'?null:id});if(n(duplicate.rows[0].N)>0)fail(409,'That email address is already assigned to another customer.');}if(method==='POST'){const x=await tx.execute(`INSERT INTO APP_CUSTOMERS(CUSTOMER_ID,CUSTOMER_CODE,FIRST_NAME,LAST_NAME,FULL_NAME,PHONE,EMAIL,COUNTRY,CITY,ADDRESS,STATUS,REGISTRATION_DATE,DEMO_SEED) VALUES(APP_SEQ_CUSTOMER.NEXTVAL,:code,:firstName,:lastName,:full,:phone,:email,:country,:city,:address,:status,TRUNC(SYSDATE),'N') RETURNING CUSTOMER_ID INTO :id`,{code:`APP-C-${crypto.randomUUID().slice(0,12)}`,firstName:b.firstName||null,lastName:b.lastName||null,full,phone,email,country:b.country||null,city:b.city||null,address:b.address||null,status,id:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER}});customerId=x.outBinds.id[0];}else{if(isDemoPhonePlaceholder){const current=(await tx.execute(`SELECT PHONE,COUNTRY FROM APP_CUSTOMERS WHERE CUSTOMER_ID=:id FOR UPDATE`,{id},out)).rows[0];if(!current||current.PHONE!==phoneInput||String(current.COUNTRY||'').toLowerCase()!==String(b.country||'').trim().toLowerCase())fail(409,'The demonstration placeholder must remain unchanged on its original customer record and country.');}const x=await tx.execute(`UPDATE APP_CUSTOMERS SET FIRST_NAME=:firstName,LAST_NAME=:lastName,FULL_NAME=:full,PHONE=:phone,EMAIL=:email,COUNTRY=:country,CITY=:city,ADDRESS=:address,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE CUSTOMER_ID=:id`,{id,firstName:b.firstName||null,lastName:b.lastName||null,full,phone,email,country:b.country||null,city:b.city||null,address:b.address||null,status});if(!x.rowsAffected)fail(404,'Customer not found.');}await audit(tx,user,method==='POST'?'INSERT':'UPDATE','APP_CUSTOMERS',customerId);return customerId;});return res.status(method==='POST'?201:200).json({message:'Customer saved in Oracle.',customer:{CUSTOMER_ID:result,FULL_NAME:full,PHONE:phone,EMAIL:email,COUNTRY:b.country||null,CITY:b.city||null,ADDRESS:b.address||null,STATUS:status},isDemo:false});
    }
    if(kind==='memberships'){
      if(p.startsWith('/admin'))needAdmin(user);else if(!isAllowedShopResource(user,'memberships'))fail(403,'Your role cannot access memberships.');if(user.ROLE_CODE==='CASHIER'&&method!=='GET')fail(403,'Cashiers cannot change memberships.');
      if(method==='GET')return res.json(await listMemberships(c,user,q));
      const id=Number(p.split('/').pop()),b=req.body||{},shopId=appScope(user,b.shopId),customerId=Number(b.customerId),start=method==='DELETE'?null:isoDate(b.startDate,true),end=method==='DELETE'?null:isoDate(b.endDate),status=method==='DELETE'?'INACTIVE':activeStatus(b.status,['ACTIVE','INACTIVE','EXPIRED']);if(method!=='DELETE'&&(!Number.isInteger(customerId)||!Number.isInteger(shopId)||end&&end<start))fail(400,'Choose a customer, shop, valid membership dates, and status.');
      const result=await mutate(pool,async tx=>{if(method==='POST'||method==='PUT')await assertActiveShop(tx,shopId);if(method==='POST'){const x=await tx.execute(`INSERT INTO APP_MEMBERSHIPS(MEMBERSHIP_ID,MEMBERSHIP_NUMBER,CUSTOMER_ID,SHOP_ID,START_DATE,END_DATE,COMPLETED_MONTHS_AT_SEED,STATUS,DEMO_SEED) VALUES(APP_SEQ_MEMBERSHIP.NEXTVAL,'APP-M-'||TO_CHAR(APP_SEQ_MEMBERSHIP.CURRVAL,'FM0000000000'),:customerId,:shopId,TO_DATE(:startDate,'YYYY-MM-DD'),CASE WHEN :endDate IS NULL THEN NULL ELSE TO_DATE(:endDate,'YYYY-MM-DD') END,0,:status,'N') RETURNING MEMBERSHIP_ID INTO :id`,{customerId,shopId,startDate:start,endDate:end,status,id:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER}});const membershipId=x.outBinds.id[0];await audit(tx,user,'INSERT','APP_MEMBERSHIPS',membershipId);return membershipId;}const x=method==='DELETE'?await tx.execute(`UPDATE APP_MEMBERSHIPS SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE MEMBERSHIP_ID=:id AND (:scopeShop IS NULL OR SHOP_ID=:scopeShop)`,{id,scopeShop:user.ROLE_CODE==='CENTRAL_ADMIN'?null:shopId}):await tx.execute(`UPDATE APP_MEMBERSHIPS SET CUSTOMER_ID=:customerId,SHOP_ID=:shopId,START_DATE=TO_DATE(:startDate,'YYYY-MM-DD'),END_DATE=CASE WHEN :endDate IS NULL THEN NULL ELSE TO_DATE(:endDate,'YYYY-MM-DD') END,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE MEMBERSHIP_ID=:id AND (:scopeShop IS NULL OR SHOP_ID=:scopeShop)`,{id,customerId,shopId,startDate:start,endDate:end,status,scopeShop:user.ROLE_CODE==='CENTRAL_ADMIN'?null:shopId});if(!x.rowsAffected)fail(404,'Membership not found in your authorized scope.');await audit(tx,user,'UPDATE','APP_MEMBERSHIPS',id);return id;});return res.status(method==='POST'?201:200).json({message:'Membership saved in Oracle.',membership:{MEMBERSHIP_ID:result,CUSTOMER_ID:customerId,SHOP_ID:shopId,START_DATE:start,END_DATE:end,STATUS:status},isDemo:false});
    }
    if(kind==='discount-rules'||kind==='discount-sets'){
      if(p.startsWith('/admin'))needAdmin(user);else if(!isAllowedShopResource(user,'discount-rules'))fail(403,'Your role cannot access discount rules.');if(user.ROLE_CODE==='CASHIER'&&method!=='GET')fail(403,'Cashiers cannot change discount rules.');
      if(method==='GET')return res.json(await listRules(c,user,q));
      const id=Number(p.split('/').pop());
      if(method==='POST'){
        const shopId=req.body.shopId==null?null:Number(req.body.shopId);if(shopId==null)fail(400,'The global approved policy is protected; use a shop-specific complete override.');if(user.ROLE_CODE!=='CENTRAL_ADMIN'&&shopId!==Number(user.SHOP_ID))fail(403,'A manager may only publish a rule set for their assigned shop.');
        const status=activeStatus(req.body.status),from=isoDate(req.body.effectiveFrom),to=isoDate(req.body.effectiveTo);if(from&&to&&to<from)fail(400,'Rule set end date cannot precede its start date.');
        const setId=await mutate(pool,async tx=>{await assertActiveShop(tx,shopId);const existing=await tx.execute(`SELECT COUNT(*) N FROM APP_DISCOUNT_RULE_SETS WHERE SHOP_ID=:shopId AND RULE_TYPE='MEMBERSHIP' AND STATUS='ACTIVE'`,{shopId});if(status==='ACTIVE'&&n(existing.rows[0].N)>0)fail(409,'An active membership rule set already exists for this shop.');const x=await tx.execute(`INSERT INTO APP_DISCOUNT_RULE_SETS(RULE_SET_ID,RULE_TYPE,SHOP_ID,STATUS,EFFECTIVE_FROM,EFFECTIVE_TO,DEMO_SEED) VALUES(APP_SEQ_RULE_SET.NEXTVAL,'MEMBERSHIP',:shopId,:status,CASE WHEN :fromDate IS NULL THEN NULL ELSE TO_DATE(:fromDate,'YYYY-MM-DD') END,CASE WHEN :toDate IS NULL THEN NULL ELSE TO_DATE(:toDate,'YYYY-MM-DD') END,'N') RETURNING RULE_SET_ID INTO :id`,{shopId,status,fromDate:from,toDate:to,id:{dir:require('oracledb').BIND_OUT,type:require('oracledb').NUMBER}});const newId=x.outBinds.id[0];for(const tier of POLICY)await tx.execute(`INSERT INTO APP_DISCOUNT_RULES(RULE_ID,RULE_SET_ID,RULE_TYPE,SEQUENCE_NO,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT,DEMO_SEED) VALUES(APP_SEQ_RULE.NEXTVAL,:setId,'MEMBERSHIP',:sequence,:min,:max,:rate,'N')`,{setId:newId,sequence:tier.sequence,min:tier.min,max:tier.max===999?null:tier.max,rate:tier.percent});await audit(tx,user,'INSERT','APP_DISCOUNT_RULE_SETS',newId);return newId;});return res.status(201).json({message:'Complete approved five-tier shop override created.',ruleSetId:setId,isDemo:false});
      }
      if(method==='PUT'||method==='DELETE'){
        const body=req.body||{},status=method==='DELETE'?'INACTIVE':activeStatus(body.status),from=isoDate(body.effectiveFrom),to=isoDate(body.effectiveTo);if(from&&to&&to<from)fail(400,'Rule set end date cannot precede its start date.');const ownShop=user.ROLE_CODE==='CENTRAL_ADMIN'?null:Number(user.SHOP_ID);const result=await mutate(pool,async tx=>{if(status==='ACTIVE'){const existing=(await tx.execute(`SELECT SHOP_ID FROM APP_DISCOUNT_RULE_SETS WHERE RULE_SET_ID=:id AND SHOP_ID IS NOT NULL AND (:ownShop IS NULL OR SHOP_ID=:ownShop) FOR UPDATE`,{id,ownShop},out)).rows[0];if(existing)await assertActiveShop(tx,Number(existing.SHOP_ID));}const x=await tx.execute(`UPDATE APP_DISCOUNT_RULE_SETS SET STATUS=:status,EFFECTIVE_FROM=CASE WHEN :fromDate IS NULL THEN EFFECTIVE_FROM ELSE TO_DATE(:fromDate,'YYYY-MM-DD') END,EFFECTIVE_TO=CASE WHEN :toDate IS NULL THEN EFFECTIVE_TO ELSE TO_DATE(:toDate,'YYYY-MM-DD') END WHERE RULE_SET_ID=:id AND SHOP_ID IS NOT NULL AND (:ownShop IS NULL OR SHOP_ID=:ownShop)`,{id,status,fromDate:from,toDate:to,ownShop});if(!x.rowsAffected)fail(404,'Shop-specific discount rule set not found in your authorized scope.');await audit(tx,user,'UPDATE','APP_DISCOUNT_RULE_SETS',id);return true;});return res.json({message:'Discount rule set updated; approved tier values were preserved.',isDemo:false});
      }
    }
    if(kind==='shop-resource'){
      const m=p.match(/^\/shop\/resources\/([a-z-]+)(?:\/(\d+))?$/),name=m[1],id=Number(m[2]);if(!isAllowedShopResource(user,name))fail(403,`Your role cannot access ${name}.`);
      const handlers={customers:()=>listCustomers(c,user,q,q.search),memberships:()=>listMemberships(c,user,q),categories:()=>listCategories(c,user,q), 'catalog-products':()=>listProducts(c,user,q,q.search),sales:()=>listSales(c,user,q),'discount-rules':()=>listRules(c,user,q),'discount-rule-sets':()=>listRules(c,user,q)};
      handlers.payments=()=>listPayments(c,user,q);handlers['stock-movements']=()=>listStockMovements(c,user,q);
      if(method==='GET'){const fn=handlers[name];if(!fn)fail(404,'Operational resource not found.');return res.json(await fn());}
      if(['customers','memberships','catalog-products','discount-rule-sets'].includes(name)){
        if(name==='customers')return await handle('customers',req,res,pool);
        if(name==='memberships')return await handle('memberships',req,res,pool);
        if(name==='catalog-products')return await handle('catalog-products',req,res,pool);
        return await handle('discount-sets',req,res,pool);
      }
      fail(405,'This operation is not supported for the selected operational resource.');
    }
    if(kind==='sale-create'){
      if(!['CASHIER','SHOP_MANAGER'].includes(user.ROLE_CODE))fail(403,'Only a shop cashier or manager can record a sale.');
      const body={...req.body,clientTransactionId:String(req.body.clientTransactionId||crypto.randomUUID())};
      const result=await mutate(pool,async tx=>{await assertActiveShop(tx,Number(user.SHOP_ID));const proc=await tx.execute(`BEGIN APP_PKG_SALES.PROCESS_SALE(:requestJson,:actorUserId,:shopId,:resultJson); END;`,{requestJson:{val:JSON.stringify(body),type:require('oracledb').CLOB},actorUserId:user.USER_ID,shopId:user.SHOP_ID,resultJson:{dir:require('oracledb').BIND_OUT,type:require('oracledb').STRING,maxSize:4000}});const summary=JSON.parse(proc.outBinds.resultJson);const rows=(await tx.execute(`SELECT S.SALE_ID,S.RECEIPT_NUMBER,S.CLIENT_TRANSACTION_ID,S.SHOP_ID,SH.SHOP_NAME,S.CUSTOMER_ID,NVL(C.FULL_NAME,'Walk-in customer') CUSTOMER_NAME,C.PHONE CUSTOMER_PHONE,S.CASHIER_NAME,S.SALE_DATE,S.SUBTOTAL,S.DISCOUNT_PERCENT,S.DISCOUNT_AMOUNT,S.TOTAL_AMOUNT,S.STATUS,P.PAYMENT_METHOD,P.AMOUNT_RECEIVED,P.CHANGE_AMOUNT FROM APP_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN APP_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID JOIN APP_PAYMENTS P ON P.SALE_ID=S.SALE_ID WHERE S.SALE_ID=:id`,{id:summary.saleId},out)).rows[0];const items=(await tx.execute(`SELECT D.CATALOG_PRODUCT_ID PRODUCT_ID,D.PRODUCT_NAME_SNAPSHOT PRODUCT,D.QUANTITY,D.UNIT_PRICE,D.LINE_SUBTOTAL,D.DISCOUNT_AMOUNT DISCOUNT,D.LINE_TOTAL FROM APP_SALE_DETAILS D WHERE D.SALE_ID=:id ORDER BY D.SALE_DETAIL_ID`,{id:summary.saleId},out)).rows;return {sale:{...rows,id:rows.SALE_ID,receiptNumber:rows.RECEIPT_NUMBER,date:rows.SALE_DATE,customer:rows.CUSTOMER_NAME,shop:rows.SHOP_NAME,cashier:rows.CASHIER_NAME,subtotal:rows.SUBTOTAL,discount:rows.DISCOUNT_AMOUNT,discountRate:rows.DISCOUNT_PERCENT,total:rows.TOTAL_AMOUNT,change:rows.CHANGE_AMOUNT,items:items.map(x=>({productId:x.PRODUCT_ID,product:x.PRODUCT,name:x.PRODUCT,quantity:x.QUANTITY,unitPrice:x.UNIT_PRICE,lineSubtotal:x.LINE_SUBTOTAL,discount:x.DISCOUNT,lineTotal:x.LINE_TOTAL}))}};});return res.status(201).json({message:'Sale recorded in Oracle.',...result,isDemo:false});
    }
    if(kind==='sale-quote'){
      if(!['CASHIER','SHOP_MANAGER'].includes(user.ROLE_CODE))fail(403,'Only a shop cashier or manager can request a sale quote.');
      return res.json(await quoteSale(c,user,req.body||{}));
    }
    if(kind==='admin-dashboard'){
      needAdmin(user);
      const [shops,users,customers,products,memberships,sales,recent,roles,weekly,top,auditRows,recentCustomers]=await Promise.all([
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_SHOPS`,{},out),
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE FROM SDMS_USERS`,{},out),
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_CUSTOMERS`,{},out),
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_PRODUCTS`,{},out),
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='EXPIRED' THEN 1 ELSE 0 END) EXPIRED,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_MEMBERSHIPS`,{},out),
        c.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(CASE WHEN STATUS='COMPLETED' THEN TOTAL_AMOUNT END),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(AVG(CASE WHEN STATUS='COMPLETED' THEN TOTAL_AMOUNT END),0) AVERAGE FROM APP_SALES`,{},out),
        c.execute(`SELECT * FROM (SELECT S.SALE_ID,S.RECEIPT_NUMBER,S.SALE_DATE,S.SUBTOTAL,S.DISCOUNT_AMOUNT,S.TOTAL_AMOUNT,S.CURRENCY_CODE,SH.SHOP_NAME,NVL(C.FULL_NAME,'Walk-in customer') CUSTOMER_NAME FROM APP_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN APP_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID ORDER BY S.SALE_DATE DESC,S.SALE_ID DESC) WHERE ROWNUM<=10`,{},out),
        c.execute(`SELECT ROLE_CODE,ROLE_NAME,COUNT(U.USER_ID) TOTAL,SUM(CASE WHEN U.STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE FROM SDMS_ROLES R LEFT JOIN SDMS_USERS U ON U.ROLE_ID=R.ROLE_ID GROUP BY ROLE_CODE,ROLE_NAME ORDER BY ROLE_CODE`,{},out),
        c.execute(`SELECT TO_CHAR(TRUNC(SALE_DATE,'IW'),'YYYY-MM-DD') PERIOD,COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE FROM APP_SALES WHERE STATUS='COMPLETED' GROUP BY TRUNC(SALE_DATE,'IW') ORDER BY TRUNC(SALE_DATE,'IW')`,{},out),
        c.execute(`SELECT * FROM (SELECT P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,SUM(D.QUANTITY) UNITS,NVL(SUM(D.LINE_TOTAL),0) REVENUE FROM APP_SALE_DETAILS D JOIN APP_SALES S ON S.SALE_ID=D.SALE_ID JOIN APP_PRODUCTS P ON P.CATALOG_PRODUCT_ID=D.CATALOG_PRODUCT_ID WHERE S.STATUS='COMPLETED' GROUP BY P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME ORDER BY UNITS DESC) WHERE ROWNUM<=10`,{},out),
        c.execute(`SELECT ACTION_CODE,TABLE_NAME,ROW_KEY,EVENT_AT FROM (SELECT ACTION_CODE,TABLE_NAME,ROW_KEY,EVENT_AT FROM APP_AUDIT_LOG ORDER BY EVENT_AT DESC,AUDIT_ID DESC) WHERE ROWNUM<=10`,{},out),
        c.execute(`SELECT CUSTOMER_ID,FULL_NAME,STATUS,CREATED_AT FROM (SELECT CUSTOMER_ID,FULL_NAME,STATUS,CREATED_AT FROM APP_CUSTOMERS ORDER BY CREATED_AT DESC,CUSTOMER_ID DESC) WHERE ROWNUM<=10`,{},out),
      ]);
      const missing=await c.execute(`SELECT SETTING_VALUE FROM APP_SYSTEM_SETTINGS WHERE SETTING_KEY='OPERATIONAL_CURRENCY_CODE'`,{},out);
      const result={source:'Oracle operational records',isDemo:false,shops:shops.rows[0],users:users.rows[0],operationalCustomers:customers.rows[0],operationalMemberships:memberships.rows[0],operationalSales:sales.rows[0],operational:{customers:customers.rows[0],memberships:memberships.rows[0],products:products.rows[0],sales:sales.rows[0],currency:missing.rows[0]?.SETTING_VALUE||'RWF',recentSales:recent.rows,recentRegistrations:recentCustomers.rows,weeklySales:weekly.rows,productPerformance:top.rows,recentAudit:auditRows.rows},operationalSchemaInstalled:Object.fromEntries(['APP_CUSTOMERS','APP_MEMBERSHIPS','APP_PRODUCTS','APP_CATEGORIES','APP_DISCOUNT_RULES','APP_SALES','APP_SALE_DETAILS','APP_AUDIT_LOG','APP_SYSTEM_SETTINGS','APP_NOTIFICATIONS'].map(x=>[x,true])),usersByRole:roles.rows};return res.json(result);
    }
    if(kind==='shop-dashboard'){
      if(!['SHOP_MANAGER','CASHIER'].includes(user.ROLE_CODE))fail(403,'A shop role is required.');const shopId=Number(user.SHOP_ID),cashierId=user.ROLE_CODE==='CASHIER'?Number(user.USER_ID):null;
      const [shop,counts,sales,dailySales,latest,products]=await Promise.all([
        c.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId},out),
        c.execute(`SELECT (SELECT COUNT(*) FROM APP_PRODUCTS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE') CATALOG_PRODUCTS,(SELECT COUNT(DISTINCT CUSTOMER_ID) FROM APP_SALES WHERE SHOP_ID=:shopId AND CUSTOMER_ID IS NOT NULL AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)) CUSTOMERS,(SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE') ACTIVE_MEMBERSHIPS,(SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE SHOP_ID=:shopId AND STATUS='EXPIRED') EXPIRED_MEMBERSHIPS,(SELECT COUNT(*) FROM APP_MEMBERSHIPS WHERE SHOP_ID=:shopId AND STATUS='INACTIVE') INACTIVE_MEMBERSHIPS FROM DUAL`,{shopId,cashierId},out),
        c.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(AVG(TOTAL_AMOUNT),0) AVERAGE FROM APP_SALES WHERE SHOP_ID=:shopId AND STATUS='COMPLETED' AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)`,{shopId,cashierId},out),
        c.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS FROM APP_SALES WHERE SHOP_ID=:shopId AND STATUS='COMPLETED' AND TRUNC(SALE_DATE)=TRUNC(SYSDATE) AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)`,{shopId,cashierId},out),
        c.execute(`SELECT * FROM (SELECT SALE_ID,RECEIPT_NUMBER,SALE_DATE,TOTAL_AMOUNT,CURRENCY_CODE,STATUS FROM APP_SALES WHERE SHOP_ID=:shopId AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId) ORDER BY SALE_DATE DESC) WHERE ROWNUM<=10`,{shopId,cashierId},out),
        c.execute(`SELECT COUNT(*) LOW_STOCK FROM APP_PRODUCTS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE' AND TRACK_INVENTORY='Y' AND STOCK_QUANTITY<=REORDER_LEVEL`,{shopId},out)
      ]);if(!shop.rows.length)fail(403,'Your assigned shop is not active.');return res.json({source:'Oracle operational records',isDemo:false,scope:{shopId,shopName:shop.rows[0].SHOP_NAME},shop:shop.rows[0],counts:counts.rows[0],today:dailySales.rows[0],operational:{sales:sales.rows[0],dailySales:dailySales.rows[0],customers:counts.rows[0].CUSTOMERS,activeMemberships:counts.rows[0].ACTIVE_MEMBERSHIPS,membershipStatus:{EXPIRED:counts.rows[0].EXPIRED_MEMBERSHIPS,INACTIVE:counts.rows[0].INACTIVE_MEMBERSHIPS},catalogProducts:counts.rows[0].CATALOG_PRODUCTS,lowStock:products.rows[0].LOW_STOCK},recentSales:latest.rows,lowStock:products.rows[0].LOW_STOCK});
    }
    if(kind==='analytics'){
      const role=user.ROLE_CODE;if(!ROLES.has(role))fail(403,'Analytics are not available for this role.');const requestedShop=['All shops','assigned',''].includes(String(q.shopId??''))?null:q.shopId,scope=appScope(user,requestedShop),start=isoDate(q.startDate)||new Date(Date.now()-89*86400000).toISOString().slice(0,10),end=isoDate(q.endDate)||today(),grain=String(q.grain||'day').toLowerCase();if(end<start||!['day','week','month'].includes(grain))fail(400,'Choose a valid date range and analytics interval.');const cashier=role==='CASHIER'?Number(user.USER_ID):null,periodBinds={startDate:start,endDate:end,shopId:scope,cashierId:cashier},scopeBinds={shopId:scope},membershipPeriodBinds={startDate:start,endDate:end,shopId:scope},shopPeriodBinds={startDate:start,endDate:end,shopId:scope},dateBinds={startDate:start,endDate:end};
      const [customers,memberships,sales,salesTrend,membershipTrend,discountTiers,catalog,productRows,shopsRows,customerRegistrations]=await Promise.all([
        role==='CENTRAL_ADMIN'&&!scope?c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_CUSTOMERS`,{},out):c.execute(`SELECT COUNT(DISTINCT CUSTOMER_ID) TOTAL FROM APP_SALES WHERE STATUS='COMPLETED' AND TRUNC(SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shopId IS NULL OR SHOP_ID=:shopId) AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)`,periodBinds,out),
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='EXPIRED' THEN 1 ELSE 0 END) EXPIRED,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_MEMBERSHIPS WHERE (:shopId IS NULL OR SHOP_ID=:shopId)`,scopeBinds,out),
        c.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(AVG(TOTAL_AMOUNT),0) AVERAGE FROM APP_SALES S WHERE S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shopId IS NULL OR S.SHOP_ID=:shopId) AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId)`,periodBinds,out),
        c.execute(`SELECT TO_CHAR(TRUNC(SALE_DATE,'${grain==='week'?'IW':grain==='month'?'MM':'DD'}'),'YYYY-MM-DD') PERIOD,COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS FROM APP_SALES WHERE STATUS='COMPLETED' AND TRUNC(SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shopId IS NULL OR SHOP_ID=:shopId) AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId) GROUP BY TRUNC(SALE_DATE,'${grain==='week'?'IW':grain==='month'?'MM':'DD'}') ORDER BY TRUNC(SALE_DATE,'${grain==='week'?'IW':grain==='month'?'MM':'DD'}')`,periodBinds,out),
        c.execute(`SELECT TO_CHAR(TRUNC(START_DATE,'MM'),'YYYY-MM') MONTH,COUNT(*) TOTAL FROM APP_MEMBERSHIPS WHERE START_DATE BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shopId IS NULL OR SHOP_ID=:shopId) GROUP BY TRUNC(START_DATE,'MM') ORDER BY TRUNC(START_DATE,'MM')`,membershipPeriodBinds,out),
        c.execute(`SELECT D.TIER,COUNT(*) TRANSACTIONS,NVL(SUM(D.DISCOUNT_AMOUNT),0) DISCOUNTS FROM APP_DISCOUNT_APPLICATIONS D JOIN APP_SALES S ON S.SALE_ID=D.SALE_ID WHERE TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shopId IS NULL OR S.SHOP_ID=:shopId) AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId) GROUP BY D.TIER ORDER BY D.TIER`,periodBinds,out),
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_PRODUCTS WHERE (:shopId IS NULL OR SHOP_ID=:shopId)`,scopeBinds,out),
        c.execute(`SELECT P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,SUM(D.QUANTITY) UNITS,NVL(SUM(D.LINE_TOTAL),0) REVENUE FROM APP_SALE_DETAILS D JOIN APP_SALES S ON S.SALE_ID=D.SALE_ID JOIN APP_PRODUCTS P ON P.CATALOG_PRODUCT_ID=D.CATALOG_PRODUCT_ID WHERE S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shopId IS NULL OR S.SHOP_ID=:shopId) AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId) GROUP BY P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME ORDER BY UNITS DESC FETCH FIRST 10 ROWS ONLY`,periodBinds,out),
        role==='CENTRAL_ADMIN'?c.execute(`SELECT SH.SHOP_ID,SH.SHOP_NAME,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(S.TOTAL_AMOUNT),0) REVENUE FROM SDMS_SHOPS SH LEFT JOIN APP_SALES S ON S.SHOP_ID=SH.SHOP_ID AND S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shopId IS NULL OR S.SHOP_ID=:shopId) WHERE (:shopId IS NULL OR SH.SHOP_ID=:shopId) GROUP BY SH.SHOP_ID,SH.SHOP_NAME ORDER BY REVENUE DESC`,shopPeriodBinds,out):Promise.resolve({rows:[]}),
        role==='CENTRAL_ADMIN'&&!scope?c.execute(`SELECT TO_CHAR(TRUNC(REGISTRATION_DATE,'MM'),'YYYY-MM') PERIOD,COUNT(*) TOTAL FROM APP_CUSTOMERS WHERE REGISTRATION_DATE BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') GROUP BY TRUNC(REGISTRATION_DATE,'MM') ORDER BY TRUNC(REGISTRATION_DATE,'MM')`,dateBinds,out):Promise.resolve({rows:[]})
      ]);return res.json({source:'Oracle operational records',isDemo:false,scope:role==='CENTRAL_ADMIN'?(scope?`shop:${scope}`:'system'):`shop:${scope}`,period:{start,end,grain},installed:{APP_CUSTOMERS:true,APP_MEMBERSHIPS:true,APP_PRODUCTS:true,APP_SALES:true},customers:customers.rows[0],customerRegistrations:customerRegistrations.rows,memberships:memberships.rows[0],sales:sales.rows[0],salesTrend:salesTrend.rows,membershipGrowth:membershipTrend.rows,discountTiers:discountTiers.rows,catalog:catalog.rows[0],productPerformance:productRows.rows,shops:shopsRows.rows});
    }
    if(kind==='reports')return await reports(c,req,res,user);
    return res.status(404).json({message:'Oracle operational route is not implemented.'});
  } finally {if(c)await c.close();}
}

async function reports(c,req,res,user){
  const q=req.query,type=String(q.type||'sales').toLowerCase();if(!ALLOWED_REPORTS[user.ROLE_CODE]?.has(type))fail(403,'This report is not available for your role.');
  const start=isoDate(q.startDate)||new Date(Date.now()-89*86400000).toISOString().slice(0,10),end=isoDate(q.endDate)||today();if(end<start)fail(400,'Choose a valid report date range.');
  let shop=appScope(user,q.shopId),shopLabel='All shops';
  if(user.ROLE_CODE==='CENTRAL_ADMIN'&&q.shop&&q.shop!=='All shops'){
    const selected=await c.execute(`SELECT SHOP_ID,SHOP_NAME FROM SDMS_SHOPS WHERE SHOP_NAME=:name AND STATUS='ACTIVE'`,{name:String(q.shop)},out);
    if(!selected.rows.length)fail(400,'Select an active Oracle shop for this report.');shop=Number(selected.rows[0].SHOP_ID);shopLabel=selected.rows[0].SHOP_NAME;
  } else if(shop!==null) {const selected=await c.execute(`SELECT SHOP_NAME FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId:shop},out);shopLabel=selected.rows[0]?.SHOP_NAME||'Assigned shop';}
  const cashier=user.ROLE_CODE==='CASHIER'?Number(user.USER_ID):null,page=intParam(q.page,1,1,100000),pageSize=intParam(q.pageSize,50,1,500),offset=(page-1)*pageSize;
  const base=`SELECT S.SALE_ID,S.RECEIPT_NUMBER,TO_CHAR(S.SALE_DATE,'YYYY-MM-DD') SALE_DATE,NVL(C.FULL_NAME,'Walk-in customer') CUSTOMER_NAME,NVL(U.FULL_NAME,S.CASHIER_NAME) CASHIER_NAME,SH.SHOP_NAME,S.SUBTOTAL,S.DISCOUNT_AMOUNT,S.TOTAL_AMOUNT,P.PAYMENT_METHOD,S.STATUS,S.CUSTOMER_ID,S.CASHIER_USER_ID,S.SHOP_ID FROM APP_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID LEFT JOIN APP_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID LEFT JOIN APP_PAYMENTS P ON P.SALE_ID=S.SALE_ID WHERE S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR S.SHOP_ID=:shop) AND (:cashier IS NULL OR S.CASHIER_USER_ID=:cashier) AND (:customer IS NULL OR S.CUSTOMER_ID=:customer) AND (:method IS NULL OR P.PAYMENT_METHOD=:method)`;
  const customerId=q.customerId?Number(q.customerId):null;if(customerId!==null&&(!Number.isInteger(customerId)||customerId<1))fail(400,'Choose a valid customer.');
  const binds={startDate:start,endDate:end,shop,cashier,customer:customerId,method:q.paymentMethod&&q.paymentMethod!=='All methods'?q.paymentMethod:null};
  let sql=base,cols=['RECEIPT_NUMBER','SALE_DATE','CUSTOMER_NAME','CASHIER_NAME','SHOP_NAME','SUBTOTAL','DISCOUNT_AMOUNT','TOTAL_AMOUNT','PAYMENT_METHOD','STATUS'],sort='SALE_DATE DESC,SALE_ID DESC';
  const titles={sales:'Sales Reports',payments:'Payment Reports',discounts:'Discount Reports',memberships:'Membership Reports',customers:'Customer Reports',products:'Product Reports',shops:'Shop Performance Reports',cashiers:'Cashier Performance Reports'};
  if(type==='discounts'){sql=`SELECT SALE_ID,RECEIPT_NUMBER,SALE_DATE,CUSTOMER_NAME,CASHIER_NAME,SHOP_NAME,DISCOUNT_AMOUNT,TOTAL_AMOUNT FROM (${base}) WHERE DISCOUNT_AMOUNT>0`;cols=['RECEIPT_NUMBER','SALE_DATE','CUSTOMER_NAME','CASHIER_NAME','SHOP_NAME','DISCOUNT_AMOUNT','TOTAL_AMOUNT'];}
  if(type==='payments'){sql=`SELECT P.PAYMENT_ID,S.RECEIPT_NUMBER,TO_CHAR(S.SALE_DATE,'YYYY-MM-DD') SALE_DATE,SH.SHOP_NAME,NVL(U.FULL_NAME,S.CASHIER_NAME) CASHIER_NAME,P.PAYMENT_METHOD,P.AMOUNT_RECEIVED,P.CHANGE_AMOUNT,P.CURRENCY_CODE,P.PAYMENT_STATUS FROM APP_PAYMENTS P JOIN APP_SALES S ON S.SALE_ID=P.SALE_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID WHERE S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR S.SHOP_ID=:shop) AND (:cashier IS NULL OR S.CASHIER_USER_ID=:cashier) AND (:method IS NULL OR P.PAYMENT_METHOD=:method)`;cols=['PAYMENT_ID','RECEIPT_NUMBER','SALE_DATE','SHOP_NAME','CASHIER_NAME','PAYMENT_METHOD','AMOUNT_RECEIVED','CHANGE_AMOUNT','CURRENCY_CODE','PAYMENT_STATUS'];sort='SALE_DATE DESC,PAYMENT_ID DESC';}
  if(type==='products'){
    sql=`SELECT P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,P.BRAND,SUM(D.QUANTITY) QUANTITY,ROUND(SUM(D.LINE_SUBTOTAL),2) SUBTOTAL,ROUND(SUM(D.DISCOUNT_AMOUNT),2) DISCOUNTS,ROUND(SUM(D.LINE_TOTAL),2) REVENUE FROM APP_SALES S JOIN APP_SALE_DETAILS D ON D.SALE_ID=S.SALE_ID JOIN APP_PRODUCTS P ON P.CATALOG_PRODUCT_ID=D.CATALOG_PRODUCT_ID WHERE S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR S.SHOP_ID=:shop) AND (:cashier IS NULL OR S.CASHIER_USER_ID=:cashier) GROUP BY P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,P.BRAND`;
    cols=['CATALOG_PRODUCT_ID','PRODUCT_NAME','BRAND','QUANTITY','SUBTOTAL','DISCOUNTS','REVENUE'];sort='REVENUE DESC,PRODUCT_NAME,BRAND';
  }
  if(type==='memberships'){
    sql=`SELECT M.MEMBERSHIP_ID,M.MEMBERSHIP_NUMBER,C.FULL_NAME CUSTOMER_NAME,SH.SHOP_NAME,TO_CHAR(M.START_DATE,'YYYY-MM-DD') START_DATE,TO_CHAR(M.END_DATE,'YYYY-MM-DD') END_DATE,M.STATUS FROM APP_MEMBERSHIPS M JOIN APP_CUSTOMERS C ON C.CUSTOMER_ID=M.CUSTOMER_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=M.SHOP_ID WHERE M.START_DATE BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR M.SHOP_ID=:shop) AND (:status IS NULL OR M.STATUS=:status)`;
    cols=['MEMBERSHIP_ID','MEMBERSHIP_NUMBER','CUSTOMER_NAME','SHOP_NAME','START_DATE','END_DATE','STATUS'];sort='START_DATE DESC,MEMBERSHIP_ID DESC';
  }
  if(type==='customers'){
    sql=`SELECT C.CUSTOMER_ID,C.FULL_NAME,C.PHONE,C.EMAIL,C.COUNTRY,C.CITY,COUNT(DISTINCT S.SALE_ID) TRANSACTIONS,NVL(SUM(S.TOTAL_AMOUNT),0) SPEND FROM APP_CUSTOMERS C LEFT JOIN APP_SALES S ON S.CUSTOMER_ID=C.CUSTOMER_ID AND S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR S.SHOP_ID=:shop) AND (:cashier IS NULL OR S.CASHIER_USER_ID=:cashier) WHERE (:shop IS NULL OR EXISTS(SELECT 1 FROM APP_MEMBERSHIPS M WHERE M.CUSTOMER_ID=C.CUSTOMER_ID AND M.SHOP_ID=:shop) OR EXISTS(SELECT 1 FROM APP_SALES X WHERE X.CUSTOMER_ID=C.CUSTOMER_ID AND X.SHOP_ID=:shop AND (:cashier IS NULL OR X.CASHIER_USER_ID=:cashier))) GROUP BY C.CUSTOMER_ID,C.FULL_NAME,C.PHONE,C.EMAIL,C.COUNTRY,C.CITY`;
    cols=['CUSTOMER_ID','FULL_NAME','PHONE','EMAIL','COUNTRY','CITY','TRANSACTIONS','SPEND'];sort='SPEND DESC,FULL_NAME';
  }
  if(type==='shops'){
    sql=`SELECT SH.SHOP_ID,SH.SHOP_NAME,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(S.SUBTOTAL),0) SUBTOTAL,NVL(SUM(S.DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(SUM(S.TOTAL_AMOUNT),0) REVENUE FROM SDMS_SHOPS SH LEFT JOIN APP_SALES S ON S.SHOP_ID=SH.SHOP_ID AND S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR S.SHOP_ID=:shop) WHERE (:shop IS NULL OR SH.SHOP_ID=:shop) GROUP BY SH.SHOP_ID,SH.SHOP_NAME`;
    cols=['SHOP_ID','SHOP_NAME','TRANSACTIONS','SUBTOTAL','DISCOUNTS','REVENUE'];sort='REVENUE DESC,SHOP_NAME';
  }
  if(type==='cashiers'){
    sql=`SELECT S.CASHIER_USER_ID,NVL(U.FULL_NAME,S.CASHIER_NAME) CASHIER_NAME,SH.SHOP_NAME,COUNT(*) TRANSACTIONS,NVL(SUM(S.SUBTOTAL),0) SUBTOTAL,NVL(SUM(S.DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(SUM(S.TOTAL_AMOUNT),0) REVENUE FROM APP_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID WHERE S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR S.SHOP_ID=:shop) AND (:cashier IS NULL OR S.CASHIER_USER_ID=:cashier) GROUP BY S.CASHIER_USER_ID,NVL(U.FULL_NAME,S.CASHIER_NAME),SH.SHOP_NAME`;
    cols=['CASHIER_USER_ID','CASHIER_NAME','SHOP_NAME','TRANSACTIONS','SUBTOTAL','DISCOUNTS','REVENUE'];sort='REVENUE DESC,CASHIER_NAME';
  }
  const status=q.membershipStatus&&q.membershipStatus!=='All statuses'?String(q.membershipStatus).toUpperCase():null;
  const paymentBinds={startDate:start,endDate:end,shop,cashier,method:binds.method};
  const reportBinds=type==='payments'?paymentBinds:type==='memberships'?{startDate:start,endDate:end,shop,status}:
    type==='customers'?{startDate:start,endDate:end,shop,cashier}:
    type==='products'||type==='cashiers'?{startDate:start,endDate:end,shop,cashier}:
    type==='shops'?{startDate:start,endDate:end,shop}:binds;
  const metric=type==='payments'?(await c.execute(`SELECT COUNT(*) TOTAL,NVL(SUM(P.AMOUNT_RECEIVED-P.CHANGE_AMOUNT),0) PAID_AMOUNT,NVL(SUM(P.CHANGE_AMOUNT),0) CHANGE_AMOUNT FROM APP_PAYMENTS P JOIN APP_SALES S ON S.SALE_ID=P.SALE_ID WHERE S.STATUS='COMPLETED' AND TRUNC(S.SALE_DATE) BETWEEN TO_DATE(:startDate,'YYYY-MM-DD') AND TO_DATE(:endDate,'YYYY-MM-DD') AND (:shop IS NULL OR S.SHOP_ID=:shop) AND (:cashier IS NULL OR S.CASHIER_USER_ID=:cashier) AND (:method IS NULL OR P.PAYMENT_METHOD=:method)`,paymentBinds,out)).rows[0]:(await c.execute(`SELECT COUNT(*) TOTAL,NVL(SUM(CASE WHEN STATUS='COMPLETED' THEN TOTAL_AMOUNT END),0) REVENUE,NVL(SUM(CASE WHEN STATUS='COMPLETED' THEN DISCOUNT_AMOUNT END),0) DISCOUNTS FROM (${base})`,binds,out)).rows[0];
  const total=(await c.execute(`SELECT COUNT(*) TOTAL FROM (${sql})`,reportBinds,out)).rows[0].TOTAL;
  const rows=(await c.execute(`${sql} ORDER BY ${sort} OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,{...reportBinds,offset,pageSize},out)).rows;
  const metricRows=type==='memberships'?Object.entries((await c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='EXPIRED' THEN 1 ELSE 0 END) EXPIRED FROM (${sql})`,reportBinds,out)).rows[0]):Object.entries(metric);
  const values=rows.map(row=>cols.map(key=>row[key]));return res.json({type,title:titles[type],generatedAt:new Date().toISOString(),generatedBy:user.FULL_NAME,period:{startDate:start,endDate:end},shop:shopLabel,filters:{startDate:start,endDate:end,shop:shopLabel,customerId:q.customerId||null,paymentMethod:q.paymentMethod||'All methods',membershipStatus:q.membershipStatus||'All statuses'},columns:cols,rows:values,metrics:metricRows.map(([label,value])=>({label,value:String(value??0)})),plot:[],notice:'Calculated from Oracle operational records.',page,pageSize,total,isDemo:false});
}

module.exports={createAppOracleHandler,routeKind};
