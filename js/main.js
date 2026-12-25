// 启动、事件绑定、总装。业务逻辑分在 calendar / dates / render / store / voice / export。
// 原则：照片像素只在浏览器里流动；localStorage 存配置，IndexedDB 存照片 Blob。

import { MONTH_ZH, SIZES } from './config.js';
import {
  configureLunar, isLunarReady, daysInMonth, resolveKeydate, describeResolved,
  lunarToSolarInYear
} from './calendar.js';
import { parseDateText, describeKeydate } from './dates.js';
import {
  renderMonth, renderPhotoThumb, getPaperMm, getPhotoAreaMm, getPhotoFrameLimits,
  getDateFrameLimits, getLayoutGeometry,
  defaultCrop, clampCrop, panCrop, zoomCrop, THEMES, normalizeTextStyles
} from './render.js';
import {
  loadSettings, saveSettings, readPhotos, putPhoto, removePhoto, clearPhotos
} from './store.js';
import { VoiceInput, isSpeechSupported, speechErrorMessage } from './voice.js';
import { preparePrint, clearPrintPages, downloadCanvasPNG, pngFilename } from './export.js';
import { loadCredits } from './credits.js';
import { getRegion, regionDefaults, normalizeRegion, regionOptions, monthDisplay } from './regions.js';
import { applyI18n, t, normalizeUiLocale, uiLocaleList, REGIONS_LABELS } from './i18n.js';
import { TEMPLATE_KEYS, TEMPLATES, normalizeTemplate, normalizeVariant, templateVariants } from './templates.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const lunarApi = {
  Solar: typeof window !== 'undefined' ? window.Solar : undefined,
  Lunar: typeof window !== 'undefined' ? window.Lunar : undefined,
  LunarYear: typeof window !== 'undefined' ? window.LunarYear : undefined,
  HolidayUtil: typeof window !== 'undefined' ? window.HolidayUtil : undefined
};
configureLunar(lunarApi);

// ---------- 状态 ----------

function defaultSettings() {
  const now = new Date();
  const year = now.getMonth() + 1 >= 10 ? now.getFullYear() + 1 : now.getFullYear();
  const month = year === now.getFullYear() ? now.getMonth() + 1 : 1;
  return {
    year,
    month,
    size: 'a4',
    orientation: 'portrait',
    region: 'zh-CN',
    uiLocale: 'zh-CN',
    templates: {},
    theme: 'paper',
    textStyles: normalizeTextStyles(null, 'lazy'),
    weekStart: 1,
    showLunar: true,
    showSolarTerm: true,
    showHolidays: true,
    showRokuyo: false,
    colorWeekend: true,
    showMonthEnglish: true,
    showTopTitle: true,
    showFooter: true,
    titleText: '',
    footerText: '',
    keydates: [],
    photoMeta: {},
    crops: {},
    photoFrames: {},
    dateFrames: {}
  };
}

const KINDS = ['birthday', 'anniversary', 'festival', 'other'];
const LEGACY_LAYOUT_MAP = {
  stack: { template: 'illustration', variant: 'half' },
  bleed: { template: 'illustration', variant: 'half' },
  split: { template: 'illustration', variant: 'split' }
};

function normalizeTemplates(raw, saved = {}) {
  const out = {};
  const src = raw && typeof raw === 'object' ? raw : {};
  for (let m = 1; m <= 12; m++) {
    const item = src[m];
    let entry = null;
    if (typeof item === 'string') entry = { template: item, variant: null };
    else if (item && typeof item === 'object') entry = { template: item.template || item.id, variant: item.variant };
    if (!entry) {
      const legacy = saved.layouts && saved.layouts[m];
      if (LEGACY_LAYOUT_MAP[legacy]) entry = LEGACY_LAYOUT_MAP[legacy];
      else if (LEGACY_LAYOUT_MAP[saved.layout]) entry = LEGACY_LAYOUT_MAP[saved.layout];
    }
    if (entry) {
      const template = normalizeTemplate(entry.template);
      out[m] = { template, variant: normalizeVariant(template, entry.variant) };
    }
  }
  return out;
}

function templateFor(month) {
  const raw = state.templates && state.templates[month];
  if (raw) {
    const template = normalizeTemplate(raw.template || raw.id);
    return { template, variant: normalizeVariant(template, raw.variant) };
  }
  return { template: 'illustration', variant: 'standard' };
}

function setTemplateForMonth(month, template) {
  const tpl = normalizeTemplate(template);
  const current = templateFor(month);
  const variant = normalizeVariant(tpl, current.variant);
  state.templates[month] = { template: tpl, variant };
}

function canResizePhoto(month = state.month) {
  const { template, variant } = templateFor(month);
  return template === 'illustration' && (variant === 'half' || variant === 'frame');
}

function uiText(key, vars) {
  return t(key, vars, state.uiLocale);
}

function normalizeKeydate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const month = Number(raw.month);
  const day = Number(raw.day);
  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null;
  return {
    id: String(raw.id || makeId()),
    month,
    day,
    year: raw.year == null || raw.year === '' ? null : Number(raw.year),
    lunar: Boolean(raw.lunar),
    leap: Boolean(raw.leap),
    title: String(raw.title || '重要日子').slice(0, 40),
    kind: KINDS.includes(raw.kind) ? raw.kind : 'other',
    repeatYearly: Boolean(raw.repeatYearly),
    time: raw.time ? String(raw.time) : null
  };
}

const FONT_KEYS = [
  'lazy', 'sans', 'serif',
  'badscript', 'caveat', 'comingsoon', 'daniel', 'gochi',
  'kalam', 'patrick', 'reenie', 'schoolbell', 'walter'
];

const FONT_FACE_NAMES = {
  lazy: 'ZichaoLazy',
  badscript: 'CalBadScript',
  caveat: 'CalCaveat',
  comingsoon: 'CalComingSoon',
  daniel: 'CalDaniel',
  gochi: 'CalGochiHand',
  kalam: 'CalKalam',
  patrick: 'CalPatrickHand',
  reenie: 'CalReenieBeanie',
  schoolbell: 'CalSchoolbell',
  walter: 'CalWalterTurncoat'
};

let fontLoadSeq = 0;

function normalizePhotoFrames(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (let m = 1; m <= 12; m++) {
    const item = raw[m];
    if (typeof item === 'number' || typeof item === 'string') {
      const h = Number(item);
      if (Number.isFinite(h) && h > 0) out[m] = { h, w: 1 };
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const h = Number(item.h);
    const w = Number(item.w);
    const entry = {};
    if (Number.isFinite(h) && h > 0) entry.h = h;
    if (Number.isFinite(w) && w > 0) entry.w = w;
    if (Object.keys(entry).length) out[m] = entry;
  }
  return out;
}

function normalizeLayouts(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (let m = 1; m <= 12; m++) {
    const v = raw[m];
    if (LAYOUT_KEYS.includes(v)) out[m] = v;
  }
  return out;
}

function normalizeDateFrames(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (let m = 1; m <= 12; m++) {
    const item = raw[m];
    const w = typeof item === 'number' || typeof item === 'string'
      ? Number(item)
      : item && typeof item === 'object' ? Number(item.w) : NaN;
    if (Number.isFinite(w) && w > 0) out[m] = { w };
  }
  return out;
}

function loadAppState() {
  const d = defaultSettings();
  const saved = loadSettings() || {};
  const pickEnum = (key, values) => (values.includes(saved[key]) ? saved[key] : d[key]);
  const year = Number(saved.year);
  const month = Number(saved.month);
  const legacyFont = saved.fontChoice !== undefined && FONT_KEYS.includes(saved.font) ? saved.font : 'lazy';
  const region = normalizeRegion(saved.region || 'zh-CN');
  const regionDefault = regionDefaults(region);
  const pickBool = (key) => (typeof saved[key] === 'boolean' ? saved[key] : regionDefault[key]);
  const uiLocale = normalizeUiLocale(saved.uiLocale || region);
  const savedVersion = Number(saved.version) || 0;
  const state = {
    year: year >= 1900 && year <= 2200 ? year : d.year,
    month: month >= 1 && month <= 12 ? month : d.month,
    size: pickEnum('size', Object.keys(SIZES)),
    orientation: pickEnum('orientation', ['portrait', 'landscape']),
    region,
    uiLocale,
    templates: normalizeTemplates(saved.templates, saved),
    theme: 'paper',
    textStyles: normalizeTextStyles(saved.textStyles, legacyFont),
    weekStart: saved.weekStart === 0 || saved.weekStart === 1 ? saved.weekStart : regionDefault.weekStart,
    showLunar: pickBool('showLunar'),
    showSolarTerm: pickBool('showSolarTerm'),
    showHolidays: pickBool('showHolidays'),
    showRokuyo: pickBool('showRokuyo'),
    colorWeekend: pickBool('colorWeekend'),
    showMonthEnglish: saved.showMonthEnglish !== false,
    showTopTitle: saved.showTopTitle !== false,
    showFooter: saved.showFooter !== false,
    titleText: typeof saved.titleText === 'string' ? saved.titleText.slice(0, 40) : '',
    footerText: typeof saved.footerText === 'string' ? saved.footerText.slice(0, 40) : '',
    keydates: Array.isArray(saved.keydates) ? saved.keydates.map(normalizeKeydate).filter(Boolean) : [],
    photoMeta: saved.photos && typeof saved.photos === 'object' ? saved.photos : {},
    crops: saved.crops && typeof saved.crops === 'object' ? saved.crops : {},
    photoFrames: normalizePhotoFrames(saved.photoFrames),
    dateFrames: normalizeDateFrames(saved.dateFrames)
  };
  // v3：半幅默认铺满宽度，清掉旧版本遗留的宽度覆盖
  if (savedVersion < 3) {
    for (let m = 1; m <= 12; m++) {
      const tpl = state.templates[m];
      if (!tpl || tpl.template !== 'illustration' || tpl.variant !== 'half') continue;
      const frame = state.photoFrames[m];
      if (!frame || frame.w == null) continue;
      delete frame.w;
      if (!Object.keys(frame).length) delete state.photoFrames[m];
    }
  }
  return state;
}

let state = loadAppState();
let textTarget = 'day';
let currentTab = 'layout';
let previewHits = [];
let photoSelected = false;
let dateSelected = false;
let showTextSelection = false;

const TEXT_TYPE_LABELS = {
  header: '年份 / 月份',
  week: '星期',
  day: '日期',
  label: '农历 / 节气 / 节日'
};

const photos = {}; // month -> { image, url, name }
const samples = new Array(12).fill(null);
let samplesReady = false;
let fontsReady = false;

function makeId() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `kd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function settingsPayload() {
  return {
    version: 3,
    year: state.year,
    month: state.month,
    size: state.size,
    orientation: state.orientation,
    region: state.region,
    uiLocale: state.uiLocale,
    templates: state.templates,
    theme: state.theme,
    textStyles: state.textStyles,
    weekStart: state.weekStart,
    showLunar: state.showLunar,
    showSolarTerm: state.showSolarTerm,
    showHolidays: state.showHolidays,
    showRokuyo: state.showRokuyo,
    colorWeekend: state.colorWeekend,
    showMonthEnglish: state.showMonthEnglish,
    showTopTitle: state.showTopTitle,
    showFooter: state.showFooter,
    titleText: state.titleText,
    footerText: state.footerText,
    keydates: state.keydates,
    photos: state.photoMeta,
    crops: state.crops,
    photoFrames: state.photoFrames,
    dateFrames: state.dateFrames
  };
}

let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveSettings(settingsPayload()), 120);
}

// ---------- 撤销 / 重做 ----------

const undoStack = [];
const redoStack = [];
let undoBusy = false;
let lastCoalesce = null;
const UNDO_LIMIT = 60;

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function captureSnapshot() {
  const photoSnap = {};
  for (const [month, photo] of Object.entries(photos)) {
    photoSnap[month] = { blob: photo.blob || null, name: photo.name || '照片' };
  }
  return {
    settings: JSON.parse(JSON.stringify(settingsPayload())),
    photos: photoSnap
  };
}

function sameSnapshot(a, b) {
  if (stableStringify(a.settings) !== stableStringify(b.settings)) return false;
  const keysA = Object.keys(a.photos).sort();
  const keysB = Object.keys(b.photos).sort();
  if (keysA.join(',') !== keysB.join(',')) return false;
  for (const key of keysA) {
    if (a.photos[key].blob !== b.photos[key].blob) return false;
    if (a.photos[key].name !== b.photos[key].name) return false;
  }
  return true;
}

function commitUndo(before, { key = null, coalesceMs = 0 } = {}) {
  const after = captureSnapshot();
  if (sameSnapshot(before, after)) return false;
  const now = Date.now();
  if (key && lastCoalesce && lastCoalesce.key === key && now - lastCoalesce.time <= coalesceMs) {
    lastCoalesce.time = now;
    redoStack.length = 0;
    return false;
  }
  undoStack.push(before);
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  redoStack.length = 0;
  lastCoalesce = key ? { key, time: now } : null;
  return true;
}

function recordChange(fn, options = {}) {
  const before = captureSnapshot();
  const result = fn();
  commitUndo(before, options);
  return result;
}

async function restoreSnapshot(snap) {
  undoBusy = true;
  try {
    Object.assign(state, JSON.parse(JSON.stringify(snap.settings)));
    const months = new Set([...Object.keys(photos), ...Object.keys(snap.photos)]);
    for (const key of months) {
      const month = Number(key);
      const cur = photos[month];
      const want = snap.photos[key];
      if (want && want.blob) {
        if (!cur || cur.blob !== want.blob) {
          if (cur && cur.url) URL.revokeObjectURL(cur.url);
          const url = URL.createObjectURL(want.blob);
          try {
            const image = await loadImage(url);
            photos[month] = { image, url, name: want.name || '照片', blob: want.blob };
            if (!state.photoMeta[month]) {
              state.photoMeta[month] = { name: want.name || '照片', w: image.naturalWidth, h: image.naturalHeight };
            }
            try { await putPhoto(month, want.blob, state.photoMeta[month]); } catch (err) { console.warn(err); }
          } catch (err) {
            URL.revokeObjectURL(url);
            console.warn(err);
            delete photos[month];
          }
        } else if (cur.name !== want.name) {
          cur.name = want.name || '照片';
        }
      } else if (cur) {
        if (cur.url) URL.revokeObjectURL(cur.url);
        delete photos[month];
        try { await removePhoto(month); } catch (err) { console.warn(err); }
      }
    }
    photoSelected = false;
    dateSelected = false;
    lastCoalesce = null;
    fitStage();
    syncControls();
    renderKdList();
    renderPhotoUI();
    renderPreview();
    loadTextFonts();
    persist();
  } finally {
    undoBusy = false;
  }
}

async function undo() {
  if (undoBusy) return;
  if (!undoStack.length) {
    showToast(uiText('toast.undoNone'), { duration: 1600 });
    return;
  }
  const current = captureSnapshot();
  const target = undoStack.pop();
  redoStack.push(current);
  await restoreSnapshot(target);
  showToast(uiText('toast.undone'), { duration: 1600 });
}

async function redo() {
  if (undoBusy) return;
  if (!redoStack.length) {
    showToast(uiText('toast.redoNone'), { duration: 1600 });
    return;
  }
  const current = captureSnapshot();
  const target = redoStack.pop();
  undoStack.push(current);
  await restoreSnapshot(target);
  showToast(uiText('toast.redone'), { duration: 1600 });
}

function isTextInputTarget(target) {
  if (!target || !target.closest) return false;
  const el = target.closest('input, textarea, select, [contenteditable="true"]');
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
  if (el.tagName === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color'].includes(type);
  }
  return false;
}

function bindUndoShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = String(e.key || '').toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    if (isTextInputTarget(e.target)) return;
    if (document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (key === 'y') redo();
    else if (e.shiftKey) redo();
    else undo();
  });
}

// ---------- 工具 ----------

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片打不开：${src}`));
    img.src = src;
  });
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function paperMm() {
  return getPaperMm(state.size, state.orientation, SIZES);
}

