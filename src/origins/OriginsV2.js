// =========================================================================
//  OriginsV2.js — "The Earth Within": the Origins chapter as one continuous,
//  reversible 3D sequence, driven by a single progress value p (0 → 1).
//
//    1  0.00–0.07  the journey fades to black (blackout(p), drawn by the host)
//    2  0.07–0.28  the map fades up out of the black; red veins spread from
//                  the Indian Ocean and become contour lines
//    3  0.24–0.40  the continents rise out of the contours as relief
//    4  0.38–0.50  the whole world; five ruby inlays mark the origins
//    5  0.50–0.80  exploration: Africa (Mozambique, Tanzania, Madagascar),
//                  then Asia (Myanmar, Vietnam), the world kept in view
//    6  0.78–0.90  the relief sinks back into contours
//    7  0.86–1.00  the map fades to black, and the journey fades back in
//
//  Every state is a pure function of p (scrolling back reverses it exactly);
//  only ambient motion (breath, glow) runs on time, and not with reduced motion.
//
//  The host shows this scene only while showMap(p) is true, and lays a black
//  veil of opacity blackout(p) over everything (journey or map).
//
//  Geography: assets/geo/world.json (Natural Earth, Equal Earth projection;
//  tools/build-geo.py). Markers are COUNTRY-LEVEL representative points.
//  World space: the map lies on the ground (x = map x, z = −map y, y up).
// =========================================================================

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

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

// where the veins and the rise spread from: the central Indian Ocean, between
// the African and Asian origins (compositional, not a geographic claim)
const [RX, RY] = project(72, -6);
const R = new THREE.Vector3(RX, 0, -RY);
const H = 0.42;                               // relief height

// ---------------------------------------------------------------- palettes
// colours authored in display (sRGB) space
export const PALETTES = {
  // the journey's world: oxblood ground, the Figma map's sand, cream lines
  oxblood: {
    bg: "#140608", ground: ["#170709", "#26100f"], fleck: "#d9b9a0", vein: "#c21d33", contourNear: "#b0182c", contour: "#d9c6a8",
    land: "#bfa587", wall: "#4b2b25", origin: "#c79484", inlay: 0x9c0c22, ring: 0xd02040,
  },
  // sculptural graphite and mineral ivory
  graphite: {
    bg: "#0c0b0d", ground: ["#09090a", "#131215"], fleck: "#bdb8b0", vein: "#b3121f", contourNear: "#99101f", contour: "#a19a8f",
    land: "#d8cfc0", wall: "#5f5851", origin: "#dcc6bd", inlay: 0x8e0b1f, ring: 0xb3152f,
  },
};
const rgb = (hex) => { const c = new THREE.Color(hex); const o = c.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace); return new THREE.Vector3(o.r, o.g, o.b); };

