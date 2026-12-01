/* media.js — background images and video loops, stored in IndexedDB.
   localStorage tops out around 5 MB, which a single photo blows past, so
   media lives here as Blobs and the theme only keeps an id.

   Both windows (operator and output) open their own connection and resolve
   their own object URLs, so nothing depends on the other window staying alive. */
(function (global) {
  'use strict';

  const DB_NAME = 'lumenMedia';
  const DB_VERSION = 1;
  const STORE = 'media';

  let dbPromise = null;
  let unavailable = false;

  const cache = {};        // id -> { url, type, name }
  const pending = {};      // id -> true while loading

  function openDb() {
    if (unavailable) return Promise.reject(new Error('IndexedDB unavailable'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let req;
      try {
        req = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        unavailable = true;
        reject(e);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { unavailable = true; reject(req.error); };
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
    return dbPromise;
  }

  function tx(mode) {
    return openDb().then((db) => db.transaction(STORE, mode).objectStore(STORE));
  }

  function isAvailable() {
    if (unavailable) return false;
    try { return !!global.indexedDB; } catch (e) { return false; }
  }

  function uid() {
    return 'm_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  /* ---------- thumbnails ---------- */

  function thumbFromImage(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const w = 320;
          const h = Math.max(1, Math.round(img.height * (w / img.width)));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve({ thumb: c.toDataURL('image/jpeg', 0.72), w: img.width, h: img.height });
        } catch (e) {
          resolve({ thumb: '', w: img.width || 0, h: img.height || 0 });
        }
        URL.revokeObjectURL(url);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve({ thumb: '', w: 0, h: 0 }); };
      img.src = url;
    });
  }

  function thumbFromVideo(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      let done = false;
      const finish = (data) => {
        if (done) return;
        done = true;
        URL.revokeObjectURL(url);
        resolve(data);
      };
      v.muted = true;
      v.playsInline = true;
      v.preload = 'metadata';
      v.onloadeddata = () => {
        try { v.currentTime = Math.min(0.5, (v.duration || 1) / 3); } catch (e) { /* ignore */ }
      };
      v.onseeked = () => {
        try {
          const w = 320;
          const h = Math.max(1, Math.round(v.videoHeight * (w / v.videoWidth)));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(v, 0, 0, w, h);
          finish({ thumb: c.toDataURL('image/jpeg', 0.72), w: v.videoWidth, h: v.videoHeight });
        } catch (e) {
          finish({ thumb: '', w: v.videoWidth || 0, h: v.videoHeight || 0 });
        }
      };
      v.onerror = () => finish({ thumb: '', w: 0, h: 0 });
      setTimeout(() => finish({ thumb: '', w: 0, h: 0 }), 6000);
      v.src = url;
    });
  }

  /* ---------- public API ---------- */

  function add(file) {
    const type = /^video\//.test(file.type) ? 'video' : 'image';
    const maker = type === 'video' ? thumbFromVideo : thumbFromImage;
    return maker(file).then((info) => {
      const record = {
        id: uid(),
        name: file.name || (type === 'video' ? 'Video' : 'Image'),
        type,
        mime: file.type || (type === 'video' ? 'video/mp4' : 'image/jpeg'),
        blob: file,
        thumb: info.thumb,
        w: info.w,
        h: info.h,
        addedAt: Date.now(),
      };
      return tx('readwrite').then((store) => new Promise((resolve, reject) => {
        const req = store.add(record);
        req.onsuccess = () => resolve(record);
        req.onerror = () => reject(req.error);
      }));
    });
  }

  function list() {
    return tx('readonly').then((store) => new Promise((resolve, reject) => {
      const out = [];
      const req = store.openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) {
          out.sort((a, b) => b.addedAt - a.addedAt);
          resolve(out);
          return;
        }
        const r = cur.value;
        out.push({ id: r.id, name: r.name, type: r.type, thumb: r.thumb, w: r.w, h: r.h, addedAt: r.addedAt });
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    })).catch(() => []);
  }

  function get(id) {
    return tx('readonly').then((store) => new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    }));
  }

  function remove(id) {
    if (cache[id]) {
      try { URL.revokeObjectURL(cache[id].url); } catch (e) {}
      delete cache[id];
    }
    return tx('readwrite').then((store) => new Promise((resolve, reject) => {
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    }));
  }

  /* Synchronous-ish accessor for the renderer: returns the cached
     { url, type } immediately, or null while it loads. When a load finishes it
     fires `media:ready` on window so the caller can draw again. */
  function ensure(id) {
    if (!id) return null;
    if (cache[id]) return cache[id];
    if (pending[id] || !isAvailable()) return null;
    pending[id] = true;
    get(id).then((record) => {
      delete pending[id];
      if (!record) return;
      cache[id] = {
        url: URL.createObjectURL(record.blob),
        type: record.type,
        name: record.name,
      };
      global.dispatchEvent(new CustomEvent('media:ready', { detail: { id } }));
    }).catch(() => { delete pending[id]; });
    return null;
  }

  function estimateUsage() {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve(null);
    return navigator.storage.estimate().then((e) => ({ usage: e.usage, quota: e.quota })).catch(() => null);
  }

  global.Media = { add, list, get, remove, ensure, isAvailable, estimateUsage };
})(window);
