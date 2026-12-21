// Canvas 渲染整页日历。屏幕预览、PNG 导出、打印页都走这一份绘制逻辑。
// 所有尺寸用毫米作为用户坐标，再按 px/mm 缩放，所以换纸张只是换缩放比。

import { MONTH_EN, MONTH_ZH, WEEKDAY_ZH } from './config.js';
import { buildMonth } from './calendar.js';

export const THEMES = {
  paper: {
    id: 'paper',
    name: '素纸',
    paper: '#ffffff', paper2: '#f4f4f2', ink: '#34362c', ink2: '#4b4d40',
    muted: '#7f7c6c', line: 'rgba(52,54,44,0.16)', lineStrong: 'rgba(52,54,44,0.34)',
    accent: '#a56f55', accentSoft: '#efdfd4', accentText: '#8a5942', photoBg: '#f2f2f0'
  },
  ink: {
    id: 'ink',
    name: '墨黑',
    paper: '#191613', paper2: '#221e1a', ink: '#f3ecdf', ink2: '#d8cebd',
    muted: '#a79d8d', line: 'rgba(243,236,223,0.16)', lineStrong: 'rgba(243,236,223,0.3)',
    accent: '#d9815c', accentSoft: 'rgba(217,129,92,0.18)', accentText: '#e9a183', photoBg: '#221e1a'
  },
  kraft: {
    id: 'kraft',
    name: '暖褐',
    paper: '#e7dcc8', paper2: '#ddceb4', ink: '#33261a', ink2: '#4a3826',
    muted: '#77654e', line: 'rgba(51,38,26,0.16)', lineStrong: 'rgba(51,38,26,0.3)',
    accent: '#8a4b2a', accentSoft: '#e6cdb8', accentText: '#7a4123', photoBg: '#d8c7ab'
  }
};

const SERIF_CN = '"Songti SC","STSong","Noto Serif CJK SC","Songti TC",serif';
const SANS_CN = '-apple-system,"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",sans-serif';
const SERIF_LATIN = '"Instrument Serif","Songti SC",serif';
const HAND_CN = '"Kaiti SC","STKaiti","KaiTi","Kaiti TC","Songti SC",serif';
const LAZY_CN = '"ZichaoLazy","Kaiti SC","STKaiti","KaiTi","PingFang SC",sans-serif';
const MONO = 'ui-monospace,"SF Mono",Menlo,monospace';

const FONT_FAMILIES = {
  lazy: LAZY_CN,
  sans: SANS_CN,
  serif: SERIF_CN,
  badscript: '"CalBadScript","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  caveat: '"CalCaveat","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  comingsoon: '"CalComingSoon","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  daniel: '"CalDaniel","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  gochi: '"CalGochiHand","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  kalam: '"CalKalam","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  patrick: '"CalPatrickHand","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  reenie: '"CalReenieBeanie","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  schoolbell: '"CalSchoolbell","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
  walter: '"CalWalterTurncoat","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif',
};

// 日历里按组件类型拆分的文字样式：年月、星期、日期、农历/节气/节日
export const TEXT_TYPES = ['header', 'week', 'day', 'label'];

export function defaultTextStyles(font = 'lazy') {
  return {
    header: { font, weight: font === 'sans' ? 500 : 400 },
    week: { font, weight: font === 'sans' ? 500 : 400 },
    day: { font, weight: font === 'sans' ? 500 : 300 },
    label: { font, weight: 400 }
  };
}

export function normalizeTextStyles(raw, fallbackFont = 'lazy') {
  const fallback = FONT_FAMILIES[fallbackFont] ? fallbackFont : 'lazy';
  const base = defaultTextStyles(fallback);
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const type of TEXT_TYPES) {
    const item = source[type] && typeof source[type] === 'object' ? source[type] : {};
    const font = FONT_FAMILIES[item.font] ? item.font : base[type].font;
    const rawWeight = Number(item.weight);
    const weight = [300, 400, 700].includes(rawWeight) ? rawWeight : base[type].weight;
    out[type] = { font, weight };
  }
  return out;
}

