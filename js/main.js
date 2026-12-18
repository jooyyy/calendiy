// 启动、事件绑定、总装。业务逻辑分在 calendar / dates / render / store / voice / export。
// 原则：照片像素只在浏览器里流动；localStorage 存配置，IndexedDB 存照片 Blob。

import { MONTH_ZH, SIZES } from './config.js';
import {
  configureLunar, isLunarReady, daysInMonth, resolveKeydate, describeResolved,
  lunarToSolarInYear
} from './calendar.js';
import { parseDateText, describeKeydate } from './dates.js';
import {
  renderMonth, renderPhotoThumb, getPaperMm, getPhotoAreaMm,
  defaultCrop, clampCrop, panCrop, zoomCrop, THEMES
} from './render.js';
import {
  loadSettings, saveSettings, readPhotos, putPhoto, removePhoto, clearPhotos
} from './store.js';
import { VoiceInput, isSpeechSupported, speechErrorMessage } from './voice.js';
import { preparePrint, clearPrintPages, downloadCanvasPNG, pngFilename } from './export.js';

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
    layout: 'stack',
    theme: 'paper',
    font: 'serif',
    weekStart: 1,
    showLunar: true,
    showSolarTerm: true,
    showHolidays: true,
    colorWeekend: true,
    showMonthEnglish: true,
    showTopTitle: true,
    showFooter: true,
    titleText: '',
    footerText: '',
    keydates: [],
    photoMeta: {},
    crops: {}
  };
}

const KINDS = ['birthday', 'anniversary', 'festival', 'other'];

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

function loadAppState() {
  const d = defaultSettings();
  const saved = loadSettings() || {};
  const pickEnum = (key, values) => (values.includes(saved[key]) ? saved[key] : d[key]);
  const year = Number(saved.year);
  const month = Number(saved.month);
  const state = {
    year: year >= 1900 && year <= 2200 ? year : d.year,
    month: month >= 1 && month <= 12 ? month : d.month,
    size: pickEnum('size', Object.keys(SIZES)),
    orientation: pickEnum('orientation', ['portrait', 'landscape']),
    layout: pickEnum('layout', ['stack', 'bleed', 'split']),
    theme: pickEnum('theme', Object.keys(THEMES)),
    font: pickEnum('font', ['serif', 'sans']),
    weekStart: saved.weekStart === 0 ? 0 : 1,
    showLunar: saved.showLunar !== false,
    showSolarTerm: saved.showSolarTerm !== false,
    showHolidays: saved.showHolidays !== false,
    colorWeekend: saved.colorWeekend !== false,
    showMonthEnglish: saved.showMonthEnglish !== false,
    showTopTitle: saved.showTopTitle !== false,
    showFooter: saved.showFooter !== false,
    titleText: typeof saved.titleText === 'string' ? saved.titleText.slice(0, 40) : '',
    footerText: typeof saved.footerText === 'string' ? saved.footerText.slice(0, 40) : '',
    keydates: Array.isArray(saved.keydates) ? saved.keydates.map(normalizeKeydate).filter(Boolean) : [],
    photoMeta: saved.photos && typeof saved.photos === 'object' ? saved.photos : {},
    crops: saved.crops && typeof saved.crops === 'object' ? saved.crops : {}
  };
  return state;
}

let state = loadAppState();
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
    version: 1,
    year: state.year,
    month: state.month,
    size: state.size,
    orientation: state.orientation,
    layout: state.layout,
    theme: state.theme,
    font: state.font,
    weekStart: state.weekStart,
    showLunar: state.showLunar,
    showSolarTerm: state.showSolarTerm,
    showHolidays: state.showHolidays,
    colorWeekend: state.colorWeekend,
    showMonthEnglish: state.showMonthEnglish,
    showTopTitle: state.showTopTitle,
    showFooter: state.showFooter,
    titleText: state.titleText,
    footerText: state.footerText,
    keydates: state.keydates,
    photos: state.photoMeta,
    crops: state.crops
  };
}

let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveSettings(settingsPayload()), 120);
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
  return { image: samples[month - 1], isSample: true, name: 'Unsplash 样张' };
}

function cropFor(month) {
  const photo = photoFor(month);
  if (!photo.image) return defaultCrop();
  const area = getPhotoAreaMm(state.layout, paperMm());
  return clampCrop(state.crops[month] || defaultCrop(), photo.image.naturalWidth, photo.image.naturalHeight, area.w, area.h);
}

