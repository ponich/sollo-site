// Audience pages (ОСББ, business) and articles. Built from render.js helpers.
const ARTICLES = require('./articles');

const OSBB_PATH = '/dlya-osbb/';
const BUSINESS_PATH = '/dlya-biznesu/';
const ARTICLES_PATH = '/statti/';
const articlePath = (article) => `${ARTICLES_PATH}${article.slug}/`;
const BAZHANA_CASE = '/nashi-roboty/osbb-bazhana-16-kyiv/';

// State aid «СвітлоДІМ» as published in December 2026 (Diia, Ukrsibbank, getgrant.ua)
const SVITLODIM = {
  asOf: 'грудень 2026',
  amounts: [
    ['100 000 грн', 'будинки до 6 поверхів'],
    ['200 000 грн', 'будинки на 7–16 поверхів'],
    ['300 000 грн', 'від 17 поверхів, будинки з дахової чи вбудованої котельні, або 4–16 поверхів з 3 і більше під\'їздами'],
  ],
  facts: [
    'Безповоротна допомога від держави на частину вартості обладнання.',
    'Подають ОСББ, ЖБК або управитель будинку онлайн у «Дії».',
    'Можна купити інвертори, акумулятори, генератори і сонячні панелі.',
    'Рішення — до 48 годин, гроші приходять на окремий спеціальний рахунок у банку.',
    'Обладнання треба купити протягом 45 днів після отримання коштів і відзвітувати в «Дії».',
  ],
  regions: 'Київ і Київська область, Харківщина, Дніпропетровська, Запорізька, Полтавська та Сумська області',
  deadline: 'За умовами, опублікованими на грудень 2026 року, кошти треба використати до 20 грудня 2026 року.',
};

