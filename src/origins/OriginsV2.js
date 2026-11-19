// =========================================================================
//  OriginsV2.js — "The Earth Within": the Origins chapter as one continuous,
//  reversible 3D sequence, driven by a single progress value p (0 → 1).
//
//    1  0.00–0.10  the rough ruby in its geological setting
//    2  0.08–0.28  the camera pulls back; red veins in the rock extend and
//                  become contour lines
//    3  0.24–0.40  the continents rise out of the contours as relief
//    4  0.38–0.50  the whole world; five ruby inlays mark the origins
//    5  0.50–0.80  exploration: Africa (Mozambique, Tanzania, Madagascar),
//                  then Asia (Myanmar, Vietnam), the world kept in view
//    6  0.78–0.90  the relief sinks back into contours
//    7  0.88–1.00  the camera returns to the same rough ruby (p 1 ≡ p 0)
//
//  Everything is a pure function of p, so scrolling back reverses it exactly.
//  Geography: assets/geo/world.json (Natural Earth, Equal Earth projection;
//  tools/build-geo.py). Markers are COUNTRY-LEVEL representative points, not
//  mines. The ruby is the journey's own corundum model (CorundumModel.js) in
//  its rough-ruby state; it does not break or polish here.
//
//  World space: the map lies on the ground (x = map x, z = −map y, y up),
//  one unit ≈ 1/100 of the map's width.
// =========================================================================

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { loadCorundum } from "../journey/CorundumModel.js";
import { ASSETS } from "../journey/story.js";

// ---------------------------------------------------------------- helpers
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (x, a, b) => clamp01((x - a) / (b - a));
const sine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
const ease = (x) => 1 - Math.pow(1 - x, 3);
const bell = (x, a, b) => Math.sin(Math.PI * seg(x, a, b));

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
const RUBY_LL = [72, -6];
const [RX, RY] = project(...RUBY_LL);
const R = new THREE.Vector3(RX, 0, -RY);

const H = 0.42;                     // relief height (map units)
const GRAPHITE = new THREE.Color("#0c0b0d");

// the chapter's beats, for the harness and the debug controls
export const BEATS = [
  { n: 1, at: 0.0, name: "Rough ruby, in the rock" },
  { n: 2, at: 0.25, name: "Veins become contours" },
  { n: 3, at: 0.38, name: "Continents rise" },
  { n: 4, at: 0.48, name: "The world, five origins" },
  { n: 5, at: 0.63, name: "Africa · Asia" },
  { n: 6, at: 0.9, name: "Relief returns to contour" },
  { n: 7, at: 1.0, name: "Back to the rough ruby" },
];

// ---------------------------------------------------------------- camera path
// keyframes: p, position, target (world). Between them each component eases
// (sine in-out per segment): calm, no overshoot, exactly reversible.
function cameraKeys(origins) {
  const at = (name) => { const o = origins.find((x) => x.name === name); return new THREE.Vector3(o.x, 0, -o.y); };
  const af = at("Mozambique").clone().lerp(at("Tanzania"), 0.5).lerp(at("Madagascar"), 0.25);
  const as = at("Myanmar").clone().lerp(at("Vietnam"), 0.5);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const close = { pos: R.clone().add(V(3.2, 2.7, 7.4)), tgt: R.clone().add(V(0, 1.15, 0)) };
  return [
    { p: 0.0, ...close },
    { p: 0.08, pos: R.clone().add(V(4.0, 3.0, 8.2)), tgt: R.clone().add(V(0, 1.1, 0)) },
    { p: 0.22, pos: R.clone().add(V(1.5, 13, 21)), tgt: R.clone().add(V(-2, 0, -3)) },
    { p: 0.4, pos: V(1.5, 74, 82), tgt: V(1.5, 0, -1.5) },
    { p: 0.48, pos: V(0.5, 72, 80), tgt: V(0.5, 0, -1.5) },
    { p: 0.56, pos: af.clone().add(V(-4, 34, 36)), tgt: af.clone().add(V(0, 0, -2)) },
    { p: 0.64, pos: af.clone().add(V(-2, 32, 34)), tgt: af.clone().add(V(0.5, 0, -2)) },
    { p: 0.71, pos: as.clone().add(V(-6, 31, 34)), tgt: as.clone().add(V(0, 0, -1)) },
    { p: 0.78, pos: as.clone().add(V(-4, 30, 33)), tgt: as.clone().add(V(0.5, 0, -1)) },
    { p: 0.87, pos: V(8, 46, 52), tgt: V(9, 0, -2) },
    { p: 0.95, pos: R.clone().add(V(2.0, 4.5, 10.5)), tgt: R.clone().add(V(0, 1.1, 0)) },
    { p: 1.0, ...close },
  ];
}
function samplePath(keys, p, outPos, outTgt) {
  let i = 0; while (i < keys.length - 2 && p > keys[i + 1].p) i++;
  const a = keys[i], b = keys[i + 1], k = sine(seg(p, a.p, b.p));
  outPos.lerpVectors(a.pos, b.pos, k); outTgt.lerpVectors(a.tgt, b.tgt, k);
}

