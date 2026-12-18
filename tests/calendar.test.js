import test from 'node:test';
import assert from 'node:assert/strict';

import {
  configureLunar, getDayData, getYearFestivals, buildMonth,
  resolveKeydate, lunarToSolarInYear, describeResolved, dateKey
} from '../js/calendar.js';
import { lunarApi } from './support/lunar.js';

configureLunar(lunarApi);

test('2026 年春节：2 月 17 日，农历正月初一', () => {
  const day = getDayData(2026, 2, 17);
  assert.equal(day.lunar.month, 1);
  assert.equal(day.lunar.day, 1);
  assert.equal(day.lunarText, '正月');
  assert.ok(day.festivals.includes('春节'));
  assert.equal(day.holiday.name, '春节');
});

test('节气：2026 年清明是 4 月 5 日', () => {
  const day = getDayData(2026, 4, 5);
  assert.equal(day.jieQi, '清明');
  assert.ok(day.festivals.includes('清明'));
  const map = getYearFestivals(2026);
  assert.ok(map.has('2026-04-05'));
});

test('法定节假日：2026 年 9 月 27 日调休', () => {
  const day = getDayData(2026, 9, 27);
  assert.ok(day.holiday);
  assert.equal(day.holiday.work, false);
  assert.equal(day.holiday.name, '中秋节');
});

test('buildMonth：周一起始、闰月边界、关键日期落格', () => {
  const kd = {
    id: 'x', month: 1, day: 1, year: null, lunar: true,
    title: '春节', kind: 'festival', repeatYearly: true
  };
  const feb = buildMonth(2026, 2, { weekStart: 1, keydates: [kd] });
  assert.equal(feb.weeks.length, 5);
  assert.deepEqual(feb.weekdayLabels, ['一', '二', '三', '四', '五', '六', '日']);
  const cell = feb.weeks.flat().find((c) => c && c.day === 17);
  assert.equal(cell.keydates.length, 1);
  assert.equal(cell.keydates[0].title, '春节');
  assert.equal(cell.lunarText, '正月');
});

test('农历关键日期按公历年换算（中秋 / 小年）', () => {
  const mid = {
    id: 'm', month: 8, day: 15, year: null, lunar: true,
    title: '中秋', kind: 'festival', repeatYearly: true
  };
  assert.deepEqual(resolveKeydate(mid, 2026), { y: 2026, m: 9, d: 25 });
  assert.deepEqual(resolveKeydate(mid, 2027), { y: 2027, m: 9, d: 15 });

  const xiao = {
    id: 'x', month: 12, day: 23, year: null, lunar: true,
    title: '小年', kind: 'festival', repeatYearly: true
  };
  assert.deepEqual(resolveKeydate(xiao, 2027), { y: 2027, m: 1, d: 30 });
});

test('一次性关键日期只在指定年份显示', () => {
  const kd = {
    id: 'one', month: 3, day: 8, year: 2026, lunar: false,
    title: '会议', kind: 'other', repeatYearly: false
  };
  assert.deepEqual(resolveKeydate(kd, 2026), { y: 2026, m: 3, d: 8 });
  assert.equal(resolveKeydate(kd, 2027), null);
});

test('不存在的农历日返回 null（2026 腊月没有三十）', () => {
  assert.equal(lunarToSolarInYear(2026, 12, 30), null);
  const kd = {
    id: 'n', month: 12, day: 30, year: null, lunar: true,
    title: '除夕', kind: 'festival', repeatYearly: true
  };
  assert.equal(resolveKeydate(kd, 2026), null);
});

test('describeResolved 带星期', () => {
  const kd = {
    id: 'd', month: 3, day: 8, year: null, lunar: false,
    title: '生日', kind: 'birthday', repeatYearly: true
  };
  const r = describeResolved(kd, 2027);
  assert.equal(r.y, 2027);
  assert.equal(r.m, 3);
  assert.equal(r.d, 8);
  assert.equal(r.weekdayText, '周一');
  assert.equal(dateKey(2027, 3, 8), '2027-03-08');
});
