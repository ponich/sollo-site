// The closed admin part of the site at /admin/: login, the program's pages and its JSON API.
// Enabled only when ADMIN_PASSWORD is set in .env. Data stays on the server in data/admin/.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const site = require('../site');
const store = require('./store');
const logic = require('./logic');
const np = require('./novaposhta');
const { renderDocuments, DOC_TYPES } = require('./documents');

const UI_DIR = path.join(__dirname, 'ui');
const COOKIE = 'svitlo_admin';
const SESSION_HOURS = 12;
const MAX_BODY = 1024 * 1024;
const LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const UI_FILES = { 'app.js': 'text/javascript; charset=utf-8', 'admin.css': 'text/css; charset=utf-8' };

const sessions = new Map();
const loginAttempts = new Map();

const password = () => process.env.ADMIN_PASSWORD || '';
const secureCookies = () => process.env.TRUST_PROXY === '1' || /^https:/.test(process.env.SITE_URL || '');

function headers(extra = {}) {
  return {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...extra,
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, headers({ 'Content-Type': 'application/json; charset=utf-8' }));
  res.end(JSON.stringify(payload));
}

function sendHtml(res, status, html) {
  res.writeHead(status, headers({ 'Content-Type': 'text/html; charset=utf-8' }));
  res.end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new logic.UserError('Забагато даних'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new logic.UserError('Неправильні дані');
  }
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length === 2));
}

function currentSession(req) {
  const token = cookies(req)[COOKIE];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session || session.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...session };
}

function samePassword(input) {
  const a = crypto.createHash('sha256').update(String(input)).digest();
  const b = crypto.createHash('sha256').update(password()).digest();
  return crypto.timingSafeEqual(a, b);
}

