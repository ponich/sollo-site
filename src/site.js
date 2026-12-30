const port = process.env.PORT || 3000;

const url = (process.env.SITE_URL || `http://localhost:${port}`).replace(/\/+$/, '');

module.exports = {
  url,
  noindexAll: process.env.SITE_NOINDEX === '1',
  // Google tag for Google Ads conversions (AW-XXXXXXXXX); empty: no tag on the pages
  // Google Ads tag ID is public (it is in every page's HTML), so it can live in the code; .env can override it
  googleAdsId: (process.env.GOOGLE_ADS_ID || 'AW-18636739531').trim(),
  showDrafts:process.env.SHOW_DRAFTS ? process.env.SHOW_DRAFTS === '1' : /\/\/(localhost|127\.0\.0\.1)\b/.test(url),
  name: 'Світло ON',
  legalName: 'Світло ON',
  tagline: 'Гібридні інвертори та акумулятори',
  // Company details for the «Про компанію» block.
  company: {
    name: 'ТОВ «СВІТЛО ОН»',
    nameEn: 'LLC "LIGHT ON"',
    edrpou: '46578873',
    // Поточний рахунок у гривні.
    bank: { iban: 'UA543220010000026004700029263', name: 'АТ «УНІВЕРСАЛ БАНК»', mfo: '322001' },
    address: '02072, м. Київ, просп. Миколи Бажана, 16, нежитлове приміщення 2',
    taxation: 'платник єдиного податку 3 групи',
    // VAT: keep payer false until the ТОВ is in the VAT payer register.
    // When the certificate arrives: payer true and ipn = the VAT payer number (ІПН).
    vat: { payer: false, ipn: '', rate: 20 },
    director: 'Лук\'яненко Олександр Васильович',
    activity: 'Продаж інверторів і акумуляторів через інтернет, монтаж і налаштування систем резервного живлення.',
  },
  phone: '+380935122649',
  phoneLabel: '+38 (093) 512-26-49',
  phone2: '+380965122649',
  phone2Label: '+38 (096) 512-26-49',
  telegram: 'Svitlo_one',
  telegramLabel: '@Svitlo_one',
  // Viber and WhatsApp are on the main number
  messengerPhone: '380935122649',
  workingHours: 'Пн–Сб, 9:00–20:00',
  openingHours: { days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '09:00', closes: '20:00' },
  city: 'Київ',
  region: 'Київська область',
  country: 'UA',
  priceRange: '₴₴',
  pricing: {
    mountingKit: { single: 5000, three: 63000 },
    installation: 10000,
  },
  minHomeInverterKw: 6,
  defaultImage: 'photo-1704040686510-b747ff423ebb',
  heroImage: 'photo-1704040686510-b747ff423ebb',
};
