// Поиск конфиденциальных данных в тексте.
// Всё работает локально, без сети: регулярные выражения + проверка контрольных сумм.

export const TYPES = {
  PERSON:   { label: 'ФИО',               tag: 'ФИО',           group: 'person' },
  DOB:      { label: 'Дата рождения',     tag: 'ДАТА РОЖДЕНИЯ', group: 'person' },
  PHONE:    { label: 'Телефон',           tag: 'ТЕЛЕФОН',       group: 'contacts' },
  EMAIL:    { label: 'Email',             tag: 'EMAIL',         group: 'contacts' },
  ADDRESS:  { label: 'Адрес',             tag: 'АДРЕС',         group: 'contacts' },
  PASSPORT: { label: 'Паспорт',           tag: 'ПАСПОРТ',       group: 'ids' },
  SNILS:    { label: 'СНИЛС',             tag: 'СНИЛС',         group: 'ids' },
  INN:      { label: 'ИНН',               tag: 'ИНН',           group: 'ids' },
  KPP:      { label: 'КПП',               tag: 'КПП',           group: 'ids' },
  OGRN:     { label: 'ОГРН',              tag: 'ОГРН',          group: 'ids' },
  BIK:      { label: 'БИК',               tag: 'БИК',           group: 'ids' },
  ACCOUNT:  { label: 'Счёт',              tag: 'СЧЁТ',          group: 'ids' },
  CARD:     { label: 'Банковская карта',  tag: 'КАРТА',         group: 'ids' },
  ORG:      { label: 'Организация',       tag: 'ОРГАНИЗАЦИЯ',   group: 'org' },
  MONEY:    { label: 'Сумма',             tag: 'СУММА',         group: 'money' },
  CUSTOM:   { label: 'Свои слова',        tag: 'СКРЫТО',        group: 'custom' },
};

export const GROUPS = {
  person:   'ФИО и даты рождения',
  contacts: 'Контакты и адреса',
  ids:      'Документы и реквизиты',
  org:      'Организации',
  money:    'Суммы',
  custom:   'Свои слова',
};

// ---------- базовые куски регулярных выражений ----------
const WC = 'А-ЯЁа-яёA-Za-z0-9_';
const NB = `(?<![${WC}])`;          // слева не буква/цифра
const NA = `(?![${WC}])`;           // справа не буква/цифра
const UP = 'А-ЯЁ';
const LO = 'а-яё';
const SP = '[ \\t\\u00A0]+';
const SP0 = '[ \\t\\u00A0]*';

const NAMEW = `[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?`;
const PATR = `(?:[${UP}][${LO}]*?(?:ович|евич|ьич|ич)(?:а|у|ем|е)?|[${UP}][${LO}]*?(?:овн|евн|ичн)(?:а|ы|е|у|ой|ою))${NA}`;
const INIT2 = `[${UP}]\\.${SP0}[${UP}]\\.`;
const SURN = `[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?(?:ов|ев|ёв|ин|ын|ск|цк|ий|ой|ых|их|ко|ук|юк|ак|як|ич|ман|ер|дзе|швили|ян|янц|ец)(?:а|у|ым|ой|ою|е|ого|ому|ий|ая|ую|ом)?${NA}`;

const MALE = 'Александр Алексей Анатолий Андрей Антон Аркадий Арсений Артём Артем Артур Богдан Борис Вадим Валентин Валерий Василий Виктор Виталий Владимир Владислав Всеволод Вячеслав Геннадий Георгий Герман Глеб Григорий Даниил Данил Демид Денис Дмитрий Евгений Егор Елисей Захар Иван Игорь Илья Кирилл Константин Леонид Максим Марк Матвей Мирон Михаил Никита Николай Олег Платон Роман Ростислав Руслан Савелий Святослав Семён Семен Сергей Станислав Степан Тимофей Тимур Фёдор Федор Филипп Эдуард Эрик Юрий Яков Ярослав Ринат Рустам Айдар Марат Ильдар Эльдар Азат Тагир Шамиль Магомед Камиль Альберт Эмиль Петр Пётр';
const FEMALE = 'Александра Алёна Алена Алина Алиса Алла Амина Анастасия Ангелина Анна Антонина Арина Валентина Валерия Варвара Василиса Вера Вероника Виктория Галина Гульнара Дарья Диана Ева Евгения Екатерина Елена Елизавета Жанна Зарина Зинаида Злата Инна Ирина Камила Карина Кира Клавдия Кристина Ксения Лариса Лидия Лилия Луиза Людмила Майя Маргарита Марина Мария Милана Надежда Наталья Наталия Нина Оксана Олеся Ольга Полина Раиса Регина Светлана Снежана София Софья Таисия Тамара Татьяна Ульяна Эльвира Эмилия Юлия Яна';
const SPECIAL_NAMES = ['Павел', 'Павл(?:а|у|ом|е)', 'Лев', 'Льв(?:а|у|ом|е)', 'Любовь', 'Любови', 'Любовью'];

