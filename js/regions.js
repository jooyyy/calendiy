// 地区预设：语言、周起始、农历/节气/节日/六曜、以及各地区节日数据。
// 只做数据与纯函数，不碰 DOM；lunar.js 通过 calendar.js 注入。

import {
  getLunarApi, isLunarReady, getDayData, getYearFestivals,
  lunarToSolarInYear, daysInMonth, dateKey, resolveKeydate
} from './calendar.js';
import { MONTH_EN } from './config.js';

export const REGION_KEYS = ['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'en-US'];

export const REGIONS = {
  'zh-CN': {
    id: 'zh-CN', label: '简体中文', native: '简体中文', territory: '中国大陆',
    weekStart: 1, showLunar: true, showSolarTerm: true, showHolidays: true,
    showRokuyo: false, colorWeekend: true
  },
  'zh-TW': {
    id: 'zh-TW', label: '繁體中文', native: '繁體中文', territory: '台灣',
    weekStart: 0, showLunar: true, showSolarTerm: true, showHolidays: true,
    showRokuyo: false, colorWeekend: true
  },
  'ja-JP': {
    id: 'ja-JP', label: '日本語', native: '日本語', territory: '日本',
    weekStart: 0, showLunar: false, showSolarTerm: true, showHolidays: true,
    showRokuyo: true, colorWeekend: true
  },
  'ko-KR': {
    id: 'ko-KR', label: '한국어', native: '한국어', territory: '대한민국',
    weekStart: 0, showLunar: true, showSolarTerm: true, showHolidays: true,
    showRokuyo: false, colorWeekend: true
  },
  'en-US': {
    id: 'en-US', label: 'English', native: 'English', territory: 'United States',
    weekStart: 0, showLunar: false, showSolarTerm: false, showHolidays: true,
    showRokuyo: false, colorWeekend: true
  }
};

export function normalizeRegion(value) {
  return REGION_KEYS.includes(value) ? value : 'zh-CN';
}

export function getRegion(value) {
  return REGIONS[normalizeRegion(value)];
}

export function regionDefaults(value) {
  const r = getRegion(value);
  return {
    weekStart: r.weekStart,
    showLunar: r.showLunar,
    showSolarTerm: r.showSolarTerm,
    showHolidays: r.showHolidays,
    showRokuyo: r.showRokuyo,
    colorWeekend: r.colorWeekend
  };
}

export function regionOptions() {
  return REGION_KEYS.map((key) => REGIONS[key]);
}

const MONTH_ZH = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];

export function monthDisplay(region, month) {
  const id = normalizeRegion(region);
  if (id === 'en-US') return MONTH_EN[month - 1];
  if (id === 'ja-JP') return `${month}月`;
  if (id === 'ko-KR') return `${month}월`;
  return MONTH_ZH[month - 1];
}

export function monthShort(region, month) {
  const id = normalizeRegion(region);
  if (id === 'en-US') return MONTH_EN[month - 1].slice(0, 3);
  if (id === 'ja-JP') return `${month}月`;
  if (id === 'ko-KR') return `${month}월`;
  return `${month}月`;
}

const WEEKDAYS = {
  'zh-CN': ['日', '一', '二', '三', '四', '五', '六'],
  'zh-TW': ['日', '一', '二', '三', '四', '五', '六'],
  'ja-JP': ['日', '月', '火', '水', '木', '金', '土'],
  'ko-KR': ['일', '월', '화', '수', '목', '금', '토'],
  'en-US': ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
};

export function weekdayLabelsFor(region, weekStart = 0) {
  const labels = WEEKDAYS[normalizeRegion(region)] || WEEKDAYS['zh-CN'];
  const out = [];
  for (let i = 0; i < 7; i++) out.push(labels[(weekStart + i) % 7]);
  return out;
}

const ERA_JA = [
  { start: 2019, name: '令和', base: 2018 },
  { start: 1989, name: '平成', base: 1988 },
  { start: 1926, name: '昭和', base: 1925 }
];

