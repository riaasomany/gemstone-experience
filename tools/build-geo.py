#!/usr/bin/env python3
"""Build the geography for Origins V2 from Natural Earth.

    python3 tools/build-geo.py        → assets/geo/world.json

Source: tools/data/countries-50m.json — Natural Earth 1:50m Admin 0
countries (public domain, naturalearthdata.com), as TopoJSON from the
`world-atlas` package v2.0.2 (https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json).

Steps: decode the TopoJSON arcs → per-country polygons (lon/lat) → Equal Earth
projection (Šavrič, Patterson & Jenny 2018) → world units (map width 100,
y up) → Ramer–Douglas–Peucker simplification → drop specks. Antarctica is
left out (it would dominate the composition and holds no ruby origin).

Origin markers are COUNTRY-LEVEL, not mines: each is the pole of
inaccessibility (the interior point farthest from the border) of the
country's largest polygon, computed here. Exact mine locations (e.g. Montepuez,
Mogok, Luc Yen, Winza, Ilakaka) must come from QWEEN's approved gemstone
documentation — see ORIGINS in this file.
"""
import json, math, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "tools", "data", "countries-50m.json")
OUT = os.path.join(ROOT, "assets", "geo", "world.json")
ORIGINS = ["Mozambique", "Tanzania", "Madagascar", "Myanmar", "Vietnam"]
SKIP = {"Antarctica", "Fr. S. Antarctic Lands", "Heard I. and McDonald Is."}

topo = json.load(open(SRC))
sx, sy = topo["transform"]["scale"]; tx, ty = topo["transform"]["translate"]
arcs = []
for arc in topo["arcs"]:                                   # delta-decoded, de-quantised
    x = y = 0; pts = []
    for dx, dy in arc:
        x += dx; y += dy; pts.append((x * sx + tx, y * sy + ty))
    arcs.append(pts)

def ring(idx):
    pts = []
    for i in idx:
        a = arcs[i] if i >= 0 else arcs[~i][::-1]
        pts.extend(a if not pts else a[1:])
    # rings crossing the antimeridian (Russia's Chukotka, Fiji…): unwrap the
    # longitudes so the ring stays continuous (it then reaches a little past
    # ±180°) instead of drawing a stripe across the whole world
    out, off = [pts[0]], 0
    for (x0, _), (x1, y1) in zip(pts, pts[1:]):
        if x1 - x0 > 180: off -= 360
        elif x0 - x1 > 180: off += 360
        out.append((x1 + off, y1))
    if out and sum(p[0] for p in out) / len(out) > 180: out = [(x - 360, y) for x, y in out]
    if out and sum(p[0] for p in out) / len(out) < -180: out = [(x + 360, y) for x, y in out]
    return out

# ---- Equal Earth projection
A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796
M = math.sqrt(3) / 2
def ee(lon, lat):
    l, p = math.radians(lon), math.radians(lat)
    t = math.asin(M * math.sin(p)); t2 = t * t; t6 = t2 * t2 * t2
    x = l * math.cos(t) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)))
    y = t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))
    return x, y
XMAX = ee(180, 0)[0]
K = 50.0 / XMAX                                            # map width 100 units
proj = lambda lon, lat: tuple(v * K for v in ee(lon, lat))

def rdp(pts, eps):
    if len(pts) < 4: return pts
    stack, keep = [(0, len(pts) - 1)], {0, len(pts) - 1}
    while stack:
        a, b = stack.pop(); ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy) or 1e-9
        best, bi = 0, None
        for i in range(a + 1, b):
            d = abs(dx * (pts[i][1] - ay) - dy * (pts[i][0] - ax)) / L
            if d > best: best, bi = d, i
        if bi is not None and best > eps: keep.add(bi); stack += [(a, bi), (bi, b)]
    return [pts[i] for i in sorted(keep)]

def area(r):
    return 0.5 * sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1))

def polys_of(geom):
    if geom["type"] == "Polygon": return [[ring(r) for r in geom["arcs"]]]
    if geom["type"] == "MultiPolygon": return [[ring(r) for r in p] for p in geom["arcs"]]
    return []

# ---- pole of inaccessibility (grid search, refined) in lon/lat
def inside(pt, r):
    x, y = pt; c = False
    for i in range(len(r) - 1):
        (x1, y1), (x2, y2) = r[i], r[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c
def seg_d(p, a, b):
    (px, py), (ax, ay), (bx, by) = p, a, b; dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy or 1e-12)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)
def pole(r):
    xs = [p[0] for p in r]; ys = [p[1] for p in r]
    best = (None, -1); x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    for _ in range(4):
        n = 40
        for i in range(n + 1):
            for j in range(n + 1):
                p = (x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * j / n)
                if not inside(p, r): continue
                d = min(seg_d(p, r[k], r[k + 1]) for k in range(len(r) - 1))
                if d > best[1]: best = (p, d)
        cx, cy = best[0]; wx, wy = (x1 - x0) / 6, (y1 - y0) / 6
        x0, x1, y0, y1 = cx - wx, cx + wx, cy - wy, cy + wy
    return best[0]

countries, origins = [], []
for g in topo["objects"]["countries"]["geometries"]:
    name = g["properties"]["name"]
    if name in SKIP: continue
    polys = polys_of(g)
    if not polys: continue
    out = []
    for poly in polys:
        rings = []
        for k, r in enumerate(poly):
            q = [proj(*p) for p in r]; h = len(q) // 2                  # (a closed ring: simplify its two halves)
            pr = rdp(q[:h + 1], 0.035)[:-1] + rdp(q[h:], 0.035)
            if k == 0 and (len(pr) < 4 or abs(area(pr)) < 0.012): break   # a speck of an island: dropped
            if len(pr) >= 4: rings.append([round(v, 3) for p in pr for v in p])
        if rings: out.append(rings)
    if not out: continue
    countries.append({"name": name, "id": g.get("id"), "polys": out, "origin": name in ORIGINS})
    if name in ORIGINS:
        big = max(polys, key=lambda p: abs(area(p[0])))[0]
        lon, lat = pole(big)
        x, y = proj(lon, lat)
        origins.append({"name": name, "lon": round(lon, 3), "lat": round(lat, 3), "x": round(x, 3), "y": round(y, 3),
                        "method": "pole of inaccessibility of the country's largest polygon (Natural Earth 1:50m) — country-level, not a mine"})
xs = [v for c in countries for p in c["polys"] for v in p[0][0::2]]; ys = [v for c in countries for p in c["polys"] for v in p[0][1::2]]
json.dump({"source": "Natural Earth 1:50m Admin 0 countries (public domain) via world-atlas@2.0.2; Equal Earth projection; width 100 units",
           "bounds": [min(xs), min(ys), max(xs), max(ys)], "countries": countries, "origins": origins},
          open(OUT, "w"), separators=(",", ":"))
print(len(countries), "countries,", sum(len(r) // 2 for c in countries for p in c["polys"] for r in p), "points,",
      os.path.getsize(OUT) // 1024, "KB")
for o in origins: print(" ", o["name"], o["lat"], o["lon"], "→", o["x"], o["y"])
