// Business rules of the admin program: warehouse, clients, orders, numbering, warranty, statistics.
// Pure functions over the db object from store.js, so they are easy to test.
const site = require('../site');
const catalog = require('../../data/products.json');
const { newId } = require('./store');

const SERIAL_CATEGORIES = new Set(['inverter', 'battery', 'commercial', 'grid', 'panel']);
const PAYMENT_METHODS = {
  bank: 'Безготівковий розрахунок на рахунок',
  cash: 'Готівка',
  card: 'Оплата карткою',
  np_cod: 'Накладений платіж Нової Пошти',
  prepay: 'Часткова передоплата',
  mixed: 'Змішана оплата',
};
const CLIENT_TYPES = { person: 'Фізична особа', fop: 'ФОП', tov: 'Юридична особа' };
const STATUSES = { new: 'Новий', paid: 'Оплачено', shipped: 'Відвантажено', cancelled: 'Скасовано' };
const SERVICE_PRODUCTS = [
  { id: 'svc-installation', name: 'Монтаж і налаштування системи резервного живлення', unit: 'посл.', price: site.pricing.installation, category: 'service' },
  { id: 'svc-mounting-single', name: 'Монтажний набір (1 фаза): автомати, кабель, щиток', unit: 'компл.', price: site.pricing.mountingKit.single, category: 'service' },
  { id: 'svc-mounting-three', name: 'Монтажний набір (3 фази): контактори, реле контролю фаз, кабель', unit: 'компл.', price: site.pricing.mountingKit.three, category: 'service' },
  { id: 'svc-delivery', name: 'Доставка', unit: 'посл.', price: 0, category: 'service' },
];

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });

class UserError extends Error {}

