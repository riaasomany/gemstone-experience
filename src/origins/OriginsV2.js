// =========================================================================
//  OriginsV2.js — "The Earth Within": the Origins chapter as one continuous,
//  reversible 3D sequence, driven by a single progress value p (0 → 1).
//
//    1  0.00–0.10  the rough ruby in its cave
//    2  0.04–0.28  the cave opens around it; the camera pulls back; red veins
//                  in the rock extend and become contour lines
//    3  0.24–0.40  the continents rise out of the contours as relief
//    4  0.38–0.50  the whole world; five ruby inlays mark the origins
//    5  0.50–0.80  exploration: Africa (Mozambique, Tanzania, Madagascar),
//                  then Asia (Myanmar, Vietnam), the world kept in view
//    6  0.78–0.90  the relief sinks back into contours
//    7  0.86–1.00  the camera returns and the cave closes around the same
//                  rough ruby (p 1 ≡ p 0)
//
//  Every state is a pure function of p (scrolling back reverses it exactly);
//  only ambient motion (breath, glow) runs on time, and not with reduced motion.
//
//  Inside the journey (RubyJourney.js) the ruby IS the journey's corundum
//  model, handed over at the start and back at the end; the journey's cave
//  is rendered live into a texture (ctx.backdrop) and shown behind it, framed
//  exactly as the journey frames it (ctx.frame), so the handover is invisible.
//  On the test page (origins-v2.html) it loads its own copy of the model.
//
//  Geography: assets/geo/world.json (Natural Earth, Equal Earth projection;
//  tools/build-geo.py). Markers are COUNTRY-LEVEL representative points.
//  World space: the map lies on the ground (x = map x, z = −map y, y up).
// =========================================================================

import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { loadCorundum } from "../journey/CorundumModel.js";
import { ASSETS } from "../journey/story.js";

// ---------------------------------------------------------------- helpers
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (x, a, b) => clamp01((x - a) / (b - a));
const sine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
const ease = (x) => 1 - Math.pow(1 - x, 3);
const bell = (x, a, b) => Math.sin(Math.PI * seg(x, a, b));
const lerp = (a, b, k) => a + (b - a) * k;

// Equal Earth (as tools/build-geo.py) → world units
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
function equalEarth(lon, lat) {
  const l = (lon * Math.PI) / 180, t = Math.asin(M * Math.sin((lat * Math.PI) / 180)), t2 = t * t, t6 = t2 * t2 * t2;
  return [l * Math.cos(t) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
}
const K = 50 / equalEarth(180, 0)[0];
export const project = (lon, lat) => { const [x, y] = equalEarth(lon, lat); return [x * K, y * K]; };

// where the ruby sits: the central Indian Ocean, between the African and
// Asian origins (a staging position, not a geographic claim)
const [RX, RY] = project(72, -6);
const R = new THREE.Vector3(RX, 0, -RY);
const RUBY_H = 1.9, RUBY_Y = 1.57;           // the ruby's height and its centre above the ground
const H = 0.42;                               // relief height

// ---------------------------------------------------------------- palettes
// colours authored in display (sRGB) space
export const PALETTES = {
  // the journey's world: oxblood ground, the Figma map's sand, cream lines
  oxblood: {
    bg: "#140608", ground: ["#170709", "#26100f"], fleck: "#d9b9a0", vein: "#c21d33", contourNear: "#b0182c", contour: "#d9c6a8",
    land: "#bfa587", wall: "#4b2b25", origin: "#c79484", rock: "#2a1416", shard: "#3a1c1e", inlay: 0x9c0c22, ring: 0xd02040,
  },
  // sculptural graphite and mineral ivory
  graphite: {
    bg: "#0c0b0d", ground: ["#09090a", "#131215"], fleck: "#bdb8b0", vein: "#b3121f", contourNear: "#99101f", contour: "#a19a8f",
    land: "#d8cfc0", wall: "#5f5851", origin: "#dcc6bd", rock: "#1b191c", shard: "#26222a", inlay: 0x8e0b1f, ring: 0xb3152f,
  },
};
// the cave's light, carried into the opening (and back at the return) so the
// world around the ruby is still the cave's before it cools to the palette
const CAVE = { bg: "#1f0709", ground: ["#140405", "#2a0a0b"], pool: "#8e1a1c", rock: "#050102" };
const rgb = (hex) => { const c = new THREE.Color(hex); const o = c.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace); return new THREE.Vector3(o.r, o.g, o.b); };

