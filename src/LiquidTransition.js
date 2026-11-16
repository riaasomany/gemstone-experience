// =========================================================================
//  LiquidTransition.js — the Cartier-style "liquid cross-dissolve" between
//  moments, as a screen-space post-processing pass.
//
//  The stage is one continuous live 3D scene, so a cut works like this: the
//  last frame of the outgoing moment is kept (copied every frame while idle),
//  frozen at the instant of the cut, and the live incoming moment rises
//  through it on an organic, domain-warped front with a luminous seam, a push
//  / settle zoom and a brief chromatic split. At p = 0 the output is exactly
//  the frozen frame and at p = 1 exactly the live frame, so both ends are
//  seamless.
//
//  Two ways to drive it:
//    start({ duration, tint })   time-based — every cut in the gesture flow
//    hold(tint) · scrub(p, dir) · release()
//                                 scroll-driven — Explore mode scrubs the
//                                 dissolve itself, forwards and backwards
// =========================================================================

import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";

const copyShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }`,
};

const liquidShader = {
  uniforms: {
    tLive: { value: null }, tPrev: { value: null },
    uProgress: { value: 0 }, uDir: { value: 1 }, uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uDistortion: { value: 0.55 }, uEdge: { value: 1 }, uSplit: { value: 1 },
    uTint: { value: new THREE.Color(0xe6d3b0) },
  },
  vertexShader: copyShader.vertexShader,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tLive, tPrev;
    uniform float uProgress, uDir, uTime, uDistortion, uEdge, uSplit;
    uniform vec2 uResolution;
    uniform vec3 uTint;
    varying vec2 vUv;

    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){
      vec2 i = floor(p), f = fract(p);
      float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }
    float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }

    vec3 sampleRGB(sampler2D t, vec2 uv, vec2 off){
      return vec3(texture2D(t, uv + off).r, texture2D(t, uv).g, texture2D(t, uv - off).b);
    }

    void main(){
      float p = uProgress;
      float mid = sin(p * 3.14159265);                   // 0 at both ends, 1 mid-cut
      float aspect = uResolution.x / uResolution.y;
      vec2 c = vUv - 0.5;
      vec2 q = vec2(vUv.x * aspect, vUv.y);

      // organic front: domain-warped fbm, biased so the new moment rises from
      // below (uDir = 1) or pours in from above when scrolling back (uDir = -1)
      float warp = fbm(q * 1.8 + vec2(0.0, uTime * 0.04));
      float field = fbm(q * 1.4 + warp * 1.6 - vec2(0.0, uTime * 0.02));
      float along = uDir > 0.0 ? 1.0 - vUv.y : vUv.y;
      float g = along * 0.55 + field * 0.45;
      float w = 0.06 + 0.10 * uDistortion;
      float t = mix(1.0 + w, -w, p);
      float m = smoothstep(t - w, t + w, g);               // 0 = outgoing, 1 = incoming
      float edge = pow(1.0 - smoothstep(0.0, w * 1.1, abs(g - t)), 2.0) * step(0.001, mid);

      // outgoing pushes in as it leaves, incoming settles from a slight zoom
      vec2 flow = vec2(cos(warp * 6.2831), sin(warp * 6.2831));
      vec2 disp = flow * uDistortion * 0.05 * (edge + mid * 0.35);
      vec2 uvA = c / (1.0 + 0.06 * p) + 0.5 + disp * (1.0 - m);
      vec2 uvB = c / (1.0 + 0.10 * (1.0 - p)) + 0.5 - disp * m;

      vec2 ca = normalize(c + 1e-4) * 0.0024 * uSplit * (mid * 0.6 + edge);   // subtle: scroll can hold mid-cut
      vec3 col = mix(sampleRGB(tPrev, uvA, ca), sampleRGB(tLive, uvB, ca), m);

      // luminous seam in the incoming stone's colour
      col += (uTint * 0.55 + 0.45) * edge * 0.09 * uEdge;
      col *= 1.0 + edge * 0.25 * uEdge;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export class LiquidTransitionPass extends Pass {
  constructor() {
    super();
    this.prev = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.copy = new THREE.ShaderMaterial({ ...copyShader, uniforms: THREE.UniformsUtils.clone(copyShader.uniforms), depthTest: false, depthWrite: false });
    this.mat = new THREE.ShaderMaterial({ ...liquidShader, uniforms: THREE.UniformsUtils.clone(liquidShader.uniforms), depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.mat);
    this.copyQuad = new FullScreenQuad(this.copy);

    this.frozen = false;     // outgoing frame held
    this.mode = null;        // 'time' | 'scrub'
    this.t = 0; this.duration = 1.6;
    this.progress = 0;       // eased 0..1 fed to the shader
    this._recapture = false; // re-freeze the current composite (cut during a cut)
  }

  get active() { return this.frozen; }

  /** Timed cut: freeze now, dissolve into the live scene over `duration` s. */
  start({ duration = 1.6, tint } = {}) {
    if (tint !== undefined) this.mat.uniforms.uTint.value.set(tint);
    if (this.frozen) this._recapture = true;   // mid-cut → continue from what is on screen
    this.frozen = true; this.mode = "time";
    this.t = 0; this.duration = Math.max(0.2, duration);
    this.mat.uniforms.uDir.value = 1;
  }

  /** Scroll-driven: freeze now and let scrub() own the progress. */
  hold(tint) {
    if (tint !== undefined) this.mat.uniforms.uTint.value.set(tint);
    if (this.frozen) this._recapture = true;
    this.frozen = true; this.mode = "scrub"; this.progress = 0;
  }
  scrub(p, dir = 1) { if (this.mode !== "scrub") return; this.progress = Math.min(1, Math.max(0, p)); this.mat.uniforms.uDir.value = dir; }
  release() { this.frozen = false; this.mode = null; this.progress = 0; }

  update(dt, time) {
    this.mat.uniforms.uTime.value = time;
    if (this.mode === "time") {
      this.t += dt;
      const k = Math.min(1, this.t / this.duration);
      this.progress = easeInOutCubic(k);
      if (k >= 1) this.release();
    }
  }

  setParams({ distortion, edge, split } = {}) {
    const u = this.mat.uniforms;
    if (distortion !== undefined) u.uDistortion.value = distortion;
    if (edge !== undefined) u.uEdge.value = edge;
    if (split !== undefined) u.uSplit.value = split;
  }

  // while switched off (the Ruby journey) keep the frozen-frame buffer tiny
  setSize(w, h) { this.prev.setSize(this.enabled ? w : 1, this.enabled ? h : 1); this.mat.uniforms.uResolution.value.set(w, h); }

  render(renderer, writeBuffer, readBuffer) {
    const target = this.renderToScreen ? null : writeBuffer;
    if (!this.frozen) {
      // idle: pass the frame through and keep a copy — it becomes the
      // outgoing frame the instant a cut begins
      this.copy.uniforms.tDiffuse.value = readBuffer.texture;
      renderer.setRenderTarget(this.prev); this.copyQuad.render(renderer);
      renderer.setRenderTarget(target); this.copyQuad.render(renderer);
      return;
    }
    const u = this.mat.uniforms;
    u.tLive.value = readBuffer.texture; u.tPrev.value = this.prev.texture; u.uProgress.value = this.progress;
    renderer.setRenderTarget(target); this.quad.render(renderer);
    if (this._recapture && target) {
      // a new cut arrived mid-dissolve: what is on screen now becomes the
      // outgoing frame, so the new dissolve starts without a jump
      this._recapture = false;
      this.copy.uniforms.tDiffuse.value = target.texture;
      renderer.setRenderTarget(this.prev); this.copyQuad.render(renderer);
      this.progress = 0; this.t = 0;
    }
  }

  dispose() { this.prev.dispose(); this.mat.dispose(); this.copy.dispose(); this.quad.dispose(); this.copyQuad.dispose(); }
}