// the chapter's beats, for the harness and the debug controls
export const BEATS = [
  { n: 1, at: 0.0, name: "From black" },
  { n: 2, at: 0.25, name: "Veins become contours" },
  { n: 3, at: 0.38, name: "Continents rise" },
  { n: 4, at: 0.48, name: "The world, five origins" },
  { n: 5, at: 0.64, name: "Africa · Asia" },
  { n: 6, at: 0.9, name: "Relief returns to contour" },
  { n: 7, at: 1.0, name: "To black" },
];
// the black between the journey and the map: the journey fades out (0 → .06),
// the map fades up (.07 → .18); the map fades out (.86 → .93), the journey
// back in (.94 → 1). The map scene is shown only while showMap(p).
export const blackout = (p) => Math.max(sine(seg(p, 0, 0.06)) * (1 - sine(seg(p, 0.07, 0.18))), sine(seg(p, 0.86, 0.93)) * (1 - sine(seg(p, 0.94, 1))));
export const showMap = (p) => p > 0.065 && p < 0.935;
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
    uniform vec3 uG0, uG1, uFleck, uVeinC, uCNear, uCFar, uFog; uniform vec2 uFogRange;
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
      // veins: crisp hairline seams reaching out from the centre, in runs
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

  /** opts: { env: environment texture } */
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
    this.ready = true;
    return this;
  }

  // raking light on the relief
  _lights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xf1ebe1, 0x141215, 0.42);
    this.key = new THREE.DirectionalLight(0xfff0df, 1.25);
    this.rim = new THREE.DirectionalLight(0xffd2c4, 0.6);
    this.key.position.set(-40, 60, 30).normalize().multiplyScalar(80).add(R);
    this.rim.position.set(50, 25, -60).normalize().multiplyScalar(80).add(R);
    this.key.target.position.copy(R); this.rim.target.position.copy(R);
    s.add(this.hemi, this.key, this.rim, this.key.target, this.rim.target);
    s.environmentIntensity = 0.45;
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
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(420, 260), new THREE.ShaderMaterial({ ...slabShader, uniforms: this.slabU }));
    m.rotation.x = -Math.PI / 2;
    this.scene.add(m);
  }

  // every country as shallow relief: top colour by palette, walls darker;
  // they rise out of the slab spreading outward from the centre (aDelay)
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

  // the camera path: low over the ocean as the map fades up, rising to the
  // whole world, the two regions, then back up and away into the black
  _cameraKeys() {
    const at = (name) => { const o = this.origins.find((x) => x.name === name); return new THREE.Vector3(o.x, 0, -o.y); };
    const af = at("Mozambique").clone().lerp(at("Tanzania"), 0.5).lerp(at("Madagascar"), 0.25);
    const as = at("Myanmar").clone().lerp(at("Vietnam"), 0.5);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    return [
      { p: 0.0, pos: R.clone().add(V(0.5, 8, 15)), tgt: R.clone().add(V(-1, 0, -4)) },
      { p: 0.07, pos: R.clone().add(V(0.6, 8.5, 15.5)), tgt: R.clone().add(V(-1, 0, -4)) },
      { p: 0.24, pos: R.clone().add(V(1.5, 14.5, 21)), tgt: R.clone().add(V(-2, 0, -3)) },
      { p: 0.4, pos: V(1.5, 74, 82), tgt: V(1.5, 0, -1.5) },
      { p: 0.48, pos: V(0.5, 72, 80), tgt: V(0.5, 0, -1.5) },
      { p: 0.56, pos: af.clone().add(V(-4, 34, 36)), tgt: af.clone().add(V(0, 0, -2)) },
      { p: 0.645, pos: af.clone().add(V(-2, 32, 34)), tgt: af.clone().add(V(0.5, 0, -2)) },
      { p: 0.71, pos: as.clone().add(V(-6, 31, 34)), tgt: as.clone().add(V(0, 0, -1)) },
      { p: 0.79, pos: as.clone().add(V(-4, 30, 33)), tgt: as.clone().add(V(0.5, 0, -1)) },
      { p: 0.87, pos: V(8, 46, 52), tgt: V(9, 0, -2) },
      { p: 0.93, pos: V(8, 56, 62), tgt: V(9, 0, -2) },
      { p: 1.0, pos: V(8, 58, 64), tgt: V(9, 0, -2) },
    ];
  }
  _samplePath(p) {
    const ks = this.keys;
    let i = 0; while (i < ks.length - 2 && p > ks[i + 1].p) i++;
    const a = ks[i], b = ks[i + 1], k = sine(seg(p, a.p, b.p));
    const pa = new THREE.Vector3(), ta = new THREE.Vector3(), pb = new THREE.Vector3(), tb = new THREE.Vector3();
    pa.copy(a.pos); ta.copy(a.tgt); pb.copy(b.pos); tb.copy(b.tgt);
    this._pos.lerpVectors(pa, pb, k); this._tgt.lerpVectors(ta, tb, k);
  }

  setPointer(nx, ny) { this.pointer.tx = (nx - 0.5) * 2; this.pointer.ty = (ny - 0.5) * 2; }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.w = w; this.h = h; }

  /** p: chapter progress 0 → 1 */
  update(p, dt) {
    this.time += this.reduced ? 0 : dt;
    const t = this.time, P = this.pointer;
    P.x += (P.tx - P.x) * Math.min(1, dt * 1.5); P.y += (P.ty - P.y) * Math.min(1, dt * 1.5);

    // ---- states
    const vein = ease(seg(p, 0.04, 0.2)) * (1 - seg(p, 0.22, 0.32)) + seg(p, 0.82, 0.9) * (1 - seg(p, 0.92, 1));
    const contour = ease(seg(p, 0.12, 0.3)) * (1 - seg(p, 0.86, 0.95));
    const rise = sine(seg(p, 0.24, 0.4)) * (1 - sine(seg(p, 0.78, 0.9)));
    this.slabU.uVein.value = vein; this.slabU.uContour.value = contour; this.slabU.uLandLines.value = bell(p, 0.76, 0.9);
    this.reliefU.uRise.value = rise;
    const out = sine(seg(p, 0.1, 0.4)) * (1 - sine(seg(p, 0.86, 1)));
    this.scene.fog.near = 12 + 60 * out; this.scene.fog.far = 60 + 190 * out;
    this.slabU.uFogRange.value.set(this.scene.fog.near, this.scene.fog.far);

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

    // ---- camera: the path, plus a slow breath and the pointer (a fixed,
    // small amount: it used to grow with distance and read as a wobble)
    this._samplePath(p);
    const free = this.reduced ? 0 : 1;
    this._pos.x += (Math.sin(t * 0.17) * 0.25 + P.x * 0.6) * free;
    this._pos.y += (Math.sin(t * 0.13) * 0.18 - P.y * 0.4) * free;
    this.camera.position.copy(this._pos);
    this.camera.lookAt(this._tgt);
    this.camera.updateMatrixWorld();
    return { vein, contour, rise, shown };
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
