// 本地持久化：照片 Blob 进 IndexedDB，配置 / 关键日期进 localStorage。
// 没有网络请求；清空浏览器数据会一起清掉，这是产品说明里写清楚的取舍。

import { DB_NAME, DB_VERSION, PHOTO_STORE, STORAGE_KEY } from './config.js';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('这个浏览器不支持 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE)) {
        db.createObjectStore(PHOTO_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(PHOTO_STORE, mode);
    const store = t.objectStore(PHOTO_STORE);
    let result;
    try {
      result = fn(store);
    } catch (err) {
      reject(err);
      return;
    }
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error || new Error('IndexedDB 操作失败'));
    t.onabort = () => reject(t.error || new Error('IndexedDB 操作中止'));
  }));
}

export async function readPhotos() {
  const entries = await new Promise((resolve, reject) => {
    openDB().then((db) => {
      const t = db.transaction(PHOTO_STORE, 'readonly');
      const store = t.objectStore(PHOTO_STORE);
      const out = [];
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) { resolve(out); return; }
        out.push({ month: Number(cursor.key), value: cursor.value });
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    }).catch(reject);
  });
  return entries;
}

export async function putPhoto(month, blob, meta = {}) {
  await tx('readwrite', (store) => store.put({ blob, name: meta.name || '', w: meta.w || 0, h: meta.h || 0, addedAt: Date.now() }, month));
}

export async function removePhoto(month) {
  await tx('readwrite', (store) => store.delete(month));
}

export async function clearPhotos() {
  await tx('readwrite', (store) => store.clear());
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

export function saveSettings(value) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    return true;
  } catch (err) {
    // 配额满 / 隐私模式禁写：不打断使用，只在控制台留一条
    console.warn('配置没能写进 localStorage：', err);
    return false;
  }
}
