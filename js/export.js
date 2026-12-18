// 导出：PDF 走浏览器打印（每页一个月），PNG 按 300dpi 出真实像素。
// 照片始终在本地 Canvas 里处理，这里也不会发任何请求。

import { renderMonth } from './render.js';

function printDpi() {
  const mobile = typeof window !== 'undefined' && window.innerWidth < 760;
  return mobile ? 150 : 200;
}

let pageStyleEl = null;

function setPageSize(wMm, hMm) {
  if (typeof document === 'undefined') return;
  if (!pageStyleEl) {
    pageStyleEl = document.createElement('style');
    pageStyleEl.id = 'print-page-style';
    document.head.appendChild(pageStyleEl);
  }
  pageStyleEl.textContent = `@page { size: ${wMm}mm ${hMm}mm; margin: 0; }`;
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * 生成 12 个打印页（屏幕上看不见），交给 window.print()。
 *
 * @param {HTMLElement} root #print-root
 * @param {{w:number,h:number}} paperMm
 * @param {(month:number, width:number) => object} getOpts
 * @param {(done:number,total:number) => void} onProgress
 */
export async function preparePrint(root, paperMm, getOpts, onProgress = () => {}) {
  const dpi = printDpi();
  setPageSize(paperMm.w, paperMm.h);
  root.innerHTML = '';

  if (document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch { /* ignore */ }
  }

  const width = Math.min(2400, Math.round(paperMm.w / 25.4 * dpi));
  for (let month = 1; month <= 12; month++) {
    const page = document.createElement('div');
    page.className = 'print-page';
    page.style.width = `${paperMm.w}mm`;
    page.style.height = `${paperMm.h}mm`;

    const canvas = document.createElement('canvas');
    canvas.className = 'print-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.month = String(month);

    renderMonth(canvas, { ...getOpts(month, width), width });
    page.appendChild(canvas);
    root.appendChild(page);
    onProgress(month, 12);
    // 每页让出一次主线程，避免移动端一口气画 12 页时假死
    if (month % 2 === 0) await nextFrame();
  }
  await nextFrame();
  return root.children.length;
}

export function clearPrintPages(root) {
  if (root) root.innerHTML = '';
}

export function downloadCanvasPNG(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('PNG 生成失败'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      resolve(blob);
    }, 'image/png');
  });
}

export function pngFilename(year, month, sizeLabel) {
  return `calendar-${year}-${String(month).padStart(2, '0')}-${sizeLabel}.png`;
}
