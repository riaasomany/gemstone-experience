#!/usr/bin/env python3
"""Vectorise the world map's line work so the journey can TRACE it on.

    python3 tools/trace-map.py

Input   assets/ruby/src/map-lines.png   (made by prep-ruby-assets.py: the map's
                                        coastlines + borders, cream strokes)
Output  assets/ruby/map-trace.json      { w, h, paths: [[x0,y0,x1,y1,…], …] }
                                        in the image's pixel space, ordered
                                        roughly west → east

Steps: threshold → Zhang-Suen thinning to 1 px → walk the skeleton into
chains (endpoint → junction, junction → junction, closed loops) →
Ramer-Douglas-Peucker simplification → drop specks. Needs only numpy + Pillow.
"""
import json, os
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "ruby")
im = Image.open(os.path.join(ROOT, "src", "map-lines.png")).convert("RGBA")
W, H = im.size
a = np.asarray(im, np.float32)[..., 3] / 255
# faint stretches of line matter (a threshold too high breaks coastlines into
# fragments): keep anything visible, then thicken slightly so broken bits join
from PIL import ImageFilter
mask = Image.fromarray(((a > 0.12) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))
img = (np.asarray(mask) > 127).astype(np.uint8)
img[0, :] = img[-1, :] = img[:, 0] = img[:, -1] = 0

# ---- Zhang-Suen thinning (vectorised)
def neighbours(b):
    p = np.pad(b, 1)
    return [p[:-2, 1:-1], p[:-2, 2:], p[1:-1, 2:], p[2:, 2:], p[2:, 1:-1], p[2:, :-2], p[1:-1, :-2], p[:-2, :-2]]  # P2..P9

changed = True
while changed:
    changed = False
    for step in (0, 1):
        n = neighbours(img)
        B = sum(n)
        A = sum(((n[i] == 0) & (n[(i + 1) % 8] == 1)) for i in range(8))
        P2, P3, P4, P5, P6, P7, P8, P9 = n
        if step == 0: c1, c2 = P2 * P4 * P6, P4 * P6 * P8
        else:         c1, c2 = P2 * P4 * P8, P2 * P6 * P8
        rm = (img == 1) & (B >= 2) & (B <= 6) & (A == 1) & (c1 == 0) & (c2 == 0)
        if rm.any():
            img[rm] = 0; changed = True
print("skeleton px", int(img.sum()))

# ---- walk the skeleton into chains
ys, xs = np.nonzero(img)
pix = set(zip(xs.tolist(), ys.tolist()))
OFF = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
nb = lambda p: [(p[0] + dx, p[1] + dy) for dx, dy in OFF if (p[0] + dx, p[1] + dy) in pix]
deg = {p: len(nb(p)) for p in pix}
nodes = {p for p, d in deg.items() if d != 2}
seen_edges = set()
chains = []

def edge(p, q): return (p, q) if p < q else (q, p)

def walk(start, nxt):
    chain = [start, nxt]; seen_edges.add(edge(start, nxt))
    prev, cur = start, nxt
    while cur not in nodes:
        step = [q for q in nb(cur) if q != prev and edge(cur, q) not in seen_edges]
        if not step: break
        prev, cur = cur, step[0]
        seen_edges.add(edge(prev, cur)); chain.append(cur)
    return chain

for p in nodes:
    for q in nb(p):
        if edge(p, q) not in seen_edges: chains.append(walk(p, q))
for p in pix:                                   # closed loops (islands, lakes) have no nodes
    for q in nb(p):
        if edge(p, q) not in seen_edges: chains.append(walk(p, q))

# ---- simplify
def rdp(pts, eps):
    if len(pts) < 3: return pts
    a, b = np.array(pts[0], float), np.array(pts[-1], float)
    ab = b - a; L = np.hypot(*ab)
    P = np.array(pts[1:-1], float)
    Q = P - a
    d = np.abs(ab[0] * Q[:, 1] - ab[1] * Q[:, 0]) / L if L > 1e-9 else np.hypot(Q[:, 0], Q[:, 1])
    i = int(np.argmax(d))
    if d[i] > eps: return rdp(pts[:i + 2], eps)[:-1] + rdp(pts[i + 1:], eps)
    return [pts[0], pts[-1]]

paths = []
for c in chains:
    if len(c) < 5: continue                        # specks
    s = rdp(c, 0.7)
    length = sum(np.hypot(s[i + 1][0] - s[i][0], s[i + 1][1] - s[i][1]) for i in range(len(s) - 1))
    if length < 5: continue
    paths.append((min(x for x, _ in s), [v for pt in s for v in pt]))
paths.sort(key=lambda t: t[0])                     # roughly west → east
out = {"w": W, "h": H, "paths": [p for _, p in paths]}
json.dump(out, open(os.path.join(ROOT, "map-trace.json"), "w"), separators=(",", ":"))
print("paths", len(paths), "points", sum(len(p) // 2 for _, p in paths),
      "size", os.path.getsize(os.path.join(ROOT, "map-trace.json")) // 1024, "KB")
