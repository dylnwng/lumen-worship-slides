#!/usr/bin/env python3
"""Lumen's local server.

Serves the app and gives it somewhere durable to keep your library.

The browser's own storage is tied to one browser on one machine, and it is
wiped whenever someone clears site data — so the library also lives in
data/library.json next to the app. The page saves there a moment after every
change and on close, and reads it back on open. Copy the folder, keep your
songs; switch browsers, keep your songs.

Standard library only. No installs.
"""

import json
import os
import shutil
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
# The installed app keeps its library in Application Support, away from the
# Desktop and Documents folders that macOS shields from unsigned apps.
DATA_DIR = os.environ.get("LUMEN_DATA") or os.path.join(HERE, "data")
LIBRARY = os.path.join(DATA_DIR, "library.json")
BACKUP_DIR = os.path.join(DATA_DIR, "backups")
PORT_FILE = os.path.join(DATA_DIR, "port")
MAX_BODY = 64 * 1024 * 1024          # 64 MB ceiling on a library POST
KEEP_BACKUPS = 10

_write_lock = threading.Lock()

_version_cache = {"at": 0.0, "value": "0"}
SITE_SUFFIXES = (".html", ".js", ".css", ".webmanifest", ".svg")


def site_version():
    """A stamp that changes whenever any of the app's own files change.

    The page polls this so an edit can refresh the window by itself. Cached
    for a second so polling costs nothing.
    """
    now = time.time()
    if now - _version_cache["at"] < 1.0:
        return _version_cache["value"]

    latest = 0.0
    for root, dirs, files in os.walk(HERE):
        dirs[:] = [d for d in dirs if d not in ("data", "backups", "__pycache__", ".git")]
        for name in files:
            if name.endswith(SITE_SUFFIXES):
                try:
                    latest = max(latest, os.path.getmtime(os.path.join(root, name)))
                except OSError:
                    pass
    _version_cache["at"] = now
    _version_cache["value"] = str(int(latest))
    return _version_cache["value"]


def ensure_dirs():
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(BACKUP_DIR, exist_ok=True)


def read_library():
    try:
        with open(LIBRARY, "r", encoding="utf-8") as fh:
            return fh.read()
    except FileNotFoundError:
        return ""
    except OSError as exc:
        print("  ! could not read library: %s" % exc)
        return ""


def write_library(raw):
    """Write atomically, and keep a rolling set of backups.

    A half-written library file on a Sunday morning would be its own
    disaster, so the new copy is written beside the old one and moved into
    place only once it is complete.
    """
    with _write_lock:
        ensure_dirs()
        if os.path.exists(LIBRARY):
            stamp = time.strftime("%Y%m%d-%H%M%S")
            try:
                shutil.copy2(LIBRARY, os.path.join(BACKUP_DIR, "library-%s.json" % stamp))
            except OSError:
                pass
            prune_backups()

        fd, tmp = tempfile.mkstemp(dir=DATA_DIR, prefix=".library-", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fh.write(raw)
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, LIBRARY)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise


def prune_backups():
    try:
        files = sorted(
            (f for f in os.listdir(BACKUP_DIR) if f.startswith("library-")),
            reverse=True,
        )
        for stale in files[KEEP_BACKUPS:]:
            try:
                os.unlink(os.path.join(BACKUP_DIR, stale))
            except OSError:
                pass
    except OSError:
        pass


class Server(ThreadingHTTPServer):
    """A listen queue of 5 (the stdlib default) is not enough.

    The browser opens several connections at once for the page's scripts and
    styles, and anything beyond the backlog is refused — which arrives in the
    page as a half-delivered script and a syntax error. Give it room, and let
    worker threads die with the process.
    """

    daemon_threads = True
    request_queue_size = 128
    allow_reuse_address = True

    def handle_error(self, request, client_address):
        """A browser dropping an idle keep-alive connection is normal.

        Left alone these print a full traceback for something that is not a
        fault, which buries anything that genuinely is one.
        """
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, BrokenPipeError, TimeoutError)):
            return
        super().handle_error(request, client_address)


