/* store.js — library persistence (localStorage) + slide building. */
(function (global) {
  'use strict';

  const KEY = 'worshipSlides.v1';

  const DEFAULT_THEME = {
    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    fontWeight: 700,
    textColor: '#ffffff',
    bgType: 'gradient',
    bgColor: '#0b1020',
    bgColor2: '#1b2a4a',
    bgImage: '',
    bgMediaId: null,       // points at an item in the IndexedDB media library
    bgFit: 'cover',
    bgDim: 35,
    bgBlur: 0,

    // translucent scrim panel behind the lyrics — how dark text stays
    // readable over a bright photo without washing the photo out
    panelOn: false,
    panelColor: '#ffffff',
    panelOpacity: 55,
    panelBlur: 0,
    panelPadX: 5,
    panelPadY: 3.5,
    panelRadius: 0,
    panelWidth: 'fit',     // 'fit' hugs the text, 'band' is a fixed-width strip
    panelBandWidth: 88,
    align: 'center',
    vAlign: 'center',
    uppercase: false,
    lineHeight: 1.22,
    maxFontSize: 7.4,      // % of slide width
    avoidWrap: true,       // shrink rather than wrap a lyric line, within reason
    letterSpacing: 0,
    shadow: 55,
    outline: 0,
    padding: 7,            // % of slide width
    // what goes up before the service starts
    logoMediaId: null,
    logoImage: '',
    logoScale: 42,              // % of the slide width
    countdownNote: 'Welcome',
    countdownDoneText: 'Welcome',

    showLabel: false,      // show "Verse 1" on the output slide
    showFooter: true,      // CCLI footer
  };

  const DEFAULT_STORE = {
    version: 1,
    songs: {},
    setlists: {},
    trash: {},                 // deleted songs, held before they are really gone
    activeSetlistId: null,
    settings: {
      theme: Object.assign({}, DEFAULT_THEME),
      defaultSlideLines: 4,
      ccliLicense: '',
      showStageNotes: true,
    },
  };

  let state = null;
  const listeners = [];

  function load() {
    if (state) return state;
    let parsed = null;
    try {
      const raw = global.localStorage ? global.localStorage.getItem(KEY) : null;
      if (raw) parsed = JSON.parse(raw);
    } catch (e) { parsed = null; }

    state = migrate(parsed);
    if (!Object.keys(state.setlists).length) {
      const sl = newSetlist('Sunday Service');
      state.setlists[sl.id] = sl;
      state.activeSetlistId = sl.id;
    }
    return state;
  }

  function migrate(parsed) {
    const s = Object.assign({}, DEFAULT_STORE, parsed || {});
    s.songs = s.songs || {};
    s.setlists = s.setlists || {};
    s.trash = s.trash || {};
    s.settings = Object.assign({}, DEFAULT_STORE.settings, s.settings || {});
    s.settings.theme = Object.assign({}, DEFAULT_THEME, s.settings.theme || {});
    return s;
  }

  let saveTimer = null;
  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        global.localStorage.setItem(KEY, JSON.stringify(state));
      } catch (e) {
        console.warn('Could not save library:', e);
        if (global.WS_UI && global.WS_UI.toast) {
          global.WS_UI.toast('Could not save to this browser’s storage. Export a backup to be safe.', 'warn');
        }
      }
    }, 150);
  }

  function emit() { save(); listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } }); }
  function subscribe(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }

  /* ---------- songs ---------- */

  function newSetlist(name) {
    return { id: SongParse.uid('set'), name: name || 'New Set', date: new Date().toISOString().slice(0, 10), items: [] };
  }

  function songFromParsed(p) {
    const now = Date.now();
    return {
      id: SongParse.uid('song'),
      kind: p.kind || 'song',          // 'song' | 'scripture' | 'announcement'
      reference: p.reference || '',    // scripture only: "John 3:16 (NIV)"
      title: p.title || 'Untitled Song',
      authors: p.authors || '',
      copyright: p.copyright || '',
      ccliNumber: p.ccliNumber || '',
      key: p.key || '',
      tempo: p.tempo || '',
      notes: '',
      sections: p.sections || [],
      // an explicit arrangement (a shared song) wins, then a parsed running
      // order, then simply the order the sections appeared in
      arrangement: (p.arrangement && p.arrangement.length ? p.arrangement.slice()
                   : p.order && p.order.length ? p.order
                   : (p.sections || []).map((s) => s.id)),
      slideLines: p.slideLines || null,   // null => use global default
      themeOverride: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  function addSong(parsed) {
    const song = songFromParsed(parsed);
    state.songs[song.id] = song;
    if (parsed.licenseNumber && !state.settings.ccliLicense) state.settings.ccliLicense = parsed.licenseNumber;
    emit();
    return song;
  }

  function updateSong(id, patch) {
    const song = state.songs[id];
    if (!song) return null;
    Object.assign(song, patch, { updatedAt: Date.now() });
    emit();
    return song;
  }

  /* Deleting puts a song in the trash and remembers where it was in each
     service order, so restoring brings back more than the lyrics. */
  function deleteSong(id) {
    const song = state.songs[id];
    if (!song) return null;

    const placements = [];
    Object.values(state.setlists).forEach((sl) => {
      sl.items.forEach((it, index) => {
        if (it.songId === id) placements.push({ setlistId: sl.id, index: index, item: it });
      });
      sl.items = sl.items.filter((it) => it.songId !== id);
    });

    state.trash[id] = { song: song, placements: placements, deletedAt: Date.now() };
    delete state.songs[id];
    emit();
    return state.trash[id];
  }

  /* Put a trashed song back, into the same spots in the same services. */
  function restoreSong(id) {
    const entry = state.trash[id];
    if (!entry) return null;
    state.songs[id] = entry.song;
    (entry.placements || []).forEach((p) => {
      const sl = state.setlists[p.setlistId];
      if (!sl) return;
      if (sl.items.some((it) => it.songId === id)) return;
      sl.items.splice(Math.min(p.index, sl.items.length), 0, p.item);
    });
    delete state.trash[id];
    emit();
    return entry.song;
  }

  function trashList() {
    return Object.values(load().trash || {})
      .slice()
      .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  }

  function purgeFromTrash(id) {
    delete state.trash[id];
    emit();
  }

  function emptyTrash() {
    state.trash = {};
    emit();
  }

  /* Re-parse edited lyric text, keeping the arrangement where section identity survives. */
  function applyLyricEdit(song, text) {
    const parsed = SongParse.parseText(text);
    const oldByKey = {};
    (song.sections || []).forEach((s) => { oldByKey[s.type + ':' + (s.number || 1)] = s.id; });

    const sections = parsed.sections.map((s) => {
      const key = s.type + ':' + (s.number || 1);
      if (oldByKey[key]) s.id = oldByKey[key];
      return s;
    });
    const validIds = {};
    sections.forEach((s) => { validIds[s.id] = true; });

    let arrangement = (song.arrangement || []).filter((id) => validIds[id]);
    const used = {};
    arrangement.forEach((id) => { used[id] = true; });
    // Append only sections that are genuinely new. A section the user removed
    // from the arrangement on purpose must not reappear on every edit.
    const knownBefore = {};
    (song.sections || []).forEach((s) => { knownBefore[s.id] = true; });
    sections.forEach((s) => { if (!used[s.id] && !knownBefore[s.id]) arrangement.push(s.id); });
    if (!arrangement.length) arrangement = sections.map((s) => s.id);

    return updateSong(song.id, { sections, arrangement });
  }

  /* ---------- setlists ---------- */

  function activeSetlist() {
    const s = load();
    let sl = s.setlists[s.activeSetlistId];
    if (!sl) { sl = Object.values(s.setlists)[0]; s.activeSetlistId = sl ? sl.id : null; }
    return sl || null;
  }

  function addSetlist(name) {
    const sl = newSetlist(name);
    state.setlists[sl.id] = sl;
    state.activeSetlistId = sl.id;
    emit();
    return sl;
  }

  function addToSetlist(songId, setlistId) {
    const sl = state.setlists[setlistId] || activeSetlist();
    if (!sl) return;
    if (!sl.items.some((it) => it.songId === songId)) {
      sl.items.push({ id: SongParse.uid('item'), type: 'song', songId });
      emit();
    }
  }

  function removeFromSetlist(itemId) {
    const sl = activeSetlist();
    if (!sl) return;
    sl.items = sl.items.filter((it) => it.id !== itemId);
    emit();
  }

  /* Move an item to an arbitrary position, for dragging. */
  function reorderSetlist(from, to) {
    const sl = activeSetlist();
    if (!sl) return;
    if (from < 0 || to < 0 || from >= sl.items.length || to >= sl.items.length) return;
    const [item] = sl.items.splice(from, 1);
    sl.items.splice(to, 0, item);
    emit();
  }

  function moveSetlistItem(itemId, delta) {
    const sl = activeSetlist();
    if (!sl) return;
    const i = sl.items.findIndex((it) => it.id === itemId);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= sl.items.length) return;
    const [it] = sl.items.splice(i, 1);
    sl.items.splice(j, 0, it);
    emit();
  }

  /* ---------- settings ---------- */

  function setTheme(patch) {
    Object.assign(state.settings.theme, patch);
    emit();
  }
  function setSettings(patch) {
    Object.assign(state.settings, patch);
    emit();
  }
  function themeFor(song) {
    const base = state.settings.theme;
    return song && song.themeOverride ? Object.assign({}, base, song.themeOverride) : base;
  }

  /* ---------- slide building ---------- */

  function chunkLines(lines, perSlide) {
    const n = Math.max(1, perSlide | 0);
    const out = [];
    for (let i = 0; i < lines.length; i += n) out.push(lines.slice(i, i + n));
    // A single line stranded on the last slide looks wrong, so even the last
    // two out instead of merging them. Merging pushed a slide to n+1 lines,
    // which quietly broke the setting: "4 lines" could put 5 on screen.
    if (out.length > 1 && out[out.length - 1].length === 1) {
      const last = out.pop();
      const prev = out.pop();
      const merged = prev.concat(last);
      const half = Math.ceil(merged.length / 2);
      out.push(merged.slice(0, half));
      out.push(merged.slice(half));
    }
    return out;
  }

  function buildSlides(song, settings) {
    if (!song) return [];

    // Prose was already divided into slide-sized pieces when it was parsed —
    // by word count and at sentence boundaries, which lines-per-slide cannot
    // do. Re-chunking it here would undo that.
    if (song.kind === 'scripture' || song.kind === 'announcement') {
      return (song.arrangement && song.arrangement.length
        ? song.arrangement
        : (song.sections || []).map((x) => x.id))
        .map((sid, i) => {
          const sec = (song.sections || []).filter((x) => x.id === sid)[0];
          if (!sec) return null;
          return {
            id: song.id + ':' + i,
            songId: song.id,
            sectionId: sec.id,
            sectionType: sec.type || song.kind,
            label: song.kind === 'scripture'
              ? (sec.number ? 'v' + sec.number : (song.reference || 'Scripture'))
              : (song.title || 'Announcement'),
            reference: song.reference || '',
            partOf: 1,
            part: 1,
            lines: sec.lines,
          };
        })
        .filter(Boolean);
    }

    const per = song.slideLines || (settings || state.settings).defaultSlideLines || 4;
    const byId = {};
    (song.sections || []).forEach((s) => { byId[s.id] = s; });

    const slides = [];
    (song.arrangement && song.arrangement.length ? song.arrangement : (song.sections || []).map((s) => s.id))
      .forEach((sid, arrIndex) => {
        const sec = byId[sid];
        if (!sec) return;
        const chunks = chunkLines(sec.lines, per);
        chunks.forEach((lines, idx) => {
          slides.push({
            id: song.id + ':' + arrIndex + ':' + idx,
            songId: song.id,
            sectionId: sec.id,
            sectionType: sec.type,
            label: SongParse.sectionName(sec),
            code: SongParse.sectionCode(sec),
            partOf: chunks.length,
            part: idx + 1,
            lines,
          });
        });
      });
    return slides;
  }

  /* ---------- import / export ---------- */

  function exportJson() {
    return JSON.stringify({ exportedAt: new Date().toISOString(), data: state }, null, 2);
  }

  function importJson(text, mode) {
    const parsed = JSON.parse(text);
    const incoming = migrate(parsed && parsed.data ? parsed.data : parsed);
    if (mode === 'replace') {
      state = incoming;
    } else {
      Object.values(incoming.songs || {}).forEach((song) => {
        const dupe = Object.values(state.songs).find((s) =>
          s.title.toLowerCase() === String(song.title || '').toLowerCase());
        if (!dupe) state.songs[song.id] = song;
      });
      Object.values(incoming.setlists || {}).forEach((sl) => {
        if (!state.setlists[sl.id]) state.setlists[sl.id] = sl;
      });
    }
    emit();
    return state;
  }

  global.Store = {
    load, subscribe, emit,
    get state() { return load(); },
    get settings() { return load().settings; },
    songs: () => Object.values(load().songs),
    song: (id) => load().songs[id],
    addSong, updateSong, deleteSong, applyLyricEdit,
    restoreSong, trashList, purgeFromTrash, emptyTrash,
    activeSetlist, addSetlist, addToSetlist, removeFromSetlist, moveSetlistItem, reorderSetlist,
    setTheme, setSettings, themeFor, DEFAULT_THEME,
    buildSlides, exportJson, importJson,
  };
})(window);
