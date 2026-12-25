'use strict';
// The admin program's pages: orders, warehouse, clients, warranty and service, calculator, statistics, settings.
// Plain JS without libraries; every change is saved on the server and the page gets the fresh state back.

const app = document.getElementById('app');
const S = { state: null, draft: null, npCities: [], npWarehouses: [], calc: null, statsPeriod: null };

// ---------- helpers ----------

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
const money = (n) => `${Number(n || 0).toLocaleString('uk-UA', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} грн`;
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });
const shortDate = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
const num = (v) => {
  const n = Number(String(v ?? '').replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const L = () => S.state.labels;
const product = (id) => S.state.products.find((p) => p.id === id);
const client = (id) => S.state.clients.find((c) => c.id === id);
const orderTotal = (o) => round2(o.items.reduce((s, i) => s + round2(i.qty * i.price), 0));
const CATEGORY = { inverter: 'Інвертори', battery: 'Акумулятори', grid: 'Мережеві інвертори', commercial: 'Для бізнесу', accessory: 'Аксесуари', lift: 'Ліфти', panel: 'Панелі', service: 'Послуги', other: 'Інше' };

function toast(message, bad = false) {
  const box = document.getElementById('toast');
  const div = document.createElement('div');
  if (bad) div.className = 'bad';
  div.textContent = message;
  box.append(div);
  setTimeout(() => div.remove(), bad ? 7000 : 3500);
}

async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(`/admin/api/${path}`, {
    method,
    headers: { 'X-Admin': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (response.status === 401) {
    location.reload();
    throw new Error('Увійдіть знову');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Помилка');
  if (data.state) S.state = data.state;
  return data;
}

async function run(fn, okMessage) {
  try {
    const result = await fn();
    if (okMessage) toast(okMessage);
    return result;
  } catch (error) {
    toast(error.message, true);
    return undefined;
  }
}

const field = (labelText, html, cls = '') => `<label class="${cls}">${esc(labelText)}${html}</label>`;
const input = (name, value, attrs = '') => `<input name="${name}" value="${esc(value ?? '')}" ${attrs}>`;
const select = (name, options, value, attrs = '') => `<select name="${name}" ${attrs}>${Object.entries(options).map(([k, v]) => `<option value="${esc(k)}"${String(k) === String(value) ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
const check = (name, checked, text) => `<label class="check"><input type="checkbox" name="${name}"${checked ? ' checked' : ''}> ${esc(text)}</label>`;
const formData = (form) => Object.fromEntries([...form.elements].filter((el) => el.name).map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]));

// ---------- routing ----------

function route() {
  if (!S.state) return;
  const [page = 'orders', id, extra] = location.hash.replace(/^#\/?/, '').split('/');
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === page || (page === 'order' && a.dataset.nav === 'orders') || (page === 'client' && a.dataset.nav === 'clients')));
  const pages = { orders: pageOrders, new: pageNewOrder, order: pageOrder, stock: pageStock, clients: pageClients, client: pageClient, warranty: pageWarranty, calc: pageCalc, stats: pageStats, settings: pageSettings };
  (pages[page] || pageOrders)(id, extra);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
api('state').then((data) => {
  S.state = data;
  route();
}).catch((error) => {
  app.innerHTML = `<div class="alert bad">${esc(error.message)}</div>`;
});

// ---------- orders list ----------

function pageOrders() {
  const missing = !S.state.settings.company.name || !S.state.settings.company.iban || !S.state.settings.company.edrpou;
  app.innerHTML = `
    <div class="row" style="justify-content:space-between"><h1>Замовлення</h1><a class="btn primary" href="#/new">+ Нове замовлення</a></div>
    ${missing ? '<div class="alert">Щоб документи були повними, заповніть реквізити компанії в <a href="#/settings">Налаштуваннях</a>: назву, код ЄДРПОУ, IBAN і банк.</div>' : ''}
    <div class="row card">
      ${field('Пошук', input('q', '', 'placeholder="Номер, клієнт, телефон"'), 'grow')}
      ${field('Статус', select('status', { '': 'Усі', ...L().statuses }, ''))}
    </div>
    <div id="orders-table"></div>`;
  const draw = () => {
    const q = app.querySelector('[name=q]').value.trim().toLowerCase();
    const status = app.querySelector('[name=status]').value;
    const rows = [...S.state.orders].reverse().filter((o) => (!status || o.status === status)
      && (!q || [o.number, o.client.name, o.client.phone, o.client.code, o.delivery?.number].join(' ').toLowerCase().includes(q)));
    app.querySelector('#orders-table').innerHTML = rows.length ? `
      <table class="list responsive"><thead><tr><th>№</th><th>Дата</th><th>Клієнт</th><th class="r">Сума</th><th>Оплата</th><th>Статус</th><th>ТТН</th></tr></thead><tbody>
      ${rows.map((o) => `<tr class="click" data-href="#/order/${o.id}">
        <td><b>${esc(o.number)}</b></td><td>${shortDate(o.date)}</td>
        <td>${esc(o.client.name)} ${client(o.clientId)?.caution ? '<span class="badge warn">Обережно</span>' : ''}<div class="muted">${esc(o.client.phone || '')}</div></td>
        <td class="r">${money(orderTotal(o))}</td><td>${esc(L().payment[o.payment.method])}</td>
        <td><span class="badge ${o.status}">${esc(L().statuses[o.status])}</span></td><td>${esc(o.delivery?.number || '')}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">Замовлень ще немає.</p>';
  };
  app.querySelector('[name=q]').addEventListener('input', draw);
  app.querySelector('[name=status]').addEventListener('change', draw);
  draw();
}

app.addEventListener('click', (event) => {
  const row = event.target.closest('tr[data-href]');
  if (row && !event.target.closest('button, a, input, select')) location.hash = row.dataset.href;
});

// ---------- order editor ----------

function blankDraft() {
  return { id: null, clientId: '', date: today(), items: [], payment: { method: 'bank', prepaid: 0, note: '' }, comment: '' };
}

function pageNewOrder() {
  if (!S.draft || S.draft.id) S.draft = blankDraft();
  renderOrderEditor(null);
}

function pageOrder(id) {
  const order = S.state.orders.find((o) => o.id === id);
  if (!order) {
    app.innerHTML = '<div class="alert bad">Замовлення не знайдено.</div>';
    return;
  }
  if (!S.draft || S.draft.id !== id) S.draft = structuredClone({ id: order.id, clientId: order.clientId, date: order.date, items: order.items, payment: order.payment, comment: order.comment });
  renderOrderEditor(order);
}

function itemFromProduct(p, qty = 1) {
  return { productId: p.id, name: p.name, unit: p.unit, qty, price: p.price, serials: [], warrantyMonths: p.warrantyMonths ?? (p.trackStock ? S.state.settings.documents.defaultWarrantyMonths : null) };
}

function clientCard(c) {
  if (!c) return '';
  const orders = S.state.orders.filter((o) => o.clientId === c.id && o.status !== 'cancelled');
  return `
    ${c.caution ? `<div class="alert bad"><b>Обережно:</b> ${esc(c.note || 'позначка без коментаря')}</div>` : ''}
    <div><b>${esc(c.type === 'fop' ? `ФОП ${c.name}` : c.name)}</b> · ${esc(L().clientTypes[c.type])} · ${esc(c.phone || 'без телефону')}
    ${orders.length ? `<span class="badge">Повторний клієнт: ${orders.length} замовл. на ${money(orders.reduce((s, o) => s + orderTotal(o), 0))}</span>` : ''}
    <a href="#/client/${c.id}">картка клієнта</a></div>
    ${!c.caution && c.note ? `<p class="hint">Внутрішній коментар: ${esc(c.note)}</p>` : ''}`;
}

function renderOrderEditor(order) {
  const d = S.draft;
  const locked = order && (order.status === 'shipped' || order.status === 'cancelled');
  const c = client(d.clientId);
  const kits = S.state.kits;
  app.innerHTML = `
    <div class="row" style="justify-content:space-between">
      <h1>${order ? `Замовлення ${esc(order.number)} <span class="badge ${order.status}">${esc(L().statuses[order.status])}</span>` : 'Нове замовлення'}</h1>
      ${order ? `<div class="actions"><a class="btn primary" href="/admin/docs/${order.id}/" target="_blank" rel="noopener">Документи (PDF)</a></div>` : ''}
    </div>
    ${locked && order.status === 'shipped' ? '<div class="alert">Замовлення відвантажене: товари і ціни вже не змінюються. Серійні номери, оплату і коментар можна виправити.</div>' : ''}
    <div class="card">
      <h2 style="margin-top:0">Клієнт</h2>
      <div id="client-box">${c ? clientCard(c) : ''}</div>
      ${locked ? '' : `<div class="row" style="margin-top:8px">
        <div class="picker grow">${field(c ? 'Змінити клієнта' : 'Знайти клієнта', input('clientSearch', '', 'placeholder="Ім\'я, назва, телефон, код" autocomplete="off"'))}<div class="picker__list" id="client-results" hidden></div></div>
        <button class="btn" type="button" data-act="new-client">+ Новий клієнт</button>
      </div>
      <div id="new-client"></div>`}
    </div>
    <div class="card">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">Товари і послуги</h2>${field('Дата замовлення', `<input type="date" name="date" value="${esc(d.date)}"${locked ? ' disabled' : ''}>`)}</div>
      <div style="overflow-x:auto"><table class="list items" style="margin-top:10px"><thead><tr><th>Найменування</th><th>К-сть</th><th>Ціна, грн</th><th class="r">Сума</th><th>Гарантія, міс.</th><th>Серійні номери</th><th></th></tr></thead>
      <tbody id="items">${d.items.map((item, i) => itemRow(item, i, locked)).join('') || '<tr><td colspan="7" class="muted">Додайте товари зі складу нижче.</td></tr>'}</tbody></table></div>
      ${locked ? '' : `<div class="row" style="margin-top:10px">
        <div class="picker grow">${field('Додати товар або послугу', input('productSearch', '', 'placeholder="Почніть вводити назву" autocomplete="off"'))}<div class="picker__list" id="product-results" hidden></div></div>
        ${kits.length ? `${field('Або готовий комплект', select('kit', { '': '—', ...Object.fromEntries(kits.map((k) => [k.id, k.name])) }, ''))}<button class="btn" type="button" data-act="add-kit">Додати комплект</button>` : ''}
        <button class="btn" type="button" data-act="add-free">+ Довільний рядок</button>
      </div>`}
      <p class="totals" id="totals"></p>
    </div>
    <div class="card">
      <h2 style="margin-top:0">Оплата</h2>
      <div class="grid">
        ${field('Спосіб оплати', select('paymethod', L().payment, d.payment.method))}
        ${field('Передоплата, грн', input('prepaid', d.payment.prepaid || '', 'inputmode="decimal"'))}
        ${field('Примітка до оплати', input('paynote', d.payment.note, 'placeholder="Напр.: 20 000 на рахунок, решта готівкою"'))}
      </div>
      <p class="hint" id="prro-hint"></p>
      ${field('Коментар до замовлення (лише для вас)', `<textarea name="comment">${esc(d.comment)}</textarea>`)}
    </div>
    <div class="actions">
      ${order?.status === 'cancelled' ? '' : `<button class="btn primary" type="button" data-act="save-order">${order ? 'Зберегти зміни' : 'Створити замовлення'}</button>`}
      ${order ? statusButtons(order) : ''}
    </div>
    ${order && order.status !== 'cancelled' ? deliveryBlock(order) : ''}`;
  updateTotals();
  bindOrderEditor(order, locked);
}

function itemRow(item, i, locked) {
  const p = item.productId ? product(item.productId) : null;
  const short = p && p.trackStock && !locked && p.stock < item.qty;
  const dis = locked ? ' disabled' : '';
  return `<tr data-i="${i}">
    <td class="name"><input data-f="name" value="${esc(item.name)}"${dis}>${short ? `<div class="hint" style="color:var(--red)">На складі: ${p.stock} ${esc(p.unit)}</div>` : p && p.trackStock ? `<div class="hint">На складі: ${p.stock}</div>` : ''}</td>
    <td><input data-f="qty" value="${item.qty}" inputmode="decimal" style="width:70px"${dis}></td>
    <td><input data-f="price" value="${item.price}" inputmode="decimal" style="width:110px"${dis}></td>
    <td class="r" data-sum>${money(item.qty * item.price)}</td>
    <td><input data-f="warrantyMonths" value="${item.warrantyMonths ?? ''}" inputmode="numeric" style="width:70px"${dis}></td>
    <td><textarea data-f="serials" rows="1" placeholder="${p?.serialTracked ? 'Через кому' : ''}" style="min-width:160px">${esc(item.serials.join(', '))}</textarea></td>
    <td>${locked ? '' : `<button class="btn small danger" type="button" data-act="remove-item" data-i="${i}">✕</button>`}</td>
  </tr>`;
}

function updateTotals() {
  const d = S.draft;
  const total = round2(d.items.reduce((s, i) => s + round2(num(i.qty) * num(i.price)), 0));
  const vat = S.state.settings.company.vatPayer ? round2(total / 6) : 0;
  const prepaid = num(d.payment.prepaid);
  const el = document.getElementById('totals');
  if (el) el.innerHTML = `Разом: <b>${money(total)}</b>${vat ? ` (у т. ч. ПДВ ${money(vat)})` : ' без ПДВ'}${prepaid ? `<br>Передоплата ${money(prepaid)}, залишок ${money(Math.max(0, total - prepaid))}` : ''}`;
  const hint = document.getElementById('prro-hint');
  if (hint) hint.textContent = ['cash', 'card', 'mixed'].includes(d.payment.method) ? 'Нагадування: на готівку і картку потрібно видати фіскальний чек через РРО або ПРРО.' : d.payment.method === 'np_cod' ? 'Накладений платіж: суму підставлю в ТТН Нової Пошти.' : '';
}

function statusButtons(order) {
  const b = (status, text, cls = '') => `<button class="btn ${cls}" type="button" data-act="status" data-status="${status}">${text}</button>`;
  if (order.status === 'new') return b('paid', 'Позначити оплаченим') + b('shipped', 'Відвантажити (списати зі складу)') + b('cancelled', 'Скасувати', 'danger');
  if (order.status === 'paid') return b('shipped', 'Відвантажити (списати зі складу)') + b('new', 'Зняти позначку оплати') + b('cancelled', 'Скасувати', 'danger');
  if (order.status === 'shipped') return b('paid', 'Повернути товар на склад', 'danger');
  return '';
}

function bindOrderEditor(order, locked) {
  const d = S.draft;
  app.querySelector('#items').addEventListener('input', (event) => {
    const tr = event.target.closest('tr[data-i]');
    const f = event.target.dataset.f;
    if (!tr || !f) return;
    const item = d.items[Number(tr.dataset.i)];
    if (f === 'serials') item.serials = event.target.value.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    else if (f === 'name') item.name = event.target.value;
    else if (f === 'warrantyMonths') item.warrantyMonths = event.target.value === '' ? null : num(event.target.value);
    else item[f] = num(event.target.value);
    tr.querySelector('[data-sum]').textContent = money(num(item.qty) * num(item.price));
    updateTotals();
  });
  app.querySelector('[name=paymethod]').addEventListener('change', (e) => { d.payment.method = e.target.value; updateTotals(); });
  app.querySelector('[name=prepaid]').addEventListener('input', (e) => { d.payment.prepaid = num(e.target.value); updateTotals(); });
  app.querySelector('[name=paynote]').addEventListener('input', (e) => { d.payment.note = e.target.value; });
  app.querySelector('[name=comment]').addEventListener('input', (e) => { d.comment = e.target.value; });
  const dateInput = app.querySelector('[name=date]');
  if (dateInput) dateInput.addEventListener('change', (e) => { d.date = e.target.value; });

  const productSearch = app.querySelector('[name=productSearch]');
  if (productSearch) {
    const list = app.querySelector('#product-results');
    productSearch.addEventListener('input', () => {
      const q = productSearch.value.trim().toLowerCase();
      const found = q ? S.state.products.filter((p) => p.active && p.name.toLowerCase().includes(q)).slice(0, 15) : [];
      list.hidden = !found.length;
      list.innerHTML = found.map((p) => `<button type="button" data-pid="${p.id}">${esc(p.name)} <span class="muted">· ${money(p.price)}${p.trackStock ? ` · залишок ${p.stock}` : ''}</span></button>`).join('');
    });
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pid]');
      if (!btn) return;
      d.items.push(itemFromProduct(product(btn.dataset.pid)));
      renderOrderEditor(order);
    });
  }
  const clientSearch = app.querySelector('[name=clientSearch]');
  if (clientSearch) {
    const list = app.querySelector('#client-results');
    clientSearch.addEventListener('input', () => {
      const q = clientSearch.value.trim().toLowerCase();
      const digits = q.replace(/\D/g, '');
      const found = q ? S.state.clients.filter((c) => c.name.toLowerCase().includes(q) || (digits.length >= 3 && (String(c.phone).replace(/\D/g, '').includes(digits) || c.code.includes(digits)))).slice(0, 12) : [];
      list.hidden = !found.length;
      list.innerHTML = found.map((c) => `<button type="button" data-cid="${c.id}">${esc(c.name)} <span class="muted">· ${esc(L().clientTypes[c.type])} · ${esc(c.phone)}</span>${c.caution ? ' <span class="badge warn">Обережно</span>' : ''}</button>`).join('');
    });
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cid]');
      if (!btn) return;
      d.clientId = btn.dataset.cid;
      renderOrderEditor(order);
    });
  }
}

