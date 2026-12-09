# jemput

School van (**van sekolah**) roll-call app for the driver and parents. The driver records each child
per trip (boarded, dropped off, absent), a parent can say "not riding today", and a trip **cannot be
ended while any child is still marked on board** ("no child left on the van").

> **Synthetic data only.** Names such as "Aiman (demo)" and "Taman Contoh" are made up. The project does
> not collect real children's data. No payments, no GPS tracking, no SMS/WhatsApp sending.

Status: increment 2 (first driver screen, mobile-first, in-memory demo trip).

## Why

Commercial Malaysian school-van products focus on GPS and fees. The safety step that matters at the end of
every trip is the roll call: every child who got on must be recorded getting off before the van is closed.
jemput makes that rule part of the domain logic, with tests that prove it.

## Stack

- **Vue 3 + TypeScript + Vite**, built as a mobile-first installable PWA (later increments).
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

## Develop

```sh
npm ci
npm run dev          # Vite dev server
npm run lint         # ESLint
npm run format:check # Prettier
npm run typecheck    # vue-tsc
npm test             # Vitest
npm run build        # type-check + production build (static files in dist/)
```

## Roadmap

1. ✅ Core domain: routes, stops, children, trips, roll-call events, end-of-trip rule, unit + property tests.
2. ✅ Driver screen (mobile-first): today's trip, big tap targets per child, "End trip" refused with the list of children still on board.
3. Operator setup (routes, stops, children) with local storage (IndexedDB), offline roll call.
4. Parent "not riding today" with a cut-off time; parent trip status.
5. EN / BM / 简体中文, Playwright e2e at phone width, axe accessibility checks, screenshots.

## License

MIT
