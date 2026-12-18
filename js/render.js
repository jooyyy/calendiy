// Canvas 渲染整页日历。屏幕预览、PNG 导出、打印页都走这一份绘制逻辑。
// 所有尺寸用毫米作为用户坐标，再按 px/mm 缩放，所以换纸张只是换缩放比。

import { MONTH_EN, MONTH_ZH, WEEKDAY_ZH } from './config.js';
import { buildMonth } from './calendar.js';

export const THEMES = {
  paper: {
    id: 'paper',
    name: '素纸',
    paper: '#f5f1e8', paper2: '#ece6da', ink: '#1f1b16', ink2: '#3a342c',
    muted: '#6f675b', line: 'rgba(31,27,22,0.14)', lineStrong: 'rgba(31,27,22,0.28)',
    accent: '#b4452a', accentSoft: '#f3ddd3', accentText: '#9a3a22', photoBg: '#e6dfd2'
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
const MONO = 'ui-monospace,"SF Mono",Menlo,monospace';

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

function baseGeometry(paper, layout, opts) {
  const { w, h } = paper;
  const pad = Math.min(w, h) * 0.05;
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
    const footerH = opts.showFooter ? cardH * 0.055 : 0;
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
    const footerH = opts.showFooter ? h * 0.03 : 0;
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

  // stack
  const photoY = pad + topH + (topH ? h * 0.014 : h * 0.02);
  const photoH = h * 0.42;
  const monthY = photoY + photoH + h * 0.028;
  const monthH = h * 0.075;
  const footerH = opts.showFooter ? h * 0.025 : 0;
  const gridY = monthY + monthH + h * 0.012;
  return {
    pad, topH, portrait,
    photo: { x: pad, y: photoY, w: w - pad * 2, h: photoH },
    month: { x: pad, y: monthY, w: w - pad * 2, h: monthH },
    grid: { x: pad, y: gridY, w: w - pad * 2, h: h - pad - footerH - gridY },
    footer: { x: pad, y: h - pad - footerH * 0.72, w: w - pad * 2, h: footerH },
    topbar: { x: pad, y: pad, w: w - pad * 2, h: Math.min(w, h) * 0.05 }
  };
}

export function getPhotoAreaMm(layout, paper) {
  const g = baseGeometry(paper, layout, { showTopTitle: true, showFooter: true });
  return g.photo;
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
    setFont(ctx, Math.min(rect.w, rect.h) * 0.05, SERIF_CN);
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

function drawMonthTitle(ctx, rect, opts, theme, colorInk, colorMuted) {
  const zh = MONTH_ZH[opts.month - 1];
  const en = MONTH_EN[opts.month - 1];
  const base = Math.min(rect.h * 0.78, rect.w * 0.15);
  setFont(ctx, base, opts.font === 'sans' ? SANS_CN : SERIF_CN, opts.font === 'sans' ? '600' : '400');
  ctx.fillStyle = colorInk;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const baseline = rect.y + rect.h * 0.82;
  const barW = Math.max(0.35, base * 0.035);
  const textX = rect.x + Math.max(1.2, base * 0.15);
  ctx.fillStyle = theme.accent;
  ctx.fillRect(rect.x, baseline - base * 0.66, barW, base * 0.56);
  ctx.fillStyle = colorInk;
  ctx.fillText(zh, textX, baseline);

  if (opts.showMonthEnglish) {
    setFont(ctx, base * 0.34, SERIF_LATIN, '400');
    ctx.fillStyle = colorMuted;
    ctx.textAlign = 'right';
    drawTracked(ctx, en, rect.x + rect.w, baseline - base * 0.06, base * 0.045, 'right');
  }


}

function drawFooter(ctx, rect, opts, theme, color) {
  if (!opts.showFooter) return;
  setFont(ctx, Math.max(1.45, Math.min(2.05, rect.w * 0.012)), SANS_CN, '400');
  ctx.fillStyle = color || theme.muted;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const left = opts.footerText || 'calendar.bianzhou.net';
  ctx.fillText(ellipsize(ctx, left, rect.w * 0.72), rect.x, rect.y + rect.h);
  setFont(ctx, Math.max(1.45, Math.min(2.05, rect.w * 0.012)), MONO, '400');
  ctx.textAlign = 'right';
  ctx.fillText(`${String(opts.month).padStart(2, '0')} / 12`, rect.x + rect.w, rect.y + rect.h);
}

function drawWeekHeader(ctx, rect, labels, opts, theme, cellW) {
  const size = clamp(cellW * 0.12, 1.6, 3.0);
  setFont(ctx, size, SANS_CN, '500');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  labels.forEach((label, i) => {
    const dayIndex = (opts.weekStart + i) % 7;
    const weekend = dayIndex === 0 || dayIndex === 6;
    ctx.fillStyle = weekend && opts.colorWeekend ? theme.accentText : theme.muted;
    ctx.fillText(label, rect.x + cellW * (i + 0.5), rect.y + rect.h * 0.56);
  });
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 0.25;
  ctx.beginPath();
  ctx.moveTo(rect.x, rect.y + rect.h);
  ctx.lineTo(rect.x + rect.w, rect.y + rect.h);
  ctx.stroke();
}

function drawCells(ctx, rect, cells, opts, theme, cellW, rowH, rows) {
  const pad = Math.min(cellW, rowH) * 0.09;
  const daySize = clamp(Math.min(cellW * 0.3, rowH * 0.4), 2.1, 8.4);
  const labelSize = clamp(Math.min(cellW * 0.105, rowH * 0.15), 1.05, 2.7);
  const family = opts.font === 'sans' ? SANS_CN : SERIF_CN;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 7; col++) {
      const cell = cells[row * 7 + col];
      if (!cell) continue;
      const x = rect.x + col * cellW;
      const y = rect.y + row * rowH;
      const isWeekend = cell.isWeekend;
      const dayColor = isWeekend && opts.colorWeekend ? theme.accent : theme.ink;

      // 公历日
      setFont(ctx, daySize, family, opts.font === 'sans' ? '600' : '400');
      ctx.fillStyle = dayColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      const numberBaseline = y + pad + daySize * 0.8;
      const dayText = String(cell.day);
      ctx.fillText(dayText, x + pad, numberBaseline);
      const dayTextWidth = ctx.measureText(dayText).width;

      // 今天：预览里在日子下面画一小段线，导出时不画
      if (opts.markToday && cell.isToday) {
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = Math.max(0.28, daySize * 0.055);
        ctx.beginPath();
        ctx.moveTo(x + pad, numberBaseline + daySize * 0.16);
        ctx.lineTo(x + pad + dayTextWidth, numberBaseline + daySize * 0.16);
        ctx.stroke();
      }

      // 休 / 班 角标：紧跟在日子后面，避免看起来像下一格的内容
      if (cell.holiday && cell.holiday.work != null) {
        const tag = cell.holiday.work ? '班' : '休';
        const tagSize = clamp(Math.min(cellW * 0.15, labelSize * 1.05), 1.2, 2.2);
        const bw = tagSize * 1.3;
        const bh = tagSize * 1.3;
        const gap = Math.max(0.7, daySize * 0.18);
        const bx = Math.min(x + cellW - pad - bw, x + pad + dayTextWidth + gap);
        const by = numberBaseline - bh + tagSize * 0.12;
        ctx.fillStyle = cell.holiday.work ? theme.line : theme.accent;
        roundRect(ctx, bx, by, bw, bh, Math.min(0.5, bw * 0.25));
        ctx.fill();
        setFont(ctx, tagSize, SANS_CN, '500');
        ctx.fillStyle = cell.holiday.work ? theme.muted : theme.paper;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, bx + bw / 2, by + bh / 2 + 0.05);
      }

      // 内容靠上聚在一起；格子很高时不要把农历甩到格子底部
      const lunarBaseline = Math.min(y + rowH - pad * 0.65, numberBaseline + labelSize * 3.4);
      let marker = null;
      if (cell.keydates && cell.keydates.length) {
        const extra = cell.keydates.length > 1 ? ` +${cell.keydates.length - 1}` : '';
        marker = { text: cell.keydates[0].title + extra, color: theme.accent, dot: true };
      } else if (cell.festivals && cell.festivals.length) {
        marker = { text: cell.festivals[0], color: theme.accentText, dot: false };
      } else if (cell.jieQi && cell.jieQi !== '清明') {
        marker = { text: '', color: theme.muted, dot: false };
      }
      const markerBaseline = lunarBaseline - labelSize * 1.5;
      const roomForMarker = marker && marker.text && markerBaseline > numberBaseline + daySize * 0.25;

      if (opts.showLunar && cell.lunarText) {
        ctx.textBaseline = 'alphabetic';
        let lunarText = cell.lunarText;
        if (!opts.showSolarTerm && cell.jieQi) {
          lunarText = cell.lunar.day === 1 ? `${cell.lunar.monthName}月` : cell.lunar.dayName;
        }
        const fitted = fitText(ctx, lunarText, cellW - pad * 2, labelSize, labelSize * 0.7, SANS_CN, '400');
        setFont(ctx, fitted.size, SANS_CN, '400');
        ctx.fillStyle = cell.jieQi ? theme.accentText : theme.muted;
        ctx.textAlign = 'left';
        ctx.fillText(fitted.text, x + pad, lunarBaseline);
      }

      if (roomForMarker) {
        ctx.textBaseline = 'alphabetic';
        let tx = x + pad;
        let maxW = cellW - pad * 2;
        if (marker.dot) {
          const dotR = Math.max(0.35, labelSize * 0.2);
          ctx.beginPath();
          ctx.arc(tx + dotR, markerBaseline - labelSize * 0.3, dotR, 0, Math.PI * 2);
          ctx.fillStyle = marker.color;
          ctx.fill();
          tx += dotR * 2 + labelSize * 0.35;
          maxW -= dotR * 2 + labelSize * 0.35;
        }
        const fitted = fitText(ctx, marker.text, maxW, labelSize * 0.98, labelSize * 0.66, SANS_CN, '400');
        setFont(ctx, fitted.size, SANS_CN, '400');
        ctx.fillStyle = marker.color;
        ctx.textAlign = 'left';
        ctx.fillText(fitted.text, tx, markerBaseline);
      } else if (marker && marker.dot) {
        // 太挤时至少留一个关键日期圆点
        const dotR = Math.max(0.35, daySize * 0.1);
        ctx.beginPath();
        ctx.arc(x + pad + ctx.measureText(String(cell.day)).width + dotR * 2.2, numberBaseline - daySize * 0.25, dotR, 0, Math.PI * 2);
        ctx.fillStyle = theme.accent;
        ctx.fill();
      }
    }
  }
}