app.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const d = S.draft;
  const order = d?.id ? S.state.orders.find((o) => o.id === d.id) : null;
  if (act === 'remove-item') {
    d.items.splice(Number(btn.dataset.i), 1);
    renderOrderEditor(order);
  } else if (act === 'add-kit') {
    const kit = S.state.kits.find((k) => k.id === app.querySelector('[name=kit]').value);
    if (!kit) return;
    for (const line of kit.lines) {
      const p = product(line.productId);
      if (p) d.items.push(itemFromProduct(p, line.qty));
    }
    renderOrderEditor(order);
  } else if (act === 'add-free') {
    d.items.push({ productId: null, name: 'Нова позиція', unit: 'шт', qty: 1, price: 0, serials: [], warrantyMonths: null });
    renderOrderEditor(order);
  } else if (act === 'new-client') {
    app.querySelector('#new-client').innerHTML = clientForm({ type: 'person' }, { inline: true });
    bindClientForm(app.querySelector('#new-client form'), null, (created) => {
      d.clientId = created.id;
      renderOrderEditor(order);
    });
  } else if (act === 'save-order') {
    if (!d.clientId) return toast('Оберіть або додайте клієнта', true);
    const body = { clientId: d.clientId, date: d.date, items: d.items, payment: d.payment, comment: d.comment };
    const result = await run(() => (d.id ? api(`orders/${d.id}`, { method: 'PUT', body }) : api('orders', { method: 'POST', body })), d.id ? 'Збережено' : 'Замовлення створено');
    if (result) {
      S.draft = null;
      location.hash = `#/order/${result.result.id}`;
      if (d.id) route();
    }
  } else if (act === 'status') {
    const status = btn.dataset.status;
    const warn = { shipped: 'Відвантажити замовлення? Товари буде списано зі складу.', cancelled: 'Скасувати замовлення? Скасоване замовлення не можна відновити.', paid: order?.status === 'shipped' ? 'Повернути товари на склад і зняти відвантаження?' : null }[status];
    if (warn && !confirm(warn)) return;
    if (status === 'shipped' && order) {
      const missingSerials = order.items.filter((i) => product(i.productId)?.serialTracked && i.serials.length < i.qty);
      if (missingSerials.length && !confirm(`Не вказано серійні номери: ${missingSerials.map((i) => i.name).join(', ')}. Усе одно відвантажити?`)) return;
    }
    const result = await run(() => api(`orders/${d.id}/status`, { method: 'POST', body: { status } }), 'Статус змінено');
    if (result) {
      S.draft = null;
      route();
    }
  } else if (act in npActions) {
    await npActions[act](btn, order);
  } else if (act in otherActions) {
    await otherActions[act](btn);
  }
});

