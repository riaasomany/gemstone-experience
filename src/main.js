// =========================================================================
//  main.js — the installation. One continuous cinematic sequence driven by
//  five physical gestures (see Gestures.js):
//
//     🖐 wave = move through the collection     ☝👉 point + poke = touch
//     🤏 pinch = hold and turn the stone         👐 two hands = bring it closer
//     ✊ fist = unlock its story
//
//   IDLE / BROWSE ─poke─▶ SELECTED (explore) ─fist─▶ STORY (raw → structure → polished)
//                            │  point + poke on a floating label
//                            ├──▶ ORIGIN      earth → mineral → crystal → gemstone
//                            ├──▶ BIRTHSTONE  circular month dial
//                            ├──▶ FIND        six qualities → reveal
//                            └──▶ JEWELLERY   raw → craft → faceted → set in the ring
//
//  Only the gestures that make sense in a state are listened to. Waves in a
//  story move between chapters (right = next, left = back to the stone).
//  Everything returns to IDLE after inactivity.
// =========================================================================

import * as THREE from "three";
import { Stage } from "./Stage.js";
import { CameraRig } from "./CameraRig.js";
import { GemLibrary } from "./GemLibrary.js";
import { GemActor } from "./Gem.js";
import { Overlay } from "./Overlay.js";
import { Gestures } from "./Gestures.js";
import { Recognizer } from "./Recognizer.js";
import { Explore } from "./Explore.js";
import { Motion } from "./Motion.js";
import { Narrator } from "./Narrator.js";
import { RubyJourney } from "./journey/RubyJourney.js";
import { makeGraticule, makeSpherePoints, latLonToVec3 } from "./Geometry.js";
import { GEMS, GEM_BY_KEY, BIRTHSTONES, QUALITIES, INFO_ANCHORS, TIMING, GESTURE, DEV, EXPLORE } from "./config.js";
import { Tweens, Sequence, Ease, damp, clamp, lerp, viewport, wait } from "./utils.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);

class Experience {
  constructor() {
    this.stage = new Stage(document.getElementById("stage"));
    this.rig = new CameraRig(this.stage.camera);
    this.lib = new GemLibrary(this.stage);
    this.overlay = new Overlay(document.getElementById("ui"));
    this.gestures = new Gestures(document.getElementById("webcam"), {
      onStatus: (s) => { this.cameraStatus = s; if (this.journey) this.journey.cameraStatus = s; },
      onPresence: (p) => { if (p) this.lastActive = performance.now(); },
    });
    this.stage.onQualityChange = (q) => this.lib.setTransmissionAllowed(q.transmission);
    // "show a stone to the screen" → which stone is it. Detection method is
    // deferred/swappable (see Recognizer.js); the flow only needs the key.
    this.recognizer = new Recognizer(
      document.getElementById("webcam"),
      GEMS.map((g) => ({ key: g.key, colour: g.colour })),
      {
        onDetect: (key) => this.onScanDetect(key),
        onProgress: (p, key) => this.onScanProgress(p, key),
      }
    );
    this.voice = new Narrator({ muted: new URLSearchParams(location.search).has("mute") });
    // authored motion (Theatre.js) + scrollytelling (Lenis) — see Motion.js / Explore.js
    this.motion = new Motion();
    this.explore = new Explore(EXPLORE.beats, {
      onIntent: () => { if (this.state === "attract" && !this.busy) this.enterExplore(); },
    });
    this.exploreBeat = 0; this.scrub = null;
    // the front of the installation: the continuous Ruby journey (src/journey/).
    // The gesture-driven 3D collection below stays available (L, or ?classic).
    this.journey = new RubyJourney(this.stage);
    this.journey.bindMotion(this.motion);
    this.mode = "journey";

    this.state = "loading";
    this.actors = new Map();      // raw gemstone actors by key
    this.extras = [];             // temporary actors (cut stones, ring)
    this.hero = null;             // current gem definition
    this.heroActor = null;        // actor currently presented
    this.form = "raw";            // 'raw' | 'cut'
    this.seq = null;
    this.busy = false;
    this.lastActive = performance.now();
    this.zoom = 0; this.zoomBase = 0; this.zoomIdle = 0;
    this.clock = new THREE.Clock();
    this.cueIndex = 0; this.cueClock = 0;
    if (DEV.showDebug) document.body.classList.add("debug");
  }

  // ------------------------------------------------------------------ boot
  async boot() {
    const bar = document.getElementById("opening-progress");
    const classic = new URLSearchParams(location.search).has("classic");
    this.overlay.setAnchors(INFO_ANCHORS);
    this.overlay.setDial(BIRTHSTONES);
    this.overlay.setQualities(QUALITIES);
    this._bindKeys();
    // the camera + hand tracking are the heaviest thing on the page: they run
    // only in the classic gesture flow and in the journey's Gestures mode
    this.journey.onNeedCamera = (on) => { if (this.mode === "journey") this.setCamera(on); };
    this.setCamera(classic || this.journey.input.mode === "gestures");
    this.motion.init();      // non-blocking; defaults until/unless Theatre is loaded

    if (!classic) {
      // the journey's hero frame loads first; the collection loads behind it
      await this.journey.load((p) => { bar.style.width = (p * 100).toFixed(0) + "%"; });
      this.loop();
      this.toJourney();
      await new Promise((r) => setTimeout(r, 400));
      document.getElementById("opening").classList.add("is-done");
      // the classic 3D collection loads only if someone switches to it (L),
      // so its models and lighting never take memory on the journey
      return;
    }
    await this.loadClassic((p) => { bar.style.width = (p * 100).toFixed(0) + "%"; });
    this.loop();
    await new Promise((r) => setTimeout(r, 600));
    document.getElementById("opening").classList.add("is-done");
    this.mode = "classic";
    this.toAttract(true);
  }

  // the gesture-driven 3D collection (the lead's experience)
  loadClassic(onProgress) {
    if (this.classicReady) return this.classicReady;
    this.classicReady = (async () => {
      await this.lib.preload(GEMS, onProgress);
      for (const def of GEMS) {
        const group = await this.lib.load(def);
        const actor = new GemActor(group, this.stage);
        this.stage.scene.add(group);
        this.actors.set(def.key, actor);
      }
      this.lib.loadRing({ colour: GEMS[2].colour, ior: GEMS[2].ior }).catch(() => {});
      this.voice.load();
    })();
    return this.classicReady;
  }

  // ---------------------------------------------------------- JOURNEY / CLASSIC
  setCamera(on) {
    if (on) { this.gestures.start(); this.recognizer.start(); }
    else { this.gestures.stop(); this.recognizer.stop(); }
  }

  toJourney() {
    this.exitExplore();
    this.seq?.cancel(); this.busy = false; this.voice.stop();
    this.clearExtras?.();
    this.state = "journey"; this.mode = "journey";
    this.updateState = null;
    this.recognizer?.arm();            // a stone shown to the camera picks it on the hero frame
    this.gestures.wheelEnabled = false; // the wheel scrolls the journey
    this.setCamera(this.journey.input.mode === "gestures");
    this.journey.activate();
  }
  async toClassic() {
    if (this.mode === "classic") return;
    this.journey.deactivate();
    this.mode = "classic";
    this.gestures.wheelEnabled = true;
    this.setCamera(true);
    this.state = "loading";
    await this.loadClassic();
    this.toAttract(false);
  }

  // ------------------------------------------------------------------ loop
  loop() {
    this.frames = 0; this.lastFrameAt = performance.now(); this.stepError = null; this.fallbackLoop = false;
    const tick = () => {
      this.frames++; this.lastFrameAt = performance.now();
      this.explore.raf(performance.now());   // Lenis rides this loop — no second rAF
      this.journey.input.raf(performance.now());
      // frame budget (heat): never more than 60 fps — a 120 Hz ProMotion panel
      // would otherwise render every frame twice; when the journey is at rest
      // (nobody scrolling, nothing gliding or dissolving) 30 fps — half the work
      const since = performance.now() - (this._lastStepAt || 0);
      let gap = 13;                                                  // ≈ 60 fps on 60 and 120 Hz panels
      if (this.mode === "journey" && this.journey.idle()) gap = 29;        // (30 at rest — lower and the drifting world judders)
      if (since < gap) return;
      this._lastStepAt = performance.now();
      let raw = this.clock.getDelta();
      if (raw <= 0 && this.frames > 5) raw = 1 / 60;      // a clock that stops must not freeze the stone
      this.stage.rawDt = raw;
      const s0 = performance.now();
      try { this.step(Math.min(0.05, raw)); this.stepMs = this.stepMs ? this.stepMs * 0.9 + (performance.now() - s0) * 0.1 : performance.now() - s0; }
      catch (err) {
        // never let one bad frame kill the installation; report it once
        if (!this.stepError) { this.stepError = err; console.error("[gemstone] frame error", err); document.body.classList.add("debug"); this.overlay.setDebug(`frame error: ${err?.message || err}`); }
      }
    };
    const frame = () => { requestAnimationFrame(frame); if (this.fallbackLoop) { this.fallbackLoop = false; return; } tick(); };   // rAF back → hand control back to it
    frame();
    // watchdog: if animation frames stop while the page is visible, a
    // plain timer takes over so the installation keeps running
    setInterval(() => {
      const silent = performance.now() - this.lastFrameAt;
      // (only for a focused, visible page — a covered window or a background
      // pane also stops animation frames, and must then stop rendering, not
      // carry on on a timer and heat the machine)
      if (!this.fallbackLoop && silent > 700 && document.visibilityState === "visible" && document.hasFocus()) {
        this.fallbackLoop = true;
        console.warn("[gemstone] animation frames stalled while visible — switching to a timer loop", this.diag());
        const timer = () => { if (!this.fallbackLoop) return; if (document.hidden || !document.hasFocus()) { this.fallbackLoop = false; return; } tick(); setTimeout(timer, 16); };
        timer();
      }
      if (DEV.showDebug && this.frames < 3) { document.body.classList.add("debug"); this.overlay.setDebug(JSON.stringify(this.diag(), null, 1)); }
    }, 500);
    if (DEV.showDebug) setInterval(() => this.telemetry(), 3000);
  }

