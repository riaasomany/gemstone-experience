// =========================================================================
//  FallFX.js — choosing the ruby: the fall into its world.
//
//  After diamond-journey.com's opening, in our world: as the ruby is chosen
//  the hero veils into a warm gradient and fine light streaks rain down and
//  converge on the stone as it lifts; it falls — streaks trailing, speed lines
//  rushing past as the camera drops into the cave — lands at the centre with
//  a horizontal glint, then sinks into the depth as RUBY rises in.
//
//  (In use now: updateDrop, the quiet version: a maroon-black glow, the ruby
//  gliding to the centre and into the corundum. The streak version below,
//  update(), is kept but unused.)
//
//  Everything is a pure function of the `fall` channel (0 → 1 over the
//  descent key), so scrolling scrubs it and scrolling back rewinds it.
//    0.00–0.10  the chosen ruby (its pose is handed over from the pedestal)
//    0.08–0.42  gather: streaks converge on it as it lifts, the world veils
//    0.40–0.80  the drop (the camera travels down with it)
//    0.78–0.90  landing: the glint
//    0.86–1.00  it sinks away; the cave is revealed
// =========================================================================

import * as THREE from "three";

const FW = 1440, FH = 1024;
const N = 150;                                  // light streaks
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (x, a, b) => clamp01((x - a) / (b - a));
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const bell = (x) => Math.sin(Math.PI * clamp01(x));

// the drop: slow to start, full speed through the middle, easing into its
// landing with a touch of overshoot (value 0 → 1; velocity for the trails)
function drop(d) {
  if (d <= 0) return { y: 0, v: 0 };
  if (d < 0.72) { const k = d / 0.72; return { y: 0.93 * k * k, v: 2 * 0.93 * k / 0.72 }; }
  const k = (d - 0.72) / 0.28;
  const y = 0.93 + 0.07 * easeOut(k) + Math.sin(k * Math.PI) * 0.035 * (1 - k);
  return { y, v: Math.max(0, (0.07 * 3 * Math.pow(1 - k, 2)) / 0.28) };
}