function textStyleFor(opts, type) {
  const styles = opts && opts.textStyles;
  const item = styles && styles[type] && typeof styles[type] === 'object' ? styles[type] : null;
  const legacyFont = opts && FONT_FAMILIES[opts.font] ? opts.font : 'lazy';
  const font = item && FONT_FAMILIES[item.font] ? item.font : legacyFont;
  const rawWeight = item ? Number(item.weight) : NaN;
  const weight = [300, 400, 700].includes(rawWeight) ? rawWeight : (type === 'day' ? 300 : 400);
  return { font, family: FONT_FAMILIES[font] || LAZY_CN, weight: String(weight) };
}

export const LAYOUTS = {
  stack: { id: 'stack', name: '上图下历', hint: '照片在上，日期格在下' },
  bleed: { id: 'bleed', name: '满版出血', hint: '照片铺满，日历压在角落' },
  split: { id: 'split', name: '左图右历', hint: '适合横向纸张' }
};

export function getPaperMm(sizeId, orientation = 'portrait', sizes) {
  const preset = sizes[sizeId] || sizes.a4;
  const [w, h] = preset.mm;
  return orientation === 'landscape' ? { w: h, h: w } : { w, h };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function setFont(ctx, size, family, weight = '400') {
  ctx.font = `${weight} ${size}px ${family}`;
}

function measureTracked(ctx, text, track) {
  const chars = [...text];
  let width = 0;
  for (const ch of chars) width += ctx.measureText(ch).width + track;
  return Math.max(0, width - track);
}

function drawTracked(ctx, text, x, y, track, align = 'left') {
  const width = measureTracked(ctx, text, track);
  let cx = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
  for (const ch of [...text]) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + track;
  }
  return width;
}

function ellipsize(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) out = out.slice(0, -1);
  return out.length ? out + '…' : '';
}

// 按最大宽度缩字号，再不行就省略
function fitText(ctx, text, maxWidth, baseSize, minSize, family, weight = '400') {
  if (!text) return { text: '', size: baseSize };
  let size = baseSize;
  setFont(ctx, size, family, weight);
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= Math.max(0.05, size * 0.04);
    setFont(ctx, size, family, weight);
  }
  return { text: ellipsize(ctx, text, maxWidth), size };
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// ---------- 裁切数学（也是预览拖拽用的纯函数） ----------

export function defaultCrop() {
  return { zoom: 1, cx: 0.5, cy: 0.5 };
}

export function clampCrop(crop, imgW, imgH, boxW, boxH) {
  const c = { ...defaultCrop(), ...(crop || {}) };
  const zoom = clamp(Number(c.zoom) || 1, 1, 4);
  const base = Math.max(boxW / imgW, boxH / imgH);
  const sw = Math.min(imgW, boxW / (base * zoom));
  const sh = Math.min(imgH, boxH / (base * zoom));
  const cx = sw >= imgW ? 0.5 : clamp(Number(c.cx) || 0.5, (sw / 2) / imgW, 1 - (sw / 2) / imgW);
  const cy = sh >= imgH ? 0.5 : clamp(Number(c.cy) || 0.5, (sh / 2) / imgH, 1 - (sh / 2) / imgH);
  return { zoom, cx, cy };
}

export function coverSourceRect(imgW, imgH, boxW, boxH, crop) {
  const c = clampCrop(crop, imgW, imgH, boxW, boxH);
  const base = Math.max(boxW / imgW, boxH / imgH);
  const s = base * c.zoom;
  const sw = Math.min(imgW, boxW / s);
  const sh = Math.min(imgH, boxH / s);
  const sx = clamp(c.cx * imgW - sw / 2, 0, Math.max(0, imgW - sw));
  const sy = clamp(c.cy * imgH - sh / 2, 0, Math.max(0, imgH - sh));
  return { sx, sy, sw, sh, ...c };
}

export function panCrop(crop, dxPx, dyPx, boxPx, imgW, imgH) {
  const c = clampCrop(crop, imgW, imgH, boxPx.w, boxPx.h);
  const s = Math.max(boxPx.w / imgW, boxPx.h / imgH) * c.zoom;
  const next = {
    ...c,
    cx: c.cx - (dxPx / s) / imgW,
    cy: c.cy - (dyPx / s) / imgH
  };
  return clampCrop(next, imgW, imgH, boxPx.w, boxPx.h);
}

export function zoomCrop(crop, zoom) {
  return { ...defaultCrop(), ...(crop || {}), zoom: clamp(Number(zoom) || 1, 1, 4) };
}

// ---------- 几何 ----------