function photoFor(month) {
  const own = photos[month];
  if (own) return { image: own.image, isSample: false, name: own.name };
  return null;
}

function photoFrameFor(month) {
  const raw = (state.photoFrames || {})[month];
  if (!raw) return null;
  if (typeof raw === 'number' || typeof raw === 'string') {
    const h = Number(raw);
    return Number.isFinite(h) && h > 0 ? { h, w: 1 } : null;
  }
  if (typeof raw !== 'object') return null;
  const h = Number(raw.h);
  const w = Number(raw.w);
  const out = {};
  if (Number.isFinite(h) && h > 0) out.h = h;
  if (Number.isFinite(w) && w > 0) out.w = w;
  return Object.keys(out).length ? out : null;
}

function clearPhotoWidthOverride(month) {
  const raw = (state.photoFrames || {})[month];
  if (!raw) return;
  if (typeof raw === 'number' || typeof raw === 'string') {
    const h = Number(raw);
    if (Number.isFinite(h) && h > 0) state.photoFrames[month] = { h };
    else delete state.photoFrames[month];
    return;
  }
  if (typeof raw !== 'object' || raw.w == null) return;
  const next = { ...raw };
  delete next.w;
  if (Object.keys(next).length) state.photoFrames[month] = next;
  else delete state.photoFrames[month];
}

function dateFrameFor(month) {
  const raw = (state.dateFrames || {})[month];
  if (!raw) return null;
  const w = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : Number(raw.w);
  return Number.isFinite(w) && w > 0 ? { w } : null;
}

function cropFor(month) {
  const photo = photoFor(month);
  if (!photo || !photo.image) return defaultCrop();
  const tpl = templateFor(month);
  const area = getPhotoAreaMm(tpl.template, paperMm(), photo.image, photoFrameFor(month), {
    variant: tpl.variant,
    region: state.region,
    dateFrame: dateFrameFor(month)
  });
  return clampCrop(state.crops[month] || defaultCrop(), photo.image.naturalWidth, photo.image.naturalHeight, area.w, area.h);
}

function currentCrop() {
  const photo = photoFor(state.month);
  return cropFor(state.month) || { ...defaultCrop(), image: photo ? photo.image : null };
}

function renderOptions(month, width, preview = false) {
  const now = new Date();
  const tpl = templateFor(month);
  return {
    width,
    paperMm: paperMm(),
    template: tpl.template,
    variant: tpl.variant,
    layout: tpl.template,
    region: state.region,
    uiLocale: state.uiLocale,
    theme: state.theme,
    textStyles: state.textStyles,
    year: state.year,
    month,
    weekStart: state.weekStart,
    keydates: state.keydates,
    showLunar: state.showLunar,
    showSolarTerm: state.showSolarTerm,
    showHolidays: state.showHolidays,
    showRokuyo: state.showRokuyo,
    colorWeekend: state.colorWeekend,
    placeholderText: uiText('photo.placeholder'),
    showPlaceholderHint: Boolean(preview),
    photo: photoFor(month),
    crop: cropFor(month),
    photoFrame: photoFrameFor(month),
    dateFrame: dateFrameFor(month),
    markToday: state.year === now.getFullYear() && month === now.getMonth() + 1
  };
}

// ---------- 预览与缩略图 ----------

let previewFrame = 0;
function renderPreviewSoon() {
  if (previewFrame) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = 0;
    renderPreview();
  });
}

function renderPreview() {
  const canvas = $('#preview');
  if (!canvas) return;
  const canResize = canResizePhoto(state.month);
  const hasPhoto = Boolean(photoFor(state.month) && photoFor(state.month).image);
  const result = renderMonth(canvas, {
    ...renderOptions(state.month, 1300, true),
    selectedText: showTextSelection ? textTarget : null,
    showPhotoHandle: canResize && hasPhoto && photoSelected,
    showDateHandle: canResize && dateSelected
  });
  previewHits = result && Array.isArray(result.hits) ? result.hits : [];
  const monthLabel = monthDisplay(state.region, state.month);
  canvas.setAttribute('aria-label', uiText('stage.previewAria', { month: `${state.year} ${monthLabel}` }));
  updateStagePhotoActions();
  updateQuality();
  updateZoomUI();
  scheduleThumbsRender();
}

function updateStagePhotoActions() {
  const bar = $('#stageToolbar');
  const box = $('#stagePhotoActions');
  const photo = photoFor(state.month);
  const has = Boolean(photo && photo.image);
  if (bar) {
    const visibilityChanged = bar.hidden === has;
    bar.hidden = !has;
    if (visibilityChanged) requestAnimationFrame(fitStage);
  }
  if (box) box.hidden = !has;
  const upload = $('#stageUpload');
  if (upload) upload.hidden = has;
}


function ensureFontLoaded(key) {
  const face = FONT_FACE_NAMES[key];
  if (!face || !document.fonts || typeof document.fonts.load !== 'function') return Promise.resolve();
  // 覆盖画布用到的 300/400/500/600/700 字重，避免只加载默认字重导致粗细不对
  return Promise.all(['300', '400', '500', '600', '700'].map((weight) =>
    document.fonts.load(`${weight} 16px "${face}"`).catch(() => null)
  ));
}

function loadTextFonts() {
  const keys = [...new Set(Object.values(state.textStyles || {})
    .map((style) => style && style.font)
    .filter(Boolean))];
  const seq = ++fontLoadSeq;
  Promise.all(keys.map(ensureFontLoaded)).then(() => {
    if (seq !== fontLoadSeq) return;
    renderPreview();
  });
}

function fitStage() {
  const stage = $('#stage');
  const wrap = $('#paperWrap');
  if (!stage || !wrap) return;
  const paper = paperMm();
  const rect = stage.getBoundingClientRect();
  const availW = Math.max(120, rect.width - 40);
  const availH = Math.max(160, rect.height - 40);
  const ratio = paper.w / paper.h;
  const width = Math.min(availW, availH * ratio);
  wrap.style.width = `${Math.round(width)}px`;
  wrap.style.aspectRatio = `${paper.w} / ${paper.h}`;
}

function buildPhotoUI() {
  const grid = $('#photoGrid');
  const thumbs = $('#thumbs');
  grid.innerHTML = '';
  for (let m = 1; m <= 12; m++) {
    const slot = document.createElement('div');
    slot.className = 'photo-slot';
    slot.dataset.month = String(m);
    slot.setAttribute('role', 'button');
    slot.tabIndex = 0;
    slot.setAttribute('aria-label', `${m} 月照片`);
    slot.innerHTML = `
      <canvas width="240" height="180" aria-hidden="true"></canvas>
      <span class="slot-month">${m}月</span>
      <span class="slot-tag"></span>
      <span class="slot-plus" aria-hidden="true">+</span>
      <button class="slot-del" type="button" aria-label="删除 ${m} 月照片">×</button>`;
    grid.appendChild(slot);
  }

  thumbs.innerHTML = '';
  for (let m = 1; m <= 12; m++) {
    const btn = document.createElement('button');
    btn.className = 'thumb';
    btn.type = 'button';
    btn.dataset.month = String(m);
    btn.setAttribute('aria-label', `切换到 ${m} 月`);
    btn.innerHTML = `<span class="thumb-paper"><canvas width="190" height="283" aria-hidden="true"></canvas></span><span class="thumb-meta"><strong>${MONTH_ZH[m - 1]}</strong><small>${pad2(m)}</small></span><i class="thumb-dot" hidden></i>`;
    thumbs.appendChild(btn);
  }
}

function renderPhotoUI() {
  for (let m = 1; m <= 12; m++) {
    const slot = $(`.photo-slot[data-month="${m}"]`);
    if (!slot) continue;
    const photo = photoFor(m);
    const canvas = $('canvas', slot);
    renderPhotoThumb(canvas, { photo, crop: cropFor(m), width: 240, height: 180 });
    const isOwn = Boolean(photos[m]);
    slot.classList.toggle('is-active', m === state.month);
    slot.classList.toggle('has-photo', isOwn);
    slot.classList.toggle('is-draggable', isOwn);
    slot.draggable = isOwn;
    $('.slot-tag', slot).textContent = isOwn ? '我的照片' : '样张';
    $('.slot-plus', slot).hidden = isOwn;
    const del = $('.slot-del', slot);
    del.hidden = !isOwn;
    slot.setAttribute('aria-label', `${m} 月，${isOwn ? photos[m].name + '，可拖拽换月份' : '样张'}${m === state.month ? '，当前选中' : ''}`);

    const thumb = $(`.thumb[data-month="${m}"]`);
    if (thumb) {
      thumb.classList.toggle('is-active', m === state.month);
      thumb.draggable = Boolean(photos[m]);
      thumb.dataset.dragMonth = photos[m] ? String(m) : '';
      thumb.setAttribute('aria-label', `切换到 ${m} 月${photos[m] ? '，可拖拽换月份' : ''}${m === state.month ? '，当前页' : ''}`);
      const hasKd = state.keydates.some((kd) => {
        const solar = resolveKeydate(kd, state.year);
        return solar && solar.m === m;
      });
      $('.thumb-dot', thumb).hidden = !hasKd;
      const strong = $('strong', thumb);
      if (strong) strong.textContent = monthDisplay(state.region, m);
      const tplName = uiText(`tpl.${templateFor(m).template}`);
      thumb.setAttribute('aria-label', uiText('rail.monthAria', { month: monthDisplay(state.region, m), template: tplName }));
      if (m === state.month && lastThumbMonth !== m) {
        lastThumbMonth = m;
        requestAnimationFrame(() => scrollThumbIntoView(thumb));
      }
    }
  }
  const pc = $('#photoCount');
  if (pc) pc.textContent = `${Object.keys(photos).length} / 12`;
  const pageCount = $('#pageCount');
  if (pageCount) pageCount.textContent = uiText('rail.pages', { n: 12 });
  updateStagePhotoActions();
  scheduleThumbsRender();
}

// 右侧「日历页」缩略图：用真正的整页渲染，月份切换与主画布一致。
let thumbTimer = 0;
let lastThumbMonth = 0;
function scheduleThumbsRender() {
  if (thumbTimer) clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => {
    thumbTimer = 0;
    renderThumbs();
  }, 140);
}

function renderThumbs() {
  const rail = $('#thumbs');
  if (!rail) return;
  const paper = paperMm();
  rail.style.setProperty('--thumb-ratio', `${paper.w} / ${paper.h}`);
  for (let m = 1; m <= 12; m++) {
    const thumb = $(`.thumb[data-month="${m}"]`, rail);
    const canvas = thumb && $('canvas', thumb);
    if (!canvas) continue;
    renderMonth(canvas, { ...renderOptions(m, 190), selectedText: null });
  }
}

function scrollThumbIntoView(thumb) {
  const rail = $('#thumbs');
  if (!rail || !thumb) return;
  const box = rail.getBoundingClientRect();
  const item = thumb.getBoundingClientRect();
  if (rail.scrollWidth > rail.clientWidth + 4) {
    if (item.left < box.left) rail.scrollBy({ left: item.left - box.left - 12, behavior: 'smooth' });
    else if (item.right > box.right) rail.scrollBy({ left: item.right - box.right + 12, behavior: 'smooth' });
  } else {
    if (item.top < box.top) rail.scrollBy({ top: item.top - box.top - 12, behavior: 'smooth' });
    else if (item.bottom > box.bottom) rail.scrollBy({ top: item.bottom - box.bottom + 12, behavior: 'smooth' });
  }
}

let photoFrame = 0;
function renderPhotoUISoon() {
  if (photoFrame) return;
  photoFrame = requestAnimationFrame(() => {
    photoFrame = 0;
    renderPhotoUI();
  });
}

