/* render.js — draws a slide into any 16:9 box. Shared by the operator
   previews and the audience output window so they look identical.

   Layers, back to front:
     .ws-bg     colour / gradient / photo / looping video
     .ws-dim    optional darkening wash over the background
     .ws-body   > .ws-panel > .ws-text   the lyrics, on an optional scrim panel
     .ws-label  section name, top left
     .ws-footer copyright line, bottom */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function hexToRgb(hex) {
    const m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return { r: 255, g: 255, b: 255 };
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }

  function rgba(hex, alphaPercent) {
    const c = hexToRgb(hex);
    const a = Math.max(0, Math.min(100, alphaPercent == null ? 100 : alphaPercent)) / 100;
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a.toFixed(3) + ')';
  }

  /* Resolve a stored media item, if the theme points at one. */
  function mediaFor(theme) {
    if (!theme.bgMediaId) return null;
    if (typeof global.Media === 'undefined') return null;
    return global.Media.ensure(theme.bgMediaId);
  }

  function logoSource(theme) {
    if (theme.logoMediaId && typeof global.Media !== 'undefined') {
      const hit = global.Media.ensure(theme.logoMediaId);
      if (hit) return hit.url;
      return '';                       // still loading; media:ready will redraw
    }
    return theme.logoImage || '';
  }

  /* mm:ss, or h:mm:ss once it is worth showing hours. */
  function formatRemaining(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = total % 60;
    const pad = (n) => (n < 10 ? '0' + n : String(n));
    return h ? h + ':' + pad(m) + ':' + pad(sec) : m + ':' + pad(sec);
  }

  function textShadow(theme, unit) {
    const amt = Math.max(0, Math.min(100, theme.shadow == null ? 50 : theme.shadow));
    if (!amt) return 'none';
    const blur = (amt / 100) * unit * 1.1;
    const off = (amt / 100) * unit * 0.28;
    return '0 ' + off.toFixed(2) + 'px ' + blur.toFixed(2) + 'px rgba(0,0,0,' + (0.25 + amt / 180).toFixed(2) + ')';
  }

  function footerText(song, settings) {
    if (!song) return '';
    const bits = [];
    if (song.authors) bits.push(song.authors);
    if (song.copyright) bits.push(song.copyright.replace(/^©?\s*/, '© '));
    if (song.ccliNumber) bits.push('CCLI Song #' + song.ccliNumber);
    const lic = settings && settings.ccliLicense;
    if (lic) bits.push('CCLI License #' + lic);
    return bits.join('  •  ');
  }

  function ensureStructure(box) {
    if (box._ws) return box._ws;
    box.classList.add('ws-slide');
    box.innerHTML =
      '<div class="ws-bg"></div>' +
      '<div class="ws-dim"></div>' +
      '<div class="ws-label"></div>' +
      '<div class="ws-body"><div class="ws-panel"><div class="ws-text"></div></div></div>' +
      '<img class="ws-logo" alt="">' +
      '<div class="ws-countdown"><div class="ws-count-time"></div><div class="ws-count-note"></div></div>' +
      '<div class="ws-footer"></div>';
    box._ws = {
      bg: box.querySelector('.ws-bg'),
      dim: box.querySelector('.ws-dim'),
      label: box.querySelector('.ws-label'),
      body: box.querySelector('.ws-body'),
      panel: box.querySelector('.ws-panel'),
      text: box.querySelector('.ws-text'),
      footer: box.querySelector('.ws-footer'),
      logo: box.querySelector('.ws-logo'),
      countdown: box.querySelector('.ws-countdown'),
      countTime: box.querySelector('.ws-count-time'),
      countNote: box.querySelector('.ws-count-note'),
      video: null,
    };
    return box._ws;
  }

  /* ---------- background ---------- */

  function paintBackground(parts, theme, mode, unit) {
    const bg = parts.bg;

    if (mode === 'black') {
      stopVideo(parts);
      if (parts.logo) parts.logo.style.display = 'none';
      if (parts.countdown) parts.countdown.style.display = 'none';
      bg.style.backgroundImage = 'none';
      bg.style.backgroundColor = '#000';
      bg.style.filter = 'none';
      parts.dim.style.background = 'transparent';
      return;
    }

    const media = mediaFor(theme);
    const wantsVideo = media && media.type === 'video';

    if (wantsVideo) {
      ensureVideo(parts, media.url);
      bg.style.backgroundImage = 'none';
      bg.style.backgroundColor = '#000';
    } else {
      stopVideo(parts);
      let image = '';
      if (media && media.type === 'image') image = media.url;
      else if (theme.bgType === 'image' && theme.bgImage) image = theme.bgImage;

      if (image) {
        bg.style.backgroundImage = 'url("' + String(image).replace(/"/g, '%22') + '")';
        bg.style.backgroundColor = theme.bgColor || '#000';
        bg.style.backgroundSize = theme.bgFit === 'contain' ? 'contain' : 'cover';
        bg.style.backgroundPosition = 'center';
        bg.style.backgroundRepeat = 'no-repeat';
      } else if (theme.bgType === 'gradient') {
        bg.style.backgroundImage = 'linear-gradient(160deg,' + (theme.bgColor || '#000') + ',' + (theme.bgColor2 || '#222') + ')';
        bg.style.backgroundColor = theme.bgColor || '#000';
      } else {
        bg.style.backgroundImage = 'none';
        bg.style.backgroundColor = theme.bgColor || '#000';
      }
    }

    const blur = Math.max(0, theme.bgBlur || 0);
    bg.style.filter = blur ? 'blur(' + (blur * unit * 0.1).toFixed(2) + 'px)' : 'none';
    // a blurred layer pulls in transparent edges, so scale it up slightly
    bg.style.transform = blur ? 'scale(' + (1 + blur / 90).toFixed(3) + ')' : 'none';

    const dim = Math.max(0, Math.min(95, theme.bgDim == null ? 0 : theme.bgDim));
    parts.dim.style.background = dim ? 'rgba(0,0,0,' + (dim / 100).toFixed(2) + ')' : 'transparent';
  }

  function ensureVideo(parts, url) {
    if (parts.video && parts.video.dataset.src === url) return;
    stopVideo(parts);
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.autoplay = true;
    v.playsInline = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.dataset.src = url;
    v.src = url;
    v.className = 'ws-video';
    parts.bg.appendChild(v);
    parts.video = v;
    const p = v.play();
    if (p && p.catch) p.catch(() => { /* autoplay refused; poster frame still shows */ });
  }

  function stopVideo(parts) {
    if (!parts.video) return;
    try { parts.video.pause(); } catch (e) {}
    parts.video.remove();
    parts.video = null;
  }

  /* ---------- fitting ---------- */

  function fit(parts, unit, theme, footerReserve) {
    const bodyCS = global.getComputedStyle(parts.body);
    const panelCS = global.getComputedStyle(parts.panel);

    const padX = (parseFloat(bodyCS.paddingLeft) || 0) + (parseFloat(bodyCS.paddingRight) || 0) +
                 (parseFloat(panelCS.paddingLeft) || 0) + (parseFloat(panelCS.paddingRight) || 0);
    const padY = (parseFloat(bodyCS.paddingTop) || 0) + (parseFloat(bodyCS.paddingBottom) || 0) +
                 (parseFloat(panelCS.paddingTop) || 0) + (parseFloat(panelCS.paddingBottom) || 0);

    const availW = Math.max(8, parts.body.clientWidth - padX);
    const availH = Math.max(8, parts.body.clientHeight - padY - (footerReserve || 0));

    const maxPx = (theme.maxFontSize || 7) * unit;
    const minPx = Math.max(4, unit * 0.9);

    const fits = () => parts.text.scrollHeight <= availH + 0.5 &&
                       parts.text.scrollWidth <= availW + 0.5;

    // Prefer keeping each written line on one projected line: measure the
    // widest line unwrapped and scale to it, down to a sensible floor.
    let start = maxPx;
    if (theme.avoidWrap !== false) {
      parts.text.style.fontSize = maxPx + 'px';
      parts.text.style.whiteSpace = 'nowrap';
      const widest = parts.text.scrollWidth;
      parts.text.style.whiteSpace = '';
      if (widest > availW && widest > 0) {
        start = Math.max(maxPx * 0.45, maxPx * (availW / widest));
      }
    }

    parts.text.style.fontSize = start + 'px';
    if (fits()) return;

    let lo = minPx, hi = start;
    parts.text.style.fontSize = lo + 'px';
    if (!fits()) return;                 // cannot fit even at the floor; leave it

    for (let i = 0; i < 14 && hi - lo > 0.3; i++) {
      const mid = (lo + hi) / 2;
      parts.text.style.fontSize = mid + 'px';
      if (fits()) lo = mid; else hi = mid;
    }
    parts.text.style.fontSize = lo + 'px';
  }

  /* ---------- main ---------- */

  function renderSlide(box, opts) {
    const theme = opts.theme || {};
    const slide = opts.slide;
    const mode = opts.mode || 'normal';
    const parts = ensureStructure(box);

    const w = box.clientWidth || 1;
    const unit = w / 100;                   // 1 unit = 1% of slide width
    box.style.setProperty('--ws-unit', unit + 'px');
    box.style.backgroundColor = '#000';

    paintBackground(parts, theme, mode, unit);

    const showText = mode === 'normal' && slide && slide.lines && slide.lines.length;
    const showLogo = mode === 'logo';
    const showCountdown = mode === 'countdown';

    // logo: sized as a share of the slide width, never stretched
    const logoUrl = showLogo ? logoSource(theme) : '';
    parts.logo.style.display = showLogo && logoUrl ? 'block' : 'none';
    if (showLogo && logoUrl && parts.logo.getAttribute('src') !== logoUrl) {
      parts.logo.setAttribute('src', logoUrl);
    }
    if (showLogo) {
      const scale = Math.max(5, Math.min(100, theme.logoScale == null ? 42 : theme.logoScale));
      parts.logo.style.width = scale * unit + 'px';
    }

    // countdown to the start of the service
    parts.countdown.style.display = showCountdown ? 'flex' : 'none';
    if (showCountdown) {
      const remaining = (opts.countdownTo || 0) - Date.now();
      const done = remaining <= 0;
      parts.countTime.textContent = done ? (theme.countdownDoneText || '') : formatRemaining(remaining);
      parts.countTime.style.fontSize = unit * (done ? 6 : 13) + 'px';
      parts.countTime.style.color = theme.textColor || '#fff';
      parts.countTime.style.fontFamily = theme.fontFamily || 'sans-serif';
      parts.countTime.style.fontWeight = theme.fontWeight || 700;
      parts.countTime.style.textShadow = textShadow(theme, unit);

      const note = done ? '' : (opts.countdownNote || theme.countdownNote || '');
      parts.countNote.textContent = note;
      parts.countNote.style.display = note ? 'block' : 'none';
      parts.countNote.style.fontSize = unit * 3.4 + 'px';
      parts.countNote.style.color = theme.textColor || '#fff';
      parts.countNote.style.fontFamily = theme.fontFamily || 'sans-serif';
      parts.countNote.style.marginTop = unit * 2 + 'px';
      parts.countNote.style.textShadow = textShadow(theme, unit);
    }

    parts.body.style.padding = (theme.padding == null ? 7 : theme.padding) * unit + 'px';
    parts.body.style.alignItems = theme.vAlign === 'top' ? 'flex-start' : theme.vAlign === 'bottom' ? 'flex-end' : 'center';
    parts.body.style.justifyContent = theme.align === 'left' ? 'flex-start' : theme.align === 'right' ? 'flex-end' : 'center';

    // scrim panel behind the lyrics
    const panelOn = !!theme.panelOn && showText;
    parts.panel.style.display = showText ? 'block' : 'none';
    parts.panel.style.background = panelOn ? rgba(theme.panelColor || '#ffffff', theme.panelOpacity) : 'transparent';
    parts.panel.style.padding = panelOn
      ? ((theme.panelPadY == null ? 3.5 : theme.panelPadY) * unit) + 'px ' + ((theme.panelPadX == null ? 5 : theme.panelPadX) * unit) + 'px'
      : '0';
    parts.panel.style.borderRadius = panelOn ? ((theme.panelRadius || 0) * unit) + 'px' : '0';
    parts.panel.style.backdropFilter = panelOn && theme.panelBlur
      ? 'blur(' + (theme.panelBlur * unit * 0.1).toFixed(2) + 'px)' : '';
    parts.panel.style.webkitBackdropFilter = parts.panel.style.backdropFilter;
    parts.panel.style.width = panelOn && theme.panelWidth === 'band'
      ? ((theme.panelBandWidth == null ? 88 : theme.panelBandWidth)) + '%' : 'auto';

    parts.text.style.color = theme.textColor || '#fff';
    parts.text.style.fontFamily = theme.fontFamily || 'sans-serif';
    parts.text.style.fontWeight = theme.fontWeight || 700;
    parts.text.style.lineHeight = theme.lineHeight || 1.22;
    parts.text.style.textAlign = theme.align || 'center';
    parts.text.style.textTransform = theme.uppercase ? 'uppercase' : 'none';
    parts.text.style.letterSpacing = ((theme.letterSpacing || 0) / 100) + 'em';
    parts.text.style.textShadow = textShadow(theme, unit);
    parts.text.style.webkitTextStroke = theme.outline ? (theme.outline / 100 * unit).toFixed(2) + 'px rgba(0,0,0,.85)' : '';

    // A scripture slide's footer is its reference, not a copyright line.
    let ft = '';
    if (showText) {
      if (slide.reference) ft = slide.reference;
      else if (theme.showFooter) ft = footerText(opts.song, opts.settings);
    }

    if (showText) {
      parts.text.innerHTML = slide.lines.map((l) => '<div class="ws-line">' + esc(l) + '</div>').join('');
      parts.text.style.visibility = 'visible';
      const reserve = ft ? unit * 1.45 * 1.35 + unit * 1.8 : 0;
      fit(parts, unit, theme, reserve);
    } else {
      parts.text.innerHTML = '';
      parts.text.style.visibility = 'hidden';
    }

    const wantLabel = theme.showLabel && showText && slide.label;
    parts.label.textContent = wantLabel ? slide.label : '';
    parts.label.style.display = wantLabel ? 'block' : 'none';
    parts.label.style.fontSize = unit * 2.2 + 'px';
    parts.label.style.color = theme.labelColor || theme.textColor || '#fff';
    parts.label.style.padding = unit * 2.5 + 'px ' + unit * 3 + 'px';

    parts.footer.textContent = ft;
    parts.footer.style.display = ft ? 'block' : 'none';
    parts.footer.style.fontSize = unit * 1.45 + 'px';
    parts.footer.style.color = theme.footerColor || theme.textColor || '#fff';
    parts.footer.style.padding = '0 ' + unit * 3 + 'px ' + unit * 1.8 + 'px';
  }

  global.SlideRender = { renderSlide, footerText, esc, rgba };
})(window);