function stackMetrics(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const innerW = w - pad * 2;
  const topInset = Math.min(pad, h * 0.02);
  const headerH = Math.min(h * 0.045, innerW * 0.075);
  const gap = h * 0.022;
  const gridMin = h * 0.30;
  const photoY = topInset + headerH + h * 0.01;
  const minPhotoH = h * 0.18;
  const maxPhotoH = Math.max(h * 0.34, h - pad - gridMin - gap * 1.4 - photoY);
  return { pad, innerW, topInset, headerH, gap, gridMin, photoY, minPhotoH, maxPhotoH };
}

// 上图下历：日期区宽度可独立调整并保持居中；高度通过拖日期区上沿与照片联动
export function getDateFrameLimits(paper) {
  const m = stackMetrics(paper);
  const minW = m.innerW * 0.5;
  return {
    minW,
    maxW: m.innerW,
    minWFrac: 0.5,
    maxWFrac: 1
  };
}

// 上图下历：照片宽高都可拖动；高度以底部日期格至少保留 gridMin 为界
export function getPhotoFrameLimits(paper) {
  const m = stackMetrics(paper);
  const minPhotoW = m.innerW * 0.3;
  return {
    min: m.minPhotoH / paper.h,
    max: m.maxPhotoH / paper.h,
    minH: m.minPhotoH,
    maxH: m.maxPhotoH,
    minW: minPhotoW,
    maxW: m.innerW,
    minWFrac: 0.3,
    maxWFrac: 1
  };
}

function baseGeometry(paper, layout, opts) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const portrait = h >= w;
  const topH = opts.showTopTitle ? Math.min(w, h) * 0.048 : 0;

  if (layout === 'bleed') {
    const cardW = portrait ? w * 0.84 : w * 0.52;
    const cardH = portrait ? h * 0.4 : h * 0.66;
    const card = {
      x: portrait ? pad : w - pad - cardW,
      y: h - pad - cardH,
      w: cardW,
      h: cardH
    };
    const cardPad = cardH * 0.05;
    const monthH = cardH * 0.15;
    const footerH = 0;
    const month = { x: card.x + cardPad, y: card.y + cardPad, w: card.w - cardPad * 2, h: monthH };
    const grid = {
      x: card.x + cardPad,
      y: month.y + monthH,
      w: card.w - cardPad * 2,
      h: card.y + card.h - cardPad - footerH - (month.y + monthH)
    };
    return {
      pad, topH, portrait, card, cardPad,
      photo: { x: 0, y: 0, w, h },
      month, grid,
      footer: { x: card.x + cardPad, y: card.y + card.h - cardPad - footerH * 0.72, w: card.w - cardPad * 2, h: footerH },
      topbar: { x: pad, y: pad, w: w - pad * 2, h: Math.min(w, h) * 0.06 }
    };
  }

  if (layout === 'split') {
    const photoW = w * 0.46;
    const x = photoW + pad;
    const width = w - x - pad;
    const monthTop = pad + topH + h * 0.016;
    const monthH = Math.min(h * 0.1, width * 0.42);
    const footerH = 0;
    const gridY = monthTop + monthH + h * 0.022;
    return {
      pad, topH, portrait, photoW,
      photo: { x: 0, y: 0, w: photoW, h },
      month: { x, y: monthTop, w: width, h: monthH },
      grid: { x, y: gridY, w: width, h: h - pad - footerH - gridY },
      footer: { x, y: h - pad - footerH * 0.72, w: width, h: footerH },
      topbar: { x, y: pad, w: width, h: Math.min(w, h) * 0.06 }
    };
  }

  // stack：年+英文月吸顶在右上角，照片按原图比例自适应，日期格在下方
  const { innerW, topInset, headerH, gap, photoY, minPhotoH, maxPhotoH } = stackMetrics(paper);
  const footerH = 0;

  const img = opts.photo && opts.photo.image;
  const rawFrame = opts.photoFrame;
  const frameObj = rawFrame && typeof rawFrame === 'object' ? rawFrame : null;
  const frameH = frameObj ? Number(frameObj.h) : Number(rawFrame);
  const frameW = frameObj ? Number(frameObj.w) : NaN;
  const hasH = Number.isFinite(frameH) && frameH > 0;
  const hasW = Number.isFinite(frameW) && frameW > 0;
  const minPhotoW = innerW * 0.3;
  let photoW = innerW;
  let photoH = innerW * 0.68;
  if (img && img.naturalWidth && img.naturalHeight) {
    const ratio = img.naturalHeight / img.naturalWidth;
    photoH = innerW * ratio;
    if (photoH > maxPhotoH) {
      photoH = maxPhotoH;
      photoW = photoH / ratio;
    } else if (photoH < minPhotoH) {
      photoH = minPhotoH;
      photoW = innerW;
    }
  }
  if (hasH) photoH = clamp(frameH * h, minPhotoH, maxPhotoH);
  if (hasW) photoW = clamp(frameW * innerW, minPhotoW, innerW);
  else if (hasH) photoW = innerW;
  const photoX = pad + (innerW - photoW) / 2;
  const gridY = photoY + photoH + gap;
  const rawDate = opts.dateFrame;
  const frameDateW = rawDate && typeof rawDate === 'object' ? Number(rawDate.w) : NaN;
  const dateW = Number.isFinite(frameDateW) && frameDateW > 0 ? clamp(frameDateW, 0.5, 1) : 0.9;
  const gridW = innerW * dateW;
  // 日期格顶部跟随照片下沿，底部固定，行高随剩余空间联动
  const gridH = Math.max(h * 0.2, h - pad - footerH - gridY - gap * 0.5);
  return {
    pad, topH, portrait,
    photo: { x: photoX, y: photoY, w: photoW, h: photoH },
    month: { x: pad, y: topInset, w: innerW, h: headerH },
    grid: { x: pad + (innerW - gridW) / 2, y: gridY, w: gridW, h: gridH },
    footer: { x: pad, y: h - pad - footerH * 0.72, w: innerW, h: footerH },
    topbar: { x: pad, y: topInset, w: innerW, h: headerH }
  };
}