export function eraLabel(region, year) {
  const id = normalizeRegion(region);
  if (id === 'ja-JP') {
    for (const e of ERA_JA) {
      if (year >= e.start) return `${e.name}${year - e.base}年`;
    }
    return '';
  }
  if (id === 'zh-TW' && year >= 1912) return `民國${year - 1911}年`;
  return '';
}

// ---------- 文本本地化 ----------

const TRAD_MAP = {
  '元旦': '元旦', '情人节': '情人節', '妇女节': '婦女節', '植树节': '植樹節',
  '消费者权益日': '消費者權益日', '愚人节': '愚人節', '劳动节': '勞動節',
  '青年节': '青年節', '儿童节': '兒童節', '建党节': '建黨節', '建军节': '建軍節',
  '教师节': '教師節', '国庆节': '國慶節', '平安夜': '平安夜', '圣诞节': '聖誕節',
  '春节': '春節', '元宵节': '元宵節', '龙抬头': '龍抬頭', '端午节': '端午節',
  '七夕': '七夕', '中元节': '中元節', '中秋节': '中秋節', '重阳节': '重陽節',
  '腊八节': '臘八節', '小年': '小年', '除夕': '除夕', '清明': '清明',
  '和平纪念日': '和平紀念日', '儿童节': '兒童節', '劳动节': '勞動節',
  '国庆日': '國慶日', '光复节': '光復節', '行宪纪念日': '行憲紀念日'
};

const TRAD_CHAR = { '腊': '臘', '闰': '閏', '节': '節', '惊': '驚', '蛰': '蟄', '满': '滿', '种': '種', '处': '處' };

function toTraditional(text) {
  if (!text) return text;
  if (TRAD_MAP[text]) return TRAD_MAP[text];
  return text.replace(/[腊闰节惊蛰满种处]/g, (ch) => TRAD_CHAR[ch] || ch);
}

const SOLAR_TERMS_ZH = ['立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒'];
const SOLAR_TERMS_JA = ['立春', '雨水', '啓蟄', '春分', '清明', '穀雨', '立夏', '小満', '芒種', '夏至', '小暑', '大暑', '立秋', '処暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒'];
const SOLAR_TERMS_KO = ['입춘', '우수', '경칩', '춘분', '청명', '곡우', '입하', '소만', '망종', '하지', '소서', '대서', '입추', '처서', '백로', '추분', '한로', '상강', '입동', '소설', '대설', '동지', '소한', '대한'];
const SOLAR_TERMS_EN = ['Beginning of Spring', 'Rain Water', 'Awakening of Insects', 'Spring Equinox', 'Clear and Bright', 'Grain Rain', 'Beginning of Summer', 'Grain Buds', 'Grain in Ear', 'Summer Solstice', 'Minor Heat', 'Major Heat', 'Beginning of Autumn', 'End of Heat', 'White Dew', 'Autumn Equinox', 'Cold Dew', "Frost's Descent", 'Beginning of Winter', 'Minor Snow', 'Major Snow', 'Winter Solstice', 'Minor Cold', 'Major Cold'];

export function solarTermText(region, term) {
  if (!term) return null;
  const id = normalizeRegion(region);
  const idx = SOLAR_TERMS_ZH.indexOf(term);
  if (id === 'zh-TW') return toTraditional(term);
  if (id === 'ja-JP') return idx >= 0 ? SOLAR_TERMS_JA[idx] : term;
  if (id === 'ko-KR') return idx >= 0 ? SOLAR_TERMS_KO[idx] : term;
  if (id === 'en-US') return idx >= 0 ? SOLAR_TERMS_EN[idx] : term;
  return term;
}

const ROKUYO = ['大安', '赤口', '先勝', '友引', '先負', '仏滅'];

export function rokuyoFor(lunar) {
  if (!lunar) return null;
  const m = Math.abs(lunar.month || 1);
  const d = lunar.day || 1;
  return ROKUYO[(m + d) % 6];
}

export function lunarMonthLabel(region, lunar) {
  if (!lunar) return '';
  const id = normalizeRegion(region);
  if (id === 'ko-KR') return `음력 ${lunar.month}월`;
  if (id === 'ja-JP') return `旧暦 ${lunar.month}月`;
  if (id === 'zh-TW') return `${toTraditional(lunar.monthName)}月`;
  if (id === 'zh-CN') return `${lunar.monthName}月`;
  return `${lunar.month}/${lunar.day}`;
}

