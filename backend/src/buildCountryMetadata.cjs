const fs = require('node:fs');
const { getCountries, getCountryCallingCode } = require('libphonenumber-js/max');
const prior = require('./mockStore.cjs').COUNTRIES;
const cities = new Map(prior.map(([name, , values]) => [name, values]));
const displayName = new Intl.DisplayNames(['en'], { type: 'region' });
const countries = getCountries().map(code => ({
  code,
  name: code === 'CD' ? 'Democratic Republic of the Congo' : displayName.of(code),
  callingCode: `+${getCountryCallingCode(code)}`,
  cities: cities.get(code === 'CD' ? 'Democratic Republic of the Congo' : displayName.of(code)) || []
})).filter(country => country.name && country.name !== country.code).sort((a, b) => a.name.localeCompare(b.name));
const contents = `${JSON.stringify(countries, null, 2)}\n`;
fs.writeFileSync(require('node:path').resolve(__dirname,'../../frontend/src/countries.json'), contents);
fs.writeFileSync(require('node:path').resolve(__dirname,'countries.json'), contents);
console.log(`Wrote ${countries.length} country/territory options.`);
