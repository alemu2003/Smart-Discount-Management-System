const fs = require('node:fs');
const path = require('node:path');
const file = path.resolve(process.env.SDMS_MOCK_DATA_FILE || path.join(__dirname, '..', '..', 'data', 'sdms-demo-data.json'));
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const categories = new Set(data.categories.map(category => category.categoryId));
const products = data.products;
const ids = new Set(), skus = new Set(), barcodes = new Set();
for (const product of products) {
  for (const [field, value] of Object.entries({productId:product.catalogProductId,sku:product.sku,barcode:product.barcode,productName:product.productName,description:product.description,categoryId:product.categoryId,department:product.department,commodity:product.commodity,brand:product.brand,unitOfMeasure:product.unitOfMeasure,costPrice:product.costPrice,unitPrice:product.unitPrice,stockQuantity:product.stockQuantity,reorderLevel:product.reorderLevel,status:product.status,createdAt:product.createdAt})) {
    if (value == null || value === '') throw new Error(`Product ${product.catalogProductId} is missing ${field}`);
  }
  if (ids.has(product.catalogProductId) || skus.has(product.sku) || barcodes.has(product.barcode) || !categories.has(product.categoryId)) throw new Error(`Product ${product.catalogProductId} has a duplicate identifier or invalid category`);
  if (!(product.costPrice >= 0 && product.costPrice < product.unitPrice && product.unitPrice > 0 && product.stockQuantity >= 0 && product.reorderLevel >= 0)) throw new Error(`Product ${product.catalogProductId} has invalid RWF prices or stock values`);
  ids.add(product.catalogProductId); skus.add(product.sku); barcodes.add(product.barcode);
}
const backup = `${file}.backup-product-fields-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
let updated = 0;
for (const product of products) if (!product.updatedAt) { product.updatedAt = product.createdAt; updated++; }
fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
console.log(JSON.stringify({backup, products:products.length, updatedDatesFilled:updated}, null, 2));
