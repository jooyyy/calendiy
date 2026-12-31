// Canvas 渲染整页日历。屏幕预览、PNG 导出、打印页都走这一份绘制逻辑。
// 坐标单位是毫米，按 px/mm 缩放。支持 4 个模板与派生样式、地区内容、占位灰块。

import { WEEKDAY_ZH } from './config.js';
import { buildMonth } from './calendar.js';
import {
  normalizeRegion, buildRegionalMonth, formatCellLabel,
  monthDisplay, eraLabel, contentLabels
} from './regions.js';
import { TEMPLATE_KEYS, normalizeTemplate, normalizeVariant } from './templates.js';

export const THEMES = {
  paper: {
    id: 'paper',
    name: '素纸',
    paper: '#ffffff', paper2: '#f4f4f2', ink: '#34362c', ink2: '#4b4d40',
    muted: '#7f7c6c', line: 'rgba(52,54,44,0.16)', lineStrong: 'rgba(52,54,44,0.34)',
    accent: '#a56f55', accentSoft: '#efdfd4', accentText: '#8a5942',
    marker: '#9ec9fa',
    photoBg: 'rgba(52,54,44,0.028)', photoBgLine: 'rgba(52,54,44,0.18)'
  }
};

const SERIF_CN = '"Songti SC","STSong","Noto Serif CJK SC","Songti TC",serif';
const SANS_CN = '-apple-system,"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",sans-serif';
const HAND_CN = '"Kaiti SC","STKaiti","KaiTi","Kaiti TC","Songti SC",serif';
const LAZY_CN = '"ZichaoLazy","Kaiti SC","STKaiti","KaiTi","PingFang SC",sans-serif';

export const FONT_FAMILIES = {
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
  walter: '"CalWalterTurncoat","Kaiti SC","STKaiti","KaiTi","Songti SC","PingFang SC",sans-serif'
};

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
  illustration: { id: 'illustration', name: '插画日历', hint: '大图配日期' },
  memo: { id: 'memo', name: '备忘日历', hint: '图文与小记区' },
  tracker: { id: 'tracker', name: '打卡日历', hint: '日历配习惯打卡' },
  yearly: { id: 'yearly', name: '全年日历', hint: '全年十二个月总览' }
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
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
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
  const headerH = Math.min(h * 0.045, innerW * 0.075);
  const gap = h * 0.022;
  const gridGap = gap * 0.5;
  const gridMin = h * 0.30;
  const minPhotoH = h * 0.18;
  // 经典全幅：照片贴顶并跨满纸宽；年月移到日期格上方
  const maxPhotoH = Math.max(h * 0.34, h - gap - headerH - gridGap - gridMin - pad);
  // 画框留白：照片顶部留出页边距
  const frameMaxPhotoH = Math.max(h * 0.30, h - pad - gap - headerH - gridGap - gridMin - pad);
  const minPhotoW = innerW * 0.3;
  return {
    pad, innerW, headerH, gap, gridGap, gridMin, minPhotoH, maxPhotoH, frameMaxPhotoH,
    minPhotoW
  };
}

export function getDateFrameLimits(paper) {
  const m = stackMetrics(paper);
  const minW = m.innerW * 0.5;
  return { minW, maxW: m.innerW, innerW: m.innerW, minWFrac: 0.5, maxWFrac: 1 };
}

export function getPhotoFrameLimits(paper) {
  const m = stackMetrics(paper);
  return {
    min: m.minPhotoH / paper.h,
    max: m.maxPhotoH / paper.h,
    minH: m.minPhotoH,
    maxH: m.maxPhotoH,
    minW: m.minPhotoW,
    maxW: paper.w,
    innerW: m.innerW,
    minWFrac: m.minPhotoW / paper.w,
    maxWFrac: 1
  };
}

function frameSpec(opts) {
  const rawFrame = opts.photoFrame;
  const frameObj = rawFrame && typeof rawFrame === 'object' ? rawFrame : null;
  const frameH = frameObj ? Number(frameObj.h) : Number(rawFrame);
  const frameW = frameObj ? Number(frameObj.w) : NaN;
  return {
    hasH: Number.isFinite(frameH) && frameH > 0,
    hasW: Number.isFinite(frameW) && frameW > 0,
    frameH,
    frameW
  };
}

function fullGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const panelW = w - pad * 2;
  const panelPadX = panelW * 0.075;
  const gridW = panelW - panelPadX * 2;
  const cellW = gridW / 7;
  const panelPadY = clamp(h * 0.03, 4.5, 10);
  const monthH = clamp(cellW * 0.78, 11, 20);
  const gapMonthWeek = Math.max(2.2, h * 0.008);
  const weekH = clamp(cellW * 0.30, 3.8, 6.5);
  const rowH = clamp(cellW * 0.42, 7.2, 9.8);
  const gridH = weekH + rowH * 6;
  const panelH = panelPadY * 2 + monthH + gapMonthWeek + gridH;
  const bottomGap = Math.max(pad * 0.75, h * 0.03);
  const panel = { x: pad, y: h - bottomGap - panelH, w: panelW, h: panelH };
  const month = { x: panel.x + panelPadX, y: panel.y + panelPadY, w: gridW, h: monthH };
  const grid = { x: month.x, y: month.y + monthH + gapMonthWeek, w: gridW, h: gridH };
  return {
    pad, portrait: h >= w,
    photo: { x: 0, y: 0, w, h },
    panel, month, grid, topbar: month, rowHeight: rowH
  };
}