function text(value, max = 300) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function num(value, { min = 0, max = 1e9, fallback = 0 } = {}) {
  const n = Number(String(value ?? '').replace(',', '.').replace(/\s/g, ''));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

// ---------- warehouse ----------

function specsOf(p) {
  const keys = ['brand', 'tier', 'powerKw', 'peakKw', 'phases', 'capacityKwh', 'batteryVoltage', 'twoZone'];
  return Object.fromEntries(keys.filter((k) => p[k] !== undefined && p[k] !== null).map((k) => [k, p[k]]));
}

function productFromCatalog(p) {
  return {
    id: `cat-${p.id}`,
    catalogId: p.id,
    name: p.name,
    category: p.category,
    unit: 'шт',
    price: p.price ?? 0,
    catalogPrice: p.price ?? null,
    stock: 0,
    trackStock: true,
    serialTracked: SERIAL_CATEGORIES.has(p.category),
    warrantyMonths: p.warrantyYears ? p.warrantyYears * 12 : null,
    specs: specsOf(p),
    active: true,
    createdAt: new Date().toISOString(),
  };
}

// Adds catalog products and service lines that the warehouse does not have yet,
// and refreshes the catalog price and specs. The program's own price is left as it is.
function syncCatalog(db) {
  const byCatalogId = new Map(db.products.filter((p) => p.catalogId).map((p) => [p.catalogId, p]));
  let added = 0;
  for (const p of catalog) {
    if (p.category === 'kit') continue;
    const existing = byCatalogId.get(p.id);
    if (existing) {
      existing.catalogPrice = p.price ?? null;
      existing.specs = specsOf(p);
      if (!existing.price && p.price) existing.price = p.price;
      continue;
    }
    db.products.push(productFromCatalog(p));
    added += 1;
  }
  for (const s of SERVICE_PRODUCTS) {
    if (db.products.some((p) => p.id === s.id)) continue;
    db.products.push({ ...s, catalogId: null, catalogPrice: null, stock: 0, trackStock: false, serialTracked: false, warrantyMonths: null, specs: {}, active: true, createdAt: new Date().toISOString() });
    added += 1;
  }
  return added;
}

// Ready-made kits from the site catalog, expanded into warehouse lines
function catalogKits(db) {
  return catalog.filter((p) => p.category === 'kit').map((kit) => {
    const lines = (kit.components || []).map((c) => ({ productId: `cat-${c.id}`, qty: c.qty }));
    if (kit.mountingKit === 'single') lines.push({ productId: 'svc-mounting-single', qty: 1 });
    if (kit.mountingKit === 'three') lines.push({ productId: 'svc-mounting-three', qty: 1 });
    const known = lines.filter((l) => db.products.some((p) => p.id === l.productId));
    return { id: kit.id, name: kit.name, lines: known };
  }).filter((kit) => kit.lines.length);
}

function cleanProduct(input, existing = {}) {
  const name = text(input.name, 200);
  if (!name) throw new UserError('Вкажіть назву товару');
  const trackStock = input.trackStock === undefined ? existing.trackStock ?? true : Boolean(input.trackStock);
  return {
    ...existing,
    name,
    category: text(input.category, 40) || existing.category || 'other',
    unit: text(input.unit, 12) || 'шт',
    price: round2(num(input.price)),
    trackStock,
    serialTracked: Boolean(input.serialTracked),
    warrantyMonths: input.warrantyMonths === '' || input.warrantyMonths === null || input.warrantyMonths === undefined ? null : Math.round(num(input.warrantyMonths, { max: 240 })),
    active: input.active === undefined ? existing.active ?? true : Boolean(input.active),
  };
}

function createProduct(db, input) {
  const product = cleanProduct(input, { id: newId('p'), catalogId: null, catalogPrice: null, stock: 0, specs: {}, createdAt: new Date().toISOString() });
  db.products.push(product);
  return product;
}

function updateProduct(db, id, input) {
  const index = db.products.findIndex((p) => p.id === id);
  if (index < 0) throw new UserError('Товар не знайдено');
  db.products[index] = cleanProduct(input, db.products[index]);
  return db.products[index];
}

function addMovement(db, { productId, qty, type, orderId = null, note = '', date = today() }) {
  const product = db.products.find((p) => p.id === productId);
  if (!product) throw new UserError('Товар не знайдено');
  if (!product.trackStock) return null;
  const movement = { id: newId('m'), date, productId, qty, type, orderId, note: text(note, 200), createdAt: new Date().toISOString() };
  db.movements.push(movement);
  product.stock = round2((product.stock || 0) + qty);
  return movement;
}

// Arrival, write-off or a count correction entered on the warehouse page
function stockEntry(db, input) {
  const type = ['in', 'out', 'set'].includes(input.type) ? input.type : 'in';
  const product = db.products.find((p) => p.id === input.productId);
  if (!product) throw new UserError('Товар не знайдено');
  if (!product.trackStock) throw new UserError('Для послуг залишок не ведеться');
  const qty = num(input.qty, { min: 0, max: 100000 });
  const date = isDate(input.date) ? input.date : today();
  if (type === 'set') {
    const delta = round2(qty - (product.stock || 0));
    if (delta === 0) return null;
    return addMovement(db, { productId: product.id, qty: delta, type: 'adjust', note: input.note || 'Інвентаризація', date });
  }
  if (!qty) throw new UserError('Вкажіть кількість');
  return addMovement(db, { productId: product.id, qty: type === 'in' ? qty : -qty, type, note: input.note, date });
}

// ---------- clients ----------

const phoneKey = (phone) => String(phone || '').replace(/\D/g, '').slice(-9);

function cleanClient(input, existing = {}) {
  const type = CLIENT_TYPES[input.type] ? input.type : 'person';
  const name = text(input.name, 200);
  if (!name) throw new UserError('Вкажіть ПІБ або назву клієнта');
  return {
    ...existing,
    type,
    name,
    phone: text(input.phone, 30),
    email: text(input.email, 120).toLowerCase(),
    code: text(input.code, 20).replace(/\s/g, ''),
    address: text(input.address, 300),
    iban: text(input.iban, 40).replace(/\s/g, '').toUpperCase(),
    bank: text(input.bank, 120),
    director: text(input.director, 120),
    basis: text(input.basis, 120),
    taxation: text(input.taxation, 120),
    note: text(input.note, 2000),
    caution: Boolean(input.caution),
    updatedAt: new Date().toISOString(),
  };
}

// The same person or company already in the list: matching phone, code (РНОКПП / ЄДРПОУ) or email
function findDuplicates(db, input, exceptId = null) {
  const phone = phoneKey(input.phone);
  const code = text(input.code, 20).replace(/\s/g, '');
  const email = text(input.email, 120).toLowerCase();
  return db.clients.filter((c) => c.id !== exceptId && (
    (phone.length === 9 && phoneKey(c.phone) === phone)
    || (code && c.code === code)
    || (email && c.email === email)
  )).map((c) => ({
    id: c.id,
    name: c.name,
    caution: c.caution,
    matches: [
      phone.length === 9 && phoneKey(c.phone) === phone ? 'телефон' : null,
      code && c.code === code ? 'код' : null,
      email && c.email === email ? 'email' : null,
    ].filter(Boolean),
  }));
}

function createClient(db, input) {
  const client = cleanClient(input, { id: newId('c'), createdAt: new Date().toISOString() });
  db.clients.push(client);
  return client;
}

function updateClient(db, id, input) {
  const index = db.clients.findIndex((c) => c.id === id);
  if (index < 0) throw new UserError('Клієнта не знайдено');
  db.clients[index] = cleanClient(input, db.clients[index]);
  // Orders that are not shipped yet print the fresh details
  for (const order of db.orders) {
    if (order.clientId === id && order.status === 'new') order.client = clientSnapshot(db.clients[index]);
  }
  return db.clients[index];
}

// What the documents print about the client; internal notes stay out
function clientSnapshot(c) {
  const { note, caution, createdAt, updatedAt, ...printable } = c;
  return printable;
}

// ---------- orders ----------

function nextNumber(db, year) {
  db.counters[year] = (db.counters[year] || 0) + 1;
  return `${year}-${String(db.counters[year]).padStart(4, '0')}`;
}

function orderTotals(order, settings) {
  const total = round2(order.items.reduce((sum, item) => sum + round2(item.qty * item.price), 0));
  const vat = settings.company.vatPayer ? round2(total / 6) : 0;
  const prepaid = round2(order.payment?.prepaid || 0);
  return { total, vat, prepaid, due: round2(Math.max(0, total - prepaid)) };
}

function cleanItems(db, items) {
  if (!Array.isArray(items) || !items.length) throw new UserError('Додайте хоча б один товар');
  return items.slice(0, 100).map((item) => {
    const product = db.products.find((p) => p.id === item.productId);
    const qty = num(item.qty, { min: 0, max: 100000 });
    if (!qty) throw new UserError('Кількість має бути більшою за нуль');
    const name = text(item.name, 200) || product?.name;
    if (!name) throw new UserError('Товар не знайдено');
    const serials = Array.isArray(item.serials) ? item.serials.map((s) => text(s, 60)).filter(Boolean).slice(0, 200) : [];
    return {
      productId: product ? product.id : null,
      name,
      unit: text(item.unit, 12) || product?.unit || 'шт',
      qty,
      price: round2(num(item.price)),
      serials,
      warrantyMonths: item.warrantyMonths === undefined || item.warrantyMonths === null || item.warrantyMonths === ''
        ? (product?.warrantyMonths ?? (product?.trackStock === false ? null : db.settings.documents.defaultWarrantyMonths))
        : Math.round(num(item.warrantyMonths, { max: 240 })),
      serviceDoneAt: item.serviceDoneAt || null,
    };
  });
}

function cleanPayment(input = {}) {
  const method = PAYMENT_METHODS[input.method] ? input.method : 'bank';
  return { method, prepaid: round2(num(input.prepaid)), note: text(input.note, 300) };
}

function createOrder(db, input) {
  const client = db.clients.find((c) => c.id === input.clientId);
  if (!client) throw new UserError('Оберіть клієнта');
  const date = isDate(input.date) ? input.date : today();
  const now = new Date().toISOString();
  const order = {
    id: newId('o'),
    number: nextNumber(db, date.slice(0, 4)),
    date,
    clientId: client.id,
    client: clientSnapshot(client),
    items: cleanItems(db, input.items),
    payment: cleanPayment(input.payment),
    status: 'new',
    paidAt: null,
    shippedAt: null,
    comment: text(input.comment, 1000),
    delivery: null,
    createdAt: now,
    updatedAt: now,
  };
  db.orders.push(order);
  return order;
}

function getOrder(db, id) {
  const order = db.orders.find((o) => o.id === id);
  if (!order) throw new UserError('Замовлення не знайдено');
  return order;
}

function updateOrder(db, id, input) {
  const order = getOrder(db, id);
  if (order.status === 'cancelled') throw new UserError('Скасоване замовлення не змінюється');
  if (order.status === 'shipped') {
    // After shipping only serial numbers, payment notes and the comment can change: the stock has already moved
    const items = Array.isArray(input.items) ? input.items : [];
    order.items.forEach((item, i) => {
      if (Array.isArray(items[i]?.serials)) item.serials = items[i].serials.map((s) => text(s, 60)).filter(Boolean).slice(0, 200);
    });
  } else {
    if (input.clientId && input.clientId !== order.clientId) {
      const client = db.clients.find((c) => c.id === input.clientId);
      if (!client) throw new UserError('Оберіть клієнта');
      order.clientId = client.id;
    }
    const client = db.clients.find((c) => c.id === order.clientId);
    if (client) order.client = clientSnapshot(client);
    if (isDate(input.date)) order.date = input.date;
    if (input.items) order.items = cleanItems(db, input.items);
  }
  if (input.payment) order.payment = cleanPayment(input.payment);
  if (input.comment !== undefined) order.comment = text(input.comment, 1000);
  order.updatedAt = new Date().toISOString();
  return order;
}

function setOrderStatus(db, id, status) {
  const order = getOrder(db, id);
  if (!STATUSES[status]) throw new UserError('Невідомий статус');
  if (order.status === status) return order;
  if (order.status === 'cancelled') throw new UserError('Скасоване замовлення не змінюється');
  const wasShipped = order.status === 'shipped';
  const nowDate = today();
  if (status === 'shipped') {
    for (const item of order.items) {
      if (item.productId) addMovement(db, { productId: item.productId, qty: -item.qty, type: 'sale', orderId: order.id, note: `Замовлення ${order.number}`, date: nowDate });
    }
    order.shippedAt = nowDate;
    if (!order.paidAt && order.status === 'paid') order.paidAt = nowDate;
  } else if (wasShipped) {
    // Shipping undone (a return or a mistake): the goods come back to the warehouse
    for (const item of order.items) {
      if (item.productId) addMovement(db, { productId: item.productId, qty: item.qty, type: 'return', orderId: order.id, note: `Повернення по замовленню ${order.number}`, date: nowDate });
    }
    order.shippedAt = null;
  }
  if (status === 'paid') order.paidAt = order.paidAt || nowDate;
  if (status === 'new') order.paidAt = null;
  order.status = status;
  order.updatedAt = new Date().toISOString();
  return order;
}

// ---------- warranty and service ----------

function addMonths(dateStr, months) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
}