function updateQuality() {
  const note = $('#qualityNote');
  const bar = $('#qualityBar');
  if (!note || !bar) return;

  const own = photos[state.month];
  if (!own) {
    bar.style.width = '0%';
    note.textContent = `这个月用的是样张。放入你的照片后，这里会按 300dpi 算这张能印多大。`;
    return;
  }
  const tpl = templateFor(state.month);
  const area = getPhotoAreaMm(tpl.template, paperMm(), own.image, photoFrameFor(state.month), {
    variant: tpl.variant,
    region: state.region,
    dateFrame: dateFrameFor(state.month)
  });
  const needW = area.w / 25.4 * 300;
  const needH = area.h / 25.4 * 300;
  const crop = cropFor(state.month);
  const ratio = Math.min(own.image.naturalWidth / needW, own.image.naturalHeight / needH) / crop.zoom;
  const percent = Math.round(ratio * 100);
  bar.style.width = `${Math.min(100, Math.max(4, percent))}%`;
  if (percent >= 100) {
    note.textContent = `够 300dpi 打印（约 ${percent}%）。这张照片的像素是够的。`;
  } else if (percent >= 75) {
    note.textContent = `约 ${percent}% 的 300dpi。放大看会有一点点糊，正常拿在手里看没问题。`;
  } else {
    note.textContent = `约 ${percent}% 的 300dpi。这张印出来会发虚，换一张更大的原图更稳。`;
  }
}

function updateZoomUI() {
  const range = $('#zoomRange');
  const output = $('#zoomValue');
  if (!range || !output) return;
  const crop = cropFor(state.month);
  const value = Math.round((crop.zoom || 1) * 100);
  if (document.activeElement !== range) range.value = String(value);
  output.textContent = `${value}%`;
}

// ---------- 控件同步 ----------

function currentTextStyle() {
  if (!state.textStyles || typeof state.textStyles !== 'object') {
    state.textStyles = normalizeTextStyles(null, 'lazy');
  }
  return state.textStyles[textTarget] || state.textStyles.day;
}

function syncTextControls() {
  const style = currentTextStyle();
  $$('[data-text-type]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.textType === textTarget);
  });
  $$('[data-font]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.font === style.font);
  });
  $$('[data-weight]').forEach((el) => {
    el.classList.toggle('is-active', Number(el.dataset.weight) === Number(style.weight));
  });
  const label = $('#textTypeLabel');
  if (label) label.textContent = uiText(`type.${textTarget}`);
}

function selectTextType(type, { switchTab = false } = {}) {
  if (!state.textStyles || !state.textStyles[type]) return;
  textTarget = type;
  showTextSelection = true;
  if (switchTab) {
    const tab = $('.tab[data-tab="layout"]');
    if (tab && !tab.classList.contains('is-active')) tab.click();
  }
  syncTextControls();
  renderPreviewSoon();
}

function buildLocaleSelects() {
  const regionSel = $('#regionSelect');
  if (regionSel) {
    regionSel.innerHTML = '';
    for (const r of regionOptions()) {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = r.native;
      regionSel.appendChild(opt);
    }
  }
  const localeSel = $('#uiLocaleSelect');
  if (localeSel) {
    localeSel.innerHTML = '';
    for (const item of uiLocaleList()) {
      const code = typeof item === 'string' ? item : item.id;
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = typeof item === 'string' ? (REGIONS_LABELS[code] || code) : item.label;
      localeSel.appendChild(opt);
    }
  }
}

function buildVariantList() {
  const box = $('#variantList');
  if (!box) return;
  const tpl = templateFor(state.month).template;
  const current = templateFor(state.month).variant;
  box.innerHTML = '';
  for (const variant of templateVariants(tpl)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'variant-option';
    btn.dataset.variant = variant;
    btn.textContent = uiText(`variant.${variant}`);
    btn.classList.toggle('is-active', variant === current);
    box.appendChild(btn);
  }
}

function syncControls() {
  $$('.size-option, .size-card').forEach((el) => el.classList.toggle('is-active', el.dataset.size === state.size));
  $$('[data-orientation]').forEach((el) => el.classList.toggle('is-active', el.dataset.orientation === state.orientation));
  const active = templateFor(state.month);
  $$('[data-template]').forEach((el) => el.classList.toggle('is-active', el.dataset.template === active.template));
  if ($('#variantList') && !$('#variantList').children.length) buildVariantList();
  $$('[data-variant]').forEach((el) => el.classList.toggle('is-active', el.dataset.variant === active.variant));
  $$('[data-theme]').forEach((el) => el.classList.toggle('is-active', el.dataset.theme === state.theme));
  syncTextControls();
  $$('[data-weekstart]').forEach((el) => el.classList.toggle('is-active', Number(el.dataset.weekstart) === state.weekStart));

  const regionSel = $('#regionSelect');
  if (regionSel) regionSel.value = state.region;
  const localeSel = $('#uiLocaleSelect');
  if (localeSel) localeSel.value = state.uiLocale;
  const yearInput = $('#yearInput');
  if (yearInput && document.activeElement !== yearInput) yearInput.value = String(state.year);
  const yearLabel = $('#yearLabel');
  if (yearLabel) yearLabel.textContent = String(state.year);
  if ($('#titleText') && document.activeElement !== $('#titleText')) $('#titleText').value = state.titleText;
  if ($('#footerText') && document.activeElement !== $('#footerText')) $('#footerText').value = state.footerText;
  $$('[data-opt]').forEach((input) => {
    input.checked = Boolean(state[input.dataset.opt]);
  });
  const kdCount = $('#kdCount');
  if (kdCount) kdCount.textContent = uiText('keydates.count', { n: state.keydates.length });
  const zoomRange = $('#zoomRange');
  if (zoomRange) zoomRange.disabled = !(photoFor(state.month) && photoFor(state.month).image);
  updateZoomUI();
}

function selectMonth(month, { persistChange = true } = {}) {
  state.month = Math.min(12, Math.max(1, month));
  photoSelected = false;
  dateSelected = false;
  showTextSelection = false;
  if (persistChange) persist();
  buildVariantList();
  syncControls();
  renderPreviewSoon();
  renderPhotoUISoon();
}

// ---------- 关键日期列表 ----------

function renderKdList() {
  const list = $('#kdList');
  if (!list) return;
  list.innerHTML = '';
  if (!state.keydates.length) {
    const empty = document.createElement('p');
    empty.className = 'kd-empty';
    empty.textContent = uiText('keydates.empty');
    list.appendChild(empty);
    $('#kdCount').textContent = uiText('keydates.count', { n: 0 });
    return;
  }

  const rows = state.keydates.map((kd) => {
    const solar = describeResolved(kd, state.year);
    return { kd, solar, sort: solar ? solar.m * 100 + solar.d : 9999 };
  }).sort((a, b) => a.sort - b.sort || a.kd.title.localeCompare(b.kd.title));

  for (const { kd, solar } of rows) {
    const item = document.createElement('div');
    item.className = 'kd-item';
    item.dataset.id = kd.id;

    const dot = document.createElement('span');
    dot.className = `kd-dot ${kd.kind}`;

    const main = document.createElement('div');
    main.className = 'kd-main';
    const title = document.createElement('strong');
    title.textContent = kd.title;
    const meta = document.createElement('span');
    const kindText = uiText(`kind.${kd.kind}`);
    const whenText = kd.lunar
      ? uiText('keydates.whenLunar', { month: kd.month, day: kd.day })
      : uiText('keydates.when', { month: kd.month, day: kd.day });
    let metaText = `${whenText} · ${kindText}${kd.repeatYearly ? ` · ${uiText('date.repeatPrefix')}` : kd.year ? ` · ${kd.year}` : ''}`;
    if (solar) {
      const weekday = new Intl.DateTimeFormat(state.uiLocale, { weekday: 'short' }).format(new Date(solar.y, solar.m - 1, solar.d));
      metaText += uiText('date.summaryResolved', { y: solar.y, m: solar.m, d: solar.d, weekday });
    } else if (kd.year && !kd.repeatYearly) {
      metaText += uiText('keydates.notInYear', { year: state.year });
    } else {
      metaText += uiText('keydates.missingLunar');
    }
    if (kd.time) metaText += ` · ${kd.time}`;
    meta.textContent = metaText;
    main.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'kd-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.dataset.edit = kd.id;
    edit.setAttribute('aria-label', uiText('keydates.editAria', { title: kd.title }));
    edit.textContent = uiText('date.edit');
    const del = document.createElement('button');
    del.type = 'button';
    del.dataset.del = kd.id;
    del.setAttribute('aria-label', uiText('keydates.deleteAria', { title: kd.title }));
    del.textContent = uiText('date.delete');
    actions.append(edit, del);

    item.append(dot, main, actions);
    list.appendChild(item);
  }
  $('#kdCount').textContent = uiText('keydates.count', { n: state.keydates.length });
}

function deleteKeydate(id) {
  const index = state.keydates.findIndex((kd) => kd.id === id);
  if (index < 0) return;
  const before = captureSnapshot();
  const [removed] = state.keydates.splice(index, 1);
  commitUndo(before);
  persist();
  renderKdList();
  renderPreviewSoon();
  showToast(uiText('date.deleted', { title: removed.title }), {
    action: uiText('action.undo'),
    onAction: () => { undo(); }
  });
}

// ---------- Toast ----------

let toastTimer = null;
let toastAction = null;
function showToast(text, { action = '', onAction = null, duration = 3400, persist = false } = {}) {
  const toast = $('#toast');
  const actionBtn = $('#toastAction');
  $('#toastText').textContent = text;
  toastAction = onAction;
  if (action) {
    actionBtn.textContent = action;
    actionBtn.hidden = false;
  } else {
    actionBtn.hidden = true;
    actionBtn.textContent = '';
  }
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  if (!persist) {
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), duration);
  }
}

function updateToast(text) {
  $('#toastText').textContent = text;
}

// ---------- 照片 ----------

const HEIC_EXT = /\.(heic|heif)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|ogv|3gp|mkv)$/i;

function isHeicFile(file) {
  const type = (file.type || '').toLowerCase();
  return type === 'image/heic' || type === 'image/heif' || HEIC_EXT.test(file.name || '');
}

function isVideoFile(file) {
  const type = (file.type || '').toLowerCase();
  return type.startsWith('video/') || VIDEO_EXT.test(file.name || '');
}

function isImageFile(file) {
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('image/') || isHeicFile(file)) return true;
  // 部分手机相册会返回空类型或 application/octet-stream，交给后面的解码判断
  if (!type || type === 'application/octet-stream') return !isVideoFile(file);
  return false;
}

