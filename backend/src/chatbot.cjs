const CHATBOT_TABLES = Object.freeze([
  'SDMS_SHOPS', 'SDMS_ROLES', 'SDMS_USERS', 'SDMS_PRODUCTS', 'SDMS_BASKETS',
  'SDMS_BASKET_LINES', 'SDMS_HOUSEHOLDS', 'SDMS_STORES', 'SDMS_CAMPAIGNS',
  'SDMS_CAMPAIGN_HOUSEHOLDS', 'SDMS_COUPONS', 'SDMS_COUPON_PRODUCTS',
  'SDMS_COUPON_REDEMPTIONS', 'APP_CUSTOMERS', 'APP_CATEGORIES', 'APP_MEMBERSHIPS',
  'APP_PRODUCTS', 'APP_DISCOUNT_RULE_SETS', 'APP_DISCOUNT_RULES',
  'APP_DISCOUNT_RULE_EXCLUSIONS', 'APP_SALES', 'APP_SALE_DETAILS',
  'APP_DISCOUNT_APPLICATIONS', 'APP_PAYMENTS', 'APP_STOCK_MOVEMENTS', 'APP_AUDIT_LOG',
  'APP_NOTIFICATIONS', 'APP_SUPPLIERS', 'APP_SYSTEM_SETTINGS'
]);
const NEVER_EXPOSE = new Set([
  'PASSWORD_HASH', 'USERNAME', 'EMAIL', 'FULL_NAME', 'CUSTOMER_NAME', 'CUSTOMER_ID', 'CASHIER_NAME',
  'PHONE', 'MOBILE_NUMBER', 'DATE_OF_BIRTH', 'ADDRESS', 'LOCKED_UNTIL',
  'FAILED_LOGIN_ATTEMPTS', 'LAST_LOGIN_AT', 'TOKEN', 'ACCESS_TOKEN',
  'REFRESH_TOKEN', 'SECRET', 'SECRET_VALUE', 'API_KEY', 'JWT_SECRET',
  'DB_PASSWORD', 'CREDENTIAL'
]);
const ADMIN_TABLES = new Set(CHATBOT_TABLES);
const SHOP_TABLES = new Set([
  'SDMS_SHOPS', 'APP_MEMBERSHIPS', 'APP_PRODUCTS',
  'APP_DISCOUNT_RULE_SETS', 'APP_SALES', 'APP_STOCK_MOVEMENTS'
]);
const CASHIER_TABLES = new Set(['SDMS_SHOPS', 'APP_PRODUCTS', 'APP_SALES']);
const MAX_ROWS = 50;
const MAX_SQL_LENGTH = 4000;
const { normalizeCommercialQuestion, commercialKnowledgePrompt } = require('./commercialKnowledge.cjs');

