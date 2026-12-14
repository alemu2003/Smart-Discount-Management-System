const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const { uniqueSampleCustomers, productDisplayName, sampleBrandForCategory } = require('../../scripts/lib/sampleMasterData.cjs');

const POLICY = Object.freeze([
  { sequence: 1, min: 0, max: 5, percent: 0 },
  { sequence: 2, min: 6, max: 11, percent: 1 },
  { sequence: 3, min: 12, max: 23, percent: 2 },
  { sequence: 4, min: 24, max: 35, percent: 3 },
  { sequence: 5, min: 36, max: 999, percent: 4 }
]);
const DEMO_SHOPS = [
  { id: 6, code: '001', name: 'Manhattan Fresh Market', location: '101 Demo Market Street, New York, NY, United States', phone: '+12125550101' },
  { id: 21, code: '002', name: 'Westbridge Supermarket', location: '102 Sample Market Road, London, United Kingdom', phone: '+442079460001' },
  { id: 22, code: '003', name: 'Marché Bellevue', location: '103 Rue de la Démonstration, Lyon, France', phone: '+33465710001' },
  { id: 23, code: '004', name: 'Rhine Valley Supermarket', location: '104 Demo Handelsstraße, Berlin, Germany', phone: '+493023125001' },
  { id: 41, code: '005', name: 'Costa Verde Supermarket', location: '105 Calle Mercado de Demostración, Madrid, Spain', phone: null }
];
const CATEGORIES = [
  ['Staple foods','Grains, flour, rice, beans and other everyday grocery essentials.'],['Beverages','Water, juices, soft drinks, tea, coffee and other refreshments.'],['Household goods','Everyday home essentials and practical household supplies.'],['Personal care','Skincare, haircare and personal grooming products.'],
  ['Cleaning supplies','Detergents, disinfectants and household cleaning supplies.'],['Dairy','Milk, cheese, yoghurt, butter and other dairy essentials.'],['Bakery','Bread, pastries, cakes and freshly baked products.'],['Canned foods','Tinned vegetables, preserved foods, sauces and pantry staples.'],
  ['Snacks','Sweet and savoury snacks, biscuits and convenient treats.'],['Cooking ingredients','Cooking oils, seasonings, sauces and meal preparation ingredients.'],['Baby care','Baby food, nappies, wipes and infant care essentials.'],['Stationery','Exercise books, writing materials and everyday office supplies.'],
  ['Fruits and vegetables','Fresh fruits, vegetables and everyday produce.'],['Meat and poultry','Fresh and packaged meat, poultry and related products.'],['Fish and seafood','Fresh and frozen fish, shellfish and seafood products.'],['Frozen foods','Frozen vegetables, meats, snacks and ready-to-cook foods.'],
  ['Toiletries','Oral care, bath products, tissue and personal hygiene essentials.'],['Pet supplies','Packaged pet food, treats and basic animal care supplies.'],['Breakfast foods','Breakfast cereals, spreads and other morning meal essentials.'],['Health essentials','Basic non-prescription wellness and first aid essentials.']
];
const PRODUCTS = [
  ['Rice', 'kg'], ['Maize flour', 'kg'], ['Beans', 'kg'], ['Cassava flour', 'kg'], ['Wheat flour', 'kg'],
  ['Cooking oil', 'L'], ['Sugar', 'kg'], ['Salt', '500 g'], ['Tea leaves', '250 g'], ['Pasta', '500 g'],
  ['Bottled water', '1.5 L'], ['Passion fruit juice', '1 L'], ['Soda', '500 ml'], ['Coffee', '250 g'], ['Milk', '1 L'],
  ['Laundry soap', 'bar'], ['Dishwashing liquid', '500 ml'], ['Toilet tissue', '4 rolls'], ['Toothpaste', '100 ml'], ['Bathing soap', 'bar'],
  ['Yogurt', '500 ml'], ['Butter', '250 g'], ['Cheese', '200 g'], ['Bread', 'loaf'], ['Mandazi', 'pack'],
  ['Tomato paste', '400 g'], ['Canned peas', '400 g'], ['Peanut butter', '350 g'], ['Biscuits', 'pack'], ['Ground coffee', '200 g'],
  ['Baby diapers', 'pack'], ['Writing book', 'unit']
];
const DISTRICTS = ['Nyarugenge', 'Gasabo', 'Kicukiro', 'Musanze', 'Huye', 'Rubavu', 'Rwamagana', 'Muhanga'];
const COUNTRY_METADATA = require('./countries.json');
const COUNTRIES = COUNTRY_METADATA.map(x => [x.name, x.callingCode, x.cities]);
const SEED_COUNTRY_NAMES = new Set(['Rwanda','Uganda','Kenya','Tanzania','Burundi','Democratic Republic of the Congo','Ghana','Nigeria','South Africa','Ethiopia','Zambia','Zimbabwe','Senegal','Cameroon','Malawi','Mozambique','Egypt','Morocco','Botswana','Namibia','United Kingdom','France','Germany','Italy','Spain','Portugal','Belgium','Netherlands','Switzerland','Austria','Sweden','Norway','Denmark','Finland','Ireland','Poland','Greece','Romania','Czechia','Hungary']);
const SEED_COUNTRIES = COUNTRIES.filter(([name]) => SEED_COUNTRY_NAMES.has(name));
const COUNTRY_OPTIONS = COUNTRY_METADATA.map(({name,callingCode}) => ({name,callingCode}));
const COUNTRY_ISO_BY_NAME = new Map(COUNTRY_METADATA.map(({name,code}) => [name,code]));
function normalizeInternationalPhone(phone,countryInfo) {
  const normalized=String(phone||'').replace(/[\s().-]/g,'');
  const parsed=parsePhoneNumberFromString(String(phone||''));
  return parsed&&parsed.number===normalized&&parsed.isPossible()&&parsed.country===COUNTRY_ISO_BY_NAME.get(countryInfo[0])?parsed.number:null;
}
const SEED_PHONE_NUMBERS=require('./seed-phone-numbers.json');
const PRODUCT_CATALOGUE = [
 ['Rice','kg','Staple foods',900,2800],['Maize flour','kg','Staple foods',700,1800],['Beans','kg','Staple foods',850,2600],['Cassava flour','kg','Staple foods',800,2200],['Wheat flour','kg','Staple foods',900,2400],['Cooking oil','L','Cooking ingredients',1800,4200],['Sugar','kg','Cooking ingredients',1200,2300],['Table salt','500 g','Cooking ingredients',300,700],['Tea leaves','250 g','Beverages',900,2600],['Pasta','500 g','Staple foods',800,1900],['Bottled water','1.5 L','Beverages',350,900],['Passion fruit juice','1 L','Beverages',1100,2400],['Soda','500 ml','Beverages',400,900],['Coffee','250 g','Beverages',1800,4500],['Fresh milk','1 L','Dairy',800,1600],['Laundry soap','bar','Cleaning supplies',500,1200],['Dishwashing liquid','500 ml','Cleaning supplies',1000,2300],['Toilet tissue','4 rolls','Household goods',900,2200],['Toothpaste','100 ml','Personal care',800,2100],['Bathing soap','bar','Personal care',350,900],['Yogurt','500 ml','Dairy',800,1700],['Butter','250 g','Dairy',1500,3100],['Cheese','200 g','Dairy',1800,4000],['Bread','loaf','Bakery',500,1200],['Tomato paste','400 g','Canned foods',600,1500],['Canned peas','400 g','Canned foods',700,1600],['Peanut butter','350 g','Snacks',1400,3000],['Biscuits','pack','Snacks',500,1800],['Baby diapers','pack','Baby care',4500,12000],['Exercise book','unit','Stationery',250,800],['Bananas','kg','Fruits and vegetables',500,1200],['Apples','kg','Fruits and vegetables',1800,3500],['Tomatoes','kg','Fruits and vegetables',600,1500],['Onions','kg','Fruits and vegetables',500,1300],['Chicken portions','kg','Meat and poultry',2800,5500],['Beef','kg','Meat and poultry',3800,7500],['Tilapia','kg','Fish and seafood',3000,6200],['Frozen peas','500 g','Frozen foods',1000,2400],['Shampoo','400 ml','Personal care',1800,4500],['All-purpose cleaner','1 L','Cleaning supplies',1200,3000]
];
const STORAGE_PATH = process.env.SDMS_MOCK_DATA_FILE || path.join(__dirname, '..', '..', 'data', 'sdms-demo-data.json');
const SEED_ANCHOR = process.env.SDMS_DEMO_ANCHOR_DATE ? new Date(process.env.SDMS_DEMO_ANCHOR_DATE) : new Date('2026-12-11T12:00:00.000Z');