  // ?debug telemetry: posts the health report and a small frame capture to
  // the local server (.shots/diag.json, .shots/live.jpg) so a remote
  // session can see what this display sees.
  telemetry() {
    try {
      const o = document.getElementById("opening"), hl = document.querySelector(".headline");
      const c0 = this.stage.canvas, cs = getComputedStyle(c0), rect = c0.getBoundingClientRect();
      const stack = document.elementsFromPoint(innerWidth / 2, innerHeight / 2).map((e) => `${e.tagName}#${e.id}.${e.className} z=${getComputedStyle(e).zIndex} bg=${getComputedStyle(e).backgroundColor} op=${getComputedStyle(e).opacity} vis=${getComputedStyle(e).visibility}`);
      const it = this.gestures.intent;
      const bs = getComputedStyle(document.body), hs = getComputedStyle(document.documentElement), br = document.body.getBoundingClientRect();
      const layout = { bodyRect: [br.x, br.y, br.width, br.height], bodyDisplay: bs.display, bodySize: [bs.width, bs.height], bodyMargin: bs.margin, bodyPosition: bs.position, bodyTransform: bs.transform, bodyStyleAttr: document.body.getAttribute("style"), bodyAttrs: [...document.body.attributes].map((a) => a.name), htmlDisplay: hs.display, htmlSize: [hs.width, hs.height], htmlStyleAttr: document.documentElement.getAttribute("style"), htmlClass: document.documentElement.className, sheets: [...document.styleSheets].map((ss) => ss.href || ("inline:" + (ss.ownerNode?.id || ss.ownerNode?.tagName))), uiRect: document.getElementById("ui").getBoundingClientRect().toJSON(), openingRect: document.getElementById("opening").getBoundingClientRect().toJSON() };
      const d = { ...this.diag(), layout, at: new Date().toISOString(), canvasRect: [rect.x, rect.y, rect.width, rect.height], canvasCss: [cs.display, cs.opacity, cs.visibility, cs.position, cs.zIndex, cs.transform, cs.filter], canvasIsRendererDom: c0 === this.stage.renderer.domElement, canvasAttr: [c0.width, c0.height], stack, hand: { present: it.present, label: it.label, count: it.handCount, mode: it.mode }, cue: document.querySelector(".cue")?.textContent, debugText: document.querySelector("#ui .debug-readout")?.textContent, bodyClass: document.body.className, bodyBg: getComputedStyle(document.body).backgroundColor, htmlBg: getComputedStyle(document.documentElement).backgroundColor, docSize: [document.documentElement.clientWidth, document.documentElement.clientHeight], scroll: [scrollX, scrollY], opening: o.className, openingOpacity: getComputedStyle(o).opacity, headline: hl.className, headlineText: hl.textContent, headlineOpacity: getComputedStyle(hl).opacity, fonts: document.fonts.status, bodyChildren: [...document.body.children].map((e) => e.tagName + "#" + e.id), dpr: devicePixelRatio, ua: navigator.userAgent, hasFocus: document.hasFocus(), stalledFrames: this.frames };
      d.href = location.href; d.tab = this.tabId || (this.tabId = Math.random().toString(36).slice(2, 8));
      // where does the frame go? CPU step time vs a synchronous GPU-bound render
      d.stepMs = +(this.stepMs || 0).toFixed(1); d.rawDtMs = +((this.stage.rawDt || 0) * 1000).toFixed(1);
      const gl = this.stage.renderer.getContext(); const px = new Uint8Array(4); const t0 = performance.now();
      for (let i = 0; i < 4; i++) { this.stage.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      d.gpuFrameMs = +((performance.now() - t0) / 4).toFixed(1);
      d.buffer = this.stage.renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(); d.pixelRatio = this.stage.renderer.getPixelRatio(); d.screen = [screen.width, screen.height];
      d.info = { calls: this.stage.renderer.info.render.calls, tris: this.stage.renderer.info.render.triangles, textures: this.stage.renderer.info.memory.textures, geometries: this.stage.renderer.info.memory.geometries };
      fetch("/__diag?tab=" + d.tab, { method: "POST", body: JSON.stringify(d, null, 1) }).catch(() => {});
      const src = this.stage.canvas; this.stage.render();
      const c = document.createElement("canvas"); c.width = 480; c.height = Math.max(1, Math.round(480 * src.height / Math.max(1, src.width)));
      c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
      fetch("/__shot?name=live", { method: "POST", body: c.toDataURL("image/jpeg", 0.8) }).catch(() => {});
    } catch (err) { fetch("/__diag", { method: "POST", body: JSON.stringify({ telemetryError: String(err) }) }).catch(() => {}); }
  }

  // Quick health report: paste `__gem.diag()` into the console.
  diag() {
    const gl = this.stage.renderer.getContext();
    return {
      state: this.state, frames: this.frames, fallbackLoop: this.fallbackLoop, sinceLastFrameMs: Math.round(performance.now() - this.lastFrameAt), stageTime: +this.stage.time.toFixed(2),
      visibility: document.visibilityState, viewport: [innerWidth, innerHeight], buffer: this.stage.renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),
      contextLost: gl.isContextLost(), tier: this.stage.tier, camera: this.cameraStatus, tracking: this.gestures.delegate, workerError: this.gestures.workerError || null, workerStartMs: this.gestures.workerStartMs || null, detectMs: +this.gestures.detectMs.toFixed(1), detectHz: this.gestures.detectHz, stepError: this.stepError ? String(this.stepError?.stack || this.stepError) : null,
    };
  }

  // One simulation + render step. Exposed so the installation can be
  // rehearsed deterministically (window.__gem.step(1/60)).
  step(dt, render = true) {
    Tweens.update(dt);
    this.gestures.update(dt);
    const it = this.gestures.intent;
    if (it.present) this.lastActive = performance.now();

    // the hand in world space, for the dust
    if (it.present) {
      this.stage.unproject(it.cursor.x, it.cursor.y, 0.6, this.stage.hand.world);
      this.stage.hand.strength = damp(this.stage.hand.strength, it.mode === "wave" ? 1 : 0.4, 3, dt);
    } else this.stage.hand.strength = damp(this.stage.hand.strength, 0, 1.5, dt);

    const mv = this.motion.values;
    this.stage.fx.setParams({ distortion: mv.distortion, edge: mv.edgeGlow, split: mv.split });
    if (this.mode === "journey") {
      this.journey.update(dt, it);
      this.stage.update(dt);
      if (render) this.stage.render();
      this.overlay.updateCursor(it, true);
      return;
    }
    if (this.explore.active) this.updateExplore(dt);
    this.updateState?.(dt, it);
    this.checkInactivity();

    for (const a of this.actors.values()) a.update(dt);
    for (const a of this.extras) a.update(dt);
    this.rig.update(dt);
    this.stage.update(dt);
    if (render) this.stage.render();
    this.overlay.updateCursor(it, true);
    if (DEV.showDebug) this.overlay.setDebug(`${this.state}  ${this.form}\nfps ${(this.stage.fps || 0).toFixed(0)}  tier ${this.stage.tier}  cam ${this.cameraStatus || "…"}\nhands ${it.handCount}  ${it.label}  mode ${it.mode}${it.aimStable ? " · aimed" : ""}  zoom ${this.zoom.toFixed(2)}\ntracking ${this.gestures.delegate || "—"}  ${this.gestures.detectHz} Hz  ${this.gestures.detectMs.toFixed(0)} ms/frame`);
  }

  checkInactivity() {
    if (this.mode === "journey") return;   // the journey has its own auto-play
    const idle = performance.now() - this.lastActive;
    if (this.state !== "attract" && !this.busy && idle > (this.state === "present" ? TIMING.presentIdleDwell : TIMING.attractReturn)) this.toAttract();
    else if (this.explore.active && this.state === "attract" && idle > TIMING.attractReturn) this.exitExplore();
  }