// ---------- Nova Poshta on the order page ----------

function deliveryBlock(order) {
  const npSet = S.state.settings.novaposhta.apiKeySet;
  const dlv = order.delivery;
  if (dlv?.number) {
    return `<div class="card" style="margin-top:14px"><h2 style="margin-top:0">Нова Пошта</h2>
      <p>ТТН <b>${esc(dlv.number)}</b> · ${esc(dlv.city)}, ${esc(dlv.warehouse)} · ${dlv.weight} кг, місць: ${dlv.seats}${dlv.codAmount ? ` · наложка ${money(dlv.codAmount)}` : ''}${dlv.cost ? ` · доставка ≈ ${money(dlv.cost)}` : ''}</p>
      <p>Статус: <b>${esc(dlv.status || '—')}</b>${dlv.estimatedDelivery ? ` · орієнтовна доставка ${esc(dlv.estimatedDelivery)}` : ''}</p>
      <div class="actions"><a class="btn primary" href="/admin/api/orders/${order.id}/label.pdf" target="_blank" rel="noopener">Наліпка 100×100 (PDF)</a>
      <button class="btn" type="button" data-act="np-status">Оновити статус</button>
      <button class="btn danger" type="button" data-act="np-forget">Прибрати ТТН із замовлення</button></div>
      <p class="hint">«Прибрати ТТН» лише очищає номер у програмі. Саму накладну, якщо треба, видаліть у кабінеті Нової Пошти.</p></div>`;
  }
  if (!npSet) return '<div class="card" style="margin-top:14px"><h2 style="margin-top:0">Нова Пошта</h2><p class="muted">Щоб створювати ТТН одним кліком, додайте API-ключ і відправника в <a href="#/settings">Налаштуваннях</a>.</p></div>';
  const total = orderTotal(order);
  const cod = order.payment.method === 'np_cod' ? Math.max(0, total - (order.payment.prepaid || 0)) : 0;
  return `<div class="card" style="margin-top:14px"><h2 style="margin-top:0">Нова Пошта: створити ТТН</h2>
    <form id="np-form"><div class="grid">
      ${field('Отримувач (ПІБ)', input('recipientName', order.client.type === 'tov' ? (order.client.director || '') : order.client.name))}
      ${field('Телефон отримувача', input('recipientPhone', order.client.phone))}
      <div class="picker">${field('Місто', input('city', '', 'placeholder="Почніть вводити" autocomplete="off"'))}<div class="picker__list" id="np-cities" hidden></div></div>
      ${field('Відділення', '<select name="warehouseRef" disabled><option value="">Спершу оберіть місто</option></select>')}
      ${field('Вага, кг', input('weight', '', 'inputmode="decimal" required'))}
      ${field('Місць', input('seats', 1, 'inputmode="numeric"'))}
      ${field('Довжина, см', input('length', '', 'inputmode="numeric"'))}
      ${field('Ширина, см', input('width', '', 'inputmode="numeric"'))}
      ${field('Висота, см', input('height', '', 'inputmode="numeric"'))}
      ${field('Оголошена вартість, грн', input('declaredCost', total, 'inputmode="decimal"'))}
      ${field('Накладений платіж, грн', input('codAmount', cod || '', 'inputmode="decimal" placeholder="0, якщо без наложки"'))}
      ${field('Доставку оплачує', select('payer', { Recipient: 'Отримувач', Sender: 'Відправник (ми)' }, 'Recipient'))}
    </div>
    <input type="hidden" name="cityRef"><input type="hidden" name="cityName">
    <p class="hint">Перевірте дані: ТТН одразу з'явиться у вашому кабінеті Нової Пошти.</p>
    <button class="btn primary" type="button" data-act="np-create">Створити ТТН</button></form></div>`;
}

let citySearchTimer = null;
document.addEventListener('input', (event) => {
  if (event.target.name !== 'city' || !event.target.closest('#np-form, #np-sender-form')) return;
  const form = event.target.closest('form');
  clearTimeout(citySearchTimer);
  const q = event.target.value.trim();
  const list = form.querySelector('.picker__list');
  if (q.length < 2) {
    list.hidden = true;
    return;
  }
  citySearchTimer = setTimeout(async () => {
    const data = await run(() => api(`np/cities?q=${encodeURIComponent(q)}`));
    if (!data) return;
    list.hidden = !data.cities.length;
    list.innerHTML = data.cities.map((c) => `<button type="button" data-city="${esc(c.ref)}" data-name="${esc(c.name)}">${esc(c.name)} <span class="muted">${esc(c.area)}</span></button>`).join('');
  }, 350);
});

document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-city]');
  if (!btn) return;
  const form = btn.closest('form');
  form.querySelector('[name=cityRef]').value = btn.dataset.city;
  form.querySelector('[name=cityName]').value = btn.dataset.name;
  form.querySelector('[name=city]').value = btn.dataset.name;
  btn.closest('.picker__list').hidden = true;
  const sel = form.querySelector('[name=warehouseRef]');
  sel.innerHTML = '<option value="">Завантаження…</option>';
  const data = await run(() => api(`np/warehouses?city=${encodeURIComponent(btn.dataset.city)}`));
  if (!data) return;
  sel.disabled = false;
  sel.innerHTML = `<option value="">Оберіть відділення</option>${data.warehouses.map((w) => `<option value="${esc(w.ref)}">${esc(w.name)}</option>`).join('')}`;
});

const npActions = {
  async 'np-create'(btn, order) {
    const form = document.getElementById('np-form');
    const data = formData(form);
    const sel = form.querySelector('[name=warehouseRef]');
    data.warehouseName = sel.selectedOptions[0]?.textContent || '';
    if (!data.cityRef || !data.warehouseRef) return toast('Оберіть місто і відділення', true);
    if (!num(data.weight)) return toast('Вкажіть вагу', true);
    btn.disabled = true;
    const result = await run(() => api(`orders/${order.id}/ttn`, { method: 'POST', body: data }), 'ТТН створено');
    btn.disabled = false;
    if (result) route();
  },
  async 'np-status'(btn, order) {
    const result = await run(() => api(`orders/${order.id}/ttn-status`, { method: 'POST' }), 'Статус оновлено');
    if (result) route();
  },
  async 'np-forget'(btn, order) {
    if (!confirm('Прибрати номер ТТН із замовлення? У кабінеті Нової Пошти накладна залишиться.')) return;
    const result = await run(() => api(`orders/${order.id}/ttn-forget`, { method: 'POST' }));
    if (result) route();
  },
};