function drawCalendarBlock(ctx, rect, data, opts, theme, maxRowHeight = Infinity) {
  const rows = data.weeks.length;
  const cellW = rect.w / 7;
  const headerH = Math.min(cellW * 0.34, rect.h * 0.12);
  let rowH = (rect.h - headerH) / rows;
  if (Number.isFinite(maxRowHeight)) rowH = Math.min(rowH, maxRowHeight);
  const usedH = headerH + rowH * rows;

  drawWeekHeader(ctx, { x: rect.x, y: rect.y, w: rect.w, h: headerH }, data.weekdayLabels, opts, theme, cellW);
  drawCells(ctx, { x: rect.x, y: rect.y + headerH, w: rect.w, h: rowH * rows }, data.weeks.flat(), opts, theme, cellW, rowH, rows);

  return usedH;
}

function drawPhotoOverlay(ctx, rect, opts, theme, position) {
  if (!opts.photo || !opts.photo.isSample) return;
  if (position === 'top-right') sampleBadge(ctx, rect.x + rect.w - 2.4, rect.y + 2.4, theme, true);
  if (position === 'bottom-left') sampleBadge(ctx, rect.x + 22, rect.y + rect.h - 3.2, theme, true);
}

function drawStack(ctx, paper, g, opts, theme) {
  drawTopbar(ctx, g.topbar, opts, theme);
  drawPhoto(ctx, g.photo, opts, theme, Math.min(paper.w, paper.h) * 0.014);
  drawPhotoOverlay(ctx, g.photo, opts, theme, 'top-right');
  drawMonthTitle(ctx, g.month, opts, theme, theme.ink, theme.muted);

  const data = buildMonth(opts.year, opts.month, {
    weekStart: opts.weekStart,
    keydates: opts.keydates,
    showHolidays: opts.showHolidays
  });
  drawCalendarBlock(ctx, g.grid, data, opts, theme);
  drawFooter(ctx, g.footer, opts, theme, theme.muted);
}

