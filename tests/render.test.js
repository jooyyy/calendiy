import test from 'node:test';
import assert from 'node:assert/strict';

import { clampCrop, coverSourceRect, panCrop, zoomCrop, defaultCrop } from '../js/render.js';

const IMG = { w: 1800, h: 1200 };
const BOX = { w: 600, h: 600 };

test('clampCrop：默认居中，缩放限制在 1–4', () => {
  const c = clampCrop(defaultCrop(), IMG.w, IMG.h, BOX.w, BOX.h);
  assert.equal(c.zoom, 1);
  assert.equal(c.cx, 0.5);
  assert.equal(c.cy, 0.5);
  assert.equal(clampCrop({ zoom: 99 }, IMG.w, IMG.h, BOX.w, BOX.h).zoom, 4);
  assert.equal(clampCrop({ zoom: 0.2 }, IMG.w, IMG.h, BOX.w, BOX.h).zoom, 1);
});

test('coverSourceRect：正方形框取中间，源区域不越界', () => {
  const src = coverSourceRect(IMG.w, IMG.h, BOX.w, BOX.h, defaultCrop());
  assert.equal(src.sw, 1200);
  assert.equal(src.sh, 1200);
  assert.equal(src.sx, 300);
  assert.equal(src.sy, 0);
});

test('panCrop：向右拖把画面往右移（看更靠左的源）', () => {
  const start = zoomCrop(defaultCrop(), 2);
  const moved = panCrop(start, 60, 0, BOX, IMG.w, IMG.h);
  assert.ok(moved.cx < start.cx);
  assert.equal(moved.cy, start.cy);
});

test('panCrop：源区域永远在图内', () => {
  let crop = defaultCrop();
  for (let i = 0; i < 40; i++) crop = panCrop(crop, 200, 200, BOX, IMG.w, IMG.h);
  const src = coverSourceRect(IMG.w, IMG.h, BOX.w, BOX.h, crop);
  assert.ok(src.sx >= 0 && src.sx + src.sw <= IMG.w + 0.001);
  assert.ok(src.sy >= 0 && src.sy + src.sh <= IMG.h + 0.001);
});

test('getPhotoFrameLimits / getPhotoAreaMm：照片高度可拖动并限制在合理范围', async () => {
  const { getPhotoFrameLimits, getPhotoAreaMm } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const image = { naturalWidth: 2316, naturalHeight: 3088 };
  const limits = getPhotoFrameLimits(paper);
  assert.ok(limits.min > 0 && limits.min < limits.max && limits.max < 1);
  const low = getPhotoAreaMm('stack', paper, image, 0.01);
  const high = getPhotoAreaMm('stack', paper, image, 2);
  assert.ok(Math.abs(low.h - limits.minH) < 0.001);
  assert.ok(Math.abs(high.h - limits.maxH) < 0.001);
  assert.ok(Math.abs(high.w - paper.w) < 0.001);
});

test('插画经典全幅：照片铺满整页，日历白色面板在底部居中', async () => {
  const { getLayoutGeometry } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const g = getLayoutGeometry(paper, 'illustration', { variant: 'standard' });
  assert.equal(g.photo.x, 0);
  assert.equal(g.photo.y, 0);
  assert.ok(Math.abs(g.photo.w - paper.w) < 0.001);
  assert.ok(Math.abs(g.photo.h - paper.h) < 0.001);
  assert.ok(g.panel);
  assert.ok(Math.abs((g.panel.x + g.panel.w / 2) - paper.w / 2) < 0.001);
  assert.ok(g.panel.y > paper.h * 0.5);
  assert.ok(g.panel.y + g.panel.h < paper.h);
  assert.ok(g.month.y >= g.panel.y && g.grid.y + g.grid.h <= g.panel.y + g.panel.h);
  assert.ok(Math.abs((g.month.x + g.month.w / 2) - paper.w / 2) < 0.001);
});

test('插画半幅：照片贴顶铺满、默认半页高，年月在日期格上方', async () => {
  const { getLayoutGeometry } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const g = getLayoutGeometry(paper, 'illustration', { variant: 'half' });
  assert.equal(g.photo.x, 0);
  assert.equal(g.photo.y, 0);
  assert.ok(Math.abs(g.photo.w - paper.w) < 0.001);
  assert.ok(Math.abs(g.photo.h - paper.h * 0.5) < 0.001);
  assert.ok(g.month.y >= g.photo.y + g.photo.h);
  assert.ok(g.month.y < g.grid.y);
  assert.ok(Math.abs((g.month.x + g.month.w) - (g.grid.x + g.grid.w)) < 0.001);
});

test('插画画框留白：无外侧虚线框，照片尺寸可编辑', async () => {
  const { getLayoutGeometry, getPhotoFrameLimits } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const limits = getPhotoFrameLimits(paper);
  const def = getLayoutGeometry(paper, 'illustration', { variant: 'frame' });
  assert.ok(!def.frame);
  assert.ok(def.photo.x > 0 && def.photo.y > 0);
  assert.ok(def.photo.w < paper.w);
  assert.ok(def.photo.h < paper.h * 0.5);
  const narrow = getLayoutGeometry(paper, 'illustration', { variant: 'frame', photoFrame: { h: 0.5, w: 0.3 } });
  const wide = getLayoutGeometry(paper, 'illustration', { variant: 'frame', photoFrame: { h: 0.5, w: 0.8 } });
  assert.ok(narrow.photo.w < wide.photo.w);
  const short = getLayoutGeometry(paper, 'illustration', { variant: 'frame', photoFrame: { h: limits.min, w: 0.6 } });
  const tall = getLayoutGeometry(paper, 'illustration', { variant: 'frame', photoFrame: { h: 0.5, w: 0.6 } });
  assert.ok(short.photo.h < tall.photo.h);
  assert.ok(Math.abs((narrow.photo.x + narrow.photo.w / 2) - paper.w / 2) < 0.001);
});

