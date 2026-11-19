// =========================================================================
//  RubyJourney.js — the installation's front: the continuous Ruby journey.
//  Composes the timeline (story.js), the visual engine, the type layer,
//  input and audio, and plugs into the Stage's renderer + post chain.
//
//  main.js owns the frame loop and calls update(dt, intent) once a frame.
// =========================================================================

import * as THREE from "three";
import { KEYS, SETS, GEMS, SCROLL } from "./story.js";
import { Timeline } from "./Timeline.js";
import { Journey } from "./Journey.js";
import { JourneyText } from "./JourneyText.js";
import { JourneyInput } from "./JourneyInput.js";
import { JourneyAudio } from "./JourneyAudio.js";
import { HoverPass } from "./HoverPass.js";
import { BirthstoneFinder } from "./BirthstoneFinder.js";
import { OriginsV2 } from "../origins/OriginsV2.js";
import { OriginsOverlay } from "../origins/OriginsOverlay.js";

// render budget: ~2740 × 1780 device px — near full 2× on a 14–15" Retina
// laptop (≈ 1.8×: sharp), capped below that on bigger screens for heat; the
// adaptive density below still steps down to 1.5× if a machine can't hold the
// frame rate. (Fixed while the journey plays: resizing the canvas on every
// glide hitched a frame each time.)
const MAX_PIXELS = 4.9e6;

export class RubyJourney {
  constructor(stage) {
    this.stage = stage;
    this.timeline = new Timeline(KEYS);
    this.engine = new Journey(stage);
    const root = document.createElement("div"); root.id = "journey";
    document.body.appendChild(root);
    this.text = new JourneyText(root);
    this.engine.onResize = (L) => { this.text.layout(L); this._originsResize(L); };
    this.text.layout(this.engine.layout);
    this.input = new JourneyInput(this.timeline, { onLoop: () => { this.lastKey = 0; }, onMode: (m) => this.setMode(m), onIntro: () => this.select("ruby") });
    this.audio = new JourneyAudio();
    // the dreamy lens that follows the pointer anywhere on screen; it sits in
    // the Stage's post chain just before the grade (vignette + grain)
    this.hover = new HoverPass();
    this.hover.enabled = false;
    const passes = stage.composer.passes;
    stage.composer.insertPass(this.hover, Math.max(0, passes.indexOf(stage.grade)));
    this.engine.authored.hover = this.hover.params;
    addEventListener("pointermove", (e) => { if (this.active && e.pointerType !== "touch") { this.hover.point(e.clientX / innerWidth, e.clientY / innerHeight); this._hoverAt = performance.now(); } });
    document.documentElement.addEventListener("pointerleave", () => this.hover.leave());
    addEventListener("blur", () => this.hover.leave());
    this.active = false;
    this.lastKey = 0;
    this._holdOpen = 0;
    this.cameraStatus = "loading";
    this._buildModeTabs(root);
    // "Find my birthstone": the same hero touchpoint, chosen by birth month
    this.birth = new BirthstoneFinder(this.text.frame, {
      preview: (gem) => { this.engine.focusGem = gem; },
      choose: (b) => {
        if (!b.gem) return;
        if (!this.select(b.gem, { fromBirth: true })) this.text.showNote(this.engine.gemScreen(b.gem));
      },
      touch: () => this.input.touch(),
    });
    this._birthV = 1;
  }

