const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { build, rebuildProductPage, DIST_DIR } = require('./scripts/build');
const site = require('./src/site');
const { updateReviews, readReviews } = require('./src/reviews');
const { handleAdmin } = require('./src/admin');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || undefined;
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const DATA_DIR = path.join(__dirname, 'data');
const LEADS_FILE = path.join(DATA_DIR, 'leads.json');
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.xml', '.txt']);
const MAX_BODY_BYTES = 16 * 1024;
const LEADS_PER_IP_PER_HOUR = 10;
const REVIEWS_PER_IP_PER_HOUR = 5;
const REVIEWS_SECRET = process.env.REVIEWS_SECRET || '';
const PRODUCTS = new Map(require('./data/products.json').map((p) => [p.id, p.name]));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const recentLeadsByIp = new Map();
const recentReviewsByIp = new Map();
let leadsWriteQueue = Promise.resolve();

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': MIME_TYPES['.json'] });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function normalizeUaPhone(raw) {
  const digits = raw.replace(/\D/g, '');
  if (/^380\d{9}$/.test(digits)) return `+${digits}`;
  if (/^0\d{9}$/.test(digits)) return `+38${digits}`;
  return null;
}

function validateLead(input) {
  const lead = {
    name: cleanText(input.name, 80),
    phone: normalizeUaPhone(cleanText(input.phone, 30)),
    city: cleanText(input.city, 80),
    message: cleanText(input.message, 1500),
    context: cleanText(input.context, 1500),
    contactVia: ['phone', 'telegram', 'viber', 'whatsapp'].includes(input.contactVia) ? input.contactVia : 'phone',
  };
  const errors = {};
  if (lead.name.length < 2) errors.name = 'Вкажіть ім\'я';
  if (!lead.phone) errors.phone = 'Вкажіть номер у форматі 0XX XXX XX XX';
  return { lead, errors };
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const forwarded = req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip, recent = recentLeadsByIp, limit = LEADS_PER_IP_PER_HOUR) {
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const timestamps = (recent.get(ip) || []).filter((t) => t > hourAgo);
  recent.set(ip, timestamps);
  if (timestamps.length >= limit) return true;
  timestamps.push(Date.now());
  return false;
}

async function readJsonFile(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function appendLead(lead) {
  leadsWriteQueue = leadsWriteQueue.then(async () => {
    const leads = await readJsonFile(LEADS_FILE, []);
    leads.push(lead);
    await fs.writeFile(LEADS_FILE, JSON.stringify(leads, null, 2));
  });
  return leadsWriteQueue;
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      console.error(`Telegram notification failed: ${response.status} ${body.description || ''}`);
    }
  } catch (error) {
    console.error('Telegram notification failed:', error.message);
  }
}

function notifyTelegram(lead) {
  const contactLabels = { phone: 'дзвінок', telegram: 'Telegram', viber: 'Viber', whatsapp: 'WhatsApp' };
  const lines = [
    `Нова заявка #${lead.id}`,
    `Ім'я: ${lead.name}`,
    `Телефон: ${lead.phone}`,
    `Зв'язок: ${contactLabels[lead.contactVia]}`,
    lead.city && `Місто: ${lead.city}`,
    lead.context && `Інтерес:\n${lead.context}`,
    lead.message && `Коментар:\n${lead.message}`,
  ].filter(Boolean);
  return sendTelegram(lines.join('\n'));
}

async function handleCreateLead(req, res) {
  const ip = clientIp(req);
  let input;
  try {
    input = JSON.parse(await readBody(req));
  } catch {
    sendJson(res, 400, { error: 'Некоректний запит' });
    return;
  }
  if (cleanText(input.website, 200)) {
    sendJson(res, 200, { ok: true });
    return;
  }
  const { lead, errors } = validateLead(input);
  if (Object.keys(errors).length > 0) {
    sendJson(res, 422, { error: 'Перевірте поля форми', fields: errors });
    return;
  }
  if (isRateLimited(ip)) {
    sendJson(res, 429, { error: 'Забагато заявок. Зателефонуйте нам, будь ласка.' });
    return;
  }
  const savedLead = { id: Date.now().toString(36), createdAt: new Date().toISOString(), ...lead };
  await appendLead(savedLead);
  notifyTelegram(savedLead);
  sendJson(res, 201, { ok: true, id: savedLead.id });
}

