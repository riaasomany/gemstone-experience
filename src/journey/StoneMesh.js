// =========================================================================
//  StoneMesh.js — the corundum → rough-ruby stone as a real 3D object,
//  reconstructed from the photographs.
//
//  tools/make-stone-depth.py turns the four forms' shared silhouette into a
//  height field (assets/ruby/stone-depth.png). Here that becomes a closed
//  relief mesh: a front surface and a (slightly shallower) back, meeting at
//  a clean edge along the outline. Positions are in stone heights — the same
//  "stone space" the photos are sampled in — so the shader projects each
//  photo straight onto it (shaders.js: stone3dShader).
// =========================================================================

import * as THREE from "three";

const XR = 0.30, YR = 0.52;      // stone space covered by the depth map (tools/make-stone-depth.py)
const GW = 96, GH = 166;         // mesh resolution
const DEPTH = 0.2;               // thickness at the core, in stone heights (front); the back is 90 % of it

export async function buildStoneGeometry(url = "assets/ruby/stone-depth.png") {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext("2d"); ctx.drawImage(bmp, 0, 0); bmp.close();
  const px = ctx.getImageData(0, 0, c.width, c.height).data, mw = c.width, mh = c.height;
  const sample = (u, v) => {              // bilinear, u,v in 0..1 (v down)
    const x = u * (mw - 1), y = v * (mh - 1), x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = Math.min(mw - 1, x0 + 1), y1 = Math.min(mh - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const g = (xx, yy) => px[(yy * mw + xx) * 4] / 255;
    return (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
  };

  const n = (GW + 1) * (GH + 1), pos = new Float32Array(n * 2 * 3), back = new Float32Array(n * 2), h = new Float32Array(n);
  for (let j = 0; j <= GH; j++) for (let i = 0; i <= GW; i++) {
    const k = j * (GW + 1) + i, u = i / GW, v = j / GH;
    const x = -XR + u * 2 * XR, y = YR - v * 2 * YR, d = sample(u, v);
    h[k] = d;
    pos.set([x, y, d * DEPTH], k * 3);                 // front
    pos.set([x, y, -d * DEPTH * 0.9], (n + k) * 3);    // back
    back[n + k] = 1;
  }
  const idx = [];
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const a = j * (GW + 1) + i, b = a + 1, c2 = a + GW + 1, d = c2 + 1;
    if (h[a] + h[b] + h[c2] + h[d] <= 0) continue;     // outside the stone: no triangles
    idx.push(a, c2, b, b, c2, d);                      // front faces the camera (+z)
    idx.push(n + a, n + b, n + c2, n + b, n + d, n + c2);  // back faces away
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aBack", new THREE.BufferAttribute(back, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export const STONE_DEPTH = DEPTH;
