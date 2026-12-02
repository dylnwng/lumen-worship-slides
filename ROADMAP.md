# Lumen — where it stands, and what "finished" means

Written 1 December 2026.

## What changed in this pass

The honest criticism was that it was all frontend and some features did not
work. Both were true. Here is what that meant concretely and what was done.

### There is now a backend

`server.py` was a file server that wrote one JSON blob. It is now a real
backend:

- **SQLite** (`data/lumen.db`) with tables for songs, service orders, media,
  settings and sessions — not a blob that gets rewritten whole.
- **A REST API**: `/api/songs`, `/api/setlists`, `/api/settings`,
  `/api/media`, `/api/auth/*`, `/api/library`, `/api/version`.
- **Media lives in the database.** Backgrounds used to be stuck in whichever
  browser uploaded them, because they were in that browser's IndexedDB. They
  now upload as raw bytes and are served by URL, so a background added on one
  machine appears on the one running the service — and in the output window
  without passing blobs between windows.
- **A passcode and sessions**, so a shared library is not open to anyone who
  can reach the port. Media bytes stay readable without a cookie so the
  projector window never has to authenticate.
- **Automatic migration** from the old `library.json`, which is renamed to
  `.imported` once it has been read.

The browser copy is still the working copy — instant, and there when the
network is not — and the server is the shared copy of record.

### Features that were dead, and now are not

| What | Was | Now |
| --- | --- | --- |
| Per-song backgrounds | `themeOverride` was read by the theme system but nothing could ever set it | *Song look* button pins the current look to one song; verified two songs rendering different backgrounds |
| `swapEngine` for listen mode | Named in the code comments and the README as the extension point; **did not exist** | Implemented: pass `{start(push), stop()}` and the alignment works against any recogniser |
| `ws:ping` / `ws:pong` | Handler in the output window that nothing ever sent | Removed |
| `Store.setSettings({})` | A no-op call on every setlist change | Removed |

### Still declared but unused

`song.notes` and `song.tempo` are parsed and stored but never shown.
`showStageNotes` is a setting nothing reads. They are harmless, and they are
the hooks for the stage-display notes below. Left in deliberately.

---

## What it would take to call this a product

Ordered by what a church would actually hit first.

### MVP — the bar for "I would run a Sunday on this"

Two weeks of focused evenings, or about 4–5 solid days. Five of the seven are
done.

| # | Work | Why it matters | Size |
| --- | --- | --- | --- |
| 1 | ~~**Undo, and a trash that holds deletions for 30 days**~~ | **Done.** Undo covers the last 40 actions; deletions wait 30 days and restore into their old place in the service. | ✓ |
| 2 | ~~**Scripture and announcement slides**~~ | **Done.** Paste a passage; reference, verses and sentence-aware splitting are handled. | ✓ |
| 3 | ~~**Drag to reorder the service**~~ | **Done.** Works with mouse and touch, for the service order and the arrangement chips. | ✓ |
| 4 | ~~**Blank/logo slide and a proper pre-service loop**~~ | **Done.** Logo slide on L, plus a pre-service countdown with a welcome message. | ✓ |
| 5 | ~~**Multi-device live state**~~ | **Done.** Live state is published to the server over SSE, so any screen that can reach it follows the operator. | ✓ |
| 6 | **Real listen-mode trial with a band** | The matcher tests well in simulation; singing over drums is a different problem and has never been tested. | 0.5 day + a rehearsal |
| 7 | **A second pair of eyes on a real service** | Nothing else finds the things that actually break. | one Sunday |

### Beyond MVP, in the order I would do them

| Work | Why | Size |
| --- | --- | --- |
| **Local Whisper for listen mode** | Removes the Chrome and network requirements and should beat the browser recogniser on singing. `swapEngine` is the seam, now that it exists. | 2–3 days |
| **Phone remote** | Advance slides from the floor. The backend can carry it now; needs a small mobile page and live state. | 1–2 days |
| **Proper accounts** | A passcode is right for one church on one network. Several churches on one host needs users and per-team libraries. | 3–4 days |
| **Planning Center import** | Most churches already keep their set there; typing it twice is the main daily annoyance. | 2 days |
| **Slide transitions and Ken Burns** | The remaining visible gap against ProPresenter. | 1 day |
| **Printable chord/lyric sheets** | The band wants paper. The data is all there. | 1 day |
| **Multi-screen: stage + output + confidence** | Larger rooms. | 1–2 days |

### Deliberately not doing

- **A hosted multi-tenant service.** That is a business, not a feature: billing,
  support, uptime, someone's Sunday morning depending on my server. Self-hosted
  and static hosting cover the need without any of that.
- **Scraping SongSelect.** CCLI closed the API to new applications. Importing
  a file you downloaded with your own account is both legal and nearly as
  quick.
- **Rebuilding ProPresenter.** Video playback, MIDI, NDI, timers and prop
  overlays are a different and much larger product.

---

## Known limitations

- A lyric line consisting of a single bare note letter — a line that is just
  "A", say — is read as a chord and dropped. Telling it apart from a chord
  sheet's lone "G" over a bar needs context the parser does not keep, and the
  wrong guess is bad either way. Rare enough to live with, and an edit fixes
  it, but it is a real hole rather than an oversight.
- Listen mode has never heard a real band.
- The output window placing itself on a second display is written and opens
  correctly, but has not been tried against an actual projector.

## Honest status

**Working and tested:** import from five formats, section detection,
arrangements, slide building, the output and stage windows, keyboard
transport, backgrounds including built-in scenes and the text panel, timed
auto-advance, share links, CSV reporting, offline mode, disk and database
persistence, the Mac app, live update while editing, and static hosting.

**Working but unproven in the room:** listen mode. The alignment is strong
against simulated recognition errors — it holds at 60% word error — but no
real band has ever sung at it.

**Not built:** everything in the MVP table above.

The gap between "works on my desk" and "a volunteer runs a service on it
without me" is items 1–7. Everything after that is polish and reach.
