# Lumen — worship slides

A ProPresenter-style lyric presentation app that runs in your browser. Paste or
import a song, it splits into labelled slides (Verse 1, Chorus, Bridge…), you set
the arrangement, and a second window drives the projector.

No account, no subscription, nothing to sign up for. Your songs live in a small
database on your own machine, which Lumen runs for itself.

---

## Starting Lumen

**Open Lumen from Spotlight** (⌘-Space, type "Lumen") or from your
`Applications` folder. That is the whole thing — there is nothing to run in a
terminal.

Lumen opens its own window — a real Mac app, not a browser. A few seconds the
first time after an update while macOS checks it, about a second after that.

**⇧⌘O** opens the output screen. With a projector connected it goes to that
display and fills it by itself: no dragging a window across screens, no
pressing F. Press ⇧⌘O again to close it.

Quit Lumen from the Dock or ⌘Q, and the library server stops with it.

If it has never been installed on this Mac, or you have changed the code,
double-click `install.command` in this folder once and it will build the app
and open it.

## Installing it

**Double-click `install.command`.** It builds `Lumen.app` into `~/Applications`
and opens it. After that, Lumen is a normal app — open it from Spotlight or the
Dock, and it appears in its own window with no browser chrome.

Run `install.command` again whenever you change the app's files — or, while you
are actively editing, double-click **`watch.command`** and leave it open. It
copies each saved change into the installed app within a second or two, and the
Lumen window refreshes itself.

If a slide is live or the output screen is open, it will not reload out from
under you: a small bar offers *Reload now* or *After the service*. Changes to
`server.py` need Lumen quit and reopened; everything else is live.

> **Why it installs rather than running from this folder:** macOS shields
> `~/Desktop`, `~/Documents` and `~/Downloads` from unsigned apps launched via
> the Finder. An app sitting in one of those folders cannot read its own files
> and fails with "Operation not permitted". Installed to `~/Applications`, with
> its library in Application Support, there is nothing to configure.

Your songs live in `~/Library/Application Support/Lumen/library.json`, so they
survive reinstalling, clearing your browser, and switching browsers.

### Other ways to run it

- `start.command` — serves the folder and opens your default browser. Handy
  while editing the code.
- Opening `index.html` directly works for a quick look, but browsers restrict
  local storage and pop-up windows on `file://` URLs, so **background photos,
  the output window and saving to disk will not work**. Don't use it for a real
  service.

Chrome or Edge are recommended — the output window, fullscreen and listen mode
all behave best there.

## Running a service

1. **Add songs.** *Add song* → paste lyrics, or drag a song file anywhere onto the
   window. Section labels, author, copyright and CCLI number are detected for you.
2. **Set the arrangement.** The chip bar under the title is the running order
   (`V1 C V2 C B C C`). Click *add* chips to repeat a section, drag chips to
   reorder, click `×` to remove. Slides rebuild instantly.
3. **Build the service order** in the left panel. Drag the grip (⠇) on the
   left of a row to reorder, or use the ↑ ↓ buttons. Arrangement chips drag
   the same way. Both work with a finger on a tablet, and both are undoable.
4. **Connect the projector** and set your displays to **Extended**, not
   Mirrored. Press **⇧⌘O**. The output window goes to the projector and fills
   it. (In a browser, use *Open output screen* and press **F** instead.)
5. **Run it.** Click any slide to send it live, or use the keyboard.

### Keyboard

| Key | Action |
| --- | --- |
| `→` / `Space` | Next slide (rolls into the next song in the service) |
| `←` | Previous slide |
| `B` | Black the screen |
| `C` | Clear the lyrics, keep the background |
| `L` | Show the logo slide |
| `1`–`9` | Jump to slide number |
| `Home` / `End` | First / last slide |
| `F` | Fullscreen — press this **on the output window** |
| `⌘Z` / `Ctrl+Z` | Undo the last change |

Keys work from the output and stage windows too, so you can keep focus wherever
you like.

---

## Getting songs in

### From SongSelect (CCLI)

CCLI **retired their SongSelect API partner programme** and no longer accepts new
applications, so no app built today can search SongSelect from inside itself the
way ProPresenter does — that integration is a legacy licensing arrangement, and a
large part of what the subscription pays for. Scraping a SongSelect login would
breach their terms, so this app doesn't.

The import path gets you the same result in one extra click, using your own
SongSelect account:

1. Click *Add song* → *Search SongSelect* (opens SongSelect in a new tab).
2. Open the song → **Download** → **ChordPro** or **Text**.
3. Drag that file onto the Lumen window. Done.

