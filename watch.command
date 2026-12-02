#!/bin/bash
# Keep the installed Lumen.app in step with this folder.
#
# Double-click this while you are editing. Every change you save is copied
# into ~/Applications/Lumen.app within a second or two, and the Lumen window
# refreshes itself — unless a slide is live or the output screen is open, in
# which case it offers the reload rather than taking it.
#
# This has to run from here rather than from inside the app: macOS does not
# let an unsigned app read ~/Desktop, but it does let your Terminal.
#
# Leave the window open while you work. Ctrl-C stops watching; the app keeps
# running either way.

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Applications/Lumen.app/Contents/Resources/site"

if [ ! -d "$DEST" ]; then
  echo ""
  echo "  Lumen is not installed yet. Run install.command first."
  echo ""
  read -r -p "  Press Return to close." _
  exit 1
fi

echo ""
echo "  Watching for changes"
echo "    from  $SRC"
echo "    into  $DEST"
echo ""
echo "  Save a file and the Lumen window will refresh itself."
echo "  Press Ctrl-C to stop."
echo ""

ITEMS=(index.html audience.html stage.html sw.js manifest.webmanifest icon.svg server.py js css scenes)

sync_once() {
  # -c compares by checksum, so a file that was merely touched is not copied
  # and the app is not told to reload for nothing.
  rsync -rlc --out-format='  updated %n' \
    "${ITEMS[@]/#/$SRC/}" "$DEST/" 2>/dev/null | grep -v '/$' || true
}

trap 'echo ""; echo "  Stopped watching."; echo ""; exit 0' INT TERM

sync_once >/dev/null 2>&1      # start from a known-identical state
while true; do
  OUT="$(sync_once)"
  if [ -n "$OUT" ]; then
    echo "$OUT"
    # The running server is already in memory; only its own file needs a restart.
    case "$OUT" in
      *server.py*) echo "  ^ server.py changed — quit and reopen Lumen to pick it up" ;;
    esac
  fi
  sleep 1.5
done
