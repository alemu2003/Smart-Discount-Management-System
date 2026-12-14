const ROLE_CODES = Object.freeze(['CENTRAL_ADMIN', 'SHOP_MANAGER', 'CASHIER']);
const SHOP_ROLE_CODES = Object.freeze(['SHOP_MANAGER', 'CASHIER']);
// Cashiers may read membership status and approved tiers only to calculate a
// sale at their authenticated shop; mutation handlers remain manager/admin-only.
const CASHIER_RESOURCES = Object.freeze(['customers', 'memberships', 'discount-rules', 'catalog-products', 'sales']);

function canAccessShopDashboard(roleCode) {
  return SHOP_ROLE_CODES.includes(roleCode);
}

function canAccessShopResource(roleCode, resource) {
  if (roleCode === 'SHOP_MANAGER') return true;
  return roleCode === 'CASHIER' && CASHIER_RESOURCES.includes(resource);
}

module.exports = { ROLE_CODES, SHOP_ROLE_CODES, CASHIER_RESOURCES, canAccessShopDashboard, canAccessShopResource };
