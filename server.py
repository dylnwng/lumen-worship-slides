#!/usr/bin/env python3
"""Lumen's backend.

Serves the app and owns its data: songs, service orders, settings and the
background photos and videos.

Why this exists rather than keeping everything in the browser:

  - Browser storage belongs to one browser on one machine and disappears when
    someone clears site data. A church runs a service off one laptop and then
    someone else edits the set on another.
  - Background videos are far too large for localStorage, and IndexedDB keeps
    them trapped in whichever browser uploaded them.
  - Two people editing the same library need one copy of the truth.

So the library lives in SQLite and the media in the same database as blobs,
and every client reads and writes it over HTTP.

Standard library only: python3 server.py and nothing to install.
"""

import hashlib
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("LUMEN_DATA") or os.path.join(HERE, "data")
DB_PATH = os.path.join(DATA_DIR, "lumen.db")
LEGACY_JSON = os.path.join(DATA_DIR, "library.json")
PORT_FILE = os.path.join(DATA_DIR, "port")

MAX_BODY = 256 * 1024 * 1024          # a background video can be large
MAX_JSON = 32 * 1024 * 1024
SESSION_DAYS = 60

_local = threading.local()

# What is on the screen right now. Held in memory, not the database: it is
# worthless a second later, and a service should not write a row per slide.
_live = {"rev": 0, "output": None, "stage": None, "at": 0}
_live_cv = threading.Condition()


def publish_live(output, stage):
    with _live_cv:
        _live["rev"] += 1
        _live["output"] = output
        _live["stage"] = stage
        _live["at"] = time.time()
        _live_cv.notify_all()
    return _live["rev"]


def live_snapshot():
    with _live_cv:
        return {"rev": _live["rev"], "output": _live["output"],
                "stage": _live["stage"], "at": _live["at"]}


def wait_for_live(since, timeout):
    """Block until the live state moves past `since`, or the timeout."""
    with _live_cv:
        if _live["rev"] != since:
            return live_snapshot()
        _live_cv.wait(timeout)
        return live_snapshot()
_version_cache = {"at": 0.0, "value": "0"}
SITE_SUFFIXES = (".html", ".js", ".css", ".webmanifest", ".svg")

ALLOWED_MEDIA = {
    "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif",
    "video/mp4", "video/webm", "video/quicktime",
}


# ---------------------------------------------------------------- database

def db():
    """One connection per thread; SQLite objects are not thread-safe."""
    conn = getattr(_local, "conn", None)
    if conn is None:
        os.makedirs(DATA_DIR, exist_ok=True)
        conn = sqlite3.connect(DB_PATH, timeout=10)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")      # readers never block the writer
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=8000")
        _local.conn = conn
    return conn


SCHEMA = """
CREATE TABLE IF NOT EXISTS songs (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL DEFAULT 'song',
  reference     TEXT NOT NULL DEFAULT '',
  title         TEXT NOT NULL DEFAULT '',
  authors       TEXT NOT NULL DEFAULT '',
  copyright     TEXT NOT NULL DEFAULT '',
  ccli_number   TEXT NOT NULL DEFAULT '',
  song_key      TEXT NOT NULL DEFAULT '',
  tempo         TEXT NOT NULL DEFAULT '',
  notes         TEXT NOT NULL DEFAULT '',
  sections      TEXT NOT NULL DEFAULT '[]',
  arrangement   TEXT NOT NULL DEFAULT '[]',
  slide_lines   INTEGER,
  theme_override TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER
);
CREATE INDEX IF NOT EXISTS songs_updated ON songs(updated_at);

CREATE TABLE IF NOT EXISTS setlists (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT '',
  date        TEXT NOT NULL DEFAULT '',
  items       TEXT NOT NULL DEFAULT '[]',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER
);

CREATE TABLE IF NOT EXISTS media (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT '',
  kind        TEXT NOT NULL DEFAULT 'image',
  mime        TEXT NOT NULL DEFAULT 'image/jpeg',
  bytes       BLOB NOT NULL,
  thumb       TEXT NOT NULL DEFAULT '',
  width       INTEGER NOT NULL DEFAULT 0,
  height      INTEGER NOT NULL DEFAULT 0,
  size        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  label       TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  seen_at     INTEGER NOT NULL
);
"""


