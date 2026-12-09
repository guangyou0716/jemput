# jemput

School van (**van sekolah**) roll-call app for the driver and parents. The driver records each child
per trip (boarded, dropped off, absent), a parent can say "not riding today", and a trip **cannot be
ended while any child is still marked on board** ("no child left on the van").

**Live demo (browser-only, synthetic data): https://jemput-demo.guangyou.workers.dev** — everything runs in your
browser and is saved only on your device. The demo opens on **today's trip** (Malaysia time); after a trip ends,
**Next trip** on the driver screen plans another one (route and date, default today).

> **Synthetic data only.** Names such as "Aiman (demo)" and "Taman Contoh" are made up. The project does
> not collect real children's data. No payments, no GPS tracking, no SMS/WhatsApp sending.

Status: increment 12 (driver, parent and operator setup screens in **English, Bahasa Melayu and 简体中文**; parent "not riding today" with a cut-off; driver delay notice to parents; cancel a trip that has not started; past trips as CSV or printed; on-device persistence in IndexedDB; installable, works offline; Playwright e2e + axe in CI).

## Why

Commercial Malaysian school-van products focus on GPS and fees. The safety step that matters at the end of
every trip is the roll call: every child who got on must be recorded getting off before the van is closed.
jemput makes that rule part of the domain logic, with tests that prove it.

## Stack

- **Vue 3 + TypeScript + Vite**, built as a mobile-first installable PWA (web manifest + service worker).
- Domain logic in pure TypeScript (`src/domain`): no framework, no DOM, no clock access (callers pass times),
  so it runs the same in the browser (offline) and in unit tests.
- Vitest for unit and property tests; ESLint + Prettier; GitHub Actions on Node 22 and 24.

Vue is new in this portfolio (other projects use SvelteKit, React, Blazor, Flutter, Expo, Django).

## Domain model

| Concept         | Meaning                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `Route`         | A van route in one direction (`to_school` / `to_home`) with stops in driving order.                                                  |
| `Child`         | A child on a route with a stop (synthetic names only).                                                                               |
| `Trip`          | One route on one date. Status `planned` -> `running` -> `ended`. Holds a **snapshot** of the route's active children in route order. |
| `RollCallEvent` | Append-only log entry: `boarded`, `dropped_off`, `absent`, `not_riding`, `undo`, with a sequence number.                             |

Each child's state in a trip is **derived by replaying the log**:

```
expected --boarded----> boarded --dropped_off--> dropped_off
expected --absent-----> absent
expected --not_riding-> not_riding   (parent, allowed before the trip starts)
absent / not_riding --boarded--> boarded   (the child turned up: the driver wins)
undo: takes back that child's latest effective event
```

### The end-of-trip rule

`endTrip` is refused with error code `children_on_board` while any child is `boarded` and not yet
`dropped_off`. The error lists those children in route order. A child still `expected` (never marked) does
not block ending: the rule is about children recorded as on board. Undoing a drop-off puts the child back
on board and blocks ending again.

## Driver screen (increment 2)

The driver opens today's trip, taps **Start trip**, then marks each child **Boarded**, **Dropped off** or
**Absent** (grouped by stop, in driving order). **Undo** takes back a mis-tap for that child. While anyone is
still on board, the screen shows "Cannot end the trip yet. Still on board: …" and tapping **End trip** is
refused by the domain rule (announced to screen readers). Children never marked are listed as a note; they do
not block ending.

| Not started                                                          | End refused: children on board                                                   | Nobody on board                                                                 | Ended                                |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------ |
| ![Driver screen before the trip starts](docs/driver-not-started.png) | ![End trip refused while two children are on board](docs/driver-end-blocked.png) | ![Nobody on board; unmarked children listed as a note](docs/driver-can-end.png) | ![Trip ended](docs/driver-ended.png) |

Screenshots: headless Chromium at 390 px wide, synthetic demo data.

## On-device persistence and offline (increment 3a)

Every change to the trip (start, roll call, undo, end, next trip) is saved on the device in **IndexedDB** through a small
key-value storage adapter (`src/storage`). After a reload, or when the app is reopened, the driver sees the same trip
with the same roll call.

- The stored document carries a `schemaVersion` (currently 5: setup + trip + past trips; trips may carry delay
  notices and may be cancelled). Older formats are migrated step by step (format 1 stored only the trip; it is loaded
  with the demo setup; format 2 had no past trips, so the history starts empty; format 3 had no delay notices; format 4
  had no cancelled trips); data written
  by a **newer** format is not used.
- Stored data is validated before use (trip fields, calendar dates, ISO instants with a zone, roster children unique,
  event sequence numbers strictly increasing). Unknown extra fields are dropped.