function currentCrop() {
  const photo = photoFor(state.month);
  return cropFor(state.month) || { ...defaultCrop(), image: photo.image };
}

function renderOptions(month, width) {
  const now = new Date();
  return {
    width,
    paperMm: paperMm(),
    layout: state.layout,
    theme: state.theme,
    font: state.font,
    year: state.year,
    month,
    weekStart: state.weekStart,
    keydates: state.keydates,
    showLunar: state.showLunar,
    showSolarTerm: state.showSolarTerm,
    showHolidays: state.showHolidays,
    colorWeekend: state.colorWeekend,
    showMonthEnglish: state.showMonthEnglish,
    showTopTitle: state.showTopTitle,
    showFooter: state.showFooter,
    titleText: state.titleText,
    footerText: state.footerText,
    photo: photoFor(month),
    crop: cropFor(month),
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
  renderMonth(canvas, renderOptions(state.month, 1300));
  canvas.setAttribute('aria-label', `日历预览：${state.year} 年 ${MONTH_ZH[state.month - 1]}`);
  syncStageBar();
  updateQuality();
  updateZoomUI();
}

function renderHero() {
  const canvas = $('#heroCanvas');
  if (!canvas) return;
  const now = new Date();
  renderMonth(canvas, {
    width: 760,
    paperMm: { w: 102, h: 152 },
    layout: 'stack',
    theme: 'paper',
    font: 'serif',
    year: state.year,
    month: 5,
    weekStart: 1,
    keydates: [],
    showLunar: true,
    showSolarTerm: true,
    showHolidays: true,
    colorWeekend: true,
    showMonthEnglish: true,
    showTopTitle: true,
    showFooter: true,
    titleText: '',
    footerText: '',
    photo: { image: samples[4], isSample: true },
    crop: state.crops[5] || defaultCrop(),
    markToday: state.year === now.getFullYear() && 5 === now.getMonth() + 1
  });
}

function syncStageBar() {
  $('#stageMonth').textContent = MONTH_ZH[state.month - 1];
  $('#stageYear').textContent = String(state.year);
  $('#pageIndicator').textContent = `${pad2(state.month)} / 12`;
  $('#stageSize').textContent = `${SIZES[state.size].label} ${state.orientation === 'landscape' ? '横版' : '竖版'}`;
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
    btn.setAttribute('aria-label', `查看 ${m} 月`);
    btn.innerHTML = `<canvas width="160" height="120" aria-hidden="true"></canvas><span>${m}</span><i class="thumb-dot" hidden></i>`;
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
    $('.slot-tag', slot).textContent = isOwn ? '我的照片' : '样张';
    $('.slot-plus', slot).hidden = isOwn;
    const del = $('.slot-del', slot);
    del.hidden = !isOwn;
    slot.setAttribute('aria-label', `${m} 月，${isOwn ? photos[m].name : '样张'}${m === state.month ? '，当前选中' : ''}`);

    const thumb = $(`.thumb[data-month="${m}"]`);
    if (thumb) {
      renderPhotoThumb($('canvas', thumb), { photo, crop: cropFor(m), width: 160, height: 120 });
      thumb.classList.toggle('is-active', m === state.month);
      const hasKd = state.keydates.some((kd) => {
        const solar = resolveKeydate(kd, state.year);
        return solar && solar.m === m;
      });
      $('.thumb-dot', thumb).hidden = !hasKd;
    }
  }
  $('#photoCount').textContent = `${Object.keys(photos).length} / 12`;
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
  const area = getPhotoAreaMm(state.layout, paperMm());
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

function syncControls() {
  $$('.size-option, .size-card').forEach((el) => el.classList.toggle('is-active', el.dataset.size === state.size));
  $$('[data-orientation]').forEach((el) => el.classList.toggle('is-active', el.dataset.orientation === state.orientation));
  $$('[data-layout]').forEach((el) => el.classList.toggle('is-active', el.dataset.layout === state.layout));
  $$('[data-theme]').forEach((el) => el.classList.toggle('is-active', el.dataset.theme === state.theme));
  $$('[data-font]').forEach((el) => el.classList.toggle('is-active', el.dataset.font === state.font));
  $$('[data-weekstart]').forEach((el) => el.classList.toggle('is-active', Number(el.dataset.weekstart) === state.weekStart));

  $('#yearLabel').textContent = String(state.year);
  if (document.activeElement !== $('#titleText')) $('#titleText').value = state.titleText;
  if (document.activeElement !== $('#footerText')) $('#footerText').value = state.footerText;
  $$('[data-opt]').forEach((input) => {
    input.checked = Boolean(state[input.dataset.opt]);
  });
  $('#kdCount').textContent = `${state.keydates.length} 个`;
  $('#zoomRange').disabled = !photoFor(state.month).image;
  syncStageBar();
  updateZoomUI();
}

function selectMonth(month, { persistChange = true } = {}) {
  state.month = Math.min(12, Math.max(1, month));
  if (persistChange) persist();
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
    empty.textContent = '还没有关键日期。口述一句，或者手动填写。';
    list.appendChild(empty);
    $('#kdCount').textContent = '0 个';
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
    let metaText = describeKeydate(kd);
    if (solar) {
      metaText += ` → ${solar.y} 年 ${solar.m} 月 ${solar.d} 日 ${solar.weekdayText}`;
    } else if (kd.year && !kd.repeatYearly) {
      metaText += ` · 不在 ${state.year} 年`;
    } else {
      metaText += ' · 今年这个农历月没有这一天';
    }
    if (kd.time) metaText += ` · ${kd.time}`;
    meta.textContent = metaText;
    main.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'kd-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.dataset.edit = kd.id;
    edit.setAttribute('aria-label', `修改「${kd.title}」`);
    edit.textContent = '改';
    const del = document.createElement('button');
    del.type = 'button';
    del.dataset.del = kd.id;
    del.setAttribute('aria-label', `删除「${kd.title}」`);
    del.textContent = '删';
    actions.append(edit, del);

    item.append(dot, main, actions);
    list.appendChild(item);
  }
  $('#kdCount').textContent = `${state.keydates.length} 个`;
}

