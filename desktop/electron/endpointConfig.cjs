function normalizeApiBase(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 300) throw new Error('Enter the approved SDMS HTTPS API address.');
  let url;
  try { url = new URL(raw); } catch { throw new Error('Enter a valid HTTPS address.'); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.search || url.hash) {
    throw new Error('The API address must use HTTPS and must not contain credentials, a query, or a fragment.');
  }
  const pathname = url.pathname.replace(/\/+$/, '');
  if (pathname && pathname !== '/api') throw new Error('The API address must be the service root or end in /api.');
  url.pathname = '/api';
  return url.toString().replace(/\/$/, '');
}

module.exports = { normalizeApiBase };
