// =========================================================================
//  JourneyInput.js — every way a guest can move through the journey,
//  reduced to one number: progress along the timeline (u, in viewports).
//
//    scroll / swipe   Lenis inertial scroll over an invisible spacer
//    keys             ↓ / Space / PageDown next frame · ↑ / PageUp back · Home
//    hands            the installation's gesture intents (see main.js):
//                       open hand held  → reveal (the journey plays forward)
//                       pinch-tap       → select (a stone on the hero)
//                       pinch + move    → rotate the stone
//                       push / wave     → next frame (trigger the transformation)
//    idle             auto-play: glides from frame to frame, rests on each,
//                     and loops from the finished ruby back to the start
//
//  Lenis is advanced from the installation's frame loop (raf), so there is
//  still one clock for scroll, canvas and type.
// =========================================================================

import Lenis from "lenis";
import { AUTOPLAY, SCROLL } from "./story.js";

const unitPx = () => innerHeight * SCROLL.unit;   // px of scroll per timeline unit

const easeInOutSine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
// a choice answers at once: full speed from the first frame, settling gently
const easeOutSoft = (x) => 1 - Math.pow(1 - x, 1.8);

export class JourneyInput {
  constructor(timeline, handlers = {}) {
    this.tl = timeline;
    this.h = handlers;
    this.active = false;
    this.lastInput = performance.now();
    this.glide = null;       // { target, until } while auto-playing towards a frame
    // manual | automatic | gestures (see ModeTabs in RubyJourney.js)
    this.mode = "automatic";
    this.restUntil = 0;

    // the page is a timeline, not a document: never restore an old scroll position
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    this.space = document.createElement("div");
    this.space.id = "journey-space";
    this.space.style.height = `${timeline.length * SCROLL.unit * 100 + 100}vh`;
    document.body.appendChild(this.space);

    this.lenis = new Lenis({ lerp: 0.075, smoothWheel: true, wheelMultiplier: 0.9, touchMultiplier: 1.6, syncTouch: true, syncTouchLerp: 0.06, autoRaf: false });
    this.lenis.stop();

    const touched = () => this.touch();
    // on the home frame, the first scroll forward IS the choice: the ruby
    // scales up and the whole descent plays through by itself (onIntro)
    addEventListener("wheel", (e) => { touched(); if (e.deltaY > 4) this._intro(); }, { passive: true });
    addEventListener("touchstart", (e) => { touched(); this._ty = e.touches[0]?.clientY; }, { passive: true });
    addEventListener("touchmove", (e) => { touched(); const y = e.touches[0]?.clientY; if (this._ty != null && y != null && this._ty - y > 24) this._intro(); }, { passive: true });
    addEventListener("keydown", (e) => this._key(e));
  }

  get u() { return this.lenis.scroll / unitPx(); }
  get velocity() { return this.lenis.velocity / unitPx(); }

  enter(u = 0) {
    this.active = true;
    document.documentElement.classList.add("journeying");
    this.lenis.resize();
    this.lenis.start();
    this.lenis.scrollTo(u * unitPx(), { immediate: true, force: true });
    this.touch();
  }
  exit() {
    this.active = false;
    this.lenis.stop();
    document.documentElement.classList.remove("journeying");
    scrollTo(0, 0);
  }
  raf(time) { if (this.active) this.lenis.raf(time); }

  /** any guest input: stop auto-play, restart the idle clock */
  touch() { this.lastInput = performance.now(); this.glide = null; }

  /** travel to a frame (index or id) with a cinematic glide */
  /** on the home frame (before the descent has begun): hand a forward scroll to onIntro */
  _intro() {
    if (!this.active || this._introAt > performance.now() - 1500) return false;
    if (this.h.onIntro && this.u <= this.tl.keys[1].moveStart + 0.05) { this._introAt = performance.now(); return this.h.onIntro(); }
    // a move marked `oneScroll` (story.js) plays through on one forward scroll,
    // once the frame before it has finished (its text typed / settled)
    const ks = this.tl.keys, u = this.u;
    for (let i = 2; i < ks.length; i++) {
      const k = ks[i];
      if (!k.oneScroll) continue;
      if (u >= ks[i - 1].at - 0.02 && u < k.moveStart + k.dur * 0.08 && !this.glide) {
        this._introAt = performance.now();
        this.goTo(i, { duration: k.oneScroll, from: k.moveStart, lock: true });   // (an even in-out: a fast start rushed the fall, then crawled)
        return true;
      }
    }
    return false;
  }