// iPhone 的 HEIC 转成 JPEG 再交给浏览器和 IndexedDB
async function decodeHeic(file) {
  if (typeof window.HeicTo !== 'function') throw new Error('HEIC 解码器未加载');
  const blob = await window.HeicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
  if (!blob) throw new Error('HEIC 解码失败');
  const name = (file.name || 'photo.heic').replace(HEIC_EXT, '') + '.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}

async function readFile(file) {
  let source = file;
  let url = URL.createObjectURL(source);
  try {
    let image;
    try {
      image = await loadImage(url);
    } catch (directErr) {
      if (!isHeicFile(file)) throw directErr;
      // Safari 原生能解 HEIC；解不了再用内置解码器转 JPEG
      URL.revokeObjectURL(url);
      source = await decodeHeic(file);
      url = URL.createObjectURL(source);
      image = await loadImage(url);
    }
    return {
      file: source,
      url,
      image,
      name: file.name || '照片',
      w: image.naturalWidth,
      h: image.naturalHeight
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    console.warn('照片读取失败：', file && file.name, err);
    throw err;
  }
}

// ---------- 视频抽帧 ----------

let videoPick = null;

function pickVideoFrame(file) {
  return new Promise((resolve) => {
    const dialog = $('#videoDialog');
    const video = $('#videoPreview');
    const range = $('#videoRange');
    const time = $('#videoTime');
    const url = URL.createObjectURL(file);
    videoPick = { resolve, objectUrl: url, file };
    video.src = url;
    video.load();
    range.max = '0';
    range.value = '0';
    $('#videoConfirm').disabled = false;
    time.textContent = '0.00s';
    dialog.showModal();
    syncModalLock();
  });
}

function cleanupVideoPick(result) {
  const state = videoPick;
  if (!state) return;
  videoPick = null;
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  const video = $('#videoPreview');
  video.pause();
  video.removeAttribute('src');
  video.load();
  $('#videoConfirm').disabled = false;
  state.resolve(result);
}

async function confirmVideoFrame() {
  const state = videoPick;
  const video = $('#videoPreview');
  if (!state || !video.videoWidth) return;
  const btn = $('#videoConfirm');
  btn.disabled = true;
  try {
    if (video.readyState < 2) {
      await new Promise((resolve) => video.addEventListener('loadeddata', resolve, { once: true }));
    }
    const maxW = 3840;
    const scale = Math.min(1, maxW / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) throw new Error('抽帧失败');
    const base = (state.file.name || 'video').replace(/\.[^.]+$/, '');
    const file = new File([blob], `${base}-frame.jpg`, { type: 'image/jpeg' });
    cleanupVideoPick(file);
    $('#videoDialog').close();
  } catch (err) {
    console.error(err);
    btn.disabled = false;
    showToast(uiText('video.frameError'));
  }
}

function bindVideoDialog() {
  const dialog = $('#videoDialog');
  if (!dialog) return;
  const video = $('#videoPreview');
  const range = $('#videoRange');
  const time = $('#videoTime');
  video.addEventListener('loadedmetadata', () => {
    const dur = Number.isFinite(video.duration) ? video.duration : 0;
    range.max = String(dur);
    const start = dur > 1 ? Math.min(0.5, dur * 0.1) : 0;
    range.value = String(start);
    time.textContent = `${start.toFixed(2)}s`;
    if (start > 0) {
      try { video.currentTime = start; } catch { /* ignore */ }
    }
  });
  range.addEventListener('input', () => {
    const t = Number(range.value) || 0;
    try { video.currentTime = t; } catch { /* ignore */ }
    time.textContent = `${t.toFixed(2)}s`;
  });
  video.addEventListener('seeked', () => {
    time.textContent = `${(video.currentTime || 0).toFixed(2)}s`;
  });
  video.addEventListener('error', () => {
    if (!videoPick) return;
    showToast(uiText('video.decodeFailed'));
    dialog.close();
  });
  $('#videoConfirm').addEventListener('click', confirmVideoFrame);
  $('#videoDialogClose').addEventListener('click', () => dialog.close());
  $('#videoCancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => cleanupVideoPick(null));
}

async function handleFiles(fileList, startMonth = state.month, { wrap = true } = {}) {
  const sources = [...fileList].filter(Boolean);
  const picked = [];
  for (const file of sources) {
    if (isVideoFile(file)) {
      const frame = await pickVideoFrame(file);
      if (frame) picked.push(frame);
    } else if (isImageFile(file) || !isVideoFile(file)) {
      picked.push(file);
    }
  }
  const files = picked.slice(0, 12);
  if (!files.length) {
    if (!sources.some((f) => isVideoFile(f))) showToast(uiText('toast.filesNotMedia'));
    return 0;
  }
  const limited = files;
  const loaded = [];
  for (const file of limited) {
    try {
      loaded.push(await readFile(file));
    } catch {
      showToast(uiText('toast.fileSkipped', { name: file.name }));
    }
  }
  if (!loaded.length) return 0;

  let month = Math.min(12, Math.max(1, Number(startMonth) || state.month));
  let count = 0;
  const before = captureSnapshot();
  for (const item of loaded) {
    const old = photos[month];
    // 用普通 Blob 存 IndexedDB，兼容部分手机浏览器对相册 File 对象的限制
    let blob = item.file;
    try {
      blob = new Blob([item.file], { type: item.file.type || 'image/jpeg' });
    } catch (err) {
      console.warn(err);
    }
    try {
      await putPhoto(month, blob, { name: item.name, w: item.w, h: item.h });
    } catch (err) {
      // 存储不可用（隐私模式 / 配额不足）时仍保留本次会话的照片，不打断使用
      console.warn('照片持久化失败，仅保留在当前页面：', err);
    }
    if (old && old.url) URL.revokeObjectURL(old.url);
    photos[month] = { image: item.image, url: item.url, name: item.name, blob };
    state.photoMeta[month] = { name: item.name, w: item.w, h: item.h };
    state.crops[month] = defaultCrop();
    delete state.photoFrames[month];
    delete state.dateFrames[month];
    count += 1;
    if (wrap) month = month % 12 + 1;
    else break;
  }
  if (count) commitUndo(before);
  persist();
  renderPhotoUI();
  renderPreviewSoon();
  if (count) {
    const targetMonth = Math.min(12, Math.max(1, Number(startMonth) || state.month));
    showToast(count === 1 ? uiText('toast.photoStored', { month: monthDisplay(state.region, targetMonth) }) : uiText('toast.photosAdded', { n: count }));
  }
  return count;
}

async function deletePhoto(month) {
  if (!photos[month]) return;
  const before = captureSnapshot();
  try { await removePhoto(month); } catch (err) { console.warn(err); }
  if (photos[month].url) URL.revokeObjectURL(photos[month].url);
  delete photos[month];
  delete state.photoMeta[month];
  delete state.crops[month];
  delete state.photoFrames[month];
  delete state.dateFrames[month];
  commitUndo(before);
  persist();
  renderPhotoUI();
  renderPreviewSoon();
  showToast(uiText('toast.photoRemoved', { month: monthDisplay(state.region, month) }));
}

async function movePhotoToMonth(fromMonth, toMonth) {
  const from = Math.min(12, Math.max(1, Number(fromMonth) || 0));
  const to = Math.min(12, Math.max(1, Number(toMonth) || 0));
  if (!from || !to || from === to || !photos[from]) return false;

  const before = captureSnapshot();
  const moving = photos[from];
  const existing = photos[to];
  const metaOf = (month, photo) => (
    state.photoMeta[month]
      ? { ...state.photoMeta[month] }
      : { name: photo.name || '照片', w: photo.image.naturalWidth, h: photo.image.naturalHeight }
  );
  const movingMeta = metaOf(from, moving);
  const movingCrop = state.crops[from] ? { ...state.crops[from] } : defaultCrop();
  const movingFrame = state.photoFrames[from] ? { ...state.photoFrames[from] } : null;

  if (existing) {
    const existingMeta = metaOf(to, existing);
    const existingCrop = state.crops[to] ? { ...state.crops[to] } : defaultCrop();
    const existingFrame = state.photoFrames[to] ? { ...state.photoFrames[to] } : null;

    photos[to] = moving;
    photos[from] = existing;
    state.photoMeta[to] = movingMeta;
    state.photoMeta[from] = existingMeta;
    state.crops[to] = movingCrop;
    state.crops[from] = existingCrop;
    if (movingFrame) state.photoFrames[to] = movingFrame;
    else delete state.photoFrames[to];
    if (existingFrame) state.photoFrames[from] = existingFrame;
    else delete state.photoFrames[from];

    try {
      await putPhoto(to, moving.blob, movingMeta);
      await putPhoto(from, existing.blob, existingMeta);
    } catch (err) {
      console.warn(err);
      showToast(uiText('toast.photoMoveSaveFailed'));
    }
  } else {
    photos[to] = moving;
    delete photos[from];
    state.photoMeta[to] = movingMeta;
    delete state.photoMeta[from];
    state.crops[to] = movingCrop;
    delete state.crops[from];
    if (movingFrame) state.photoFrames[to] = movingFrame;
    else delete state.photoFrames[to];
    delete state.photoFrames[from];
    delete state.dateFrames[from];

    try {
      await putPhoto(to, moving.blob, movingMeta);
      await removePhoto(from);
    } catch (err) {
      console.warn(err);
      showToast(uiText('toast.photoMoveSaveFailed'));
    }
  }

  state.month = to;
  photoSelected = false;
  dateSelected = false;
  commitUndo(before);
  persist();
  syncControls();
  renderPhotoUI();
  renderPreviewSoon();
  showToast(existing ? uiText('toast.photoSwapped', { from: monthDisplay(state.region, from), to: monthDisplay(state.region, to) }) : uiText('toast.photoMoved', { to: monthDisplay(state.region, to) }));
  return true;
}

async function clearAllPhotos() {
  if (!Object.keys(photos).length) {
    showToast(uiText('toast.noOwnPhotos'));
    return;
  }
  if (!window.confirm(uiText('toast.clearConfirm'))) return;
  const before = captureSnapshot();
  try { await clearPhotos(); } catch (err) { console.warn(err); }
  for (const month of Object.keys(photos)) {
    if (photos[month].url) URL.revokeObjectURL(photos[month].url);
  }
  for (const month of Object.keys(photos)) delete photos[month];
  state.photoMeta = {};
  state.crops = {};
  state.photoFrames = {};
  state.dateFrames = {};
  commitUndo(before);
  persist();
  renderPhotoUI();
  renderPreviewSoon();
  showToast(uiText('toast.cleared'));
}

// ---------- 裁切交互 ----------

const pointers = new Map();
let lastPoint = null;
let pinch = null;

function photoBoxPx() {
  const paper = paperMm();
  const tpl = templateFor(state.month);
  const photo = photoFor(state.month);
  const area = getPhotoAreaMm(tpl.template, paper, photo ? photo.image : null, photoFrameFor(state.month), {
    variant: tpl.variant,
    region: state.region,
    dateFrame: dateFrameFor(state.month)
  });
  const canvas = $('#preview');
  const scale = canvas.width / paper.w;
  return { x: area.x * scale, y: area.y * scale, w: area.w * scale, h: area.h * scale };
}

function pointerPaperMm(e) {
  const canvas = $('#preview');
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const paper = paperMm();
  return {
    x: ((e.clientX - rect.left) / rect.width) * paper.w,
    y: ((e.clientY - rect.top) / rect.height) * paper.h,
    paper,
    rect,
    canvas
  };
}

function currentPhotoArea() {
  const tpl = templateFor(state.month);
  const photo = photoFor(state.month);
  return getPhotoAreaMm(tpl.template, paperMm(), photo ? photo.image : null, photoFrameFor(state.month), {
    variant: tpl.variant,
    region: state.region,
    dateFrame: dateFrameFor(state.month)
  });
}

function currentDateArea() {
  if (!canResizePhoto(state.month)) return null;
  const tpl = templateFor(state.month);
  return getLayoutGeometry(paperMm(), tpl.template, {
    variant: tpl.variant,
    photo: photoFor(state.month),
    photoFrame: photoFrameFor(state.month),
    dateFrame: dateFrameFor(state.month)
  }).grid;
}

function hitDateResizeHandle(e) {
  if (!dateSelected || !canResizePhoto(state.month)) return null;
  const area = currentDateArea();
  if (!area) return null;
  const pt = pointerPaperMm(e);
  if (!pt) return null;
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2;
  if (Math.abs(pt.x - cx) <= 15 && Math.abs(pt.y - area.y) <= 5) return 'height';
  if (pt.y >= cy - 10 && pt.y <= cy + 10) {
    if (Math.abs(pt.x - area.x) <= 5 || Math.abs(pt.x - (area.x + area.w)) <= 5) return 'width';
  }
  return null;
}

function pointerInDateArea(e) {
  const area = currentDateArea();
  if (!area) return false;
  const pt = pointerPaperMm(e);
  if (!pt) return false;
  return pt.x >= area.x && pt.x <= area.x + area.w && pt.y >= area.y && pt.y <= area.y + area.h;
}

function hitPhotoResizeHandle(e) {
  if (!photoSelected || !canResizePhoto(state.month)) return null;
  const area = currentPhotoArea();
  if (!area) return null;
  const pt = pointerPaperMm(e);
  if (!pt) return null;
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2;
  const bottom = area.y + area.h;
  if (Math.abs(pt.x - cx) <= 11 && pt.y >= bottom - 5 && pt.y <= bottom + 5) return 'height';
  if (pt.y >= cy - 10 && pt.y <= cy + 10) {
    if (Math.abs(pt.x - area.x) <= 5 || Math.abs(pt.x - (area.x + area.w)) <= 5) return 'width';
  }
  return null;
}

function pointerInPhoto(e) {
  const area = currentPhotoArea();
  if (!area) return false;
  const pt = pointerPaperMm(e);
  if (!pt) return false;
  return pt.x >= area.x && pt.x <= area.x + area.w && pt.y >= area.y && pt.y <= area.y + area.h;
}

function hitTextTypeAt(e) {
  const canvas = $('#preview');
  if (!canvas || !previewHits.length) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const paper = paperMm();
  const x = ((e.clientX - rect.left) / rect.width) * paper.w;
  const y = ((e.clientY - rect.top) / rect.height) * paper.h;
  for (let i = previewHits.length - 1; i >= 0; i--) {
    const hit = previewHits[i];
    if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) return hit.type;
  }
  return null;
}

function setPhotoSelected(value) {
  if (value && dateSelected) dateSelected = false;
  if (photoSelected === value) return;
  photoSelected = value;
  renderPreviewSoon();
}

function setDateSelected(value) {
  if (value && photoSelected) photoSelected = false;
  if (dateSelected === value) return;
  dateSelected = value;
  renderPreviewSoon();
}

function setCropForMonth(crop) {
  const current = cropFor(state.month);
  const next = crop || {};
  const same = Math.abs(Number(next.zoom ?? 1) - current.zoom) < 1e-6
    && Math.abs(Number(next.cx ?? 0.5) - current.cx) < 1e-6
    && Math.abs(Number(next.cy ?? 0.5) - current.cy) < 1e-6;
  if (same) return;
  state.crops[state.month] = crop;
  renderPreviewSoon();
  renderPhotoUISoon();
  updateQuality();
  updateZoomUI();
  persist();
}

function setPhotoFrameForMonth(frame, { final = false } = {}) {
  const paper = paperMm();
  const limits = getPhotoFrameLimits(paper);
  const rawH = Number(frame && frame.h);
  const rawW = Number(frame && frame.w);
  const next = {};
  if (Number.isFinite(rawH) && rawH > 0) next.h = Math.max(limits.min, Math.min(limits.max, rawH));
  if (Number.isFinite(rawW) && rawW > 0) next.w = Math.max(limits.minWFrac, Math.min(limits.maxWFrac, rawW));
  if (!next.h && !next.w) return;
  state.photoFrames[state.month] = next;
  renderPreviewSoon();
  updateQuality();
  updateZoomUI();
  persist();
  if (final) renderPhotoUISoon();
}

function setDateFrameForMonth(frame) {
  const limits = getDateFrameLimits(paperMm());
  const rawW = Number(frame && frame.w);
  if (!Number.isFinite(rawW) || rawW <= 0) return;
  const w = Math.max(limits.minWFrac, Math.min(limits.maxWFrac, rawW));
  const cur = dateFrameFor(state.month);
  if (cur && Math.abs(cur.w - w) < 1e-6) return;
  state.dateFrames[state.month] = { w };
  renderPreviewSoon();
  persist();
}

function bindCrop() {
  const canvas = $('#preview');
  if (!canvas) return;
  canvas.style.touchAction = 'none';
  let dragMode = null;
  let resizeKind = null;
  let resizeInfo = null;
  let dateResizeKind = null;
  let dateResizeInfo = null;
  let gestureBefore = null;

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (dragMode === 'resize' || dragMode === 'date-resize') return;

    const dateResizeMode = hitDateResizeHandle(e);
    if (dateResizeMode) {
      setPhotoSelected(false);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      gestureBefore = captureSnapshot();
      dragMode = 'date-resize';
      dateResizeKind = dateResizeMode;
      const darea = currentDateArea();
      const parea = currentPhotoArea();
      const pt = pointerPaperMm(e);
      if (dateResizeMode === 'width' && darea && pt) {
        const centerX = darea.x + darea.w / 2;
        const side = pt.x < centerX ? -1 : 1;
        const edgeX = side < 0 ? darea.x : darea.x + darea.w;
        dateResizeInfo = { centerX, grabOffset: pt.x - edgeX };
      } else if (dateResizeMode === 'height' && darea && parea && pt) {
        dateResizeInfo = {
          grabOffset: pt.y - darea.y,
          photoY: parea.y,
          gap: darea.y - (parea.y + parea.h)
        };
      } else {
        dateResizeInfo = null;
      }
      lastPoint = { x: e.clientX, y: e.clientY };
      pinch = null;
      canvas.style.cursor = dateResizeMode === 'height' ? 'ns-resize' : 'ew-resize';
      return;
    }

    const currentPhoto = photoFor(state.month);
    const image = currentPhoto && currentPhoto.image;
    if (!image) {
      if (pointerInPhoto(e)) {
        setPhotoSelected(false);
        setDateSelected(false);
        showTextSelection = false;
        renderPreviewSoon();
        return;
      }
      const textType = hitTextTypeAt(e);
      if (textType) {
        setPhotoSelected(false);
        setDateSelected(pointerInDateArea(e));
        selectTextType(textType, { switchTab: true });
      } else if (pointerInDateArea(e)) {
        setPhotoSelected(false);
        setDateSelected(true);
      } else {
        setPhotoSelected(false);
        setDateSelected(false);
      }
      return;
    }

    const resizeMode = hitPhotoResizeHandle(e);
    if (resizeMode) {
      setDateSelected(false);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      gestureBefore = captureSnapshot();
      dragMode = 'resize';
      resizeKind = resizeMode;
      const area = currentPhotoArea();
      const pt = pointerPaperMm(e);
      if (resizeMode === 'width' && area && pt) {
        const centerX = area.x + area.w / 2;
        const side = pt.x < centerX ? -1 : 1;
        const edgeX = side < 0 ? area.x : area.x + area.w;
        resizeInfo = { centerX, grabOffset: pt.x - edgeX };
      } else {
        resizeInfo = null;
      }
      lastPoint = { x: e.clientX, y: e.clientY };
      pinch = null;
      canvas.style.cursor = resizeMode === 'height' ? 'ns-resize' : 'ew-resize';
      return;
    }

    const textType = hitTextTypeAt(e);
    if (textType) {
      setPhotoSelected(false);
      setDateSelected(pointerInDateArea(e));
      selectTextType(textType, { switchTab: true });
      return;
    }
    // 只有从照片区域内开始拖，才移动照片；日期区保留给点选文字 / 拖手柄
    if (!pointerInPhoto(e)) {
      setPhotoSelected(false);
      setDateSelected(pointerInDateArea(e));
      return;
    }
    // 点进照片区域才显示照片编辑手柄
    setDateSelected(false);
    setPhotoSelected(true);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!dragMode) gestureBefore = captureSnapshot();
    dragMode = 'pan';
    if (pointers.size === 1) {
      lastPoint = { x: e.clientX, y: e.clientY };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: currentCrop().zoom };
      lastPoint = null;
    }
    canvas.style.cursor = 'grabbing';
  });

  const endPointer = (e) => {
    if (!e || !pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (dragMode === 'resize' || dragMode === 'date-resize') {
      if (pointers.size === 0) {
        if (gestureBefore) commitUndo(gestureBefore);
        gestureBefore = null;
        dragMode = null;
        resizeKind = null;
        resizeInfo = null;
        dateResizeKind = null;
        dateResizeInfo = null;
        lastPoint = null;
        renderPhotoUISoon();
        canvas.style.cursor = '';
      }
      return;
    }
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      const remaining = [...pointers.values()][0];
      lastPoint = { x: remaining.x, y: remaining.y };
    } else if (pointers.size === 0) {
      if (gestureBefore) commitUndo(gestureBefore);
      gestureBefore = null;
      dragMode = null;
      lastPoint = null;
      canvas.style.cursor = '';
    }
  };
  // 监听 window：拖拽中鼠标移出画布/页面后松开，也能结束拖拽
  window.addEventListener('pointerup', endPointer, true);
  window.addEventListener('pointercancel', endPointer, true);
  window.addEventListener('blur', () => {
    if (!pointers.size && !dragMode) return;
    pointers.clear();
    if (gestureBefore) commitUndo(gestureBefore);
    gestureBefore = null;
    dragMode = null;
    resizeKind = null;
    resizeInfo = null;
    dateResizeKind = null;
    dateResizeInfo = null;
    lastPoint = null;
    pinch = null;
    renderPhotoUISoon();
    canvas.style.cursor = '';
  });

  canvas.addEventListener('pointermove', (e) => {
    // 鼠标已经松开但没收到 pointerup（例如在页面外松开）：立即结束拖拽，避免悬停继续改尺寸
    if (dragMode && e.pointerType === 'mouse' && (e.buttons & 1) === 0 && pointers.has(e.pointerId)) {
      endPointer(e);
    }
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') {
        const dateResizeMode = hitDateResizeHandle(e);
        const resizeMode = hitPhotoResizeHandle(e);
        if (dateResizeMode === 'height' || resizeMode === 'height') canvas.style.cursor = 'ns-resize';
        else if (dateResizeMode === 'width' || resizeMode === 'width') canvas.style.cursor = 'ew-resize';
        else if (hitTextTypeAt(e)) canvas.style.cursor = 'pointer';
        else if (pointerInPhoto(e)) canvas.style.cursor = photoFor(state.month) ? 'grab' : 'pointer';
        else canvas.style.cursor = '';
      }
      return;
    }
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (dragMode === 'date-resize') {
      const pt = pointerPaperMm(e);
      const darea = currentDateArea();
      const parea = currentPhotoArea();
      if (pt && darea && parea) {
        const limits = getPhotoFrameLimits(pt.paper);
        const innerW = limits.innerW;
        if (dateResizeKind === 'width' && dateResizeInfo) {
          const edgeTarget = pt.x - dateResizeInfo.grabOffset;
          const widthMm = 2 * Math.abs(edgeTarget - dateResizeInfo.centerX);
          setDateFrameForMonth({ w: widthMm / innerW });
        } else if (dateResizeKind === 'height' && dateResizeInfo) {
          const gridTopTarget = pt.y - dateResizeInfo.grabOffset;
          const photoH = gridTopTarget - dateResizeInfo.gap - dateResizeInfo.photoY;
          setPhotoFrameForMonth({ h: photoH / pt.paper.h, w: parea.w / pt.paper.w });
        }
      }
      lastPoint = { x: e.clientX, y: e.clientY };
      return;
    }

    const image = photoFor(state.month) && photoFor(state.month).image;
    if (!image) return;

    if (dragMode === 'resize') {
      const pt = pointerPaperMm(e);
      const area = currentPhotoArea();
      if (pt && area) {
        const currentW = area.w / pt.paper.w;
        if (resizeKind === 'width' && resizeInfo) {
          const edgeTarget = pt.x - resizeInfo.grabOffset;
          const widthMm = 2 * Math.abs(edgeTarget - resizeInfo.centerX);
          setPhotoFrameForMonth({ h: area.h / pt.paper.h, w: widthMm / pt.paper.w });
        } else {
          setPhotoFrameForMonth({ h: (pt.y - area.y) / pt.paper.h, w: currentW });
        }
      }
      lastPoint = { x: e.clientX, y: e.clientY };
      return;
    }

    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.distance > 10) {
        const zoom = pinch.zoom * (distance / pinch.distance);
        setCropForMonth(zoomCrop(state.crops[state.month], zoom));
      }
      return;
    }

    if (lastPoint) {
      const rect = canvas.getBoundingClientRect();
      const factor = canvas.width / rect.width;
      const dx = (e.clientX - lastPoint.x) * factor;
      const dy = (e.clientY - lastPoint.y) * factor;
      if (dx || dy) {
        const box = photoBoxPx();
        setCropForMonth(panCrop(state.crops[state.month], dx, dy, { w: box.w, h: box.h }, image.naturalWidth, image.naturalHeight));
      }
    }
    lastPoint = { x: e.clientX, y: e.clientY };
    void prev;
  });


  canvas.addEventListener('wheel', (e) => {
    const current = photoFor(state.month);
    if (!current || !current.image) return;
    // 只在照片区域内滚轮缩放；在日期区滚动时交还给页面
    if (!pointerInPhoto(e) && !hitPhotoResizeHandle(e)) return;
    e.preventDefault();
    const before = captureSnapshot();
    const crop = cropFor(state.month);
    const factor = Math.exp(-e.deltaY * 0.0016);
    setCropForMonth(zoomCrop(state.crops[state.month] || defaultCrop(), crop.zoom * factor));
    commitUndo(before, { key: `zoom:${state.month}`, coalesceMs: 600 });
  }, { passive: false });

  // 空照片占位区：在 click 事件里打开文件选择器（iOS Safari 需要直接的用户点击手势）
  canvas.addEventListener('click', (e) => {
    if (photoFor(state.month)) return;
    if (!pointerInPhoto(e)) return;
    openPhotoPicker(state.month);
  });

  canvas.addEventListener('dblclick', (e) => {
    const dateResizeMode = hitDateResizeHandle(e);
    if (dateResizeMode) {
      const before = captureSnapshot();
      if (dateResizeMode === 'width') {
        delete state.dateFrames[state.month];
        showToast(uiText('toast.resetDateWidth'));
      } else {
        const frame = photoFrameFor(state.month);
        if (frame && frame.w) state.photoFrames[state.month] = { w: frame.w };
        else delete state.photoFrames[state.month];
        updateQuality();
        updateZoomUI();
        renderPhotoUISoon();
        showToast(uiText('toast.resetDateHeight'));
      }
      renderPreviewSoon();
      persist();
      commitUndo(before);
      return;
    }
    const photoResizeMode = hitPhotoResizeHandle(e);
    if (photoResizeMode) {
      const before = captureSnapshot();
      delete state.photoFrames[state.month];
      renderPreviewSoon();
      updateQuality();
      updateZoomUI();
      renderPhotoUISoon();
      persist();
      commitUndo(before);
      showToast(uiText('toast.resetPhotoSize'));
      return;
    }
    if (hitTextTypeAt(e)) return;
    if (!pointerInPhoto(e)) return;
    recordChange(() => {
      setCropForMonth(defaultCrop());
    });
    showToast(uiText('toast.resetCrop'));
  });

  $('#zoomRange').addEventListener('input', (e) => {
    const before = captureSnapshot();
    setCropForMonth(zoomCrop(state.crops[state.month], Number(e.target.value) / 100));
    commitUndo(before, { key: `zoom:${state.month}`, coalesceMs: 600 });
  });
  $('#zoomReset').addEventListener('click', () => {
    recordChange(() => {
      setCropForMonth(defaultCrop());
    });
  });

  // 点击画布外部时隐藏照片 / 日期区编辑手柄，方便无遮挡预览
  document.addEventListener('pointerdown', (e) => {
    if (!canvas.contains(e.target)) {
      if (photoSelected) setPhotoSelected(false);
      if (dateSelected) setDateSelected(false);
    }
  });
}