// the chapter's beats, for the harness and the debug controls
export const BEATS = [
  { n: 1, at: 0.0, name: "Rough ruby, in the cave" },
  { n: 2, at: 0.25, name: "The cave opens; veins become contours" },
  { n: 3, at: 0.38, name: "Continents rise" },
  { n: 4, at: 0.48, name: "The world, five origins" },
  { n: 5, at: 0.64, name: "Africa · Asia" },
  { n: 6, at: 0.9, name: "Relief returns to contour" },
  { n: 7, at: 1.0, name: "Back to the rough ruby" },
];
// when each country is explored [in, out]
const ORDER = { Mozambique: [0.52, 0.66], Tanzania: [0.56, 0.66], Madagascar: [0.6, 0.66], Myanmar: [0.69, 0.8], Vietnam: [0.735, 0.8] };

// ---------------------------------------------------------------- the slab
const slabShader = {
  vertexShader: /* glsl */`
    varying vec3 vW; varying float vDepth;
    void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D uLand; uniform vec4 uLandRect;
    uniform vec2 uRuby; uniform float uVein, uContour, uLandLines, uLinear;
    uniform vec3 uG0, uG1, uFleck, uVeinC, uCNear, uCFar, uFog, uPoolC; uniform vec2 uFogRange; uniform float uPool;
    varying vec3 vW; varying float vDepth;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
    float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.07 + 13.1; a *= 0.5; } return v; }
    void main(){
      vec2 p = vW.xz, m = vec2(p.x, -p.y);
      vec4 L = texture2D(uLand, (m - uLandRect.xy) / uLandRect.zw);
      float field = L.r, land = L.g;
      vec3 col = mix(uG0, uG1, fbm(p * 0.45));
      col += uFleck * smoothstep(0.985, 1.0, hash(floor(p * 9.0))) * 0.05;
      float dr = length(p - uRuby);
      // the cave's floor glow, pooled under the ruby (while the cave's light lingers)
      col += uPoolC * exp(-dr * dr / 40.0) * uPool * 0.4 + uPoolC * exp(-dr * dr / 500.0) * uPool * 0.06;
      // the cave floor's glints (the journey's wet, speckled ground)
      col += uPoolC * smoothstep(0.93, 1.0, hash(floor(p * 14.0))) * smoothstep(0.4, 0.8, fbm(p * 0.9)) * uPool * 0.5;
      // veins: crisp hairline seams reaching out from under the ruby, in runs
      vec2 q = p * 1.6 + vec2(noise(p * 0.3) * 2.2, noise(p * 0.3 + 7.0) * 2.2);
      float dv = abs(2.0 * noise(q) - 1.0);
      float vline = (1.0 - smoothstep(0.0, fwidth(dv) * 1.4 + 0.006, dv)) * smoothstep(0.35, 0.6, noise(p * 0.7 + 3.0));
      float reach = uVein * 40.0;
      col += uVeinC * vline * smoothstep(reach, reach - 7.0, dr) * smoothstep(0.0, 1.2, dr) * 0.6;
      // contours: isolines of the softened land field, revealed outward
      float f = field * 16.0;
      float cl = 1.0 - smoothstep(0.0, 1.1, abs(fract(f) - 0.5) / max(fwidth(f), 1e-4));
      float creach = uContour * 120.0;
      float cmask = smoothstep(creach, creach - 16.0, dr) * step(0.02, field) * mix(1.0 - land, 1.0, uLandLines);
      col += mix(uCNear, uCFar, smoothstep(6.0, 30.0, dr)) * cl * cmask * 0.3;
      col = mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, vDepth));
      if (uLinear > 0.5) col = pow(col, vec3(2.2));               // (inside the journey's linear post chain)
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// the journey's cave, behind the ruby; it opens in an organic iris from the
// ruby outward (reveal 0 → 1) with a soft edge, and closes the same way
const backdropShader = {
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D uTex; uniform float uReveal, uTime; uniform vec2 uCentre, uAspect;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
    void main(){
      vec2 d = (vUv - uCentre) * uAspect;
      float r = length(d) + (noise(d * 5.0 + uTime * 0.05) - 0.5) * 0.16 + (noise(d * 13.0) - 0.5) * 0.04;
      float edge = uReveal * 2.3 - 0.3;
      float a = smoothstep(edge - 0.02, edge + 0.22, r);         // 1 = cave, 0 = opened: a soft edge (no added light: a bright seam reads as fog)
      if (uReveal <= 0.0) a = 1.0;
      vec3 c = texture2D(uTex, vUv).rgb;
      gl_FragColor = vec4(c * a, a);
    }`,
};

