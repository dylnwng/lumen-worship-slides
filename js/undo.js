/* undo.js — a short history of reversible actions.

   The rule here is that anything which can destroy work records how to put it
   back BEFORE it happens, so undo never has to reconstruct anything. Each
   entry carries a label, because "Undo" on its own leaves you guessing what
   is about to change.

   Deliberately small: the last 40 actions, no redo. Redo matters in a
   drawing program; on a Sunday morning what you want is to put back the song
   you just deleted by mistake, once, immediately. */
(function (global) {
  'use strict';

  const LIMIT = 40;
  const stack = [];
  const listeners = [];

  function subscribe(fn) {
    listeners.push(fn);
    return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
  }

  function emit() {
    listeners.forEach((fn) => { try { fn(stack); } catch (e) { console.error(e); } });
  }

  /* label: what the user did, phrased so "Undo <label>" reads correctly.
     revert: puts it back. Anything it needs must be captured now, not later. */
  function record(label, revert) {
    if (typeof revert !== 'function') return;
    stack.push({ label: label, revert: revert, at: Date.now() });
    while (stack.length > LIMIT) stack.shift();
    emit();
  }

  /* Capture a song exactly as it stands, for actions that rewrite one. */
  function snapshotSong(song) {
    return song ? JSON.parse(JSON.stringify(song)) : null;
  }

  function recordSongChange(label, song) {
    const before = snapshotSong(song);
    if (!before) return;
    record(label, () => {
      Store.state.songs[before.id] = before;
      // If the song was deleted after this snapshot, putting it back in the
      // library while it also sat in the trash left it in both at once.
      if (Store.state.trash && Store.state.trash[before.id]) {
        delete Store.state.trash[before.id];
        if (typeof global.Sync !== 'undefined' && global.Sync.forgetDeletion) {
          global.Sync.forgetDeletion(before.id);
        }
      }
      Store.emit();
      if (global.Present && global.Present.live.songId === before.id) {
        global.Present.refresh(before);
      }
    });
  }

  function canUndo() { return stack.length > 0; }
  function peek() { return stack.length ? stack[stack.length - 1] : null; }

  function undo() {
    const entry = stack.pop();
    if (!entry) return null;
    try {
      entry.revert();
    } catch (e) {
      console.error('Undo failed:', e);
      emit();
      return { label: entry.label, failed: true };
    }
    emit();
    return { label: entry.label };
  }

  function clear() { stack.length = 0; emit(); }

  global.Undo = { record, recordSongChange, snapshotSong, undo, canUndo, peek, clear, subscribe,
                  get depth() { return stack.length; } };
})(window);