export function lunarDayLabel(region, lunar) {
  if (!lunar) return '';
  const id = normalizeRegion(region);
  if (id === 'ko-KR') return `음력 ${lunar.month}/${lunar.day}`;
  if (id === 'ja-JP') return `旧暦 ${lunar.month}/${lunar.day}`;
  if (id === 'zh-TW') return toTraditional(lunar.dayName);
  if (id === 'zh-CN') return lunar.dayName;
  return `${lunar.month}/${lunar.day}`;
}

// ---------- 地区节日 ----------

const regionHolidayCache = new Map();

function mapAdd(map, y, m, d, name) {
  if (y == null || m == null || d == null) return;
  const key = dateKey(y, m, d);
  const list = map.get(key) || [];
  if (!list.includes(name)) list.push(name);
  map.set(key, list);
}

function addSolar(map, year, m, d, name) {
  mapAdd(map, year, m, d, name);
}

function addLunar(map, year, lunarYear, m, d, name) {
  if (!isLunarReady()) return;
  const { Lunar } = getLunarApi();
  try {
    const solar = Lunar.fromYmd(lunarYear, m, d).getSolar();
    if (solar.getYear() === year) mapAdd(map, solar.getYear(), solar.getMonth(), solar.getDay(), name);
  } catch { /* ignore */ }
}

function addDateShift(map, base, offsetDays, name) {
  if (!base) return;
  const dt = new Date(base.y, base.m - 1, base.d + offsetDays);
  mapAdd(map, dt.getFullYear(), dt.getMonth() + 1, dt.getDate(), name);
}

function nthWeekday(year, month, weekday, nth) {
  const first = new Date(year, month - 1, 1).getDay();
  const day = 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
  return day <= daysInMonth(year, month) ? day : null;
}

function lastWeekday(year, month, weekday) {
  const dim = daysInMonth(year, month);
  const last = new Date(year, month - 1, dim).getDay();
  return dim - ((last - weekday + 7) % 7);
}

