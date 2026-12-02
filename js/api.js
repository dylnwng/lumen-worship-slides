/* api.js — the client half of the backend.

   Everything that touches the server goes through here, so the rest of the
   app never has to know whether there is one. When Lumen is served by
   server.py the library lives in SQLite and is shared by every device that
   can reach it; on a static host there is no server, `available` stays false,
   and the app falls back to browser storage on its own. */
(function (global) {
  'use strict';

  const state = {
    available: false,
    passcodeRequired: false,
    signedIn: false,
    lastError: '',
  };

  function base() {
    // relative, so a subfolder deployment works unchanged
    return 'api/';
  }

  function request(path, options) {
    const opts = Object.assign({ credentials: 'same-origin' }, options || {});
    return fetch(base() + path, opts).then((res) => {
      if (res.status === 401) {
        state.signedIn = false;
        const err = new Error('passcode required');
        err.needsPasscode = true;
        throw err;
      }
      if (!res.ok) {
        return res.text().then((t) => {
          let msg = t;
          try { msg = JSON.parse(t).error || t; } catch (e) { /* plain text */ }
          const err = new Error(msg || ('HTTP ' + res.status));
          err.status = res.status;
          throw err;
        });
      }
      const type = res.headers.get('content-type') || '';
      return type.indexOf('json') >= 0 ? res.json() : res.text();
    });
  }

  function getJson(path) { return request(path, { cache: 'no-store' }); }

  function postJson(path, body) {
    return request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  function del(path) { return request(path, { method: 'DELETE' }); }

  /* ---------- discovery ---------- */

  /* Is a Lumen backend behind this page, and may we talk to it? */
  function probe() {
    return getJson('auth').then((info) => {
      state.available = true;
      state.passcodeRequired = !!info.passcodeRequired;
      state.signedIn = !!info.signedIn;
      return state;
    }).catch(() => {
      state.available = false;
      state.signedIn = false;
      return state;
    });
  }

  function signIn(passcode, label) {
    return postJson('auth/login', { passcode: passcode, label: label || '' })
      .then((r) => { state.signedIn = true; return r; });
  }

  function signOut() {
    return postJson('auth/logout', {}).then((r) => { state.signedIn = false; return r; });
  }

  function setPasscode(passcode) {
    return postJson('auth/passcode', { passcode: passcode })
      .then((r) => { state.passcodeRequired = !!r.passcodeRequired; return r; });
  }

  /* ---------- library ---------- */

  function fetchLibrary() { return getJson('library'); }
  function saveSong(song) { return postJson('songs', song); }
  function saveSongs(songs) { return postJson('songs', { songs: songs }); }
  function removeSong(id) { return del('songs/' + encodeURIComponent(id)); }
  function saveSetlist(sl) { return postJson('setlists', sl); }
  function removeSetlist(id) { return del('setlists/' + encodeURIComponent(id)); }
  function saveSettings(settings) { return postJson('settings', { settings: settings }); }

  /* ---------- media ---------- */

  /* Sends the file as raw bytes with its details in headers. Base64 inside
     JSON would inflate a 40 MB video by a third and cost a copy at each end. */
  function uploadMedia(file, info) {
    const meta = info || {};
    const headers = {
      'Content-Type': file.type || 'application/octet-stream',
      'X-Media-Type': file.type || 'application/octet-stream',
      'X-Media-Name': encodeHeader(file.name || 'background'),
      'X-Media-Width': String(meta.width || 0),
      'X-Media-Height': String(meta.height || 0),
    };
    if (meta.thumb) headers['X-Media-Thumb'] = meta.thumb;
    return request('media', { method: 'POST', headers: headers, body: file });
  }

  /* Header values must be latin-1; song titles are not. */
  function encodeHeader(s) {
    return String(s).replace(/[^\x20-\x7E]/g, '_').replace(/[\r\n]/g, '');
  }

  function listMedia() { return getJson('media').then((r) => r.media || []); }
  function removeMedia(id) { return del('media/' + encodeURIComponent(id)); }
  function mediaUrl(id) { return base() + 'media/' + encodeURIComponent(id) + '/file'; }

  global.Api = {
    state, probe, signIn, signOut, setPasscode,
    fetchLibrary, saveSong, saveSongs, removeSong,
    saveSetlist, removeSetlist, saveSettings,
    uploadMedia, listMedia, removeMedia, mediaUrl,
  };
})(window);