def init_db():
    conn = db()
    conn.executescript(SCHEMA)
    conn.commit()
    add_missing_columns()
    migrate_legacy_json()


def add_missing_columns():
    """Bring an older database up to date.

    Scripture readings and announcements are library items like songs, and
    without these two columns they came back from here as ordinary songs —
    which re-chunked the prose and threw away the reference.
    """
    existing = {row["name"] for row in db().execute("PRAGMA table_info(songs)")}
    for name, ddl in (("kind", "TEXT NOT NULL DEFAULT 'song'"),
                      ("reference", "TEXT NOT NULL DEFAULT ''")):
        if name not in existing:
            db().execute("ALTER TABLE songs ADD COLUMN %s %s" % (name, ddl))
    db().commit()


def migrate_legacy_json():
    """Carry an older library.json into the database, once."""
    if not os.path.exists(LEGACY_JSON):
        return
    conn = db()
    if conn.execute("SELECT 1 FROM songs LIMIT 1").fetchone():
        return                                     # already has data; leave it
    try:
        with open(LEGACY_JSON, "r", encoding="utf-8") as fh:
            payload = json.load(fh)
    except (OSError, ValueError):
        return

    data = payload.get("data") or payload
    songs = (data.get("songs") or {}).values()
    setlists = (data.get("setlists") or {}).values()
    now = int(time.time() * 1000)

    for s in songs:
        put_song(dict(s), touch=False)
    for sl in setlists:
        put_setlist(dict(sl), touch=False)
    for key, value in (data.get("settings") or {}).items():
        set_setting(key, value)

    os.replace(LEGACY_JSON, LEGACY_JSON + ".imported")
    print("  Imported %d songs from library.json" % len(list(songs)))


# ------------------------------------------------------------- row mapping

def song_to_row(s):
    now = int(time.time() * 1000)
    return (
        s.get("id") or new_id("song"),
        str(s.get("kind") or "song"),
        str(s.get("reference") or ""),
        str(s.get("title") or ""),
        str(s.get("authors") or ""),
        str(s.get("copyright") or ""),
        str(s.get("ccliNumber") or ""),
        str(s.get("key") or ""),
        str(s.get("tempo") or ""),
        str(s.get("notes") or ""),
        json.dumps(s.get("sections") or []),
        json.dumps(s.get("arrangement") or []),
        s.get("slideLines") if isinstance(s.get("slideLines"), int) else None,
        json.dumps(s["themeOverride"]) if s.get("themeOverride") else None,
        int(s.get("createdAt") or now),
        now,
    )


def row_to_song(r):
    return {
        "id": r["id"],
        "kind": r["kind"] if "kind" in r.keys() else "song",
        "reference": r["reference"] if "reference" in r.keys() else "",
        "title": r["title"],
        "authors": r["authors"],
        "copyright": r["copyright"],
        "ccliNumber": r["ccli_number"],
        "key": r["song_key"],
        "tempo": r["tempo"],
        "notes": r["notes"],
        "sections": json.loads(r["sections"]),
        "arrangement": json.loads(r["arrangement"]),
        "slideLines": r["slide_lines"],
        "themeOverride": json.loads(r["theme_override"]) if r["theme_override"] else None,
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
    }


def row_to_setlist(r):
    return {
        "id": r["id"],
        "name": r["name"],
        "date": r["date"],
        "items": json.loads(r["items"]),
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
    }


def new_id(prefix):
    return "%s_%s" % (prefix, secrets.token_hex(6))


# ----------------------------------------------------------------- queries

def list_songs():
    rows = db().execute(
        "SELECT * FROM songs WHERE deleted_at IS NULL ORDER BY title COLLATE NOCASE"
    ).fetchall()
    return [row_to_song(r) for r in rows]


