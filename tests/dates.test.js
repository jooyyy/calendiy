import test from 'node:test';
import assert from 'node:assert/strict';

import { parseDateText, cnNumber, detectKind, parseTime, describeKeydate } from '../js/dates.js';
import { lunarApi } from './support/lunar.js';

const TODAY = new Date(2026, 11, 18); // 2026-12-18，周五
const BASE = { today: TODAY, calendarYear: 2027, calendarMonth: 3, lunar: lunarApi };

test('cnNumber：中文数字', () => {
  assert.equal(cnNumber('一'), 1);
  assert.equal(cnNumber('十'), 10);
  assert.equal(cnNumber('十五'), 15);
  assert.equal(cnNumber('二十'), 20);
  assert.equal(cnNumber('二十三'), 23);
  assert.equal(cnNumber('三十一'), 31);
  assert.equal(cnNumber('廿三'), 23);
  assert.equal(cnNumber('卅一'), 31);
  assert.equal(cnNumber('初五'), 5);
  assert.equal(cnNumber('12'), 12);
  assert.equal(cnNumber('abc'), null);
});

test('detectKind / parseTime', () => {
  assert.equal(detectKind('妈妈生日'), 'birthday');
  assert.equal(detectKind('结婚纪念日'), 'anniversary');
  assert.equal(detectKind('中秋节'), 'festival');
  assert.equal(detectKind('开会'), 'other');
  assert.equal(parseTime('下午三点开会').time, '15:00');
  assert.equal(parseTime('晚上八点半').time, '20:30');
  assert.equal(parseTime('15:30 开会').time, '15:30');
});

test('公历：三月八号，妈妈生日', () => {
  const r = parseDateText('三月八号，妈妈生日', BASE);
  assert.equal(r.ok, true);
  assert.deepEqual(r.solarDate, { y: 2027, m: 3, d: 8 });
  assert.equal(r.month, 3);
  assert.equal(r.day, 8);
  assert.equal(r.lunar, false);
  assert.equal(r.repeatYearly, true);
  assert.equal(r.kind, 'birthday');
  assert.equal(r.title, '妈妈生日');
  assert.equal(r.stored.year, null);
});

test('公历：2026年3月8号 / 3/8 / 三月八', () => {
  const a = parseDateText('2026年3月8号', BASE);
  assert.deepEqual(a.solarDate, { y: 2026, m: 3, d: 8 });
  assert.equal(a.stored.year, 2026);

  const b = parseDateText('3/8', BASE);
  assert.deepEqual(b.solarDate, { y: 2027, m: 3, d: 8 });

  const c = parseDateText('三月八', BASE);
  assert.deepEqual(c.solarDate, { y: 2027, m: 3, d: 8 });
});

test('公历：只说八号落到正在编辑的月份', () => {
  const r = parseDateText('八号去体检', BASE);
  assert.deepEqual(r.solarDate, { y: 2027, m: 3, d: 8 });
  assert.equal(r.title, '去体检');
});

test('相对日期：下周三 / 明天 / 后天 / 月底 / 这个月十五号', () => {
  assert.deepEqual(parseDateText('下周三下午三点开会', BASE).solarDate, { y: 2026, m: 12, d: 23 });
  assert.equal(parseDateText('下周三下午三点开会', BASE).time, '15:00');
  assert.equal(parseDateText('下周三下午三点开会', BASE).title, '开会');
  assert.deepEqual(parseDateText('明天', BASE).solarDate, { y: 2026, m: 12, d: 19 });
  assert.deepEqual(parseDateText('后天', BASE).solarDate, { y: 2026, m: 12, d: 20 });
  assert.deepEqual(parseDateText('这个月十五号', BASE).solarDate, { y: 2026, m: 12, d: 15 });
  assert.deepEqual(parseDateText('月底 交房租', BASE).solarDate, { y: 2026, m: 12, d: 31 });
  assert.equal(parseDateText('月底 交房租', BASE).title, '交房租');
  assert.deepEqual(parseDateText('下个月底', BASE).solarDate, { y: 2027, m: 1, d: 31 });
});

test('明年 + 每年都要', () => {
  const r = parseDateText('明年五月二十号，结婚纪念日，每年都要', BASE);
  assert.equal(r.ok, true);
  assert.deepEqual(r.solarDate, { y: 2027, m: 5, d: 20 });
  assert.equal(r.title, '结婚纪念日');
  assert.equal(r.kind, 'anniversary');
  assert.equal(r.repeatYearly, true);
  assert.equal(r.stored.year, null);
});

test('农历：腊月二十三，小年', () => {
  const r = parseDateText('腊月二十三，小年', BASE);
  assert.equal(r.ok, true);
  assert.equal(r.lunar, true);
  assert.equal(r.month, 12);
  assert.equal(r.day, 23);
  assert.deepEqual(r.solarDate, { y: 2027, m: 1, d: 30 });
  assert.equal(r.title, '小年');
  assert.equal(r.kind, 'festival');
});

test('农历：2026 年春节是 2 月 17 日', () => {
  const r = parseDateText('农历正月初一', {
    today: new Date(2026, 0, 15),
    calendarYear: 2026,
    lunar: lunarApi
  });
  assert.equal(r.ok, true);
  assert.equal(r.lunar, true);
  assert.deepEqual(r.solarDate, { y: 2026, m: 2, d: 17 });
});

test('农历：八月十五 / 闰月', () => {
  const r = parseDateText('农历八月十五', { ...BASE, calendarYear: 2026 });
  assert.deepEqual(r.solarDate, { y: 2026, m: 9, d: 25 });

  const leap = parseDateText('闰二月初一', { ...BASE, calendarYear: 2026 });
  assert.equal(leap.ok, false);
  assert.equal(leap.error, 'invalid-date');
});

test('解析不出来时明确失败，不瞎猜', () => {
  const r = parseDateText('妈妈生日', BASE);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'no-date');
  assert.match(r.message, /没听懂日期/);

  const bad = parseDateText('2026年2月30号', BASE);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'invalid-date');

  const empty = parseDateText('   ', BASE);
  assert.equal(empty.ok, false);
  assert.equal(empty.error, 'empty');
});

test('describeKeydate 给列表用', () => {
  assert.match(describeKeydate({ month: 3, day: 8, lunar: false, kind: 'birthday', repeatYearly: true }), /3 月 8 日/);
  assert.match(describeKeydate({ month: 12, day: 23, lunar: true, kind: 'festival', repeatYearly: false, year: 2027 }), /农历腊月廿三/);
});