module.exports = function makeExtraPages(h) {
  const { picture, layout, breadcrumbs, breadcrumbSchema, storeSchema, storeId, contactSection, formatPrice, formatNumber, esc, categoryPath, productPath, site, absoluteUrl } = h;

  const findProduct = (products, id) => products.find((p) => p.id === id);

  function svitlodimBlock(products) {
    const liftKit = findProduct(products, 'kit-lift');
    return `
    <section class="programs" id="svitlodim">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="kicker">Державна програма</p>
            <h2>«СвітлоДІМ»: держава оплачує частину системи</h2>
          </div>
          <p class="section-lead">ОСББ може отримати від держави до 300 000 грн на резервне живлення будинку. Ми порахуємо систему, підготуємо рахунок для заявки і встановимо обладнання.</p>
        </div>
        <div class="programs__amounts">
          ${SVITLODIM.amounts.map(([sum, who]) => `<div class="programs__amount"><strong>${sum}</strong><span>${esc(who)}</span></div>`).join('')}
        </div>
        <div class="choice">
          <div class="choice__why choice__why--plain">
            <h3>Головне про програму</h3>
            <ul class="checklist">${SVITLODIM.facts.map((fact) => `<li>${esc(fact)}</li>`).join('')}</ul>
            <p class="programs__regions"><strong>Де діє:</strong> ${esc(SVITLODIM.regions)}.</p>
          </div>
          <div class="choice__why">
            <h3>Що робимо ми</h3>
            <ol class="programs__steps">
              <li>Оглядаємо будинок і ліфти, рахуємо потрібну систему.</li>
              <li>Готуємо комерційну пропозицію і рахунок для заявки.</li>
              <li>Підказуємо, як подати заявку в «Дії».</li>
              <li>Встановлюємо обладнання і даємо документи для звіту: рахунок, накладну, акт.</li>
            </ol>
            <a class="btn btn--primary" href="#contact" data-consult="ОСББ: хочемо систему за програмою «СвітлоДІМ»">Розрахувати для нашого будинку</a>
          </div>
        </div>
        <p class="bundles__warning"><strong>Строки важливі.</strong> ${esc(SVITLODIM.deadline)} Умови програми можуть змінюватися — актуальні перевіримо разом з вами перед заявкою.${liftKit?.price ? ` Для порівняння: наш комплект «Ліфт ОСББ» коштує від ${formatPrice(liftKit.price)}.` : ''}</p>
        <div class="programs__other">
          <h3>Інші джерела фінансування</h3>
          <p><strong>Київська програма «70/30».</strong> Місто оплачує 70% вартості проєкту, мешканці — 30%. ОСББ і ЖБК беруть участь у конкурсі, кошти можна спрямувати на резервне живлення.</p>
          <p><strong>Внески мешканців.</strong> Різницю між державною допомогою і вартістю системи можна розділити між квартирами. Покажемо, скільки виходить на одну квартиру.</p>
        </div>
      </div>
    </section>`;
  }

  function osbbPage(products, assetVersion) {
    const crumbs = [{ name: 'Головна', path: '/' }, { name: 'Для ОСББ', path: OSBB_PATH }];
    const liftKit = findProduct(products, 'kit-lift');
    const loads = [
      ['Ліфти', 'Ніхто не застрягне між поверхами, а літні мешканці зможуть вийти з дому.'],
      ['Насоси води', 'Вода на верхніх поверхах є і під час відключення.'],
      ['ІТП і котельня', 'Тепло в будинку не зникає разом зі світлом.'],
      ['Освітлення', 'Світло в під\'їздах, на сходах і біля входу.'],
      ['Домофон і камери', 'Двері, відеонагляд і інтернет працюють як завжди.'],
    ];
    const faq = [
      ['Скільки часу ліфт працюватиме від батарей?', 'Залежить від кількості поїздок і ємності батарей. Комплект на 32 кВт·год зазвичай тримає ліфт усе відключення за графіком. Точно порахуємо після огляду.'],
      ['Чи підійде система для старого ліфта?', 'Так. Для ліфтів з інверторним двигуном ставимо низьковольтні системи на 20 кВт, для старих двошвидкісних — високовольтні на 30 кВт з більшим запасом на пуск.'],
      ['Хто подає заявку на «СвітлоДІМ»?', 'Заявку в «Дії» подає ОСББ, ЖБК або управитель будинку. Ми готуємо розрахунок, рахунок і документи для звіту.'],
      ['Чи можна поєднати державну допомогу з внесками мешканців?', 'Так. Держава покриває частину вартості, решту ОСББ збирає з мешканців або бере з власних коштів.'],
    ];
    const body = `
    <section class="page-head">
      <div class="container">
        ${breadcrumbs(crumbs)}
        <h1>Резервне живлення для ОСББ: ліфти, вода, тепло і світло в під'їздах</h1>
        <p class="section-lead">Підберемо і встановимо систему, яка тримає будинок під час відключень. Допоможемо отримати державну допомогу до 300 000 грн за програмою «СвітлоДІМ».</p>
        <div class="page-head__actions">
          <a class="btn btn--primary" href="#contact" data-consult="ОСББ: потрібен огляд будинку і розрахунок">Замовити огляд будинку</a>
          <a class="btn btn--outline" href="#svitlodim">Державна програма</a>
        </div>
      </div>
    </section>

    <section class="approach">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="kicker">Що живимо</p>
            <h2>Будинок працює, навіть коли світла немає</h2>
          </div>
          <p class="section-lead">Одна система закриває найважливіше для всіх мешканців. Що саме підключати, вирішуємо разом з правлінням після огляду.</p>
        </div>
        <ol class="approach__steps approach__steps--five">${loads.map(([title, text], i) => `
          <li class="approach__step"><span class="approach__num">${i + 1}</span><h3>${title}</h3><p>${text}</p></li>`).join('')}
        </ol>
        <div class="lifts__types osbb__types">
          <div class="lifts__type">
            <strong>Ліфти з інверторним двигуном</strong>
            <p>Низьковольтна трифазна система на 20 кВт з батареями 48 В. Наш комплект «Ліфт ОСББ»: інвертор Deye 20 кВт і 32 кВт·год батарей.</p>
            ${liftKit?.price ? `<span>від ${formatPrice(liftKit.price)}</span>` : ''}
          </div>
          <div class="lifts__type">
            <strong>Старі двошвидкісні ліфти</strong>
            <p>Великий пусковий струм, тому ставимо високовольтні системи на 30 кВт зі збіркою щонайменше з 5 батарей.</p>
            <span>після огляду</span>
          </div>
        </div>
        <div class="page-head__actions">
          ${liftKit ? `<a class="btn btn--outline" href="${productPath(liftKit)}">Комплект «Ліфт ОСББ»</a>` : ''}
          <a class="btn btn--outline" href="${categoryPath('lift')}">Інвертори для ліфтів</a>
        </div>
      </div>
    </section>

    ${svitlodimBlock(products)}

    <section class="osbb-case">
      <div class="container">
        <div class="osbb-case__card">
          <a class="osbb-case__photo" href="${BAZHANA_CASE}" tabindex="-1" aria-hidden="true">${picture({ photoId: '/projects/osbb-bazhana-16-1.jpg', alt: '' })}</a>
          <div class="osbb-case__text">
            <p class="kicker">Наш об'єкт</p>
            <h2>ОСББ «Оберіг на Позняках», просп. Миколи Бажана, 16</h2>
            <p>Ліфт у кожному під'їзді і насоси працюють під час відключень. Встановили гібридні інвертори Felicity, Growatt і Deye та літієві акумулятори з автоматичним перемиканням.</p>
            <div class="page-head__actions">
              <a class="btn btn--primary" href="${BAZHANA_CASE}">Дивитися фото і обладнання</a>
              <a class="btn btn--outline" href="#contact" data-consult="ОСББ: хочемо систему, як на Бажана, 16">Хочемо так само</a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="faq">
      <div class="container faq__grid">
        <div class="faq__aside">
          <p class="kicker">Питання ОСББ</p>
          <h2>Часті питання правлінь</h2>
          <p class="section-lead">Більше про державну допомогу — у статті <a href="${articlePath(ARTICLES[0])}">${esc(ARTICLES[0].title)}</a>.</p>
        </div>
        <div class="faq__list">
          ${faq.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}
        </div>
      </div>
    </section>
    ${contactSection('ОСББ: потрібен огляд будинку і розрахунок')}`;

    return layout({
      title: `Резервне живлення для ОСББ: ліфти, насоси, програма «СвітлоДІМ» | ${site.name}`,
      description: 'Резервне живлення ліфтів, насосів, ІТП і освітлення для ОСББ. Допоможемо отримати до 300 000 грн за державною програмою «СвітлоДІМ». Огляд, розрахунок і монтаж.',
      path: OSBB_PATH,
      body,
      graph: [storeSchema(), breadcrumbSchema(crumbs), { '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }],
      assetVersion,
    });
  }

  // Pharmacy example: Deye 6 kW + 3 Ecosolex batteries (15,36 kWh) with mounting kit and installation
  function pharmacySystemPrice(products) {
    const inverter = findProduct(products, 'deye-sun-6k-sg05lp1');
    const battery = findProduct(products, 'ecosolex-rs-r51100a');
    if (!inverter?.price || !battery?.price) return 190000;
    return Math.round((inverter.price + battery.price * 3 + site.pricing.mountingKit.single + site.pricing.installation) / 1000) * 1000;
  }

  function businessPage(products, assetVersion) {
    const crumbs = [{ name: 'Головна', path: '/' }, { name: 'Для бізнесу', path: BUSINESS_PATH }];
    const systemPrice = pharmacySystemPrice(products);
    const example = { hours: 8, days: 26, loadKw: 1.5, litersPerHour: 1.2, fuelPrice: 80, kwhPrice: 9, systemPrice };
    const genMonth = Math.round(example.litersPerHour * example.fuelPrice * example.hours * example.days);
    const gridMonth = Math.round(example.loadKw * example.hours * example.kwhPrice * example.days);
    const saving = genMonth - gridMonth;
    const payback = Math.ceil(systemPrice / saving);
    const who = [
      ['Аптеки', 'Холодильники з ліками, каса і термінал працюють без перерви, холодовий ланцюг не рветься.'],
      ['Кав\'ярні', 'Кавомашина, холодильник і термінал оплати — продажі не зупиняються.'],
      ['Магазини', 'Холодильні вітрини, каси, світло і сигналізація.'],
      ['Салони краси', 'Світло, фени, стерилізатори і запис клієнтів без скасувань.'],
      ['СТО і майстерні', 'Трифазні системи для інструменту, підйомників і компресорів.'],
      ['Офіси', 'Комп\'ютери, інтернет і зв\'язок — команда працює далі.'],
    ];
    const field = (name, label, value, step, suffix) => `
          <label class="bizcalc__field"><span>${label}</span><span class="bizcalc__input"><input type="number" inputmode="decimal" min="0" step="${step}" name="${name}" value="${value}"><em>${suffix}</em></span></label>`;
    const body = `
    <section class="page-head">
      <div class="container">
        ${breadcrumbs(crumbs)}
        <h1>Резервне живлення для бізнесу: працюйте, коли в інших темно</h1>
        <p class="section-lead">Для аптеки, кав'ярні чи магазину відключення — це втрачені продажі. Інвертор з акумуляторами тримає бізнес тихо, без пального і без перерви на запуск, а гроші, які йшли на бензин, повертають вартість системи.</p>
        <div class="page-head__actions">
          <a class="btn btn--primary" href="#bizcalc">Порахувати окупність</a>
          <a class="btn btn--outline" href="#contact" data-consult="Бізнес: потрібен розрахунок резервного живлення">Консультація інженера</a>
        </div>
      </div>
    </section>

    <section class="promo promo--business" id="video">
      <div class="container promo__inner">
        <div class="promo__text">
          <p class="kicker">10 секунд</p>
          <h2>Можна тягати генератор. А можна навіть не думати про відключення</h2>
          <p class="section-lead">Генератор треба витягти, завести, заправити і терпіти шум та дим біля входу. Інвертор з акумуляторами перемикає аптеку чи кав'ярню сам — тихо і за мілісекунди.</p>
          <div class="promo__actions">
            <a href="#bizcalc" class="btn btn--primary">Порахувати окупність</a>
            <a href="#contact" class="btn btn--outline" data-consult="Бізнес: потрібен розрахунок резервного живлення">Консультація інженера</a>
          </div>
        </div>
        <div class="promo__media">
          <video class="promo__video" src="/video/business.mp4#t=0.1" muted playsinline preload="metadata" data-caption-at="7.6" data-play-once aria-label="Відео: аптекарка мучиться з генератором, а з інвертором аптека спокійно працює під час відключення"></video>
          <div class="promo__caption" aria-hidden="true">
            <strong>Не тягайте генератор — встановіть інвертор</strong>
            <span>Тихо. Без бензину. Окупається приблизно за рік.</span>
            <span class="promo__brand"><img src="/favicon.svg" alt="" width="28" height="28">Світло ON · svitlo-on.com</span>
            <span class="promo__contacts">${esc(site.phoneLabel)} · ${esc(site.phone2Label)} · Telegram ${esc(site.telegramLabel)}</span>
          </div>
          <button type="button" class="promo__sound" aria-pressed="false" aria-label="Увімкнути звук">
            <svg class="promo__sound-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6M16 9l6 6"/></svg>
            <svg class="promo__sound-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>
          </button>
        </div>
      </div>
    </section>

    <section class="pharmacy">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="kicker">Приклад</p>
            <h2>Аптека: генератор чи інвертор?</h2>
          </div>
          <p class="section-lead">Звичайна аптека під час відключення споживає близько 1,5 кВт: холодильники з ліками, світло, каса, комп'ютер і термінал. Порівняємо, скільки коштує один місяць з графіком 8 годин без світла на день.</p>
        </div>
        <div class="compare">
          <article class="compare__col">
            <h3>Бензиновий генератор</h3>
            <ul class="compare__list">
              <li><span>Витрата пального</span><strong>≈ ${String(example.litersPerHour).replace('.', ',')} л/год</strong></li>
              <li><span>Бензин А-95</span><strong>≈ ${example.fuelPrice} грн/л</strong></li>
              <li><span>Годин роботи за місяць</span><strong>${example.hours} × ${example.days} = ${example.hours * example.days} год</strong></li>
            </ul>
            <p class="compare__total"><small>Пальне за місяць</small><strong>≈ ${formatPrice(genMonth)}</strong></p>
            <p class="compare__note">Плюс олива, ремонти, шум і вихлоп біля входу, а хтось має заправляти і запускати генератор.</p>
          </article>
          <article class="compare__col compare__col--good">
            <h3>Інвертор з акумуляторами</h3>
            <ul class="compare__list">
              <li><span>Система</span><strong>Deye 6 кВт + 15 кВт·год</strong></li>
              <li><span>Заряд від мережі</span><strong>${formatNumber(example.loadKw * example.hours)} кВт·год на день</strong></li>
              <li><span>Електроенергія для бізнесу</span><strong>≈ ${example.kwhPrice} грн/кВт·год</strong></li>
            </ul>
            <p class="compare__total"><small>Електроенергія за місяць</small><strong>≈ ${formatPrice(gridMonth)}</strong></p>
            <p class="compare__note">Перемикання менше 10 мс: каса, термінал і холодильники навіть не помічають відключення.</p>
          </article>
        </div>
        <div class="compare__result">
          <div><small>Економія щомісяця</small><strong>≈ ${formatPrice(saving)}</strong></div>
          <div><small>Система з монтажем</small><strong>≈ ${formatPrice(systemPrice)}</strong></div>
          <div><small>Окупність</small><strong>≈ ${payback} міс.</strong></div>
        </div>
        <p class="bundles__warning"><strong>Розрахунок орієнтовний.</strong> Ціни на пальне — середні по Україні на грудень 2026, тариф для бізнесу залежить від вашого договору. Підставте свої цифри в калькулятор нижче.</p>
      </div>
    </section>

    <section class="bizcalc" id="bizcalc">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="kicker">Калькулятор</p>
            <h2>Порахуйте для свого бізнесу</h2>
          </div>
          <p class="section-lead">Змініть цифри під свій заклад — побачите, скільки йде на генератор і за скільки місяців окупиться інвертор.</p>
        </div>
        <form class="bizcalc__grid" id="bizcalc-form" onsubmit="return false">
          <div class="bizcalc__fields">
            ${field('hours', 'Годин без світла на день', example.hours, 0.5, 'год')}
            ${field('days', 'Робочих днів на місяць', example.days, 1, 'днів')}
            ${field('load', 'Потужність під час відключення', example.loadKw, 0.1, 'кВт')}
            ${field('liters', 'Витрата генератора', example.litersPerHour, 0.1, 'л/год')}
            ${field('fuel', 'Ціна пального', example.fuelPrice, 1, 'грн/л')}
            ${field('kwh', 'Ціна електроенергії', example.kwhPrice, 0.5, 'грн/кВт·год')}
            ${field('system', 'Вартість системи з монтажем', systemPrice, 1000, 'грн')}
          </div>
          <aside class="bizcalc__result" aria-live="polite">
            <div><small>Генератор: пальне за місяць</small><strong data-out="gen">${formatPrice(genMonth)}</strong></div>
            <div><small>Інвертор: електроенергія за місяць</small><strong data-out="grid">${formatPrice(gridMonth)}</strong></div>
            <div class="bizcalc__big"><small>Економія щомісяця</small><strong data-out="saving">${formatPrice(saving)}</strong></div>
            <div class="bizcalc__big"><small>Окупність системи</small><strong data-out="payback">${payback} міс.</strong></div>
            <a class="btn btn--primary btn--block" href="#contact" data-consult="Бізнес: потрібен розрахунок резервного живлення">Отримати точний розрахунок</a>
          </aside>
        </form>
      </div>
    </section>

    <section class="approach">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="kicker">Для кого</p>
            <h2>Підберемо систему під ваш бізнес</h2>
          </div>
          <p class="section-lead">Рахуємо потужність під ваше обладнання: однофазні системи для невеликих закладів, трифазні — для СТО, виробництва і великих магазинів.</p>
        </div>
        <ul class="biz__grid">${who.map(([title, text]) => `
          <li class="approach__step"><h3>${title}</h3><p>${text}</p></li>`).join('')}
        </ul>
      </div>
    </section>
    ${contactSection('Бізнес: потрібен розрахунок резервного живлення')}`;

    return layout({
      title: `Резервне живлення для бізнесу: аптеки, кав'ярні, магазини | ${site.name}`,
      description: 'Інвертор з акумуляторами замість генератора для аптеки, кав\'ярні, магазину чи СТО. Приклад розрахунку для аптеки та калькулятор окупності.',
      path: BUSINESS_PATH,
      body,
      graph: [storeSchema(), breadcrumbSchema(crumbs)],
      assetVersion,
    });
  }

  function articlesListPage(assetVersion) {
    const crumbs = [{ name: 'Головна', path: '/' }, { name: 'Статті', path: ARTICLES_PATH }];
    const body = `
    <section class="page-head">
      <div class="container">
        ${breadcrumbs(crumbs)}
        <h1>Статті про резервне живлення</h1>
        <p class="section-lead">Пояснюємо простими словами, як обрати систему, скільки вона коштує і де взяти на неї гроші.</p>
      </div>
    </section>
    <section class="catalog catalog--page">
      <div class="container">
        <div class="articles-grid">
          ${ARTICLES.map((article) => `
          <article class="article-card">
            <time datetime="${article.date}">${esc(article.dateLabel)}</time>
            <h2><a href="${articlePath(article)}">${esc(article.title)}</a></h2>
            <p>${esc(article.description)}</p>
            <a class="btn btn--outline btn--small" href="${articlePath(article)}">Читати</a>
          </article>`).join('')}
        </div>
      </div>
    </section>
    ${contactSection('Питання після статті')}`;
    return layout({
      title: `Статті про інвертори, акумулятори і резервне живлення | ${site.name}`,
      description: 'Корисні статті про резервне живлення для квартир, будинків, ОСББ і бізнесу: вибір обладнання, ціни, державні програми.',
      path: ARTICLES_PATH,
      body,
      graph: [storeSchema(), breadcrumbSchema(crumbs)],
      assetVersion,
    });
  }

  function articlePage(article, products, assetVersion) {
    const crumbs = [{ name: 'Головна', path: '/' }, { name: 'Статті', path: ARTICLES_PATH }, { name: article.title, path: articlePath(article) }];
    const ctx = { formatPrice, findProduct: (id) => findProduct(products, id), OSBB_PATH, BUSINESS_PATH, SVITLODIM, productPath, categoryPath };
    const body = `
    <article class="article">
      <div class="container article__inner">
        ${breadcrumbs(crumbs)}
        <header class="article__head">
          <time datetime="${article.date}">${esc(article.dateLabel)}</time>
          <h1>${esc(article.title)}</h1>
          <p class="section-lead">${esc(article.description)}</p>
        </header>
        <div class="prose">${article.body(ctx)}</div>
      </div>
    </article>
    ${contactSection(article.consult || 'Питання після статті')}`;
    return layout({
      title: `${article.title} | ${site.name}`,
      description: article.description,
      path: articlePath(article),
      body,
      ogType: 'article',
      graph: [storeSchema(), breadcrumbSchema(crumbs), {
        '@type': 'Article',
        headline: article.title,
        description: article.description,
        datePublished: article.date,
        dateModified: article.updated || article.date,
        mainEntityOfPage: absoluteUrl(articlePath(article)),
        author: { '@id': storeId() },
        publisher: { '@id': storeId() },
        inLanguage: 'uk',
      }],
      assetVersion,
    });
  }

  return { osbbPage, businessPage, articlesListPage, articlePage, ARTICLES, OSBB_PATH, BUSINESS_PATH, ARTICLES_PATH, articlePath };
};
