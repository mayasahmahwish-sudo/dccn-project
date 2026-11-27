"use strict";
/* ============================================================================
   [F22] MODEL NOTES  — each sentence-group of the notes is paired with the code
   that implements it and the numbers (from numbers.js) it relies on.
   [F24] FEATURE MAP — every visible feature → file · function.
   ========================================================================== */
const MODEL_NOTES = [
  {h: "Ethernet and streams",
   p: "Fixed paths connect two sources to a drive through two store-and-forward switches. All links run at 100 Mb/s with 5 µs of propagation. Each switch processes a received frame for 5 µs. Serialization sizes omit preamble and interframe spacing.",
   code: ["engine.js · routes", "engine.js · serve()  (arrive = end + prop)", "engine.js · simulate()  (ready = arrive + processing)"],
   nums: ["rate", "prop", "processing"]},
  {h: "Traffic",
   p: "Each 1 ms cycle releases a 1,000-byte control frame at 0 µs with a 350 µs deadline and a 500-byte feedback frame at 60 µs with a 300 µs relative deadline. The sensor also sends 1,200-byte best-effort frames. Access ports prioritize waiting critical frames; every port finishes the frame already in transmission.",
   code: ["engine.js · types", "engine.js · framesFor()", "engine.js · serve()  (priority order, no pre-emption)"],
   nums: ["period", "controlBytes", "controlDeadline", "feedbackBytes", "feedbackRelease", "feedbackDeadline", "backgroundBytes", "loadNormal"]},
  {h: "Local time and gate eligibility",
   p: "A positive offset means SW2 runs ahead of reference time. In time-aware mode each class has an exclusive gate, and the whole frame must fit before it closes. At zero offset the SW2 control window is 200–300 µs and the feedback window is 300–380 µs. Best effort uses the rest of the cycle.",
   code: ["engine.js · limits()", "engine.js · gate()  (phase = t − base, base shifted by offset)", "engine.js · serve()  (end <= g.end test)"],
   nums: ["outControlStart", "outControlEnd", "outFeedbackEnd", "defaultOffset"]},
  {h: "What the repair checks",
   p: "The search tries every integer control-window extension from 0 to 80 µs in order. Feedback keeps its 80 µs window and shifts later by the same amount. The first edit that passes checks of link occupancy, gate eligibility, hop order, transmission times and all six critical deadlines is the minimum for this edit family. The replay covers three release cycles and drains all queues.",
   code: ["engine.js · repair()", "engine.js · verify()", "engine.js · limits()  (extension added to b and d)"],
   nums: ["repairMax", "cycles"]},
  {h: "Protocol scope",
   p: "The model follows the idea of IEEE 802.1Qbv scheduled traffic. The switch clock offset stays fixed during each run (no drift, no resynchronisation).",
   code: ["engine.js · gate()  (periodic, offset constant)"],
   nums: []}
];

const FEATURES = [
  {id: "F01", name: "Number registry",              code: "numbers.js · NUMBERS",                    what: "Every constant with value, unit, origin and reason."},
  {id: "F02", name: "Frame generation",             code: "engine.js · framesFor()",                 what: "Creates C/F/B frames, tx time and deadline."},
  {id: "F03", name: "Fixed routes",                 code: "engine.js · routes",                      what: "Which ports each class crosses."},
  {id: "F04", name: "Gate schedule + clock offset", code: "engine.js · limits(), gate()",            what: "Which class may send at time t on SW1/SW2."},
  {id: "F05", name: "Port transmission (cliff)",    code: "engine.js · serve()",                     what: "Frame must fit before the gate closes."},
  {id: "F06", name: "Simulation + results",         code: "engine.js · simulate()",                  what: "Runs all ports; computes end time and background share."},
  {id: "F07", name: "Verification",                 code: "engine.js · verify()",                    what: "Independent audit of the run; lists missed deadlines."},
  {id: "F08", name: "Repair schedule button",       code: "engine.js · repair(); app.js · #repair",  what: "Finds the smallest control-window extension."},
  {id: "F09", name: "Decision point",               code: "engine.js · decision()",                  what: "Window left when a frame reaches SW2 (79 µs)."},
  {id: "F10", name: "Event stepping ◀ ▶",           code: "engine.js · eventTimes(); app.js · step()", what: "Jump to previous/next event."},
  {id: "F11", name: "Topology canvas",              code: "scope.js · topology()",                   what: "Draws devices, cables, frames in flight, gate, SHORT badge."},
  {id: "F12", name: "Playback / scrubber / speed",  code: "app.js · start(), tick(), seek()",        what: "Animates model time; 0.5×–8×."},
  {id: "F13", name: "Switch-clock control",         code: "app.js · setOffset(); #offset slider",    what: "Slider, ± buttons and quick presets."},
  {id: "F14", name: "Experiment presets",           code: "app.js · cases, preset()",                what: "Four ready-made scenarios."},
  {id: "F15", name: "Control-frame fit bar",        code: "app.js · info()",                         what: "Window available vs. 80 µs needed."},
  {id: "F16", name: "SW2 output probe",             code: "app.js · probe()",                        what: "Live queues + gate state per class."},
  {id: "F17", name: "Scene narration",              code: "app.js · scene()",                        what: "One-line plain-English status of the followed frame."},
  {id: "F18", name: "Result KPIs",                  code: "app.js · info()",                         what: "First arrival, deadlines met, background share."},
  {id: "F19", name: "Follow frame",                 code: "app.js · focusList()",                    what: "Pick which frame the canvas follows."},
  {id: "F20", name: "Inspect a device",             code: "app.js · node buttons (.node-hit)",       what: "Click a device to see its queue/gate."},
  {id: "F21", name: "Keyboard",                     code: "app.js · keydown",                        what: "Space = play/pause, ← → = step."},
  {id: "F22", name: "Model notes with code links",  code: "notes.js · MODEL_NOTES; explain.js",      what: "Each note linked to its code and numbers."},
  {id: "F23", name: "Number inspector",             code: "explain.js · inspect()",                  what: "Click any dotted-underline number to see where it comes from."},
  {id: "F24", name: "Code map",                     code: "notes.js · FEATURES",                     what: "This table."},
  {id: "F26", name: "C1 timeline table",            code: "explain.js · timeline()",                 what: "Hop-by-hop ready/start/end/arrive with the reason for each wait."}
];