// Every shipped piece of equipment with a warranty: serials, warranty end, and the date of the yearly service
function warrantyList(db) {
  const serviceMonths = db.settings.documents.serviceAfterMonths || 12;
  const rows = [];
  for (const order of db.orders) {
    if (order.status !== 'shipped' || !order.shippedAt) continue;
    order.items.forEach((item, index) => {
      if (!item.warrantyMonths && !item.serials.length) return;
      rows.push({
        orderId: order.id,
        orderNumber: order.number,
        itemIndex: index,
        clientId: order.clientId,
        clientName: order.client.name,
        clientPhone: order.client.phone,
        name: item.name,
        qty: item.qty,
        serials: item.serials,
        soldAt: order.shippedAt,
        warrantyUntil: item.warrantyMonths ? addMonths(order.shippedAt, item.warrantyMonths) : null,
        serviceDue: addMonths(order.shippedAt, serviceMonths),
        serviceDoneAt: item.serviceDoneAt || null,
      });
    });
  }
  return rows.sort((a, b) => a.serviceDue.localeCompare(b.serviceDue));
}

function setServiceDone(db, orderId, itemIndex, done) {
  const order = getOrder(db, orderId);
  const item = order.items[itemIndex];
  if (!item) throw new UserError('Позицію не знайдено');
  item.serviceDoneAt = done ? today() : null;
  return order;
}