function deleteKeydate(id) {
  const index = state.keydates.findIndex((kd) => kd.id === id);
  if (index < 0) return;
  const [removed] = state.keydates.splice(index, 1);
  persist();
  renderKdList();
  renderPreviewSoon();
  showToast(`已删除「${removed.title}」`, {
    action: '撤销',
    onAction: () => {
      state.keydates.splice(Math.min(index, state.keydates.length), 0, removed);
      persist();
      renderKdList();
      renderPreviewSoon();
    }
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

async function readFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    return {
      file,
      url,
      image,
      name: file.name || '照片',
      w: image.naturalWidth,
      h: image.naturalHeight
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function handleFiles(fileList, startMonth = state.month, { wrap = true } = {}) {
  const files = [...fileList].filter((f) => f && f.type && f.type.startsWith('image/'));
  if (!files.length) {
    showToast('这些文件不是图片。');
    return 0;
  }
  const limited = files.slice(0, 12);
  const loaded = [];
  for (const file of limited) {
    try {
      loaded.push(await readFile(file));
    } catch {
      showToast(`「${file.name}」读不出来，跳过。`);
    }
  }
  if (!loaded.length) return 0;

  let month = Math.min(12, Math.max(1, Number(startMonth) || state.month));
  let count = 0;
  for (const item of loaded) {
    const old = photos[month];
    try {
      await putPhoto(month, item.file, { name: item.name, w: item.w, h: item.h });
    } catch (err) {
      console.warn(err);
      URL.revokeObjectURL(item.url);
      showToast('照片没能存进浏览器（可能是存储空间不够）。');
      continue;
    }
    if (old && old.url) URL.revokeObjectURL(old.url);
    photos[month] = { image: item.image, url: item.url, name: item.name };
    state.photoMeta[month] = { name: item.name, w: item.w, h: item.h };
    state.crops[month] = defaultCrop();
    count += 1;
    if (wrap) month = month % 12 + 1;
    else break;
  }
  persist();
  renderPhotoUI();
  renderPreviewSoon();
  if (count) {
    showToast(count === 1 ? `照片已放进 ${Math.min(12, Math.max(1, Number(startMonth) || state.month))} 月` : `已放入 ${count} 张照片`);
  }
  return count;
}

async function deletePhoto(month) {
  if (!photos[month]) return;
  try { await removePhoto(month); } catch (err) { console.warn(err); }
  if (photos[month].url) URL.revokeObjectURL(photos[month].url);
  delete photos[month];
  delete state.photoMeta[month];
  delete state.crops[month];
  persist();
  renderPhotoUI();
  renderPreviewSoon();
  showToast(`已把 ${month} 月换回样张`);
}

async function clearAllPhotos() {
  if (!Object.keys(photos).length) {
    showToast('还没有放自己的照片。');
    return;
  }
  if (!window.confirm('清空 12 个月的照片？关键日期和排版设置会保留。')) return;
  try { await clearPhotos(); } catch (err) { console.warn(err); }
  for (const month of Object.keys(photos)) {
    if (photos[month].url) URL.revokeObjectURL(photos[month].url);
  }
  for (const month of Object.keys(photos)) delete photos[month];
  state.photoMeta = {};
  state.crops = {};
  persist();
  renderPhotoUI();
  renderPreviewSoon();
  showToast('照片已清空，12 个月回到样张。');
}

// ---------- 裁切交互 ----------

const pointers = new Map();
let lastPoint = null;
let pinch = null;

function photoBoxPx() {
  const paper = paperMm();
  const area = getPhotoAreaMm(state.layout, paper);
  const canvas = $('#preview');
  const scale = canvas.width / paper.w;
  return { x: area.x * scale, y: area.y * scale, w: area.w * scale, h: area.h * scale };
}

function setCropForMonth(crop) {
  state.crops[state.month] = crop;
  renderPreviewSoon();
  renderPhotoUISoon();
  updateQuality();
  updateZoomUI();
  persist();
}

function bindCrop() {
  const canvas = $('#preview');
  if (!canvas) return;
  canvas.style.touchAction = 'none';

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const image = photoFor(state.month).image;
    if (!image) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (pointers.size === 1) {
      lastPoint = { x: e.clientX, y: e.clientY };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: currentCrop().zoom };
      lastPoint = null;
    }
    canvas.style.cursor = 'grabbing';
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const image = photoFor(state.month).image;
    if (!image) return;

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

  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      const remaining = [...pointers.values()][0];
      lastPoint = { x: remaining.x, y: remaining.y };
    } else if (pointers.size === 0) {
      lastPoint = null;
      canvas.style.cursor = '';
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', (e) => {
    if (!photoFor(state.month).image) return;
    e.preventDefault();
    const crop = cropFor(state.month);
    const factor = Math.exp(-e.deltaY * 0.0016);
    setCropForMonth(zoomCrop(state.crops[state.month] || defaultCrop(), crop.zoom * factor));
  }, { passive: false });

  canvas.addEventListener('dblclick', () => {
    setCropForMonth(defaultCrop());
    showToast('照片位置已复位。');
  });

  $('#zoomRange').addEventListener('input', (e) => {
    setCropForMonth(zoomCrop(state.crops[state.month], Number(e.target.value) / 100));
  });
  $('#zoomReset').addEventListener('click', () => {
    setCropForMonth(defaultCrop());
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
  toggle.textContent = listening ? '停止' : '开始说话';
  toggle.classList.toggle('is-listening', listening);
  status.textContent = listening ? '在听，请说…说完点「停止」' : '点一下，然后说日期';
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
  $('#dateDialogTitle').textContent = editingId ? '修改这个日子' : '添加一个日子';
  $('#dateSave').textContent = editingId ? '保存修改' : '保存这个日子';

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
    $('#voiceError').textContent = '先说一句，或者直接打字。';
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

  if (!(month >= 1 && month <= 12)) return { error: '月份要在 1 到 12 之间。' };
  if (!(day >= 1 && day <= (lunar ? 30 : 31))) return { error: '日子看起来不对。' };
  if (year != null && !(year >= 1900 && year <= 2200)) return { error: '年份要在 1900 到 2200 之间。' };

  let resolved = null;
  if (lunar) {
    resolved = lunarToSolarInYear(year ?? state.year, month, day, leap);
    if (!resolved && !repeat) return { error: '这个农历日期在指定年份里不存在。' };
  } else {
    const y = year ?? state.year;
    if (day > daysInMonth(y, month)) return { error: `${y} 年 ${month} 月没有 ${day} 日。` };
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
  const typeText = { birthday: '生日', anniversary: '纪念日', festival: '节日', other: '其他' }[form.kind];
  const title = form.title || (form.kind === 'birthday' ? '生日' : form.kind === 'anniversary' ? '纪念日' : form.kind === 'festival' ? '节日' : '重要日子');
  const when = form.lunar
    ? `农历 ${form.month} 月 ${form.day} 日${form.leap ? '（闰月）' : ''}`
    : `${form.month} 月 ${form.day} 日`;
  const resolved = form.resolved
    ? ` → ${form.resolved.y} 年 ${form.resolved.m} 月 ${form.resolved.d} 日 ${'周' + '日一二三四五六'[new Date(form.resolved.y, form.resolved.m - 1, form.resolved.d).getDay()]}`
    : ' → 今年没有这一天，显示时会跳过';
  summary.textContent = `${form.repeat ? '每年重复 · ' : ''}${when}${resolved} · ${title}（${typeText}）${form.time ? ' · ' + form.time : ''}`;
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
    title: form.title || ({ birthday: '生日', anniversary: '纪念日', festival: '节日', other: '重要日子' }[form.kind]),
    kind: form.kind,
    repeatYearly: form.repeat,
    time: form.time
  });
  if (!kd) {
    $('#dateError').textContent = '这个日期没能保存，检查一下月份和日子。';
    return;
  }

  if (editingId) {
    const index = state.keydates.findIndex((item) => item.id === editingId);
    if (index >= 0) state.keydates[index] = kd;
    else state.keydates.push(kd);
  } else {
    state.keydates.push(kd);
  }
  persist();
  renderKdList();
  renderPreviewSoon();
  closeDateDialog();
  $('#kdText').value = '';
  syncControls();

  const solar = resolveKeydate(kd, state.year);
  if (!solar && kd.year && !kd.repeatYearly) {
    showToast(`已保存，但这个日子在 ${kd.year} 年，当前日历是 ${state.year} 年。`);
  } else {
    showToast(`已添加「${kd.title}」${solar ? ` · ${solar.m} 月 ${solar.d} 日` : ''}`);
  }
}

function startVoice() {
  if (!voice) {
    $('#voiceError').textContent = '这个浏览器不支持语音识别，直接打字也能解析。';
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
    if (hint) hint.textContent = '这个浏览器不支持语音识别（Firefox、部分 iOS 浏览器）。直接打字，解析方式完全一样。';
    [$('#micBtn'), $('#voiceToggle')].forEach((btn) => {
      if (!btn) return;
      btn.disabled = true;
      btn.title = '这个浏览器不支持语音识别，请直接打字';
    });
    const status = $('#voiceStatus');
    if (status) status.textContent = '语音不可用，直接打字';
    return;
  }
  voice = new VoiceInput({
    lang: 'zh-CN',
    onInterim: (text) => { $('#voiceText').value = text; },
    onFinal: (text) => { $('#voiceText').value = text; },
    onState: (listening) => {
      setVoiceUi(listening);
      const status = $('#voiceStatus');
      if (listening) status.textContent = '在听，请说…说完点「停止」';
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
        if (status) status.textContent = '识别完了，确认一下日期';
        if (voiceParseOnEnd) parseDialogText(transcript);
      } else if (!error) {
        const status = $('#voiceStatus');
        if (status) status.textContent = '没听到内容，再试一次';
      }
    }
  });
}

// ---------- 对话框：导出 ----------

let exportMode = 'print';
function openExportDialog(mode) {
  exportMode = mode;
  const paper = paperMm();
  const preset = SIZES[state.size];
  const title = $('#exportDialogTitle');
  const copy = $('#exportDialogCopy');
  const list = $('#exportDialogList');
  const confirm = $('#exportConfirm');
  const [pxW, pxH] = state.orientation === 'landscape' ? [preset.px[1], preset.px[0]] : preset.px;

  if (mode === 'print') {
    title.textContent = '打印 12 页';
    copy.textContent = '照片只在你的浏览器里，不会上服务器。接下来打开的是系统打印对话框。';
    list.innerHTML = '';
    [`纸张：${preset.label} ${paper.w} × ${paper.h} mm（${state.orientation === 'landscape' ? '横版' : '竖版'}）`,
      '每页一个月，共 12 页，纸边为 0。',
      '在打印对话框里选「另存为 PDF」，就是一份 PDF 日历。'].forEach((item) => {
      const li = document.createElement('li');
      li.textContent = item;
      list.appendChild(li);
    });
    confirm.textContent = '打开打印';
  } else {
    title.textContent = '导出当前月 PNG';
    copy.textContent = '照片只在你的浏览器里，不会上服务器。PNG 会在本机按 300dpi 画出真实像素。';
    list.innerHTML = '';
    [`${MONTH_ZH[state.month - 1]} · ${preset.label} ${paper.w} × ${paper.h} mm`,
      `输出像素：${pxW} × ${pxH}（300dpi）`,
      '适合发给打印店，或留作电子版。'].forEach((item) => {
      const li = document.createElement('li');
      li.textContent = item;
      list.appendChild(li);
    });
    confirm.textContent = '导出 PNG';
  }
  $('#exportDialog').showModal();
}

async function doPrint() {
  const paper = paperMm();
  showToast('正在排版 12 页…', { duration: 60000, persist: true });
  try {
    await preparePrint($('#print-root'), paper, (month, width) => renderOptions(month, width), (done, total) => {
      updateToast(`正在排版 ${done} / ${total} 页…`);
    });
    showToast('打印预览打开了；在对话框里选「另存为 PDF」即可。', { duration: 5000 });
    window.print();
  } catch (err) {
    console.error(err);
    showToast('打印页生成失败，刷新后再试一次。');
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
    showToast(`已导出 ${w} × ${h} 的 PNG。`, { duration: 4000 });
  } catch (err) {
    console.error(err);
    showToast('PNG 导出失败，换一个浏览器再试。');
  }
}

// ---------- 事件绑定 ----------

function bindTabs() {
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const name = tab.dataset.tab;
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
      if (name === 'photos') renderPhotoUI();
    });
  });
}

