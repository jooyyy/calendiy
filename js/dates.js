// 中文日期表达解析（语音 / 文本 → 结构化日期）。
// 纯函数、无 DOM、无网络：浏览器和 node --test 共用同一份实现。
//
// 设计原则：宁可明确说“没听懂”，也不猜一个看起来合理的日期。
// 支持的说法见 README「日期解析支持哪些说法」。

export const KIND_DEFAULT_TITLE = {
  birthday: '生日',
  anniversary: '纪念日',
  festival: '节日',
  other: '重要日子'
};

const CN_DIGITS = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4,
  五: 5, 六: 6, 七: 7, 八: 8, 九: 9
};

const WEEKDAY_WORDS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

// 一 / 十五 / 二十三 / 廿三 / 卅一 / 三十一 这类中文数字
export function cnNumber(raw) {
  if (raw == null) return null;
  const s0 = String(raw).trim().replace(/\s+/g, '');
  if (!s0) return null;
  if (/^\d+$/.test(s0)) return Number(s0);

  let s = s0.replace(/^初/, '');
  let special = 0;
  if (s.startsWith('廿')) { special = 20; s = s.slice(1); }
  else if (s.startsWith('卅')) { special = 30; s = s.slice(1); }
  if (s === '') return special || null;

  const ten = s.indexOf('十');
  if (ten >= 0) {
    const tensRaw = s.slice(0, ten);
    const onesRaw = s.slice(ten + 1);
    const tens = tensRaw === '' ? 1 : CN_DIGITS[tensRaw];
    const ones = onesRaw === '' ? 0 : CN_DIGITS[onesRaw];
    if (tens == null || ones == null || tensRaw.length > 1 || onesRaw.length > 1) return null;
    return special + tens * 10 + ones;
  }
  if (s.length === 1 && CN_DIGITS[s] != null) return special + CN_DIGITS[s];
  return null;
}

export function detectKind(text) {
  if (/生日|寿辰|生辰|出生/.test(text)) return 'birthday';
  if (/纪念日|周年|结婚|相识|在一起/.test(text)) return 'anniversary';
  if (/节|过年|春节|除夕|中秋|端午|清明|元旦|圣诞|小年|腊八|重阳|七夕|元宵|万圣|感恩/.test(text)) return 'festival';
  return 'other';
}

export function parseTime(text) {
  let m = /(上午|下午|中午|晚上|早上|凌晨)?\s*(\d{1,2}|[一二三四五六七八九十]{1,2})\s*[点時时](?:(半)|([0-9]{1,2}|[一二三四五六七八九十]{1,2})\s*分?)?/.exec(text);
  if (m) {
    let hour = cnNumber(m[2]);
    if (hour == null) return null;
    let minute = m[3] === '半' ? 30 : (m[4] ? cnNumber(m[4]) : 0);
    if (minute == null || hour > 24 || minute > 59) return null;
    if ((m[1] === '下午' || m[1] === '晚上') && hour < 12) hour += 12;
    if (m[1] === '中午' && hour < 11) hour += 12;
    hour %= 24;
    return { time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, matched: m[0], index: m.index };
  }
  m = /(?<!\d)([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)(?!\d)/.exec(text);
  if (m) {
    return { time: `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`, matched: m[0], index: m.index };
  }
  return null;
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, n) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + n);
  return d;
}

// 在原句上把某个片段涂成等长空格：正则继续匹配，位置坐标不变。
function maskOut(text, span) {
  if (!span) return text;
  return text.slice(0, span.index) + ' '.repeat(span.text.length) + text.slice(span.index + span.text.length);
}

function stripSpans(text, spans) {
  let out = text;
  const sorted = [...spans].filter(Boolean).sort((a, b) => b.index - a.index);
  for (const span of sorted) {
    if (span.index >= 0) {
      out = out.slice(0, span.index) + ' ' + out.slice(span.index + span.text.length);
    }
  }
  return out;
}

function cleanTitle(text) {
  const t = text
    .replace(/[，,。.、;；:：!！?？~～—–\-\s]+/g, ' ')
    .replace(/^(在|于|是|的|给|和|跟|与)\s*/, '')
    .replace(/^(的|了)\s*/, '')
    .replace(/\s*(的|那天|当天|这一天|时候)$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^[的了吗呢啊吧]+$/.test(t)) return '';
  return t.slice(0, 40);
}

