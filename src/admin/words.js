// Amount in words in Ukrainian for documents: 12 345,60 → «Дванадцять тисяч триста сорок п'ять гривень 60 копійок»
const ONES_M = ['', 'один', 'два', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять"];
const ONES_F = ['', 'одна', 'дві', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять"];
const TEENS = ['десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять', "п'ятнадцять", 'шістнадцять', 'сімнадцять', 'вісімнадцять', "дев'ятнадцять"];
const TENS = ['', '', 'двадцять', 'тридцять', 'сорок', "п'ятдесят", 'шістдесят', 'сімдесят', 'вісімдесят', "дев'яносто"];
const HUNDREDS = ['', 'сто', 'двісті', 'триста', 'чотириста', "п'ятсот", 'шістсот', 'сімсот', 'вісімсот', "дев'ятсот"];

// [one, few (2–4), many] and grammatical gender
const SCALES = [
  { forms: ['', '', ''], feminine: true },
  { forms: ['тисяча', 'тисячі', 'тисяч'], feminine: true },
  { forms: ['мільйон', 'мільйони', 'мільйонів'], feminine: false },
  { forms: ['мільярд', 'мільярди', 'мільярдів'], feminine: false },
];

function plural(n, [one, few, many]) {
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

function triadWords(n, feminine) {
  const words = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) words.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    words.push(TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t) words.push(TENS[t]);
    if (o) words.push((feminine ? ONES_F : ONES_M)[o]);
  }
  return words;
}

function integerWords(n, feminine = false) {
  if (n === 0) return 'нуль';
  const parts = [];
  let scale = 0;
  while (n > 0) {
    const triad = n % 1000;
    if (triad) {
      const { forms, feminine: scaleFeminine } = SCALES[scale];
      const words = triadWords(triad, scale === 0 ? feminine : scaleFeminine);
      if (scale > 0) words.push(plural(triad, forms));
      parts.unshift(words.join(' '));
    }
    n = Math.floor(n / 1000);
    scale += 1;
  }
  return parts.join(' ');
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function amountInWords(amount) {
  const cents = Math.round(Number(amount) * 100);
  const hryvnias = Math.floor(cents / 100);
  const kopiyky = cents % 100;
  const words = integerWords(hryvnias, true);
  const kop = String(kopiyky).padStart(2, '0');
  return `${capitalize(words)} ${plural(hryvnias, ['гривня', 'гривні', 'гривень'])} ${kop} ${plural(kopiyky, ['копійка', 'копійки', 'копійок'])}`;
}

module.exports = { amountInWords, integerWords, plural };
