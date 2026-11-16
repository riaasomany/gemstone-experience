// =========================================================================
//  utils.js — easing, tweens, springs and small maths helpers.
//  All motion in the installation goes through these so it shares one
//  slow, physical character.
// =========================================================================

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const Ease = {
  linear: (t) => t,
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  inOutQuart: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
  outExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutExpo: (t) => t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2,
  // luxury default: slow start, long settle
  cinematic: (t) => 1 - Math.pow(1 - t, 5) * (1 - t * 0.35),
};

// Frame-rate independent exponential smoothing. `rate` ≈ how quickly the
// value closes the gap (per second). dt in seconds.
export function damp(current, target, rate, dt) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

// A critically-damped-ish spring for scalars. Call update(dt) each frame.
export class Spring {
  constructor(value = 0, stiffness = 12, damping = 6) {
    this.v = value; this.target = value; this.vel = 0;
    this.k = stiffness; this.c = damping;
  }
  set(v) { this.v = v; this.target = v; this.vel = 0; return this; }
  update(dt) {
    dt = Math.min(dt, 1 / 30);
    const a = (this.target - this.v) * this.k - this.vel * this.c;
    this.vel += a * dt;
    this.v += this.vel * dt;
    return this.v;
  }
}

// Vector3 spring (works with THREE.Vector3-like {x,y,z}).
export class Spring3 {
  constructor(vec, stiffness = 12, damping = 6) {
    this.v = vec.clone(); this.target = vec.clone(); this.vel = vec.clone().set(0, 0, 0);
    this.k = stiffness; this.c = damping;
  }
  set(vec) { this.v.copy(vec); this.target.copy(vec); this.vel.set(0, 0, 0); return this; }
  update(dt) {
    dt = Math.min(dt, 1 / 30);
    const ax = (this.target.x - this.v.x) * this.k - this.vel.x * this.c;
    const ay = (this.target.y - this.v.y) * this.k - this.vel.y * this.c;
    const az = (this.target.z - this.v.z) * this.k - this.vel.z * this.c;
    this.vel.x += ax * dt; this.vel.y += ay * dt; this.vel.z += az * dt;
    this.v.x += this.vel.x * dt; this.v.y += this.vel.y * dt; this.v.z += this.vel.z * dt;
    return this.v;
  }
}

// Promise-based tween driven by the main clock (Tweens.update(dt)).
const active = new Set();
export const Tweens = {
  update(dt) {
    for (const t of active) t._step(dt);
  },
  cancelAll() { for (const t of active) t.cancel(); },
};

export function tween({ duration = 1, delay = 0, ease = Ease.inOutCubic, onUpdate, onComplete }) {
  let elapsed = -delay, done = false, resolve;
  const p = new Promise((r) => (resolve = r));
  const t = {
    _step(dt) {
      if (done) return;
      elapsed += dt;
      if (elapsed < 0) return;
      const k = clamp(elapsed / duration, 0, 1);
      onUpdate?.(ease(k), k);
      if (k >= 1) { done = true; active.delete(t); onComplete?.(); resolve(); }
    },
    cancel() { if (!done) { done = true; active.delete(t); resolve(); } },
    promise: p,
  };
  active.add(t);
  return t;
}

// Waits on the simulation clock (driven by Tweens.update), never wall time.
export const wait = (ms) => tween({ duration: ms / 1000, ease: Ease.linear }).promise;

// A cancellable sequence runner — returned token lets a state change abort
// an in-progress cinematic without half-finished steps firing later.
export class Sequence {
  constructor() { this.alive = true; this.tweens = []; }
  async step(fn) { if (!this.alive) throw new Error("cancelled"); return fn(); }
  tween(opts) { const t = tween(opts); this.tweens.push(t); return t.promise; }
  // Waits on the simulation clock (Tweens.update), not wall time, so the
  // story pauses coherently when the frame loop pauses.
  async wait(ms) {
    if (!this.alive) throw new Error("cancelled");
    const t = tween({ duration: ms / 1000, ease: Ease.linear });
    this.tweens.push(t); this._wait = t;
    await t.promise;
    this._wait = null;
    if (!this.alive) throw new Error("cancelled");
  }
  // Advance to the next chapter: ends the current wait early (the sequence
  // itself keeps running — only the pause is cut short).
  skip() { this._wait?.cancel(); }
  cancel() { this.alive = false; this.tweens.forEach((t) => t.cancel()); }
}

export function hexToRgb01(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

export function hexCss(hex, alpha = 1) {
  const [r, g, b] = hexToRgb01(hex).map((v) => Math.round(v * 255));
  return `rgba(${r},${g},${b},${alpha})`;
}

// Viewport size that never collapses to zero (hidden tabs / display init
// can report 0×0 for a frame, which would poison every aspect ratio).
const _vp = { w: 1920, h: 1080 };
export function viewport() {
  if (innerWidth > 0 && innerHeight > 0) { _vp.w = innerWidth; _vp.h = innerHeight; }
  return { w: _vp.w, h: _vp.h, aspect: _vp.w / _vp.h, portrait: _vp.h > _vp.w };
}
