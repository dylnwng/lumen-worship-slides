/* listen.js — follow the sung words and suggest the next slide. EXPERIMENTAL.

   The hard part of this is not transcription, it's alignment. We already know
   the lyrics, so we never need open-vocabulary accuracy: we only need to decide
   which of the next few slides is being sung. That search space is about six
   candidates, so even a poor transcript lands on the right one.

   Two deliberate safety choices:
     - It SUGGESTS by default. Auto-advance is a separate opt-in, because a
       wrong advance in front of a congregation is worse than a late one.
     - It will never jump backwards or skip more than one slide.

   The recogniser here is the browser's built-in Web Speech API (Chrome/Edge),
   which sends audio to the vendor for transcription and needs a network
   connection. swapEngine() is the seam for a local Whisper model later —
   anything that calls pushTranscript() works. */
(function (global) {
  'use strict';

  const state = {
    on: false,
    supported: false,
    engine: 'webspeech',
    autoAdvance: false,
    confidence: 0,
    matchIndex: -1,
    lastHeard: "",
    progress: 0,
    _armed: false,     // have we watched this slide from its start?
    _lastIdx: -1,
    _dwell: 0,         // pushes since we landed on this slide
    error: '',
  };

  let recognition = null;
  let restartTimer = null;
  let custom = null;        // an engine installed through swapEngine()
  const listeners = [];

  function subscribe(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
  function emit() { listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } }); }

  /* ---------- text matching ---------- */

  function normalise(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function bigrams(s) {
    const out = [];
    for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
    return out;
  }

  /* Dice coefficient over character bigrams: robust to the word errors and
     part-words an ASR pass over singing produces. */
  function similarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const A = bigrams(a), B = bigrams(b);
    if (!A.length || !B.length) return 0;
    const counts = Object.create(null);
    A.forEach((g) => { counts[g] = (counts[g] || 0) + 1; });
    let hits = 0;
    B.forEach((g) => { if (counts[g] > 0) { counts[g]--; hits++; } });
    return (2 * hits) / (A.length + B.length);
  }

  /* The transcript tail is a sliding window, so compare it against the best
     matching window of the candidate rather than the whole thing.
     Also reports how far through the candidate that window sits, which is what
     lets us advance as a slide ENDS rather than after the next one starts. */
  function bestWindow(heard, candidate) {
    const direct = similarity(heard, candidate);
    if (!candidate.length) return { score: 0, progress: 0 };
    if (heard.length >= candidate.length) return { score: direct, progress: 1 };

    let bestScore = direct;
    let bestEnd = heard.length;
    const step = Math.max(3, Math.floor(heard.length / 4));
    for (let i = 0; i + heard.length <= candidate.length; i += step) {
      const sc = similarity(heard, candidate.slice(i, i + heard.length));
      if (sc > bestScore) { bestScore = sc; bestEnd = i + heard.length; }
    }
    return { score: bestScore, progress: Math.min(1, bestEnd / candidate.length) };
  }

  function windowedSimilarity(heard, candidate) {
    return bestWindow(heard, candidate).score;
  }

  /* Score the slides around where we are now.
     Returns { index, score, margin } or null. */
  function matchSlides(heardRaw, slides, currentIndex) {
    const heard = normalise(heardRaw);
    if (heard.length < 8 || !slides || !slides.length) return null;

    const from = Math.max(0, currentIndex);         // never look backwards
    const to = Math.min(slides.length - 1, currentIndex + 3);

    // Group candidates by their text, not by slide. A chorus that repeats is
    // the same words at several positions; scoring those as rivals drives the
    // margin to zero and makes the most common case in worship music
    // permanently unmatchable. Identical text is one candidate.
    const groups = [];
    const byText = {};
    for (let i = from; i <= to; i++) {
      const text = normalise((slides[i].lines || []).join(' '));
      if (!text) continue;
      if (!byText[text]) {
        byText[text] = { score: windowedSimilarity(heard, text), indices: [] };
        groups.push(byText[text]);
      }
      byText[text].indices.push(i);
    }
    if (!groups.length) return null;

    groups.sort((a, b) => b.score - a.score);
    const best = groups[0];
    const margin = best.score - (groups[1] ? groups[1].score : 0);

    // Of the positions sharing that text, take the soonest one we haven't passed.
    let index = best.indices[0];
    for (let k = 0; k < best.indices.length; k++) {
      if (best.indices[k] >= currentIndex) { index = best.indices[k]; break; }
    }
    return { index, score: best.score, margin };
  }

  /* ---------- decision ---------- */

  const THRESHOLD = 0.42;     // below this we are guessing
  const MARGIN = 0.08;        // must beat the runner-up by this much
  const END_ZONE = 0.72;      // "we're near the end of this slide"
  const DWELL = 6;            // pushes to wait before trusting a jump ahead

  function pushTranscript(text) {
    if (!state.on) return;

    // keep a tail of roughly the last dozen words
    const words = normalise(text).split(' ');
    const tail = words.slice(-12).join(' ');
    state.lastHeard = tail;

    const slides = global.Present ? global.Present.live.slides : [];
    const idx = global.Present ? global.Present.live.index : -1;

    if (!slides.length || tail.length < 8) { state.confidence = 0; state.matchIndex = -1; emit(); return; }

    // 1. Where are we WITHIN the slide that is live? Advancing when the
    //    current slide is nearly sung puts the next one up as the singers
    //    reach it. Waiting to recognise the next slide instead always lands
    //    several words late, which is exactly when a congregation needs it.
    let progress = 0, curScore = 0;
    if (idx >= 0 && slides[idx]) {
      const w = bestWindow(tail, normalise((slides[idx].lines || []).join(' ')));
      curScore = w.score;
      progress = w.progress;
    }
    state.progress = progress;

    // Guard against a runaway. Right after an advance the transcript tail
    // still holds the END of the previous slide, which scores as "nearly
    // finished" on the new one and would fire another advance immediately,
    // and again, racing to the end of the song. So an end-of-slide advance
    // is only allowed once we have seen this slide from near its beginning.
    if (idx !== state._lastIdx) { state._lastIdx = idx; state._armed = false; state._dwell = 0; }
    state._dwell++;
    if (progress < 0.5) state._armed = true;

    // 2. Has a later slide already started? That's the catch-up path, for
    //    when we missed the hand-off or the band skipped something.
    const match = matchSlides(tail, slides, idx);
    // The tail still carries words from the slide we just left. Where a
    // section repeats — every chorus in every worship song — those stale
    // words match the NEXT copy of it perfectly and would jump a whole
    // section early. Wait for the buffer to turn over before trusting this.
    const confidentLater = !!match && match.index > idx &&
                           state._dwell >= DWELL &&
                           match.score >= THRESHOLD && match.margin >= MARGIN;

    const nearEnd = idx >= 0 && state._armed && curScore >= THRESHOLD && progress >= END_ZONE;

    let target = -1;
    if (confidentLater) target = match.index;
    else if (nearEnd) target = idx + 1;

    // never skip ahead by more than one, never run past the end
    if (target > idx + 1) target = idx + 1;
    if (target >= slides.length) target = -1;

    state.confidence = Math.max(curScore, match ? match.score : 0);
    state.matchIndex = target >= 0 ? target : (match ? match.index : -1);

    if (target > idx && state.autoAdvance && global.Present.live.mode === 'normal') {
      global.Present.go(target);
    }
    emit();
  }

  /* ---------- Web Speech engine ---------- */

  function isSupported() {
    if (custom) return true;
    return !!(global.SpeechRecognition || global.webkitSpeechRecognition);
  }

  function start() {
    state.error = '';
    if (custom) {
      try {
        custom.start(pushTranscript);
        state.on = true;
        emit();
        return true;
      } catch (e) {
        state.error = 'Could not start ' + state.engine + '.';
        emit();
        return false;
      }
    }
    if (!isSupported()) {
      state.error = 'This browser has no built-in speech recognition. Chrome or Edge do.';
      emit();
      return false;
    }
    const Ctor = global.SpeechRecognition || global.webkitSpeechRecognition;
    recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (ev) => {
      let text = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        text += ev.results[i][0].transcript + ' ';
      }
      pushTranscript(text);
    };

    recognition.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        state.error = 'Microphone access was refused.';
        stop();
      } else if (ev.error === 'network') {
        state.error = 'Speech recognition needs a network connection.';
        stop();
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        state.error = 'Listening error: ' + ev.error;
      }
      emit();
    };

    // the API stops itself after a silence; bring it back while we're on
    recognition.onend = () => {
      if (!state.on) return;
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        if (!state.on || !recognition) return;
        try { recognition.start(); } catch (e) { /* already starting */ }
      }, 350);
    };

    try {
      recognition.start();
      state.on = true;
      emit();
      return true;
    } catch (e) {
      state.error = 'Could not start listening.';
      emit();
      return false;
    }
  }

  function stop() {
    if (custom && state.on) { try { custom.stop(); } catch (e) { /* ignore */ } }
    state.on = false;
    state.confidence = 0;
    state.matchIndex = -1;
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    if (recognition) {
      try { recognition.onend = null; recognition.stop(); } catch (e) {}
      recognition = null;
    }
    emit();
  }

  function toggle() { return state.on ? (stop(), false) : start(); }
  function setAutoAdvance(on) { state.autoAdvance = !!on; emit(); }

  state.supported = isSupported();

  /* Replace the recogniser without touching the matching.
     `engine` is { start(push), stop() }: call push(text) with whatever you
     have heard and the alignment above does the rest. This is the seam for a
     local Whisper model, which would drop the Chrome and network
     requirements. */
  function swapEngine(engine) {
    stop();
    if (!engine) { custom = null; state.engine = 'webspeech'; emit(); return; }
    custom = engine;
    state.engine = engine.name || 'custom';
    state.supported = true;
    emit();
  }

  global.Listen = {
    state, subscribe, toggle, start, stop, setAutoAdvance, pushTranscript, swapEngine,
    // exposed for testing and for a future local-model engine
    matchSlides, similarity, normalise, isSupported,
  };
})(window);