// ---------- 对话框：关键日期 ----------

const dateDialog = $('#dateDialog');
let editingId = null;
let voice = null;
let voiceParseOnEnd = true;

function setVoiceUi(listening) {
  const toggle = $('#voiceToggle');
  const status = $('#voiceStatus');
  const mic = $('#micBtn');
  if (!toggle) return;
  toggle.textContent = uiText(listening ? 'voice.stop' : 'voice.start');
  toggle.classList.toggle('is-listening', listening);
  status.textContent = uiText(listening ? 'voice.listeningHint' : 'voice.idle');
  status.classList.toggle('is-live', listening);
  if (mic) mic.classList.toggle('is-listening', listening);
}

function openDateDialog({ text = '', prefill = null, autoStart = false } = {}) {
  if (!dateDialog) return;
  if (dateDialog.open) dateDialog.close();
  editingId = prefill && prefill.id ? prefill.id : null;
  $('#dateError').textContent = '';
  $('#voiceError').textContent = '';
  $('#voiceText').value = text || '';
  $('#dateDialogTitle').textContent = uiText(editingId ? 'date.editTitle' : 'date.addTitle');
  $('#dateSave').textContent = uiText(editingId ? 'date.saveEdit' : 'date.save');

  const base = prefill || {
    month: state.month,
    day: 1,
    year: null,
    lunar: false,
    leap: false,
    title: '',
    kind: 'other',
    repeatYearly: true,
    time: null
  };
  $('#fTitle').value = base.title || '';
  $('#fKind').value = KINDS.includes(base.kind) ? base.kind : 'other';
  $('#fMonth').value = base.month ?? state.month;
  $('#fDay').value = base.day ?? 1;
  $('#fYear').value = base.repeatYearly ? '' : (base.year ?? '');
  $('#fLunar').checked = Boolean(base.lunar);
  $('#fLeap').checked = Boolean(base.leap);
  $('#fLeap').disabled = !base.lunar;
  $('#fRepeat').checked = Boolean(base.repeatYearly);
  $('#fTime').value = base.time || '';
  dateDialog.showModal();
  syncModalLock();
  updateSummary();

  if (text) {
    const result = parseDialogText(text);
    if (result && result.warning) {
      $('#voiceError').textContent = result.warning;
    }
  }
  if (autoStart) startVoice();
}

function closeDateDialog() {
  stopVoice();
  if (dateDialog && dateDialog.open) dateDialog.close();
}

function parseDialogText(text) {
  const raw = String(text || '').trim();
  if (!raw) {
    $('#voiceError').textContent = uiText('date.voiceEmpty');
    return null;
  }
  const result = parseDateText(raw, {
    today: new Date(),
    calendarYear: state.year,
    calendarMonth: state.month,
    lunar: lunarApi
  });
  if (!result.ok) {
    $('#voiceError').textContent = result.message;
    $('#dateError').textContent = '';
    const summary = $('#parsedSummary');
    summary.classList.add('is-error');
    summary.textContent = result.message;
    return null;
  }
  $('#voiceError').textContent = result.warning || '';
  $('#dateError').textContent = '';
  $('#fTitle').value = result.title;
  $('#fKind').value = result.kind;
  $('#fMonth').value = result.month;
  $('#fDay').value = result.day;
  $('#fYear').value = result.repeatYearly ? '' : (result.year ?? '');
  $('#fRepeat').checked = result.repeatYearly;
  $('#fLunar').checked = result.lunar;
  $('#fLeap').checked = result.leap;
  $('#fLeap').disabled = !result.lunar;
  $('#fTime').value = result.time || '';
  updateSummary();
  return result;
}

