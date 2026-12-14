
const path = require('node:path');
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || path.resolve(__dirname, '../../.env') });

const express = require('express');
const oracledb = require('oracledb');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const countryNumbering = new Map(require('./countries.json').map(country=>[country.name,country.code]));
const validCountryPhone=(value,country)=>{const phone=parsePhoneNumberFromString(String(value||''));return Boolean(phone&&phone.isPossible()&&phone.country===countryNumbering.get(country));};
function validateCatalogProductBody(req,res,next){const body=req.body||{},price=Number(body.unitPrice),cost=Number(body.costPrice),stock=Number(body.stockQuantity),reorder=Number(body.reorderLevel),categoryId=Number(body.categoryId),status=String(body.status||'ACTIVE').toUpperCase();if(!Number.isInteger(Number(body.shopId))||Number(body.shopId)<1||!Number.isInteger(categoryId)||categoryId<1||!String(body.productName||'').trim()||!String(body.sku||'').trim()||!String(body.barcode||'').trim()||!String(body.description||'').trim()||!String(body.department||'').trim()||!String(body.commodity||'').trim()||!String(body.brand||'').trim()||!String(body.unitOfMeasure||'').trim()||!Number.isFinite(price)||price<=0||!Number.isFinite(cost)||cost<0||cost>=price||!Number.isFinite(stock)||stock<0||!Number.isFinite(reorder)||reorder<0||!['ACTIVE','INACTIVE'].includes(status))return res.status(400).json({message:'Enter product name, category, unique SKU/barcode, description, classification, brand, unit, positive RWF price, cost, stock, reorder level, shop, and status.'});next();}
const { createAppOracleHandler } = require('./appOracleApi.cjs');
const { canAccessShopDashboard, canAccessShopResource } = require('./roleAccess.cjs');
const {
  CHATBOT_TABLES, ChatbotError, chatbotRoleAllowed, isOracleUnavailableError, safeSchemaFromRows,
  schemaPrompt, validateReadOnlySql, appKnowledge, cleanConversation, systemHelpAnswer,
  approvedDatabaseQuestion, approvedDatabaseAnswer,
  ollamaChat, parseModelJson
} = require('./chatbot.cjs');

const app = express();

app.use((req, res, next) => {
  if (
    process.env.NODE_ENV !== 'production' &&
    req.path === '/api/auth/login'
  ) {
    console.info('[dev] API request', {
      method: req.method,
      path: req.path,
      origin: req.get('Origin') || null,
      contentType: req.get('Content-Type') || null
    });
  }

  next();
});

const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'sdms://app'
]);

app.use((req, res, next) => {
  const origin = req.get('Origin');
  res.vary('Origin');

  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization'
    );
  }

  if (req.method === 'OPTIONS') {
    if (origin && !allowedOrigins.has(origin)) {
      return res.sendStatus(403);
    }

    return res.sendStatus(204);
  }

  next();
});

app.use(express.json());

const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET;
const TOKEN_EXPIRY = '8h';
const DATA_MODE = 'ORACLE';

let pool;

// Retrieve a user's current database details.
async function getUserById(userId) {
  let connection;

  try {
    connection = await pool.getConnection();

    const result = await connection.execute(
      `SELECT
          U.USER_ID,
          U.USERNAME,
          U.FULL_NAME,
          U.EMAIL,
          U.ROLE_ID,
          R.ROLE_CODE,
          R.ROLE_NAME,
          U.SHOP_ID,
          S.SHOP_NAME,
          S.STATUS AS SHOP_STATUS,
          U.STATUS,
          U.FAILED_LOGIN_ATTEMPTS
       FROM SDMS_USERS U
       JOIN SDMS_ROLES R ON R.ROLE_ID = U.ROLE_ID
       LEFT JOIN SDMS_SHOPS S ON S.SHOP_ID = U.SHOP_ID
       WHERE U.USER_ID = :userId`,
      { userId },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    return result.rows[0] || null;
  } finally {
    if (connection) await connection.close();
  }
}

// Check whether a user's account and shop are permitted to log in.
function accountIsAllowed(user) {
  if (!user || user.STATUS !== 'ACTIVE') return false;

  // Preserve the established account-role checks used by the existing login.
  if (user.ROLE_ID === 1) {
    return user.SHOP_ID === null;
  }

  if (user.ROLE_ID === 2 || user.ROLE_ID === 3) {
    return user.SHOP_ID !== null && user.SHOP_STATUS === 'ACTIVE';
  }

  return false;
}

const USER_ROLES = ['CENTRAL_ADMIN', 'SHOP_MANAGER', 'CASHIER'];
function centralAdminOnly(req, res, next) {
  if (req.user?.ROLE_CODE !== 'CENTRAL_ADMIN') {
    return res.status(403).json({ message: 'Only Central Admin can manage user accounts.' });
  }
  return next();
}
function userInput(body, { creating = false } = {}) {
  const fullName = String(body.fullName || '').trim();
  const username = String(body.username || '').trim();
  const roleCode = String(body.roleCode || '').trim().toUpperCase();
  const email = String(body.email || '').trim() || null;
  const status = String(body.status || 'ACTIVE').trim().toUpperCase();
  const password = String(body.password || '');
  if (!fullName || !username || !roleCode || (creating && !password)) {
    return { error: 'Full name, username, role, and a password for new users are required.' };
  }
  if (!USER_ROLES.includes(roleCode)) return { error: 'Select a valid user role.' };
  if (!['ACTIVE', 'INACTIVE'].includes(status)) return { error: 'Select a valid user status.' };
  if (creating && password.length < 10) return { error: 'Password must be at least 10 characters.' };
  if (!creating && password && password.length < 10) return { error: 'Password must be at least 10 characters.' };
  const shopId = roleCode === 'CENTRAL_ADMIN' ? null : Number(body.shopId);
  if (roleCode !== 'CENTRAL_ADMIN' && (!Number.isInteger(shopId) || shopId <= 0)) {
    return { error: 'Shop Manager and Cashier accounts must be assigned to an active shop.' };
  }
  return { fullName, username, roleCode, email, status, password, shopId };
}

// User management is deliberately separate from login; all role and shop IDs
// are resolved from the existing Oracle reference tables.
app.get('/api/users', authenticateToken, centralAdminOnly, async (req, res) => {
  let connection;
  try {
    connection = await pool.getConnection();
    const [users, roles, shops] = await Promise.all([
      connection.execute(`SELECT U.USER_ID, U.USERNAME, U.FULL_NAME, U.EMAIL, U.ROLE_ID, R.ROLE_CODE, R.ROLE_NAME, U.SHOP_ID, S.SHOP_NAME, U.STATUS FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID LEFT JOIN SDMS_SHOPS S ON S.SHOP_ID=U.SHOP_ID ORDER BY U.USER_ID`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
      connection.execute(`SELECT ROLE_ID, ROLE_CODE, ROLE_NAME FROM SDMS_ROLES WHERE ROLE_CODE IN ('CENTRAL_ADMIN','SHOP_MANAGER','CASHIER') ORDER BY ROLE_ID`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
      connection.execute(`SELECT SHOP_ID, SHOP_NAME FROM SDMS_SHOPS WHERE UPPER(STATUS)='ACTIVE' ORDER BY SHOP_NAME`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })
    ]);
    res.json({ users: users.rows, roles: roles.rows, shops: shops.rows });
  } catch (error) {
    console.error('User list error:', error.message);
    res.status(500).json({ message: 'Unable to load users from Oracle.' });
  } finally { if (connection) await connection.close(); }
});

app.post('/api/users', authenticateToken, centralAdminOnly, async (req, res) => {
  const input = userInput(req.body, { creating: true });
  if (input.error) return res.status(400).json({ message: input.error });
  let connection;
  try {
    connection = await pool.getConnection();
    const role = await connection.execute(`SELECT ROLE_ID FROM SDMS_ROLES WHERE ROLE_CODE=:roleCode`, { roleCode: input.roleCode }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
    if (!role.rows[0]) return res.status(400).json({ message: 'The selected role is not configured in SDMS_ROLES.' });
    if (input.shopId !== null) {
      const shop = await connection.execute(`SELECT SHOP_ID FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND UPPER(STATUS)='ACTIVE' FOR UPDATE`, { shopId: input.shopId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      if (!shop.rows[0]) return res.status(400).json({ message: 'Select an active shop.' });
    }
    const duplicate = await connection.execute(`SELECT 1 FROM SDMS_USERS WHERE UPPER(USERNAME)=UPPER(:username)`, { username: input.username });
    if (duplicate.rows.length) return res.status(409).json({ message: 'That username is already in use.' });
    const passwordHash = await bcrypt.hash(input.password, 12);
    await connection.execute(`INSERT INTO SDMS_USERS (USERNAME,PASSWORD_HASH,FULL_NAME,EMAIL,ROLE_ID,SHOP_ID,STATUS) VALUES (:username,:passwordHash,:fullName,:email,:roleId,:shopId,:status)`, { username: input.username, passwordHash, fullName: input.fullName, email: input.email, roleId: role.rows[0].ROLE_ID, shopId: input.shopId, status: input.status }, { autoCommit: true });
    res.status(201).json({ message: 'User created.' });
  } catch (error) {
    console.error('User create error:', error.message);
    res.status(error.errorNum === 1 ? 409 : 500).json({ message: error.errorNum === 1 ? 'That username is already in use.' : 'Unable to create user in Oracle.' });
  } finally { if (connection) await connection.close(); }
});

app.put('/api/users/:userId', authenticateToken, centralAdminOnly, async (req, res) => {
  const input = userInput(req.body);
  if (input.error) return res.status(400).json({ message: input.error });
  const userId = Number(req.params.userId);
  if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ message: 'Invalid user ID.' });
  let connection;
  try {
    connection = await pool.getConnection();
    const role = await connection.execute(`SELECT ROLE_ID FROM SDMS_ROLES WHERE ROLE_CODE=:roleCode`, { roleCode: input.roleCode }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
    if (!role.rows[0]) return res.status(400).json({ message: 'The selected role is not configured in SDMS_ROLES.' });
    if (input.shopId !== null) {
      const shop = await connection.execute(`SELECT SHOP_ID FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND UPPER(STATUS)='ACTIVE' FOR UPDATE`, { shopId: input.shopId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      if (!shop.rows[0]) {
        const existingAssignment = await connection.execute(`SELECT USER_ID FROM SDMS_USERS WHERE USER_ID=:userId AND SHOP_ID=:shopId`, { userId, shopId: input.shopId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
        if (!existingAssignment.rows[0]) return res.status(400).json({ message: 'Select an active shop. An existing inactive-shop assignment may be preserved unchanged.' });
      }
    }
    const duplicate = await connection.execute(`SELECT 1 FROM SDMS_USERS WHERE UPPER(USERNAME)=UPPER(:username) AND USER_ID<>:userId`, { username: input.username, userId });
    if (duplicate.rows.length) return res.status(409).json({ message: 'That username is already in use.' });
    const binds = {
      username: input.username,
      fullName: input.fullName,
      email: input.email,
      roleId: role.rows[0].ROLE_ID,
      shopId: input.shopId,
      status: input.status,
      userId
    };
    const passwordClause = input.password ? ', PASSWORD_HASH=:passwordHash' : '';
    if (input.password) binds.passwordHash = await bcrypt.hash(input.password, 12);
    const result = await connection.execute(`UPDATE SDMS_USERS SET USERNAME=:username,FULL_NAME=:fullName,EMAIL=:email,ROLE_ID=:roleId,SHOP_ID=:shopId,STATUS=:status${passwordClause},UPDATED_AT=SYSTIMESTAMP WHERE USER_ID=:userId`, binds, { autoCommit: true });
    if (!result.rowsAffected) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'User updated.' });
  } catch (error) {
    console.error('User update error:', error.message);
    res.status(error.errorNum === 1 ? 409 : 500).json({ message: error.errorNum === 1 ? 'That username is already in use.' : 'Unable to update user in Oracle.' });
  } finally { if (connection) await connection.close(); }
});

app.delete('/api/users/:userId', authenticateToken, centralAdminOnly, async (req, res) => {
  const userId = Number(req.params.userId);
  if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ message: 'Invalid user ID.' });
  if (userId === Number(req.user.USER_ID)) return res.status(400).json({ message: 'You cannot delete your own account.' });
  let connection;
  try {
    connection = await pool.getConnection();
    const result = await connection.execute(`UPDATE SDMS_USERS SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE USER_ID=:userId`, { userId }, { autoCommit: true });
    if (!result.rowsAffected) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'User deactivated.' });
  } catch (error) {
    console.error('User delete error:', error.message);
    res.status(500).json({ message: 'Unable to delete user in Oracle.' });
  } finally { if (connection) await connection.close(); }
});

// Verify JWT and refresh the user's permissions from Oracle.
async function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await getUserById(decoded.sub);

    if (!accountIsAllowed(user)) {
      return res.status(401).json({ message: 'Account is unavailable.' });
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' ||
        error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Invalid or expired token.' });
    }

    console.error('Authentication error:', error.message);
    return res.status(500).json({ message: 'Authentication service error.' });
  }
}

function requireCentralAdmin(req, res, next) {
  if (req.user?.ROLE_CODE !== 'CENTRAL_ADMIN') {
    return res.status(403).json({ message: 'Only Central Admin can access this resource.' });
  }
  return next();
}

// Operational requests use exactly one configured provider. JWT issuance and
// permission refresh remain Oracle-backed in both modes; mock data never
// substitutes for failed Oracle authentication.
app.use('/api', createAppOracleHandler({ pool: { getConnection: (...args) => pool.getConnection(...args) }, authenticateToken, mode: DATA_MODE }));
// Prevent the legacy route block below from serving operational records out of
// old SDMS business tables when an APP Oracle endpoint has not been registered.
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/admin/') && !['/admin/historical-sales','/admin/households'].includes(req.path)) {
    return res.status(404).json({ message: 'This Oracle operational endpoint is not available.' });
  }
  if (req.path.startsWith('/shop/') && req.path !== '/shop/sales' && !req.path.startsWith('/shop/resources/')) {
    return res.status(404).json({ message: 'This Oracle operational endpoint is not available.' });
  }
  return next();
});
app.get('/api/mode', (req, res) => res.json({
  service: 'sdms-local-api-v1',
  mode: 'ORACLE',
  isDemo: false,
  persistent: true,
  source: 'Oracle operational data',
  authentication: 'Existing Oracle JWT authentication',
  storage: null
}));

async function tableExists(connection, tableName) {
  const result = await connection.execute(
    `SELECT 1 FROM USER_TABLES WHERE TABLE_NAME=:tableName`,
    { tableName }
  );
  return result.rows.length > 0;
}

function schemaNotReady(res, tableName) {
  return res.status(503).json({
    code: 'SCHEMA_NOT_READY',
    message: `${tableName} is not installed. Review and apply docs/central_admin_operational_schema.sql.`
  });
}

