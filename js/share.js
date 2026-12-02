/* share.js — hand a song or a whole service to someone else as a link.

   The payload is gzipped and packed into the URL fragment, which never leaves
   the recipient's browser (fragments aren't sent to servers). No backend, no
   account, nothing uploaded. Big libraries still use the JSON backup instead. */
(function (global) {
  'use strict';

  const PREFIX = '#s=';

  /* ---------- base64url ---------- */

  function bytesToB64url(bytes) {
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlToBytes(s) {
    const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  const canCompress = typeof global.CompressionStream !== 'undefined' &&
                      typeof global.DecompressionStream !== 'undefined';

  function encode(obj) {
    const json = JSON.stringify(obj);
    if (!canCompress) {
      return Promise.resolve('u' + bytesToB64url(new TextEncoder().encode(json)));
    }
    const stream = new Blob([json]).stream().pipeThrough(new global.CompressionStream('gzip'));
    return new Response(stream).arrayBuffer()
      .then((buf) => 'z' + bytesToB64url(new Uint8Array(buf)));
  }

  function decode(token) {
    const kind = token[0];
    const body = b64urlToBytes(token.slice(1));
    if (kind === 'u') return Promise.resolve(JSON.parse(new TextDecoder().decode(body)));
    if (kind !== 'z') return Promise.reject(new Error('Unrecognised share link'));
    if (!canCompress) return Promise.reject(new Error('This browser cannot read compressed links'));
    const stream = new Blob([body]).stream().pipeThrough(new global.DecompressionStream('gzip'));
    return new Response(stream).text().then((t) => JSON.parse(t));
  }

  /* ---------- payloads ---------- */

  /* Only the song itself travels — no theme, no media, nothing personal. */
  function packSong(song) {
    return {
      // kind and reference make a scripture reading what it is; without them
      // it arrives at the other end as an ordinary song
      kind: song.kind || 'song',
      reference: song.reference || '',
      title: song.title, authors: song.authors, copyright: song.copyright,
      ccliNumber: song.ccliNumber, key: song.key, tempo: song.tempo,
      sections: (song.sections || []).map((s) => ({
        id: s.id, type: s.type, number: s.number, letter: s.letter, single: s.single, lines: s.lines,
      })),
      arrangement: song.arrangement || [],
      slideLines: song.slideLines || null,
    };
  }

  function linkForSong(song) {
    return encode({ v: 1, kind: 'song', song: packSong(song) }).then(buildUrl);
  }

  function linkForSetlist(setlist, songsById) {
    const songs = (setlist.items || [])
      .map((it) => songsById[it.songId])
      .filter(Boolean)
      .map(packSong);
    return encode({ v: 1, kind: 'set', name: setlist.name, songs }).then(buildUrl);
  }

  function buildUrl(token) {
    const base = global.location.href.split('#')[0];
    return base + PREFIX + token;
  }

  /* ---------- reading an incoming link ---------- */

  function pendingFromUrl() {
    const hash = global.location.hash || '';
    if (hash.indexOf(PREFIX) !== 0) return null;
    return hash.slice(PREFIX.length);
  }

  function clearUrl() {
    try {
      global.history.replaceState(null, '', global.location.pathname + global.location.search);
    } catch (e) {
      global.location.hash = '';
    }
  }

  global.Share = { encode, decode, linkForSong, linkForSetlist, pendingFromUrl, clearUrl, packSong };
})(window);
