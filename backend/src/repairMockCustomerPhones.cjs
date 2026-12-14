const fs = require('node:fs');
const path = require('node:path');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const file = path.resolve(process.env.SDMS_MOCK_DATA_FILE || path.join(__dirname, '..', '..', 'data', 'sdms-demo-data.json'));
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const metadata = new Map(require('./countries.json').map(country => [country.name, country]));
const groups = new Map();
for (const customer of data.customers) {
  if (!groups.has(customer.country)) groups.set(customer.country, []);
  groups.get(customer.country).push(customer);
}
const backup = `${file}.backup-phone-validation-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
let fixed = 0;
for (const [country, customers] of groups) {
  const info = metadata.get(country);
  if (!info) throw new Error(`No calling-code metadata for ${country}`);
  const used = new Set();
  for (const customer of customers) {
    let parsed = parsePhoneNumberFromString(customer.phone);
    if (parsed?.isPossible() && parsed.country === info.code && !used.has(parsed.number)) {
      customer.phone = parsed.number;
      used.add(parsed.number);
      continue;
    }
    let replacement = null;
    for (let digits = 6; digits <= 12 && !replacement; digits++) {
      for (let prefix = 2; prefix <= 9 && !replacement; prefix++) {
       for (let i = 1; i <= 10000 && !replacement; i++) {
        const candidate = `${info.callingCode}${prefix}${String(i).padStart(digits - 1, '0')}`;
        parsed = parsePhoneNumberFromString(candidate);
        if (parsed?.isPossible() && parsed.country === info.code && !used.has(parsed.number)) replacement = parsed.number;
       }
      }
    }
    if (!replacement) throw new Error(`Could not construct a possible fictional test number for ${country}`);
    customer.phone = replacement;
    used.add(replacement);
    fixed++;
  }
}
fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'w' });
console.log(JSON.stringify({ backup, customers: data.customers.length, repaired: fixed, countries: groups.size }, null, 2));