// ---------- warehouse ----------

function pageStock() {
  app.innerHTML = `
    <div class="row" style="justify-content:space-between"><h1>Склад</h1>
      <div class="actions"><button class="btn" type="button" data-act="sync-catalog">Оновити з каталогу сайту</button><button class="btn primary" type="button" data-act="new-product">+ Новий товар</button></div></div>
    <div id="product-form"></div>
    <div class="row card">
      ${field('Пошук', input('q', '', 'placeholder="Назва"'), 'grow')}
      ${field('Категорія', select('cat', { '': 'Усі', ...CATEGORY }, ''))}
      ${check('instock', false, 'Лише в наявності')}
    </div>
    <div id="stock-table"></div>
    <h2>Останній рух складу</h2><div id="moves"></div>`;
  const draw = () => {
    const q = app.querySelector('[name=q]').value.trim().toLowerCase();
    const cat = app.querySelector('[name=cat]').value;
    const inStock = app.querySelector('[name=instock]').checked;
    const rows = S.state.products.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (!cat || p.category === cat) && (!inStock || p.stock > 0));
    app.querySelector('#stock-table').innerHTML = `<table class="list responsive"><thead><tr><th>Товар</th><th>Категорія</th><th class="r">Залишок</th><th class="r">Ціна</th><th class="r">На сайті</th><th></th></tr></thead><tbody>
      ${rows.map((p) => `<tr${p.active ? '' : ' style="opacity:.5"'}>
        <td>${esc(p.name)}${p.serialTracked ? ' <span class="badge">S/N</span>' : ''}${p.warrantyMonths ? ` <span class="muted">· гарантія ${p.warrantyMonths} міс.</span>` : ''}</td>
        <td>${esc(CATEGORY[p.category] || p.category)}</td>
        <td class="r">${p.trackStock ? `<b${p.stock < 0 ? ' style="color:var(--red)"' : ''}>${p.stock}</b> ${esc(p.unit)}` : '—'}</td>
        <td class="r">${money(p.price)}</td>
        <td class="r muted">${p.catalogPrice ? money(p.catalogPrice) : ''}</td>
        <td><div class="actions">${p.trackStock ? `<button class="btn small" type="button" data-act="stock-move" data-id="${p.id}">Прихід / списання</button>` : ''}<button class="btn small" type="button" data-act="edit-product" data-id="${p.id}">Змінити</button></div></td>
      </tr>`).join('')}</tbody></table>`;
  };
  ['q', 'cat', 'instock'].forEach((n) => app.querySelector(`[name=${n}]`).addEventListener(n === 'q' ? 'input' : 'change', draw));
  draw();
  const TYPES = { in: 'Надходження', out: 'Списання', adjust: 'Інвентаризація', sale: 'Продаж', return: 'Повернення' };
  const moves = [...S.state.movements].reverse().slice(0, 40);
  app.querySelector('#moves').innerHTML = moves.length ? `<table class="list"><thead><tr><th>Дата</th><th>Товар</th><th>Рух</th><th class="r">К-сть</th><th>Примітка</th></tr></thead><tbody>
    ${moves.map((m) => `<tr><td>${shortDate(m.date)}</td><td>${esc(product(m.productId)?.name || '')}</td><td>${TYPES[m.type] || m.type}</td><td class="r">${m.qty > 0 ? '+' : ''}${m.qty}</td><td>${esc(m.note)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Руху ще не було. Внесіть надходження кнопкою «Прихід / списання».</p>';
}

function productForm(p) {
  return `<form class="card" id="pform"><h2 style="margin-top:0">${p.id ? 'Змінити товар' : 'Новий товар'}</h2><div class="grid">
    ${field('Назва', input('name', p.name, 'required'))}
    ${field('Категорія', select('category', CATEGORY, p.category || 'other'))}
    ${field('Одиниця', input('unit', p.unit || 'шт'))}
    ${field('Ціна, грн', input('price', p.price ?? '', 'inputmode="decimal"'))}
    ${field('Гарантія, міс.', input('warrantyMonths', p.warrantyMonths ?? '', 'inputmode="numeric"'))}
  </div><div class="row" style="margin:10px 0">
    ${check('trackStock', p.trackStock ?? true, 'Вести залишок (вимкніть для послуг)')}
    ${check('serialTracked', p.serialTracked, 'Має серійний номер')}
    ${check('active', p.active ?? true, 'Показувати при додаванні в замовлення')}
  </div><div class="actions"><button class="btn primary" type="submit">Зберегти</button><button class="btn" type="button" data-act="close-form">Закрити</button></div></form>`;
}

function stockForm(p) {
  return `<form class="card" id="sform"><h2 style="margin-top:0">${esc(p.name)}</h2><p class="muted">Зараз на складі: ${p.stock} ${esc(p.unit)}</p><div class="grid">
    ${field('Що робимо', select('type', { in: 'Надходження (+)', out: 'Списання (−)', set: 'Інвентаризація: фактичний залишок' }, 'in'))}
    ${field('Кількість', input('qty', '', 'inputmode="decimal" required'))}
    ${field('Дата', `<input type="date" name="date" value="${today()}">`)}
    ${field('Примітка', input('note', '', 'placeholder="Постачальник, причина"'))}
  </div><div class="actions" style="margin-top:10px"><button class="btn primary" type="submit">Внести</button><button class="btn" type="button" data-act="close-form">Закрити</button></div></form>`;
}

const otherActions = {
  async 'sync-catalog'() {
    const result = await run(() => api('products/sync', { method: 'POST' }));
    if (result) {
      toast(result.result ? `Додано позицій: ${result.result}` : 'Нових товарів у каталозі немає, ціни сайту оновлено');
      pageStock();
    }
  },
  'new-product'() { showProductForm({}); },
  'edit-product'(btn) { showProductForm(product(btn.dataset.id)); },
  'stock-move'(btn) {
    const p = product(btn.dataset.id);
    const box = app.querySelector('#product-form');
    box.innerHTML = stockForm(p);
    box.scrollIntoView({ behavior: 'smooth' });
    box.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const result = await run(() => api('stock', { method: 'POST', body: { productId: p.id, ...formData(e.target) } }), 'Внесено');
      if (result) pageStock();
    });
  },
  'close-form'(btn) { btn.closest('form').remove(); },
  async 'service-done'(btn) {
    const result = await run(() => api(`orders/${btn.dataset.order}/service`, { method: 'POST', body: { itemIndex: Number(btn.dataset.item), done: btn.dataset.done === '1' } }), 'Збережено');
    if (result) pageWarranty();
  },
  async 'np-sender'() { await loadNpSender(); },
  'calc-add-custom'() {
    S.calc.custom.push({ name: '', watts: 0, qty: 1, duty: 100 });
    pageCalc();
  },
  'calc-remove-custom'(btn) {
    S.calc.custom.splice(Number(btn.dataset.i), 1);
    pageCalc();
  },
  'calc-order'(btn) { calcToOrder(Number(btn.dataset.i)); },
  'stats-period'(btn) {
    S.statsPeriod = periodFor(btn.dataset.period);
    pageStats();
  },
};

function showProductForm(p) {
  const box = app.querySelector('#product-form');
  box.innerHTML = productForm(p);
  box.scrollIntoView({ behavior: 'smooth' });
  box.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = formData(e.target);
    const result = await run(() => (p.id ? api(`products/${p.id}`, { method: 'PUT', body }) : api('products', { method: 'POST', body })), 'Збережено');
    if (result) pageStock();
  });
}

// ---------- clients ----------

function clientStats(c) {
  const orders = S.state.orders.filter((o) => o.clientId === c.id && o.status !== 'cancelled');
  return { count: orders.length, total: orders.reduce((s, o) => s + orderTotal(o), 0), last: orders.map((o) => o.date).sort().pop() };
}

