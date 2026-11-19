// =========================================================================
//  Journey.js — the Ruby journey's visual engine (2.5D).
//
//  One orthographic scene in CSS pixels (origin at screen centre, y up).
//  A virtual camera travels a vertical spine of environments (SETS in
//  story.js); every layer has a depth that sets how fast it moves past:
//
//     far    plates (environment photographs)          × 1.0
//     mid    the stone, the map                        screen-anchored
//     air    dust in three depths                      × 0.6 – 2.3
//
//  Between places: the Cartier liquid cross-dissolve. Surface ↔ underground
//  is a descent — the ground sinks away overhead while the world beneath
//  rises through it on the liquid front, in a veil of light. Underground is
//  one cave at one height: its looks morph into each other in place, softly,
//  while the story's red rises.
//
//  Everything is a pure function of timeline state (Timeline.sample), so
//  scrolling back rewinds exactly. Rendering goes through the Stage's
//  composer (bloom → output → liquid pass → grade).
// =========================================================================

import * as THREE from "three";
import { ASSETS, GEMS, SETS, SLOTS } from "./story.js";
import { plateShader, dustShader, stoneShader, stone3dShader, spriteShader, mapShader } from "./shaders.js";
import { buildStoneGeometry, STONE_DEPTH } from "./StoneMesh.js";
import { loadCorundum } from "./CorundumModel.js";
import { SceneTitle } from "./SceneTitle.js";
import { SealPlane } from "./SealPlane.js";
import { FallFX } from "./FallFX.js";

const FW = 1440, FH = 1024, BOX_W = 1820;
const MODEL_YAW = 0;          // turn the supplied corundum model so its best face meets the camera
const lin = (hex) => new THREE.Color(hex);          // sRGB hex → linear (colour management on)
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, t) => a + (b - a) * t;

function mat(shader, uniforms, opts = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: shader.vertexShader, fragmentShader: shader.fragmentShader, uniforms,
    transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...opts,
  });
}