function bindOptions() {
  $$('.size-option, .size-card').forEach((el) => {
    el.addEventListener('click', () => {
      state.size = el.dataset.size;
      persist();
      syncControls();
      fitStage();
      renderPreviewSoon();
    });
  });
  $$('[data-orientation]').forEach((el) => {
    el.addEventListener('click', () => {
      state.orientation = el.dataset.orientation;
      persist();
      syncControls();
      fitStage();
      renderPreviewSoon();
    });
  });
  $$('[data-layout]').forEach((el) => {
    el.addEventListener('click', () => {
      state.layout = el.dataset.layout;
      persist();
      syncControls();
      renderPreviewSoon();
    });
  });
  $$('[data-theme]').forEach((el) => {
    el.addEventListener('click', () => {
      state.theme = el.dataset.theme;
      persist();
      syncControls();
      renderPreviewSoon();
    });
  });
  $$('[data-font]').forEach((el) => {
    el.addEventListener('click', () => {
      state.font = el.dataset.font;
      persist();
      syncControls();
      renderPreviewSoon();
    });
  });
  $$('[data-weekstart]').forEach((el) => {
    el.addEventListener('click', () => {
      state.weekStart = Number(el.dataset.weekstart);
      persist();
      syncControls();
      renderPreviewSoon();
    });
  });
  $$('[data-opt]').forEach((input) => {
    input.addEventListener('change', () => {
      state[input.dataset.opt] = input.checked;
      persist();
      syncControls();
      renderPreviewSoon();
    });
  });
}