function pageClients() {
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>Клієнти</h1><a class="btn primary" href="#/client/new">+ Новий клієнт</a></div>
    <div class="row card">${field('Пошук', input('q', '', 'placeholder="Ім\'я, назва, телефон, код"'), 'grow')}${field('Тип', select('type', { '': 'Усі', ...L().clientTypes }, ''))}${check('caution', false, 'Лише з позначкою «Обережно»')}</div>
    <div id="clients-table"></div>`;
  const draw = () => {
    const q = app.querySelector('[name=q]').value.trim().toLowerCase();
    const type = app.querySelector('[name=type]').value;
    const caution = app.querySelector('[name=caution]').checked;
    const rows = S.state.clients.filter((c) => (!type || c.type === type) && (!caution || c.caution)
      && (!q || [c.name, c.phone, c.code, c.email].join(' ').toLowerCase().includes(q)));
    app.querySelector('#clients-table').innerHTML = rows.length ? `<table class="list responsive"><thead><tr><th>Клієнт</th><th>Тип</th><th>Телефон</th><th class="r">Замовлень</th><th class="r">Сума</th><th>Останнє</th></tr></thead><tbody>
      ${rows.map((c) => {
        const st = clientStats(c);
        return `<tr class="click" data-href="#/client/${c.id}"><td><b>${esc(c.name)}</b> ${c.caution ? '<span class="badge warn">Обережно</span>' : ''}</td><td>${esc(L().clientTypes[c.type])}</td><td>${esc(c.phone)}</td><td class="r">${st.count}</td><td class="r">${money(st.total)}</td><td>${shortDate(st.last)}</td></tr>`;
      }).join('')}</tbody></table>` : '<p class="muted">Клієнтів ще немає.</p>';
  };
  ['q', 'type', 'caution'].forEach((n) => app.querySelector(`[name=${n}]`).addEventListener(n === 'q' ? 'input' : 'change', draw));
  draw();
}

function clientForm(c, { inline = false } = {}) {
  const type = c.type || 'person';
  const codeLabel = type === 'tov' ? 'Код ЄДРПОУ' : 'РНОКПП (ідентифікаційний код)';
  return `<form class="${inline ? '' : 'card'}" id="cform">
    <div class="grid">
      ${field('Тип клієнта', select('type', L().clientTypes, type))}
      ${field(type === 'tov' ? 'Назва (ТОВ «…»)' : 'ПІБ', input('name', c.name, 'required'))}
      ${field('Телефон', input('phone', c.phone, 'inputmode="tel"'))}
      ${field('Email', input('email', c.email, 'inputmode="email"'))}
      ${field(codeLabel, input('code', c.code, 'inputmode="numeric"'))}
      ${field('Адреса', input('address', c.address))}
      ${type !== 'person' ? field('IBAN', input('iban', c.iban)) + field('Банк', input('bank', c.bank)) + field('Система оподаткування', input('taxation', c.taxation, 'placeholder="Напр.: платник єдиного податку 3 групи"')) : ''}
      ${type === 'tov' ? field('Директор (ПІБ)', input('director', c.director)) + field('Діє на підставі', input('basis', c.basis || 'Статуту')) : ''}
    </div>
    <div id="dupes"></div>
    <h2>Лише для вас</h2>
    <p class="hint">Не друкується в документах. Пишіть факти, наприклад «двічі не забрав оплачене», а не оцінки людини.</p>
    ${field('Внутрішній коментар', `<textarea name="note">${esc(c.note || '')}</textarea>`)}
    <div style="margin:8px 0">${check('caution', c.caution, 'Позначка «Обережно»: показувати попередження в замовленнях')}</div>
    <div class="actions"><button class="btn primary" type="submit">Зберегти клієнта</button>${inline ? '<button class="btn" type="button" data-act="close-form">Закрити</button>' : ''}</div>
  </form>`;
}

// Saves the client after checking for the same phone, code or email; onSaved gets the saved client
function bindClientForm(form, existing, onSaved) {
  form.querySelector('[name=type]').addEventListener('change', (e) => {
    const data = { ...existing, ...formData(form), type: e.target.value };
    const holder = form.parentElement;
    const inline = !form.classList.contains('card');
    holder.innerHTML = clientForm(data, { inline });
    bindClientForm(holder.querySelector('form'), existing, onSaved);
  });
  let confirmedDuplicates = false;
  const checkDupes = async () => {
    const data = formData(form);
    if (!data.phone && !data.code && !data.email) return [];
    const result = await run(() => api('clients/duplicates', { method: 'POST', body: { ...data, id: existing?.id } }));
    const dupes = result?.duplicates || [];
    form.querySelector('#dupes').innerHTML = dupes.length ? `<div class="alert${dupes.some((x) => x.caution) ? ' bad' : ''}" style="margin-top:10px">Схоже, цей клієнт уже є: ${dupes.map((x) => `<a href="#/client/${x.id}">${esc(x.name)}</a> (збіг: ${x.matches.join(', ')})${x.caution ? ' <span class="badge warn">Обережно</span>' : ''}${!existing ? ` <button class="btn small" type="button" data-pick="${x.id}">Обрати його</button>` : ''}`).join('; ')}</div>` : '';
    form.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => onSaved(client(b.dataset.pick))));
    return dupes;
  };
  ['phone', 'code', 'email'].forEach((n) => form.querySelector(`[name=${n}]`)?.addEventListener('change', () => { confirmedDuplicates = false; checkDupes(); }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!existing && !confirmedDuplicates) {
      const dupes = await checkDupes();
      if (dupes.length) {
        confirmedDuplicates = true;
        toast('Такий клієнт, схоже, уже є. Оберіть його або натисніть «Зберегти» ще раз, щоб створити нового.', true);
        return;
      }
    }
    const body = formData(form);
    const result = await run(() => (existing?.id ? api(`clients/${existing.id}`, { method: 'PUT', body }) : api('clients', { method: 'POST', body })), 'Клієнта збережено');
    if (result) onSaved(result.result);
  });
}

function pageClient(id) {
  const c = id === 'new' ? null : client(id);
  if (id !== 'new' && !c) {
    app.innerHTML = '<div class="alert bad">Клієнта не знайдено.</div>';
    return;
  }
  const orders = c ? S.state.orders.filter((o) => o.clientId === c.id).reverse() : [];
  const st = c ? clientStats(c) : null;
  app.innerHTML = `<h1>${c ? esc(c.name) : 'Новий клієнт'} ${c?.caution ? '<span class="badge warn">Обережно</span>' : ''}</h1>
    ${c ? `<p class="muted">${st.count} замовл. на ${money(st.total)}${st.last ? `, останнє ${shortDate(st.last)}` : ''}</p>` : ''}
    <div id="client-form-box">${clientForm(c || { type: 'person' })}</div>
    ${c ? `<div class="actions" style="margin:6px 0 4px"><button class="btn primary" type="button" data-act="order-for-client" data-id="${c.id}">+ Замовлення для клієнта</button></div>
    <h2>Історія замовлень</h2>
    ${orders.length ? `<table class="list"><thead><tr><th>№</th><th>Дата</th><th>Товари</th><th class="r">Сума</th><th>Статус</th></tr></thead><tbody>
      ${orders.map((o) => `<tr class="click" data-href="#/order/${o.id}"><td><b>${esc(o.number)}</b></td><td>${shortDate(o.date)}</td><td>${o.items.map((i) => esc(i.name)).join('<br>')}</td><td class="r">${money(orderTotal(o))}</td><td><span class="badge ${o.status}">${esc(L().statuses[o.status])}</span></td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">Замовлень ще немає.</p>'}` : ''}`;
  bindClientForm(app.querySelector('#cform'), c, (saved) => {
    if (c) pageClient(saved.id);
    else location.hash = `#/client/${saved.id}`;
  });
}

otherActions['order-for-client'] = (btn) => {
  S.draft = { ...blankDraft(), clientId: btn.dataset.id };
  location.hash = '#/new';
};

// ---------- warranty and service ----------

