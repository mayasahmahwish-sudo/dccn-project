# TIMEGATE — features, code locations and numbers

Open `index.html` in a browser (no build, no server needed).

| Folder | Role |
|---|---|
| `js/numbers.js` | **Every constant**, each with value, unit, origin and *why* (N01–N30) |
| `js/engine.js` | Network model (no DOM). Runs in Node too: `node -e "console.log(require('./js/engine.js').simulate({offset:31}).control.arrival)"` |
| `js/scope.js` | Canvas drawing |
| `js/explain.js` | Live "why this number" formulas, gate strip, C1 timeline |
| `js/notes.js` | Model notes ↔ code ↔ numbers, and the feature table |
| `js/app.js` | UI wiring |

Feature IDs `[F01]…[F26]` appear as comments next to the code. The same table is in the app (**Code map** button) — see `FEATURES` in `js/notes.js`.

## Where the headline numbers come from

| Number on screen | Derivation | Code |
|---|---|---|
| **+31 µs** (start offset) | SW2 control gate closes at 300; C1 is ready at 190 and needs 80 → 300 − 190 − 80 = **30 µs** tolerance, so +31 is the first miss | `numbers.js` N19/N21, `explain.js` derived("offset") |
| **190 µs** (C1 ready at SW2) | 80 tx + 5 prop + 5 proc → 90 at SW1; waits to 100; +80 tx = 180; +5 +5 = 190 | `engine.js` serve(), simulate() |
| **80 µs** (C1 length) | 1000 B × 8 / 100 Mb/s | `engine.js` framesFor() · N03, N06 |
| **79 µs available** | window closes at 300 − 31 = 269; C1 tries at 190 | `engine.js` serve(), decision() |
| **1,169 µs** (C1 transmits) | next cycle's control gate: 1000 + 200 − 31 | `engine.js` gate() |
| **1,254 µs** first control arrival | 1,169 + 80 + 5 | `explain.js` derived("arrival") |
| **904 µs past deadline** | 1,254 − 350 | `explain.js` derived("margin") |
| **3 / 6** | 3 cycles × 2 critical streams; C1–C3 miss, F1–F3 meet | `engine.js` verify() |
| **82.0 %** background | (1000 − 100 − 80) / 1000 | `engine.js` simulate() · N15–N20 |
| **Repair +1 µs** | smallest control-window extension that passes `verify()` | `engine.js` repair() |

Origins: *standard* (real Ethernet fact), *derived* (follows from other numbers), *chosen* (picked for the lesson — not measured), *display* (look/feel only).
