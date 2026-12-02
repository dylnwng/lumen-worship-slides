/* app.js — operator console wiring. */
(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = SlideRender.esc;

  let selectedSongId = null;
  let librarySearchTerm = '';
  let addKind = 'song';
  let previewTicker = null;
  const defaultAddHint = 'Tip: paste the whole SongSelect text — author, copyright and CCLI number are picked up too.';

  /* ---------- toasts ---------- */

  function toast(message, kind, action) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = message;
    if (action && action.label) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { el.remove(); action.run(); });
      el.appendChild(btn);
    }
    $('toastWrap').appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .25s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 280);
    }, kind === 'err' ? 5200 : 2700);
  }

  /* ---------- modals ---------- */

  function openModal(id) {
    $(id).hidden = false;
    const focusable = $(id).querySelector('input, textarea, select, button');
    if (focusable) setTimeout(() => focusable.focus(), 30);
    if (id === 'modalSettings') { renderLooks(); renderSceneGrid(); renderMediaGrid(); renderLogoGrid(); renderSettingsPreview(); }
    if (id === 'modalTrash') renderTrash();
  }
  function closeModal(id) { $(id).hidden = true; }
  function anyModalOpen() { return !!document.querySelector('.modal:not([hidden])'); }
  function closeAllModals() { document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; }); }

  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (closer) { closeModal(closer.closest('.modal').id); return; }
    const modal = e.target.classList && e.target.classList.contains('modal') ? e.target : null;
    if (modal) closeModal(modal.id);
  });

  /* ---------- rendering: library + setlist ---------- */

  function kindTag(song) {
    if (!song || !song.kind || song.kind === 'song') return '';
    const label = song.kind === 'scripture' ? 'Word' : 'Notice';
    return '<span class="kind-tag ' + song.kind + '">' + label + '</span>';
  }

  function songSubtitle(song) {
    if (song.kind === 'scripture') return song.reference || 'Scripture reading';
    if (song.kind === 'announcement') return 'Announcement';
    const bits = [];
    if (song.authors) bits.push(song.authors);
    if (song.ccliNumber) bits.push('#' + song.ccliNumber);
    return bits.join(' · ');
  }

  function matchesSearch(song, term) {
    if (!term) return true;
    const t = term.toLowerCase();
    if (song.title.toLowerCase().includes(t)) return true;
    if ((song.authors || '').toLowerCase().includes(t)) return true;
    if ((song.ccliNumber || '').includes(t)) return true;
    return (song.sections || []).some((s) => s.lines.join(' ').toLowerCase().includes(t));
  }

  function renderLibrary() {
    const list = $('library');
    const songs = Store.songs()
      .filter((s) => matchesSearch(s, librarySearchTerm))
      .sort((a, b) => a.title.localeCompare(b.title));

    $('libCount').textContent = Store.songs().length ? '(' + Store.songs().length + ')' : '';

    if (!songs.length) {
      list.innerHTML = '<li class="tiny" style="cursor:default;padding:10px 8px">' +
        (Store.songs().length ? 'No match.' : 'Library is empty — add a song to begin.') + '</li>';
      return;
    }

    list.innerHTML = songs.map((song) => (
      '<li data-song="' + song.id + '" class="' + (song.id === selectedSongId ? 'active' : '') + '">' +
        '<div class="item-main">' +
          '<div class="item-title">' + kindTag(song) + esc(song.title) + '</div>' +
          '<div class="item-sub">' + esc(songSubtitle(song)) + '</div>' +
        '</div>' +
        '<div class="item-tools">' +
          '<button class="icon-btn" data-act="addset" title="Add to service">+</button>' +
        '</div>' +
      '</li>'
    )).join('');
  }

  function renderSetlist() {
    const sl = Store.activeSetlist();
    const sel = $('setlistSelect');
    const sets = Object.values(Store.state.setlists);
    sel.innerHTML = sets.map((s) =>
      '<option value="' + s.id + '"' + (sl && s.id === sl.id ? ' selected' : '') + '>' + esc(s.name) + '</option>'
    ).join('');

    const list = $('setlist');
    if (!sl || !sl.items.length) {
      list.innerHTML = '';
      $('setlistHint').hidden = false;
      return;
    }
    $('setlistHint').hidden = true;

    list.innerHTML = sl.items.map((item, i) => {
      const song = Store.song(item.songId);
      if (!song) return '';
      const isLive = Present.live.songId === song.id;
      return '<li data-item="' + item.id + '" data-song="' + song.id + '" class="' +
          (isLive ? 'playing' : (song.id === selectedSongId ? 'active' : '')) + '">' +
          '<span class="grip" title="Drag to reorder">\u2807</span>' +
          '<span class="seq">' + (i + 1) + '</span>' +
          '<div class="item-main">' +
            '<div class="item-title">' + esc(song.title) + '</div>' +
            '<div class="item-sub">' + esc(song.key ? 'Key ' + song.key : songSubtitle(song)) + '</div>' +
          '</div>' +
          '<div class="item-tools">' +
            '<button class="icon-btn" data-act="up" title="Move up">↑</button>' +
            '<button class="icon-btn" data-act="down" title="Move down">↓</button>' +
            '<button class="icon-btn" data-act="rm" title="Remove">✕</button>' +
          '</div>' +
        '</li>';
    }).join('');
  }

  /* ---------- rendering: song head, arrangement, grid ---------- */

  function selectedSong() { return selectedSongId ? Store.song(selectedSongId) : null; }

  function renderSongHead() {
    const song = selectedSong();
    $('songTitle').textContent = song ? song.title : 'No song selected';
    const bits = [];
    if (song) {
      if (song.authors) bits.push(song.authors);
      if (song.key) bits.push('Key ' + song.key);
      if (song.ccliNumber) bits.push('CCLI #' + song.ccliNumber);
      if (song.copyright) bits.push(song.copyright.replace(/^©?\s*/, '© '));
    }
    // separate facts, spaced apart, rather than one string joined by dots
    $('songMeta').innerHTML = bits.map((b) => '<span>' + esc(b) + '</span>').join('');
    $('btnEditSong').disabled = !song;
    $('btnShareSong').disabled = !song;
    $('btnSongLook').disabled = !song;
    $('btnSongLook').classList.toggle('on', !!(song && song.themeOverride));
    $('btnAddToSet').disabled = !song;
    $('linesPerSlide').value = song && song.slideLines ? String(song.slideLines) : '';
  }

  function chipColor(type) { return 'var(--t-' + type + ', var(--muted))'; }

  function renderArrangement() {
    const song = selectedSong();
    const chips = $('arrChips');
    const add = $('arrAdd');
    if (!song) { chips.innerHTML = ''; add.innerHTML = ''; return; }

    const byId = {};
    (song.sections || []).forEach((s) => { byId[s.id] = s; });

    chips.innerHTML = (song.arrangement || []).map((sid, i) => {
      const sec = byId[sid];
      if (!sec) return '';
      return '<span class="chip" data-pos="' + i + '" data-sec="' + sid + '" ' +
        'style="--chip:' + chipColor(sec.type) + '" title="Drag to reorder">' +
        esc(SongParse.sectionCode(sec)) + '<span class="x" data-act="rmchip">×</span></span>';
    }).join('');

    add.innerHTML = '<span class="tiny" style="margin-right:2px">add</span>' +
      (song.sections || []).map((sec) =>
        '<span class="chip ghost" data-add="' + sec.id + '" style="--chip:' + chipColor(sec.type) + '" ' +
        'title="' + esc(SongParse.sectionName(sec)) + '">' + esc(SongParse.sectionCode(sec)) + '</span>'
      ).join('');
  }

  function renderGrid() {
    const song = selectedSong();
    const grid = $('slideGrid');

    if (!song) {
      grid.innerHTML = '';
      grid.appendChild(emptyStateNode());
      return;
    }

    const slides = Store.buildSlides(song, Store.settings);
    if (!slides.length) {
      grid.innerHTML = '<div class="empty-state"><h3>No slides</h3>' +
        '<p>This song has no sections in its arrangement. Add some from the arrangement bar, or edit the lyrics.</p></div>';
      return;
    }

    const isLiveSong = Present.live.songId === song.id;
    let lastSection = null;
    const html = [];

    slides.forEach((slide, i) => {
      if (slide.sectionId !== lastSection) {
        html.push('<div class="section-break">' +
          '<span class="sec-dot" style="--chip:' + chipColor(slide.sectionType) + '"></span>' +
          '<span>' + esc(slide.label) + '</span><i></i></div>');
        lastSection = slide.sectionId;
      }
      const cls = ['slide-card'];
      if (isLiveSong && i === Present.live.index) cls.push('live');
      else if (isLiveSong && i === Present.live.index + 1) cls.push('next');
      // The divider above already names the section, so the card only adds
      // what the divider cannot: which part of it this is, and its number.
      html.push(
        '<div class="' + cls.join(' ') + '" data-index="' + i + '">' +
          '<div class="slide-card-head">' +
            (slide.partOf > 1 ? 'Part ' + slide.part + ' of ' + slide.partOf : '') +
            '<span class="idx">' + (i + 1) + '</span>' +
          '</div>' +
          '<div class="slide-16x9"></div>' +
        '</div>'
      );
    });
    grid.innerHTML = html.join('');

    const theme = Store.themeFor(song);
    const boxes = grid.querySelectorAll('.slide-card');
    requestAnimationFrame(() => {
      boxes.forEach((card) => {
        const idx = parseInt(card.dataset.index, 10);
        SlideRender.renderSlide(card.querySelector('.slide-16x9'), {
          slide: slides[idx], theme, song, settings: Store.settings, mode: 'normal',
        });
      });
    });
  }

  function emptyStateNode() {
    const d = document.createElement('div');
    d.className = 'empty-state';
    d.innerHTML = '<h3>Nothing loaded yet</h3>' +
      '<p>Paste lyrics, or drop a ChordPro / text file downloaded from SongSelect anywhere on this window.</p>' +
      '<div class="empty-actions">' +
        '<button class="btn primary" id="btnAddSong2">Paste lyrics</button>' +
        '<button class="btn" id="btnSample">Load a sample song</button>' +
      '</div>';
    d.querySelector('#btnAddSong2').addEventListener('click', () => openModal('modalAdd'));
    d.querySelector('#btnSample').addEventListener('click', loadSample);
    return d;
  }

  /* ---------- rendering: previews ---------- */

  function renderPreviews() {
    const song = Present.live.songId ? Store.song(Present.live.songId) : null;
    const theme = Store.themeFor(song);
    const cur = Present.currentSlide();
    const nxt = Present.nextSlide();

    SlideRender.renderSlide($('livePreview'), {
      slide: cur, theme, song, settings: Store.settings, mode: Present.live.mode,
      countdownTo: Present.live.countdownTo,
      countdownNote: Store.settings.theme.countdownNote,
    });

    // the preview has to tick too, or the operator cannot see the clock move
    if (Present.live.mode === 'countdown') {
      if (!previewTicker) previewTicker = setInterval(renderPreviews, 400);
    } else if (previewTicker) {
      clearInterval(previewTicker);
      previewTicker = null;
    }
    SlideRender.renderSlide($('nextPreview'), {
      slide: nxt, theme, song, settings: Store.settings, mode: 'normal',
    });

    $('liveLabel').textContent = cur
      ? cur.label + (cur.partOf > 1 ? ' (' + cur.part + '/' + cur.partOf + ')' : '') +
        '  ·  ' + (Present.live.index + 1) + '/' + Present.live.slides.length
      : Present.live.mode === 'black' ? 'Black'
      : Present.live.mode === 'clear' ? 'Text cleared'
      : Present.live.mode === 'logo' ? 'Logo'
      : Present.live.mode === 'countdown' ? 'Countdown'
      : '—';
    $('nextLabel').textContent = nxt ? nxt.label : (Present.live.slides.length ? 'End of song' : '—');

    $('btnBlack').classList.toggle('on', Present.live.mode === 'black');
    $('btnClear').classList.toggle('on', Present.live.mode === 'clear');
    $('btnLogo').classList.toggle('on', Present.live.mode === 'logo');
    $('btnCountdown').textContent = Present.live.mode === 'countdown' ? 'Stop' : 'Start';
    $('countdownRow').classList.toggle('on', Present.live.mode === 'countdown');
    $('btnPrev').disabled = !Present.live.slides.length;
    $('btnNext').disabled = !Present.live.slides.length;

    const open = Present.live.outputOpen;
    const pill = $('livePill');
    pill.className = 'pill' + (open && cur && Present.live.mode === 'normal' ? ' live' : '');
    pill.textContent = !open ? 'Output closed'
      : Present.live.mode === 'black' ? 'Output black'
      : Present.live.mode === 'logo' ? 'Logo slide'
      : Present.live.mode === 'countdown' ? 'Counting down'
      : Present.live.mode === 'clear' ? 'Background only'
      : cur ? 'LIVE' : 'Output ready';
    $('btnOpenOutput').textContent = open ? 'Close output screen' : 'Open output screen';
    $('btnOpenStage').textContent = Present.live.stageOpen ? 'Close stage display' : 'Stage display';
    $('autoOn').checked = Present.live.auto.on;
    $('autoSeconds').value = Present.live.auto.seconds;
    $('autoOn').closest('.auto-row').classList.toggle('on', Present.live.auto.on);
  }

  function renderSettingsPreview() {
    if ($('modalSettings').hidden) return;
    const song = selectedSong() || Present.live.songId && Store.song(Present.live.songId) || null;
    const slides = song ? Store.buildSlides(song, Store.settings) : [];
    const demo = slides[0] || { lines: ['Amazing grace how sweet the sound', 'That saved a wretch like me'], label: 'Verse 1' };
    SlideRender.renderSlide($('settingsPreview'), {
      slide: demo, theme: Store.themeFor(song),
      song: song || { title: 'Sample', authors: 'John Newton', copyright: 'Public Domain', ccliNumber: '22025' },
      settings: Store.settings, mode: 'normal',
    });
  }

  function renderListen() {
    const st = Listen.state;
    const box = $('listenBox');
    box.classList.toggle('on', st.on);
    $('btnListen').textContent = st.on ? 'Stop' : 'Listen';
    $('btnListen').classList.toggle('primary', st.on);

    const pct = Math.round(Math.min(1, st.confidence / 0.7) * 100);
    const fill = $('listenFill');
    fill.style.width = st.on ? pct + '%' : '0';
    fill.classList.toggle('low', st.confidence < 0.42);

    $('listenStatus').textContent = st.error ? st.error
      : st.on ? (st.matchIndex >= 0 ? 'on ' + (st.matchIndex + 1) : 'listening…')
      : 'follows the singing';
    $('listenHeard').textContent = st.on && st.lastHeard ? '“' + st.lastHeard + '”' : '';
    $('listenAuto').checked = st.autoAdvance;

    // mark the slide it thinks is coming
    document.querySelectorAll('.slide-card.heard').forEach((el) => el.classList.remove('heard'));
    if (st.on && st.matchIndex >= 0 && Present.live.songId === selectedSongId) {
      const card = document.querySelector('.slide-card[data-index="' + st.matchIndex + '"]');
      if (card) card.classList.add('heard');
    }
  }

  function renderAll() {
    renderLibrary();
    renderSetlist();
    renderSongHead();
    renderArrangement();
    renderGrid();
    renderPreviews();
    renderSettingsPreview();
    syncQuickTheme();
    renderListen();
    const btn = $('btnUndo');
    if (btn) {
      btn.disabled = !Undo.canUndo();
      const next = Undo.peek();
      btn.title = next ? 'Undo ' + next.label + '  (⌘Z)' : 'Nothing to undo';
    }
  }

  /* ---------- selection / going live ---------- */

  function selectSong(id, alsoLoadLive) {
    selectedSongId = id;
    const song = Store.song(id);
    if (alsoLoadLive && song) Present.load(song, -1);
    renderAll();
  }

  function goLive(index) {
    const song = selectedSong();
    if (!song) return;
    if (Present.live.songId !== song.id) Present.load(song, index);
    else Present.go(index);
    if (!Present.isOutputOpen()) {
      toast('Slide is live — open the output screen to show it.', 'warn');
    }
  }

  function advanceToNextSongInSet() {
    const sl = Store.activeSetlist();
    if (!sl || !sl.items.length || !Present.live.songId) return;
    const i = sl.items.findIndex((it) => it.songId === Present.live.songId);
    if (i < 0 || i + 1 >= sl.items.length) { toast('End of the service order.'); return; }
    const nextSong = Store.song(sl.items[i + 1].songId);
    if (!nextSong) return;
    selectedSongId = nextSong.id;
    Present.load(nextSong, 0);
    renderAll();
    toast('Now on: ' + nextSong.title);
  }

  /* ---------- importing ---------- */

  function addFromText(text, filename, titleOverride) {
    if (!text || !text.trim()) { toast('Nothing to import.', 'err'); return null; }
    const parsed = SongParse.parseSong(text, filename);
    if (!parsed.sections.length) { toast('Could not find any lyrics in that.', 'err'); return null; }
    if (titleOverride && titleOverride.trim()) parsed.title = titleOverride.trim();
    const song = Store.addSong(parsed);
    const sectionCount = parsed.sections.length;
    toast('Added “' + song.title + '” — ' + sectionCount + ' section' + (sectionCount === 1 ? '' : 's') + ' detected.', 'ok');
    selectSong(song.id, false);
    return song;
  }

  function readFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let added = 0;
    let pending = files.length;

    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        if (/\.json$/i.test(file.name) && /"songs"\s*:/.test(text.slice(0, 2000))) {
          try { Store.importJson(text, 'merge'); toast('Library backup merged.', 'ok'); }
          catch (e) { toast('That JSON file is not a Lumen backup.', 'err'); }
        } else if (addFromText(text, file.name)) {
          added++;
        }
        if (--pending === 0 && added > 1) toast(added + ' songs imported.', 'ok');
      };
      reader.onerror = () => {
        toast('Could not read ' + file.name, 'err');
        pending--;
      };
      reader.readAsText(file);
    });
  }

  const SAMPLE = [
    'Amazing Grace (My Chains Are Gone)',
    '',
    'Verse 1',
    'Amazing grace how sweet the sound',
    'That saved a wretch like me',
    'I once was lost, but now am found',
    'Was blind but now I see',
    '',
    'Verse 2',
    "'Twas grace that taught my heart to fear",
    'And grace my fears relieved',
    'How precious did that grace appear',
    'The hour I first believed',
    '',
    'Chorus',
    'My chains are gone, I\'ve been set free',
    'My God, my Savior has ransomed me',
    'And like a flood His mercy reigns',
    'Unending love, amazing grace',
    '',
    'Verse 3',
    'The Lord has promised good to me',
    'His word my hope secures',
    'He will my shield and portion be',
    'As long as life endures',
    '',
    'Bridge',
    'The earth shall soon dissolve like snow',
    'The sun forbear to shine',
    'But God who called me here below',
    'Will be forever mine',
    '',
    'CCLI Song # 4768151',
    'Chris Tomlin | John Newton | Louie Giglio',
    '© 2006 sixsteps Music | Vamos Publishing | worshiptogether.com songs',
    'For use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com',
  ].join('\n');

  function loadSample() {
    const song = addFromText(SAMPLE, 'sample.txt');
    if (song) {
      // a realistic arrangement: V1 C V2 C B C
      const byType = {};
      song.sections.forEach((s) => { byType[s.type + (s.number || 1)] = s.id; });
      const order = ['verse1', 'chorus1', 'verse2', 'chorus1', 'bridge1', 'chorus1', 'chorus1']
        .map((k) => byType[k]).filter(Boolean);
      if (order.length) Store.updateSong(song.id, { arrangement: order });
      Store.addToSetlist(song.id, null);
      renderAll();
    }
  }

  /* ---------- adding scripture and announcements ---------- */

  /* Tells you what the parser made of what you pasted, before you commit. */
  function updateAddHintNow() {
    const v = $('pasteArea').value;
    const hint = $('addHint');
    if (!v.trim()) { hint.textContent = defaultAddHint; return; }

    if (addKind === 'scripture') {
      const p = Scripture.parsePassage(v, { reference: $('addReference').value.trim() });
      if (!p.sections.length) { hint.textContent = 'No passage text found yet.'; return; }
      const verses = p.sections.filter((x) => x.number).length;
      hint.textContent = (p.reference || 'Passage') + '  ·  ' + p.sections.length +
        ' slide' + (p.sections.length === 1 ? '' : 's') +
        (verses ? '  ·  ' + verses + ' verse' + (verses === 1 ? '' : 's') : '');
      return;
    }

    if (addKind === 'announcement') {
      const p = Scripture.parseAnnouncement($('addTitle').value.trim(), v, {});
      hint.textContent = p.sections.length + ' slide' + (p.sections.length === 1 ? '' : 's') + '.';
      return;
    }

    const p = SongParse.parseSong(v, null);
    if (!p.sections.length) { hint.textContent = 'No lyrics detected yet.'; return; }
    const title = ($('addTitle').value.trim() || p.title);
    const parts = ['Detected: “' + title + '”', p.sections.map((x) => SongParse.sectionCode(x)).join(' ')];
    if (p.ccliNumber) parts.push('CCLI #' + p.ccliNumber);
    hint.textContent = parts.join('  ·  ');
  }

  function setAddKind(kind) {
    addKind = kind;
    document.querySelectorAll('#kindSwitch .kind-btn').forEach((b) => {
      b.classList.toggle('on', b.dataset.kind === kind);
    });
    $('addRefWrap').hidden = kind !== 'scripture';
    $('addWordsWrap').hidden = kind === 'song';
    $('ssQuery').closest('.songselect-strip').hidden = kind !== 'song';

    const heading = { song: 'Add a song', scripture: 'Add a scripture reading', announcement: 'Add an announcement' };
    $('addHeading').textContent = heading[kind] || 'Add a song';

    const pasteLabel = {
      song: 'Paste lyrics (section labels like “Verse 1”, “Chorus”, “Bridge” are detected automatically)',
      scripture: 'Paste the passage — verse numbers and the reference are picked out for you',
      announcement: 'What should it say? A blank line starts a new slide.',
    };
    // keep the label's own <input>/<select> children; only the text changes
    const label = $('pasteLabel');
    if (label.firstChild && label.firstChild.nodeType === 3) label.firstChild.nodeValue = pasteLabel[kind] + ' ';

    const area = $('pasteArea');
    if (kind === 'scripture') {
      area.placeholder = 'John 3:16-17 (NIV)\n\n16 For God so loved the world that he gave his one and only Son…\n17 For God did not send his Son into the world to condemn the world…';
      $('addTitle').placeholder = 'e.g. Call to worship — leave blank to use the reference';
    } else if (kind === 'announcement') {
      area.placeholder = 'Youth group meets Thursday at 7pm in the hall.\n\nBring a friend.';
      $('addTitle').placeholder = 'e.g. Youth group';
    } else {
      area.placeholder = 'Verse 1\nAmazing grace how sweet the sound\nThat saved a wretch like me\n\nChorus\nMy chains are gone, I\'ve been set free\n…';
      $('addTitle').placeholder = 'e.g. How Great Is Our God';
    }
    updateAddHintNow();
  }

  function addScripture() {
    const text = $('pasteArea').value;
    const words = parseInt($('addWords').value, 10) || 30;
    const parsed = Scripture.parsePassage(text, {
      reference: $('addReference').value.trim(),
      wordsPerSlide: words,
    });
    if (!parsed.sections.length) { toast('No passage text found to put on slides.', 'err'); return null; }

    const song = Store.addSong({
      kind: 'scripture',
      reference: parsed.reference,
      title: $('addTitle').value.trim() || parsed.reference || 'Scripture',
      sections: parsed.sections,
      arrangement: parsed.sections.map((x) => x.id),
    });
    toast('Added ' + (parsed.reference || 'the passage') + ' — ' + parsed.sections.length +
          ' slide' + (parsed.sections.length === 1 ? '' : 's') + '.', 'ok');
    selectSong(song.id, false);
    return song;
  }

  function addAnnouncement() {
    const title = $('addTitle').value.trim();
    const words = parseInt($('addWords').value, 10) || 26;
    const parsed = Scripture.parseAnnouncement(title, $('pasteArea').value, { wordsPerSlide: words });
    if (!parsed.sections.length) { toast('Nothing to put on a slide.', 'err'); return null; }

    const song = Store.addSong({
      kind: 'announcement',
      title: title || 'Announcement',
      sections: parsed.sections,
      arrangement: parsed.sections.map((x) => x.id),
    });
    toast('Added “' + (title || 'Announcement') + '”.', 'ok');
    selectSong(song.id, false);
    return song;
  }

  /* ---------- undo ---------- */

  function doUndo() {
    if (!Undo.canUndo()) { toast('Nothing to undo.'); return; }
    const entry = Undo.peek();
    const label = entry ? entry.label : 'that';
    const result = Undo.undo();
    renderAll();
    if (result && result.failed) toast('Could not undo ' + label + '.', 'err');
    else toast('Undid ' + label + '.', 'ok');
  }

  /* ---------- trash ---------- */

  function renderTrash() {
    const list = $('trashList');
    if (!list) return;
    const items = Store.trashList();

    if (!items.length) {
      list.innerHTML = '<li class="tiny" style="padding:14px;cursor:default">' +
        'Nothing in the trash. Deleted songs wait here for 30 days.</li>';
      $('btnEmptyTrash').disabled = true;
      return;
    }
    $('btnEmptyTrash').disabled = false;

    const days = (ms) => {
      const d = Math.floor((Date.now() - ms) / 86400000);
      if (d <= 0) return 'today';
      return d === 1 ? 'yesterday' : d + ' days ago';
    };

    list.innerHTML = items.map((entry) => {
      const song = entry.song || {};
      const left = Math.max(0, 30 - Math.floor((Date.now() - (entry.deletedAt || 0)) / 86400000));
      return '<li data-trash="' + song.id + '">' +
        '<div class="item-main">' +
          '<div class="item-title">' + esc(song.title || 'Untitled') + '</div>' +
          '<div class="item-sub">deleted ' + days(entry.deletedAt || Date.now()) +
            ' · ' + left + ' day' + (left === 1 ? '' : 's') + ' left' +
            ((entry.placements || []).length ? ' · was in ' + entry.placements.length + ' service' + (entry.placements.length === 1 ? '' : 's') : '') +
          '</div>' +
        '</div>' +
        '<div class="item-tools" style="display:flex">' +
          '<button class="btn small" data-act="restore">Restore</button>' +
          '<button class="btn small danger" data-act="purge">Delete forever</button>' +
        '</div>' +
      '</li>';
    }).join('');
  }

  /* ---------- per-song look ---------- */

  /* The theme system has always supported a per-song override; until now
     nothing could set one, so every song shared the global background.
     This pins the current look to the selected song. */
  function toggleSongLook() {
    const song = selectedSong();
    if (!song) return;

    if (song.themeOverride) {
      Store.updateSong(song.id, { themeOverride: null });
      toast('“' + song.title + '” follows the global look again.');
    } else {
      const t = Store.settings.theme;
      Store.updateSong(song.id, {
        themeOverride: {
          bgType: t.bgType, bgColor: t.bgColor, bgColor2: t.bgColor2,
          bgImage: t.bgImage, bgMediaId: t.bgMediaId, bgFit: t.bgFit,
          bgDim: t.bgDim, bgBlur: t.bgBlur,
          panelOn: t.panelOn, panelColor: t.panelColor, panelOpacity: t.panelOpacity,
          panelBlur: t.panelBlur, panelPadX: t.panelPadX, panelPadY: t.panelPadY,
          panelRadius: t.panelRadius, panelWidth: t.panelWidth,
          textColor: t.textColor, fontFamily: t.fontFamily, fontWeight: t.fontWeight,
          lineHeight: t.lineHeight, uppercase: t.uppercase, shadow: t.shadow, outline: t.outline,
        },
      });
      toast('This look is now pinned to “' + song.title + '”. Other songs are unaffected.', 'ok');
    }
    Present.refresh(Store.song(song.id));
    renderAll();
  }

  /* ---------- signing in ---------- */

  function askPasscode() {
    const code = global.prompt('This library is protected.\nEnter the passcode:');
    if (code === null) {
      toast('Working offline — changes stay in this browser until you sign in.', 'warn');
      return;
    }
    Api.signIn(code, navigator.platform || '').then(() => {
      Media.useServer(true);
      return Sync.start();
    }).then(() => {
      const first = Store.songs()[0];
      if (!selectedSongId && first) selectedSongId = first.id;
      renderAll();
      toast('Signed in. Library loaded.', 'ok');
    }).catch((e) => {
      toast(e && /passcode/i.test(String(e.message)) ? 'Wrong passcode.' : 'Could not sign in.', 'err');
    });
  }

  /* ---------- sharing ---------- */

  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && global.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return Promise.reject(new Error('clipboard unavailable'));
  }

  function offerLink(url, label) {
    if (url.length > 60000) {
      toast('That set is too big for a link — use Export backup and send the file instead.', 'err');
      return;
    }
    copyToClipboard(url).then(
      () => toast(label + ' link copied — paste it to whoever needs it.', 'ok'),
      () => {
        // file:// and other insecure contexts have no clipboard access
        global.prompt('Copy this link and send it on:', url);
      }
    );
  }

  function shareSong() {
    const song = selectedSong();
    if (!song) return;
    Share.linkForSong(song).then((url) => offerLink(url, song.title))
      .catch(() => toast('Could not build a share link.', 'err'));
  }

  function shareSetlist() {
    const sl = Store.activeSetlist();
    if (!sl || !sl.items.length) { toast('This service order is empty.', 'warn'); return; }
    Share.linkForSetlist(sl, Store.state.songs).then((url) => offerLink(url, sl.name))
      .catch(() => toast('Could not build a share link.', 'err'));
  }

  /* Someone opened a link we sent them. */
  function consumeShareLink() {
    const token = Share.pendingFromUrl();
    if (!token) return;
    Share.decode(token).then((payload) => {
      Share.clearUrl();
      if (!payload || payload.v !== 1) throw new Error('bad payload');

      if (payload.kind === 'song' && payload.song) {
        const name = payload.song.title || 'this song';
        if (!confirm('Add “' + name + '” to your library?')) return;
        const song = Store.addSong(payload.song);
        selectSong(song.id, false);
        toast('Added “' + song.title + '”.', 'ok');
        return;
      }

      if (payload.kind === 'set' && Array.isArray(payload.songs)) {
        const n = payload.songs.length;
        if (!confirm('Add the service “' + (payload.name || 'Shared set') + '” (' + n + ' song' + (n === 1 ? '' : 's') + ') to your library?')) return;
        const sl = Store.addSetlist(payload.name || 'Shared set');
        payload.songs.forEach((s) => {
          const song = Store.addSong(s);
          Store.addToSetlist(song.id, sl.id);
        });
        renderAll();
        toast('Added ' + n + ' song' + (n === 1 ? '' : 's') + ' and the service order.', 'ok');
        return;
      }
      throw new Error('unknown payload');
    }).catch(() => {
      Share.clearUrl();
      toast('That share link could not be read.', 'err');
    });
  }

  /* ---------- editor ---------- */

  function openEditor() {
    const song = selectedSong();
    if (!song) return;
    $('edTitle').value = song.title || '';
    $('edAuthors').value = song.authors || '';
    $('edCcli').value = song.ccliNumber || '';
    $('edKey').value = song.key || '';
    $('edCopyright').value = song.copyright || '';
    // A reading is prose; showing it with "Scripture 16" headings and then
    // re-parsing it as lyrics destroyed it.
    $('edLyrics').value = song.kind === 'scripture' || song.kind === 'announcement'
      ? (song.sections || []).map((x) => x.lines.join(' ')).join('\n\n')
      : SongParse.sectionsToText(song.sections);
    openModal('modalEdit');
  }

  function saveEditor() {
    const song = selectedSong();
    if (!song) return;
    Undo.recordSongChange('editing “' + song.title + '”', song);
    Store.updateSong(song.id, {
      title: $('edTitle').value.trim() || 'Untitled Song',
      authors: $('edAuthors').value.trim(),
      ccliNumber: $('edCcli').value.replace(/\D/g, ''),
      key: $('edKey').value.trim(),
      copyright: $('edCopyright').value.trim(),
    });
    const text = $('edLyrics').value;
    if (song.kind === 'scripture') {
      const parsed = Scripture.parsePassage(text, { reference: song.reference });
      if (parsed.sections.length) {
        Store.updateSong(song.id, {
          sections: parsed.sections,
          arrangement: parsed.sections.map((x) => x.id),
          reference: parsed.reference || song.reference,
        });
      }
    } else if (song.kind === 'announcement') {
      const parsed = Scripture.parseAnnouncement($('edTitle').value.trim(), text, {});
      if (parsed.sections.length) {
        Store.updateSong(song.id, {
          sections: parsed.sections,
          arrangement: parsed.sections.map((x) => x.id),
        });
      }
    } else {
      Store.applyLyricEdit(Store.song(song.id), text);
    }
    Present.refresh(Store.song(song.id));
    closeModal('modalEdit');
    renderAll();
    toast('Saved.', 'ok');
  }

  /* ---------- settings ---------- */

  const THEME_PRESETS = [
    { bgType: 'gradient', bgColor: '#0b1020', bgColor2: '#1b2a4a' },
    { bgType: 'color', bgColor: '#000000' },
    { bgType: 'gradient', bgColor: '#111827', bgColor2: '#374151' },
    { bgType: 'gradient', bgColor: '#1e1b4b', bgColor2: '#5b21b6' },
    { bgType: 'gradient', bgColor: '#052e2b', bgColor2: '#115e59' },
    { bgType: 'gradient', bgColor: '#3b0764', bgColor2: '#831843' },
    { bgType: 'color', bgColor: '#1c1917' },
    { bgType: 'color', bgColor: '#ffffff' },
  ];

  /* One-click looks. Each applies a coherent set of theme values; the chosen
     background photo is kept, so you can flip looks over the same image. */
  const LOOKS = [
    {
      name: 'Dark gradient',
      swatch: 'linear-gradient(160deg,#0b1020,#1b2a4a)',
      theme: {
        bgType: 'gradient', bgColor: '#0b1020', bgColor2: '#1b2a4a', bgDim: 0, bgBlur: 0,
        textColor: '#ffffff', fontWeight: 700, lineHeight: 1.22, letterSpacing: 0,
        shadow: 55, outline: 0, panelOn: false,
        fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      },
    },
    {
      name: 'Photo + light panel',
      swatch: 'linear-gradient(160deg,#f0a93c,#6b3f12)',
      theme: {
        bgType: 'image', bgDim: 0, bgBlur: 0,
        textColor: '#33423f', fontWeight: 400, lineHeight: 1.38, letterSpacing: 0,
        shadow: 0, outline: 0, uppercase: false,
        panelOn: true, panelColor: '#ffffff', panelOpacity: 62, panelBlur: 3,
        panelPadX: 5, panelPadY: 3.5, panelRadius: 0, panelWidth: 'fit',
        fontFamily: 'Lato, "Helvetica Neue", Helvetica, Arial, sans-serif',
      },
    },
    {
      name: 'Photo + white text',
      swatch: 'linear-gradient(160deg,#6b7280,#111827)',
      theme: {
        bgType: 'image', bgDim: 45, bgBlur: 0,
        textColor: '#ffffff', fontWeight: 700, lineHeight: 1.22,
        shadow: 60, outline: 0, panelOn: false,
        fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      },
    },
    {
      name: 'Plain black',
      swatch: '#000000',
      theme: {
        bgType: 'color', bgColor: '#000000', bgDim: 0, bgBlur: 0,
        textColor: '#ffffff', fontWeight: 700, shadow: 0, outline: 0, panelOn: false,
      },
    },
  ];

  function renderLooks() {
    const row = $('looksRow');
    if (!row) return;
    row.innerHTML = '<span class="tiny">Looks</span>' + LOOKS.map((l, i) =>
      '<button class="look-btn" data-look="' + i + '">' +
        '<span class="look-swatch" style="background:' + l.swatch + '"></span>' + esc(l.name) +
      '</button>').join('');
  }

  function applyLook(i) {
    const look = LOOKS[i];
    if (!look) return;
    Store.setTheme(Object.assign({}, look.theme));

    // A photo look with no photo chosen shows black, which looks broken.
    // Drop in a built-in scene so the look is visible straight away.
    const th = Store.settings.theme;
    let seeded = false;
    if (look.theme.bgType === 'image' && !th.bgMediaId && !th.bgImage) {
      Store.setTheme({ bgImage: Scenes.dataUri('sunrise-forest') });
      seeded = true;
    }

    syncSettingsForm();
    renderSceneGrid();
    renderMediaGrid();
    themeChanged();
    syncQuickTheme();
    toast(look.name + (seeded ? ' applied with a built-in scene — swap it for your own photo any time.' : ' applied.'), 'ok');
  }

  /* ---------- built-in scenes ---------- */

  function renderSceneGrid() {
    const grid = $('sceneGrid');
    if (!grid) return;
    const th = Store.settings.theme;
    grid.innerHTML = Scenes.list().map((s) => {
      const on = !th.bgMediaId && th.bgType === 'image' && th.bgImage === s.uri;
      return '<div class="media-tile' + (on ? ' on' : '') + '" data-scene="' + s.id + '" ' +
        'title="' + esc(s.name) + '" style="background-image:url(&quot;' + s.uri + '&quot;)"></div>';
    }).join('');
  }

  /* ---------- the logo slide ---------- */

  function renderLogoGrid() {
    const grid = $('logoGrid');
    if (!grid) return;
    const th = Store.settings.theme;
    Media.list().then((items) => {
      const pics = items.filter((it) => it.type === 'image');
      grid.innerHTML =
        '<div class="media-tile none' + (!th.logoMediaId && !th.logoImage ? ' on' : '') +
          '" data-logo=""><span>None</span></div>' +
        pics.map((it) => {
          const bg = it.thumb ? 'background-image:url(' + it.thumb + ')' : '';
          return '<div class="media-tile' + (it.id === th.logoMediaId ? ' on' : '') +
            '" data-logo="' + it.id + '" title="' + esc(it.name) + '" style="' + bg + '"></div>';
        }).join('');
      if (!pics.length) {
        grid.innerHTML += '<div class="tiny" style="grid-column:1/-1;padding:8px">' +
          'Add a logo image, or reuse one of your background photos.</div>';
      }
    });
  }

  /* ---------- background media library ---------- */

  function renderMediaGrid() {
    const grid = $('mediaGrid');
    if (!grid) return;

    if (!Media.isAvailable()) {
      grid.innerHTML = '<div class="tiny" style="grid-column:1/-1;padding:10px">' +
        'This browser is blocking local media storage. Run the app from a local server ' +
        '(start.command) rather than opening the file directly, and photos will work.</div>';
      return;
    }

    const cur = Store.settings.theme.bgMediaId;
    const noneOn = !cur && !Store.settings.theme.bgImage;   // a scene counts as a background
    Media.list().then((items) => {
      grid.innerHTML =
        '<div class="media-tile none' + (noneOn ? ' on' : '') + '" data-media=""><span>None</span></div>' +
        items.map((it) => {
          const bg = it.thumb ? 'background-image:url(' + it.thumb + ')' : '';
          return '<div class="media-tile' + (it.id === cur ? ' on' : '') + '" data-media="' + it.id + '" ' +
            'title="' + esc(it.name) + '" style="' + bg + '">' +
            (it.type === 'video' ? '<span class="kind">video</span>' : '') +
            '<button class="del" data-del="' + it.id + '" title="Remove">✕</button>' +
          '</div>';
        }).join('');
    });
  }

  function addMediaFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => /^(image|video)\//.test(f.type));
    if (!files.length) { toast('Pick image or video files.', 'err'); return; }
    if (!Media.isAvailable()) {
      toast('This browser is blocking local media storage — run start.command instead of opening the file directly.', 'err');
      return;
    }
    toast('Adding ' + files.length + ' background' + (files.length === 1 ? '' : 's') + '…');

    files.reduce((chain, file) => chain.then((firstId) =>
      Media.add(file).then((rec) => firstId || rec.id).catch((e) => {
        console.warn('media add failed', e);
        toast('Could not store ' + file.name + (/quota/i.test(String(e)) ? ' — storage is full.' : '.'), 'err');
        return firstId;
      })
    ), Promise.resolve(null)).then((firstId) => {
      if (firstId) {
        Store.setTheme({ bgMediaId: firstId, bgType: 'image' });
        syncSettingsForm();
        themeChanged();
        toast('Background added.', 'ok');
      }
      renderMediaGrid();
    });
  }

  function renderSwatches() {
    const wrap = $('qsSwatches');
    const th = Store.settings.theme;
    wrap.innerHTML = THEME_PRESETS.map((p, i) => {
      const css = p.bgType === 'gradient'
        ? 'linear-gradient(160deg,' + p.bgColor + ',' + p.bgColor2 + ')'
        : p.bgColor;
      const on = th.bgType === p.bgType && th.bgColor === p.bgColor &&
        (p.bgType !== 'gradient' || th.bgColor2 === p.bgColor2);
      return '<span class="swatch' + (on ? ' on' : '') + '" data-preset="' + i + '" style="background:' + css + '"></span>';
    }).join('');
  }

  function syncQuickTheme() {
    const th = Store.settings.theme;
    $('qsSize').value = th.maxFontSize;
    $('qsUpper').checked = !!th.uppercase;
    $('qsLabel').checked = !!th.showLabel;
    $('qsFooter').checked = !!th.showFooter;
    renderSwatches();
  }

  function syncSettingsForm() {
    const th = Store.settings.theme;
    $('stFont').value = th.fontFamily;
    $('stWeight').value = String(th.fontWeight);
    $('stSize').value = th.maxFontSize;
    $('stLineHeight').value = th.lineHeight;
    $('stLetter').value = th.letterSpacing || 0;
    $('stTextColor').value = th.textColor;
    $('stUpper').checked = !!th.uppercase;
    $('stBgType').value = th.bgType;
    $('stBgColor').value = th.bgColor;
    $('stBgColor2').value = th.bgColor2;
    $('stBgImage').value = th.bgImage || '';
    $('stBgDim').value = th.bgDim == null ? 35 : th.bgDim;
    $('stBgFit').value = th.bgFit || 'cover';
    $('stLogoImage').value = th.logoImage && th.logoImage.indexOf('data:') === 0 ? '' : (th.logoImage || '');
    $('stLogoScale').value = th.logoScale == null ? 42 : th.logoScale;
    $('stCountdownNote').value = th.countdownNote == null ? 'Welcome' : th.countdownNote;
    $('stBgBlur').value = th.bgBlur || 0;
    $('stPanelOn').checked = !!th.panelOn;
    $('stPanelColor').value = th.panelColor || '#ffffff';
    $('stPanelOpacity').value = th.panelOpacity == null ? 55 : th.panelOpacity;
    $('stPanelBlur').value = th.panelBlur || 0;
    $('stPanelPadX').value = th.panelPadX == null ? 5 : th.panelPadX;
    $('stPanelPadY').value = th.panelPadY == null ? 3.5 : th.panelPadY;
    $('stPanelRadius').value = th.panelRadius || 0;
    $('stPanelWidth').value = th.panelWidth || 'fit';
    $('stShadow').value = th.shadow;
    $('stOutline').value = th.outline || 0;
    $('stPadding').value = th.padding;
    $('stAlign').value = th.align;
    $('stVAlign').value = th.vAlign;
    $('stShowLabel').checked = !!th.showLabel;
    $('stShowFooter').checked = !!th.showFooter;
    $('stDefaultLines').value = String(Store.settings.defaultSlideLines);
    $('stLicense').value = Store.settings.ccliLicense || '';
    toggleBgFields();
  }

  function toggleBgFields() {
    const t = $('stBgType').value;
    $('stBgColorWrap').style.display = t === 'image' ? 'none' : '';
    $('stBgColor2Wrap').style.display = t === 'gradient' ? '' : 'none';
    // The picture library stays visible whatever the Style box says: hiding it
    // behind "Photo / video" made the backgrounds look missing entirely.
    // Choosing a picture switches the style across for you.
    $('stMediaWrap').style.display = '';
    $('stBgDimWrap').style.display = t === 'image' ? '' : 'none';
    $('stPanelControls').style.display = $('stPanelOn').checked ? '' : 'none';
  }

  function themeChanged() {
    Present.push();
    renderGrid();
    renderPreviews();
    renderSettingsPreview();
    renderSwatches();
  }

  function bindTheme(id, key, transform) {
    const el = $(id);
    const handler = () => {
      const raw = el.type === 'checkbox' ? el.checked : el.value;
      Store.setTheme({ [key]: transform ? transform(raw) : raw });
      themeChanged();
      syncQuickTheme();
    };
    el.addEventListener('input', handler);
    el.addEventListener('change', handler);
  }

  function downloadFile(name, text, type) {
    const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function usageCsv() {
    const rows = [['Title', 'Authors', 'CCLI Song Number', 'Copyright', 'In service orders']];
    const sets = Object.values(Store.state.setlists);
    Store.songs().sort((a, b) => a.title.localeCompare(b.title)).forEach((song) => {
      const used = sets.filter((sl) => sl.items.some((it) => it.songId === song.id))
        .map((sl) => sl.name + (sl.date ? ' (' + sl.date + ')' : '')).join('; ');
      rows.push([song.title, song.authors, song.ccliNumber, song.copyright, used]);
    });
    return rows.map((r) => r.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\n');
  }

  /* ---------- keyboard ---------- */

  function typingInField() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function handleKey(key) {
    if (key === 'ArrowRight' || key === ' ' || key === 'PageDown' || key === 'Spacebar') { Present.next(); return true; }
    if (key === 'ArrowLeft' || key === 'PageUp') { Present.prev(); return true; }
    if (key === 'b' || key === 'B') { Present.setMode('black'); return true; }
    if (key === 'c' || key === 'C') { Present.setMode('clear'); return true; }
    if (key === 'l' || key === 'L') {
      const th = Store.settings.theme;
      if (!th.logoMediaId && !th.logoImage && Present.live.mode !== 'logo') {
        toast('No logo picked yet — choose one under Theme & settings → Logo slide.', 'warn');
      } else {
        Present.setMode('logo');
      }
      return true;
    }
    if (key === 'Home') { Present.go(0); return true; }
    if (key === 'End') { Present.go(Present.live.slides.length - 1); return true; }
    if (/^[1-9]$/.test(key)) {
      const song = selectedSong();
      if (song) {
        if (Present.live.songId !== song.id) Present.load(song, parseInt(key, 10) - 1);
        else Present.go(parseInt(key, 10) - 1);
      }
      return true;
    }
    if (key === 'f' || key === 'F') { toast('Press F on the output window itself for fullscreen.'); return true; }
    return false;
  }

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
      if (typingInField()) return;              // let the text box have its own undo
      e.preventDefault();
      doUndo();
      return;
    }
    if (e.key === 'Escape') {
      if (anyModalOpen()) { closeAllModals(); e.preventDefault(); }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (typingInField()) return;
    if (anyModalOpen()) return;
    if (handleKey(e.key)) e.preventDefault();
  });

  /* ---------- drag & drop files ---------- */

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    dragDepth++;
    $('dropOverlay').hidden = false;
  });
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('dropOverlay').hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('dropOverlay').hidden = true;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      readFiles(e.dataTransfer.files);
    } else if (e.dataTransfer) {
      const text = e.dataTransfer.getData('text/plain');
      if (text) addFromText(text, null);
    }
  });

  /* ---------- event wiring ---------- */

  function wire() {
    // top bar
    $('btnAddSong').addEventListener('click', () => { $('pasteArea').value = ''; openModal('modalAdd'); });
    $('btnImportFile').addEventListener('click', () => $('hiddenFileInput').click());
    $('btnSettings').addEventListener('click', () => { syncSettingsForm(); openModal('modalSettings'); });
    $('btnHelp').addEventListener('click', () => openModal('modalHelp'));
    $('btnOpenOutput').addEventListener('click', () => {
      if (Present.isOutputOpen()) { Present.closeOutput(); return; }
      const r = Present.openOutput();
      if (!r.ok) toast('Your browser blocked the pop-up. Allow pop-ups for this page, then try again.', 'err');
      else if (r.native) toast(Present.live.outputOpen ? 'Output screen on. It goes to the projector by itself.' : 'Output screen off.', 'ok');
      else toast('Output window opened — drag it to the projector and press F.', 'ok');
    });

    const emptyBtn = $('btnAddSong2');
    if (emptyBtn) emptyBtn.addEventListener('click', () => openModal('modalAdd'));
    const sampleBtn = $('btnSample');
    if (sampleBtn) sampleBtn.addEventListener('click', loadSample);

    // add dialog
    $('kindSwitch').addEventListener('click', (e) => {
      const b = e.target.closest('[data-kind]');
      if (b) setAddKind(b.dataset.kind);
    });

    $('btnParseAdd').addEventListener('click', () => {
      const song = addKind === 'scripture' ? addScripture()
                 : addKind === 'announcement' ? addAnnouncement()
                 : addFromText($('pasteArea').value, null, $('addTitle').value);
      if (song) {
        $('pasteArea').value = '';
        $('addTitle').value = '';
        $('addReference').value = '';
        $('addHint').textContent = defaultAddHint;
        closeModal('modalAdd');
      }
    });
    $('btnSongSelectSearch').addEventListener('click', () => {
      const q = $('ssQuery').value.trim();
      const url = q
        ? 'https://songselect.ccli.com/search/results?search=' + encodeURIComponent(q)
        : 'https://songselect.ccli.com/';
      window.open(url, '_blank', 'noopener');
    });
    $('ssQuery').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $('btnSongSelectSearch').click(); }
    });
    // live feedback on what the parser found, as the text arrives
    let hintTimer = null;
    const updateAddHint = () => {
      if (hintTimer) clearTimeout(hintTimer);
      hintTimer = setTimeout(updateAddHintNow, 120);
    };

    $('pasteArea').addEventListener('input', updateAddHint);
    $('pasteArea').addEventListener('paste', () => setTimeout(updateAddHint, 20));
    $('addTitle').addEventListener('input', updateAddHint);
    $('addReference').addEventListener('input', updateAddHint);

    // file inputs
    $('hiddenFileInput').addEventListener('change', (e) => { readFiles(e.target.files); e.target.value = ''; });
    $('hiddenLibInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          Store.importJson(String(r.result), 'merge');
          toast('Backup imported.', 'ok');
          renderAll();
        } catch (err) { toast('That file is not a valid backup.', 'err'); }
      };
      r.readAsText(f);
      e.target.value = '';
    });

    // library + setlist clicks
    $('library').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-song]');
      if (!li) return;
      const id = li.dataset.song;
      if (e.target.closest('[data-act="addset"]')) { Store.addToSetlist(id, null); renderAll(); toast('Added to service order.'); return; }
      selectSong(id, false);
    });
    $('library').addEventListener('dblclick', (e) => {
      const li = e.target.closest('li[data-song]');
      if (li) { selectSong(li.dataset.song, true); Present.go(0); }
    });

    $('setlist').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-item]');
      if (!li) return;
      const act = e.target.closest('[data-act]');
      if (act) {
        const a = act.dataset.act;
        if (a === 'rm') {
          const sl = Store.activeSetlist();
          const item = sl && sl.items.filter((it) => it.id === li.dataset.item)[0];
          const index = sl ? sl.items.indexOf(item) : -1;
          const song = item && Store.song(item.songId);
          if (sl && item) {
            Undo.record('removing “' + ((song && song.title) || 'that song') + '” from the service', () => {
              const live = Store.state.setlists[sl.id];
              if (!live) return;
              live.items.splice(Math.min(index, live.items.length), 0, item);
              Store.emit();
              renderAll();
            });
          }
          Store.removeFromSetlist(li.dataset.item);
        }
        if (a === 'up') Store.moveSetlistItem(li.dataset.item, -1);
        if (a === 'down') Store.moveSetlistItem(li.dataset.item, 1);
        renderAll();
        return;
      }
      selectSong(li.dataset.song, false);
    });
    $('setlist').addEventListener('dblclick', (e) => {
      const li = e.target.closest('li[data-item]');
      if (li) { selectSong(li.dataset.song, true); Present.go(0); }
    });

    $('setlistSelect').addEventListener('change', (e) => {
      Store.state.activeSetlistId = e.target.value;
      Store.emit();
      renderAll();
    });
    $('btnNewSetlist').addEventListener('click', () => {
      const name = prompt('Name this service / set:', 'Sunday ' + new Date().toISOString().slice(0, 10));
      if (name) { Store.addSetlist(name.trim()); renderAll(); }
    });

    $('librarySearch').addEventListener('input', (e) => { librarySearchTerm = e.target.value; renderLibrary(); });

    // song head
    $('btnEditSong').addEventListener('click', openEditor);
    $('btnShareSong').addEventListener('click', shareSong);
    $('btnSongLook').addEventListener('click', toggleSongLook);
    $('btnShareSet').addEventListener('click', shareSetlist);
    $('btnAddToSet').addEventListener('click', () => {
      if (selectedSongId) { Store.addToSetlist(selectedSongId, null); renderAll(); toast('Added to service order.'); }
    });
    $('btnSaveSong').addEventListener('click', saveEditor);
    $('btnDeleteSong').addEventListener('click', () => {
      const song = selectedSong();
      if (!song) return;
      const title = song.title;
      const id = song.id;
      const wasLive = Present.live.songId === id;
      const wasSelected = selectedSongId === id;

      Store.deleteSong(id);
      if (wasLive) Present.load(null);
      if (wasSelected) selectedSongId = Store.songs().length ? Store.songs()[0].id : null;
      closeModal('modalEdit');
      renderAll();

      const putBack = () => {
        if (typeof Sync !== 'undefined' && Sync.forgetDeletion) Sync.forgetDeletion(id);
        Store.restoreSong(id);
        selectedSongId = id;
        renderAll();
        toast('“' + title + '” is back.', 'ok');
      };
      Undo.record('deleting “' + title + '”', putBack);
      toast('“' + title + '” moved to the trash.', '', { label: 'Undo', run: putBack });
    });

    $('linesPerSlide').addEventListener('change', (e) => {
      const song = selectedSong();
      if (!song) return;
      Store.updateSong(song.id, { slideLines: e.target.value ? parseInt(e.target.value, 10) : null });
      Present.refresh(Store.song(song.id));
      renderAll();
    });

    // arrangement: add / remove / reorder
    $('arrAdd').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-add]');
      const song = selectedSong();
      if (!chip || !song) return;
      Undo.recordSongChange('the arrangement change', song);
      Store.updateSong(song.id, { arrangement: song.arrangement.concat([chip.dataset.add]) });
      Present.refresh(Store.song(song.id));
      renderAll();
    });
    $('arrChips').addEventListener('click', (e) => {
      if (!e.target.closest('[data-act="rmchip"]')) return;
      const chip = e.target.closest('.chip');
      const song = selectedSong();
      if (!chip || !song) return;
      const pos = parseInt(chip.dataset.pos, 10);
      Undo.recordSongChange('removing that section', song);
      const arr = song.arrangement.slice();
      arr.splice(pos, 1);
      Store.updateSong(song.id, { arrangement: arr });
      Present.refresh(Store.song(song.id));
      renderAll();
    });

    // Dragging to reorder, for both the service order and the arrangement.
    // Pointer events rather than HTML5 drag-and-drop, so it works on a tablet.
    DragSort.attach($('setlist'), {
      itemSelector: 'li[data-item]',
      // only from the grip: a finger dragging anywhere else should still
      // scroll the list rather than rearrange the service
      handleSelector: '.grip',
      onDrop: (from, to) => {
        const sl = Store.activeSetlist();
        if (!sl) return;
        const order = sl.items.slice();
        Undo.record('reordering the service', () => {
          const live = Store.activeSetlist();
          if (live) { live.items = order; Store.emit(); renderAll(); }
        });
        Store.reorderSetlist(from, to);
        renderAll();
      },
    });

    DragSort.attach($('arrChips'), {
      itemSelector: '.chip:not(.ghost)',
      orientation: 'inline',
      onDrop: (from, to) => {
        const song = selectedSong();
        if (!song) return;
        Undo.recordSongChange('reordering the arrangement', song);
        Store.updateSong(song.id, { arrangement: DragSort.move(song.arrangement, from, to) });
        Present.refresh(Store.song(song.id));
        renderAll();
      },
    });

    // slide grid
    $('slideGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.slide-card');
      if (!card) return;
      goLive(parseInt(card.dataset.index, 10));
    });

    // transport
    // listen mode (experimental)
    $('btnListen').addEventListener('click', () => {
      if (!Listen.isSupported()) {
        toast('Listen mode needs Chrome or Edge — this browser has no speech recognition.', 'err');
        return;
      }
      const started = Listen.toggle();
      if (started) toast('Listening. It highlights the next slide; it won’t advance unless you let it.', 'ok');
    });
    $('listenAuto').addEventListener('change', (e) => {
      Listen.setAutoAdvance(e.target.checked);
      if (e.target.checked) toast('Listen mode will now advance on its own. Watch it for a song before trusting it.', 'warn');
    });

    $('btnOpenStage').addEventListener('click', () => {
      if (Present.isStageOpen()) { Present.closeStage(); return; }
      const r = Present.openStage();
      if (!r.ok) toast('Your browser blocked the pop-up. Allow pop-ups for this page, then try again.', 'err');
      else toast(r.native && !Present.live.stageOpen ? 'Stage display off.' : 'Stage display opened — put it on the monitor the band can see.', 'ok');
    });

    $('autoOn').addEventListener('change', (e) => {
      Present.setAuto({ on: e.target.checked });
      toast(e.target.checked
        ? 'Auto-advance on — any manual move resets the timer.'
        : 'Auto-advance off.');
    });
    $('autoSeconds').addEventListener('change', (e) => {
      const secs = Math.max(2, Math.min(300, parseInt(e.target.value, 10) || 20));
      e.target.value = secs;
      Present.setAuto({ seconds: secs });
    });

    $('btnNext').addEventListener('click', () => Present.next());
    $('btnPrev').addEventListener('click', () => Present.prev());
    $('btnBlack').addEventListener('click', () => Present.setMode('black'));
    $('btnLogo').addEventListener('click', () => {
      const th = Store.settings.theme;
      if (!th.logoMediaId && !th.logoImage && Present.live.mode !== 'logo') {
        toast('No logo picked yet — choose one under Theme & settings → Logo slide.', 'warn');
        return;
      }
      Present.setMode('logo');
    });

    $('btnCountdown').addEventListener('click', () => {
      if (Present.live.mode === 'countdown') { Present.stopCountdown(); toast('Countdown stopped.'); return; }
      const mins = Math.max(1, Math.min(120, parseInt($('countdownMins').value, 10) || 5));
      $('countdownMins').value = mins;
      Present.startCountdown(mins);
      toast('Counting down ' + mins + ' minute' + (mins === 1 ? '' : 's') + ' on the output screen.', 'ok');
    });

    $('btnAddLogo').addEventListener('click', () => $('hiddenLogoInput').click());
    $('hiddenLogoInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      Media.add(f).then((rec) => {
        Store.setTheme({ logoMediaId: rec.id, logoImage: '' });
        renderLogoGrid();
        themeChanged();
        toast('Logo set.', 'ok');
      }).catch(() => toast('Could not store that image.', 'err'));
    });

    $('logoGrid').addEventListener('click', (e) => {
      const tile = e.target.closest('[data-logo]');
      if (!tile) return;
      const id = tile.dataset.logo || null;
      Store.setTheme(id ? { logoMediaId: id, logoImage: '' } : { logoMediaId: null, logoImage: '' });
      renderLogoGrid();
      themeChanged();
    });
    $('btnClear').addEventListener('click', () => Present.setMode('clear'));

    // quick theme
    $('qsSize').addEventListener('input', (e) => { Store.setTheme({ maxFontSize: parseFloat(e.target.value) }); themeChanged(); });
    $('qsUpper').addEventListener('change', (e) => { Store.setTheme({ uppercase: e.target.checked }); themeChanged(); });
    $('qsLabel').addEventListener('change', (e) => { Store.setTheme({ showLabel: e.target.checked }); themeChanged(); });
    $('qsFooter').addEventListener('change', (e) => { Store.setTheme({ showFooter: e.target.checked }); themeChanged(); });
    $('qsSwatches').addEventListener('click', (e) => {
      const sw = e.target.closest('[data-preset]');
      if (!sw) return;
      Store.setTheme(Object.assign({ bgImage: '' }, THEME_PRESETS[parseInt(sw.dataset.preset, 10)]));
      themeChanged();
      syncSettingsForm();
    });

    // settings dialog
    bindTheme('stFont', 'fontFamily');
    bindTheme('stWeight', 'fontWeight', (v) => parseInt(v, 10));
    bindTheme('stSize', 'maxFontSize', parseFloat);
    bindTheme('stLineHeight', 'lineHeight', parseFloat);
    bindTheme('stLetter', 'letterSpacing', parseFloat);
    bindTheme('stTextColor', 'textColor');
    bindTheme('stUpper', 'uppercase');
    bindTheme('stBgColor', 'bgColor');
    bindTheme('stBgColor2', 'bgColor2');
    bindTheme('stBgImage', 'bgImage');
    bindTheme('stBgDim', 'bgDim', (v) => parseInt(v, 10));
    bindTheme('stShadow', 'shadow', (v) => parseInt(v, 10));
    bindTheme('stOutline', 'outline', (v) => parseInt(v, 10));
    bindTheme('stPadding', 'padding', parseFloat);
    bindTheme('stAlign', 'align');
    bindTheme('stVAlign', 'vAlign');
    bindTheme('stShowLabel', 'showLabel');
    bindTheme('stShowFooter', 'showFooter');
    bindTheme('stLogoImage', 'logoImage');
    bindTheme('stLogoScale', 'logoScale', (v) => parseInt(v, 10));
    bindTheme('stCountdownNote', 'countdownNote');
    bindTheme('stBgFit', 'bgFit');
    bindTheme('stBgBlur', 'bgBlur', (v) => parseInt(v, 10));
    bindTheme('stPanelColor', 'panelColor');
    bindTheme('stPanelOpacity', 'panelOpacity', (v) => parseInt(v, 10));
    bindTheme('stPanelBlur', 'panelBlur', (v) => parseInt(v, 10));
    bindTheme('stPanelPadX', 'panelPadX', parseFloat);
    bindTheme('stPanelPadY', 'panelPadY', parseFloat);
    bindTheme('stPanelRadius', 'panelRadius', parseFloat);
    bindTheme('stPanelWidth', 'panelWidth');
    $('stPanelOn').addEventListener('change', (e) => {
      Store.setTheme({ panelOn: e.target.checked });
      toggleBgFields();
      themeChanged();
    });

    $('stBgType').addEventListener('change', (e) => {
      Store.setTheme({ bgType: e.target.value });
      toggleBgFields();
      themeChanged();
    });

    // looks
    $('looksRow').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-look]');
      if (btn) applyLook(parseInt(btn.dataset.look, 10));
    });

    // built-in scenes
    $('sceneGrid').addEventListener('click', (e) => {
      const tile = e.target.closest('[data-scene]');
      if (!tile) return;
      Store.setTheme({ bgType: 'image', bgMediaId: null, bgImage: Scenes.dataUri(tile.dataset.scene) });
      syncSettingsForm();
      renderSceneGrid();
      renderMediaGrid();
      themeChanged();
    });

    // background media library
    $('btnAddMedia').addEventListener('click', () => $('hiddenMediaInput').click());
    $('hiddenMediaInput').addEventListener('change', (e) => { addMediaFiles(e.target.files); e.target.value = ''; });
    $('mediaGrid').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        const id = del.dataset.del;
        if (!confirm('Remove this background from your library?')) return;
        Media.remove(id).then(() => {
          if (Store.settings.theme.bgMediaId === id) Store.setTheme({ bgMediaId: null });
          renderMediaGrid();
          themeChanged();
          toast('Background removed.');
        });
        return;
      }
      const tile = e.target.closest('[data-media]');
      if (!tile) return;
      const id = tile.dataset.media || null;
      Store.setTheme(id ? { bgMediaId: id, bgType: 'image' } : { bgMediaId: null });
      renderMediaGrid();
      themeChanged();
    });
    $('stDefaultLines').addEventListener('change', (e) => {
      Store.setSettings({ defaultSlideLines: parseInt(e.target.value, 10) });
      const song = selectedSong();
      if (song) Present.refresh(Store.song(song.id));
      renderAll();
    });
    $('stLicense').addEventListener('input', (e) => {
      Store.setSettings({ ccliLicense: e.target.value.replace(/[^0-9]/g, '') });
      themeChanged();
    });
    $('btnResetTheme').addEventListener('click', () => {
      Store.setTheme(Object.assign({}, Store.DEFAULT_THEME));
      syncSettingsForm();
      themeChanged();
      syncQuickTheme();
      toast('Theme reset.');
    });
    $('btnTrash').addEventListener('click', () => openModal('modalTrash'));
    $('btnUndo').addEventListener('click', doUndo);

    $('trashList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-trash]');
      const act = e.target.closest('[data-act]');
      if (!li || !act) return;
      const id = li.dataset.trash;
      const entry = Store.state.trash[id];
      const title = entry && entry.song ? entry.song.title : 'that song';

      if (act.dataset.act === 'restore') {
        if (typeof Sync !== 'undefined' && Sync.forgetDeletion) Sync.forgetDeletion(id);
        Store.restoreSong(id);
        selectedSongId = id;
        if (typeof Api !== 'undefined' && Api.state.available && Api.state.signedIn) {
          Api.saveSong(Store.song(id)).catch(() => {});
        }
        renderAll();
        renderTrash();
        toast('“' + title + '” restored.', 'ok');
        return;
      }

      if (!confirm('Delete “' + title + '” for good? This cannot be undone.')) return;
      Store.purgeFromTrash(id);
      if (typeof Api !== 'undefined' && Api.state.available && Api.state.signedIn) {
        fetch('api/trash/' + encodeURIComponent(id), { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
      }
      renderTrash();
      toast('Deleted for good.');
    });

    $('btnEmptyTrash').addEventListener('click', () => {
      const n = Store.trashList().length;
      if (!n) return;
      if (!confirm('Empty the trash? ' + n + ' song' + (n === 1 ? '' : 's') + ' will be gone for good.')) return;
      Store.emptyTrash();
      if (typeof Api !== 'undefined' && Api.state.available && Api.state.signedIn) {
        fetch('api/trash', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
      }
      renderTrash();
      toast('Trash emptied.');
    });

    $('btnExport').addEventListener('click', () => {
      downloadFile('lumen-library-' + new Date().toISOString().slice(0, 10) + '.json', Store.exportJson(), 'application/json');
      toast('Backup downloaded.', 'ok');
    });
    $('btnImportLib').addEventListener('click', () => $('hiddenLibInput').click());
    $('btnReportCsv').addEventListener('click', () => {
      downloadFile('song-usage-' + new Date().toISOString().slice(0, 10) + '.csv', usageCsv(), 'text/csv;charset=utf-8');
      toast('CSV downloaded — useful for CCLI reporting.', 'ok');
    });
  }

  /* ---------- boot ---------- */

  function boot() {
    Store.load();
    wire();
    Present.subscribe(() => { renderPreviews(); renderGrid(); renderSetlist(); renderListen(); });
    Listen.subscribe(renderListen);
    Store.subscribe(() => { /* persistence handled in store; UI redraws explicitly */ });

    const songs = Store.songs();
    if (songs.length) {
      const sl = Store.activeSetlist();
      const first = (sl && sl.items.length && Store.song(sl.items[0].songId)) || songs[0];
      selectedSongId = first.id;
    }
    renderAll();
    syncSettingsForm();

    // a background blob finished loading from IndexedDB — draw it
    window.addEventListener('media:ready', () => {
      renderGrid();
      renderPreviews();
      renderSettingsPreview();
      Present.push();
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { renderGrid(); renderPreviews(); renderSettingsPreview(); }, 120);
    });

    // Connect to the backend, if one is serving us.
    if (typeof Sync !== 'undefined') {
      Sync.init().then((r) => {
        if (!r.available) {
          // statically hosted: browser storage only, media stays in IndexedDB
          return;
        }
        if (r.needsPasscode) { askPasscode(); return; }
        Media.useServer(true);
        const first = Store.songs()[0];
        if (!selectedSongId && first) selectedSongId = first.id;
        renderAll();
        if (r.songs) toast('Library loaded (' + r.songs + ' songs) from the shared database.', 'ok');
      }).catch((e) => console.warn('sync init failed', e));
    }

    consumeShareLink();

    if (!songs.length && !Share.pendingFromUrl()) setTimeout(() => openModal('modalHelp'), 400);
  }

  global.WS_UI = { toast, handleKey, advanceToNextSongInSet, renderAll };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