function illustrationGeometry(paper, opts = {}, variant = 'half') {
  const { w, h } = paper;
  const m = stackMetrics(paper);
  const { pad, innerW, headerH, gap, gridGap, minPhotoH, minPhotoW } = m;
  const { hasH, hasW, frameH, frameW } = frameSpec(opts);
  const framed = variant === 'frame';
  const photoY = framed ? pad : 0;
  const maxH = framed ? m.frameMaxPhotoH : m.maxPhotoH;
  let photoH = h * (framed ? 0.44 : 0.5);
  let photoW = framed ? innerW * 0.86 : w;
  if (hasH) photoH = clamp(frameH * h, minPhotoH, maxH);
  if (hasW) photoW = clamp(frameW * w, minPhotoW, w);
  const photoX = (w - photoW) / 2;
  const photo = { x: photoX, y: photoY, w: photoW, h: photoH };

  const rawDate = opts.dateFrame;
  const frameDateW = rawDate && typeof rawDate === 'object' ? Number(rawDate.w) : NaN;
  const dateW = Number.isFinite(frameDateW) && frameDateW > 0 ? clamp(frameDateW, 0.5, 1) : 0.9;
  const gridW = innerW * dateW;
  const gridX = pad + (innerW - gridW) / 2;
  const headerY = photoY + photoH + gap;
  const month = { x: gridX, y: headerY, w: gridW, h: headerH };
  const gridY = headerY + headerH + gridGap;
  const gridH = Math.max(h * 0.2, h - pad - gridY);
  const grid = { x: gridX, y: gridY, w: gridW, h: gridH };
  return { pad, portrait: h >= w, photo, month, grid, topbar: month };
}

function stackGeometry(paper, opts = {}) {
  return illustrationGeometry(paper, opts, 'half');
}

function splitGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const photoW = w * 0.42;
  const x = photoW + pad;
  const width = w - x - pad;
  const content = { x, y: pad, w: width, h: h - pad * 2 };
  const month = { x, y: pad, w: width, h: Math.min(h * 0.08, width * 0.26) };
  return {
    pad, portrait: h >= w, photoW, content,
    photo: { x: 0, y: 0, w: photoW, h },
    month,
    grid: { x, y: pad + month.h + h * 0.02, w: width, h: content.h - month.h - h * 0.02 },
    topbar: { x, y: pad, w: width, h: Math.min(w, h) * 0.06 }
  };
}

function frameGeometry(paper, opts) {
  return illustrationGeometry(paper, opts, 'frame');
}

function headerRect(paper, pad, innerW, topInset, headerH, x = null, w = null) {
  return { x: x == null ? pad : x, y: topInset, w: w == null ? innerW : w, h: headerH };
}

function memoJournalGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const innerW = w - pad * 2;
  const topInset = Math.min(pad, h * 0.02);
  const headerH = Math.min(h * 0.05, innerW * 0.075);
  const gap = h * 0.022;
  const bodyTop = topInset + headerH + h * 0.014;
  const topH = Math.min(h * 0.38, innerW * 0.44);
  const photoW = innerW * 0.48;
  const photo = { x: pad, y: bodyTop, w: photoW, h: topH };
  const notes = { x: pad + photoW + innerW * 0.04, y: bodyTop, w: innerW - photoW - innerW * 0.04, h: topH };
  const gridY = bodyTop + topH + gap;
  const grid = { x: pad, y: gridY, w: innerW, h: Math.max(h * 0.22, h - pad - gridY) };
  return { pad, portrait: h >= w, photo, notes, grid, month: headerRect(paper, pad, innerW, topInset, headerH) };
}

function memoMonthlyGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const innerW = w - pad * 2;
  const topInset = Math.min(pad, h * 0.02);
  const headerH = Math.min(h * 0.05, innerW * 0.075);
  const gap = h * 0.022;
  const bodyTop = topInset + headerH + h * 0.014;
  const photoH = Math.min(h * 0.26, innerW * 0.3);
  const photo = { x: pad, y: h - pad - photoH, w: innerW, h: photoH };
  const upperH = photo.y - gap - bodyTop;
  const gridW = innerW * 0.62;
  const grid = { x: pad, y: bodyTop, w: gridW, h: upperH };
  const notes = { x: pad + gridW + innerW * 0.04, y: bodyTop, w: innerW - gridW - innerW * 0.04, h: upperH };
  return { pad, portrait: h >= w, photo, notes, grid, month: headerRect(paper, pad, innerW, topInset, headerH) };
}

function trackerMatrixGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const innerW = w - pad * 2;
  const topInset = Math.min(pad, h * 0.02);
  const headerH = Math.min(h * 0.05, innerW * 0.075);
  const gap = h * 0.022;
  const photoY = topInset + headerH + h * 0.012;
  const photoH = Math.min(h * 0.28, innerW * 0.34);
  const photo = { x: pad, y: photoY, w: innerW, h: photoH };
  const bodyY = photoY + photoH + gap;
  const bodyH = Math.max(h * 0.28, h - pad - bodyY);
  const gridW = innerW * 0.62;
  const grid = { x: pad, y: bodyY, w: gridW, h: bodyH };
  const habits = { x: pad + gridW + innerW * 0.04, y: bodyY, w: innerW - gridW - innerW * 0.04, h: bodyH };
  return { pad, portrait: h >= w, photo, grid, habits, month: headerRect(paper, pad, innerW, topInset, headerH) };
}

function trackerGridGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const innerW = w - pad * 2;
  const topInset = Math.min(pad, h * 0.02);
  const headerH = Math.min(h * 0.05, innerW * 0.075);
  const gap = h * 0.02;
  const photoY = topInset + headerH + h * 0.01;
  const photoH = Math.min(h * 0.23, innerW * 0.3);
  const photo = { x: pad, y: photoY, w: innerW, h: photoH };
  const gridY = photoY + photoH + gap;
  const gridH = h * 0.32;
  const grid = { x: pad, y: gridY, w: innerW, h: gridH };
  const habitsY = gridY + gridH + gap;
  const habits = { x: pad, y: habitsY, w: innerW, h: Math.max(h * 0.2, h - pad - habitsY) };
  return { pad, portrait: h >= w, photo, grid, habits, month: headerRect(paper, pad, innerW, topInset, headerH) };
}

function yearlyPosterGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const innerW = w - pad * 2;
  const topInset = Math.min(pad, h * 0.02);
  const headerH = Math.min(h * 0.045, innerW * 0.07);
  const gap = h * 0.02;
  const photoY = topInset + headerH + h * 0.01;
  const photoH = Math.min(h * 0.27, innerW * 0.34);
  const photo = { x: pad, y: photoY, w: innerW, h: photoH };
  const yearY = photoY + photoH + gap;
  const yearH = h * 0.11;
  const minisY = yearY + yearH + gap * 0.6;
  const minis = { x: pad, y: minisY, w: innerW, h: Math.max(h * 0.35, h - pad - minisY) };
  return { pad, portrait: h >= w, photo, year: { x: pad, y: yearY, w: innerW, h: yearH }, minis, month: headerRect(paper, pad, innerW, topInset, headerH) };
}

