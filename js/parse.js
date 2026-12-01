/* parse.js — turn pasted / imported song text into structured sections.
   Supports: SongSelect text & ChordPro downloads, plain pasted lyrics,
   OpenSong XML, OpenLyrics XML, .usr (SongSelect "User" format).
   No network calls, no dependencies. */
(function (global) {
  'use strict';

  /* ---------- section label vocabulary ---------- */

  const SECTION_TYPES = [
    { type: 'intro',     words: ['intro', 'introduction'] },
    { type: 'verse',     words: ['verse', 'v'] },
    { type: 'prechorus', words: ['pre-chorus', 'prechorus', 'pre chorus', 'pc'] },
    { type: 'chorus',    words: ['chorus', 'c'] },
    { type: 'refrain',   words: ['refrain'] },
    { type: 'bridge',    words: ['bridge', 'b'] },
    { type: 'tag',       words: ['tag', 'tagline'] },
    { type: 'vamp',      words: ['vamp'] },
    { type: 'interlude', words: ['interlude', 'instrumental', 'channel', 'turnaround'] },
    { type: 'outro',     words: ['outro', 'ending', 'coda'] },
    { type: 'misc',      words: ['misc', 'other', 'spontaneous', 'breakdown'] },
  ];

  const TYPE_LABEL = {
    intro: 'Intro', verse: 'Verse', prechorus: 'Pre-Chorus', chorus: 'Chorus',
    refrain: 'Refrain', bridge: 'Bridge', tag: 'Tag', vamp: 'Vamp',
    interlude: 'Interlude', outro: 'Outro', misc: 'Misc',
  };

  // Short codes used in the arrangement bar: V1, C, PC, B2 ...
  const TYPE_CODE = {
    intro: 'I', verse: 'V', prechorus: 'PC', chorus: 'C', refrain: 'R',
    bridge: 'B', tag: 'T', vamp: 'VP', interlude: 'IN', outro: 'O', misc: 'M',
  };

  /* ---------- small helpers ---------- */

  const clean = (s) => String(s == null ? '' : s).replace(/ /g, ' ').replace(/[ \t]+$/g, '');

  function normalize(text) {
    return String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u2028|\u2029/g, '\n')
      .split('\n')
      .map(clean);
  }

  function titleCase(s) {
    return String(s || '').toLowerCase().replace(/\b([a-z])/g, (m, c) => c.toUpperCase());
  }

  function uid(prefix) {
    return (prefix || 's') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  }

  /* Does this line look like a section heading?  Returns {type, number} or null. */
  function matchSectionLabel(rawLine) {
    let line = clean(rawLine).trim();
    if (!line) return null;
    if (line.length > 40) return null;

    // [Verse 1]  (Chorus)  {Bridge}  <Verse 2>
    const bracket = line.match(/^[\[\(\{<]\s*([^\]\)\}>]+?)\s*[\]\)\}>]\s*:?\s*$/);
    if (bracket) line = bracket[1].trim();

    // Trailing colon:  "Chorus:"  /  leading markers: "## Chorus"
    line = line.replace(/^#+\s*/, '').replace(/[:.–—-]\s*$/, '').trim();
    if (!line) return null;

    // Must not contain sentence punctuation typical of lyrics
    if (/[,!?"']/.test(line)) return null;

    const m = line.match(/^([A-Za-z][A-Za-z\- ]*?)\s*([0-9]{1,2})?\s*([A-Da-d])?$/);
    if (!m) return null;

    const wordRaw = m[1].trim().toLowerCase().replace(/\s+/g, ' ');
    let number = m[2] ? parseInt(m[2], 10) : null;
    const letter = m[3] ? m[3].toUpperCase() : null;

    for (const def of SECTION_TYPES) {
      for (const w of def.words) {
        // single-letter aliases (v, c, b) only count when followed by a number: "V1"
        const isShort = w.length <= 2;
        if (wordRaw === w || (isShort && wordRaw === w && number != null)) {
          if (isShort && number == null && w.length === 1) continue;
          return { type: def.type, number, letter };
        }
      }
    }
    return null;
  }

  /* Chord detection so chord sheets collapse to clean lyrics. */
  const CHORD_TOKEN = /^\(?[A-G](#{1,2}|b{1,2})?(maj|min|m|M|aug|dim|sus|add|º|°)?[0-9]{0,2}(sus|add|maj|min|m)?[0-9]{0,2}(\/[A-G](#|b)?)?\)?$/;

  function isChordOnlyLine(line) {
    const t = clean(line).trim();
    if (!t) return false;
    if (/[a-z]{4,}/.test(t) && !/^[A-G]/.test(t)) {
      // long lowercase words => lyrics
    }
    const tokens = t.split(/[\s|]+/).filter(Boolean);
    if (!tokens.length) return false;
    let chordish = 0;
    for (const tok of tokens) {
      const bare = tok.replace(/[.,;%]+$/, '');
      if (CHORD_TOKEN.test(bare) || /^[x×]\d+$/i.test(bare) || /^[-–—|/]+$/.test(bare)) chordish++;
    }
    return chordish === tokens.length;
  }

  function stripInlineChords(line) {
    // ChordPro inline chords: "[G]Amazing [D]grace"
    return clean(line).replace(/\[[^\]\n]{0,12}\]/g, (m) => {
      const inner = m.slice(1, -1).trim();
      if (!inner) return '';
      // keep things like [x2] or [Verse 1] handled elsewhere; drop chord-looking ones
      return CHORD_TOKEN.test(inner) || inner === '' ? '' : m;
    });
  }

  /* ---------- metadata scraping (SongSelect footers etc.) ---------- */

  const META_PATTERNS = [
    { key: 'ccliNumber',  re: /^CCLI\s*(?:Song)?\s*(?:#|No\.?|Number)?\s*[:#]?\s*([0-9]{3,10})\s*$/i },
    { key: 'licenseNumber', re: /^CCLI\s*License\s*(?:#|No\.?|Number)?\s*[:#]?\s*([0-9]{3,12})\s*$/i },
    { key: 'title',       re: /^Title\s*[:\-]\s*(.+)$/i },
    { key: 'authors',     re: /^(?:Author|Authors|Writer|Writers|Words?\s*(?:&|and)\s*Music(?:\s*by)?|Artist)\s*[:\-]\s*(.+)$/i },
    { key: 'copyright',   re: /^(?:Copyright|©)\s*[:\-]?\s*(.+)$/i },
    { key: 'key',         re: /^Key\s*[:\-]\s*([A-G](?:#|b)?m?)\s*$/i },
    { key: 'tempo',       re: /^(?:Tempo|BPM)\s*[:\-]\s*([0-9]{2,3})/i },
    { key: 'themes',      re: /^Themes?\s*[:\-]\s*(.+)$/i },
  ];

  const JUNK_LINE = [
    /^for use solely with the songselect/i,
    /^all rights reserved\.?\s*www\.ccli\.com/i,
    /^used by permission/i,
    /^ccli\.com/i,
    /^terms of use/i,
    /^www\.ccli\.com/i,
    /^songselect(®)?\s*$/i,
    /^page\s+\d+(\s+of\s+\d+)?$/i,
  ];

  function isJunk(line) {
    const t = clean(line).trim();
    if (!t) return false;
    return JUNK_LINE.some((re) => re.test(t));
  }

  /* ---------- ChordPro directives ---------- */

  function parseChordProDirective(line) {
    const m = clean(line).trim().match(/^\{\s*([a-z_]+)\s*:?\s*([^}]*)\}\s*$/i);
    if (!m) return null;
    const name = m[1].toLowerCase();
    const value = m[2].trim();
    return { name, value };
  }

  const CP_START = { start_of_verse: 'verse', sov: 'verse', start_of_chorus: 'chorus', soc: 'chorus', start_of_bridge: 'bridge', sob: 'bridge', start_of_tab: 'interlude', sot: 'interlude' };
  const CP_END = ['end_of_verse', 'eov', 'end_of_chorus', 'eoc', 'end_of_bridge', 'eob', 'end_of_tab', 'eot'];

  /* ---------- main text parser ---------- */

  function parseText(text) {
    const lines = normalize(text);
    const meta = {};
    const sections = [];
    let current = null;
    let pendingLabel = null; // from {c: Chorus} or {start_of_chorus}
    const counters = {};

    function openSection(type, number, letter) {
      const t = type || 'verse';
      let n = number;
      if (n == null) {
        counters[t] = (counters[t] || 0) + 1;
        n = counters[t];
      } else {
        counters[t] = Math.max(counters[t] || 0, n);
      }
      current = { id: uid('sec'), type: t, number: n, letter: letter || null, lines: [] };
      sections.push(current);
      return current;
    }

    function pushLyric(line) {
      if (!current) openSection('verse', null);
      current.lines.push(line);
    }

    let sawAnyLabel = false;
    let blankRun = 0;
    let inTrailer = false;   // past the "CCLI Song #" line of a SongSelect export

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const trimmed = raw.trim();

      if (!trimmed) { blankRun++; if (current) current._blankPending = true; continue; }
      if (isJunk(trimmed)) { blankRun = 0; continue; }

      // A SongSelect export ends with "CCLI Song # …" followed by the author
      // and copyright block. None of it is lyrics.
      if (inTrailer) {
        blankRun = 0;
        const lic = trimmed.match(/^CCLI\s*License\s*(?:#|No\.?|Number)?\s*[:#]?\s*([0-9]{3,12})\s*$/i);
        if (lic) { meta.licenseNumber = meta.licenseNumber || lic[1]; continue; }
        if (/^(©|\(c\)|copyright\b)/i.test(trimmed)) {
          const t = trimmed.replace(/^(©|\(c\)|copyright)\s*:?\s*/i, '');
          meta.copyright = meta.copyright ? meta.copyright + ' ' + t : t;
          continue;
        }
        if (/^(CCLI|Song\s*#)/i.test(trimmed)) continue;
        meta.authors = meta.authors ? meta.authors + ' | ' + trimmed : trimmed;
        continue;
      }

      // ChordPro directive
      const dir = parseChordProDirective(trimmed);
      if (dir) {
        blankRun = 0;
        if (dir.name === 'title' || dir.name === 't') { meta.title = meta.title || dir.value; continue; }
        if (dir.name === 'subtitle' || dir.name === 'st' || dir.name === 'artist' || dir.name === 'composer' || dir.name === 'author') {
          meta.authors = meta.authors || dir.value; continue;
        }
        if (dir.name === 'key') { meta.key = meta.key || dir.value; continue; }
        if (dir.name === 'tempo') { meta.tempo = meta.tempo || dir.value; continue; }
        if (dir.name === 'copyright') { meta.copyright = meta.copyright || dir.value; continue; }
        if (dir.name === 'ccli') { meta.ccliNumber = meta.ccliNumber || dir.value.replace(/\D/g, ''); continue; }
        if (CP_START[dir.name] !== undefined) {
          const lbl = dir.value ? matchSectionLabel(dir.value) : null;
          sawAnyLabel = true;
          openSection(lbl ? lbl.type : CP_START[dir.name], lbl ? lbl.number : null);
          continue;
        }
        if (CP_END.indexOf(dir.name) !== -1) { current = null; continue; }
        if (dir.name === 'comment' || dir.name === 'c' || dir.name === 'comment_italic' || dir.name === 'ci') {
          const lbl = matchSectionLabel(dir.value);
          if (lbl) { sawAnyLabel = true; openSection(lbl.type, lbl.number, lbl.letter); }
          continue;
        }
        continue; // ignore unknown directives
      }

      // metadata key: value lines
      let consumedMeta = false;
      for (const p of META_PATTERNS) {
        const m = trimmed.match(p.re);
        if (m) {
          if (p.key === 'copyright') meta.copyright = meta.copyright ? meta.copyright + ' ' + m[1].trim() : m[1].trim();
          else if (!meta[p.key]) meta[p.key] = m[1].trim();
          // Once lyrics exist, a bare "CCLI Song # …" marks the start of the
          // credits block at the foot of a SongSelect download.
          if (p.key === 'ccliNumber' && sections.some((s) => s.lines.length)) inTrailer = true;
          consumedMeta = true;
          break;
        }
      }
      if (consumedMeta) { blankRun = 0; continue; }

      // bare copyright line "© 2013 Thankyou Music"
      if (/^©|^\(c\)\s*\d{4}/i.test(trimmed)) {
        meta.copyright = meta.copyright ? meta.copyright + ' ' + trimmed.replace(/^©\s*/, '') : trimmed.replace(/^©\s*/, '');
        blankRun = 0; continue;
      }

      // section heading
      const label = matchSectionLabel(trimmed);
      if (label) {
        sawAnyLabel = true;
        openSection(label.type, label.number, label.letter);
        blankRun = 0;
        continue;
      }

      // chord-only line in a chord sheet
      if (isChordOnlyLine(trimmed)) { blankRun = 0; continue; }

      // title: first content line before any section, when no "Title:" given
      if (!sections.length && !meta.title && !sawAnyLabel && i < 6) {
        const next = (lines[i + 1] || '').trim();
        const looksStandalone = !next || matchSectionLabel(next) || isChordOnlyLine(next);
        if (looksStandalone) { meta.title = trimmed; blankRun = 0; continue; }
      }

      // lyric line
      const lyric = stripInlineChords(raw).replace(/\s+$/, '');
      if (!lyric.trim()) { blankRun = 0; continue; }

      // In unlabelled text, a blank line starts a new block
      if (!sawAnyLabel && current && current._blankPending && blankRun >= 1) {
        current = null;
      }
      if (current) current._blankPending = false;
      blankRun = 0;
      pushLyric(lyric.trim());
    }

    // cleanup: drop empty sections, trim trailing blanks
    let out = sections.filter((s) => s.lines.length);
    out.forEach((s) => { delete s._blankPending; });

    let order = null;
    if (!sawAnyLabel) {
      const inferred = inferLabels(out);
      out = inferred.sections;
      order = inferred.order;
    }
    out = renumber(out);

    return { meta, sections: out, order };
  }

  /* When no labels existed: identical repeated blocks are the chorus. */
  function inferLabels(sections) {
    const fingerprint = (s) => s.lines.join('\n').toLowerCase().replace(/[^a-z0-9\n ]/g, '');
    const counts = {};
    sections.forEach((s) => { const f = fingerprint(s); counts[f] = (counts[f] || 0) + 1; });

    const seen = {};
    const result = [];
    const order = [];     // keeps the repeats, so the arrangement still sings them
    sections.forEach((s) => {
      const f = fingerprint(s);
      if (counts[f] > 1) {
        if (seen[f]) { order.push(seen[f]); return; }
        seen[f] = s.id;
        s.type = 'chorus';
      } else {
        s.type = 'verse';
      }
      result.push(s);
      order.push(s.id);
    });
    return { sections: result, order };
  }

  function renumber(sections) {
    const counters = {};
    const typeTotals = {};
    sections.forEach((s) => { typeTotals[s.type] = (typeTotals[s.type] || 0) + 1; });
    sections.forEach((s) => {
      counters[s.type] = (counters[s.type] || 0) + 1;
      s.number = typeTotals[s.type] > 1 ? counters[s.type] : (s.number || 1);
      s.single = typeTotals[s.type] === 1;
    });
    return sections;
  }

  /* ---------- XML formats ---------- */

  function parseXml(text) {
    let doc;
    try {
      doc = new DOMParser().parseFromString(text, 'application/xml');
    } catch (e) { return null; }
    if (!doc || doc.getElementsByTagName('parsererror').length) return null;

    const root = doc.documentElement;
    if (!root) return null;
    const name = root.nodeName.toLowerCase();

    if (name === 'song' && root.getElementsByTagName('lyrics').length) {
      const lyricsEl = root.getElementsByTagName('lyrics')[0];
      // OpenLyrics: <lyrics><verse name="v1"><lines>a<br/>b</lines></verse>
      const verses = lyricsEl.getElementsByTagName('verse');
      if (verses.length) {
        const meta = {
          title: textOf(root, 'title'),
          authors: Array.from(root.getElementsByTagName('author')).map((n) => n.textContent.trim()).filter(Boolean).join(', '),
          copyright: textOf(root, 'copyright'),
          ccliNumber: textOf(root, 'ccliNo') || textOf(root, 'ccli'),
          key: textOf(root, 'key'),
        };
        const sections = [];
        for (const v of Array.from(verses)) {
          const nameAttr = v.getAttribute('name') || '';
          const lbl = decodeOpenLyricsName(nameAttr);
          const linesEl = v.getElementsByTagName('lines');
          const lines = [];
          for (const le of Array.from(linesEl.length ? linesEl : [v])) {
            const html = le.innerHTML != null ? le.innerHTML : le.textContent;
            String(html).split(/<br\s*\/?>/i).forEach((piece) => {
              const t = stripTags(piece).trim();
              if (t) lines.push(t);
            });
          }
          if (lines.length) sections.push({ id: uid('sec'), type: lbl.type, number: lbl.number, lines });
        }
        return { meta, sections: renumber(sections) };
      }
      // OpenSong: <song><lyrics>[V1]\nline...</lyrics>
      const body = lyricsEl.textContent || '';
      const meta = {
        title: textOf(root, 'title'),
        authors: textOf(root, 'author'),
        copyright: textOf(root, 'copyright'),
        ccliNumber: textOf(root, 'ccli'),
        key: textOf(root, 'key'),
      };
      const parsed = parseText(openSongToPlain(body));
      return { meta: Object.assign({}, parsed.meta, prune(meta)), sections: parsed.sections };
    }
    return null;
  }

  function prune(o) { const r = {}; Object.keys(o).forEach((k) => { if (o[k]) r[k] = o[k]; }); return r; }
  function stripTags(s) { return String(s).replace(/<[^>]*>/g, ''); }
  function textOf(root, tag) {
    const el = root.getElementsByTagName(tag)[0];
    return el ? el.textContent.trim() : '';
  }

  function decodeOpenLyricsName(n) {
    const m = String(n).trim().match(/^([a-z]+)(\d*)$/i);
    const map = { v: 'verse', c: 'chorus', b: 'bridge', p: 'prechorus', e: 'outro', i: 'intro', o: 'outro', t: 'tag', r: 'refrain' };
    if (m) {
      const t = map[m[1].toLowerCase()] || (matchSectionLabel(m[1]) || {}).type || 'verse';
      return { type: t, number: m[2] ? parseInt(m[2], 10) : null };
    }
    const lbl = matchSectionLabel(n);
    return lbl || { type: 'verse', number: null };
  }

  /* OpenSong lyric body: "[V1]" headings, chord lines start with ".", lyrics with " " */
  function openSongToPlain(body) {
    const out = [];
    normalize(body).forEach((line) => {
      const t = line.replace(/\s+$/, '');
      if (!t.trim()) { out.push(''); return; }
      if (/^\./.test(t)) return;               // chord line
      if (/^;/.test(t)) return;                // comment
      if (/^\[/.test(t)) {
        // OpenSong tags are single letters plus an optional number: [V1] [C] [B]
        const inner = t.replace(/^\[\s*/, '').replace(/\s*\].*$/, '');
        const d = decodeOpenLyricsName(inner);
        out.push(TYPE_LABEL[d.type] + (d.number ? ' ' + d.number : ''));
        return;
      }
      out.push(t.replace(/^\s/, '').replace(/\|/g, ' '));
    });
    return out.join('\n');
  }

  /* ---------- .usr (SongSelect "User" / OpenSong USR) ---------- */

  function parseUsr(text) {
    const lines = normalize(text);
    const kv = {};
    lines.forEach((l) => {
      const m = l.match(/^([A-Za-z0-9_]+)=(.*)$/);
      if (m) kv[m[1].toLowerCase()] = m[2];
    });
    if (!kv.words && !kv.fields) return null;

    const meta = prune({
      title: kv.title, authors: kv.author, copyright: kv.copyright,
      ccliNumber: (kv.ccliid || kv.songnumber || '').replace(/\D/g, ''), key: kv.keyline,
    });

    const fields = (kv.fields || '').split('/').map((s) => s.trim()).filter(Boolean);
    const blocks = (kv.words || '').split('/').map((s) => s.replace(/\\n/g, '\n'));
    const sections = [];
    blocks.forEach((block, idx) => {
      const lbl = matchSectionLabel(fields[idx] || '') || { type: 'verse', number: null };
      const lns = block.split('\n').map((s) => s.trim()).filter(Boolean);
      if (lns.length) sections.push({ id: uid('sec'), type: lbl.type, number: lbl.number, lines: lns });
    });
    if (!sections.length) return null;
    return { meta, sections: renumber(sections) };
  }

  /* ---------- public entry point ---------- */

  function parseSong(text, filename) {
    const raw = String(text || '');
    const head = raw.slice(0, 400).trim();
    let result = null;

    if (/^<\?xml|^<song/i.test(head)) result = parseXml(raw);
    if (!result && /(^|\n)(Words|Fields|Title)=/.test(raw.slice(0, 2000))) result = parseUsr(raw);
    if (!result) result = parseText(raw);

    const meta = result.meta || {};
    if (!meta.title && filename) {
      meta.title = String(filename).replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
    }
    return {
      title: (meta.title || 'Untitled Song').trim(),
      authors: (meta.authors || '').trim(),
      copyright: (meta.copyright || '').trim(),
      ccliNumber: (meta.ccliNumber || '').toString().replace(/\D/g, ''),
      key: (meta.key || '').trim(),
      tempo: (meta.tempo || '').toString().trim(),
      licenseNumber: (meta.licenseNumber || '').toString().replace(/\D/g, ''),
      sections: result.sections || [],
      order: result.order || null,
    };
  }

  /* Section display name: "Verse 1", "Chorus", "Bridge 2" */
  function sectionName(section) {
    const base = TYPE_LABEL[section.type] || titleCase(section.type);
    const n = section.single ? '' : (section.number ? ' ' + section.number : '');
    return (base + n + (section.letter ? section.letter : '')).trim();
  }

  function sectionCode(section) {
    const base = TYPE_CODE[section.type] || (section.type || '?')[0].toUpperCase();
    return base + (section.single ? '' : (section.number || ''));
  }

  /* Rebuild editable text from sections (used by the editor). */
  function sectionsToText(sections) {
    return (sections || []).map((s) => sectionName(s) + '\n' + s.lines.join('\n')).join('\n\n');
  }

  global.SongParse = {
    parseSong, parseText, sectionName, sectionCode, sectionsToText,
    matchSectionLabel, SECTION_TYPES, TYPE_LABEL, TYPE_CODE, uid,
  };
})(window);