Or use SongSelect's *Copy lyrics* button and paste into the box.

### Other formats

Drag any of these onto the window:

| Format | Notes |
| --- | --- |
| `.txt` | SongSelect text exports, or any plain lyrics |
| `.cho` `.chopro` `.chordpro` `.crd` | ChordPro — chords are stripped automatically |
| `.xml` | OpenLyrics and OpenSong songs |
| `.usr` | SongSelect / OpenSong "user" format |
| `.json` | A Lumen backup (merges into your library) |

Chord lines above lyrics, inline `[G]` chords, and the CCLI credits block at the
foot of a SongSelect download are all handled. If a file has no section labels at
all, the text is split on blank lines and a repeated block is treated as the chorus.

---

## Backgrounds

*Theme & settings → Background*. Drop in your own photos or **looping videos**
(mp4/webm) — they're kept in the browser's IndexedDB, so large files are fine.

Eight photographs ship with it — forest, mountain, sea, field, dusk — all CC0
or public domain, so they can be redistributed with the app and need no
credit on screen. Sources are listed in `scenes/CREDITS.md`.

**Looks** at the top of the settings dialog are one-click presets:

- **Photo + light panel** — the readable way to put dark text over a bright
  nature photo: a translucent white band sits behind the lyrics and the photo
  stays vibrant underneath. No muddy dimming.
- **Photo + white text** — the classic: dim the photo, bold white text.
- **Dark gradient** / **Plain black** — no photo needed.

Everything is adjustable underneath: panel colour, opacity, frosted blur,
padding, corner rounding, and whether the panel hugs the text or spans a
full-width band. Background blur and darkening are separate controls.

Text auto-fits every slide, and prefers shrinking slightly over wrapping a lyric
line in half — the way worship slides should read.

---

## Stage display

*Stage display* opens a third window for the worship leader: the current lines
large, what's coming next underneath, the section name, slide count and the time.
Put it on a monitor the band can see. It also shows a progress bar when
auto-advance is running.

---

## Advancing slides

- **Manually** — clicking or the keyboard. This is what you want most Sundays.
- **Auto-advance every N seconds** — the checkbox under the transport buttons.
  Good for rehearsed sets and pre-service loops. Any manual move resets the timer.
- **Listen mode (beta)** — see below.

### Listen mode (experimental)

Press *Listen* and the app transcribes what it hears through the microphone and
matches it against the next few slides, highlighting the one being sung.

**It suggests by default and will not advance on its own** unless you tick
*Advance automatically when confident*. A wrong advance in front of a
congregation is worse than a late one, so it's opt-in and it will never jump
backwards or skip more than one slide.

What to expect, honestly:

- The *matching* is strong. Because the lyrics are already known, it only has to
  pick between about six candidates, so even a messy transcript lands correctly —
  including repeated choruses.
- The *transcription* is the weak link. Speech recognition is trained on speech,
  not singing over a loud band. Expect it to work well as an assist, and to be
  unreliable as a hands-off autopilot with a full band in the room.
- Feed it the cleanest audio you can — a line-out from the sound desk into the
  laptop beats the built-in microphone by a mile.
- It uses the browser's built-in speech recognition, which needs Chrome/Edge and
  a network connection, and sends audio to the browser vendor to transcribe.
  `swapEngine` in `js/listen.js` is the seam for a local Whisper model later,
  which would remove both constraints.

Watch it for a song or two before you trust it with auto-advance on.

---

## Sharing

- **Share** (next to a song) and **↗** (next to the service order) copy a link
  that carries the song or the whole service. The data rides in the URL fragment,
  which browsers never send to a server — nothing is uploaded anywhere. A typical
  song is about a 1 KB link.
- **Export backup** (*Theme & settings*) writes your whole library to a JSON file.
  That's how you move to another computer, and what to use when a set is too big
  for a link.
- To let other people use the app itself, the whole folder is static files — put
  it on GitHub Pages, Netlify or Cloudflare Pages and send them the URL. Each
  person's library stays in their own browser.

---

## Giving it to someone else

### 1. Another Mac — the full app

Send them the whole `worship-slides` folder (AirDrop, Dropbox, a zip, GitHub —
it is only ~80 KB). They unzip it somewhere **outside** Desktop, Documents and
Downloads — their home folder or `~/Projects` is ideal — and double-click
`install.command`. That builds Lumen into their `~/Applications` and opens it.