function drawBleed(ctx, paper, g, opts, theme) {
  drawPhoto(ctx, g.photo, opts, theme, 0);

  // 顶部压一层很轻的暗角，保证年份在浅色照片上也看得清
  const topGrad = ctx.createLinearGradient(0, 0, 0, paper.h * 0.2);
  topGrad.addColorStop(0, 'rgba(0,0,0,0.52)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, paper.w, paper.h * 0.2);

  drawTopbar(ctx, { ...g.topbar, x: g.pad, y: g.pad }, opts, theme, true);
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

  drawMonthTitle(ctx, g.month, opts, theme, theme.ink, theme.muted);
  const data = buildMonth(opts.year, opts.month, {
    weekStart: opts.weekStart,
    keydates: opts.keydates,
    showHolidays: opts.showHolidays
  });
  drawCalendarBlock(ctx, g.grid, data, opts, theme);
  drawFooter(ctx, g.footer, opts, theme, theme.muted);
}

function drawSplit(ctx, paper, g, opts, theme) {
  drawPhoto(ctx, g.photo, opts, theme, 0);

  const bottomGrad = ctx.createLinearGradient(0, paper.h * 0.82, 0, paper.h);
  bottomGrad.addColorStop(0, 'rgba(0,0,0,0)');
  bottomGrad.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, paper.h * 0.82, paper.w * 0.46, paper.h * 0.18);
  drawPhotoOverlay(ctx, g.photo, opts, theme, 'bottom-left');

  drawTopbar(ctx, g.topbar, opts, theme);
  drawMonthTitle(ctx, g.month, opts, theme, theme.ink, theme.muted);
  const data = buildMonth(opts.year, opts.month, {
    weekStart: opts.weekStart,
    keydates: opts.keydates,
    showHolidays: opts.showHolidays
  });
  // 竖向纸张时右侧一列很窄，让日期格铺满整列高度，避免下半页空着
  drawCalendarBlock(ctx, g.grid, data, opts, theme);
  drawFooter(ctx, g.footer, opts, theme, theme.muted);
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

  ctx.save();
  ctx.scale(scale, scale);
  drawPaper(ctx, paper, theme);
  const g = baseGeometry(paper, opts.layout, opts);
  if (opts.layout === 'bleed') drawBleed(ctx, paper, g, opts, theme);
  else if (opts.layout === 'split') drawSplit(ctx, paper, g, opts, theme);
  else drawStack(ctx, paper, g, opts, theme);

  // 纸边：一圈极细的内线，屏幕上看起来更像纸
  if (opts.layout !== 'bleed') {
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 0.22;
    const inset = g.pad * 0.42;
    ctx.strokeRect(inset, inset, paper.w - inset * 2, paper.h - inset * 2);
  }
  ctx.restore();
  return { width, height };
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