function nameForms(n) {
  const last = n.slice(-1);
  if (last === 'а') return `${n.slice(0, -1)}(?:а|ы|и|е|у|ой|ою)`;
  if (last === 'я') return `${n.slice(0, -1)}(?:я|и|е|ю|ей|ею)`;
  if (last === 'й') return `${n.slice(0, -1)}(?:й|я|ю|ем|е|и)`;
  if (last === 'ь') return `${n.slice(0, -1)}(?:ь|я|ю|ем|е)`;
  return `${n}(?:а|у|ом|ем|е|ым)?`;
}
const FIRSTNAMES_LIST = [...MALE.split(' '), ...FEMALE.split(' ')];
export const FIRSTNAMES_SET = new Set(FIRSTNAMES_LIST.map((n) => n.toLowerCase().replace(/ё/g, 'е')));
const FIRSTNAMES = `(?:${[...FIRSTNAMES_LIST.sort((a, b) => b.length - a.length).map(nameForms), ...SPECIAL_NAMES].join('|')})${NA}`;
const FIRSTNAME_RE = new RegExp(`^${FIRSTNAMES}$`);
const PATR_RE = new RegExp(`^${PATR}$`);
const SURN_RE = new RegExp(`^${SURN}$`);

// Слова, которые часто стоят с заглавной перед ФИО и не являются его частью
const STOP_WORDS = new Set(('уважаемый уважаемая уважаемые господин госпожа гражданин гражданка директор генеральный ' +
  'заказчик исполнитель подрядчик арендатор арендодатель покупатель продавец истец ответчик заявитель сотрудник ' +
  'работник работодатель председатель руководитель менеджер специалист начальник заместитель ректор профессор ' +
  'доктор судья нотариус адвокат представитель дорогой дорогая привет здравствуйте добрый от для при кому кого ' +
  'клиент пациент студент ученик врач инженер бухгалтер главный старший ведущий согласовано утверждаю подпись ' +
  'фио ответственный исполнитель получатель отправитель плательщик даритель одаряемый наниматель наймодатель ' +
  'займодавец заемщик заёмщик поручитель залогодатель доверитель поверенный агент принципал лицензиар лицензиат ' +
  'как также если когда где это этот эта все свидетель потерпевший обвиняемый подсудимый')
  .split(' '));

const MONTHS = 'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря';
const DATE = `\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{1,2}${SP}(?:${MONTHS})${SP}\\d{4}(?:${SP0}г(?:ода|\\.)?)?`;