async function pageWarranty() {
  app.innerHTML = '<h1>Гарантія і сервіс</h1><p class="muted">Завантаження…</p>';
  const data = await run(() => api('warranty'));
  if (!data) return;
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const t = today();
  const filter = S.warrantyFilter || 'due';
  const rows = data.rows.filter((r) => filter === 'all' || (filter === 'due' && !r.serviceDoneAt && r.serviceDue <= soon) || (filter === 'done' && r.serviceDoneAt));
  const tab = (key, text) => `<button class="btn${filter === key ? ' on' : ''}" type="button" data-wfilter="${key}">${text}</button>`;
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>Гарантія і сервіс</h1><a class="btn" href="/admin/api/export/warranty.csv">Завантажити таблицею</a></div>
    <p class="muted">Сервіс рекомендуємо через ${S.state.settings.documents.serviceAfterMonths} міс. після продажу. Клієнтам програма нічого сама не надсилає: тут список, кому зателефонувати.</p>
    <div class="tabs">${tab('due', 'Час на сервіс (30 днів і прострочені)')}${tab('all', 'Усе обладнання')}${tab('done', 'Сервіс зроблено')}</div>
    ${rows.length ? `<table class="list responsive"><thead><tr><th>Клієнт</th><th>Обладнання</th><th>Серійні номери</th><th>Продано</th><th>Гарантія до</th><th>Сервіс</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr>
      <td><a href="#/client/${r.clientId}">${esc(r.clientName)}</a><div class="muted">${esc(r.clientPhone || '')}</div></td>
      <td>${esc(r.name)} <a class="muted" href="#/order/${r.orderId}">${esc(r.orderNumber)}</a></td>
      <td>${r.serials.map(esc).join('<br>') || '<span class="muted">—</span>'}</td>
      <td>${shortDate(r.soldAt)}</td>
      <td>${r.warrantyUntil ? `${shortDate(r.warrantyUntil)}${r.warrantyUntil < t ? ' <span class="muted">(закінчилась)</span>' : ''}` : '—'}</td>
      <td>${r.serviceDoneAt ? `зроблено ${shortDate(r.serviceDoneAt)}` : `${shortDate(r.serviceDue)}${r.serviceDue < t ? ' <span class="badge warn">прострочено</span>' : ''}`}</td>
      <td>${r.serviceDoneAt ? `<button class="btn small" type="button" data-act="service-done" data-order="${r.orderId}" data-item="${r.itemIndex}" data-done="0">Скасувати</button>` : `<button class="btn small" type="button" data-act="service-done" data-order="${r.orderId}" data-item="${r.itemIndex}" data-done="1">Сервіс зроблено</button>`}</td>
    </tr>`).join('')}</tbody></table>` : '<p class="muted">Тут поки порожньо. Обладнання з\'являється після відвантаження замовлення.</p>'}`;
  app.querySelectorAll('[data-wfilter]').forEach((b) => b.addEventListener('click', () => {
    S.warrantyFilter = b.dataset.wfilter;
    pageWarranty();
  }));
}

// ---------- calculator ----------
// The same appliance list and rules as the calculator on the site, plus any other appliance by its power

const APPLIANCES = [
  { id: 'router', name: 'Роутер і оптичний термінал', watts: 20, duty: 1, surge: 1, qty: 1 },
  { id: 'lights', name: 'LED-освітлення, 5 ламп', watts: 50, duty: 1, surge: 1, qty: 1 },
  { id: 'fridge', name: 'Холодильник', watts: 150, duty: 0.4, surge: 10, qty: 1 },
  { id: 'laptop', name: 'Ноутбук', watts: 65, duty: 1, surge: 1, qty: 1 },
  { id: 'phones', name: 'Зарядка телефонів', watts: 20, duty: 0.5, surge: 1, qty: 1 },
  { id: 'tv', name: 'Телевізор', watts: 100, duty: 1, surge: 1, qty: 0 },
  { id: 'boiler', name: 'Газовий котел з насосом', watts: 120, duty: 1, surge: 2, qty: 0 },
  { id: 'pc', name: "Комп'ютер з монітором", watts: 300, duty: 1, surge: 1, qty: 0 },
  { id: 'microwave', name: 'Мікрохвильовка', watts: 1200, duty: 0.05, surge: 1, qty: 0 },
  { id: 'kettle', name: 'Електрочайник', watts: 2000, duty: 0.03, surge: 1, qty: 0 },
  { id: 'washer', name: 'Пральна машина', watts: 2000, duty: 0.15, surge: 1.5, qty: 0 },
  { id: 'well-pump', name: 'Насос свердловини', watts: 1100, duty: 0.1, surge: 3, qty: 0 },
  { id: 'water-heater', name: 'Бойлер', watts: 2000, duty: 0.3, surge: 1, qty: 0 },
  { id: 'ac', name: 'Кондиціонер / тепловий насос', watts: 1200, duty: 0.5, surge: 2, qty: 0 },
  { id: 'pos', name: 'Каса і термінал', watts: 60, duty: 1, surge: 1, qty: 0 },
  { id: 'showcase', name: 'Холодильна вітрина', watts: 400, duty: 0.5, surge: 5, qty: 0 },
];
const INVERTER_HEADROOM = 1.25;
const INVERTER_SURGE_FACTOR = 2;
const BATTERY_USABLE_SHARE = 0.9;
const INVERTER_EFFICIENCY = 0.92;

function calcNeeds() {
  const c = S.calc;
  const selected = [
    ...APPLIANCES.filter((a) => c.qty[a.id] > 0).map((a) => ({ ...a, qty: c.qty[a.id] })),
    ...c.custom.filter((a) => a.watts > 0 && a.qty > 0).map((a) => ({ name: a.name || 'Інший прилад', watts: a.watts, qty: a.qty, duty: Math.min(100, Math.max(1, a.duty || 100)) / 100, surge: a.surge ? 3 : 1 })),
  ];
  const runningW = selected.reduce((s, a) => s + a.watts * a.qty, 0);
  const surgeExtraW = selected.reduce((m, a) => Math.max(m, a.watts * (a.surge - 1)), 0);
  const peakW = runningW + surgeExtraW;
  const averageW = selected.reduce((s, a) => s + a.watts * a.qty * a.duty, 0);
  const loadKw = Math.max(runningW * INVERTER_HEADROOM, peakW / INVERTER_SURGE_FACTOR) / 1000;
  const requiredKw = c.phases === 1 ? Math.max(loadKw, S.state.calc.minHomeInverterKw || 0) : loadKw;
  const batteryKwh = (averageW * c.hours) / (BATTERY_USABLE_SHARE * INVERTER_EFFICIENCY) / 1000;
  return { selected, runningW, peakW, averageW, requiredKw, batteryKwh };
}

// Up to three systems from the warehouse: an inverter with enough power and 48 V batteries for the hours, in-stock items first
function calcOptions(needs) {
  const ps = S.state.products.filter((p) => p.active && p.price > 0);
  const inverters = ps.filter((p) => ['inverter', 'commercial'].includes(p.category) && p.specs?.powerKw >= needs.requiredKw && (p.specs?.phases || 1) === S.calc.phases && (!p.specs.batteryVoltage || p.specs.batteryVoltage === 48))
    .sort((a, b) => (b.stock > 0) - (a.stock > 0) || a.price - b.price).slice(0, 3);
  const batteries = ps.filter((p) => p.category === 'battery' && p.specs?.capacityKwh && (!p.specs.batteryVoltage || p.specs.batteryVoltage === 48));
  return inverters.map((inv) => {
    const options = batteries.map((b) => {
      const count = Math.max(1, Math.ceil(needs.batteryKwh / b.specs.capacityKwh));
      return { battery: b, count, total: b.price * count, enough: b.stock >= count };
    }).filter((o) => o.count <= 16);
    const same = options.filter((o) => o.battery.specs.brand === inv.specs.brand);
    const pick = (same.length ? same : options).sort((a, b) => (b.enough - a.enough) || a.total - b.total)[0];
    if (!pick) return null;
    const runtime = needs.averageW > 0 ? (pick.battery.specs.capacityKwh * pick.count * 1000 * BATTERY_USABLE_SHARE * INVERTER_EFFICIENCY) / needs.averageW : 0;
    return { inverter: inv, ...pick, runtime, price: inv.price + pick.total };
  }).filter(Boolean);
}

