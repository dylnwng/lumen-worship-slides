/* sync.js — keeps the library in step with the backend.

   The browser copy stays the working copy: it is synchronous, instant, and
   there when the network is not. The server is the shared copy of record.
   On open we take the server's version; after that every change is pushed
   a moment later, and again as the window closes.

   With no backend (a statically hosted copy) everything here quietly stands
   down and the app runs on browser storage alone. */
(function (global) {
  'use strict';

  const state = {
    available: false,
    signedIn: false,
    lastSaved: 0,
    saving: false,
    dirty: false,
    error: '',
  };

  let timer = null;
  let lastPushed = '';
  const deletedOnServer = {};   // ids we have already told the server about

  function canSync() {
    return global.location.protocol.indexOf('http') === 0 && typeof global.Api !== 'undefined';
  }

  /* ---------- pulling ---------- */

  function adopt(payload) {
    if (!payload) return false;
    const songs = payload.songs || [];
    const setlists = payload.setlists || [];
    const settings = payload.settings || {};

    const store = Store.state;
    const songMap = {};
    songs.forEach((s) => { songMap[s.id] = s; });

    const setMap = {};
    setlists.forEach((sl) => { setMap[sl.id] = sl; });

    // The server is authoritative on open. Anything created offline in this
    // browser since is kept, then pushed back up on the next save.
    Object.values(store.songs || {}).forEach((local) => {
      if (!songMap[local.id]) songMap[local.id] = local;
    });
    Object.values(store.setlists || {}).forEach((local) => {
      if (!setMap[local.id]) setMap[local.id] = local;
    });

    store.songs = songMap;
    store.setlists = setMap;
    if (settings && Object.keys(settings).length) {
      store.settings = Object.assign({}, store.settings, settings);
      if (settings.theme) store.settings.theme = Object.assign({}, Store.DEFAULT_THEME, settings.theme);
    }
    if (!store.setlists[store.activeSetlistId]) {
      const first = Object.keys(store.setlists)[0];
      store.activeSetlistId = first || null;
    }
    Store.emit();
    return true;
  }

  /* A restored song must be forgotten here, or the next push would delete it
     all over again. */
  function forgetDeletion(id) { delete deletedOnServer[id]; }

  function pull() {
    return Api.fetchLibrary().then((payload) => {
      const changed = adopt(payload);
      lastPushed = snapshot();
      // the trash is shared too, so a song deleted on one machine can be
      // restored from another
      return fetchTrash().then(() => ({ songs: (payload.songs || []).length, changed: changed }));
    });
  }

  function fetchTrash() {
    return fetch('api/trash', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (!d || !Array.isArray(d.trash)) return;
        const store = Store.state;
        d.trash.forEach((item) => {
          if (item.kind !== 'song') return;
          if (store.songs[item.id]) return;             // live copy wins
          if (store.trash[item.id]) return;             // keep local placements
          store.trash[item.id] = {
            song: item,
            placements: [],
            deletedAt: item.deletedAt || Date.now(),
          };
        });
        Store.emit();
      })
      .catch(() => {});
  }

  /* ---------- pushing ---------- */

  function snapshot() {
    const s = Store.state;
    return JSON.stringify({
      songs: Object.values(s.songs || {}),
      setlists: Object.values(s.setlists || {}),
      settings: s.settings,
    });
  }

  function push(force) {
    if (!state.available || !state.signedIn) return Promise.resolve(false);

    const now = snapshot();
    if (!force && now === lastPushed) return Promise.resolve(false);
    if (state.saving && !force) { state.dirty = true; return Promise.resolve(false); }

    state.saving = true;
    const s = Store.state;
    const payload = JSON.parse(now);

    // Only newly trashed items. Re-sending every deletion on every save
    // would also undo a restore someone made on another machine.
    const newlyTrashed = Object.keys(Store.state.trash || {})
      .filter((id) => !deletedOnServer[id]);
    newlyTrashed.forEach((id) => { deletedOnServer[id] = true; });

    return Promise.all([
      Api.saveSongs(payload.songs),
      Promise.all(newlyTrashed.map((id) => Api.removeSong(id).catch(() => null))),
      Promise.all(payload.setlists.map((sl) => Api.saveSetlist(sl))),
      Api.saveSettings(payload.settings),
    ]).then(() => {
      state.saving = false;
      state.lastSaved = Date.now();
      state.error = '';
      lastPushed = now;
      if (state.dirty) { state.dirty = false; return push(true); }
      return true;
    }).catch((e) => {
      state.saving = false;
      state.error = String(e.message || e);
      if (e.needsPasscode) state.signedIn = false;
      console.warn('Library sync failed:', e);
      return false;
    });
  }

  function scheduleSave() {
    if (!state.available || !state.signedIn) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; push(false); }, 700);
  }

  /* On the way out there is no time for a round trip, so hand the bytes to
     the browser to deliver after the page is gone. */
  function flush() {
    if (!state.available || !state.signedIn) return;
    if (timer) { clearTimeout(timer); timer = null; }
    if (snapshot() === lastPushed) return;
    const body = JSON.stringify({ data: {
      songs: Store.state.songs,
      setlists: Store.state.setlists,
      settings: Store.state.settings,
    } });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('api/library', new Blob([body], { type: 'application/json' }));
        return;
      }
    } catch (e) { /* fall through */ }
    try {
      fetch('api/library', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: body, keepalive: true, credentials: 'same-origin',
      });
    } catch (e) { /* nothing more we can do */ }
  }

  /* ---------- live update ---------- */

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
    const poll = setInterval(() => {
      fetch('api/version', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (!d || !d.v) { if (++misses >= 2) clearInterval(poll); return; }
          misses = 0;
          if (known === null) { known = d.v; return; }
          if (d.v === known) return;
          known = d.v;
          onUpdate();
        })
        .catch(() => { if (++misses >= 2) clearInterval(poll); });
    }, 2000);
  }

  /* ---------- boot ---------- */

  function init() {
    watchVersion();
    if (!canSync()) return Promise.resolve({ available: false });

    return Api.probe().then((info) => {
      state.available = info.available;
      state.signedIn = info.signedIn;
      if (!info.available) return { available: false };
      if (!info.signedIn) return { available: true, needsPasscode: true };

      return pull().then((r) => {
        Store.subscribe(scheduleSave);
        global.addEventListener('pagehide', flush);
        global.addEventListener('beforeunload', flush);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') flush();
        });
        return { available: true, signedIn: true, songs: r.songs };
      });
    });
  }

  /* Called after a successful passcode entry. */
  function start() {
    state.signedIn = true;
    return pull().then((r) => {
      Store.subscribe(scheduleSave);
      global.addEventListener('pagehide', flush);
      global.addEventListener('beforeunload', flush);
      return r;
    });
  }

  global.Sync = { init, start, push, flush, pull, state, forgetDeletion };
})(window);