// Aggregate summaries use Oracle SQL and never load the imported transaction
// lines into the renderer. Imported baskets remain explicitly historical.
app.get('/api/admin/dashboard', authenticateToken, requireCentralAdmin, async (req, res) => {
  let connection;
  try {
    connection = await pool.getConnection();
    const operationalTables = ['APP_CUSTOMERS','SDMS_MEMBERSHIPS','SDMS_PRODUCT_CATALOG','SDMS_SALES','SDMS_SALE_DETAILS','SDMS_AUDIT_LOG'];
    const operationalSchemaInstalled = Object.fromEntries(await Promise.all(operationalTables.map(async table => [table, await tableExists(connection, table)])));
    const customersInstalled = operationalSchemaInstalled.APP_CUSTOMERS;
    const [shops, users, products, baskets, recent, byRole, trends, topProducts, customers] = await Promise.all([
      connection.execute(`SELECT COUNT(*) TOTAL, SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE, SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_SHOPS`),
      connection.execute(`SELECT COUNT(*) TOTAL, SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE FROM SDMS_USERS`),
      connection.execute(`SELECT COUNT(*) TOTAL FROM SDMS_PRODUCTS`),
      connection.execute(`SELECT COUNT(DISTINCT B.BASKET_ID) TRANSACTIONS, NVL(SUM(L.SALES_VALUE),0) REVENUE, NVL(SUM(-NVL(L.RETAIL_DISC,0)-NVL(L.COUPON_DISC,0)-NVL(L.COUPON_MATCH_DISC,0)),0) DISCOUNTS FROM SDMS_BASKETS B JOIN SDMS_BASKET_LINES L ON L.BASKET_ID=B.BASKET_ID`),
      connection.execute(`SELECT * FROM (SELECT B.BASKET_ID, B.DAY, B.WEEK_NO, B.STORE_ID, NVL(SUM(L.SALES_VALUE),0) SUBTOTAL, NVL(SUM(-NVL(L.RETAIL_DISC,0)-NVL(L.COUPON_DISC,0)-NVL(L.COUPON_MATCH_DISC,0)),0) DISCOUNT_AMOUNT FROM SDMS_BASKETS B LEFT JOIN SDMS_BASKET_LINES L ON L.BASKET_ID=B.BASKET_ID GROUP BY B.BASKET_ID,B.DAY,B.WEEK_NO,B.STORE_ID ORDER BY B.DAY DESC,B.BASKET_ID DESC) WHERE ROWNUM<=10`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
      connection.execute(`SELECT R.ROLE_CODE, R.ROLE_NAME, COUNT(U.USER_ID) TOTAL, SUM(CASE WHEN U.STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE FROM SDMS_ROLES R LEFT JOIN SDMS_USERS U ON U.ROLE_ID=R.ROLE_ID GROUP BY R.ROLE_CODE,R.ROLE_NAME ORDER BY R.ROLE_CODE`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
      connection.execute(`SELECT B.WEEK_NO, NVL(SUM(L.SALES_VALUE),0) REVENUE FROM SDMS_BASKETS B JOIN SDMS_BASKET_LINES L ON L.BASKET_ID=B.BASKET_ID GROUP BY B.WEEK_NO ORDER BY B.WEEK_NO`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
      connection.execute(`SELECT * FROM (SELECT P.PRODUCT_ID,P.DEPARTMENT,P.COMMODITY_DESC,P.BRAND,SUM(L.QUANTITY) QUANTITY,SUM(L.SALES_VALUE) REVENUE FROM SDMS_BASKET_LINES L JOIN SDMS_PRODUCTS P ON P.PRODUCT_ID=L.PRODUCT_ID GROUP BY P.PRODUCT_ID,P.DEPARTMENT,P.COMMODITY_DESC,P.BRAND ORDER BY REVENUE DESC NULLS LAST) WHERE ROWNUM<=10`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
      customersInstalled
         ? connection.execute(`SELECT COUNT(*) TOTAL, SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE, SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_CUSTOMERS`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })
        : Promise.resolve({ rows: [] })
    ]);
    const operational = {
      customers: customersInstalled ? customers.rows[0] : null, memberships: null, products: null, sales: null,
      customerRegistrations: [], membershipGrowth: [], salesTrend: [], productPerformance: [], shopPerformance: [], discountTiers: [], recentSales: [], recentRegistrations: [], recentAudit: []
    };
    if (operationalSchemaInstalled.APP_CUSTOMERS) {
      const registrations = await connection.execute(`SELECT TO_CHAR(TRUNC(CREATED_AT,'MM'),'YYYY-MM') MONTH,COUNT(*) TOTAL FROM APP_CUSTOMERS WHERE CREATED_AT>=ADD_MONTHS(TRUNC(SYSDATE,'MM'),-11) GROUP BY TRUNC(CREATED_AT,'MM') ORDER BY TRUNC(CREATED_AT,'MM')`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      const recentRegistrations = await connection.execute(`SELECT CUSTOMER_ID,FULL_NAME,STATUS,CREATED_AT FROM (SELECT CUSTOMER_ID,FULL_NAME,STATUS,CREATED_AT FROM APP_CUSTOMERS ORDER BY CREATED_AT DESC) WHERE ROWNUM<=10`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      operational.customerRegistrations = registrations.rows;
      operational.recentRegistrations = recentRegistrations.rows;
    }
    if (operationalSchemaInstalled.SDMS_MEMBERSHIPS) {
      const [membershipSummary, membershipTrend] = await Promise.all([
        connection.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' AND START_DATE<=TRUNC(SYSDATE) AND (END_DATE IS NULL OR END_DATE>=TRUNC(SYSDATE)) THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='EXPIRED' OR (STATUS='ACTIVE' AND END_DATE<TRUNC(SYSDATE)) THEN 1 ELSE 0 END) EXPIRED,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_MEMBERSHIPS`),
        connection.execute(`SELECT TO_CHAR(TRUNC(START_DATE,'MM'),'YYYY-MM') MONTH,COUNT(*) TOTAL FROM SDMS_MEMBERSHIPS WHERE START_DATE>=ADD_MONTHS(TRUNC(SYSDATE,'MM'),-11) GROUP BY TRUNC(START_DATE,'MM') ORDER BY TRUNC(START_DATE,'MM')`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })
      ]);
      operational.memberships = membershipSummary.rows[0];
      operational.membershipGrowth = membershipTrend.rows;
    }
    if (operationalSchemaInstalled.SDMS_PRODUCT_CATALOG) {
      const productsSummary = await connection.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_PRODUCT_CATALOG`);
      operational.products = productsSummary.rows[0];
    }
    if (operationalSchemaInstalled.SDMS_SALES) {
      const [salesSummary, salesTrend, discountTiers, recentSales] = await Promise.all([
        connection.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(AVG(TOTAL_AMOUNT),0) AVERAGE FROM SDMS_SALES WHERE STATUS='COMPLETED'`),
        connection.execute(`SELECT TO_CHAR(TRUNC(SALE_DATE,'MM'),'YYYY-MM') MONTH,COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE FROM SDMS_SALES WHERE STATUS='COMPLETED' AND SALE_DATE>=ADD_MONTHS(TRUNC(SYSDATE,'MM'),-11) GROUP BY TRUNC(SALE_DATE,'MM') ORDER BY TRUNC(SALE_DATE,'MM')`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
        connection.execute(`SELECT CASE WHEN MEMBERSHIP_MONTHS IS NULL THEN 'No membership' WHEN MEMBERSHIP_MONTHS<=5 THEN '0-5 months' WHEN MEMBERSHIP_MONTHS<=11 THEN '6-11 months' WHEN MEMBERSHIP_MONTHS<=23 THEN '12-23 months' WHEN MEMBERSHIP_MONTHS<=35 THEN '24-35 months' ELSE '36+ months' END TIER,COUNT(*) TRANSACTIONS,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS FROM SDMS_SALES WHERE STATUS='COMPLETED' AND DISCOUNT_TYPE='MEMBERSHIP' GROUP BY CASE WHEN MEMBERSHIP_MONTHS IS NULL THEN 'No membership' WHEN MEMBERSHIP_MONTHS<=5 THEN '0-5 months' WHEN MEMBERSHIP_MONTHS<=11 THEN '6-11 months' WHEN MEMBERSHIP_MONTHS<=23 THEN '12-23 months' WHEN MEMBERSHIP_MONTHS<=35 THEN '24-35 months' ELSE '36+ months' END ORDER BY 1`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }),
        connection.execute(`SELECT * FROM (SELECT S.SALE_ID,S.RECEIPT_NUMBER,S.SALE_DATE,S.SUBTOTAL,S.TOTAL_AMOUNT,S.DISCOUNT_AMOUNT,S.CURRENCY_CODE,SH.SHOP_NAME FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID WHERE S.STATUS='COMPLETED' ORDER BY S.SALE_DATE DESC) WHERE ROWNUM<=10`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })
      ]);
      operational.sales = salesSummary.rows[0];
      operational.salesTrend = salesTrend.rows;
      operational.discountTiers = discountTiers.rows;
      operational.recentSales = recentSales.rows;
      if (operationalSchemaInstalled.SDMS_SALE_DETAILS && operationalSchemaInstalled.SDMS_PRODUCT_CATALOG) {
        const products = await connection.execute(`SELECT * FROM (SELECT P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,SUM(D.QUANTITY) UNITS,NVL(SUM(D.LINE_TOTAL),0) REVENUE FROM SDMS_SALE_DETAILS D JOIN SDMS_SALES S ON S.SALE_ID=D.SALE_ID JOIN SDMS_PRODUCT_CATALOG P ON P.CATALOG_PRODUCT_ID=D.CATALOG_PRODUCT_ID WHERE S.STATUS='COMPLETED' GROUP BY P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME ORDER BY REVENUE DESC) WHERE ROWNUM<=10`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
        operational.productPerformance = products.rows;
      }
      const shopsPerformance = await connection.execute(`SELECT SH.SHOP_ID,SH.SHOP_NAME,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(S.TOTAL_AMOUNT),0) REVENUE,NVL(SUM(S.DISCOUNT_AMOUNT),0) DISCOUNTS FROM SDMS_SHOPS SH LEFT JOIN SDMS_SALES S ON S.SHOP_ID=SH.SHOP_ID AND S.STATUS='COMPLETED' GROUP BY SH.SHOP_ID,SH.SHOP_NAME ORDER BY REVENUE DESC`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      operational.shopPerformance = shopsPerformance.rows;
    }
    if (operationalSchemaInstalled.SDMS_AUDIT_LOG) {
      const audit = await connection.execute(`SELECT ACTION_CODE,TABLE_NAME,ROW_KEY,EVENT_AT FROM (SELECT ACTION_CODE,TABLE_NAME,ROW_KEY,EVENT_AT FROM SDMS_AUDIT_LOG ORDER BY EVENT_AT DESC) WHERE ROWNUM<=10`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      operational.recentAudit = audit.rows;
    }
    res.json({ source: 'Oracle imported historical data', shops: shops.rows[0], users: users.rows[0], products: products.rows[0], historicalSales: baskets.rows[0], recentHistoricalTransactions: recent.rows, usersByRole: byRole.rows, weeklyHistoricalSales: trends.rows, topHistoricalProducts: topProducts.rows, operationalCustomers: operational.customers, operationalMemberships: operational.memberships, operationalSales: operational.sales, operational, operationalSchemaInstalled });
  } catch (error) {
    console.error('Dashboard query failed:', error.message);
    res.status(500).json({ message: 'Unable to load dashboard information from Oracle.' });
  } finally { if (connection) await connection.close(); }
});

app.get('/api/analytics', authenticateToken, async (req, res) => {
  const roleCode=req.user.ROLE_CODE;
  if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return res.status(403).json({message:'Analytics are not available for this role.'});
  const today=new Date(),endDate=String(req.query.endDate||today.toISOString().slice(0,10)),defaultStart=new Date(today.getTime()-89*86400000).toISOString().slice(0,10),startDate=String(req.query.startDate||defaultStart),requestedGrain=String(req.query.grain||'day').toLowerCase();
  if(!validIsoDate(startDate)||!validIsoDate(endDate)||endDate<startDate)return res.status(400).json({message:'Choose a valid analytics date range.'});
  if(!['day','week','month'].includes(requestedGrain))return res.status(400).json({message:'Choose a supported analytics interval.'});
  let shopId=null;
  if(roleCode==='CENTRAL_ADMIN'&&req.query.shopId&&req.query.shopId!=='All shops'){shopId=Number(req.query.shopId);if(!Number.isInteger(shopId)||shopId<1)return res.status(400).json({message:'Choose a valid shop.'});}
  if(roleCode!=='CENTRAL_ADMIN')shopId=Number(req.user.SHOP_ID);
  const cashierId=roleCode==='CASHIER'?Number(req.user.USER_ID):null;
  const binds={startDate:bindDate(startDate),endDate:bindDate(endDate),shopId,shopIdNull:shopId,cashierId};
  const saleScope=`TRUNC(S.SALE_DATE) BETWEEN :startDate AND :endDate AND (:shopIdNull IS NULL OR S.SHOP_ID=:shopId) AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId) AND S.STATUS='COMPLETED'`;
  let c;
  try{
    c=await pool.getConnection();c.callTimeout=10000;
    const names=['APP_CUSTOMERS','APP_SALES','SDMS_MEMBERSHIPS','SDMS_PRODUCT_CATALOG','SDMS_SALES','SDMS_SALE_DETAILS'];
    const installed=Object.fromEntries(await Promise.all(names.map(async name=>[name,await tableExists(c,name)])));
    const result={source:'Oracle operational records',scope:roleCode==='CENTRAL_ADMIN'?(shopId?`shop:${shopId}`:'system'):`shop:${shopId}`,period:{start:startDate,end:endDate,grain:requestedGrain},installed,customers:null,customerRegistrations:[],memberships:null,sales:null,salesTrend:[],membershipGrowth:[],discountTiers:[],catalog:null,productPerformance:[],shops:[]};
    if(installed.APP_CUSTOMERS&&roleCode==='CENTRAL_ADMIN'&&!shopId){
      const summary=await c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM APP_CUSTOMERS`);
      result.customers=summary.rows[0];
      if(!shopId){const registrations=await c.execute(`SELECT TO_CHAR(TRUNC(CREATED_AT),'YYYY-MM-DD') PERIOD,COUNT(*) TOTAL FROM APP_CUSTOMERS WHERE TRUNC(CREATED_AT) BETWEEN :startDate AND :endDate GROUP BY TRUNC(CREATED_AT) ORDER BY TRUNC(CREATED_AT)`,{startDate:bindDate(startDate),endDate:bindDate(endDate)},{outFormat:oracledb.OUT_FORMAT_OBJECT});result.customerRegistrations=registrations.rows;}
    }
    if(installed.APP_CUSTOMERS&&installed.APP_SALES&&roleCode!=='CENTRAL_ADMIN'){
      const customerTrend=await c.execute(`SELECT TO_CHAR(TRUNC(C.CREATED_AT),'YYYY-MM-DD') PERIOD,COUNT(DISTINCT C.CUSTOMER_ID) TOTAL FROM APP_CUSTOMERS C JOIN APP_SALES S ON S.CUSTOMER_ID=C.CUSTOMER_ID WHERE TRUNC(C.CREATED_AT) BETWEEN :startDate AND :endDate AND S.SHOP_ID=:shopId AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId) GROUP BY TRUNC(C.CREATED_AT) ORDER BY TRUNC(C.CREATED_AT)`,{startDate:bindDate(startDate),endDate:bindDate(endDate),shopId,cashierId},{outFormat:oracledb.OUT_FORMAT_OBJECT});result.customerRegistrations=customerTrend.rows;
    }
    if(installed.SDMS_MEMBERSHIPS&&roleCode!=='CASHIER'){
      const scope=shopId==null?'':' AND SHOP_ID=:shopId';
      const mb=shopId==null?{}:{shopId};
      const [summary,trend]=await Promise.all([
        c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' AND START_DATE<=TRUNC(SYSDATE) AND (END_DATE IS NULL OR END_DATE>=TRUNC(SYSDATE)) THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='EXPIRED' OR (STATUS='ACTIVE' AND END_DATE<TRUNC(SYSDATE)) THEN 1 ELSE 0 END) EXPIRED,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_MEMBERSHIPS WHERE START_DATE BETWEEN :startDate AND :endDate${scope}`,{...mb,startDate:bindDate(startDate),endDate:bindDate(endDate)},{outFormat:oracledb.OUT_FORMAT_OBJECT}),
        c.execute(`SELECT TO_CHAR(TRUNC(START_DATE,'MM'),'YYYY-MM') MONTH,COUNT(*) TOTAL FROM SDMS_MEMBERSHIPS WHERE START_DATE BETWEEN :startDate AND :endDate${scope} GROUP BY TRUNC(START_DATE,'MM') ORDER BY TRUNC(START_DATE,'MM')`,{...mb,startDate:bindDate(startDate),endDate:bindDate(endDate)},{outFormat:oracledb.OUT_FORMAT_OBJECT})
      ]);
      result.memberships=summary.rows[0];result.membershipGrowth=trend.rows;
    }
    if(installed.SDMS_SALES){
      const [summary,trend,tiers]=await Promise.all([
        c.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(AVG(TOTAL_AMOUNT),0) AVERAGE FROM SDMS_SALES S WHERE ${saleScope}`,binds,{outFormat:oracledb.OUT_FORMAT_OBJECT}),
        c.execute(`SELECT TO_CHAR(TRUNC(S.SALE_DATE,'${requestedGrain==='week'?'IW':requestedGrain==='month'?'MM':'DD'}'),'YYYY-MM-DD') PERIOD,COUNT(*) TRANSACTIONS,NVL(SUM(S.TOTAL_AMOUNT),0) REVENUE,NVL(SUM(S.DISCOUNT_AMOUNT),0) DISCOUNTS FROM SDMS_SALES S WHERE ${saleScope} GROUP BY TRUNC(S.SALE_DATE,'${requestedGrain==='week'?'IW':requestedGrain==='month'?'MM':'DD'}') ORDER BY TRUNC(S.SALE_DATE,'${requestedGrain==='week'?'IW':requestedGrain==='month'?'MM':'DD'}')`,binds,{outFormat:oracledb.OUT_FORMAT_OBJECT}),
        c.execute(`SELECT CASE WHEN MEMBERSHIP_MONTHS<=5 THEN '0-5 months' WHEN MEMBERSHIP_MONTHS<=11 THEN '6-11 months' WHEN MEMBERSHIP_MONTHS<=23 THEN '12-23 months' WHEN MEMBERSHIP_MONTHS<=35 THEN '24-35 months' ELSE '36+ months' END TIER,COUNT(*) TRANSACTIONS,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS FROM SDMS_SALES S WHERE ${saleScope} AND DISCOUNT_TYPE='MEMBERSHIP' GROUP BY CASE WHEN MEMBERSHIP_MONTHS<=5 THEN '0-5 months' WHEN MEMBERSHIP_MONTHS<=11 THEN '6-11 months' WHEN MEMBERSHIP_MONTHS<=23 THEN '12-23 months' WHEN MEMBERSHIP_MONTHS<=35 THEN '24-35 months' ELSE '36+ months' END ORDER BY MIN(MEMBERSHIP_MONTHS)`,binds,{outFormat:oracledb.OUT_FORMAT_OBJECT})
      ]);
      result.sales=summary.rows[0];result.salesTrend=trend.rows;result.discountTiers=tiers.rows;
    }
    if(installed.SDMS_PRODUCT_CATALOG){
      const catalog=await c.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_PRODUCT_CATALOG WHERE (:shopIdNull IS NULL OR SHOP_ID=:shopId)`,{shopIdNull:shopId,shopId},{outFormat:oracledb.OUT_FORMAT_OBJECT});result.catalog=catalog.rows[0];
    }
    if(installed.SDMS_SALE_DETAILS&&installed.SDMS_PRODUCT_CATALOG&&installed.SDMS_SALES){
      const products=await c.execute(`SELECT * FROM (SELECT P.PRODUCT_NAME,SUM(D.QUANTITY) UNITS,NVL(SUM(D.LINE_TOTAL),0) REVENUE FROM SDMS_SALE_DETAILS D JOIN SDMS_SALES S ON S.SALE_ID=D.SALE_ID JOIN SDMS_PRODUCT_CATALOG P ON P.CATALOG_PRODUCT_ID=D.CATALOG_PRODUCT_ID WHERE ${saleScope} GROUP BY P.PRODUCT_NAME ORDER BY REVENUE DESC) WHERE ROWNUM<=10`,binds,{outFormat:oracledb.OUT_FORMAT_OBJECT});result.productPerformance=products.rows;
    }
    if(roleCode==='CENTRAL_ADMIN'&&installed.SDMS_SALES&&!shopId){
      const shops=await c.execute(`SELECT SH.SHOP_NAME,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(S.TOTAL_AMOUNT),0) REVENUE,NVL(SUM(S.DISCOUNT_AMOUNT),0) DISCOUNTS FROM SDMS_SHOPS SH LEFT JOIN SDMS_SALES S ON S.SHOP_ID=SH.SHOP_ID AND TRUNC(S.SALE_DATE) BETWEEN :startDate AND :endDate AND S.STATUS='COMPLETED' GROUP BY SH.SHOP_NAME ORDER BY REVENUE DESC`,{startDate:bindDate(startDate),endDate:bindDate(endDate)},{outFormat:oracledb.OUT_FORMAT_OBJECT});result.shops=shops.rows;
    }
    res.json(result);
  }catch(error){console.error('Analytics query failed:',error.message);res.status(500).json({message:'Unable to load analytics from Oracle.'});}finally{if(c)await c.close();}
});