def put_song(song, touch=True):
    row = song_to_row(song)
    db().execute(
        """INSERT INTO songs (id,kind,reference,title,authors,copyright,ccli_number,song_key,
                              tempo,notes,sections,arrangement,slide_lines,theme_override,
                              created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             kind=excluded.kind, reference=excluded.reference, title=excluded.title, authors=excluded.authors, copyright=excluded.copyright,
             ccli_number=excluded.ccli_number, song_key=excluded.song_key, tempo=excluded.tempo,
             notes=excluded.notes, sections=excluded.sections, arrangement=excluded.arrangement,
             slide_lines=excluded.slide_lines, theme_override=excluded.theme_override,
             updated_at=excluded.updated_at, deleted_at=NULL""",
        row,
    )
    db().commit()
    return row[0]


def delete_song(song_id):
    db().execute("UPDATE songs SET deleted_at=?, updated_at=? WHERE id=?",
                 (int(time.time() * 1000), int(time.time() * 1000), song_id))
    db().commit()


TRASH_DAYS = 30


def list_trash():
    """Soft-deleted songs and setlists, newest first."""
    songs = db().execute(
        "SELECT * FROM songs WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC"
    ).fetchall()
    sets = db().execute(
        "SELECT * FROM setlists WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC"
    ).fetchall()
    out = []
    for r in songs:
        item = row_to_song(r)
        item["kind"] = "song"
        item["deletedAt"] = r["deleted_at"]
        out.append(item)
    for r in sets:
        item = row_to_setlist(r)
        item["kind"] = "setlist"
        item["deletedAt"] = r["deleted_at"]
        out.append(item)
    out.sort(key=lambda i: i.get("deletedAt") or 0, reverse=True)
    return out


def restore_item(item_id):
    now = int(time.time() * 1000)
    cur = db().execute(
        "UPDATE songs SET deleted_at=NULL, updated_at=? WHERE id=? AND deleted_at IS NOT NULL",
        (now, item_id),
    )
    if cur.rowcount == 0:
        cur = db().execute(
            "UPDATE setlists SET deleted_at=NULL, updated_at=? WHERE id=? AND deleted_at IS NOT NULL",
            (now, item_id),
        )
    db().commit()
    return cur.rowcount > 0


def purge_item(item_id):
    db().execute("DELETE FROM songs WHERE id=? AND deleted_at IS NOT NULL", (item_id,))
    db().execute("DELETE FROM setlists WHERE id=? AND deleted_at IS NOT NULL", (item_id,))
    db().commit()


def purge_expired():
    """Drop anything that has sat in the trash past its welcome.

    Deliberately only runs at startup: a church opens Lumen far more often
    than it needs a background job, and nothing should vanish mid-service.
    """
    cutoff = int(time.time() * 1000) - TRASH_DAYS * 86400 * 1000
    songs = db().execute("DELETE FROM songs WHERE deleted_at IS NOT NULL AND deleted_at < ?",
                         (cutoff,)).rowcount
    sets = db().execute("DELETE FROM setlists WHERE deleted_at IS NOT NULL AND deleted_at < ?",
                        (cutoff,)).rowcount
    db().commit()
    return songs + sets


def list_setlists():
    rows = db().execute(
        "SELECT * FROM setlists WHERE deleted_at IS NULL ORDER BY created_at"
    ).fetchall()
    return [row_to_setlist(r) for r in rows]


def put_setlist(sl, touch=True):
    now = int(time.time() * 1000)
    sid = sl.get("id") or new_id("set")
    db().execute(
        """INSERT INTO setlists (id,name,date,items,created_at,updated_at)
           VALUES (?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             name=excluded.name, date=excluded.date, items=excluded.items,
             updated_at=excluded.updated_at, deleted_at=NULL""",
        (sid, str(sl.get("name") or ""), str(sl.get("date") or ""),
         json.dumps(sl.get("items") or []), int(sl.get("createdAt") or now), now),
    )
    db().commit()
    return sid


def delete_setlist(sid):
    now = int(time.time() * 1000)
    db().execute("UPDATE setlists SET deleted_at=?, updated_at=? WHERE id=?", (now, now, sid))
    db().commit()