function jaEquinox(year, spring) {
  const base = spring ? 20.8431 : 23.2488;
  const day = Math.floor(base + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  return day;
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

function buildZhTWHolidays(year) {
  const map = new Map();
  addSolar(map, year, 1, 1, '元旦');
  addLunar(map, year, year, 1, 1, '春節');
  try {
    if (isLunarReady()) {
      const { LunarYear, Lunar } = getLunarApi();
      const days = LunarYear.fromYear(year - 1).getMonth(12).getDayCount();
      const s = Lunar.fromYmd(year - 1, 12, days).getSolar();
      if (s.getYear() === year) mapAdd(map, s.getYear(), s.getMonth(), s.getDay(), '除夕');
    }
  } catch { /* ignore */ }
  addLunar(map, year, year, 1, 15, '元宵節');
  addSolar(map, year, 2, 28, '和平紀念日');
  addSolar(map, year, 4, 4, '兒童節');
  addSolar(map, year, 4, 5, '清明節');
  addSolar(map, year, 5, 1, '勞動節');
  addLunar(map, year, year, 5, 5, '端午節');
  addLunar(map, year, year, 8, 15, '中秋節');
  addSolar(map, year, 10, 10, '國慶日');
  return map;
}

function buildJPHolidays(year) {
  const map = new Map();
  const add = (m, d, name) => { if (d) addSolar(map, year, m, d, name); };
  add(1, 1, '元日');
  add(1, nthWeekday(year, 1, 1, 2), '成人の日');
  add(2, 11, '建国記念の日');
  add(2, 23, '天皇誕生日');
  add(3, jaEquinox(year, true), '春分の日');
  add(4, 29, '昭和の日');
  add(5, 3, '憲法記念日');
  add(5, 4, 'みどりの日');
  add(5, 5, 'こどもの日');
  add(7, nthWeekday(year, 7, 1, 3), '海の日');
  add(8, 11, '山の日');
  add(9, nthWeekday(year, 9, 1, 3), '敬老の日');
  add(9, jaEquinox(year, false), '秋分の日');
  add(10, nthWeekday(year, 10, 1, 2), 'スポーツの日');
  add(11, 3, '文化の日');
  add(11, 23, '勤労感謝の日');
  // 振替休日：周日与祝日重合时顺延到下一个非祝日
  const keys = [...map.keys()].sort();
  for (const key of keys) {
    const [y, m, d] = key.split('-').map(Number);
    const wd = new Date(y, m - 1, d).getDay();
    if (wd !== 0) continue;
    let dt = new Date(y, m - 1, d + 1);
    while (map.has(dateKey(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()))) {
      dt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1);
    }
    mapAdd(map, dt.getFullYear(), dt.getMonth() + 1, dt.getDate(), '振替休日');
  }
  return map;
}

function buildKRHolidays(year) {
  const map = new Map();
  addSolar(map, year, 1, 1, '신정');
  const seollal = lunarToSolarInYear(year, 1, 1);
  addDateShift(map, seollal, 0, '설날');
  addDateShift(map, seollal, -1, '설 연휴');
  addDateShift(map, seollal, 1, '설 연휴');
  addSolar(map, year, 3, 1, '삼일절');
  addLunar(map, year, year, 4, 8, '부처님 오신 날');
  addSolar(map, year, 5, 5, '어린이날');
  addSolar(map, year, 6, 6, '현충일');
  addSolar(map, year, 8, 15, '광복절');
  const chuseok = lunarToSolarInYear(year, 8, 15);
  addDateShift(map, chuseok, 0, '추석');
  addDateShift(map, chuseok, -1, '추석 연휴');
  addDateShift(map, chuseok, 1, '추석 연휴');
  addSolar(map, year, 10, 3, '개천절');
  addSolar(map, year, 10, 9, '한글날');
  addSolar(map, year, 12, 25, '기독탄신일');
  return map;
}

function buildUSHolidays(year) {
  const map = new Map();
  addSolar(map, year, 1, 1, "New Year's Day");
  addSolar(map, year, 1, nthWeekday(year, 1, 1, 3), 'MLK Day');
  addSolar(map, year, 2, nthWeekday(year, 2, 1, 3), "Presidents' Day");
  addSolar(map, year, 5, lastWeekday(year, 5, 1), 'Memorial Day');
  addSolar(map, year, 6, 19, 'Juneteenth');
  addSolar(map, year, 7, 4, 'Independence Day');
  addSolar(map, year, 9, nthWeekday(year, 9, 1, 1), 'Labor Day');
  addSolar(map, year, 10, nthWeekday(year, 10, 1, 2), 'Columbus Day');
  addSolar(map, year, 11, 11, 'Veterans Day');
  addSolar(map, year, 11, nthWeekday(year, 11, 4, 4), 'Thanksgiving');
  addSolar(map, year, 12, 25, 'Christmas');
  return map;
}

export function regionHolidayMap(region, year) {
  const id = normalizeRegion(region);
  const cacheKey = `${id}:${year}`;
  if (regionHolidayCache.has(cacheKey)) return regionHolidayCache.get(cacheKey);
  let map;
  if (id === 'zh-CN') map = buildZhCNHolidays(year);
  else if (id === 'zh-TW') map = buildZhTWHolidays(year);
  else if (id === 'ja-JP') map = buildJPHolidays(year);
  else if (id === 'ko-KR') map = buildKRHolidays(year);
  else map = buildUSHolidays(year);
  regionHolidayCache.set(cacheKey, map);
  return map;
}

// 月网格：和 calendar.js 的 buildMonth 返回结构一致，按地区本地化。
export function buildRegionalMonth(year, month, options = {}) {
  const region = normalizeRegion(options.region);
  const weekStart = options.weekStart ?? getRegion(region).weekStart;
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

  const holidayMap = showHolidays ? regionHolidayMap(region, year) : new Map();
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
    let festivals = [];
    let holiday = null;
    if (region === 'zh-CN') {
      festivals = showHolidays ? base.festivals : [];
      holiday = showHolidays ? base.holiday : null;
    } else {
      festivals = showHolidays ? (holidayMap.get(key) || []).slice() : [];
      holiday = festivals.length ? { name: festivals[0], work: false } : null;
    }
    const isWeekend = base.weekday === 0 || base.weekday === 6;
    cells.push({
      ...base,
      isWeekend,
      isToday: key === todayKey,
      keydates: byDate.get(key) || [],
      festivals,
      holiday,
      rokuyo: region === 'ja-JP' ? rokuyoFor(base.lunar) : null
    });
  }

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return {
    region,
    year,
    month,
    weeks,
    weekdayLabels: weekdayLabelsFor(region, weekStart),
    firstWeekday: first.getDay(),
    eraText: eraLabel(region, year),
    monthText: monthDisplay(region, month)
  };
}

