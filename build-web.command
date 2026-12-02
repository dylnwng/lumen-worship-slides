#!/bin/bash
# Build a folder you can publish to any static host.
#
# The published copy is the app only — no server.py, no .command scripts, no
# library. Those are for running Lumen on your own machine; on a web host they
# would do nothing except sit there as downloadable files.
#
# Drop the resulting folder on Netlify, Cloudflare Pages or GitHub Pages.

set -e
SRC="$(cd "$(dirname "$0")" && pwd)"
OUT="$SRC/web-build"

echo ""
echo "  Building the publishable copy…"

rm -rf "$OUT"
mkdir -p "$OUT"

for item in index.html audience.html stage.html sw.js manifest.webmanifest icon.svg js css scenes; do
  [ -e "$SRC/$item" ] && cp -R "$SRC/$item" "$OUT/"
done

# GitHub Pages runs Jekyll by default, which skips files and folders starting
# with an underscore. Nothing here does, but this makes it serve the tree
# verbatim regardless.
touch "$OUT/.nojekyll"

find "$OUT" -name '.DS_Store' -delete 2>/dev/null || true

COUNT=$(find "$OUT" -type f | wc -l | tr -d ' ')
SIZE=$(du -sh "$OUT" | cut -f1)

echo "  Done: $COUNT files, $SIZE"
echo "  Folder: $OUT"
echo ""
echo "  Publish it:"
echo "    Netlify           drag the web-build folder onto app.netlify.com/drop"
echo "    Cloudflare Pages  dash.cloudflare.com -> Workers & Pages -> upload"
echo "    GitHub Pages      commit its contents, then Settings -> Pages"
echo ""
echo "  Everyone who opens the link keeps their own songs in their own"
echo "  browser. Remind them to use Export backup."
echo ""
# Only pause when a person double-clicked this; CI has no keyboard.
if [ -t 0 ]; then read -r -p "  Press Return to close." _; fi
