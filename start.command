#!/bin/bash
# Double-click this file to run Lumen properly.
#
# Opening index.html directly works for basic use, but browsers restrict
# local storage and pop-up windows on file:// URLs. Serving the folder over
# http://localhost lifts both restrictions, so background photos and the
# output window behave the way they will on the night.

cd "$(dirname "$0")" || exit 1

PORT=8731
while lsof -i :$PORT >/dev/null 2>&1; do
  PORT=$((PORT + 1))
done

URL="http://localhost:$PORT"

echo ""
echo "  Lumen — worship slides"
echo "  Serving at $URL"
echo ""
echo "  Leave this window open while you use the app."
echo "  Close it (or press Ctrl-C) when you're finished."
echo ""

( sleep 1; open "$URL" ) &

if command -v python3 >/dev/null 2>&1; then
  python3 -m http.server "$PORT" --bind 127.0.0.1
else
  echo "  python3 was not found. Install it, or run any static server in this folder."
  read -r -p "  Press Return to close."
fi