  // ---- how the journey is driven: a small switch, bottom right
  //   manual     only the guest's scroll / swipe / keys move it
  //   automatic  it plays itself frame to frame; any input pauses it and it
  //              picks up again a few seconds after the guest stops
  //   gestures   the camera hand drives it (open palm = play, wave / push =
  //              next frame, pinch-tap = select, pinch + move = turn)
  _buildModeTabs(root) {
    const MODES = [["manual", "Manual"], ["automatic", "Automatic"], ["gestures", "Gestures"]];
    const bar = this.tabs = document.createElement("nav");
    bar.className = "jr-modes";
    bar.setAttribute("aria-label", "How to explore");
    bar.innerHTML = MODES.map(([k, t]) => `<button type="button" data-mode="${k}">${t}</button>`).join("") + `<span class="jr-mode-hint"></span>`;
    root.appendChild(bar);
    this.modeHint = bar.querySelector(".jr-mode-hint");
    bar.addEventListener("pointerdown", (e) => e.stopPropagation());   // a tab tap is not a tap on the scene
    bar.addEventListener("click", (e) => { const m = e.target.closest("button")?.dataset.mode; if (m) this.setMode(m); });
    let saved = null;
    try { saved = localStorage.getItem("qgems.journey.mode"); } catch (_) {}
    this.setMode(MODES.some(([k]) => k === saved) ? saved : "automatic", { quiet: true });
  }
  setMode(mode, { quiet = false } = {}) {
    this.input.mode = mode; this.input.touch();
    this.onNeedCamera?.(mode === "gestures");   // the webcam + hand model run only in Gestures mode
    for (const b of this.tabs.querySelectorAll("button")) b.classList.toggle("is-on", b.dataset.mode === mode);
    try { localStorage.setItem("qgems.journey.mode", mode); } catch (_) {}
    const hint = {
      manual: "Scroll to explore",
      automatic: "Playing — scroll any time to take over",
      gestures: this.cameraStatus === "nocamera" || this.cameraStatus === "nomodel" ? "Camera unavailable — scroll to explore"
        : "Open hand to play · wave for next · pinch to select",
    }[mode];
    this.modeHint.textContent = hint;
    if (!quiet) { this.tabs.classList.add("show-hint"); clearTimeout(this._hintT); this._hintT = setTimeout(() => this.tabs.classList.remove("show-hint"), 3800); }
  }

  load(onProgress) { return this.engine.load(onProgress); }

  /** At rest: nobody driving, nothing gliding, scrolling or dissolving. The
   *  frame loop drops to 30 fps then (see main.js). */
  idle() {
    const inp = this.input, now = performance.now();
    if (!this.active || this.preview != null) return false;
    if (now - inp.lastInput < 1500 || inp.glide || Math.abs(inp.lenis.velocity) > 0.05) return false;
    if (this.hover.amount > 0.05 && now - this._hoverAt < 1200) return false;
    const smp = this.timeline.sample(inp.u);
    return smp.k >= 1;                                      // resting on a frame, not mid-move
  }

  /** Theatre.js: the descent, the cave morph, the hover lens and the camera become keyframeable against scroll. */
  bindMotion(motion) { this.motion = motion; motion.bindJourney(this.engine.authored, this.timeline.length); }

  activate() {
    if (this.active) return;
    this.active = true;
    const s = this.stage;
    this._saved = { scene: s.renderPass.scene, camera: s.renderPass.camera, tone: s.renderer.toneMapping, threshold: s.bloom.threshold, radius: s.bloom.radius, vignette: s.grade.uniforms.uVignette.value, grain: s.grade.uniforms.uGrain.value };
    s.renderPass.scene = this.engine.scene; s.renderPass.camera = this.engine.camera;
    s.renderer.toneMapping = THREE.NoToneMapping;          // the plates are finished photographs: show them as graded
    s.bloom.threshold = 0.9; s.bloom.radius = 0.55;
    s.grade.uniforms.uVignette.value = 0.26;
    s.grade.uniforms.uGrain.value = 0.012;                 // the plates are clean photographs: film grain only softens them
    this.hover.active = true;
    // flat photographic planes are cheap to draw: render at the display's full
    // density (capped at 2×) so plates and stones stay sharp on Retina screens
    this.density = 2;
    s.setResolution({ pixelRatio: this.density, maxPixels: MAX_PIXELS, msaa: 0 });
    // the journey never uses the timed liquid cut, whose idle frame copy
    // costs two full-screen passes a frame — switch it off while we're here
    s.fx.enabled = false; s.fx.setSize(1, 1);
    // the corundum's refraction is seen through a rough crystal: half
    // resolution is indistinguishable and a quarter of the cost
    this._transmissionScale = s.renderer.transmissionResolutionScale;
    s.renderer.transmissionResolutionScale = 0.5;
    this.engine.resize();
    this.input.enter(0);
    // rehearsal / screenshots: ?at=<frame id> opens resting on that frame;
    // ?at=<frame id>@0.4 opens 40 % of the way through the move INTO it
    const at = new URLSearchParams(location.search).get("at");
    const [id, frac] = (at || "").split("@");
    const k = id && this.timeline.keys.find((x) => x.id === id);
    if (k) { this.setMode("manual", { quiet: true }); this.show(frac != null ? k.moveStart + k.dur * Math.min(1, +frac) : (k.at + k.holdEnd) / 2); }
  }