- If the saved data is corrupt or from a newer format, it is **copied aside** (key `snapshot.unreadable.<time>`), never
  deleted, and the demo trip is loaded with a short notice. If even that copy cannot be written, saving is switched off
  for the session so the unreadable data is not overwritten.
- If IndexedDB is unavailable, the app still works from memory and says that the trip resets on reload.

**Offline / installable:** one web app manifest per language (`public/manifest.webmanifest`, `manifest.ms.webmanifest`,
`manifest.zh.webmanifest`: name, description, theme colour, 192 px, 512 px and maskable icons; one shared `id`, so it is
the same app). The language switch points `<link rel="manifest">` at the matching file, so the app installed from the
phone's browser is named in the language the user picked (e.g. "jemput · 校车点名"). Browsers read the name when the
app is installed; an app that is already installed keeps its name until the browser itself updates it. Offline support
comes from `public/sw.js`, a small service worker (production build only). On install it precaches the start page and the build
assets the page references; hashed assets are cache-first, page navigations network-first with the cached start page as
the offline fallback. The roll call data itself lives in IndexedDB, so it is available offline too.

## Operator setup (increment 3b)

The **Operator setup** tab manages routes, their stops in driving order, and the children on each route (made-up names
only). All changes go through pure domain rules in `src/domain/setup.ts`:

- Route: name required (1-60 characters), unique ignoring case; direction to school (morning) or to home (afternoon).
  A route can only be removed when no child is assigned to it (two-step confirmation).
- Stops: added at the end of the driving order, renamed, moved earlier/later, removed only when no child uses the stop.
  Stop names are unique on a route ignoring case.
- Children: name required, must be on a stop of the chosen route; can be moved to another route/stop; can be made
  inactive (kept, but not put on new trips).
- Trips keep a snapshot of their roster, so setup changes never change an existing trip. **Next trip** plans a fresh
  trip from the current setup.

| Operator setup, 390 px                          | Operator setup, 1280 px                           |
| ----------------------------------------------- | ------------------------------------------------- |
| ![Operator setup at 390 px](docs/setup-390.png) | ![Operator setup at 1280 px](docs/setup-1280.png) |

## Parent "not riding today" and the cut-off (increment 3c)

The **Parent** tab shows the trip status (not started / on the way / ended) and each child's state, with a
**Not riding today** button per child. The operator can give a route a scheduled departure (HH:MM, Malaysia time) and a
cut-off in minutes before departure (default 30). A trip keeps a snapshot of that schedule. Domain rules in
`src/domain/parent.ts`:

- **Before the cut-off**: the child becomes `not_riding` in the roll call; the driver sees "Not riding (parent)".
- **At or after the cut-off**: the message is stored as a **notice** (`trip.parentNotices`) and the roll call is not
  changed. The driver screen shows "Parent notice after the cut-off: … The list was not changed; check at the stop."
- A route without a departure time has no cut-off: the notice changes the list until the trip ends.
- Refused when the trip has ended, or when the child is already on board or dropped off. Instants are compared as
  points in time, so a UTC time equal to the cut-off counts as late.
- Notices and the schedule are saved on the device with the trip (validated on load).

| Parent screen, 390 px                           | Driver screen with a late parent notice, 390 px                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| ![Parent screen at 390 px](docs/parent-390.png) | ![Driver screen showing a late parent notice](docs/driver-late-notice-390.png) |

## Languages: EN / BM / 简体中文 (increment 4)

The **EN · BM · 中文** buttons at the top switch every screen, message and screen-reader label. The choice is saved on
the device (`localStorage`, key `jemput.locale`); on the first visit the browser language is used (Malay / Chinese),
otherwise English. `<html lang>` follows the choice (`en`, `ms`, `zh-Hans`), as does the page title.

- Messages live in `src/i18n` (`en.ts` is the source; `ms.ts` and `zh.ts` are typed so a missing key fails the build).
- Domain errors carry a stable `key` + `params` next to the English `message`, so the UI shows them in the chosen
  language; a type check fails the build if a domain or storage message has no translation.
- Messages already on screen follow a later language switch. Times stay 24-hour Malaysia time in every language.
- Tests: catalogs have the same keys and placeholders; a sweep fails on English words left in BM/ZH text and on every
  rendered screen in BM/ZH (with a control run proving the sweep catches English); Playwright + axe run in BM and ZH,
  including a 320 px BM check for horizontal overflow.
- Names typed by the operator (routes, stops, children) are data and are not translated.

| Driver screen in BM, 390 px                               | Parent screen in 简体中文, 390 px                              |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| ![Driver screen in Bahasa Melayu](docs/driver-bm-390.png) | ![Parent screen in Simplified Chinese](docs/parent-zh-390.png) |

## Today's trip and dates (increment 6)