function bindCalendarControls() {
  $('#yearPrev').addEventListener('click', () => changeYear(-1));
  $('#yearNext').addEventListener('click', () => changeYear(1));
  $('#prevMonth').addEventListener('click', () => {
    if (state.month === 1) {
      state.year = Math.max(1900, state.year - 1);
      state.month = 12;
    } else {
      state.month -= 1;
    }
    persist();
    syncControls();
    renderKdList();
    renderPreviewSoon();
    renderPhotoUISoon();
  });
  $('#nextMonth').addEventListener('click', () => {
    if (state.month === 12) {
      state.year = Math.min(2200, state.year + 1);
      state.month = 1;
    } else {
      state.month += 1;
    }
    persist();
    syncControls();
    renderKdList();
    renderPreviewSoon();
    renderPhotoUISoon();
  });
  $('#titleText').addEventListener('input', (e) => {
    state.titleText = e.target.value.slice(0, 40);
    persist();
    renderPreviewSoon();
  });
  $('#footerText').addEventListener('input', (e) => {
    state.footerText = e.target.value.slice(0, 40);
    persist();
    renderPreviewSoon();
  });
}

function changeYear(delta) {
  state.year = Math.min(2200, Math.max(1900, state.year + delta));
  persist();
  syncControls();
  renderKdList();
  renderPreview();
  renderPhotoUISoon();
  renderHero();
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
      showToast('照片没有放进去，再试一次。');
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
      showToast('照片没有放进去，再试一次。');
    });
  });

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
      showToast('照片没有放进去，再试一次。');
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
    const images = files.filter((f) => f.type && f.type.startsWith('image/'));
    if (!images.length) return;
    e.preventDefault();
    handleFiles(images, state.month).catch((err) => {
      console.error(err);
      showToast('粘贴的照片没有放进去，再试一次。');
    });
  });
}