function resolveLunar(lunarApi, year, month, day, leap) {
  if (!lunarApi || !lunarApi.Lunar) return null;
  try {
    const signedMonth = leap ? -month : month;
    const solar = lunarApi.Lunar.fromYmd(year, signedMonth, day).getSolar();
    return { y: solar.getYear(), m: solar.getMonth(), d: solar.getDay() };
  } catch {
    return null;
  }
}

// 每年重复的农历日期要落到「某个公历年内」。
// 腊月/正月会跨公历年：优先在当前公历年里找，找不到再看上一个农历年
// （例如 2027 年的腊月二十三，实际在 2027 年 1 月）。
function resolveLunarInGregorianYear(lunarApi, gregorianYear, month, day, leap) {
  for (const lunarYear of [gregorianYear, gregorianYear - 1]) {
    const solar = resolveLunar(lunarApi, lunarYear, month, day, leap);
    if (solar && solar.y === gregorianYear) return { solar, lunarYear };
  }
  const solar = resolveLunar(lunarApi, gregorianYear, month, day, leap);
  return solar ? { solar, lunarYear: gregorianYear } : null;
}

function monthNumber(monthToken) {
  if (monthToken === '正月') return 1;
  if (monthToken === '冬月') return 11;
  if (monthToken === '腊月') return 12;
  return cnNumber(monthToken.replace('月', ''));
}

/**
 * 解析一句中文里的日期。
 *
 * @param {string} text 原句
 * @param {object} options
 *   - today: Date，相对日期（明天 / 下周三 / 月底）的锚点，默认现在
 *   - calendarYear: number，没有写年份时落到哪一年，默认今天的年份
 *   - calendarMonth: number，只说“八号”时落到哪个月，默认今天所在月
 *   - lunar: { Solar, Lunar }，用于农历换算；不传则农历日期会解析失败
 * @returns {object} { ok, original, ... }；ok=false 时带 error 和 message
 */
