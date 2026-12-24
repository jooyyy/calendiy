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

test('regions：预设、月名与周起始', () => {
  assert.deepEqual(REGION_KEYS, ['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'en-US']);
  assert.equal(normalizeRegion('xx'), 'zh-CN');
  assert.equal(regionDefaults('ja-JP').weekStart, 0);
  assert.equal(regionDefaults('zh-CN').weekStart, 1);
  assert.equal(regionDefaults('ja-JP').showRokuyo, true);
  assert.equal(monthDisplay('en-US', 1), 'JANUARY');
  assert.equal(monthDisplay('ja-JP', 1), '1月');
  assert.equal(monthDisplay('ko-KR', 1), '1월');
  assert.deepEqual(weekdayLabelsFor('en-US', 1), ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
  assert.equal(solarTermText('ja-JP', '惊蛰'), '啓蟄');
  assert.equal(solarTermText('ko-KR', '입춘' && '立春'), '입춘');
  assert.equal(solarTermText('en-US', '清明'), 'Clear and Bright');
});

test('regions：月网格本地化与格子小字', () => {
  const jp = buildRegionalMonth(2027, 1, { region: 'ja-JP' });
  assert.equal(jp.weekdayLabels[0], '日');
  assert.equal(jp.eraText, '令和9年');
  const day1 = jp.weeks.flat().find((c) => c && c.day === 1);
  assert.ok(day1);
  assert.ok(day1.rokuyo);
  const label = formatCellLabel(day1, { region: 'ja-JP', showSolarTerm: true, showRokuyo: true, showLunar: false });
  assert.ok(label && label.text);
  assert.equal(label.tone, 'accent'); // 1 月 1 日是元日
  const kr = buildRegionalMonth(2027, 1, { region: 'ko-KR' });
  assert.equal(kr.weekdayLabels[0], '일');
  assert.equal(kr.monthText, '1월');
  const en = buildRegionalMonth(2027, 7, { region: 'en-US' });
  const july4 = en.weeks.flat().find((c) => c && c.day === 4);
  const enLabel = formatCellLabel(july4, { region: 'en-US', showSolarTerm: false, showLunar: false });
  assert.equal(enLabel.text, 'Independence Day');
  assert.equal(contentLabels('ja-JP').notes, 'メモ');
  assert.equal(contentLabels('en-US').habits, 'HABITS');
});

test('regions：zh-TW 繁体转换与 zh-CN 节日沿用', () => {
  const tw = buildRegionalMonth(2026, 2, { region: 'zh-TW' });
  const cny = tw.weeks.flat().find((c) => c && c.month === 2 && c.day === 17);
  const label = formatCellLabel(cny, { region: 'zh-TW', showSolarTerm: true, showLunar: true });
  assert.equal(label.text, '春節');
  const cn = buildRegionalMonth(2026, 2, { region: 'zh-CN' });
  const cnCny = cn.weeks.flat().find((c) => c && c.month === 2 && c.day === 17);
  assert.ok(cnCny.festivals.includes('春节'));
});

test('i18n：五个语言键一致、插值与回退', () => {
  const baseKeys = Object.keys(MESSAGES['zh-CN']);
  for (const id of REGION_KEYS) {
    assert.deepEqual(Object.keys(MESSAGES[id]), baseKeys, `${id} 的键应与 zh-CN 一致`);
    assert.ok(t('photo.placeholder', {}, id));
  }
  assert.equal(t('rail.pages', { n: 12 }, 'en-US'), '12 pages');
  assert.equal(t('rail.pages', { n: 12 }, 'ja-JP'), '12ページ');
  assert.equal(normalizeUiLocale('fr-FR'), 'zh-CN');
  assert.equal(t('definitely.missing.key', {}, 'en-US'), 'definitely.missing.key');
  assert.ok(getDayData(2027, 1, 1).lunar);
});
