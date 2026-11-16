// =========================================================================
//  Explore.js — scrollytelling through the collection, on Lenis.
//
//  The installation normally has no scrollable page. Explore mode adds an
//  invisible spacer (one viewport per beat) and turns on Lenis's inertial
//  smooth scroll, so scroll becomes a single progress value 0 → beats-1.
//  Lenis is advanced from the installation's own frame loop (raf()), so
//  scroll, overlay and 3D stay on one clock — there is no second rAF loop.
//
//  This module owns only the scroll mechanics + the progress rail; what each
//  beat *shows* is decided in main.js (updateExplore / applyBeat).
// =========================================================================

import Lenis from "lenis";

export class Explore {
  /**
   * @param {{label:string}[]} beats
   * @param {{onIntent?:()=>void}} handlers  onIntent: the guest scrolled while Explore is off
   */
  constructor(beats, handlers = {}) {
    this.beats = beats;
    this.h = handlers;
    this.active = false;

    this.space = document.createElement("div");
    this.space.id = "explore-space";
    this.space.style.height = `${beats.length * 100}vh`;
    document.body.appendChild(this.space);

    this.lenis = new Lenis({ lerp: 0.08, smoothWheel: true, syncTouch: false, autoRaf: false });
    this.lenis.stop();

    this._buildRail();

    // the first scroll on the attract screen opens Explore
    addEventListener("wheel", (e) => { if (!this.active && Math.abs(e.deltaY) > 4) this.h.onIntent?.(); }, { passive: true });
    let y0 = null;
    addEventListener("touchstart", (e) => { y0 = e.touches[0]?.clientY ?? null; }, { passive: true });
    addEventListener("touchmove", (e) => {
      if (this.active || y0 === null) return;
      if (Math.abs((e.touches[0]?.clientY ?? y0) - y0) > 24) { y0 = null; this.h.onIntent?.(); }
    }, { passive: true });
  }

  _buildRail() {
    this.rail = document.createElement("nav");
    this.rail.className = "explore-rail";
    this.rail.innerHTML = this.beats.map((b, i) => `<span class="dot" data-i="${i}"></span>`).join("") + `<span class="label"></span>`;
    (document.getElementById("ui") || document.body).appendChild(this.rail);
    this.dots = [...this.rail.querySelectorAll(".dot")];
    this.label = this.rail.querySelector(".label");
  }

  enter() {
    if (this.active) return;
    this.active = true;
    document.documentElement.classList.add("exploring");
    this.lenis.resize();
    this.lenis.scrollTo(0, { immediate: true, force: true });
    this.lenis.start();
    this.rail.classList.add("is-on");
    this.setActive(0);
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    this.lenis.scrollTo(0, { immediate: true, force: true });
    this.lenis.stop();
    document.documentElement.classList.remove("exploring");
    this.rail.classList.remove("is-on");
  }

  /** Advance Lenis — called once per frame from the installation loop. */
  raf(time) { this.lenis.raf(time); }

  /** Scroll position in beats (0 → beats-1). */
  get progress() { return this.lenis.scroll / innerHeight; }
  /** Smoothed scroll velocity, px per frame. */
  get velocity() { return this.active ? this.lenis.velocity : 0; }

  scrollToBeat(i) {
    const n = this.beats.length;
    this.lenis.scrollTo(Math.max(0, Math.min(n - 1, i)) * innerHeight, { duration: 1.8 });
  }

  setActive(i) {
    if (i === this._activeIndex) return;
    this._activeIndex = i;
    this.dots.forEach((d, k) => d.classList.toggle("is-active", k === i));
    this.label.textContent = this.beats[i]?.label || "";
    this.label.style.top = this.dots[i] ? `${this.dots[i].offsetTop}px` : "0";
  }
}