export function getPhotoAreaMm(layout, paper, image, frame = null) {
  const g = baseGeometry(paper, layout, {
    showTopTitle: true,
    showFooter: true,
    photo: image ? { image } : null,
    photoFrame: frame
  });
  return g.photo;
}

export function getLayoutGeometry(paper, layout, opts = {}) {
  return baseGeometry(paper, layout, {
    showTopTitle: true,
    showFooter: true,
    ...opts
  });
}

// ---------- 绘制 ----------

function drawPaper(ctx, paper, theme) {
  ctx.fillStyle = theme.paper;
  ctx.fillRect(0, 0, paper.w, paper.h);
}

function drawPhoto(ctx, rect, opts, theme, radius) {
  const image = opts.photo && opts.photo.image;
  ctx.save();
  if (radius) {
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
  }
  if (image && image.naturalWidth) {
    const src = coverSourceRect(image.naturalWidth, image.naturalHeight, rect.w, rect.h, opts.crop);
    ctx.drawImage(image, src.sx, src.sy, src.sw, src.sh, rect.x, rect.y, rect.w, rect.h);
  } else {
    ctx.fillStyle = theme.photoBg;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    setFont(ctx, Math.min(rect.w, rect.h) * 0.05, SANS_CN);
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('没有照片', rect.x + rect.w / 2, rect.y + rect.h / 2);
  }
  ctx.restore();
}

function sampleBadge(ctx, x, y, theme, light = false) {
  const text = '样张';
  setFont(ctx, 2.1, SANS_CN, '500');
  const tw = ctx.measureText(text).width;
  const w = tw + 3.4;
  const h = 4.4;
  ctx.save();
  ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : theme.accentSoft;
  roundRect(ctx, x - w, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = light ? '#3a342c' : theme.accentText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x - w / 2, y + h / 2 + 0.1);
  ctx.restore();
}

function drawTopbar(ctx, rect, opts, theme, light = false) {
  if (!opts.showTopTitle) return;
  const color = light ? 'rgba(255,255,255,0.92)' : theme.muted;
  const strong = light ? '#ffffff' : theme.ink2;
  const title = (opts.titleText || `CALENDAR ${opts.year}`).toUpperCase();
  setFont(ctx, 2.25, SANS_CN, '500');
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  drawTracked(ctx, title, rect.x, rect.y + rect.h / 2, 0.45);

  setFont(ctx, 2.25, MONO, '400');
  ctx.fillStyle = strong;
  ctx.textAlign = 'right';
  ctx.fillText(`${String(opts.year)}`, rect.x + rect.w, rect.y + rect.h / 2);
}