function rng(seed) {
  let a = seed >>> 0;
  return () => { a += 0x6D2B79F5; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const iso = date => new Date(date).toISOString();
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
function dateMonthsAgo(date, months) {
  const d = new Date(date), day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); return d;
}
function completedMonths(start, end = new Date()) {
  const a = new Date(start), b = new Date(end);
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (b.getUTCDate() < a.getUTCDate()) months--;
  return Math.max(0, months);
}
function tierFor(months) { return POLICY.find(t => months >= t.min && (months <= t.max || t.max === 999)) || POLICY[0]; }
function seededState(now = new Date()) {
  const random = rng(0x5D15C0DE), timestamp = iso(now), day = 86400000;
  const standardCustomers = uniqueSampleCustomers(240);
  const shops = DEMO_SHOPS.map((s, i) => ({ shopId: s.id, shopCode: s.code, shopName: s.name, address: s.location, phone: s.phone, status: 'ACTIVE', registrationDate: `2024-0${i + 1}-15`, createdAt: timestamp, updatedAt: null, demoSeed: true }));
  const categories = CATEGORIES.map((c, i) => ({ categoryId: i + 1, name: c[0], description: c[1], status: 'ACTIVE', createdAt: timestamp, updatedAt: null, demoSeed: true }));
  const customers = Array.from({ length: 240 }, (_, i) => {
    const [country, callingCode, cities] = SEED_COUNTRIES[i % SEED_COUNTRIES.length];
    const { firstName, lastName, fullName, email } = standardCustomers[i];
    const registered = dateMonthsAgo(now, 2 + (i * 7) % 60);
    return { customerId:i+1, customerCode:`DEMO-C-${String(i+1).padStart(4,'0')}`, firstName,lastName,fullName,
      phone:SEED_PHONE_NUMBERS[country][Math.floor(i/SEED_COUNTRIES.length)],email,
      country,city:cities[i%cities.length],address:`${10+i} ${['Market Road','Garden Avenue','Hill Street','River Lane'][i%4]}`,
      status:'ACTIVE',registrationDate:iso(registered).slice(0,10),createdAt:iso(registered),updatedAt:null,demoSeed:true };
  });
  const products = [];
  const categoryIds = new Map(CATEGORIES.map((c,i)=>[c[0],i+1]));
  for (let i = 0; i < 240; i++) {
    const [productName,unit,categoryName,low,high]=PRODUCT_CATALOGUE[i%PRODUCT_CATALOGUE.length];
    const categoryId=categoryIds.get(categoryName)||1;
    const factor = 0.85 + random() * 0.3, price = round2((low + random() * (high - low)) * factor);
    const shop = DEMO_SHOPS[Math.floor(i / 60) % DEMO_SHOPS.length];
    const brand = sampleBrandForCategory(categoryName);
    products.push({ catalogProductId: 1001 + i, shopId: shop.id, sku: `SD-${shop.code}-${String(i + 1).padStart(4, '0')}`,
      barcode: `250${String(100000000 + i)}`, productName: productDisplayName(productName, unit),
      categoryId, department: categoryName, commodity: productName, brand,
      description: `${productName} for everyday supermarket retail.`, unitOfMeasure: unit, unitPrice: price,
      costPrice: round2(price * (0.68 + random() * 0.14)), stockQuantity: 180 + Math.floor(random() * 220), reorderLevel: 25 + Math.floor(random() * 20),
      trackInventory: true, status: 'ACTIVE', createdAt: timestamp, updatedAt: timestamp, demoSeed: true });
  }
  const memberships = customers.map((customer, i) => {
    const group = Math.floor(i / 30), months = group === 0 ? Math.floor(random() * 6) : group === 1 ? 6 + Math.floor(random() * 6) : group === 2 ? 12 + Math.floor(random() * 12) : group === 3 ? 24 + Math.floor(random() * 12) : 36 + Math.floor(random() * 24);
    const startDate = dateMonthsAgo(now, months);
    let status = 'ACTIVE', endDate = null;
    if (i >= 130 && i < 140) { status = 'EXPIRED'; endDate = iso(dateMonthsAgo(now, 1)).slice(0, 10); }
    if (i >= 140) { status = 'INACTIVE'; endDate = iso(dateMonthsAgo(now, 2)).slice(0, 10); }
    return { membershipId: i + 1, membershipNumber: `DEMO-M-${String(i + 1).padStart(5, '0')}`, customerId: customer.customerId,
      shopId: DEMO_SHOPS[Math.floor(i / 80) % DEMO_SHOPS.length].id, startDate: iso(startDate).slice(0, 10), endDate, completedMonthsAtSeed: months,
      status, createdAt: iso(dateMonthsAgo(now, Math.min(months, 36))), updatedAt: null, demoSeed: true };
  });
  const rulesets = [{ ruleSetId: 1, ruleType: 'MEMBERSHIP', shopId: null, status: 'ACTIVE', effectiveFrom: null, effectiveTo: null, createdAt: timestamp, demoSeed: true }];
  const rules = POLICY.map(t => ({ ruleId: t.sequence, ruleSetId: 1, ruleType: 'MEMBERSHIP', sequence: t.sequence, minMonths: t.min, maxMonths: t.max, discountPercent: t.percent, createdAt: timestamp, demoSeed: true }));
  const exclusions = [];
  const cashierUserId = Number(process.env.SDMS_DEMO_CASHIER_USER_ID || 42);
  const cashierName = 'Authenticated SDMS cashier';
  const membershipByCustomer = new Map(memberships.map(m => [m.customerId, m]));
  const shopProducts = products.filter(p => p.shopId === DEMO_SHOPS[0].id);
  const sales = [], saleDetails = [], discountApplications = [], auditLog = [];
  for (let i = 0; i < 320; i++) {
    // Only Shop 6 has an active Oracle cashier account in the current installation.
    // Keep transaction actors and shop assignment aligned with that real account.
    const transactionShopId = DEMO_SHOPS[0].id;
    const shopProducts = products.filter(p => p.shopId === transactionShopId);
    const eligibleCustomers = memberships.filter(m => m.shopId === transactionShopId && m.status === 'ACTIVE' && completedMonths(m.startDate, now) >= 6).map(m => m.customerId);
    const customerId = i % 11 === 0 ? null : eligibleCustomers[(i * 7) % eligibleCustomers.length];
    const saleStatus = i % 29 === 0 ? 'CANCELLED' : 'COMPLETED';
    const saleDate = new Date(now.getTime() - ((i * 7) % 13) * day - Math.floor(random() * 86400000));
    const membership = customerId ? membershipByCustomer.get(customerId) : null;
    const usableMembership = saleStatus === 'COMPLETED' && membership?.status === 'ACTIVE' && membership.shopId === transactionShopId ? membership : null;
    const months = usableMembership ? completedMonths(usableMembership.startDate, saleDate) : null;
    const tier = months == null ? null : tierFor(months);
    const discountPercent = tier && tier.percent > 0 ? tier.percent : 0;
    const lineCount = 1 + Math.floor(random() * 4), selected = new Set();
    while (selected.size < lineCount) selected.add(Math.floor(random() * shopProducts.length));
    const saleId = i + 1, lines = [];
    for (const idx of selected) {
      const p = shopProducts[idx], quantity = 1 + Math.floor(random() * 4), lineSubtotal = round2(quantity * p.unitPrice);
      const lineDiscount = round2(lineSubtotal * discountPercent / 100);
      const line = { saleDetailId: saleDetails.length + lines.length + 1, saleId, catalogProductId: p.catalogProductId, productNameSnapshot: p.productName,
        quantity, unitPrice: p.unitPrice, lineSubtotal, discountPercent: discountPercent || null, discountAmount: lineDiscount,
        lineTotal: round2(lineSubtotal - lineDiscount), ruleId: discountPercent ? tier.sequence : null, ruleSetId: discountPercent ? 1 : null };
      lines.push(line);
    }
    const subtotal = round2(lines.reduce((s, x) => s + x.lineSubtotal, 0)), discountAmount = round2(lines.reduce((s, x) => s + x.discountAmount, 0));
    const totalAmount = round2(subtotal - discountAmount), customer = customerId ? customers[customerId - 1] : null;
    const paymentMethod = ['Cash', 'Card', 'Mobile Money'][i % 3];
    const sale = { saleId, receiptNumber: `DEMO-001-${String(saleId).padStart(6, '0')}`, clientTransactionId: `demo-tx-${String(saleId).padStart(6, '0')}`,
      shopId: transactionShopId, customerId, membershipId: discountPercent ? membership.membershipId : null, cashierUserId, cashierName,
      saleDate: iso(saleDate), subtotal, discountType: discountPercent ? 'MEMBERSHIP' : null, discountPercent: discountPercent || null,
      discountAmount, totalAmount, currencyCode: 'RWF', paymentMethod, amountReceived: paymentMethod === 'Cash' ? round2(totalAmount + 100) : totalAmount,
      changeAmount: paymentMethod === 'Cash' ? 100 : 0, status: saleStatus, ruleId: discountPercent ? tier.sequence : null,
      ruleSetId: discountPercent ? 1 : null, detailIds: lines.map(x => x.saleDetailId), demoSeed: true, createdAt: iso(saleDate) };
    sales.push(sale); saleDetails.push(...lines);
    if (saleStatus === 'COMPLETED') for (const line of lines) shopProducts.find(p => p.catalogProductId === line.catalogProductId).stockQuantity -= line.quantity;
    if (discountPercent) discountApplications.push({ applicationId: discountApplications.length + 1, saleId, customerId, membershipId: membership.membershipId,
      completedMonths: months, tier: `${tier.min}-${tier.max === 999 ? 'plus' : tier.max} months`, discountPercent, discountAmount, ruleSetId: 1, appliedAt: sale.saleDate, demoSeed: true });
    auditLog.push({ auditId: i + 1, eventAt: sale.saleDate, actorUserId: cashierUserId, actionCode: 'SALE', tableName: 'SDMS_SALES', rowKey: String(saleId), demoSeed: true });
  }
  return { metadata: { mode: 'MOCK', seed: '0x5D15C0DE', generatedAt: timestamp, seedVersion: 2, datasetLabel: 'Fictional operational records' }, countries: COUNTRY_OPTIONS,
    shops, users: [{ userId: 1, roleCode: 'CENTRAL_ADMIN', shopId: null, fullName: 'Authenticated Central Admin' }, { userId: 41, roleCode: 'SHOP_MANAGER', shopId: 6, fullName: 'Authenticated Shop Manager' }, { userId: cashierUserId, roleCode: 'CASHIER', shopId: 6, fullName: cashierName }],
    categories, products, customers, memberships, rulesets, rules, exclusions, sales, saleDetails, discountApplications, auditLog,
    settings: [{ settingKey: 'OPERATIONAL_CURRENCY_CODE', settingValue: 'RWF', valueFormat: 'TEXT', description: 'Demonstration operating currency' }],
    nextIds: { shop: 24, category: 13, product: 1121, customer: 151, membership: 151, ruleSet: 2, rule: 6, sale: 201, saleDetail: saleDetails.length + 1, discountApplication: discountApplications.length + 1, audit: auditLog.length + 1 } };
}

class MockStore {
  constructor(filePath = STORAGE_PATH) { this.filePath = filePath; this.state = null; this.load(); }
  load() {
    try { this.state = JSON.parse(fs.readFileSync(this.filePath, 'utf8')); this.validateState(); }
    catch (e) {
      if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
      this.state = seededState(SEED_ANCHOR); this.save();
    }
  }
  validateState() {
    if (!this.state || this.state.metadata?.mode !== 'MOCK' || !Array.isArray(this.state.sales) || !Array.isArray(this.state.products)) throw new Error('Mock store file is invalid or belongs to another data mode. No fallback was attempted.');
    const shopIds = new Set(this.state.shops.map(x => x.shopId)), customerIds = new Set(this.state.customers.map(x => x.customerId)), productIds = new Set(this.state.products.map(x => x.catalogProductId)), membershipIds = new Set(this.state.memberships.map(x => x.membershipId)), saleIds = new Set(this.state.sales.map(x => x.saleId));
    if (this.state.products.some(x => !shopIds.has(x.shopId)) || this.state.memberships.some(x => !shopIds.has(x.shopId) || !customerIds.has(x.customerId)) || this.state.sales.some(x => !shopIds.has(x.shopId) || x.customerId && !customerIds.has(x.customerId) || x.membershipId && !membershipIds.has(x.membershipId) || !this.state.users.some(u => u.userId === x.cashierUserId))) throw new Error('Mock store contains a broken shop, customer, membership, or cashier relationship. No fallback was attempted.');
    if (this.state.saleDetails.some(x => !saleIds.has(x.saleId) || !productIds.has(x.catalogProductId))) throw new Error('Mock store contains a broken sale-detail relationship.');
  }
  save() {
    this.validateState(); fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8'); fs.renameSync(tmp, this.filePath);
  }
  snapshot() { return this.state; }
  reset(confirmation) { if (confirmation !== 'RESET DEMO DATA') throw new Error('Type RESET DEMO DATA to confirm the demonstration reseed.'); this.state = seededState(SEED_ANCHOR); this.save(); return this.counts(); }
  counts() { const s = this.state; return Object.fromEntries(['shops','users','categories','products','customers','memberships','rulesets','rules','sales','saleDetails','discountApplications','auditLog'].map(k => [k, s[k].length])); }
  audit(actorId, action, table, rowKey) { this.state.auditLog.push({ auditId: this.state.nextIds.audit++, eventAt: new Date().toISOString(), actorUserId: actorId, actionCode: action, tableName: table, rowKey: String(rowKey), demoSeed: false }); }
  list(name, { page = 1, pageSize = 50, search = '', shopId = null, cashierId = null, sort = '' } = {}) {
    const s = this.state, source = ({ shops: s.shops, customers: s.customers, memberships: s.memberships, products: s.products, categories: s.categories, rules: s.rules, sales: s.sales, details: s.saleDetails, applications: s.discountApplications })[name] || [];
    const q = String(search || '').trim().toLowerCase();
    let rows = source.filter(x => (shopId == null || x.shopId == Number(shopId)) && (cashierId == null || x.cashierUserId == Number(cashierId)) && (!q || JSON.stringify(x).toLowerCase().includes(q)));
    if (sort) { const [key, dir] = sort.split(':'); rows = rows.slice().sort((a,b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (dir === 'desc' ? -1 : 1)); }
    const total = rows.length, p = Math.max(1, Number(page) || 1), size = Math.min(500, Math.max(1, Number(pageSize) || 50));
    return { rows: rows.slice((p - 1) * size, p * size), total, page: p, pageSize: size, source: 'Persistent SDMS demonstration provider', isDemo: true };
  }
  createCustomer(input, actor) {
    const fullName = String(input.fullName || input.name || '').trim(); if (!fullName) throw new Error('Customer name is required.');
    const [firstName,lastName=''] = fullName.split(/\s+/,2), country=String(input.country||'Rwanda').trim(), countryInfo=COUNTRIES.find(x=>x[0]===country);
    if(!countryInfo)throw new Error('Select a supported country.');
    const id = this.state.nextIds.customer++, slug=value=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'');
    const customer = { customerId:id, customerCode:`DEMO-C-${String(id).padStart(4,'0')}`, firstName,lastName,fullName, country, city:String(input.city||'').trim(), phone:normalizeInternationalPhone(input.phone,countryInfo), email:String(input.email||`${slug(firstName)}.${slug(lastName)}.${String(id).padStart(3,'0')}@gmail.com`).trim().toLowerCase(), address:String(input.address||'').trim(), status:input.status==='INACTIVE'?'INACTIVE':'ACTIVE', registrationDate:new Date().toISOString().slice(0,10), createdAt:new Date().toISOString(), updatedAt:null, demoSeed:false };
    if(!customer.phone)throw new Error(`Enter a possible international phone number for ${country} (${countryInfo[1]}).`);
    if(!/^[-a-z0-9.]+@(gmail|yahoo)\.com$/i.test(customer.email))throw new Error('Use a matching Gmail or Yahoo sample email address.');
    if(!customer.email.toLowerCase().startsWith(`${slug(firstName)}.${slug(lastName)}`))throw new Error('Email must match the customer first and last name.');
    if (this.state.customers.some(c => c.email.toLowerCase() === customer.email.toLowerCase() || c.phone === customer.phone)) throw new Error('A customer with this email or phone already exists.');
    this.state.customers.push(customer); this.audit(actor,'INSERT','SDMS_CUSTOMERS',id); this.save(); return customer;
  }
  updateCustomer(id, input, actor) {
    const x = this.state.customers.find(c => c.customerId === Number(id)); if (!x) return null;
    const fullName=String(input.fullName||input.name||'').trim();if(!fullName)throw new Error('Customer name is required.');
    const [firstName,lastName='']=fullName.split(/\s+/,2),country=String(input.country||x.country||'Rwanda'),countryInfo=COUNTRIES.find(v=>v[0]===country),slug=value=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,''),phone=countryInfo?normalizeInternationalPhone(input.phone,countryInfo):null,email=String(input.email||'').trim().toLowerCase();
    if(!countryInfo||!phone)throw new Error('Select a supported country and enter a possible international phone number.');
    if(email&&!/^[-a-z0-9.]+@(gmail|yahoo)\.com$/i.test(email)||email&&!email.startsWith(`${slug(firstName)}.${slug(lastName)}`))throw new Error('Email must match the customer name and use Gmail or Yahoo.');
    if(this.state.customers.some(c=>c.customerId!==x.customerId&&(c.email.toLowerCase()===email||c.phone===phone)))throw new Error('A customer with this email or phone already exists.');
    Object.assign(x,{firstName,lastName,fullName,country,city:String(input.city||'').trim(),phone,email,address:String(input.address||'').trim(),status:input.status==='INACTIVE'?'INACTIVE':'ACTIVE',updatedAt:new Date().toISOString()});
    this.audit(actor,'UPDATE','SDMS_CUSTOMERS',id); this.save(); return x;
  }
  deactivate(name, id, actor) {
    const s=this.state; let row;
    if(name==='customers') row=s.customers.find(x=>x.customerId===Number(id));
    if(name==='products') row=s.products.find(x=>x.catalogProductId===Number(id));
    if(name==='shops') row=s.shops.find(x=>x.shopId===Number(id));
    if(name==='memberships') row=s.memberships.find(x=>x.membershipId===Number(id));
    if(name==='categories') row=s.categories.find(x=>x.categoryId===Number(id));
    if(name==='rules') row=s.rulesets.find(x=>x.ruleSetId===Number(id));
    if(!row)return null;
    row.status='INACTIVE'; row.updatedAt=new Date().toISOString(); this.audit(actor,'UPDATE',name.toUpperCase(),id); this.save(); return row;
  }
  createProduct(input, actor) {
    const shopId=Number(input.shopId), shop=this.state.shops.find(x=>x.shopId===shopId&&x.status==='ACTIVE'), name=String(input.productName||input.name||'').trim(), price=Number(input.unitPrice??input.price), stock=Number(input.stockQuantity??input.stock), categoryId=Number(input.categoryId),sku=String(input.sku||'').trim(),barcode=String(input.barcode||'').trim(),department=String(input.department||'').trim(),commodity=String(input.commodity||input.category||'').trim(),brand=String(input.brand||'').trim(),description=String(input.description||'').trim(),unitOfMeasure=String(input.unitOfMeasure||'').trim();
    if(!shop||!name||!sku||!barcode||!department||!commodity||!brand||!description||!unitOfMeasure||!Number.isFinite(price)||price<=0||!Number.isFinite(stock)||stock<0||!this.state.categories.some(c=>c.categoryId===categoryId&&c.status==='ACTIVE'))throw new Error('Select an active shop and category and enter complete product details, a positive RWF price, and non-negative stock.');
    if(this.state.products.some(p=>p.sku===sku||p.barcode===barcode))throw new Error('SKU and barcode values must be unique.');
    const costPrice=Number(input.costPrice??price*0.75),reorderLevel=Number(input.reorderLevel??10);if(!Number.isFinite(costPrice)||costPrice<0||costPrice>=price||!Number.isFinite(reorderLevel)||reorderLevel<0)throw new Error('Enter a non-negative cost below the selling price and a non-negative reorder level.');
    const id=this.state.nextIds.product++, now=new Date().toISOString(), p={catalogProductId:id,shopId,sku,barcode,productName:name,categoryId,department,commodity,brand,description,unitOfMeasure,unitPrice:round2(price),costPrice:round2(costPrice),stockQuantity:stock,reorderLevel,trackInventory:true,status:input.status==='INACTIVE'?'INACTIVE':'ACTIVE',createdAt:now,updatedAt:now,demoSeed:false};
    this.state.products.push(p);this.audit(actor,'INSERT','SDMS_PRODUCT_CATALOG',id);this.save();return p;
  }
  updateProduct(id,input,actor){const p=this.state.products.find(x=>x.catalogProductId===Number(id));if(!p)return null;const name=String(input.productName||input.name||'').trim(),price=Number(input.unitPrice??input.price),stock=Number(input.stockQuantity??input.stock),categoryId=Number(input.categoryId??p.categoryId),sku=String(input.sku||p.sku),barcode=String(input.barcode??p.barcode??''),costPrice=Number(input.costPrice??p.costPrice),reorderLevel=Number(input.reorderLevel??p.reorderLevel);if(!name||!Number.isFinite(price)||price<=0||!Number.isFinite(stock)||stock<0||!this.state.categories.some(c=>c.categoryId===categoryId)||!Number.isFinite(costPrice)||costPrice<0||costPrice>=price||!Number.isFinite(reorderLevel)||reorderLevel<0)throw new Error('Enter valid product, category, cost, selling price, stock, and reorder details.');if(this.state.products.some(x=>x.catalogProductId!==p.catalogProductId&&(x.sku===sku||barcode&&x.barcode===barcode)))throw new Error('SKU and barcode values must be unique.');Object.assign(p,{productName:name,sku,barcode,categoryId,department:input.department||p.department,commodity:input.commodity||input.category||p.commodity,brand:input.brand||p.brand,description:input.description||p.description,unitOfMeasure:input.unitOfMeasure||p.unitOfMeasure,costPrice:round2(costPrice),reorderLevel,unitPrice:round2(price),stockQuantity:stock,status:input.status==='INACTIVE'?'INACTIVE':'ACTIVE',updatedAt:new Date().toISOString()});this.audit(actor,'UPDATE','SDMS_PRODUCT_CATALOG',id);this.save();return p;}
  createMembership(input,actor){const customerId=Number(input.customerId),shopId=Number(input.shopId),customer=this.state.customers.find(x=>x.customerId===customerId&&x.status==='ACTIVE'),shop=this.state.shops.find(x=>x.shopId===shopId&&x.status==='ACTIVE'),start=String(input.startDate||''),status=String(input.status||'ACTIVE').toUpperCase();if(!customer||!shop||!/^\d{4}-\d{2}-\d{2}$/.test(start)||!['ACTIVE','INACTIVE','EXPIRED'].includes(status))throw new Error('Choose an active customer and shop, a valid start date, and a supported status.');const id=this.state.nextIds.membership++,m={membershipId:id,membershipNumber:`DEMO-M-${String(id).padStart(5,'0')}`,customerId,shopId,startDate:start,endDate:input.endDate||null,status,createdAt:new Date().toISOString(),updatedAt:null,demoSeed:false};if(m.endDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(m.endDate)||m.endDate<start))throw new Error('Membership end date cannot precede its start date.');if(status==='ACTIVE'&&this.state.memberships.some(x=>x.customerId===customerId&&x.shopId===shopId&&x.status==='ACTIVE'&&(!x.endDate||x.endDate>=start)&&(!m.endDate||x.startDate<=m.endDate)))throw new Error('Membership dates overlap an existing active membership.');this.state.memberships.push(m);this.audit(actor,'INSERT','SDMS_MEMBERSHIPS',id);this.save();return m;}
  updateMembership(id,input,actor){const m=this.state.memberships.find(x=>x.membershipId===Number(id));if(!m)return null;const customerId=Number(input.customerId??m.customerId),shopId=Number(input.shopId??m.shopId),start=String(input.startDate||m.startDate),end=input.endDate||null,status=String(input.status||m.status).toUpperCase();if(!this.state.customers.some(x=>x.customerId===customerId)||!this.state.shops.some(x=>x.shopId===shopId)||!/^\d{4}-\d{2}-\d{2}$/.test(start)||end&&(!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<start)||!['ACTIVE','INACTIVE','EXPIRED'].includes(status))throw new Error('Membership fields or references are invalid.');if(status==='ACTIVE'&&this.state.memberships.some(x=>x.membershipId!==m.membershipId&&x.customerId===customerId&&x.shopId===shopId&&x.status==='ACTIVE'&&(!x.endDate||x.endDate>=start)&&(!end||x.startDate<=end)))throw new Error('Membership dates overlap another active membership.');Object.assign(m,{customerId,shopId,startDate:start,endDate:end,status,updatedAt:new Date().toISOString()});this.audit(actor,'UPDATE','SDMS_MEMBERSHIPS',id);this.save();return m;}
  createSale(input,actor){const shopId=Number(actor.SHOP_ID),shop=this.state.shops.find(x=>x.shopId===shopId&&x.status==='ACTIVE');if(!shop)throw new Error('Your assigned shop is not active in demonstration data.');const cashier=this.state.users.find(x=>x.userId===Number(actor.USER_ID)&&x.shopId===shopId&&x.roleCode===actor.ROLE_CODE);if(!cashier)throw new Error('Authenticated user is not present in the shop reference set.');const items=Array.isArray(input.items)?input.items:[];if(!items.length)throw new Error('Add at least one product.');const grouped=new Map();for(const i of items){const id=Number(i.productId),qty=Number(i.quantity);if(!Number.isInteger(id)||!Number.isFinite(qty)||qty<=0)throw new Error('Sale items need a valid product and positive quantity.');grouped.set(id,(grouped.get(id)||0)+qty);}const lines=[];for(const [id,qty] of grouped){const p=this.state.products.find(x=>x.catalogProductId===id&&x.shopId===shopId&&x.status==='ACTIVE');if(!p)throw new Error('A selected product is unavailable at your assigned shop.');if(qty>p.stockQuantity)throw new Error(`Insufficient stock for ${p.productName}.`);lines.push({product:p,quantity:qty});}const customerId=input.customerId==null?null:Number(input.customerId),customer=customerId?this.state.customers.find(x=>x.customerId===customerId&&x.status==='ACTIVE'):null;if(customerId&&!customer)throw new Error('Selected customer is unavailable.');const membership=customer?this.state.memberships.find(m=>m.customerId===customerId&&m.shopId===shopId&&m.status==='ACTIVE'&&m.startDate<=new Date().toISOString().slice(0,10)&&(!m.endDate||m.endDate>=new Date().toISOString().slice(0,10))):null;const months=membership?completedMonths(membership.startDate):null,tier=months==null?null:tierFor(months),percent=tier?.percent||0;let subtotal=0,discount=0;const detailRows=[];for(const {product:p,quantity} of lines){const lineSubtotal=round2(p.unitPrice*quantity),lineDiscount=round2(lineSubtotal*percent/100);subtotal+=lineSubtotal;discount+=lineDiscount;detailRows.push({saleDetailId:this.state.nextIds.saleDetail++,catalogProductId:p.catalogProductId,productNameSnapshot:p.productName,quantity,unitPrice:p.unitPrice,lineSubtotal,discountPercent:percent||null,discountAmount:lineDiscount,lineTotal:round2(lineSubtotal-lineDiscount),ruleId:percent?tier.sequence:null,ruleSetId:percent?1:null});}subtotal=round2(subtotal);discount=round2(discount);const total=round2(subtotal-discount),method=input.paymentMethod;if(!['Cash','Card','Mobile Money'].includes(method))throw new Error('Select Cash, Card, or Mobile Money.');const received=Number(input.amountReceived);if(!Number.isFinite(received)||received<total||method!=='Cash'&&Math.abs(received-total)>0.009)throw new Error(method==='Cash'?'Cash received is less than the total due.':'Electronic payment must match the total.');const id=this.state.nextIds.sale++,date=new Date().toISOString(),sale={saleId:id,receiptNumber:`DEMO-${shop.shopCode}-${String(id).padStart(6,'0')}`,clientTransactionId:String(input.clientTransactionId||crypto.randomUUID()),shopId,customerId:customerId||null,membershipId:percent?membership.membershipId:null,cashierUserId:Number(actor.USER_ID),cashierName:actor.FULL_NAME, saleDate:date,subtotal,discountType:percent?'MEMBERSHIP':null,discountPercent:percent||null,discountAmount:discount,totalAmount:total,currencyCode:'RWF',paymentMethod:method,amountReceived:received,changeAmount:method==='Cash'?round2(received-total):0,status:'COMPLETED',ruleId:percent?tier.sequence:null,ruleSetId:percent?1:null,detailIds:detailRows.map(x=>x.saleDetailId),demoSeed:false,createdAt:date};for(const {product,quantity} of lines)product.stockQuantity-=quantity;this.state.sales.unshift(sale);for(let i=0;i<detailRows.length;i++)detailRows[i].saleId=id;this.state.saleDetails.push(...detailRows);if(percent)this.state.discountApplications.push({applicationId:this.state.nextIds.discountApplication++,saleId:id,customerId,membershipId:membership.membershipId,completedMonths:months,tier:`${tier.min}-${tier.max===999?'plus':tier.max} months`,discountPercent:percent,discountAmount:discount,ruleSetId:1,appliedAt:date,demoSeed:false});this.audit(Number(actor.USER_ID),'SALE','SDMS_SALES',id);this.save();return sale;}
}

module.exports = { MockStore, POLICY, DEMO_SHOPS, COUNTRIES, COUNTRY_OPTIONS, seededState, completedMonths, tierFor, round2, STORAGE_PATH, SEED_ANCHOR };