function readForm() {
  const month = Number($('#fMonth').value);
  const day = Number($('#fDay').value);
  const lunar = $('#fLunar').checked;
  const leap = lunar && $('#fLeap').checked;
  const repeat = $('#fRepeat').checked;
  const yearValue = $('#fYear').value.trim();
  const year = repeat ? null : (yearValue ? Number(yearValue) : state.year);
  const title = $('#fTitle').value.trim().slice(0, 40);
  const kind = KINDS.includes($('#fKind').value) ? $('#fKind').value : 'other';
  const time = $('#fTime').value || null;

  if (!(month >= 1 && month <= 12)) return { error: uiText('date.errorMonthRange') };
  if (!(day >= 1 && day <= (lunar ? 30 : 31))) return { error: uiText('date.errorDayRange') };
  if (year != null && !(year >= 1900 && year <= 2200)) return { error: uiText('date.errorYearRange') };

  let resolved = null;
  if (lunar) {
    resolved = lunarToSolarInYear(year ?? state.year, month, day, leap);
    if (!resolved && !repeat) return { error: uiText('date.errorLunarMissing') };
  } else {
    const y = year ?? state.year;
    if (day > daysInMonth(y, month)) return { error: uiText('date.errorMonthDays', { y, month, day }) };
    resolved = { y, m: month, d: day };
  }
  return { month, day, year, lunar, leap, repeat, title, kind, time, resolved };
}

function updateSummary() {
  const summary = $('#parsedSummary');
  if (!summary) return;
  const form = readForm();
  summary.classList.toggle('is-error', Boolean(form.error));
  if (form.error) {
    summary.textContent = form.error;
    return;
  }
  const typeText = uiText(`kind.${form.kind}`);
  const title = form.title || (['birthday', 'anniversary', 'festival'].includes(form.kind) ? uiText(`kind.${form.kind}`) : uiText('date.kindDefault'));
  const when = form.lunar
    ? `${uiText('keydates.whenLunar', { month: form.month, day: form.day })}${form.leap ? `（${uiText('date.leap')}）` : ''}`
    : uiText('keydates.when', { month: form.month, day: form.day });
  const weekday = new Intl.DateTimeFormat(state.uiLocale, { weekday: 'short' }).format(new Date(form.resolved ? form.resolved.y : state.year, (form.resolved ? form.resolved.m : form.month) - 1, form.resolved ? form.resolved.d : form.day));
  const resolved = form.resolved
    ? uiText('date.summaryResolved', { y: form.resolved.y, m: form.resolved.m, d: form.resolved.d, weekday })
    : uiText('date.summaryNoDay');
  summary.textContent = uiText('date.summary', {
    repeat: form.repeat ? `${uiText('date.repeatPrefix')} · ` : '',
    when,
    resolved,
    title,
    type: typeText,
    time: form.time ? ` · ${form.time}` : ''
  });
}

function saveDateFromForm() {
  const form = readForm();
  if (form.error) {
    $('#dateError').textContent = form.error;
    updateSummary();
    return;
  }
  updateSummary();
  $('#dateError').textContent = '';

  const kd = normalizeKeydate({
    id: editingId || makeId(),
    month: form.month,
    day: form.day,
    year: form.repeat ? null : (form.year ?? state.year),
    lunar: form.lunar,
    leap: form.leap,
    title: form.title || (['birthday', 'anniversary', 'festival'].includes(form.kind) ? uiText(`kind.${form.kind}`) : uiText('date.kindDefault')),
    kind: form.kind,
    repeatYearly: form.repeat,
    time: form.time
  });
  if (!kd) {
    $('#dateError').textContent = uiText('date.errorMonthRange');
    return;
  }

  const before = captureSnapshot();
  if (editingId) {
    const index = state.keydates.findIndex((item) => item.id === editingId);
    if (index >= 0) state.keydates[index] = kd;
    else state.keydates.push(kd);
  } else {
    state.keydates.push(kd);
  }
  commitUndo(before);
  persist();
  renderKdList();
  renderPreviewSoon();
  closeDateDialog();
  $('#kdText').value = '';
  syncControls();

  const solar = resolveKeydate(kd, state.year);
  if (!solar && kd.year && !kd.repeatYearly) {
    showToast(uiText('date.yearMismatch', { kdYear: kd.year, year: state.year }));
  } else {
    showToast(uiText('date.added', { title: kd.title, when: solar ? ` · ${uiText('keydates.when', { month: solar.m, day: solar.d })}` : '' }));
  }
}

function startVoice() {
  if (!voice) {
    $('#voiceError').textContent = uiText('date.voiceUnsupported');
    return;
  }
  $('#voiceError').textContent = '';
  $('#voiceText').value = '';
  voiceParseOnEnd = true;
  voice.start();
}

function stopVoice() {
  if (voice) {
    voiceParseOnEnd = false;
    voice.abort();
  }
  setVoiceUi(false);
}

function setupVoice() {
  const supported = isSpeechSupported();
  if (!supported) {
    const hint = $('#voiceHint');
    if (hint) hint.textContent = uiText('voice.unsupportedHint');
    [$('#micBtn'), $('#voiceToggle')].forEach((btn) => {
      if (!btn) return;
      btn.disabled = true;
      btn.title = uiText('voice.unsupportedTitle');
    });
    const status = $('#voiceStatus');
    if (status) status.textContent = uiText('voice.unavailable');
    return;
  }
  voice = new VoiceInput({
    lang: 'zh-CN',
    onInterim: (text) => { $('#voiceText').value = text; },
    onFinal: (text) => { $('#voiceText').value = text; },
    onState: (listening) => {
      setVoiceUi(listening);
      const status = $('#voiceStatus');
      if (listening) status.textContent = uiText('voice.listeningHint');
    },
    onError: (code) => {
      $('#voiceError').textContent = speechErrorMessage(code);
      setVoiceUi(false);
    },
    onEnd: ({ transcript, error }) => {
      setVoiceUi(false);
      if (!dateDialog || !dateDialog.open) return;
      if (error === 'aborted') return;
      if (transcript) {
        $('#voiceText').value = transcript;
        const status = $('#voiceStatus');
        if (status) status.textContent = uiText('voice.done');
        if (voiceParseOnEnd) parseDialogText(transcript);
      } else if (!error) {
        const status = $('#voiceStatus');
        if (status) status.textContent = uiText('voice.heardNothing');
      }
    }
  });
}

// ---------- 对话框：导出 ----------

let exportMode = 'print';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function richNode(tag, className, parts) {
  const node = el(tag, className);
  for (const part of parts) {
    if (typeof part === 'string') {
      node.appendChild(document.createTextNode(part));
    } else if (part instanceof Node) {
      node.appendChild(part);
    } else if (part) {
      node.appendChild(el('span', part.className || 'reminder-em', part.text));
    }
  }
  return node;
}

function reminderCard({ index, key, tone = '', label, badge = '', value, valueClass = '', sub = '', body = null, onConfirmChange = null }) {
  const card = el('article', `reminder-card${tone ? ` is-${tone}` : ''}`);
  card.dataset.reminder = key;
  card.style.setProperty('--i', String(index));
  card.tabIndex = 0;
  card.setAttribute('role', 'group');

  const head = el('div', 'reminder-summary');
  const num = el('span', 'reminder-index', String(index + 1).padStart(2, '0'));
  const main = el('span', 'reminder-main');
  const labelRow = el('span', 'reminder-label');
  labelRow.appendChild(document.createTextNode(label));
  if (badge) labelRow.appendChild(el('span', 'reminder-badge', badge));
  const valueEl = el('strong', `reminder-value${valueClass ? ` ${valueClass}` : ''}`, value);
  main.append(labelRow, valueEl);
  if (sub) main.appendChild(el('span', 'reminder-sub', sub));
  head.append(num, main);
  card.appendChild(head);
  const stamp = el('span', 'reminder-stamp', uiText('reminder.confirmed'));
  stamp.setAttribute('aria-hidden', 'true');
  card.appendChild(stamp);

  if (body) {
    const bodyWrap = el('div', 'reminder-body');
    const bodyContent = el('div', 'reminder-body-content');
    body(bodyContent);
    if (bodyContent.childNodes.length) {
      bodyWrap.appendChild(bodyContent);
      card.appendChild(bodyWrap);
    }
  }

  const syncAria = () => {
    const confirmed = card.classList.contains('is-confirmed');
    card.setAttribute('aria-label', uiText('reminder.confirmAria', { label, state: uiText(confirmed ? 'reminder.stateConfirmed' : 'reminder.statePending') }));
  };
  const toggle = () => {
    const next = !card.classList.contains('is-confirmed');
    card.classList.toggle('is-confirmed', next);
    syncAria();
    if (onConfirmChange) onConfirmChange(key, next);
  };
  syncAria();
  card.addEventListener('click', toggle);
  card.addEventListener('keydown', (e) => {
    if (e.target !== card) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });

  return card;
}

function printOptionRow(label, value, caution) {
  const row = el('div', 'reminder-option');
  row.appendChild(el('strong', 'reminder-option-name', label));
  const text = el('span', 'reminder-option-text');
  text.appendChild(el('span', 'reminder-option-value', value));
  if (caution) text.appendChild(el('em', 'reminder-option-caution', caution));
  row.appendChild(text);
  return row;
}

function openExportDialog(mode) {
  exportMode = mode;
  const paper = paperMm();
  const preset = SIZES[state.size];
  const orientationText = uiText(state.orientation === 'landscape' ? 'orientation.landscape' : 'orientation.portrait');
  const eyebrow = $('#exportDialogEyebrow');
  const title = $('#exportDialogTitle');
  const list = $('#exportDialogList');
  const confirm = $('#exportConfirm');
  const hint = $('#exportConfirmHint');
  const [pxW, pxH] = state.orientation === 'landscape' ? [preset.px[1], preset.px[0]] : preset.px;
  const dialog = $('#exportDialog');
  const weekdayFmt = (solar) => {
    try {
      return new Intl.DateTimeFormat(state.uiLocale, { weekday: 'short' }).format(new Date(solar.y, solar.m - 1, solar.d));
    } catch {
      return solar.weekdayText;
    }
  };

  const resolved = state.keydates
    .map((kd) => ({ kd, solar: describeResolved(kd, state.year) }))
    .filter((item) => item.solar && item.solar.y === state.year)
    .sort((a, b) => a.solar.m - b.solar.m || a.solar.d - b.solar.d || (a.kd.title || '').localeCompare(b.kd.title || ''));
  const confirmedKeys = new Set();
  const refreshConfirm = () => {
    const remaining = 4 - confirmedKeys.size;
    hint.textContent = remaining ? uiText('reminder.progress', { n: remaining }) : uiText('reminder.ready');
    hint.classList.toggle('is-ready', remaining === 0);
    confirm.disabled = remaining > 0;
  };
  const addCard = (options) => {
    list.appendChild(reminderCard({
      ...options,
      onConfirmChange(key, on) {
        if (on) confirmedKeys.add(key);
        else confirmedKeys.delete(key);
        refreshConfirm();
      }
    }));
  };

  eyebrow.textContent = uiText(mode === 'print' ? 'reminder.eyebrowPrint' : 'reminder.eyebrowExport');
  title.textContent = uiText('reminder.title');
  list.innerHTML = '';
  confirm.disabled = true;
  refreshConfirm();

  addCard({
    index: 0,
    key: 'year',
    label: uiText('reminder.yearLabel'),
    value: String(state.year),
    valueClass: 'is-year',
    sub: uiText('reminder.yearSub', { year: state.year })
  });

  addCard({
    index: 1,
    key: 'dates',
    label: uiText('reminder.datesLabel'),
    value: uiText('reminder.datesCount', { n: resolved.length }),
    valueClass: 'is-count',
    sub: resolved.length ? uiText('reminder.datesSubClick') : uiText('reminder.datesSubNone'),
    body(content) {
      if (!resolved.length) return;
      const rows = el('div', 'reminder-dates');
      resolved.forEach(({ kd, solar }, order) => {
        const row = el('button', 'reminder-date-row');
        row.type = 'button';
        row.style.setProperty('--j', String(order));
        row.setAttribute('aria-label', uiText('reminder.dateJumpAria', { title: kd.title || uiText('reminder.specialDate'), month: solar.m, day: solar.d }));
        const dot = el('span', `kd-dot ${kd.kind || ''}`);
        const main = el('span', 'reminder-date-main');
        const titleText = kd.title || uiText('reminder.specialDate');
        main.appendChild(el('strong', '', titleText));
        main.appendChild(el('span', 'reminder-date-when', uiText('reminder.dateWhen', { month: solar.m, day: solar.d, weekday: weekdayFmt(solar) })));
        const jump = el('span', 'reminder-jump', uiText('reminder.jump', { month: solar.m }));
        row.append(dot, main, jump);
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          dialog.close();
          selectMonth(solar.m);
          showToast(uiText('reminder.jumped', { month: solar.m, title: titleText }));
        });
        rows.appendChild(row);
      });
      content.appendChild(rows);
    }
  });

  addCard({
    index: 2,
    key: 'paper',
    label: uiText('reminder.paperLabel'),
    value: `${paper.w} × ${paper.h} mm`,
    valueClass: 'is-paper',
    sub: uiText('reminder.paperSub', { size: preset.label, orientation: orientationText })
  });

  if (mode === 'print') {
    addCard({
      index: 3,
      key: 'print',
      tone: 'warning',
      label: uiText('reminder.printLabel'),
      badge: uiText('reminder.badgeImportant'),
      value: uiText('reminder.printValue'),
      valueClass: 'is-warning',
      body(content) {
        content.appendChild(richNode('p', 'reminder-alert', [
          uiText('reminder.alertPaperPrefix'),
          { text: uiText('reminder.alertPhotoPaper'), className: 'reminder-em is-hot' },
          uiText('reminder.alertColorPrefix'),
          { text: uiText('reminder.alertColor'), className: 'reminder-em is-hot' },
          uiText('reminder.alertInkPrefix'),
          { text: uiText('reminder.alertInk'), className: 'reminder-ink' }
        ]));
        const groups = [
          {
            title: uiText('reminder.groupSystem'),
            items: [
              [uiText('reminder.rowPaperSize'), uiText('reminder.rowPaperSizeVal', { size: preset.label, w: paper.w, h: paper.h, orientation: orientationText }), uiText('reminder.rowPaperSizeTip')],
              [uiText('reminder.rowPages'), uiText('reminder.rowPagesVal'), uiText('reminder.rowPagesTip')],
              [uiText('reminder.rowScale'), uiText('reminder.rowScaleVal'), uiText('reminder.rowScaleTip')],
              [uiText('reminder.rowMargins'), uiText('reminder.rowMarginsVal'), uiText('reminder.rowMarginsTip')],
              [uiText('reminder.rowBackground'), uiText('reminder.rowBackgroundVal'), uiText('reminder.rowBackgroundTip')]
            ]
          },
          {
            title: uiText('reminder.groupPrinter'),
            items: [
              [uiText('reminder.rowPaperType'), uiText('reminder.rowPaperTypeVal'), uiText('reminder.rowPaperTypeTip')],
              [uiText('reminder.rowColor'), uiText('reminder.rowColorVal'), uiText('reminder.rowColorTip')],
              [uiText('reminder.rowQuality'), uiText('reminder.rowQualityVal'), uiText('reminder.rowQualityTip')],
              [uiText('reminder.rowBorderless'), uiText('reminder.rowBorderlessVal'), uiText('reminder.rowBorderlessTip')]
            ]
          }
        ];
        for (const group of groups) {
          content.appendChild(el('div', 'reminder-group', group.title));
          const rows = el('div', 'reminder-option-list');
          for (const [label, value, caution] of group.items) {
            rows.appendChild(printOptionRow(label, value, caution));
          }
          content.appendChild(rows);
        }
      }
    });
    confirm.textContent = uiText('reminder.print');
  } else {
    addCard({
      index: 3,
      key: 'output',
      label: uiText('reminder.outputLabel'),
      value: `${pxW} × ${pxH} px`,
      valueClass: 'is-paper',
      sub: uiText('reminder.outputSub', { month: monthDisplay(state.region, state.month), size: preset.label })
    });
    confirm.textContent = uiText('reminder.png');
  }

  dialog.showModal();
  dialog.focus();
  dialog.scrollTop = 0;
  syncModalLock();
}