  deactivate() {
    if (!this.active) return;
    this.active = false;
    const s = this.stage, v = this._saved;
    this._originsOff();
    s.renderPass.scene = v.scene; s.renderPass.camera = v.camera; s.renderer.toneMapping = v.tone;
    s.bloom.threshold = v.threshold; s.bloom.radius = v.radius; s.grade.uniforms.uVignette.value = v.vignette; s.grade.uniforms.uGrain.value = v.grain;
    this.hover.active = false; this.hover.enabled = false;
    s.fx.enabled = true;
    s.renderer.transmissionResolutionScale = this._transmissionScale ?? 1;
    s.setResolution(null);
    s.bloom.enabled = s.quality.bloom;
    this.input.exit();
  }

  /** choose a stone (tap, pinch-tap or a physical scan). Only the ruby is live. */
  select(key, { fromBirth = false } = {}) {
    const u = this.input.u, ks = this.timeline.keys;
    // on the hero frame (before the stone has started to rise) or back on it at the end
    const onHero = u < ks[1].moveStart + ks[1].dur * 0.1 || u > ks[ks.length - 1].moveStart + ks[ks.length - 1].dur * 0.9;
    if (!onHero) return false;
    const gem = GEMS.find((g) => g.key === key);
    if (!gem) return false;
    if (!gem.live) { if (!fromBirth) this.text.showNote(this.engine.gemScreen(key)); return true; }
    this.birth?.setOpen(false);
    if (u > ks[1].at) this.input.restart();            // from the end frame: the world is the same, start again
    // chosen → it rises → the descent → RUBY → its line types out. It answers
    // at once: skip the rest of the hero's hold (nothing moves there) and
    // leave at full speed
    this.input.goTo("rubyline", { duration: 5.4, from: ks[1].moveStart, snappy: true, lock: true });
    this.audio.cue("selected");
    return true;
  }