function yearlySidebarGeometry(paper) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.055;
  const innerW = w - pad * 2;
  const topInset = Math.min(pad, h * 0.02);
  const headerH = Math.min(h * 0.045, innerW * 0.07);
  const gap = h * 0.024;
  const sideW = innerW * 0.27;
  const top = topInset + headerH + h * 0.012;
  const photoH = Math.min(h * 0.3, sideW * 1.1);
  const photo = { x: pad, y: top, w: sideW, h: photoH };
  const year = { x: pad, y: top + photoH + gap, w: sideW, h: h * 0.14 };
  const minis = { x: pad + sideW + gap, y: top, w: innerW - sideW - gap, h: h - pad - top };
  return { pad, portrait: h >= w, photo, year, minis, month: headerRect(paper, pad, innerW, topInset, headerH) };
}

function resolveTemplate(layout, opts = {}) {
  if (layout === 'stack' || layout === 'bleed') return { template: 'illustration', variant: 'half', legacy: layout };
  if (layout === 'split') return { template: 'illustration', variant: 'split', legacy: 'split' };
  if (layout === 'illustration' || layout === 'memo' || layout === 'tracker' || layout === 'yearly') {
    const template = normalizeTemplate(layout);
    return { template, variant: normalizeVariant(template, opts.variant), legacy: null };
  }
  return { template: 'illustration', variant: 'standard', legacy: null };
}

function templateGeometry(paper, template, opts = {}) {
  const tpl = normalizeTemplate(template);
  const variant = normalizeVariant(tpl, opts.variant);
  if (tpl === 'illustration') {
    if (variant === 'split') return splitGeometry(paper, opts);
    if (variant === 'frame') return frameGeometry(paper, opts);
    if (variant === 'half') return stackGeometry(paper, opts);
    return fullGeometry(paper);
  }
  if (tpl === 'memo') return variant === 'monthly' ? memoMonthlyGeometry(paper) : memoJournalGeometry(paper);
  if (tpl === 'tracker') return variant === 'grid' ? trackerGridGeometry(paper) : trackerMatrixGeometry(paper);
  if (tpl === 'yearly') return variant === 'sidebar' ? yearlySidebarGeometry(paper) : yearlyPosterGeometry(paper);
  return stackGeometry(paper, opts);
}

export function getPhotoAreaMm(layout, paper, image, frame = null, extra = {}) {
  const opts = { ...extra, photo: image ? { image } : null, photoFrame: frame };
  if (layout === 'stack' || layout === 'bleed') return stackGeometry(paper, opts).photo;
  if (layout === 'split') return splitGeometry(paper, opts).photo;
  const { template, variant } = resolveTemplate(layout, opts);
  return templateGeometry(paper, template, { ...opts, variant }).photo;
}

export function getLayoutGeometry(paper, layout, opts = {}) {
  if (layout === 'stack') return stackGeometry(paper, opts);
  if (layout === 'split') return splitGeometry(paper, opts);
  const { template, variant } = resolveTemplate(layout, opts);
  return templateGeometry(paper, template, { ...opts, variant });
}

// ---------- 绘制基础 ----------

function drawPaper(ctx, paper, theme) {
  ctx.fillStyle = theme.paper;
  ctx.fillRect(0, 0, paper.w, paper.h);
}