They need `python3`. macOS ships it, but the first run may pop up "install the
command line developer tools" — accept, wait, then run `install.command` again.
Nothing else to install: no accounts, no npm, no subscription.

If they keep the folder on the Desktop, the installed app still works — only
`watch.command` would be affected, and that is a developer convenience.

### 2. Windows or Linux

`install.command` and the Mac app are macOS-only, but the app itself is not.
From inside the folder:

```
python3 server.py
```

That serves it and opens the browser, with the same on-disk library. Make a
shortcut to that command and it is a one-click launch.

### 3. Put it on the web — no install at all

Double-click **`build-web.command`**. It writes a `web-build/` folder holding
the app and nothing else — no `server.py`, no `.command` scripts, no library.
Publish that folder:

| Host | How |
| --- | --- |
| **Netlify** | drag `web-build` onto <https://app.netlify.com/drop> — no account needed to start |
| **Cloudflare Pages** | dash.cloudflare.com → Workers & Pages → Create → Upload assets |
| **GitHub Pages** | commit the contents of `web-build`, then Settings → Pages → deploy from branch |

All three are free and give you an HTTPS link to send round. A subfolder URL
such as `yourname.github.io/lumen/` works — every path in the app is relative.

What changes when it is hosted:

- The library is saved in **each person's own browser** rather than to disk —
  there is no server to save to. Their songs are private to them and to that
  browser, so **Export backup** matters more.
- It installs as an offline app (Chrome offers *Install* in the address bar),
  so it keeps working when the church wifi drops. This needs HTTPS, which all
  three hosts above provide; it is switched off on localhost deliberately, so
  that editing the code never leaves you looking at a cached old copy.
- Everything else — importing, arrangements, backgrounds, the output window,
  the stage display, listen mode — behaves exactly the same.

Tested with no server behind it, including from a subfolder URL: the app loads
in full, all eight scenes appear, songs save and reload from the browser, and
the disk-sync layer notices there is nothing to talk to and stops asking.

### Sharing songs rather than software

If they already have Lumen, you do not need to send files at all: **Share**
next to a song, or **↗** next to the service order, copies a link that carries
the song or the whole service. They open it and it is added to their library.

A link cannot carry background photos or videos, which live in the browser's
own storage. **Export backup** moves everything.

⚠️ Each church needs **its own CCLI licence** to display lyrics. Sharing the
software is fine; sharing a library of lyrics with another church is not
covered by your licence.

## Works offline

Once loaded over `http://` the app installs a service worker and caches itself,
so it keeps working with the wifi unplugged — which matters, because church
networks fail. Songs and backgrounds were already local. You can also *Install*
it as a desktop app from Chrome's address bar.

---

## CCLI reporting

Put your church licence number in *Theme & settings → CCLI reporting* and the
footer prints author, copyright, song number and licence number on each slide —
what most churches are required to display.

*Song usage CSV* exports every song with its CCLI number and the services it
appeared in, which makes the twice-yearly CCLI reporting much less painful.

**Your licence still applies.** This app is a presentation tool; displaying lyrics
publicly requires your own CCLI (or equivalent) licence, exactly as it does with
ProPresenter. Sharing links with your own team is fine; publishing a library of
lyrics publicly is not covered by a display licence.

---

## Before the service starts

- **Logo slide** — press **L** or the Logo button and the screen shows your
  church's logo over the current background, whatever song happens to be
  loaded. Pick the image under *Theme & settings → Logo slide*: add one, or
  reuse a background photo you already have. The logo is sized as a share of
  the screen width and never stretched.
- **Countdown** — set the minutes next to the transport buttons and press
  *Start*. The output screen counts down in large figures with a message
  underneath ("Welcome"), and when it reaches zero it holds on the message
  rather than sitting at 0:00. The operator's preview counts down too, so you
  are not guessing.

Both live in the backend's settings, so they are the same on every machine.

## Scripture and announcements

*Add song* has three tabs: **Song**, **Scripture**, **Announcement**.

Paste a passage straight from Bible Gateway or YouVersion and Lumen reads the
reference off the top, drops the translation line and footnote markers like
`[a]`, splits it at the verse numbers and divides long verses across slides —
breaking at the end of a sentence where it can, a clause otherwise.

Prose is measured in words rather than lines, because a lyric line is written
to be one line and a sentence is not. *Words per slide* sets how much goes up
at once. The reference prints along the bottom of every slide of the reading.

