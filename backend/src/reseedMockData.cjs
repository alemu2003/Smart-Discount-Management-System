const fs = require('node:fs');
const path = require('node:path');
const { MockStore } = require('./mockStore.cjs');

const file = path.resolve(process.env.SDMS_MOCK_DATA_FILE || path.join(__dirname, '..', '..', 'data', 'sdms-demo-data.json'));
if (!fs.existsSync(file)) throw new Error(`Operational dataset not found: ${file}`);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = `${file}.backup-${stamp}.json`;
fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
const store = new MockStore(file);
const counts = store.reset('RESET DEMO DATA');
console.log(JSON.stringify({ backup, counts }, null, 2));
