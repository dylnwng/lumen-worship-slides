/* scripture.js — turn a pasted Bible passage into slides.

   Lyrics and scripture need opposite treatment. A lyric line is written to
   be one line and must not be broken; prose has no line breaks worth keeping
   and has to be split somewhere sensible instead. So this does not reuse the
   song parser: it finds the reference, splits on verse numbers, and then
   divides each verse into slide-sized pieces at sentence and clause
   boundaries, by word count rather than line count. */
(function (global) {
  'use strict';

  /* Books, so a reference is recognised rather than guessed at. Accepts the
     usual abbreviations people paste. */
  const BOOKS = [
    'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
    'Samuel', 'Kings', 'Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalm', 'Psalms',
    'Proverbs', 'Ecclesiastes', 'Song of Songs', 'Song of Solomon', 'Isaiah', 'Jeremiah',
    'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah',
    'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
    'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', 'Corinthians', 'Galatians',
    'Ephesians', 'Philippians', 'Colossians', 'Thessalonians', 'Timothy', 'Titus',
    'Philemon', 'Hebrews', 'James', 'Peter', 'Jude', 'Revelation',
    'Gen', 'Ex', 'Lev', 'Num', 'Deut', 'Josh', 'Judg', 'Sam', 'Kgs', 'Chr', 'Neh', 'Est',
    'Ps', 'Prov', 'Eccl', 'Isa', 'Jer', 'Lam', 'Ezek', 'Dan', 'Hos', 'Obad', 'Jon', 'Mic',
    'Nah', 'Hab', 'Zeph', 'Hag', 'Zech', 'Mal', 'Matt', 'Rom', 'Cor', 'Gal', 'Eph', 'Phil',
    'Col', 'Thess', 'Tim', 'Heb', 'Jas', 'Pet', 'Rev',
  ];

  const TRANSLATIONS = [
    'NIV', 'ESV', 'KJV', 'NKJV', 'NLT', 'NASB', 'CSB', 'HCSB', 'MSG', 'AMP', 'NRSV',
    'RSV', 'CEV', 'GNT', 'NIrV', 'TPT', 'ASV', 'WEB', 'YLT', 'ERV', 'ICB', 'EXB',
  ];

  const bookPattern = BOOKS.slice().sort((a, b) => b.length - a.length)
    .map((b) => b.replace(/ /g, '\\s+')).join('|');

  // "John 3:16-17", "1 Corinthians 13", "Ps 23:1–6", "Romans 8:28 (NIV)"
  const REFERENCE = new RegExp(
    '^\\s*((?:[1-3]|I{1,3})\\s*)?(' + bookPattern + ')\\.?\\s*' +
    '(\\d{1,3})?\\s*(?::\\s*([\\d]{1,3}(?:\\s*[\\-–—]\\s*\\d{1,3})?(?:\\s*,\\s*\\d{1,3}(?:\\s*[\\-–—]\\s*\\d{1,3})?)*))?' +
    '\\s*(?:\\(([A-Za-z]{2,6})\\))?\\s*$', 'i');

  const TRANSLATION_LINE = new RegExp(
    '^\\s*(?:' + TRANSLATIONS.join('|') + '|New International Version|English Standard Version|' +
    'King James Version|New Living Translation|The Message|Christian Standard Bible|' +
    'New King James Version|New American Standard Bible)\\b.*$', 'i');

  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/ /g, ' ')
      .replace(/\r\n?/g, '\n');
  }

  /* Bible sites paste footnote and cross-reference markers inline. */
  function stripMarkers(text) {
    return text
      .replace(/\[[a-z]\]/gi, '')             // [a] footnote markers
      .replace(/\(\s*[A-Z]\s*\)/g, '')        // (A) cross references
      .replace(/¶/g, '')                 // pilcrow
      .replace(/[ \t]{2,}/g, ' ');
  }

  function parseReference(line) {
    const m = clean(line).trim().match(REFERENCE);
    if (!m) return null;
    const prefix = (m[1] || '').trim().replace(/\s+/g, '');
    const book = m[2].replace(/\s+/g, ' ').trim();
    const chapter = m[3] || '';
    const verses = (m[4] || '').replace(/\s+/g, '');
    const translation = (m[5] || '').toUpperCase();

    let out = (prefix ? prefix + ' ' : '') + book;
    if (chapter) out += ' ' + chapter;
    if (verses) out += ':' + verses;
    if (translation) out += ' (' + translation + ')';
    return { reference: out, translation: translation };
  }

  /* Split prose into pieces of roughly `budget` words, preferring to break at
     a sentence end, then at a clause, and only mid-phrase as a last resort. */
  function chunkProse(text, budget) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length <= budget) return [words.join(' ')];

    const pieces = [];
    let start = 0;

    while (start < words.length) {
      let end = Math.min(start + budget, words.length);
      if (end < words.length) {
        // look back over the last third for somewhere natural to break
        const window = Math.max(3, Math.floor(budget / 3));
        let chosen = -1;
        for (let i = end; i > end - window && i > start + 2; i--) {
          if (/[.!?]["'”’]?$/.test(words[i - 1])) { chosen = i; break; }
        }
        if (chosen < 0) {
          for (let i = end; i > end - window && i > start + 2; i--) {
            if (/[,;:—]["'”’]?$/.test(words[i - 1])) { chosen = i; break; }
          }
        }
        if (chosen > 0) end = chosen;
      }
      pieces.push(words.slice(start, end).join(' '));
      start = end;
    }
    return pieces;
  }

  /* Wrap a slide's words into two or three balanced display lines, so the
     renderer is not handed one long run to break arbitrarily. */
  function balanceLines(text, maxPerLine) {
    const words = text.split(/\s+/).filter(Boolean);
    const per = maxPerLine || 9;
    const lineCount = Math.max(1, Math.ceil(words.length / per));
    const target = Math.ceil(words.length / lineCount);

    const lines = [];
    let current = [];
    words.forEach((w) => {
      current.push(w);
      if (current.length >= target) { lines.push(current.join(' ')); current = []; }
    });
    if (current.length) {
      if (lines.length && current.length <= 2) lines[lines.length - 1] += ' ' + current.join(' ');
      else lines.push(current.join(' '));
    }
    return lines;
  }

  /* "John 3:16-17" -> {from:16, to:17}; "Psalm 23" -> null */
  function verseRange(reference) {
    if (!reference) return null;
    const m = String(reference).match(/:\s*(\d{1,3})(?:\s*[\-\u2013\u2014]\s*(\d{1,3}))?/);
    if (!m) return null;
    const from = parseInt(m[1], 10);
    const to = m[2] ? parseInt(m[2], 10) : from + 60;   // open-ended, but bounded
    return { from: from, to: to };
  }

  /* text -> { reference, sections } where each section is one verse (or one
     block when the passage has no verse numbers). */
  function parsePassage(text, opts) {
    const options = opts || {};
    const budget = options.wordsPerSlide || 30;
    const raw = stripMarkers(clean(text));
    const lines = raw.split('\n');

    let reference = options.reference || '';
    let translation = '';
    const body = [];

    lines.forEach((line, i) => {
      const t = line.trim();
      if (!t) return;
      if (TRANSLATION_LINE.test(t) && t.split(/\s+/).length <= 6) return;
      if (!reference && i < 3) {
        const ref = parseReference(t);
        if (ref) { reference = ref.reference; translation = ref.translation; return; }
      }
      body.push(t);
    });

    const prose = body.join(' ').replace(/\s{2,}/g, ' ').trim();
    if (!prose) return { reference: reference, sections: [] };

    // Splitting on verse numbers is the fiddly part. A verse marker mid
    // sentence is followed by a lowercase word ("not arrogant 5 or rude"),
    // so requiring a capital silently loses verses. Allowing any number
    // instead would catch "five thousand" written as "5,000" or "40 days".
    //
    // What actually distinguishes a verse marker is that the numbers climb:
    // they run in order, and when the reference gives a range we know
    // exactly which numbers to expect.
    const expected = verseRange(reference);
    const candidates = [];
    const scan = /(^|\s)(\d{1,3})(?=\s+\S)/g;
    let hit;
    while ((hit = scan.exec(prose)) !== null) {
      candidates.push({ index: hit.index + hit[1].length, length: hit[2].length, value: parseInt(hit[2], 10) });
    }

    const accepted = [];
    let last = null;
    candidates.forEach((c) => {
      if (expected) {
        if (c.value < expected.from || c.value > expected.to) return;
      }
      if (last === null) {
        if (expected && c.value !== expected.from && accepted.length === 0 && c.value > expected.from) {
          // a passage pasted without its first verse number is fine
        }
      } else if (c.value <= last || c.value > last + 4) {
        return;                                  // not the next verse along
      }
      accepted.push(c);
      last = c.value;
    });

    const verses = [];
    if (accepted.length) {
      const preamble = prose.slice(0, accepted[0].index).trim();
      if (preamble) verses.push({ number: null, text: preamble });
      accepted.forEach((c, i) => {
        const from = c.index + c.length;
        const to = i + 1 < accepted.length ? accepted[i + 1].index : prose.length;
        const content = prose.slice(from, to).trim();
        if (content) verses.push({ number: c.value, text: content });
      });
    } else {
      verses.push({ number: null, text: prose });
    }

    const sections = [];
    verses.forEach((v) => {
      chunkProse(v.text, budget).forEach((piece, idx) => {
        sections.push({
          id: 'scr_' + Math.random().toString(36).slice(2, 9),
          type: 'scripture',
          number: v.number,
          part: idx + 1,
          lines: balanceLines(piece, options.wordsPerLine || 9),
        });
      });
    });

    return { reference: reference, translation: translation, sections: sections };
  }

  /* An announcement: a short title and some body text. */
  function parseAnnouncement(title, body, opts) {
    const options = opts || {};
    const sections = [];
    const text = clean(body || '').trim();

    if (text) {
      text.split(/\n{2,}/).forEach((block) => {
        const flat = block.replace(/\n/g, ' ').replace(/\s{2,}/g, ' ').trim();
        if (!flat) return;
        chunkProse(flat, options.wordsPerSlide || 26).forEach((piece) => {
          sections.push({
            id: 'ann_' + Math.random().toString(36).slice(2, 9),
            type: 'announcement',
            number: null,
            lines: balanceLines(piece, options.wordsPerLine || 7),
          });
        });
      });
    }

    if (!sections.length && title) {
      sections.push({
        id: 'ann_' + Math.random().toString(36).slice(2, 9),
        type: 'announcement',
        number: null,
        lines: [title],
      });
    }
    return { sections: sections };
  }

  global.Scripture = {
    parsePassage, parseAnnouncement, parseReference, chunkProse, balanceLines, verseRange,
    looksLikeReference: (s) => !!parseReference(s),
  };
})(window);