// ---------------------------------------------------------------- the slab
// graphite ground; red mineral veins around the ruby that extend and turn
// into contour lines (isolines of a softened land field: coast echoes)
const slabShader = {
  vertexShader: /* glsl */`
    varying vec3 vW; varying float vDepth;
    void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D uLand; uniform vec4 uLandRect;          // map x0, y0, w, h
    uniform vec2 uRuby; uniform float uVein, uContour, uLandLines, uTime;
    uniform vec3 uFog; uniform vec2 uFogRange;
    varying vec3 vW; varying float vDepth;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
    float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.07 + 13.1; a *= 0.5; } return v; }
    void main(){
      vec2 p = vW.xz, m = vec2(p.x, -p.y);                       // map coords
      vec2 luv = (m - uLandRect.xy) / uLandRect.zw;
      vec4 L = texture2D(uLand, luv);
      float field = L.r, land = L.g;
      // graphite with a fine mineral grain and faint pale flecks
      float g = fbm(p * 0.45);
      vec3 col = mix(vec3(0.034, 0.032, 0.037), vec3(0.068, 0.064, 0.071), g);
      col += vec3(0.5, 0.48, 0.46) * smoothstep(0.985, 1.0, hash(floor(p * 9.0))) * 0.05;
      float dr = length(p - uRuby);
      // veins: thin ridged seams reaching out from under the ruby
      vec2 q = p * 1.6 + vec2(noise(p * 0.3) * 2.2, noise(p * 0.3 + 7.0) * 2.2);
      float dv = abs(2.0 * noise(q) - 1.0);                       // 0 on a seam
      float vline = 1.0 - smoothstep(0.0, fwidth(dv) * 1.4 + 0.006, dv);   // a crisp hairline, any distance
      vline *= smoothstep(0.35, 0.6, noise(p * 0.7 + 3.0));      // broken into runs, as mineral seams are
      float reach = uVein * 40.0;
      float vmask = smoothstep(reach, reach - 7.0, dr) * smoothstep(0.0, 1.2, dr);
      col += vec3(0.7, 0.05, 0.09) * vline * vmask * 0.6;
      // contours: isolines of the softened land field, revealed outward from
      // the ruby — crimson near it, pale mineral further out
      float f = field * 16.0;
      float iso = abs(fract(f) - 0.5) / max(fwidth(f), 1e-4);
      float cl = 1.0 - smoothstep(0.0, 1.1, iso);
      float creach = uContour * 120.0;
      float cmask = smoothstep(creach, creach - 16.0, dr) * step(0.02, field) * mix(1.0 - land, 1.0, uLandLines);
      vec3 cc = mix(vec3(0.6, 0.05, 0.08), vec3(0.62, 0.58, 0.52), smoothstep(6.0, 30.0, dr));
      col += cc * cl * cmask * 0.32;
      // the coast's shadow on the slab as the relief rises (land = 1 under it)
      float fogk = smoothstep(uFogRange.x, uFogRange.y, vDepth);
      col = mix(col, uFog, fogk);
      gl_FragColor = vec4(col, 1.0);            // (values authored in display space)
    }`,
};

