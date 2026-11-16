// =========================================================================
//  gesture-test.js — synthetic-hand reliability tests for src/Gestures.js.
//  Runs inside the page (import from the console or the rehearsal harness):
//
//     const { runAll } = await import('/tools/gesture-test.js');
//     await runAll(window.__gem.gestures);
//
//  Landmarks are generated for four poses (palm / fist / point / pinch) and
//  fed through the same classifier → smoothing → intent path the camera
//  uses, on a virtual clock. Each case asserts what must and must not fire.
// =========================================================================

const FPS = 30;

// Build 21 normalized landmarks (image space; Gestures mirrors x itself).
// cx, cy: palm centre · s: wrist→middle-mcp distance · rot: wrist roll (rad)
// zTip: index-tip depth relative to the wrist (negative = toward camera)
export function pose(kind, { cx = 0.5, cy = 0.5, s = 0.11, rot = 0, zTip = 0, gap = null } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  const R = (dx, dy) => ({ x: cx + dx * Math.cos(rot) - dy * Math.sin(rot), y: cy + dx * Math.sin(rot) + dy * Math.cos(rot), z: 0 });
  const set = (i, dx, dy) => { const p = R(dx, dy); lm[i].x = p.x; lm[i].y = p.y; };
  set(0, 0, s);                                   // wrist below the centre
  const mcpX = [-0.45, -0.15, 0.15, 0.45];        // index, middle, ring, pinky
  const ext = { palm: [1, 1, 1, 1], fist: [0, 0, 0, 0], point: [1, 0, 0, 0], pinch: [0, 0, 0, 0] }[kind];
  mcpX.forEach((mx, f) => {
    const mcp = 5 + f * 4, pip = mcp + 1, dip = mcp + 2, tip = mcp + 3;
    set(mcp, mx * s, 0);
    if (ext[f]) { set(pip, mx * s, -0.45 * s); set(dip, mx * s, -0.8 * s); set(tip, mx * s, -1.1 * s); }
    else { set(pip, mx * s, -0.35 * s); set(dip, mx * s, -0.1 * s); set(tip, mx * s, 0.15 * s); }   // curled: tip nearer the wrist than pip
  });
  // thumb
  set(1, -0.6 * s, 0.6 * s); set(2, -0.8 * s, 0.3 * s);
  if (kind === "palm" || kind === "point" && false) { set(3, -1.0 * s, 0.0); set(4, -1.15 * s, -0.25 * s); }
  else { set(3, -0.7 * s, 0.1 * s); set(4, -0.55 * s, -0.05 * s); }
  if (kind === "pinch") {
    // thumb tip meets index tip in front of the palm; `gap` is relative to palm width
    const palmW = 0.9 * s, g = (gap ?? 0.15) * palmW;
    set(8, -0.3 * s, -0.6 * s); set(4, -0.3 * s + g, -0.6 * s);
    set(6, -0.4 * s, -0.4 * s); set(7, -0.35 * s, -0.5 * s);
  }
  lm[8].z = zTip; lm[0].z = 0;
  return lm;
}

export class Harness {
  constructor(gestures) {
    this.g = gestures;
    this.realNow = performance.now.bind(performance);
    this.vt = this.realNow();
    performance.now = () => this.vt;
    this.events = { wave: [], poke: [], click: [], fist: 0, zoomFrames: 0, rotateFrames: 0, zoomDeltaMax: 0, labels: new Set(), presentDrops: 0 };
    this.g.h.onPresence = (p) => { if (!p) this.events.presentDrops++; };
  }
  restore() { performance.now = this.realNow; }
  reset() {
    this.events = { wave: [], poke: [], click: [], fist: 0, zoomFrames: 0, rotateFrames: 0, zoomDeltaMax: 0, labels: new Set(), presentDrops: 0 };
    // drop any hand (and a wandering mouse) so each case starts clean
    this.g._pointer.active = false; this.g._pointer.key = null; this.g._pointer.down = false;
    this.advance(0.5, () => []);
    this.g._resetIntents();
    this.g.wave.armed = true; this.g.wave.cooldownUntil = 0;
  }
  // Advance `seconds`, calling hands(t01, tSec) → array of landmark sets each frame.
  advance(seconds, hands) {
    const frames = Math.round(seconds * FPS);
    for (let i = 0; i < frames; i++) {
      const t01 = frames > 1 ? i / (frames - 1) : 1;
      this.vt += 1000 / FPS;
      const list = hands(t01, i / FPS) || [];
      const res = { landmarks: list.map((h) => h.lm), handedness: list.map((h) => [{ categoryName: h.id, score: 0.95 }]) };
      this.g._ingest(res, this.vt);
      this.g.update(1 / FPS);
      const it = this.g.intent;
      if (it.wave) this.events.wave.push(it.wave);
      if (it.poke) this.events.poke.push({ ...it.poke });
      if (it.click) this.events.click.push({ ...it.click });
      if (it.fist) this.events.fist++;
      if (it.zoom.active) { this.events.zoomFrames++; this.events.zoomDeltaMax = Math.max(this.events.zoomDeltaMax, Math.abs(it.zoom.delta)); }
      if (it.rotate.active) this.events.rotateFrames++;
      if (it.present) this.events.labels.add(it.label);
    }
    return this.g.intent;
  }
}