function drawYearMonth(ctx, rect, opts, theme, colorInk, colorMuted, align = 'left', hits = null) {
  // 年份在左，英文月份在右；两者顶部对齐，吸顶展示
  const style = textStyleFor(opts, 'header');
  const family = style.family;
  const en = MONTH_EN[opts.month - 1].toUpperCase();
  const monthSize = Math.min(rect.h * 0.58, rect.w * 0.065);
  const yearSize = monthSize * 0.62;
  const track = style.font === 'lazy' ? monthSize * 0.02 : monthSize * 0.08;
  setFont(ctx, monthSize, family, style.weight);
  const enW = measureTracked(ctx, en, track);
  const yearText = String(opts.year);
  setFont(ctx, yearSize, family, style.weight);
  const yearW = ctx.measureText(yearText).width;
  const gap = monthSize * 0.45;
  const total = yearW + gap + enW;
  const x0 = align === 'right' ? rect.x + rect.w - total : rect.x;

  // 以实际字形顶部对齐，而不是基线
  setFont(ctx, monthSize, family, style.weight);
  const monthCap = ctx.measureText('M').actualBoundingBoxAscent || monthSize * 0.72;
  setFont(ctx, yearSize, family, style.weight);
  const yearCap = ctx.measureText('2').actualBoundingBoxAscent || yearSize * 0.72;
  const monthBaseline = rect.y + monthCap;
  const yearBaseline = rect.y + yearCap;

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  setFont(ctx, yearSize, family, style.weight);
  ctx.fillStyle = colorMuted;
  ctx.fillText(yearText, x0, yearBaseline);

  setFont(ctx, monthSize, family, style.weight);
  ctx.fillStyle = colorInk;
  drawTracked(ctx, en, x0 + yearW + gap, monthBaseline, track, 'left');

  if (hits) {
    const cap = Math.max(monthCap, yearCap);
    hits.push({ type: 'header', x: x0 - 0.6, y: rect.y - 0.4, w: total + 1.2, h: cap + 1.2 });
  }
}

function drawMonthTitle(ctx, rect, opts, theme, colorInk, colorMuted, hits = null) {
  drawYearMonth(ctx, rect, opts, theme, colorInk, colorMuted, 'left', hits);
}

// stack 的页眉：右上角一行「年份 + 英文月份」
function drawStackHeader(ctx, rect, opts, theme, hits = null) {
  drawYearMonth(ctx, rect, opts, theme, theme.ink, theme.muted, 'right', hits);
}

function drawFooter() {}

function drawWeekHeader(ctx, rect, labels, opts, theme, cellW, hits = null) {
  const style = textStyleFor(opts, 'week');
  const size = clamp(cellW * 0.115, 1.5, 2.8);
  setFont(ctx, size, style.family, style.weight);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  labels.forEach((label, i) => {
    const dayIndex = (opts.weekStart + i) % 7;
    const weekend = dayIndex === 0 || dayIndex === 6;
    ctx.fillStyle = weekend && opts.colorWeekend ? theme.accentText : theme.muted;
    ctx.fillText(label, rect.x + cellW * (i + 0.5), rect.y + rect.h * 0.56);
  });
  if (hits) {
    hits.push({ type: 'week', x: rect.x, y: rect.y + rect.h * 0.12, w: rect.w, h: rect.h * 0.76 });
  }
}

// 日期格下方只占一行：优先关键日期/节日/节气，没有就显示农历；
// 农历初一（月份）与节气/节日同一天时写成「正月/立春」
function cellLabel(cell, opts, theme) {
  let extra = null;
  let color = theme.accentText;
  if (cell.keydates && cell.keydates.length) {
    const more = cell.keydates.length > 1 ? ` +${cell.keydates.length - 1}` : '';
    extra = cell.keydates[0].title + more;
    color = theme.accent;
  } else {
    const fest = cell.festivals && cell.festivals.length
      ? (cell.festivals.find((name) => name !== cell.jieQi) || cell.festivals[0])
      : null;
    if (fest) {
      extra = fest;
    } else if (opts.showSolarTerm && cell.jieQi) {
      extra = cell.jieQi;
    }
  }

  const monthLabel = opts.showLunar && cell.lunar && cell.lunar.day === 1
    ? `${cell.lunar.monthName}月`
    : null;
  if (monthLabel && extra) return { text: `${monthLabel}/${extra}`, color };
  if (monthLabel) return { text: monthLabel, color: theme.muted };
  if (extra) return { text: extra, color };
  if (opts.showLunar && cell.lunar && cell.lunar.dayName) {
    return { text: cell.lunar.dayName, color: theme.muted };
  }
  return null;
}