export class OriginsV2 {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = GRAPHITE.clone();
    this.scene.fog = new THREE.Fog(GRAPHITE, 30, 180);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 600);
    this._pos = new THREE.Vector3(); this._tgt = new THREE.Vector3();
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.time = 0;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  async load() {
    const geo = await (await fetch("assets/geo/world.json")).json();
    this.geo = geo;
    this.origins = geo.origins;
    this.keys = cameraKeys(this.origins);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this._lights();
    this._slab(geo);
    this._relief(geo);
    this._inlays();
    this._rocks();
    this._shards();
    await this._ruby();
    return this;
  }

  _lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xf1ebe1, 0x141215, 0.42));
    const key = new THREE.DirectionalLight(0xfff0df, 1.25); key.position.set(-40, 60, 30); s.add(key);
    const rim = new THREE.DirectionalLight(0xffd2c4, 0.6); rim.position.set(50, 25, -60); s.add(rim);
  }

  // a softened land field (R) and the sharp land mask (G), drawn from the
  // geography into a canvas: the contours are its isolines
  _landTexture(geo) {
    const [x0, y0, x1, y1] = geo.bounds, pad = 14;
    const rect = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
    const W = 2048, Hh = Math.round((W * rect[3]) / rect[2]);
    const draw = (ctx) => {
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
    };
    const sharp = document.createElement("canvas"); sharp.width = W; sharp.height = Hh; draw(sharp.getContext("2d"));
    const soft = document.createElement("canvas"); soft.width = W; soft.height = Hh;
    const sc = soft.getContext("2d");
    sc.fillStyle = "#000"; sc.fillRect(0, 0, W, Hh);
    for (const b of [70, 36, 16, 6]) { sc.filter = `blur(${b}px)`; sc.globalAlpha = 0.5; sc.drawImage(sharp, 0, 0); }
    sc.filter = "none"; sc.globalAlpha = 1;
    // pack: R = soft field, G = sharp mask
    const out = document.createElement("canvas"); out.width = W; out.height = Hh;
    const oc = out.getContext("2d");
    const a = sc.getImageData(0, 0, W, Hh), bsh = sharp.getContext("2d").getImageData(0, 0, W, Hh);
    const img = oc.createImageData(W, Hh);
    for (let i = 0; i < img.data.length; i += 4) { img.data[i] = a.data[i]; img.data[i + 1] = bsh.data[i + 3]; img.data[i + 3] = 255; }
    oc.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(out);
    tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    return { tex, rect };
  }

  _slab(geo) {
    const { tex, rect } = this._landTexture(geo);
    this.slabU = {
      uLand: { value: tex }, uLandRect: { value: new THREE.Vector4(...rect) },
      uRuby: { value: new THREE.Vector2(R.x, R.z) },
      uVein: { value: 0 }, uContour: { value: 0 }, uLandLines: { value: 0 }, uTime: { value: 0 },
      uFog: { value: (() => { const c = GRAPHITE.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace); return new THREE.Vector3(c.r, c.g, c.b); })() }, uFogRange: { value: new THREE.Vector2(60, 240) },
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(420, 260), new THREE.ShaderMaterial({ ...slabShader, uniforms: this.slabU }));
    m.rotation.x = -Math.PI / 2;
    this.scene.add(m);
  }

  // the continents: every country extruded as shallow relief, ivory on top,
  // graphite-toned walls; they rise out of the slab country by country,
  // spreading outward from the ruby (aDelay), and sink back the same way
  _relief(geo) {
    const ivory = new THREE.Color("#d8cfc0"), wall = new THREE.Color("#5f5851"), blush = new THREE.Color("#dcc6bd");   // mineral ivory, graphite-toned walls
    const plain = [], originGeos = [];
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
      let g = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];   // (extrusions are already non-indexed)
      g.computeVertexNormals();
      // per vertex: colour by facing (tops ivory, walls darker), delay by distance from the ruby
      const n = g.attributes.position.count, col = new Float32Array(n * 3), del = new Float32Array(n);
      g.computeBoundingBox();
      const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2, cz = (g.boundingBox.min.z + g.boundingBox.max.z) / 2;
      const d = Math.min(1, Math.hypot(cx - R.x, cz - R.z) / 70);
      const top = c.origin ? blush : ivory, tmp = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const ny = g.attributes.normal.getY(i);
        tmp.copy(wall).lerp(top, THREE.MathUtils.smoothstep(ny, 0.35, 0.9));
        col.set([tmp.r, tmp.g, tmp.b], i * 3); del[i] = d;
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.setAttribute("aDelay", new THREE.BufferAttribute(del, 1));
      (c.origin ? originGeos : plain).push(g);
    }
    this.reliefU = { uRise: { value: 0 } };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.35 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uRise = this.reliefU.uRise;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aDelay; uniform float uRise;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          float r = clamp(uRise * 1.55 - aDelay * 0.55, 0.0, 1.0);
          r = r * r * (3.0 - 2.0 * r);
          transformed.y -= (1.0 - r) * ${(H * 1.3).toFixed(3)};   // below the slab until it rises`);
    };
    this.relief = new THREE.Mesh(mergeGeometries(plain, false), mat);
    this.originRelief = new THREE.Mesh(mergeGeometries(originGeos, false), mat);
    this.scene.add(this.relief, this.originRelief);
  }

  // small crimson inlays, set into each origin's surface at its
  // representative point; a fine incised ring when the country is in focus
  _inlays() {
    const gem = new THREE.CylinderGeometry(0.26, 0.4, 0.14, 8, 1);
    const ring = new THREE.RingGeometry(0.75, 0.8, 48); ring.rotateX(-Math.PI / 2);
    this.inlays = this.origins.map((o) => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(gem, new THREE.MeshPhysicalMaterial({ color: 0x8e0b1f, roughness: 0.22, clearcoat: 1, emissive: 0x6a0012, emissiveIntensity: 0.2, envMapIntensity: 1.2 }));
      const rr = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xb3152f, transparent: true, opacity: 0, depthWrite: false }));
      rr.position.y = 0.02;
      g.add(m, rr);
      g.position.set(o.x, H + 0.04, -o.y);
      this.scene.add(g);
      return { name: o.name, g, m, ring: rr, world: new THREE.Vector3(o.x, H + 0.1, -o.y) };
    });
  }

  // the ruby's geological setting: sculptural graphite rock, faceted
  _rocks() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x1b191c, roughness: 0.72, metalness: 0.08, flatShading: true, envMapIntensity: 0.6 });
    let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const rock = (r, detail = 1) => {
      const g = new THREE.IcosahedronGeometry(r, detail + 1);
      const p = g.attributes.position;
      // displace by position, so the corners facets share move together:
      // faceted sculpture, never torn
      const seed = rnd() * 100;
      const f = (x, y, z) => { const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453; return h - Math.floor(h); };
      for (let i = 0; i < p.count; i++) {
        const x = +p.getX(i).toFixed(4), y = +p.getY(i).toFixed(4), z = +p.getZ(i).toFixed(4);
        const k = 0.84 + 0.3 * f(x, y, z);
        p.setXYZ(i, x * k, y * k, z * k);
      }
      g.computeVertexNormals(); return g;
    };
    this.rocks = new THREE.Group();
    const base = new THREE.Mesh(rock(1.25), mat); base.scale.set(1.25, 0.42, 1.1); base.position.set(0, 0.25, 0); this.rocks.add(base);
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + rnd() * 0.4, d = 2.4 + rnd() * 2.8;
      const m = new THREE.Mesh(rock(0.5 + rnd() * 0.9), mat);
      const tall = rnd() < 0.25;
      m.scale.set(0.9 + rnd() * 0.5, tall ? 1.2 + rnd() * 0.9 : 0.5 + rnd() * 0.5, 0.9 + rnd() * 0.5);
      m.position.set(Math.cos(a) * d, m.scale.y * 0.35, Math.sin(a) * d - (i % 3 === 0 ? 1.4 : 0));
      m.rotation.set(rnd() * 0.5, rnd() * 6.28, rnd() * 0.5);
      if (Math.sin(a) > 0.55 && d < 3.4) m.scale.multiplyScalar(0.55);   // keep the camera's side open
      this.rocks.add(m);
    }
    this.rocks.position.copy(R);
    this.scene.add(this.rocks);
  }

  // foreground / background parallax: a few dark mineral shards in the air
  // the camera travels through
  _shards() {
    const g = new THREE.TetrahedronGeometry(0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x26222a, roughness: 0.4, metalness: 0.3, flatShading: true });
    const N = 18, im = new THREE.InstancedMesh(g, mat, N);
    let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    this.shardData = [];
    for (let i = 0; i < N; i++) {
      const t = rnd();                      // along the pull-back path
      const p = R.clone().lerp(new THREE.Vector3(2, 70, 78), 0.12 + t * 0.7)
        .add(new THREE.Vector3((rnd() < 0.5 ? -1 : 1) * (7 + rnd() * 14) * (0.4 + t), (rnd() - 0.5) * 8, (rnd() - 0.5) * 16 * (0.3 + t)));
      this.shardData.push({ p, s: 0.22 + rnd() * 0.5 * (0.5 + t), r: new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6), w: 0.1 + rnd() * 0.25 });
    }
    this.shards = im; this.scene.add(im);
    this._m4 = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._sv = new THREE.Vector3();
  }

  // the rough ruby: the journey's own corundum model, in its formed-ruby
  // state (one layer, fully red) — the same object as the Character frame
  async _ruby() {
    const tex = await new THREE.TextureLoader().loadAsync(ASSETS.forms[0]);
    tex.colorSpace = THREE.SRGBColorSpace;
    const c = await loadCorundum(null);
    const asp = ASSETS.formAspect[0];
    c.setPhotos({ tA: { value: tex }, tB: { value: tex }, uAspA: { value: asp }, uAspB: { value: asp }, uMix: { value: 0 }, uSwap: { value: 0 } });
    c.setRed(1); c.setOpacity(1);
    const k = 1.9 / c.height;
    c.mesh.scale.setScalar(k);
    c.mesh.position.copy(R).add(new THREE.Vector3(0, 0.62 + 0.95, 0));
    this.ruby = c;
    this.scene.add(c.mesh);
  }

  setPointer(nx, ny) { this.pointer.tx = (nx - 0.5) * 2; this.pointer.ty = (ny - 0.5) * 2; }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.w = w; this.h = h; }

  /** p: chapter progress 0 → 1 (every state is a pure function of it) */
  update(p, dt) {
    this.time += this.reduced ? 0 : dt;
    const t = this.time, P = this.pointer;
    P.x += (P.tx - P.x) * Math.min(1, dt * 2); P.y += (P.ty - P.y) * Math.min(1, dt * 2);

    // ---- states
    const vein = ease(seg(p, 0.04, 0.2)) * (1 - seg(p, 0.22, 0.32)) + seg(p, 0.82, 0.9) * (1 - seg(p, 0.92, 1));
    const contour = ease(seg(p, 0.12, 0.3)) * (1 - seg(p, 0.86, 0.95));
    const rise = sine(seg(p, 0.24, 0.4)) * (1 - sine(seg(p, 0.78, 0.9)));
    const landLines = bell(p, 0.76, 0.9);
    this.slabU.uVein.value = vein; this.slabU.uContour.value = contour; this.slabU.uLandLines.value = landLines; this.slabU.uTime.value = t;
    this.reliefU.uRise.value = rise;
    const zoomOut = sine(seg(p, 0.1, 0.4)) * (1 - sine(seg(p, 0.86, 1)));
    this.scene.fog.near = 12 + 60 * zoomOut; this.scene.fog.far = 60 + 190 * zoomOut;
    this.slabU.uFogRange.value.set(this.scene.fog.near, this.scene.fog.far);

    // ---- origins: dormant once the world is shown, active in turn while explored
    const order = { Mozambique: [0.52, 0.66], Tanzania: [0.56, 0.66], Madagascar: [0.6, 0.66], Myanmar: [0.69, 0.8], Vietnam: [0.73, 0.8] };
    const shown = ease(seg(p, 0.38, 0.46)) * (1 - seg(p, 0.8, 0.86));
    this.labels = [];
    for (const it of this.inlays) {
      const [a, b] = order[it.name];
      const act = ease(seg(p, a, a + 0.035)) * (1 - seg(p, b, b + 0.03));
      const s = shown * (0.75 + 0.5 * act);
      it.g.visible = s > 0.01;
      it.g.scale.setScalar(Math.max(0.001, s));
      it.g.position.y = H + 0.04 - (1 - rise) * H * 1.3;
      it.m.material.emissiveIntensity = 0.2 + 1.4 * act * (0.85 + 0.15 * Math.sin(t * 2.2));
      it.ring.material.opacity = act * 0.75;
      it.ring.scale.setScalar(1 + act * 0.25);
      this.labels.push({ name: it.name, world: it.world, active: act, shown });
    }

    // ---- the ruby and its rock: the same object throughout; it turns slowly
    this.ruby.mesh.rotation.set(0, 0.6 + t * 0.12 + p * Math.PI * 2, Math.sin(t * 0.35) * 0.02);

    // ---- shards drift (parallax depth during the pull-back and return)
    const vis = bell(p, 0.05, 0.36) + bell(p, 0.84, 0.99);
    this.shards.visible = vis > 0.01;
    if (this.shards.visible) {
      this.shardData.forEach((d, i) => {
        this._q.setFromEuler(new THREE.Euler(d.r.x + t * d.w, d.r.y + t * d.w * 0.7, d.r.z));
        this._sv.setScalar(d.s * Math.min(1, vis * 1.4));
        this._m4.compose(d.p, this._q, this._sv); this.shards.setMatrixAt(i, this._m4);
      });
      this.shards.instanceMatrix.needsUpdate = true;
    }

    // ---- camera: the path, a slow breath and the guest's pointer
    samplePath(this.keys, p, this._pos, this._tgt);
    const dist = this._pos.distanceTo(this._tgt);
    const sway = this.reduced ? 0 : 1;
    this._pos.x += (Math.sin(t * 0.17) * 0.012 * dist + P.x * 0.02 * dist) * sway;
    this._pos.y += (Math.sin(t * 0.13) * 0.008 * dist - P.y * 0.012 * dist) * sway;
    this.camera.position.copy(this._pos);
    this.camera.lookAt(this._tgt);
    // a label reads only until the next country's comes in (one at a time)
    this.labels.forEach((l, i) => {
      const next = this.labels.find((x) => order[x.name][0] > order[l.name][0] && order[x.name][0] < order[l.name][1]);
      l.label = l.active * (next ? 1 - ease(seg(p, order[next.name][0], order[next.name][0] + 0.03)) : 1);
    });
    return { vein, contour, rise, shown };
  }

  /** screen positions of the origin labels (px), after update() */
  project(w, h) {
    const v = new THREE.Vector3();
    return (this.labels || []).map((l) => {
      v.copy(l.world); v.y = 0.1; v.project(this.camera);
      return { ...l, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, front: v.z < 1 };
    });
  }
}