function syncModalLock() {
  document.documentElement.classList.toggle('modal-open', !!$('dialog[open]'));
}

async function doPrint() {
  const paper = paperMm();
  showToast(uiText('toast.exporting'), { duration: 60000, persist: true });
  try {
    await preparePrint($('#print-root'), paper, (month, width) => renderOptions(month, width), (done, total) => {
      updateToast(uiText('toast.exportingProgress', { done, total }));
    });
    showToast(uiText('toast.printReady'), { duration: 5000 });
    window.print();
  } catch (err) {
    console.error(err);
    showToast(uiText('toast.printFailed'));
    clearPrintPages($('#print-root'));
  }
}

async function doPng() {
  const preset = SIZES[state.size];
  const paper = paperMm();
  const [w, h] = state.orientation === 'landscape' ? [preset.px[1], preset.px[0]] : preset.px;
  const canvas = document.createElement('canvas');
  renderMonth(canvas, { ...renderOptions(state.month, w), width: w, height: h });
  try {
    const label = `${preset.label}${state.orientation === 'landscape' ? '-横' : ''}`;
    await downloadCanvasPNG(canvas, pngFilename(state.year, state.month, label));
    showToast(uiText('toast.pngDone', { w, h }), { duration: 4000 });
  } catch (err) {
    console.error(err);
    showToast(uiText('toast.pngFailed'));
  }
}

// ---------- 事件绑定 ----------

function bindTabs() {
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const name = tab.dataset.tab;
      currentTab = name;
      $$('.tab').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      $$('.panel-section').forEach((section) => {
        const active = section.dataset.panel === name;
        section.classList.toggle('is-active', active);
        section.hidden = !active;
      });
      renderPreviewSoon();
    });
  });
}

function bindOptions() {
  $$('.size-option, .size-card').forEach((el) => {
    el.addEventListener('click', () => {
      recordChange(() => {
        state.size = el.dataset.size;
        persist();
        syncControls();
        fitStage();
        renderPreviewSoon();
      });
    });
  });
  $$('[data-orientation]').forEach((el) => {
    el.addEventListener('click', () => {
      recordChange(() => {
        state.orientation = el.dataset.orientation;
        persist();
        syncControls();
        fitStage();
        renderPreviewSoon();
      });
    });
  });
  $$('[data-template]').forEach((el) => {
    el.addEventListener('click', () => {
      recordChange(() => {
        setTemplateForMonth(state.month, el.dataset.template);
        photoSelected = false;
        dateSelected = false;
        showTextSelection = false;
        persist();
        buildVariantList();
        syncControls();
        renderPreviewSoon();
        renderPhotoUISoon();
      });
    });
  });
  const variantList = $('#variantList');
  if (variantList) {
    variantList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-variant]');
      if (!btn) return;
      recordChange(() => {
        const current = templateFor(state.month);
        const tpl = current.template;
        const nextVariant = normalizeVariant(tpl, btn.dataset.variant);
        state.templates[state.month] = { template: tpl, variant: nextVariant };
        if (nextVariant === 'half' && current.variant !== 'half') clearPhotoWidthOverride(state.month);
        photoSelected = false;
        dateSelected = false;
        showTextSelection = false;
        persist();
        syncControls();
        renderPreviewSoon();
        renderPhotoUISoon();
      });
    });
  }
  const applyAll = $('#applyAllTemplates');
  if (applyAll) {
    applyAll.addEventListener('click', () => {
      recordChange(() => {
        const active = templateFor(state.month);
        for (let m = 1; m <= 12; m++) {
          state.templates[m] = { template: active.template, variant: active.variant };
          if (active.template === 'illustration' && active.variant === 'half') clearPhotoWidthOverride(m);
        }
        persist();
        syncControls();
        renderPhotoUISoon();
        scheduleThumbsRender();
        showToast(uiText('toast.layoutApplied', { template: uiText(`tpl.${active.template}`) }));
      });
    });
  }
  const regionSel = $('#regionSelect');
  if (regionSel) {
    regionSel.addEventListener('change', () => {
      recordChange(() => {
        const region = normalizeRegion(regionSel.value);
        const defs = regionDefaults(region);
        state.region = region;
        state.uiLocale = region;
        state.weekStart = defs.weekStart;
        state.showLunar = defs.showLunar;
        state.showSolarTerm = defs.showSolarTerm;
        state.showHolidays = defs.showHolidays;
        state.showRokuyo = defs.showRokuyo;
        state.colorWeekend = defs.colorWeekend;
        applyI18n(document, state.uiLocale);
        persist();
        buildLocaleSelects();
        buildVariantList();
        syncControls();
        renderKdList();
        renderPhotoUI();
        renderPreviewSoon();
        showToast(uiText('toast.regionChanged', { region: getRegion(region).native }));
      });
    });
  }
  const uiLocaleSel = $('#uiLocaleSelect');
  if (uiLocaleSel) {
    uiLocaleSel.addEventListener('change', () => {
      recordChange(() => {
        state.uiLocale = normalizeUiLocale(uiLocaleSel.value);
        applyI18n(document, state.uiLocale);
        persist();
        buildVariantList();
        syncControls();
        renderKdList();
        renderPhotoUI();
        renderPreviewSoon();
      });
    });
  }
  $$('[data-theme]').forEach((el) => {
    el.addEventListener('click', () => {
      recordChange(() => {
        state.theme = el.dataset.theme;
        persist();
        syncControls();
        renderPreviewSoon();
      });
    });
  });
  $$('[data-text-type]').forEach((el) => {
    el.addEventListener('click', () => {
      selectTextType(el.dataset.textType);
    });
  });
  $$('[data-font]').forEach((el) => {
    el.addEventListener('click', () => {
      recordChange(() => {
        currentTextStyle().font = el.dataset.font;
        persist();
        syncTextControls();
        renderPreviewSoon();
            loadTextFonts();
      });
    });
  });
  $$('[data-weight]').forEach((el) => {
    el.addEventListener('click', () => {
      recordChange(() => {
        currentTextStyle().weight = Number(el.dataset.weight);
        persist();
        syncTextControls();
        renderPreviewSoon();
          });
    });
  });
  $$('[data-weekstart]').forEach((el) => {
    el.addEventListener('click', () => {
      recordChange(() => {
        state.weekStart = Number(el.dataset.weekstart);
        persist();
        syncControls();
        renderPreviewSoon();
      });
    });
  });
  $$('[data-opt]').forEach((input) => {
    input.addEventListener('change', () => {
      recordChange(() => {
        state[input.dataset.opt] = input.checked;
        persist();
        syncControls();
        renderPreviewSoon();
      });
    });
  });
}

function bindCalendarControls() {
  $('#yearPrev').addEventListener('click', () => changeYear(-1));
  $('#yearNext').addEventListener('click', () => changeYear(1));
  const yearInput = $('#yearInput');
  if (yearInput) {
    yearInput.addEventListener('change', () => {
      const raw = Number(yearInput.value);
      const next = Number.isFinite(raw) ? Math.min(2200, Math.max(1900, Math.round(raw))) : state.year;
      yearInput.value = String(next);
      if (next === state.year) return;
      recordChange(() => {
        state.year = next;
        persist();
        syncControls();
        renderKdList();
        renderPreview();
        renderPhotoUISoon();
      });
    });
  }
  $('#titleText').addEventListener('input', (e) => {
    const before = captureSnapshot();
    state.titleText = e.target.value.slice(0, 40);
    persist();
    renderPreviewSoon();
    commitUndo(before, { key: 'titleText', coalesceMs: 800 });
  });
  $('#footerText').addEventListener('input', (e) => {
    const before = captureSnapshot();
    state.footerText = e.target.value.slice(0, 40);
    persist();
    renderPreviewSoon();
    commitUndo(before, { key: 'footerText', coalesceMs: 800 });
  });
}

function changeYear(delta) {
  state.year = Math.min(2200, Math.max(1900, state.year + delta));
  persist();
  syncControls();
  renderKdList();
  renderPreview();
  renderPhotoUISoon();
}

function openPhotoPicker(month) {
  const input = $('#fileInput');
  if (!input) return;
  input.dataset.mode = 'single';
  input.dataset.month = String(month || state.month);
  input.value = '';
  input.click();
}

function bindStagePhotoActions() {
  const replace = $('#stageReplacePhoto');
  if (replace) replace.addEventListener('click', () => openPhotoPicker(state.month));
  const del = $('#stageDeletePhoto');
  if (del) del.addEventListener('click', () => { deletePhoto(state.month); });
}

function bindDrawers() {
  const panel = $('#editorPanel');
  const rail = $('#editorRail');
  const backdrop = $('#drawerBackdrop');
  const openPanelBtn = $('#openPanel');
  const openRailBtn = $('#openRail');
  if (!panel || !rail || !backdrop) return;

  const closeDrawers = () => {
    panel.classList.remove('is-open');
    rail.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    document.body.classList.remove('drawer-open');
    if (openPanelBtn) openPanelBtn.setAttribute('aria-expanded', 'false');
    if (openRailBtn) openRailBtn.setAttribute('aria-expanded', 'false');
  };
  const openDrawer = (which) => {
    const showPanel = which === 'panel';
    panel.classList.toggle('is-open', showPanel);
    rail.classList.toggle('is-open', !showPanel);
    backdrop.classList.add('is-open');
    document.body.classList.add('drawer-open');
    if (openPanelBtn) openPanelBtn.setAttribute('aria-expanded', String(showPanel));
    if (openRailBtn) openRailBtn.setAttribute('aria-expanded', String(!showPanel));
  };
  if (openPanelBtn) {
    openPanelBtn.addEventListener('click', () => {
      if (panel.classList.contains('is-open')) closeDrawers();
      else openDrawer('panel');
    });
  }
  if (openRailBtn) {
    openRailBtn.addEventListener('click', () => {
      if (rail.classList.contains('is-open')) closeDrawers();
      else openDrawer('rail');
    });
  }
  const closePanelBtn = $('#closePanel');
  if (closePanelBtn) closePanelBtn.addEventListener('click', closeDrawers);
  const closeRailBtn = $('#closeRail');
  if (closeRailBtn) closeRailBtn.addEventListener('click', closeDrawers);
  backdrop.addEventListener('click', closeDrawers);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('drawer-open')) closeDrawers();
  });
  const thumbs = $('#thumbs');
  if (thumbs) {
    thumbs.addEventListener('click', (e) => {
      if (rail.classList.contains('is-open') && e.target.closest('.thumb')) closeDrawers();
    });
  }
  window.addEventListener('resize', () => {
    if (window.innerWidth > 940 && document.body.classList.contains('drawer-open')) closeDrawers();
  });
}

function bindStageUpload() {
  const upload = $('#stageUpload');
  if (!upload) return;
  upload.addEventListener('click', () => {
    const input = $('#fileInput');
    if (!input) return;
    input.dataset.mode = 'single';
    input.dataset.month = String(state.month);
    input.value = '';
  });
}