function pageCalc() {
  if (!S.calc) S.calc = { qty: Object.fromEntries(APPLIANCES.map((a) => [a.id, a.qty])), custom: [], hours: 4, phases: 1, mounting: true, installation: true };
  const c = S.calc;
  const needs = calcNeeds();
  const options = calcOptions(needs);
  S.calcOptions = options;
  const kw = (v) => `${v.toLocaleString('uk-UA', { maximumFractionDigits: 1 })}`;
  app.innerHTML = `<h1>Калькулятор системи</h1>
    <div class="card"><div class="grid">
      ${field('Відключення, годин', input('hours', c.hours, 'inputmode="decimal"'))}
      ${field('Фази', select('phases', { 1: '1 фаза', 3: '3 фази' }, c.phases))}
    </div></div>
    <div class="card"><h2 style="margin-top:0">Прилади</h2>
      <table class="list"><thead><tr><th>Прилад</th><th class="r">Потужність</th><th>Кількість</th></tr></thead><tbody>
      ${APPLIANCES.map((a) => `<tr><td>${esc(a.name)}</td><td class="r">${a.watts} Вт</td><td><input data-app="${a.id}" value="${c.qty[a.id]}" inputmode="numeric" style="width:70px"></td></tr>`).join('')}
      </tbody></table>
      <h2>Інші прилади</h2>
      ${c.custom.map((a, i) => `<div class="row" data-custom="${i}" style="margin-bottom:8px">
        ${field('Назва', `<input data-cf="name" value="${esc(a.name)}" placeholder="Напр.: циркуляційний насос">`, 'grow')}
        ${field('Потужність, Вт', `<input data-cf="watts" value="${a.watts || ''}" inputmode="numeric" style="width:110px">`)}
        ${field('Кількість', `<input data-cf="qty" value="${a.qty}" inputmode="numeric" style="width:80px">`)}
        ${field('Працює % часу', `<input data-cf="duty" value="${a.duty}" inputmode="numeric" style="width:90px">`)}
        <label class="check"><input type="checkbox" data-cf="surge"${a.surge ? ' checked' : ''}> Має двигун (пусковий струм)</label>
        <button class="btn small danger" type="button" data-act="calc-remove-custom" data-i="${i}">✕</button></div>`).join('')}
      <button class="btn" type="button" data-act="calc-add-custom">+ Інший прилад</button>
    </div>
    <div class="card"><h2 style="margin-top:0">Результат</h2>
      <div class="grid">
        <div><div class="muted">Одночасне навантаження</div><div class="stat">${kw(needs.runningW / 1000)} кВт</div></div>
        <div><div class="muted">Пікова потужність</div><div class="stat">${kw(needs.peakW / 1000)} кВт</div></div>
        <div><div class="muted">Інвертор від</div><div class="stat">${kw(needs.requiredKw)} кВт</div></div>
        <div><div class="muted">Батарея від</div><div class="stat">${kw(needs.batteryKwh)} кВт·год</div></div>
      </div>
      <div class="row" style="margin:12px 0">${check('mounting', c.mounting, 'Додати монтажний набір')}${check('installation', c.installation, 'Додати монтаж')}</div>
      ${options.length ? options.map((o, i) => `<div class="card" style="background:#fff">
        <b>${esc(o.inverter.name)}</b> ${o.inverter.stock > 0 ? '<span class="badge shipped">є на складі</span>' : '<span class="badge">під замовлення</span>'}<br>
        ${o.count} × ${esc(o.battery.name)} (${kw(o.battery.specs.capacityKwh * o.count)} кВт·год) ${o.enough ? '<span class="badge shipped">є на складі</span>' : '<span class="badge">не вистачає на складі</span>'}<br>
        <span class="muted">Вистачить приблизно на ${kw(o.runtime)} год при середньому навантаженні ${Math.round(needs.averageW)} Вт.</span>
        <div class="row" style="justify-content:space-between;margin-top:8px"><b>${money(o.price)} за обладнання</b><button class="btn primary" type="button" data-act="calc-order" data-i="${i}">Створити замовлення</button></div>
      </div>`).join('') : `<p class="muted">На складі немає інвертора ${c.phases === 3 ? 'на 3 фази ' : ''}від ${kw(needs.requiredKw)} кВт з батареями 48 В. Перевірте ціни й характеристики на сторінці «Склад».</p>`}
      <p class="hint">Розрахунок орієнтовний, за тими самими правилами, що й калькулятор на сайті.</p>
    </div>`;
  app.querySelector('[name=hours]').addEventListener('change', (e) => { c.hours = Math.max(0.5, num(e.target.value) || 4); pageCalc(); });
  app.querySelector('[name=phases]').addEventListener('change', (e) => { c.phases = Number(e.target.value); pageCalc(); });
  app.querySelector('[name=mounting]').addEventListener('change', (e) => { c.mounting = e.target.checked; });
  app.querySelector('[name=installation]').addEventListener('change', (e) => { c.installation = e.target.checked; });
  app.querySelectorAll('[data-app]').forEach((el) => el.addEventListener('change', () => { c.qty[el.dataset.app] = Math.max(0, Math.round(num(el.value))); pageCalc(); }));
  app.querySelectorAll('[data-custom]').forEach((row) => row.addEventListener('change', (e) => {
    const a = c.custom[Number(row.dataset.custom)];
    const f = e.target.dataset.cf;
    if (f === 'name') a.name = e.target.value;
    else if (f === 'surge') a.surge = e.target.checked;
    else a[f] = Math.max(0, num(e.target.value));
    pageCalc();
  }));
}

function calcToOrder(i) {
  const o = S.calcOptions[i];
  if (!o) return;
  const items = [itemFromProduct(o.inverter, 1), itemFromProduct(o.battery, o.count)];
  const mounting = product(S.calc.phases === 3 ? 'svc-mounting-three' : 'svc-mounting-single');
  if (S.calc.mounting && mounting) items.push(itemFromProduct(mounting, 1));
  const install = product('svc-installation');
  if (S.calc.installation && install) items.push(itemFromProduct(install, 1));
  S.draft = { ...blankDraft(), items };
  location.hash = '#/new';
}

// ---------- statistics ----------

function periodFor(key) {
  const t = today();
  const [y, m] = t.split('-').map(Number);
  const iso = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  if (key === 'month') return { key, from: iso(y, m, 1), to: t };
  if (key === 'prev') {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    return { key, from: iso(py, pm, 1), to: iso(py, pm, lastDay(py, pm)) };
  }
  if (key === 'quarter') {
    const qm = Math.floor((m - 1) / 3) * 3 + 1;
    return { key, from: iso(y, qm, 1), to: t };
  }
  if (key === 'year') return { key, from: iso(y, 1, 1), to: t };
  return { key: 'all', from: '', to: '' };
}

async function pageStats() {
  if (!S.statsPeriod) S.statsPeriod = periodFor('month');
  const p = S.statsPeriod;
  const qs = `from=${p.from}&to=${p.to}`;
  app.innerHTML = '<h1>Статистика</h1><p class="muted">Завантаження…</p>';
  const s = await run(() => api(`stats?${qs}`));
  if (!s) return;
  const tab = (key, text) => `<button class="btn${p.key === key ? ' on' : ''}" type="button" data-act="stats-period" data-period="${key}">${text}</button>`;
  const max = Math.max(1, ...s.byMonth.map((m) => m.revenue));
  const MONTHS = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
  app.innerHTML = `<h1>Статистика</h1>
    <div class="tabs">${tab('month', 'Цей місяць')}${tab('prev', 'Минулий місяць')}${tab('quarter', 'Квартал')}${tab('year', 'Рік')}${tab('all', 'Увесь час')}
      <span class="row" style="gap:6px"><input type="date" name="from" value="${p.from}" style="width:auto"> — <input type="date" name="to" value="${p.to}" style="width:auto"><button class="btn" type="button" id="custom-period">Показати</button></span></div>
    <p class="muted">Рахуються оплачені й відвантажені замовлення за датою замовлення.</p>
    <div class="grid">
      <div class="card"><div class="muted">Виручка</div><div class="stat">${money(s.revenue)}</div></div>
      <div class="card"><div class="muted">Замовлень</div><div class="stat">${s.orders}</div></div>
      <div class="card"><div class="muted">Середній чек</div><div class="stat">${money(s.averageCheck)}</div></div>
      <div class="card"><div class="muted">Товар на складі за цінами програми</div><div class="stat">${money(s.stockValue)}</div></div>
    </div>
    <div class="card"><h2 style="margin-top:0">Виручка по місяцях</h2>${s.byMonth.length ? `<div class="bars">${s.byMonth.map((m) => {
      const [yy, mm] = m.month.split('-');
      return `<div class="bar"><span>${MONTHS[Number(mm) - 1]} ${yy}</span><div class="bar__fill" style="width:${(m.revenue / max) * 100}%"></div><span class="r">${money(m.revenue)} · ${m.orders}</span></div>`;
    }).join('')}</div>` : '<p class="muted">Немає продажів за цей період.</p>'}</div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
      <div class="card"><h2 style="margin-top:0">Топ товарів</h2>${miniTable(s.topProducts, [['name', 'Товар'], ['qty', 'К-сть', 'r'], ['revenue', 'Сума', 'r', money]])}</div>
      <div class="card"><h2 style="margin-top:0">Топ клієнтів</h2>${miniTable(s.topClients, [['name', 'Клієнт'], ['orders', 'Замовл.', 'r'], ['revenue', 'Сума', 'r', money]])}</div>
      <div class="card"><h2 style="margin-top:0">Способи оплати</h2>${miniTable(s.byPayment, [['label', 'Оплата'], ['orders', 'Замовл.', 'r'], ['revenue', 'Сума', 'r', money]])}</div>
      <div class="card"><h2 style="margin-top:0">Рух складу</h2>${miniTable(s.stockMovement, [['name', 'Товар'], ['in', 'Прихід', 'r'], ['out', 'Розхід', 'r'], ['stock', 'Зараз', 'r']])}</div>
    </div>
    <div class="actions"><a class="btn" href="/admin/api/export/orders.csv?${qs}">Замовлення таблицею</a><a class="btn" href="/admin/api/export/movements.csv?${qs}">Рух складу таблицею</a><a class="btn" href="/admin/api/export/stock.csv">Залишки таблицею</a></div>`;
  app.querySelector('#custom-period').addEventListener('click', () => {
    S.statsPeriod = { key: 'custom', from: app.querySelector('[name=from]').value, to: app.querySelector('[name=to]').value };
    pageStats();
  });
}

