"use strict";
/* ============================================================================
   [F11] TOPOLOGY CANVAS — draws the network at replay time t.
   Pure drawing: reads the finished run (r.links, frame.miss), never changes it.
   ========================================================================== */
const Scope = (() => {
  const bright = {control: "#81e7c2", feedback: "#f1c77c", background: "#a0bed8"};  // class colours
  const mono = "ui-monospace, Consolas, monospace", sans = "system-ui, Arial, sans-serif";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* Size the canvas for the screen's pixel ratio (capped, N30) and clear it. */
  function surface(el) {
    const w = el.clientWidth, h = el.clientHeight, d = Math.min(NUMBERS.dprCap.value, window.devicePixelRatio || 1);
    if (!w || !h) return null;
    if (el.width !== Math.round(w * d) || el.height !== Math.round(h * d)) { el.width = Math.round(w * d); el.height = Math.round(h * d); }
    const c = el.getContext("2d"); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    return {c, w, h};
  }
  function polyline(c, pts, color, width) {
    c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.strokeStyle = color; c.lineWidth = width; c.lineCap = "round"; c.lineJoin = "round"; c.stroke();
  }
  function text(c, value, x, y, size = 12, col = "#e0ebdc", font = sans, weight = 500) {
    c.textAlign = "center"; c.textBaseline = "middle"; c.font = weight + " " + size + "px " + font; c.fillStyle = col; c.fillText(value, x, y);
  }
  /* Draw only the part of a polyline between fractions low..high of its length.
     Used for a frame "in flight": head = first bit, tail = last bit. */
  function partial(c, pts, low, high, color, width) {
    if (high <= low) return;
    const lens = pts.slice(1).map((a, i) => Math.hypot(a[0] - pts[i][0], a[1] - pts[i][1]));
    const full = lens.reduce((a, b) => a + b, 0); let pos = 0;
    for (let i = 0; i < lens.length; i++) {
      const len = lens[i], a = clamp((low * full - pos) / len, 0, 1), b = clamp((high * full - pos) / len, 0, 1);
      const at = t => [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
      if (b > a) polyline(c, [at(a), at(b)], color, width);
      pos += len;
    }
  }

  /* One device: a rounded box. Switches are wider. `active` = colour of frame being sent,
     `selected` = outline, `short` = SW2 gate too short (orange), `queue` = waiting frames. */
  function device(c, x, y, s, id, active, selected, short, queue) {
    const sw = id === "sw1" || id === "sw2", w = (sw ? 76 : 56) * s, h = (sw ? 42 : 40) * s;
    c.save();
    c.fillStyle = short ? "#6a4a38" : "#3f5a4b"; c.strokeStyle = selected ? (short ? "#d79667" : "#80b99a") : "#6b8a78";
    c.lineWidth = selected ? 2.4 : 1.2;
    c.beginPath(); c.roundRect(x - w / 2, y - h / 2, w, h, 6 * s); c.fill(); c.stroke();
    // little icon: switches get port slots, endpoints get a screen
    c.fillStyle = "#1c3028";
    if (sw) for (let i = 0; i < 6; i++) c.fillRect(x - w / 2 + 8 * s + i * 11 * s, y + 2 * s, 7 * s, 9 * s);
    else c.fillRect(x - 14 * s, y - 11 * s, 28 * s, 16 * s);
    c.fillStyle = active || "#9fb7a4"; c.fillRect(x - w / 2 + 8 * s, y - h / 2 + 7 * s, 14 * s, 3 * s);  // activity LED
    c.restore();
    // queue squares above a switch (max 5), one per waiting frame
    if (sw && queue.length) queue.slice(0, 5).forEach((f, i) => { c.fillStyle = bright[f.kind]; c.fillRect(x - w / 2 + i * 7 * s, y - h / 2 - 8 * s, 5 * s, 5 * s); });
  }

  function topology(el, r, t, f, selected) {
    const ss = surface(el); if (!ss) return {};
    const {c, w, h} = ss, small = w < NUMBERS.smallCanvas.value;
    const g = c.createRadialGradient(w * .54, h * .46, 0, w * .5, h * .55, w * .66);
    g.addColorStop(0, "#2b4034"); g.addColorStop(.6, "#1c3027"); g.addColorStop(1, "#11221b"); c.fillStyle = g; c.fillRect(0, 0, w, h);

    /* node positions as fractions of canvas (wide layout / stacked layout) */
    const pos = small
      ? {controller: [.13 * w, .24 * h], sensor: [.13 * w, .68 * h], sw1: [.435 * w, .44 * h], sw2: [.768 * w, .44 * h], drive: [.768 * w, .82 * h]}
      : {controller: [.105 * w, .31 * h], sensor: [.105 * w, .75 * h], sw1: [.369 * w, .54 * h], sw2: [.636 * w, .54 * h], drive: [.902 * w, .54 * h]};
    const names = {controller: ["Controller", "Control source"], sensor: ["Sensor", "Feedback + data"], sw1: ["SW1", "Ingress switch"], sw2: ["SW2", "Gate switch"], drive: ["Drive", "Destination"]};
    const links = {controlIn: ["controller", "sw1"], sensorIn: ["sensor", "sw1"], trunk: ["sw1", "sw2"], out: ["sw2", "drive"]};
    const scale = small ? clamp(w / 455, .68, .96) : clamp(w / 735, .77, 1.33);

    for (const [port, [na, nb]] of Object.entries(links)) {
      const a = pos[na], b = pos[nb]; let pts = [a, b];
      if (port === "controlIn" || port === "sensorIn") {                   // elbow into SW1
        const q = a[0] + (b[0] - a[0]) * .33, end = [b[0] - 8 * scale, b[1] + (port === "controlIn" ? -8 : 8) * scale];
        pts = [a, [q, a[1]], [q + Math.abs(a[1] - end[1]) * .86, end[1]], end];
      }
      if (small && port === "out") pts = [a, [a[0] + w * .125, a[1] + h * .07], [a[0] + w * .125, b[1] - h * .06], b];
      polyline(c, pts.map(([x, y]) => [x, y + 2]), "#0c1912", 5);        // shadow
      polyline(c, pts, "#4f6d57", 3.2);                                    // cable
      /* a frame on this wire: head moves 0→1 over the first `prop` µs after start, tail
         follows after end → the coloured bar is the frame "in the cable". */
      const q = r.links[port].find(hh => t >= hh.start && t < hh.arrive);
      if (q) {
        const head = clamp((t - q.start) / Lab.prop, 0, 1), tail = clamp((t - q.end) / Lab.prop, 0, 1);
        c.save(); c.shadowBlur = 9; c.shadowColor = bright[q.kind]; partial(c, pts, tail, head, bright[q.kind], 3); c.restore();
      }
      if (!small && ["trunk", "out"].includes(port)) text(c, port === "trunk" ? "TRUNK" : "OUTPUT", (a[0] + b[0]) / 2, a[1] + 13 * scale, 10, "#b1bfaa", mono);
      /* gate symbol on SW2's output: a gap opens when the open gate is the followed frame's class */
      if (port === "out" && r.config.policy === "tas") {
        const x = (a[0] + pts[1][0]) / 2, y = (a[1] + pts[1][1]) / 2, gt = Lab.gate(port, t, r.config);
        const gap = gt.kind === f.kind ? 5 : 0;
        polyline(c, [[x - 2, y - 9], [x - 2, y - gap]], bright[gt.kind], 2.4);
        polyline(c, [[x + 2, y + gap], [x + 2, y + 9]], bright[gt.kind], 2.4);
      }
    }
    const outgoing = {controller: "controlIn", sensor: "sensorIn", sw1: "trunk", sw2: "out", drive: "out"};
    for (const [id, [x, y]] of Object.entries(pos)) {
      const wire = r.links[outgoing[id]];
      const active = wire.find(hh => id === "drive" ? t >= hh.start + Lab.prop && t < hh.arrive : t >= hh.start && t < hh.end);
      const queue = wire.filter(hh => hh.ready <= t && t < hh.start);
      const short = id === "sw2" && f.miss.some(m => m.port === "out" && t >= m.t && t < m.end);
      device(c, x, y, scale, id, active && bright[active.kind], id === selected, short, queue);
      const sw = id === "sw1" || id === "sw2", yy = y + (sw ? 32 : 30) * scale;
      text(c, names[id][0], x, yy, small ? 12 : 14, "#edf4e6", sans, 680);
      if (!small || sw) text(c, names[id][1], x, yy + 14, small ? 10 : 11, "#b4c5b2");
      /* "N µs SHORT" badge: frame time needed − window left (80 − 79 = 1 µs at +31) */
      if (short && !small) {
        const d = Lab.decision(r, f), msg = (f.tx - d.left) + " µs SHORT", by = y - 47 * scale;
        c.font = "600 10px " + mono; const mw = c.measureText(msg).width + 13;
        c.fillStyle = "#523d2e"; c.fillRect(x - mw / 2, by - 9, mw, 17); c.strokeStyle = "#ae845c"; c.strokeRect(x - mw / 2 + .5, by - 8.5, mw - 1, 16);
        text(c, msg, x, by, 10, "#fbd0a2", mono, 650);
      }
    }
    return {pos, scale};
  }
  return {topology};
})();