// ---------- адреса ----------
const AWORD = `(?:[${UP}0-9][${UP}${LO}0-9\\-]*|им\\.|имени)`;
const STREET_PRE = `${NB}(?:ул|улица|пр-т|пр-кт|просп|проспект|пер|переулок|ш|шоссе|наб|набережная|б-р|бул|бульвар|пл|площадь|мкр|мкр-н|микрорайон|проезд|пр-д|туп|тупик|аллея|линия|тракт|квартал|кв-л)(?:\\.${SP0}|${SP})${AWORD}(?:${SP}${AWORD}){0,3}`;
const STREET_POST = `${NB}[${UP}0-9][${UP}${LO}0-9\\-]*(?:${SP}[${UP}][${LO}\\-]+)?${SP}(?:ул\\.|улица|пр-т|проспект|пер\\.|переулок|ш\\.|шоссе|наб\\.|набережная|бульвар|б-р|пл\\.|площадь|проезд)(?![${WC}])`;
const HOUSE_BARE = `(?:${SP0},${SP0}|${SP})\\d{1,3}[А-ЯЁа-яё]?(?:[\\/\\-]\\d{1,4}[А-ЯЁа-яё]?)?(?![${WC}])`;
const STREET = `(?:${STREET_PRE}|${STREET_POST})(?:${HOUSE_BARE})?`;
const LOC_PRE = `${NB}(?:г|гор|пос|п|с|д|дер|пгт|рп|х|респ|обл)\\.${SP0}[${UP}][${LO}\\-]+(?:-[${UP}][${LO}]+)?|${NB}(?:город|посёлок|поселок|село|деревня|станица|хутор|республика|Республика|область)${SP}[${UP}][${LO}\\-]+`;
const LOC_POST = `${NB}[${UP}][${LO}\\-]+(?:${SP}[${UP}${LO}][${LO}\\-]+)?${SP}(?:обл\\.|область|края?|р-н|района?|АО|автономный округ|городской округ|г\\.о\\.)(?![${WC}])`;
const NUM_COMP = `${NB}(?:д|дом|корп|корпус|к|стр|строение|кв|квартира|оф|офис|пом|помещение|лит|литера|эт|этаж|комн|комната|уч|участок|влд|владение)\\.?${SP0}№?${SP0}\\d+[А-ЯЁа-яё]?(?:[\\/\\-]\\d+[А-ЯЁа-яё]?)?(?![${WC}])`;
const INDEX = `${NB}\\d{6}${NA}`;
const BIGCITY = `${NB}(?:Россия|Российская Федерация|РФ|Москва|Санкт-Петербург|Севастополь)${NA}`;
const ACOMP = `(?:${INDEX}|${BIGCITY}|${STREET}|${LOC_POST}|${LOC_PRE}|${NUM_COMP})`;
const ASEP = `(?:${SP0},${SP0}|${SP})`;
const ADDR_STRONG = /(?:^|[^А-ЯЁа-яё])(?:ул|улица|пр-т|пр-кт|просп|проспект|пер|переулок|ш|шоссе|наб|набережная|б-р|бульвар|пл|площадь|мкр|микрорайон|проезд|туп|аллея|линия|тракт|д|дом|кв|квартира|корп|оф|офис|пом)(?:[.\s]|$)/;

// ---------- организации ----------
const ORG_ABBR = 'ООО|ОАО|ЗАО|ПАО|НАО|АО|НКО|АНО|ГУП|МУП|ФГУП|ГБУ|ГКУ|ГАУ|МБУ|МАУ|МКУ|МБОУ|МАОУ|ГБОУ|ФГБУ|ФГБОУ|ФГАОУ|ФКУ|ТСЖ|СНТ|КФХ|ИП|ГК|LLC|Ltd\\.?|Inc\\.?|GmbH|LLP|JSC';
const ORG_FULL = [
  'обществ[а-я]*\\s+с\\s+ограниченной\\s+ответственностью',
  '(?:публичн[а-я]*\\s+|закрыт[а-я]*\\s+|открыт[а-я]*\\s+|непубличн[а-я]*\\s+)?акционерн[а-я]*\\s+обществ[а-я]*',
  'индивидуальн[а-я]*\\s+предпринимател[а-я]*',
  '(?:автономн[а-я]*\\s+)?некоммерческ[а-я]*\\s+организаци[а-я]*',
  '(?:федеральн|государственн|муниципальн|областн|краев|бюджетн|казенн|казённ|автономн)[а-я]*(?:\\s+[а-я]+){0,4}\\s+(?:учреждени|предприяти)[а-я]*',
  'товариществ[а-я]*\\s+собственников\\s+жиль[яё]',
  'компани[яиюей]+|фирм[аыеуой]+|групп[аыеуой]+\\s+компаний|холдинг[а-я]*|банк[а-я]*|завод[а-я]*|фабрик[а-я]*|комбинат[а-я]*',
].join('|');
const QUOTED = `[«"“„]([^«»"“”„\\n]{1,80})[»"”“]`;

// ---------- деньги ----------
const NUM = `(?:\\d{1,3}(?:[ \\u00A0]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?`;
const MULT = `(?:${SP0}(?:тыс\\.?|тысяч[а-я]*|млн\\.?|миллион[а-я]*|млрд\\.?|миллиард[а-я]*))?`;
const CUR = `(?:руб(?:\\.|л[а-яё]*)?|р\\.|₽|RUB|rub|долл(?:\\.|ар[а-я]*)?|USD|\\$|евро|EUR|€|юан[а-я]*|CNY)`;
const PAREN = `(?:${SP0}\\([^()\\n]{2,200}?\\))`;
const KOP = `(?:${SP0}\\d{1,2}${SP0}коп(?:\\.|е[а-я]*)?)?`;