- "Today" is the calendar date in Malaysia time (UTC+8, no daylight saving), from the device clock when the app opens
  (`mytDate` in `src/domain/dates.ts`; the domain never reads the clock itself, tests pin it).
- The driver picks the route and date of the next trip (default today). A planned trip with nothing recorded yet can
  still be changed (**Change route or date**); once a roll call or a parent notice exists, it stays on its day.
- A saved trip from an earlier day that was only planned moves to today when the app opens; trips with anything
  recorded are kept as they are.
- Dates are stored as ISO `YYYY-MM-DD` and shown per language with `Intl` (`en-MY`, `ms-MY`, `zh-CN`), e.g.
  "Thursday, 10 December 2026" / "Khamis, 10 Disember 2026" / "2026年12月10日星期四".

## Parent trip timeline (increment 7)

Each child on the **Parent** tab shows what happened on the trip, oldest first, in Malaysia time: trip started,
boarded the van, dropped off, marked absent by the driver, not riding (told by parent), trip ended. It is derived from
the append-only roll-call log (`childTimeline` in `src/domain/timeline.ts`); an **Undo** removes the child's latest
event from the timeline exactly as it does from the roll call. Shown in EN / BM / 简体中文, as an ordered list
(`<ol>`, one `<time datetime>` per line).

## Past trips (increment 8)

When the driver plans the next trip after a trip has **ended**, the ended trip is kept on the device as a past trip.
**Past trips** are listed under the Driver and Parent screens, newest first (by trip date, then end time), each with
its date, route and counts; opening one shows the start and end times and every child's final state with the
boarded / dropped-off / absent times. Past trips are **read only**. At most 30 are kept (`HISTORY_LIMIT` in
`src/domain/history.ts`); the oldest is dropped when a new one is added. A planned trip that only moved to another
route or date is not kept (nothing was recorded on it). Two runs of the same route on the same day are both kept.

## Midnight and several tabs (increment 9)

- **Today follows the clock while the app stays open**: the Malaysia date is checked every 30 s and again when the page
  becomes visible or focused (a sleeping phone may pause timers), in `src/app/today.ts`. At midnight a planned trip
  with nothing recorded moves to the new day, exactly as when the app is opened; a running or ended trip stays on its
  day and loses the "(Today)" label; the next-trip form then offers the new day.
- **Two tabs do not overwrite each other**: after each save a tab tells the other open tabs (BroadcastChannel, or the
  localStorage `storage` event where BroadcastChannel is missing; `src/storage/sync.ts`). The other tabs first finish
  their own queued saves, then read what is stored and show it, with a short "Updated with changes saved in another
  tab" notice. If another tab stored data this tab cannot use (for example a newer version of jemput after an
  update), this tab stops saving and asks to reload, so it never overwrites that data. If two tabs change something
  at the very same moment, the later save wins and both tabs then show it.

## Delay notice (increment 10)

The driver can tell the parents of a trip that the van is running late: **Tell parents about a delay**, pick about
5-60 minutes and a reason (traffic, weather, van check, other), **Send delay notice**. Parents see a banner with the
delay, the reason and when it was sent; for a trip that has not started and has a scheduled departure, they also see
the expected departure (scheduled time + delay, Malaysia time, crossing midnight correctly). **Back on schedule**
clears it, and parents then see that instead. The roll call is never changed by a delay notice.

Rules (in `src/domain/delay.ts`, unit-tested): allowed while the trip is planned or running, refused after it ends;
whole minutes from 0 to 120 (0 = back on schedule, refused when no delay is in force); every notice is kept in the
trip (the latest is current), so past trips show how many were sent. A planned trip that parents were told about is
no longer moved to another route or day. Storage moved to format 4 so that an older build treats data with delay
notices as newer (kept aside, never saved over) instead of silently dropping them. It is in-app only: nothing is sent
by SMS, WhatsApp or push.

| Driver sends a delay notice (390 px)                                                        | Parent sees the delay and the expected departure (390 px)                                |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ![Driver screen with a delay notice in force and the delay form](docs/driver-delay-390.png) | ![Parent screen with the delay banner and expected departure](docs/parent-delay-390.png) |

## Cancel a trip (increment 12)

When the van will not run (school holiday, van problem, flood...), the driver opens **Cancel this trip** under
**Start trip**, picks a reason and taps **Cancel trip**. It is folded away so it is never one stray tap, and the help
text says what happens. Parents of that trip then see a red banner: the driver cancelled the trip at HH:MM (reason),
the van is not coming. Their "Not riding today" buttons and any delay banner are gone, and children show **No trip**
instead of "Expected".

