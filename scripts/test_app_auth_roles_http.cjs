// Read-only HTTP authentication and role checks against the configured Oracle database.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const { spawn } = require('node:child_process');
const jwt = require('jsonwebtoken');
const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function main() {
  assert(process.env.SDMS_DATA_MODE === 'ORACLE', 'Test requires SDMS_DATA_MODE=ORACLE.');
  assert(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32, 'JWT secret is unavailable.');
  const port = 4078;
  const server = spawn(process.execPath, ['backend/src/index.cjs'], { cwd: require('node:path').resolve(__dirname, '..'), env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stderr = '';
  server.stderr.on('data', chunk => { stderr += chunk.toString(); });
  const stop = () => { if (!server.killed) server.kill('SIGTERM'); };
  try {
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      if (server.exitCode !== null) throw new Error(`API stopped before startup: ${stderr}`);
      try { const response = await fetch(`http://127.0.0.1:${port}/api/mode`); if (response.ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert(ready, `Oracle API did not start: ${stderr}`);
    const healthResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
    const health = await healthResponse.json();
    assert(healthResponse.status === 200 && health.status === 'connected', `Oracle health check failed (${healthResponse.status}).`);
    const mode = await (await fetch(`http://127.0.0.1:${port}/api/mode`)).json();
    assert(mode.mode === 'ORACLE' && mode.source === 'Oracle operational data', 'API mode is not Oracle.');
    const token = userId => jwt.sign({ sub: String(userId) }, process.env.JWT_SECRET, { expiresIn: '2m' });
    const request = async (userId, path) => {
      const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { headers: { Authorization: `Bearer ${token(userId)}` } });
      return { status: response.status, body: await response.json() };
    };
    const post = async (userId,path,body) => {
      const response=await fetch(`http://127.0.0.1:${port}/api${path}`,{method:'POST',headers:{Authorization:`Bearer ${token(userId)}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    };
    const chatbot = async (userId, question) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chatbot/message`, { method:'POST', headers:{ Authorization:`Bearer ${token(userId)}`, 'Content-Type':'application/json' }, body:JSON.stringify({question,context:[]}) });
      return { status:response.status, body:await response.json() };
    };
    const checks = [
      ['admin dashboard', 1, '/admin/dashboard', 200],
      ['admin sees Oracle operational mode', 1, '/mode', 200],
      ['admin cannot use shop-only dashboard', 1, '/dashboard', 403],
      ['manager shop dashboard', 41, '/dashboard', 200],
      ['cashier shop dashboard', 42, '/dashboard', 200],
      ['manager denied central dashboard', 41, '/admin/dashboard', 403],
      ['cashier denied central dashboard', 42, '/admin/dashboard', 403],
      ['cashier denied central sales list', 42, '/admin/sales', 403],
      ['legacy SDMS catalogue endpoint blocked', 1, '/admin/products', 404]
    ];
    const results = [];
    for (const [label, userId, path, expected] of checks) {
      const result = await request(userId, path);
      assert(result.status === expected, `${label}: expected ${expected}, received ${result.status}.`);
      results.push({ check: label, status: result.status });
    }
    const adminCustomers = await request(1, '/admin/customers?page=1&pageSize=10');
    assert(adminCustomers.status === 200 && adminCustomers.body.total > 0 && adminCustomers.body.rows.length > 0, 'Central Admin customer list did not return APP_CUSTOMERS records.');
    results.push({ check: 'Central Admin customer list', status: adminCustomers.status, total: adminCustomers.body.total });
    const managerCustomers = await request(41, '/shop/resources/customers?page=1&pageSize=10');
    assert(managerCustomers.status === 200 && Array.isArray(managerCustomers.body.rows), 'Shop Manager customer list was not available.');
    results.push({ check: 'Shop Manager scoped customer list', status: managerCustomers.status, total: managerCustomers.body.total });
    const cashierCustomers = await request(42, '/shop/resources/customers?page=1&pageSize=10');
    assert(cashierCustomers.status === 200 && Array.isArray(cashierCustomers.body.rows), 'Cashier read-only customer list was not available.');
    results.push({ check: 'Cashier read-only customer list', status: cashierCustomers.status, total: cashierCustomers.body.total });
    const shopList = await request(1, '/admin/shops?page=1&pageSize=10');
    assert(shopList.status === 200 && Array.isArray(shopList.body.rows) && shopList.body.source === 'Oracle shops', 'Central Admin shop list did not return Oracle records.');
    results.push({ check: 'admin paginated Oracle shop list', status: shopList.status, returned: shopList.body.rows.length, total: shopList.body.total });
    const expectedShops = [
      ['001','Manhattan Fresh Market','+12125550101'],['002','Westbridge Supermarket','+442079460001'],
      ['003','Marché Bellevue','+33465710001'],['004','Rhine Valley Supermarket','+493023125001'],
      ['005','Costa Verde Supermarket',null]
    ];
    assert(expectedShops.every(([code,name,phone])=>shopList.body.rows.some(row=>String(row.SHOP_CODE)===code&&row.SHOP_NAME===name&&row.PHONE===phone)), 'Oracle shop list does not show all five approved names, reserved phones, and safe Spain blank.');
    results.push({check:'all five Oracle shop names and phone display values',status:200,shops:expectedShops.length});
    const salesList = await request(1, '/admin/sales?page=1&pageSize=100');
    assert(salesList.status===200&&salesList.body.rows.length>0&&salesList.body.rows.every(row=>['Daniel Carter','Jean Dupont'].includes(row.CASHIER_NAME)), 'Sales list did not resolve historical cashier display names from current SDMS_USERS records.');
    results.push({check:'sales cashier names resolve from current Oracle users',status:200,returned:salesList.body.rows.length});
    const paymentList=await request(1,'/admin/payments?page=1&pageSize=100');
    assert(paymentList.status===200&&paymentList.body.rows.length>0&&paymentList.body.rows.every(row=>['Daniel Carter','Jean Dupont'].includes(row.CASHIER_NAME)), 'Payment list did not resolve cashier display names from current SDMS_USERS records.');
    results.push({check:'payment cashier names resolve from current Oracle users',status:200,returned:paymentList.body.rows.length});
    const cashierReport=await request(1,'/reports?type=cashiers&startDate=2020-01-01&endDate=2030-12-31&page=1&pageSize=20');
    const cashierNameColumn=cashierReport.body.columns?.indexOf('CASHIER_NAME');
    assert(cashierReport.status===200&&cashierNameColumn>=0&&cashierReport.body.rows.length>0&&cashierReport.body.rows.every(row=>['Daniel Carter','Jean Dupont'].includes(row[cashierNameColumn])), 'Cashier report did not resolve names from current Oracle users.');
    results.push({check:'cashier report resolves current Oracle display names',status:200,returned:cashierReport.body.rows.length});
    if (shopList.body.rows.length) {
      const code = encodeURIComponent(shopList.body.rows[0].SHOP_CODE);
      const filtered = await request(1, `/admin/shops?page=1&pageSize=10&status=ACTIVE&search=${code}`);
      assert(filtered.status === 200 && filtered.body.rows.some(row => row.SHOP_ID === shopList.body.rows[0].SHOP_ID), 'Oracle shop search/status filter did not return the selected active row.');
      results.push({ check: 'admin Oracle shop search and status filter', status: filtered.status, matched: filtered.body.rows.length });
    }
    const brandedProducts = await request(1, '/admin/catalog-products?page=1&pageSize=20&search=HomeBright');
    assert(brandedProducts.status === 200 && Array.isArray(brandedProducts.body.rows) && brandedProducts.body.rows.length > 0 && brandedProducts.body.rows.every(row => row.BRAND === 'HomeBright'), 'Brand search did not return matching APP catalogue products.');
    results.push({ check: 'admin APP product search matches fictional display brand', status: brandedProducts.status, returned: brandedProducts.body.rows.length, brand: 'HomeBright' });
    const productReport = await request(1, '/reports?type=products&startDate=2020-01-01&endDate=2030-12-31&page=1&pageSize=20');
    const brandColumn = productReport.body.columns?.indexOf('BRAND');
    assert(productReport.status === 200 && brandColumn >= 0 && productReport.body.rows?.length > 0 && productReport.body.rows.every(row => typeof row[brandColumn] === 'string' && row[brandColumn].length > 0), 'APP product report did not return current display brands.');
    results.push({ check: 'Oracle product report includes current display brands', status: productReport.status, returned: productReport.body.rows.length });
    for (const [label,userId] of [['manager shop list denied',41],['cashier shop list denied',42]]) {
      const denied = await request(userId, '/admin/shops?page=1&pageSize=10');
      assert(denied.status === 403, `${label}: expected 403, received ${denied.status}.`);
      results.push({ check: label, status: denied.status });
    }
    if (shopList.body.rows.length) {
      const shopDetail = await request(1, `/admin/shops/${shopList.body.rows[0].SHOP_ID}`);
      assert(shopDetail.status === 200 && shopDetail.body.shop?.SHOP_ID === shopList.body.rows[0].SHOP_ID, 'Shop detail route did not return its Oracle record.');
      results.push({ check: 'admin Oracle shop detail', status: shopDetail.status });
    }
    const forgedRole = jwt.sign({ sub: '42', roleCode: 'CENTRAL_ADMIN', shopId: null }, process.env.JWT_SECRET, { expiresIn: '2m' });
    const forged = await fetch(`http://127.0.0.1:${port}/api/admin/dashboard`, { headers: { Authorization: `Bearer ${forgedRole}` } });
    assert(forged.status === 403, `Frontend role claim was trusted (HTTP ${forged.status}).`);
    results.push({ check: 'forged admin role claim ignored; Oracle identity used', status: forged.status });
    for(const [label,userId,question] of [
      ['admin chatbot database answer',1,'How many active shops?'],
      ['admin chatbot current-month sales',1,'What are total sales this month?'],
      ['manager chatbot shop-scoped answer',41,"What were my shop's sales this week?"],
      ['manager chatbot sales today',41,'How many sales were recorded today?'],
      ['manager chatbot shop low-stock list',41,'Which products are running low on stock?'],
      ['manager chatbot membership policy from Oracle package',41,'What membership discount applies for 12 completed months?'],
      ['cashier chatbot own sales today',42,'How many sales have I made today?'],
      ['cashier chatbot cashier-scoped answer',42,'Which products sold best in my shop?']
    ]){
      const result=await chatbot(userId,question);
      assert(result.status===200&&['Oracle Database','Oracle APP_PKG_RULES'].includes(result.body.source)&&typeof result.body.answer==='string',`${label}: Oracle chatbot request failed (${result.status}).`);
      results.push({check:label,status:result.status,source:result.body.source});
    }
    const forbidden=await chatbot(41,'How many active shops?');
    assert(forbidden.status===403,`Manager chatbot accessed Central Admin data (HTTP ${forbidden.status}).`);
    results.push({check:'manager chatbot denied system-wide shop count',status:forbidden.status});
    const cashierForbidden=await chatbot(42,'How many active shops?');
    assert(cashierForbidden.status===403,`Cashier chatbot accessed Central Admin data (HTTP ${cashierForbidden.status}).`);
    results.push({check:'cashier chatbot denied system-wide shop count',status:cashierForbidden.status});
    const managerProducts=await request(41,'/shop/resources/catalog-products?page=1&pageSize=200');
    assert(managerProducts.status===200&&Array.isArray(managerProducts.body.rows),'Manager could not list the authorized shop catalogue for the read-only quote check.');
    const quoteProduct=managerProducts.body.rows.find(row=>row.STATUS==='ACTIVE'&&(row.TRACK_INVENTORY!=='Y'||Number(row.STOCK_QUANTITY)>0));
    if(quoteProduct){
      const quote=await post(41,'/shop/sales/quote',{shopId:999,items:[{productId:quoteProduct.CATALOG_PRODUCT_ID,quantity:1,unitPrice:0}]});
      assert(quote.status===200&&quote.body.isDemo===false&&quote.body.source==='Oracle APP_PKG_RULES and APP operational records'&&Number.isFinite(Number(quote.body.total)),'Read-only Oracle sale quote failed or returned unverified data.');
      results.push({check:'manager Oracle sale quote uses assigned shop and live catalogue data',status:quote.status,source:quote.body.source});
      const managerMemberships=await request(41,'/shop/resources/memberships?page=1&pageSize=200&status=ACTIVE');
      assert(managerMemberships.status===200&&Array.isArray(managerMemberships.body.rows),'Manager could not read authorized membership rows for a quote check.');
      const activeMember=managerMemberships.body.rows.find(row=>row.STATUS==='ACTIVE');
      if(activeMember){
        const memberQuote=await post(41,'/shop/sales/quote',{customerId:activeMember.CUSTOMER_ID,items:[{productId:quoteProduct.CATALOG_PRODUCT_ID,quantity:1}]});
        if(memberQuote.status===200){
          assert(memberQuote.body.status==='Active'&&Number.isFinite(Number(memberQuote.body.discountRate))&&memberQuote.body.policy,'Active-member quote did not return the resolved Oracle rule and amount.');
          results.push({check:'active membership quote resolves Oracle duration and active rule',status:memberQuote.status,rateReturned:true});
        }else{
          assert(memberQuote.status===409&&/membership|policy/i.test(memberQuote.body.message||''),'Active membership quote failed for an unexpected reason.');
          results.push({check:'active membership quote blocked by current Oracle policy/checkout compatibility',status:memberQuote.status,reason:'An active policy or compatible checkout resolver is unavailable.'});
        }
      }else results.push({check:'active membership quote integration',status:'not run',reason:'No active membership was available in the manager scope.'});
    }else results.push({check:'manager Oracle sale quote integration',status:'not run',reason:'No active in-stock product was available.'});
    console.log(JSON.stringify({ mode: mode.mode, oracleHealth: health.status, oracleBackedJwtPermissionRefresh: true, checks: results, databaseWrites: false, passwordLoginTested: false }, null, 2));
  } finally { stop(); }
}

main().catch(error => { console.error(`Oracle HTTP role test failed: ${error.message}`); process.exitCode = 1; });