function bindPhotos() {
  $('#addPhotos').addEventListener('click', () => {
    const input = $('#fileInput');
    input.dataset.mode = 'auto';
    input.value = '';
    input.click();
  });
  $('#clearPhotos').addEventListener('click', clearAllPhotos);

  $('#fileInput').addEventListener('change', (e) => {
    const files = [...e.target.files];
    const input = e.target;
    if (!files.length) return;
    input.value = '';
    const mode = input.dataset.mode;
    const start = mode === 'single'
      ? Number(input.dataset.month) || state.month
      : (files.length > 1 ? 1 : state.month);
    handleFiles(files, start).catch((err) => {
      console.error(err);
      showToast(uiText('toast.photoDropFailed'));
    });
  });

  const grid = $('#photoGrid');
  grid.addEventListener('click', (e) => {
    const del = e.target.closest('.slot-del');
    if (del) {
      e.stopPropagation();
      const slot = del.closest('.photo-slot');
      deletePhoto(Number(slot.dataset.month));
      return;
    }
    const slot = e.target.closest('.photo-slot');
    if (!slot) return;
    const month = Number(slot.dataset.month);
    if (!photos[month]) {
      const input = $('#fileInput');
      input.dataset.mode = 'single';
      input.dataset.month = String(month);
      input.value = '';
      input.click();
      selectMonth(month);
      return;
    }
    selectMonth(month);
  });
  grid.addEventListener('dblclick', (e) => {
    const slot = e.target.closest('.photo-slot');
    if (!slot || !photos[Number(slot.dataset.month)]) return;
    const input = $('#fileInput');
    input.dataset.mode = 'single';
    input.dataset.month = slot.dataset.month;
    input.value = '';
    input.click();
  });
  grid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const slot = e.target.closest('.photo-slot');
    if (!slot) return;
    e.preventDefault();
    slot.click();
  });

  grid.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const slot = e.target.closest('.photo-slot');
    $$('.photo-slot').forEach((el) => el.classList.toggle('is-drop', el === slot));
  });
  grid.addEventListener('dragleave', () => {
    $$('.photo-slot').forEach((el) => el.classList.remove('is-drop'));
  });
  grid.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    $$('.photo-slot').forEach((el) => el.classList.remove('is-drop'));
    const slot = e.target.closest('.photo-slot');
    const month = slot ? Number(slot.dataset.month) : state.month;
    state.month = month;
    syncControls();
    handleFiles(e.dataTransfer.files, month).catch((err) => {
      console.error(err);
      showToast(uiText('toast.photoDropFailed'));
    });
  });

  // 拖拽调整照片月份：照片网格和底部月份条都可作为起点 / 落点
  let dragPhotoMonth = 0;
  const clearDragClasses = () => {
    $$('.photo-slot, .thumb').forEach((el) => el.classList.remove('is-drop', 'is-dragging'));
  };
  const dropMonthOf = (target) => {
    const el = target && target.closest('.photo-slot[data-month], .thumb[data-month]');
    if (!el || el.classList.contains('slot-del')) return 0;
    return Number(el.dataset.month) || 0;
  };
  const highlightDrop = (target, from) => {
    const el = target && target.closest('.photo-slot[data-month], .thumb[data-month]');
    const to = el ? Number(el.dataset.month) : 0;
    $$('.photo-slot, .thumb').forEach((item) => {
      item.classList.toggle('is-drop', item === el && Boolean(to) && to !== from);
    });
  };
  const onPhotoDragStart = (e) => {
    if (hasFiles(e)) return;
    const source = e.target.closest('.photo-slot[data-month], .thumb[data-month]');
    if (!source || e.target.closest('.slot-del')) {
      e.preventDefault();
      return;
    }
    const month = Number(source.dataset.month);
    if (!photos[month]) {
      e.preventDefault();
      return;
    }
    dragPhotoMonth = month;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-calendar-photo-month', String(month));
      e.dataTransfer.setData('text/plain', String(month));
    }
    source.classList.add('is-dragging');
  };
  const onPhotoDragOver = (e) => {
    if (hasFiles(e)) return;
    if (!dragPhotoMonth) return;
    const to = dropMonthOf(e.target);
    if (!to) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    highlightDrop(e.target, dragPhotoMonth);
  };
  const onPhotoDragLeave = (e) => {
    if (hasFiles(e) || !dragPhotoMonth) return;
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget)) return;
    $$('.photo-slot, .thumb').forEach((el) => el.classList.remove('is-drop'));
  };
  const onPhotoDrop = (e) => {
    if (hasFiles(e) || !dragPhotoMonth) return;
    e.preventDefault();
    let from = dragPhotoMonth;
    try {
      const raw = e.dataTransfer && e.dataTransfer.getData('application/x-calendar-photo-month');
      if (raw) from = Number(raw) || from;
    } catch { /* ignore */ }
    const to = dropMonthOf(e.target);
    dragPhotoMonth = 0;
    clearDragClasses();
    if (from && to && from !== to) movePhotoToMonth(from, to);
  };
  const onPhotoDragEnd = () => {
    dragPhotoMonth = 0;
    clearDragClasses();
  };
  for (const container of [grid, $('#thumbs')]) {
    if (!container) continue;
    container.addEventListener('dragstart', onPhotoDragStart);
    container.addEventListener('dragover', onPhotoDragOver);
    container.addEventListener('dragleave', onPhotoDragLeave);
    container.addEventListener('drop', onPhotoDrop);
    container.addEventListener('dragend', onPhotoDragEnd);
  }

  $('#thumbs').addEventListener('click', (e) => {
    const thumb = e.target.closest('.thumb');
    if (thumb) selectMonth(Number(thumb.dataset.month));
  });
}

function hasFiles(event) {
  const types = event.dataTransfer && event.dataTransfer.types;
  return types ? [...types].includes('Files') : false;
}

function bindStageDrop() {
  const stage = $('#stage');
  let dragDepth = 0;
  stage.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
    stage.classList.add('is-dragover');
  });
  stage.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  stage.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || !stage.contains(e.relatedTarget)) {
      dragDepth = 0;
      stage.classList.remove('is-dragover');
    }
  });
  stage.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    stage.classList.remove('is-dragover');
    handleFiles(e.dataTransfer.files, state.month).catch((err) => {
      console.error(err);
      showToast(uiText('toast.photoDropFailed'));
    });
  });

  // 防止把照片拖到页面别处时浏览器直接打开图片
  document.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    if (hasFiles(e) && !e.target.closest('#stage, #photoGrid')) e.preventDefault();
  });
}

function bindPaste() {
  document.addEventListener('paste', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    const files = [...(e.clipboardData ? e.clipboardData.files : [])];
    const usable = files.filter((f) => isImageFile(f) || isVideoFile(f));
    if (!usable.length) return;
    e.preventDefault();
    handleFiles(usable, state.month).catch((err) => {
      console.error(err);
      showToast(uiText('toast.pasteFailed'));
    });
  });
}

function bindKeydates() {
  $('#kdAdd').addEventListener('click', () => {
    const text = $('#kdText').value.trim();
    if (!text) {
      showToast(uiText('toast.voiceExample'));
      return;
    }
    openDateDialog({ text });
  });
  $('#kdText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('#kdAdd').click();
    }
  });
  $('#micBtn').addEventListener('click', () => {
    if (!isSpeechSupported()) {
      showToast(uiText('toast.voiceUnsupported'));
      return;
    }
    openDateDialog({ autoStart: true });
  });
  $('#kdManual').addEventListener('click', () => openDateDialog({}));

  $('#kdList').addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const kd = state.keydates.find((item) => item.id === editBtn.dataset.edit);
      if (kd) openDateDialog({ prefill: kd });
      return;
    }
    const delBtn = e.target.closest('[data-del]');
    if (delBtn) deleteKeydate(delBtn.dataset.del);
  });

  $('#dateDialogClose').addEventListener('click', closeDateDialog);
  $('#dateCancel').addEventListener('click', closeDateDialog);
  $('#dateSave').addEventListener('click', saveDateFromForm);
  $('#voiceToggle').addEventListener('click', () => {
    if (!voice) return;
    if (voice.listening) {
      voiceParseOnEnd = true;
      voice.stop();
    } else {
      startVoice();
    }
  });
  $('#voiceParse').addEventListener('click', () => {
    parseDialogText($('#voiceText').value);
  });
  $('#voiceText').addEventListener('input', () => {
    $('#voiceError').textContent = '';
  });
  $$('#fTitle, #fKind, #fMonth, #fDay, #fYear, #fTime').forEach((el) => {
    el.addEventListener('input', updateSummary);
    el.addEventListener('change', updateSummary);
  });
  $('#fLunar').addEventListener('change', () => {
    $('#fLeap').disabled = !$('#fLunar').checked;
    if (!$('#fLunar').checked) $('#fLeap').checked = false;
    updateSummary();
  });
  $('#fLeap').addEventListener('change', updateSummary);
  $('#fRepeat').addEventListener('change', () => {
    if ($('#fRepeat').checked) $('#fYear').value = '';
    updateSummary();
  });

  dateDialog.addEventListener('click', (e) => {
    if (e.target === dateDialog) closeDateDialog();
  });
  dateDialog.addEventListener('close', () => {
    stopVoice();
    setVoiceUi(false);
  });
}

function bindDialogs() {
  $('#btnPrint').addEventListener('click', () => openExportDialog('print'));
  $('#btnPng').addEventListener('click', () => openExportDialog('png'));
  $('#exportPng').addEventListener('click', () => openExportDialog('png'));
  $('#exportPdf').addEventListener('click', () => openExportDialog('print'));
  $('#exportCancel').addEventListener('click', () => $('#exportDialog').close());
  $('#exportDialog').addEventListener('click', (e) => {
    if (e.target === $('#exportDialog')) $('#exportDialog').close();
  });
  $$('dialog').forEach((dialog) => {
    dialog.addEventListener('close', syncModalLock);
    dialog.addEventListener('toggle', syncModalLock);
  });
  $('#exportConfirm').addEventListener('click', () => {
    if ($('#exportConfirm').disabled) return;
    $('#exportDialog').close();
    if (exportMode === 'print') doPrint();
    else doPng();
  });

  $('#toastAction').addEventListener('click', () => {
    const fn = toastAction;
    $('#toast').classList.remove('is-visible');
    toastAction = null;
    if (fn) fn();
  });

  window.addEventListener('afterprint', () => {
    clearPrintPages($('#print-root'));
  });
}

// ---------- 启动 ----------

async function loadSamples() {
  const jobs = [];
  for (let m = 1; m <= 12; m++) {
    jobs.push(
      loadImage(`assets/samples/${pad2(m)}.jpg`)
        .then((img) => { samples[m - 1] = img; })
        .catch(() => { samples[m - 1] = null; })
    );
  }
  await Promise.all(jobs);
  samplesReady = true;
}

async function loadUserPhotos() {
  let entries = [];
  try {
    entries = await readPhotos();
  } catch (err) {
    console.warn(err);
    showToast(uiText('toast.storageUnavailable'));
    return;
  }
  for (const { month, value } of entries) {
    if (!(month >= 1 && month <= 12) || !value || !value.blob) continue;
    const url = URL.createObjectURL(value.blob);
    try {
      const image = await loadImage(url);
      if (photos[month] && photos[month].url) URL.revokeObjectURL(photos[month].url);
      photos[month] = { image, url, name: value.name || '照片', blob: value.blob };
      state.photoMeta[month] = { name: value.name || '照片', w: value.w || image.naturalWidth, h: value.h || image.naturalHeight };
    } catch (err) {
      URL.revokeObjectURL(url);
      console.warn(err);
    }
  }
  // 配置里有、照片库里没有的月份清掉，避免空缩略图
  for (const key of Object.keys(state.photoMeta)) {
    const month = Number(key);
    if (!photos[month]) delete state.photoMeta[key];
  }
}

async function maybeFonts() {
  if (!document.fonts) { fontsReady = true; return; }
  try {
    await Promise.all([
      document.fonts.load('32px "Instrument Serif"'),
      document.fonts.ready
    ]);
  } catch { /* ignore */ }
  fontsReady = true;
}

function showFatal(message) {
  const banner = document.createElement('div');
  banner.style.cssText = 'margin:16px;padding:14px 18px;border:1px solid #9b2c1c;border-radius:10px;background:#f6e3df;color:#8e2f1e;font-size:14px;';
  banner.textContent = message;
  document.body.prepend(banner);
}

async function init() {
  if (!isLunarReady()) {
    showFatal('农历库没有加载成功（assets/vendor/lunar.js）。刷新页面再试；农历与节气功能依赖它。');
  }

  applyI18n(document, state.uiLocale);
  buildPhotoUI();
  buildLocaleSelects();
  buildVariantList();
  bindTabs();
  bindOptions();
  bindCalendarControls();
  bindPhotos();
  bindStageUpload();
  bindDrawers();
  bindStagePhotoActions();
  bindStageDrop();
  bindPaste();
  bindKeydates();
  bindDialogs();
  bindVideoDialog();
  bindCrop();
  bindUndoShortcuts();
  setupVoice();

  syncControls();
  fitStage();
  renderPreview();
  renderPhotoUI();
  renderKdList();

  window.addEventListener('resize', () => {
    fitStage();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fitStage(); });
  window.addEventListener('beforeunload', () => saveSettings(settingsPayload()));

  loadTextFonts();
  loadCredits();

  try {
    await loadSamples();
    await loadUserPhotos();
  } catch (err) {
    console.warn(err);
  }

  renderPreview();
  renderPhotoUI();
  syncControls();

  await maybeFonts();
  renderPreview();

  // 调试 / 自动化验收用：不参与业务逻辑
  globalThis.__calendar = {
    get state() { return state; },
    get photos() { return photos; },
    addFiles: handleFiles,
    renderAll: () => { syncControls(); renderPreview(); renderPhotoUI(); renderKdList(); },
    makeOptions: renderOptions,
    paperMm,
    preparePrintPages: () => preparePrint($('#print-root'), paperMm(), (month, width) => renderOptions(month, width)),
    samplesReady: () => samplesReady,
    fontsReady: () => fontsReady,
    undo: () => undo(),
    redo: () => redo(),
    undoDepth: () => undoStack.length
  };
}

init().catch((err) => {
  console.error(err);
  showFatal('页面初始化失败：' + (err && err.message ? err.message : err));
});