export function parseDateText(text, options = {}) {
  const original = String(text ?? '');
  const today = startOfDay(options.today instanceof Date ? options.today : new Date());
  const calendarYear = Number(options.calendarYear) || today.getFullYear();
  const calendarMonth = Number(options.calendarMonth) || today.getMonth() + 1;
  const lunarApi = options.lunar || null;

  const normalized = original
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/／/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return fail(original, 'empty', '没有听到内容，再说一次试试');
  }

  let mask = normalized;
  const spans = [];

  // ---------- 1. 年份：2026年 / 明年 / 今年 / 后年 ----------
  let explicitYear = null;
  let m = /(\d{4})\s*年/.exec(mask);
  if (m) {
    explicitYear = Number(m[1]);
    const span = { index: m.index, text: m[0] };
    spans.push(span);
    mask = maskOut(mask, span);
  } else {
    m = /(明年|后年|今年|本年)/.exec(mask);
    if (m) {
      const map = { 明年: 1, 后年: 2, 今年: 0, 本年: 0 };
      explicitYear = today.getFullYear() + map[m[1]];
      const span = { index: m.index, text: m[0] };
      spans.push(span);
      mask = maskOut(mask, span);
    }
  }

  // 农历提示词本身不参与匹配，但要从标题里去掉
  m = /(农历|阴历|旧历|老历)/.exec(normalized);
  const lunarHint = Boolean(m);
  if (m) {
    const span = { index: m.index, text: m[0] };
    spans.push(span);
    mask = maskOut(mask, span);
  }

  // ---------- 2. 时间（可选） ----------
  const timeInfo = parseTime(mask);
  if (timeInfo) {
    spans.push({ index: timeInfo.index, text: timeInfo.matched });
    mask = maskOut(mask, { index: timeInfo.index, text: timeInfo.matched });
  }

  // ---------- 3. 日期 ----------
  let hit = null;

  // 3a. “X月X日（号）”，含正月/冬月/腊月/闰月
  const monthDayRe = /(闰)?(正月|冬月|腊月|(\d{1,2}|[一二三四五六七八九十]{1,3})\s*月)\s*(初[一二三四五六七八九十]|廿[一二三四五六七八九]?|卅[一二]?|[二三]?十[一二三四五六七八九]?|[一二三四五六七八九十]|\d{1,2})\s*[日号]?/;
  m = monthDayRe.exec(mask);
  if (m) {
    const monthToken = m[2].replace(/\s+/g, '');
    const month = monthNumber(monthToken);
    const day = cnNumber(m[4]);
    const leap = Boolean(m[1]);
    const isLunar = lunarHint || leap || ['正月', '冬月', '腊月'].includes(monthToken);
    if (month == null || month < 1 || month > 12) {
      return fail(original, 'invalid-date', '这个月份我没看懂，再说一次');
    }
    if (day == null || day < 1 || day > 31) {
      return fail(original, 'invalid-date', '这个日期我没看懂，再说一次');
    }
    hit = { kind: 'month-day', month, day, lunar: isLunar, leap, matched: m[0], index: m.index };
  }

  // 3b. 3/8
  if (!hit) {
    m = /(?<!\d)(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)/.exec(mask);
    if (m) {
      const month = Number(m[1]);
      const day = Number(m[2]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        hit = { kind: 'month-day', month, day, lunar: lunarHint, leap: false, matched: m[0], index: m.index };
      } else {
        return fail(original, 'invalid-date', '这个日期我没看懂，再说一次');
      }
    }
  }

  // 3c. 这个月 / 下个月 + 十五号
  if (!hit) {
    m = /(这个月|本月|这月|下个月|下月)\s*(初[一二三四五六七八九十]|廿[一二三四五六七八九]?|卅[一二]?|[二三]?十[一二三四五六七八九]?|[一二三四五六七八九十]|\d{1,2})\s*[日号]?/.exec(mask);
    if (m) {
      const day = cnNumber(m[2]);
      const offset = /^下/.test(m[1]) ? 1 : 0;
      const target = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      if (day == null || day < 1 || day > daysInMonth(target.getFullYear(), target.getMonth() + 1)) {
        return fail(original, 'invalid-date', '这个日期我没看懂，再说一次');
      }
      hit = {
        kind: 'absolute',
        year: target.getFullYear(),
        month: target.getMonth() + 1,
        day,
        lunar: false,
        matched: m[0],
        index: m.index
      };
    }
  }

  // 3d. 月底 / 下个月底
  if (!hit) {
    m = /(下个?月|这个?月|本月)?\s*(?:月)?底/.exec(mask);
    if (m) {
      const offset = m[1] && /^下/.test(m[1]) ? 1 : 0;
      const target = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      const day = daysInMonth(target.getFullYear(), target.getMonth() + 1);
      hit = {
        kind: 'absolute',
        year: target.getFullYear(),
        month: target.getMonth() + 1,
        day,
        lunar: false,
        matched: m[0],
        index: m.index
      };
    }
  }

  // 3e. 下周 / 这周 + 星期几
  if (!hit) {
    m = /(下下周|下个?周|下个?星期|下个?礼拜|这个?周|这个?星期|这个?礼拜|本周|这周)\s*(?:星期|周|礼拜)?\s*([一二三四五六日天])/.exec(mask);
    if (m) {
      const weeksAhead = m[1].startsWith('下下') ? 2 : m[1].startsWith('下') ? 1 : 0;
      const weekdayFromMonday = ((WEEKDAY_WORDS[m[2]] + 6) % 7);
      const mondayThisWeek = addDays(today, -((today.getDay() + 6) % 7));
      const target = addDays(mondayThisWeek, weeksAhead * 7 + weekdayFromMonday);
      hit = {
        kind: 'absolute',
        year: target.getFullYear(),
        month: target.getMonth() + 1,
        day: target.getDate(),
        lunar: false,
        matched: m[0],
        index: m.index
      };
    }
  }

  // 3f. 明天 / 后天 / 大后天 / 今天 / 昨天
  if (!hit) {
    m = /(大后天|后天|明天|今天|今日|昨天)/.exec(mask);
    if (m) {
      const offsets = { 大后天: 3, 后天: 2, 明天: 1, 今天: 0, 今日: 0, 昨天: -1 };
      const target = addDays(today, offsets[m[1]]);
      hit = {
        kind: 'absolute',
        year: target.getFullYear(),
        month: target.getMonth() + 1,
        day: target.getDate(),
        lunar: false,
        matched: m[0],
        index: m.index
      };
    }
  }

  // 3g. 光说“八号”：落到正在编辑的月份
  if (!hit) {
    m = /(初[一二三四五六七八九十]|廿[一二三四五六七八九]?|卅[一二]?|[二三]?十[一二三四五六七八九]?|[一二三四五六七八九十]|\d{1,2})\s*[日号]/.exec(mask);
    if (m) {
      const day = cnNumber(m[1]);
      if (day != null && day >= 1 && day <= daysInMonth(calendarYear, calendarMonth)) {
        hit = {
          kind: 'absolute',
          year: calendarYear,
          month: calendarMonth,
          day,
          lunar: lunarHint,
          matched: m[0],
          index: m.index
        };
      }
    }
  }

  if (!hit) {
    return fail(original, 'no-date', '没听懂日期，再说一次。可以这样说：“三月八号，妈妈生日”。');
  }

  // ---------- 4. 组装成公历日期 ----------
  let solarDate = null;
  let lunarDate = null;
  let warning = null;
  const isLunar = Boolean(hit.lunar);

  if (isLunar) {
    if (!lunarApi) {
      return fail(original, 'no-lunar', '农历换算没有加载成功，刷新页面再试');
    }
    const targetYear = explicitYear ?? calendarYear;
    const leap = Boolean(hit.leap);
    const found = resolveLunarInGregorianYear(lunarApi, targetYear, hit.month, hit.day, leap);
    if (!found) {
      return fail(original, 'invalid-date', '这个农历日期不存在，检查一下月份和日子');
    }
    solarDate = found.solar;
    lunarDate = { year: found.lunarYear, month: hit.month, day: hit.day, leap };
    if (hit.day === 30) {
      warning = '农历三十不是每个月都有，个别年份会跳过这一天';
    }
  } else {
    const year = explicitYear ?? (hit.kind === 'absolute' ? hit.year : calendarYear);
    const month = hit.month;
    const day = hit.day;
    const dim = daysInMonth(year, month);
    if (month < 1 || month > 12 || day < 1 || day > dim) {
      return fail(original, 'invalid-date', `${year} 年 ${month} 月没有 ${day} 号，检查一下`);
    }
    solarDate = { y: year, m: month, d: day };
  }

  // ---------- 5. 标题、类型、重复 ----------
  const repeatSpan = /每年都要|每年一次|年年都要|每年|年年|重复/.exec(normalized);
  const repeatExplicit = Boolean(repeatSpan);
  if (repeatSpan) spans.push({ index: repeatSpan.index, text: repeatSpan[0] });

  const kind = detectKind(normalized);
  const repeatYearly = repeatExplicit || kind === 'birthday';

  spans.push({ index: hit.index, text: hit.matched });
  const leftover = cleanTitle(stripSpans(normalized, spans));
  const title = leftover || KIND_DEFAULT_TITLE[kind];

  const storedMonth = isLunar ? hit.month : solarDate.m;
  const storedDay = isLunar ? hit.day : solarDate.d;
  const storedYear = repeatYearly ? null : (explicitYear ?? solarDate.y);

  return {
    ok: true,
    original,
    title,
    kind,
    repeatYearly,
    time: timeInfo ? timeInfo.time : null,
    lunar: isLunar,
    leap: isLunar ? Boolean(hit.leap) : false,
    month: storedMonth,
    day: storedDay,
    year: storedYear,
    lunarMonth: isLunar ? hit.month : null,
    lunarDay: isLunar ? hit.day : null,
    lunarDate,
    solarDate,
    explicitYear,
    warning,
    stored: {
      month: storedMonth,
      day: storedDay,
      year: storedYear,
      lunar: isLunar,
      leap: isLunar ? Boolean(hit.leap) : false,
      title,
      kind,
      repeatYearly
    }
  };
}

function fail(original, error, message) {
  return {
    ok: false,
    original,
    error,
    message,
    title: '',
    kind: 'other',
    repeatYearly: false,
    lunar: false,
    month: null,
    day: null,
    year: null
  };
}

// 给界面用：把存下来的关键日期描述成一句话
export function describeKeydate(kd) {
  const kindText = { birthday: '生日', anniversary: '纪念日', festival: '节日', other: '其他' }[kd.kind] || '其他';
  const lunarText = kd.lunar ? `农历${monthNameZh(kd.month)}${dayNameZh(kd.day)}` : `${kd.month} 月 ${kd.day} 日`;
  const repeat = kd.repeatYearly ? ' · 每年' : kd.year ? ` · ${kd.year} 年` : '';
  return `${lunarText} · ${kindText}${repeat}`;
}

function monthNameZh(month) {
  return ['', '正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'][month] || `${month}月`;
}

function dayNameZh(day) {
  const names = ['', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
    '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
    '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'];
  return names[day] || String(day);
}