// 格子小字：返回 { text, tone }，tone: 'accent' | 'muted'
export function formatCellLabel(cell, opts = {}) {
  const region = normalizeRegion(opts.region);
  const id = region;
  const keydates = cell.keydates || [];
  if (keydates.length) {
    const more = keydates.length > 1 ? ` +${keydates.length - 1}` : '';
    return { text: keydates[0].title + more, tone: 'accent' };
  }

  const rawFest = cell.festivals && cell.festivals.length
    ? (cell.festivals.find((name) => name !== cell.jieQi) || cell.festivals[0])
    : null;
  const fest = rawFest ? (id === 'zh-CN' ? rawFest : (id === 'zh-TW' ? toTraditional(rawFest) : rawFest)) : null;
  const term = opts.showSolarTerm && cell.jieQi ? solarTermText(id, cell.jieQi) : null;

  if (id === 'ja-JP') {
    if (fest) return { text: fest, tone: 'accent' };
    if (term) return { text: term, tone: 'muted' };
    if (opts.showRokuyo && cell.rokuyo) return { text: cell.rokuyo, tone: 'muted' };
    if (opts.showLunar && cell.lunar) {
      if (cell.lunar.day === 1) return { text: lunarMonthLabel(id, cell.lunar), tone: 'muted' };
      return { text: lunarDayLabel(id, cell.lunar), tone: 'muted' };
    }
    return null;
  }

  if (fest) return { text: fest, tone: 'accent' };
  if (term) return { text: term, tone: 'muted' };

  if (opts.showLunar && cell.lunar) {
    if (id === 'ko-KR') {
      if (cell.lunar.day === 1) return { text: lunarMonthLabel(id, cell.lunar), tone: 'muted' };
      return { text: lunarDayLabel(id, cell.lunar), tone: 'muted' };
    }
    if (id === 'en-US') {
      if (cell.lunar.day === 1) return { text: lunarMonthLabel(id, cell.lunar), tone: 'muted' };
      return { text: lunarDayLabel(id, cell.lunar), tone: 'muted' };
    }
    const monthLabel = cell.lunar.day === 1 ? lunarMonthLabel(id, cell.lunar) : null;
    if (monthLabel) return { text: monthLabel, tone: 'muted' };
    return { text: lunarDayLabel(id, cell.lunar), tone: 'muted' };
  }
  return null;
}


const CONTENT_LABELS = {
  'zh-CN': { notes: '笔记', todo: '待办', habits: '习惯打卡', year: '年', habit: '习惯', yearly: '全年日历' },
  'zh-TW': { notes: '筆記', todo: '待辦', habits: '習慣打卡', year: '年', habit: '習慣', yearly: '全年月曆' },
  'ja-JP': { notes: 'メモ', todo: 'やること', habits: '習慣トラッカー', year: '年', habit: '習慣', yearly: '年間カレンダー' },
  'ko-KR': { notes: '메모', todo: '할 일', habits: '습관 체크', year: '연', habit: '습관', yearly: '연간 달력' },
  'en-US': { notes: 'NOTES', todo: 'TO DO', habits: 'HABITS', year: 'YEAR', habit: 'Habit', yearly: 'YEARLY' }
};

export function contentLabels(region) {
  return CONTENT_LABELS[normalizeRegion(region)];
}

export function placeholderTextKey() {
  return 'photo.placeholder';
}