  // ------------------------------------------------------------- helpers
  newSequence() { this.seq?.cancel(); this.seq = new Sequence(); return this.seq; }
  async run(fn) {
    const seq = this.newSequence();
    this.busy = true;
    try { await fn(seq); } catch (e) { if (e?.message !== "cancelled") console.error(e); }
    if (seq === this.seq) this.busy = false;
  }
  screenDist(ax, ay, bx, by) { const asp = viewport().aspect; return Math.hypot((ax - bx) * asp, ay - by); }
  heroShot(fill = 0.6, y = 0.05) {
    const d = this.rig.fitDistance(1.0, fill);
    return { pos: V(0, y + 0.12, d), look: V(0, y - 0.1, 0), fov: 32 };
  }
  hideOthers(exceptKey) {
    for (const [k, a] of this.actors) {
      if (k === exceptKey) continue;
      a.setScale(0);
      wait(2600).then(() => { if (a.scaleSpring.target === 0) a.setVisible(false); });
    }
  }
  clearExtras() {
    for (const a of this.extras) this.stage.scene.remove(a.group);
    this.extras.length = 0;
    if (this.lattice) { this.stage.scene.remove(this.lattice); this.lattice = null; }
    if (this.globe) { this.stage.scene.remove(this.globe); this.globe = null; }
    if (this.edges) { this.stage.scene.remove(this.edges); this.edges = null; }
  }
  spawnCut(spec, radius = 0.86) {
    const g = this.lib.makeCutGem(spec, radius);
    const a = new GemActor(g, this.stage);
    a.setScale(0, true); a.setOpacity(1);
    this.stage.scene.add(g);
    this.extras.push(a);
    return a;
  }
  // Mixes in display (sRGB) space — a linear lerp toward black reads far
  // too bright for a near-black room.
  envFromColour(hex) {
    const ch = (h, i) => (h >> (16 - 8 * i)) & 255;
    const mix = (k, target) => { let out = 0; for (let i = 0; i < 3; i++) out = (out << 8) | Math.round(ch(hex, i) * (1 - k) + ch(target, i) * k); return out; };
    return { haze: mix(0.9, 0x0a0a0a), pool: mix(0.8, 0x0a0a0a), key: 0xfff1e0, rim: mix(0.35, 0xffffff), particle: mix(0.45, 0xffffff), fog: mix(0.95, 0x000000) };
  }

