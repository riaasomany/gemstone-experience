// =========================================================================
//  Geometry.js — procedural forms used across the story:
//    • a faceted (brilliant-style) cut gemstone
//    • a crystal lattice for the "internal structure" beat
//    • a restrained graticule globe for the origin sequence
// =========================================================================

import * as THREE from "three";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";

// Round-brilliant inspired cut built as the convex hull of ring points.
// Slight irregularity keeps it from feeling like a perfect CAD object.
export function makeCutGem(radius = 0.8, seed = 1) {
  const pts = [];
  const rnd = mulberry(seed);
  const rings = [
    { y: 0.42, r: 0.40, n: 8, off: 0.0 },     // table
    { y: 0.36, r: 0.66, n: 16, off: 0.5 },    // upper crown
    { y: 0.22, r: 0.90, n: 16, off: 0.0 },    // lower crown
    { y: 0.10, r: 1.00, n: 32, off: 0.25 },   // girdle top
    { y: -0.02, r: 1.00, n: 32, off: 0.25 },  // girdle bottom
    { y: -0.42, r: 0.62, n: 16, off: 0.0 },   // pavilion mains
    { y: -0.78, r: 0.22, n: 8, off: 0.5 },    // near culet
    { y: -0.86, r: 0.03, n: 4, off: 0.0 },    // culet
  ];
  for (const ring of rings) {
    for (let i = 0; i < ring.n; i++) {
      const a = ((i + ring.off) / ring.n) * Math.PI * 2;
      const jitter = 1 + (rnd() - 0.5) * 0.02;
      pts.push(new THREE.Vector3(Math.cos(a) * ring.r * radius * jitter, ring.y * radius * 1.15, Math.sin(a) * ring.r * radius * jitter));
    }
  }
  const geo = new ConvexGeometry(pts);
  geo.computeVertexNormals(); // flat facets — ConvexGeometry is non-indexed
  return geo;
}

// Crystal lattice: nodes on a jittered cubic grid inside a sphere, joined
// to nearest neighbours. Rendered as thin lines + tiny points.
export function makeLattice(radius = 0.75, spacing = 0.26, seed = 3) {
  const rnd = mulberry(seed);
  const nodes = [];
  const n = Math.ceil(radius / spacing);
  for (let x = -n; x <= n; x++) for (let y = -n; y <= n; y++) for (let z = -n; z <= n; z++) {
    const p = new THREE.Vector3(x * spacing, y * spacing * 0.92, z * spacing);
    p.x += (rnd() - 0.5) * spacing * 0.18; p.y += (rnd() - 0.5) * spacing * 0.18; p.z += (rnd() - 0.5) * spacing * 0.18;
    if (p.length() <= radius) nodes.push(p);
  }
  const linePos = [];
  const maxD = spacing * 1.25;
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    if (nodes[i].distanceTo(nodes[j]) < maxD) linePos.push(nodes[i].x, nodes[i].y, nodes[i].z, nodes[j].x, nodes[j].y, nodes[j].z);
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute("position", new THREE.Float32BufferAttribute(linePos, 3));
  const points = new THREE.BufferGeometry().setFromPoints(nodes);
  return { lines, points, count: nodes.length };
}

// Graticule globe: latitude / longitude lines as one LineSegments geometry.
export function makeGraticule(radius = 1, latStep = 15, lonStep = 15, segs = 96) {
  const pos = [];
  const push = (a, b) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
  for (let lat = -75; lat <= 75; lat += latStep) {
    const phi = THREE.MathUtils.degToRad(lat);
    const r = Math.cos(phi) * radius, y = Math.sin(phi) * radius;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      push(new THREE.Vector3(Math.cos(a0) * r, y, Math.sin(a0) * r), new THREE.Vector3(Math.cos(a1) * r, y, Math.sin(a1) * r));
    }
  }
  for (let lon = 0; lon < 360; lon += lonStep) {
    const th = THREE.MathUtils.degToRad(lon);
    for (let i = 0; i < segs; i++) {
      const p0 = (i / segs) * Math.PI - Math.PI / 2, p1 = ((i + 1) / segs) * Math.PI - Math.PI / 2;
      push(
        new THREE.Vector3(Math.cos(p0) * Math.cos(th) * radius, Math.sin(p0) * radius, Math.cos(p0) * Math.sin(th) * radius),
        new THREE.Vector3(Math.cos(p1) * Math.cos(th) * radius, Math.sin(p1) * radius, Math.cos(p1) * Math.sin(th) * radius),
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export function latLonToVec3(lat, lon, radius) {
  const phi = THREE.MathUtils.degToRad(lat), th = THREE.MathUtils.degToRad(lon);
  return new THREE.Vector3(Math.cos(phi) * Math.cos(th) * radius, Math.sin(phi) * radius, -Math.cos(phi) * Math.sin(th) * radius);
}

// Fibonacci sphere of points — a quiet, even "dust" of light for the globe.
export function makeSpherePoints(count = 1600, radius = 1, seed = 7) {
  const rnd = mulberry(seed);
  const pos = new Float32Array(count * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = golden * i;
    const jitter = 1 + (rnd() - 0.5) * 0.01;
    pos[i * 3] = Math.cos(th) * r * radius * jitter;
    pos[i * 3 + 1] = y * radius * jitter;
    pos[i * 3 + 2] = Math.sin(th) * r * radius * jitter;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  return g;
}

function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