  update(dt, it) {
    if (!this.active) return;
    const input = this.input;
    // ---- pointer / hands → the journey. The mouse (a "virtual" hand) always
    // works; camera hands only in Gestures mode
    const hands = input.mode === "gestures";
    if (it && (it.virtual || hands)) {
      if (it.present) { this.engine.setPointer(it.cursor.x, it.cursor.y); this.hover.point(it.cursor.x, it.cursor.y); }
      if (it.click) { const g = this.engine.gemAt(it.click.x, it.click.y); if (g) this.select(g); else input.touch(); }
    }
    if (it && hands) {
      // a pinch-tap / poke on a link (the jewellery tiles, "See ruby in jewellery")
      // opens it, as a click would — mouse clicks reach links natively
      const tap = (!it.virtual && (it.click || it.poke)) || null;
      const hit = tap && document.elementFromPoint(tap.x * innerWidth, tap.y * innerHeight);
      const link = hit?.closest?.("#journey a[href]"), button = !link && hit?.closest?.("#journey button");
      if (link) { window.open(link.href, "_blank", "noopener"); input.touch(); }
      else if (button) { button.click(); input.touch(); }             // the birthstone months, the mode tabs
      else if (it.poke) { const g = this.engine.gemAt(it.poke.x, it.poke.y); if (g) this.select(g); else input.trigger(); }
      if (it.wave) input.step(it.wave > 0 ? 1 : -1);
      if (it.rotate?.active) { this.engine.addTurn(it.rotate.dx * 2); input.touch(); }
      // an open hand held towards the screen reveals: the journey plays forward
      if (it.present && !it.virtual && it.mode === "wave" && it.label === "palm") { this._holdOpen += dt; if (this._holdOpen > 0.8) input.reveal(dt); }
      else this._holdOpen = 0;
    } else this._holdOpen = 0;
    input.update();
    this.hover.update(dt);

    const u = this.preview ?? input.u;
    this.motion?.scrub(u);                  // Lenis scroll is the Theatre playhead
    const smp = this.timeline.sample(u);
    this.engine.scrollU = u; this.engine.scrollVel = input.lenis.velocity || 0;   // (the world's scroll-driven drift + inertia)
    this.engine.update(dt, smp);
    this._origins(smp, dt);
    this.text.update(smp.state, smp, dt, this.engine);
    if (this.text.corWordState) this.engine.corundumTitle.update(this.text.corWordState, this.engine.layout);
    if (this.text.sealState) this.engine.seal.update(this.text.sealState, this.engine.layout);
    // the birthstone finder lives on the hero with the footer; while it is open
    // the footer steps aside and auto-play waits
    const tf = smp.state["t.foot"], shown = tf <= 1 ? tf : Math.max(0, 2 - tf);   // (0 → 1 shown → 2 gone)
    this._birthV += (shown - this._birthV) * (1 - Math.exp(-dt * 5));
    const bv = this._birthV >= 0.999 ? 1 : this._birthV;
    this.birth.update(bv);
    this.text.footHold = this.birth.open ? 1 : 0;
    this.input.hold = this.birth.open || this.birth.busy;
    this.engine.bgBlur = this.birth.open || this.birth.busy;

    // arrive at a frame going forward → sound cue; depth → the bed's filter
    const i = this.timeline.nearestKey(u);
    if (i > this.lastKey) this.audio.cue(this.timeline.keys[i].id);
    this.lastKey = i;
    const y = smp.state["cam.y"];
    this.audio.setDepth(y < 0 ? -y / -SETS.origin.y : 0);

    const idleNow = this.idle();
    this.restFor = idleNow ? (this.restFor || 0) + dt : 0;

    // keep it smooth: step down to 1.5× if the machine can't hold ~45 fps at
    // full density, step back up when there's headroom. Measured only while
    // something moves — at rest the loop runs at 30 fps on purpose
    if (!idleNow) { this._busyT = (this._busyT || 0) + dt; this._busyN = (this._busyN || 0) + 1; }
    if (this._busyT > 3) {
      const fps = this._busyN / this._busyT, now = performance.now();
      this._busyT = 0; this._busyN = 0;
      const want = fps < 45 ? 1.5 : fps > 57 ? 2 : this.density;
      if (want !== this.density && now > (this._densityAt || 0)) this._wantDensity = want;
    }
    // …but only ever switched while at rest: resizing the canvas mid-move
    // hitched a frame, right in the heaviest moments (the ruby → corundum)
    if (this._wantDensity && idleNow) {
      const want = this._wantDensity; this._wantDensity = 0;
      this.density = want; this._densityAt = performance.now() + 8000;
      // a lighter refraction pass (resolution, not the material: switching its
      // transmission off recompiles the shader — a long freeze)
      this.stage.renderer.transmissionResolutionScale = want < 2 ? 0.33 : 0.5;
      this.stage.setResolution({ pixelRatio: want, maxPixels: MAX_PIXELS, msaa: 0 });
      this.engine.resize();
    }

    // bloom follows the light: the flash of the cut, the finished stone
    const bloom = 0.16 + smp.state["core.flash"] * 0.5 + smp.state["core.op"] * 0.08 + (smp.state.veil || 0) * 0.35;
    this.stage.setMood({ quiet: 0, exposure: 1, pool: 0, haze: 0, particles: 0, bloom });
    // bloom is several full-screen passes: only run it when there is light to bloom
    // (the flash of the cut, the finished stone, the veil of the descent)
    this.stage.bloom.enabled = bloom > 0.19 || this.stage.bloom.strength > 0.19;
  }