export class FallFX {
  /** @param {THREE.Scene} scene  @param {(order:number)=>{mesh,u}} sprite  the engine's sprite factory */
  constructor(scene, sprite) {
    // ---- the veil: a soft gradient the hero world dissolves into
    this.veilU = { uOpacity: { value: 0 }, uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() },
      uRadial: { value: 0 }, uC: { value: new THREE.Vector2(0.5, 0.5) }, uAsp: { value: 1 },
      uHalo: { value: 0 }, uHaloR: { value: 0.2 }, uHaloC: { value: new THREE.Color("#c2142e").convertSRGBToLinear() },
      uSmoke: { value: 0 }, uTime: { value: 0 } };
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.veilU, transparent: false, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // linear (top → bottom) or radial (uTop at uC, falling off to uBot)
      // (+ a soft halo of the ruby's own light around it: a smooth falloff
      // over the whole screen, never a visible edge; + uSmoke: slow red smoke
      // drifting in from the edges and a few soft out-of-focus embers)
      fragmentShader: /* glsl */`
        uniform float uOpacity, uRadial, uAsp, uHalo, uHaloR, uSmoke, uTime; uniform vec3 uTop, uBot, uHaloC; uniform vec2 uC; varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
        float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + 17.3; a *= 0.5; } return v; }
        void main(){
          vec3 lin = mix(uBot, uTop, smoothstep(0.0, 1.0, vUv.y));
          vec2 sp = vUv * vec2(uAsp, 1.0);
          float r = length((vUv - uC) * vec2(uAsp, 1.0));
          vec3 rad = mix(uTop, uBot, smoothstep(0.0, 0.95, r));
          if (uSmoke > 0.001) {
            // smoke: warped fbm, drifting over the whole screen, a little thinner at the centre
            float t = uTime * 0.025;
            vec2 q = vec2(fbm(sp * 1.6 + vec2(t, -t * 0.6)), fbm(sp * 1.6 + vec2(5.2 - t * 0.7, 1.3 + t)));
            float sm = fbm(sp * 3.1 + q * 2.8 + vec2(-t * 0.5, t * 0.3));
            float sm2 = fbm(sp * 5.5 - q * 1.7 + vec2(t * 0.4, -t * 0.2) + 31.0);           // smaller, scattered patches
            float edge = smoothstep(0.18, 0.75, length((vUv - 0.5) * vec2(uAsp, 1.0)));
            float dens = max(smoothstep(0.44, 0.88, sm), smoothstep(0.52, 0.9, sm2) * 0.8) * (0.55 + 0.45 * edge);   // (across the whole screen; a touch thinner at the centre)
            float wisp = smoothstep(0.55, 0.78, fbm(sp * 7.0 + q * 3.0 - t)) * dens;      // fine filaments
            float grain = 0.7 + 0.6 * noise(sp * 120.0 + q * 20.0);                          // its grain
            vec3 smoke = (vec3(0.17, 0.01, 0.007) * dens + vec3(0.5, 0.05, 0.025) * wisp * 0.45) * grain;
            // soft out-of-focus embers, drifting up slowly
            vec3 bok = vec3(0.0);
            for (int i = 0; i < 7; i++) {
              float fi = float(i);
              vec2 c = vec2(hash(vec2(fi, 1.3)) * uAsp, fract(hash(vec2(fi, 7.1)) + uTime * (0.006 + 0.006 * hash(vec2(fi, 3.3)))));
              float rr = 0.018 + 0.03 * hash(vec2(fi, 9.7));
              float d = length(sp - c) / rr;
              float disc = smoothstep(1.0, 0.75, d) * (0.55 + 0.45 * smoothstep(0.4, 0.95, d));   // brighter rim, as a lens renders it
              float tw = 0.6 + 0.4 * sin(uTime * (0.4 + hash(vec2(fi, 2.2))) + fi * 3.0);
              bok += vec3(0.5, 0.15, 0.03) * disc * tw * (0.2 + 0.5 * hash(vec2(fi, 5.5)));
            }
            rad += (smoke + bok * 0.16) * uSmoke;
          }
          float hr = r / uHaloR;
          rad += uHaloC * uHalo * (exp(-hr * hr * 1.6) * 0.7 + exp(-hr * 1.4) * 0.3);
          gl_FragColor = vec4(mix(lin, rad, uRadial) * uOpacity, uOpacity); }`,
    }));
    // (in three's opaque list, premultiplied: drawn after the cave plates but
    // BEFORE the transmissive 3D corundum, so the wash never covers the stone)
    this.veil.renderOrder = 36; this.veil.frustumCulled = false; this.veil.visible = false;
    scene.add(this.veil);

    // ---- the streaks: thin instanced quads, placed entirely in the vertex shader
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
    g.instanceCount = N;
    const seed = new Float32Array(N * 4);
    let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N * 4; i++) seed[i] = rnd();
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4));
    this.lineU = {
      uTarget: { value: new THREE.Vector2() }, uView: { value: new THREE.Vector2(1, 1) }, uGather: { value: 0 }, uDrop: { value: 0 },
      uVel: { value: 0 }, uTime: { value: 0 }, uOpacity: { value: 0 }, uPx: { value: 1 }, uGlowMix: { value: 0 },
    };
    this.lines = new THREE.Mesh(g, new THREE.ShaderMaterial({
      // premultiplied: dark ink lines over the light veil (as on diamond-journey),
      // turning into additive light once the world is dark (uGlowMix)
      uniforms: this.lineU, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,   // (a quad built along a line can face either way)
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
        attribute vec4 aSeed;
        uniform vec2 uTarget, uView; uniform float uGather, uDrop, uVel, uTime, uPx;
        varying float vAlong, vAcross, vA;
        void main(){
          vec2 A, B; float a = 0.0, w = 1.3 * uPx;
          // gather: from a fan above, converging on the stone; each line slides in
          // along its direction, shortening as it is absorbed
          float ang = (aSeed.x - 0.5) * 2.3;
          vec2 dir = vec2(sin(ang), cos(ang));
          float e = clamp((uGather - aSeed.z * 0.55) / 0.45, 0.0, 1.0);
          float ee = e * e * (3.0 - 2.0 * e);
          float R0 = (0.45 + 1.0 * aSeed.y) * uView.y;
          vec2 gH = uTarget + dir * R0 * (1.0 - ee);
          float gl = (0.2 + 0.4 * aSeed.w) * uView.y * (1.0 - ee * 0.92);
          float ga = smoothstep(0.0, 0.12, e) * (1.0 - smoothstep(0.82, 1.0, e));
          // drop: the stone's trail (a few lines riding above it) and speed lines
          // rushing up past the camera, both as long as the velocity
          float trail = step(aSeed.z, 0.16);
          float x = (aSeed.x - 0.5) * uView.x * 1.1;
          float yy = fract(aSeed.y - uTime * (0.9 + aSeed.z) * (0.35 + uVel)) - 0.5;
          vec2 sH = vec2(x, yy * uView.y * 1.3);
          float sl = (0.08 + 0.22 * aSeed.w) * uView.y * uVel;
          vec2 tH = uTarget + vec2((aSeed.x - 0.5) * 70.0 * uPx, 30.0 * uPx);
          float tl = (0.15 + 0.35 * aSeed.w) * uView.y * uVel;
          float dropOn = smoothstep(0.0, 0.12, uDrop) * (1.0 - smoothstep(0.8, 1.0, uDrop));
          float sa = dropOn * mix((0.25 + 0.4 * aSeed.w) * step(0.55, aSeed.y), 1.0, trail) * clamp(uVel * 1.4, 0.0, 1.0);   // (fewer speed lines, the trail in full)
          vec2 dH = mix(sH, tH, trail), dT = dH + vec2(0.0, mix(sl, tl, trail));
          float gw = 1.0 - smoothstep(0.0, 0.08, uDrop);
          A = mix(dH, gH, gw); B = mix(dT, gH + dir * gl, gw); a = mix(sa, ga, gw);
          vec2 d = B - A; float L = max(length(d), 1e-3); vec2 n = vec2(-d.y, d.x) / L;
          vec2 p = A + d * (position.y + 0.5) + n * position.x * w;
          vAlong = position.y + 0.5; vAcross = position.x * 2.0; vA = a;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 3.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uOpacity, uGlowMix; varying float vAlong, vAcross, vA;
        void main(){
          float k = pow(1.0 - vAlong, 1.3) * (1.0 - vAcross * vAcross) * vA * uOpacity;
          vec3 ink = mix(vec3(0.30, 0.07, 0.09), vec3(0.55, 0.24, 0.22), vAlong);                      // on the light veil
          vec3 light = mix(vec3(1.0, 0.93, 0.86), vec3(1.0, 0.36, 0.42), 1.0 - pow(1.0 - vAlong, 3.0)); // in the dark: warm white head, ruby tail
          vec3 c = mix(ink * 0.8, light, uGlowMix);
          gl_FragColor = vec4(c * k, k * 0.8 * (1.0 - uGlowMix));
        }`,
    }));
    this.lines.renderOrder = 46; this.lines.frustumCulled = false; this.lines.visible = false;
    scene.add(this.lines);

    // ---- the falling ruby (the engine's sprite, with its warm glow)
    this.gem = sprite(47);
    this.gem.u.uInset.value.set(1 / 2.6, 1 / 2.6);            // room for the glow (it fades well inside the quad)
    this.gem.u.uGlowCol.value.set("#ff2a4a").convertSRGBToLinear();
    this.gem.mesh.visible = false;

    // ---- the landing glint: an anamorphic streak and a soft core
    this.flareU = { uI: { value: 0 }, uTime: { value: 0 }, uHalo: { value: 0 } };
    this.flare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.flareU, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uI, uTime, uHalo; varying vec2 vUv;
        void main(){
          vec2 p = vUv - 0.5;
          float streak = exp(-pow(p.y / 0.018, 2.0)) * exp(-abs(p.x) * 5.5);
          float core = exp(-dot(p * vec2(1.0, 6.0), p * vec2(1.0, 6.0)) * 60.0);
          float star = exp(-pow(p.x / 0.004, 2.0)) * exp(-abs(p.y) * 9.0) * 0.5;
          float halo = exp(-dot(p * vec2(1.0, 5.07), p * vec2(1.0, 5.07)) * 24.0);           // a soft ruby lens streak
          vec3 c = vec3(1.0, 0.86, 0.84) * (streak + core * 1.4 + star) + vec3(0.6, 0.05, 0.12) * exp(-abs(p.x) * 2.5) * exp(-pow(p.y / 0.06, 2.0)) * 0.5;
          c = c * uI + vec3(0.85, 0.06, 0.16) * halo * uHalo;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.flare.renderOrder = 48; this.flare.frustumCulled = false; this.flare.visible = false;
    scene.add(this.flare);

    this.from = null;                          // the ruby's pose on its pedestal, handed over at the start
  }

  /**
   * @param {number} f  the fall channel (0..1)
   * @param {object} L  engine layout (vw, vh, fs)
   * @param {number} t  time (s)
   * @param {{x,y,h}|null} rubyPose  where the ruby gem is drawn right now (world px)
   * @param {THREE.Texture} tex  the ruby's image
   */
  /**
   * The quiet descent (in use; story.js `fall`, 0 → 2). No streaks, no drop:
   *   0.00–0.25  on its pedestal, being chosen (its pose is tracked)
   *   0.16–0.50  the world fades into black with slow red smoke and embers; the ruby
   *              glides to the centre, sharp, with a soft halo and its slow
   *              light sweep, and the RUBY title and its line arrive above it
   *   1.00–1.28  it glides to the corundum's heart; a single light passes
   *              across it as its glow swells…
   *   1.30–1.75  …from 1.30 the ruby inside the corundum takes over
   *              (Journey.js: core) as the clear corundum fades in around it,
   *              and dissolves into the crystal; the dark lifts on the cave
   */
  updateDrop(f, L, t, rubyPose, tex, aspect, mid, land) {
    this.lines.visible = this.flare.visible = false;
    const fs = L.fs;
    const P = (q) => ({ x: (q[0] - FW / 2) * fs, y: (FH / 2 - q[1]) * fs, h: q[2] * fs });
    const M = P(mid), D = P(land); D.h *= 0.4;            // (inside the crystal: Journey.js core, the same size)
    if (rubyPose) this.from = { ...rubyPose };                // (live: the pedestal ruby, wherever the world has carried it)
    const from = this.from || M;

    // ---- the ruby
    let x, y, h, glow = 0.18, bright = 1, sweep = -1;
    if (f < 1) {
      const k = easeIO(seg(f, 0.25, 0.7));
      x = from.x + (M.x - from.x) * k; y = from.y + (M.y - from.y) * k; h = from.h + (M.h - from.h) * k;
      glow = 0.14 + 0.22 * k;
    } else {
      const k = easeIO(seg(f, 1.0, 1.28)), g = f - 1;
      x = M.x + (D.x - M.x) * k; y = M.y + (D.y - M.y) * k; h = M.h + (D.h - M.h) * k;
      const swell = bell(seg(g, 0.06, 0.34));
      glow = 0.36 + 0.4 * swell; bright = 1 + 0.22 * swell;
      sweep = seg(g, 0.05, 0.27);                          // one light passing across it, with the scroll
    }
    y += Math.sin(t * 0.7) * 3 * fs * (f < 1 ? 1 : 1 - seg(f, 1.0, 1.2));   // a slow float, as on its pedestal
    const gu = this.gem.u, on = f >= 0.25 && f < 1.3;
    this.gem.mesh.visible = on;
    if (on) {
      gu.map.value = tex;
      gu.uOpacity.value = 1; gu.uBlur.value = 0; gu.uBright.value = bright; gu.uGlow.value = 0;   // (its glow is the veil's halo)
      // the sprite's sweep: time-led while it waits, scroll-led as it enters the crystal
      if (sweep <= 0 || sweep >= 1) { gu.uSparkle.value = 0.25; gu.uTime.value = t; }
      else { gu.uSparkle.value = Math.max(1e-4, sweep * 0.999 / 3.1); gu.uTime.value = 0; }
      this.gem.mesh.scale.set(h * aspect * 2.6, h * 2.6, 1);
      this.gem.mesh.position.set(x, y, 2.5);
      this.gem.mesh.rotation.z = 0;
    }

    // ---- the veil: maroon at the ruby, black at the edges
    const veil = f < 0.16 || f >= 1.999 ? 0 : f < 1 ? easeIO(seg(f, 0.16, 0.5)) : 1 - easeIO(seg(f, 1.3, 1.75));
    this.veilOp = veil;                                    // (the engine fades the other gems with it: they draw after it)
    this.veil.visible = veil > 0.003;
    if (this.veil.visible) {
      const vu = this.veilU, cx = on ? x : D.x, cy = on ? y : D.y;
      vu.uRadial.value = 1;
      vu.uTop.value.set("#1c0407").convertSRGBToLinear();
      vu.uBot.value.set("#030101").convertSRGBToLinear();
      vu.uSmoke.value = 1; vu.uTime.value = t;
      vu.uOpacity.value = veil;
      vu.uHalo.value = glow * 0.75 * (on ? 1 : 1 - seg(f, 1.3, 1.5)); vu.uHaloR.value = Math.max(0.05, (on ? h : D.h) / (L.vh * 1.1) * 0.9);
      vu.uAsp.value = L.vw / L.vh;
      vu.uC.value.set(cx / (L.vw * 1.1) + 0.5, cy / (L.vh * 1.1) + 0.5);
      this.veil.scale.set(L.vw * 1.1, L.vh * 1.1, 1); this.veil.position.set(0, 0, 0.8);
    }
  }

  // The feel of the fall around the ruby (both movements): fine lines of light
  // gather on it as it is chosen; as it plunges, speed lines rush past and a
  // trail rides above it; the light washes warm → deep ruby, and on the second
  // plunge deep ruby → the cool mineral grey of the corundum's cave; a soft
  // glint as the crystal seals. Restrained: thin, translucent, brief.
  _dropFX(f, L, t, x, y, h) {
    const lu = this.lineU, vu = this.veilU, fs = L.fs;
    let gather = 0, drop = 0, vel = 0, ink = 1, veil = 0, cA = null, cB = null, mix = 0, glint = 0;
    const P = this._pal || (this._pal = {
      warm: [new THREE.Color("#f6e6dc"), new THREE.Color("#d69a98")],
      deep: [new THREE.Color("#5c1020"), new THREE.Color("#120204")],
      mineral: [new THREE.Color("#3a3d44"), new THREE.Color("#0b0b0e")],
    });
    const warm = P.warm, deep = P.deep, mineral = P.mineral;
    if (f < 1) {
      gather = seg(f, 0.2, 0.4);
      const d = seg(f, 0.33, 0.78); drop = d; vel = d > 0 && d < 1 ? Math.min(1, 1.8 * d * d + 0.15) : 0;
      ink = 1 - easeIO(seg(f, 0.36, 0.5));                  // ink on the light, then light in the dark
      veil = 0.55 * Math.sin(Math.PI * seg(f, 0.22, 0.95));
      cA = warm; cB = deep; mix = easeIO(seg(f, 0.3, 0.7));
    } else {
      const g = f - 1;
      const d = seg(g, 0.06, 0.4); drop = d; vel = d > 0 && d < 1 ? Math.min(1, 1.5 * d + 0.2) : 0;
      ink = 0;
      veil = 0.45 * Math.sin(Math.PI * seg(g, 0.02, 0.75));
      cA = deep; cB = mineral; mix = easeIO(seg(g, 0.1, 0.55));
      glint = Math.sin(Math.PI * seg(g, 0.74, 0.92));      // the crystal seals
    }
    const linesOn = false;                                    // (lines and glint off: they read as a glitch — only the colour wash remains)
    glint = 0;
    this.lines.visible = linesOn;
    if (linesOn) {
      lu.uTarget.value.set(x, y + h * 0.1); lu.uView.value.set(L.vw, L.vh);
      lu.uGather.value = gather; lu.uDrop.value = drop; lu.uVel.value = vel * 0.75; lu.uTime.value = t;
      lu.uPx.value = Math.max(0.9, fs * 1.05); lu.uOpacity.value = 0.75; lu.uGlowMix.value = 1 - ink;
    }
    this.veil.visible = veil > 0.003;
    if (this.veil.visible) {
      vu.uTop.value.copy(cA[0]).lerp(cB[0], mix).convertSRGBToLinear();
      vu.uBot.value.copy(cA[1]).lerp(cB[1], mix).convertSRGBToLinear();
      vu.uOpacity.value = veil;
      vu.uHalo.value = glow * 0.75 * (on ? 1 : 1 - seg(f, 1.3, 1.5)); vu.uHaloR.value = Math.max(0.05, (on ? h : D.h) / (L.vh * 1.1) * 0.9);
      this.veil.scale.set(L.vw * 1.1, L.vh * 1.1, 1); this.veil.position.set(0, 0, 0.8);
    }
    this.flare.visible = glint > 0.003;
    if (this.flare.visible) {
      this.flareU.uI.value = glint * 0.8; this.flareU.uHalo.value = 0;
      this.flare.scale.set(640 * fs, 120 * fs, 1);
      const cy = (FH / 2 - this._landY) * fs;
      this.flare.position.set(this._landX, cy, 3.5);
    }
  }

  update(f, L, t, rubyPose, tex, aspect) {
    const active = f > 0.001 && f < 0.999;
    this.veil.visible = this.lines.visible = this.gem.mesh.visible = this.flare.visible = active;
    if (!active) { if (f <= 0.001) this.from = null; return false; }
    if (!this.from && rubyPose) this.from = { ...rubyPose };
    const from = this.from || { x: 0, y: 0, h: 230 * L.fs };
    const fs = L.fs;
    const fy = (y) => (FH / 2 - y) * fs;

    const g = seg(f, 0.08, 0.42), d = seg(f, 0.4, 0.8), land = seg(f, 0.78, 0.92), sink = seg(f, 0.86, 1);
    // ---- the stone: lifts (gather), falls (drop), lands, sinks away
    const lift = easeIO(g);
    const up = { x: from.x * 0.4, y: fy(300), h: from.h * 0.72 };          // drawn up towards the light
    const rest = { x: 0, y: fy(560), h: from.h * 0.78 };                   // the centre of its new world
    const dr = drop(d);
    let x = from.x + (up.x - from.x) * lift, y = from.y + (up.y - from.y) * lift, h = from.h + (up.h - from.h) * lift;
    if (d > 0) { x = up.x + (rest.x - up.x) * dr.y; y = up.y + (rest.y - up.y) * dr.y; h = up.h + (rest.h - up.h) * dr.y; }
    const vel = d > 0 && d < 1 ? clamp01(dr.v / 2.2) : 0;
    // …tumbling a little as it falls (a turn read as a squash), settling as it lands
    const tumble = d > 0 ? (1 - land) : g * 0.3;
    const rot = Math.sin(f * 11.0) * 0.28 * tumble + Math.sin(t * 0.8) * 0.03;
    const squash = 1 - 0.22 * Math.abs(Math.sin(f * 9.0)) * tumble;
    const sk = 1 - 0.75 * easeIO(sink);
    y -= easeIO(sink) * 40 * fs;                                            // into the depth
    const gu = this.gem.u;
    gu.map.value = tex;
    gu.uOpacity.value = 1 - easeIO(seg(sink, 0.35, 1));
    gu.uBright.value = 1 + 0.35 * bell(land) + 0.15 * vel;
    gu.uSparkle.value = 0.25 + 0.4 * bell(land);
    gu.uGlow.value = 0.12 + 0.1 * bell(land);                            // (kept faint: the glow never reaches the quad's edge)
    gu.uTime.value = t;
    this.gem.mesh.scale.set(h * aspect * 2.6 * squash * sk, h * 2.6 * sk, 1);
    this.gem.mesh.position.set(x, y, 2.5);
    this.gem.mesh.rotation.z = rot;

    // ---- the streaks
    const lu = this.lineU;
    lu.uTarget.value.set(x, y + h * 0.1);
    lu.uView.value.set(L.vw, L.vh);
    lu.uGather.value = g; lu.uDrop.value = d; lu.uVel.value = vel; lu.uTime.value = t;
    lu.uPx.value = Math.max(0.8, fs * 1.1);
    lu.uOpacity.value = 1;
    lu.uGlowMix.value = easeIO(seg(f, 0.38, 0.56));                    // ink while the veil is light, light once it's dark

    // ---- the veil: warm light as the streaks gather, deepening to ruby dark as
    // it falls, then parting to show the cave as it lands
    const vu = this.veilU;
    const warmTop = new THREE.Color("#f6e6dc"), warmBot = new THREE.Color("#d69a98");
    const deepTop = new THREE.Color("#7a1626"), deepBot = new THREE.Color("#140204");
    const k = easeIO(d);
    vu.uTop.value.copy(warmTop).lerp(deepTop, k).convertSRGBToLinear();
    vu.uBot.value.copy(warmBot).lerp(deepBot, k).convertSRGBToLinear();
    vu.uOpacity.value = (0.9 + 0.08 * easeIO(seg(f, 0.4, 0.55))) * easeIO(seg(f, 0.06, 0.34)) * (1 - easeIO(seg(f, 0.8, 0.97)));   // (all but opaque while it falls)
    this.veil.scale.set(L.vw * 1.1, L.vh * 1.1, 1);
    this.veil.position.set(0, 0, 0.8);

    // ---- the glint
    this.flareU.uI.value = bell(land) * 1.1 + bell(seg(f, 0.3, 0.44)) * 0.35;   // (and a first spark as it gathers)
    this.flareU.uHalo.value = (0.12 + 0.2 * vel + 0.35 * bell(land)) * gu.uOpacity.value;
    this.flare.scale.set(760 * fs, 150 * fs, 1);
    this.flare.position.set(x, y, 3.5);
    return true;
  }
}