def get_settings():
    rows = db().execute("SELECT key, value FROM settings").fetchall()
    out = {}
    for r in rows:
        if r["key"] in ("passcode_hash", "passcode_salt"):
            continue                                # never leaves the server
        try:
            out[r["key"]] = json.loads(r["value"])
        except ValueError:
            out[r["key"]] = r["value"]
    return out


def set_setting(key, value):
    db().execute(
        "INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, json.dumps(value)),
    )
    db().commit()


def raw_setting(key):
    r = db().execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return r["value"] if r else None


def list_media():
    rows = db().execute(
        "SELECT id,name,kind,mime,thumb,width,height,size,created_at FROM media ORDER BY created_at DESC"
    ).fetchall()
    return [dict(r) for r in rows]


# -------------------------------------------------------------------- auth

def passcode_set():
    return raw_setting("passcode_hash") is not None


def hash_passcode(code, salt):
    return hashlib.pbkdf2_hmac("sha256", code.encode("utf-8"), salt.encode("utf-8"), 120000).hex()


def set_passcode(code):
    if not code:
        db().execute("DELETE FROM settings WHERE key IN ('passcode_hash','passcode_salt')")
        db().execute("DELETE FROM sessions")
        db().commit()
        return
    salt = secrets.token_hex(16)
    db().execute("INSERT INTO settings (key,value) VALUES ('passcode_salt',?) "
                 "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (salt,))
    db().execute("INSERT INTO settings (key,value) VALUES ('passcode_hash',?) "
                 "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (hash_passcode(code, salt),))
    db().commit()


def check_passcode(code):
    salt = raw_setting("passcode_salt")
    stored = raw_setting("passcode_hash")
    if not salt or not stored:
        return True
    return secrets.compare_digest(hash_passcode(code or "", salt), stored)


def new_session(label=""):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db().execute("INSERT INTO sessions (token,label,created_at,seen_at) VALUES (?,?,?,?)",
                 (token, label, now, now))
    db().commit()
    return token


def session_valid(token):
    if not token:
        return False
    cutoff = int(time.time()) - SESSION_DAYS * 86400
    row = db().execute("SELECT token FROM sessions WHERE token=? AND created_at > ?",
                       (token, cutoff)).fetchone()
    if not row:
        return False
    db().execute("UPDATE sessions SET seen_at=? WHERE token=?", (int(time.time()), token))
    db().commit()
    return True


# ------------------------------------------------------------- app version

def site_version():
    now = time.time()
    if now - _version_cache["at"] < 1.0:
        return _version_cache["value"]
    latest = 0.0
    for root, dirs, files in os.walk(HERE):
        dirs[:] = [d for d in dirs if d not in ("data", "backups", "__pycache__", ".git", "web-build")]
        for name in files:
            if name.endswith(SITE_SUFFIXES):
                try:
                    latest = max(latest, os.path.getmtime(os.path.join(root, name)))
                except OSError:
                    pass
    _version_cache["at"] = now
    _version_cache["value"] = str(int(latest))
    return _version_cache["value"]


# ----------------------------------------------------------------- handler

class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128
    allow_reuse_address = True

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, BrokenPipeError, TimeoutError)):
            return                                  # a browser closing a spare connection
        super().handle_error(request, client_address)


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Lumen"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=HERE, **kwargs)

    def log_message(self, fmt, *args):
        msg = fmt % args
        if "/api/" in getattr(self, "path", "") or " 200 " not in (" %s " % msg):
            sys.stdout.write("  %s\n" % msg)

    def log_error(self, fmt, *args):
        sys.stdout.write("  ERROR %s\n" % (fmt % args))

    # ---- plumbing

    def _send_bytes(self, code, body=b"", ctype="application/json", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or []):
            self.send_header(k, v)
        self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, code, obj, extra=None):
        self._send_bytes(code, json.dumps(obj).encode("utf-8"), extra=extra)

    def _read_body(self, limit=MAX_JSON):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        if length <= 0 or length > limit:
            return None
        buf = bytearray()
        remaining = length
        while remaining > 0:
            chunk = self.rfile.read(min(remaining, 1 << 20))
            if not chunk:
                break
            buf.extend(chunk)
            remaining -= len(chunk)
        return bytes(buf)

    def _read_json(self):
        raw = self._read_body()
        if raw is None:
            return None
        try:
            return json.loads(raw.decode("utf-8", "replace"))
        except ValueError:
            return None

    def _token(self):
        cookie = self.headers.get("Cookie") or ""
        m = re.search(r"lumen_token=([A-Za-z0-9_\-]+)", cookie)
        if m:
            return m.group(1)
        auth = self.headers.get("Authorization") or ""
        if auth.startswith("Bearer "):
            return auth[7:].strip()
        return None

    def _authed(self):
        return not passcode_set() or session_valid(self._token())

    def end_headers(self):
        if "/api/" not in getattr(self, "path", ""):
            self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    # ---- routes

    def do_GET(self):
        path = urlparse(self.path).path
        if path.startswith("/api/"):
            return self.api_get(path)
        for header in ("If-Modified-Since", "If-None-Match"):
            if header in self.headers:
                del self.headers[header]
        super().do_GET()

    def do_HEAD(self):
        if urlparse(self.path).path.startswith("/api/"):
            return self._json(405, {"error": "use GET"})
        super().do_HEAD()

    def do_POST(self):
        path = urlparse(self.path).path
        if not path.startswith("/api/"):
            return self._json(404, {"error": "not found"})
        return self.api_post(path)

    def do_PUT(self):
        return self.do_POST()

    def do_DELETE(self):
        path = urlparse(self.path).path
        if not path.startswith("/api/"):
            return self._json(404, {"error": "not found"})
        if not self._authed():
            return self._json(401, {"error": "passcode required"})

        m = re.match(r"^/api/songs/([\w\-]+)$", path)
        if m:
            delete_song(m.group(1))
            return self._json(200, {"ok": True})
        m = re.match(r"^/api/setlists/([\w\-]+)$", path)
        if m:
            delete_setlist(m.group(1))
            return self._json(200, {"ok": True})
        m = re.match(r"^/api/media/([\w\-]+)$", path)
        if m:
            db().execute("DELETE FROM media WHERE id=?", (m.group(1),))
            db().commit()
            return self._json(200, {"ok": True})
        # emptying the trash for good
        m = re.match(r"^/api/trash/([\w\-]+)$", path)
        if m:
            purge_item(m.group(1))
            return self._json(200, {"ok": True})
        if path == "/api/trash":
            for item in list_trash():
                purge_item(item["id"])
            return self._json(200, {"ok": True})
        return self._json(404, {"error": "not found"})

    def api_get(self, path):
        if path == "/api/version":
            return self._json(200, {"v": site_version()})

        if path == "/api/auth":
            return self._json(200, {
                "passcodeRequired": passcode_set(),
                "signedIn": self._authed(),
            })

        # The projector needs these without a passcode: a screen showing
        # lyrics is not a secret, and an output window that has to sign in is
        # an output window that is blank when the service starts.
        if path == "/api/live":
            return self._json(200, live_snapshot())

        if path == "/api/live/stream":
            return self.stream_live()

        # media bytes are public to anyone who can reach the server, so that
        # the output window can paint without juggling tokens
        m = re.match(r"^/api/media/([\w\-]+)/file$", path)
        if m:
            row = db().execute("SELECT mime, bytes FROM media WHERE id=?", (m.group(1),)).fetchone()
            if not row:
                return self._send_bytes(404, b"not found", "text/plain")
            return self._send_bytes(200, row["bytes"], row["mime"],
                                    extra=[("Cache-Control", "private, max-age=86400")])

        if not self._authed():
            return self._json(401, {"error": "passcode required"})

        if path == "/api/library":
            return self._json(200, {
                "songs": list_songs(),
                "setlists": list_setlists(),
                "settings": get_settings(),
                "media": list_media(),
            })
        if path == "/api/songs":
            return self._json(200, {"songs": list_songs()})
        if path == "/api/setlists":
            return self._json(200, {"setlists": list_setlists()})
        if path == "/api/settings":
            return self._json(200, {"settings": get_settings()})
        if path == "/api/media":
            return self._json(200, {"media": list_media()})
        if path == "/api/trash":
            return self._json(200, {"trash": list_trash(), "days": TRASH_DAYS})
        return self._json(404, {"error": "not found"})

    def api_post(self, path):
        # --- auth first; it is the one route reachable while signed out
        if path == "/api/auth/login":
            body = self._read_json() or {}
            if not check_passcode(str(body.get("passcode") or "")):
                time.sleep(0.4)                     # take the edge off guessing
                return self._json(403, {"error": "wrong passcode"})
            token = new_session(str(body.get("label") or ""))
            return self._json(200, {"ok": True, "token": token}, extra=[
                ("Set-Cookie",
                 "lumen_token=%s; Path=/; Max-Age=%d; SameSite=Lax; HttpOnly" % (token, SESSION_DAYS * 86400)),
            ])

        if path == "/api/auth/logout":
            token = self._token()
            if token:
                db().execute("DELETE FROM sessions WHERE token=?", (token,))
                db().commit()
            return self._json(200, {"ok": True}, extra=[
                ("Set-Cookie", "lumen_token=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly"),
            ])

        if not self._authed():
            return self._json(401, {"error": "passcode required"})

        if path == "/api/auth/passcode":
            body = self._read_json() or {}
            set_passcode(str(body.get("passcode") or ""))
            return self._json(200, {"ok": True, "passcodeRequired": passcode_set()})

        if path == "/api/songs":
            body = self._read_json()
            if body is None:
                return self._json(400, {"error": "not valid json"})
            songs = body.get("songs") if isinstance(body, dict) else body
            if isinstance(songs, list):
                ids = [put_song(dict(s)) for s in songs]
                return self._json(200, {"ok": True, "ids": ids})
            if isinstance(body, dict):
                return self._json(200, {"ok": True, "id": put_song(body)})
            return self._json(400, {"error": "expected a song or a list"})

        m = re.match(r"^/api/songs/([\w\-]+)$", path)
        if m:
            body = self._read_json()
            if body is None:
                return self._json(400, {"error": "not valid json"})
            body["id"] = m.group(1)
            return self._json(200, {"ok": True, "id": put_song(body)})

        if path == "/api/setlists":
            body = self._read_json()
            if body is None:
                return self._json(400, {"error": "not valid json"})
            sets = body.get("setlists") if isinstance(body, dict) else body
            if isinstance(sets, list):
                return self._json(200, {"ok": True, "ids": [put_setlist(dict(s)) for s in sets]})
            return self._json(200, {"ok": True, "id": put_setlist(body)})

        m = re.match(r"^/api/setlists/([\w\-]+)$", path)
        if m:
            body = self._read_json()
            if body is None:
                return self._json(400, {"error": "not valid json"})
            body["id"] = m.group(1)
            return self._json(200, {"ok": True, "id": put_setlist(body)})

        if path == "/api/settings":
            body = self._read_json()
            if not isinstance(body, dict):
                return self._json(400, {"error": "expected an object"})
            for key, value in (body.get("settings") or body).items():
                set_setting(str(key), value)
            return self._json(200, {"ok": True})

        if path == "/api/live":
            body = self._read_json()
            if not isinstance(body, dict):
                return self._json(400, {"error": "expected an object"})
            rev = publish_live(body.get("output"), body.get("stage"))
            return self._json(200, {"ok": True, "rev": rev})

        if path == "/api/media":
            return self.upload_media()

        m = re.match(r"^/api/trash/([\w\-]+)/restore$", path)
        if m:
            ok = restore_item(m.group(1))
            return self._json(200 if ok else 404, {"ok": ok})

        # whole-library replace, used by Import backup
        if path == "/api/library":
            body = self._read_json()
            if not isinstance(body, dict):
                return self._json(400, {"error": "expected an object"})
            data = body.get("data") or body
            for s in (data.get("songs") or {}).values() if isinstance(data.get("songs"), dict) else (data.get("songs") or []):
                put_song(dict(s))
            sets = data.get("setlists")
            for sl in (sets or {}).values() if isinstance(sets, dict) else (sets or []):
                put_setlist(dict(sl))
            for key, value in (data.get("settings") or {}).items():
                set_setting(str(key), value)
            return self._json(200, {"ok": True})

        return self._json(404, {"error": "not found"})

    def stream_live(self):
        """Server-sent events, so the projector follows the operator without
        polling and reconnects by itself if the network hiccups."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        try:
            self.wfile.write(b"retry: 2000\n\n")
            self.wfile.flush()
            last = -1
            while True:
                snap = wait_for_live(last, 15)
                if snap["rev"] != last:
                    last = snap["rev"]
                    payload = json.dumps(snap).encode("utf-8")
                    self.wfile.write(b"event: state\ndata: " + payload + b"\n\n")
                else:
                    self.wfile.write(b": keep-alive\n\n")   # keeps proxies honest
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            return                                   # the window closed

    def upload_media(self):
        """Raw bytes with the details in headers — simpler and far cheaper
        than base64 inside JSON for a 40 MB video."""
        mime = (self.headers.get("X-Media-Type") or
                self.headers.get("Content-Type") or "application/octet-stream").split(";")[0].strip()
        if mime not in ALLOWED_MEDIA:
            return self._json(415, {"error": "unsupported type: %s" % mime})

        raw = self._read_body(limit=MAX_BODY)
        if raw is None:
            return self._json(413, {"error": "missing or oversized body"})

        name = self.headers.get("X-Media-Name") or "background"
        try:
            name = bytes(name, "latin-1").decode("utf-8")      # headers are latin-1 on the wire
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
        name = re.sub(r"[\r\n]", "", name)[:200]

        def num(header):
            try:
                return int(self.headers.get(header) or 0)
            except ValueError:
                return 0

        mid = new_id("m")
        db().execute(
            """INSERT INTO media (id,name,kind,mime,bytes,thumb,width,height,size,created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (mid, name, "video" if mime.startswith("video/") else "image", mime,
             sqlite3.Binary(raw), (self.headers.get("X-Media-Thumb") or "")[:400000],
             num("X-Media-Width"), num("X-Media-Height"), len(raw), int(time.time() * 1000)),
        )
        db().commit()
        return self._json(200, {"ok": True, "id": mid, "size": len(raw),
                                "url": "api/media/%s/file" % mid})


