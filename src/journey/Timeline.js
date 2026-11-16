// =========================================================================
//  Timeline.js — turns the KEYS in story.js into a function of scroll.
//
//  sample(u) → { state, i, k, move, from, to }
//    u      scroll position in viewports (0 → length)
//    state  every channel at u (numbers lerp, "#rrggbb" colours lerp,
//           anything else steps)
//    i      the key being approached (or rested on)
//    k      0..1 through the move into key i (1 while resting on it)
// =========================================================================

import * as THREE from "three";

const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeSine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// how each channel family moves between keys. Flow over drama: a gentle sine
// in-out (a cubic made every step surge and brake), and the transformation
// itself — the chromium filling the crystal (stone.form, red), which runs on
// across several keys — at an even pace, so a continuous scroll is a
// continuous fill, not a pulse per key
const linear = (x) => x;
const FLOW = new Set(["stone.form", "red"]);
const easeFor = (name) => {
  if (name.startsWith("t.") || name === "routes" || name === "count" || name === "fall") return linear; // eased by whoever reads them (the text layer, FallFX)
  if (FLOW.has(name)) return linear;
  return easeSine;
};
void easeInOut;

const cA = new THREE.Color(), cB = new THREE.Color();

export class Timeline {
  constructor(keys) {
    let u = 0, acc = {};
    this.keys = keys.map((k, i) => {
      const dur = i === 0 ? 0 : k.dur ?? 1;
      const moveStart = u; u += dur;
      const at = u; u += k.hold ?? 0.5;
      acc = { ...acc, ...k.v };
      return { ...k, index: i, dur, moveStart, at, holdEnd: u, state: { ...acc } };
    });
    this.length = u;
    this.names = Object.keys(this.keys[this.keys.length - 1].state);
    this._out = { state: {}, i: 0, k: 1, move: null, from: this.keys[0], to: this.keys[0] };
  }

  /** index of the key whose move or rest contains u */
  keyAt(u) {
    const ks = this.keys;
    for (let i = ks.length - 1; i >= 0; i--) if (u >= ks[i].moveStart) return i;
    return 0;
  }

  /** the key a guest is "on" (nearest rest point) */
  nearestKey(u) {
    let best = 0, d = Infinity;
    this.keys.forEach((k, i) => { const c = (k.at + k.holdEnd) / 2, e = Math.abs(c - u); if (e < d) { d = e; best = i; } });
    return best;
  }

  sample(u) {
    const ks = this.keys, out = this._out, st = out.state;
    u = Math.min(this.length, Math.max(0, u));
    const i = this.keyAt(u), to = ks[i], from = ks[Math.max(0, i - 1)];
    const k = to.dur > 0 ? clamp01((u - to.moveStart) / to.dur) : 1;
    out.i = i; out.k = k; out.from = from; out.to = to; out.move = k < 1 ? to.move || null : null;
    const win = to.win || {};
    for (const name of this.names) {
      const a = from.state[name], b = to.state[name];
      if (k >= 1 || a === b || i === 0) { st[name] = b; continue; }
      const w = win[name];
      let x = w ? clamp01((k - w[0]) / Math.max(1e-4, w[1] - w[0])) : k;
      x = easeFor(name)(x);
      if (typeof a === "number") st[name] = a + (b - a) * x;
      else if (typeof a === "string" && a[0] === "#") st[name] = "#" + cA.set(a).lerp(cB.set(b), x).getHexString();
      else st[name] = x < 0.5 ? a : b;
    }
    // bell-shaped peaks inside a move (flash, heat surge)
    if (to.pulse) for (const [name, [c, w]] of Object.entries(to.pulse)) {
      const p = k < 1 ? Math.exp(-Math.pow((k - c) / w, 2)) : 0;
      st[name] = (st[name] || 0) + p;
    }
    return out;
  }
}