// ---------- контрольные суммы ----------
const digits = (s) => s.replace(/\D/g, '');
export function innValid(v) {
  const d = digits(v).split('').map(Number);
  const chk = (w) => (w.reduce((s, k, i) => s + k * d[i], 0) % 11) % 10;
  if (d.length === 10) return chk([2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[9];
  if (d.length === 12) {
    return chk([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[10] && chk([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[11];
  }
  return false;
}
export function ogrnValid(v) {
  const s = digits(v);
  if (s.length === 13) return Number(BigInt(s.slice(0, 12)) % 11n % 10n) === Number(s[12]);
  if (s.length === 15) return Number(BigInt(s.slice(0, 14)) % 13n % 10n) === Number(s[14]);
  return false;
}
export function luhnValid(v) {
  const s = digits(v);
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    let n = Number(s[s.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return s.length >= 13 && sum % 10 === 0;
}
export function snilsValid(v) {
  const s = digits(v);
  if (s.length !== 11) return false;
  const num = s.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(num[i]) * (9 - i);
  let c = sum % 101; if (c === 100) c = 0;
  return c === Number(s.slice(9));
}

// ---------- список правил ----------
// type, re, priority, g (номер группы, которая скрывается), validate
const R = (src, flags = '') => new RegExp(src, 'gd' + flags);
const contextBefore = (text, start, re, win = 60) => re.test(text.slice(Math.max(0, start - win), start));

export const RULES = [
  // Email
  { type: 'EMAIL', priority: 100, re: R(`[A-Za-z0-9._%+\\-]+@[A-Za-z0-9А-Яа-яЁё.\\-]+\\.(?:[A-Za-z]{2,}|рф)`) },
  // Карты (Луна)
  { type: 'CARD', priority: 96, re: R(`(?<!\\d)\\d{4}([ \\u00A0\\-])\\d{4}\\1\\d{4}\\1\\d{4}(?!\\d)`) },
  { type: 'CARD', priority: 95, re: R(`(?<!\\d)\\d{16}(?:\\d{2,3})?(?!\\d)`), validate: (v) => luhnValid(v) },
  // Расчётный/корр. счёт: 20 цифр
  { type: 'ACCOUNT', priority: 95, re: R(`(?<!\\d)\\d{5}[ \\u00A0.]?\\d{3}[ \\u00A0.]?\\d[ \\u00A0.]?\\d{4}[ \\u00A0.]?\\d{7}(?!\\d)`) },
  { type: 'ACCOUNT', priority: 94, g: 1, re: R(`(?:л\\/с|лицев[а-я]*\\s+сч[её]т[а-я]*)[:\\s№]*(\\d{6,20})(?!\\d)`, 'i') },
  // СНИЛС
  { type: 'SNILS', priority: 90, re: R(`(?<!\\d)\\d{3}-\\d{3}-\\d{3}[ \\-]\\d{2}(?!\\d)`) },
  { type: 'SNILS', priority: 90, g: 1, re: R(`СНИЛС[:\\s№]*(\\d{3}[ -]?\\d{3}[ -]?\\d{3}[ -]?\\d{2})(?!\\d)`, 'i') },
  // Паспорт
  { type: 'PASSPORT', priority: 90, g: 1, re: R(`(?:серия|серии|сер\\.)${SP0}(\\d{2}${SP0}\\d{2}${SP0}(?:№|номер|номера|N|,)?${SP0}\\d{6})(?!\\d)`, 'i') },
  { type: 'PASSPORT', priority: 89, re: R(`(?<!\\d)\\d{2}[ \\u00A0]\\d{2}[ \\u00A0]*№?[ \\u00A0]*\\d{6}(?!\\d)`) },
  { type: 'PASSPORT', priority: 89, re: R(`(?<!\\d)\\d{4}[ \\u00A0]*№[ \\u00A0]*\\d{6}(?!\\d)`) },
  { type: 'PASSPORT', priority: 88, re: R(`(?<!\\d)\\d{4}[ \\u00A0]\\d{6}(?!\\d)`), validate: (v, m, t) => contextBefore(t, m.index, /паспорт/i, 80) },
  { type: 'PASSPORT', priority: 88, g: 1, re: R(`код[а-я]*${SP}подразделения[:\\s№]*(\\d{3}-\\d{3})(?!\\d)`, 'i') },
  // ОГРН / ИНН / КПП / БИК
  { type: 'OGRN', priority: 86, g: 1, re: R(`ОГРН(?:ИП)?[:\\s№]*(\\d{15}|\\d{13})(?!\\d)`) },
  { type: 'OGRN', priority: 84, re: R(`(?<!\\d)(?:\\d{15}|\\d{13})(?!\\d)`), validate: (v) => ogrnValid(v) },
  { type: 'INN', priority: 86, g: 1, re: R(`ИНН(?:\\/КПП)?[:\\s№]*(\\d{12}|\\d{10})(?!\\d)`) },
  { type: 'INN', priority: 83, re: R(`(?<!\\d)(?:\\d{12}|\\d{10})(?!\\d)`), validate: (v) => innValid(v) },
  { type: 'KPP', priority: 85, g: 1, re: R(`(?<!\\d)\\d{10}${SP0}\\/${SP0}(\\d{9})(?!\\d)`) },
  { type: 'KPP', priority: 85, g: 1, re: R(`КПП[:\\s№]*(\\d{9})(?!\\d)`) },
  { type: 'BIK', priority: 85, g: 1, re: R(`БИК[:\\s№]*(\\d{9})(?!\\d)`) },
  // Телефоны
  { type: 'PHONE', priority: 80, re: R(`(?<![\\d+])(?:\\+\\d{1,3}|8)(?:[ \\t\\u00A0\\-().]*\\d){9,11}(?!\\d)`),
    validate: (v) => { const d = digits(v); return v.startsWith('+') ? d.length >= 10 && d.length <= 13 : d.length === 11; } },
  { type: 'PHONE', priority: 79, re: R(`(?<!\\d)[78]?9\\d{9}(?!\\d)`) },
  { type: 'PHONE', priority: 78, g: 1, re: R(`(?:тел(?:ефон)?|т\\.|моб(?:ильный)?|факс)[.:\\s№]*(\\d[\\d \\-]{3,9}\\d)(?!\\d)`, 'i'),
    validate: (v) => { const n = digits(v).length; return n >= 5 && n <= 11; } },
  // Дата рождения
  { type: 'DOB', priority: 75, g: 1, re: R(`(?:дат[аеуы]${SP}рождения|д\\.${SP0}р\\.|родил(?:ся|ась))[:\\s,]*(${DATE})`, 'i') },
  { type: 'DOB', priority: 75, g: 1, re: R(`(${DATE})${SP0}(?:г\\.${SP0}р\\.|года${SP}рождения)`, 'i') },
  // Суммы
  { type: 'MONEY', priority: 70, re: R(`(?<![\\d.,])${NUM}${MULT}${PAREN}?${SP0}${CUR}(?![А-ЯЁа-яёA-Za-z])${KOP}${PAREN}?`) },
  { type: 'MONEY', priority: 70, re: R(`(?:\\$|€|₽)${SP0}${NUM}${MULT}`) },
  // Адреса
  { type: 'ADDRESS', priority: 60, re: R(`${ACOMP}(?:${ASEP}${ACOMP}){1,12}`), validate: (v) => ADDR_STRONG.test(v) },
  { type: 'ADDRESS', priority: 59, g: 1,
    re: R(`(?:[Аа]дрес[а-я]*|[Пп]о${SP}адресу|[Мм]ест[оа]${SP}(?:жительства|регистрации|нахождения))${SP0}:?${SP0}(${ACOMP}(?:${ASEP}${ACOMP}){0,12})`) },
  // Организации
  { type: 'ORG', priority: 55, g: 1, re: R(`${NB}(?:${ORG_ABBR})${SP0}${QUOTED}`), inner: 1 },
  { type: 'ORG', priority: 55, g: 1, re: R(`${NB}(?:${ORG_FULL})${SP0}${QUOTED}`, 'i'), inner: 1 },
  { type: 'ORG', priority: 45, g: 1, re: R(`${NB}(?:${ORG_ABBR})${SP}([A-ZА-ЯЁ][A-Za-zА-ЯЁа-яё0-9\\-]+)${NA}`), inner: 1 },
  // ФИО
  { type: 'PERSON', priority: 50, re: R(`${NB}${NAMEW}${SP}${NAMEW}${SP}${PATR}`) },
  { type: 'PERSON', priority: 50, re: R(`${NB}${NAMEW}${SP}${PATR}${SP}${NAMEW}${NA}`) },
  { type: 'PERSON', priority: 49, re: R(`${NB}${NAMEW}${SP}${PATR}`) },
  { type: 'PERSON', priority: 50, re: R(`${NB}${NAMEW}${SP}${INIT2}`) },
  { type: 'PERSON', priority: 50, re: R(`${NB}${INIT2}${SP0}${NAMEW}${NA}`) },
  { type: 'PERSON', priority: 48, re: R(`${NB}${FIRSTNAMES}${SP}${SURN}`) },
  { type: 'PERSON', priority: 48, re: R(`${NB}${SURN}${SP}${FIRSTNAMES}`) },
];

// ---------- нормализация ----------
const yo = (s) => s.toLowerCase().replace(/ё/g, 'е');
const SURNAME_ENDINGS = ['ого', 'ому', 'ыми', 'ими', 'ой', 'ою', 'ую', 'ая', 'ым', 'им', 'ом', 'ых', 'их', 'ий', 'ый', 'а', 'у', 'е', 'ы', 'я', 'ю'];
export function surnameStem(w) {
  const s = yo(w);
  for (const e of SURNAME_ENDINGS) {
    if (s.endsWith(e) && s.length - e.length >= 4) return s.slice(0, -e.length);
  }
  return s;
}

export function parsePerson(value) {
  const tokens = value.split(/[\s. ]+/).filter(Boolean);
  const isInit = (t) => t.length === 1;
  const isPatr = (t) => PATR_RE.test(t);
  const isName = (t) => FIRSTNAME_RE.test(t);
  let S = '', N = '', P = '', inits = '';
  if (tokens.length === 3 && isInit(tokens[0]) && isInit(tokens[1])) { S = tokens[2]; inits = tokens[0] + tokens[1]; }
  else if (tokens.length === 3 && isInit(tokens[1]) && isInit(tokens[2])) { S = tokens[0]; inits = tokens[1] + tokens[2]; }
  else if (tokens.length === 3 && isPatr(tokens[2])) { [S, N, P] = tokens; }
  else if (tokens.length === 3 && isPatr(tokens[1])) { [N, P, S] = tokens; }
  else if (tokens.length === 2 && isPatr(tokens[1])) { [N, P] = tokens; }
  else if (tokens.length === 2 && isName(tokens[0]) && !isName(tokens[1])) { [N, S] = tokens; }
  else if (tokens.length === 2) { [S, N] = tokens; }
  else { S = tokens[0] || ''; }
  if (!inits) inits = (N[0] || '') + (P[0] || '');
  return {
    surname: S ? surnameStem(S) : '',
    surnameRaw: S,
    initials: yo(inits).toUpperCase(),
    nameKey: S ? '' : `${yo(N).slice(0, 4)}|${yo(P).slice(0, 5)}`,
  };
}

export function normalizeKey(type, value) {
  switch (type) {
    case 'EMAIL': return value.toLowerCase();
    case 'PHONE': { let d = digits(value); if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1); if (d.length === 10) d = '7' + d; return d; }
    case 'PASSPORT': case 'SNILS': case 'INN': case 'KPP': case 'OGRN': case 'BIK': case 'ACCOUNT': case 'CARD':
      return digits(value);
    case 'ORG': return yo(value).replace(/[«»"“”„]/g, '').replace(/\s+/g, ' ').trim();
    default: return yo(value).replace(/[\s,.]+/g, ' ').trim();
  }
}

// Отрезать служебные слова в начале/конце ФИО («Директор Иван Петрович»)
function trimPerson(m) {
  let { start, value } = m;
  const words = value.split(/([ \t ]+)/);
  while (words.length > 2 && STOP_WORDS.has(yo(words[0]))) {
    start += words[0].length + words[1].length;
    words.splice(0, 2);
  }
  while (words.length > 2 && STOP_WORDS.has(yo(words[words.length - 1]))) words.splice(-2, 2);
  value = words.join('');
  const realWords = value.split(/[ \t ]+/).filter(Boolean);
  if (realWords.length < 2 && !/\.[ \t ]*[А-ЯЁ]\./.test(value)) return null;
  // после обрезки должно остаться что-то похожее на ФИО
  if (realWords.length === 2 && !realWords.some((w) => PATR_RE.test(w) || FIRSTNAME_RE.test(w) || /\./.test(w))) return null;
  return { ...m, start, end: start + value.length, value };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildCustomRule(words) {
  const list = words.map((w) => w.trim()).filter((w) => w.length >= 2);
  if (!list.length) return null;
  list.sort((a, b) => b.length - a.length);
  return { type: 'CUSTOM', priority: 200, re: R(`${NB}(?:${list.map(escapeRe).join('|')})${NA}`, 'i') };
}

// Правила, построенные по уже найденным данным: отдельно стоящая фамилия, название организации без кавычек
export function buildDerivedRules(registry) {
  const rules = [];
  const stems = new Set();
  for (const e of registry.entries) {
    if (e.type === 'PERSON' && e.surname && e.surname.length >= 4) stems.add(e.surname);
  }
  if (stems.size) {
    const alts = [...stems].sort((a, b) => b.length - a.length).map((s) => {
      const first = s[0] === 'е' ? '[ЕЁ]' : escapeRe(s[0].toUpperCase());
      return first + escapeRe(s.slice(1)).replace(/е/g, '[её]');
    });
    rules.push({ type: 'PERSON', priority: 47, derived: true,
      re: R(`${NB}(?:${alts.join('|')})(?:а|у|ы|е|ом|ым|ой|ою|ого|ому|ая|ую|ий|ые|их|ими|им|ых)?${NA}`) });
  }
  const names = new Set();
  for (const e of registry.entries) {
    if (e.type === 'ORG' && e.inner && e.inner.length >= 3) names.add(e.inner);
  }
  if (names.size) {
    const alts = [...names].sort((a, b) => b.length - a.length).map(escapeRe);
    rules.push({ type: 'ORG', priority: 44, derived: true, re: R(`${NB}[«"“„]?(?:${alts.join('|')})[»"”“]?${NA}`) });
  }
  return rules;
}

// Найти все совпадения в тексте; пересечения разрешаются по приоритету и длине
export function findMatches(text, { enabledTypes, extraRules = [], whitelist } = {}) {
  const found = [];
  const rules = [...extraRules, ...RULES];
  for (const rule of rules) {
    if (enabledTypes && rule.type !== 'CUSTOM' && !enabledTypes.has(rule.type)) continue;
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(text))) {
      if (m[0].length === 0) { rule.re.lastIndex++; continue; }
      const g = rule.g || 0;
      if (m[g] === undefined) continue;
      const [s, e] = m.indices[g];
      let cand = { start: s, end: e, value: text.slice(s, e), type: rule.type, priority: rule.priority, derived: !!rule.derived };
      if (rule.validate && !rule.validate(cand.value, m, text)) continue;
      if (rule.type === 'PERSON' && !rule.derived) {
        cand = trimPerson(cand);
        if (!cand) continue;
        // при споре «Иванов И.П.» / «И.П. Позвоните» выигрывает вариант, где фамилия похожа на фамилию
        const raw = parsePerson(cand.value).surnameRaw;
        if (raw && SURN_RE.test(raw)) cand.priority += 1;
      }
      if (rule.inner && m[rule.inner] !== undefined) cand.inner = m[rule.inner].trim();
      if (rule.type === 'ORG' && rule.derived) cand.inner = cand.value.replace(/[«»"“”„]/g, '');
      if (whitelist && isWhitelisted(cand, whitelist)) continue;
      found.push(cand);
    }
  }
  found.sort((a, b) => b.priority - a.priority || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const accepted = [];
  for (const c of found) {
    if (accepted.some((a) => c.start < a.end && a.start < c.end)) continue;
    accepted.push(c);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

export function makeWhitelist(words) {
  const set = new Set();
  for (const w of words) {
    const t = w.trim();
    if (!t) continue;
    set.add(yo(t).replace(/[«»"“”„]/g, '').replace(/\s+/g, ' '));
    const q = t.match(/[«"“„]([^«»"“”„]+)[»"”“]/);
    if (q) set.add(yo(q[1]).trim());
    if (!/\s/.test(t)) set.add('stem:' + surnameStem(t));
  }
  return set;
}
function isWhitelisted(c, wl) {
  const v = yo(c.value).replace(/[«»"“”„]/g, '').replace(/\s+/g, ' ').trim();
  if (wl.has(v)) return true;
  if (c.inner && wl.has(yo(c.inner).replace(/\s+/g, ' ').trim())) return true;
  if (c.type === 'PERSON') {
    const p = parsePerson(c.value);
    if (p.surname && wl.has('stem:' + p.surname)) return true;
  }
  return false;
}
