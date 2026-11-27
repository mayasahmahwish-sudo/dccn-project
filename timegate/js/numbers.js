"use strict";
/* ============================================================================
   [F01] NUMBER REGISTRY  — every constant in the model lives here, once.
   ----------------------------------------------------------------------------
   Each entry says:
     id      short tag shown in the UI (N01, N02 …)
     value   the number the code actually uses (engine.js reads it from here)
     unit    unit of the value
     origin  "standard" = comes from a real Ethernet/TSN fact
             "derived"  = follows from other numbers (so it is not a free choice)
             "chosen"   = picked by the model author for the lesson (honest: not measured)
             "display"  = only affects how the lab looks / feels, not the physics
     why     why this number is what it is
     where   code locations that use it  (file · function)

   Nothing here is hidden: change a value and the whole lab recomputes.
   ========================================================================== */
const NUMBERS = {
  // ---------------------------------------------------------------- physics
  period:      {id:"N01", name:"Cycle period", value:1000, unit:"µs", origin:"chosen",
    why:"1 ms is a typical industrial motion-control cycle: the controller sends one new command to the drive every millisecond. Everything (gate windows, releases) repeats on this beat.",
    where:["engine.js · framesFor()","engine.js · gate()","engine.js · verify()"]},
  cycles:      {id:"N02", name:"Cycles simulated", value:3, unit:"cycles", origin:"chosen",
    why:"Three cycles are enough to see the pattern repeat and to see a missed frame spill into the next cycle, while keeping the replay short (3 × 1,000 = 3,000 µs).",
    where:["engine.js · framesFor()","engine.js · simulate()"]},
  rate:        {id:"N03", name:"Link speed", value:100, unit:"Mb/s", origin:"standard",
    why:"Fast Ethernet. 100 Mb/s = 100 bits per µs, so a frame of B bytes needs B × 8 / 100 µs on the wire (serialization time). This is where 80, 40 and 96 µs come from.",
    where:["engine.js · framesFor() (tx)","engine.js · verify()"]},
  prop:        {id:"N04", name:"Propagation delay per link", value:5, unit:"µs", origin:"chosen",
    why:"Signals in cable travel ~5 µs per km. 5 µs is a short-plant link, small but visible. It is added after the last bit leaves the sender (arrive = end + 5).",
    where:["engine.js · serve()","scope.js · topology() (packet head/tail)"]},
  processing:  {id:"N05", name:"Switch processing time", value:5, unit:"µs", origin:"chosen",
    why:"Store-and-forward switches must receive the whole frame, then look up the route. 5 µs is the lookup/handling time before the frame can join the next output queue.",
    where:["engine.js · simulate() (ready = arrive + 5)"]},

  // ---------------------------------------------------------------- traffic
  controlBytes:    {id:"N06", name:"Control frame size", value:1000, unit:"bytes", origin:"chosen",
    why:"Large command frame. At 100 Mb/s: 1000 × 8 / 100 = 80 µs on the wire. The 80 µs is exactly why +31 µs of clock error breaks it (see the cliff).",
    where:["engine.js · types.control"]},
  feedbackBytes:   {id:"N07", name:"Feedback frame size", value:500, unit:"bytes", origin:"chosen",
    why:"Smaller sensor reading. 500 × 8 / 100 = 40 µs on the wire.",
    where:["engine.js · types.feedback"]},
  backgroundBytes: {id:"N08", name:"Best-effort frame size", value:1200, unit:"bytes", origin:"chosen",
    why:"Bulk traffic (video, logs). 1200 × 8 / 100 = 96 µs on the wire, longer than a control frame, which is why a frame already sending can block the next one.",
    where:["engine.js · types.background"]},
  controlDeadline: {id:"N09", name:"Control deadline", value:350, unit:"µs after release", origin:"chosen",
    why:"The drive needs the command within 350 µs of the controller sending it. Ideal arrival is 285 µs (see C1 timeline), so there is ~65 µs of spare time.",
    where:["engine.js · types.control","app.js · info() (margin text)"]},
  feedbackDeadline:{id:"N10", name:"Feedback deadline", value:300, unit:"µs after release", origin:"chosen",
    why:"Relative to the feedback frame's own release (60 µs), so it is due at 60 + 300 = 360 µs absolute. Tighter than control relative to its release, which is what makes the slow-clock case fail.",
    where:["engine.js · types.feedback"]},
  feedbackRelease: {id:"N11", name:"Feedback release time", value:60, unit:"µs into cycle", origin:"chosen",
    why:"The sensor sends 60 µs after the controller, so feedback frames arrive at SW1 while the control frame is still being forwarded, which creates contention to schedule around.",
    where:["engine.js · framesFor()"]},
  loadLight:  {id:"N12", name:"Background spacing: light", value:410, unit:"µs", origin:"chosen",
    why:"One 96 µs frame every 410 µs = 96/410 ≈ 23% of the link.",
    where:["engine.js · loads"]},
  loadNormal: {id:"N13", name:"Background spacing: normal", value:210, unit:"µs", origin:"chosen",
    why:"One 96 µs frame every 210 µs = 96/210 ≈ 46% of the link. Default.",
    where:["engine.js · loads"]},
  loadHeavy:  {id:"N14", name:"Background spacing: heavy", value:110, unit:"µs", origin:"chosen",
    why:"One 96 µs frame every 110 µs = 96/110 ≈ 87% of the link, a nearly full port, used by 'A busy output port'.",
    where:["engine.js · loads","app.js · cases.busy"]},

  // ------------------------------------------------------------- schedule
  trunkControlStart:{id:"N15", name:"Trunk control gate opens", value:100, unit:"µs", origin:"derived",
    why:"C1 is ready at SW1 at 80 (send) + 5 (prop) + 5 (processing) = 90 µs. The gate opens 10 µs later, a small guard so the gate is surely open when the frame is ready.",
    where:["engine.js · limits('trunk')"]},
  trunkControlEnd:  {id:"N16", name:"Trunk control gate closes / feedback opens", value:190, unit:"µs", origin:"derived",
    why:"Window of 90 µs = 80 µs control frame + 10 µs spare. Closes at 100 + 90 = 190.",
    where:["engine.js · limits('trunk')"]},
  trunkFeedbackEnd: {id:"N17", name:"Trunk feedback gate closes", value:250, unit:"µs", origin:"derived",
    why:"Feedback window is 60 µs = 40 µs frame + 20 µs spare. After 250 the rest of the cycle is best effort.",
    where:["engine.js · limits('trunk')"]},
  outControlStart:  {id:"N18", name:"SW2 control gate opens", value:200, unit:"µs (SW2 local time)", origin:"derived",
    why:"C1 leaves SW1 at 100 + 80 = 180, +5 prop, +5 processing = ready at SW2 at 190 µs. Opening at 200 puts the gate just after arrival (with a perfect clock).",
    where:["engine.js · limits('out')"]},
  outControlEnd:    {id:"N19", name:"SW2 control gate closes", value:300, unit:"µs (SW2 local time)", origin:"derived",
    why:"Window is 100 µs for an 80 µs frame. The spare time is slack: C1 ready at 190 needs until 270, so the gate may close up to 300 − 270 = 30 µs 'early' in reference time. That is why +30 µs fits and +31 µs does not.",
    where:["engine.js · limits('out')","explain.js · cliff"]},
  outFeedbackEnd:   {id:"N20", name:"SW2 feedback gate closes", value:380, unit:"µs (SW2 local time)", origin:"chosen",
    why:"Feedback window is 80 µs long (300 → 380) for a 40 µs frame: twice the frame time, leaving room for clock error and the repair shift.",
    where:["engine.js · limits('out')"]},

  // ------------------------------------------------------------- lab controls
  defaultOffset: {id:"N21", name:"Starting clock offset", value:31, unit:"µs", origin:"derived",
    why:"+31 is the first offset that breaks the schedule: slack is 300 − 190 − 80 = 30 µs, so +30 fits and +31 does not. The lab opens exactly on the cliff edge on purpose.",
    where:["engine.js · defaults","app.js · cases.cliff"]},
  offsetMin: {id:"N22", name:"Clock slider minimum", value:-40, unit:"µs", origin:"chosen",
    why:"−40 µs (slow clock) is enough to push the feedback window past its 360 µs deadline (window opens at 340, frame ends 380 + 5 = 385).",
    where:["app.js · setOffset()","index.html · #offset"]},
  offsetMax: {id:"N23", name:"Clock slider maximum", value:80, unit:"µs", origin:"chosen",
    why:"80 µs equals one control-frame time, so the slider covers a clock error as long as the frame itself: far past the cliff.",
    where:["app.js · setOffset()","index.html · #offset"]},
  repairMax: {id:"N24", name:"Largest repair extension tried", value:80, unit:"µs", origin:"chosen",
    why:"The repair search tries extensions 0, 1, 2 … 80 µs and stops at the first that passes every check. 80 µs = one control frame, a window can never need more than that.",
    where:["engine.js · repair()"]},

  // ------------------------------------------------------------- display only
  speedBase: {id:"N25", name:"Replay speed at 1×", value:0.105, unit:"µs of model per ms of real time", origin:"display",
    why:"At 1× the replay shows ≈105 µs of network time per real second, so an 80 µs frame takes about 0.8 s to cross the wire and you can watch it. 8× makes the full 3,000 µs run about 3.6 s.",
    where:["app.js · tick()"]},
  dtClamp:   {id:"N26", name:"Maximum frame step", value:80, unit:"ms", origin:"display",
    why:"If the browser stalls (tab switch, slow frame) the animation clock jumps; capping each step at 80 ms stops the replay skipping over important moments.",
    where:["app.js · tick()"]},
  followCount:{id:"N27", name:"Background frames in 'Follow frame'", value:3, unit:"frames", origin:"display",
    why:"There are ~14 background frames; listing the first 3 keeps the dropdown short. Control and feedback frames are all listed.",
    where:["app.js · focusList()"]},
  smallCanvas:{id:"N29", name:"Narrow-canvas breakpoint", value:505, unit:"px", origin:"display",
    why:"Below ~505 px the topology switches to a stacked layout so node labels do not overlap.",
    where:["scope.js · topology()"]},
  dprCap:    {id:"N30", name:"Pixel-ratio cap", value:2, unit:"×", origin:"display",
    why:"Retina screens render the canvas at up to 2× sharpness; above that it costs speed with no visible gain.",
    where:["scope.js · surface()"]}
};

/* Handy lookup: NUMBERS_BY_ID.N19 → entry */
const NUMBERS_BY_ID = Object.fromEntries(Object.entries(NUMBERS).map(([k, v]) => [v.id, {...v, key: k}]));

if (typeof module !== "undefined" && module.exports) module.exports = NUMBERS;
