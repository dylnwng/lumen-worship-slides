/* dragsort.js — drag to reorder, with a mouse or a finger.

   Built on pointer events rather than HTML5 drag-and-drop, which never fires
   on touch: a tablet by the sound desk is a normal way to run a service, and
   `dragstart` simply does not happen there.

   Works for a vertical list and for chips that wrap across several rows: the
   insertion point is found from the nearest item, using the axis that
   actually separates it from the pointer, so the same helper serves both. */
(function (global) {
  'use strict';

  const THRESHOLD = 5;        // px of movement before it counts as a drag,
                              // so a plain click still reaches the item

  function attach(container, options) {
    if (!container) return function () {};
    const opts = options || {};
    const itemSelector = opts.itemSelector || 'li';
    const onDrop = opts.onDrop || function () {};
    const handleSelector = opts.handleSelector || null;
    const ignoreSelector = opts.ignoreSelector || 'button, a, input, select, textarea, [data-act], [data-no-drag]';
    const inline = opts.orientation === 'inline';   // chips in a wrapping row

    let state = null;

    function items() {
      return Array.prototype.slice.call(container.querySelectorAll(itemSelector));
    }

    function cleanUp() {
      if (!state) return;
      if (state.el) {
        state.el.classList.remove('ds-dragging');
        state.el.style.transform = '';
      }
      if (state.marker && state.marker.parentNode) state.marker.parentNode.removeChild(state.marker);
      container.classList.remove('ds-active');
      try { if (state.pointerId != null) container.releasePointerCapture(state.pointerId); } catch (e) {}
      state = null;
    }

    /* Where would a drop land right now?

       The axis matters. In a vertical list only Y can say whether the
       pointer is above or below an item — comparing X put every drop before
       the row under the cursor, because the grip sits at the far left. In a
       wrapping row of chips it is the other way around, except when the
       pointer is between rows. */
    function targetIndex(x, y) {
      const list = state.rects;
      let bestIndex = 0;
      let bestDistance = Infinity;
      let after = false;

      list.forEach((r, i) => {
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;

        if (inline) {
          const withinRow = y >= r.top && y <= r.bottom;
          const distance = withinRow
            ? Math.abs(x - cx)
            : Math.abs(y - cy) * 2 + Math.abs(x - cx) * 0.2;
          if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = i;
            after = withinRow ? x > cx : y > cy;
          }
        } else {
          const distance = Math.abs(y - cy);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = i;
            after = y > cy;
          }
        }
      });

      return bestIndex + (after ? 1 : 0);
    }

    /* The marker is positioned absolutely rather than inserted into the flow.
       In the flow it pushed the rows down by its own height, which made the
       positions measured at drag start wrong by a few pixels — enough to drop
       an item one place short of where it was aimed. */
    function showMarker(index) {
      if (!state.marker) {
        state.marker = document.createElement('div');
        state.marker.className = 'ds-marker';
        state.marker.style.position = 'absolute';
        container.appendChild(state.marker);
      }

      const box = container.getBoundingClientRect();
      const offsetTop = (r) => r - box.top + container.scrollTop;
      const offsetLeft = (r) => r - box.left + container.scrollLeft;
      const list = state.rects;
      const m = state.marker.style;

      if (inline) {
        const ref = list[Math.min(index, list.length - 1)];
        const atEnd = index >= list.length;
        m.left = offsetLeft(atEnd ? ref.right + 2 : ref.left - 3) + 'px';
        m.top = offsetTop(ref.top + 2) + 'px';
        m.height = Math.max(12, ref.height - 4) + 'px';
        m.width = '2px';
        m.right = 'auto';
      } else {
        const ref = list[Math.min(index, list.length - 1)];
        const atEnd = index >= list.length;
        m.top = offsetTop(atEnd ? ref.bottom : ref.top) - 1 + 'px';
        m.left = '0px';
        m.right = '0px';
        m.width = 'auto';
        m.height = '2px';
      }
    }

    container.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;            // left button / touch only
      if (ignoreSelector && e.target.closest(ignoreSelector)) return;
      if (handleSelector && !e.target.closest(handleSelector)) return;

      const el = e.target.closest(itemSelector);
      if (!el || !container.contains(el)) return;

      const list = items();
      state = {
        el: el,
        fromIndex: list.indexOf(el),
        startX: e.clientX,
        startY: e.clientY,
        pointerId: e.pointerId,
        dragging: false,
        rects: null,
        marker: null,
        toIndex: -1,
      };
    });

    container.addEventListener('pointermove', (e) => {
      if (!state) return;

      if (!state.dragging) {
        if (Math.abs(e.clientX - state.startX) < THRESHOLD &&
            Math.abs(e.clientY - state.startY) < THRESHOLD) return;
        state.dragging = true;
        if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
        // measure once, at the moment dragging begins
        state.rects = items().map((el) => el.getBoundingClientRect());
        state.el.classList.add('ds-dragging');
        container.classList.add('ds-active');
        try { container.setPointerCapture(e.pointerId); } catch (err) {}
      }

      e.preventDefault();
      state.el.style.transform = 'translate(' + (e.clientX - state.startX) + 'px,' +
                                 (e.clientY - state.startY) + 'px)';
      const index = targetIndex(e.clientX, e.clientY);
      if (index !== state.toIndex) {
        state.toIndex = index;
        showMarker(index);
      }
    });

    function finish(commit) {
      if (!state) return;
      const from = state.fromIndex;
      let to = state.toIndex;
      const wasDragging = state.dragging;
      cleanUp();
      if (!wasDragging || !commit || to < 0) return;
      if (to > from) to -= 1;                    // the item itself leaves the list
      if (to === from || from < 0) return;
      onDrop(from, to);
    }

    container.addEventListener('pointerup', () => finish(true));
    container.addEventListener('pointercancel', () => finish(false));

    document.addEventListener('keydown', function escape(e) {
      if (e.key === 'Escape' && state) finish(false);
    });

    return function detach() { cleanUp(); };
  }

  /* Move an item within an array, returning a new array. */
  function move(list, from, to) {
    const out = list.slice();
    const [item] = out.splice(from, 1);
    out.splice(to, 0, item);
    return out;
  }

  global.DragSort = { attach, move };
})(window);
