/* scenes.js — the backgrounds that ship with Lumen.

   These were drawn as SVG gradients at first, which kept the download tiny
   but never looked like photographs, because they weren't. They are now real
   photographs, every one CC0 or public domain, so they can be bundled and
   redistributed with no attribution obligation and nothing to clear. The
   sources are listed in scenes/CREDITS.md.

   Each is 1920x1080 and centre-cropped, chosen for calm middles: a projector
   slide needs somewhere for the words to sit. */
(function (global) {
  'use strict';

  const SCENES = [
    { id: 'sunrise-lake',  name: 'Sunrise lake',  file: 'scenes/sunrise-lake.jpg' },
    { id: 'misty-forest',  name: 'Misty forest',  file: 'scenes/misty-forest.jpg' },
    { id: 'mountain-mist', name: 'Mountain mist', file: 'scenes/mountain-mist.jpg' },
    { id: 'forest-light',  name: 'Forest light',  file: 'scenes/forest-light.jpg' },
    { id: 'ocean-calm',    name: 'Calm sea',      file: 'scenes/ocean-calm.jpg' },
    { id: 'golden-field',  name: 'Golden field',  file: 'scenes/golden-field.jpg' },
    { id: 'dusk-sky',      name: 'Dusk sky',      file: 'scenes/dusk-sky.jpg' },
    { id: 'still-water',   name: 'Still water',   file: 'scenes/still-water.jpg' },
  ];

  /* A path relative to the page, so it works from the app, from a plain
     folder, and from a site served out of a subdirectory. */
  function dataUri(id) {
    const scene = SCENES.filter((s) => s.id === id)[0];
    return scene ? scene.file : '';
  }

  function list() {
    return SCENES.map((s) => ({ id: s.id, name: s.name, uri: s.file }));
  }

  global.Scenes = { list, dataUri, SCENES };
})(window);