function drawCells(ctx, rect, cells, opts, theme, cellW, rowH, rows, hits = null) {
  const pad = Math.min(cellW, rowH) * 0.08;
  const daySize = clamp(Math.min(cellW * 0.27, rowH * 0.37), 1.95, 7.8);
  const labelSize = clamp(Math.min(cellW * 0.105, rowH * 0.15), 1.05, 2.7);
  const dayStyle = textStyleFor(opts, 'day');
  const labelStyle = textStyleFor(opts, 'label');

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 7; col++) {
      const cell = cells[row * 7 + col];
      if (!cell) continue;
      const x = rect.x + col * cellW;
      const y = rect.y + row * rowH;
      const cx = x + cellW / 2;
      const isWeekend = cell.isWeekend;
      const dayColor = isWeekend && opts.colorWeekend ? theme.accent : theme.ink;

      if (hits) {
        hits.push({ type: 'day', x: x + cellW * 0.1, y: y + rowH * 0.02, w: cellW * 0.8, h: rowH * 0.54 });
        hits.push({ type: 'label', x: x + cellW * 0.04, y: y + rowH * 0.56, w: cellW * 0.92, h: rowH * 0.42 });
      }

      // 公历日：水平居中
      setFont(ctx, daySize, dayStyle.family, dayStyle.weight);
      ctx.fillStyle = dayColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const numberBaseline = y + pad + daySize * 0.8;
      const dayText = String(cell.day);
      ctx.fillText(dayText, cx, numberBaseline);
      const dayTextWidth = ctx.measureText(dayText).width;

      // 今天：预览里在日子下面画一小段线，导出时不画
      if (opts.markToday && cell.isToday) {
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = Math.max(0.28, daySize * 0.055);
        ctx.beginPath();
        ctx.moveTo(cx - dayTextWidth / 2, numberBaseline + daySize * 0.16);
        ctx.lineTo(cx + dayTextWidth / 2, numberBaseline + daySize * 0.16);
        ctx.stroke();
      }

      // 第二行标签（农历 / 节气 / 节日 / 关键日期）始终保持一行
      const label = cellLabel(cell, opts, theme);
      if (label) {
        const lunarBaseline = Math.min(y + rowH - pad * 0.65, numberBaseline + labelSize * 3.1);
        const fitted = fitText(ctx, label.text, cellW - pad * 2, labelSize, labelSize * 0.62, labelStyle.family, labelStyle.weight);
        setFont(ctx, fitted.size, labelStyle.family, labelStyle.weight);
        ctx.fillStyle = label.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(fitted.text, cx, lunarBaseline);
      }
    }
  }
}

function drawCalendarBlock(ctx, rect, data, opts, theme, maxRowHeight = Infinity, hits = null) {
  const rows = data.weeks.length;
  const cellW = rect.w / 7;
  const headerH = Math.min(cellW * 0.34, rect.h * 0.12);
  let rowH = (rect.h - headerH) / rows;
  if (Number.isFinite(maxRowHeight)) rowH = Math.min(rowH, maxRowHeight);
  const usedH = headerH + rowH * rows;

  drawWeekHeader(ctx, { x: rect.x, y: rect.y, w: rect.w, h: headerH }, data.weekdayLabels, opts, theme, cellW, hits);
  drawCells(ctx, { x: rect.x, y: rect.y + headerH, w: rect.w, h: rowH * rows }, data.weeks.flat(), opts, theme, cellW, rowH, rows, hits);

  return usedH;
}

function drawPhotoOverlay(ctx, rect, opts, theme, position) {
  if (!opts.photo || !opts.photo.isSample) return;
  if (position === 'top-right') sampleBadge(ctx, rect.x + rect.w - 2.4, rect.y + 2.4, theme, true);
  if (position === 'bottom-left') sampleBadge(ctx, rect.x + 22, rect.y + rect.h - 3.2, theme, true);
}

