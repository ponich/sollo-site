// Printable documents for one order: invoice, sales contract with specification, delivery note, warranty card.
// The page is plain HTML with print styles: «Друкувати / PDF» opens the browser's print dialog, where «Зберегти як PDF» saves the file.
const qrcode = require('./vendor/qrcode');
const { amountInWords } = require('./words');
const { PAYMENT_METHODS, orderTotals, addMonths } = require('./logic');

qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const DOC_TYPES = ['invoice', 'contract', 'nakladna', 'warranty'];

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const blank = (value, width = 'long') => (value ? esc(value) : `<span class="blank blank--${width}"></span>`);

function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `«${String(d).padStart(2, '0')}» ${MONTHS[m - 1]} ${y} р.`;
}

const shortDate = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
const money = (n) => Number(n).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\u00a0/g, ' ');
const qty = (n) => Number(n).toLocaleString('uk-UA', { maximumFractionDigits: 3 });

function qrSvg(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
}

function reviewBlock(settings) {
  const url = settings.documents.googleReviewUrl;
  if (!url || !/^https:\/\//.test(url)) return '';
  return `<div class="review"><div class="review__qr">${qrSvg(url)}</div><p><b>Дякуємо за покупку!</b><br>Будемо вдячні за відгук у Google: наведіть камеру телефону на QR-код.</p></div>`;
}

// ---------- parties ----------

function sellerLines(c) {
  return [
    `<b>${blank(c.name)}</b>`,
    `Код ЄДРПОУ: ${blank(c.edrpou, 'short')}`,
    `Адреса: ${blank(c.address)}`,
    `IBAN: ${blank(c.iban)}`,
    `Банк: ${blank(c.bank)}`,
    c.vatPayer ? `ІПН: ${blank(c.ipn, 'short')}` : null,
    c.taxation ? esc(c.taxation[0].toUpperCase() + c.taxation.slice(1)) : null,
    c.phone || c.email ? [c.phone, c.email].filter(Boolean).map(esc).join(', ') : null,
  ].filter(Boolean);
}

function buyerLines(b) {
  if (b.type === 'tov') {
    return [
      `<b>${esc(b.name)}</b>`,
      `Код ЄДРПОУ: ${blank(b.code, 'short')}`,
      `Адреса: ${blank(b.address)}`,
      b.iban ? `IBAN: ${esc(b.iban)}` : null,
      b.bank ? `Банк: ${esc(b.bank)}` : null,
      b.taxation ? esc(b.taxation) : null,
      b.phone ? `Тел.: ${esc(b.phone)}` : null,
    ].filter(Boolean);
  }
  if (b.type === 'fop') {
    return [
      `<b>ФОП ${esc(b.name)}</b>`,
      `РНОКПП: ${blank(b.code, 'short')}`,
      `Адреса: ${blank(b.address)}`,
      b.iban ? `IBAN: ${esc(b.iban)}` : null,
      b.bank ? `Банк: ${esc(b.bank)}` : null,
      b.taxation ? esc(b.taxation) : null,
      b.phone ? `Тел.: ${esc(b.phone)}` : null,
    ].filter(Boolean);
  }
  return [
    `<b>${esc(b.name)}</b>`,
    b.code ? `РНОКПП: ${esc(b.code)}` : null,
    `Адреса: ${blank(b.address)}`,
    b.phone ? `Тел.: ${esc(b.phone)}` : null,
  ].filter(Boolean);
}

const buyerTitle = (b) => (b.type === 'fop' ? `ФОП ${esc(b.name)}` : esc(b.name));

function buyerSigner(b) {
  if (b.type === 'tov') return { position: 'Директор', name: b.director || '' };
  return { position: '', name: b.name };
}

// «ТОВ «…», в особі директора …, що діє на підставі Статуту»
function sellerPreamble(c) {
  const position = !c.directorPosition || /^директор$/i.test(c.directorPosition) ? 'директора' : c.directorPosition.toLowerCase();
  return `${blank(c.name)}, в особі ${esc(position)} ${blank(c.director)}, що діє на підставі ${esc(c.basis || 'Статуту')}`;
}

function buyerPreamble(b) {
  if (b.type === 'tov') return `${esc(b.name)}, в особі директора ${blank(b.director)}, що діє на підставі ${esc(b.basis || 'Статуту')}`;
  if (b.type === 'fop') return `фізична особа-підприємець ${esc(b.name)}, що діє на підставі виписки з Єдиного державного реєстру`;
  return `громадянин(-ка) ${esc(b.name)}`;
}

// ---------- shared parts ----------

function itemsTable(order, settings, { withSerials = false } = {}) {
  const totals = orderTotals(order, settings);
  const rows = order.items.map((item, i) => `
    <tr>
      <td class="c">${i + 1}</td>
      <td>${esc(item.name)}${withSerials && item.serials.length ? `<div class="serials">S/N: ${item.serials.map(esc).join(', ')}</div>` : ''}</td>
      <td class="c">${esc(item.unit)}</td>
      <td class="r">${qty(item.qty)}</td>
      <td class="r">${money(item.price)}</td>
      <td class="r">${money(item.qty * item.price)}</td>
    </tr>`).join('');
  const vatRow = settings.company.vatPayer
    ? `<tr><td colspan="5" class="r">У тому числі ПДВ (20%):</td><td class="r">${money(totals.vat)}</td></tr>`
    : `<tr><td colspan="5" class="r">Без ПДВ</td><td class="r">—</td></tr>`;
  return `
  <table class="items">
    <thead><tr><th>№</th><th>Найменування товару (послуги)</th><th>Од.</th><th>К-сть</th><th>Ціна, грн</th><th>Сума, грн</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr><td colspan="5" class="r"><b>Разом:</b></td><td class="r"><b>${money(totals.total)}</b></td></tr>
      ${vatRow}
    </tfoot>
  </table>
  <p class="words">Всього на суму: <b>${esc(amountInWords(totals.total))}</b>${settings.company.vatPayer ? `, у тому числі ПДВ ${money(totals.vat)} грн` : ', без ПДВ'}.</p>`;
}

function signatures(left, right) {
  const side = (s) => `
    <div class="sign">
      <div class="sign__role">${esc(s.role)}</div>
      ${s.lines ? `<div class="sign__lines">${s.lines.join('<br>')}</div>` : ''}
      <div class="sign__line"><span></span><small>${s.position ? `${esc(s.position)} ` : ''}${s.name ? esc(s.name) : ''}</small></div>
      ${s.stamp ? '<div class="sign__mp">М.П. (за наявності)</div>' : ''}
    </div>`;
  return `<div class="signs">${side(left)}${side(right)}</div>`;
}

function paymentClause(order, settings, totals) {
  const days = settings.documents.invoiceValidDays || 3;
  const prepaid = order.payment.prepaid;
  switch (order.payment.method) {
    case 'cash':
    case 'card':
      return 'Покупець оплачує Товар у момент його передання готівкою або платіжною карткою. Продавець видає Покупцю розрахунковий документ (фіскальний чек) відповідно до законодавства.';
    case 'np_cod':
      return 'Покупець оплачує Товар накладеним платежем під час отримання у відділенні перевізника «Нова Пошта». Вартість послуг перевізника з переказу коштів сплачує Покупець, якщо інше не погоджено Сторонами.';
    case 'prepay':
      return `Покупець вносить передоплату в розмірі ${money(prepaid)} грн протягом ${days} банківських днів з дня підписання Договору. Решту вартості, ${money(Math.max(0, totals.total - prepaid))} грн, Покупець сплачує до передання Товару або в момент його передання.`;
    case 'mixed':
      return `Покупець оплачує Товар у такому порядку: ${order.payment.note ? esc(order.payment.note) : 'частину безготівково на рахунок Продавця, решту готівкою або карткою під час передання Товару'}. Повну оплату Покупець здійснює до передання Товару або в момент його передання.`;
    default:
      return `Покупець оплачує Товар шляхом перерахування коштів на поточний рахунок Продавця протягом ${days} банківських днів з дня виставлення рахунку на оплату.`;
  }
}

// ---------- documents ----------

function invoice(order, settings) {
  const c = settings.company;
  const due = new Date(`${order.date}T12:00:00Z`);
  due.setUTCDate(due.getUTCDate() + (settings.documents.invoiceValidDays || 3));
  return `
  <section class="doc">
    <h1>Рахунок на оплату № ${esc(order.number)}</h1>
    <p class="sub">від ${longDate(order.date)}</p>
    <table class="parties">
      <tr><th>Постачальник:</th><td>${sellerLines(c).join('<br>')}</td></tr>
      <tr><th>Покупець:</th><td>${buyerLines(order.client).join('<br>')}</td></tr>
      <tr><th>Підстава:</th><td>Договір купівлі-продажу № ${esc(order.number)} від ${shortDate(order.date)}</td></tr>
    </table>
    ${itemsTable(order, settings)}
    <p class="note">Рахунок дійсний до ${shortDate(due.toISOString().slice(0, 10))}. У призначенні платежу, будь ласка, вкажіть: «Оплата за рахунком № ${esc(order.number)} від ${shortDate(order.date)}${c.vatPayer ? '' : ', без ПДВ'}».</p>
    <div class="signs"><div class="sign"><div class="sign__role">Виписав(ла)</div><div class="sign__line"><span></span><small>${esc(c.directorPosition || '')} ${esc(c.director || '')}</small></div></div><div class="sign"></div></div>
    ${reviewBlock(settings)}
  </section>`;
}

function contract(order, settings) {
  const c = settings.company;
  const b = order.client;
  const totals = orderTotals(order, settings);
  const vatText = c.vatPayer ? `, у тому числі ПДВ ${money(totals.vat)} грн` : ', без ПДВ';
  const consumer = b.type === 'person';
  return `
  <section class="doc contract">
    <h1>Договір купівлі-продажу № ${esc(order.number)}</h1>
    <div class="place"><span>м. ${esc(settings.documents.city || 'Київ')}</span><span>${longDate(order.date)}</span></div>
    <p>${sellerPreamble(c)} (далі «Продавець»), з однієї сторони, та ${buyerPreamble(b)} (далі «Покупець»), з іншої сторони, разом «Сторони», уклали цей Договір про таке.</p>

    <h2>1. Предмет Договору</h2>
    <p>1.1. Продавець зобов'язується передати у власність Покупця обладнання для систем резервного живлення та супутні товари (далі «Товар»), а Покупець зобов'язується прийняти Товар і оплатити його.</p>
    <p>1.2. Найменування, кількість і ціна Товару, а також послуги, якщо Сторони їх погодили, наведені у Специфікації (Додаток 1), яка є невід'ємною частиною цього Договору.</p>

    <h2>2. Ціна і порядок розрахунків</h2>
    <p>2.1. Загальна вартість за Договором становить ${money(totals.total)} грн (${esc(amountInWords(totals.total))})${vatText}.</p>
    <p>2.2. ${paymentClause(order, settings, totals)}</p>
    <p>2.3. Ціна Товару, погоджена у Специфікації, не змінюється після оплати.</p>

    <h2>3. Передання Товару</h2>
    <p>3.1. Продавець передає Товар ${esc(settings.documents.deliveryTerm || 'у погоджений Сторонами строк')}. Місце передання: склад Продавця або відділення перевізника, обране Покупцем.</p>
    <p>3.2. Передання Товару підтверджується видатковою накладною, а в разі доставки перевізником — документами перевізника. Право власності та ризик випадкового пошкодження Товару переходять до Покупця з моменту передання.</p>
    <p>3.3. Покупець перевіряє кількість, комплектність і зовнішній вигляд Товару під час приймання. Разом із Товаром Продавець передає документацію виробника та гарантійний талон.</p>

    <h2>4. Гарантія</h2>
    <p>4.1. Гарантійний строк на Товар зазначений у гарантійному талоні й обчислюється з дня передання Товару Покупцю.</p>
    <p>4.2. Гарантія не поширюється на недоліки, що виникли внаслідок порушення правил монтажу, підключення чи експлуатації, викладених у документації виробника, механічних пошкоджень, дії вологи або стихійних явищ.</p>
    ${consumer ? '<p>4.3. Права Покупця щодо якості Товару, обміну та повернення визначаються Законом України «Про захист прав споживачів».</p>' : ''}

    <h2>5. Відповідальність і форс-мажор</h2>
    <p>5.1. За невиконання або неналежне виконання цього Договору Сторони несуть відповідальність згідно з чинним законодавством України.</p>
    <p>5.2. Сторони звільняються від відповідальності, якщо невиконання сталося через обставини непереборної сили, зокрема воєнні дії, підтверджені у встановленому законом порядку. Сторона, для якої настали такі обставини, повідомляє про них іншу Сторону протягом 10 днів.</p>

    <h2>6. Вирішення спорів</h2>
    <p>6.1. Спори Сторони вирішують шляхом переговорів, а якщо згоди не досягнуто — у суді відповідно до законодавства України.</p>

    <h2>7. Строк дії та інші умови</h2>
    <p>7.1. Договір набирає чинності з дня підписання і діє до повного виконання Сторонами своїх зобов'язань.</p>
    <p>7.2. Договір складено у двох примірниках однакової юридичної сили, по одному для кожної Сторони. Сторони можуть підписати Договір кваліфікованими електронними підписами.</p>
    ${consumer ? '<p>7.3. Підписуючи Договір, Покупець погоджується на обробку Продавцем його персональних даних з метою виконання цього Договору, гарантійного та сервісного обслуговування.</p>' : ''}

    <h2>8. Реквізити і підписи Сторін</h2>
    ${signatures(
      { role: 'Продавець', lines: sellerLines(c), position: c.directorPosition, name: c.director, stamp: true },
      { role: 'Покупець', lines: buyerLines(b), ...buyerSigner(b), stamp: b.type !== 'person' },
    )}
  </section>
  <section class="doc">
    <p class="annex">Додаток 1<br>до Договору купівлі-продажу № ${esc(order.number)} від ${shortDate(order.date)}</p>
    <h1>Специфікація</h1>
    ${itemsTable(order, settings)}
    <p>Спосіб оплати: ${esc(PAYMENT_METHODS[order.payment.method])}${order.payment.method === 'prepay' ? `, передоплата ${money(order.payment.prepaid)} грн` : ''}.</p>
    ${signatures(
      { role: 'Продавець', position: c.directorPosition, name: c.director, stamp: true },
      { role: 'Покупець', ...buyerSigner(b), stamp: b.type !== 'person' },
    )}
  </section>`;
}

function nakladna(order, settings) {
  const c = settings.company;
  const b = order.client;
  const date = order.shippedAt || order.date;
  return `
  <section class="doc">
    <h1>Видаткова накладна № ${esc(order.number)}</h1>
    <p class="sub">від ${longDate(date)}</p>
    <table class="parties">
      <tr><th>Постачальник:</th><td>${sellerLines(c).join('<br>')}</td></tr>
      <tr><th>Покупець:</th><td>${buyerLines(b).join('<br>')}</td></tr>
      <tr><th>Підстава:</th><td>Договір купівлі-продажу № ${esc(order.number)} від ${shortDate(order.date)}</td></tr>
      <tr><th>Місце складання:</th><td>м. ${esc(settings.documents.city || 'Київ')}</td></tr>
    </table>
    ${itemsTable(order, settings, { withSerials: true })}
    <p class="note">Товар отримано в повній комплектності, без видимих пошкоджень. Претензій до кількості та зовнішнього вигляду немає.</p>
    ${signatures(
      { role: 'Від постачальника (відвантажив)', position: c.directorPosition, name: c.director, stamp: true },
      { role: 'Отримав(ла)', ...buyerSigner(b), stamp: b.type !== 'person' },
    )}
    ${b.type === 'tov' ? '<p class="note">За довіреністю № ______ від ______________ (якщо товар отримує не керівник)</p>' : ''}
    ${reviewBlock(settings)}
  </section>`;
}

function hasWarranty(order) {
  return order.items.some((item) => item.warrantyMonths || item.serials.length);
}

function warranty(order, settings) {
  const c = settings.company;
  const date = order.shippedAt || order.date;
  const rows = order.items.filter((item) => item.warrantyMonths || item.serials.length).map((item, i) => `
    <tr>
      <td class="c">${i + 1}</td>
      <td>${esc(item.name)}</td>
      <td>${item.serials.length ? item.serials.map(esc).join('<br>') : '<span class="blank blank--short"></span>'}</td>
      <td class="c">${item.warrantyMonths ? `${item.warrantyMonths} міс.` : 'за даними виробника'}</td>
      <td class="c">${item.warrantyMonths ? shortDate(addMonths(date, item.warrantyMonths)) : '—'}</td>
    </tr>`).join('');
  const serviceDate = shortDate(addMonths(date, settings.documents.serviceAfterMonths || 12));
  return `
  <section class="doc">
    <h1>Гарантійний талон</h1>
    <p class="sub">до видаткової накладної № ${esc(order.number)} від ${shortDate(date)}</p>
    <table class="parties">
      <tr><th>Продавець:</th><td><b>${blank(c.name)}</b>${c.phone ? `, тел. ${esc(c.phone)}` : ''}</td></tr>
      <tr><th>Покупець:</th><td>${buyerTitle(order.client)}${order.client.phone ? `, тел. ${esc(order.client.phone)}` : ''}</td></tr>
      <tr><th>Дата продажу:</th><td>${shortDate(date)}</td></tr>
    </table>
    <table class="items">
      <thead><tr><th>№</th><th>Обладнання</th><th>Серійний номер</th><th>Гарантія</th><th>Діє до</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <h2>Умови гарантії</h2>
    <ol class="terms">
      <li>Гарантія діє за умови пред'явлення цього талона або видаткової накладної та збереження серійних номерів на обладнанні.</li>
      <li>Протягом гарантійного строку Продавець безоплатно усуває недоліки, що виникли з вини виробника, або замінює обладнання відповідно до законодавства.</li>
      <li>Гарантія не поширюється на недоліки через порушення правил монтажу, підключення чи експлуатації, механічні пошкодження, дію вологи, перепади напруги поза допустимими межами, а також у разі втручання в конструкцію сторонніх осіб.</li>
      <li>Рекомендуємо щорічне сервісне обслуговування системи: перевірку з'єднань, налаштувань і стану батарей. Наступний сервіс рекомендовано орієнтовно ${serviceDate}.</li>
    </ol>
    ${signatures(
      { role: 'Продавець', position: c.directorPosition, name: c.director, stamp: true },
      { role: 'Покупець ознайомлений з умовами гарантії', ...buyerSigner(order.client) },
    )}
    ${reviewBlock(settings)}
  </section>`;
}

const STYLE = `
  @page { size: A4; margin: 14mm 14mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 10.5pt/1.4 Arial, 'Helvetica Neue', sans-serif; color: #111; background: #e9e6df; }
  .toolbar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 16px; background: #15130f; color: #f3eee4; font-family: system-ui, sans-serif; font-size: 14px; }
  .toolbar a, .toolbar button { color: #15130f; background: #f2a93b; border: 0; border-radius: 8px; padding: 8px 12px; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
  .toolbar a.ghost { background: transparent; color: #f3eee4; border: 1px solid rgba(243,238,228,.3); }
  .toolbar a.on { outline: 2px solid #fff; }
  .warn { margin: 12px auto 0; max-width: 210mm; padding: 10px 14px; background: #fff3d6; border: 1px solid #e7c06a; border-radius: 8px; font-family: system-ui, sans-serif; font-size: 14px; }
  .doc { background: #fff; width: 210mm; min-height: 297mm; margin: 16px auto; padding: 14mm; box-shadow: 0 2px 12px rgba(0,0,0,.12); }
  h1 { font-size: 15pt; text-align: center; margin: 0 0 2px; }
  h2 { font-size: 11pt; margin: 12px 0 4px; }
  .sub { text-align: center; margin: 0 0 14px; }
  p { margin: 0 0 6px; text-align: justify; }
  .place { display: flex; justify-content: space-between; margin: 8px 0 12px; }
  table { width: 100%; border-collapse: collapse; }
  .parties { margin-bottom: 12px; }
  .parties th { width: 32mm; text-align: left; vertical-align: top; padding: 3px 6px 3px 0; font-weight: 600; }
  .parties td { padding: 3px 0; }
  .items { margin: 6px 0 8px; }
  .items th, .items td { border: 1px solid #333; padding: 4px 5px; vertical-align: top; }
  .items th { background: #f1f1f1; font-weight: 600; font-size: 9.5pt; }
  .items tfoot td { border: 0; padding: 3px 5px; }
  .c { text-align: center; } .r { text-align: right; white-space: nowrap; }
  .serials { font-size: 9pt; color: #333; }
  .words { margin: 6px 0 10px; }
  .note { font-size: 9.5pt; }
  .annex { text-align: right; font-size: 9.5pt; }
  .terms { padding-left: 18px; margin: 4px 0 8px; } .terms li { margin-bottom: 4px; text-align: justify; }
  .signs { display: flex; gap: 10mm; margin-top: 16px; page-break-inside: avoid; }
  .sign { flex: 1; }
  .sign__role { font-weight: 700; margin-bottom: 4px; }
  .sign__lines { font-size: 9.5pt; margin-bottom: 10px; }
  .sign__line { margin-top: 18px; display: flex; align-items: flex-end; gap: 6px; }
  .sign__line span { flex: 0 0 38mm; border-bottom: 1px solid #111; height: 1px; }
  .sign__line small { font-size: 9.5pt; }
  .sign__mp { font-size: 8.5pt; color: #555; margin-top: 4px; }
  .blank { display: inline-block; border-bottom: 1px solid #111; vertical-align: bottom; }
  .blank--long { width: 60mm; } .blank--short { width: 30mm; }
  .review { display: flex; gap: 10px; align-items: center; margin-top: 18px; padding-top: 10px; border-top: 1px dashed #999; page-break-inside: avoid; }
  .review__qr { width: 24mm; height: 24mm; flex: none; } .review__qr svg { width: 100%; height: 100%; }
  .review p { font-size: 9.5pt; text-align: left; margin: 0; }
  .contract p { font-size: 10pt; }
  @media print {
    body { background: #fff; }
    .toolbar, .warn { display: none; }
    .doc { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; page-break-after: always; }
    .doc:last-child { page-break-after: auto; }
  }`;

function missingCompanyFields(settings) {
  const c = settings.company;
  const missing = [];
  if (!c.name) missing.push('назва');
  if (!c.edrpou) missing.push('код ЄДРПОУ');
  if (!c.iban) missing.push('IBAN');
  if (!c.bank) missing.push('банк');
  if (!c.director) missing.push('підписант');
  return missing;
}

function renderDocuments(order, settings, only) {
  const docs = DOC_TYPES.includes(only) ? [only] : ['invoice', 'contract', 'nakladna', ...(hasWarranty(order) ? ['warranty'] : [])];
  const body = docs.map((type) => ({ invoice, contract, nakladna, warranty }[type](order, settings))).join('');
  const missing = missingCompanyFields(settings);
  const link = (type, label) => `<a class="ghost${(only || 'all') === type ? ' on' : ''}" href="?only=${type}">${label}</a>`;
  const title = `${order.number} ${only === 'invoice' ? 'Рахунок' : only === 'contract' ? 'Договір' : only === 'nakladna' ? 'Накладна' : only === 'warranty' ? 'Гарантія' : 'Документи'} ${order.client.name}`;
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<div class="toolbar">
  <a class="ghost" href="/admin/#/order/${esc(order.id)}">← Замовлення</a>
  <button type="button" onclick="window.print()">Друкувати / зберегти PDF</button>
  ${link('all', 'Усі')}${link('invoice', 'Рахунок')}${link('contract', 'Договір')}${link('nakladna', 'Накладна')}${hasWarranty(order) ? link('warranty', 'Гарантія') : ''}
</div>
${missing.length ? `<div class="warn">У налаштуваннях не заповнено: ${missing.join(', ')}. У документах на цих місцях залишаться порожні рядки.</div>` : ''}
${body}
</body>
</html>`;
}

module.exports = { renderDocuments, qrSvg, DOC_TYPES, hasWarranty };
