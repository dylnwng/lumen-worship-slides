/* present.js — owns what is on screen right now and talks to the output window. */
(function (global) {
  'use strict';

  const live = {
    songId: null,
    slides: [],
    index: -1,
    mode: 'normal',     // normal | black | clear | logo | countdown
    countdownTo: 0,     // epoch ms the countdown is counting towards
    outputOpen: false,
    stageOpen: false,
    auto: { on: false, seconds: 20 },
  };

  let outputWin = null;
  let stageWin = null;
  let autoTimer = null;
  const listeners = [];

  function subscribe(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
  function emit() { listeners.forEach((fn) => { try { fn(live); } catch (e) { console.error(e); } }); }

  function currentSlide() {
    return live.index >= 0 && live.index < live.slides.length ? live.slides[live.index] : null;
  }
  function nextSlide() {
    return live.index + 1 < live.slides.length ? live.slides[live.index + 1] : null;
  }

  function payload() {
    const song = live.songId ? Store.song(live.songId) : null;
    return {
      slide: currentSlide(),
      theme: Store.themeFor(song),
      settings: { ccliLicense: Store.settings.ccliLicense },
      song: song ? {
        title: song.title, authors: song.authors,
        copyright: song.copyright, ccliNumber: song.ccliNumber,
      } : null,
      mode: live.mode,
      countdownTo: live.countdownTo,
      countdownNote: Store.settings.theme.countdownNote,
    };
  }

  function stagePayload() {
    const song = live.songId ? Store.song(live.songId) : null;
    return {
      current: currentSlide(),
      next: nextSlide(),
      index: live.index,
      total: live.slides.length,
      songTitle: song ? song.title : '',
      mode: live.mode,
      auto: { on: live.auto.on, seconds: live.auto.seconds },
    };
  }

  function push() {
    if (outputWin && !outputWin.closed) {
      try { outputWin.postMessage({ type: 'ws:state', payload: payload() }, '*'); } catch (e) {}
    }
    if (stageWin && !stageWin.closed) {
      try { stageWin.postMessage({ type: 'ws:stage', payload: stagePayload() }, '*'); } catch (e) {}
    }
    // and to the server, so any screen that can reach it follows along
    if (typeof global.LiveLink !== 'undefined') {
      global.LiveLink.publish(payload(), stagePayload());
    }
    emit();
  }

  /* ---------- timed auto-advance ---------- */

  function clearAuto() {
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    if (stageWin && !stageWin.closed) {
      try { stageWin.postMessage({ type: 'ws:auto', ms: 0 }, '*'); } catch (e) {}
    }
  }

  function armAuto() {
    clearAuto();
    if (!live.auto.on || live.mode !== 'normal') return;
    if (live.index < 0 || !live.slides.length) return;
    const ms = Math.max(2, live.auto.seconds) * 1000;
    if (stageWin && !stageWin.closed) {
      try { stageWin.postMessage({ type: 'ws:auto', ms }, '*'); } catch (e) {}
    }
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (live.auto.on) next();
    }, ms);
  }

  function setAuto(patch) {
    Object.assign(live.auto, patch);
    if (live.auto.on) armAuto(); else clearAuto();
    emit();
  }

  /* ---------- output window ---------- */

  function openOutput() {
    // In the native app the shell intercepts this and opens a real window on
    // the projector, so there is no handle to keep and nothing to block.
    if (global.__lumenNative) {
      global.open('audience.html', 'lumenOutput');
      live.outputOpen = !live.outputOpen;
      emit();
      if (live.outputOpen) push();
      return { ok: true, native: true };
    }
    const features = 'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no';
    try {
      outputWin = global.open('audience.html', 'lumenOutput', features);
    } catch (e) { outputWin = null; }

    if (!outputWin) {
      live.outputOpen = false;
      emit();
      return { ok: false, reason: 'blocked' };
    }
    live.outputOpen = true;
    try { outputWin.focus(); } catch (e) {}
    // The child announces itself with ws:ready; also push after a beat in case
    // it loaded from cache before our listener attached.
    setTimeout(push, 350);
    setTimeout(watchOutput, 1000);
    emit();
    return { ok: true };
  }

  function closeOutput() {
    if (global.__lumenNative) { return openOutput(); }   // the shell toggles it
    if (outputWin && !outputWin.closed) { try { outputWin.close(); } catch (e) {} }
    outputWin = null;
    live.outputOpen = false;
    emit();
  }

  let watchTimer = null;
  function watchWindows() {
    if (global.__lumenNative) return;   // nothing to watch; the shell owns them
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = setInterval(() => {
      let changed = false;

      const outOpen = !!(outputWin && !outputWin.closed);
      if (outOpen !== live.outputOpen) {
        live.outputOpen = outOpen;
        if (!outOpen) outputWin = null;
        changed = true;
      }

      const stOpen = !!(stageWin && !stageWin.closed);
      if (stOpen !== live.stageOpen) {
        live.stageOpen = stOpen;
        if (!stOpen) stageWin = null;
        changed = true;
      }

      if (changed) emit();
      if (!outOpen && !stOpen) { clearInterval(watchTimer); watchTimer = null; }
    }, 1200);
  }
  const watchOutput = watchWindows;

  /* ---------- loading & navigation ---------- */

  function load(song, startIndex) {
    live.songId = song ? song.id : null;
    live.slides = song ? Store.buildSlides(song, Store.settings) : [];
    live.index = startIndex == null ? -1 : Math.max(-1, Math.min(startIndex, live.slides.length - 1));
    push();
  }

  /* Rebuild after an edit while keeping position if we can. */
  function refresh(song) {
    if (!song || song.id !== live.songId) { emit(); return; }
    const prev = currentSlide();
    live.slides = Store.buildSlides(song, Store.settings);
    if (prev) {
      let i = live.slides.findIndex((s) => s.id === prev.id);
      if (i < 0) i = live.slides.findIndex((s) => s.sectionId === prev.sectionId && s.part === prev.part);
      if (i < 0) i = live.slides.findIndex((s) => s.sectionId === prev.sectionId);
      live.index = i >= 0 ? i : Math.min(live.index, live.slides.length - 1);
    }
    push();
  }

  function go(index) {
    if (!live.slides.length) return;
    live.index = Math.max(0, Math.min(index, live.slides.length - 1));
    if (live.mode !== 'normal') live.mode = 'normal';
    push();
    armAuto();
  }

  function next() {
    if (live.mode !== 'normal') { live.mode = 'normal'; push(); return; }
    if (live.index + 1 < live.slides.length) go(live.index + 1);
    else if (global.WS_UI && global.WS_UI.advanceToNextSongInSet) global.WS_UI.advanceToNextSongInSet();
  }

  function prev() {
    if (live.mode !== 'normal') { live.mode = 'normal'; push(); return; }
    if (live.index > 0) go(live.index - 1);
  }

  function setMode(mode) {
    live.mode = live.mode === mode ? 'normal' : mode;
    push();
    if (live.mode === 'normal') armAuto(); else clearAuto();
  }

  /* Count down to a moment, then hold on the welcome text. Minutes rather
     than a clock time: "we start in ten minutes" is how anyone actually
     thinks about it two minutes before a service. */
  function startCountdown(minutes) {
    live.countdownTo = Date.now() + Math.max(0, minutes) * 60000;
    live.mode = 'countdown';
    clearAuto();
    push();
  }

  function stopCountdown() {
    live.countdownTo = 0;
    if (live.mode === 'countdown') live.mode = 'normal';
    push();
  }

  /* ---------- stage display ---------- */

  function openStage() {
    if (global.__lumenNative) {
      global.open('stage.html', 'lumenStage');
      live.stageOpen = !live.stageOpen;
      emit();
      if (live.stageOpen) push();
      return { ok: true, native: true };
    }
    try {
      stageWin = global.open('stage.html', 'lumenStage', 'width=1100,height=620,menubar=no,toolbar=no,location=no,status=no');
    } catch (e) { stageWin = null; }
    if (!stageWin) { live.stageOpen = false; emit(); return { ok: false, reason: 'blocked' }; }
    live.stageOpen = true;
    try { stageWin.focus(); } catch (e) {}
    setTimeout(push, 350);
    setTimeout(watchWindows, 1000);
    emit();
    return { ok: true };
  }

  function closeStage() {
    if (global.__lumenNative) { return openStage(); }
    if (stageWin && !stageWin.closed) { try { stageWin.close(); } catch (e) {} }
    stageWin = null;
    live.stageOpen = false;
    emit();
  }

  /* ---------- messages back from the output window ---------- */

  global.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ws:ready') { live.outputOpen = true; push(); }
    else if (msg.type === 'ws:closed') { live.outputOpen = false; outputWin = null; emit(); }
    else if (msg.type === 'ws:stageReady') { live.stageOpen = true; push(); }
    else if (msg.type === 'ws:stageClosed') { live.stageOpen = false; stageWin = null; emit(); }
    else if (msg.type === 'ws:key' && global.WS_UI && global.WS_UI.handleKey) {
      global.WS_UI.handleKey(msg.key);
    }
  });

  global.addEventListener('beforeunload', () => {
    if (outputWin && !outputWin.closed) { try { outputWin.close(); } catch (e) {} }
    if (stageWin && !stageWin.closed) { try { stageWin.close(); } catch (e) {} }
  });

  global.Present = {
    live,
    subscribe, push,
    openOutput, closeOutput,
    openStage, closeStage,
    isOutputOpen: () => !!(outputWin && !outputWin.closed),
    isStageOpen: () => !!(stageWin && !stageWin.closed),
    setAuto, armAuto, clearAuto,
    startCountdown, stopCountdown,
    load, refresh, go, next, prev, setMode,
    currentSlide, nextSlide, payload,
  };
})(window);