function drawPhotoGrip(ctx, x, y, w, h, axis, theme) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.strokeStyle = theme.lineStrong;
  ctx.lineWidth = 0.3;
  roundRect(ctx, x, y, w, h, Math.min(w, h) / 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = theme.muted;
  ctx.lineWidth = 0.36;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (axis === 'v') {
    ctx.moveTo(cx, cy - 1.15);
    ctx.lineTo(cx, cy + 1.15);
    ctx.moveTo(cx - 1.0, cy - 0.35);
    ctx.lineTo(cx, cy - 1.35);
    ctx.lineTo(cx + 1.0, cy - 0.35);
    ctx.moveTo(cx - 1.0, cy + 0.35);
    ctx.lineTo(cx, cy + 1.35);
    ctx.lineTo(cx + 1.0, cy + 0.35);
  } else {
    ctx.moveTo(cx - 1.15, cy);
    ctx.lineTo(cx + 1.15, cy);
    ctx.moveTo(cx - 0.35, cy - 1.0);
    ctx.lineTo(cx - 1.35, cy);
    ctx.lineTo(cx - 0.35, cy + 1.0);
    ctx.moveTo(cx + 0.35, cy - 1.0);
    ctx.lineTo(cx + 1.35, cy);
    ctx.lineTo(cx + 0.35, cy + 1.0);
  }
  ctx.stroke();
}

function drawPhotoHandle(ctx, rect, theme) {
  // 仅屏幕预览显示：下沿调高度，左右两侧调宽度
  const bottomW = Math.min(rect.w * 0.2, 15);
  const bottomH = 4.2;
  const sideW = 4.2;
  const sideH = Math.min(rect.h * 0.28, 15);
  ctx.save();
  drawPhotoGrip(ctx, rect.x + rect.w / 2 - bottomW / 2, rect.y + rect.h - bottomH / 2, bottomW, bottomH, 'v', theme);
  drawPhotoGrip(ctx, rect.x - sideW / 2, rect.y + rect.h / 2 - sideH / 2, sideW, sideH, 'h', theme);
  drawPhotoGrip(ctx, rect.x + rect.w - sideW / 2, rect.y + rect.h / 2 - sideH / 2, sideW, sideH, 'h', theme);
  ctx.restore();
}

function drawDateHandle(ctx, rect, theme) {
  // 仅屏幕预览显示：上沿调日期区高度（与照片高度联动），左右两侧调宽度
  const topW = Math.min(rect.w * 0.2, 15);
  const topH = 4.2;
  const sideW = 4.2;
  const sideH = Math.min(rect.h * 0.28, 15);
  ctx.save();
  drawPhotoGrip(ctx, rect.x + rect.w / 2 - topW / 2, rect.y - topH / 2, topW, topH, 'v', theme);
  drawPhotoGrip(ctx, rect.x - sideW / 2, rect.y + rect.h / 2 - sideH / 2, sideW, sideH, 'h', theme);
  drawPhotoGrip(ctx, rect.x + rect.w - sideW / 2, rect.y + rect.h / 2 - sideH / 2, sideW, sideH, 'h', theme);
  ctx.restore();
}

function drawStack(ctx, paper, g, opts, theme, hits = null) {
  drawStackHeader(ctx, g.month, opts, theme, hits);
  drawPhoto(ctx, g.photo, opts, theme, Math.min(paper.w, paper.h) * 0.008);
  drawPhotoOverlay(ctx, g.photo, opts, theme, 'top-right');
  if (opts.showPhotoHandle && opts.photo && opts.photo.image) drawPhotoHandle(ctx, g.photo, theme);

  const data = buildMonth(opts.year, opts.month, {
    weekStart: opts.weekStart,
    keydates: opts.keydates,
    showHolidays: opts.showHolidays
  });
  drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits);
  if (opts.showDateHandle) drawDateHandle(ctx, g.grid, theme);
  drawFooter(ctx, g.footer, opts, theme, theme.muted);
}

