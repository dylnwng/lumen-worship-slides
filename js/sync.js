/* sync.js — keep the library on disk as well as in the browser.

   localStorage belongs to one browser on one machine and vanishes when
   someone clears site data. When the app is served by server.py there is a
   real file behind it (data/library.json), so the library survives a cleared
   browser, moves with the folder, and can be backed up like any other file.

   Browser storage stays the primary copy — it is synchronous and always
   there — and the file is kept in step behind it. */
(function (global) {
  'use strict';

  const ENDPOINT = 'api/library';
  const state = { available: false, lastSaved: 0, saving: false, dirty: false, error: '' };
  let timer = null;

  function canSync() {
    return global.location.protocol.indexOf('http') === 0;
  }

  /* Is a Lumen server (rather than a plain static host) behind this page? */
  function probe() {
    if (!canSync()) return Promise.resolve(null);
    return fetch(ENDPOINT, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { state.available = !!data; return data; })
      .catch(() => { state.available = false; return null; });
  }

  function save(force) {
    if (!state.available) return Promise.resolve(false);
    if (state.saving && !force) { state.dirty = true; return Promise.resolve(false); }
    state.saving = true;
    const body = Store.exportJson();
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body,
    }).then((res) => {
      state.saving = false;
      if (!res.ok) throw new Error('save failed: ' + res.status);
      state.lastSaved = Date.now();
      state.error = '';
      if (state.dirty) { state.dirty = false; return save(true); }
      return true;
    }).catch((e) => {
      state.saving = false;
      state.error = String(e.message || e);
      console.warn('Library sync failed:', e);
      return false;
    });
  }

  function scheduleSave() {
    if (!state.available) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; save(false); }, 700);
  }

  /* On the way out there is no time for a normal request, so hand the bytes
     to the browser to deliver after the page is gone. */
  function flush() {
    if (!state.available) return;
    if (timer) { clearTimeout(timer); timer = null; }
    const body = Store.exportJson();
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
        return;
      }
    } catch (e) { /* fall through */ }
    try {
      fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
    } catch (e) { /* nothing more we can do */ }
  }

  /* Decide between what the file holds and what this browser holds. */
  function adopt(fileData) {
    if (!fileData || !fileData.data) return false;
    const incoming = fileData.data;
    const incomingSongs = Object.keys(incoming.songs || {}).length;
    const localSongs = Store.songs().length;

    // Nothing here yet: take the file as-is. This is the normal path on a new
    // browser, a new machine, or after someone clears their site data.
    if (localSongs === 0 && incomingSongs > 0) {
      Store.importJson(JSON.stringify(fileData), 'replace');
      return true;
    }
    // Both have songs: merge rather than clobber either side.
    if (incomingSongs > 0) {
      Store.importJson(JSON.stringify(fileData), 'merge');
      return true;
    }
    return false;
  }

  /* ---------- live update ---------- */

  /* Poll the server's file stamp so an edit refreshes the window by itself.
     Never reload out from under a service: if a slide is live or the output
     screen is open, offer the reload instead of taking it. */
  function onUpdate() {
    const presenting = global.Present &&
      (global.Present.live.index >= 0 || global.Present.live.outputOpen || global.Present.live.stageOpen);
    if (!presenting) { global.location.reload(); return; }
    if (document.getElementById('wsUpdateBar')) return;

    const bar = document.createElement('div');
    bar.id = 'wsUpdateBar';
    bar.className = 'update-bar';
    bar.innerHTML = '<span>A newer version is ready.</span>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Reload now';
    btn.addEventListener('click', () => global.location.reload());
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'ghost';
    dismiss.textContent = 'After the service';
    dismiss.addEventListener('click', () => bar.remove());
    bar.appendChild(btn);
    bar.appendChild(dismiss);
    document.body.appendChild(bar);
  }

  function watchVersion() {
    if (!canSync()) return;
    let known = null;
    let misses = 0;
    // A hosted copy has no Lumen server behind it, so give up quickly rather
    // than asking a web host for a file that will never be there.
    const timer = setInterval(() => {
      fetch('api/version', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (!d || !d.v) {
            if (++misses >= 2) clearInterval(timer);
            return;
          }
          misses = 0;
          if (known === null) { known = d.v; return; }
          if (d.v === known) return;
          known = d.v;
          onUpdate();
        })
        .catch(() => { if (++misses >= 2) clearInterval(timer); });
    }, 2000);
  }

  function init() {
    watchVersion();
    return probe().then((data) => {
      if (!state.available) return { available: false, adopted: false };
      const adopted = adopt(data);

      Store.subscribe(scheduleSave);
      global.addEventListener('pagehide', flush);
      global.addEventListener('beforeunload', flush);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      });

      // write once at startup so a brand-new install gets its file
      scheduleSave();
      return { available: true, adopted: adopted };
    });
  }

  global.Sync = { init, save, flush, state, probe };
})(window);
