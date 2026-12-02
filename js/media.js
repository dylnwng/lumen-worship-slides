/* media.js — background photos and looping videos.

   Two homes, chosen at startup:

     server  Lumen is served by server.py, so media goes in the database and
             every device and both output windows fetch it by URL. This is
             what makes a background you added on the office laptop appear on
             the one running the service.

     browser No backend (a statically hosted copy). Media is kept in this
             browser's IndexedDB. It works, but it stays on this machine —
             localStorage could never hold it, which is why IndexedDB is here.

   Callers do not need to know which: add, list, remove and ensure behave the
   same either way. */
(function (global) {
  'use strict';

  const DB_NAME = 'lumenMedia';
  const DB_VERSION = 1;
  const STORE = 'media';

  let mode = 'browser';            // becomes 'server' when a backend answers
  let dbPromise = null;
  let unavailable = false;

  const cache = {};                // id -> { url, type, name }
  const pending = {};
  const missing = {};              // ids we looked for and did not find
  let serverIndex = null;          // id -> record, once listed

  /* ---------- IndexedDB (browser mode) ---------- */

  function openDb() {
    if (unavailable) return Promise.reject(new Error('IndexedDB unavailable'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let req;
      try {
        req = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        unavailable = true; reject(e); return;
      }
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { unavailable = true; reject(req.error); };
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
    return dbPromise;
  }

  function tx(m) {
    return openDb().then((d) => d.transaction(STORE, m).objectStore(STORE));
  }

  function isAvailable() {
    if (mode === 'server') return true;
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
          resolve({ thumb: c.toDataURL('image/jpeg', 0.72), width: img.width, height: img.height });
        } catch (e) {
          resolve({ thumb: '', width: img.width || 0, height: img.height || 0 });
        }
        URL.revokeObjectURL(url);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve({ thumb: '', width: 0, height: 0 }); };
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
      v.muted = true; v.playsInline = true; v.preload = 'metadata';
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
          finish({ thumb: c.toDataURL('image/jpeg', 0.72), width: v.videoWidth, height: v.videoHeight });
        } catch (e) {
          finish({ thumb: '', width: v.videoWidth || 0, height: v.videoHeight || 0 });
        }
      };
      v.onerror = () => finish({ thumb: '', width: 0, height: 0 });
      setTimeout(() => finish({ thumb: '', width: 0, height: 0 }), 8000);
      v.src = url;
    });
  }

  function describe(file) {
    return (/^video\//.test(file.type) ? thumbFromVideo : thumbFromImage)(file);
  }

  /* ---------- public API ---------- */

  function useServer(on) {
    mode = on ? 'server' : 'browser';
    serverIndex = null;
    Object.keys(missing).forEach((k) => { delete missing[k]; });
    Object.keys(cache).forEach((k) => {
      if (cache[k] && cache[k].url && cache[k].url.indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(cache[k].url); } catch (e) {}
      }
      delete cache[k];
    });
  }

  function normalise(rec) {
    return {
      id: rec.id,
      name: rec.name,
      type: rec.type || rec.kind || 'image',
      thumb: rec.thumb || '',
      w: rec.width || rec.w || 0,
      h: rec.height || rec.h || 0,
      addedAt: rec.created_at || rec.addedAt || 0,
    };
  }

  function add(file) {
    const kind = /^video\//.test(file.type) ? 'video' : 'image';

    if (mode === 'server') {
      return describe(file).then((info) =>
        global.Api.uploadMedia(file, info).then((r) => {
          const rec = normalise({
            id: r.id, name: file.name || 'background', kind: kind,
            thumb: info.thumb, width: info.width, height: info.height,
          });
          if (serverIndex) serverIndex[rec.id] = rec;
          delete missing[rec.id];
          cache[rec.id] = { url: global.Api.mediaUrl(rec.id), type: kind, name: rec.name };
          return rec;
        }));
    }

    return describe(file).then((info) => {
      const record = {
        id: uid(),
        name: file.name || (kind === 'video' ? 'Video' : 'Image'),
        type: kind,
        mime: file.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
        blob: file,
        thumb: info.thumb,
        w: info.width,
        h: info.height,
        addedAt: Date.now(),
      };
      return tx('readwrite').then((store) => new Promise((resolve, reject) => {
        const req = store.add(record);
        req.onsuccess = () => resolve(normalise(record));
        req.onerror = () => reject(req.error);
      }));
    });
  }

  function list() {
    if (mode === 'server') {
      return global.Api.listMedia().then((items) => {
        const out = items.map(normalise);
        serverIndex = {};
        out.forEach((r) => { serverIndex[r.id] = r; });
        return out;
      }).catch(() => []);
    }
    return tx('readonly').then((store) => new Promise((resolve, reject) => {
      const out = [];
      const req = store.openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { out.sort((a, b) => b.addedAt - a.addedAt); resolve(out); return; }
        out.push(normalise(cur.value));
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    })).catch(() => []);
  }

  function get(id) {
    if (mode === 'server') {
      return Promise.resolve(serverIndex ? serverIndex[id] || null : null);
    }
    return tx('readonly').then((store) => new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    }));
  }

  function remove(id) {
    if (cache[id]) {
      if (cache[id].url && cache[id].url.indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(cache[id].url); } catch (e) {}
      }
      delete cache[id];
    }
    if (mode === 'server') {
      if (serverIndex) delete serverIndex[id];
      return global.Api.removeMedia(id);
    }
    return tx('readwrite').then((store) => new Promise((resolve, reject) => {
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    }));
  }

  /* What the renderer calls. Returns { url, type } at once when known, or
     null while it loads, firing `media:ready` when it is there. */
  function ensure(id) {
    if (!id) return null;
    if (cache[id]) return cache[id];

    // A background that has been deleted — on another machine, say, while a
    // song here still points at it. Without this the renderer asks, the
    // lookup fires media:ready, the renderer draws again and asks again:
    // measured at roughly 290 requests a second, for as long as that slide
    // is on screen.
    if (missing[id]) return null;

    if (mode === 'server') {
      // The URL is predictable, so the only unknown is whether it is a video.
      if (serverIndex) {
        if (serverIndex[id]) {
          cache[id] = {
            url: global.Api.mediaUrl(id),
            type: serverIndex[id].type,
            name: serverIndex[id].name,
          };
          return cache[id];
        }
        missing[id] = true;        // the library is loaded and it is not in it
        return null;
      }
      if (!pending.__list) {
        pending.__list = true;
        list().then(() => {
          delete pending.__list;
          global.dispatchEvent(new CustomEvent('media:ready', { detail: { id: id } }));
        }).catch(() => { delete pending.__list; });
      }
      return null;
    }

    if (pending[id] || !isAvailable()) return null;
    pending[id] = true;
    get(id).then((record) => {
      delete pending[id];
      if (!record || !record.blob) { missing[id] = true; return; }
      cache[id] = {
        url: URL.createObjectURL(record.blob),
        type: record.type,
        name: record.name,
      };
      global.dispatchEvent(new CustomEvent('media:ready', { detail: { id: id } }));
    }).catch(() => { delete pending[id]; missing[id] = true; });
    return null;
  }

  function estimateUsage() {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve(null);
    return navigator.storage.estimate().then((e) => ({ usage: e.usage, quota: e.quota })).catch(() => null);
  }

  global.Media = {
    add, list, get, remove, ensure, isAvailable, estimateUsage, useServer,
    get mode() { return mode; },
  };
})(window);