function bindKeydates() {
  $('#kdAdd').addEventListener('click', () => {
    const text = $('#kdText').value.trim();
    if (!text) {
      showToast('先说一句或打一句日期，例如「三月八号，妈妈生日」。');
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
      showToast('这个浏览器不支持语音识别，直接打字也能用。');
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
  $('#navExport').addEventListener('click', () => {
    $('#export').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#exportDialogClose').addEventListener('click', () => $('#exportDialog').close());
  $('#exportCancel').addEventListener('click', () => $('#exportDialog').close());
  $('#exportDialog').addEventListener('click', (e) => {
    if (e.target === $('#exportDialog')) $('#exportDialog').close();
  });
  $('#exportConfirm').addEventListener('click', () => {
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
    showToast('浏览器没能打开本地照片库，照片功能可能不可用。');
    return;
  }
  for (const { month, value } of entries) {
    if (!(month >= 1 && month <= 12) || !value || !value.blob) continue;
    const url = URL.createObjectURL(value.blob);
    try {
      const image = await loadImage(url);
      if (photos[month] && photos[month].url) URL.revokeObjectURL(photos[month].url);
      photos[month] = { image, url, name: value.name || '照片' };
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

async function loadCredits() {
  const list = $('#creditsList');
  try {
    const res = await fetch('assets/samples/credits.json', { cache: 'force-cache' });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    const seen = new Set();
    const items = Object.values(data).filter((entry) => {
      if (!entry || !entry.url || seen.has(entry.url)) return false;
      seen.add(entry.url);
      return true;
    });
    list.innerHTML = '';
    for (const entry of items) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = entry.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = entry.author || 'Unsplash';
      li.appendChild(a);
      list.appendChild(li);
    }
  } catch (err) {
    list.innerHTML = '<li>样张来自 Unsplash，署名读取失败。</li>';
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

  buildPhotoUI();
  bindTabs();
  bindOptions();
  bindCalendarControls();
  bindPhotos();
  bindStageDrop();
  bindPaste();
  bindKeydates();
  bindDialogs();
  bindCrop();
  setupVoice();

  syncControls();
  fitStage();
  renderPreview();
  renderHero();
  renderPhotoUI();
  renderKdList();

  window.addEventListener('resize', () => {
    fitStage();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fitStage(); });
  window.addEventListener('beforeunload', () => saveSettings(settingsPayload()));

  loadCredits();

  try {
    await loadSamples();
    await loadUserPhotos();
  } catch (err) {
    console.warn(err);
  }

  renderPreview();
  renderHero();
  renderPhotoUI();
  syncControls();

  await maybeFonts();
  renderPreview();
  renderHero();

  // 调试 / 自动化验收用：不参与业务逻辑
  globalThis.__calendar = {
    get state() { return state; },
    get photos() { return photos; },
    addFiles: handleFiles,
    renderAll: () => { syncControls(); renderPreview(); renderPhotoUI(); renderKdList(); renderHero(); },
    makeOptions: renderOptions,
    paperMm,
    preparePrintPages: () => preparePrint($('#print-root'), paperMm(), (month, width) => renderOptions(month, width)),
    samplesReady: () => samplesReady,
    fontsReady: () => fontsReady
  };
}

init().catch((err) => {
  console.error(err);
  showFatal('页面初始化失败：' + (err && err.message ? err.message : err));
});