function drawBleed(ctx, paper, g, opts, theme, hits = null) {
  drawPhoto(ctx, g.photo, opts, theme, 0);

  // 顶部压一层很轻的暗角，保证年份在浅色照片上也看得清
  const topGrad = ctx.createLinearGradient(0, 0, 0, paper.h * 0.2);
  topGrad.addColorStop(0, 'rgba(0,0,0,0.52)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, paper.w, paper.h * 0.2);

  drawPhotoOverlay(ctx, g.photo, opts, theme, 'top-right');

  // 引言卡
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(ctx, g.card.x + 0.8, g.card.y + 0.8, g.card.w, g.card.h, Math.min(paper.w, paper.h) * 0.012);
  ctx.fill();
  ctx.fillStyle = theme.paper;
  roundRect(ctx, g.card.x, g.card.y, g.card.w, g.card.h, Math.min(paper.w, paper.h) * 0.012);
  ctx.fill();
  ctx.restore();

  drawMonthTitle(ctx, g.month, opts, theme, theme.ink, theme.muted, hits);
  const data = buildMonth(opts.year, opts.month, {
    weekStart: opts.weekStart,
    keydates: opts.keydates,
    showHolidays: opts.showHolidays
  });
  drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits);
  drawFooter(ctx, g.footer, opts, theme, theme.muted);
}

function drawSplit(ctx, paper, g, opts, theme, hits = null) {
  drawPhoto(ctx, g.photo, opts, theme, 0);

  const bottomGrad = ctx.createLinearGradient(0, paper.h * 0.82, 0, paper.h);
  bottomGrad.addColorStop(0, 'rgba(0,0,0,0)');
  bottomGrad.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, paper.h * 0.82, paper.w * 0.46, paper.h * 0.18);
  drawPhotoOverlay(ctx, g.photo, opts, theme, 'bottom-left');

  drawMonthTitle(ctx, g.month, opts, theme, theme.ink, theme.muted, hits);
  const data = buildMonth(opts.year, opts.month, {
    weekStart: opts.weekStart,
    keydates: opts.keydates,
    showHolidays: opts.showHolidays
  });
  // 竖向纸张时右侧一列很窄，让日期格铺满整列高度，避免下半页空着
  drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits);
  drawFooter(ctx, g.footer, opts, theme, theme.muted);
}

function drawSelection(ctx, hits, selectedText, theme) {
  if (!selectedText) return;
  const selected = hits.filter((hit) => hit.type === selectedText);
  if (!selected.length) return;
  ctx.save();
  ctx.strokeStyle = theme.accent;
  ctx.fillStyle = 'rgba(165, 111, 85, 0.07)';
  ctx.lineWidth = 0.38;
  ctx.setLineDash([1.5, 1.0]);
  for (const hit of selected) {
    roundRect(ctx, hit.x, hit.y, hit.w, hit.h, 1.2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function renderMonth(canvas, opts) {
  const paper = opts.paperMm || { w: 210, h: 297 };
  const width = Math.round(opts.width || 900);
  // 导出 PNG 时指定精确的 300dpi 像素高度（和纸面比例只差不到 1px）
  const height = Math.max(1, Math.round(opts.height || width * paper.h / paper.w));
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  const theme = THEMES[opts.theme] || THEMES.paper;
  const scale = width / paper.w;
  const hits = [];

  ctx.save();
  ctx.scale(scale, scale);
  drawPaper(ctx, paper, theme);
  const g = baseGeometry(paper, opts.layout, opts);
  if (opts.layout === 'bleed') drawBleed(ctx, paper, g, opts, theme, hits);
  else if (opts.layout === 'split') drawSplit(ctx, paper, g, opts, theme, hits);
  else drawStack(ctx, paper, g, opts, theme, hits);

  // 只在屏幕预览里画选中框，导出 / 打印不会带上
  if (opts.selectedText) drawSelection(ctx, hits, opts.selectedText, theme);

  ctx.restore();
  return { width, height, hits };
}

// 缩略图只画照片裁切，不画整页文字（12 个月刷新时要快）
export function renderPhotoThumb(canvas, { photo, crop, width = 200, height = 130 }) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  const image = photo && photo.image;
  ctx.save();
  roundRect(ctx, 0, 0, width, height, Math.min(width, height) * 0.06);
  ctx.clip();
  if (image && image.naturalWidth) {
    const src = coverSourceRect(image.naturalWidth, image.naturalHeight, width, height, crop);
    ctx.drawImage(image, src.sx, src.sy, src.sw, src.sh, 0, 0, width, height);
  } else {
    ctx.fillStyle = '#2a2520';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

export { WEEKDAY_ZH };
