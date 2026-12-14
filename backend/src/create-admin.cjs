
require('dotenv').config();

const readline = require('readline');
const bcrypt = require('bcryptjs');
const oracledb = require('oracledb');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function ask(question) {
  return new Promise(resolve => rl.question(question, resolve));
}

async function askPassword() {
  return new Promise(resolve => {
    const stdin = process.stdin;
    const stdout = process.stdout;

    stdout.write('Admin password: ');
    stdin.setRawMode(true);
    stdin.resume();

    let password = '';

    function onData(char) {
      char = char.toString();

      if (char === '\u0003') {
        stdin.setRawMode(false);
        process.exit();
      }

      if (char === '\r' || char === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(password);
      } else if (char === '\u007f' || char === '\b') {
        password = password.slice(0, -1);
      } else {
        password += char;
      }
    }

    stdin.on('data', onData);
  });
}

async function main() {
  let connection;

  try {
    const username = (await ask('Admin username: ')).trim();
    const fullName = (await ask('Admin full name: ')).trim();
    const password = await askPassword();

    if (!username || !fullName || password.length < 10) {
      throw new Error('Username and full name are required; password must be at least 10 characters.');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    connection = await oracledb.getConnection({
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      connectString: process.env.DB_CONNECT_STRING
    });

    await connection.execute(
      `INSERT INTO SDMS_USERS
        (USERNAME, PASSWORD_HASH, FULL_NAME, ROLE_ID, SHOP_ID)
       VALUES
        (:username, :passwordHash, :fullName, 1, NULL)`,
      { username, passwordHash, fullName },
      { autoCommit: true }
    );

    console.log('Central Admin account created successfully.');
  } catch (error) {
    console.error('Admin setup failed:', error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.close();
    rl.close();
  }
}

main();
