"use strict";
/* ============================================================================
   TIMEGATE ENGINE — the whole network model, no DOM.
   Feature tags like [F04] match the Code map in the UI and FEATURES.md.
   Every number is read from NUMBERS (numbers.js) so each has a recorded "why".
   ========================================================================== */
const NUM = (typeof NUMBERS !== "undefined") ? NUMBERS : require("./numbers.js");
const V = k => NUM[k].value;

const Lab = (() => {
  const period = V("period"), cycles = V("cycles"), rate = V("rate"),
        prop = V("prop"), processing = V("processing");

  /* Priority order used when several frame types are waiting (control first). */
  const order = ["control", "feedback", "background"];

  /* Output ports of the network:
       controlIn  Controller → SW1     sensorIn  Sensor → SW1
       trunk      SW1 → SW2            out       SW2 → Drive              */
  const ports = ["controlIn", "sensorIn", "trunk", "out"];

  /* [F02] Traffic types. size [bytes] and deadline [µs] come from numbers.js. */
  const types = {
    control:    {name: "Control",     prefix: "C", size: V("controlBytes"),    deadline: V("controlDeadline")},
    feedback:   {name: "Feedback",    prefix: "F", size: V("feedbackBytes"),   deadline: V("feedbackDeadline")},
    background: {name: "Best effort", prefix: "B", size: V("backgroundBytes"), deadline: null}
  };

  /* [F03] Fixed routes: which ports a frame crosses, in order (3 hops each). */
  const routes = {
    control:    ["controlIn", "trunk", "out"],
    feedback:   ["sensorIn",  "trunk", "out"],
    background: ["sensorIn",  "trunk", "out"]
  };

  const policies = {tas: "Time-aware gates", priority: "Strict priority", fifo: "FIFO"};

  /* Gap between background frames, in µs. Smaller gap = busier port. */
  const loads = {light: V("loadLight"), normal: V("loadNormal"), heavy: V("loadHeavy")};

  /* offset = SW2 clock error [µs]; extension = extra µs given to control gate. */
  const defaults = {offset: V("defaultOffset"), extension: 0, policy: "tas", load: "normal"};

  /* ------------------------------------------------------------------------
     [F02] FRAME GENERATION
     Control   : released at 0, 1000, 2000 µs                 (every cycle)
     Feedback  : released 60 µs later (N11) each cycle
     Background: one every loads[load] µs for the whole run
     tx  = bytes × 8 bits / rate(bits per µs)   → serialization time
     due = release + relative deadline
     ---------------------------------------------------------------------- */
  function framesFor(load) {
    const frames = [];
    function add(kind, n, release) {
      const f = types[kind];
      frames.push({
        id: f.prefix + n, kind, n, release, bytes: f.size,
        tx: f.size * 8 / rate,                              // e.g. 1000*8/100 = 80 µs
        due: f.deadline === null ? null : release + f.deadline,
        hops: [], miss: []
      });
    }
    for (let i = 0; i < cycles; i++) {
      add("control",  i + 1, i * period);
      add("feedback", i + 1, i * period + V("feedbackRelease"));
    }
    for (let t = 0, n = 1; t < cycles * period; t += loads[load], n++) add("background", n, t);
    return frames;
  }

  /* ------------------------------------------------------------------------
     [F04] GATE SCHEDULE.  limits() returns three boundaries [a, b, d]:
          [0 … a)  best effort
          [a … b)  control          (exclusive)
          [b … d)  feedback         (exclusive)
          [d … period + a)  best effort again
     Trunk (SW1) boundaries: 100 / 190 / 250  (N15–N17)
     SW2 out boundaries   : 200 / 300+ext / 380+ext  (N18–N20)
     "extension" widens the control window and pushes feedback later by the
     same amount, that is the whole repair (see repair()).
     ---------------------------------------------------------------------- */
  function limits(port, extension) {
    return port === "trunk"
      ? [V("trunkControlStart"), V("trunkControlEnd"), V("trunkFeedbackEnd")]
      : [V("outControlStart"), V("outControlEnd") + extension, V("outFeedbackEnd") + extension];
  }

  /* Which gate is open at reference time t?  Returns {kind, end} where end is
     the reference time the gate closes.  Only SW1 trunk and SW2 out have gates;
     other ports (and the non-TAS policies) are "any".
     SW2's schedule runs on its own clock = reference + offset, so its gates
     appear `offset` µs EARLIER in reference time when offset > 0 (a fast clock). */
  function gate(port, t, c) {
    if (c.policy !== "tas" || !["trunk", "out"].includes(port)) return {kind: "any", end: Infinity};
    const offset = port === "out" ? c.offset : 0;
    const base = Math.floor((t + offset) / period) * period - offset;   // start of this cycle in ref time
    const phase = t - base;                                              // position inside the cycle
    const [a, b, d] = limits(port, c.extension);
    if (phase < a) return {kind: "background", end: base + a};
    if (phase < b) return {kind: "control",    end: base + b};
    if (phase < d) return {kind: "feedback",   end: base + d};
    return {kind: "background", end: base + period + a};
  }

  /* ------------------------------------------------------------------------
     [F05] PORT SERVER — event-driven transmission at one output port.
     A frame may start only if (1) it is first of an eligible type, and
     (2) the WHOLE frame fits before the gate closes (end <= g.end).
     If it does not fit it is recorded in f.miss and waits for the next window
     (this is the "deadline cliff": 79 µs left < 80 µs needed).
     ---------------------------------------------------------------------- */
  function serve(port, arrivals, c) {
    arrivals.sort((a, b) => a.ready - b.ready || order.indexOf(a.f.kind) - order.indexOf(b.f.kind) || a.f.n - b.f.n);
    const queue = [], wire = [];
    let time = 0, index = 0;
    while (index < arrivals.length || queue.length) {
      if (!queue.length) time = Math.max(time, arrivals[index].ready);        // jump to next arrival
      while (index < arrivals.length && arrivals[index].ready <= time) queue.push(arrivals[index++]);
      const g = gate(port, time, c);
      let i = -1;
      if (g.kind !== "any") i = queue.findIndex(v => v.f.kind === g.kind);    // gate decides who may go
      else if (c.policy === "fifo" && ["trunk", "out"].includes(port)) i = 0; // FIFO: first come first served
      else { for (const kind of order) { i = queue.findIndex(v => v.f.kind === kind); if (i >= 0) break; } }
      if (i >= 0) {
        const {f, ready} = queue[i], end = time + f.tx;
        if (end <= g.end) {                                                   // fits → transmit
          const h = {id: f.id, kind: f.kind, port, ready, start: time, end, arrive: end + prop};
          wire.push(h); f.hops.push(h); queue.splice(i, 1); time = end; continue;
        }
        // does NOT fit: remember how much time was left when we tried
        if (!f.miss.some(m => m.port === port && m.end === g.end)) f.miss.push({port, t: time, end: g.end, left: g.end - time});
      }
      // advance to whichever comes first: gate change or next arrival
      time = Math.min(g.end, index < arrivals.length ? arrivals[index].ready : Infinity);
      if (!Number.isFinite(time)) throw Error("No future transmission opportunity");
    }
    return wire;
  }

  /* ------------------------------------------------------------------------
     [F06] SIMULATE.  Ports are processed in route order; a frame becomes
     ready at the next port at   arrive(previous hop) + processing (5 µs).
     Outputs: frames, per-port wire log, deadline list, end time, background share.
     share = (period − control window − feedback window) / period
           = (1000 − (100+ext) − 80) / 1000 = (820 − ext) / 10  [percent]
     ---------------------------------------------------------------------- */
  function simulate(input = {}) {
    const config = {...defaults, ...input}, frames = framesFor(config.load), links = {};
    for (const port of ports) {
      const arrivals = [];
      for (const f of frames) {
        const i = routes[f.kind].indexOf(port);
        if (i >= 0) arrivals.push({f, ready: i ? f.hops[i - 1].arrive + processing : f.release});
      }
      links[port] = serve(port, arrivals, config);
    }
    for (const f of frames) { f.arrival = f.hops[2].arrive; f.latency = f.arrival - f.release; }
    const critical = frames.filter(f => f.due !== null), late = critical.filter(f => f.arrival > f.due);
    const [a, b, d] = limits("out", config.extension);
    return {
      config, frames, links, critical, late, control: frames[0],
      end: Math.max(...frames.map(f => f.arrival)),
      share: config.policy === "tas" ? 100 * (period - (b - a) - (d - b)) / period : null,
      window: {control: b - a, feedback: d - b}
    };
  }

  /* ------------------------------------------------------------------------
     [F07] VERIFY — independent audit of a finished run. It re-checks that
     frames never overlap on a wire, always sit inside their gate, follow
     their route with correct tx/prop times, and lists missed deadlines.
     ---------------------------------------------------------------------- */
  function verify(r) {
    const errors = [], missed = [], c = r.config;
    for (const port of ports) {
      let previousEnd = -Infinity;
      for (const h of r.links[port]) {
        if (h.start < previousEnd) errors.push("Overlapping frames at " + port);
        previousEnd = h.end;
        if (c.policy !== "tas" || !["trunk", "out"].includes(port)) continue;
        const [a, b, d] = limits(port, c.extension);
        const slot = h.kind === "control" ? [a, b] : h.kind === "feedback" ? [b, d] : [d, period + a];
        const shift = port === "out" ? c.offset : 0, local = h.start + shift;
        const base = Math.floor((local - slot[0]) / period) * period;
        if (local < base + slot[0] || h.end + shift > base + slot[1]) errors.push("Gate eligibility for " + h.id);
      }
    }
    for (const f of r.frames) {
      let ready = f.release;
      if (f.hops.length !== 3) { errors.push("Missing hop for " + f.id); continue; }
      f.hops.forEach((h, i) => {
        if (h.port !== routes[f.kind][i] || h.ready !== ready || h.start < h.ready ||
            h.end - h.start !== 8 * f.bytes / rate || h.arrive !== h.end + prop)
          errors.push("Forwarding or serialization for " + f.id);
        ready = h.arrive + processing;
      });
      if (f.due !== null && f.hops[2].end + prop > f.due) missed.push(f.id);
    }
    return {errors, missed, pass: !errors.length && !missed.length};
  }

  /* ------------------------------------------------------------------------
     [F08] REPAIR SEARCH — try control-window extension 0,1,2 … 80 µs and
     return the first that passes verify(). First hit = minimum for this fix.
     ---------------------------------------------------------------------- */
  function repair(config) {
    for (let extension = 0; extension <= V("repairMax"); extension++) {
      const result = simulate({...config, policy: "tas", extension});
      if (verify(result).pass) return extension;
    }
    return null;
  }

  /* [F09] DECISION POINT — the moment a frame meets SW2's gate:
       failed:true  → how much window was left when it tried (e.g. 79 µs)
       failed:false → when it started and how much window was left then.  */
  function decision(r, f = r.control) {
    const m = f.miss.find(v => v.port === "out");
    if (m) return {...m, failed: true};
    const t = f.hops[2].start, g = gate("out", t, r.config);
    return {t, end: g.end, left: g.end - t, failed: false};
  }

  /* [F10] EVENT TIMES — every moment something changes; the ▏◀ ▶▕ buttons
     step through this sorted list. */
  function eventTimes(r) {
    const all = new Set([0, r.end]);
    for (const f of r.frames) {
      all.add(f.release); all.add(f.arrival);
      if (f.due !== null) all.add(f.due);
      for (const h of f.hops) [h.ready, h.start, h.end, h.arrive].forEach(t => all.add(t));
      for (const m of f.miss) all.add(m.t);
    }
    if (r.config.policy === "tas") for (const p of ["trunk", "out"]) { let t = 0; while (t <= r.end) { all.add(t); t = gate(p, t, r.config).end; } }
    return [...all].filter(t => t <= r.end).sort((a, b) => a - b);
  }

  return {period, cycles, rate, prop, processing, types, ports, routes, policies, loads, defaults,
          limits, gate, simulate, verify, repair, decision, eventTimes};
})();
if (typeof module !== "undefined" && module.exports) module.exports = Lab;
