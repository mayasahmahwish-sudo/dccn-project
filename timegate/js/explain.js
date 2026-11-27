"use strict";
/* ============================================================================
   EXPLAIN — shows WHY each number on screen has the value it has.
   Everything here is computed live from the current run, never hard-coded,
   so the explanation changes when you move the clock slider.
   ========================================================================== */
const Explain = (() => {
  const fmt = n => Math.round(n).toLocaleString("en-US");
  const sg = n => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n));
  const portName = {controlIn: "Controller→SW1", sensorIn: "Sensor→SW1", trunk: "SW1→SW2", out: "SW2→Drive"};
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));

  /* [F26] C1 TIMELINE — one row per hop; `note` says why start ≠ ready. */
  function timeline(run, f) {
    return f.hops.map((h, i) => {
      const prev = f.hops[i - 1];
      const readyWhy = prev ? `${fmt(prev.arrive)} arrive + ${Lab.processing} processing` : `released at ${fmt(f.release)}`;
      const miss = f.miss.find(m => m.port === h.port);
      let note = "sends immediately";
      if (miss) note = `gate had ${fmt(miss.left)} µs left, needs ${fmt(f.tx)} → waits ${fmt(h.start - h.ready)} µs for next window`;
      else if (h.start > h.ready) note = `waits ${fmt(h.start - h.ready)} µs for its gate to open`;
      return {port: portName[h.port], ready: h.ready, readyWhy, start: h.start, end: h.end, arrive: h.arrive, note, tx: f.tx};
    });
  }
  function timelineHtml(run, f) {
    const rows = timeline(run, f).map(r => `<tr><td>${r.port}</td><td>${fmt(r.ready)}<small>${r.readyWhy}</small></td><td>${fmt(r.start)}<small>${esc(r.note)}</small></td>
      <td>${fmt(r.end)}<small>${fmt(r.start)} + ${fmt(r.tx)}</small></td><td>${fmt(r.arrive)}<small>${fmt(r.end)} + ${Lab.prop}</small></td></tr>`).join("");
    return `<table><thead><tr><th>Link</th><th>Ready</th><th>Starts</th><th>Last bit sent</th><th>Arrives</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  /* ----- Live derivations. Each returns {title, formula, result, why, where}. ----- */
  function derived(key, run, config, check) {
    const c = run.control, d = Lab.decision(run), [a, b, dd] = Lab.limits("out", config.extension);
    const readySW2 = c.hops[2].ready, h = c.hops[2];
    switch (key) {
      case "offset": {
        const slack = b - readySW2 - c.tx;
        let firstFail = null;
        for (let o = 0; o <= NUMBERS.offsetMax.value; o++) if (Lab.decision(Lab.simulate({...config, offset: o})).failed) { firstFail = o; break; }
        return {title: "Switch clock offset " + sg(config.offset) + " µs",
          formula: `Gate close ${fmt(b)} − C1 ready ${fmt(readySW2)} − C1 length ${fmt(c.tx)} = ${fmt(slack)} µs of tolerance`,
          result: firstFail === null ? "No offset up to +" + NUMBERS.offsetMax.value + " µs breaks C1." : `+${firstFail - 1} µs still fits; +${firstFail} µs is the first miss (found by trying every offset).`,
          why: "A fast SW2 clock closes its control gate earlier in reference time. C1 is ready at 190 (reference) = 190 + offset on SW2's clock, and must start by 300 − 80 = 220 on that clock. So 190 + offset ≤ 220, which gives offset ≤ 30.",
          where: ["engine.js · gate()", "numbers.js · N19", "explain.js · derived('offset')"]};
      }
      case "avail":
        return {title: "Window available to C1",
          formula: d.failed ? `Gate closes at ${fmt(d.end)} (ref) − C1 tried at ${fmt(d.t)} = ${fmt(d.left)} µs`
                            : `Gate closes at ${fmt(d.end)} (ref) − C1 starts at ${fmt(d.t)} = ${fmt(d.left)} µs`,
          result: `${fmt(d.left)} µs available vs ${fmt(c.tx)} µs needed → ${d.failed ? "short by " + fmt(c.tx - d.left) + " µs, frame waits" : "fits"}`,
          why: `The whole frame must finish before the gate closes. ${fmt(d.end)} = control window end ${fmt(b)} (SW2 local) − offset ${sg(config.offset)}.`,
          where: ["engine.js · serve()  (end <= g.end)", "engine.js · decision()"]};
      case "arrival":
        return {title: "First control arrival",
          formula: `C1 starts on SW2→Drive at ${fmt(h.start)} + length ${fmt(c.tx)} + propagation ${Lab.prop} = ${fmt(c.arrival)} µs`,
          result: `${fmt(c.arrival)} µs ${h.start === h.ready ? "(sent as soon as ready)" : "(waited " + fmt(h.start - h.ready) + " µs for a gate)"}`,
          why: h.start === h.ready ? "With a fitting window nothing waits: 285 µs is just the sum of all transmissions, propagations and processing." :
               `Missing the window sends C1 to the next cycle's control window, which opens at ${fmt(a - config.offset + Lab.period)} reference time.`,
          where: ["engine.js · serve()", "engine.js · simulate()"]};
      case "margin": {
        const m = c.due - c.arrival;
        return {title: "Margin against the deadline",
          formula: `Deadline ${fmt(c.due)} − arrival ${fmt(c.arrival)} = ${sg(m)} µs`,
          result: m < 0 ? `${fmt(-m)} µs late` : `${fmt(m)} µs to spare`,
          why: "Deadline = release (0) + 350 µs (N09). Positive means on time.",
          where: ["engine.js · framesFor()  (due)", "app.js · info()"]};
      }
      case "met":
        return {title: "Critical deadlines met",
          formula: `6 critical frames (3 control + 3 feedback) − ${check.missed.length} missed${check.missed.length ? " (" + check.missed.join(", ") + ")" : ""} = ${6 - check.missed.length}`,
          result: `${6 - check.missed.length} / 6`,
          why: "Six = 3 cycles (N02) × 2 critical streams. A missed C1 also delays C2 and C3 because each queues behind the previous one.",
          where: ["engine.js · verify()  (missed)"]};
      case "share":
        return {title: "Time for background traffic",
          formula: `(${fmt(Lab.period)} − control window ${fmt(run.window.control)} − feedback window ${fmt(run.window.feedback)}) / ${fmt(Lab.period)} = ${run.share.toFixed(1)}%`,
          result: run.share.toFixed(1) + "% of each cycle at SW2",
          why: `Control window = ${fmt(b)} − ${fmt(a)} = ${fmt(run.window.control)}; feedback window = ${fmt(dd)} − ${fmt(b)} = ${fmt(run.window.feedback)}. Repair extends control by ${fmt(config.extension)} µs and costs background exactly that much.`,
          where: ["engine.js · simulate()  (share)"]};
      case "end":
        return {title: "Replay length",
          formula: `Last frame arrives at ${fmt(run.end)} µs`,
          result: `${fmt(run.end)} µs`,
          why: `Three cycles end at ${fmt(Lab.cycles * Lab.period)} µs; the last queued frames drain a little after that.`,
          where: ["engine.js · simulate()  (end)"]};
    }
  }

  /* Render an inspector card for either a registry id (N19) or a derived key. */
  function inspect(ref, run, config, check) {
    if (NUMBERS_BY_ID[ref]) {
      const n = NUMBERS_BY_ID[ref];
      return card(`${n.id} · ${n.name}`, `${fmt(n.value)} ${n.unit}`, `origin: ${n.origin}`, n.why, n.where);
    }
    const x = derived(ref, run, config, check); if (!x) return "";
    return card(x.title, x.result, x.formula, x.why, x.where);
  }
  function card(title, big, formula, why, where) {
    return `<h3>${esc(title)}</h3><p class="big">${esc(big)}</p><p class="formula">${esc(formula)}</p><p>${esc(why)}</p>
      <p class="where">Code: ${where.map(w => `<code>${esc(w)}</code>`).join(" ")}</p>`;
  }

  /* Registry dialog body, grouped by origin. */
  function registryHtml() {
    const groups = {standard: "Standard Ethernet facts", derived: "Derived (not free choices)", chosen: "Chosen for the lesson", display: "Display only"};
    return Object.entries(groups).map(([k, label]) => `<h3>${label}</h3><table class="reg"><tbody>` +
      Object.values(NUMBERS).filter(n => n.origin === k).map(n =>
        `<tr><td><b>${n.id}</b></td><td>${esc(n.name)}<small>${esc(n.why)}</small><small class="where">${n.where.map(esc).join(" · ")}</small></td><td class="v">${n.value}<small>${esc(n.unit)}</small></td></tr>`).join("") + "</tbody></table>").join("");
  }
  function notesHtml() {
    return MODEL_NOTES.map(n => `<h3>${esc(n.h)}</h3><p>${esc(n.p)}</p>
      <p class="where">Code: ${n.code.map(c => `<code>${esc(c)}</code>`).join(" ")}</p>
      ${n.nums.length ? `<p class="where">Numbers: ${n.nums.map(k => `<button class="chip-num" data-n="${NUMBERS[k].id}">${NUMBERS[k].id} ${esc(NUMBERS[k].name)}</button>`).join(" ")}</p>` : ""}`).join("");
  }
  function codeMapHtml() {
    return `<table class="reg"><tbody>${FEATURES.map(f => `<tr><td><b>${f.id}</b></td><td>${esc(f.name)}<small>${esc(f.what)}</small></td><td class="v code">${esc(f.code)}</td></tr>`).join("")}</tbody></table>`;
  }

  return {fmt, sg, timelineHtml, inspect, registryHtml, notesHtml, codeMapHtml};
})();