class Handler(SimpleHTTPRequestHandler):
    # HTTP/1.0 (the default) closes the connection after every single file.
    # The page pulls a dozen scripts at once, and some of those connections
    # were being reset mid-response, which the browser reported as a syntax
    # error in a half-delivered script. 1.1 keeps the connection alive.
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=HERE, **kwargs)

    def log_message(self, fmt, *args):
        msg = fmt % args
        # keep normal static hits quiet, but never hide a problem
        if "/api/" in getattr(self, "path", "") or " 200 " not in (" %s " % msg):
            sys.stdout.write("  %s\n" % msg)

    def log_error(self, fmt, *args):
        sys.stdout.write("  ERROR %s\n" % (fmt % args))

    def _send(self, code, body=b"", ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self):
        if urlparse(self.path).path == "/api/version":
            self._send(200, json.dumps({"v": site_version()}).encode("utf-8"))
            return
        if urlparse(self.path).path == "/api/library":
            raw = read_library()
            self._send(200, raw.encode("utf-8") if raw else b"{}")
            return
        # Always hand over the real bytes.
        #
        # SimpleHTTPRequestHandler answers a conditional request with 304 and
        # no body, telling the browser to reuse what it has. If what it has is
        # a damaged copy — which is exactly what a dropped connection leaves
        # behind — it will reuse the damage on every load and the app appears
        # permanently broken. Serving a local file costs nothing, so never
        # negotiate: drop the conditional headers and send the file.
        for header in ("If-Modified-Since", "If-None-Match"):
            if header in self.headers:
                del self.headers[header]
        super().do_GET()

    def end_headers(self):
        if "/api/" not in self.path:
            self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def do_POST(self):
        if urlparse(self.path).path != "/api/library":
            self._send(404, b'{"error":"not found"}')
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self._send(400, b'{"error":"bad length"}')
            return
        if length <= 0 or length > MAX_BODY:
            self._send(413, b'{"error":"body too large"}')
            return

        raw = self.rfile.read(length).decode("utf-8", "replace")
        try:
            json.loads(raw)                      # refuse to persist junk
        except ValueError:
            self._send(400, b'{"error":"not valid json"}')
            return
        try:
            write_library(raw)
        except OSError as exc:
            self._send(500, json.dumps({"error": str(exc)}).encode("utf-8"))
            return
        self._send(200, b'{"ok":true}')


def pick_port(preferred=8731):
    import socket
    for port in range(preferred, preferred + 40):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise SystemExit("No free port found.")


def main():
    ensure_dirs()
    port = pick_port()
    url = "http://localhost:%d/" % port

    songs = "—"
    raw = read_library()
    if raw:
        try:
            parsed = json.loads(raw)
            inner = parsed.get("data") or parsed
            songs = str(len(inner.get("songs", {})))
        except ValueError:
            songs = "?"

    print("")
    print("  Lumen — worship slides")
    print("  %s" % url)
    print("  Library: %s  (%s songs)" % (LIBRARY, songs))
    print("")
    print("  Leave this window open while you use the app.")
    print("  Press Ctrl-C when you're finished.")
    print("")

    # Record the port so the launcher can find a server that is already up
    # instead of probing dozens of ports, which took longer than starting one.
    try:
        with open(PORT_FILE, "w", encoding="utf-8") as fh:
            fh.write(str(port))
        import atexit

        def release_port_file(mine=str(port)):
            # Only clear it if it is still ours. A newer instance may have
            # claimed the file since, and deleting that would hide a server
            # that is running perfectly well.
            try:
                with open(PORT_FILE, "r", encoding="utf-8") as fh:
                    if fh.read().strip() == mine:
                        os.unlink(PORT_FILE)
            except OSError:
                pass

        atexit.register(release_port_file)
    except OSError:
        pass

    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    server = Server(("127.0.0.1", port), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.\n")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