// ---------- statistics ----------

const COUNTED = new Set(['paid', 'shipped']);

function stats(db, from, to) {
  const inRange = (date) => (!from || date >= from) && (!to || date <= to);
  const orders = db.orders.filter((o) => COUNTED.has(o.status) && inRange(o.date));
  const byMonth = new Map();
  const byProduct = new Map();
  const byClient = new Map();
  const byPayment = new Map();
  let revenue = 0;
  for (const order of orders) {
    const { total } = orderTotals(order, db.settings);
    revenue += total;
    const month = order.date.slice(0, 7);
    const m = byMonth.get(month) || { month, revenue: 0, orders: 0 };
    m.revenue += total;
    m.orders += 1;
    byMonth.set(month, m);
    const c = byClient.get(order.clientId) || { clientId: order.clientId, name: order.client.name, revenue: 0, orders: 0 };
    c.revenue += total;
    c.orders += 1;
    byClient.set(order.clientId, c);
    const p = byPayment.get(order.payment.method) || { method: order.payment.method, label: PAYMENT_METHODS[order.payment.method], revenue: 0, orders: 0 };
    p.revenue += total;
    p.orders += 1;
    byPayment.set(order.payment.method, p);
    for (const item of order.items) {
      const key = item.productId || item.name;
      const row = byProduct.get(key) || { name: item.name, qty: 0, revenue: 0 };
      row.qty += item.qty;
      row.revenue += round2(item.qty * item.price);
      byProduct.set(key, row);
    }
  }
  const movement = new Map();
  for (const m of db.movements) {
    if (!inRange(m.date)) continue;
    const product = db.products.find((p) => p.id === m.productId);
    const row = movement.get(m.productId) || { name: product?.name || m.productId, in: 0, out: 0, stock: product?.stock ?? 0 };
    if (m.qty > 0) row.in += m.qty;
    else row.out += -m.qty;
    movement.set(m.productId, row);
  }
  const fix = (rows) => rows.map((r) => ({ ...r, revenue: round2(r.revenue) }));
  return {
    from,
    to,
    revenue: round2(revenue),
    orders: orders.length,
    averageCheck: orders.length ? round2(revenue / orders.length) : 0,
    byMonth: fix([...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))),
    topProducts: fix([...byProduct.values()].sort((a, b) => b.revenue - a.revenue)).slice(0, 15),
    topClients: fix([...byClient.values()].sort((a, b) => b.revenue - a.revenue)).slice(0, 15),
    byPayment: fix([...byPayment.values()].sort((a, b) => b.revenue - a.revenue)),
    stockMovement: [...movement.values()].sort((a, b) => (b.in + b.out) - (a.in + a.out)),
    stockValue: round2(db.products.filter((p) => p.trackStock && p.stock > 0).reduce((s, p) => s + p.stock * p.price, 0)),
  };
}

