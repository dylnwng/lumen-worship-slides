/* livelink.js — the projector follows the operator through the server.

   The output screen used to be a pop-up spawned by the operator's window,
   talking back through `window.opener`. That worked, but it meant the
   projector could only ever be another window of the same browser on the
   same machine, and if the operator's window went away the screen went with
   it.

   Going through the server instead means the output can be anything that can
   reach it — a second laptop, a tablet, a mini PC wired to the projector, or
   a window the native app opens for itself — and it keeps showing the
   current slide even if the operator's browser is restarted.

   Server-sent events when they work, polling when they do not. */
(function (global) {
  'use strict';

  const STREAM = 'api/live/stream';
  const SNAPSHOT = 'api/live';
  const POLL_MS = 400;

  const state = { connected: false, via: '', rev: -1, lastAt: 0 };

  function sameRev(rev) {
    if (rev === state.rev) return true;
    state.rev = rev;
    return false;
  }

  /* onState({ output, stage, rev }) */
  function subscribe(onState) {
    let stopped = false;
    let source = null;
    let pollTimer = null;

    function deliver(snap) {
      if (!snap || sameRev(snap.rev)) return;
      state.lastAt = Date.now();
      try { onState(snap); } catch (e) { console.error('live state handler failed', e); }
    }

    function startPolling(reason) {
      if (stopped || pollTimer) return;
      state.via = 'polling';
      if (reason) console.info('Live updates via polling:', reason);
      const tick = () => {
        if (stopped) return;
        fetch(SNAPSHOT, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((snap) => { state.connected = !!snap; deliver(snap); })
          .catch(() => { state.connected = false; });
      };
      tick();
      pollTimer = setInterval(tick, POLL_MS);
    }

    function startStream() {
      if (typeof global.EventSource === 'undefined') { startPolling('no EventSource'); return; }
      try {
        source = new global.EventSource(STREAM);
      } catch (e) {
        startPolling('EventSource refused');
        return;
      }

      source.addEventListener('open', () => {
        state.connected = true;
        state.via = 'stream';
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      });

      source.addEventListener('state', (e) => {
        try { deliver(JSON.parse(e.data)); } catch (err) { /* malformed frame */ }
      });

      source.addEventListener('error', () => {
        state.connected = false;
        // EventSource retries by itself; poll meanwhile so the screen is
        // never stuck on an old slide while it reconnects.
        startPolling('stream interrupted');
      });
    }

    startStream();

    return function unsubscribe() {
      stopped = true;
      if (source) { try { source.close(); } catch (e) {} source = null; }
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    };
  }

  /* The operator publishes; throttled, since dragging a slider should not
     post thirty times a second. */
  let pending = null;
  let sending = false;
  let timer = null;

  function flush() {
    if (!pending || sending) return;
    sending = true;
    const body = JSON.stringify(pending);
    pending = null;
    fetch(SNAPSHOT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body,
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => {}).then(() => {
      sending = false;
      if (pending) flush();
    });
  }

  function publish(output, stage) {
    pending = { output: output, stage: stage };
    if (timer) return;
    timer = setTimeout(() => { timer = null; flush(); }, 60);
  }

  global.LiveLink = { subscribe, publish, state };
})(window);
