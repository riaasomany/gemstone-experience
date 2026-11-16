// =========================================================================
//  Motion.js — Theatre.js, the tool Cartier uses to *author* motion.
//
//  The transition + scroll feel is exposed as live-editable props:
//    ?studio   loads @theatre/studio (dev only): tune the props visually,
//              then Studio menu → Export and save the file as
//              assets/theatre-state.json
//    default   plays back assets/theatre-state.json if it exists; otherwise
//              Theatre is never loaded and the MOTION defaults in config.js
//              are used (zero cost for the kiosk).
//
//  Everything is guarded: if Theatre fails, the installation keeps running
//  on the config defaults.
// =========================================================================

import { MOTION } from "./config.js";

// The CDN serves Theatre's CommonJS build wrapped as ESM, so the real exports
// sit one or two `default`s deep. Find the object that carries `key`.
const pick = (mod, key) => {
  for (let m = mod, i = 0; m && i < 3; m = m.default, i++) if (typeof m[key] === "function") return m;
  throw new Error(`Theatre export "${key}" not found`);
};

export class Motion {
  constructor() {
    this.values = { ...MOTION };   // read every frame by main.js
    this.journey = null;           // { authored, length } — see bindJourney()
  }

  /**
   * The Ruby journey's authored layer. `authored` is the engine's live
   * props object ({ morph, liquid, hover, camera }); Theatre writes into it.
   * Scroll drives the sheet's sequence (scrub), so every keyframe set in
   * Studio lands at a scroll position of the journey.
   */
  bindJourney(authored, length) {
    this.journey = { authored, length };
    if (this._project) this._makeJourneySheet();
  }

  /** Scroll → Theatre playhead. Only writes when the scroll moved, so the
   *  playhead can still be dragged in Studio while the page is still. */
  scrub(u) {
    const j = this.journey, seq = this._seq;
    if (!j || !seq || u === this._lastU) return;
    this._lastU = u;
    const len = this._val ? this._val(seq.pointer.length) : 10;
    seq.position = Math.max(0, Math.min(len, (u / j.length) * len));
  }

  async init() {
    const params = new URLSearchParams(location.search);
    const studio = params.has("studio");
    if (params.has("nomotion")) return;           // kill-switch: code defaults only
    let state;
    try { const r = await fetch("assets/theatre-state.json", { cache: "no-cache" }); if (r.ok) state = await r.json(); } catch (_) {}
    const hasState = state && Object.keys(state).length > 0;
    // nothing authored and no editor open → Theatre would only hand back the
    // defaults (and warns about the empty state): skip it, keep code values
    if (!studio && !hasState) return;

    try {
      // core must be loaded before studio initializes (studio finds it on
      // window); studio must initialize before the project is created
      const core = pick(await import("@theatre/core"), "getProject");
      const { getProject, types } = core;
      this._types = types; this._val = core.val;
      if (studio) {
        pick(await import("@theatre/studio"), "initialize").initialize();
        document.body.classList.add("studio");
      }
      const project = this._project = getProject("Every Gemstone Has a Story", hasState ? { state } : undefined);
      const d = MOTION;
      const obj = project.sheet("Installation").object("Transitions", {
        cutDuration: types.number(d.cutDuration, { range: [0.4, 4] }),   // seconds per timed cut
        distortion: types.number(d.distortion, { range: [0, 1] }),       // liquid front turbulence
        edgeGlow: types.number(d.edgeGlow, { range: [0, 3] }),           // luminous seam strength
        split: types.number(d.split, { range: [0, 3] }),                 // chromatic split while cutting
        hold: types.number(d.hold, { range: [0, 0.45] }),                // Explore: rest on each beat
        scrollSpin: types.number(d.scrollSpin, { range: [0, 4] }),       // Explore: scroll turns the stone
      });
      obj.onValuesChange((v) => Object.assign(this.values, v));
      if (this.journey) this._makeJourneySheet();
    } catch (err) {
      console.warn("[motion] Theatre unavailable — using config defaults", err);
    }
  }

  // "Ruby Journey" sheet: its sequence spans the whole scroll (start → the
  // ruby back on its pedestal), whatever length it is given in Studio.
  _makeJourneySheet() {
    const types = this._types, a = this.journey.authored;
    const sheet = this._project.sheet("Ruby Journey");
    this._seq = sheet.sequence;
    const l = a.liquid, c = a.camera;
    const mo = a.morph;
    sheet.object("Cave morph", {
      softness: types.number(mo.softness, { range: [0.05, 0.8] }),  // how broad and soft the change spreads
      breathe: types.number(mo.breathe, { range: [0, 0.1] }),        // a slow swell of scale while it changes
      seam: types.number(mo.seam, { range: [0, 1] }),                // light along the changing edge
    }).onValuesChange((v) => Object.assign(mo, v));
    sheet.object("Liquid", {
      distortion: types.number(l.distortion, { range: [0, 1] }),  // turbulence of the liquid front
      drift: types.number(l.drift, { range: [0, 0.5] }),          // travel in the direction of the move (plate heights)
      push: types.number(l.push, { range: [0, 0.3] }),            // the outgoing world pushes in
      settle: types.number(l.settle, { range: [0, 0.3] }),        // the incoming world settles from this zoom
      veil: types.number(l.veil, { range: [0, 1.5] }),            // the dreamy bloom of light mid-descent
    }).onValuesChange((v) => Object.assign(l, v));
    if (a.hover) sheet.object("Hover lens", {
      radius: types.number(a.hover.radius, { range: [0.04, 0.4] }),   // size of the lens (share of screen height)
      warp: types.number(a.hover.warp, { range: [0, 3] }),            // how strongly it refracts
      halo: types.number(a.hover.halo, { range: [0, 2] }),            // the soft light around it
      split: types.number(a.hover.split, { range: [0, 3] }),          // chromatic split
      center: types.number(a.hover.center, { range: [0, 1] }),        // strength left at the screen centre (edges = full)
    }).onValuesChange((v) => Object.assign(a.hover, v));
    sheet.object("Camera", {
      tilt: types.number(c.tilt, { range: [-30, 30] }),      // degrees, pitch
      roll: types.number(c.roll, { range: [-15, 15] }),      // degrees
      zoom: types.number(c.zoom, { range: [-0.5, 0.5] }),    // dolly: + moves in
      x: types.number(c.x, { range: [-400, 400] }),          // px
      y: types.number(c.y, { range: [-400, 400] }),          // px
    }).onValuesChange((v) => Object.assign(c, v));
    this._lastU = undefined;
  }
}