function miniTable(rows, cols) {
  if (!rows.length) return '<p class="muted">Немає даних.</p>';
  return `<table class="list"><thead><tr>${cols.map(([, t, cls]) => `<th class="${cls || ''}">${t}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r) => `<tr>${cols.map(([k, , cls, fmt]) => `<td class="${cls || ''}">${fmt ? fmt(r[k]) : esc(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

// ---------- settings ----------

function pageSettings() {
  const s = S.state.settings;
  const c = s.company;
  const d = s.documents;
  const n = s.novaposhta;
  app.innerHTML = `<h1>Налаштування</h1>
    <form class="card" id="company-form"><h2 style="margin-top:0">Реквізити компанії</h2>
      <p class="hint">Друкуються в усіх документах. Можна змінити будь-коли: нові документи підхоплять зміни.</p>
      <div class="grid">
        ${field('Назва', input('name', c.name, 'placeholder="ТОВ «СВІТЛО ОН»"'))}
        ${field('Код ЄДРПОУ', input('edrpou', c.edrpou, 'inputmode="numeric"'))}
        ${field('Юридична адреса', input('address', c.address))}
        ${field('IBAN', input('iban', c.iban, 'placeholder="UA…"'))}
        ${field('Банк', input('bank', c.bank))}
        ${field('Система оподаткування', input('taxation', c.taxation, 'placeholder="платник єдиного податку 3 групи"'))}
        ${field('Телефон', input('phone', c.phone))}
        ${field('Email', input('email', c.email))}
        ${field('Посада підписанта', input('directorPosition', c.directorPosition))}
        ${field('Підписант (ПІБ)', input('director', c.director))}
        ${field('Діє на підставі', input('basis', c.basis))}
        ${field('ІПН (для платника ПДВ)', input('ipn', c.ipn))}
      </div>
      <div style="margin:10px 0">${check('vatPayer', c.vatPayer, 'Платник ПДВ (ціни з ПДВ 20%)')}</div>
      <div class="actions"><button class="btn primary" type="submit">Зберегти реквізити</button>${!c.name ? '<button class="btn" type="button" id="from-site">Підставити з блоку «Про компанію» на сайті</button>' : ''}</div>
    </form>
    <form class="card" id="docs-form"><h2 style="margin-top:0">Документи, гарантія і відгуки</h2><div class="grid">
      ${field('Місто складання документів', input('city', d.city))}
      ${field('Рахунок дійсний, днів', input('invoiceValidDays', d.invoiceValidDays, 'inputmode="numeric"'))}
      ${field('Гарантія за замовчуванням, міс.', input('defaultWarrantyMonths', d.defaultWarrantyMonths, 'inputmode="numeric"'))}
      ${field('Сервіс через, міс.', input('serviceAfterMonths', d.serviceAfterMonths, 'inputmode="numeric"'))}
      ${field('Строк передання товару (у договорі)', input('deliveryTerm', d.deliveryTerm))}
      ${field('Посилання на відгуки в Google (для QR-коду)', input('googleReviewUrl', d.googleReviewUrl, 'placeholder="https://g.page/r/…/review"'))}
    </div><p class="hint">Посилання на відгук є в Google Business Profile: «Попросити відгуки». Поки його немає, QR-код не друкується.</p>
    <button class="btn primary" type="submit">Зберегти</button></form>
    <form class="card" id="np-sender-form"><h2 style="margin-top:0">Нова Пошта</h2>
      <p class="hint">API-ключ створюється в бізнес-кабінеті Нової Пошти: Налаштування → Безпека → API-ключ. Вставте його лише тут: ключ зберігається на сервері й не показується в браузері.</p>
      <div class="grid">
        ${field(n.apiKeySet ? 'API-ключ (збережено; введіть новий, щоб замінити)' : 'API-ключ', '<input name="apiKey" type="password" autocomplete="off" value="">')}
        ${field('Телефон відправника', input('senderPhone', n.senderPhone, 'placeholder="380…"'))}
      </div>
      ${n.apiKeySet ? `<div class="actions" style="margin:10px 0"><button class="btn" type="button" data-act="np-sender">Підтягнути відправника з кабінету</button></div>
      <div id="np-sender-box">${n.senderRef ? `<p>Відправник: збережено${n.citySenderName ? `, ${esc(n.citySenderName)}` : ''}${n.senderAddressName ? `, ${esc(n.senderAddressName)}` : ''}.</p>` : ''}</div>
      <div class="grid">
        <div class="picker">${field('Місто відправлення', input('city', n.citySenderName, 'autocomplete="off"'))}<div class="picker__list" hidden></div></div>
        ${field('Відділення відправлення', `<select name="warehouseRef"${n.senderAddressRef ? '' : ' disabled'}><option value="${esc(n.senderAddressRef)}">${esc(n.senderAddressName || 'Спершу оберіть місто')}</option></select>`)}
      </div>` : ''}
      <input type="hidden" name="cityRef" value="${esc(n.citySenderRef)}"><input type="hidden" name="cityName" value="${esc(n.citySenderName)}">
      <input type="hidden" name="senderRef" value="${esc(n.senderRef)}"><input type="hidden" name="contactSenderRef" value="${esc(n.contactSenderRef)}">
      <div class="actions" style="margin-top:10px"><button class="btn primary" type="submit">Зберегти</button>${n.apiKeySet ? '<button class="btn danger" type="button" id="np-clear">Видалити ключ</button>' : ''}</div>
    </form>
    <div class="card"><h2 style="margin-top:0">Резервна копія</h2><p class="hint">Сервер щодня зберігає копію сам. Час від часу завантажуйте копію собі.</p><a class="btn" href="/admin/api/backup">Завантажити всі дані</a></div>`;

  app.querySelector('#company-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await run(() => api('settings', { method: 'PUT', body: { company: formData(e.target) } }), 'Реквізити збережено');
  });
  app.querySelector('#from-site')?.addEventListener('click', () => {
    const f = app.querySelector('#company-form');
    const sc = S.state.siteCompany || {};
    const fromSite = { name: sc.name, address: sc.address, taxation: sc.taxation, director: sc.director, phone: sc.phone };
    for (const [k, v] of Object.entries(fromSite)) if (v && !f.elements[k].value) f.elements[k].value = v;
    toast('Підставлено. Перевірте і натисніть «Зберегти реквізити».');
  });
  app.querySelector('#docs-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await run(() => api('settings', { method: 'PUT', body: { documents: formData(e.target) } }), 'Збережено');
  });
  const npForm = app.querySelector('#np-sender-form');
  npForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = formData(npForm);
    const sel = npForm.querySelector('[name=warehouseRef]');
    const body = {
      apiKey: f.apiKey, senderPhone: f.senderPhone, senderRef: f.senderRef, contactSenderRef: f.contactSenderRef,
      citySenderRef: f.cityRef, citySenderName: f.cityName,
      senderAddressRef: sel ? sel.value : n.senderAddressRef, senderAddressName: sel ? (sel.value ? sel.selectedOptions[0]?.textContent : '') : n.senderAddressName,
    };
    const result = await run(() => api('settings', { method: 'PUT', body: { novaposhta: body } }), 'Збережено');
    if (result) pageSettings();
  });
  app.querySelector('#np-clear')?.addEventListener('click', async () => {
    if (!confirm('Видалити API-ключ Нової Пошти з програми?')) return;
    const result = await run(() => api('settings', { method: 'PUT', body: { novaposhta: { ...n, clearApiKey: true } } }), 'Ключ видалено');
    if (result) pageSettings();
  });
}

async function loadNpSender() {
  const data = await run(() => api('np/sender'));
  if (!data) return;
  const box = app.querySelector('#np-sender-box');
  const options = data.senders.flatMap((s) => s.contacts.map((c) => ({ value: `${s.ref}|${c.ref}|${c.phone}`, text: `${s.name} — ${c.name}${c.phone ? `, ${c.phone}` : ''}` })));
  if (!options.length) {
    box.innerHTML = '<p class="muted">У кабінеті не знайдено відправника з контактною особою.</p>';
    return;
  }
  box.innerHTML = field('Відправник і контактна особа', `<select id="np-sender-pick">${options.map((o) => `<option value="${esc(o.value)}">${esc(o.text)}</option>`).join('')}</select>`);
  const apply = () => {
    const [senderRef, contactRef, phone] = app.querySelector('#np-sender-pick').value.split('|');
    const form = app.querySelector('#np-sender-form');
    form.elements.senderRef.value = senderRef;
    form.elements.contactSenderRef.value = contactRef;
    if (phone && !form.elements.senderPhone.value) form.elements.senderPhone.value = phone;
  };
  app.querySelector('#np-sender-pick').addEventListener('change', apply);
  apply();
  toast('Оберіть місто і відділення відправлення, потім «Зберегти»');
}
