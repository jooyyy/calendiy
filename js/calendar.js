// 月份网格、农历、节气、节日、周起始、关键日期落到格子。
// lunar.js 是 UMD 脚本，浏览器里挂在 window 上；测试里由 configureLunar 注入。
// 本模块只做数据，不碰 DOM 与 Canvas。

import { WEEKDAY_ZH } from './config.js';

let lunarApi = null;
const dayCache = new Map();
const festivalCache = new Map();

export function configureLunar(api) {
  lunarApi = api || null;
  dayCache.clear();
  festivalCache.clear();
}

function api() {
  if (!lunarApi || !lunarApi.Solar || !lunarApi.Lunar) {
    throw new Error('lunar.js 还没加载');
  }
  return lunarApi;
}

export function getLunarApi() {
  return lunarApi;
}

export function isLunarReady() {
  return Boolean(lunarApi && lunarApi.Solar && lunarApi.Lunar);
}

export function dateKey(y, m, d) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function weekdayLabels(weekStart = 1) {
  const labels = [];
  for (let i = 0; i < 7; i++) labels.push(WEEKDAY_ZH[(weekStart + i) % 7]);
  return labels;
}

// 一个公历日的全部日历信息（农历、节气、节日、法定休假）
export function getDayData(year, month, day) {
  const key = dateKey(year, month, day);
  if (dayCache.has(key)) return dayCache.get(key);

  const { Solar, HolidayUtil } = api();
  const solar = Solar.fromYmd(year, month, day);
  const lunar = solar.getLunar();
  const lunarMonth = lunar.getMonth();
  const leap = lunarMonth < 0;
  const monthName = lunar.getMonthInChinese();
  const dayName = lunar.getDayInChinese();
  const jieQi = lunar.getJieQi() || null;

  let holiday = null;
  if (HolidayUtil && typeof HolidayUtil.getHoliday === 'function') {
    try {
      const h = HolidayUtil.getHoliday(year, month, day);
      if (h) {
        holiday = { name: h.getName(), work: h.isWork(), target: h.getTarget ? h.getTarget() : null };
      }
    } catch {
      holiday = null;
    }
  }

  // 只显示 curated 的节日表；lunar.js 的 getFestivals 带很多冷门纪念日
  // （全国中小学生安全教育日之类），会把日历格子挤满。
  const festivals = (getYearFestivals(year).get(key) || []).map((f) => f.name);

  const data = {
    year,
    month,
    day,
    key,
    weekday: solar.getWeek(),
    lunar: {
      year: lunar.getYear(),
      month: Math.abs(lunarMonth),
      day: lunar.getDay(),
      leap,
      monthName,
      dayName
    },
    lunarText: jieQi || (lunar.getDay() === 1 ? `${monthName}月` : dayName),
    jieQi,
    festivals,
    holiday
  };
  dayCache.set(key, data);
  return data;
}

