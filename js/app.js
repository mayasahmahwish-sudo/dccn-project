"use strict";
/* ============================================================================
   TIMEGATE UI — wires the engine to the page. Tags [F##] = Code map entries.
   ========================================================================== */
(() => {
  const $ = id => document.getElementById(id);
  const fmt = n => Math.round(n).toLocaleString("en-US"), us = n => fmt(n) + " µs";
  const sign = n => n > 0 ? "+" + n : String(n).replace("-", "−");
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const V = k => NUMBERS[k].value;

  /* [F14] PRESETS — each is just a config override on top of Lab.defaults. */
  const cases = {
    cliff: {title: "The deadline cliff",      desc: "Try +30 µs, then +31 µs to see when the control frame reaches the drive.", config: {offset: V("defaultOffset")}},
    sync:  {title: "Synchronized clocks",     desc: "Follow a frame through two switches whose clocks agree.",                 config: {offset: 0}},
    busy:  {title: "A busy output port",      desc: "Watch background frames queue as control and feedback take their turns.", config: {offset: 0, load: "heavy"}},
    slow:  {title: "The feedback deadline",   desc: "A slow switch clock (−40 µs) can delay feedback even when control arrives on time.", config: {offset: V("offsetMin")}}
  };
  const nodeNames = {controller: "Controller", sensor: "Sensor", sw1: "SW1", sw2: "SW2", drive: "Drive"};
  const portNames = {controlIn: "Controller", sensorIn: "Sensor", trunk: "SW1", out: "SW2"};
  const nodesToPort = {controller: "controlIn", sensor: "sensorIn", sw1: "trunk", sw2: "out"};
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let config = {...Lab.defaults}, run, check, focusId = "C1", focus, selected = "sw2", nodeMode = false, when = 0;
  let playing = false, holdAt = null, last = 0, request = 0, times = [], failedSearch = false, loaded = false, inspected = "offset";

  /* [F19] FOLLOW FRAME dropdown: all critical frames + first N (=3) background frames. */
  function focusList() {
    const sel = $("focus"); sel.replaceChildren();
    for (const f of run.frames.filter(f => f.kind !== "background" || f.n <= V("followCount")).sort((a, b) => a.release - b.release || a.id.localeCompare(b.id)))
      sel.add(new Option(f.id + " · " + Lab.types[f.kind].name, f.id));
    sel.value = focusId;
  }

  /* [F13][F15][F18] SIDE PANEL + KPIs — everything that depends on the run, not on time. */
  function info() {
    const d = Lab.decision(run);
    $("offset").min = V("offsetMin"); $("offset").max = V("offsetMax");
    $("offset").value = config.offset;
    $("offset").style.setProperty("--pos", (config.offset - V("offsetMin")) / (V("offsetMax") - V("offsetMin")) * 100 + "%");
    $("offsetValue").textContent = sign(config.offset);
    $("minus").disabled = config.offset <= V("offsetMin"); $("plus").disabled = config.offset >= V("offsetMax");
    document.querySelectorAll("[data-offset]").forEach(b => { const on = Number(b.dataset.offset) === config.offset; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
    $("runEnd").textContent = us(run.end); $("scrub").max = run.end;

    // [F15] fit bar: green = window left, orange = shortfall, relative to the frame's length
    const fit = Math.min(d.left, run.control.tx), pct = 100 * fit / run.control.tx;
    $("fitBar").innerHTML = '<i style="width:' + pct + '%"></i>' + (pct < 100 ? '<b style="left:' + pct + '%;width:' + (100 - pct) + '%"></b>' : "");
    $("fitBadge").textContent = d.failed ? "Missed gate" : "Fits"; $("fitBadge").className = "badge" + (d.failed ? "" : " good");
    $("fitText").textContent = us(d.left) + " available. The first control frame needs " + us(run.control.tx) + ".";

    // [F08] repair button states
    const btn = $("repair"), note = $("repairNote");
    btn.classList.toggle("applied", config.extension > 0); btn.disabled = !config.extension && check.pass;
    if (config.extension) {
      const before = Lab.simulate({...config, extension: 0});
      btn.textContent = "Undo gate repair";
      note.textContent = us(config.extension) + " added. C1 arrival " + fmt(before.control.arrival) + " → " + us(run.control.arrival) + ". " + (6 - check.missed.length) + "/6 deadlines verified.";
    } else if (check.pass) { btn.textContent = "Schedule meets deadlines"; note.textContent = "All six control and feedback frames arrived on time."; }
    else if (failedSearch) { btn.textContent = "Recheck allowed repairs"; note.textContent = "No control-window extension from 0 to " + V("repairMax") + " µs meets both streams' deadlines."; }
    else { btn.textContent = "Repair schedule"; note.textContent = "Give the control frame more time to pass through SW2."; }

    // [F18] KPIs
    $("arrivalK").innerHTML = fmt(run.control.arrival) + " <em>µs</em>";
    const margin = run.control.due - run.control.arrival;
    $("arrivalNote").textContent = us(Math.abs(margin)) + (margin < 0 ? " past the " : " before the ") + V("controlDeadline") + " µs deadline";
    $("arrivalNote").className = margin < 0 ? "bad" : "good";
    $("metK").innerHTML = (6 - check.missed.length) + " <em>/ 6</em>";
    $("shareK").innerHTML = run.share === null ? "n/a" : run.share.toFixed(1) + "<em>%</em>";

    // [F26] explanation section follows the run
    $("timeline").innerHTML = Explain.timelineHtml(run, run.control);
    showInspector();
    if (check.errors.length) throw Error(check.errors.join(", "));
  }

  /* [F23] NUMBER INSPECTOR — click any element with data-n (dotted underline). */
  function showInspector() { $("inspector").innerHTML = Explain.inspect(inspected, run, config, check); }
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-n]"); if (!t || !run) return;
    inspected = t.dataset.n;
    if ($("notes").open || $("reg").open) { $("notes").close(); $("reg").close(); }
    showInspector(); $("inspector").scrollIntoView({block: "nearest", behavior: reduce ? "auto" : "smooth"});
  });

  /* [F17] SCENE NARRATION — plain-English sentence for time t. */
  function scene() {
    const t = Math.floor(when), f = focus; let who = f.id, msg = "", warn = false;
    if (nodeMode) {                                                            // [F20] device view
      who = nodeNames[selected];
      if (selected === "drive") msg = run.frames.filter(v => v.arrival <= t).length + " frames received by " + us(t) + ".";
      else {
        const p = nodesToPort[selected], wire = run.links[p], queued = wire.filter(h => h.ready <= t && h.start > t).length;
        const tx = wire.find(h => h.start <= t && h.end > t), g = Lab.gate(p, t, config), local = t + (selected === "sw2" ? config.offset : 0);
        msg = "Local " + us(local) + " · " + queued + " queued · " + (tx ? "sending " + tx.id : "port idle") + (g.kind !== "any" ? " · " + Lab.types[g.kind].name + " gate open" : "") + ".";
      }
    } else if (t < f.release) msg = "Scheduled for release at " + us(f.release) + ".";
    else if (t >= f.arrival) {
      who = "Drive";
      msg = f.id + " delivered at " + us(f.arrival) + (f.due === null ? "." : f.arrival > f.due ? ". Deadline missed by " + us(f.arrival - f.due) + "." : ". Deadline met with " + us(f.due - f.arrival) + " to spare.");
      warn = f.due !== null && f.arrival > f.due;
    } else {
      for (const [i, h] of f.hops.entries()) {
        if (t < h.ready) { who = i ? portNames[h.port] : f.id; msg = i ? f.id + " is being processed (" + Lab.processing + " µs) before it joins the output queue." : f.id + " awaits release."; break; }
        if (t < h.start) {
          who = portNames[h.port]; const past = f.miss.filter(m => m.port === h.port && m.t <= t).at(-1);
          if (past) { msg = f.id + " needs " + us(f.tx) + ". At " + us(past.t) + " only " + us(past.left) + " remained. It transmits at " + us(h.start) + "."; warn = true; }
          else msg = f.id + " is queued. Its output transmission starts at " + us(h.start) + ".";
          break;
        }
        if (t < h.end) { who = portNames[h.port]; msg = "Sending " + f.id + " · " + us(h.end - t) + " of serialization remaining on this link."; break; }
        if (t < h.arrive) { who = portNames[h.port]; msg = f.id + " has left the port. The last bit reaches the next device at " + us(h.arrive) + "."; break; }
      }
    }
    $("scene").classList.toggle("warn", warn); $("sceneNode").textContent = who; $("sceneMsg").textContent = msg;
  }

  /* [F16] SW2 OUTPUT PROBE — three lanes (class) with queue head and gate lamp. */
  const lanes = {};
  for (const [kind, type] of Object.entries(Lab.types)) {
    const lane = document.createElement("div"), name = document.createElement("small"), row = document.createElement("div"), queue = document.createElement("b"), gate = document.createElement("i");
    lane.className = "lane " + kind; name.textContent = type.name; row.append(queue, gate); lane.append(name, row); $("portLanes").append(lane); lanes[kind] = {lane, queue, gate};
  }
  function probe(t) {
    const egress = run.links.out, g = Lab.gate("out", t, config);
    $("localTime").textContent = "Local " + us(t + config.offset);
    for (const [kind, parts] of Object.entries(lanes)) {
      const waiting = egress.filter(h => h.kind === kind && h.ready <= t && t < h.start), open = g.kind === "any" || g.kind === kind;
      parts.lane.classList.toggle("open", open); parts.gate.textContent = open ? "OPEN" : "SHUT";
      parts.queue.textContent = waiting.length ? waiting[0].id + (waiting.length > 1 ? " +" + (waiting.length - 1) : "") : "—";
    }
    const tx = egress.find(h => h.start <= t && t < h.end);
    $("wireFrame").textContent = tx ? tx.id : "Idle"; $("wireFill").style.width = (tx ? 100 * (t - tx.start) / (tx.end - tx.start) : 0) + "%";
  }

  /* One frame of drawing at the current model time `when`. */
  function render() {
    const t = Math.floor(when); probe(t);
    $("time").textContent = us(t); $("scrub").value = t; scene();
    const geo = Scope.topology($("network"), run, t, focus, selected);
    if (geo.pos) for (const [id, [x, y]] of Object.entries(geo.pos)) { const b = $("pick-" + id); b.style.left = x + "px"; b.style.top = y + "px"; b.style.setProperty("--nodeScale", geo.scale); }
    $("prev").disabled = t <= 0; $("next").disabled = t >= run.end;
  }

  /* [F12] PLAYBACK — model time advances speed × 0.105 µs per real ms (N25). */
  function pause() { playing = false; holdAt = null; if (request) cancelAnimationFrame(request); request = 0; $("play").textContent = "▶  Play"; }
  function seek(t) { pause(); when = clamp(Math.round(t), 0, run.end); render(); }
  function tick(stamp) {
    if (!playing) return;
    const dt = Math.min(V("dtClamp"), Math.max(0, stamp - last)); last = stamp;               // ms since last frame, capped (N26)
    const target = holdAt === null ? run.end : Math.min(holdAt, run.end);
    when = Math.min(target, when + dt * V("speedBase") * Number($("speed").value));
    if (when >= target) pause();
    render(); if (playing) request = requestAnimationFrame(tick);
  }
  function start(stop = null) {
    pause(); if (when >= run.end) when = 0; playing = true; holdAt = stop; last = performance.now();
    $("play").textContent = "Ⅱ  Pause"; request = requestAnimationFrame(tick);
  }

  /* Re-run the whole simulation after any config change. */
  function applyRun(position = "decision") {
    pause(); run = Lab.simulate(config); check = Lab.verify(run); failedSearch = false;
    focus = run.frames.find(f => f.id === focusId) || run.control; focusId = focus.id;
    times = Lab.eventTimes(run); nodeMode = false; selected = "sw2";
    when = position === "decision" ? Lab.decision(run, focus).t : position === "keep" ? clamp(when, 0, run.end) : Number(position);
    info(); focusList(); render(); loaded = true;
  }
  function preset(key, initial = false) {
    const s = cases[key]; config = {...Lab.defaults, ...s.config}; $("preset").value = key;
    $("title").textContent = s.title; const dot = document.createElement("span"); dot.textContent = "."; $("title").append(dot); $("desc").textContent = s.desc;
    focusId = key === "slow" ? "F1" : "C1"; $("speed").value = "1";
    inspected = "offset";
    applyRun(initial && !reduce ? 0 : "decision");
    if (initial && !reduce) start(Lab.decision(run, focus).t);
  }
  function setOffset(n) { config.offset = clamp(Math.round(n), V("offsetMin"), V("offsetMax")); inspected = "offset"; applyRun("decision"); }
  /* [F10] previous/next event */
  function step(dir) { const t = dir > 0 ? times.find(v => v > when + .0001) : times.findLast(v => v < when - .0001); if (t !== undefined) seek(t); }

  /* [F20] clickable device overlays */
  for (const [id, name] of Object.entries(nodeNames)) {
    const b = document.createElement("button"); b.type = "button"; b.className = "node-hit"; b.id = "pick-" + id; b.title = "Inspect " + name; b.setAttribute("aria-label", "Inspect " + name);
    b.onclick = () => { selected = id; nodeMode = true; pause(); render(); }; $("network").parentElement.append(b);
  }

  $("preset").onchange = e => preset(e.target.value); $("reset").onclick = () => preset("cliff");
  $("offset").oninput = e => setOffset(Number(e.target.value)); $("minus").onclick = () => setOffset(config.offset - 1); $("plus").onclick = () => setOffset(config.offset + 1);
  document.querySelectorAll("[data-offset]").forEach(b => b.onclick = () => setOffset(Number(b.dataset.offset)));
  $("play").onclick = () => { nodeMode = false; if (playing) pause(); else start(); };
  $("restart").onclick = () => { nodeMode = false; seek(0); start(Lab.decision(run, focus).t || null); };
  $("prev").onclick = () => step(-1); $("next").onclick = () => step(1);
  $("scrub").oninput = e => { nodeMode = false; seek(e.target.valueAsNumber); };
  $("jump").onclick = () => { nodeMode = false; selected = "sw2"; seek(Lab.decision(run, focus).t); };
  $("repair").onclick = () => {
    if (config.extension) { config.extension = 0; applyRun(); return; }
    const ext = Lab.repair(config);
    if (ext === null) { failedSearch = true; info(); return; }
    config.extension = ext; inspected = "share"; applyRun();
    if (!reduce) { when = Math.max(0, run.control.hops[2].ready - 18); render(); start(run.control.arrival); }
  };
  $("focus").onchange = ev => { focusId = ev.target.value; focus = run.frames.find(f => f.id === focusId); nodeMode = false; seek(Lab.decision(run, focus).t); };

  /* Dialogs: model notes / numbers / code map */
  $("notes").querySelector(".dialog-body").innerHTML = Explain.notesHtml();
  $("reg").querySelector(".dialog-body").innerHTML = Explain.registryHtml();
  $("map").querySelector(".dialog-body").innerHTML = Explain.codeMapHtml();
  for (const [btn, dlg] of [["notesBtn", "notes"], ["regBtn", "reg"], ["mapBtn", "map"]]) $(btn).onclick = () => { pause(); $(dlg).showModal(); };
  document.querySelectorAll("dialog .close").forEach(b => b.onclick = () => b.closest("dialog").close());
  document.querySelectorAll("dialog").forEach(d => d.addEventListener("click", e => { if (e.target === d) d.close(); }));

  /* [F21] keyboard */
  document.addEventListener("keydown", e => {
    if (document.querySelector("dialog[open]") || ["INPUT", "SELECT", "BUTTON", "A"].includes(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "Space") { e.preventDefault(); $("play").click(); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden && playing) pause(); });
  new ResizeObserver(() => { if (loaded) render(); }).observe(document.querySelector(".workbench"));
  preset("cliff", true);
})();
