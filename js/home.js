// 首页：只做日历示例展示；排版与编辑在 editor.html。

import { configureLunar } from './calendar.js';
import { renderMonth, defaultTextStyles, defaultCrop } from './render.js';
import { createBounceCards } from './bounce-cards.js';
import { loadCredits } from './credits.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

configureLunar({
  Solar: window.Solar,
  Lunar: window.Lunar,
  LunarYear: window.LunarYear,
  HolidayUtil: window.HolidayUtil
});

const samples = new Array(12).fill(null);
const HERO_YEAR = (() => {
  const now = new Date();
  return now.getMonth() + 1 >= 10 ? now.getFullYear() + 1 : now.getFullYear();
})();

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('样张加载失败：' + src));
    img.src = src;
  });
}

async function loadSamples() {
  await Promise.all(samples.map(async (_, index) => {
    const num = String(index + 1).padStart(2, '0');
    try {
      samples[index] = await loadImage(`assets/samples/${num}.jpg`);
    } catch (err) {
      console.warn(err);
    }
  }));
}

function renderHero() {
  const now = new Date();
  const textStyles = defaultTextStyles('lazy');
  for (const canvas of $$('#heroCards canvas[data-hero-month]')) {
    const month = Number(canvas.dataset.heroMonth) || 5;
    const sampleIndex = Number(canvas.dataset.heroSample);
    const image = samples[sampleIndex] || null;
    renderMonth(canvas, {
      width: 760,
      paperMm: { w: 102, h: 152 },
      layout: 'stack',
      theme: 'paper',
      textStyles,
      year: HERO_YEAR,
      month,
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
      photo: image ? { image, isSample: true } : null,
      crop: defaultCrop(),
      markToday: HERO_YEAR === now.getFullYear() && month === now.getMonth() + 1
    });
  }
}

function initBounce() {
  const root = $('#heroCards');
  if (!root) return;
  createBounceCards(root, {
    cardSize: 380,
    spread: 100,
    rotation: 8,
    arc: 18,
    pushDistance: 160,
    hoverScale: 1.06,
    bounciness: 0.6,
    animationDelay: 0.25,
    animationStagger: 0.06,
    enableHover: true,
    referenceWidth: 900
  });
}

async function waitFonts() {
  if (!document.fonts || typeof document.fonts.load !== 'function') return;
  try {
    await Promise.all([
      document.fonts.load('300 16px "ZichaoLazy"'),
      document.fonts.load('400 16px "ZichaoLazy"'),
      document.fonts.load('32px "Instrument Serif"'),
      document.fonts.ready
    ]);
  } catch { /* 字体加载失败时退回系统字体 */ }
}

async function init() {
  await waitFonts();
  await loadSamples();
  renderHero();
  initBounce();
  loadCredits();
}

init().catch((err) => {
  console.error(err);
});
