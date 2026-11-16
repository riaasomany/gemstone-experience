// =========================================================================
//  CorundumModel.js — the supplied 3D corundum (assets/models/corundum.glb)
//  as a realistic crystal, and the chromium that turns it into ruby.
//
//  Material: physical — light transmission (the cave refracts through it),
//  corundum's refractive index (1.77), a glassy clearcoat, the model's own
//  colour + normal maps for its inclusions and striations, and a "light box"
//  environment so facets flash as it turns.
//
//  Crystal look: the Figma stone artwork (corundum → first bloom → deeper
//  bloom → rough ruby) is projected front-on onto the model (mirrored on the
//  back), so its facets, striations and translucency sit on the model's true
//  shape; the model's own surface only shows on the sides, tinted to match.
//  The red stages are the artwork's own, blooming from the core, graded to a
//  true red; the light passing through turns red with them (uRed) and a thin
//  luminescence marks the front. Cleavage lines glow from within.
// =========================================================================

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { NOISE } from "./shaders.js";

// How far the chromium has spread at each story form (0 corundum, 1 forged,
// 2 heat & pressure, 3 ruby formed): a red core first, then it fills.
const RED = [0, 0.16, 0.42, 1];
export function redForForm(f) {
  const i = Math.max(0, Math.min(2, Math.floor(f))), k = Math.max(0, Math.min(1, f - i));
  return RED[i] + (RED[i + 1] - RED[i]) * k;
}

// Pre-split the model into the fragments it will break into: a jittered
// grid of seeds across its front (stone space, height 1); each triangle
// joins the seed nearest its centre. Per vertex: the fragment's centre and a
// random triple (how it flies and turns), and the distance to the fragment's
// border in the front projection — the shader draws the cleavage lines there,
// so the stone breaks exactly where it glows.
function fragment(indexed, H) {
  const g = indexed.index ? indexed.toNonIndexed() : indexed;
  indexed.copy(g);
  const pos = indexed.getAttribute("position"), n = pos.count, tris = n / 3;
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const seeds = [];
  const cols = 3, rows = 5;                  // ~15 fragments, irregular (well-jittered, not a honeycomb)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    seeds.push([((c + 0.5 + (rnd() - 0.5) * 1.1) / cols - 0.5) * 0.44, ((r + 0.5 + (rnd() - 0.5) * 1.1) / rows - 0.5) * 1.0]);
  }
  const cell = new Int32Array(tris), cx = new Float32Array(seeds.length * 3), cn = new Float32Array(seeds.length);
  for (let t = 0; t < tris; t++) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += pos.getX(t * 3 + k); y += pos.getY(t * 3 + k); z += pos.getZ(t * 3 + k); }
    x /= 3 * H; y /= 3 * H; z /= 3;
    let best = 0, bd = Infinity;
    seeds.forEach(([sx, sy], i) => { const d = (x - sx) ** 2 + (y - sy) ** 2; if (d < bd) { bd = d; best = i; } });
    cell[t] = best; cx[best * 3] += x * H; cx[best * 3 + 1] += y * H; cx[best * 3 + 2] += z; cn[best]++;
  }
  const rand = seeds.map(() => [rnd(), rnd(), rnd()]);
  const aCenter = new Float32Array(n * 3), aRand = new Float32Array(n * 3), aEdge = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const i = cell[Math.floor(v / 3)], k = Math.max(1, cn[i]);
    aCenter.set([cx[i * 3] / k, cx[i * 3 + 1] / k, cx[i * 3 + 2] / k], v * 3);
    aRand.set(rand[i], v * 3);
    // distance (stone space) from this vertex to the nearest bisector with another seed
    const px = pos.getX(v) / H, py = pos.getY(v) / H, [sx, sy] = seeds[i];
    let d = Infinity;
    seeds.forEach(([ox, oy], j) => {
      if (j === i) return;
      const L = Math.hypot(ox - sx, oy - sy);
      const b = (((px - ox) ** 2 + (py - oy) ** 2) - ((px - sx) ** 2 + (py - sy) ** 2)) / (2 * L);
      d = Math.min(d, b);
    });
    aEdge[v] = Math.max(0, d);
  }
  indexed.setAttribute("aCenter", new THREE.BufferAttribute(aCenter, 3));
  indexed.setAttribute("aRand", new THREE.BufferAttribute(aRand, 3));
  indexed.setAttribute("aEdge", new THREE.BufferAttribute(aEdge, 1));
  return { count: seeds.length };
}