class ChatbotError extends Error {
  constructor(message, status = 400, code = 'CHATBOT_REQUEST_INVALID') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function chatbotRoleAllowed(roleCode) {
  return ['CENTRAL_ADMIN', 'SHOP_MANAGER', 'CASHIER'].includes(roleCode);
}

function isOracleUnavailableError(error){
  const code=String(error?.code||'').toUpperCase(),message=String(error?.message||'').toUpperCase();
  return /^(NJS-(?:040|0?0?6|5\d\d)|DPI-1047|ORA-01033|ORA-01034|ORA-12154|ORA-12170|ORA-125\d\d|ORA-03113|ORA-03114|ORA-03135)$/.test(code)||/^(NJS-(?:040|0?0?6|5\d\d)|DPI-1047|ORA-01033|ORA-01034|ORA-12154|ORA-12170|ORA-125\d\d|ORA-03113|ORA-03114|ORA-03135)\b/.test(message)||/CONNECTION (?:REFUSED|RESET|CLOSED)|TNS:.*(UNABLE|LISTENER|CONNECT)|TIMEOUT.*CONNECT/.test(message);
}

function safeSchemaFromRows(rows) {
  const schema = {};
  for (const row of rows) {
    const table = String(row.TABLE_NAME || '').toUpperCase();
    const column = String(row.COLUMN_NAME || '').toUpperCase();
    if (!CHATBOT_TABLES.includes(table) || NEVER_EXPOSE.has(column) || /PASSWORD|HASH|TOKEN|SECRET|CREDENTIAL|API_KEY/i.test(column) || ['CLOB','BLOB','NCLOB','LONG','LONG RAW'].includes(String(row.DATA_TYPE).toUpperCase())) continue;
    (schema[table] ||= []).push({ name: column, type: row.DATA_TYPE });
  }
  return schema;
}

function schemaPrompt(schema, constraints = []) {
  const tables = Object.entries(schema)
    .map(([table, columns]) => `${table}: ${columns.map(c => `${c.name} ${c.type}`).join(', ')}`)
    .join('\n');
  const keys = new Map();
  for (const row of constraints) {
    const key = `${row.TABLE_NAME}:${row.CONSTRAINT_NAME}`;
    const entry = keys.get(key) || { table: row.TABLE_NAME, type: row.CONSTRAINT_TYPE, referencedTable: row.REFERENCED_TABLE, columns: [] };
    if (row.COLUMN_NAME) entry.columns.push(row.COLUMN_NAME);
    keys.set(key, entry);
  }
  const relations = [...keys.values()].map(entry => `${entry.table} ${({ P: 'primary key', R: `foreign key to ${entry.referencedTable || 'unknown table'}`, U: 'unique key', C: 'check constraint' })[entry.type] || 'constraint'}${entry.columns.length ? ` (${entry.columns.join(', ')})` : ''}`).join('\n');
  return `${tables}${relations ? `\nConstraints and relationships:\n${relations}` : ''}`;
}

function splitCommaList(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    if (text[i] === ')') depth -= 1;
    if (depth < 0) throw new ChatbotError('The AI proposed invalid SQL.');
    if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (depth !== 0) throw new ChatbotError('The AI proposed invalid SQL.');
  parts.push(text.slice(start).trim());
  return parts;
}

function parseSelectedExpression(expression, tableName, alias, allowedColumns) {
  const aggregate = expression.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|[A-Z][A-Z0-9_$#]*(?:\.[A-Z][A-Z0-9_$#]*)?)\s*\)(?:\s+(?:AS\s+)?([A-Z][A-Z0-9_$#]*))?$/i);
  const plain = expression.match(/^([A-Z][A-Z0-9_$#]*(?:\.[A-Z][A-Z0-9_$#]*)?)(?:\s+(?:AS\s+)?([A-Z][A-Z0-9_$#]*))?$/i);
  const match = aggregate || plain;
  if (!match) throw new ChatbotError('Only explicit columns and basic aggregate functions are allowed in chatbot SQL.');
  const columnExpr = aggregate ? match[2] : match[1];
  if (columnExpr !== '*') {
    const bits = columnExpr.toUpperCase().split('.');
    const column = bits.at(-1);
    if (bits.length === 2 && ![alias, tableName].includes(bits[0])) throw new ChatbotError('The AI proposed a query with an invalid table qualifier.');
    if (!allowedColumns.has(column) || NEVER_EXPOSE.has(column)) throw new ChatbotError('The AI proposed a query using an unavailable or protected column.');
  } else if (!aggregate || aggregate[1].toUpperCase() !== 'COUNT') {
    throw new ChatbotError('Only COUNT(*) is permitted as a wildcard aggregate.');
  }
}

function parsePredicate(predicate, tableName, alias, allowedColumns) {
  const comparison = predicate.match(/^([A-Z][A-Z0-9_$#]*(?:\.[A-Z][A-Z0-9_$#]*)?)\s*(=|<>|!=|>=|<=|>|<|LIKE)\s*(:[A-Z][A-Z0-9_$#]*)$/i);
  const nullCheck = predicate.match(/^([A-Z][A-Z0-9_$#]*(?:\.[A-Z][A-Z0-9_$#]*)?)\s+IS\s+(NOT\s+)?NULL$/i);
  const match = comparison || nullCheck;
  if (!match) throw new ChatbotError('Chatbot SQL filters must use simple, bound comparisons joined with AND.');
  const bits = match[1].toUpperCase().split('.');
  const column = bits.at(-1);
  if (bits.length === 2 && ![alias, tableName].includes(bits[0])) throw new ChatbotError('The AI proposed a query with an invalid table qualifier.');
  if (!allowedColumns.has(column) || NEVER_EXPOSE.has(column)) throw new ChatbotError('The AI proposed a filter using an unavailable or protected column.');
  return { column, bindName: comparison ? comparison[3].slice(1).toUpperCase() : null };
}

function validateReadOnlySql({ sql, binds = {}, schema, roleCode, shopId, userId }) {
  if (typeof sql !== 'string' || !sql.trim() || sql.length > MAX_SQL_LENGTH) throw new ChatbotError('The AI did not provide a valid query.');
  const statement = sql.trim();
  if (/[;]|--|\/\*|\*\/|@|\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|EXECUTE|BEGIN|DECLARE|COMMIT|ROLLBACK|UNION|INTERSECT|MINUS|CONNECT\s+BY|START\s+WITH)\b/i.test(statement)) {
    throw new ChatbotError('Only one read-only SELECT query is allowed.');
  }
  const normalized = statement.replace(/\s+/g, ' ');
  const selectMatch = normalized.match(/^SELECT\s+(.+?)\s+FROM\s+([A-Z][A-Z0-9_$#]*)(?:\s+(?:AS\s+)?(?!WHERE\b|ORDER\b|FETCH\b)([A-Z][A-Z0-9_$#]*))?(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+?))?(?:\s+FETCH\s+FIRST\s+(\d+)\s+ROWS?\s+ONLY)?$/i);
  if (!selectMatch) throw new ChatbotError('Only a single-table SELECT with simple filters is supported.');

  const tableName = selectMatch[2].toUpperCase();
  const alias = (selectMatch[3] || tableName).toUpperCase();
  const columns = schema[tableName];
  if (!columns) throw new ChatbotError(`Oracle table ${tableName} is not installed or is not an approved chatbot source.`, 422, 'CHATBOT_TABLE_UNAVAILABLE');
  const allowedTables = roleCode === 'CENTRAL_ADMIN' ? ADMIN_TABLES : roleCode === 'SHOP_MANAGER' ? SHOP_TABLES : CASHIER_TABLES;
  if (!allowedTables.has(tableName)) throw new ChatbotError('This Oracle data is not available for your role.', 403, 'CHATBOT_FORBIDDEN');
  const allowedColumns = new Set(columns.map(column => column.name));
  const expressions = splitCommaList(selectMatch[1]);
  if (expressions.length > 20) throw new ChatbotError('Chatbot queries are limited to 20 selected expressions.');
  expressions.forEach(expression => parseSelectedExpression(expression, tableName, alias, allowedColumns));

  const predicates = selectMatch[4] ? selectMatch[4].split(/\s+AND\s+/i).map(item => item.trim()) : [];
  if (predicates.some(item => /\bOR\b/i.test(item))) throw new ChatbotError('OR expressions are not supported in chatbot SQL.');
  const parsedPredicates = predicates.map(predicate => parsePredicate(predicate, tableName, alias, allowedColumns));
  const bindNames = new Set(parsedPredicates.map(predicate => predicate.bindName).filter(Boolean));
  const authBinds = {};

  if (roleCode !== 'CENTRAL_ADMIN') {
    if (!allowedColumns.has('SHOP_ID')) throw new ChatbotError('This table has no verified shop scope and is unavailable for your role.', 403, 'CHATBOT_FORBIDDEN');
    if (!parsedPredicates.some(predicate => predicate.column === 'SHOP_ID' && predicate.bindName === 'AUTH_SHOP_ID')) {
      throw new ChatbotError('The query did not include the authenticated shop restriction.', 403, 'CHATBOT_SCOPE_REQUIRED');
    }
    authBinds.AUTH_SHOP_ID = Number(shopId);
    if (roleCode === 'CASHIER' && tableName === 'APP_SALES') {
      if (!allowedColumns.has('CASHIER_USER_ID') || !parsedPredicates.some(predicate => predicate.column === 'CASHIER_USER_ID' && predicate.bindName === 'AUTH_USER_ID')) {
        throw new ChatbotError('Cashier queries must be restricted to the authenticated cashier.', 403, 'CHATBOT_SCOPE_REQUIRED');
      }
      authBinds.AUTH_USER_ID = Number(userId);
    }
  }

  const modelBinds = {};
  const suppliedBinds = binds && typeof binds === 'object' && !Array.isArray(binds) ? binds : {};
  for (const name of bindNames) {
    if (name.startsWith('AUTH_')) continue;
    const key = Object.keys(suppliedBinds).find(item => item.toUpperCase() === name);
    if (!key) throw new ChatbotError(`The AI omitted a value for SQL bind ${name}.`);
    let value = suppliedBinds[key];
    if (!['string', 'number', 'boolean'].includes(typeof value) || String(value).length > 256 || typeof value === 'number' && !Number.isFinite(value)) {
      throw new ChatbotError(`The SQL bind ${name} has an invalid value.`);
    }
    const predicate = parsedPredicates.find(item => item.bindName === name);
    const columnType = columns.find(column => column.name === predicate?.column)?.type?.toUpperCase();
    if (['DATE','TIMESTAMP','TIMESTAMP(6)','TIMESTAMP WITH TIME ZONE','TIMESTAMP WITH LOCAL TIME ZONE'].includes(columnType) && typeof value === 'string') {
      if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z?)?$/.test(value)) throw new ChatbotError(`The SQL bind ${name} must be an ISO date or timestamp.`);
      value = new Date(value);
      if (Number.isNaN(value.getTime())) throw new ChatbotError(`The SQL bind ${name} is not a valid date.`);
    } else if (['NUMBER','FLOAT','BINARY_FLOAT','BINARY_DOUBLE'].includes(columnType) && typeof value === 'string') {
      const numeric = Number(value);
      if (!Number.isFinite(numeric)) throw new ChatbotError(`The SQL bind ${name} must be numeric.`);
      value = numeric;
    }
    modelBinds[name] = value;
  }
  const unexpected = Object.keys(suppliedBinds).filter(key => !bindNames.has(key.toUpperCase()));
  if (unexpected.length) throw new ChatbotError('The AI returned unused SQL bind values.');

  let orderBy = '';
  if (selectMatch[5]) {
    const orderTerms = splitCommaList(selectMatch[5]);
    if (orderTerms.length > 5) throw new ChatbotError('Chatbot queries are limited to five sort columns.');
    for (const term of orderTerms) {
      const match = term.match(/^([A-Z][A-Z0-9_$#]*(?:\.[A-Z][A-Z0-9_$#]*)?)(?:\s+(ASC|DESC))?$/i);
      if (!match) throw new ChatbotError('Only column-based sorting is supported.');
      const bits = match[1].toUpperCase().split('.');
      if (bits.length === 2 && ![alias, tableName].includes(bits[0])) throw new ChatbotError('The AI proposed an invalid sort qualifier.');
      if (!allowedColumns.has(bits.at(-1)) || NEVER_EXPOSE.has(bits.at(-1))) throw new ChatbotError('The AI proposed sorting by an unavailable or protected column.');
    }
    orderBy = ` ORDER BY ${selectMatch[5]}`;
  }
  const requestedLimit = Math.min(MAX_ROWS, Math.max(1, Number(selectMatch[6] || MAX_ROWS)));
  const where = predicates.length ? ` WHERE ${predicates.join(' AND ')}` : '';
  const safeSql = `SELECT ${selectMatch[1]} FROM ${tableName}${selectMatch[3] ? ` ${alias}` : ''}${where}${orderBy} FETCH FIRST ${requestedLimit} ROWS ONLY`;
  return { sql: safeSql, binds: { ...modelBinds, ...authBinds }, tableName, limit: requestedLimit };
}

function appKnowledge(roleCode, question = '') {
  const general = [
    'SDMS authenticates through Oracle-backed Express login, bcrypt password verification and JWT sessions. The user role is taken from the authenticated Oracle account.',
    'Central Admin navigation includes system dashboards, reports, shops, users, customers, products/catalogue, categories, memberships, discount rules, sales and settings.',
    'Shop Manager navigation is scoped to the authenticated shop and supports operational APP_* customers, products, memberships, discount rules, sales, payments, stock movements, reports, analytics and settings.',
    'Cashier navigation is dashboard, POS/sales, reports and settings. Cashier reporting is limited to sales and payments and transaction history is restricted to the authenticated cashier.',
    'Operational customer, product, membership, discount, sale, sale-detail, payment, stock, audit, and settings records use APP_* tables. SDMS_USERS, SDMS_ROLES, and SDMS_SHOPS remain the authentication and shop sources.',
    'The POS uses active APP_PRODUCTS entries. The server recalculates discount policy and records APP_SALES, APP_SALE_DETAILS, APP_DISCOUNT_APPLICATIONS, APP_PAYMENTS, APP_AUDIT_LOG, and sale-related stock movements transactionally.',
    'Historical Dunnhumby baskets use imported STORE_ID values and dataset DAY/WEEK_NO indices. They are separate from operational SDMS sales; no mapping to SDMS_SHOPS or historical calendar dates is inferred.',
    'APP_CUSTOMERS is the only operational customer source. Do not query or depend on SDMS_CUSTOMERS.',
    'The existing discounts module calculates membership eligibility from Oracle-provided memberships and rules. Do not invent discount rates or imply a sale was saved unless the API confirms it.'
  ];
  const commercial=commercialKnowledgePrompt(question);
  const facts=roleCode === 'CENTRAL_ADMIN' ? general.join('\n') : roleCode === 'SHOP_MANAGER'
    ? `${general.join('\n')}\nNever describe or expose any other shop's data.`
    : `${general.join('\n')}\nDo not claim Cashiers can manage users, shops, memberships, products or discount rules. Never describe another cashier's sales.`;
  return `${facts}${commercial ? `\nRelevant commercial knowledge (explanations only; Oracle remains the source for figures):\n${commercial}` : ''}`;
}

function systemHelpAnswer(question, roleCode) {
  const text=normalizeCommercialQuestion(question);
  // Discount rates and shop overrides are database policy. Resolve them through
  // APP_PKG_RULES in chatbotMessage rather than duplicating the tier math here.
  if(/register|create|add/.test(text)&&/customer/.test(text)){
    if(roleCode==='CENTRAL_ADMIN')return 'Central Admin can open Customers and choose Add Customer. Customer records save to Oracle through the authenticated API. Do not use imported household keys as customer identities.';
    return 'Customer creation is restricted to Central Admin. Use customer lookup only for records permitted to your assigned shop; the shop sales schema is not currently installed.';
  }
  if(/membership/.test(text)&&/(register|create|renew|extend)/.test(text))return 'Open Memberships to register or update a membership for an APP_CUSTOMERS record and an active Oracle shop.';
  if(/product|stock|inventory/.test(text)&&/(manage|update|add|edit|adjust|how do)/.test(text)){
    if(roleCode==='CASHIER')return 'Use the active product catalogue in POS. Product and inventory changes require an authorized management role.';
    return 'Open Products to add or edit the authorized catalogue record, including its stock quantity and reorder level. Saved product and inventory values are validated and stored by the Oracle API.';
  }
  if(/(process|complete|record|make).{0,24}(sale|transaction)|\bpos\b/.test(text))return 'Open Sales to use the POS. The Oracle service validates the shop catalogue, membership discount, stock and payment before committing one receipt.';
  if(/report|download|print/.test(text))return 'Open Reports, choose a report, set the date and scope filters, then generate the report from Oracle operational records before exporting or printing.';
  if(/what can i do|my role|permissions|role/.test(text)){
    if(roleCode==='CENTRAL_ADMIN')return 'Central Admin manages system-wide shops, users, customers, product catalogue, categories, memberships and discount rules, and can review operational reports and audit records.';
    if(roleCode==='SHOP_MANAGER')return 'Shop Manager access is restricted to the authenticated shop. You can manage permitted shop records, review reports and inventory, and record sales.';
    return 'Cashier access is restricted to your assigned shop and your own sales. You can use the POS, view the active catalogue, and review permitted sales and payment reports.';
  }
  return null;
}

function approvedDatabaseQuestion(question, user) {
  const text=normalizeCommercialQuestion(question),roleCode=user?.ROLE_CODE;
  if(/how many|count|total/.test(text)&&/active shops?/.test(text)){
    if(roleCode!=='CENTRAL_ADMIN')return {forbidden:true};
    return {id:'active-shops',tables:['SDMS_SHOPS'],sql:`SELECT COUNT(*) TOTAL FROM SDMS_SHOPS WHERE STATUS='ACTIVE'`,binds:{}};
  }
  if(/how many|count|total/.test(text)&&/customers?/.test(text)&&/(registered|customer|database|oracle)/.test(text)){
    if(roleCode!=='CENTRAL_ADMIN')return {forbidden:true};
    return {id:'customers',tables:['APP_CUSTOMERS'],sql:`SELECT COUNT(*) TOTAL FROM APP_CUSTOMERS`,binds:{}};
  }
  if(/how many|count|total/.test(text)&&/sales|transactions/.test(text)&&/(today|today's|today’s)/.test(text)){
    if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return {forbidden:true};
    const scope=roleCode==='CENTRAL_ADMIN'?'':` AND SHOP_ID=:AUTH_SHOP_ID${roleCode==='CASHIER'?' AND CASHIER_USER_ID=:AUTH_USER_ID':''}`;
    return {id:'today-sales',tables:['APP_SALES'],sql:`SELECT CURRENCY_CODE,COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE FROM APP_SALES WHERE STATUS='COMPLETED' AND SALE_DATE>=TRUNC(SYSDATE) AND SALE_DATE<TRUNC(SYSDATE)+1${scope} GROUP BY CURRENCY_CODE ORDER BY CURRENCY_CODE`,binds:roleCode==='CENTRAL_ADMIN'?{}:{AUTH_SHOP_ID:Number(user.SHOP_ID),...(roleCode==='CASHIER'?{AUTH_USER_ID:Number(user.USER_ID)}:{})}};
  }
  if(/sales|revenue/.test(text)&&/(this month|month to date|monthly)/.test(text)){
    if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return {forbidden:true};
    const scope=roleCode==='CENTRAL_ADMIN'?'':` AND SHOP_ID=:AUTH_SHOP_ID${roleCode==='CASHIER'?' AND CASHIER_USER_ID=:AUTH_USER_ID':''}`;
    return {id:'month-sales',tables:['APP_SALES'],sql:`SELECT CURRENCY_CODE,COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE FROM APP_SALES WHERE STATUS='COMPLETED' AND SALE_DATE>=TRUNC(SYSDATE,'MM') AND SALE_DATE<ADD_MONTHS(TRUNC(SYSDATE,'MM'),1)${scope} GROUP BY CURRENCY_CODE ORDER BY CURRENCY_CODE`,binds:roleCode==='CENTRAL_ADMIN'?{}:{AUTH_SHOP_ID:Number(user.SHOP_ID),...(roleCode==='CASHIER'?{AUTH_USER_ID:Number(user.USER_ID)}:{})}};
  }
  if(/low stock|running low|reorder/.test(text)){
    if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return {forbidden:true};
    const scope=roleCode==='CENTRAL_ADMIN'?'':' AND SHOP_ID=:AUTH_SHOP_ID';
    return {id:'low-stock',tables:['APP_PRODUCTS'],sql:`SELECT PRODUCT_NAME,STOCK_QUANTITY,REORDER_LEVEL FROM APP_PRODUCTS WHERE STATUS='ACTIVE' AND TRACK_INVENTORY='Y' AND STOCK_QUANTITY<=REORDER_LEVEL${scope} ORDER BY STOCK_QUANTITY FETCH FIRST 10 ROWS ONLY`,binds:roleCode==='CENTRAL_ADMIN'?{}:{AUTH_SHOP_ID:Number(user.SHOP_ID)}};
  }
  if(/membership/.test(text)&&/(active|current)/.test(text)&&/(how many|count|total)/.test(text)){
    if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return {forbidden:true};
    const scope=roleCode==='CENTRAL_ADMIN'?'':' AND SHOP_ID=:AUTH_SHOP_ID';
    return {id:'active-memberships',tables:['APP_MEMBERSHIPS'],sql:`SELECT COUNT(*) TOTAL FROM APP_MEMBERSHIPS WHERE STATUS='ACTIVE' AND START_DATE<=TRUNC(SYSDATE) AND (END_DATE IS NULL OR END_DATE>=TRUNC(SYSDATE))${scope}`,binds:roleCode==='CENTRAL_ADMIN'?{}:{AUTH_SHOP_ID:Number(user.SHOP_ID)}};
  }
  if(/discount/.test(text)&&/(this month|month to date|monthly)/.test(text)){
    const scope=roleCode==='CENTRAL_ADMIN'?'':` AND SHOP_ID=:AUTH_SHOP_ID${roleCode==='CASHIER'?' AND CASHIER_USER_ID=:AUTH_USER_ID':''}`;
    if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return {forbidden:true};
    const binds=roleCode==='CENTRAL_ADMIN'?{}:{AUTH_SHOP_ID:Number(user.SHOP_ID),...(roleCode==='CASHIER'?{AUTH_USER_ID:Number(user.USER_ID)}:{})};
    return {id:'monthly-discounts',tables:['APP_SALES'],sql:`SELECT CURRENCY_CODE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS FROM APP_SALES WHERE STATUS='COMPLETED' AND SALE_DATE>=TRUNC(SYSDATE,'MM') AND SALE_DATE<ADD_MONTHS(TRUNC(SYSDATE,'MM'),1)${scope} GROUP BY CURRENCY_CODE ORDER BY CURRENCY_CODE`,binds};
  }
  if(roleCode==='CENTRAL_ADMIN'&&/(which|top|highest|best)/.test(text)&&/shops?/.test(text)&&/(sales|revenue|perform)/.test(text)){
    return {id:'top-shops',tables:['SDMS_SHOPS','APP_SALES'],sql:`SELECT SH.SHOP_NAME,COUNT(S.SALE_ID) TRANSACTIONS,NVL(SUM(S.TOTAL_AMOUNT),0) REVENUE FROM SDMS_SHOPS SH JOIN APP_SALES S ON S.SHOP_ID=SH.SHOP_ID WHERE S.STATUS='COMPLETED' GROUP BY SH.SHOP_NAME ORDER BY REVENUE DESC FETCH FIRST 5 ROWS ONLY`,binds:{}};
  }
  if(/sales|revenue|shop performance/.test(text)&&/(this week|weekly|week to date|performance)/.test(text)){
    const scope=roleCode==='CENTRAL_ADMIN'?'':` AND S.SHOP_ID=:AUTH_SHOP_ID${roleCode==='CASHIER'?' AND S.CASHIER_USER_ID=:AUTH_USER_ID':''}`;
    if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return {forbidden:true};
    const binds=roleCode==='CENTRAL_ADMIN'?{}:{AUTH_SHOP_ID:Number(user.SHOP_ID),...(roleCode==='CASHIER'?{AUTH_USER_ID:Number(user.USER_ID)}:{})};
    return {id:'weekly-sales',tables:['APP_SALES'],sql:`SELECT CURRENCY_CODE,COUNT(*) TRANSACTIONS,NVL(SUM(TOTAL_AMOUNT),0) REVENUE,NVL(SUM(DISCOUNT_AMOUNT),0) DISCOUNTS FROM APP_SALES S WHERE S.STATUS='COMPLETED' AND S.SALE_DATE>=TRUNC(SYSDATE,'IW') AND S.SALE_DATE<TRUNC(SYSDATE,'IW')+7${scope} GROUP BY CURRENCY_CODE ORDER BY CURRENCY_CODE`,binds};
  }
  if(/best|top|which/.test(text)&&/products?/.test(text)&&/(sell|sales|sold|perform)/.test(text)){
    if(!['CENTRAL_ADMIN','SHOP_MANAGER','CASHIER'].includes(roleCode))return {forbidden:true};
    const scope=roleCode==='CENTRAL_ADMIN'?'':` AND S.SHOP_ID=:AUTH_SHOP_ID${roleCode==='CASHIER'?' AND S.CASHIER_USER_ID=:AUTH_USER_ID':''}`;
    const binds=roleCode==='CENTRAL_ADMIN'?{}:{AUTH_SHOP_ID:Number(user.SHOP_ID),...(roleCode==='CASHIER'?{AUTH_USER_ID:Number(user.USER_ID)}:{})};
    return {id:'best-products',tables:['APP_SALES','APP_SALE_DETAILS','APP_PRODUCTS'],sql:`SELECT P.PRODUCT_NAME,SUM(D.QUANTITY) UNITS FROM APP_SALE_DETAILS D JOIN APP_SALES S ON S.SALE_ID=D.SALE_ID JOIN APP_PRODUCTS P ON P.CATALOG_PRODUCT_ID=D.CATALOG_PRODUCT_ID WHERE S.STATUS='COMPLETED'${scope} GROUP BY P.PRODUCT_NAME ORDER BY UNITS DESC FETCH FIRST 5 ROWS ONLY`,binds};
  }
  return null;
}

function approvedDatabaseAnswer(id, rows) {
  const number=value=>new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(Number(value)||0);
  if(id==='active-shops')return `There are ${number(rows[0]?.TOTAL)} active shops in Oracle.`;
  if(id==='customers')return `Oracle has ${number(rows[0]?.TOTAL)} registered customer records.`;
  if(id==='today-sales')return rows.length?`Completed sales today: ${rows.map(row=>`${number(row.TRANSACTIONS)} transactions, ${row.CURRENCY_CODE} ${number(row.REVENUE)} revenue`).join('; ')}.`:'No completed sales were recorded today in the authorized scope.';
  if(id==='month-sales')return rows.length?`Completed sales this month: ${rows.map(row=>`${number(row.TRANSACTIONS)} transactions, ${row.CURRENCY_CODE} ${number(row.REVENUE)} revenue`).join('; ')}.`:'No completed sales were recorded this month.';
  if(id==='low-stock')return rows.length?`Products at or below their reorder level in the authorized scope: ${rows.map(row=>`${row.PRODUCT_NAME} (${number(row.STOCK_QUANTITY)} in stock; reorder at ${number(row.REORDER_LEVEL)})`).join('; ')}.`:'Oracle reports no active tracked products at or below reorder level in the authorized scope.';
  if(id==='active-memberships')return `There are ${number(rows[0]?.TOTAL)} currently active memberships in the authorized scope.`;
  if(id==='monthly-discounts')return rows.length?`Discounts granted this month: ${rows.map(row=>`${row.CURRENCY_CODE} ${number(row.DISCOUNTS)}`).join(', ')}.`:'No completed sales with discounts were recorded this month.';
  if(id==='top-shops')return rows.length?`Highest sales by shop: ${rows.map((row,index)=>`${index+1}. ${row.SHOP_NAME}: ${number(row.TRANSACTIONS)} transactions, ${number(row.REVENUE)} revenue`).join('; ')}.`:'No completed operational sales were recorded for any shop.';
  if(id==='weekly-sales')return rows.length?`Completed sales this week: ${rows.map(row=>`${number(row.TRANSACTIONS)} transactions, ${row.CURRENCY_CODE} ${number(row.REVENUE)} revenue, and ${row.CURRENCY_CODE} ${number(row.DISCOUNTS)} discounts`).join('; ')}.`:'No completed sales were recorded this week.';
  if(id==='best-products')return rows.length?`Best-selling products in your authorized scope: ${rows.map((row,index)=>`${index+1}. ${row.PRODUCT_NAME} (${number(row.UNITS)} units)`).join('; ')}.`:'No product sales were recorded in the authorized scope.';
  return null;
}

function cleanConversation(context) {
  if (!Array.isArray(context)) return [];
  return context.slice(-8).flatMap(item => {
    if (!item || !['user', 'bot', 'assistant'].includes(item.from) || typeof item.text !== 'string') return [];
    const text = item.text.trim().slice(0, 1200);
    if (!text) return [];
    return [{ role: item.from === 'user' ? 'user' : 'assistant', content: text }];
  });
}

function ollamaBaseUrl(env = process.env) {
  return String(env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

async function ollamaChat(messages, env = process.env, format = undefined) {
  const baseUrl = ollamaBaseUrl(env);
  const model = String(env.OLLAMA_MODEL || 'qwen2.5:3b');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    let response;
    try {
      response = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: false, ...(format ? { format } : {}), options: { temperature: 0.1, num_ctx: 2048, num_predict: 500 } }),
        signal: controller.signal
      });
    } catch (error) {
      if (error.name === 'AbortError') throw new ChatbotError('Ollama did not respond before the 45-second timeout.', 503, 'OLLAMA_TIMEOUT');
      throw new ChatbotError('Ollama is unavailable. Start the local Ollama service and try again.', 503, 'OLLAMA_UNAVAILABLE');
    }
    const raw = await response.text();
    let payload = {};
    try { payload = raw ? JSON.parse(raw) : {}; } catch { /* use generic service error */ }
    if (!response.ok) {
      const detail = String(payload.error || '').toLowerCase();
      if (response.status === 404 || /model .* not found|not found.*model/.test(detail)) {
        throw new ChatbotError(`The local model “${model}” is not installed. Run “ollama pull ${model}” and try again.`, 503, 'OLLAMA_MODEL_MISSING');
      }
      throw new ChatbotError('Ollama could not complete the chatbot request.', 503, 'OLLAMA_ERROR');
    }
    const content = payload.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new ChatbotError('Ollama returned an empty response.', 503, 'OLLAMA_EMPTY_RESPONSE');
    return content.trim();
  } finally {
    clearTimeout(timeout);
  }
}

function parseModelJson(content) {
  const text = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(text); }
  catch { throw new ChatbotError('The local model returned an unreadable response. Please rephrase and try again.', 502, 'OLLAMA_INVALID_RESPONSE'); }
}

module.exports = {
  CHATBOT_TABLES, NEVER_EXPOSE, MAX_ROWS, ChatbotError, chatbotRoleAllowed, isOracleUnavailableError,
  safeSchemaFromRows, schemaPrompt, validateReadOnlySql, appKnowledge,
  cleanConversation, systemHelpAnswer, approvedDatabaseQuestion, approvedDatabaseAnswer, ollamaBaseUrl, ollamaChat, parseModelJson,
  normalizeCommercialQuestion, commercialKnowledgePrompt
};
