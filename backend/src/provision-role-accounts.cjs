require('dotenv').config();
const oracledb = require('oracledb');
const bcrypt = require('bcryptjs');

function readSecret(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
      reject(new Error('Run this provisioning script in an interactive terminal.'));
      return;
    }
    process.stdout.write(prompt);
    let value = '';
    const stdin = process.stdin;
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
    };
    const onData = chunk => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\u0003') {
          cleanup();
          reject(new Error('Provisioning cancelled.'));
          return;
        }
        if (char === '\r' || char === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (char === '\u0008' || char === '\u007f') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function main() {
  let connection;
  try {
    const managerPassword = await readSecret('Initial password for manager (input hidden): ');
    const cashierPassword = await readSecret('Initial password for cashier (input hidden): ');
    if (managerPassword.length < 10 || cashierPassword.length < 10) {
      throw new Error('Both initial passwords must be at least 10 characters.');
    }

    const [managerHash, cashierHash] = await Promise.all([
      bcrypt.hash(managerPassword, 12),
      bcrypt.hash(cashierPassword, 12)
    ]);
    connection = await oracledb.getConnection({
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      connectString: process.env.DB_CONNECT_STRING
    });

    const rolesResult = await connection.execute(
      `SELECT ROLE_ID, ROLE_CODE FROM SDMS_ROLES
       WHERE ROLE_CODE IN ('SHOP_MANAGER','CASHIER')`,
      {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    const roleIds = new Map(rolesResult.rows.map(row => [row.ROLE_CODE, row.ROLE_ID]));
    if (!roleIds.has('SHOP_MANAGER') || !roleIds.has('CASHIER')) {
      throw new Error('Both existing SHOP_MANAGER and CASHIER role rows are required. No accounts were created.');
    }

    const shopsResult = await connection.execute(
      `SELECT SHOP_ID, SHOP_NAME FROM SDMS_SHOPS
       WHERE UPPER(STATUS)='ACTIVE' ORDER BY SHOP_ID`,
      {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    if (shopsResult.rows.length !== 1) {
      throw new Error(`Expected exactly one active shop for unambiguous initial assignment; found ${shopsResult.rows.length}. No accounts were created.`);
    }
    const shop = shopsResult.rows[0];

    const existingResult = await connection.execute(
      `SELECT USERNAME FROM SDMS_USERS
       WHERE UPPER(USERNAME) IN ('MANAGER','CASHIER')`,
      {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    if (existingResult.rows.length) {
      throw new Error(`Account already exists (${existingResult.rows.map(row => row.USERNAME).join(', ')}); no existing account was changed and no accounts were created.`);
    }

    await connection.execute(
      `INSERT INTO SDMS_USERS
         (USERNAME, PASSWORD_HASH, FULL_NAME, ROLE_ID, SHOP_ID, STATUS,
          FAILED_LOGIN_ATTEMPTS, CREATED_AT)
       VALUES ('manager', :passwordHash, 'Shop Manager', :roleId, :shopId,
               'ACTIVE', 0, SYSTIMESTAMP)`,
      { passwordHash: managerHash, roleId: roleIds.get('SHOP_MANAGER'), shopId: shop.SHOP_ID }
    );
    await connection.execute(
      `INSERT INTO SDMS_USERS
         (USERNAME, PASSWORD_HASH, FULL_NAME, ROLE_ID, SHOP_ID, STATUS,
          FAILED_LOGIN_ATTEMPTS, CREATED_AT)
       VALUES ('cashier', :passwordHash, 'Cashier', :roleId, :shopId,
               'ACTIVE', 0, SYSTIMESTAMP)`,
      { passwordHash: cashierHash, roleId: roleIds.get('CASHIER'), shopId: shop.SHOP_ID }
    );
    const verify = await connection.execute(
      `SELECT U.USERNAME, U.ROLE_ID, R.ROLE_CODE, U.SHOP_ID, S.SHOP_NAME,
              S.STATUS SHOP_STATUS, U.STATUS USER_STATUS,
              CASE WHEN REGEXP_LIKE(U.PASSWORD_HASH, '^\\$2[aby]\\$12\\$') THEN 'BCRYPT_COST_12' ELSE 'INVALID' END HASH_STATUS
       FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID
       JOIN SDMS_SHOPS S ON S.SHOP_ID=U.SHOP_ID
       WHERE UPPER(U.USERNAME) IN ('MANAGER','CASHIER')
       ORDER BY U.USERNAME`,
      {}, { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    if (verify.rows.length !== 2 || verify.rows.some(row => row.HASH_STATUS !== 'BCRYPT_COST_12' || row.SHOP_STATUS !== 'ACTIVE' || row.USER_STATUS !== 'ACTIVE')) {
      throw new Error('Post-insert account verification did not match expected active bcrypt-backed accounts. Review Oracle records before retrying.');
    }
    await connection.commit();
    process.stdout.write(JSON.stringify({ provisioned: verify.rows, shopId: shop.SHOP_ID, shopName: shop.SHOP_NAME }, null, 2) + '\n');
    managerPassword.replace(/./g, '\0');
    cashierPassword.replace(/./g, '\0');
  } catch (error) {
    if (connection) await connection.rollback();
    process.stderr.write(`Provisioning failed: ${error.message}\n`);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.close();
  }
}

main();
