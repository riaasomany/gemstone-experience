#!/usr/bin/env python3
"""Depth map for the 3D corundum → rough-ruby stone.

    python3 tools/make-stone-depth.py

The four forms (stone-corundum / bloom1 / bloom2 / rough .webp) share one
silhouette. Their alpha masks are laid into a common "stone space" (x, y in
stone heights, exactly the mapping the stone shader samples with), merged,
and turned into a height field: a distance transform from the outline gives
a crystal that is fullest at its core and thins to a clean edge.

Output assets/ruby/stone-depth.png — 8-bit grey, 0 = outside, 255 = thickest.
The engine (src/journey/StoneMesh.js) builds a front + back mesh from it.
Stone space covered: x ∈ [-XR, XR], y ∈ [-YR, YR] (stone heights).
"""
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "ruby")
FORMS = ["stone-corundum", "stone-bloom1", "stone-bloom2", "stone-rough"]
XR, YR = 0.30, 0.52          # must match StoneMesh.js
W, H = 192, 332              # map resolution

xs = (np.arange(W) + 0.5) / W * 2 * XR - XR
ys = YR - (np.arange(H) + 0.5) / H * 2 * YR
px, py = np.meshgrid(xs, ys)

union = np.zeros((H, W), np.float32)
for f in FORMS:
    im = Image.open(os.path.join(ROOT, f + ".webp")).convert("RGBA")
    a = np.asarray(im.getchannel("A"), np.float32) / 255
    asp = im.width / im.height
    # the shader's mapping: uv = (p.x / asp, p.y) * 0.97 + 0.5, image y down
    u = px / asp * 0.97 + 0.5
    v = 1 - (py * 0.97 + 0.5)
    ix = np.clip((u * im.width).astype(int), 0, im.width - 1)
    iy = np.clip((v * im.height).astype(int), 0, im.height - 1)
    inside = (u >= 0) & (u <= 1) & (v >= 0) & (v <= 1)
    union = np.maximum(union, np.where(inside, a[iy, ix], 0))

mask = union > 0.35

# two-pass chamfer distance (3-4) from the outline, in pixels
INF = 1e9
d = np.where(mask, INF, 0.0)
for y in range(H):
    for x in range(W):
        if d[y, x] == 0: continue
        best = d[y, x]
        if x > 0: best = min(best, d[y, x - 1] + 3)
        if y > 0:
            best = min(best, d[y - 1, x] + 3)
            if x > 0: best = min(best, d[y - 1, x - 1] + 4)
            if x < W - 1: best = min(best, d[y - 1, x + 1] + 4)
        d[y, x] = best
for y in range(H - 1, -1, -1):
    for x in range(W - 1, -1, -1):
        if d[y, x] == 0: continue
        best = d[y, x]
        if x < W - 1: best = min(best, d[y, x + 1] + 3)
        if y < H - 1:
            best = min(best, d[y + 1, x] + 3)
            if x < W - 1: best = min(best, d[y + 1, x + 1] + 4)
            if x > 0: best = min(best, d[y + 1, x - 1] + 4)
        d[y, x] = best
d = d / 3.0
d = d / max(1.0, d.max())

# a rounded crystal profile: steep at the rim, broad through the core
h = np.sqrt(np.clip(1 - (1 - d) ** 2, 0, 1)) * mask
img = Image.fromarray((h * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
h = np.asarray(img, np.float32) * mask          # keep the outline crisp
out = Image.fromarray(np.clip(h, 0, 255).astype(np.uint8))
out.save(os.path.join(ROOT, "stone-depth.png"))
print("stone-depth.png", out.size, "coverage", round(mask.mean(), 3))