  // ---------------------------------------------------------------- origins
  // "The earth within" (src/origins/OriginsV2.js) — its own scene, rendered
  // instead of the journey's while the o2 channel is between 0 and 1. The
  // ruby (the journey's corundum model) is handed over and back; the
  // journey's cave is rendered into a texture each frame it is needed and
  // shown behind the ruby, framed as the journey frames it, so the handover
  // is invisible. Loaded once the corundum model is ready. Palette: ?palette=
  _originsLoad() {
    if (this._o2Loading || !this.engine.corundum) return;
    this._o2Loading = true;
    const palette = new URLSearchParams(location.search).get("palette") || "graphite";
    const o2 = new OriginsV2(this.stage.renderer, { palette, linear: true });
    o2.load({ ruby: this.engine.corundum, env: this.engine.scene.environment }).then(() => {
      this.o2 = o2;
      this.o2Overlay = new OriginsOverlay(document.getElementById("journey"), o2.origins);
      this.o2Overlay.setVisible(false);
      this._originsResize(this.engine.layout);
    }).catch((err) => console.warn("[journey] origins V2 unavailable", err));
  }
  _originsResize(L) {
    if (!this.o2) return;
    if (L.vw && L.vh) this.o2.resize(L.vw, L.vh);
    const r = this.stage.renderer, size = r.getDrawingBufferSize(new THREE.Vector2());
    size.set(Math.max(1, size.x), Math.max(1, size.y));       // (a collapsed window still gets a target)
    if (!this._o2rt) this._o2rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
    else this._o2rt.setSize(size.x, size.y);
  }
  _origins(smp, dt) {
    if (!this.o2) { this._originsLoad(); return; }
    const p = smp.state.o2 ?? 0, on = p > 0.0005 && p < 0.9995;
    const s = this.stage, model = this.engine.corundum.mesh, E = this.engine;
    if (!on) { this._originsOff(); return; }
    // the journey's framing of the ruby, before it moves
    E.camera.updateMatrixWorld();
    const v = this._v || (this._v = new THREE.Vector3());
    v.copy(model.position).project(E.camera);
    const D = E.camera.position.z - model.position.z, h = model.scale.y * E.corundum.height;
    const frame = { nx: v.x, ny: v.y, ratio: D / Math.max(1e-6, h) };
    // its cave, rendered now exactly as the journey shows it — ruby, its glow
    // and all (the same ruby is then drawn over it, in place) — only while
    // the cave shows
    if (!this._o2rt) this._originsResize(E.layout);
    const needCave = (p < 0.25 || p > 0.84) && !!this._o2rt;
    if (needCave) {
      if (model.parent !== E.scene) E.scene.add(model);
      const r = s.renderer, prev = r.getRenderTarget();
      r.setRenderTarget(this._o2rt); r.render(E.scene, E.camera); r.setRenderTarget(prev);
    }
    if (this.o2.scene !== model.parent) this.o2.scene.add(model);
    this.o2.scene.environmentRotation.copy(E.scene.environmentRotation);
    this.o2.update(p, dt, { frame, backdrop: needCave ? this._o2rt.texture : null });
    s.renderPass.scene = this.o2.scene; s.renderPass.camera = this.o2.camera;
    this.o2Overlay.setVisible(true);
    this.o2Overlay.update(p, this.o2.project(E.layout.vw, E.layout.vh));
    this._o2on = true;
  }
  _originsOff() {
    if (!this._o2on) return;
    this._o2on = false;
    const model = this.engine.corundum?.mesh;
    if (model && model.parent !== this.engine.scene) this.engine.scene.add(model);
    this.stage.renderPass.scene = this.engine.scene; this.stage.renderPass.camera = this.engine.camera;
    this.o2Overlay?.setVisible(false);
  }

  /** rehearsal: show timeline position u without scrolling (null to release) */
  show(u) { this.preview = u; this.input.touch(); }

  /** for rehearsal: jump to frame i instantly (console: __gem.journey.jump(5)) */
  jump(i) {
    const k = this.timeline.keys[i]; if (!k) return;
    this.input.touch(); this.input.lenis.scrollTo(((k.at + k.holdEnd) / 2) * innerHeight * SCROLL.unit, { immediate: true, force: true });
  }
}
