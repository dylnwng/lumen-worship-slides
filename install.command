#!/bin/bash
# Build and install Lumen.app into ~/Applications.
#
# Why install rather than run the app from here: macOS shields ~/Desktop,
# ~/Documents and ~/Downloads from unsigned apps launched via the Finder, so an
# app sitting in one of those folders cannot read its own files. Installed to
# ~/Applications, with its library in Application Support, it just works.
#
# Run this again any time you change the app's files.

set -e
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Applications/Lumen.app"
DATA="$HOME/Library/Application Support/Lumen"

echo ""
echo "  Installing Lumen…"

rm -rf "$DEST"
mkdir -p "$DEST/Contents/MacOS" "$DEST/Contents/Resources/site" "$DATA"

# the app carries its own copy of the site
for item in index.html audience.html stage.html sw.js manifest.webmanifest icon.svg server.py js css scenes native; do
  [ -e "$SRC/$item" ] && cp -R "$SRC/$item" "$DEST/Contents/Resources/site/"
done

cat > "$DEST/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Lumen</string>
  <key>CFBundleDisplayName</key><string>Lumen</string>
  <key>CFBundleIdentifier</key><string>local.lumen.worshipslides</string>
  <key>CFBundleVersion</key><string>1.6.0</string>
  <key>CFBundleShortVersionString</key><string>1.6.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>lumen</string>
  <key>CFBundleIconFile</key><string>lumen.icns</string>
  <key>LSMinimumSystemVersion</key><string>10.13</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

cat > "$DEST/Contents/MacOS/lumen" <<'LAUNCH'
#!/bin/bash
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE="$APP_DIR/Contents/Resources/site"
DATA="$HOME/Library/Application Support/Lumen"
PORT_FILE="$DATA/port"
LOG="$DATA/server.log"
export LUMEN_DATA="$DATA"

fail() { osascript -e "display alert \"Lumen\" message \"$1\""; exit 1; }
mkdir -p "$DATA"


# Only the standard library is needed, so prefer a plain system interpreter
# over whatever python3 happens to be first on PATH.
PY=""
for c in /usr/bin/python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 "$(command -v python3 2>/dev/null)"; do
  if [ -n "$c" ] && [ -x "$c" ]; then PY="$c"; break; fi
done
[ -n "$PY" ] || fail "python3 was not found. Install it from python.org, then open Lumen again."

alive() { [ -n "$1" ] && curl -fsS -m 0.6 "http://127.0.0.1:$1/api/library" >/dev/null 2>&1; }

PORT=""
if [ -s "$PORT_FILE" ]; then
  C="$(cat "$PORT_FILE" 2>/dev/null)"
  alive "$C" && PORT="$C"
fi

if [ -z "$PORT" ]; then
  rm -f "$PORT_FILE"
  "$PY" -u "$SITE/server.py" --no-browser >"$LOG" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 40); do
    if [ -s "$PORT_FILE" ]; then
      C="$(cat "$PORT_FILE" 2>/dev/null)"
      if alive "$C"; then PORT="$C"; break; fi
    fi
    kill -0 "$SERVER_PID" 2>/dev/null || break
    sleep 0.25
  done
fi

if [ -z "$PORT" ]; then
  DETAIL="$(tail -3 "$LOG" 2>/dev/null | tr -d '"' | tr '\n' ' ')"
  fail "Lumen could not start its library server. $DETAIL"
fi

URL="http://localhost:$PORT/"

# Launch the browser binary directly. "open -na" starts a SECOND copy of
# Chrome, which either fights with the running one or ignores --app; calling
# the binary adds a clean app window to the copy already running.
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
EDGE="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
# Bring an existing Lumen window to the front rather than opening another.
# Without this, every launch stacked up one more window.
# macOS asks once for permission to control the browser; if that is refused
# the worst case is the old behaviour, a second window.
focus_existing() {
  osascript 2>/dev/null <<OSA
tell application "$1"
  set wasFound to false
  repeat with w in windows
    repeat with t in tabs of w
      if URL of t starts with "$URL" then
        set index of w to 1
        set wasFound to true
        exit repeat
      end if
    end repeat
    if wasFound then exit repeat
  end repeat
  if wasFound then activate
  return wasFound
end tell
OSA
}

if [ -x "$CHROME" ]; then
  if [ "$(focus_existing 'Google Chrome')" != "true" ]; then
    "$CHROME" --app="$URL" >/dev/null 2>&1 &
  fi
elif [ -x "$EDGE" ]; then
  if [ "$(focus_existing 'Microsoft Edge')" != "true" ]; then
    "$EDGE" --app="$URL" >/dev/null 2>&1 &
  fi
else
  open "$URL"
