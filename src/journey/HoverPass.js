// =========================================================================
//  HoverPass.js — the dreamy lens that follows the pointer (or the hand)
//  anywhere on screen, as on the Cartier site.
//
//  A screen-space post pass: around the pointer the picture is refracted
//  through a slow, liquid, domain-warped lens with a faint chromatic split
//  and a soft halo of light. Moving the pointer drags the lens into a trail
//  behind it (the last positions are kept and eased), then it settles back
//  into a gentle breathing ripple. Fades out when the pointer is still for a
//  while or leaves the window.
// =========================================================================

import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { NOISE } from "./shaders.js";

const TRAIL = 6;

const shader = {
  uniforms: {
    tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
    uTrail: { value: Array.from({ length: TRAIL }, () => new THREE.Vector3(0.5, 0.5, 0)) },   // xy + strength
    uAmount: { value: 0 }, uRadius: { value: 0.16 }, uWarp: { value: 1 }, uHalo: { value: 0.35 }, uSplit: { value: 1 }, uCenter: { value: 0.3 },
    uHaloCol: { value: new THREE.Color(1.0, 0.86, 0.78) },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uRes; uniform float uTime, uAmount, uRadius, uWarp, uHalo, uSplit, uCenter;
    uniform vec3 uTrail[${TRAIL}];
    uniform vec3 uHaloCol;
    varying vec2 vUv;
    ${NOISE}
    void main(){
      float asp = uRes.x / uRes.y;
      vec2 p = vec2(vUv.x * asp, vUv.y);
      vec2 disp = vec2(0.0); float lens = 0.0;
      for (int i = 0; i < ${TRAIL}; i++){
        vec3 t = uTrail[i];
        vec2 d = p - vec2(t.x * asp, t.y);
        float r = uRadius * (1.0 + float(i) * 0.12);
        float f = exp(-dot(d, d) / (r * r)) * t.z;
        disp += normalize(d + 1e-5) * 0.35 * f;
        lens += f;
      }
      lens = clamp(lens, 0.0, 1.5);
      // strongest along the edges and in the corners, easing off towards the
      // middle of the screen (uCenter = strength left at the very centre)
      vec2 e = abs(vUv - 0.5) * 2.0;
      float toEdge = mix(max(e.x, e.y), length(e) * 0.7071, 0.35);
      float place = mix(uCenter, 1.0, smoothstep(0.08, 0.92, toEdge));
      lens *= place; disp *= place;
      if (lens < 0.002) { gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0); return; }   // outside the lens: pass through
      // a slow liquid swirl inside the lens, pushing outward like glass (one noise lookup per pixel)
      float n = fbm(p * 3.2 + vec2(uTime * 0.06, -uTime * 0.05));
      disp += vec2(cos(n * 6.2831), sin(n * 6.2831)) * lens;
      vec2 off = disp * 0.018 * uWarp * uAmount;
      off.x /= asp;
      vec2 ca = off * 0.35 * uSplit + normalize(disp + 1e-5) * 0.0015 * lens * uAmount * uSplit / vec2(asp, 1.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - off + ca).r;
      col.g = texture2D(tDiffuse, vUv - off).g;
      col.b = texture2D(tDiffuse, vUv - off - ca).b;
      // a soft bloom of light where the lens sits — the dream
      col += uHaloCol * lens * lens * 0.06 * uHalo * uAmount * (0.6 + 0.4 * dot(col, vec3(0.33)));
      col *= 1.0 + lens * 0.05 * uAmount;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class HoverPass extends Pass {
  constructor() {
    super();
    this.mat = new THREE.ShaderMaterial({ ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms), depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.mat);
    this.target = new THREE.Vector2(0.5, 0.5);
    this.points = Array.from({ length: TRAIL }, () => new THREE.Vector2(0.5, 0.5));
    this.amount = 0; this.want = 0; this.lastMove = -1e9; this.time = 0;
    this.params = { radius: 0.15, warp: 0.7, halo: 0.35, split: 0.55, center: 0.3, idleFade: 3.5 };
  }

  /** pointer / hand in normalized screen coords (0,0 top-left) */
  point(x, y) {
    const ny = 1 - y;
    if (Math.hypot(x - this.target.x, ny - this.target.y) > 0.0015) this.lastMove = this.time;
    this.target.set(x, ny); this.want = 1;
  }
  leave() { this.want = 0; }

  update(dt) {
    this.time += dt;
    const idle = this.time - this.lastMove;
    const goal = this.want * (idle < this.params.idleFade ? 1 : 0.35);          // stays as a faint ripple when still
    this.amount += (goal - this.amount) * Math.min(1, dt * (goal > this.amount ? 3 : 1.2));
    // each trail point chases the one before it: the lens drags behind the pointer
    const pts = this.points;
    pts[0].lerp(this.target, Math.min(1, dt * 14));
    for (let i = 1; i < pts.length; i++) pts[i].lerp(pts[i - 1], Math.min(1, dt * (9 - i)));
    const u = this.mat.uniforms;
    pts.forEach((p, i) => {
      const lag = i === 0 ? 1 : Math.min(1, p.distanceTo(pts[0]) * 12);     // trail only shows while moving
      u.uTrail.value[i].set(p.x, p.y, (i === 0 ? 1 : 0.55 * lag) * (1 - i * 0.1));
    });
    u.uTime.value = this.time; u.uAmount.value = this.amount;
    this.enabled = this.active && this.amount > 0.004;       // nothing to draw → skip the pass entirely
    u.uRadius.value = this.params.radius; u.uWarp.value = this.params.warp; u.uHalo.value = this.params.halo; u.uSplit.value = this.params.split; u.uCenter.value = this.params.center;
  }

  setSize(w, h) { this.mat.uniforms.uRes.value.set(w, h); }

  render(renderer, writeBuffer, readBuffer) {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.mat.dispose(); this.quad.dispose(); }
}