function tooManyAttempts(ip) {
  const now = Date.now();
  const recent = (loginAttempts.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  loginAttempts.set(ip, recent);
  return recent.length >= LOGIN_ATTEMPTS;
}

const LOGIN_STYLE = `body{margin:0;min-height:100vh;display:grid;place-items:center;background:#15130f;color:#f3eee4;font:16px/1.4 system-ui,sans-serif}
form{width:min(340px,90vw);padding:28px;border-radius:18px;background:#201d18;display:grid;gap:14px}
h1{margin:0;font-size:20px}input,button{font:inherit;padding:12px 14px;border-radius:10px;border:1px solid #3a352d}
input{background:#15130f;color:#f3eee4}button{background:#f2a93b;border:0;font-weight:700;cursor:pointer}.err{color:#ff6b52;margin:0}`;

function loginPage(error = '') {
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Вхід · Світло ON</title><style>${LOGIN_STYLE}</style></head>
<body><form method="post" action="/admin/login"><h1>Світло ON · документи</h1>${error ? `<p class="err">${error}</p>` : ''}<input type="password" name="password" placeholder="Пароль" autocomplete="current-password" autofocus required><button type="submit">Увійти</button></form></body></html>`;
}

const notConfiguredPage = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Світло ON</title><style>${LOGIN_STYLE}</style></head>
<body><form><h1>Програму вимкнено</h1><p>Щоб увімкнути, задайте ADMIN_PASSWORD у файлі .env на сервері і перезапустіть сайт.</p></form></body></html>`;

async function handleLogin(req, res, ip) {
  if (tooManyAttempts(ip)) {
    sendHtml(res, 429, loginPage('Забагато спроб. Спробуйте за 15 хвилин.'));
    return;
  }
  const body = new URLSearchParams(await readBody(req));
  if (!samePassword(body.get('password') || '')) {
    loginAttempts.get(ip).push(Date.now());
    sendHtml(res, 401, loginPage('Неправильний пароль'));
    return;
  }
  loginAttempts.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { expires: Date.now() + SESSION_HOURS * 3600 * 1000 });
  res.writeHead(303, headers({
    Location: '/admin/',
    'Set-Cookie': `${COOKIE}=${token}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${secureCookies() ? '; Secure' : ''}`,
  }));
  res.end();
}

function handleLogout(req, res) {
  const session = currentSession(req);
  if (session) sessions.delete(session.token);
  res.writeHead(303, headers({ Location: '/admin/', 'Set-Cookie': `${COOKIE}=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0` }));
  res.end();
}

// What the browser gets: everything except the Nova Poshta key itself
function publicState(db) {
  const { apiKey, ...npRest } = db.settings.novaposhta;
  return {
    settings: { ...db.settings, novaposhta: { ...npRest, apiKeySet: Boolean(apiKey) } },
    products: db.products,
    clients: db.clients,
    orders: db.orders,
    movements: db.movements.slice(-500),
    kits: logic.catalogKits(db),
    calc: { minHomeInverterKw: site.minHomeInverterKw || 0 },
    siteCompany: { ...site.company, phone: site.phoneLabel },
    labels: { payment: logic.PAYMENT_METHODS, clientTypes: logic.CLIENT_TYPES, statuses: logic.STATUSES },
  };
}

function cleanSettings(db, input) {
  const s = db.settings;
  const t = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  if (input.company) {
    const c = input.company;
    s.company = {
      ...s.company,
      name: t(c.name, 200), edrpou: t(c.edrpou, 12).replace(/\s/g, ''), address: t(c.address), taxation: t(c.taxation, 120),
      vatPayer: Boolean(c.vatPayer), ipn: t(c.ipn, 14).replace(/\s/g, ''), iban: t(c.iban, 40).replace(/\s/g, '').toUpperCase(),
      bank: t(c.bank, 120), phone: t(c.phone, 40), email: t(c.email, 120), directorPosition: t(c.directorPosition, 60) || 'Директор',
      director: t(c.director, 120), basis: t(c.basis, 120) || 'Статуту',
    };
  }
  if (input.documents) {
    const d = input.documents;
    const url = t(d.googleReviewUrl, 500);
    if (url && !/^https:\/\//.test(url)) throw new logic.UserError('Посилання на відгуки має починатися з https://');
    const n = (v, min, max, fallback) => {
      const x = Math.round(Number(v));
      return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
    };
    s.documents = {
      ...s.documents,
      city: t(d.city, 60) || 'Київ',
      googleReviewUrl: url,
      invoiceValidDays: n(d.invoiceValidDays, 1, 60, 3),
      defaultWarrantyMonths: n(d.defaultWarrantyMonths, 0, 240, 12),
      serviceAfterMonths: n(d.serviceAfterMonths, 1, 60, 12),
      deliveryTerm: t(d.deliveryTerm, 200),
    };
  }
  if (input.novaposhta) {
    const p = input.novaposhta;
    s.novaposhta = {
      ...s.novaposhta,
      // An empty key field keeps the saved key; «clearApiKey» removes it
      apiKey: p.clearApiKey ? '' : (t(p.apiKey, 64) || s.novaposhta.apiKey),
      senderRef: t(p.senderRef, 64), contactSenderRef: t(p.contactSenderRef, 64), senderPhone: t(p.senderPhone, 20),
      citySenderRef: t(p.citySenderRef, 64), citySenderName: t(p.citySenderName, 120),
      senderAddressRef: t(p.senderAddressRef, 64), senderAddressName: t(p.senderAddressName, 200),
    };
  }
}

function dateParam(url, key) {
  const v = url.searchParams.get(key);
  return logic.isDate(v) ? v : null;
}

async function api(req, res, url) {
  const method = req.method;
  const parts = url.pathname.replace(/^\/admin\/api\/?/, '').split('/').filter(Boolean);
  const [resource, id, action] = parts;
  const mutate = (fn) => store.update(fn).then(async (result) => sendJson(res, 200, { result, state: publicState(await store.read()) }));

  if (method === 'GET' && resource === 'state') {
    // First visit: the warehouse starts from the site catalog
    const db = await store.read();
    if (!db.products.length) await store.update((d) => logic.syncCatalog(d));
    sendJson(res, 200, publicState(await store.read()));
    return;
  }
  if (method === 'PUT' && resource === 'settings') {
    const body = await readJsonBody(req);
    await mutate((db) => cleanSettings(db, body));
    return;
  }
  if (method === 'POST' && resource === 'products' && id === 'sync') {
    await mutate((db) => logic.syncCatalog(db));
    return;
  }
  if (method === 'POST' && resource === 'products' && !id) {
    const body = await readJsonBody(req);
    await mutate((db) => logic.createProduct(db, body));
    return;
  }
  if (method === 'PUT' && resource === 'products' && id) {
    const body = await readJsonBody(req);
    await mutate((db) => logic.updateProduct(db, id, body));
    return;
  }
  if (method === 'POST' && resource === 'stock') {
    const body = await readJsonBody(req);
    await mutate((db) => logic.stockEntry(db, body));
    return;
  }
  if (method === 'POST' && resource === 'clients' && id === 'duplicates') {
    const body = await readJsonBody(req);
    sendJson(res, 200, { duplicates: logic.findDuplicates(await store.read(), body, body.id || null) });
    return;
  }
  if (method === 'POST' && resource === 'clients' && !id) {
    const body = await readJsonBody(req);
    await mutate((db) => logic.createClient(db, body));
    return;
  }
  if (method === 'PUT' && resource === 'clients' && id) {
    const body = await readJsonBody(req);
    await mutate((db) => logic.updateClient(db, id, body));
    return;
  }
  if (method === 'POST' && resource === 'orders' && !id) {
    const body = await readJsonBody(req);
    await mutate((db) => logic.createOrder(db, body));
    return;
  }
  if (method === 'PUT' && resource === 'orders' && id && !action) {
    const body = await readJsonBody(req);
    await mutate((db) => logic.updateOrder(db, id, body));
    return;
  }
  if (method === 'POST' && resource === 'orders' && id && action === 'status') {
    const body = await readJsonBody(req);
    await mutate((db) => logic.setOrderStatus(db, id, body.status));
    return;
  }
  if (method === 'POST' && resource === 'orders' && id && action === 'service') {
    const body = await readJsonBody(req);
    await mutate((db) => logic.setServiceDone(db, id, Number(body.itemIndex), Boolean(body.done)));
    return;
  }
  if (method === 'POST' && resource === 'orders' && id && action === 'ttn') {
    const body = await readJsonBody(req);
    const db = await store.read();
    const order = logic.getOrder(db, id);
    if (order.delivery?.number) throw new logic.UserError('ТТН для цього замовлення вже створено');
    const waybill = await np.createWaybill(db.settings.novaposhta, body);
    await mutate((d) => {
      const o = logic.getOrder(d, id);
      o.delivery = waybill;
      o.updatedAt = new Date().toISOString();
      return waybill;
    });
    return;
  }
  if (method === 'POST' && resource === 'orders' && id && action === 'ttn-status') {
    const db = await store.read();
    const order = logic.getOrder(db, id);
    if (!order.delivery?.number) throw new logic.UserError('ТТН ще немає');
    const status = await np.trackingStatus(db.settings.novaposhta.apiKey, order.delivery.number, order.client.phone);
    await mutate((d) => {
      const o = logic.getOrder(d, id);
      if (status) Object.assign(o.delivery, { status: status.status, statusUpdatedAt: status.updatedAt });
      return status;
    });
    return;
  }
  if (method === 'POST' && resource === 'orders' && id && action === 'ttn-forget') {
    // Only removes the number from the order (for a waybill deleted in the Nova Poshta cabinet)
    await mutate((db) => {
      const o = logic.getOrder(db, id);
      o.delivery = null;
      return null;
    });
    return;
  }
  if (method === 'GET' && resource === 'orders' && id && action === 'label.pdf') {
    const db = await store.read();
    const order = logic.getOrder(db, id);
    if (!order.delivery?.ref) throw new logic.UserError('ТТН ще немає');
    const pdf = await np.labelPdf(db.settings.novaposhta.apiKey, order.delivery.ref);
    res.writeHead(200, headers({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="TTN-${order.delivery.number}.pdf"` }));
    res.end(pdf);
    return;
  }
  if (method === 'GET' && resource === 'np' && id === 'cities') {
    const db = await store.read();
    sendJson(res, 200, { cities: await np.searchCities(db.settings.novaposhta.apiKey, (url.searchParams.get('q') || '').slice(0, 60)) });
    return;
  }
  if (method === 'GET' && resource === 'np' && id === 'warehouses') {
    const db = await store.read();
    sendJson(res, 200, { warehouses: await np.searchWarehouses(db.settings.novaposhta.apiKey, url.searchParams.get('city') || '', (url.searchParams.get('q') || '').slice(0, 60)) });
    return;
  }
  if (method === 'GET' && resource === 'np' && id === 'sender') {
    const db = await store.read();
    sendJson(res, 200, { senders: await np.senderInfo(db.settings.novaposhta.apiKey) });
    return;
  }
  if (method === 'GET' && resource === 'stats') {
    sendJson(res, 200, logic.stats(await store.read(), dateParam(url, 'from'), dateParam(url, 'to')));
    return;
  }
  if (method === 'GET' && resource === 'warranty') {
    sendJson(res, 200, { rows: logic.warrantyList(await store.read()) });
    return;
  }
  if (method === 'GET' && resource === 'export' && id) {
    const kind = id.replace(/\.csv$/, '');
    const body = logic.exportCsv(await store.read(), kind, dateParam(url, 'from'), dateParam(url, 'to'));
    res.writeHead(200, headers({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="svitlo-${kind}-${logic.today()}.csv"` }));
    res.end(body);
    return;
  }
  if (method === 'GET' && resource === 'backup') {
    const db = await store.read();
    res.writeHead(200, headers({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="svitlo-admin-${logic.today()}.json"` }));
    res.end(JSON.stringify(db, null, 1));
    return;
  }
  sendJson(res, 404, { error: 'Не знайдено' });
}

// Returns true when the request was for /admin and has been answered
async function handleAdmin(req, res, url, ip) {
  if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) return false;
  if (!password()) {
    sendHtml(res, 503, notConfiguredPage);
    return true;
  }
  if (url.pathname === '/admin') {
    res.writeHead(301, headers({ Location: '/admin/' })).end();
    return true;
  }
  if (url.pathname === '/admin/login' && req.method === 'POST') {
    await handleLogin(req, res, ip);
    return true;
  }
  if (url.pathname === '/admin/logout' && req.method === 'POST') {
    handleLogout(req, res);
    return true;
  }
  if (!currentSession(req)) {
    if (url.pathname.startsWith('/admin/api/')) sendJson(res, 401, { error: 'Увійдіть знову' });
    else sendHtml(res, 401, loginPage());
    return true;
  }
  // Changes come only from the program's own pages
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    let originHost = null;
    try {
      originHost = origin ? new URL(origin).host : null;
    } catch {
      originHost = 'invalid';
    }
    if (origin && originHost !== host) {
      sendJson(res, 403, { error: 'Заборонено' });
      return true;
    }
    if (url.pathname.startsWith('/admin/api/') && req.headers['x-admin'] !== '1') {
      sendJson(res, 403, { error: 'Заборонено' });
      return true;
    }
  }
  try {
    if (url.pathname.startsWith('/admin/api/')) {
      await api(req, res, url);
      return true;
    }
    const docMatch = url.pathname.match(/^\/admin\/docs\/([\w-]+)\/?$/);
    if (docMatch && req.method === 'GET') {
      const db = await store.read();
      const order = logic.getOrder(db, docMatch[1]);
      const only = url.searchParams.get('only');
      sendHtml(res, 200, renderDocuments(order, db.settings, DOC_TYPES.includes(only) ? only : null));
      return true;
    }
    const asset = url.pathname.replace(/^\/admin\//, '');
    if (UI_FILES[asset]) {
      res.writeHead(200, headers({ 'Content-Type': UI_FILES[asset] }));
      res.end(await fs.readFile(path.join(UI_DIR, asset)));
      return true;
    }
    if (url.pathname === '/admin/' && req.method === 'GET') {
      sendHtml(res, 200, await fs.readFile(path.join(UI_DIR, 'index.html'), 'utf8'));
      return true;
    }
    sendHtml(res, 404, '<p>Не знайдено. <a href="/admin/">До програми</a></p>');
  } catch (error) {
    if (error instanceof logic.UserError || error instanceof np.NovaPoshtaError) {
      sendJson(res, 400, { error: error.message });
      return true;
    }
    if (error.name === 'TimeoutError') {
      sendJson(res, 504, { error: 'Нова Пошта не відповіла вчасно, спробуйте ще раз' });
      return true;
    }
    throw error;
  }
  return true;
}

module.exports = { handleAdmin };