// Shop managers receive their own operational aggregates. Imported Dunnhumby
// store IDs are a separate namespace and are not inferred from SDMS shop codes.
app.get('/api/dashboard', authenticateToken, async (req, res) => {
  if (!canAccessShopDashboard(req.user.ROLE_CODE)) return res.status(403).json({ message: 'This dashboard is available only to assigned shop users.' });
  let connection;
  try {
    connection = await pool.getConnection();
    const shopId = req.user.SHOP_ID;
    const cashierId = req.user.ROLE_CODE === 'CASHIER' ? req.user.USER_ID : null;
    const installed = {};
    for (const table of ['APP_CUSTOMERS', 'APP_SALES', 'SDMS_MEMBERSHIPS', 'SDMS_SALES', 'SDMS_PRODUCT_CATALOG']) {
      installed[table] = await tableExists(connection, table);
    }
    const shopResult=await connection.execute(`SELECT SHOP_ID,SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS FROM SDMS_SHOPS WHERE SHOP_ID=:shopId`,{shopId},{outFormat:oracledb.OUT_FORMAT_OBJECT});
    const dashboard = {
      source: 'Oracle', scope: { shopId, shopName: req.user.SHOP_NAME, shop: shopResult.rows[0]||null },
      operational: { customers: null, activeMemberships: null, membershipStatus: null, sales: null, dailySales: null, catalogProducts: null },
      operationalSchemaInstalled: installed
    };
    if (installed.APP_CUSTOMERS && installed.APP_SALES) {
      const r = await connection.execute(`SELECT COUNT(DISTINCT C.CUSTOMER_ID) TOTAL FROM APP_CUSTOMERS C JOIN APP_SALES S ON S.CUSTOMER_ID=C.CUSTOMER_ID WHERE S.SHOP_ID=:shopId AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId)`, { shopId, cashierId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      dashboard.operational.customers = r.rows[0].TOTAL;
    }
    if (installed.SDMS_MEMBERSHIPS && req.user.ROLE_CODE === 'SHOP_MANAGER') {
      const r = await connection.execute(`SELECT COUNT(*) TOTAL,SUM(CASE WHEN STATUS='ACTIVE' AND START_DATE<=TRUNC(SYSDATE) AND (END_DATE IS NULL OR END_DATE>=TRUNC(SYSDATE)) THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN STATUS='EXPIRED' OR (STATUS='ACTIVE' AND END_DATE<TRUNC(SYSDATE)) THEN 1 ELSE 0 END) EXPIRED,SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_MEMBERSHIPS WHERE SHOP_ID=:shopId`, { shopId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      dashboard.operational.activeMemberships = r.rows[0].ACTIVE;
      dashboard.operational.membershipStatus = r.rows[0];
    }
    if (installed.SDMS_PRODUCT_CATALOG) {
      const r = await connection.execute(`SELECT COUNT(*) TOTAL FROM SDMS_PRODUCT_CATALOG WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`, { shopId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      dashboard.operational.catalogProducts = r.rows[0].TOTAL;
    }
    if (installed.SDMS_SALES) {
      const r = await connection.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS,NVL(AVG(TOTAL_AMOUNT),0) AVERAGE FROM SDMS_SALES WHERE SHOP_ID=:shopId AND STATUS='COMPLETED' AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)`, { shopId, cashierId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      dashboard.operational.sales = r.rows[0];
      const daily=await connection.execute(`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE FROM SDMS_SALES WHERE SHOP_ID=:shopId AND STATUS='COMPLETED' AND SALE_DATE>=TRUNC(SYSDATE) AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)`,{shopId,cashierId},{outFormat:oracledb.OUT_FORMAT_OBJECT});
      dashboard.operational.dailySales=daily.rows[0];
      const trend = await connection.execute(`SELECT TO_CHAR(SALE_DATE,'YYYY-MM-DD') DAY, SUM(TOTAL_AMOUNT) REVENUE FROM SDMS_SALES WHERE SHOP_ID=:shopId AND STATUS='COMPLETED' AND SALE_DATE>=TRUNC(SYSDATE)-6 AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId) GROUP BY TO_CHAR(SALE_DATE,'YYYY-MM-DD') ORDER BY DAY`, { shopId, cashierId }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      dashboard.weeklySales = trend.rows;
    }
    res.json(dashboard);
  } catch (error) {
    console.error('Shop dashboard query failed:', error.message);
    res.status(500).json({ message: 'Unable to load dashboard information from Oracle.' });
  } finally { if (connection) await connection.close(); }
});

app.get('/api/shop/resources/:resource', authenticateToken, async (req,res)=>{
  const resource=String(req.params.resource),shopId=req.user.SHOP_ID,page=Math.max(1,Number.parseInt(req.query.page,10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(req.query.pageSize,10)||50)),offset=(page-1)*pageSize;
  if(!canAccessShopResource(req.user.ROLE_CODE,resource))return res.status(403).json({message:'This resource is not available for your role.'});
  const specs={
    customers:{table:'APP_CUSTOMERS',sql:`SELECT DISTINCT C.CUSTOMER_ID,C.FULL_NAME,C.FIRST_NAME,C.LAST_NAME,C.PHONE,C.EMAIL,C.COUNTRY,C.CITY,C.ADDRESS,C.STATUS FROM APP_CUSTOMERS C JOIN APP_SALES S ON S.CUSTOMER_ID=C.CUSTOMER_ID WHERE S.SHOP_ID=:shopId ORDER BY C.CUSTOMER_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,count:`SELECT COUNT(DISTINCT C.CUSTOMER_ID) FROM APP_CUSTOMERS C JOIN APP_SALES S ON S.CUSTOMER_ID=C.CUSTOMER_ID WHERE S.SHOP_ID=:shopId`},
    memberships:{table:'SDMS_MEMBERSHIPS',sql:`SELECT M.*,C.FULL_NAME CUSTOMER_NAME,SH.SHOP_NAME FROM SDMS_MEMBERSHIPS M JOIN SDMS_CUSTOMERS C ON C.CUSTOMER_ID=M.CUSTOMER_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=M.SHOP_ID WHERE M.SHOP_ID=:shopId ORDER BY M.MEMBERSHIP_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,count:`SELECT COUNT(*) FROM SDMS_MEMBERSHIPS WHERE SHOP_ID=:shopId`},
    'catalog-products':{table:'SDMS_PRODUCT_CATALOG',sql:`SELECT P.*,SH.SHOP_NAME,C.NAME CATEGORY_NAME FROM SDMS_PRODUCT_CATALOG P JOIN SDMS_SHOPS SH ON SH.SHOP_ID=P.SHOP_ID LEFT JOIN SDMS_CATEGORIES C ON C.CATEGORY_ID=P.CATEGORY_ID WHERE P.SHOP_ID=:shopId ORDER BY P.CATALOG_PRODUCT_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,count:`SELECT COUNT(*) FROM SDMS_PRODUCT_CATALOG WHERE SHOP_ID=:shopId`},
    'discount-rules':{table:'SDMS_DISCOUNT_RULES',sql:`SELECT D.*,SH.SHOP_NAME FROM SDMS_DISCOUNT_RULES D LEFT JOIN SDMS_SHOPS SH ON SH.SHOP_ID=D.SHOP_ID WHERE (D.SHOP_ID=:shopId OR D.SHOP_ID IS NULL) AND D.STATUS='ACTIVE' ORDER BY D.RULE_TYPE,D.MIN_MONTHS OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,count:`SELECT COUNT(*) FROM SDMS_DISCOUNT_RULES WHERE (SHOP_ID=:shopId OR SHOP_ID IS NULL) AND STATUS='ACTIVE'`},
    sales:{table:'SDMS_SALES',sql:`SELECT S.*,SH.SHOP_NAME,C.FULL_NAME CUSTOMER_NAME,U.FULL_NAME CASHIER_NAME FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID WHERE S.SHOP_ID=:shopId AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId) ORDER BY S.SALE_DATE DESC,S.SALE_ID DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,count:`SELECT COUNT(*) FROM SDMS_SALES WHERE SHOP_ID=:shopId AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)`}
  };
  let c;
  try{
    c=await pool.getConnection();
    if(resource==='categories'){
      const search=String(req.query.search||'').trim().toUpperCase(),like=`%${search}%`,where=`(:search='%%' OR UPPER(NVL(DEPARTMENT,' ')) LIKE :like1 OR UPPER(NVL(COMMODITY_DESC,' ')) LIKE :like2 OR UPPER(NVL(SUB_COMMODITY_DESC,' ')) LIKE :like3)`;
      const [r,n]=await Promise.all([c.execute(`SELECT DEPARTMENT,COMMODITY_DESC,SUB_COMMODITY_DESC,COUNT(*) PRODUCT_COUNT FROM SDMS_PRODUCTS WHERE ${where} GROUP BY DEPARTMENT,COMMODITY_DESC,SUB_COMMODITY_DESC ORDER BY DEPARTMENT,COMMODITY_DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,{search,like1:like,like2:like,like3:like,offset,pageSize},{outFormat:oracledb.OUT_FORMAT_OBJECT}),c.execute(`SELECT COUNT(*) FROM (SELECT DEPARTMENT,COMMODITY_DESC,SUB_COMMODITY_DESC FROM SDMS_PRODUCTS WHERE ${where} GROUP BY DEPARTMENT,COMMODITY_DESC,SUB_COMMODITY_DESC)`,{search,like1:like,like2:like,like3:like})]);
      return res.json({rows:r.rows,total:n.rows[0][0],page,pageSize,source:'Imported Oracle product classifications',readOnly:true});
    }
    const spec=specs[resource];if(!spec)return res.status(404).json({message:'Unknown shop resource.'});
    if(!await tableExists(c,spec.table))return schemaNotReady(res,spec.table);
    if(resource==='memberships'&&!await tableExists(c,'SDMS_CUSTOMERS'))return schemaNotReady(res,'SDMS_CUSTOMERS');
    if(resource==='sales'&&!await tableExists(c,'SDMS_CUSTOMERS'))return schemaNotReady(res,'SDMS_CUSTOMERS');
    const cashierId=req.user.ROLE_CODE==='CASHIER'?req.user.USER_ID:null;
    const binds=resource==='sales'?{shopId,cashierId,offset,pageSize}:{shopId,offset,pageSize};
    const countBinds=resource==='sales'?{shopId,cashierId}:{shopId};
    const [rows,count]=await Promise.all([c.execute(spec.sql,binds,{outFormat:oracledb.OUT_FORMAT_OBJECT}),c.execute(spec.count,countBinds)]);
    res.json({rows:rows.rows,total:count.rows[0][0],page,pageSize,source:'Oracle operational records'});
  }catch(error){console.error('Shop resource query failed:',error.message);res.status(500).json({message:'Unable to load this shop resource from Oracle.'});}
  finally{if(c)await c.close();}
});

app.post('/api/shop/sales',authenticateToken,async(req,res)=>{
  if(!['SHOP_MANAGER','CASHIER'].includes(req.user.ROLE_CODE))return res.status(403).json({message:'Only an assigned shop user can record a sale.'});
  const shopId=req.user.SHOP_ID,customerId=req.body.customerId==null||req.body.customerId===''?null:Number(req.body.customerId),paymentMethod=String(req.body.paymentMethod||'').trim(),amountReceived=Number(req.body.amountReceived),items=Array.isArray(req.body.items)?req.body.items:[];
  if(customerId!==null&&(!Number.isInteger(customerId)||customerId<1)||!['Cash','Card','Mobile Money'].includes(paymentMethod)||!Number.isFinite(amountReceived)||amountReceived<0||!items.length||items.length>100)return res.status(400).json({message:'Enter a valid customer, payment method, amount received, and sale items.'});
  const grouped=new Map();for(const item of items){const productId=Number(item.productId),quantity=Number(item.quantity);if(!Number.isInteger(productId)||productId<1||!Number.isFinite(quantity)||quantity<=0||quantity>99999)return res.status(400).json({message:'Sale items must have a valid product and positive quantity.'});grouped.set(productId,(grouped.get(productId)||0)+quantity);}
  let c;
  try{
    c=await pool.getConnection();
    for(const table of ['SDMS_SALES','SDMS_SALE_DETAILS','SDMS_PRODUCT_CATALOG','SDMS_MEMBERSHIPS','SDMS_DISCOUNT_RULES'])if(!await operationalTableOr503(c,table,res))return;
    if(customerId!==null&&!await operationalTableOr503(c,'SDMS_CUSTOMERS',res))return;
    const ids=[...grouped.keys()],binds={shopId};const markers=ids.map((id,index)=>{binds[`id${index}`]=id;return `:id${index}`}).join(',');
    const productResult=await c.execute(`SELECT CATALOG_PRODUCT_ID,PRODUCT_NAME,UNIT_PRICE,STOCK_QUANTITY FROM SDMS_PRODUCT_CATALOG WHERE SHOP_ID=:shopId AND STATUS='ACTIVE' AND CATALOG_PRODUCT_ID IN (${markers}) FOR UPDATE`,binds,{outFormat:oracledb.OUT_FORMAT_OBJECT});
    if(productResult.rows.length!==ids.length){await c.rollback();return res.status(400).json({message:'One or more products are unavailable at this shop.'});}
    const lines=productResult.rows.map(product=>{const quantity=grouped.get(Number(product.CATALOG_PRODUCT_ID));if(product.UNIT_PRICE==null||Number(product.UNIT_PRICE)<0)throw Object.assign(new Error('A selected product has no valid price.'),{status:400});if(product.STOCK_QUANTITY!=null&&quantity>Number(product.STOCK_QUANTITY))throw Object.assign(new Error(`${product.PRODUCT_NAME} has insufficient stock.`),{status:409});return {productId:product.CATALOG_PRODUCT_ID,name:product.PRODUCT_NAME,quantity,unitPrice:Number(product.UNIT_PRICE),lineTotal:Math.round(Number(product.UNIT_PRICE)*quantity*100)/100};});
    const subtotal=Math.round(lines.reduce((sum,line)=>sum+line.lineTotal,0)*100)/100;
    let customerName='';if(customerId!==null){const customer=await c.execute(`SELECT FULL_NAME FROM SDMS_CUSTOMERS WHERE CUSTOMER_ID=:customerId AND STATUS='ACTIVE'`,{customerId},{outFormat:oracledb.OUT_FORMAT_OBJECT});if(!customer.rows.length){await c.rollback();return res.status(400).json({message:'Select an active Oracle customer.'});}customerName=customer.rows[0].FULL_NAME;}
    let duration=null,discountRate=0;
    if(customerId!==null){
      const member=await c.execute(`SELECT START_DATE FROM SDMS_MEMBERSHIPS WHERE CUSTOMER_ID=:customerId AND SHOP_ID=:shopId AND STATUS='ACTIVE' AND START_DATE<=TRUNC(SYSDATE) AND (END_DATE IS NULL OR END_DATE>=TRUNC(SYSDATE)) ORDER BY START_DATE DESC FETCH FIRST 1 ROW ONLY`,{customerId,shopId},{outFormat:oracledb.OUT_FORMAT_OBJECT});
      if(member.rows.length){
        const months=await c.execute(`SELECT TRUNC(MONTHS_BETWEEN(TRUNC(SYSDATE),:startDate)) MONTHS FROM DUAL`,{startDate:member.rows[0].START_DATE},{outFormat:oracledb.OUT_FORMAT_OBJECT});duration=Math.max(0,Number(months.rows[0].MONTHS));
        const rules=await c.execute(`SELECT SHOP_ID,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT FROM SDMS_DISCOUNT_RULES WHERE RULE_TYPE='MEMBERSHIP' AND (SHOP_ID=:shopId OR SHOP_ID IS NULL) AND STATUS='ACTIVE' AND (EFFECTIVE_FROM IS NULL OR EFFECTIVE_FROM<=TRUNC(SYSDATE)) AND (EFFECTIVE_TO IS NULL OR EFFECTIVE_TO>=TRUNC(SYSDATE))`,{shopId},{outFormat:oracledb.OUT_FORMAT_OBJECT});
        const shopRules=rules.rows.filter(rule=>Number(rule.SHOP_ID)===Number(shopId)),scopeRules=shopRules.length?shopRules:rules.rows.filter(rule=>rule.SHOP_ID==null);
        const approvedSet=scopeRules.length===membershipTiers.length&&membershipTiers.every(([min,max,rate])=>scopeRules.some(rule=>Number(rule.MIN_MONTHS)===min&&Number(rule.MAX_MONTHS)===max&&Number(rule.DISCOUNT_PERCENT)===rate));
        if(!approvedSet)throw Object.assign(new Error('The active Oracle membership discount set is missing, overlapping, or does not match the approved tiers. Sale was not recorded.'),{status:409});
        const tier=scopeRules.find(rule=>duration>=Number(rule.MIN_MONTHS)&&duration<=Number(rule.MAX_MONTHS));if(!tier)throw Object.assign(new Error('No approved Oracle discount tier covers this membership duration. Sale was not recorded.'),{status:409});discountRate=Number(tier.DISCOUNT_PERCENT);
      }
    }
    const discount=Math.round(subtotal*discountRate)/100,total=Math.max(0,Math.round((subtotal-discount)*100)/100);
    if(amountReceived<total){await c.rollback();return res.status(400).json({message:'Payment received is less than the amount due.'});}
    if(paymentMethod!=='Cash'&&Math.abs(amountReceived-total)>0.009){await c.rollback();return res.status(400).json({message:'Card and Mobile Money payments must match the exact total.'});}
    const receiptNumber=`SD-${shopId}-${Date.now()}-${crypto.randomUUID().slice(0,8).toUpperCase()}`;
    await c.execute(`INSERT INTO SDMS_SALES (RECEIPT_NUMBER,SHOP_ID,CUSTOMER_ID,CASHIER_USER_ID,STATUS,SUBTOTAL,DISCOUNT_AMOUNT,TOTAL_AMOUNT,PAYMENT_METHOD,AMOUNT_RECEIVED,CHANGE_AMOUNT,DISCOUNT_TYPE) VALUES (:receiptNumber,:shopId,:customerId,:cashierId,'COMPLETED',:subtotal,:discount,:total,:paymentMethod,:amountReceived,:changeAmount,:discountType)`,{receiptNumber,shopId,customerId,cashierId:req.user.USER_ID,subtotal,discount,total,paymentMethod,amountReceived,changeAmount:paymentMethod==='Cash'?Math.max(0,amountReceived-total):0,discountType:discountRate?'MEMBERSHIP':null});
    const sale=await c.execute(`SELECT SALE_ID,SALE_DATE FROM SDMS_SALES WHERE RECEIPT_NUMBER=:receiptNumber`,{receiptNumber},{outFormat:oracledb.OUT_FORMAT_OBJECT});const saleId=sale.rows[0].SALE_ID;
    let allocated=0;const detailLines=[];for(let index=0;index<lines.length;index++){const line=lines[index],proposed=index===lines.length-1?Math.round((discount-allocated)*100)/100:Math.round(discount*line.lineTotal/Math.max(subtotal,0.01)*100)/100,lineDiscount=Math.min(Math.max(0,discount-allocated),proposed);allocated+=lineDiscount;detailLines.push({...line,discount:lineDiscount});await c.execute(`INSERT INTO SDMS_SALE_DETAILS (SALE_ID,CATALOG_PRODUCT_ID,PRODUCT_NAME_SNAPSHOT,QUANTITY,UNIT_PRICE,DISCOUNT_AMOUNT,LINE_TOTAL) VALUES (:saleId,:productId,:productName,:quantity,:unitPrice,:discount,:lineTotal)`,{saleId,productId:line.productId,productName:line.name,quantity:line.quantity,unitPrice:line.unitPrice,discount:lineDiscount,lineTotal:Math.max(0,Math.round((line.lineTotal-lineDiscount)*100)/100)});await c.execute(`UPDATE SDMS_PRODUCT_CATALOG SET STOCK_QUANTITY=STOCK_QUANTITY-:quantity,UPDATED_AT=SYSTIMESTAMP WHERE CATALOG_PRODUCT_ID=:productId AND STOCK_QUANTITY IS NOT NULL`,{quantity:line.quantity,productId:line.productId});}
    await c.commit();res.status(201).json({sale:{id:saleId,receiptNumber,date:sale.rows[0].SALE_DATE,customerId,customer:customerName||'Walk-in customer',shop:req.user.SHOP_NAME,cashier:req.user.FULL_NAME,subtotal,discount,total,amountReceived,change:paymentMethod==='Cash'?Math.max(0,amountReceived-total):0,paymentMethod,status:'COMPLETED',discountRate,membershipDuration:duration,items:detailLines}});
  }catch(error){if(c)await c.rollback();if(error.status)return res.status(error.status).json({message:error.message});console.error('Sale creation failed:',error.message);res.status(error.errorNum===1?409:500).json({message:'Sale was not saved to Oracle.'});}
  finally{if(c)await c.close();}
});

// Shop CRUD uses the existing operational table only.
app.get('/api/admin/shops', authenticateToken, requireCentralAdmin, async (req, res) => {
  let connection;
  try {
    connection = await pool.getConnection();
    const result = await connection.execute(`SELECT S.SHOP_ID,S.SHOP_CODE,S.SHOP_NAME,S.ADDRESS,S.PHONE,S.STATUS,S.CREATED_AT,(SELECT U.FULL_NAME FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID WHERE U.SHOP_ID=S.SHOP_ID AND R.ROLE_CODE='SHOP_MANAGER' AND U.STATUS='ACTIVE' FETCH FIRST 1 ROW ONLY) MANAGER_NAME FROM SDMS_SHOPS S ORDER BY S.SHOP_NAME`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
    res.json({ rows: result.rows });
  } catch (error) { console.error('Shop list failed:', error.message); res.status(500).json({ message: 'Unable to load shops from Oracle.' }); }
  finally { if (connection) await connection.close(); }
});

app.post('/api/admin/shops', authenticateToken, requireCentralAdmin, async (req, res) => {
  const shopCode=String(req.body.shopCode||'').trim(), shopName=String(req.body.shopName||'').trim(), address=String(req.body.address||'').trim()||null, phone=String(req.body.phone||'').trim()||null, status=String(req.body.status||'ACTIVE').toUpperCase();
  if(!shopCode||!shopName||!['ACTIVE','INACTIVE'].includes(status))return res.status(400).json({message:'Shop code, shop name, and a valid status are required.'});
  let connection;
  try { connection=await pool.getConnection(); await connection.execute(`INSERT INTO SDMS_SHOPS (SHOP_CODE,SHOP_NAME,ADDRESS,PHONE,STATUS) VALUES (:shopCode,:shopName,:address,:phone,:status)`,{shopCode,shopName,address,phone,status},{autoCommit:true});res.status(201).json({message:'Shop created.'}); }
  catch(error){console.error('Shop create failed:',error.message);res.status(error.errorNum===1?409:500).json({message:error.errorNum===1?'Shop code already exists.':'Unable to create shop in Oracle.'});}
  finally{if(connection)await connection.close();}
});

app.put('/api/admin/shops/:shopId', authenticateToken, requireCentralAdmin, async (req,res)=>{
  const shopId=Number(req.params.shopId),shopCode=String(req.body.shopCode||'').trim(),shopName=String(req.body.shopName||'').trim(),address=String(req.body.address||'').trim()||null,phone=String(req.body.phone||'').trim()||null,status=String(req.body.status||'').toUpperCase();
  if(!Number.isInteger(shopId)||shopId<1||!shopCode||!shopName||!['ACTIVE','INACTIVE'].includes(status))return res.status(400).json({message:'Enter a valid shop code, name, and status.'});
  let connection;
  try{connection=await pool.getConnection();if(status==='INACTIVE'){const assigned=await connection.execute(`SELECT COUNT(*) FROM SDMS_USERS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId});if(assigned.rows[0][0])return res.status(409).json({message:'Reassign or deactivate active users before deactivating this shop.'});}const result=await connection.execute(`UPDATE SDMS_SHOPS SET SHOP_CODE=:shopCode,SHOP_NAME=:shopName,ADDRESS=:address,PHONE=:phone,STATUS=:status WHERE SHOP_ID=:shopId`,{shopId,shopCode,shopName,address,phone,status},{autoCommit:true});if(!result.rowsAffected)return res.status(404).json({message:'Shop not found.'});res.json({message:'Shop updated.'});}
  catch(error){console.error('Shop update failed:',error.message);res.status(error.errorNum===1?409:500).json({message:error.errorNum===1?'Shop code already exists.':'Unable to update shop in Oracle.'});}finally{if(connection)await connection.close();}
});

app.delete('/api/admin/shops/:shopId', authenticateToken, requireCentralAdmin, async (req,res)=>{
  const shopId=Number(req.params.shopId);if(!Number.isInteger(shopId)||shopId<1)return res.status(400).json({message:'Invalid shop ID.'});let connection;
  try{connection=await pool.getConnection();const assigned=await connection.execute(`SELECT COUNT(*) FROM SDMS_USERS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId});if(assigned.rows[0][0])return res.status(409).json({message:'Reassign or deactivate active users before deactivating this shop.'});const result=await connection.execute(`UPDATE SDMS_SHOPS SET STATUS='INACTIVE' WHERE SHOP_ID=:shopId`,{shopId},{autoCommit:true});if(!result.rowsAffected)return res.status(404).json({message:'Shop not found.'});res.json({message:'Shop deactivated.'});}
  catch(error){console.error('Shop deactivation failed:',error.message);res.status(500).json({message:'Unable to deactivate shop in Oracle.'});}finally{if(connection)await connection.close();}
});

// Imported product and household records are read-only source data. No writes
// are made to those tables by operational screens.
app.get('/api/admin/products', authenticateToken, requireCentralAdmin, async (req,res)=>{
  const page=Math.max(1,Number.parseInt(req.query.page,10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(req.query.pageSize,10)||50)),offset=(page-1)*pageSize,search=String(req.query.search||'').trim(),department=String(req.query.department||'').trim(),commodity=String(req.query.commodity||'').trim(),brand=String(req.query.brand||'').trim();let connection;
  try{connection=await pool.getConnection();const searchLike=`%${search.toUpperCase()}%`,criteria=[searchLike,searchLike,searchLike,searchLike,searchLike,searchLike,searchLike,department||null,department||null,commodity||null,commodity||null,brand||null,brand||null];const where=`(:searchEmpty='%%' OR TO_CHAR(P.PRODUCT_ID) LIKE :searchId OR UPPER(NVL(P.DEPARTMENT,' ')) LIKE :searchDepartment OR UPPER(NVL(P.COMMODITY_DESC,' ')) LIKE :searchCommodity OR UPPER(NVL(P.SUB_COMMODITY_DESC,' ')) LIKE :searchSubcommodity OR UPPER(NVL(P.BRAND,' ')) LIKE :searchBrand OR TO_CHAR(P.MANUFACTURER) LIKE :searchManufacturer) AND (:departmentNull IS NULL OR P.DEPARTMENT=:departmentValue) AND (:commodityNull IS NULL OR P.COMMODITY_DESC=:commodityValue) AND (:brandNull IS NULL OR P.BRAND=:brandValue)`;const count=await connection.execute(`SELECT COUNT(*) FROM SDMS_PRODUCTS P WHERE ${where}`,criteria);const rows=await connection.execute(`SELECT PRODUCT_ID,MANUFACTURER,DEPARTMENT,BRAND,COMMODITY_DESC,SUB_COMMODITY_DESC,CURR_SIZE_OF_PRODUCT FROM SDMS_PRODUCTS P WHERE ${where} ORDER BY PRODUCT_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,[...criteria,offset,pageSize],{outFormat:oracledb.OUT_FORMAT_OBJECT});res.json({rows:rows.rows,page,pageSize,total:count.rows[0][0],readOnly:true,source:'SDMS_PRODUCTS imported Dunnhumby data'});}
  catch(error){console.error('Product list failed:',error.message);res.status(500).json({message:'Unable to load imported products from Oracle.'});}finally{if(connection)await connection.close();}
});

app.get('/api/admin/categories', authenticateToken, requireCentralAdmin, async (req,res)=>{
  let connection;try{connection=await pool.getConnection();if(await tableExists(connection,'SDMS_CATEGORIES')){const result=await connection.execute(`SELECT C.CATEGORY_ID,C.NAME,C.DESCRIPTION,C.STATUS,C.CREATED_AT,C.UPDATED_AT,COUNT(P.CATALOG_PRODUCT_ID) PRODUCT_COUNT FROM SDMS_CATEGORIES C LEFT JOIN SDMS_PRODUCT_CATALOG P ON P.CATEGORY_ID=C.CATEGORY_ID GROUP BY C.CATEGORY_ID,C.NAME,C.DESCRIPTION,C.STATUS,C.CREATED_AT,C.UPDATED_AT ORDER BY C.NAME`,{}, {outFormat:oracledb.OUT_FORMAT_OBJECT});return res.json({rows:result.rows,readOnly:false,source:'Oracle operational categories'});}const result=await connection.execute(`SELECT DEPARTMENT,COMMODITY_DESC,SUB_COMMODITY_DESC,BRAND,COUNT(*) PRODUCT_COUNT FROM SDMS_PRODUCTS GROUP BY DEPARTMENT,COMMODITY_DESC,SUB_COMMODITY_DESC,BRAND ORDER BY DEPARTMENT,COMMODITY_DESC,SUB_COMMODITY_DESC FETCH FIRST 500 ROWS ONLY`,{}, {outFormat:oracledb.OUT_FORMAT_OBJECT});res.json({rows:result.rows,readOnly:true,source:'Distinct imported SDMS_PRODUCTS classification fields'});}catch(error){console.error('Category list failed:',error.message);res.status(500).json({message:'Unable to load product classifications from Oracle.'});}finally{if(connection)await connection.close();}
});

app.post('/api/admin/categories',authenticateToken,requireCentralAdmin,async(req,res)=>{const name=String(req.body.name||'').trim(),description=String(req.body.description||'').trim(),status=String(req.body.status||'ACTIVE').toUpperCase();if(!name||!description||!['ACTIVE','INACTIVE'].includes(status))return res.status(400).json({message:'Enter a category name, description, and valid status.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_CATEGORIES',res))return;await c.execute(`INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION,STATUS) VALUES (:name,:description,:status)`,{name,description,status},{autoCommit:true});res.status(201).json({message:'Category created.'});}catch(e){console.error('Category create failed:',e.message);res.status(e.errorNum===1?409:500).json({message:e.errorNum===1?'A category with that name already exists.':'Unable to create category in Oracle.'});}finally{if(c)await c.close();}});
app.put('/api/admin/categories/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id),name=String(req.body.name||'').trim(),description=String(req.body.description||'').trim(),status=String(req.body.status||'ACTIVE').toUpperCase();if(!Number.isInteger(id)||!name||!description||!['ACTIVE','INACTIVE'].includes(status))return res.status(400).json({message:'Enter valid category details.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_CATEGORIES',res))return;const result=await c.execute(`UPDATE SDMS_CATEGORIES SET NAME=:name,DESCRIPTION=:description,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE CATEGORY_ID=:id`,{id,name,description,status},{autoCommit:true});if(!result.rowsAffected)return res.status(404).json({message:'Category not found.'});res.json({message:'Category updated.'});}catch(e){console.error('Category update failed:',e.message);res.status(e.errorNum===1?409:500).json({message:e.errorNum===1?'A category with that name already exists.':'Unable to update category in Oracle.'});}finally{if(c)await c.close();}});
app.delete('/api/admin/categories/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id);if(!Number.isInteger(id))return res.status(400).json({message:'Invalid category ID.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_CATEGORIES',res))return;const result=await c.execute(`UPDATE SDMS_CATEGORIES SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE CATEGORY_ID=:id`,{id},{autoCommit:true});if(!result.rowsAffected)return res.status(404).json({message:'Category not found.'});res.json({message:'Category deactivated.'});}catch(e){console.error('Category deactivation failed:',e.message);res.status(500).json({message:'Unable to deactivate category in Oracle.'});}finally{if(c)await c.close();}});

app.get('/api/admin/historical-sales', authenticateToken, requireCentralAdmin, async (req,res)=>{
  const page=Math.max(1,Number.parseInt(req.query.page,10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(req.query.pageSize,10)||50)),offset=(page-1)*pageSize,search=String(req.query.search||'').trim(),storeId=Number(req.query.storeId)||null;let connection;
  try{connection=await pool.getConnection();const searchLike=`%${search}%`,criteria=[searchLike,searchLike,searchLike,searchLike,storeId,storeId],where=`(:searchEmpty='%%' OR TO_CHAR(B.BASKET_ID) LIKE :searchBasket OR TO_CHAR(B.HOUSEHOLD_KEY) LIKE :searchHousehold OR TO_CHAR(B.STORE_ID) LIKE :searchStore) AND (:storeIdNull IS NULL OR B.STORE_ID=:storeIdValue)`;const count=await connection.execute(`SELECT COUNT(*) FROM SDMS_BASKETS B WHERE ${where}`,criteria);const rows=await connection.execute(`SELECT B.BASKET_ID,B.HOUSEHOLD_KEY,B.DAY,B.WEEK_NO,B.STORE_ID,NVL(SUM(L.SALES_VALUE),0) SUBTOTAL,NVL(SUM(-NVL(L.RETAIL_DISC,0)-NVL(L.COUPON_DISC,0)-NVL(L.COUPON_MATCH_DISC,0)),0) DISCOUNT_AMOUNT FROM SDMS_BASKETS B LEFT JOIN SDMS_BASKET_LINES L ON L.BASKET_ID=B.BASKET_ID WHERE ${where} GROUP BY B.BASKET_ID,B.HOUSEHOLD_KEY,B.DAY,B.WEEK_NO,B.STORE_ID ORDER BY B.DAY DESC,B.BASKET_ID DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,[...criteria,offset,pageSize],{outFormat:oracledb.OUT_FORMAT_OBJECT});res.json({rows:rows.rows,page,pageSize,total:count.rows[0][0],source:'Imported Dunnhumby historical baskets',readOnly:true,dateWarning:'Imported DAY and WEEK_NO are dataset indices, not calendar dates.'});}
  catch(error){console.error('Historical sales list failed:',error.message);res.status(500).json({message:'Unable to load historical transactions from Oracle.'});}finally{if(connection)await connection.close();}
});

app.get('/api/admin/households', authenticateToken, requireCentralAdmin, async (req,res)=>{
  const page=Math.max(1,Number.parseInt(req.query.page,10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(req.query.pageSize,10)||50)),offset=(page-1)*pageSize;let connection;
  try{connection=await pool.getConnection();const count=await connection.execute(`SELECT COUNT(*) FROM SDMS_HOUSEHOLDS`);const rows=await connection.execute(`SELECT HOUSEHOLD_KEY,AGE_DESC,MARITAL_STATUS_CODE,INCOME_DESC,HOMEOWNER_DESC,HH_COMP_DESC,HOUSEHOLD_SIZE_DESC,KID_CATEGORY_DESC FROM SDMS_HOUSEHOLDS ORDER BY HOUSEHOLD_KEY OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,{offset,pageSize},{outFormat:oracledb.OUT_FORMAT_OBJECT});res.json({rows:rows.rows,page,pageSize,total:count.rows[0][0],readOnly:true,source:'Imported anonymous household demographics',notice:'These historical household keys are not named operational customers.'});}catch(error){console.error('Household list failed:',error.message);res.status(500).json({message:'Unable to load imported household records.'});}finally{if(connection)await connection.close();}
});

// Operational customer identities come only from APP_CUSTOMERS.
app.get('/api/admin/customers', authenticateToken, requireCentralAdmin, async (req,res)=>{
  let connection;
  try{
    connection=await pool.getConnection();
    if(!await tableExists(connection,'APP_CUSTOMERS'))return schemaNotReady(res,'APP_CUSTOMERS');
    const page=Math.max(1,Number.parseInt(req.query.page,10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(req.query.pageSize,10)||50)),offset=(page-1)*pageSize,search=String(req.query.search||'').trim().toUpperCase(),like=`%${search}%`;
    const where=`(:searchEmpty='%%' OR UPPER(C.FULL_NAME) LIKE :searchName OR UPPER(NVL(C.PHONE,' ')) LIKE :searchPhone OR UPPER(NVL(C.EMAIL,' ')) LIKE :searchEmail OR TO_CHAR(C.CUSTOMER_ID) LIKE :searchId)`;
    const binds={searchEmpty:like,searchName:like,searchPhone:like,searchEmail:like,searchId:like};
    const count=await connection.execute(`SELECT COUNT(*) FROM APP_CUSTOMERS C WHERE ${where}`,binds);
    const rows=await connection.execute(`SELECT C.CUSTOMER_ID,C.FULL_NAME,C.FIRST_NAME,C.LAST_NAME,C.PHONE,C.EMAIL,C.COUNTRY,C.CITY,C.ADDRESS,C.STATUS FROM APP_CUSTOMERS C WHERE ${where} ORDER BY C.CUSTOMER_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,{...binds,offset,pageSize},{outFormat:oracledb.OUT_FORMAT_OBJECT});
    res.json({rows:rows.rows,total:count.rows[0][0],page,pageSize,source:'APP_CUSTOMERS'});
  }catch(error){console.error('Operational customer list failed:',error.message);res.status(500).json({message:'Unable to load customers from APP_CUSTOMERS.'});}
  finally{if(connection)await connection.close();}
});

// These operational APIs only activate after the separately supplied additive
// migration is reviewed and run. They never map anonymous history into customers.
for (const [route,table] of [['memberships','SDMS_MEMBERSHIPS'],['discount-rules','SDMS_DISCOUNT_RULES'],['catalog-products','SDMS_PRODUCT_CATALOG'],['sales','SDMS_SALES']]) {
  app.get(`/api/admin/${route}`, authenticateToken, requireCentralAdmin, async (req,res)=>{
    let connection;
    try{
      connection=await pool.getConnection();
      if(!await tableExists(connection,table))return schemaNotReady(res,table);
      const page=Math.max(1,Number.parseInt(req.query.page,10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(req.query.pageSize,10)||50)),offset=(page-1)*pageSize,search=String(req.query.search||'').trim().toUpperCase(),like=`%${search}%`;
      let countSql=`SELECT COUNT(*) FROM ${table}`,sql=`SELECT * FROM ${table} ORDER BY 1 OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`,countBinds=[],rowBinds=[offset,pageSize];
      if(route==='memberships')sql=`SELECT M.*,C.FULL_NAME CUSTOMER_NAME,S.SHOP_NAME FROM SDMS_MEMBERSHIPS M JOIN SDMS_CUSTOMERS C ON C.CUSTOMER_ID=M.CUSTOMER_ID JOIN SDMS_SHOPS S ON S.SHOP_ID=M.SHOP_ID ORDER BY M.MEMBERSHIP_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      if(route==='discount-rules')sql=`SELECT D.*,S.SHOP_NAME FROM SDMS_DISCOUNT_RULES D LEFT JOIN SDMS_SHOPS S ON S.SHOP_ID=D.SHOP_ID ORDER BY D.RULE_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      if(route==='catalog-products')sql=`SELECT P.*,S.SHOP_NAME,C.NAME CATEGORY_NAME FROM SDMS_PRODUCT_CATALOG P JOIN SDMS_SHOPS S ON S.SHOP_ID=P.SHOP_ID LEFT JOIN SDMS_CATEGORIES C ON C.CATEGORY_ID=P.CATEGORY_ID ORDER BY P.CATALOG_PRODUCT_ID OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      if(route==='sales'){
        const where=`(:search1='%%' OR UPPER(S.RECEIPT_NUMBER) LIKE :search2 OR UPPER(NVL(C.FULL_NAME,' ')) LIKE :search3 OR UPPER(NVL(SH.SHOP_NAME,' ')) LIKE :search4 OR UPPER(S.STATUS) LIKE :search5)`;
        countSql=`SELECT COUNT(*) FROM SDMS_SALES S LEFT JOIN SDMS_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID WHERE ${where}`;
        sql=`SELECT S.*,SH.SHOP_NAME,C.FULL_NAME CUSTOMER_NAME,U.FULL_NAME CASHIER_NAME FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID WHERE ${where} ORDER BY S.SALE_DATE DESC,S.SALE_ID DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
        countBinds=[like,like,like,like,like];rowBinds=[...countBinds,offset,pageSize];
      }
      const count=await connection.execute(countSql,countBinds);
      const rows=await connection.execute(sql,rowBinds,{outFormat:oracledb.OUT_FORMAT_OBJECT});
      res.json({rows:rows.rows,total:count.rows[0][0],page,pageSize});
    }catch(error){console.error(`${table} list failed:`,error.message);res.status(500).json({message:`Unable to load ${route} from Oracle.`});}
    finally{if(connection)await connection.close();}
  });
}

const validIsoDate=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(`${value}T00:00:00Z`);return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value;};
const bindDate=value=>value?new Date(`${value}T00:00:00Z`):null;
async function operationalTableOr503(connection,table,res){if(!await tableExists(connection,table)){schemaNotReady(res,table);return false;}return true;}

app.post('/api/admin/customers',authenticateToken,requireCentralAdmin,async(req,res)=>{const fullName=String(req.body.fullName||'').trim(),phone=String(req.body.phone||'').trim()||null,email=String(req.body.email||'').trim()||null,country=String(req.body.country||'').trim()||null,city=String(req.body.city||'').trim()||null,address=String(req.body.address||'').trim()||null,status=String(req.body.status||'ACTIVE').toUpperCase();if(!fullName||!['ACTIVE','INACTIVE'].includes(status)||phone&&!validCountryPhone(phone,country))return res.status(400).json({message:'Enter a customer name and valid country-matched phone number, or leave the phone blank.'});const [firstName,...lastNames]=fullName.split(/\s+/);let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'APP_CUSTOMERS',res))return;const result=await c.execute(`INSERT INTO APP_CUSTOMERS (FIRST_NAME,LAST_NAME,FULL_NAME,PHONE,EMAIL,COUNTRY,CITY,ADDRESS,STATUS) VALUES (:firstName,:lastName,:fullName,:phone,:email,:country,:city,:address,:status) RETURNING CUSTOMER_ID INTO :customerId`,{firstName,lastName:lastNames.join(' ')||null,fullName,phone:phone?parsePhoneNumberFromString(phone).number:null,email,country,city,address,status,customerId:{dir:oracledb.BIND_OUT,type:oracledb.NUMBER}},{autoCommit:true});res.status(201).json({customer:{CUSTOMER_ID:result.outBinds.customerId[0],FULL_NAME:fullName,PHONE:phone?parsePhoneNumberFromString(phone).number:null,EMAIL:email,COUNTRY:country,CITY:city,ADDRESS:address,STATUS:status}});}catch(e){console.error('Customer create failed:',e.message);res.status(500).json({message:'Unable to create customer in APP_CUSTOMERS.'});}finally{if(c)await c.close();}});
app.put('/api/admin/customers/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id),fullName=String(req.body.fullName||'').trim(),phone=String(req.body.phone||'').trim()||null,email=String(req.body.email||'').trim()||null,country=String(req.body.country||'').trim()||null,city=String(req.body.city||'').trim()||null,address=String(req.body.address||'').trim()||null,status=String(req.body.status||'ACTIVE').toUpperCase();if(!Number.isInteger(id)||!fullName||!['ACTIVE','INACTIVE'].includes(status)||phone&&!validCountryPhone(phone,country))return res.status(400).json({message:'Enter valid customer details and a valid country-matched phone number, or leave the phone blank.'});const [firstName,...lastNames]=fullName.split(/\s+/);let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'APP_CUSTOMERS',res))return;const r=await c.execute(`UPDATE APP_CUSTOMERS SET FIRST_NAME=:firstName,LAST_NAME=:lastName,FULL_NAME=:fullName,PHONE=:phone,EMAIL=:email,COUNTRY=:country,CITY=:city,ADDRESS=:address,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE CUSTOMER_ID=:id`,{id,firstName,lastName:lastNames.join(' ')||null,fullName,phone:phone?parsePhoneNumberFromString(phone).number:null,email,country,city,address,status},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Customer not found.'});res.json({message:'Customer updated.'});}catch(e){console.error('Customer update failed:',e.message);res.status(500).json({message:'Unable to update customer in APP_CUSTOMERS.'});}finally{if(c)await c.close();}});
app.delete('/api/admin/customers/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id);if(!Number.isInteger(id))return res.status(400).json({message:'Invalid customer ID.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'APP_CUSTOMERS',res))return;const r=await c.execute(`UPDATE APP_CUSTOMERS SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE CUSTOMER_ID=:id`,{id},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Customer not found.'});res.json({message:'Customer deactivated.'});}catch(e){console.error('Customer deactivation failed:',e.message);res.status(500).json({message:'Unable to deactivate customer in APP_CUSTOMERS.'});}finally{if(c)await c.close();}});

app.post('/api/admin/memberships',authenticateToken,requireCentralAdmin,async(req,res)=>{const customerId=Number(req.body.customerId),shopId=Number(req.body.shopId),start=req.body.startDate,end=req.body.endDate||null,status=String(req.body.status||'ACTIVE').toUpperCase();if(!Number.isInteger(customerId)||!Number.isInteger(shopId)||!validIsoDate(start)||end&&(!validIsoDate(end)||end<start)||!['ACTIVE','INACTIVE','EXPIRED'].includes(status))return res.status(400).json({message:'Enter a customer, shop, valid membership dates, and status.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_MEMBERSHIPS',res))return;const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId});if(!shop.rows.length)return res.status(400).json({message:'Memberships must be assigned to an active shop.'});const r=await c.execute(`INSERT INTO SDMS_MEMBERSHIPS (CUSTOMER_ID,SHOP_ID,START_DATE,END_DATE,STATUS) VALUES (:customerId,:shopId,:startDate,:endDate,:status)`,{customerId,shopId,startDate:bindDate(start),endDate:bindDate(end),status},{autoCommit:true});res.status(201).json({message:'Membership created.'});}catch(e){console.error('Membership create failed:',e.message);res.status(e.errorNum===2291?400:500).json({message:e.errorNum===2291?'Customer or shop does not exist.':'Unable to create membership in Oracle.'});}finally{if(c)await c.close();}});
app.put('/api/admin/memberships/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id),customerId=Number(req.body.customerId),shopId=Number(req.body.shopId),start=req.body.startDate,end=req.body.endDate||null,status=String(req.body.status||'ACTIVE').toUpperCase();if(!Number.isInteger(id)||!Number.isInteger(customerId)||!Number.isInteger(shopId)||!validIsoDate(start)||end&&(!validIsoDate(end)||end<start)||!['ACTIVE','INACTIVE','EXPIRED'].includes(status))return res.status(400).json({message:'Enter valid membership details.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_MEMBERSHIPS',res))return;const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId});if(!shop.rows.length)return res.status(400).json({message:'Memberships must be assigned to an active shop.'});const r=await c.execute(`UPDATE SDMS_MEMBERSHIPS SET CUSTOMER_ID=:customerId,SHOP_ID=:shopId,START_DATE=:startDate,END_DATE=:endDate,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE MEMBERSHIP_ID=:id`,{id,customerId,shopId,startDate:bindDate(start),endDate:bindDate(end),status},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Membership not found.'});res.json({message:'Membership updated.'});}catch(e){console.error('Membership update failed:',e.message);res.status(e.errorNum===2291?400:500).json({message:e.errorNum===2291?'Customer or shop does not exist.':'Unable to update membership in Oracle.'});}finally{if(c)await c.close();}});
app.delete('/api/admin/memberships/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id);let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_MEMBERSHIPS',res))return;const r=await c.execute(`UPDATE SDMS_MEMBERSHIPS SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE MEMBERSHIP_ID=:id`,{id},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Membership not found.'});res.json({message:'Membership deactivated.'});}catch(e){console.error('Membership deactivation failed:',e.message);res.status(500).json({message:'Unable to deactivate membership.'});}finally{if(c)await c.close();}});

const membershipTiers=[[0,5,0],[6,11,1],[12,23,2],[24,35,3],[36,999,4]];
function discountRuleInput(body){const ruleType=String(body.ruleType||'MEMBERSHIP').toUpperCase(),shopId=body.shopId==null||body.shopId===''?null:Number(body.shopId),minMonths=body.minMonths===''||body.minMonths==null?null:Number(body.minMonths),maxMonths=body.maxMonths===''||body.maxMonths==null?null:Number(body.maxMonths),discountPercent=Number(body.discountPercent),from=body.effectiveFrom||null,to=body.effectiveTo||null,status=String(body.status||'ACTIVE').toUpperCase();if(!['MEMBERSHIP','SALE'].includes(ruleType)||shopId!==null&&(!Number.isInteger(shopId)||shopId<1)||!Number.isFinite(discountPercent)||discountPercent<0||discountPercent>100||!['ACTIVE','INACTIVE'].includes(status)||from&&!validIsoDate(from)||to&&!validIsoDate(to)||from&&to&&to<from)return {error:'Enter a valid rule type, percentage, scope, dates, and status.'};if(ruleType==='MEMBERSHIP'&&(!Number.isInteger(minMonths)||!Number.isInteger(maxMonths)||!membershipTiers.some(t=>t[0]===minMonths&&t[1]===maxMonths&&t[2]===discountPercent)))return {error:'Membership rules must use one of the approved duration and rate tiers.'};if(ruleType==='SALE'&&(minMonths!==null||maxMonths!==null))return {error:'SALE rules cannot use membership-duration ranges.'};return {ruleType,shopId,minMonths,maxMonths,discountPercent,from,to,status};}
app.post('/api/admin/discount-rules',authenticateToken,requireCentralAdmin,async(req,res)=>{const x=discountRuleInput(req.body);if(x.error)return res.status(400).json({message:x.error});if(x.ruleType==='MEMBERSHIP')return res.status(400).json({message:'Membership rules must be saved as a complete five-tier set.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_DISCOUNT_RULES',res))return;if(x.shopId&&x.status==='ACTIVE'){const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId:x.shopId});if(!shop.rows.length)return res.status(400).json({message:'Active shop-specific rules require an active shop.'});}await c.execute(`INSERT INTO SDMS_DISCOUNT_RULES (RULE_TYPE,SHOP_ID,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT,EFFECTIVE_FROM,EFFECTIVE_TO,STATUS) VALUES (:ruleType,:shopId,:minMonths,:maxMonths,:discountPercent,:effectiveFrom,:effectiveTo,:status)`,{...x,effectiveFrom:bindDate(x.from),effectiveTo:bindDate(x.to)},{autoCommit:true});res.status(201).json({message:'Sale discount rule created.'});}catch(e){console.error('Discount rule create failed:',e.message);res.status(500).json({message:'Unable to create discount rule in Oracle.'});}finally{if(c)await c.close();}});
app.put('/api/admin/discount-rules/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id),x=discountRuleInput(req.body);if(!Number.isInteger(id)||x.error)return res.status(400).json({message:x.error||'Invalid rule ID.'});if(x.ruleType==='MEMBERSHIP')return res.status(400).json({message:'Edit membership discounts using the complete tier set.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_DISCOUNT_RULES',res))return;if(x.shopId&&x.status==='ACTIVE'){const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId:x.shopId});if(!shop.rows.length)return res.status(400).json({message:'Active shop-specific rules require an active shop.'});}const r=await c.execute(`UPDATE SDMS_DISCOUNT_RULES SET RULE_TYPE=:ruleType,SHOP_ID=:shopId,MIN_MONTHS=:minMonths,MAX_MONTHS=:maxMonths,DISCOUNT_PERCENT=:discountPercent,EFFECTIVE_FROM=:effectiveFrom,EFFECTIVE_TO=:effectiveTo,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE RULE_ID=:id`,{...x,id,effectiveFrom:bindDate(x.from),effectiveTo:bindDate(x.to)},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Discount rule not found.'});res.json({message:'Sale discount rule updated.'});}catch(e){console.error('Discount rule update failed:',e.message);res.status(500).json({message:'Unable to update discount rule in Oracle.'});}finally{if(c)await c.close();}});
app.delete('/api/admin/discount-rules/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id);let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_DISCOUNT_RULES',res))return;const r=await c.execute(`UPDATE SDMS_DISCOUNT_RULES SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE RULE_ID=:id`,{id},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Discount rule not found.'});res.json({message:'Discount rule deactivated.'});}catch(e){console.error('Discount rule deactivate failed:',e.message);res.status(500).json({message:'Unable to deactivate discount rule.'});}finally{if(c)await c.close();}});

function discountSetInput(body){const ruleType=String(body.ruleType||'MEMBERSHIP').toUpperCase(),shopId=body.shopId==null||body.shopId===''?null:Number(body.shopId),from=body.effectiveFrom||null,to=body.effectiveTo||null,status=String(body.status||'ACTIVE').toUpperCase(),discountPercent=Number(body.discountPercent);if(!['MEMBERSHIP','SALE'].includes(ruleType)||shopId!==null&&(!Number.isInteger(shopId)||shopId<1)||!['ACTIVE','INACTIVE'].includes(status)||from&&!validIsoDate(from)||to&&!validIsoDate(to)||from&&to&&to<from)return {error:'Enter a valid discount type, scope, effective period, and status.'};if(ruleType==='SALE'&&(!Number.isFinite(discountPercent)||discountPercent<0||discountPercent>100))return {error:'Sale discount percentage must be from 0 to 100.'};if(ruleType==='SALE')return {ruleType,shopId,from,to,status,tiers:[[null,null,discountPercent]]};return {ruleType,shopId,from,to,status,tiers:membershipTiers};}
function sameRuleSet(row,set){const date=value=>value?new Date(value).toISOString().slice(0,10):'';return row.RULE_TYPE===set.ruleType&&Number(row.SHOP_ID||0)===Number(set.shopId||0)&&date(row.EFFECTIVE_FROM)===String(set.from||'')&&date(row.EFFECTIVE_TO)===String(set.to||'');}
app.post('/api/admin/discount-rule-sets',authenticateToken,requireCentralAdmin,async(req,res)=>{const set=discountSetInput(req.body);if(set.error)return res.status(400).json({message:set.error});if(set.ruleType==='SALE'&&(!Number.isFinite(set.tiers[0][2])||set.tiers[0][2]<0||set.tiers[0][2]>100))return res.status(400).json({message:'Sale discount percentage must be from 0 to 100.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_DISCOUNT_RULES',res))return;if(set.shopId){const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId:set.shopId});if(!shop.rows.length)return res.status(400).json({message:'Shop-specific rules require an active shop.'});}const all=await c.execute(`SELECT RULE_ID,RULE_TYPE,SHOP_ID,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT,EFFECTIVE_FROM,EFFECTIVE_TO,STATUS FROM SDMS_DISCOUNT_RULES`,{}, {outFormat:oracledb.OUT_FORMAT_OBJECT});const start=set.from?new Date(`${set.from}T00:00:00Z`).getTime():-Infinity,end=set.to?new Date(`${set.to}T00:00:00Z`).getTime():Infinity;const overlap=all.rows.some(r=>r.RULE_TYPE===set.ruleType&&Number(r.SHOP_ID||0)===Number(set.shopId||0)&&r.STATUS==='ACTIVE'&&set.status==='ACTIVE'&&start<=(r.EFFECTIVE_TO?new Date(r.EFFECTIVE_TO).getTime():Infinity)&&(r.EFFECTIVE_FROM?new Date(r.EFFECTIVE_FROM).getTime():-Infinity)<=end);if(overlap)return res.status(409).json({message:'An active rule set already covers this scope and effective period.'});await c.execute('SAVEPOINT before_rule_set');for(const [minMonths,maxMonths,discountPercent] of set.tiers)await c.execute(`INSERT INTO SDMS_DISCOUNT_RULES (RULE_TYPE,SHOP_ID,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT,EFFECTIVE_FROM,EFFECTIVE_TO,STATUS) VALUES (:ruleType,:shopId,:minMonths,:maxMonths,:discountPercent,:effectiveFrom,:effectiveTo,:status)`,{ruleType:set.ruleType,shopId:set.shopId,minMonths,maxMonths,discountPercent,effectiveFrom:bindDate(set.from),effectiveTo:bindDate(set.to),status:set.status});await c.commit();res.status(201).json({message:set.ruleType==='MEMBERSHIP'?'Complete five-tier membership rule set created.':'Sale discount rule set created.'});}catch(e){if(c)await c.rollback();console.error('Discount rule set create failed:',e.message);res.status(500).json({message:'Unable to create discount rules in Oracle.'});}finally{if(c)await c.close();}});
app.put('/api/admin/discount-rule-sets/:ruleId',authenticateToken,requireCentralAdmin,async(req,res)=>{const ruleId=Number(req.params.ruleId),set=discountSetInput(req.body);if(!Number.isInteger(ruleId)||set.error)return res.status(400).json({message:set.error||'Invalid rule ID.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_DISCOUNT_RULES',res))return;const rows=await c.execute(`SELECT RULE_ID,RULE_TYPE,SHOP_ID,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT,EFFECTIVE_FROM,EFFECTIVE_TO,STATUS FROM SDMS_DISCOUNT_RULES`,{}, {outFormat:oracledb.OUT_FORMAT_OBJECT}),current=rows.rows.find(r=>Number(r.RULE_ID)===ruleId);if(!current)return res.status(404).json({message:'Discount rule not found.'});const group=rows.rows.filter(r=>sameRuleSet(r,{ruleType:current.RULE_TYPE,shopId:current.SHOP_ID,from:current.EFFECTIVE_FROM?new Date(current.EFFECTIVE_FROM).toISOString().slice(0,10):null,to:current.EFFECTIVE_TO?new Date(current.EFFECTIVE_TO).toISOString().slice(0,10):null}));if(current.RULE_TYPE==='MEMBERSHIP'&&(group.length!==5||membershipTiers.some(t=>!group.some(r=>Number(r.MIN_MONTHS)===t[0]&&Number(r.MAX_MONTHS)===t[1]&&Number(r.DISCOUNT_PERCENT)===t[2]))))return res.status(409).json({message:'This membership rule set is incomplete or invalid; recreate the complete approved five-tier set.'});if(set.ruleType!==current.RULE_TYPE)return res.status(400).json({message:'A rule set type cannot be changed.'});if(set.shopId){const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId:set.shopId});if(!shop.rows.length)return res.status(400).json({message:'Shop-specific rules require an active shop.'});}const ids=new Set(group.map(r=>Number(r.RULE_ID))),start=set.from?new Date(`${set.from}T00:00:00Z`).getTime():-Infinity,end=set.to?new Date(`${set.to}T00:00:00Z`).getTime():Infinity;const overlap=rows.rows.some(r=>!ids.has(Number(r.RULE_ID))&&r.RULE_TYPE===set.ruleType&&Number(r.SHOP_ID||0)===Number(set.shopId||0)&&r.STATUS==='ACTIVE'&&set.status==='ACTIVE'&&start<=(r.EFFECTIVE_TO?new Date(r.EFFECTIVE_TO).getTime():Infinity)&&(r.EFFECTIVE_FROM?new Date(r.EFFECTIVE_FROM).getTime():-Infinity)<=end);if(overlap)return res.status(409).json({message:'Another active rule set overlaps this scope and effective period.'});await c.execute('SAVEPOINT before_rule_set_update');for(const rule of group)await c.execute(`UPDATE SDMS_DISCOUNT_RULES SET SHOP_ID=:shopId,EFFECTIVE_FROM=:effectiveFrom,EFFECTIVE_TO=:effectiveTo,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE RULE_ID=:ruleId`,{shopId:set.shopId,effectiveFrom:bindDate(set.from),effectiveTo:bindDate(set.to),status:set.status,ruleId:rule.RULE_ID});await c.commit();res.json({message:'Complete discount rule set updated.'});}catch(e){if(c)await c.rollback();console.error('Discount rule set update failed:',e.message);res.status(500).json({message:'Unable to update discount rules in Oracle.'});}finally{if(c)await c.close();}});
app.delete('/api/admin/discount-rule-sets/:ruleId',authenticateToken,requireCentralAdmin,async(req,res)=>{const ruleId=Number(req.params.ruleId);if(!Number.isInteger(ruleId))return res.status(400).json({message:'Invalid rule ID.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_DISCOUNT_RULES',res))return;const rows=await c.execute(`SELECT RULE_ID,RULE_TYPE,SHOP_ID,EFFECTIVE_FROM,EFFECTIVE_TO FROM SDMS_DISCOUNT_RULES`,{}, {outFormat:oracledb.OUT_FORMAT_OBJECT}),current=rows.rows.find(r=>Number(r.RULE_ID)===ruleId);if(!current)return res.status(404).json({message:'Discount rule not found.'});const group=rows.rows.filter(r=>sameRuleSet(r,{ruleType:current.RULE_TYPE,shopId:current.SHOP_ID,from:current.EFFECTIVE_FROM?new Date(current.EFFECTIVE_FROM).toISOString().slice(0,10):null,to:current.EFFECTIVE_TO?new Date(current.EFFECTIVE_TO).toISOString().slice(0,10):null}));for(const rule of group)await c.execute(`UPDATE SDMS_DISCOUNT_RULES SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE RULE_ID=:ruleId`,{ruleId:rule.RULE_ID});await c.commit();res.json({message:'Complete discount rule set deactivated.'});}catch(e){if(c)await c.rollback();console.error('Discount rule set deactivate failed:',e.message);res.status(500).json({message:'Unable to deactivate discount rule set.'});}finally{if(c)await c.close();}});

app.post('/api/admin/catalog-products',authenticateToken,requireCentralAdmin,validateCatalogProductBody,async(req,res)=>{const shopId=Number(req.body.shopId),productName=String(req.body.productName||'').trim(),sourceProductId=req.body.sourceProductId?Number(req.body.sourceProductId):null,sku=String(req.body.sku||'').trim()||null,barcode=String(req.body.barcode||'').trim()||null,unitPrice=req.body.unitPrice===''||req.body.unitPrice==null?null:Number(req.body.unitPrice),stockQuantity=req.body.stockQuantity===''||req.body.stockQuantity==null?null:Number(req.body.stockQuantity),status=String(req.body.status||'ACTIVE').toUpperCase();if(!Number.isInteger(shopId)||shopId<1||!productName||unitPrice!==null&&(!Number.isFinite(unitPrice)||unitPrice<0)||stockQuantity!==null&&(!Number.isFinite(stockQuantity)||stockQuantity<0)||!['ACTIVE','INACTIVE'].includes(status))return res.status(400).json({message:'Choose a shop and enter a product name, valid optional price and stock, and status.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_PRODUCT_CATALOG',res))return;const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId});if(!shop.rows.length)return res.status(400).json({message:'Catalog products must be assigned to an active shop.'});await c.execute(`INSERT INTO SDMS_PRODUCT_CATALOG (SHOP_ID,SOURCE_PRODUCT_ID,PRODUCT_NAME,SKU,BARCODE,DESCRIPTION,CATEGORY_ID,DEPARTMENT,COMMODITY,SUBCOMMODITY,BRAND,MANUFACTURER,COST_PRICE,UNIT_OF_MEASURE,UNIT_PRICE,STOCK_QUANTITY,REORDER_LEVEL,STATUS) VALUES (:shopId,:sourceProductId,:productName,:sku,:barcode,:description,:categoryId,:department,:commodity,:subcommodity,:brand,:manufacturer,:costPrice,:unitOfMeasure,:unitPrice,:stockQuantity,:reorderLevel,:status)`,{shopId,sourceProductId,productName,sku,barcode,department:req.body.department||null,commodity:req.body.commodity||null,subcommodity:req.body.subcommodity||null,brand:req.body.brand||null,manufacturer:req.body.manufacturer||null,description:req.body.description||null,categoryId:req.body.categoryId||null,costPrice:req.body.costPrice??null,unitOfMeasure:req.body.unitOfMeasure||null,unitPrice,stockQuantity,reorderLevel:req.body.reorderLevel??null,status},{autoCommit:true});res.status(201).json({message:'Operational catalog product created.'});}catch(e){console.error('Catalog product create failed:',e.message);res.status(e.errorNum===1?409:e.errorNum===2291?400:500).json({message:e.errorNum===1?'SKU or source product already exists for this shop.':e.errorNum===2291?'Source product or shop does not exist.':'Unable to create catalog product.'});}finally{if(c)await c.close();}});
app.put('/api/admin/catalog-products/:id',authenticateToken,requireCentralAdmin,validateCatalogProductBody,async(req,res)=>{const id=Number(req.params.id),shopId=Number(req.body.shopId),productName=String(req.body.productName||'').trim(),unitPrice=req.body.unitPrice===''||req.body.unitPrice==null?null:Number(req.body.unitPrice),stockQuantity=req.body.stockQuantity===''||req.body.stockQuantity==null?null:Number(req.body.stockQuantity),status=String(req.body.status||'ACTIVE').toUpperCase();if(!Number.isInteger(id)||!Number.isInteger(shopId)||!productName||unitPrice!==null&&(!Number.isFinite(unitPrice)||unitPrice<0)||stockQuantity!==null&&(!Number.isFinite(stockQuantity)||stockQuantity<0)||!['ACTIVE','INACTIVE'].includes(status))return res.status(400).json({message:'Enter valid product and shop details.'});let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_PRODUCT_CATALOG',res))return;const shop=await c.execute(`SELECT 1 FROM SDMS_SHOPS WHERE SHOP_ID=:shopId AND STATUS='ACTIVE'`,{shopId});if(!shop.rows.length)return res.status(400).json({message:'Catalog products must be assigned to an active shop.'});const r=await c.execute(`UPDATE SDMS_PRODUCT_CATALOG SET SHOP_ID=:shopId,PRODUCT_NAME=:productName,SKU=:sku,BARCODE=:barcode,DESCRIPTION=:description,CATEGORY_ID=:categoryId,DEPARTMENT=:department,COMMODITY=:commodity,SUBCOMMODITY=:subcommodity,BRAND=:brand,MANUFACTURER=:manufacturer,COST_PRICE=:costPrice,UNIT_OF_MEASURE=:unitOfMeasure,UNIT_PRICE=:unitPrice,STOCK_QUANTITY=:stockQuantity,REORDER_LEVEL=:reorderLevel,STATUS=:status,UPDATED_AT=SYSTIMESTAMP WHERE CATALOG_PRODUCT_ID=:id`,{id,shopId,productName,sku:req.body.sku||null,barcode:req.body.barcode||null,department:req.body.department||null,commodity:req.body.commodity||null,subcommodity:req.body.subcommodity||null,brand:req.body.brand||null,manufacturer:req.body.manufacturer||null,description:req.body.description||null,categoryId:req.body.categoryId||null,costPrice:req.body.costPrice??null,unitOfMeasure:req.body.unitOfMeasure||null,unitPrice,stockQuantity,reorderLevel:req.body.reorderLevel??null,status},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Catalog product not found.'});res.json({message:'Catalog product updated.'});}catch(e){console.error('Catalog product update failed:',e.message);res.status(e.errorNum===1?409:500).json({message:e.errorNum===1?'SKU already exists for this shop.':'Unable to update catalog product.'});}finally{if(c)await c.close();}});
app.delete('/api/admin/catalog-products/:id',authenticateToken,requireCentralAdmin,async(req,res)=>{const id=Number(req.params.id);let c;try{c=await pool.getConnection();if(!await operationalTableOr503(c,'SDMS_PRODUCT_CATALOG',res))return;const r=await c.execute(`UPDATE SDMS_PRODUCT_CATALOG SET STATUS='INACTIVE',UPDATED_AT=SYSTIMESTAMP WHERE CATALOG_PRODUCT_ID=:id`,{id},{autoCommit:true});if(!r.rowsAffected)return res.status(404).json({message:'Catalog product not found.'});res.json({message:'Catalog product deactivated.'});}catch(e){console.error('Catalog product deactivate failed:',e.message);res.status(500).json({message:'Unable to deactivate catalog product.'});}finally{if(c)await c.close();}});

app.get('/api/reports',authenticateToken,async(req,res)=>{
  const type=String(req.query.type||'sales'),startDate=String(req.query.startDate||''),endDate=String(req.query.endDate||''),requestedShop=String(req.query.shop||'All shops'),shopName=req.user.ROLE_CODE==='CENTRAL_ADMIN'?requestedShop:req.user.SHOP_NAME,customerId=Number(req.query.customerId)||null,paymentMethod=String(req.query.paymentMethod||'All methods'),membershipStatus=String(req.query.membershipStatus||'All statuses'),page=Math.max(1,Number.parseInt(req.query.page,10)||1),pageSize=Math.min(500,Math.max(1,Number.parseInt(req.query.pageSize,10)||200)),offset=(page-1)*pageSize;
  const allowedReports=req.user.ROLE_CODE==='CASHIER'?['sales','payments']:['sales','discounts','memberships','customers','products','shops','cashiers','payments'];
  if(!allowedReports.includes(type)||!validIsoDate(startDate)||!validIsoDate(endDate)||endDate<startDate)return res.status(400).json({message:'Select a supported report and valid date range.'});
  let c;
  try{
    c=await pool.getConnection();
     if(type==='customers'){
       if(!await operationalTableOr503(c,'APP_CUSTOMERS',res)||!await operationalTableOr503(c,'APP_SALES',res))return;
     }else if(!await operationalTableOr503(c,'SDMS_SALES',res))return;
     if(['discounts','memberships'].includes(type)&&!await operationalTableOr503(c,'SDMS_CUSTOMERS',res))return;
    if(type==='memberships'&&!await operationalTableOr503(c,'SDMS_MEMBERSHIPS',res))return;
    if(type==='memberships'&&!['All statuses','Active','Expired','Inactive'].includes(membershipStatus))return res.status(400).json({message:'Select a supported membership status.'});
    if(type==='products'&&!await operationalTableOr503(c,'SDMS_SALE_DETAILS',res))return;
    const cashierId=req.user.ROLE_CODE==='CASHIER'?req.user.USER_ID:null;
    const filterBinds=[bindDate(startDate),bindDate(endDate),shopName,shopName,customerId,customerId,paymentMethod,paymentMethod,cashierId,cashierId];
    const filter=`TRUNC(S.SALE_DATE) BETWEEN :startDate AND :endDate AND (:shopName='All shops' OR SH.SHOP_NAME=:shopName) AND (:customerId IS NULL OR S.CUSTOMER_ID=:customerId) AND (:paymentMethod='All methods' OR S.PAYMENT_METHOD=:paymentMethod) AND (:cashierId IS NULL OR S.CASHIER_USER_ID=:cashierId)`;
    let metricsSql,rowsSql,columns,title,membershipBinds;
    if(type==='sales'||type==='discounts'||type==='payments'){
      metricsSql=`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(CASE WHEN STATUS='COMPLETED' THEN TOTAL_AMOUNT END),0) REVENUE,NVL(SUM(CASE WHEN STATUS='COMPLETED' THEN DISCOUNT_AMOUNT END),0) DISCOUNTS,NVL(AVG(CASE WHEN STATUS='COMPLETED' THEN TOTAL_AMOUNT END),0) AVERAGE FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID WHERE ${filter}`;
      rowsSql=`SELECT S.RECEIPT_NUMBER,TO_CHAR(S.SALE_DATE,'YYYY-MM-DD') SALE_DATE,NVL(C.FULL_NAME,'Walk-in customer') CUSTOMER_NAME,NVL(U.FULL_NAME,'Not recorded') CASHIER_NAME,SH.SHOP_NAME,S.SUBTOTAL,S.DISCOUNT_AMOUNT,S.TOTAL_AMOUNT,S.PAYMENT_METHOD,S.STATUS FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID LEFT JOIN SDMS_CUSTOMERS C ON C.CUSTOMER_ID=S.CUSTOMER_ID LEFT JOIN SDMS_USERS U ON U.USER_ID=S.CASHIER_USER_ID WHERE ${filter} ORDER BY S.SALE_DATE DESC,S.SALE_ID DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      columns=['Receipt','Date','Customer','Cashier','Shop','Subtotal','Discount','Total','Payment','Status'];title=type==='sales'?'Sales Reports':type==='discounts'?'Discount Reports':'Payment Reports';
    } else if(type==='products'){
      metricsSql=`SELECT COUNT(DISTINCT S.SALE_ID) TRANSACTIONS,NVL(SUM(D.QUANTITY),0) UNITS,NVL(SUM(D.LINE_TOTAL),0) REVENUE FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID JOIN SDMS_SALE_DETAILS D ON D.SALE_ID=S.SALE_ID WHERE ${filter} AND S.STATUS='COMPLETED'`;
      rowsSql=`SELECT P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME,SUM(D.QUANTITY) QUANTITY,SUM(D.LINE_TOTAL) REVENUE FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID JOIN SDMS_SALE_DETAILS D ON D.SALE_ID=S.SALE_ID JOIN SDMS_PRODUCT_CATALOG P ON P.CATALOG_PRODUCT_ID=D.CATALOG_PRODUCT_ID WHERE ${filter} AND S.STATUS='COMPLETED' GROUP BY P.CATALOG_PRODUCT_ID,P.PRODUCT_NAME ORDER BY REVENUE DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      columns=['Product ID','Product','Units sold','Sales value'];title='Product Reports';
    } else if(type==='memberships'){
      membershipBinds={startDate:bindDate(startDate),endDate:bindDate(endDate),shopName,membershipStatus};
      const membershipFilter=`M.START_DATE BETWEEN :startDate AND :endDate AND (:shopName='All shops' OR SH.SHOP_NAME=:shopName) AND (:membershipStatus='All statuses' OR (M.STATUS=:membershipStatus AND (:membershipStatus<>'Active' OR (M.START_DATE<=TRUNC(SYSDATE) AND (M.END_DATE IS NULL OR M.END_DATE>=TRUNC(SYSDATE))))) OR (:membershipStatus='Expired' AND M.STATUS='ACTIVE' AND M.END_DATE<TRUNC(SYSDATE)))`;
      metricsSql=`SELECT COUNT(*) MEMBERSHIPS,SUM(CASE WHEN M.STATUS='ACTIVE' AND M.START_DATE<=TRUNC(SYSDATE) AND (M.END_DATE IS NULL OR M.END_DATE>=TRUNC(SYSDATE)) THEN 1 ELSE 0 END) ACTIVE,SUM(CASE WHEN M.STATUS='EXPIRED' OR (M.STATUS='ACTIVE' AND M.END_DATE<TRUNC(SYSDATE)) THEN 1 ELSE 0 END) EXPIRED,SUM(CASE WHEN M.STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_MEMBERSHIPS M JOIN SDMS_SHOPS SH ON SH.SHOP_ID=M.SHOP_ID WHERE ${membershipFilter}`;
      rowsSql=`SELECT M.MEMBERSHIP_ID,C.FULL_NAME,SH.SHOP_NAME,TO_CHAR(M.START_DATE,'YYYY-MM-DD') START_DATE,TO_CHAR(M.END_DATE,'YYYY-MM-DD') END_DATE,CASE WHEN M.STATUS='EXPIRED' OR (M.STATUS='ACTIVE' AND M.END_DATE<TRUNC(SYSDATE)) THEN 'EXPIRED' WHEN M.STATUS='INACTIVE' THEN 'INACTIVE' WHEN M.STATUS='ACTIVE' AND M.START_DATE<=TRUNC(SYSDATE) AND (M.END_DATE IS NULL OR M.END_DATE>=TRUNC(SYSDATE)) THEN 'ACTIVE' ELSE 'INACTIVE' END CURRENT_STATUS FROM SDMS_MEMBERSHIPS M JOIN SDMS_CUSTOMERS C ON C.CUSTOMER_ID=M.CUSTOMER_ID JOIN SDMS_SHOPS SH ON SH.SHOP_ID=M.SHOP_ID WHERE ${membershipFilter} ORDER BY M.START_DATE DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      columns=['Membership ID','Customer','Shop','Start date','End date','Status'];title='Membership Reports';
    } else if(type==='customers'){
       metricsSql=`SELECT COUNT(DISTINCT C.CUSTOMER_ID) CUSTOMERS,COUNT(DISTINCT S.SALE_ID) PURCHASES,NVL(SUM(CASE WHEN S.STATUS='COMPLETED' THEN S.TOTAL_AMOUNT END),0) SPEND FROM APP_CUSTOMERS C LEFT JOIN APP_SALES S ON S.CUSTOMER_ID=C.CUSTOMER_ID AND TRUNC(S.SALE_DATE) BETWEEN :startDate AND :endDate LEFT JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID WHERE (:shopName='All shops' OR SH.SHOP_NAME=:shopName) AND (:customerId IS NULL OR C.CUSTOMER_ID=:customerId)`;
       rowsSql=`SELECT C.CUSTOMER_ID,C.FULL_NAME,C.PHONE,C.EMAIL,C.COUNTRY,C.CITY,C.ADDRESS,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(CASE WHEN S.STATUS='COMPLETED' THEN S.TOTAL_AMOUNT END),0) SPEND FROM APP_CUSTOMERS C LEFT JOIN APP_SALES S ON S.CUSTOMER_ID=C.CUSTOMER_ID AND TRUNC(S.SALE_DATE) BETWEEN :startDate AND :endDate LEFT JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID WHERE (:shopName='All shops' OR SH.SHOP_NAME=:shopName) AND (:customerId IS NULL OR C.CUSTOMER_ID=:customerId) GROUP BY C.CUSTOMER_ID,C.FULL_NAME,C.PHONE,C.EMAIL,C.COUNTRY,C.CITY,C.ADDRESS ORDER BY SPEND DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      columns=['Customer ID','Customer','Phone','Email','Transactions','Completed spend'];title='Customer Reports';
    } else {
      metricsSql=`SELECT COUNT(*) TRANSACTIONS,NVL(SUM(CASE WHEN S.STATUS='COMPLETED' THEN S.TOTAL_AMOUNT END),0) REVENUE,NVL(SUM(CASE WHEN S.STATUS='COMPLETED' THEN S.DISCOUNT_AMOUNT END),0) DISCOUNTS FROM SDMS_SALES S JOIN SDMS_SHOPS SH ON SH.SHOP_ID=S.SHOP_ID WHERE ${filter}`;
      rowsSql=type==='shops'?`SELECT SH.SHOP_ID,SH.SHOP_NAME,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(CASE WHEN S.STATUS='COMPLETED' THEN S.DISCOUNT_AMOUNT END),0) DISCOUNTS,NVL(SUM(CASE WHEN S.STATUS='COMPLETED' THEN S.TOTAL_AMOUNT END),0) REVENUE FROM SDMS_SHOPS SH LEFT JOIN SDMS_SALES S ON S.SHOP_ID=SH.SHOP_ID AND TRUNC(S.SALE_DATE) BETWEEN :startDate AND :endDate WHERE (:shopName='All shops' OR SH.SHOP_NAME=:shopName) GROUP BY SH.SHOP_ID,SH.SHOP_NAME ORDER BY REVENUE DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`:`SELECT U.USER_ID,U.FULL_NAME,SH.SHOP_NAME,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(CASE WHEN S.STATUS='COMPLETED' THEN S.TOTAL_AMOUNT END),0) REVENUE FROM SDMS_USERS U LEFT JOIN SDMS_SHOPS SH ON SH.SHOP_ID=U.SHOP_ID LEFT JOIN SDMS_SALES S ON S.CASHIER_USER_ID=U.USER_ID AND TRUNC(S.SALE_DATE) BETWEEN :startDate AND :endDate WHERE UPPER((SELECT R.ROLE_CODE FROM SDMS_ROLES R WHERE R.ROLE_ID=U.ROLE_ID))='CASHIER' AND (:shopName='All shops' OR SH.SHOP_NAME=:shopName) GROUP BY U.USER_ID,U.FULL_NAME,SH.SHOP_NAME ORDER BY REVENUE DESC OFFSET :offset ROWS FETCH NEXT :pageSize ROWS ONLY`;
      columns=type==='shops'?['Shop ID','Shop','Transactions','Discounts','Revenue']:['Cashier ID','Cashier','Shop','Transactions','Revenue'];title=type==='shops'?'Shop Performance Reports':'Cashier Performance Reports';
    }
    let metricBinds=filterBinds,rowBinds=[...filterBinds,offset,pageSize];
    if(type==='memberships'){metricBinds=membershipBinds;rowBinds={...membershipBinds,offset,pageSize};}
    if(type==='customers'){metricBinds=[bindDate(startDate),bindDate(endDate),shopName,shopName,customerId,customerId];rowBinds=[...metricBinds,offset,pageSize];}
    if(type==='shops'){rowBinds=[bindDate(startDate),bindDate(endDate),shopName,shopName,offset,pageSize];}
    if(type==='cashiers'){rowBinds=[bindDate(startDate),bindDate(endDate),shopName,shopName,offset,pageSize];}
    const [metricResult,rowResult]=await Promise.all([c.execute(metricsSql,metricBinds,{outFormat:oracledb.OUT_FORMAT_OBJECT}),c.execute(rowsSql,rowBinds,{outFormat:oracledb.OUT_FORMAT_OBJECT})]);
    const metrics=Object.entries(metricResult.rows[0]||{}).map(([label,value])=>({label:label.replaceAll('_',' '),value:String(value??0)}));
    const rows=rowResult.rows.map(row=>columns.map((_,index)=>Object.values(row)[index]));
    res.json({type,title,generatedAt:new Date().toISOString(),generatedBy:req.user.FULL_NAME,period:{start:startDate,end:endDate},shop:shopName,filters:{startDate,endDate,shop:shopName,customerId,paymentMethod,membershipStatus},columns,rows,metrics,plot:[],notice:rows.length===pageSize?`Page ${page} of Oracle results.`:'Values calculated from Oracle operational records.',page,pageSize,isDemo:false});
  }catch(error){console.error('Admin report failed:',error.message);res.status(500).json({message:'Unable to generate this report from Oracle.'});}finally{if(c)await c.close();}
});

async function chatbotMessage(req, res) {
  const user = req.user;
  if (!chatbotRoleAllowed(user.ROLE_CODE)) return res.status(403).json({ message: 'This chatbot is not available for your role.' });
  const question = String(req.body.question || '').trim().slice(0, 1200);
  if (!question) return res.status(400).json({ message: 'Enter a question.' });
  if (String(req.body.question || '').length > 1200) return res.status(400).json({ message: 'Questions are limited to 1,200 characters.' });
  const monthsMatch=question.match(/\b(\d{1,4})\s*(?:completed\s+)?months?\b/i);
  if(/discount/.test(question.toLowerCase())&&/(membership|member|tier|rate|months?)/i.test(question)&&monthsMatch){
    if(user.ROLE_CODE==='CENTRAL_ADMIN')return res.status(422).json({code:'CHATBOT_SCOPE_REQUIRED',message:'An active shop context is required to resolve shop-specific overrides. Ask from a shop-scoped account.'});
    const months=Number(monthsMatch[1]);
    if(months>1200)return res.status(400).json({code:'CHATBOT_REQUEST_INVALID',message:'Completed membership months must be between 0 and 1,200.'});
    let connection;
    try{
      connection=await pool.getConnection();connection.callTimeout=8000;
      const result=await connection.execute(`BEGIN APP_PKG_RULES.GET_MEMBERSHIP_RULE(:shopId,TRUNC(SYSDATE),:months,:rate,:ruleId,:ruleSetId); END;`,{
        shopId:Number(user.SHOP_ID),months,rate:{dir:oracledb.BIND_OUT,type:oracledb.NUMBER},ruleId:{dir:oracledb.BIND_OUT,type:oracledb.NUMBER},ruleSetId:{dir:oracledb.BIND_OUT,type:oracledb.NUMBER}
      });
      const rate=result.outBinds.rate;
      return res.json({answer:`Oracle's active membership policy for your assigned shop resolves ${months} completed months to ${rate}% (rule set ${result.outBinds.ruleSetId}).`,source:'Oracle APP_PKG_RULES'});
    }catch(error){
      if(isOracleUnavailableError(error))return res.status(503).json({code:'ORACLE_UNAVAILABLE',message:'Oracle database is unavailable. Check the database connection and try again.'});
      if(error?.errorNum)return res.status(422).json({code:'DISCOUNT_POLICY_UNAVAILABLE',message:'Oracle could not resolve a valid active membership discount policy for your assigned shop.'});
      if(error instanceof ChatbotError)return res.status(error.status).json({code:error.code,message:error.message});
      return res.status(500).json({code:'CHATBOT_ERROR',message:'The SDMS assistant could not complete this request.'});
    }finally{if(connection)await connection.close();}
  }
  const systemAnswer=systemHelpAnswer(question,user.ROLE_CODE);
  if(systemAnswer)return res.json({answer:systemAnswer,source:'SDMS verified application guidance'});

  let connection;
  try {
    connection = await pool.getConnection();
    connection.callTimeout = 8000;
    const tableBinds = Object.fromEntries(CHATBOT_TABLES.map((table, index) => [`table${index}`, table]));
    const placeholders = CHATBOT_TABLES.map((_, index) => `:table${index}`).join(',');
    const metadataResult = await connection.execute(
      `SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM USER_TAB_COLUMNS WHERE TABLE_NAME IN (${placeholders}) ORDER BY TABLE_NAME, COLUMN_ID`,
      tableBinds,
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    const constraintResult = await connection.execute(
      `SELECT C.TABLE_NAME, C.CONSTRAINT_NAME, C.CONSTRAINT_TYPE,
              RC.TABLE_NAME REFERENCED_TABLE, CC.COLUMN_NAME
       FROM USER_CONSTRAINTS C
       LEFT JOIN USER_CONS_COLUMNS CC ON CC.CONSTRAINT_NAME=C.CONSTRAINT_NAME AND CC.TABLE_NAME=C.TABLE_NAME
       LEFT JOIN USER_CONSTRAINTS RC ON RC.CONSTRAINT_NAME=C.R_CONSTRAINT_NAME
       WHERE C.TABLE_NAME IN (${placeholders})
         AND C.CONSTRAINT_TYPE IN ('P','R','U','C')
       ORDER BY C.TABLE_NAME, C.CONSTRAINT_NAME, CC.POSITION`,
      tableBinds,
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    const schema = safeSchemaFromRows(metadataResult.rows);
    const schemaDescription = schemaPrompt(schema, constraintResult.rows);
    const approved=approvedDatabaseQuestion(question,user);
    if(approved?.forbidden)return res.status(403).json({code:'CHATBOT_FORBIDDEN',message:'This database information is not available for your role.'});
    if(approved){
      const missing=approved.tables.filter(table=>!schema[table]);
      if(missing.length)return res.json({answer:`This information is unavailable because ${missing.join(', ')} is not installed in the current Oracle schema.`,source:'Oracle schema availability'});
      const result=await connection.execute(approved.sql,approved.binds,{outFormat:oracledb.OUT_FORMAT_OBJECT,fetchArraySize:50,maxRows:50});
      return res.json({answer:approvedDatabaseAnswer(approved.id,result.rows||[]),source:'Oracle Database',rowCount:(result.rows||[]).length});
    }
    const context = cleanConversation(req.body.context);
    const system = `You are the SDMS commercial and database assistant. User role: ${user.ROLE_CODE}. Authenticated shop ID: ${user.SHOP_ID ?? 'none'}. Answer application questions from verified facts and relevant commercial knowledge below. Database facts must never be answered from memory. Distinguish Oracle facts from general interpretation; do not invent causes, comparisons, forecasts, profitability or figures. For questions needing records or counts, return kind="database" with one proposed SQL query and bind values; do not answer the database question yet. For application help or commercial concepts, return kind="help" and a concise, plain-language answer. If a requested operational table is absent from the schema, return kind="unavailable" and explain that the feature data is not installed. Return JSON only using exactly one of: {"kind":"help","answer":"..."}, {"kind":"database","sql":"SELECT ...","binds":{}}, {"kind":"unavailable","answer":"..."}. SQL rules: one SELECT from exactly one table; use only the schema below; choose explicit columns or COUNT/SUM/AVG/MIN/MAX; no SELECT *; every predicate value must be a named bind; predicates may use AND only. Never use comments, subqueries, joins, unions, functions other than aggregates, or multiple statements. Managers must include SHOP_ID = :AUTH_SHOP_ID. Cashiers must include SHOP_ID = :AUTH_SHOP_ID; sales queries must also include CASHIER_USER_ID = :AUTH_USER_ID. Never query a table without verified shop scope for a shop role. Central Admin may query approved schema tables, but never select protected credentials, hashes, usernames, email addresses, tokens or secrets. Historical SDMS_BASKETS.STORE_ID is not an SDMS_SHOPS.SHOP_ID. Imported historical values have no verified currency and must not be labeled RWF. If Oracle returns no matching rows, the answer must be exactly: No matching records were found in the Oracle database. Do not make up or extrapolate values.\n\nVerified application facts and question-relevant knowledge:\n${appKnowledge(user.ROLE_CODE,question)}\n\nActual installed Oracle schema (only these tables and columns exist):\n${schemaDescription || '(No approved chatbot tables are installed.)'}`;
    const proposalContent = await ollamaChat([
      { role: 'system', content: system },
      ...context,
      { role: 'user', content: question }
    ], process.env, 'json');
    const proposal = parseModelJson(proposalContent);

    if (proposal.kind === 'help' && typeof proposal.answer === 'string') {
      return res.json({ answer: 'I can help with SDMS workflows and approved Oracle-backed summaries. Ask about sales, customers, products, memberships, discounts, or a workflow available to your role.', source: 'SDMS application guidance' });
    }
    if (proposal.kind === 'unavailable' && typeof proposal.answer === 'string') {
      return res.json({ answer: 'I could not verify that information in the approved Oracle data for your role. Rephrase the question or contact an administrator.', source: 'SDMS application availability' });
    }
    if (proposal.kind !== 'database') throw new ChatbotError('The local model could not classify that question. Please rephrase it.', 422, 'CHATBOT_UNCLASSIFIED');

    const query = validateReadOnlySql({
      sql: proposal.sql,
      binds: proposal.binds,
      schema,
      roleCode: user.ROLE_CODE,
      shopId: user.SHOP_ID,
      userId: user.USER_ID
    });
    const result = await connection.execute(query.sql, query.binds, {
      outFormat: oracledb.OUT_FORMAT_OBJECT,
      fetchArraySize: 50,
      maxRows: 50
    });
    const rows = result.rows || [];
    const countIndex = splitChatSqlColumns(proposal.sql).findIndex(item => /^COUNT\s*\(/i.test(item));
    const countIsZero = countIndex >= 0 && rows.length === 1 && Number(Object.values(rows[0])[countIndex]) === 0;
    if (!rows.length || countIsZero) {
      return res.json({ answer: 'No matching records were found in the Oracle database.', source: 'Oracle Database' });
    }
    const facts=rows.map(row=>Object.entries(row).map(([key,value])=>`${key.replaceAll('_',' ').toLowerCase()}: ${value==null?'not recorded':String(value)}`).join('; ')).join('\n');
    res.json({ answer: `Oracle returned ${rows.length} matching row${rows.length===1?'':'s'}:\n${facts}`.slice(0,3000), source: 'Oracle Database', rowCount: rows.length });
  } catch (error) {
    if (error instanceof ChatbotError) return res.status(error.status).json({ code: error.code, message: error.message });
    if (isOracleUnavailableError(error)) return res.status(503).json({code:'ORACLE_UNAVAILABLE',message:'Oracle database is unavailable. Check the database connection and try again.'});
    if (error?.errorNum) return res.status(422).json({ code: 'ORACLE_QUERY_REJECTED', message: 'The approved read-only Oracle query could not be completed.' });
    return res.status(500).json({ code: 'CHATBOT_ERROR', message: 'The SDMS assistant could not complete this request.' });
  } finally {
    if (connection) await connection.close();
  }
}

function splitChatSqlColumns(sql) {
  const match = String(sql || '').match(/^\s*SELECT\s+(.+?)\s+FROM\s/i);
  if (!match) return [];
  return match[1].split(',').map(column => column.trim());
}

app.post('/api/chatbot/message', authenticateToken, chatbotMessage);
// Compatibility alias for clients that used the original chatbot URL.
app.post('/api/chatbot/query', authenticateToken, chatbotMessage);

// Database health check.
app.get('/api/health', async (req, res) => {
  let connection;

  try {
    connection = await pool.getConnection();

    await connection.execute('SELECT 1 FROM DUAL');
    res.json({ status: 'connected' });
  } catch (error) {
    console.error('Oracle health check failed:', error.code || 'DATABASE_ERROR');

    res.status(503).json({
      status: 'disconnected',
      message: 'The service cannot reach its database.'
    });
  } finally {
    if (connection) await connection.close();
  }
});

// Login.
app.post('/api/auth/login', async (req, res) => {
  let connection;

  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const selectedRoleCode = String(req.body.roleCode || '').trim().toUpperCase();

    if (!username || !password || !selectedRoleCode) {
      return res.status(400).json({
        message: 'Username, password, and role are required.'
      });
    }
    if (!USER_ROLES.includes(selectedRoleCode)) {
      return res.status(400).json({ message: 'Select one of the configured SDMS roles.' });
    }

    connection = await pool.getConnection();

    const result = await connection.execute(
      `SELECT
          U.USER_ID,
          U.USERNAME,
          U.PASSWORD_HASH,
          U.FULL_NAME,
          U.ROLE_ID,
          U.SHOP_ID,
          U.STATUS,
          U.LOCKED_UNTIL,
          CASE
            WHEN U.LOCKED_UNTIL > SYSTIMESTAMP THEN 1
            ELSE 0
          END AS IS_LOCKED
       FROM SDMS_USERS U
       WHERE UPPER(U.USERNAME) = UPPER(:username)`,
      { username },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        message: 'Invalid username or password.'
      });
    }

    if (user.STATUS !== 'ACTIVE') {
      return res.status(403).json({
        message: 'This account is inactive or unavailable.'
      });
    }

    if (user.IS_LOCKED === 1) {
      return res.status(423).json({
        message: 'Account temporarily locked. Please try again later.'
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.PASSWORD_HASH
    );

    if (!passwordMatches) {
      await connection.execute(
        `UPDATE SDMS_USERS
         SET FAILED_LOGIN_ATTEMPTS = FAILED_LOGIN_ATTEMPTS + 1,
             LOCKED_UNTIL =
               CASE
                 WHEN FAILED_LOGIN_ATTEMPTS + 1 >= 5
                 THEN SYSTIMESTAMP + INTERVAL '15' MINUTE
                 ELSE LOCKED_UNTIL
               END,
             UPDATED_AT = SYSTIMESTAMP
         WHERE USER_ID = :userId`,
        { userId: user.USER_ID },
        { autoCommit: true }
      );

      return res.status(401).json({
        message: 'Invalid username or password.'
      });
    }

    const fullUser = await getUserById(user.USER_ID);
    if (!fullUser || fullUser.ROLE_CODE !== selectedRoleCode) {
      return res.status(403).json({ message: 'The selected role does not match this account.' });
    }

    await connection.execute(
      `UPDATE SDMS_USERS
       SET FAILED_LOGIN_ATTEMPTS = 0,
           LOCKED_UNTIL = NULL,
           LAST_LOGIN_AT = SYSTIMESTAMP,
           UPDATED_AT = SYSTIMESTAMP
       WHERE USER_ID = :userId`,
      { userId: user.USER_ID },
      { autoCommit: true }
    );

    if (!accountIsAllowed(fullUser)) {
      return res.status(403).json({
        message: 'Your role or shop assignment is not valid.'
      });
    }

    const token = jwt.sign(
      { sub: String(fullUser.USER_ID), roleCode: fullUser.ROLE_CODE, shopId: fullUser.SHOP_ID },
      JWT_SECRET,
      { expiresIn: TOKEN_EXPIRY }
    );

    return res.json({
      message: 'Login successful.',
      token,
      user: {
        userId: fullUser.USER_ID,
        username: fullUser.USERNAME,
        fullName: fullUser.FULL_NAME,
        roleId: fullUser.ROLE_ID,
        roleCode: fullUser.ROLE_CODE,
        roleName: fullUser.ROLE_NAME,
        shopId: fullUser.SHOP_ID,
        shopName: fullUser.SHOP_NAME
      }
    });
  } catch (error) {
    console.error('Login error:', error.message);

    return res.status(500).json({
      message: 'Login service error.'
    });
  } finally {
    if (connection) await connection.close();
  }
});

// Return the currently authenticated user.
app.get('/api/auth/me', authenticateToken, (req, res) => {
  const user = req.user;

  res.json({
    user: {
      userId: user.USER_ID,
      username: user.USERNAME,
      fullName: user.FULL_NAME,
      email: user.EMAIL,
      roleId: user.ROLE_ID,
      roleCode: user.ROLE_CODE,
      roleName: user.ROLE_NAME,
      shopId: user.SHOP_ID,
      shopName: user.SHOP_NAME
    }
  });
});

// Logout: the desktop client must discard its token.
app.post('/api/auth/logout', authenticateToken, (req, res) => {
  res.json({ message: 'Logout successful. Please discard your token.' });
});

app.post('/api/auth/change-password', authenticateToken, async (req,res)=>{
  const currentPassword=String(req.body.currentPassword||''),newPassword=String(req.body.newPassword||'');
  if(!currentPassword||newPassword.length<10)return res.status(400).json({message:'Enter your current password and a new password of at least 10 characters.'});
  let connection;
  try{connection=await pool.getConnection();const result=await connection.execute(`SELECT PASSWORD_HASH FROM SDMS_USERS WHERE USER_ID=:userId`,{userId:req.user.USER_ID},{outFormat:oracledb.OUT_FORMAT_OBJECT});if(!result.rows[0])return res.status(404).json({message:'Account not found.'});if(!await bcrypt.compare(currentPassword,result.rows[0].PASSWORD_HASH))return res.status(400).json({message:'Current password is incorrect.'});const passwordHash=await bcrypt.hash(newPassword,12);await connection.execute(`UPDATE SDMS_USERS SET PASSWORD_HASH=:passwordHash,UPDATED_AT=SYSTIMESTAMP WHERE USER_ID=:userId`,{passwordHash,userId:req.user.USER_ID},{autoCommit:true});res.json({message:'Password updated successfully.'});}
  catch(error){console.error('Password update failed:',error.message);res.status(500).json({message:'Unable to update the password.'});}finally{if(connection)await connection.close();}
});

app.put('/api/auth/profile', authenticateToken, async (req,res)=>{
  const fullName=String(req.body.fullName||'').trim();
  const email=String(req.body.email||'').trim()||null;
  if(!fullName||fullName.length>150||email&&(!/^\S+@\S+\.\S+$/.test(email)||email.length>150))return res.status(400).json({message:'Enter a valid full name and email address.'});
  let connection;
  try{connection=await pool.getConnection();const result=await connection.execute(`UPDATE SDMS_USERS SET FULL_NAME=:fullName,EMAIL=:email,UPDATED_AT=SYSTIMESTAMP WHERE USER_ID=:userId`,{fullName,email,userId:req.user.USER_ID},{autoCommit:true});if(!result.rowsAffected)return res.status(404).json({message:'Account not found.'});res.json({message:'Profile updated in Oracle.',fullName,email});}
  catch(error){console.error('Profile update failed:',error.message);res.status(500).json({message:'Unable to update your profile in Oracle.'});}
  finally{if(connection)await connection.close();}
});

// Start API.
async function startServer() {
  try {
    if (!JWT_SECRET || JWT_SECRET.length < 32) {
      throw new Error('JWT_SECRET is missing or too short in .env');
    }

    pool = await oracledb.createPool({
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      connectString: process.env.DB_CONNECT_STRING,
      poolMin: 1,
      poolMax: 5,
      poolIncrement: 1
    });

    app.listen(PORT, '127.0.0.1', () => {
      console.log(`SDMS API running at http://127.0.0.1:${PORT}`);
      console.log('Oracle connection pool initialized.');
      console.log('Authentication endpoints are ready.');
    });
  } catch (error) {
    console.error('Backend startup failed:', error.message);
    process.exit(1);
  }
}

async function shutdown() {
  console.log('Shutting down SDMS API...');

  if (pool) {
    await pool.close(10);
  }

  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

startServer();
