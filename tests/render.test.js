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