  // ---- medallions ---------------------------------------------------------
  // Images for the four panels: origin (crop of the canyon plate, or
  // assets/medallions/<gem>-origin.jpg if present), composition (rendered
  // crystal lattice + cut), birth month (constellation), jewellery (the ring).
  async medallions(def) {
    this._meds = this._meds || {};
    if (this._meds[def.key]) return this._meds[def.key];
    const meds = { origin: { image: "assets/backdrop/canyon.jpg", crop: def.originCrop || "50% 40%" }, composition: {}, birth: {}, jewellery: {} };
    try { const r = await fetch(`assets/medallions/${def.key}-origin.jpg`, { method: "HEAD" }); if (r.ok) meds.origin = { image: `assets/medallions/${def.key}-origin.jpg` }; } catch (_) {}
    try {
      const cut = this.lib.makeCutGem({ colour: def.colour, ior: def.ior, dispersion: def.dispersion }, 0.6);
      const lattice = this.lib.makeLatticeObject(def.colour); lattice.userData.lineMat.opacity = 0.55; lattice.userData.ptMat.opacity = 0.9; lattice.scale.setScalar(1.0);
      const g = new THREE.Group(); g.add(cut, lattice); g.rotation.set(0.3, -0.4, 0);
      meds.composition.image = this.stage.renderThumb(g, { fill: 0.9, view: [0.2, 0.25, 1] });
    } catch (err) { console.warn("composition medallion", err); }
    try {
      const ring = await this.lib.loadRing({ colour: def.colour, ior: def.ior, dispersion: def.dispersion });
      ring.rotation.set(0.9, 0.35, 0);
      meds.jewellery.image = this.stage.renderThumb(ring, { fill: 0.95, view: [0.1, 0.75, 1] });
    } catch (err) { console.warn("jewellery medallion", err); }
    meds.birth.svg = this.constellationSVG(def);
    this._meds[def.key] = meds;
    return meds;
  }
  constellationSVG(def) {
    let a = (def.monthIndex + 1) * 7919;
    const rnd = () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
    const stars = Array.from({ length: 11 }, () => ({ x: 18 + rnd() * 64, y: 16 + rnd() * 58, r: 0.5 + rnd() * 1.2 }));
    const main = stars.slice(0, 4).sort((p, q) => p.x - q.x);
    const lines = main.slice(1).map((p, i) => `<line x1="${main[i].x}" y1="${main[i].y}" x2="${p.x}" y2="${p.y}"/>`).join("");
    const dots = stars.map((p, i) => `<circle cx="${p.x}" cy="${p.y}" r="${i < 4 ? 1.5 : p.r}" class="${i < 4 ? "main" : ""}"/>`).join("");
    const c = "#" + def.colour.toString(16).padStart(6, "0");
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="cg${def.key}" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="${c}" stop-opacity="0.35"/><stop offset="1" stop-color="#04060a" stop-opacity="1"/></radialGradient></defs><rect width="100" height="100" fill="url(#cg${def.key})"/><g stroke="rgba(242,236,226,0.55)" stroke-width="0.4">${lines}</g><g fill="rgba(242,236,226,0.9)">${dots}</g><text x="50" y="88" text-anchor="middle" font-family="Inter, Helvetica, sans-serif" font-size="4.2" letter-spacing="1.6" fill="rgba(242,236,226,0.7)">${def.month.toUpperCase()}</text></svg>`;
  }

  // ---- gesture → physics -------------------------------------------------
  // 🤏 pinch: the stone is held and turned. Deltas feed angular velocity;
  // the actor adds inertia and settles. Never snaps to the hand.
  applyRotate(it, actor) {
    if (it.rotate.active) {
      actor.rotateBy(it.rotate.dx, it.rotate.dy);
      this.rig.tHandOffset.set((it.cursor.x - 0.5) * 0.12, -(it.cursor.y - 0.5) * 0.07, 0);
    } else this.rig.tHandOffset.set(0, 0, 0);
  }
  // 👐 two hands: change in the distance between the hands → zoom (0..1).
  // The level holds after the hands leave and relaxes slowly back.
  applyZoom(it, dt) {
    if (it.zoom.active) {
      if (!this.zoomActive) { this.zoomActive = true; this.zoomBase = this.zoom; }
      this.zoomTarget = clamp(this.zoomBase + it.zoom.delta * GESTURE.zoomGain, 0, 1);
      this.zoomIdle = 0;
    } else {
      this.zoomActive = false;
      this.zoomIdle += dt;
      if (this.zoomIdle > 8) this.zoomTarget = damp(this.zoomTarget ?? 0, 0, 0.12, dt);
    }
    if (it.wheelZoom) { this.zoomTarget = clamp((this.zoomTarget ?? 0) + it.wheelZoom, 0, 1); it.wheelZoom = 0; this.zoomIdle = 0; }
    this.zoom = damp(this.zoom, this.zoomTarget ?? 0, 2.2, dt);
    return this.zoom;
  }
  resetZoom() { this.zoom = 0; this.zoomTarget = 0; this.zoomBase = 0; this.zoomActive = false; this.zoomIdle = 0; }
  // ☝ aim over a set of screen targets → index of the acquired one (or -1)
  acquire(it, targets, radius) {
    if (!it.present || !(it.aiming || it.label === "pinch")) return -1;
    let hit = -1, hitD = radius;
    targets.forEach(([x, y], i) => { const d = this.screenDist(x, y, it.cursor.x, it.cursor.y); if (d < hitD) { hitD = d; hit = i; } });
    return hit;
  }
  // 👉 poke on the acquired target → index (or -1). One poke, one action.
  poked(it, targets, radius) {
    const at = it.poke || it.click;
    if (!at) return -1;
    let hit = -1, hitD = radius;
    targets.forEach(([x, y], i) => { const d = this.screenDist(x, y, at.x, at.y); if (d < hitD) { hitD = d; hit = i; } });
    return hit;
  }
  pulse(actor) { actor.scaleSpring.vel += 1.6; this.stage.triggerSweep(); }

  // ============================================================ IDLE / BROWSE
  toAttract(immediate = false, opts = {}) {
    if (!opts.keepExplore) this.exitExplore();
    if (!immediate) this.cut();
    this.state = "attract";
    this.form = "raw";
    this.newSequence(); this.busy = false;
    this.clearExtras(); this.resetZoom(); this.voice.stop();
    this.overlay.heroTo(null); this.overlay.hideCaption(); this.overlay.hideNote(); this.overlay.cueTo(null);
    this.overlay.showAnchors(false); this.overlay.showPanels(false); this.overlay.showDial(false); this.overlay.showQualities(false);
    this.overlay.caption.classList.remove("is-top");
    this.overlay.setHeroCompact(false);
    this.stage.setEnvironment({ haze: 0x141215, pool: 0x1f1a20, key: 0xfff1e0, rim: 0xc9d4ff, particle: 0xe6dccb, fog: 0x080709 }, immediate ? 0.01 : 3);
    this.stage.setMood({ quiet: 0.1, exposure: 1.0, pool: 0.8, haze: 0.7, particles: 0.3, bloom: 0.24 });

    this.recognizer?.arm();   // listen for a physical stone only while attracting
    this.browseFocus = 1; this.browseHit = -1; this.browseHandSeen = false;
    GEMS.forEach((def, i) => {
      const a = this.actors.get(def.key);
      a.setVisible(true); a.setOpacity(1);
      a.paused = false; a.idleSpin = 0.09 + i * 0.02; a.release();
      a.group.quaternion.identity();
    });
    this.layoutBrowse(immediate);
    const portrait = viewport().portrait;
    const d = this.rig.fitDistance(portrait ? 3.4 : 3.7, 1.18);
    const shot = { pos: V(0, 0.15, d), look: V(0, -0.05, 0), fov: 32 };
    if (immediate) this.rig.snap(shot); else this.rig.moveTo({ ...shot, duration: 4 });
    this.rig.breath = 1;

    // headline loop while nobody is browsing
    const lines = ["Every gemstone <em>has a story.</em>", "<em>Discover</em> yours.", "<em>Scroll</em> to explore."];
    let i = 0;
    const seq = this.seq;
    (async () => {
      try {
        await seq.wait(immediate ? 900 : 2200);
        while (seq.alive) { if (!this.browseHandSeen) await this.overlay.headlineTo(lines[i % lines.length]); i++; await seq.wait(TIMING.attractLoop); }
      } catch (_) {}
    })();
    this.updateState = (dt, it) => this.updateBrowse(dt, it);
  }

  // The three stones sit in a row; the focused one is centred and a touch
  // larger. A wave slides the row by one stone.
  layoutBrowse(immediate = false) {
    const portrait = viewport().portrait;
    const gap = portrait ? 2.0 : 2.45;
    GEMS.forEach((def, i) => {
      const a = this.actors.get(def.key);
      const o = (i - this.browseFocus) * gap;
      a.setHome(portrait ? V(0, -o, 0) : V(o, 0, 0), immediate);
      const focused = i === this.browseFocus, hit = i === this.browseHit;
      a.setScale(hit ? 1.12 : focused ? 1.0 : 0.82, immediate);
    });
  }

  updateBrowse(dt, it) {
    if (!it.present) {
      if (this.browseHit >= 0) { this.browseHit = -1; this.layoutBrowse(); }
      if (this.browseHandSeen && performance.now() - this.lastActive > 4000) { this.browseHandSeen = false; this.overlay.cueTo(null); }
      this.stage.setMood({ quiet: 0.1, exposure: 1.0, pool: 0.8, haze: 0.7, particles: 0.3, bloom: 0.24 });
      return;
    }
    if (!this.browseHandSeen) { this.browseHandSeen = true; this.overlay.hideHeadline(); this.overlay.cueTo("Wave to browse · point and poke, or pinch, to choose"); this.voice.say("welcome"); }
    this.stage.setMood({ quiet: 0, exposure: 1.05, pool: 0.95, haze: 0.75, particles: 0.34, bloom: 0.27 });

    // 🖐 wave → slide the collection (one wave, one stone)
    if (it.wave) {
      const next = clamp(this.browseFocus + it.wave, 0, GEMS.length - 1);
      if (next !== this.browseFocus) { this.browseFocus = next; this.browseHit = -1; this.layoutBrowse(); this.stage.triggerSweep(); }
    }

    // ☝ point → the stone under the fingertip leans forward · 👉 poke → chosen
    const targets = GEMS.map((def) => { const p = this.stage.project(this.actors.get(def.key).group.position); return [p.x, p.y]; });
    const hit = this.acquire(it, targets, 0.13);
    if (hit !== this.browseHit) {
      this.browseHit = hit; this.layoutBrowse();
      this.overlay.cueTo(hit >= 0 ? "Poke or pinch to choose" : "Wave to browse · point and poke, or pinch, to choose");
    }
    const chosen = this.poked(it, targets, 0.15);
    if (chosen >= 0) { this.pulse(this.actors.get(GEMS[chosen].key)); this.toPresent(GEMS[chosen]); }
  }

  // ------------------------------------------------ CUTS (liquid dissolve)
  // Every change of moment dissolves through LiquidTransition: the last frame
  // of the old moment is frozen and the new one rises through it. In Explore
  // mode the scroll owns the dissolve instead (see updateExplore).
  cut(tint = 0xe6d3b0) {
    if (this.explore?.active) return;
    this.stage.fx.start({ duration: this.motion.values.cutDuration, tint });
  }

  // --------------------------------------------- EXPLORE (scrollytelling)
  enterExplore() {
    if (this.explore.active) return;
    this.explore.enter();
    this.gestures.wheelEnabled = false;   // the wheel scrolls the story instead of zooming
    this.exploreBeat = 0; this.scrub = null;
    this.lastActive = performance.now();
  }
  exitExplore() {
    if (!this.explore?.active) return;
    if (this.scrub) { this.stage.fx.release(); this.scrub = null; }
    this.explore.exit();
    this.gestures.wheelEnabled = true;
  }
  beatColour(i) {
    const b = EXPLORE.beats[i];
    return b?.gem ? GEM_BY_KEY[b.gem].colour : 0xe6d3b0;
  }
  // Put the live stage into beat i (the same entry points gestures and scans use).
  applyBeat(i) {
    const b = EXPLORE.beats[i];
    this.exploreBeat = i;
    this.explore.setActive(i);
    if (!b || b.state === "attract") return this.toAttract(false, { keepExplore: true });
    const def = GEM_BY_KEY[b.gem];
    if (b.state === "present") return this.toPresent(def);
    // chapters start from their stone, raw
    if (this.hero !== def || this.form !== "raw" || !["present", "story"].includes(this.state)) this.toPresent(def);
    ({ story: () => this.toStory(), origin: () => this.toOrigin(), birthstone: () => this.toBirthstone(),
       find: () => this.toFind(), jewellery: () => this.toJewellery() })[b.state]?.();
  }

  // Scroll → beats. Each beat rests for `hold` of the span on either side; in
  // between, scroll scrubs the liquid dissolve itself: the moment being left
  // is frozen and the next one is already live underneath. Scroll back and it
  // reverses; reverse all the way and the original moment returns.
  updateExplore(dt) {
    const beats = EXPLORE.beats, n = beats.length, mv = this.motion.values;
    const gp = clamp(this.explore.progress, 0, n - 1);
    const vel = this.explore.velocity;
    if (Math.abs(vel) > 0.05) this.lastActive = performance.now();
    const pair = Math.min(n - 2, Math.floor(gp)), local = gp - pair;
    const h = clamp(mv.hold, 0, 0.45);
    const x = clamp((local - h) / Math.max(1e-3, 1 - 2 * h), 0, 1);
    const tr = x * x * (3 - 2 * x);
    const fx = this.stage.fx;

    if (tr > 0 && tr < 1) {
      // flung straight from one transition window into another: drop the old
      // scrub; hold() re-freezes what is on screen, so the new one starts clean
      if (this.scrub && this.scrub.pair !== pair) this.scrub = null;
      if (!this.scrub) {
        const from = this.exploreBeat === pair + 1 ? pair + 1 : pair;
        const to = from === pair ? pair + 1 : pair;
        fx.hold(this.beatColour(to));
        this.applyBeat(to);
        this.scrub = { from, to, pair };
      }
      const forward = this.scrub.from === this.scrub.pair;
      fx.scrub(forward ? tr : 1 - tr, forward ? 1 : -1);
    } else {
      const target = tr >= 1 ? pair + 1 : pair;
      if (this.scrub) {
        const s = this.scrub; this.scrub = null;
        if (target === s.to) fx.release();                   // finished: the new moment is live
        else { this.applyBeat(target); fx.start({ duration: 0.8, tint: this.beatColour(target) }); } // scrolled back out
      } else if (target !== this.exploreBeat) {
        // flung across a whole transition in one frame → a timed cut instead
        fx.start({ duration: mv.cutDuration * 0.7, tint: this.beatColour(target) });
        this.applyBeat(target);
      }
    }

    // between cuts, scroll turns the stone (GemActor carries the inertia)
    if (!this.scrub && this.state !== "attract" && this.heroActor && Math.abs(vel) > 0.01) {
      this.heroActor.rotateBy((vel / innerWidth) * 0.6 * mv.scrollSpin, 0);
    }
  }

  // ---------------------------------------------------- SCAN (physical stone)
  // A stone recognised by the camera lands in exactly the same place a poke or
  // a key does: toPresent(). Only the entry differs.
  onScanProgress(p, key) {
    if (this.mode === "journey") return;
    if (this.state !== "attract" || !key) return;
    if (p >= 0.5) { this.overlay.hideHeadline(); this.overlay.cueTo("Reading the stone…"); }
  }
  async onScanDetect(key) {
    if (this.mode === "journey") { this.journey.select(key); return; }
    if (this.busy || this.state !== "attract") return;
    this.exitExplore();
    const def = GEM_BY_KEY[key];
    if (!def) return;
    const idx = GEMS.findIndex((g) => g.key === key);
    if (idx >= 0) { this.browseFocus = idx; this.browseHit = idx; this.layoutBrowse(); }
    this.pulse(this.actors.get(key));
    this.stage.triggerSweep();
    this.overlay.hideHeadline();
    this.overlay.cueTo(def.name);
    await wait(750);
    if (this.state === "attract") this.toPresent(def, { scan: true });
  }

  // ================================================================ SELECTED
  async toPresent(def, opts = {}) {
    const fromAttract = this.state === "attract";
    if (!opts.keepExtras && !opts.noCut) this.cut(def.colour);
    this.recognizer?.disarm();   // stop scanning once we're inside a stone
    this.state = "present";
    this.hero = def;
    this.newSequence(); this.busy = true;
    this.overlay.hideHeadline(); this.overlay.hideCaption(); this.overlay.hideNote(); this.overlay.cueTo(null);
    this.overlay.showDial(false); this.overlay.showQualities(false);
    this.overlay.caption.classList.remove("is-top");
    this.overlay.setAccent(def.colour);
    this.overlay.setHeroCompact(false);
    this.stage.setEnvironment(def.env, 3);
    this.stage.setMood({ quiet: 0, exposure: 1.08, pool: 0.8, haze: 0.6, particles: 0.32, bloom: 0.34 });
    this.resetZoom();

    if (!opts.keepExtras) { this.clearExtras(); this.form = "raw"; }
    const raw = this.actors.get(def.key);
    this.heroActor = opts.heroActor || raw;
    if (this.heroActor === raw) { raw.setVisible(true); raw.setOpacity(1); raw.setScale(1); }
    this.heroActor.setHome(V(0, -0.05, 0));
    this.heroActor.paused = false; this.heroActor.idleSpin = 0.11; this.heroActor.release();
    this.hideOthers(this.heroActor === raw ? def.key : null);

    const shot = this.heroShot();
    this.baseDistance = shot.pos.z;
    this.cameraLive = false;
    this.rig.breath = 0.8;
    const move = this.rig.moveTo({ ...shot, duration: fromAttract ? 3.8 : 3.0, ease: Ease.inOutCubic });
    wait(fromAttract ? 1400 : 600).then(() => { if (this.state === "present") this.overlay.heroTo(def, { traits: false }); });
    this.overlay.showAnchors(false); this.overlay.showPanels(false);
    this.presentToken = (this.presentToken || 0) + 1; const token = this.presentToken;
    if (def.panels) this.medallions(def).then((meds) => { if (this.state === "present" && this.presentToken === token) { this.overlay.setPanels(def, meds); if (this.cameraLive) this.overlay.showPanels(true); } });
    wait(2200).then(() => this.stage.triggerSweep());
    this.cueClock = -3; this.cueIndex = 0; this.hoverKey = null;
    if (GEM_BY_KEY[def.key] && !opts.keepExtras) {
      this.voice.say(`${def.key}.intro`, { delay: fromAttract ? 1800 : 900 });
      if (!this.explainedExplore) { this.explainedExplore = true; wait(11000).then(() => { if (this.state === "present") this.voice.say("explore", { interrupt: false }); }); }
    }
    this.updateState = (dt, it) => this.updatePresent(dt, it);
    await move;
    if (this.state !== "present") return;
    this.cameraLive = true; this.busy = false;
    if (def.panels) { if (this.overlay.panels.size) this.overlay.showPanels(true); this.overlay.cueTo("Point and poke to explore"); }
    else this.overlay.showAnchors(true);
  }

  anchorWorld(a, out = new THREE.Vector3()) {
    const asp = clamp(viewport().aspect, 0.6, 1.9);
    const spread = this.heroActor.radius * 1.6;
    return out.set(a.dir[0] * spread * Math.min(1, asp / 1.25) * (asp < 1 ? 0.85 : 1), a.dir[1] * spread * (asp < 1 ? 1.25 : 1), a.dir[2] * spread).add(this.heroActor.home);
  }

  updatePresent(dt, it) {
    const actor = this.heroActor;
    if (this.busy) return;

    // 👐 zoom · 🤏 rotate
    const z = this.applyZoom(it, dt);
    this.applyRotate(it, actor);
    if (this.cameraLive) {
      this.rig.tPos.z = this.baseDistance * (1 - z * 0.6);
      this.rig.tPos.y = 0.17 - z * 0.1;
      this.overlay.setHeroCompact(z > 0.35);
    }
    const panels = !!this.hero.panels;
    if (it.mode === "zoom") { if (panels) this.overlay.showPanels(false); else this.overlay.showAnchors(false); return; }   // zoom has priority over everything
    if (panels) { if (this.overlay.panels.size) this.overlay.showPanels(true); } else this.overlay.showAnchors(true);

    // ✊ fist → the story
    if (it.fist) { this.toStory(); return; }

    // 🖐 wave → another stone
    if (it.wave) {
      const i = GEMS.findIndex((g) => g.key === this.hero.key);
      const next = clamp(i + it.wave, 0, GEMS.length - 1);
      if (next !== i && i >= 0) { this.toPresent(GEMS[next]); return; }
    }

    if (panels) {
      // ☝ point at a panel → it wakes; 👉 poke (or click) → the journey opens
      if (this.frames % 30 === 0) this.overlay.layoutArcs();
      const T = this.overlay.panelTargets();
      const pts = T.map((t) => [t.x, t.y]);
      let hit = -1, hitD = 1;
      if (it.present && (it.aiming || it.label === "pinch")) T.forEach((t, i) => { const d = this.screenDist(t.x, t.y, it.cursor.x, it.cursor.y); if (d < t.radius && d < hitD) { hitD = d; hit = i; } });
      const hitKey = hit >= 0 ? T[hit].key : null;
      if (hitKey !== this.hoverKey) { this.hoverKey = hitKey; this.overlay.setPanelHover(hitKey); }
      const at = it.poke || it.click;
      if (at) { let best = -1, bd = 1; T.forEach((t, i) => { const d = this.screenDist(t.x, t.y, at.x, at.y); if (d < t.radius + 0.02 && d < bd) { bd = d; best = i; } }); if (best >= 0) { this.openPanel(T[best].key); return; } }
    } else {
    // ☝ point at a floating label → it wakes; 👉 poke → the journey opens
    const tmp = new THREE.Vector3();
    const targets = INFO_ANCHORS.map((a) => { const p = this.stage.project(this.anchorWorld(a, tmp)); a._p = p; return [p.x, p.y]; });
    const hit = this.acquire(it, targets, 0.09);
    const hitKey = hit >= 0 ? INFO_ANCHORS[hit].key : null;
    INFO_ANCHORS.forEach((a, i) => this.overlay.updateAnchor(a.key, a._p.x, a._p.y, i === hit ? "hover" : "idle", i === hit && it.aimStable ? 1 : 0));
    if (hitKey !== this.hoverKey) { this.hoverKey = hitKey; this.showHoverNote(hitKey); }
    const chosen = this.poked(it, targets, 0.11);
    if (chosen >= 0) { this.openJourney(INFO_ANCHORS[chosen].key); return; }
    }

    // quiet cues when nobody is touching the stone
    if (!it.present) {
      this.cueClock += dt;
      if (this.cueClock > 6 && !panels) {
        const cues = ["Pinch, or hold a fist, to turn the stone", "Two hands to bring it closer", "Hold a still fist to reveal its story", "Point and poke to explore", "Wave to see another stone"];
        this.overlay.cueTo(cues[this.cueIndex % cues.length]); this.cueIndex++; this.cueClock = -8;
      }
    } else if (this.cueClock > -3 && !panels) { this.overlay.cueTo(null); this.cueClock = -3; }
  }

  openPanel(key) {
    this.overlay.setPanelHover(null); this.hoverKey = null;
    this.overlay.showPanels(false);
    if (key === "back") this.toAttract();
    else if (key === "origin") this.toOrigin();
    else if (key === "composition") this.toStory();
    else if (key === "birth") this.toBirthstone();
    else if (key === "jewellery") this.toJewellery();
  }

  showHoverNote(key) {
    const d = this.hero; if (!d) return;
    const side = (INFO_ANCHORS.find((a) => a.key === key)?.dir[0] ?? 1) < 0 ? "left" : "right";
    if (key === "origin") this.overlay.noteTo([["Origin", `${d.origin.place}, ${d.origin.country}`]], side);
    else if (key === "birthstone") this.overlay.noteTo([["Birth month", d.month]], side);
    else if (key === "character") this.overlay.noteTo([["Character", d.character], ["Colour", d.colourName], ["Rarity", d.rarity]], side);
    else if (key === "jewellery") this.overlay.noteTo([["Journey", "Raw · Cut · Jewellery"]], side);
    else this.overlay.hideNote();
  }

  openJourney(key) {
    this.overlay.hideNote(); this.hoverKey = null;
    if (key === "origin") this.toOrigin();
    else if (key === "birthstone") this.toBirthstone();
    else if (key === "character") this.toFind();
    else if (key === "jewellery") this.toJewellery();
  }

  // In every story: wave right → next chapter, wave left → back to the stone.
  chapterWaves(it, back) {
    if (it.wave > 0) this.seq?.skip();
    else if (it.wave < 0) { this.seq?.cancel(); back(); }
  }

  // ================================================================== STORY
  // Fist: raw → internal structure → polished. Slow, quiet, no fireworks.
  toStory() {
    this.cut(this.hero?.colour);
    if (this.form === "cut") return this.toRaw();
    this.state = "story";
    const def = this.hero, raw = this.actors.get(def.key);
    this.overlay.showAnchors(false); this.overlay.showPanels(false); this.overlay.hideNote(); this.overlay.cueTo(null);
    this.overlay.setHeroCompact(true);
    this.updateState = (dt, it) => this.chapterWaves(it, () => this.toPresent(def));
    this.run(async (seq) => {
      raw.paused = true; raw.release();
      this.stage.setMood({ quiet: 0.8, exposure: 0.9, pool: 0.5, haze: 0.4, particles: 0.12, bloom: 0.2 });
      this.rig.breath = 0.35;
      this.rig.moveTo({ ...this.heroShot(0.56, 0.05), duration: 4, ease: Ease.inOutCubic });
      this.voice.say("story.raw");
      await this.overlay.captionTo(`Gemstone / ${def.index}`, "Raw", `${def.mineral} · ${def.formula}`);
      await seq.wait(TIMING.storyBeat * 0.8);

      // structure — the stone turns to glass and its lattice appears within
      this.lattice = this.lib.makeLatticeObject(def.colour);
      this.lattice.scale.setScalar(raw.radius * 0.95);
      raw.group.add(this.lattice);
      this.voice.say("story.structure");
      this.overlay.captionTo("Within", "Structure", `${def.system} system · hardness ${def.hardness}`);
      await seq.tween({ duration: 3.2, ease: Ease.inOutSine, onUpdate: (k) => {
        raw.setOpacity(lerp(1, 0.16, k));
        this.lattice.userData.lineMat.opacity = k * 0.26; this.lattice.userData.ptMat.opacity = k * 0.7;
      } });
      raw.paused = false; raw.idleSpin = 0.06;
      await seq.wait(TIMING.storyBeat);

      // polished — the cut stone emerges from the lattice as the raw fades
      const cut = this.spawnCut({ colour: def.colour, ior: def.ior, dispersion: def.dispersion }, 0.86);
      cut.setHome(raw.home, true); cut.group.quaternion.copy(raw.group.quaternion);
      cut.setScale(1); cut.idleSpin = 0.1;
      this.stage.setMood({ quiet: 0.25, exposure: 1.02, pool: 0.9, haze: 0.55, particles: 0.22, bloom: 0.3 });
      this.voice.say("story.polished");
      this.overlay.captionTo("Revealed", "Polished", def.tagline);
      await seq.tween({ duration: 3.6, ease: Ease.inOutCubic, onUpdate: (k) => {
        raw.setOpacity(0.16 * (1 - k));
        this.lattice.userData.lineMat.opacity = 0.26 * (1 - k); this.lattice.userData.ptMat.opacity = 0.7 * (1 - k);
        this.lattice.scale.setScalar(raw.radius * (1.05 - 0.5 * k));
      } });
      this.stage.triggerSweep();
      raw.group.remove(this.lattice); this.lattice = null;
      raw.setVisible(false); raw.setOpacity(1);
      await seq.wait(TIMING.storyBeat * 0.6);

      // the polished stone is now the hero
      this.form = "cut";
      this.heroActor = cut;
      this.overlay.hideCaption();
      this.overlay.setHeroCompact(false);
      await this.toPresent(def, { keepExtras: true, heroActor: cut });
    });
  }
  // return from polished to raw — a shorter, quiet reverse
  toRaw() {
    const def = this.hero, raw = this.actors.get(def.key), cut = this.heroActor;
    this.state = "story";
    this.overlay.showAnchors(false); this.overlay.showPanels(false);
    this.updateState = () => {};
    this.run(async (seq) => {
      this.stage.setMood({ quiet: 0.6, exposure: 0.95, pool: 0.6, haze: 0.5, particles: 0.15, bloom: 0.22 });
      raw.setVisible(true); raw.setOpacity(0); raw.setScale(1); raw.setHome(V(0, -0.05, 0), true);
      raw.group.quaternion.copy(cut.group.quaternion);
      await seq.tween({ duration: 3, ease: Ease.inOutSine, onUpdate: (k) => { raw.setOpacity(k); cut.setOpacity(1 - k); } });
      this.clearExtras(); this.form = "raw";
      await this.toPresent(def, { noCut: true });
    });
  }

  // ================================================================= ORIGIN
  toOrigin() {
    this.cut(this.hero?.colour);
    this.state = "origin";
    const def = this.hero, actor = this.heroActor;
    this.overlay.showAnchors(false); this.overlay.showPanels(false); this.overlay.setHeroCompact(true); this.overlay.cueTo("Wave right to continue · wave left to return");
    this.updateState = (dt, it) => this.chapterWaves(it, () => this.toPresent(def, { keepExtras: true, heroActor: actor }));
    this.run(async (seq) => {
      actor.release(); actor.paused = false; actor.idleSpin = 0.08;
      this.stage.setMood({ quiet: 0.55, exposure: 0.95, pool: 0.35, haze: 0.7, particles: 0.2, bloom: 0.22 });
      this.rig.breath = 0.5;

      // EARTH — the camera withdraws; a quiet graticule world surrounds the stone
      const R = 2.3;
      this.globe = new THREE.Group();
      const lineMat = new THREE.LineBasicMaterial({ color: 0xfff3dc, transparent: true, opacity: 0, depthWrite: false });
      const ptMat = new THREE.PointsMaterial({ color: 0xfff3dc, size: 0.013, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
      this.globe.add(new THREE.LineSegments(makeGraticule(R, 20, 20), lineMat));
      this.globe.add(new THREE.Points(makeSpherePoints(1400, R * 1.002), ptMat));
      const markerDir = latLonToVec3(def.origin.lat, def.origin.lon, 1).normalize();
      const marker = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 16), new THREE.MeshBasicMaterial({ color: 0xe8c98a, transparent: true, opacity: 0 }));
      marker.position.copy(markerDir).multiplyScalar(R);
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.1, 48), new THREE.MeshBasicMaterial({ color: 0xe8c98a, transparent: true, opacity: 0, side: THREE.DoubleSide }));
      halo.position.copy(marker.position); halo.lookAt(markerDir.clone().multiplyScalar(R * 2));
      this.globe.add(marker, halo);
      this.globe.quaternion.setFromUnitVectors(markerDir, V(0, 0.18, 1).normalize());
      this.globe.position.set(0, -0.2, -0.6);
      this.stage.scene.add(this.globe);
      const markerWorld = marker.getWorldPosition(new THREE.Vector3());

      this.rig.moveTo({ pos: V(0, 0.6, 9.5), look: V(0, -0.1, 0), fov: 30, duration: 5, ease: Ease.inOutCubic });
      actor.setScale(0.16); actor.setHome(markerWorld.clone().add(V(0, 0, 0.25)));
      this.voice.say("origin.earth");
      this.overlay.captionTo("Origin", "Earth", `${def.origin.place}, ${def.origin.country}`);
      this.overlay.noteTo([["Latitude", `${Math.abs(def.origin.lat).toFixed(1)}° ${def.origin.lat < 0 ? "S" : "N"}`], ["Longitude", `${Math.abs(def.origin.lon).toFixed(1)}° ${def.origin.lon < 0 ? "W" : "E"}`]], "right");
      await seq.tween({ duration: 4, ease: Ease.inOutSine, onUpdate: (k) => { lineMat.opacity = k * 0.07; ptMat.opacity = k * 0.3; marker.material.opacity = k; halo.material.opacity = k * 0.7; } });
      seq.tween({ duration: 60, ease: Ease.linear, onUpdate: (k) => { if (!this.globe) return; this.globe.rotation.y = Math.sin(k * 6) * 0.02; halo.scale.setScalar(1 + Math.sin(k * 120) * 0.08); } });
      await seq.wait(TIMING.originBeat);

      // MINERAL — the stone grows back toward us
      this.voice.say("origin.mineral");
      this.overlay.captionTo("Origin", "Mineral", `${def.mineral} · ${def.formula}`);
      this.overlay.noteTo([["Mineral", def.mineral], ["Formula", def.formula]], "right");
      actor.setScale(0.5); actor.setHome(V(0, -0.1, 1.2));
      this.rig.moveTo({ pos: V(0, 0.4, 7.5), look: V(0, -0.1, 0.4), fov: 30, duration: 5 });
      await seq.tween({ duration: 3.5, ease: Ease.inOutSine, onUpdate: (k) => { lineMat.opacity = 0.07 - k * 0.04; ptMat.opacity = 0.3 - k * 0.18; marker.material.opacity = 1 - k; halo.material.opacity = 0.7 * (1 - k); } });
      await seq.wait(TIMING.originBeat * 0.7);

      // CRYSTAL — the lattice shows within
      this.voice.say("origin.crystal");
      this.overlay.captionTo("Origin", "Crystal", `${def.system} system`);
      this.overlay.noteTo([["Crystal system", def.system], ["Hardness", `${def.hardness} Mohs`]], "right");
      this.lattice = this.lib.makeLatticeObject(def.colour);
      this.lattice.scale.setScalar(actor.radius * 1.05);
      actor.group.add(this.lattice);
      actor.setScale(0.8); actor.setHome(V(0, -0.05, 0.6));
      this.rig.moveTo({ ...this.heroShot(0.5), duration: 5 });
      await seq.tween({ duration: 3.2, ease: Ease.inOutSine, onUpdate: (k) => {
        actor.setOpacity(lerp(1, 0.22, k)); this.lattice.userData.lineMat.opacity = k * 0.4; this.lattice.userData.ptMat.opacity = k * 0.85;
        lineMat.opacity = 0.03 * (1 - k); ptMat.opacity = 0.12 * (1 - k);
      } });
      await seq.wait(TIMING.originBeat * 0.7);

      // GEMSTONE — whole again
      this.voice.say("origin.gemstone");
      this.overlay.captionTo("Origin", "Gemstone", def.tagline);
      this.overlay.hideNote();
      actor.setScale(1); actor.setHome(V(0, -0.05, 0));
      this.rig.moveTo({ ...this.heroShot(), duration: 4 });
      await seq.tween({ duration: 3, ease: Ease.inOutSine, onUpdate: (k) => { actor.setOpacity(lerp(0.22, 1, k)); this.lattice.userData.lineMat.opacity = 0.4 * (1 - k); this.lattice.userData.ptMat.opacity = 0.85 * (1 - k); } });
      actor.group.remove(this.lattice); this.lattice = null;
      this.stage.scene.remove(this.globe); this.globe = null;
      this.stage.triggerSweep();
      await seq.wait(TIMING.originBeat * 0.6);
      this.overlay.hideCaption();
      await this.toPresent(def, { keepExtras: true, heroActor: actor });
    });
  }

  // ============================================================= BIRTHSTONE
  toBirthstone() {
    this.cut(this.hero?.colour);
    this.state = "birthstone";
    const def = this.hero;
    this.overlay.showAnchors(false); this.overlay.showPanels(false); this.overlay.hideNote(); this.overlay.heroTo(null);
    this.overlay.caption.classList.add("is-top");
    this.overlay.cueTo("Wave through the months · poke to see a stone · fist to keep it");
    this.voice.say("birthstone", { delay: 800 });
    this.stage.setMood({ quiet: 0.35, exposure: 0.98, pool: 0.65, haze: 0.5, particles: 0.24, bloom: 0.26 });
    this.rig.breath = 0.4;
    const d = this.rig.fitDistance(1.0, 0.36);
    this.rig.moveTo({ pos: V(0, 0.05, d), look: V(0, -0.02, 0), fov: 32, duration: 3.6 });

    this.dialSelected = def.monthIndex; this.dialHover = -1;
    this.dialActor = this.heroActor;
    this.dialActor.setHome(V(0, -0.02, 0)); this.dialActor.setScale(0.72); this.dialActor.release(); this.dialActor.paused = false;
    this.busy = false;
    wait(900).then(() => { if (this.state === "birthstone") this.overlay.showDial(true); });
    this.showBirthstoneCaption(BIRTHSTONES[this.dialSelected]);
    this.updateState = (dt, it) => this.updateBirthstone(dt, it);
  }

  showBirthstoneCaption(b) {
    this.overlay.setAccent(b.colour);
    this.overlay.captionTo(b.month, b.name, b.tagline);
  }

  async selectBirthstone(i) {
    if (i === this.dialSelected) return;
    this.dialSelected = i;
    const b = BIRTHSTONES[i];
    this.showBirthstoneCaption(b);
    const prev = this.dialActor;
    let next;
    if (b.gem) { next = this.actors.get(b.gem); next.setVisible(true); next.setOpacity(1); this.stage.setEnvironment(GEM_BY_KEY[b.gem].env, 2.5); }
    else { next = this.spawnCut({ colour: b.colour, ior: b.ior, dispersion: b.dispersion ?? 0.02 }, 0.8); this.stage.setEnvironment(this.envFromColour(b.colour), 2.5); }
    next.setHome(V(0, -0.02, 0), true); next.group.quaternion.copy(prev.group.quaternion);
    next.setScale(0, true); next.setScale(0.72);
    prev.setScale(0);
    this.dialActor = next;
    wait(2600).then(() => { if (prev !== this.dialActor) { if (this.extras.includes(prev)) { this.stage.scene.remove(prev.group); this.extras.splice(this.extras.indexOf(prev), 1); } else prev.setVisible(false); } });
    this.stage.triggerSweep();
  }

  updateBirthstone(dt, it) {
    const cx = 0.5, cy = 0.5;
    const asp = viewport().aspect;
    const rNorm = 0.33; // of the smaller axis
    const rx = asp >= 1 ? rNorm / asp : rNorm, ry = asp >= 1 ? rNorm : rNorm * asp;
    this.applyRotate(it, this.dialActor);

    // 🖐 wave → previous / next month
    if (it.wave) this.selectBirthstone((this.dialSelected + it.wave + 12) % 12);

    // ☝ aim at a month → it wakes · 👉 poke → its stone appears
    const targets = BIRTHSTONES.map((_, i) => { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const hover = this.acquire(it, targets, 0.08);
    this.dialHover = hover;
    const chosen = this.poked(it, targets, 0.1);
    if (chosen >= 0) this.selectBirthstone(chosen);
    this.overlay.updateDial(cx, cy, rx, ry, this.dialSelected, hover);

    // ✊ fist → carry the chosen stone into presentation
    if (it.fist) {
      const b = BIRTHSTONES[this.dialSelected];
      this.overlay.showDial(false);
      if (b.gem) this.toPresent(GEM_BY_KEY[b.gem]);
      else { this.form = "cut"; this.toPresent({ ...this.hero, ...{ name: b.name, month: b.month, traits: [b.tagline.replace("The stone of ", "")], index: String(this.dialSelected + 1).padStart(2, "0"), colour: b.colour, env: this.envFromColour(b.colour), tagline: b.tagline } }, { keepExtras: true, heroActor: this.dialActor }); }
    }
  }

  // =================================================================== FIND
  toFind() {
    this.cut(this.hero?.colour);
    this.state = "find";
    const def = this.hero, actor = this.heroActor;
    this.overlay.showAnchors(false); this.overlay.showPanels(false); this.overlay.hideNote(); this.overlay.heroTo(null);
    this.overlay.caption.classList.add("is-top");
    this.overlay.cueTo(null);
    this.findChosen = null; this.findActor = null;
    this.run(async (seq) => {
      // darkness — the hero withdraws, the room quietens
      this.stage.setMood({ quiet: 0.9, exposure: 0.8, pool: 0.2, haze: 0.35, particles: 0.1, bloom: 0.2 });
      actor.release(); actor.setScale(0);
      this.rig.breath = 0.3;
      this.rig.moveTo({ pos: V(0, 0.1, 6.2), look: V(0, 0, 0), fov: 32, duration: 3.5 });
      this.voice.say("find", { delay: 600 });
      await this.overlay.captionTo("Find your stone", "", "Point at the quality that feels like yours, and poke");
      await seq.wait(1200);
      this.overlay.showQualities(true);
      this.busy = false;
    });
    this.updateState = (dt, it) => this.updateFind(dt, it);
  }

  qualityTargets() {
    const { aspect: asp, portrait } = viewport();
    const n = QUALITIES.length;
    return QUALITIES.map((q, i) => {
      // six words on a loose ring; in portrait they stack in two columns
      if (portrait) return [i % 2 === 0 ? 0.3 : 0.7, 0.32 + Math.floor(i / 2) * 0.16];
      const a = (i / n) * Math.PI * 2 - Math.PI / 2 + Math.PI / n;
      return [0.5 + Math.cos(a) * 0.3 / asp * 1.35, 0.53 + Math.sin(a) * 0.26];
    });
  }

  updateFind(dt, it) {
    if (this.findChosen) {
      if (this.findActor) this.applyRotate(it, this.findActor);
      if (this.busy) return;
      if (it.wave < 0) { this.toPresent(this.hero); return; }
      if (it.fist) {
        const q = this.findChosen;
        if (q.gem) this.toPresent(GEM_BY_KEY[q.gem]);
        else this.toPresent({ ...this.hero, name: q.stone, index: "—", month: q.label, traits: [], colour: q.colour, env: this.envFromColour(q.colour), tagline: q.line }, { keepExtras: true, heroActor: this.findActor });
      }
      return;
    }
    if (this.busy) return;
    if (it.wave < 0) { this.toPresent(this.hero); return; }
    const targets = this.qualityTargets();
    const hit = this.acquire(it, targets, 0.12);
    targets.forEach(([x, y], i) => this.overlay.updateQuality(i, x, y, hit === i, hit === i && it.aimStable ? 1 : 0));
    this.overlay.qualityLayer.classList.toggle("is-dim", hit >= 0);
    const chosen = this.poked(it, targets, 0.14);
    if (chosen >= 0) this.revealQuality(QUALITIES[chosen]);
  }

  revealQuality(q) {
    this.findChosen = q;
    this.run(async (seq) => {
      this.overlay.showQualities(false);
      this.overlay.hideCaption();
      // darkness → a breath of light → the stone emerges → the words
      this.stage.setMood({ quiet: 1, exposure: 0.55, pool: 0.1, haze: 0.3, particles: 0.06, bloom: 0.18 });
      await seq.wait(1800);
      let actor;
      if (q.gem) { actor = this.actors.get(q.gem); actor.setVisible(true); actor.setOpacity(1); this.stage.setEnvironment(GEM_BY_KEY[q.gem].env, 4); }
      else { actor = this.spawnCut({ colour: q.colour, ior: q.ior, dispersion: 0.02 }, 0.8); this.stage.setEnvironment(this.envFromColour(q.colour), 4); }
      this.findActor = actor;
      this.overlay.setAccent(q.colour);
      actor.setHome(V(0, -0.9, 0), true); actor.setHome(V(0, -0.05, 0));
      actor.setScale(0, true); actor.setScale(1); actor.idleSpin = 0.1; actor.paused = false;
      this.stage.setMood({ quiet: 0.5, exposure: 0.9, pool: 0.7, haze: 0.5, particles: 0.2, bloom: 0.26 });
      this.rig.moveTo({ ...this.heroShot(0.44), duration: 5, ease: Ease.inOutCubic });
      await seq.wait(2600);
      this.stage.triggerSweep();
      this.stage.setMood({ quiet: 0.1, exposure: 1.0, pool: 0.85, haze: 0.6, particles: 0.3, bloom: 0.28 });
      this.overlay.caption.classList.remove("is-top");
      this.voice.say("find.reveal");
      await this.overlay.captionTo(`${q.label} · your stone`, q.stone, q.line);
      await seq.wait(1600);
      this.overlay.cueTo("Close your fist to keep it");
      this.busy = false;
      await seq.wait(TIMING.qualityRevealHold);
      if (q.gem) this.toPresent(GEM_BY_KEY[q.gem]); else this.toAttract();
    });
  }

  // ============================================================== JEWELLERY
  // RAW → CRAFT → FACETED → JEWELLERY. The stone becomes the jewel.
  toJewellery() {
    this.cut(this.hero?.colour);
    this.state = "jewellery";
    const def = this.hero, raw = this.actors.get(def.key);
    const startActor = this.heroActor;
    this.jewelActor = null;
    this.overlay.showAnchors(false); this.overlay.showPanels(false); this.overlay.hideNote(); this.overlay.setHeroCompact(true); this.overlay.cueTo(null);
    this.updateState = (dt, it) => this.updateJewellery(dt, it);
    this.run(async (seq) => {
      const spec = { colour: def.colour, ior: def.ior, dispersion: def.dispersion };
      const ringPromise = this.lib.loadRing(spec);
      startActor.release(); startActor.paused = true;
      this.stage.setMood({ quiet: 0.7, exposure: 0.92, pool: 0.5, haze: 0.45, particles: 0.14, bloom: 0.22 });
      this.rig.breath = 0.35;
      this.rig.moveTo({ ...this.heroShot(0.55), duration: 4 });

      let cut;
      if (this.form === "raw") {
        await this.overlay.captionTo("From the earth", "Raw", `${def.mineral}, as it was found`);
        await seq.wait(TIMING.storyBeat * 0.8);
        // CRAFT — facet lines are drawn over the stone as it turns to glass
        this.edges = new THREE.LineSegments(new THREE.EdgesGeometry(this.lib.cutGeometry, 8), new THREE.LineBasicMaterial({ color: 0xe8c98a, transparent: true, opacity: 0, depthWrite: false }));
        this.edges.scale.setScalar(0.86 / 0.8 * 1.02);
        raw.group.add(this.edges);
        raw.paused = false; raw.idleSpin = 0.07;
        this.voice.say("jewellery.craft");
        this.overlay.captionTo("By hand", "Craft", "Cut facet by facet, over weeks");
        await seq.tween({ duration: 3.4, ease: Ease.inOutSine, onUpdate: (k) => { this.edges.material.opacity = k * 0.55; raw.setOpacity(lerp(1, 0.18, k)); } });
        await seq.wait(TIMING.storyBeat * 0.6);
        // FACETED
        cut = this.spawnCut(spec, 0.86);
        cut.setHome(raw.home, true); cut.group.quaternion.copy(raw.group.quaternion); cut.setScale(1); cut.idleSpin = 0.1;
        this.voice.say("jewellery.faceted");
        this.overlay.captionTo("Light within", "Faceted", def.tagline);
        this.rig.moveTo({ ...this.heroShot(0.62), duration: 4 });
        this.stage.setMood({ quiet: 0.3, exposure: 1.0, pool: 0.85, haze: 0.55, particles: 0.2, bloom: 0.3 });
        await seq.tween({ duration: 3.4, ease: Ease.inOutCubic, onUpdate: (k) => { raw.setOpacity(0.18 * (1 - k)); this.edges.material.opacity = 0.55 * (1 - k); } });
        raw.group.remove(this.edges); this.edges = null; raw.setVisible(false); raw.setOpacity(1);
        this.stage.triggerSweep();
        await seq.wait(TIMING.storyBeat * 0.7);
      } else {
        cut = startActor;
        await this.overlay.captionTo("Light within", "Faceted", def.tagline);
        await seq.wait(TIMING.storyBeat * 0.6);
      }

      // JEWELLERY — the stone sinks into its setting
      const ringGroup = await ringPromise;
      const ring = new GemActor(ringGroup, this.stage);
      ring.radius = 1.0; ring.idleSpin = 0.12; ring.floatAmp = 0.03;
      ring.setHome(V(0, -0.05, 0), true); ring.setScale(0, true);
      ring.group.rotation.set(0.35, 0, 0);
      this.stage.scene.add(ringGroup); this.extras.push(ring);
      this.voice.say("jewellery.ring", { delay: 1200 });
      this.overlay.captionTo("The conclusion", "Jewellery", `${def.name} · set in gold`);
      cut.setScale(0.001); cut.setHome(V(0, 0.25, 0));
      await seq.wait(900);
      ring.setScale(1.05);
      this.stage.setMood({ quiet: 0.1, exposure: 1.04, pool: 0.9, haze: 0.6, particles: 0.16, bloom: 0.3 });
      const shot = this.heroShot(0.66, 0.0);
      this.baseDistance = shot.pos.z; this.resetZoom();
      this.rig.moveTo({ ...shot, duration: 4.5 });
      await seq.wait(2600);
      cut.setVisible(false);
      this.stage.triggerSweep();
      this.jewelActor = ring;
      this.form = "cut";
      this.overlay.cueTo("Discover the jewellery");
      this.busy = false;
      await seq.wait(TIMING.jewelleryHold);
      this.toAttract();
    });
  }
  updateJewellery(dt, it) {
    if (this.busy) { this.chapterWaves(it, () => this.toPresent(this.hero)); return; }
    const a = this.jewelActor; if (!a) return;
    // the ring can be held, turned and brought closer like the stone
    const z = this.applyZoom(it, dt);
    this.rig.tPos.z = this.baseDistance * (1 - z * 0.5);
    this.applyRotate(it, a);
    if (it.mode === "zoom") return;
    if (it.fist || it.wave < 0) { this.toPresent(this.hero); }
  }

  // ---------------------------------------------------------- rehearsal keys
  _bindKeys() {
    addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      if (k === "l") { if (this.mode === "journey") this.toClassic(); else this.toJourney(); return; }
      if (this.mode === "journey") {
        if (k === "x") this.journey.select("ruby");   // simulate a scanned ruby
        else if (k === "d") { document.body.classList.toggle("debug"); DEV.showDebug = document.body.classList.contains("debug"); }
        return;                                        // arrows / space / home are the journey's (JourneyInput)
      }
      if (k === "e") { if (this.explore.active) this.toAttract(); else if (this.state === "attract") this.enterExplore(); }
      else if (this.explore.active && ["arrowdown", "pagedown", " "].includes(k)) { e.preventDefault(); this.explore.scrollToBeat(Math.round(this.explore.progress) + 1); }
      else if (this.explore.active && ["arrowup", "pageup"].includes(k)) { e.preventDefault(); this.explore.scrollToBeat(Math.round(this.explore.progress) - 1); }
      else if (k === "a") this.toAttract();
      else if (["1", "2", "3"].includes(k)) this.toPresent(GEMS[+k - 1]);
      else if (k === "x") this.recognizer.simulate((GEMS[this.browseFocus] || GEMS[0]).key); // simulate a physical-stone scan
      else if (k === "s" && this.state === "present") this.toStory();
      else if (k === "o" && this.state === "present") this.toOrigin();
      else if (k === "b" && this.state === "present") this.toBirthstone();
      else if (k === "c" && this.state === "present") this.toFind();
      else if (k === "j" && this.state === "present") this.toJewellery();
      else if (k === "arrowright") this.gestures.intent.wave = 1;
      else if (k === "arrowleft") this.gestures.intent.wave = -1;
      else if (k === "escape" && this.hero) { this.seq?.cancel(); this.toPresent(this.hero); }
      else if (k === "v") { this.voice.setMuted(!this.voice.muted); console.info("[gemstone] voice", this.voice.muted ? "muted" : "on"); }
      else if (k === "d") { document.body.classList.toggle("debug"); DEV.showDebug = document.body.classList.contains("debug"); }
    });
  }
}

const experience = new Experience();
experience.boot().catch((err) => {
  console.error(err);
  document.querySelector(".opening-mark").textContent = "The stones could not be prepared";
});
window.__gem = experience;
