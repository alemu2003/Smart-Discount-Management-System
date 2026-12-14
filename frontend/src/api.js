
const runtimeApiBase = typeof window !== 'undefined' ? window.sdmsDesktop?.apiBase : null;
const isDesktopApp = typeof window !== 'undefined' && window.sdmsDesktop?.isDesktop;
const API_BASE = (
  runtimeApiBase || (!isDesktopApp && import.meta.env.VITE_API_BASE) || (!isDesktopApp ? 'http://127.0.0.1:4000/api' : '')
).replace(/\/+$/, '');

let authToken = null;

export const backendConfig = {
  API_BASE,
  mode: 'oracle'
};

export function setAuthToken(token) {
  authToken = token || null;
}

export function clearAuthToken() {
  authToken = null;
}

function getErrorMessage(payload, response) {
  const status = [response.status, response.statusText]
    .filter(Boolean)
    .join(' ');
  const httpPrefix = `HTTP ${status || response.status}:`;

  if (payload && typeof payload === 'object') {
    if (typeof payload.message === 'string' && payload.message.trim()) {
      return `${httpPrefix} ${payload.message}`;
    }

    if (typeof payload.error === 'string' && payload.error.trim()) {
      return `${httpPrefix} ${payload.error}`;
    }
  }

  if (typeof payload === 'string' && payload.trim()) {
    return `${httpPrefix} ${payload.trim()}`;
  }

  return `${httpPrefix} The server could not complete the request.`;
}

export async function apiRequest(path, options = {}) {
  if (!API_BASE) throw new Error('No SDMS API address is configured. Restart SDMS and enter the approved HTTPS endpoint.');
  const headers = new Headers(options.headers || {});
  if (options.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const requestUrl = `${API_BASE}${normalizedPath}`;
  const method = (options.method || 'GET').toUpperCase();
  let response;

  try {
    response = await fetch(requestUrl, {
      ...options,
      headers
    });
  } catch (error) {
    const details = error instanceof Error && error.message
      ? ` (${error.message})`
      : '';

    throw new Error(
      `Network/CORS failure: no HTTP response for ${method} ${requestUrl}. ` +
      `Check that Express is running and its CORS response allows this frontend origin.${details}`
    );
  }

  const responseText = await response.text().catch(() => '');
  let result = null;

  if (responseText) {
    try {
      result = JSON.parse(responseText);
    } catch {
      result = responseText;
    }
  }

  if (!response.ok) {
    throw new Error(getErrorMessage(result, response));
  }

  return result ?? {};
}

export async function loginUser(username, password, roleCode) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, roleCode })
  });
}

export const getDataMode = () => apiRequest('/mode');
export const getApiHealth = () => apiRequest('/health');
export const getDemoSettings = () => apiRequest('/settings');
export const updateDemoSetting = (settingKey, settingValue) => apiRequest('/settings', { method: 'PUT', body: JSON.stringify({ settingKey, settingValue }) });
export const resetDemoData = confirmation => apiRequest('/admin/demo/reset', { method: 'POST', body: JSON.stringify({ confirmation }) });

export async function getManagedUsers() { return apiRequest('/users'); }
export async function createManagedUser(user) {
  return apiRequest('/users', { method: 'POST', body: JSON.stringify(user) });
}
export async function updateManagedUser(userId, user) {
  return apiRequest(`/users/${encodeURIComponent(userId)}`, { method: 'PUT', body: JSON.stringify(user) });
}
export async function deleteManagedUser(userId) {
  return apiRequest(`/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

export const getAdminDashboard = () => apiRequest('/admin/dashboard');
export const getShopDashboard = () => apiRequest('/dashboard');
export const getAnalytics = params => apiRequest(`/analytics?${new URLSearchParams(params)}`);
export const getShopResource = (resource, params = { page: 1, pageSize: 100 }) => apiRequest(`/shop/resources/${encodeURIComponent(resource)}?${new URLSearchParams(params)}`);
export const createShopResource = (resource, value) => apiRequest(`/shop/resources/${encodeURIComponent(resource)}`, { method: 'POST', body: JSON.stringify(value) });
export const updateShopResource = (resource, id, value) => apiRequest(`/shop/resources/${encodeURIComponent(resource)}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(value) });
export const deleteShopResource = (resource, id) => apiRequest(`/shop/resources/${encodeURIComponent(resource)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const createShopSale = sale => apiRequest('/shop/sales', { method: 'POST', body: JSON.stringify(sale) });
export const quoteShopSale = quote => apiRequest('/shop/sales/quote', { method: 'POST', body: JSON.stringify(quote) });
export const getAdminShops = (params = { page: 1, pageSize: 500 }) => apiRequest(`/admin/shops?${new URLSearchParams(params)}`);
export const getAdminShop = id => apiRequest(`/admin/shops/${encodeURIComponent(id)}`);
export const createAdminShop = shop => apiRequest('/admin/shops', { method: 'POST', body: JSON.stringify(shop) });
export const updateAdminShop = (id, shop) => apiRequest(`/admin/shops/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(shop) });
export const setAdminShopStatus = (id, status) => apiRequest(`/admin/shops/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
export const permanentlyDeleteAdminShop = id => apiRequest(`/admin/shops/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const deleteAdminShop = id => setAdminShopStatus(id, 'INACTIVE');
export const createAdminResource = (name, value) => apiRequest(`/admin/${encodeURIComponent(name)}`, { method: 'POST', body: JSON.stringify(value) });
export const updateAdminResource = (name, id, value) => apiRequest(`/admin/${encodeURIComponent(name)}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(value) });
export const deleteAdminResource = (name, id) => apiRequest(`/admin/${encodeURIComponent(name)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const getAdminProducts = params => apiRequest(`/admin/products?${new URLSearchParams(params)}`);
export const getAdminCategories = () => apiRequest('/admin/categories');
export const getAdminHouseholds = params => apiRequest(`/admin/households?${new URLSearchParams(params)}`);
export async function getAdminResource(name, params = { page: 1, pageSize: 50 }) {
  try { return await apiRequest(`/admin/${encodeURIComponent(name)}?${new URLSearchParams(params)}`); }
  catch (error) { if (error.message.includes('is not installed.')) return { rows: [], unavailable: true, message: error.message }; throw error; }
}
export const askAdminChatbot = (question, context = []) => apiRequest('/chatbot/message', { method: 'POST', body: JSON.stringify({ question, context: context.slice(-8) }) });
export const getAdminReport = params => apiRequest(`/reports?${new URLSearchParams(params)}`);
export const getNotifications = (params = { page: 1, pageSize: 50 }) => apiRequest(`/notifications?${new URLSearchParams(params)}`);
export const markNotificationRead = id => apiRequest(`/notifications/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({}) });
export const changeAccountPassword = (currentPassword, newPassword) => apiRequest('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
export const updateAccountProfile = (fullName, email) => apiRequest('/auth/profile', { method: 'PUT', body: JSON.stringify({ fullName, email }) });
