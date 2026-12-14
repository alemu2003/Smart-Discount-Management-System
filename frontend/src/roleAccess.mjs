export const rolePages = Object.freeze({
  CENTRAL_ADMIN: Object.freeze(['Dashboard', 'Analytics', 'Reports', 'Shops', 'Users', 'Customers', 'Categories', 'Products', 'Memberships', 'Discount Rules', 'Sales', 'Settings']),
  SHOP_MANAGER: Object.freeze(['Dashboard', 'Analytics', 'Reports', 'Customers', 'Categories', 'Products', 'Memberships', 'Discount Rules', 'Sales', 'Settings']),
  CASHIER: Object.freeze(['Dashboard', 'Customers', 'Sales', 'Reports', 'Settings'])
})

export const roleLabels = Object.freeze({
  CENTRAL_ADMIN: 'Central ADMIN',
  SHOP_MANAGER: 'Shop Manager',
  CASHIER: 'Cashier'
})

export const pagesForRole = roleCode => rolePages[roleCode] || []
export const canAccessPage = (roleCode, page) => pagesForRole(roleCode).includes(page)
export const dashboardKindForRole = roleCode => ({
  CENTRAL_ADMIN: 'central',
  SHOP_MANAGER: 'shop',
  CASHIER: 'cashier'
}[roleCode] || null)
