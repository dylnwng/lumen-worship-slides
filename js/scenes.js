/* scenes.js — built-in nature backgrounds, drawn as SVG.

   Vector rather than stock photography: nothing to license, nothing to
   download, a couple of KB each, and they stay sharp on any projector.
   Each scene keeps its detail at the top and bottom and stays calm through
   the middle band, which is where the lyrics sit. */
(function (global) {
  'use strict';

  const W = 1920, H = 1080;

  function svg(inner, defs) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">' +
      '<defs>' + (defs || '') + '</defs>' + inner + '</svg>';
  }

  function lin(id, stops, x1, y1, x2, y2) {
    return '<linearGradient id="' + id + '" x1="' + (x1 || 0) + '" y1="' + (y1 == null ? 0 : y1) + '" x2="' + (x2 || 0) + '" y2="' + (y2 == null ? 1 : y2) + '">' +
      stops.map((s) => '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' + (s[2] != null ? ' stop-opacity="' + s[2] + '"' : '') + '/>').join('') +
      '</linearGradient>';
  }

  function rad(id, stops, cx, cy, r) {
    return '<radialGradient id="' + id + '" cx="' + cx + '" cy="' + cy + '" r="' + r + '">' +
      stops.map((s) => '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' + (s[2] != null ? ' stop-opacity="' + s[2] + '"' : '') + '/>').join('') +
      '</radialGradient>';
  }

  const sky = '<rect width="' + W + '" height="' + H + '" fill="url(#sky)"/>';

  /* A ridge line across the canvas: y is the base height, amp the undulation. */
  function ridge(y, amp, fill, seed) {
    let d = 'M0,' + H + ' L0,' + y;
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const x = (W / steps) * i;
      const prevX = (W / steps) * (i - 1);
      const cx = (prevX + x) / 2;
      const cy = y + Math.sin((i + seed) * 1.7) * amp;
      d += ' Q' + cx + ',' + cy + ' ' + x + ',' + (y + Math.sin((i + seed) * 1.1) * amp * 0.6);
    }
    return '<path d="' + d + ' L' + W + ',' + H + ' Z" fill="' + fill + '"/>';
  }

  /* Conifer silhouettes along the foot of the image. */
  function trees(baseY, count, height, fill, seed) {
    let out = '';
    for (let i = 0; i < count; i++) {
      const x = (W / count) * i + ((Math.sin(i * 12.9898 + seed) * 43758.5453) % 1) * (W / count) * 0.8;
      const h = height * (0.65 + (Math.abs(Math.sin(i * 3.1 + seed)) * 0.6));
      const w = h * 0.22;
      out += '<path d="M' + x + ',' + baseY + ' L' + (x - w) + ',' + baseY +
             ' L' + x + ',' + (baseY - h) + ' L' + (x + w) + ',' + baseY + ' Z" fill="' + fill + '"/>';
    }
    return out;
  }

  /* A leafy silhouette hanging from the top edge, with an optional dark band
     along the bottom. Straight vertical trunks read as railings; foliage
     around the edges reads as woodland and leaves the middle clear for the
     lyrics, which is where they sit. */
  function canopy(depth, fill, seed, count) {
    let out = '<rect width="' + W + '" height="' + (depth * 0.16).toFixed(0) + '" fill="' + fill + '"/>';
    for (let i = 0; i < count; i++) {
      const j = Math.abs(Math.sin(i * 5.3 + seed)) % 1;
      const k = Math.abs(Math.sin(i * 2.7 + seed * 1.4)) % 1;
      const m = Math.abs(Math.sin(i * 3.9 + seed * 0.7)) % 1;
      const x = (W / count) * i + j * (W / count) * 1.4;
      const r = depth * (0.18 + k * 0.5);
      const y = depth * 0.2 + m * depth * 0.5;
      out += '<ellipse cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) +
             '" rx="' + (r * 1.7).toFixed(0) + '" ry="' + r.toFixed(0) + '" fill="' + fill + '"/>';
    }
    return out;
  }

  function ground(topY, fill) {
    return '<rect y="' + topY + '" width="' + W + '" height="' + (H - topY) + '" fill="' + fill + '"/>';
  }

  const SCENES = [
    {
      id: 'sunrise-forest',
      name: 'Sunrise forest',
      build: () => svg(
        sky +
        '<circle cx="960" cy="520" r="300" fill="url(#glow)"/>' +
        trees(980, 34, 300, '#2a1403', 3.4) + trees(1010, 22, 190, '#160a01', 7.2) + ground(1000, 'url(#floor)') +
        '<rect width="' + W + '" height="' + H + '" fill="url(#haze)"/>',
        lin('sky', [[0, '#311503'], [0.45, '#b2560c'], [0.72, '#f0a23a'], [1, '#ffd98c']]) +
        rad('glow', [[0, '#fff4d0', 0.95], [0.45, '#ffc864', 0.45], [1, '#ff9a2e', 0]], 0.5, 0.5, 0.5) +
        lin('haze', [[0, '#3a1a06', 0.3], [0.45, '#e0912c', 0.12], [1, '#1d0d02', 0.4]]) + lin('floor', [[0, '#5e3a10'], [1, '#241504']])
      ),
    },
    {
      id: 'mountain-dawn',
      name: 'Mountain dawn',
      build: () => svg(
        sky +
        '<circle cx="1340" cy="430" r="150" fill="url(#glow)"/>' +
        ridge(640, 70, '#3c5a6e', 1) +
        ridge(760, 90, '#2a4151', 3) +
        ridge(880, 60, '#172834', 5),
        lin('sky', [[0, '#13223a'], [0.5, '#53708f'], [0.8, '#d79b74'], [1, '#f6c89a']]) +
        rad('glow', [[0, '#fff0d8', 0.9], [1, '#f3b073', 0]], 0.5, 0.5, 0.5)
      ),
    },
    {
      id: 'ocean-horizon',
      name: 'Ocean horizon',
      build: () => svg(
        sky +
        '<circle cx="700" cy="600" r="190" fill="url(#glow)"/>' +
        '<rect y="648" width="' + W + '" height="' + (H - 648) + '" fill="url(#sea)"/>' +
        '<rect y="648" width="' + W + '" height="' + (H - 648) + '" fill="url(#shimmer)"/>',
        lin('sky', [[0, '#0c1f3d'], [0.55, '#3f6f9e'], [0.85, '#e8b487'], [1, '#ffdcae']]) +
        lin('sea', [[0, '#8fb6cf'], [0.25, '#2b5d85'], [1, '#0b2338']]) +
        rad('glow', [[0, '#fff6e2', 0.85], [1, '#ffbe73', 0]], 0.5, 0.5, 0.5) +
        lin('shimmer', [[0, '#ffd9a0', 0.4], [0.3, '#ffffff', 0.05], [1, '#000000', 0.25]])
      ),
    },
    {
      id: 'misty-hills',
      name: 'Misty hills',
      build: () => svg(
        sky +
        ridge(600, 50, '#5f7f73', 2) +
        '<rect y="560" width="' + W + '" height="260" fill="url(#mist1)"/>' +
        ridge(760, 60, '#3c5a52', 4) +
        '<rect y="720" width="' + W + '" height="240" fill="url(#mist2)"/>' +
        ridge(910, 40, '#223834', 6),
        lin('sky', [[0, '#9fb9b4'], [0.55, '#cfdcd6'], [1, '#eef2ec']]) +
        lin('mist1', [[0, '#ffffff', 0], [0.6, '#ffffff', 0.55], [1, '#ffffff', 0]]) +
        lin('mist2', [[0, '#ffffff', 0], [0.5, '#f2f6f3', 0.5], [1, '#ffffff', 0]])
      ),
    },
    {
      id: 'aurora-night',
      name: 'Aurora night',
      build: () => svg(
        sky +
        '<ellipse cx="760" cy="420" rx="820" ry="230" fill="url(#aur1)" transform="rotate(-12 760 420)"/>' +
        '<ellipse cx="1240" cy="330" rx="640" ry="170" fill="url(#aur2)" transform="rotate(9 1240 330)"/>' +
        trees(H, 26, 230, '#070d16', 9),
        lin('sky', [[0, '#040914'], [0.6, '#0a1b33'], [1, '#132b45']]) +
        rad('aur1', [[0, '#5ef2c0', 0.5], [0.55, '#2f8f9e', 0.22], [1, '#0a1b33', 0]], 0.5, 0.5, 0.5) +
        rad('aur2', [[0, '#9b7bf0', 0.38], [0.6, '#4a5ec4', 0.14], [1, '#0a1b33', 0]], 0.5, 0.5, 0.5)
      ),
    },
    {
      id: 'golden-field',
      name: 'Golden field',
      build: () => svg(
        sky +
        '<circle cx="1180" cy="560" r="230" fill="url(#glow)"/>' +
        ridge(700, 40, '#b4832c', 2) +
        ridge(820, 50, '#8a5f19', 4) +
        '<rect y="760" width="' + W + '" height="320" fill="url(#foot)"/>',
        lin('sky', [[0, '#3c2a10'], [0.45, '#c08a2c'], [0.78, '#f2bd58'], [1, '#ffe4a1']]) +
        rad('glow', [[0, '#fffbe8', 0.9], [1, '#ffcc6b', 0]], 0.5, 0.5, 0.5) +
        lin('foot', [[0, '#70480f', 0], [1, '#2c1b04', 0.75]])
      ),
    },
    {
      id: 'deep-forest',
      name: 'Deep forest',
      build: () => svg(
        sky +
        '<circle cx="1050" cy="300" r="340" fill="url(#shaft)"/>' +
        canopy(200, '#0b1b0c', 1.9, 12) + trees(1000, 26, 250, '#0a1708', 4.6) + ground(1015, '#081206') +
        '<rect width="' + W + '" height="' + H + '" fill="url(#vig)"/>',
        lin('sky', [[0, '#0d2410'], [0.5, '#22501f'], [1, '#0a1a0b']]) +
        rad('shaft', [[0, '#dff6c0', 0.5], [0.5, '#7fbb52', 0.16], [1, '#143317', 0]], 0.5, 0.5, 0.5) +
        rad('vig', [[0, '#000000', 0], [0.65, '#000000', 0.15], [1, '#000000', 0.6]], 0.5, 0.45, 0.75)
      ),
    },
    {
      id: 'dusk-sky',
      name: 'Dusk sky',
      build: () => svg(
        sky +
        '<ellipse cx="520" cy="700" rx="760" ry="120" fill="url(#cloud1)"/>' +
        '<ellipse cx="1420" cy="560" rx="620" ry="90" fill="url(#cloud2)"/>' +
        ridge(930, 30, '#241732', 7),
        lin('sky', [[0, '#1b1038'], [0.45, '#5c3570'], [0.75, '#c2607a'], [1, '#f0a97f']]) +
        rad('cloud1', [[0, '#ffb98f', 0.5], [1, '#5c3570', 0]], 0.5, 0.5, 0.5) +
        rad('cloud2', [[0, '#ffd2a8', 0.4], [1, '#5c3570', 0]], 0.5, 0.5, 0.5)
      ),
    },
  ];

  const cache = {};

  function dataUri(id) {
    if (cache[id]) return cache[id];
    const scene = SCENES.filter((s) => s.id === id)[0];
    if (!scene) return '';
    // encodeURIComponent keeps this valid in a CSS url() without base64 bulk
    cache[id] = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(scene.build());
    return cache[id];
  }

  function list() {
    return SCENES.map((s) => ({ id: s.id, name: s.name, uri: dataUri(s.id) }));
  }

  global.Scenes = { list, dataUri, SCENES };
})(window);