const one = (id, lm) => [{ id, lm }];
const jitter = (amt) => (Math.random() - 0.5) * 2 * amt;

export async function runAll(gestures) {
  const H = new Harness(gestures);
  const results = [];
  const check = (name, cond, detail) => results.push({ name, pass: !!cond, detail });
  try {
    // 1. slow wave → exactly one step
    H.reset();
    H.advance(0.4, () => one("Right", pose("palm", { cx: 0.35 })));
    H.advance(0.9, (t) => one("Right", pose("palm", { cx: 0.35 + 0.28 * t })));
    H.advance(0.6, () => one("Right", pose("palm", { cx: 0.63 })));
    check("slow wave = one step", H.events.wave.length === 1, H.events.wave);
    // mirrored: hand moving to the guest's right (image x decreasing) → +1
    H.reset();
    H.advance(0.4, () => one("Right", pose("palm", { cx: 0.65 })));
    H.advance(0.8, (t) => one("Right", pose("palm", { cx: 0.65 - 0.28 * t })));
    H.advance(0.5, () => one("Right", pose("palm", { cx: 0.37 })));
    check("wave toward guest's right → +1", H.events.wave.length === 1 && H.events.wave[0] === 1, H.events.wave);

    // 2. fast wave → still exactly one
    H.reset();
    H.advance(0.4, () => one("Right", pose("palm", { cx: 0.3 })));
    H.advance(0.25, (t) => one("Right", pose("palm", { cx: 0.3 + 0.32 * t })));
    H.advance(0.8, () => one("Right", pose("palm", { cx: 0.62 })));
    check("fast wave = one step", H.events.wave.length === 1, H.events.wave);

    // 2b. back-and-forth wave within the cooldown → one step, not two
    H.reset();
    H.advance(0.4, () => one("Right", pose("palm", { cx: 0.3 })));
    H.advance(0.4, (t) => one("Right", pose("palm", { cx: 0.3 + 0.3 * t })));
    H.advance(0.4, (t) => one("Right", pose("palm", { cx: 0.6 - 0.3 * t })));
    H.advance(0.4, () => one("Right", pose("palm", { cx: 0.3 })));
    check("wave + immediate return = one step", H.events.wave.length === 1, H.events.wave);

    // 3. vertical movement → no wave
    H.reset();
    H.advance(0.4, () => one("Right", pose("palm", { cy: 0.3 })));
    H.advance(0.8, (t) => one("Right", pose("palm", { cy: 0.3 + 0.35 * t })));
    H.advance(0.4, () => one("Right", pose("palm", { cy: 0.65 })));
    check("vertical move ≠ wave", H.events.wave.length === 0, H.events.wave);

    // 4. wrist rotation in place → no wave, label stays palm
    H.reset();
    H.advance(1.6, (t) => one("Right", pose("palm", { rot: Math.sin(t * Math.PI * 4) * 0.7 })));
    check("wrist roll ≠ wave", H.events.wave.length === 0 && H.events.labels.has("palm") && !H.events.labels.has("fist"), [...H.events.labels]);

    // 5. point without poking → aim, no selection
    H.reset();
    const it5 = H.advance(1.5, () => one("Right", pose("point")));
    check("point holds aim without poke", it5.aiming && it5.aimStable && H.events.poke.length === 0, { aiming: it5.aiming, stable: it5.aimStable, pokes: H.events.poke.length });

    // 6. push forward without pointing → nothing
    H.reset();
    H.advance(0.6, () => one("Right", pose("palm")));
    H.advance(0.25, (t) => one("Right", pose("palm", { s: 0.11 * (1 + 0.2 * t), zTip: -0.05 * t })));
    H.advance(0.4, () => one("Right", pose("palm", { s: 0.132 })));
    check("poke without pointing ≠ select", H.events.poke.length === 0, H.events.poke.length);

    // 7. point → hold → poke → one selection; locked until released
    H.reset();
    H.advance(0.6, () => one("Right", pose("point")));
    H.advance(0.22, (t) => one("Right", pose("point", { s: 0.11 * (1 + 0.18 * t), zTip: -0.05 * t })));
    H.advance(0.8, () => one("Right", pose("point", { s: 0.13, zTip: -0.05 })));
    H.advance(0.25, (t) => one("Right", pose("point", { s: 0.13 * (1 + 0.18 * t), zTip: -0.05 - 0.05 * t })));  // second push while still pointing
    const firstPokes = H.events.poke.length;
    H.advance(0.4, () => one("Right", pose("palm", { s: 0.11 })));                                              // release
    H.advance(0.6, () => one("Right", pose("point", { s: 0.11 })));
    H.advance(0.22, (t) => one("Right", pose("point", { s: 0.11 * (1 + 0.18 * t), zTip: -0.05 * t })));
    H.advance(0.3, () => one("Right", pose("point", { s: 0.13, zTip: -0.05 })));
    check("point → poke selects once, re-arms after release", firstPokes === 1 && H.events.poke.length === 2, { firstPokes, total: H.events.poke.length });

    // 7b. poke too early (before the aim is steady) → nothing
    H.reset();
    H.advance(0.1, () => one("Right", pose("point")));
    H.advance(0.2, (t) => one("Right", pose("point", { s: 0.11 * (1 + 0.2 * t), zTip: -0.06 * t })));
    H.advance(0.2, () => one("Right", pose("point", { s: 0.132, zTip: -0.06 })));
    check("poke before steady aim ≠ select", H.events.poke.length === 0, H.events.poke.length);

    // 8. pinch hysteresis: half-closed never pinches; closed pinches; stays through the band; opens above release
    H.reset();
    H.advance(0.6, () => one("Right", pose("pinch", { gap: 0.4 })));
    const half = H.g.intent.label;
    H.advance(0.6, () => one("Right", pose("pinch", { gap: 0.2 })));
    const closed = H.g.intent.label;
    H.advance(0.6, () => one("Right", pose("pinch", { gap: 0.44 })));
    const held = H.g.intent.label;
    H.advance(0.6, () => one("Right", pose("pinch", { gap: 0.7 })));
    const open = H.g.intent.label;
    check("pinch hysteresis", half !== "pinch" && closed === "pinch" && held === "pinch" && open !== "pinch", { half, closed, held, open });

    // 8b. pinch rotate produces deltas that follow hand movement, and only that
    H.reset();
    H.advance(0.4, () => one("Right", pose("pinch", { gap: 0.15, cx: 0.4 })));
    H.advance(1.0, (t) => one("Right", pose("pinch", { gap: 0.15, cx: 0.4 + 0.3 * t })));
    check("pinch rotates, never waves or pokes", H.events.rotateFrames > 20 && H.events.wave.length === 0 && H.events.poke.length === 0, { rotate: H.events.rotateFrames, wave: H.events.wave.length });

    // 9. second hand enters → zoom takes priority, no jump, no wave
    H.reset();
    H.advance(0.6, () => one("Right", pose("palm", { cx: 0.4 })));
    const two = (t, spread) => [{ id: "Right", lm: pose("palm", { cx: 0.4 - spread(t) / 2 }) }, { id: "Left", lm: pose("palm", { cx: 0.6 + spread(t) / 2 }) }];
    H.advance(0.3, () => two(0, () => 0));
    const early = H.events.zoomFrames;
    H.advance(1.5, (t) => two(t, (k) => 0.25 * k));        // slow apart
    check("second hand → zoom (delayed reference, no jump)", early <= 6 && H.events.zoomFrames > 30 && H.events.wave.length === 0 && H.events.poke.length === 0, { early, frames: H.events.zoomFrames, max: H.events.zoomDeltaMax.toFixed(3) });
    check("zoom in reports positive delta", H.g.intent.zoom.delta > 0.1, H.g.intent.zoom.delta.toFixed(3));

    // 10. fast zoom out is smooth (delta per frame bounded)
    H.reset();
    H.advance(0.5, () => two(0, () => 0.3));
    let maxStep = 0, prev = 0;
    for (let i = 0; i < 9; i++) { H.advance(1 / FPS, (t) => two(1, () => 0.3 - 0.3 * (i / 8))); const d = H.g.intent.zoom.delta; maxStep = Math.max(maxStep, Math.abs(d - prev)); prev = d; }
    check("fast zoom out is damped", H.g.intent.zoom.delta < 0 && maxStep < 0.08, { delta: H.g.intent.zoom.delta.toFixed(3), maxStep: maxStep.toFixed(3) });

    // 11. hands disappear briefly → grace; disappear longer → release cleanly
    H.reset();
    H.advance(0.5, () => one("Right", pose("pinch", { gap: 0.15 })));
    H.advance(0.15, () => []);
    const stillPresent = H.g.intent.present;
    H.advance(0.4, () => []);
    check("tracking loss: short grace, then clean release", stillPresent && !H.g.intent.present && !H.g.intent.rotate.active, { stillPresent, after: H.g.intent.present });

    // 12. multiple people → the nearest (largest) hand is the guest; a far hand is ignored
    H.reset();
    H.advance(1.0, () => [{ id: "Right", lm: pose("fist", { cx: 0.8, s: 0.05 }) }, { id: "Left", lm: pose("palm", { cx: 0.45, s: 0.12 }) }, { id: "Right", lm: pose("point", { cx: 0.2, s: 0.04 }) }]);
    check("largest hand wins with several people", H.g.intent.label === "palm" && H.events.fist === 0, H.g.intent.label);

    // 13. jitter at rest → no wave, no poke, stable label
    H.reset();
    H.advance(2.0, () => one("Right", pose("palm", { cx: 0.5 + jitter(0.006), cy: 0.5 + jitter(0.006), s: 0.11 * (1 + jitter(0.03)) })));
    check("tracking jitter fires nothing", H.events.wave.length === 0 && H.events.poke.length === 0 && [...H.events.labels].every((l) => l === "palm" || l === "unknown"), [...H.events.labels]);

    // 14. far guest: smaller travel still waves; near guest: same travel does not
    H.reset();
    H.advance(0.4, () => one("Right", pose("palm", { cx: 0.4, s: 0.045 })));
    H.advance(0.7, (t) => one("Right", pose("palm", { cx: 0.4 + 0.13 * t, s: 0.045 })));
    H.advance(0.5, () => one("Right", pose("palm", { cx: 0.53, s: 0.045 })));
    const far = H.events.wave.length;
    H.reset();
    H.advance(0.4, () => one("Right", pose("palm", { cx: 0.4, s: 0.2 })));
    H.advance(0.7, (t) => one("Right", pose("palm", { cx: 0.4 + 0.13 * t, s: 0.2 })));
    H.advance(0.5, () => one("Right", pose("palm", { cx: 0.53, s: 0.2 })));
    check("wave travel scales with distance to screen", far === 1 && H.events.wave.length === 0, { far, near: H.events.wave.length });

    // 16. pinch tap → one click at the pinch point; a held/travelling pinch → no click
    H.reset();
    H.advance(0.5, () => one("Right", pose("palm", { cx: 0.45 })));
    H.advance(0.25, () => one("Right", pose("pinch", { gap: 0.15, cx: 0.45 })));
    H.advance(0.5, () => one("Right", pose("palm", { cx: 0.45 })));
    const taps = H.events.click.length;
    H.advance(1.0, (t) => one("Right", pose("pinch", { gap: 0.15, cx: 0.45 + 0.25 * t })));   // rotating
    H.advance(0.5, () => one("Right", pose("palm", { cx: 0.7 })));
    check("pinch tap clicks once; a rotating pinch does not", taps === 1 && H.events.click.length === 1 && H.events.rotateFrames > 20, { taps, total: H.events.click.length });

    // 17. a moving fist rotates and never fires the story; once still, it fires
    H.reset();
    H.advance(0.3, () => one("Right", pose("fist", { cx: 0.35 })));
    H.advance(1.2, (t) => one("Right", pose("fist", { cx: 0.35 + 0.3 * t })));
    const movingFist = { rotate: H.events.rotateFrames, fist: H.events.fist };
    H.advance(1.0, () => one("Right", pose("fist", { cx: 0.65 })));
    check("moving fist rotates; still fist reveals", movingFist.rotate > 20 && movingFist.fist === 0 && H.events.fist === 1, { ...movingFist, after: H.events.fist });

    // 15. fist: fires once after the hold, locked until reopened
    H.reset();
    H.advance(0.5, () => one("Right", pose("fist")));
    const earlyFist = H.events.fist;
    H.advance(1.5, () => one("Right", pose("fist")));
    H.advance(0.4, () => one("Right", pose("palm")));
    H.advance(1.2, () => one("Right", pose("fist")));
    check("fist fires once per hold", earlyFist === 0 && H.events.fist === 2, { earlyFist, total: H.events.fist });
  } finally { H.restore(); }
  const failed = results.filter((r) => !r.pass);
  return { passed: results.length - failed.length, failed: failed.length, results };
}