// 内置节日（公历固定 + 农历固定 + 清明），按公历年建表
export function getYearFestivals(year) {
  if (festivalCache.has(year)) return festivalCache.get(year);
  const map = new Map();
  const add = (solar, name, type) => {
    if (!solar || solar.getYear() !== year) return;
    const key = dateKey(solar.getYear(), solar.getMonth(), solar.getDay());
    const list = map.get(key) || [];
    if (!list.some((f) => f.name === name)) list.push({ name, type });
    map.set(key, list);
  };

  if (!isLunarReady()) {
    festivalCache.set(year, map);
    return map;
  }

  const { Solar, Lunar, LunarYear } = api();

  const solarFestivals = [
    [1, 1, '元旦'], [2, 14, '情人节'], [3, 8, '妇女节'], [3, 12, '植树节'],
    [3, 15, '消费者权益日'], [4, 1, '愚人节'], [5, 1, '劳动节'], [5, 4, '青年节'],
    [6, 1, '儿童节'], [7, 1, '建党节'], [8, 1, '建军节'], [9, 10, '教师节'],
    [10, 1, '国庆节'], [12, 24, '平安夜'], [12, 25, '圣诞节']
  ];
  for (const [m, d, name] of solarFestivals) {
    add(Solar.fromYmd(year, m, d), name, 'solar');
  }

  const lunarFestivals = [
    [1, 1, '春节'], [1, 15, '元宵节'], [2, 2, '龙抬头'],
    [5, 5, '端午节'], [7, 7, '七夕'], [7, 15, '中元节'],
    [8, 15, '中秋节'], [9, 9, '重阳节'], [12, 8, '腊八节'], [12, 23, '小年']
  ];
  // 正月/腊月会落在相邻的公历年，所以前后各算一个农历年
  for (const lunarYear of [year - 1, year, year + 1]) {
    for (const [m, d, name] of lunarFestivals) {
      try {
        add(Lunar.fromYmd(lunarYear, m, d).getSolar(), name, 'lunar');
      } catch { /* 该农历月没有这一天 */ }
    }
    // 除夕：腊月最后一天
    try {
      const days = LunarYear.fromYear(lunarYear).getMonth(12).getDayCount();
      add(Lunar.fromYmd(lunarYear, 12, days).getSolar(), '除夕', 'lunar');
    } catch { /* ignore */ }
  }

  // 清明是节气不是农历日，按公历 4 月初扫一遍
  for (let d = 1; d <= 10; d++) {
    try {
      const lunar = Solar.fromYmd(year, 4, d).getLunar();
      if (lunar.getJieQi() === '清明') add(Solar.fromYmd(year, 4, d), '清明', 'term');
    } catch { /* ignore */ }
  }

  festivalCache.set(year, map);
  return map;
}

// 农历 → 该公历年内对应的公历日；腊月/正月跨年时优先落在目标公历年
export function lunarToSolarInYear(year, month, day, leap = false) {
  if (!isLunarReady()) return null;
  const { Lunar } = api();
  const signed = leap ? -month : month;
  for (const lunarYear of [year, year - 1]) {
    try {
      const solar = Lunar.fromYmd(lunarYear, signed, day).getSolar();
      if (solar.getYear() === year) {
        return { y: solar.getYear(), m: solar.getMonth(), d: solar.getDay() };
      }
    } catch { /* 该年这个农历月没有这一天 */ }
  }
  try {
    const solar = Lunar.fromYmd(year, signed, day).getSolar();
    return { y: solar.getYear(), m: solar.getMonth(), d: solar.getDay() };
  } catch {
    return null;
  }
}

// 关键日期在某一年对应的公历日；不显示时返回 null
export function resolveKeydate(kd, year) {
  const targetYear = kd.repeatYearly ? year : (kd.year ?? year);
  if (!kd.repeatYearly && kd.year != null && kd.year !== year) return null;
  if (kd.lunar) {
    return lunarToSolarInYear(targetYear, kd.month, kd.day, Boolean(kd.leap));
  }
  if (kd.month < 1 || kd.month > 12 || kd.day < 1 || kd.day > daysInMonth(targetYear, kd.month)) {
    return null;
  }
  return { y: targetYear, m: kd.month, d: kd.day };
}

export function buildMonth(year, month, options = {}) {
  const {
    weekStart = 1,
    keydates = [],
    showHolidays = true
  } = options;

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
    const data = getDayData(year, month, day);
    const key = data.key;
    const isWeekend = data.weekday === 0 || data.weekday === 6;
    cells.push({
      ...data,
      isWeekend,
      isToday: key === todayKey,
      keydates: byDate.get(key) || [],
      festivals: showHolidays ? data.festivals : [],
      holiday: showHolidays ? data.holiday : null
    });
  }

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return {
    year,
    month,
    weeks,
    weekdayLabels: weekdayLabels(weekStart),
    firstWeekday: first.getDay()
  };
}

// 给确认卡/列表用：某条关键日期在这一年的实际公历日
export function describeResolved(kd, year) {
  const solar = resolveKeydate(kd, year);
  if (!solar) return null;
  const weekday = new Date(solar.y, solar.m - 1, solar.d).getDay();
  return { ...solar, weekday, weekdayText: '周' + WEEKDAY_ZH[weekday] };
}
