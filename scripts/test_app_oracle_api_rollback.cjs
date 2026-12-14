// Runs API-handler integration checks against Oracle inside one uncommitted transaction.
// The handler's commit calls are intercepted; the underlying Oracle connection is rolled back.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const crypto = require('node:crypto');
const oracledb = require('oracledb');
const { createAppOracleHandler } = require('../backend/src/appOracleApi.cjs');
const options = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const tableNames = ['APP_CUSTOMERS','APP_CATEGORIES','APP_PRODUCTS','APP_SUPPLIERS','APP_MEMBERSHIPS','APP_DISCOUNT_RULE_SETS','APP_DISCOUNT_RULES','APP_DISCOUNT_RULE_EXCLUSIONS','APP_SALES','APP_SALE_DETAILS','APP_DISCOUNT_APPLICATIONS','APP_PAYMENTS','APP_STOCK_MOVEMENTS','APP_AUDIT_LOG','APP_NOTIFICATIONS','APP_SYSTEM_SETTINGS','APP_MIGRATION_RUNS','APP_MIGRATION_ID_MAP'];

async function main() {
  const c = await oracledb.getConnection({ user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectString: process.env.DB_CONNECT_STRING });
  let rolledBack = false;
  try {
    const context = (await c.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`, {}, options)).rows[0];
    assert(context.CURRENT_SCHEMA==='SMARTDISCOUNT'&&String(context.SERVICE_NAME).toLowerCase()==='xepdb1','Test refused outside SMARTDISCOUNT/XEPDB1.');
    const actors = (await c.execute(`SELECT U.USER_ID,U.FULL_NAME,R.ROLE_CODE,U.SHOP_ID FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID WHERE U.USER_ID IN (1,41,42) AND U.STATUS='ACTIVE'`, {}, options)).rows;
    const users = Object.fromEntries(actors.map(x=>[x.ROLE_CODE,x]));
    assert(users.CENTRAL_ADMIN&&users.SHOP_MANAGER&&users.CASHIER,'Approved active role test accounts are unavailable.');
    const before = (await c.execute(`SELECT ${tableNames.map((name,i)=>`(SELECT COUNT(*) FROM ${name}) C${i}`).join(',')} FROM DUAL`, {}, options)).rows[0];
    const completedSales=Number((await c.execute(`SELECT COUNT(*) TOTAL FROM APP_SALES WHERE STATUS='COMPLETED'`,{},options)).rows[0].TOTAL);
    const wrappedPool = { getConnection: async () => ({ execute:(...args)=>c.execute(...args), commit:async()=>{}, rollback:async()=>{}, close:async()=>{}, set callTimeout(value){c.callTimeout=value;} }) };
    const handler = createAppOracleHandler({ pool:wrappedPool, mode:'ORACLE', authenticateToken:(req,res,next)=>{req.user=req.testUser;return next();} });
    const invoke = async (roleCode,path,method='GET',query={},body={}) => {
      let status=200,responseBody;
      const req={path,method,query,body,headers:{},testUser:users[roleCode]};
      const res={status(value){status=value;return this;},json(value){responseBody=value;return this;}};
      await handler(req,res,()=>{throw new Error(`Unhandled Oracle route ${method} ${path}`);});
      return {status,body:responseBody};
    };
    const expectStatus=(result,status,label)=>assert(result.status===status,`${label}: expected HTTP ${status}, received ${result.status} (${result.body?.message||'no message'}).`);
    const uuid=crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
    const testName=`APP_ROLLBACK_${uuid}`;

    expectStatus(await invoke('CENTRAL_ADMIN','/admin/dashboard'),200,'Admin dashboard');
    const shops=await invoke('CENTRAL_ADMIN','/admin/shops');
    expectStatus(shops,200,'Existing Oracle shops');
    assert(shops.body.rows.length>=1&&shops.body.rows.some(shop=>Number(shop.SHOP_ID)===6),'Existing Oracle shops were not returned.');
    expectStatus(await invoke('CENTRAL_ADMIN','/dashboard'),403,'Central Admin shop dashboard restriction');
    expectStatus(await invoke('SHOP_MANAGER','/dashboard'),200,'Manager dashboard');
    expectStatus(await invoke('CASHIER','/dashboard'),200,'Cashier dashboard');
    expectStatus(await invoke('SHOP_MANAGER','/admin/dashboard'),403,'Manager system dashboard restriction');
    expectStatus(await invoke('CASHIER','/admin/sales'),403,'Cashier admin sales restriction');
    const managerProducts=await invoke('SHOP_MANAGER','/shop/resources/catalog-products','GET',{shopId:'23',page:1,pageSize:10});
    expectStatus(managerProducts,200,'Manager product scope');assert(managerProducts.body.rows.every(row=>Number(row.SHOP_ID)===Number(users.SHOP_MANAGER.SHOP_ID)),'Manager product query escaped its assigned shop.');
    const managerReport=await invoke('SHOP_MANAGER','/reports','GET',{type:'sales',startDate:'2020-01-01',endDate:'2035-12-31',shopId:'23',page:1,pageSize:500});
    expectStatus(managerReport,200,'Manager shop-scoped report');
    const managerShopName=shops.body.rows.find(shop=>Number(shop.SHOP_ID)===Number(users.SHOP_MANAGER.SHOP_ID))?.SHOP_NAME;
    assert(managerReport.body.rows.every(row=>row[4]===managerShopName),'Manager report escaped the assigned shop.');
    const cashierSales=await invoke('CASHIER','/shop/resources/sales','GET',{shopId:'23',page:1,pageSize:10});
    expectStatus(cashierSales,200,'Cashier sales scope');assert(cashierSales.body.rows.every(row=>Number(row.SHOP_ID)===Number(users.CASHIER.SHOP_ID)&&Number(row.CASHIER_USER_ID)===Number(users.CASHIER.USER_ID)),'Cashier sales query escaped its assigned shop or cashier.');
    expectStatus(await invoke('CASHIER','/shop/resources/catalog-products/1','PUT',{},{}),403,'Cashier product-write restriction');
    expectStatus(await invoke('SHOP_MANAGER','/shop/resources/categories/1','POST',{},{}),405,'Manager shared-category write restriction');

    const testStart='2020-01-01',testEnd='2035-12-31';
    let salesReport,paymentReport;
    for(const type of ['sales','payments','discounts','memberships','customers','products','shops','cashiers']){
      const report=await invoke('CENTRAL_ADMIN','/reports','GET',{type,startDate:testStart,endDate:testEnd,page:1,pageSize:500,shop:'All shops',paymentMethod:'All methods',membershipStatus:'All statuses'});
      expectStatus(report,200,`${type} report`);
      if(type==='sales')salesReport=report.body;
      if(type==='payments')paymentReport=report.body;
    }
    assert(salesReport.total===completedSales,'Oracle sales report row total did not match completed APP_SALES.');
    const reportedRevenue=salesReport.rows.reduce((sum,row)=>sum+Number(row[7]||0),0);
    assert(paymentReport.total===completedSales,'Oracle payments report row total did not match completed APP_PAYMENTS associations.');
    const paidNet=paymentReport.rows.reduce((sum,row)=>sum+Number(row[6]||0)-Number(row[7]||0),0);
    assert(Math.abs(reportedRevenue-paidNet)<0.011,`Payment report net total (${paidNet}) does not reconcile to APP_SALES (${reportedRevenue}).`);
    expectStatus(await invoke('CENTRAL_ADMIN','/analytics','GET',{startDate:testStart,endDate:testEnd,grain:'month',shopId:'All shops'}),200,'Admin analytics');
    expectStatus(await invoke('SHOP_MANAGER','/analytics','GET',{startDate:testStart,endDate:testEnd,grain:'month',shopId:'assigned'}),200,'Manager analytics');
    expectStatus(await invoke('CENTRAL_ADMIN','/admin/payments'),200,'Payment API');
    expectStatus(await invoke('CENTRAL_ADMIN','/admin/stock-movements'),200,'Stock movement API');
    expectStatus(await invoke('CENTRAL_ADMIN','/admin/audit'),200,'Audit API');
    expectStatus(await invoke('CASHIER','/notifications'),200,'Notification API');
    expectStatus(await invoke('CENTRAL_ADMIN','/settings'),200,'Settings API');

    const category=await invoke('CENTRAL_ADMIN','/admin/categories','POST',{}, {name:testName,description:'Rollback API integration test',status:'ACTIVE'});
    expectStatus(category,201,'Category create');const categoryId=Number(category.body.categoryId);
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/categories/${categoryId}`,'PUT',{}, {name:`${testName}_UPDATED`,description:'Updated in rollback transaction',status:'ACTIVE'}),200,'Category update');
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/categories/${categoryId}`,'DELETE'),200,'Category deactivate');

    const customer=await invoke('CENTRAL_ADMIN','/admin/customers','POST',{}, {fullName:testName,country:'Rwanda',city:'Kigali',phone:'+250788000000',status:'ACTIVE'});
    expectStatus(customer,201,'Customer create');const customerId=Number(customer.body.customer.CUSTOMER_ID);
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/customers/${customerId}`,'PUT',{}, {fullName:`${testName} UPDATED`,country:'Rwanda',city:'Kigali',phone:'+250788000000',status:'ACTIVE'}),200,'Customer update');
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/customers/${customerId}`,'PUT',{}, {fullName:`${testName} DEMO PHONE`,country:'Rwanda',city:'Kigali',phone:'+250700000040',status:'ACTIVE'}),200,'Country-matched internal demo phone update');
    const demoPhoneRead=await invoke('CENTRAL_ADMIN','/admin/customers','GET',{search:testName,page:1,pageSize:10});
    expectStatus(demoPhoneRead,200,'Internal demo phone customer read');assert(demoPhoneRead.body.rows.some(row=>Number(row.CUSTOMER_ID)===customerId&&row.PHONE==='+250700000040'),'Customer API did not return the stored internal demo phone.');
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/customers/${customerId}`,'DELETE'),200,'Customer deactivate');

    const product=await invoke('CENTRAL_ADMIN','/admin/catalog-products','POST',{}, {shopId:Number(users.SHOP_MANAGER.SHOP_ID),productName:testName,sku:`SKU-${uuid}`,barcode:`BC-${uuid}`,categoryId,unitOfMeasure:'EA',unitPrice:10,costPrice:5,stockQuantity:5,reorderLevel:1,trackInventory:true,status:'ACTIVE'});
    expectStatus(product,201,'Product create');const productId=Number(product.body.product.CATALOG_PRODUCT_ID);
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/catalog-products/${productId}`,'PUT',{}, {shopId:Number(users.SHOP_MANAGER.SHOP_ID),productName:testName,sku:`SKU-${uuid}`,barcode:`BC-${uuid}`,categoryId,unitOfMeasure:'EA',unitPrice:10,costPrice:5,stockQuantity:3,reorderLevel:1,trackInventory:true,status:'ACTIVE'}),200,'Product update and stock audit');
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/catalog-products/${productId}`,'DELETE'),200,'Product deactivate');

    const membership=await invoke('CENTRAL_ADMIN','/admin/memberships','POST',{}, {customerId,shopId:Number(users.SHOP_MANAGER.SHOP_ID),startDate:'2025-01-01',endDate:null,status:'ACTIVE'});
    expectStatus(membership,201,'Membership create');const membershipId=Number(membership.body.membership.MEMBERSHIP_ID);
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/memberships/${membershipId}`,'PUT',{}, {customerId,shopId:Number(users.SHOP_MANAGER.SHOP_ID),startDate:'2025-01-02',endDate:null,status:'ACTIVE'}),200,'Membership update');
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/memberships/${membershipId}`,'DELETE'),200,'Membership deactivate');

    const policy=await invoke('CENTRAL_ADMIN','/admin/discount-rule-sets','POST',{}, {shopId:Number(users.SHOP_MANAGER.SHOP_ID),status:'INACTIVE'});
    expectStatus(policy,201,'Shop policy create');const ruleSetId=Number(policy.body.ruleSetId);
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/discount-rule-sets/${ruleSetId}`,'PUT',{}, {status:'ACTIVE'}),200,'Shop policy update');
    expectStatus(await invoke('CENTRAL_ADMIN',`/admin/discount-rule-sets/${ruleSetId}`,'DELETE'),200,'Shop policy deactivate');

    await c.rollback();rolledBack=true;
    const after=(await c.execute(`SELECT ${tableNames.map((name,i)=>`(SELECT COUNT(*) FROM ${name}) C${i}`).join(',')} FROM DUAL`,{},options)).rows[0];
    const differences=tableNames.flatMap((name,i)=>Number(before[`C${i}`])===Number(after[`C${i}`])?[]:[{table:name,before:Number(before[`C${i}`]),after:Number(after[`C${i}`])}]);
    assert(!differences.length,`Rollback test changed APP row counts: ${JSON.stringify(differences)}.`);
    console.log(JSON.stringify({context,rolesVerified:Object.keys(users),readAndRoleChecks:'passed',existingShopIds:shops.body.rows.map(shop=>Number(shop.SHOP_ID)),reportTypes:['sales','payments','discounts','memberships','customers','products','shops','cashiers'],salesPaymentReconciliation:{salesRows:salesReport.total,paymentRows:paymentReport.total,reportedRevenue:reportedRevenue,paymentNet:paidNet},crudChecks:['categories','customers','products+stock movement','memberships','shop discount policy'],appRowCountsUnchanged:true,transactionRolledBack:true},null,2));
  } finally {
    if(!rolledBack)await c.rollback().catch(()=>{});
    await c.close();
  }
}

main().catch(error=>{console.error(`Rollback-controlled Oracle API integration test failed (${error.code||error.name}): ${error.message}`);process.exitCode=1;});
