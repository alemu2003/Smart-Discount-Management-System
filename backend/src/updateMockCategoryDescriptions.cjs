const fs = require('node:fs');
const path = require('node:path');
const { MockStore } = require('./mockStore.cjs');

const descriptions = new Map([
  ['Staple foods','Grains, flour, rice, beans and other everyday grocery essentials.'],['Beverages','Water, juices, soft drinks, tea, coffee and other refreshments.'],['Household goods','Everyday home essentials and practical household supplies.'],['Personal care','Skincare, haircare and personal grooming products.'],
  ['Cleaning supplies','Detergents, disinfectants and household cleaning supplies.'],['Dairy','Milk, cheese, yoghurt, butter and other dairy essentials.'],['Bakery','Bread, pastries, cakes and freshly baked products.'],['Canned foods','Tinned vegetables, preserved foods, sauces and pantry staples.'],
  ['Snacks','Sweet and savoury snacks, biscuits and convenient treats.'],['Cooking ingredients','Cooking oils, seasonings, sauces and meal preparation ingredients.'],['Baby care','Baby food, nappies, wipes and infant care essentials.'],['Stationery','Exercise books, writing materials and everyday office supplies.'],
  ['Fruits and vegetables','Fresh fruits, vegetables and everyday produce.'],['Meat and poultry','Fresh and packaged meat, poultry and related products.'],['Fish and seafood','Fresh and frozen fish, shellfish and seafood products.'],['Frozen foods','Frozen vegetables, meats, snacks and ready-to-cook foods.'],
  ['Toiletries','Oral care, bath products, tissue and personal hygiene essentials.'],['Pet supplies','Packaged pet food, treats and basic animal care supplies.'],['Breakfast foods','Breakfast cereals, spreads and other morning meal essentials.'],['Health essentials','Basic non-prescription wellness and first aid essentials.']
]);

const file=path.resolve(process.env.SDMS_MOCK_DATA_FILE||path.join(__dirname,'..','..','data','sdms-demo-data.json'));
if(!fs.existsSync(file))throw new Error(`Operational dataset not found: ${file}`);
const backup=`${file}.backup-category-descriptions-${new Date().toISOString().replace(/[:.]/g,'-')}.json`;
fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL);
const store=new MockStore(file),state=store.snapshot();
let updated=0;
for(const category of state.categories){const description=descriptions.get(category.name);if(description&&category.description!==description){category.description=description;category.updatedAt=new Date().toISOString();updated++;}}
if(updated)store.save();
console.log(JSON.stringify({backup,updated,categories:state.categories.length},null,2));