fi

if [ -n "${SERVER_PID:-}" ]; then
  trap 'kill "$SERVER_PID" 2>/dev/null' EXIT INT TERM
  wait "$SERVER_PID"
fi
LAUNCH
chmod +x "$DEST/Contents/MacOS/lumen"

# A real window of its own, rather than a browser in app mode. It opens the
# operator console and puts the output window on the projector by itself.
# The browser launcher above stays as the fallback when this cannot build.
NATIVE_OK=no
if [ -f "$SRC/native/Lumen.m" ] && command -v clang >/dev/null 2>&1; then
  if clang -fobjc-arc -O2 -framework Cocoa -framework WebKit \
      "$SRC/native/Lumen.m" -o "$DEST/Contents/MacOS/LumenNative" 2>/dev/null; then
    NATIVE_OK=yes
    echo "  Built the native window"
  else
    echo "  Could not build the native window; using a browser window instead"
  fi
fi

if [ "$NATIVE_OK" = "yes" ]; then
  # the shell script stays, as the thing that starts the server first
  mv "$DEST/Contents/MacOS/lumen" "$DEST/Contents/MacOS/lumen-serve"
  cat > "$DEST/Contents/MacOS/lumen" <<'BOOT'
#!/bin/bash
# Start the library server, then hand over to the native window.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA="$HOME/Library/Application Support/Lumen"
PORT_FILE="$DATA/port"
LOG="$DATA/server.log"
export LUMEN_DATA="$DATA"
mkdir -p "$DATA"

PY=""
for c in /usr/bin/python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 "$(command -v python3 2>/dev/null)"; do
  if [ -n "$c" ] && [ -x "$c" ]; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  osascript -e 'display alert "Lumen" message "python3 was not found. Install it from python.org, then open Lumen again."'
  exit 1
fi

alive() { [ -n "$1" ] && curl -fsS -m 0.6 "http://127.0.0.1:$1/api/live" >/dev/null 2>&1; }

PORT=""
if [ -s "$PORT_FILE" ]; then
  C="$(cat "$PORT_FILE" 2>/dev/null)"
  alive "$C" && PORT="$C"
fi

if [ -z "$PORT" ]; then
  rm -f "$PORT_FILE"
  "$PY" -u "$HERE/../Resources/site/server.py" --no-browser >"$LOG" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 60); do
    if [ -s "$PORT_FILE" ]; then
      C="$(cat "$PORT_FILE" 2>/dev/null)"
      if alive "$C"; then PORT="$C"; break; fi
    fi
    kill -0 "$SERVER_PID" 2>/dev/null || break
    sleep 0.1
  done
fi

if [ -z "$PORT" ]; then
  osascript -e 'display alert "Lumen" message "Lumen could not start its library server."'
  exit 1
fi

# When the window quits, stop the server we started.
if [ -n "${SERVER_PID:-}" ]; then
  trap 'kill "$SERVER_PID" 2>/dev/null' EXIT INT TERM
fi
exec "$HERE/LumenNative"
BOOT
  chmod +x "$DEST/Contents/MacOS/lumen"
fi

# icon
if [ -f "$SRC/icon.svg" ]; then
  SET="$(mktemp -d)/lumen.iconset"; mkdir -p "$SET"
  for sz in 16 32 128 256 512; do
    sips -s format png -z $sz $sz "$SRC/icon.svg" --out "$SET/icon_${sz}x${sz}.png" >/dev/null 2>&1 || true
    sips -s format png -z $((sz*2)) $((sz*2)) "$SRC/icon.svg" --out "$SET/icon_${sz}x${sz}@2x.png" >/dev/null 2>&1 || true
  done
  iconutil -c icns "$SET" -o "$DEST/Contents/Resources/lumen.icns" >/dev/null 2>&1 || true
fi

# An unsigned bundle is re-verified by macOS on every single launch, which is
# most of the wait before the window appears. An ad-hoc signature costs
# nothing, needs no developer account, and lets that result be cached.
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true
# the nested binary has to be signed before the bundle that contains it
[ -f "$DEST/Contents/MacOS/LumenNative" ] && \
  codesign --force --sign - --timestamp=none "$DEST/Contents/MacOS/LumenNative" >/dev/null 2>&1
codesign --force --deep --sign - --timestamp=none "$DEST" >/dev/null 2>&1 \
  && echo "  Signed (ad-hoc), so macOS stops re-checking it each time" \
  || echo "  Could not sign; it will still work, just slower to open"

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST" >/dev/null 2>&1 || true

echo "  Installed to $DEST"
echo "  Library kept in $DATA"
echo ""
echo "  Opening Lumen…"
open "$DEST"
sleep 2
