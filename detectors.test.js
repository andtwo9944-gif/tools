// Запуск: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, innValid, ogrnValid, snilsValid, luhnValid } from '../src/detectors.js';
import { analyze, makeReplacer, applyToString } from '../src/engine.js';

const ALL = { enabledTypes: Object.keys(TYPES), alwaysHide: [], neverHide: [] };
function anon(text, settings = ALL) {
  const { registry, ctx } = analyze([{ source: 1, text }], settings);
  return applyToString(text, makeReplacer(registry, ctx)(text));
}

test('контрольные суммы', () => {
  assert.ok(innValid('7707083893'));
  assert.ok(innValid('500100732259'));
  assert.ok(!innValid('7707083894'));
  assert.ok(ogrnValid('1027700132195'));
  assert.ok(snilsValid('112-233-445 95'));
  assert.ok(luhnValid('4111111111111111'));
});

test('ФИО в разных формах и падежах получают одну метку', () => {
  const out = anon('Директор Иванов Иван Петрович. Подпись: Иванов И.П. Позвоните И. П. Иванову. Иванову сообщили.');
  assert.equal(out, 'Директор [ФИО 1]. Подпись: [ФИО 1] Позвоните [ФИО 1]. [ФИО 1] сообщили.');
});

test('служебные слова не попадают в ФИО', () => {
  assert.equal(anon('Уважаемый Иван Петрович, добрый день.'), 'Уважаемый [ФИО 1], добрый день.');
});

test('контакты', () => {
  assert.equal(anon('тел. +7 (916) 123-45-67, 8 800 555-35-35, почта a.b@mail.ru'),
    'тел. [ТЕЛЕФОН 1], [ТЕЛЕФОН 2], почта [EMAIL 1]');
});

test('реквизиты', () => {
  const out = anon('ИНН/КПП 7707083893/773601001, ОГРН 1027700132195, р/с 40702810938000012345, БИК 044525225');
  assert.equal(out, 'ИНН/КПП [ИНН 1]/[КПП 1], ОГРН [ОГРН 1], р/с [СЧЁТ 1], БИК [БИК 1]');
});

test('паспорт и СНИЛС', () => {
  assert.equal(anon('паспорт серия 45 08 № 123456, СНИЛС 112-233-445 95'), 'паспорт серия [ПАСПОРТ 1], СНИЛС [СНИЛС 1]');
});

test('адрес', () => {
  assert.equal(anon('проживает: 123456, г. Москва, ул. Тверская, д. 7, кв. 15.'), 'проживает: [АДРЕС 1].');
});

test('пункты договора и страницы не считаются адресом', () => {
  const t = 'Согласно п. 3.1 договора, см. стр. 5.';
  assert.equal(anon(t), t);
});

test('организация и её название без кавычек', () => {
  assert.equal(anon('ООО «Ромашка» обязуется. Ромашка оплатит.'), 'ООО «[ОРГАНИЗАЦИЯ 1]» обязуется. [ОРГАНИЗАЦИЯ 1] оплатит.');
});

test('суммы', () => {
  assert.equal(anon('Цена 150 000 (сто пятьдесят тысяч) рублей 00 копеек.'), 'Цена [СУММА 1].');
});

test('списки «всегда» и «никогда»', () => {
  const s = { ...ALL, alwaysHide: ['Проект Альфа'], neverHide: ['ООО «Ромашка»'] };
  assert.equal(anon('Проект Альфа ведёт ООО «Ромашка».', s), '[СКРЫТО 1] ведёт ООО «Ромашка».');
});

test('выключенный тип не трогается', () => {
  const s = { ...ALL, enabledTypes: ALL.enabledTypes.filter((t) => t !== 'MONEY') };
  assert.equal(anon('Сумма 5 000 руб.', s), 'Сумма 5 000 руб.');
});