function drawPlaceholderIcon(ctx, cx, cy, size, theme) {
  const w = size;
  const h = size * 0.78;
  const x = cx - w / 2;
  const y = cy - h / 2;
  ctx.save();
  ctx.strokeStyle = theme.muted;
  ctx.lineWidth = Math.max(0.16, size * 0.028);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  roundRect(ctx, x, y, w, h, size * 0.1);
  ctx.stroke();
  // 山与太阳
  ctx.beginPath();
  ctx.moveTo(x + w * 0.14, y + h * 0.8);
  ctx.lineTo(x + w * 0.4, y + h * 0.46);
  ctx.lineTo(x + w * 0.58, y + h * 0.68);
  ctx.lineTo(x + w * 0.72, y + h * 0.54);
  ctx.lineTo(x + w * 0.88, y + h * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + w * 0.72, y + h * 0.3, size * 0.085, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawPhoto(ctx, rect, opts, theme, radius = 0, border = false) {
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
    if (opts.showPlaceholderHint) {
      const minSide = Math.min(rect.w, rect.h);
      const iconSize = clamp(minSide * 0.095, 4.4, 9);
      const iconH = iconSize * 0.78;
      const text = opts.placeholderText || '点击上传图片';
      const fontSize = clamp(minSide * 0.062, 2.2, 4);
      const fitted = fitText(ctx, text, rect.w * 0.8, fontSize, fontSize * 0.65, SANS_CN, '400');
      const gap = Math.max(1.8, fontSize * 0.8);
      const totalH = iconH + gap + fitted.size;
      const top = rect.y + (rect.h - totalH) / 2;
      const cx = rect.x + rect.w / 2;
      drawPlaceholderIcon(ctx, cx, top + iconH / 2, iconSize, theme);
      setFont(ctx, fitted.size, SANS_CN, '400');
      ctx.fillStyle = theme.muted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(fitted.text, cx, top + iconH + gap);
    }
  }
  ctx.restore();
  if (border) {
    ctx.save();
    ctx.strokeStyle = theme.lineStrong;
    ctx.lineWidth = 0.35;
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, radius || 0);
    ctx.stroke();
    ctx.restore();
  }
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

function drawPhotoOverlay(ctx, rect, opts, theme, position) {
  if (!opts.photo || !opts.photo.isSample) return;
  if (position === 'top-right') sampleBadge(ctx, rect.x + rect.w - 2.4, rect.y + 2.4, theme, true);
  if (position === 'bottom-left') sampleBadge(ctx, rect.x + 22, rect.y + rect.h - 3.2, theme, true);
}

function drawYearMonth(ctx, rect, opts, theme, colorInk, colorMuted, align = 'left', hits = null) {
  const style = textStyleFor(opts, 'header');
  const family = style.family;
  const region = normalizeRegion(opts.region);
  const monthText = monthDisplay(region, opts.month);
  const yearText = String(opts.year);
  const era = eraLabel(region, opts.year);
  let monthSize = Math.min(rect.h * 0.58, rect.w * 0.075);
  let yearSize = monthSize * 0.6;
  let eraSize = yearSize * 0.52;
  let track = style.font === 'lazy' ? monthSize * 0.02 : monthSize * 0.08;
  let gap1 = monthSize * 0.42;
  let gap2 = monthSize * 0.26;

  const measure = () => {
    setFont(ctx, monthSize, family, style.weight);
    const mw = measureTracked(ctx, monthText, track);
    setFont(ctx, yearSize, family, style.weight);
    const yw = ctx.measureText(yearText).width;
    setFont(ctx, eraSize, family, style.weight);
    const ew = era ? ctx.measureText(era).width : 0;
    return { mw, yw, ew, total: yw + (era ? gap2 + ew : 0) + gap1 + mw };
  };

  let m = measure();
  const maxW = rect.w * 0.94;
  if (m.total > maxW && m.total > 0) {
    const k = maxW / m.total;
    monthSize *= k; yearSize *= k; eraSize *= k; track *= k; gap1 *= k; gap2 *= k;
    m = measure();
  }
  const x0 = align === 'right'
    ? rect.x + rect.w - m.total
    : align === 'center' ? rect.x + (rect.w - m.total) / 2 : rect.x;

  setFont(ctx, monthSize, family, style.weight);
  const monthCap = ctx.measureText('M').actualBoundingBoxAscent || monthSize * 0.72;
  setFont(ctx, yearSize, family, style.weight);
  const yearCap = ctx.measureText('2').actualBoundingBoxAscent || yearSize * 0.72;
  setFont(ctx, eraSize, family, style.weight);
  const eraCap = era ? (ctx.measureText(era[0]).actualBoundingBoxAscent || eraSize * 0.72) : 0;
  const cap = Math.max(monthCap, yearCap, eraCap);
  const baseline = rect.y + cap;

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  setFont(ctx, yearSize, family, style.weight);
  ctx.fillStyle = colorMuted;
  ctx.fillText(yearText, x0, baseline);

  let cursor = x0 + m.yw;
  if (era) {
    setFont(ctx, eraSize, family, style.weight);
    ctx.fillStyle = colorMuted;
    ctx.fillText(era, cursor + gap2, baseline);
    cursor += gap2 + m.ew;
  }

  setFont(ctx, monthSize, family, style.weight);
  ctx.fillStyle = colorInk;
  drawTracked(ctx, monthText, cursor + gap1, baseline, track, 'left');

  if (hits) {
    hits.push({ type: 'header', x: x0 - 0.6, y: rect.y - 0.4, w: m.total + 1.2, h: cap + 1.2 });
  }
}

function drawYearlyTitle(ctx, rect, opts, theme, align = 'left', hits = null) {
  const style = textStyleFor(opts, 'header');
  const region = normalizeRegion(opts.region);
  const yearText = String(opts.year);
  const era = eraLabel(region, opts.year);
  const labels = contentLabels(region);
  const yearSize = Math.min(rect.h * 0.78, rect.w * (align === 'left' ? 0.3 : 0.5));
  const eraSize = yearSize * 0.2;
  const labelSize = yearSize * 0.24;
  setFont(ctx, yearSize, style.family, style.weight);
  const yw = ctx.measureText(yearText).width;
  setFont(ctx, labelSize, style.family, style.weight);
  const lw = ctx.measureText(labels.year).width;
  setFont(ctx, eraSize, style.family, style.weight);
  const ew = era ? ctx.measureText(era).width : 0;
  const gap = yearSize * 0.16;
  const total = yw + gap + lw + (era ? gap * 1.4 + ew : 0);
  const x0 = align === 'center' ? rect.x + (rect.w - total) / 2 : rect.x;
  const baseline = rect.y + rect.h * 0.78;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  setFont(ctx, yearSize, style.family, style.weight);
  ctx.fillStyle = theme.ink;
  ctx.fillText(yearText, x0, baseline);
  setFont(ctx, labelSize, style.family, style.weight);
  ctx.fillStyle = theme.muted;
  ctx.fillText(labels.year, x0 + yw + gap, baseline);
  if (era) {
    setFont(ctx, eraSize, style.family, style.weight);
    ctx.fillStyle = theme.muted;
    ctx.fillText(era, x0 + yw + gap + lw + gap * 1.4, baseline);
  }
  if (hits) hits.push({ type: 'header', x: x0, y: rect.y, w: total, h: rect.h });
}

function drawWeekHeader(ctx, rect, labels, opts, theme, cellW, hits = null, scale = 1) {
  const style = textStyleFor(opts, 'week');
  const size = clamp(cellW * 0.115, 1.35, 2.8) * scale;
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

function cellLabel(cell, opts, theme) {
  const label = formatCellLabel(cell, opts);
  if (!label) return null;
  const color = label.tone === 'accent' ? theme.accentText : theme.muted;
  return { text: label.text, color };
}

function colorAlpha(hex, alpha) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function drawKeydateHighlight(ctx, cx, cy, w, h, color, seed = 0, vertical = true) {
  // 马克笔高亮：半透明浅蓝宽笔触，边缘自然起伏、略带倾斜，像纸上随手扫过的一笔
  const s = Math.abs(Math.floor(seed)) || 1;
  const hw = w / 2;
  const hh = h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = 'multiply';
  if (vertical) {
    // 竖向连笔：从日期数字一直扫到下方小字，起收笔稍窄、边缘不规则
    const tilt = (((s * 5) % 9) - 4) * 0.018;
    const lean = (((s * 7) % 9) - 4) * 0.035;
    const curve = (((s * 3) % 7) - 3) * 0.03;
    const phase = s * 0.71;
    const n = 2.5;
    const steps = 64;
    const pts = [];
    ctx.rotate(tilt);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n);
      const t = (sy + 1) / 2;
      const profile = 0.86 + 0.16 * Math.sin(Math.PI * t) + 0.07 * Math.sin(t * 5.4 + phase) + 0.08 * (t - 0.5);
      const wob = 1 + 0.075 * Math.sin(a * 3 + phase) + 0.04 * Math.sin(a * 5 + phase * 1.7) + 0.02 * Math.sin(a * 9 + phase * 2.3);
      let x = sx * hw * profile * wob;
      const y = sy * hh * (1 + 0.03 * Math.sin(a * 4 + phase));
      const yn = y / hh;
      x += lean * hh * yn + curve * hh * Math.sin(yn * Math.PI * 0.5);
      pts.push([x, y]);
    }
    const grad = ctx.createLinearGradient(-hw, 0, hw, 0);
    grad.addColorStop(0, colorAlpha(color, 0.52));
    grad.addColorStop(0.2, colorAlpha(color, 0.7));
    grad.addColorStop(0.46, colorAlpha(color, 0.58));
    grad.addColorStop(0.72, colorAlpha(color, 0.74));
    grad.addColorStop(1, colorAlpha(color, 0.53));
    ctx.fillStyle = grad;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    // 收笔叠墨：侧边几道更深的笔痕，模拟马克笔扫过时力度不匀
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(-hw * 0.2, hh * 0.08, hw * 0.2, hh * 0.74, -0.03, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.09;
    ctx.beginPath();
    ctx.ellipse(hw * 0.24, -hh * 0.18, hw * 0.16, hh * 0.58, 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.1;
    ctx.beginPath();
    ctx.ellipse(lean * hh * 0.4, hh * 0.58, hw * 0.62, hh * 0.18, 0.03, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // 横向短笔触（全年日历迷你月历只有一个日期数字）
    const tilt = -0.026 + (((s * 7) % 9) - 4) * 0.005;
    const r = hh * 0.58;
    const wob = (((s * 11) % 7) - 3) * 0.01;
    ctx.rotate(tilt);
    const grad = ctx.createLinearGradient(0, -hh, 0, hh);
    grad.addColorStop(0, colorAlpha(color, 0.58));
    grad.addColorStop(0.2, colorAlpha(color, 0.68));
    grad.addColorStop(0.52, colorAlpha(color, 0.62));
    grad.addColorStop(0.82, colorAlpha(color, 0.69));
    grad.addColorStop(1, colorAlpha(color, 0.58));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-hw + r, -hh * (0.95 + wob));
    ctx.bezierCurveTo(-hw * 0.36, -hh * (1.04 + wob), hw * 0.22, -hh * (0.91 - wob), hw - r, -hh * (0.96 + wob));
    ctx.quadraticCurveTo(hw + hh * 0.11, -hh * 0.8, hw + hh * 0.06, 0);
    ctx.quadraticCurveTo(hw + hh * 0.11, hh * 0.8, hw - r, hh * (0.95 - wob));
    ctx.bezierCurveTo(hw * 0.24, hh * (1.05 - wob), -hw * 0.32, hh * (0.93 + wob), -hw + r, hh * (0.97 + wob));
    ctx.quadraticCurveTo(-hw - hh * 0.08, hh * 0.74, -hw - hh * 0.05, 0);
    ctx.quadraticCurveTo(-hw - hh * 0.08, -hh * 0.74, -hw + r, -hh * (0.95 + wob));
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(-hw * 0.08, hh * 0.16, hw * 0.78, hh * 0.48, -0.02, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCells(ctx, rect, cells, opts, theme, cellW, rowH, rows, hits = null, scale = 1) {
  const pad = Math.min(cellW, rowH) * 0.08;
  const daySize = Math.min(
    clamp(Math.min(cellW * 0.27, rowH * 0.37), 1.75, 7.8) * scale,
    cellW * 0.52, rowH * 0.46
  );
  const labelSize = Math.min(
    clamp(Math.min(cellW * 0.105, rowH * 0.15), 0.95, 2.7) * scale,
    cellW * 0.19, rowH * 0.18
  );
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
      const isHoliday = opts.showHolidays && cell.festivals && cell.festivals.length > 0;
      const dayColor = (isHoliday || (isWeekend && opts.colorWeekend)) ? theme.accent : theme.ink;

      if (hits) {
        hits.push({ type: 'day', x: x + cellW * 0.1, y: y + rowH * 0.02, w: cellW * 0.8, h: rowH * 0.54 });
        hits.push({ type: 'label', x: x + cellW * 0.04, y: y + rowH * 0.56, w: cellW * 0.92, h: rowH * 0.42 });
      }

      setFont(ctx, daySize, dayStyle.family, dayStyle.weight);
      ctx.fillStyle = dayColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const numberBaseline = y + pad + daySize * 0.8;
      const dayText = String(cell.day);
      const dayTextWidth = ctx.measureText(dayText).width;

      const label = cellLabel(cell, opts, theme);
      let labelMetrics = null;
      if (label) {
        const lunarBaseline = Math.min(y + rowH - pad * 0.65, numberBaseline + labelSize * 3.1);
        const fitted = fitText(ctx, label.text, cellW - pad * 2, labelSize, labelSize * 0.55, labelStyle.family, labelStyle.weight);
        setFont(ctx, fitted.size, labelStyle.family, labelStyle.weight);
        labelMetrics = {
          fitted,
          baseline: lunarBaseline,
          width: ctx.measureText(fitted.text).width,
          color: label.color
        };
      }

      setFont(ctx, daySize, dayStyle.family, dayStyle.weight);
      ctx.fillStyle = dayColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      if (cell.keydates && cell.keydates.length) {
        const seed = cell.month * 31 + cell.day;
        const numberTop = numberBaseline - daySize * 0.72;
        const contentTop = labelMetrics ? Math.min(numberTop, labelMetrics.baseline - labelMetrics.fitted.size * 0.78) : numberTop;
        const contentBottom = labelMetrics ? Math.max(numberBaseline, labelMetrics.baseline + labelMetrics.fitted.size * 0.12) : numberBaseline;
        const contentW = labelMetrics ? Math.max(dayTextWidth, labelMetrics.width) : dayTextWidth;
        const padX = Math.max(daySize * 0.22, 0.65);
        const padY = Math.max(daySize * 0.2, 0.6);
        const w = Math.min(cellW * 0.92, contentW + padX * 2);
        const h = Math.min(rowH * 0.94, contentBottom - contentTop + padY * 2);
        // 一笔竖向连笔，把日期数字和底部小字整体圈进高亮里
        drawKeydateHighlight(
          ctx, cx, (contentTop + contentBottom) / 2,
          w, h, theme.marker, seed, true
        );
      }
      ctx.fillText(dayText, cx, numberBaseline);

      if (opts.markToday && cell.isToday) {
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = Math.max(0.28, daySize * 0.055);
        ctx.beginPath();
        ctx.moveTo(cx - dayTextWidth / 2, numberBaseline + daySize * 0.16);
        ctx.lineTo(cx + dayTextWidth / 2, numberBaseline + daySize * 0.16);
        ctx.stroke();
      }

      if (labelMetrics) {
        setFont(ctx, labelMetrics.fitted.size, labelStyle.family, labelStyle.weight);
        ctx.fillStyle = labelMetrics.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(labelMetrics.fitted.text, cx, labelMetrics.baseline);
      }
    }
  }
}

function drawCalendarBlock(ctx, rect, data, opts, theme, maxRowHeight = Infinity, hits = null, scale = 1) {
  const rows = data.weeks.length;
  const cellW = rect.w / 7;
  const headerH = Math.min(cellW * 0.34, rect.h * 0.12);
  let rowH = (rect.h - headerH) / rows;
  if (Number.isFinite(maxRowHeight)) rowH = Math.min(rowH, maxRowHeight);
  const usedH = headerH + rowH * rows;

  drawWeekHeader(ctx, { x: rect.x, y: rect.y, w: rect.w, h: headerH }, data.weekdayLabels, opts, theme, cellW, hits, scale);
  drawCells(ctx, { x: rect.x, y: rect.y + headerH, w: rect.w, h: rowH * rows }, data.weeks.flat(), opts, theme, cellW, rowH, rows, hits, scale);

  return usedH;
}

function drawMiniMonth(ctx, rect, data, opts, theme) {
  const region = normalizeRegion(opts.region);
  const title = monthDisplay(region, data.month);
  const titleStyle = textStyleFor(opts, 'week');
  const dayStyle = textStyleFor(opts, 'day');
  const weekStyle = textStyleFor(opts, 'week');
  const titleSize = clamp(rect.h * 0.13, 1.4, 3.0);
  const weekSize = clamp(rect.w * 0.035, 0.7, 1.35);
  const daySize = clamp(Math.min(rect.w / 7 * 0.42, rect.h * 0.09), 1.0, 2.1);
  const titleH = titleSize * 1.35;
  const weekH = weekSize * 1.5;
  const cellW = rect.w / 7;
  const rows = data.weeks.length;
  const rowH = Math.min((rect.h - titleH - weekH) / rows, rect.h * 0.14);
  const top = rect.y + titleH + weekH;

  ctx.save();
  setFont(ctx, titleSize, titleStyle.family, titleStyle.weight);
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, rect.x, rect.y + titleSize);
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 0.22;
  ctx.beginPath();
  ctx.moveTo(rect.x, rect.y + titleH * 0.86);
  ctx.lineTo(rect.x + rect.w, rect.y + titleH * 0.86);
  ctx.stroke();

  setFont(ctx, weekSize, weekStyle.family, weekStyle.weight);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  data.weekdayLabels.forEach((label, i) => {
    const dayIndex = (opts.weekStart + i) % 7;
    const weekend = dayIndex === 0 || dayIndex === 6;
    ctx.fillStyle = weekend && opts.colorWeekend ? theme.accentText : theme.muted;
    ctx.fillText(label, rect.x + cellW * (i + 0.5), rect.y + titleH + weekH * 0.55);
  });

  data.weeks.forEach((week, r) => {
    week.forEach((cell, c) => {
      if (!cell) return;
      const cx = rect.x + cellW * (c + 0.5);
      const y = top + r * rowH;
      const isWeekend = cell.isWeekend;
      const isHoliday = opts.showHolidays && cell.festivals && cell.festivals.length > 0;
      setFont(ctx, daySize, dayStyle.family, dayStyle.weight);
      ctx.fillStyle = (isHoliday || (isWeekend && opts.colorWeekend)) ? theme.accent : theme.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const dayText = String(cell.day);
      const dayTextWidth = ctx.measureText(dayText).width;
      if (cell.keydates && cell.keydates.length) {
        drawKeydateHighlight(
          ctx, cx, y + daySize * 0.9 - daySize * 0.34,
          Math.min(cellW * 0.9, Math.max(dayTextWidth + daySize * 0.8, daySize * 1.9)),
          daySize * 1.0, theme.marker,
          cell.month * 31 + cell.day, false
        );
      }
      ctx.fillText(dayText, cx, y + daySize * 0.9);
      if (opts.markToday && cell.isToday) {
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 0.2;
        ctx.beginPath();
        ctx.moveTo(cx - daySize * 0.4, y + daySize * 1.02);
        ctx.lineTo(cx + daySize * 0.4, y + daySize * 1.02);
        ctx.stroke();
      }
    });
  });
  ctx.restore();
}

function drawNotesPanel(ctx, rect, opts, theme, { title, todo = false } = {}) {
  const labels = contentLabels(opts.region);
  const style = textStyleFor(opts, 'week');
  const lineStyle = textStyleFor(opts, 'label');
  const titleSize = clamp(rect.h * 0.075, 1.9, 4.0);
  const x = rect.x;
  const y = rect.y;
  const w = rect.w;
  const h = rect.h;
  ctx.save();
  setFont(ctx, titleSize, style.family, style.weight);
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title || (todo ? labels.todo : labels.notes), x, y + titleSize);
  const headH = titleSize * 1.5;
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 0.25;
  ctx.setLineDash([1.4, 1.1]);
  const rows = 7;
  const availH = h - headH;
  const rowH = Math.max(2.6, availH / rows);
  for (let i = 0; i < rows; i++) {
    // 虚线均匀铺满到面板底部；最后一条线让线体底边与矩形（左侧图片）底边对齐
    const baseY = y + headH + availH * (i + 1) / rows;
    const lineY = i === rows - 1 ? baseY - ctx.lineWidth / 2 : baseY;
    ctx.beginPath();
    ctx.moveTo(x, lineY);
    ctx.lineTo(x + w, lineY);
    ctx.stroke();
    if (todo) {
      ctx.setLineDash([]);
      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 0.28;
      roundRect(ctx, x + 0.2, lineY - rowH * 0.55, rowH * 0.42, rowH * 0.42, 0.35);
      ctx.stroke();
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 0.25;
      ctx.setLineDash([1.4, 1.1]);
    }
  }
  ctx.restore();
}

function drawHabitsPanel(ctx, rect, opts, theme, { grid = false } = {}) {
  const labels = contentLabels(opts.region);
  const style = textStyleFor(opts, 'week');
  const labelStyle = textStyleFor(opts, 'label');
  const titleSize = clamp(rect.h * 0.065, 1.8, 3.8);
  ctx.save();
  setFont(ctx, titleSize, style.family, style.weight);
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(labels.habits, rect.x, rect.y + titleSize);
  const headH = titleSize * 1.5;
  const body = { x: rect.x, y: rect.y + headH, w: rect.w, h: rect.h - headH };

  if (grid) {
    const cols = 3;
    const rows = 4;
    const gap = Math.min(rect.w, rect.h) * 0.03;
    const cardW = (body.w - gap * (cols - 1)) / cols;
    const cardH = (body.h - gap * (rows - 1)) / rows;
    for (let i = 0; i < 12; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = body.x + c * (cardW + gap);
      const y = body.y + r * (cardH + gap);
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 0.22;
      ctx.setLineDash([1.1, 0.9]);
      roundRect(ctx, x, y, cardW, cardH, 1.1);
      ctx.stroke();
      ctx.setLineDash([]);
      const numSize = clamp(cardH * 0.22, 1.2, 2.3);
      setFont(ctx, numSize, labelStyle.family, labelStyle.weight);
      ctx.fillStyle = theme.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(`${labels.habit} ${String(i + 1).padStart(2, '0')}`, x + cardW * 0.1, y + numSize * 1.3);
      const dotR = clamp(Math.min(cardW / 9, cardH * 0.11), 0.55, 1.2);
      const gapX = (cardW * 0.8) / 6;
      const dotY = y + cardH * 0.68;
      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 0.22;
      for (let d = 0; d < 7; d++) {
        ctx.beginPath();
        ctx.arc(x + cardW * 0.1 + d * gapX, dotY, dotR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else {
    const rows = 6;
    const rowH = body.h / rows;
    for (let i = 0; i < rows; i++) {
      const y = body.y + i * rowH;
      const mid = y + rowH * 0.55;
      const box = clamp(rowH * 0.34, 1.2, 2.8);
      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 0.25;
      roundRect(ctx, body.x, mid - box / 2, box, box, 0.3);
      ctx.stroke();
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 0.22;
      ctx.setLineDash([1.2, 1.0]);
      ctx.beginPath();
      ctx.moveTo(body.x + box + 1.4, mid + box * 0.4);
      ctx.lineTo(body.x + body.w * 0.56, mid + box * 0.4);
      ctx.stroke();
      ctx.setLineDash([]);
      const dotR = clamp(Math.min(body.w * 0.018, rowH * 0.08), 0.5, 1.15);
      const startX = body.x + body.w * 0.62;
      const gapX = (body.w * 0.38) / 7;
      for (let d = 0; d < 7; d++) {
        ctx.strokeStyle = theme.lineStrong;
        ctx.lineWidth = 0.22;
        ctx.beginPath();
        ctx.arc(startX + d * gapX + gapX * 0.5, mid, dotR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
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

// ---------- 模板绘制 ----------

function monthOptions(opts) {
  return {
    region: opts.region,
    weekStart: opts.weekStart,
    keydates: opts.keydates,
    showHolidays: opts.showHolidays,
    showLunar: opts.showLunar,
    showSolarTerm: opts.showSolarTerm,
    showRokuyo: opts.showRokuyo
  };
}

function drawHeaderWord(ctx, rect, text, opts, theme, align = 'left', hits = null) {
  const style = textStyleFor(opts, 'header');
  const size = Math.min(rect.h * 0.58, rect.w * 0.09);
  setFont(ctx, size, style.family, style.weight);
  const cap = ctx.measureText(text[0] || 'M').actualBoundingBoxAscent || size * 0.72;
  const baseline = rect.y + cap;
  const track = style.font === 'lazy' ? size * 0.04 : size * 0.1;
  const w = measureTracked(ctx, text, track);
  ctx.save();
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  drawTracked(ctx, text, align === 'right' ? rect.x + rect.w - w : rect.x, baseline, track, 'left');
  ctx.restore();
  if (hits) hits.push({ type: 'header', x: align === 'right' ? rect.x + rect.w - w : rect.x, y: rect.y, w, h: cap + 1 });
}

function drawIllustration(ctx, paper, g, opts, theme, variant, hits) {
  if (variant === 'standard') {
    drawPhoto(ctx, g.photo, opts, theme, 0);
    drawPhotoOverlay(ctx, g.photo, opts, theme, 'top-right');
    const radius = clamp(paper.w * 0.025, 3.5, 7);
    ctx.save();
    ctx.shadowColor = 'rgba(30, 30, 20, 0.22)';
    ctx.shadowBlur = paper.w * 0.025;
    ctx.shadowOffsetY = paper.h * 0.004;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, g.panel.x, g.panel.y, g.panel.w, g.panel.h, radius);
    ctx.fill();
    ctx.restore();
    drawYearMonth(ctx, g.month, opts, theme, theme.ink, theme.muted, 'center', hits);
    const data = buildRegionalMonth(opts.year, opts.month, monthOptions(opts));
    drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits, 1.3);
    return;
  }
  drawPhoto(ctx, g.photo, opts, theme, variant === 'frame' ? 0.6 : 0, variant === 'frame');
  drawPhotoOverlay(ctx, g.photo, opts, theme, 'top-right');
  if (opts.showPhotoHandle && opts.photo && opts.photo.image) drawPhotoHandle(ctx, g.photo, theme);
  drawYearMonth(ctx, g.month, opts, theme, theme.ink, theme.muted, 'right', hits);

  const data = buildRegionalMonth(opts.year, opts.month, monthOptions(opts));
  drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits);
  if (opts.showDateHandle) drawDateHandle(ctx, g.grid, theme);
}

function drawIllustrationSplit(ctx, paper, g, opts, theme, hits) {
  drawPhoto(ctx, g.photo, opts, theme, 0);
  const bottomGrad = ctx.createLinearGradient(0, paper.h * 0.82, 0, paper.h);
  bottomGrad.addColorStop(0, 'rgba(0,0,0,0)');
  bottomGrad.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, paper.h * 0.82, g.photo.w, paper.h * 0.18);
  drawPhotoOverlay(ctx, g.photo, opts, theme, 'bottom-left');

  const data = buildRegionalMonth(opts.year, opts.month, monthOptions(opts));
  const rows = data.weeks.length;
  const content = g.content;
  const cellW = content.w / 7;
  const weekH = Math.min(cellW * 0.34, content.h * 0.1);
  const rowH = clamp(cellW * 1.08, 9.5, 18);
  const gridH = weekH + rowH * rows;
  const monthH = Math.min(content.h * 0.08, content.w * 0.12);
  const gap = Math.max(3, paper.h * 0.02);
  const totalH = monthH + gap + gridH;
  const top = content.y + Math.max(0, (content.h - totalH) / 2);
  const month = { x: content.x, y: top, w: content.w, h: monthH };
  const grid = { x: content.x, y: top + monthH + gap, w: content.w, h: gridH };

  drawYearMonth(ctx, month, opts, theme, theme.ink, theme.muted, 'left', hits);
  drawCalendarBlock(ctx, grid, data, opts, theme, rowH, hits, 1.5);
}

function drawMemo(ctx, g, opts, theme, variant, hits) {
  drawYearMonth(ctx, g.month, opts, theme, theme.ink, theme.muted, 'left', hits);
  const data = buildRegionalMonth(opts.year, opts.month, monthOptions(opts));
  if (variant === 'monthly') {
    drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits);
    drawNotesPanel(ctx, g.notes, opts, theme, { todo: true });
    drawPhoto(ctx, g.photo, opts, theme, 1.2, true);
  } else {
    // journal：上方左图右小记，下方整幅日历；左图不加边框
    drawPhoto(ctx, g.photo, opts, theme, 1.2, false);
    drawNotesPanel(ctx, g.notes, opts, theme, {});
    drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits);
  }
}

function drawTracker(ctx, g, opts, theme, variant, hits) {
  drawYearMonth(ctx, g.month, opts, theme, theme.ink, theme.muted, 'left', hits);
  const data = buildRegionalMonth(opts.year, opts.month, monthOptions(opts));
  drawPhoto(ctx, g.photo, opts, theme, 1.2, true);
  drawCalendarBlock(ctx, g.grid, data, opts, theme, Infinity, hits);
  drawHabitsPanel(ctx, g.habits, opts, theme, { grid: variant === 'grid' });
}

function drawYearly(ctx, g, opts, theme, variant, hits) {
  const region = normalizeRegion(opts.region);
  const labels = contentLabels(region);
  drawHeaderWord(ctx, g.month, labels.yearly, opts, theme, 'left', hits);
  const poster = variant !== 'sidebar';
  if (poster) {
    drawPhoto(ctx, g.photo, opts, theme, 1.2, true);
    drawYearlyTitle(ctx, g.year, opts, theme, 'left', hits);
  } else {
    drawPhoto(ctx, g.photo, opts, theme, 1.0, true);
    drawYearlyTitle(ctx, g.year, opts, theme, 'left', hits);
  }
  const area = g.minis;
  const cols = poster ? (area.w > area.h ? 4 : 3) : (area.w > area.h ? 4 : 3);
  const rows = Math.ceil(12 / cols);
  const gapX = area.w * 0.025;
  const gapY = area.h * 0.022;
  const cellW = (area.w - gapX * (cols - 1)) / cols;
  const cellH = (area.h - gapY * (rows - 1)) / rows;
  for (let m = 1; m <= 12; m++) {
    const i = m - 1;
    const c = i % cols;
    const r = Math.floor(i / cols);
    const rect = { x: area.x + c * (cellW + gapX), y: area.y + r * (cellH + gapY), w: cellW, h: cellH };
    const data = buildRegionalMonth(opts.year, m, monthOptions(opts));
    drawMiniMonth(ctx, rect, data, opts, theme);
  }
}

export function renderMonth(canvas, opts) {
  const paper = opts.paperMm || { w: 210, h: 297 };
  const width = Math.round(opts.width || 900);
  const height = Math.max(1, Math.round(opts.height || width * paper.h / paper.w));
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  const theme = THEMES[opts.theme] || THEMES.paper;
  const scale = width / paper.w;
  const hits = [];

  const resolved = resolveTemplate(opts.template || opts.layout || 'illustration', opts);
  const template = resolved.template;
  const variant = normalizeVariant(template, opts.variant || resolved.variant);
  const merged = { ...opts, template, variant, layout: template };

  ctx.save();
  ctx.scale(scale, scale);
  drawPaper(ctx, paper, theme);
  const g = templateGeometry(paper, template, merged);
  if (template === 'illustration') {
    if (variant === 'split') drawIllustrationSplit(ctx, paper, g, merged, theme, hits);
    else drawIllustration(ctx, paper, g, merged, theme, variant, hits);
  } else if (template === 'memo') {
    drawMemo(ctx, g, merged, theme, variant, hits);
  } else if (template === 'tracker') {
    drawTracker(ctx, g, merged, theme, variant, hits);
  } else if (template === 'yearly') {
    drawYearly(ctx, g, merged, theme, variant, hits);
  }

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
    ctx.fillStyle = 'rgba(52,54,44,0.028)';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

export { WEEKDAY_ZH };