Rules (in `src/domain/cancel.ts`, unit-tested): only a **planned** trip can be cancelled. A running trip cannot: children
may be on board, so it has to be ended through the roll call and its "no child left on the van" check. A cancelled
trip is locked (no start, roll call, undo, delay or parent notice), keeps what was already sent (parent "not riding",
delay notices), and moves to **Past trips** when the next trip is planned, with when and why it was cancelled (also in
the CSV). If the trip is needed after all, the driver plans it again; the cancelled one and the new one are both kept.
Storage moved to format 5 so that an older build treats data with a cancelled trip as newer instead of failing on it.

| Driver cancels a planned trip (390 px)                                                   | Parent sees that the van is not coming (390 px)                                                           |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| ![Driver screen with the cancel form open and a reason](docs/driver-cancel-form-390.png) | ![Parent screen with the trip cancelled banner and No trip for each child](docs/parent-cancelled-390.png) |

## Export or print a past trip (increment 11)

Each past trip has **Download CSV** and **Print**:

- **CSV** (in the current language): route, date, start/end time and counts, then one row per child in route order with
  the stop, final state and the time of each step that still counts (boarded, dropped off, marked absent, parent "not
  riding"; undone steps are left out). UTF-8 with a byte order mark so Excel shows BM/中文 correctly; fields are
  quoted per RFC 4180, and names that start with `=`, `+`, `-` or `@` get a leading apostrophe so a spreadsheet does
  not run them as formulas (CSV injection). The file is made in the browser (`Blob`); nothing is uploaded.
- **Print** (or save as PDF from the print dialog): only that trip is printed, headed by the app name in the current
  language and without buttons; the rest of the page is hidden and collapsed so no blank pages follow (a Playwright
  test checks that a short trip is one A4 page).

Rows come from `tripReport(trip)` in `src/domain/report.ts` (derived from the roll-call log); CSV helpers are in
`src/app/csv.ts` and `src/app/tripExport.ts`.

![A printed past trip: date, route, counts and each child's final state and times](docs/past-trip-print.png)

## Browser tests (Playwright + axe)

`npm run e2e` builds the app, serves the production build and runs Playwright in Chromium at 390 px and 1280 px:
driver roll call with the end-of-trip refusal and reload persistence, offline reload through the service worker, corrupt
saved data, operator setup (stop order, children, validation, persistence, next trip), and axe checks tagged WCAG 2.2 AA
on the driver, parent and setup screens, language switching (BM/ZH, reload keeps the choice) and axe in BM and ZH.
Every test fails on a console error. CI runs this as a separate job.

## Browser-only demo (increment 5)

https://jemput-demo.guangyou.workers.dev is the production build (`dist/`) served as static files by Cloudflare Workers
static assets (`wrangler.demo.jsonc`, Worker `jemput-demo`): no Worker code, no server, no database, no sign-in. Data
stays in the visitor's browser (IndexedDB). Deploy: `npm run build && npx wrangler deploy -c wrangler.demo.jsonc`
(needs Cloudflare credentials in the environment).

- Missing paths return a real 404 (no single-page fallback), so a missing `/assets/<hash>.js` can never be answered
  with `index.html` and then kept by the service worker's cache-first asset cache.
- `public/_headers` adds a strict Content-Security-Policy (no `unsafe-inline`), `nosniff`, `no-referrer`, a
  Permissions-Policy and frame denial. `e2e/csp.spec.ts` runs the app under that CSP and fails on any violation, inline
  script or inline style attribute.

## Develop

```sh
npm ci
npm run dev          # Vite dev server
npm run lint         # ESLint
npm run format:check # Prettier
npm run typecheck    # vue-tsc
npm test             # Vitest
npm run build        # type-check + production build (static files in dist/)
npm run e2e          # Playwright + axe browser tests (needs: npx playwright install chromium)
```

## Roadmap

1. ✅ Core domain: routes, stops, children, trips, roll-call events, end-of-trip rule, unit + property tests.
2. ✅ Driver screen (mobile-first): today's trip, big tap targets per child, "End trip" refused with the list of children still on board.
3. ✅ 3a On-device persistence (IndexedDB) + offline app shell. ✅ 3b Operator setup (routes, stops in order, children).
4. ✅ Parent "not riding today" with a cut-off time; parent trip status.
5. ✅ EN / BM / 简体中文 (language switcher, saved on the device).
6. ✅ Browser-only demo on Cloudflare Workers static assets.
7. ✅ Today's trip (Malaysia time), driver picks route and date for the next trip, dates shown per language.
8. ✅ Parent trip timeline (boarded / dropped-off / absent times).
9. ✅ Past trips kept on the device (read only, latest 30; storage format 3 with migration from format 2).
10. ✅ "Today" follows midnight while open; open tabs pick up each other's saves instead of overwriting them.
11. ✅ In-app delay notice from the driver to the parents of a trip (expected departure, back on schedule; storage format 4).
12. ✅ Past trip as CSV (language-aware, CSV-injection safe) or printed on its own.

## License

MIT