// Reviews: saved as pending; the owner approves them by a secret link sent to Telegram
function validateReview(input) {
  const review = {
    productId: cleanText(input.productId, 100),
    name: cleanText(input.name, 60).replace(/\s+/g, ' '),
    rating: Number(input.rating),
    text: cleanText(input.text, 2000),
  };
  const errors = {};
  if (!PRODUCTS.has(review.productId)) errors.productId = 'Невідомий товар';
  if (!Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5) errors.rating = 'Оберіть оцінку від 1 до 5';
  if (review.name.length < 2) errors.name = 'Вкажіть ім\'я';
  if (review.text.length < 10) errors.text = 'Напишіть хоча б кілька слів';
  return { review, errors };
}

function moderationToken(id) {
  return crypto.createHmac('sha256', REVIEWS_SECRET).update(`review:${id}`).digest('hex').slice(0, 32);
}

function isValidModerationToken(id, token) {
  if (!REVIEWS_SECRET || typeof token !== 'string') return false;
  const expected = Buffer.from(moderationToken(id));
  const given = Buffer.from(token);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

const moderationUrl = (id) => `${site.url}/api/reviews/moderate?id=${encodeURIComponent(id)}&token=${moderationToken(id)}`;

function notifyReview(review) {
  const lines = [
    `Новий відгук #${review.id}`,
    `Товар: ${review.productName}`,
    `Оцінка: ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)} (${review.rating}/5)`,
    `Ім'я: ${review.name}`,
    `Текст:\n${review.text}`,
    REVIEWS_SECRET ? `Схвалити або відхилити: ${moderationUrl(review.id)}` : 'Щоб схвалити, змініть status на "approved" у data/reviews.json (або задайте REVIEWS_SECRET для посилань)',
  ];
  return sendTelegram(lines.join('\n'));
}

async function handleCreateReview(req, res) {
  const ip = clientIp(req);
  let input;
  try {
    input = JSON.parse(await readBody(req));
  } catch {
    sendJson(res, 400, { error: 'Некоректний запит' });
    return;
  }
  if (cleanText(input.website, 200)) {
    sendJson(res, 200, { ok: true });
    return;
  }
  const { review, errors } = validateReview(input);
  if (Object.keys(errors).length > 0) {
    sendJson(res, 422, { error: 'Перевірте поля форми', fields: errors });
    return;
  }
  if (isRateLimited(ip, recentReviewsByIp, REVIEWS_PER_IP_PER_HOUR)) {
    sendJson(res, 429, { error: 'Забагато відгуків. Спробуйте пізніше.' });
    return;
  }
  const saved = { id: crypto.randomBytes(6).toString('hex'), createdAt: new Date().toISOString(), status: 'pending', ...review, productName: PRODUCTS.get(review.productId) };
  await updateReviews((reviews) => reviews.push(saved));
  notifyReview(saved);
  sendJson(res, 201, { ok: true });
}

function sendModerationPage(res, status, title, content) {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  res.writeHead(status, { 'Content-Type': MIME_TYPES['.html'], 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  res.end(`<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#1f1c18}blockquote{margin:16px 0;padding:12px 16px;background:#f4efe6;border-radius:12px;white-space:pre-wrap}button{font:inherit;font-weight:700;padding:10px 20px;border-radius:10px;border:0;cursor:pointer;margin-right:8px}.ok{background:#3d7a4c;color:#fff}.no{background:#b4432f;color:#fff}</style></head>
<body><h1>${esc(title)}</h1>${content(esc)}</body></html>`);
}

async function handleModerationPage(req, res, url) {
  const id = url.searchParams.get('id') || '';
  const token = url.searchParams.get('token') || '';
  if (!isValidModerationToken(id, token)) {
    sendModerationPage(res, 403, 'Посилання недійсне', () => '<p>Перевірте посилання з Telegram.</p>');
    return;
  }
  const review = (await readReviews()).find((r) => r.id === id);
  if (!review) {
    sendModerationPage(res, 404, 'Відгук не знайдено', () => '');
    return;
  }
  const labels = { pending: 'чекає перевірки', approved: 'опубліковано', rejected: 'відхилено' };
  // A GET only shows the review: Telegram opens links for previews, so changes need a button press (POST)
  sendModerationPage(res, 200, 'Відгук про товар', (esc) => `
<p><strong>${esc(review.productName)}</strong><br>${esc(review.name)} · ${review.rating}/5 · ${esc(review.createdAt.slice(0, 10))}<br>Статус: <strong>${labels[review.status]}</strong></p>
<blockquote>${esc(review.text)}</blockquote>
<form method="post" action="/api/reviews/moderate">
<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="token" value="${esc(token)}">
<button class="ok" name="action" value="approve">Опублікувати</button><button class="no" name="action" value="reject">Відхилити</button>
</form>`);
}

async function handleModerate(req, res) {
  let form;
  try {
    form = new URLSearchParams(await readBody(req));
  } catch {
    res.writeHead(400).end();
    return;
  }
  const id = form.get('id') || '';
  if (!isValidModerationToken(id, form.get('token'))) {
    sendModerationPage(res, 403, 'Посилання недійсне', () => '');
    return;
  }
  const status = { approve: 'approved', reject: 'rejected' }[form.get('action')];
  if (!status) {
    res.writeHead(400).end();
    return;
  }
  const review = await updateReviews((reviews) => {
    const found = reviews.find((r) => r.id === id);
    if (found) {
      found.status = status;
      found.moderatedAt = new Date().toISOString();
    }
    return found;
  });
  if (!review) {
    sendModerationPage(res, 404, 'Відгук не знайдено', () => '');
    return;
  }
  await rebuildProductPage(review.productId);
  sendModerationPage(res, 200, status === 'approved' ? 'Відгук опубліковано' : 'Відгук відхилено', (esc) => (status === 'approved'
    ? `<p>Відгук уже на сторінці товару «${esc(review.productName)}». Передумали? Поверніться назад і натисніть «Відхилити».</p>`
    : '<p>На сайті його не буде. Якщо він був опублікований, його прибрано.</p>'));
}

async function readFileOrNull(file) {
  try {
    return await fs.readFile(file);
  } catch {
    return null;
  }
}

function sendFile(req, res, status, filePath, content, cacheControl) {
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    Vary: 'Accept-Encoding',
  };
  let body = content;
  // Video needs byte ranges: iPhone Safari refuses to play an mp4 that can't be fetched in parts
  if (ext === '.mp4' && status === 200) {
    headers['Accept-Ranges'] = 'bytes';
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      const size = content.length;
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
        return;
      }
      body = content.subarray(start, end + 1);
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      headers['Content-Length'] = body.length;
      res.writeHead(206, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
  }
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    body = zlib.gzipSync(content);
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (!path.extname(pathname) && !pathname.endsWith('/')) {
    res.writeHead(301, { Location: `${pathname}/${url.search}` }).end();
    return;
  }
  const filePath = path.resolve(DIST_DIR, `.${pathname}`, pathname.endsWith('/') ? 'index.html' : '');
  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  const content = await readFileOrNull(filePath);
  if (content) {
    const immutable = url.searchParams.has('v') && /\.(css|js)$/.test(filePath);
    sendFile(req, res, 200, filePath, content, immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate');
    return;
  }
  const notFoundFile = path.join(DIST_DIR, '404.html');
  sendFile(req, res, 404, notFoundFile, (await readFileOrNull(notFoundFile)) || Buffer.from('Not found'), 'no-cache');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (await handleAdmin(req, res, url, clientIp(req))) return;
    if (url.pathname === '/api/leads' && req.method === 'POST') {
      await handleCreateLead(req, res);
      return;
    }
    if (url.pathname === '/api/reviews' && req.method === 'POST') {
      await handleCreateReview(req, res);
      return;
    }
    if (url.pathname === '/api/reviews/moderate' && (req.method === 'GET' || req.method === 'HEAD')) {
      await handleModerationPage(req, res, url);
      return;
    }
    if (url.pathname === '/api/reviews/moderate' && req.method === 'POST') {
      await handleModerate(req, res);
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    await serveStatic(req, res, url);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) sendJson(res, 500, { error: 'Помилка сервера' });
  }
});

build().then((pageCount) => {
  server.listen(PORT, HOST, () => {
    console.log(`Світло ON: http://${HOST || 'localhost'}:${PORT} (${pageCount} сторінок)`);
    const telegramReady = Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
    console.log(telegramReady ? 'Telegram: заявки надсилаються в чат' : 'Telegram: вимкнено, заявки лише у data/leads.json');
    if (!REVIEWS_SECRET) console.log('Відгуки: REVIEWS_SECRET не задано, схвалення лише вручну в data/reviews.json');
  });
});