function csv(rows, columns) {
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    // A leading = + - @ would make a spreadsheet run the cell as a formula
    const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
    return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [columns.map((c) => cell(c.title)).join(';')];
  for (const row of rows) lines.push(columns.map((c) => cell(typeof c.value === 'function' ? c.value(row) : row[c.value])).join(';'));
  // BOM so that Excel opens Cyrillic correctly
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

function exportCsv(db, kind, from, to) {
  const inRange = (date) => (!from || date >= from) && (!to || date <= to);
  if (kind === 'orders') {
    const rows = db.orders.filter((o) => inRange(o.date)).sort((a, b) => a.number.localeCompare(b.number));
    return csv(rows, [
      { title: 'Номер', value: 'number' },
      { title: 'Дата', value: 'date' },
      { title: 'Клієнт', value: (o) => o.client.name },
      { title: 'Тип клієнта', value: (o) => CLIENT_TYPES[o.client.type] },
      { title: 'Телефон', value: (o) => o.client.phone },
      { title: 'Сума, грн', value: (o) => String(orderTotals(o, db.settings).total).replace('.', ',') },
      { title: 'Оплата', value: (o) => PAYMENT_METHODS[o.payment.method] },
      { title: 'Статус', value: (o) => STATUSES[o.status] },
      { title: 'Оплачено', value: 'paidAt' },
      { title: 'Відвантажено', value: 'shippedAt' },
      { title: 'ТТН', value: (o) => o.delivery?.number || '' },
    ]);
  }
  if (kind === 'stock') {
    return csv(db.products.filter((p) => p.trackStock), [
      { title: 'Товар', value: 'name' },
      { title: 'Категорія', value: 'category' },
      { title: 'Залишок', value: 'stock' },
      { title: 'Одиниця', value: 'unit' },
      { title: 'Ціна, грн', value: (p) => String(p.price).replace('.', ',') },
      { title: 'Сума, грн', value: (p) => String(round2(p.stock * p.price)).replace('.', ',') },
    ]);
  }
  if (kind === 'movements') {
    const rows = db.movements.filter((m) => inRange(m.date)).sort((a, b) => a.date.localeCompare(b.date));
    const TYPES = { in: 'Надходження', out: 'Списання', adjust: 'Інвентаризація', sale: 'Продаж', return: 'Повернення' };
    return csv(rows, [
      { title: 'Дата', value: 'date' },
      { title: 'Товар', value: (m) => db.products.find((p) => p.id === m.productId)?.name || m.productId },
      { title: 'Рух', value: (m) => TYPES[m.type] || m.type },
      { title: 'Кількість', value: (m) => String(m.qty).replace('.', ',') },
      { title: 'Примітка', value: 'note' },
    ]);
  }
  if (kind === 'warranty') {
    return csv(warrantyList(db), [
      { title: 'Замовлення', value: 'orderNumber' },
      { title: 'Клієнт', value: 'clientName' },
      { title: 'Телефон', value: 'clientPhone' },
      { title: 'Обладнання', value: 'name' },
      { title: 'Серійні номери', value: (r) => r.serials.join(', ') },
      { title: 'Продано', value: 'soldAt' },
      { title: 'Гарантія до', value: 'warrantyUntil' },
      { title: 'Сервіс', value: 'serviceDue' },
      { title: 'Сервіс зроблено', value: 'serviceDoneAt' },
    ]);
  }
  throw new UserError('Невідомий звіт');
}

module.exports = {
  PAYMENT_METHODS, CLIENT_TYPES, STATUSES, UserError,
  syncCatalog, catalogKits, createProduct, updateProduct, stockEntry, addMovement,
  findDuplicates, createClient, updateClient, clientSnapshot,
  createOrder, updateOrder, setOrderStatus, getOrder, orderTotals,
  warrantyList, setServiceDone, addMonths, stats, exportCsv, today, round2, isDate,
};