Verse numbers are found by looking for numbers that climb in order, and the
reference narrows that further when it gives a range. That is what keeps
"five loaves" and "40 days and 40 nights" out of the verse markers while
still catching a verse number that falls mid-sentence.

Announcements take a title and some text; a blank line starts a new slide.

Both sit in the library beside your songs, tagged so you can tell them apart,
and drop into a service order the same way.

## Undo and the trash

Nothing destructive is final straight away.

- **Undo** (`⌘Z`, or the button in the top bar) reverses the last 40 actions —
  deleting a song, saving a lyric edit, changing or reordering an
  arrangement, removing a song from the service. The button's tooltip names
  what it will undo, so you are never guessing. There is no redo: on a Sunday
  morning what you want is to put back the thing you just lost, once.
- **Deleting a song moves it to the trash**, and the toast offers *Undo* there
  and then. It waits 30 days before it is really gone.
- **Restoring puts a song back where it was**, including its place in any
  service order it belonged to.
- *Theme & settings → Trash* lists what is waiting, how long each has left,
  and offers Restore or Delete forever. The trash is shared through the
  backend, so a song deleted on one machine can be rescued from another.
- The 30-day sweep runs when the server starts, never mid-service.

## How the projector follows along

The output screen takes what it shows from the server, not from the window
that opened it. That one change is what makes the rest possible:

- The native app can open its own output window on the projector, because
  that window does not need a parent window to talk to
- Any device that can reach the server can be the output screen — a second
  laptop, a tablet, a mini PC wired to the projector
- If the operator's window is closed or reloaded mid-service, the projector
  keeps showing the current slide instead of going dead
- There is no pop-up to be blocked

It uses server-sent events, which reconnect by themselves, and falls back to
polling if those are unavailable.

## The backend

Run by `server.py`, standard library only. It owns the library so that more
than one machine can share it:

- **SQLite** at `data/lumen.db` — songs, service orders, settings, media and
  sessions, not one big JSON file.
- **A REST API**: `/api/songs`, `/api/setlists`, `/api/settings`, `/api/media`,
  `/api/auth/*`, `/api/library`, `/api/version`.
- **Media in the database.** Background photos and videos upload as raw bytes
  and are served by URL, so one added on the office laptop shows up on the one
  running the service.
- **An optional passcode.** Set one and the library needs signing in; the
  session lasts 60 days per device. Media bytes stay public to anyone who can
  reach the server so the projector window never has to authenticate.
- An older `library.json` is imported automatically the first time.

Statically hosted there is no backend, and the app runs on browser storage by
itself — see *Giving it to someone else*.

## Your data

Songs and settings are saved two ways at once:

- **To the database**, at `~/Library/Application Support/Lumen/lumen.db`, a moment
  after every change and again as you close the window. The ten most recent
  versions are kept in `backups/` beside it. This is the copy that matters: it
  survives a cleared browser, a different browser, and reinstalling the app.
- **In the browser**, as the working copy the page reads instantly.

On opening, the file wins if the browser is empty — which is what makes a fresh
browser or a new machine pick your library straight back up. Nothing is ever
uploaded anywhere.

Background photos and videos stay in the browser's IndexedDB (they are far too
large for the library file), so move those across with the machine, or re-add
them. **Export backup** still writes a single portable JSON file, which is the
right way to move everything to another computer.

---

## Files

```
install.command  builds and installs Lumen.app into ~/Applications
watch.command    live-updates the installed app while you edit
build-web.command  writes web-build/, the publishable copy
server.py        the backend: REST API, SQLite library, media storage
index.html       operator console
audience.html    the output window that goes on the projector
stage.html       confidence monitor for the worship leader
start.command    double-click launcher (serves over localhost)
sw.js            offline cache
js/parse.js      song text → structured sections (all import formats)
js/store.js      library, setlists, settings, slide building, persistence
js/media.js      background photos and videos, in IndexedDB
js/render.js     draws a slide; shared by previews and the output window
js/present.js    live state, output/stage windows, auto-advance
js/share.js      song and setlist share links
js/listen.js     experimental audio following
js/scenes.js     built-in nature backgrounds, drawn as SVG
js/api.js        the client half of the backend
js/sync.js       keeps the library in step with the server
js/app.js        the operator UI
css/slide.css    slide styling, shared by previews and output
css/app.css      operator console styling
```

No build step, no dependencies. Edit a file, reload the page.

The `?v=` numbers on the script tags are cache busters — bump them (and `VERSION`
in `sw.js`) after editing a JS or CSS file so browsers pick up the change.
