// 日历内容本地化：暂时只保留简体中文（zh-CN）。
// 只做数据与纯函数，不碰 DOM；lunar.js 通过 calendar.js 注入。

import {
  getDayData, getYearFestivals, daysInMonth, dateKey, resolveKeydate
} from './calendar.js';

export const REGION_KEYS = ['zh-CN'];

export const REGIONS = {
  'zh-CN': {
    id: 'zh-CN', label: '简体中文', native: '简体中文', territory: '中国大陆',
    weekStart: 1, showLunar: true, showSolarTerm: true, showHolidays: true,
    colorWeekend: true
  }
};

export function normalizeRegion() {
  return 'zh-CN';
}

export function getRegion() {
  return REGIONS['zh-CN'];
}

export function regionDefaults() {
  const r = REGIONS['zh-CN'];
  return {
    weekStart: r.weekStart,
    showLunar: r.showLunar,
    showSolarTerm: r.showSolarTerm,
    showHolidays: r.showHolidays,
    colorWeekend: r.colorWeekend
  };
}

export function regionOptions() {
  return [REGIONS['zh-CN']];
}

const MONTH_ZH = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];

export function monthDisplay(region, month) {
  return MONTH_ZH[month - 1] || `${month}月`;
}

export function monthShort(region, month) {
  return `${month}月`;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function weekdayLabelsFor(region, weekStart = 0) {
  const out = [];
  for (let i = 0; i < 7; i++) out.push(WEEKDAYS[(weekStart + i) % 7]);
  return out;
}

export function eraLabel() {
  return '';
}

export function solarTermText(region, term) {
  if (!term) return null;
  return term;
}

export function lunarMonthLabel(region, lunar) {
  if (!lunar) return '';
  return `${lunar.monthName}月`;
}

export function lunarDayLabel(region, lunar) {
  if (!lunar) return '';
  return lunar.dayName;
}

// ---------- 节日 ----------

const holidayCache = new Map();

function mapAdd(map, y, m, d, name) {
  if (y == null || m == null || d == null) return;
  const key = dateKey(y, m, d);
  const list = map.get(key) || [];
  if (!list.includes(name)) list.push(name);
  map.set(key, list);
}

function buildZhCNHolidays(year) {
  const map = new Map();
  const festivals = getYearFestivals(year);
  for (const [key, list] of festivals) {
    const [y, m, d] = key.split('-').map(Number);
    for (const f of list) mapAdd(map, y, m, d, f.name);
  }
  return map;
}

export function regionHolidayMap(region, year) {
  if (holidayCache.has(year)) return holidayCache.get(year);
  const map = buildZhCNHolidays(year);
  holidayCache.set(year, map);
  return map;
}

// 月网格：和 calendar.js 的 buildMonth 返回结构一致。
export function buildRegionalMonth(year, month, options = {}) {
  const weekStart = options.weekStart ?? REGIONS['zh-CN'].weekStart;
  const showHolidays = options.showHolidays !== false;
  const keydates = options.keydates || [];

  const first = new Date(year, month - 1, 1);
  const offset = (first.getDay() - weekStart + 7) % 7;
  const dim = daysInMonth(year, month);
  const total = Math.ceil((offset + dim) / 7) * 7;

  const byDate = new Map();
  for (const kd of keydates) {
    const solar = resolveKeydate(kd, year);
    if (!solar || solar.y !== year) continue;
    const key = dateKey(solar.y, solar.m, solar.d);
    const list = byDate.get(key) || [];
    list.push(kd);
    byDate.set(key, list);
  }

  const today = new Date();
  const todayKey = dateKey(today.getFullYear(), today.getMonth() + 1, today.getDate());
  const cells = [];
  for (let i = 0; i < total; i++) {
    const day = i - offset + 1;
    if (day < 1 || day > dim) {
      cells.push(null);
      continue;
    }
    const base = getDayData(year, month, day);
    const key = base.key;
    const festivals = showHolidays ? base.festivals : [];
    const holiday = showHolidays ? base.holiday : null;
    const isWeekend = base.weekday === 0 || base.weekday === 6;
    cells.push({
      ...base,
      isWeekend,
      isToday: key === todayKey,
      keydates: byDate.get(key) || [],
      festivals,
      holiday
    });
  }

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return {
    region: 'zh-CN',
    year,
    month,
    weeks,
    weekdayLabels: weekdayLabelsFor('zh-CN', weekStart),
    firstWeekday: first.getDay(),
    eraText: '',
    monthText: monthDisplay('zh-CN', month)
  };
}

// 格子小字：返回 { text, tone }，tone: 'accent' | 'muted'
export function formatCellLabel(cell, opts = {}) {
  const keydates = cell.keydates || [];
  if (keydates.length) {
    const more = keydates.length > 1 ? ` +${keydates.length - 1}` : '';
    return { text: keydates[0].title + more, tone: 'accent' };
  }

  const rawFest = cell.festivals && cell.festivals.length
    ? (cell.festivals.find((name) => name !== cell.jieQi) || cell.festivals[0])
    : null;
  const fest = rawFest || null;
  const term = opts.showSolarTerm && cell.jieQi ? solarTermText('zh-CN', cell.jieQi) : null;

  if (fest) return { text: fest, tone: 'accent' };
  if (term) return { text: term, tone: 'muted' };

  if (opts.showLunar && cell.lunar) {
    if (cell.lunar.day === 1) return { text: lunarMonthLabel('zh-CN', cell.lunar), tone: 'muted' };
    return { text: lunarDayLabel('zh-CN', cell.lunar), tone: 'muted' };
  }
  return null;
}

const CONTENT_LABELS = {
  'zh-CN': { notes: '笔记', todo: '待办', habits: '习惯打卡', year: '年', habit: '习惯', yearly: '全年日历' }
};

export function contentLabels() {
  return CONTENT_LABELS['zh-CN'];
}

export function placeholderTextKey() {
  return 'photo.placeholder';
}