  goTo(key, { duration, auto = false, from = null, snappy = false, lock = false } = {}) {
    const ks = this.tl.keys;
    const i = typeof key === "number" ? key : ks.findIndex((k) => k.id === key);
    if (i < 0) return;
    const k = ks[Math.max(0, Math.min(ks.length - 1, i))];
    const target = (k.at + k.holdEnd) / 2;
    // start from here without a glide (a still stretch of the timeline, e.g. the
    // rest of a frame's hold, where nothing would visibly move)
    if (from != null && from > this.u) this.lenis.scrollTo(from * unitPx(), { immediate: true, force: true });
    const dist = Math.abs(target - this.u);
    const d = duration ?? Math.max(1.2, dist / AUTOPLAY.speed);
    if (!auto) this.touch();
    this.glide = { target, index: k.index };
    this.lenis.scrollTo(target * unitPx(), {
      duration: d, easing: snappy ? easeOutSoft : easeInOutSine, force: true, lock,   // (lock: the guest's scroll can't stall it)
      onComplete: () => { if (this.glide?.target === target) { this.glide = null; this.restUntil = performance.now() + this._restFor(k) * 1000; } },
    });
  }
  step(dir) { this.goTo(this.tl.nearestKey(this.u) + dir, { duration: 2.4 }); }
  restart() { this.lenis.scrollTo(0, { immediate: true, force: true }); this.h.onLoop?.(); }

  _restFor(k) { return k.index === this.tl.keys.length - 1 ? AUTOPLAY.endRest : k.pass ? 0 : AUTOPLAY.rest + (k.hold || 0) * AUTOPLAY.holdRest; }

  _key(e) {
    if (!this.active) return;
    const k = e.key;
    if (["ArrowDown", "PageDown", " "].includes(k)) { e.preventDefault(); if (!this._intro()) this.step(1); }
    else if (["ArrowUp", "PageUp"].includes(k)) { e.preventDefault(); this.step(-1); }
    else if (k === "Home") { e.preventDefault(); this.touch(); this.restart(); }
    else if (!e.metaKey && !e.ctrlKey) {
      const m = { m: "manual", a: "automatic", g: "gestures" }[k.toLowerCase()];
      if (m) this.h.onMode?.(m);
    }
  }

  // ---- hands (mapped from Gestures intents in main.js)
  reveal(dt) { this.touch(); this.lenis.scrollTo(this.lenis.targetScroll + dt * AUTOPLAY.speed * 0.8 * unitPx(), { immediate: false, lerp: 0.1, force: true }); }
  trigger() { if (!this._intro()) this.step(1); }

  /** Auto-play when nobody is driving. */
  update() {
    if (!this.active || this.mode !== "automatic") return;   // manual / gestures: the guest drives
    if (this.hold) { this.touch(); return; }                 // a guest is choosing (the birthstone months)
    const now = performance.now(), idle = (now - this.lastInput) / 1000;
    const ks = this.tl.keys, u = this.u;
    const atStart = u < ks[0].holdEnd;
    if (idle < (atStart ? AUTOPLAY.heroIdle : AUTOPLAY.idleStart) || this.glide) return;
    if (now < this.restUntil) return;
    // the next frame ahead of where the guest left off; frames marked `pass`
    // are part of a longer move, so auto-play glides straight through them
    let next = ks.findIndex((k) => k.at > u + 0.05);      // a rest that starts ahead of us (never the one we're on)
    while (next >= 0 && ks[next].pass && next < ks.length - 1) next++;
    if (next < 0) {
      // the finished ruby is on its pedestal: the world is back where it
      // began, so the journey restarts without a cut
      if (!this._endRest) { this._endRest = now + AUTOPLAY.endRest * 1000; return; }
      if (now < this._endRest) return;
      this._endRest = 0; this.restart(); this.restUntil = now + AUTOPLAY.heroIdle * 1000 * 0.4;
      return;
    }
    this._endRest = 0;
    this.goTo(next, { auto: true });
  }
}