test('stack 布局：照片高度变化时日期格联动，底部保持固定', async () => {
  const { getPhotoFrameLimits, getLayoutGeometry } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const image = { naturalWidth: 2316, naturalHeight: 3088 };
  const limits = getPhotoFrameLimits(paper);
  const opts = (frame) => ({ photo: { image }, photoFrame: frame });
  const low = getLayoutGeometry(paper, 'stack', opts(limits.min));
  const high = getLayoutGeometry(paper, 'stack', opts(limits.max));
  assert.equal(low.photo.y, high.photo.y);
  assert.ok(high.photo.h > low.photo.h);
  assert.ok(high.grid.y > low.grid.y);
  assert.ok(high.grid.h < low.grid.h);
  const lowBottom = low.grid.y + low.grid.h;
  const highBottom = high.grid.y + high.grid.h;
  assert.ok(Math.abs(lowBottom - highBottom) < 0.001);
  assert.ok(high.grid.h >= paper.h * 0.2);
});

test('stack 布局：照片宽度可编辑并保持居中，日期格不受宽度影响', async () => {
  const { getPhotoFrameLimits, getPhotoAreaMm, getLayoutGeometry } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const image = { naturalWidth: 2316, naturalHeight: 3088 };
  const limits = getPhotoFrameLimits(paper);
  const frameH = 0.42;
  const narrow = getPhotoAreaMm('stack', paper, image, { h: frameH, w: 0.01 });
  const wide = getPhotoAreaMm('stack', paper, image, { h: frameH, w: 1 });
  assert.ok(Math.abs(narrow.w - limits.minW) < 0.001);
  assert.ok(Math.abs(wide.w - limits.maxW) < 0.001);
  assert.ok(Math.abs((narrow.x + narrow.w / 2) - paper.w / 2) < 0.001);
  assert.ok(Math.abs((wide.x + wide.w / 2) - paper.w / 2) < 0.001);
  const gNarrow = getLayoutGeometry(paper, 'stack', { photo: { image }, photoFrame: { h: frameH, w: 0.3 } });
  const gWide = getLayoutGeometry(paper, 'stack', { photo: { image }, photoFrame: { h: frameH, w: 0.9 } });
  assert.equal(gNarrow.grid.y, gWide.grid.y);
  assert.equal(gNarrow.grid.h, gWide.grid.h);
  assert.ok(Math.abs(gNarrow.grid.x + gNarrow.grid.w / 2 - paper.w / 2) < 0.001);
});


test('stack 布局：日期区宽度可调整并保持居中，照片不受影响', async () => {
  const { getDateFrameLimits, getLayoutGeometry } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const image = { naturalWidth: 2316, naturalHeight: 3088 };
  const limits = getDateFrameLimits(paper);
  const opts = (dateFrame) => ({ photo: { image }, photoFrame: 0.42, dateFrame });
  const narrow = getLayoutGeometry(paper, 'stack', opts({ w: 0.1 }));
  const wide = getLayoutGeometry(paper, 'stack', opts({ w: 2 }));
  assert.ok(Math.abs(narrow.grid.w - limits.minW) < 0.001);
  assert.ok(Math.abs(wide.grid.w - limits.maxW) < 0.001);
  assert.ok(Math.abs((narrow.grid.x + narrow.grid.w / 2) - paper.w / 2) < 0.001);
  assert.ok(Math.abs((wide.grid.x + wide.grid.w / 2) - paper.w / 2) < 0.001);
  assert.equal(narrow.photo.x, wide.photo.x);
  assert.equal(narrow.photo.w, wide.photo.w);
  assert.equal(narrow.grid.y, wide.grid.y);
  assert.equal(narrow.grid.h, wide.grid.h);
});

test('stack 布局：日期区上沿拖动等价于调整照片高度，底部保持固定', async () => {
  const { getPhotoFrameLimits, getLayoutGeometry } = await import('../js/render.js');
  const paper = { w: 210, h: 297 };
  const image = { naturalWidth: 2316, naturalHeight: 3088 };
  const limits = getPhotoFrameLimits(paper);
  const opts = (photoFrame) => ({ photo: { image }, photoFrame, dateFrame: { w: 0.9 } });
  const tallPhoto = getLayoutGeometry(paper, 'stack', opts({ h: limits.max, w: 1 }));
  const shortPhoto = getLayoutGeometry(paper, 'stack', opts({ h: limits.min, w: 1 }));
  assert.ok(shortPhoto.grid.y < tallPhoto.grid.y);
  assert.ok(shortPhoto.grid.h > tallPhoto.grid.h);
  assert.ok(Math.abs((shortPhoto.grid.y + shortPhoto.grid.h) - (tallPhoto.grid.y + tallPhoto.grid.h)) < 0.001);
  assert.ok(shortPhoto.grid.h >= paper.h * 0.3);
});