const smoothstep01 = (x, a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

export class Journey {
  constructor(stage) {
    this.stage = stage;
    this.scene = new THREE.Scene();
    this.scene.background = lin("#020000");
    // A perspective camera placed so the z = 0 plane maps 1 : 1 to CSS px —
    // flat layers lay out exactly like the Figma frame, and anything that
    // turns in depth (authored camera moves) is real 3D.
    this.fov = 35;
    this.camera = new THREE.PerspectiveCamera(this.fov, 1, 1, 20000);
    // authored on top of the timeline (Theatre.js "Ruby Journey" sheet, see Motion.js)
    this.authored = {
      liquid: { distortion: 0.55, drift: 0.14, push: 0.06, settle: 0.1, veil: 0.55 },
      morph: { softness: 0.34, breathe: 0.025, seam: 0.08 },
      camera: { tilt: 0, roll: 0, zoom: 0, x: 0, y: 0 },
    };
    this.time = 0;
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.userTurn = 0;
    this.layout = {};

    this._bitmaps = new THREE.ImageBitmapLoader();
    this._bitmaps.setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none" });
    // big plates only where the screen can show them (physical width, within the render budget)
    this.smallPlates = Math.min(screen.width, innerWidth) * Math.min(2, devicePixelRatio) <= 2200;
    // textures are uploaded once and their CPU copies freed, so if the GPU
    // context is ever lost (a TV's driver reset) the page reloads cleanly
    stage.renderer.domElement.addEventListener("webglcontextlost", (e) => e.preventDefault());
    stage.renderer.domElement.addEventListener("webglcontextrestored", () => location.reload());
    this._blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); this._blank.needsUpdate = true;
    this.tex = {};

    this._buildPlates();
    this._buildDust();
    this._buildGems();
    this._buildStone();
    this._buildMap();
    // CORUNDUM, in the scene behind the stone (Figma: Richmond Display Light 100, top 294)
    this.corundumTitle = new SceneTitle(this.scene, { text: "CORUNDUM", fontPx: 100, top: 294, fill: "assets/ruby/corundum-text.webp" });
    // the Qween Standard seal, behind the ruby (Figma 51812:1847)
    this.seal = new SealPlane(this.scene, { url: "assets/ruby/seal-standard.webp", cx: 887.67, cy: 378.0, w: 340.6, h: 336.8, opacity: 0.8 });
    addEventListener("resize", () => this.resize());
    this.resize();
  }

  // ------------------------------------------------------------ assets
  // Memory matters (the installation runs on a TV): each image is decoded
  // straight to an ImageBitmap, uploaded to the GPU once, and its CPU copy is
  // released. Backgrounds (always drawn at ~1 : 1) skip mipmaps, and screens
  // up to ~2200 device px wide get the 1920 px versions (…-1920.webp).
  _load(url, key = url) {
    if (this.tex[key]) return this.tex[key].promise;
    const entry = { texture: null };
    const plate = /\/(env-[\w-]+|map|map-lines)\.webp$/.test(url);
    const blurrable = /\/env-hero\.webp$/.test(url);   // the hero blurs behind the birthstone months: it needs mips
    const src = plate && this.smallPlates ? url.replace(/\.webp$/, "-1920.webp") : url;
    entry.promise = new Promise((resolve) => {
      this._bitmaps.load(src, (bitmap) => {
        const t = new THREE.Texture(bitmap);
        t.flipY = false;                         // flipped at decode (imageOrientation)
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = plate ? 1 : 4;
        t.generateMipmaps = !plate || blurrable;
        t.minFilter = plate && !blurrable ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
        t.needsUpdate = true;
        try {
          this.stage.renderer.initTexture(t);      // upload now, so the first frame that shows it doesn't hitch
          const { width, height } = bitmap;
          bitmap.close();                          // …and free the decoded copy in RAM
          t.image = { width, height };             // size is all the engine reads afterwards
        } catch (_) {}
        entry.texture = t; resolve(t);
      }, undefined, () => { console.warn("[journey] missing", src); resolve(null); });
    });
    this.tex[key] = entry;
    return entry.promise;
  }
  /** Texture for key, or a transparent placeholder until it arrives. */
  t(key) { return this.tex[key]?.texture || this._blank; }

  /** The hero frame first (so the home screen appears fast), the rest lazily. */
  async load(onProgress) {
    const critical = [ASSETS.plates.hero, ...GEMS.map((g) => ASSETS.gems[g.key][0])];
    let done = 0;
    await Promise.all(critical.map((u) => this._load(u).then(() => onProgress?.(++done / critical.length))));
    const later = [ASSETS.plates.entry, ASSETS.forms[0], ASSETS.plates.origin, ASSETS.plates.formation, ...ASSETS.forms.slice(1),
      ASSETS.plates.chamber, ASSETS.map, ASSETS.mapLines, ASSETS.plates.upper, ASSETS.plates.stage];
    (async () => { for (const u of later) await this._load(u); this.ready = true; this._precompile(); })();
  }

  // ------------------------------------------------------------ layers
  _buildPlates() {
    this.plates = {};
    let order = 0;
    for (const [name, def] of Object.entries(SETS)) {
      const u = {
        map: { value: this._blank }, uUvScale: { value: new THREE.Vector2(1, 1) }, uOp: { value: 1 }, uReveal: { value: 1 },
        uHeat: { value: 0 }, uTime: { value: 0 }, uAlpha: { value: 1 }, uVeil: { value: 0 },
        uLiq: { value: 0 }, uLiqRole: { value: 0 }, uLiqDir: { value: 1 }, uDistortion: { value: 0.55 }, uSeam: { value: lin("#e6d3b0") },
        uLiqSoft: { value: 0 }, uLiqDisp: { value: 1 }, uSeamGain: { value: 1 }, uRed: { value: 0 },
        uGradMid: { value: lin("#420000") }, uTint: { value: new THREE.Color(1, 1, 1) },
        uRes: { value: new THREE.Vector2(1, 1) }, uRevealC: { value: new THREE.Vector2() }, uBlur: { value: 0 },
        uPar: { value: new THREE.Vector2() }, uDolly: { value: 0 }, uLight: { value: new THREE.Vector3() },
      };
      // In the OPAQUE list (same premultiplied blending, set explicitly) so the
      // 3D corundum's light transmission can refract the cave behind it —
      // three.js only feeds opaque objects to its transmission pass
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(plateShader, u, {
        transparent: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }));
      m.renderOrder = order++; m.visible = false; m.frustumCulled = false;
      this.scene.add(m);
      this.plates[name] = { mesh: m, u, def, url: ASSETS.plates[def.plate] };
    }
  }

  _buildDust() {
    const N = 420, seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const band = i % 3;   // three depths: far, mid, near
      seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random();
      seed[i * 4 + 2] = band === 0 ? 0.6 + Math.random() * 0.3 : band === 1 ? 1.1 + Math.random() * 0.4 : 1.8 + Math.random() * 0.5;
      seed[i * 4 + 3] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    this.dustU = {
      uTime: { value: 0 }, uCamY: { value: 0 }, uVW: { value: 1 }, uVH: { value: 1 }, uPR: { value: 1 }, uAmount: { value: 0.2 },
      uPointer: { value: new THREE.Vector2() }, uColor: { value: lin("#fff1dc") },
    };
    this.dust = new THREE.Points(g, mat(dustShader, this.dustU, { blending: THREE.AdditiveBlending, premultipliedAlpha: false }));
    this.dust.frustumCulled = false; this.dust.renderOrder = 50;
    this.scene.add(this.dust);
  }

  _sprite(order) {
    const u = {
      map: { value: this._blank }, uOpacity: { value: 1 }, uBright: { value: 1 }, uFade: { value: 0 }, uFlipY: { value: 0 },
      uSparkle: { value: 0 }, uTime: { value: 0 }, uGlowCol: { value: lin("#fa0a42") }, uGlow: { value: 0 }, uInset: { value: new THREE.Vector2(1, 1) }, uSolid: { value: 0 }, uBlur: { value: 0 },
      uLiq: { value: 0 }, uLiqRole: { value: 0 }, uLiqDir: { value: 1 }, uDistortion: { value: 0.55 }, uLiqTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(spriteShader, u));
    m.renderOrder = order; m.frustumCulled = false; this.scene.add(m);
    return { mesh: m, u };
  }

  _buildGems() {
    this.gemGlow = this._sprite(29);
    this.gemGlow.u.uInset.value.set(1e-3, 1e-3);   // glow only
    this.gems = GEMS.map((g, i) => ({ ...g, i, ...this._sprite(30 + i), aspect: ASSETS.gems[g.key][1] }));
    // choosing the ruby: its fall into its world (FallFX.js)
    this.fall = new FallFX(this.scene, (o) => this._sprite(o));
  }

  _stoneMesh(order) {
    const u = {
      tA: { value: this._blank }, tB: { value: this._blank }, uAspA: { value: 0.5 }, uAspB: { value: 0.5 }, uMix: { value: 0 }, uSwap: { value: 0 },
      uCrack: { value: 0 }, uShatter: { value: 0 }, uGlint: { value: 0 }, uTurn: { value: 0 }, uGlow: { value: 0 }, uHeat: { value: 0 },
      uTime: { value: 0 }, uOpacity: { value: 1 }, uFlash: { value: 0 }, uSparkle: { value: 0 },
      uQuad: { value: new THREE.Vector2(1.4, 1.3) }, uGlowCol: { value: lin("#fa0a42") }, uGlowOnly: { value: 0 },
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(stoneShader, u));
    m.renderOrder = order; m.frustumCulled = false; this.scene.add(m);
    return { mesh: m, u };
  }

  _buildStone() {
    this.stone = this._stoneMesh(40);
    // the 3D stone (corundum → rough ruby): shares the flat stone's uniforms,
    // so every effect (bloom, glint, cleavage, heat) runs on its surface
    this.stone3d = null;
    buildStoneGeometry().then((geo) => {
      const u = { ...this.stone.u, uRim: { value: lin("#ff9a8a") }, uSpec: { value: 0.45 } };
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        vertexShader: stone3dShader.vertexShader, fragmentShader: stone3dShader.fragmentShader, uniforms: u,
        transparent: true, premultipliedAlpha: true, depthTest: true, depthWrite: true, side: THREE.DoubleSide,
      }));
      m.renderOrder = 41; m.frustumCulled = false; m.visible = false;
      this.scene.add(m);
      this.stone3d = { mesh: m, u };
    }).catch((err) => console.warn("[journey] 3D stone unavailable — flat stone used", err));

    // the supplied 3D corundum (assets/models/corundum.glb): replaces the
    // reconstructed relief from corundum to rough ruby once it has loaded
    this.corundum = null;
    this.scene.environment = this.stage.sparkleEnv;   // a light box: facets flash as it turns
    this.scene.environmentIntensity = 1;
    const key = new THREE.DirectionalLight(0xfff1e6, 2.4); key.position.set(-0.6, 0.9, 1.0);
    const rim = new THREE.DirectionalLight(0xff9a90, 1.8); rim.position.set(0.9, 0.4, -1.0);
    this.scene.add(key, rim, new THREE.HemisphereLight(0xfff4ee, 0x2a0808, 0.5));
    loadCorundum(this.stage).then((c) => {
      c.mesh.renderOrder = 41; c.mesh.visible = false;
      this.scene.add(c.mesh);
      this.corundum = c;
      this._precompile();                              // (its physical material is the costliest compile of all)
    }).catch((err) => console.warn("[journey] corundum model unavailable — relief stone used", err));
    this.core = this._stoneMesh(42);
    this.coreRefl = this._sprite(39);
    this.coreShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uOpacity; varying vec2 vUv;
        void main(){ vec2 p = (vUv - 0.5) * 2.0; float d = dot(p, p);
          float a = (exp(-d * 3.2) * 0.75 + exp(-d * 14.0) * 0.25) * (1.0 - smoothstep(0.7, 1.0, d)) * uOpacity * 0.85;
          gl_FragColor = vec4(vec3(0.02, 0.0, 0.0) * a, a); }`,
      premultipliedAlpha: true,
    }));
    this.coreShadow.material.blending = THREE.CustomBlending; this.coreShadow.material.blendSrc = THREE.OneFactor; this.coreShadow.material.blendDst = THREE.OneMinusSrcAlphaFactor;
    this.coreShadow.renderOrder = 40; this.coreShadow.frustumCulled = false; this.coreShadow.visible = false;
    this.scene.add(this.coreShadow);
    this.coreRefl.u.uFlipY.value = 1;
  }

  // The map is an OVERLAY: it draws above the ruby (which stays with us),
  // over a soft veil that quiets the scene behind it
  _buildMap() {
    this.mapVeil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x050000, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
    this.mapVeil.renderOrder = 44; this.mapVeil.frustumCulled = false; this.mapVeil.visible = false;
    this.scene.add(this.mapVeil);
    // the map itself: its lines are drawn on, then the land fills (mapShader)
    const mu = { map: { value: this._blank }, tLines: { value: this._blank }, uOpacity: { value: 0 }, uDraw: { value: 0 }, uFill: { value: 0 }, uTime: { value: 0 } };
    const mm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(mapShader, mu));
    mm.renderOrder = 45; mm.frustumCulled = false; this.scene.add(mm);
    this.map = { mesh: mm, u: mu };
  }

  // ------------------------------------------------------------ layout
  resize() {
    const c = this.stage.renderer.domElement;
    const vw = c.clientWidth || innerWidth, vh = c.clientHeight || innerHeight;
    const cam = this.camera;
    cam.aspect = vw / vh;
    this.camDist = vh / 2 / Math.tan(THREE.MathUtils.degToRad(this.fov / 2));
    cam.near = this.camDist * 0.05; cam.far = this.camDist * 20;
    cam.updateProjectionMatrix();
    const L = this.layout;
    L.vw = vw; L.vh = vh;
    L.fs = Math.min(vw / FW, vh / FH);                  // Figma frame, contained
    L.bs = Math.max(vw / BOX_W, vh / FH);               // plate box (1820 × 1024), covering
    // the surface (Crystal World) is laid out frame-exact in Figma — its image
    // IS the 1440 × 1024 frame — so it covers the screen from the frame, and
    // the stones on its pedestals use the same scale
    L.hs = Math.max(vw / FW, vh / FH);
    L.BH = FH * L.bs;                                   // one plate height = one unit of travel
    const pr = this.stage.renderer.getPixelRatio();
    this.dustU.uVW.value = vw; this.dustU.uVH.value = vh; this.dustU.uPR.value = pr;
    for (const p of Object.values(this.plates)) p.u.uRes.value.set(vw * pr, vh * pr);
    for (const g of [...this.gems, this.gemGlow, this.fall.gem]) g.u.uRes.value.set(vw * pr, vh * pr);
    this.onResize?.(L);
  }
  // design px (Figma frame) → screen px
  fx(x) { return (x - FW / 2) * this.layout.fs; }
  fy(y) { return (FH / 2 - y) * this.layout.fs; }

  // ------------------------------------------------------------ input
  setPointer(nx, ny) {
    if (Math.abs((nx - 0.5) * 2 - this.pointer.tx) + Math.abs((ny - 0.5) * 2 - this.pointer.ty) > 0.002) this._ptrAt = performance.now();
    this.pointer.tx = (nx - 0.5) * 2; this.pointer.ty = (ny - 0.5) * 2; this.pointer.nx = nx; this.pointer.ny = ny;
  }
  addTurn(dx) { this.userTurn = Math.max(-1, Math.min(1, this.userTurn + dx)); }

  /** Screen-space rect of each hero gem (normalized 0..1), for picking. */
  gemAt(nx, ny) {
    const L = this.layout, x = (nx - 0.5) * L.vw, y = (0.5 - ny) * L.vh;
    for (const g of this.gems) {
      const m = g.mesh;
      if (!m.visible || g.u.uOpacity.value < 0.2) continue;
      const hw = m.scale.x * 0.5 * 0.8, hh = m.scale.y * 0.5 * 0.8;
      if (Math.abs(x - m.position.x) < hw && Math.abs(y - m.position.y) < hh) return g.key;
    }
    return null;
  }
  gemScreen(key) {
    const g = this.gems.find((e) => e.key === key); if (!g) return null;
    const L = this.layout, m = g.mesh;
    // just below its pedestal
    return { x: m.position.x / L.vw + 0.5, y: 0.5 - (m.position.y - m.scale.y * 0.5 - 70 * L.hs) / L.vh };
  }

  // ------------------------------------------------------------ frame
  update(dt, smp) {
    this.time += dt; this._dt = dt;
    // the world behind the stones softens while a birthstone is being chosen
    this._bgBlur = (this._bgBlur || 0) + ((this.bgBlur ? 1 : 0) - (this._bgBlur || 0)) * (1 - Math.exp(-dt * 5));
    if (this._bgBlur < 0.002) this._bgBlur = 0;
    const S = smp.state, L = this.layout, t = this.time;
    const P = this.pointer;
    P.x += (P.tx - P.x) * Math.min(1, dt * 2.2); P.y += (P.ty - P.y) * Math.min(1, dt * 2.2);

    // ---- the living world (all inside the plate shader — no extra passes):
    // a 2.5D depth parallax led by the guest's pointer / hand, or by a slow
    // drift of its own when nobody is there; a camera that pushes in and
    // drifts with the scroll; and a little inertia, the world lagging a fast scroll
    const nowMs = performance.now();
    const here = nowMs - (this._ptrAt || -1e9) < 4000 ? 1 : 0;
    this._presence = (this._presence || 0) + (here - (this._presence || 0)) * Math.min(1, dt * 1.2);
    const pr_ = this._presence, ax = Math.sin(t * 0.11) * 0.45, ay = Math.sin(t * 0.083 + 1.3) * 0.3;
    const dX = P.x * pr_ + ax * (1 - pr_), dY = P.y * pr_ + ay * (1 - pr_);
    const su = this.scrollU || 0;
    const lagT = Math.max(-1, Math.min(1, (this.scrollVel || 0) * 0.03));
    this._lag = (this._lag || 0) + (lagT - (this._lag || 0)) * Math.min(1, dt * 3);
    this._par = { x: dX * 0.007 + Math.sin(su * 0.45) * 0.004, y: -dY * 0.005 + this._lag * 0.008 };
    this._dolly = 0.035 * (0.5 + 0.5 * Math.sin(su * 0.7 - 1.2));
    this._lightOn = (this._lightOn || 0) + (pr_ * 0.55 - (this._lightOn || 0)) * Math.min(1, dt * 2);
    this.userTurn *= Math.pow(0.2, dt);

    const camY = S["cam.y"], zoom = S["cam.zoom"] * (1 + Math.sin(t * 0.12) * 0.004);   // a slow breath
    const tint = lin(S.tint), gradMid = lin("#420000").lerp(lin("#1c0000"), S.grad);

    // ---- which environments are on screen: the two ends of this move
    const on = new Set([smp.from.set, smp.to.set]);
    if (smp.k >= 1) { on.clear(); on.add(smp.to.set); }
    if (smp.to.also) on.add(smp.to.also);
    if (smp.k < 1 && smp.from.also) on.add(smp.from.also);
    const moving = smp.move && smp.k > 0 && smp.k < 1;

    // ---- the camera: authored moves (Theatre) on top of the pixel-exact rest pose
    const ac = this.authored.camera, cam = this.camera;
    cam.position.set(ac.x, ac.y, this.camDist * (1 - ac.zoom));
    cam.rotation.set(THREE.MathUtils.degToRad(ac.tilt), 0, THREE.MathUtils.degToRad(ac.roll));

    // ---- how we get from one place to the next: the liquid cross-dissolve.
    // Between the surface and the cave it is a descent — the ground sinks
    // away above us as the world beneath rises through it (see _liquidPose)
    const liquid = moving ? this._liquidPose(smp) : null;
    // underground is one cave: environments at the same height morph in place
    const inPlace = liquid && SETS[smp.from.set].y === SETS[smp.to.set].y;
    const fromSide = new Set([smp.from.set, smp.from.also].filter(Boolean));

    for (const [name, p] of Object.entries(this.plates)) {
      const outgoing = fromSide.has(name) && !(smp.to.set === name);
      let off = (p.def.y - camY) * L.BH, grow = 1;
      if (liquid && inPlace) {
        // the same cave, changing: no travel, only a slow breath of scale
        grow = 1 + this.authored.morph.breathe * Math.sin(Math.PI * liquid.e);
      } else if (liquid) {
        // outgoing drifts on in the direction of travel and pushes in;
        // incoming arrives from the other side and settles
        const pl = this._placeMotion(outgoing, liquid, L);
        off = pl.off; grow = pl.grow;
      }
      const show = on.has(name) && Math.abs(off) < L.BH * 1.1;
      p.mesh.visible = show;
      if (!show) continue;
      if (p.u.map.value === this._blank) { const tx = this.t(p.url); if (tx !== this._blank) p.u.map.value = tx; else this._load(p.url); }
      const img = p.u.map.value.image;
      const ia = img ? img.width / img.height : BOX_W / FH;
      const ext = 1.03;   // a little beyond the box so pointer parallax never shows an edge
      const bw = p.def.frame ? FW : BOX_W, ps = p.def.frame ? L.hs : L.bs;
      p.u.uUvScale.value.set(ext * Math.min(1, (bw / FH) / ia), ext * Math.min(1, ia / (bw / FH)));
      p.mesh.scale.set(bw * ps * zoom * ext * grow, FH * ps * zoom * ext * grow, 1);
      p.mesh.position.set(-P.x * 10, off * zoom + P.y * 7, 0);
      p.u.uOp.value = S["op." + name] ?? 1;
      p.u.uReveal.value = name === "stage" ? S["reveal.stage"] : 1;
      p.u.uGradMid.value.copy(gradMid);
      p.u.uTint.value.copy(tint);
      p.u.uHeat.value = S.heat;
      p.u.uTime.value = t;
      p.u.uVeil.value = (S.veil || 0) * this.authored.liquid.veil;
      // liquid
      p.u.uLiqRole.value = liquid ? (outgoing ? 2 : 1) : 0;
      if (liquid) {
        p.u.uLiq.value = liquid.p; p.u.uLiqDir.value = liquid.dir;
        p.u.uDistortion.value = this.authored.liquid.distortion; p.u.uSeam.value.copy(liquid.seam);
        const mo = this.authored.morph;
        p.u.uLiqSoft.value = inPlace ? mo.softness : liquid.fall ? 1.1 : 0;
        p.u.uLiqDisp.value = inPlace || liquid.fall ? 0 : 1;
        p.u.uSeamGain.value = inPlace ? mo.seam : liquid.fall ? 0 : 1;     // (the fall: a broad soft wash under its veil)
      }
      p.u.uRed.value = S.red ?? 0;
      p.u.uBlur.value = this._bgBlur;
      p.u.uPar.value.set(this._par.x, this._par.y); p.u.uDolly.value = this._dolly;
      p.u.uLight.value.set(this.pointer.nx ?? 0.5, 1 - (this.pointer.ny ?? 0.5), this._lightOn * (p.def.frame ? 0.45 : 1));
    }
    // the stage's polish spreads outward from the finished ruby
    const pr = this.stage.renderer.getPixelRatio();
    this.plates.stage.u.uRevealC.value.set((this.fx(S["core.cx"]) + L.vw / 2) * pr, (this.fy(S["core.cy"]) + L.vh / 2) * pr);

    // ---- dust (world-locked, so it streams past as the camera travels)
    const du = this.dustU;
    du.uTime.value = t; du.uCamY.value = camY * L.BH; du.uAmount.value = S.dust; du.uColor.value.copy(lin(S.dustColor));
    du.uPointer.value.set(P.x, P.y);

    // ---- hero gems, resting on the pedestals of whichever surface is in view
    const surface = on.has("hero2") ? "hero2" : on.has("hero") ? "hero" : null;
    const gemsVisible = !!surface;
    // the stones rest in their place: they travel and dissolve with it
    const gOut = !!surface && fromSide.has(surface) && smp.to.set !== surface;
    const gPlace = liquid && !inPlace ? this._placeMotion(gOut, liquid, L) : { off: surface ? (SETS[surface].y - camY) * L.BH : 0, grow: 1 };
    const gOff = gPlace.off, gz = zoom * gPlace.grow;
    const gLiq = (u) => {
      u.uLiqRole.value = liquid && !inPlace ? (gOut ? 2 : 1) : 0;
      if (liquid) { u.uLiq.value = liquid.p; u.uLiqDir.value = liquid.dir; u.uDistortion.value = this.authored.liquid.distortion; u.uLiqTime.value = t; }
    };
    const bs = L.hs;                                    // the pedestals' scale (see resize)
    for (const g of this.gems) {
      g.mesh.visible = gemsVisible;
      if (!gemsVisible) continue;
      if (g.u.map.value === this._blank) g.u.map.value = this.t(ASSETS.gems[g.key][0]);
      const a = SLOTS["hero." + g.key], b = SLOTS["sel." + g.key], s = S["gems.sel"];
      const cx = lerp(a[0], b[0], s), cy = lerp(a[1], b[1], s), h = lerp(a[2], b[2], s) * 1.03;
      const float = Math.sin(t * 0.7 + g.i * 1.3) * 4;
      g.mesh.scale.set(h * g.aspect * bs * gz, h * bs * gz, 1);
      g.mesh.position.set((cx - FW / 2) * bs * gz - P.x * 10, ((FH / 2 - cy) * bs + float * bs) * gz + gOff * zoom + P.y * 7, 1);
      if (surface) { const [wx, wy, ws] = this._warp(this.plates[surface], g.mesh.position.x, g.mesh.position.y); g.mesh.position.x = wx; g.mesh.position.y = wy; g.mesh.scale.multiplyScalar(ws); }
      const isRuby = g.key === "ruby";
      // a birthstone chosen (or previewed): it lights up, the others step back
      const fk = 1 - Math.exp(-this._dt * 6);
      g.focus = (g.focus || 0) + ((this.focusGem ? (this.focusGem === g.key ? 1 : -1) : 0) - (g.focus || 0)) * fk;
      const back = Math.max(0, -g.focus), lit = Math.max(0, g.focus);
      const fallen = isRuby ? ((S.fall || 0) >= 0.25 && (S.fall || 0) < 1.999 ? 0 : 1) : 1;   // (the fall takes it over once chosen)
      g.u.uOpacity.value = (isRuby ? S["gems.ruby"] * fallen : S["gems.op"] * lerp(1, 0.3, S["gems.dim"])) * (1 - back * 0.6);
      if (!isRuby) g.u.uOpacity.value *= 1 - (this.fall.veilOp || 0);     // (under the chosen ruby's veil)
      if (isRuby) this._rubyPose = { x: g.mesh.position.x, y: g.mesh.position.y, h: h * bs * gz };
      // …and every stone but the one for the chosen month blurs with the world
      g.u.uBlur.value = this._bgBlur * (1 - lit);
      g.u.uBright.value = 1 + lit * 0.25; g.u.uSparkle.value = (isRuby ? 0.25 : 0.12) + lit * 0.35; g.u.uTime.value = t + g.i;
      gLiq(g.u);
    }
    // the ruby's warm glow on the selected frame (Figma ellipse 230 × 189)
    const rg = this.gemGlow;
    const rubyLit = Math.max(0, this.gems.find((g) => g.key === "ruby")?.focus || 0);
    const glow = Math.max(S["gems.glow"], rubyLit * 0.8);
    rg.mesh.visible = gemsVisible && glow > 0.01 && !((S.fall || 0) > 0.03 && (S.fall || 0) < 0.999);
    rg.mesh.scale.set(420 * bs * gz, 380 * bs * gz, 1);
    rg.mesh.position.set((721 - FW / 2) * bs * gz - P.x * 10, (FH / 2 - 627) * bs * gz + gOff * zoom, 0.5);
    if (surface) { const [wx, wy, ws] = this._warp(this.plates[surface], rg.mesh.position.x, rg.mesh.position.y); rg.mesh.position.x = wx; rg.mesh.position.y = wy; rg.mesh.scale.multiplyScalar(ws); }
    rg.u.uGlow.value = glow * 0.8;
    gLiq(rg.u);
    // the chosen ruby's fall into its world
    this.fall.updateDrop(S.fall || 0, L, t, gemsVisible ? this._rubyPose : null, this.t(ASSETS.gems.ruby[0]), ASSETS.gems.ruby[1], SLOTS["fall.mid"], SLOTS["origin.corundum"]);

    // ---- the protagonist
    this._updateStone(S, smp, t, P);
    this._updateMap(S, t, P);
  }

  _updateStone(S, smp, t, P) {
    const L = this.layout, fs = L.fs;
    const st = this.stone, u = st.u;
    const f = Math.max(0, Math.min(4, S["stone.form"]));
    const i0 = Math.min(3, Math.floor(f)), i1 = Math.min(4, i0 + 1), mix = f - i0;
    const urlA = ASSETS.forms[i0], urlB = ASSETS.forms[i1];
    u.tA.value = this.t(urlA); u.tB.value = this.t(urlB);
    if (u.tA.value === this._blank) this._load(urlA);
    if (u.tB.value === this._blank) this._load(urlB);
    u.uAspA.value = ASSETS.formAspect[i0]; u.uAspB.value = ASSETS.formAspect[i1];
    u.uMix.value = mix; u.uSwap.value = i1 === 4 ? 1 : 0;
    u.uCrack.value = i0 === 3 ? S["stone.crack"] : 0;
    u.uShatter.value = S["stone.shatter"];
    u.uGlint.value = S["stone.glint"]; u.uTurn.value = S["stone.turn"] % 1 === 0 ? 0 : S["stone.turn"];
    u.uGlow.value = S["stone.glow"]; u.uHeat.value = S.heat; u.uTime.value = t;
    u.uOpacity.value = S["stone.op"]; u.uFlash.value = S["core.flash"] * 0.6;
    const h = S["stone.h"] * fs;
    const qx = 1.45, qy = 1.3;                        // room for glow and parting fragments
    u.uQuad.value.set(qx, qy);
    const float = Math.sin(t * 0.55) * 5 * fs;
    const cx = this.fx(S["stone.cx"]), cy = this.fy(S["stone.cy"]) + float;
    st.mesh.visible = S["stone.op"] > 0.002;
    st.mesh.scale.set(h * qx, h * qy, 1);
    st.mesh.position.set(cx + P.x * 4, cy - P.y * 3, 2);
    const tilt = -THREE.MathUtils.degToRad(S["stone.tilt"] || 0);   // (clockwise on screen, in degrees)
    st.mesh.rotation.z = Math.sin(t * 0.35) * 0.012 + this.userTurn * 0.08 + tilt;

    // ---- in 3D from corundum until the cleavage flash, when the fragments
    // (a flat photograph) take over; the flat quad then carries only the glow
    const model = this.corundum;
    const s3 = model ? null : this.stone3d;           // the supplied model wins over the reconstruction
    if (this.stone3d && model) this.stone3d.mesh.visible = false;
    // the supplied model carries the stone right through the break (its own 3D
    // fragments); the reconstruction hands over to the fragments photo at the flash
    const inPhase = st.mesh.visible && (model ? true : (i1 < 4 || mix < 0.5));
    const use3d = inPhase && !!(model || s3);
    u.uGlowOnly.value = use3d ? 1 : 0;
    // with the model, the glow sits behind it and is hidden where the stone is
    st.mesh.material.depthTest = !!(use3d && model);
    if (use3d && model) st.mesh.position.z = -h * 0.5;
    if (model) {
      model.mesh.visible = use3d;
      if (use3d) {
        const still = 1 - Math.min(1, S["stone.crack"] * 1.5);
        const turn = S["stone.turn"] % 1 === 0 ? 0 : S["stone.turn"];
        const ease = turn < 0.5 ? 4 * turn ** 3 : 1 - Math.pow(-2 * turn + 2, 3) / 2;
        model.mesh.rotation.set(-P.y * 0.08 * still,
          MODEL_YAW + (Math.sin(t * 0.35) * 0.3 + P.x * 0.2 + this.userTurn * 1.2) * still + ease * Math.PI * 2,
          Math.sin(t * 0.35) * 0.012 * still + tilt);
        model.mesh.rotation.order = "ZYX";            // the tilt is a screen-space lean, not turned by the yaw
        const k = h / model.height;
        model.mesh.scale.set(k, k, k);
        model.mesh.position.set(cx + P.x * 4, cy - P.y * 3, 0);
        // ONE layer: the clear corundum's art is the only artwork, and its red
        // rises evenly from faint to full across forged → heat → formed (form
        // 0 → 3), ending all red — no stage images, no sweeping front
        const red = i1 === 4 ? 1 : Math.min(1, f / 3);
        model.setRed(red);
        if (i1 === 4) u.uMix.value = 0;
        model.setPhotos(u);
        const mu0 = model.uniforms, crystal = this.t(ASSETS.forms[0]);
        if (crystal !== this._blank) {
          mu0.tA.value = mu0.tB.value = crystal; mu0.uAspA.value = mu0.uAspB.value = ASSETS.formAspect[0];
          mu0.uMix.value = 0; mu0.uSwap.value = 0;
        }
        // (a machine that can't keep up gets a lower-resolution refraction pass: RubyJourney)
        const mu = model.uniforms;
        // (and, the other way: as the fallen ruby arrives, the corundum's shards
        // fly in and close over it — stone.assemble 0 → 1 — their seams
        // glowing as they meet, then sealing into clear crystal)
        const asm = S["stone.assemble"] ?? 1;
        const seam = asm > 0.45 && asm < 1 ? Math.sin(Math.PI * (asm - 0.45) / 0.55) : 0;
        mu.uCrack.value = i0 === 3 ? S["stone.crack"] : seam * 0.9; mu.uGlint.value = S["stone.glint"];
        mu.uShatter.value = i1 === 4 ? S["stone.shatter"] : asm < 1 ? 0.6 * Math.pow(1 - asm, 1.4) : 0;   // its fragments part (0.35 = open, 1 = gone)
        mu.uDim.value = S["map.op"] * 0.6;                        // behind the map overlay it recedes…
        model.setBlur(S["map.op"]);                               // …and falls out of focus (back in focus as it leaves)
        mu.uTime.value = t; mu.uFlash.value = S["core.flash"] * 0.6;
        model.setOpacity(S["stone.op"]);
        this.scene.environmentRotation.set(0, t * 0.05, 0);
      }
    }
    if (s3) {
      s3.mesh.visible = use3d;
      if (use3d) {
        if (i1 === 4) u.uMix.value = 0;               // (the rough, cracking, until the swap)
        u.uTurn.value = 0;                            // no fake squash: it really turns
        // idle sway, the Character frame's full orbit, the guest's hand / pointer —
        // all settling to face-on as the stone cracks, so the swap is seamless
        const still = 1 - Math.min(1, S["stone.crack"] * 1.5);
        const turn = S["stone.turn"] % 1 === 0 ? 0 : S["stone.turn"];
        const ease = turn < 0.5 ? 4 * turn ** 3 : 1 - Math.pow(-2 * turn + 2, 3) / 2;
        s3.mesh.rotation.set(-P.y * 0.08 * still, (Math.sin(t * 0.35) * 0.3 + P.x * 0.2 + this.userTurn * 1.2) * still + ease * Math.PI * 2, (Math.sin(t * 0.35) * 0.012) * still + tilt);
        s3.mesh.rotation.order = "ZYX";
        s3.mesh.scale.set(h, h, h);
        // sit the relief so its mean depth is on the frame plane: the Figma size holds
        s3.mesh.position.set(cx + P.x * 4, cy - P.y * 3, -h * STONE_DEPTH * 0.55);
      }
    }

    // ---- the cut ruby inside, then alone
    const c = this.core, cu = c.u;
    const gemTex = this.t(ASSETS.gems.ruby[0]);
    cu.tA.value = gemTex; cu.tB.value = gemTex; cu.uAspA.value = cu.uAspB.value = ASSETS.gems.ruby[1];
    cu.uMix.value = 0; cu.uSwap.value = 1; cu.uGlow.value = 0.25 + S["core.flash"] * 0.5;
    // the chosen ruby, inside the corundum as it fades in around it (fall 1.3 → 2):
    // it sinks into the crystal's heart, shrinking, and dissolves into it
    const fl = S.fall || 0, gin = fl >= 1.3 && fl < 1.999 ? (fl - 1.3) / 0.7 : -1;
    const innerOp = gin >= 0 ? 1 - smoothstep01(gin, 0.45, 0.9) : 0;
    const coreOp = Math.max(S["core.op"], innerOp);
    cu.uFlash.value = S["core.flash"]; cu.uSparkle.value = 1; cu.uTime.value = t; cu.uOpacity.value = coreOp;
    cu.uQuad.value.set(1.2, 1.2);
    // on its way back to the pedestal it moves from the frame's scale to the
    // pedestals' (L.hs) and floats in step with the hero gems, so the loop
    // back to the start is seamless
    const onPedestal = smp.to.id === "return";
    const w = onPedestal ? (smp.k < 0.5 ? 4 * smp.k ** 3 : 1 - Math.pow(-2 * smp.k + 2, 3) / 2) : 0;
    const ms = lerp(fs, L.hs, w);
    const inner = innerOp > 0 && S["core.op"] < 0.01;
    const ch = (inner ? S["stone.h"] * 0.4 / 1.03 : S["core.h"]) * ms * 1.03;
    const ground = S["core.ground"] || 0;              // standing on the floor: no float
    const cf = onPedestal ? Math.sin(t * 0.7 + 2 * 1.3) * 4 * ms * clamp01((smp.k - 0.8) * 5) : Math.sin(t * 0.5 + 1) * 4 * fs * (1 - ground);
    c.mesh.visible = coreOp > 0.002;
    c.mesh.scale.set(ch * 1.2, ch * 1.2, 1);
    const ccx = inner ? S["stone.cx"] : S["core.cx"], ccy = inner ? S["stone.cy"] : S["core.cy"];
    const cpx = (ccx - FW / 2) * ms + P.x * 4 * (onPedestal ? 1 - smp.k : 1) - (onPedestal ? P.x * 10 * smp.k : 0);
    const cpy = (FH / 2 - ccy) * ms + (inner ? 0 : cf) - P.y * 3 * (onPedestal ? 1 - smp.k : 1) + (onPedestal ? P.y * 7 * smp.k : 0);
    c.mesh.position.set(cpx, cpy, 3);
    if (onPedestal && this.plates.hero2.mesh.visible) {                 // (landing on its pedestal: it rides the plate's parallax too)
      const [wx, wy, ws] = this._warp(this.plates.hero2, cpx, cpy), k = smp.k;
      c.mesh.position.x += (wx - cpx) * k; c.mesh.position.y += (wy - cpy) * k; c.mesh.scale.multiplyScalar(1 + (ws - 1) * k);
    }
    // while the 3D stone is breaking, the polished ruby is INSIDE it: depth-
    // tested at the stone's heart, so fragments still in front cover it, and
    // it grows a little as it emerges
    const insideStone = !!(this.corundum && this.corundum.mesh.visible);
    c.mesh.material.depthTest = insideStone;
    if (insideStone) {
      c.mesh.position.z = 0;
      // it is smaller than the stone while inside it, and reaches full size as the fragments part
      const grow = inner ? 1 - 0.5 * smoothstep01(gin, 0.05, 0.85)          // (sinking into the crystal's heart)
        : (0.6 + 0.4 * Math.min(1, S["stone.shatter"] / 0.35)) * (0.9 + 0.1 * Math.min(1, S["core.op"]));
      c.mesh.scale.multiplyScalar(grow);
    }
    c.mesh.rotation.z = onPedestal ? 0 : Math.sin(t * 0.3) * 0.01 * (1 - ground);

    // its contact shadow on the cave floor (a soft dark ellipse at its base)
    const sh = this.coreShadow;
    sh.visible = ground > 0.01 && c.mesh.visible && !insideStone;
    if (sh.visible) {
      sh.material.uniforms.uOpacity.value = ground * S["core.op"];
      sh.scale.set(ch * ASSETS.gems.ruby[1] * 1.5, ch * 0.2, 1);
      sh.position.set(c.mesh.position.x, c.mesh.position.y - ch * 0.47, 2.8);
    }

    // reflection on the polished floor
    const r = this.coreRefl;
    r.mesh.visible = S.floor > 0.01 && c.mesh.visible;
    if (r.mesh.visible) {
      r.u.map.value = gemTex; r.u.uOpacity.value = S["core.op"] * 0.32; r.u.uFade.value = S.floor; r.u.uBright.value = 0.9;
      r.mesh.scale.set(ch * ASSETS.gems.ruby[1], ch, 1);
      r.mesh.position.set(cpx, cpy - ch * 0.98, 1.5);
    }
  }

  _updateMap(S, t, P) {
    const veil = this.mapVeil, L = this.layout;
    veil.visible = S["map.op"] > 0.002;
    veil.material.opacity = S["map.op"] * 0.75;          // the scene goes quiet behind the map; the ruby stays, dimmed
    veil.scale.set(L.vw * 1.2, L.vh * 1.2, 1); veil.position.set(0, 0, 4);
    const m = this.map, fs = this.layout.fs, z = S["map.z"];
    const mt = this.mapTransform(z);
    m.mesh.visible = S["map.op"] > 0.002;
    if (!m.mesh.visible) return;
    m.u.map.value = this.t(ASSETS.map);
    if (m.u.map.value === this._blank) this._load(ASSETS.map);
    m.u.tLines.value = this.t(ASSETS.mapLines);
    if (m.u.tLines.value === this._blank) this._load(ASSETS.mapLines);
    m.u.uOpacity.value = S["map.op"];
    // the line work is TRACED in the type layer (JourneyText: map-trace); the
    // land (and the image's own lines) fill in with it, just behind the pen
    m.u.uDraw.value = S["map.fill"] ?? 1; m.u.uFill.value = S["map.fill"] ?? 1; m.u.uTime.value = this.time;
    m.mesh.scale.set(1254 * fs * mt.scale, 706 * fs * mt.scale, 1);
    m.mesh.position.set(-P.x * 5, -mt.dy * fs + P.y * 4, 1);
  }

  // Where a place sits during a liquid move. The outgoing place drifts on in
  // the direction of travel and pushes in (going down: the ground rises
  // away overhead as we sink); the incoming one arrives from the other side
  // and settles. `travel` on a key scales the drift (the descent from the
  // surface travels much further than a move inside the cave).
  _placeMotion(outgoing, liquid, L) {
    const lv = this.authored.liquid, e = liquid.e, d = lv.drift * liquid.travel;
    return outgoing
      ? { off: liquid.dir * d * e * L.BH, grow: 1 + lv.push * liquid.travel * e }
      : { off: -liquid.dir * d * (1 - e) * L.BH, grow: 1 + lv.settle * (1 - e) };
  }
  // The liquid cross-dissolve for this frame: progress, direction (rises
  // from below going down, pours from above going up) and the seam colour.
  _liquidPose(smp) {
    // `lead` on a key: the move opens with something else (the stone rising)
    // and the dissolve starts that far in
    const lead = smp.to.lead || 0, k = Math.min(1, Math.max(0, (smp.k - lead) / (1 - lead)));
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    return { p: e, e, dir: smp.to.move === "up" ? -1 : 1, travel: smp.to.travel || 1, seam: lin(smp.to.seam || "#e6d3b0"), fall: !!smp.to.fall };
  }

  // Where a point drawn on plate p appears once the plate shader's depth
  // parallax and dolly have moved it (mirrors shaders.js plateShader), and how
  // much it scales — so things resting on a plate (the hero's stones on their
  // pedestals) move with it.
  _warp(p, x, y) {
    const m = p.mesh, sx = m.scale.x, sy = m.scale.y;
    const vu = (x - m.position.x) / sx + 0.5, vv = (y - m.position.y) / sy + 0.5;
    const tt = Math.max(0, Math.min(1, (0.62 - vv) / 0.62)), near = tt * tt * (3 - 2 * tt);
    const D = this._dolly * (0.6 + 0.4 * near), w = 0.3 + 0.7 * near;
    const nu = 0.5 + (vu - 0.5) * (1 + D) - this._par.x * w, nv = 0.5 + (vv - 0.5) * (1 + D) - this._par.y * w;
    return [x + (nu - vu) * sx, y + (nv - vv) * sy, 1 + D];
  }

  // Compile every shader before it's needed: a material's first appearance
  // (the 3D corundum, the map, the seal, the fall) otherwise stalls that frame
  // while the GPU driver builds it — a visible stutter mid-scroll. Everything
  // is made visible for one compile, then put back.
  _precompile() {
    const r = this.stage.renderer, hidden = [];
    this.scene.traverse((o) => { if ((o.isMesh || o.isPoints) && !o.visible) { hidden.push(o); o.visible = true; } });
    // (compileAsync gathers the materials at once and lets the driver finish in
    // parallel: visibility goes straight back — the engine sets it every frame)
    try { if (r.compileAsync) r.compileAsync(this.scene, this.camera).catch(() => {}); else r.compile(this.scene, this.camera); } catch (_) {}
    // …and one real render, off screen, with everything shown: the 3D stone's
    // refraction buffer, every texture upload and the CORUNDUM title's canvas
    // all happen now (on the home screen), not on their first frame mid-scroll
    // (that first frame had stalls of 200–300 ms)
    if (this.corundum && this.ready) {
      try {
        for (const p of Object.values(this.plates)) { const tx = this.t(p.url); if (tx !== this._blank) p.u.map.value = tx; }   // (every cave's image attached)
        this.corundumTitle.update({ opacity: 1, dy: 0, ls: 6, wipe: 1 }, this.layout);
        this.corundumTitle.mesh.visible = true;
        const size = r.getDrawingBufferSize(new THREE.Vector2());
        const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y));
        const prev = r.getRenderTarget();
        r.setRenderTarget(rt); r.render(this.scene, this.camera); r.setRenderTarget(prev);
        rt.dispose();
      } catch (_) {}
      this.corundumTitle.mesh.visible = false;
    }
    for (const o of hidden) o.visible = false;
  }

  /** Map motion shared by the WebGL map and the DOM routes/labels on it. */
  mapTransform(z) {
    if (z <= 1) { const e = 1 - Math.pow(1 - z, 3); return { scale: 0.8 + 0.2 * e, dy: (1 - e) * 140 }; }
    const e = Math.pow(z - 1, 2); return { scale: 1 - 0.14 * e, dy: e * 110 };
  }
}