# -------------------------------------------------------------------- main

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
    os.makedirs(DATA_DIR, exist_ok=True)
    init_db()

    purged = purge_expired()
    if purged:
        print("  Cleared %d item(s) from the trash, older than %d days" % (purged, TRASH_DAYS))

    port = pick_port()
    url = "http://localhost:%d/" % port

    counts = db().execute(
        "SELECT (SELECT COUNT(*) FROM songs WHERE deleted_at IS NULL) AS songs,"
        " (SELECT COUNT(*) FROM media) AS media,"
        " (SELECT COUNT(*) FROM songs WHERE deleted_at IS NOT NULL) AS trashed"
    ).fetchone()

    print("")
    print("  Lumen — worship slides")
    print("  %s" % url)
    print("  Library: %s" % DB_PATH)
    print("  %d songs, %d backgrounds%s%s"
          % (counts["songs"], counts["media"],
             (", %d in trash" % counts["trashed"]) if counts["trashed"] else "",
             "  (passcode set)" if passcode_set() else ""))
    print("")
    print("  Leave this window open while you use the app.")
    print("  Press Ctrl-C when you're finished.")
    print("")

    try:
        with open(PORT_FILE, "w", encoding="utf-8") as fh:
            fh.write(str(port))
        import atexit

        def release_port_file(mine=str(port)):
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

    mimetypes.add_type("text/javascript", ".js")
    server = Server(("127.0.0.1", port), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.\n")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