// (loaded as glTF JSON with its data embedded — the same model as corundum.glb,
// converted by tools/glb-to-gltf-json.py — so any static host serves it, .glb or not)
export async function loadCorundum(stage, url = "assets/models/corundum.gltf.json") {
  const gltf = await new GLTFLoader().loadAsync(url);
  let src = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !src) src = o; });
  if (!src) throw new Error("no mesh in " + url);
  const geo = src.geometry;
  geo.computeBoundingBox();
  const bb = geo.boundingBox, size = bb.getSize(new THREE.Vector3()), centre = bb.getCenter(new THREE.Vector3());
  geo.translate(-centre.x, -centre.y, -centre.z);           // pivot at its middle
  const height = size.y;
  const frag = fragment(geo, height);                        // pre-split along its future cleavage lines

  const s = src.material;
  const mat = new THREE.MeshPhysicalMaterial({
    // the model's own relief stays, but softly, so it doesn't fight the facets in the artwork
    map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap: s.roughnessMap || null, roughness: 0.14, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.05,
    ior: 1.77, specularIntensity: 1, specularColor: new THREE.Color(1, 1, 1),
    transmission: 0.55, thickness: height * 0.35, attenuationColor: new THREE.Color(1, 1, 1), attenuationDistance: height * 3,
    envMapIntensity: 1.5, transparent: true, side: THREE.DoubleSide,   // (inside faces show once it breaks)
  });
  if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;

  // chromium: the red grown on the model (see header)
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); blank.needsUpdate = true;
  const u = {
    uRed: { value: 0 }, uCrack: { value: 0 }, uGlint: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uH: { value: height },
    uShatter: { value: 0 }, uDim: { value: 0 }, uBlur: { value: 0 },
    // the Figma stone artwork, projected onto the model (see header)
    tA: { value: blank }, tB: { value: blank }, uAspA: { value: 0.5 }, uAspB: { value: 0.5 }, uMix: { value: 0 }, uSwap: { value: 0 },
    uOneLayer: { value: 1 },   // 1: one layer — the clear crystal's own art, its red rising evenly (no stage art, no front)
    uSx: { value: 1.15 }, uProj: { value: 1 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        varying vec3 vObj; varying vec3 vObjN; varying float vEdge; varying float vFade; varying float vFragRand;
        attribute vec3 aCenter; attribute vec3 aRand; attribute float aEdge;
        uniform float uShatter, uH;
        // each fragment turns about its own axis as it parts
        vec3 fragRot(vec3 v){
          vec3 ax = normalize(aRand * 2.0 - 1.0 + vec3(1e-3));
          float an = uShatter * (aRand.y - 0.5) * 3.2;
          return v * cos(an) + cross(ax, v) * sin(an) + ax * dot(ax, v) * (1.0 - cos(an));
        }`)
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvObjN = objectNormal; if (uShatter > 0.0) objectNormal = fragRot(objectNormal);")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vObj = position; vEdge = aEdge; vFade = 1.0; vFragRand = aRand.z;
        if (uShatter > 0.0) {
          // outward from the stone's heart, some towards the lens, some away
          vec3 dir = normalize(vec3(aCenter.x, aCenter.y * 0.7, aCenter.z + (aRand.z - 0.4) * uH * 0.5) + vec3(1e-4));
          float s = uShatter, sp = 0.35 + 0.65 * aRand.x;
          transformed = aCenter + fragRot(transformed - aCenter) + dir * s * sp * uH * 0.95;
          vFade = 1.0 - smoothstep(0.45, 1.0, s * (0.55 + aRand.x * 0.7));
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vObj; varying vec3 vObjN; varying float vEdge; varying float vFade; varying float vFragRand;
        uniform float uRed, uCrack, uGlint, uTime, uFlash, uH, uShatter, uDim, uBlur;
        uniform sampler2D tA, tB;
        uniform float uAspA, uAspB, uMix, uSwap, uSx, uProj, uOneLayer;

        ${NOISE}
        vec2 voro(vec2 x){
          vec2 n = floor(x), f = fract(x); vec2 mg, mr; float md = 8.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
            vec2 g = vec2(float(i), float(j)); vec2 o = vec2(hash(n + g), hash(n + g + 7.3));
            vec2 r = g + o - f; float d = dot(r, r); if (d < md){ md = d; mr = r; mg = g; }
          }
          md = 8.0;
          for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++){
            vec2 g = mg + vec2(float(i), float(j)); vec2 o = vec2(hash(n + g), hash(n + g + 7.3));
            vec2 r = g + o - f;
            if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
          }
          return vec2(md, hash(n + mg));
        }
        vec4 photo(sampler2D t, float asp, vec2 p){      // the stone photo in stone space (as the flat stone samples it)
          vec2 uv = vec2(p.x / asp, p.y) * 0.97 + 0.5;
          vec4 c = texture2D(t, clamp(uv, 0.0, 1.0), uBlur * 4.5);     // (a coarser mip = out of focus)
          vec2 in2 = step(vec2(0.0), uv) * step(uv, vec2(1.0));
          return c * in2.x * in2.y;
        }
        vec4 photoStage(vec2 p){                          // form A → form B, chromium blooming from the core
          float m;
          if (uSwap > 0.5) m = uMix;
          else {
            float field = length(p * vec2(1.6, 1.0)) * 0.9 + (fbm(p * 5.0 + 2.0) - 0.5) * 0.45;
            m = smoothstep(field - 0.1, field + 0.1, uMix * 1.35 - 0.12);
          }
          vec4 c = mix(photo(tA, uAspA, p), photo(tB, uAspB, p), m);
          return vec4(c.rgb, c.a);
        }
        float chromium = 0.0;`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        {
          vec3 q = vObj / uH;                                    // stone space: height 1, centred
          float field = length(q * vec3(1.6, 1.0, 1.6)) * 0.9 + (fbm(q.xy * 5.0 + q.z * 3.0 + 2.0) - 0.5) * 0.45;
          chromium = uOneLayer > 0.5 ? smoothstep(0.0, 1.0, uRed)                  // one layer: the whole crystal, faint → full
                                     : smoothstep(field - 0.1, field + 0.1, uRed * 1.35 - 0.12);   // (stages: a front from the core)
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          // ruby, matched to the reference render: a TRUE red — green and blue
          // kept about equal (blue above green reads pink, and maroon in the
          // darks) — scarlet-crimson through the body, clear pale-red facets,
          // and the model's brown inclusions kept as a rusty crust
          float l = smoothstep(0.05, 0.85, lum);
          vec3 ruby = mix(vec3(0.13, 0.002, 0.004), vec3(1.0, 0.05, 0.06), pow(l, 0.8));
          ruby = mix(ruby, vec3(0.95, 0.36, 0.36), smoothstep(0.64, 1.0, l) * 0.6);
          float sat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
          float rust = smoothstep(0.08, 0.2, sat) * smoothstep(0.55, 0.25, lum);        // the brown matrix in the crevices
          ruby = mix(ruby, diffuseColor.rgb * vec3(1.15, 0.5, 0.32), rust * 0.75);
          diffuseColor.rgb = mix(diffuseColor.rgb, ruby, chromium);

          // ---- the Figma artwork, projected front-on onto the model (mirrored
          // on the back): its facets, striations and translucency — and its
          // own clear → red stages — on the model's true shape. The model's
          // own surface (tinted above) only shows on the sides.
          vec3 nO = normalize(vObjN);
          bool isFront = nO.z >= 0.0;
          vec2 pp = vec2(q.x * uSx * (isFront ? 1.0 : -1.0), q.y);
          vec4 art = photoStage(pp);
          art.rgb /= max(art.a, 1e-3);
          // graded to a TRUE red: blue no higher than green (pink → red), the
          // darkest tones kept crimson rather than brown-maroon
          art.b = min(art.b, art.g * 1.22 + 0.005);     // (the reference sits a touch crimson: blue just above green)
          if (uOneLayer > 0.5) {
            // one layer: the clear crystal's art re-coloured as ruby by its own
            // light — deep crimson in the shade, vivid red through the body,
            // pale-red facets — evenly, as the red rises (no second artwork)
            // (the crystal art is bright and icy: its tones are pushed down so the
            // body reads deep crimson, only the brightest facets pale red)
            float la = smoothstep(0.04, 0.95, dot(art.rgb, vec3(0.299, 0.587, 0.114)));
            vec3 rubyA = mix(vec3(0.12, 0.002, 0.006), vec3(0.92, 0.035, 0.05), pow(la, 1.55));
            rubyA = mix(rubyA, vec3(1.0, 0.42, 0.42), smoothstep(0.86, 1.0, la) * 0.4);
            art.rgb = mix(art.rgb, rubyA, chromium);
          }
          // clear corundum reads bright and icy, as in the Figma frame
          // (and the formed ruby vivid even in the dark cave — the reference is studio-lit)
          art.rgb *= uOneLayer > 0.5 ? mix(1.22, 1.08, chromium) : mix(1.22, 1.34, smoothstep(0.5, 1.0, uRed));
          float face = smoothstep(0.12, 0.55, abs(nO.z));
          diffuseColor.rgb = mix(diffuseColor.rgb, art.rgb, face * art.a * uProj);
          diffuseColor.a *= vFade;
          // out of focus (behind the map): the silhouette feathers away
          diffuseColor.a *= mix(1.0, smoothstep(0.02, 0.65, abs(nO.z)), uBlur);
        }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          vec3 q = vObj / uH;
          // the bloom front, and the ruby's inner fire once it has formed
          totalEmissiveRadiance += vec3(1.0, 0.05, 0.1) * chromium * (1.0 - chromium) * mix(0.7, 0.0, uOneLayer);   // (the stages' front glow)
          totalEmissiveRadiance += vec3(0.3, 0.012, 0.015) * chromium * 0.22;   // a little red fire from within
          // cleavage lines glowing from within — exactly where it will break
          // (vEdge: distance to the fragment's boundary, see fragment() in JS);
          // the broken edges keep their glow for a moment as the pieces part
          if (uCrack > 0.0) {
            float reach = length(q.xy) * 1.1 + (fract(sin(dot(floor(q.xy * 7.0), vec2(12.9, 78.2))) * 437.5) - 0.5) * 0.25;
            float on = smoothstep(reach, reach + 0.08, uCrack * 1.3);
            float line = 1.0 - smoothstep(0.0, 0.0025 + 0.003 * uCrack, vEdge);
            float afterglow = 1.0 - smoothstep(0.1, 0.55, uShatter);
            float lit = step(0.3, vFragRand);                      // not every border glows: cleavage, not a grid
            totalEmissiveRadiance += vec3(1.0, 0.26, 0.24) * line * on * lit * (0.45 + 0.9 * uCrack) * afterglow;
          }
          // discovery glint: one band of red-white light crosses the stone
          if (uGlint > 0.001 && uGlint < 0.999) {
            float g = exp(-pow((dot(q.xy, normalize(vec2(1.0, -0.55))) - (uGlint * 1.5 - 0.75)) / 0.05, 2.0));
            totalEmissiveRadiance += vec3(1.0, 0.55, 0.6) * g * 1.2;
          }
          totalEmissiveRadiance *= 1.0 + uFlash;
        }`)
      // dimmed while an overlay (the map) sits in front of it
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n gl_FragColor.rgb *= 1.0 - uDim;");
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const clear = new THREE.Color(1, 1, 1), red = new THREE.Color(1.0, 0.2, 0.2), tmp = new THREE.Color();
  return {
    mesh, height, uniforms: u,
    /** hand the model the flat stone's current photos (A → B and the mix) */
    setPhotos(su) {
      u.tA.value = su.tA.value; u.tB.value = su.tB.value; u.uAspA.value = su.uAspA.value; u.uAspB.value = su.uAspB.value;
      u.uMix.value = su.uMix.value; u.uSwap.value = su.uSwap.value;
    },
    /** 0 = clear corundum … 1 = rough ruby (see redForForm) */
    setRed(r) {
      u.uRed.value = r;
      // light passing through turns red; the crystal clouds a little as it fills
      mat.attenuationColor.copy(tmp.copy(clear).lerp(red, Math.min(1, r * 1.3)));
      mat.transmission = 0.38 - 0.26 * r;           // clear enough to see the cave through it; a ruby far less
      mat.specularColor.copy(tmp.set(1, 1, 1).lerp(new THREE.Color(1, 0.8, 0.78), r));
    },
    setOpacity(o) { mat.opacity = o; mat.depthWrite = o > 0.98; },
    /** 0 = sharp … 1 = out of focus: soft detail, feathered edges, no crisp highlights */
    setBlur(b) {
      u.uBlur.value = b;
      mat.roughness = 0.14 + 0.5 * b; mat.clearcoatRoughness = 0.05 + 0.55 * b; mat.envMapIntensity = 1.5 * (1 - 0.6 * b);
      mat.normalScale.setScalar(0.4 * (1 - b));
    },
  };
}
