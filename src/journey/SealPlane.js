// =========================================================================
//  SealPlane.js — the Qween Standard seal, INSIDE the 3D scene so the ruby
//  stands in front of it (Figma 51812:1847: the seal behind the stone,
//  340.6 × 336.8, rotated 16.12°, 80 % opacity, centred at 887.7 / 378).
//
//  It is stamped like wax (JourneyText times the one-shot and hands over the
//  state): it comes down soft and lifted, casting a far shadow; strikes and
//  squashes a touch; a ring of warm light pushes out from its rim while an
//  impression darkens beneath it; then it keeps turning, slowly. One quad in
//  three's opaque list (premultiplied), drawn before the crystal.
// =========================================================================

import * as THREE from "three";

const FW = 1440, FH = 1024;
const Q = 1.9;                 // the quad, in seal widths: room for the lift, the shadow and the ring

export class SealPlane {
  constructor(scene, o) {
    this.o = o;                // { url, cx, cy, w, h, opacity }
    const tex = new THREE.TextureLoader().load(o.url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;        // mipmapped: the blur while lifted is a mip bias
    this.u = {
      map: { value: tex }, uAsp: { value: o.h / o.w }, uQ: { value: Q },
      uOp: { value: 0 }, uRot: { value: 0 }, uScale: { value: 1 }, uBlur: { value: 0 },
      uLift: { value: 0 }, uRing: { value: 0 }, uPress: { value: 0 },
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.u, transparent: false, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D map; uniform float uAsp, uQ, uOp, uRot, uScale, uBlur, uLift, uRing, uPress;
        varying vec2 vUv;
        vec2 sealUv(vec2 p){                       // quad point (seal widths, y up) → the seal's uv
          float c = cos(uRot), s = sin(uRot);
          vec2 q = mat2(c, s, -s, c) * p / uScale;     // clockwise on screen
          return vec2(q.x + 0.5, 0.5 + q.y / uAsp);  // (texture flipY: v up)
        }
        float inside(vec2 uv){ return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }
        void main(){
          vec2 p = (vUv - 0.5) * uQ;
          vec2 uv = sealUv(p);
          vec4 c = texture2D(map, uv, uBlur) * inside(uv);
          float r = length(p);
          // shadow: far and soft while lifted, then tight — the impression pressed into the wax
          vec2 so = sealUv(p + vec2(0.0, 0.10 * uLift));
          float sh = texture2D(map, so, 3.0 + 3.0 * uLift).a * inside(so);
          float press = smoothstep(0.52, 0.30, r) * uPress;
          float shadow = max(sh * 0.55 * uLift, press * 0.5);
          // the ring of warm light pushed out from the rim at the moment of impact
          float rr = 0.47 * (0.95 + 0.55 * (1.0 - pow(1.0 - uRing, 2.0)));
          float ring = exp(-pow((r - rr) / 0.018, 2.0)) * (uRing > 0.0 && uRing < 1.0 ? (1.0 - uRing) : 0.0);
          float a = c.a * uOp;
          vec3 col = c.rgb * a;
          // under the seal: the shadow darkens what is behind it
          float sa = shadow * (1.0 - a);
          vec3 glow = vec3(1.0, 0.82, 0.6) * ring * 0.8;
          gl_FragColor = vec4(col + glow, a + sa);
        }`,
    }));
    this.mesh.renderOrder = 14; this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** s = { op, rot (deg, clockwise), sc, blur (0..1), lift, ring, press, exit } */
  update(s, layout) {
    const o = this.o, fs = layout.fs;
    const op = s.op * s.exit * o.opacity;
    this.mesh.visible = op > 0.002 || (s.exit > 0.002 && s.ring > 0 && s.ring < 1);
    if (!this.mesh.visible) return;
    const u = this.u;
    u.uOp.value = op; u.uRot.value = THREE.MathUtils.degToRad(s.rot); u.uScale.value = s.sc;
    u.uBlur.value = s.blur * 4; u.uLift.value = s.lift; u.uRing.value = s.ring * s.exit; u.uPress.value = s.press * s.exit;
    const w = o.w * fs * Q;
    this.mesh.scale.set(w, w, 1);
    this.mesh.position.set((o.cx - FW / 2) * fs, (FH / 2 - o.cy) * fs, -1);
  }
}
