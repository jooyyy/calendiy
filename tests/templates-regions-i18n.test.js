import test from 'node:test';
import assert from 'node:assert/strict';

import { configureLunar, getDayData } from '../js/calendar.js';
import { lunarApi } from './support/lunar.js';
import {
  TEMPLATE_KEYS, normalizeTemplate, normalizeVariant, templateVariants
} from '../js/templates.js';
import {
  REGION_KEYS, normalizeRegion, regionDefaults, monthDisplay,
  weekdayLabelsFor, solarTermText, buildRegionalMonth, formatCellLabel, contentLabels
} from '../js/regions.js';
import { MESSAGES, t, normalizeUiLocale } from '../js/i18n.js';

configureLunar(lunarApi);

test('templates：四个模板与非法值回退', () => {
  assert.deepEqual(TEMPLATE_KEYS, ['illustration', 'memo', 'tracker', 'yearly']);
  assert.equal(normalizeTemplate('memo'), 'memo');
  assert.equal(normalizeTemplate('nope'), 'illustration');
  assert.equal(normalizeVariant('memo', 'monthly'), 'monthly');
  assert.equal(normalizeVariant('memo', 'bogus'), 'journal');
  assert.equal(normalizeVariant('yearly', 'standard'), 'poster');
  assert.deepEqual(templateVariants('tracker'), ['matrix', 'grid']);
});

test('regions：只保留简体中文预设', () => {
  assert.deepEqual(REGION_KEYS, ['zh-CN']);
  assert.equal(normalizeRegion('en-US'), 'zh-CN');
  assert.deepEqual(regionDefaults('zh-CN'), {
    weekStart: 1,
    showLunar: true,
    showSolarTerm: true,
    showHolidays: true,
    colorWeekend: true
  });
  assert.equal(monthDisplay('zh-CN', 1), '一月');
  assert.equal(monthDisplay('en-US', 1), '一月');
  assert.deepEqual(weekdayLabelsFor('zh-CN', 1), ['一', '二', '三', '四', '五', '六', '日']);
  assert.equal(solarTermText('zh-CN', '惊蛰'), '惊蛰');
});

test('regions：月网格与格子小字沿用简体中文', () => {
  const cn = buildRegionalMonth(2026, 2, { region: 'zh-CN' });
  assert.equal(cn.weekdayLabels[0], '一');
  const cny = cn.weeks.flat().find((c) => c && c.month === 2 && c.day === 17);
  assert.ok(cny.festivals.includes('春节'));
  const label = formatCellLabel(cny, { region: 'zh-CN', showSolarTerm: true, showLunar: true });
  assert.equal(label.text, '春节');
  assert.equal(label.tone, 'accent');
  assert.equal(contentLabels('zh-CN').notes, '笔记');
  assert.equal(contentLabels('en-US').notes, '笔记');
});

test('i18n：只有简体中文，插值与回退', () => {
  assert.deepEqual(Object.keys(MESSAGES), ['zh-CN']);
  assert.equal(normalizeUiLocale('fr-FR'), 'zh-CN');
  assert.equal(t('rail.pages', { n: 12 }), '12 页');
  assert.equal(t('rail.pages', { n: 12 }, 'en-US'), '12 页');
  assert.equal(t('definitely.missing.key'), 'definitely.missing.key');
  assert.ok(getDayData(2027, 1, 1).lunar);
});