export class OriginsV2 {
  /** opts: { palette: "oxblood" | "graphite", linear: bool (inside the journey's post chain) } */
  constructor(renderer, opts = {}) {
    this.renderer = renderer;
    this.opts = { palette: "graphite", linear: false, ...opts };
    this.pal = PALETTES[this.opts.palette] || PALETTES.graphite;
    this.scene = new THREE.Scene();
    this.bg = new THREE.Color(this.pal.bg);
    this.scene.background = this.bg;
    this.scene.fog = new THREE.Fog(this.bg, 30, 180);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 600);
    this._pos = new THREE.Vector3(); this._tgt = new THREE.Vector3();
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.time = 0;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.ready = false;
  }

  /** opts: { ruby: the journey's corundum (else a copy is loaded), env: environment texture } */
  async load(opts = {}) {
    const geo = await (await fetch("assets/geo/world.json")).json();
    this.geo = geo; this.origins = geo.origins;
    this.keys = this._cameraKeys();
    if (opts.env) this.scene.environment = opts.env;
    else this.scene.environment = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this._lights();
    this._slab(geo);
    this._relief(geo);
    this._inlays();
    this._rocks();
    this._shards();
    this._backdrop();
    if (opts.ruby) { this.ruby = opts.ruby; this.ownRuby = false; }
    else { await this._ruby(); this.ownRuby = true; }
    this.ready = true;
    return this;
  }

  // two lighting states: the journey's (for the ruby while the cave is
  // around it, so the handover matches) and the map's (raking light on relief)
  _lights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xf1ebe1, 0x141215, 0.42);
    this.key = new THREE.DirectionalLight(0xfff0df, 1.25);
    this.rim = new THREE.DirectionalLight(0xffd2c4, 0.6);
    s.add(this.hemi, this.key, this.rim, this.key.target, this.rim.target);
    this.L = {
      journey: { key: [new THREE.Vector3(-0.6, 0.9, 1.0), 0xfff1e6, 2.4], rim: [new THREE.Vector3(0.9, 0.4, -1.0), 0xff9a90, 1.8], hemi: [0xfff4ee, 0x2a0808, 0.5] },
      map: { key: [new THREE.Vector3(-40, 60, 30).normalize(), 0xfff0df, 1.25], rim: [new THREE.Vector3(50, 25, -60).normalize(), 0xffd2c4, 0.6], hemi: [0xf1ebe1, 0x141215, 0.42] },
    };
    this._c1 = new THREE.Color(); this._c2 = new THREE.Color();
  }
  _setLights(k) {             // k: 0 = journey, 1 = map
    const J = this.L.journey, Mp = this.L.map;
    for (const [light, a, b] of [[this.key, J.key, Mp.key], [this.rim, J.rim, Mp.rim]]) {
      light.position.lerpVectors(a[0], b[0], k).normalize().multiplyScalar(80).add(R);
      light.target.position.copy(R);
      light.color.copy(this._c1.set(a[1]).lerp(this._c2.set(b[1]), k));
      light.intensity = lerp(a[2], b[2], k);
    }
    this.hemi.color.copy(this._c1.set(J.hemi[0]).lerp(this._c2.set(Mp.hemi[0]), k));
    this.hemi.groundColor.copy(this._c1.set(J.hemi[1]).lerp(this._c2.set(Mp.hemi[1]), k));
    this.hemi.intensity = lerp(J.hemi[2], Mp.hemi[2], k);
    this.scene.environmentIntensity = lerp(1.0, 0.45, k);
  }

  _landTexture(geo) {
    const [x0, y0, x1, y1] = geo.bounds, pad = 14;
    const rect = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
    const W = 2048, Hh = Math.round((W * rect[3]) / rect[2]);
    const sharp = document.createElement("canvas"); sharp.width = W; sharp.height = Hh;
    const ctx = sharp.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.beginPath();
    for (const c of geo.countries) for (const poly of c.polys) {
      const r = poly[0];
      for (let i = 0; i < r.length; i += 2) {
        const X = ((r[i] - rect[0]) / rect[2]) * W, Y = (1 - (r[i + 1] - rect[1]) / rect[3]) * Hh;
        i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
      }
      ctx.closePath();
    }
    ctx.fill();
    const soft = document.createElement("canvas"); soft.width = W; soft.height = Hh;
    const sc = soft.getContext("2d");
    sc.fillStyle = "#000"; sc.fillRect(0, 0, W, Hh);
    for (const b of [70, 36, 16, 6]) { sc.filter = `blur(${b}px)`; sc.globalAlpha = 0.5; sc.drawImage(sharp, 0, 0); }
    const a = sc.getImageData(0, 0, W, Hh), bsh = ctx.getImageData(0, 0, W, Hh);
    const out = document.createElement("canvas"); out.width = W; out.height = Hh;
    const oc = out.getContext("2d"), img = oc.createImageData(W, Hh);
    for (let i = 0; i < img.data.length; i += 4) { img.data[i] = a.data[i]; img.data[i + 1] = bsh.data[i + 3]; img.data[i + 3] = 255; }
    oc.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(out);
    tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    return { tex, rect };
  }

  _slab(geo) {
    const { tex, rect } = this._landTexture(geo), P = this.pal;
    this.slabU = {
      uLand: { value: tex }, uLandRect: { value: new THREE.Vector4(...rect) }, uRuby: { value: new THREE.Vector2(R.x, R.z) },
      uVein: { value: 0 }, uContour: { value: 0 }, uLandLines: { value: 0 }, uLinear: { value: this.opts.linear ? 1 : 0 },
      uG0: { value: rgb(P.ground[0]) }, uG1: { value: rgb(P.ground[1]) }, uFleck: { value: rgb(P.fleck) },
      uVeinC: { value: rgb(P.vein) }, uCNear: { value: rgb(P.contourNear) }, uCFar: { value: rgb(P.contour) },
      uFog: { value: rgb(P.bg) }, uFogRange: { value: new THREE.Vector2(60, 240) },
      uPool: { value: 0 }, uPoolC: { value: rgb(CAVE.pool) },
    };
    this._mix = {                                     // palette ↔ cave, mixed per frame
      g0: [rgb(P.ground[0]), rgb(CAVE.ground[0])], g1: [rgb(P.ground[1]), rgb(CAVE.ground[1])], fog: [rgb(P.bg), rgb(CAVE.bg)],
      bg: [new THREE.Color(P.bg), new THREE.Color(CAVE.bg)], rock: [new THREE.Color(P.rock), new THREE.Color(CAVE.rock)],
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(420, 260), new THREE.ShaderMaterial({ ...slabShader, uniforms: this.slabU }));
    m.rotation.x = -Math.PI / 2;
    this.scene.add(m);
  }

  // every country as shallow relief: top colour by palette, walls darker;
  // they rise out of the slab spreading outward from the ruby (aDelay)
  _relief(geo) {
    const P = this.pal, landC = new THREE.Color(P.land), wall = new THREE.Color(P.wall), originC = new THREE.Color(P.origin);
    const plain = [], originGeos = [], tmp = new THREE.Color();
    for (const c of geo.countries) {
      const parts = [];
      for (const poly of c.polys) {
        const toV = (r) => { const v = []; for (let i = 0; i < r.length; i += 2) v.push(new THREE.Vector2(r[i], r[i + 1])); return v; };
        const shape = new THREE.Shape(toV(poly[0]));
        for (const hole of poly.slice(1)) shape.holes.push(new THREE.Path(toV(hole)));
        const g = new THREE.ExtrudeGeometry(shape, { depth: H, curveSegments: 1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.045, bevelSegments: 1 });
        g.rotateX(-Math.PI / 2);
        parts.push(g);
      }
      if (!parts.length) continue;
      const g = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];   // (extrusions are already non-indexed)
      g.computeVertexNormals(); g.computeBoundingBox();
      const n = g.attributes.position.count, col = new Float32Array(n * 3), del = new Float32Array(n);
      const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2, cz = (g.boundingBox.min.z + g.boundingBox.max.z) / 2;
      const d = Math.min(1, Math.hypot(cx - R.x, cz - R.z) / 70), top = c.origin ? originC : landC;
      for (let i = 0; i < n; i++) {
        tmp.copy(wall).lerp(top, THREE.MathUtils.smoothstep(g.attributes.normal.getY(i), 0.35, 0.9));
        col.set([tmp.r, tmp.g, tmp.b], i * 3); del[i] = d;
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.setAttribute("aDelay", new THREE.BufferAttribute(del, 1));
      (c.origin ? originGeos : plain).push(g);
    }
    this.reliefU = { uRise: { value: 0 } };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.35 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uRise = this.reliefU.uRise;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aDelay; uniform float uRise;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          float r = clamp(uRise * 1.55 - aDelay * 0.55, 0.0, 1.0);
          r = r * r * (3.0 - 2.0 * r);
          transformed.y -= (1.0 - r) * ${(H * 1.3).toFixed(3)};`);
    };
    this.scene.add(new THREE.Mesh(mergeGeometries(plain, false), mat), new THREE.Mesh(mergeGeometries(originGeos, false), mat));
  }

  _inlays() {
    const gem = new THREE.CylinderGeometry(0.26, 0.4, 0.14, 8, 1);
    const ring = new THREE.RingGeometry(0.75, 0.8, 48); ring.rotateX(-Math.PI / 2);
    this.inlays = this.origins.map((o) => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(gem, new THREE.MeshPhysicalMaterial({ color: this.pal.inlay, roughness: 0.22, clearcoat: 1, emissive: 0x6a0012, emissiveIntensity: 0.2, envMapIntensity: 1.2 }));
      const rr = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: this.pal.ring, transparent: true, opacity: 0, depthWrite: false }));
      rr.position.y = 0.02;
      g.add(m, rr); g.position.set(o.x, H + 0.04, -o.y);
      this.scene.add(g);
      return { name: o.name, g, m, ring: rr, world: new THREE.Vector3(o.x, H + 0.1, -o.y) };
    });
  }

  _rocks() {
    // (low specular: on a near-black stone the key light's sheen read as grey)
    const mat = new THREE.MeshPhysicalMaterial({ color: this.pal.rock, roughness: 0.85, metalness: 0, specularIntensity: 0.12, envMapIntensity: 0.06 });
    // grain: the cave's rock is mottled, with (while the cave's light
    // lingers) faint crimson seams, like the floor's
    this.rockU = { uCave: { value: 1 } };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCave = this.rockU.uCave;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRP;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRP = position * 7.0;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
        varying vec3 vRP; uniform float uCave;
        float rh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float rn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
        float mott = rn(vRP * 0.6) * 0.6 + rn(vRP * 2.3) * 0.4;
        diffuseColor.rgb *= 0.45 + 1.1 * mott;`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.5, 0.03, 0.03) * smoothstep(0.9, 0.97, rn(vRP * 5.0)) * smoothstep(0.5, 0.8, rn(vRP * 0.7)) * uCave * 0.12;
        // the cave's crimson edge light on the silhouettes
        float fr = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
        totalEmissiveRadiance += vec3(0.42, 0.035, 0.03) * fr * (0.5 + mott) * uCave * 0.5;`);
    };
    this.rockMat = mat;
    // a crimson light from the cave floor, under the ruby (fades with the cave)
    this.caveLight = new THREE.PointLight(0xff3b32, 0, 18, 1.2);
    this.caveLight.position.copy(R).add(new THREE.Vector3(0, 1.4, 2.4));    // (off the base rock: no hot spot)
    this.scene.add(this.caveLight);
    let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const rock = (r) => {
      const g = mergeVertices(new THREE.IcosahedronGeometry(r, 4)), p = g.attributes.position, seed = rnd() * 100;
      // smooth layered undulation + a few flat "cleaved" planes: weathered stone, like the cave's
      const n = (x, y, z, fq) => Math.sin(x * fq + seed) * Math.sin(y * fq * 1.3 + seed * 0.7) * Math.sin(z * fq * 0.9 + seed * 1.3);
      const cuts = [0, 1, 2, 3, 4].map(() => new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize());
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).divideScalar(r);
        let k = 1 + 0.16 * n(v.x, v.y, v.z, 2.3) + 0.07 * n(v.x, v.y, v.z, 5.7) + 0.03 * n(v.x, v.y, v.z, 13.1);
        for (const c of cuts) { const d = v.dot(c); if (d * k > 0.74) k = 0.74 / d; }
        p.setXYZ(i, v.x * k * r, v.y * k * r, v.z * k * r);
      }
      g.computeVertexNormals(); return g;
    };
    this.rocks = new THREE.Group();
    const base = new THREE.Mesh(rock(1.25), mat); base.scale.set(1.25, 0.42, 1.1); base.position.set(0, 0.25, 0); this.rocks.add(base);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rnd() * 0.4, d = 2.4 + rnd() * 2.8;
      const m = new THREE.Mesh(rock(0.5 + rnd() * 0.9), mat);
      const tall = rnd() < 0.25;
      m.scale.set(0.9 + rnd() * 0.5, tall ? 1.2 + rnd() * 0.9 : 0.5 + rnd() * 0.5, 0.9 + rnd() * 0.5);
      m.position.set(Math.cos(a) * d, m.scale.y * 0.35, Math.sin(a) * d - (i % 3 === 0 ? 1.4 : 0));
      m.rotation.set(rnd() * 0.5, rnd() * 6.28, rnd() * 0.5);
      if (Math.sin(a) > 0.25) continue;                          // the camera's side stays open: nothing between it and the ruby
      this.rocks.add(m);
    }
    this.rocks.position.copy(R);
    this.scene.add(this.rocks);
  }

  _shards() {
    const g = new THREE.TetrahedronGeometry(0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ color: this.pal.shard, roughness: 0.4, metalness: 0.3, flatShading: true });
    const N = 18, im = new THREE.InstancedMesh(g, mat, N);
    let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    this.shardData = [];
    for (let i = 0; i < N; i++) {
      const t = rnd();
      const p = R.clone().lerp(new THREE.Vector3(2, 70, 78), 0.12 + t * 0.7)
        .add(new THREE.Vector3((rnd() < 0.5 ? -1 : 1) * (7 + rnd() * 14) * (0.4 + t), (rnd() - 0.5) * 8, (rnd() - 0.5) * 16 * (0.3 + t)));
      this.shardData.push({ p, s: 0.22 + rnd() * 0.5 * (0.5 + t), r: new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6), w: 0.1 + rnd() * 0.25 });
    }
    this.shards = im; this.scene.add(im);
    this._m4 = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._sv = new THREE.Vector3(); this._e = new THREE.Euler();
  }

  // a full-screen quad for the journey's cave: in three's opaque list, last
  // of it (so it covers the map world where the cave is still closed) but
  // before the transmissive ruby (which stays in front, and refracts it)
  _backdrop() {
    this.backU = { uTex: { value: null }, uReveal: { value: 0 }, uTime: { value: 0 }, uCentre: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: new THREE.Vector2(1, 1) } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      ...backdropShader, uniforms: this.backU, transparent: false, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    m.renderOrder = 1000; m.frustumCulled = false; m.visible = false;
    this.backdrop = m; this.scene.add(m);
  }

  async _ruby() {
    const tex = await new THREE.TextureLoader().loadAsync(ASSETS.forms[0]);
    tex.colorSpace = THREE.SRGBColorSpace;
    const c = await loadCorundum(null), asp = ASSETS.formAspect[0];
    c.setPhotos({ tA: { value: tex }, tB: { value: tex }, uAspA: { value: asp }, uAspB: { value: asp }, uMix: { value: 0 }, uSwap: { value: 0 } });
    c.setRed(1); c.setOpacity(1);
    this.ruby = c; this.scene.add(c.mesh);
  }

  // where the ruby (the same mesh) stands in this world
  placeRuby() {
    const m = this.ruby.mesh;
    if (m.parent !== this.scene) this.scene.add(m);
    m.scale.setScalar(RUBY_H / this.ruby.height);
    m.position.copy(R).y = RUBY_Y;
  }

  // the camera path. The first and last keys frame the ruby exactly as the
  // journey does (ctx.frame), straight on with the journey's field of view.
  _cameraKeys() {
    const at = (name) => { const o = this.origins.find((x) => x.name === name); return new THREE.Vector3(o.x, 0, -o.y); };
    const af = at("Mozambique").clone().lerp(at("Tanzania"), 0.5).lerp(at("Madagascar"), 0.25);
    const as = at("Myanmar").clone().lerp(at("Vietnam"), 0.5);
    const V = (x, y, z) => new THREE.Vector3(x, y, z), C = R.clone().setY(RUBY_Y);
    return [
      { p: 0.0, close: true },
      { p: 0.1, close: true, push: 0.12 },       // (held until the iris has passed the ruby: the cave texture's ruby never shows beside it)
      { p: 0.24, pos: C.clone().add(V(1.5, 13, 21)), tgt: R.clone().add(V(-2, 0, -3)) },
      { p: 0.4, pos: V(1.5, 74, 82), tgt: V(1.5, 0, -1.5) },
      { p: 0.48, pos: V(0.5, 72, 80), tgt: V(0.5, 0, -1.5) },
      { p: 0.56, pos: af.clone().add(V(-4, 34, 36)), tgt: af.clone().add(V(0, 0, -2)) },
      { p: 0.645, pos: af.clone().add(V(-2, 32, 34)), tgt: af.clone().add(V(0.5, 0, -2)) },
      { p: 0.71, pos: as.clone().add(V(-6, 31, 34)), tgt: as.clone().add(V(0, 0, -1)) },
      { p: 0.79, pos: as.clone().add(V(-4, 30, 33)), tgt: as.clone().add(V(0.5, 0, -1)) },
      { p: 0.87, pos: V(8, 46, 52), tgt: V(9, 0, -2) },
      { p: 0.94, close: true, push: 0.12 },
      { p: 1.0, close: true },
    ];
  }
  // the journey's framing: the ruby's screen position (ndc) and how far the
  // camera stands in ruby heights; a test page without one gets a default
  _closePose(frame, push, outPos, outTgt) {
    const f = frame || { nx: 0.02, ny: -0.12, ratio: 2.9 };
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), d = f.ratio * RUBY_H * (1 + (push || 0));
    const C = R.clone().setY(RUBY_Y);
    outPos.set(C.x - f.nx * d * tan * this.camera.aspect, C.y - f.ny * d * tan, C.z + d);
    outTgt.copy(outPos).add(new THREE.Vector3(0, 0, -d));      // (aimed at the ruby's depth: blends calmly into the pull-back)
  }
  _samplePath(p, frame) {
    const ks = this.keys;
    let i = 0; while (i < ks.length - 2 && p > ks[i + 1].p) i++;
    const a = ks[i], b = ks[i + 1], k = sine(seg(p, a.p, b.p));
    const pa = new THREE.Vector3(), ta = new THREE.Vector3(), pb = new THREE.Vector3(), tb = new THREE.Vector3();
    if (a.close) this._closePose(frame, a.push, pa, ta); else { pa.copy(a.pos); ta.copy(a.tgt); }
    if (b.close) this._closePose(frame, b.push, pb, tb); else { pb.copy(b.pos); tb.copy(b.tgt); }
    this._pos.lerpVectors(pa, pb, k); this._tgt.lerpVectors(ta, tb, k);
  }

  setPointer(nx, ny) { this.pointer.tx = (nx - 0.5) * 2; this.pointer.ty = (ny - 0.5) * 2; }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.w = w; this.h = h; }

  /**
   * p: chapter progress 0 → 1. ctx (inside the journey): { frame: {nx, ny, ratio},
   * backdrop: texture of the journey's cave }
   */
  update(p, dt, ctx = {}) {
    this.time += this.reduced ? 0 : dt;
    const t = this.time, P = this.pointer;
    P.x += (P.tx - P.x) * Math.min(1, dt * 1.5); P.y += (P.ty - P.y) * Math.min(1, dt * 1.5);
    this.placeRuby();

    // ---- states
    const vein = ease(seg(p, 0.04, 0.2)) * (1 - seg(p, 0.22, 0.32)) + seg(p, 0.82, 0.9) * (1 - seg(p, 0.92, 1));
    const contour = ease(seg(p, 0.12, 0.3)) * (1 - seg(p, 0.86, 0.95));
    const rise = sine(seg(p, 0.24, 0.4)) * (1 - sine(seg(p, 0.78, 0.9)));
    this.slabU.uVein.value = vein; this.slabU.uContour.value = contour; this.slabU.uLandLines.value = bell(p, 0.76, 0.9);
    this.reliefU.uRise.value = rise;
    const out = sine(seg(p, 0.1, 0.4)) * (1 - sine(seg(p, 0.86, 1)));
    // the cave's light: full while the cave is around the ruby, cooling to
    // the palette as the camera rises (and warming again on the way back)
    const cave = Math.max(1 - sine(seg(p, 0.08, 0.34)), sine(seg(p, 0.78, 0.95)));
    const X = this._mix, mv = (o, a, b) => o.copy(a).lerp(b, cave);
    mv(this.slabU.uG0.value, ...X.g0); mv(this.slabU.uG1.value, ...X.g1); mv(this.slabU.uFog.value, ...X.fog);
    this.slabU.uPool.value = cave;
    this.bg.copy(X.bg[0]).lerp(X.bg[1], cave); this.scene.fog.color.copy(this.bg);
    this.rockMat.color.copy(X.rock[0]).lerp(X.rock[1], cave); this.rockU.uCave.value = cave;
    // (the floor light waits until the cave has begun to open, so it never
    // touches the ruby at the handover)
    this.caveLight.intensity = 12 * cave * seg(p, 0.05, 0.14) * (1 - seg(p, 0.88, 0.95));
    this.scene.fog.near = lerp(12 + 60 * out, 5, cave * 0.6); this.scene.fog.far = lerp(60 + 190 * out, 34, cave * 0.6);   // (the cave's haze)
    this.slabU.uFogRange.value.set(this.scene.fog.near, this.scene.fog.far);
    // the cave: closed around the ruby at both ends, opening in between
    const reveal = sine(seg(p, 0.02, 0.17)) * (1 - sine(seg(p, 0.86, 0.99)));
    this.backdrop.visible = !!ctx.backdrop && reveal < 0.999;
    if (this.backdrop.visible) {
      this.backU.uTex.value = ctx.backdrop; this.backU.uReveal.value = reveal; this.backU.uTime.value = t;
      const f = ctx.frame || { nx: 0, ny: 0 };
      this.backU.uCentre.value.set(f.nx * 0.5 + 0.5, f.ny * 0.5 + 0.5);
      this.backU.uAspect.value.set(this.camera.aspect, 1);
    }
    // lighting: the journey's while the cave is around the ruby, the map's after
    this._setLights(ctx.backdrop ? sine(seg(p, 0.06, 0.24)) * (1 - sine(seg(p, 0.86, 0.98))) : 1);
    // the red floor, bounced up the rocks (not at the handover: the ruby must match)
    this.hemi.groundColor.lerp(this._c2.set(CAVE.pool), cave * 0.8 * seg(p, 0.05, 0.14) * (1 - seg(p, 0.88, 0.95)));

    // ---- origins
    const shown = ease(seg(p, 0.38, 0.46)) * (1 - seg(p, 0.8, 0.86));
    this.labels = [];
    for (const it of this.inlays) {
      const [a, b] = ORDER[it.name];
      const act = ease(seg(p, a, a + 0.035)) * (1 - seg(p, b, b + 0.03));
      const s = shown * (0.75 + 0.5 * act);
      it.g.visible = s > 0.01;
      it.g.scale.setScalar(Math.max(0.001, s));
      it.g.position.y = H + 0.04 - (1 - rise) * H * 1.3;
      it.m.material.emissiveIntensity = 0.2 + 1.4 * act * (0.88 + 0.12 * Math.sin(t * 2));
      it.ring.material.opacity = act * 0.75;
      it.ring.scale.setScalar(1 + act * 0.25);
      this.labels.push({ name: it.name, world: it.world, active: act, shown });
    }
    // one label at a time: each holds until the next country comes in
    for (const l of this.labels) {
      const [a0, b0] = ORDER[l.name];
      const next = this.labels.find((x) => ORDER[x.name][0] > a0 && ORDER[x.name][0] < b0);
      l.label = l.active * (next ? 1 - ease(seg(p, ORDER[next.name][0], ORDER[next.name][0] + 0.03)) : 1);
    }

    // ---- the ruby turns on its own only on the test page (the journey turns it)
    if (this.ownRuby) this.ruby.mesh.rotation.set(0, 0.6 + t * 0.12 + p * Math.PI * 2, Math.sin(t * 0.35) * 0.02);

    // ---- shards (parallax depth during the pull-back and return)
    const vis = bell(p, 0.05, 0.36) + bell(p, 0.84, 0.99);
    this.shards.visible = vis > 0.01;
    if (this.shards.visible) {
      this.shardData.forEach((d, i) => {
        this._q.setFromEuler(this._e.set(d.r.x + t * d.w, d.r.y + t * d.w * 0.7, d.r.z));
        this._sv.setScalar(d.s * Math.min(1, vis * 1.4));
        this._m4.compose(d.p, this._q, this._sv); this.shards.setMatrixAt(i, this._m4);
      });
      this.shards.instanceMatrix.needsUpdate = true;
    }

    // ---- camera: the path, plus a slow breath and the pointer — a fixed,
    // small amount (it used to grow with distance and read as a wobble), none
    // at the two ends where the framing must match the journey's exactly
    this._samplePath(p, ctx.frame);
    const free = (this.reduced ? 0 : 1) * seg(p, 0.04, 0.14) * (1 - seg(p, 0.86, 0.96));
    this._pos.x += (Math.sin(t * 0.17) * 0.25 + P.x * 0.6) * free;
    this._pos.y += (Math.sin(t * 0.13) * 0.18 - P.y * 0.4) * free;
    this.camera.position.copy(this._pos);
    this.camera.lookAt(this._tgt);
    this.camera.updateMatrixWorld();
    return { vein, contour, rise, shown, reveal };
  }

  /** origin labels, projected to the screen (px) after update() */
  project(w, h) {
    const v = new THREE.Vector3();
    return (this.labels || []).map((l) => {
      v.copy(l.world); v.project(this.camera);
      return { ...l, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    });
  }
}
