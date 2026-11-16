#!/usr/bin/env python3
"""Remove the pins baked into the Figma world map, so the journey draws its own.

    python3 tools/clean-map-pins.py      then  prep-ruby-assets.py · grade-plates.py · trace-map.py

The Figma map (assets/ruby/src/map.png) carries five ruby pins, each with a
leader line ending in a cream dot (Sri Lanka has two). The pins are found as
saturated red blobs; each is paired with its dot(s) below. Every pin (with its
red halo), leader line and dot is repaired from its surroundings: the hole is
grown inward ring by ring — land vs ocean by the share of land around it,
smoothed so a coast carries on as a clean curve; land colour from the land
around — and the coastline stroke is redrawn where the new land meets the sea.
The original is kept as src/raw/map-with-pins.png; the pins' centres are
printed in design px (the map sits at 93, 159, 1254 × 706 in the 1440 frame).
"""
import os, shutil
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "ruby", "src")
orig = os.path.join(ROOT, "raw", "map-with-pins.png")
if not os.path.exists(orig): shutil.copy(os.path.join(ROOT, "map.png"), orig)
a = np.asarray(Image.open(orig).convert("RGBA")).astype(np.float64)
H, W = a.shape[:2]
r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]

# leader-line dots (image px), measured on the Figma map, each with the pin
# its line comes from (image px, near the pin's centre)
DOTS = [((991.7, 584.6), (933.5, 598.0)), ((971.9, 653.9), (922.5, 669.0)), ((1031.4, 664.4), (983.5, 691.5)),
        ((1198.3, 516.0), (1150.5, 547.0)), ((1202.7, 529.3), (1150.5, 547.0)), ((1291.7, 439.0), (1234.0, 476.5))]

# ---- the pins: saturated red blobs
red = (r > 150) & (r - g > 60) & (r - b > 50) & (al > 60)
seen = np.zeros_like(red); pins = []
for y, x in zip(*np.nonzero(red)):
    if seen[y, x]: continue
    st, pts = [(y, x)], []; seen[y, x] = True
    while st:
        cy, cx = st.pop(); pts.append((cy, cx))
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < H and 0 <= nx < W and red[ny, nx] and not seen[ny, nx]: seen[ny, nx] = True; st.append((ny, nx))
    if len(pts) > 300:
        p = np.array(pts)
        pins.append(((p[:, 1].min() + p[:, 1].max()) / 2, (p[:, 0].min() + p[:, 0].max()) / 2,
                     max(p[:, 1].max() - p[:, 1].min(), p[:, 0].max() - p[:, 0].min()) / 2))

yy, xx = np.mgrid[0:H, 0:W]
out = a.copy()
line = np.median(a[(al > 200) & (a[..., :3].mean(-1) > 200)][:, :3], axis=0)     # the map's line colour
land_tint = np.median(a[(al > 240) & (np.abs(r - g - 27) < 12) & (a[..., :3].mean(-1) < 170)][:, :3], axis=0)

def seg_dist(x0, y0, x1, y1):
    vx, vy = x1 - x0, y1 - y0
    t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(xx - (x0 + t * vx), yy - (y0 + t * vy))

redness = np.clip(((r - g) - 45) / 50, 0, 1) * (al > 30)       # the pins' ruby red and glow (land runs r−g ≈ 27)

# every pixel a pin touches — its disc, its red glow, its leader line(s) with
# their soft glow, and the dots — is "bad"; everything else is reliable
bad = np.zeros((H, W), bool)
for cx, cy, rad in pins:
    d = np.hypot(xx - cx, yy - cy)
    bad |= d < rad + 1                                  # (our own pin covers exactly this disc)
lumA = a[..., :3] @ np.array([0.299, 0.587, 0.114])
land_lum = np.median(lumA[(al > 240)])
for (dx_, dy_), (px_, py_) in DOTS:
    cx, cy, rad = min(pins, key=lambda p: np.hypot(p[0] - px_, p[1] - py_))
    sd = seg_dist(cx, cy, dx_, dy_)
    bad |= sd < 3.6
    bad |= np.hypot(xx - dx_, yy - dy_) < 8
    # over land the line's soft glow brightens a wider band: take that too
    # (the drawn line can sit a few px off the centre-to-dot segment, and over
    # land its cream stroke and soft glow read brighter than the land)
    bad |= (sd < 9) & (al > 127) & (lumA > land_lum + 25)
    bad |= (np.hypot(xx - dx_, yy - dy_) < 13) & (al > 127) & (lumA > land_lum + 10)

# rebuild each bad pixel from the reliable ones: land or sea from the nearest
# (so a coast crosses as a straight chord), colour from the clean land around
by, bx = np.nonzero(bad)
ring = ~bad & (np.asarray(Image.fromarray((bad * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))) > 127)
ry, rx = np.nonzero(ring)
rl = a[ry, rx, 3] > 127
lab = np.zeros((H, W), np.int8)
isl = np.zeros(len(by), bool)
for i0 in range(0, len(by), 2000):               # in chunks (distance matrix)
    sy, sx = by[i0:i0 + 2000], bx[i0:i0 + 2000]
    d = (sy[:, None] - ry[None]) ** 2 + (sx[:, None] - rx[None]) ** 2
    isl[i0:i0 + 2000] = rl[np.argmin(d, 1)]
lab[by, bx] = np.where(isl, 1, -1)
out[by, bx, 3] = np.where(isl, 250, 0)
# land colour, worked on the pins' neighbourhood only
y0, y1, x0, x1 = by.min() - 12, by.max() + 13, bx.min() - 12, bx.max() + 13
B = bad[y0:y1, x0:x1]; L = (lab[y0:y1, x0:x1] == 1) | (~B & (a[y0:y1, x0:x1, 3] > 127))
fillm = B & L
# normalised convolution: the average of the clean land around (glow-lit and
# repaired pixels excluded), wide enough to match the land's tone…
clean = (L & ~B & (a[y0:y1, x0:x1, 3] > 150) & (lumA[y0:y1, x0:x1] < land_lum + 18)                # land, not its lines
         & (np.clip(((a[y0:y1, x0:x1, 0] - a[y0:y1, x0:x1, 1]) - 40) / 55, 0, 1) < 0.05)).astype(np.float64)   # …nor a pin's glow
def blur(m, sig):                                      # separable gaussian (float images)
    k = np.exp(-0.5 * (np.arange(-3 * sig, 3 * sig + 1) / sig) ** 2); k /= k.sum()
    m = np.apply_along_axis(lambda v: np.convolve(v, k, mode="same"), 0, m)
    return np.apply_along_axis(lambda v: np.convolve(v, k, mode="same"), 1, m)
den = blur(clean, 9)
C = np.dstack([blur(a[y0:y1, x0:x1, c] * clean, 9) for c in range(3)]) / np.maximum(den[..., None], 1e-4)
# …plus the land's own fine mottle, borrowed from clean land nearby
hf = a[y0:y1, x0:x1, :3] - np.dstack([blur(a[y0:y1, x0:x1, c], 3) for c in range(3)])
hf = np.clip(hf, -10, 10)                        # (the mottle only, never a line)
for sy_, sx_ in ((37, -29), (-31, 41)):
    hs = np.roll(np.roll(hf, sy_, 0), sx_, 1); cs_ = np.roll(np.roll(clean, sy_, 0), sx_, 1)
    ok = fillm & (cs_ > 0.5)
    C[ok] += hs[ok] * 0.6
out[y0:y1, x0:x1][fillm, :3] = C[fillm]
# the land is a little translucent in the Figma map (≈ 185–250): match it too
land_alpha = np.zeros((H, W)); land_alpha[y0:y1, x0:x1] = blur(a[y0:y1, x0:x1, 3] * clean, 9) / np.maximum(den, 1e-4)
cov = np.asarray(Image.fromarray(((lab == 1) | (~bad & (a[..., 3] > 127))).astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(1.0))) / 255.0
out[bad, 3] = np.clip((cov[bad] - 0.25) / 0.5, 0, 1) * np.where(land_alpha[bad] > 0, land_alpha[bad], 250)
# the coastline where the rebuilt land meets the sea
sea = (lab == -1) | (~bad & (a[..., 3] <= 127))
t = np.zeros_like(bad)
for dy in (-1, 0, 1):
    for dx in (-1, 0, 1): t |= np.roll(np.roll(sea, dy, 0), dx, 1)
cm = bad & (lab == 1) & t
out[cm, :3] = line; out[cm, 3] = 250

# the red glow around each pin: recoloured in place, not cut — back to the
# land's tint on land (its brightness kept), faded out over the sea
land_tint = np.median(a[(al > 240) & (np.abs(r - g - 27) < 12) & (a[..., :3].mean(-1) < 170)][:, :3], axis=0)
for cx, cy, rad in pins:
    d = np.hypot(xx - cx, yy - cy)
    ring = (d < rad + 60) & ~bad
    rd = np.clip(((out[..., 0] - out[..., 1]) - 40) / 55, 0, 1) * ring
    lum = out[..., :3] @ np.array([0.299, 0.587, 0.114]); tl = land_tint @ np.array([0.299, 0.587, 0.114])
    sea_ = ring & (out[..., 3] < 100) & (a[..., 3] < 150)            # glow over open sea (land here can be ~190)
    onl = ring & ~sea_
    tgt = land_tint[None, None] * (lum / tl)[..., None]
    out[onl, :3] = out[onl, :3] * (1 - rd[onl, None]) + tgt[onl] * rd[onl, None]
    out[sea_, 3] *= 1 - rd[sea_]
    out[sea_ & (rd > 0.02), 3] = 0

# ---- where a pin hid real geography, redraw it from coordinates in the map's
# own style: Sri Lanka sat entirely under its pin (with India's southern tip),
# and the Myanmar pin hid the Bay of Bengal's eastern shore. Local projection
# for this part of the map, fitted to landmarks on it (Kanyakumari, Hainan,
# Taiwan): ≈ 5.2 px per degree of longitude, 4.6 of latitude. The Figma pins'
# centres land on Sri Lanka's centre (7.87° N 80.77° E) and on Mogok
# (22.93° N 96.5° E) to a pixel or two.
proj = lambda lat, lon: (1134 + 5.2 * (lon - 77.55), 546 - 4.6 * (lat - 8.08))
SRI_LANKA = [(9.83, 80.23), (9.66, 80.02), (9.38, 80.25), (8.98, 79.90), (8.55, 79.88), (8.03, 79.83), (7.60, 79.80),
             (7.20, 79.84), (6.93, 79.85), (6.45, 79.98), (6.03, 80.22), (5.92, 80.59), (6.12, 81.12), (6.37, 81.52),
             (6.84, 81.83), (7.30, 81.86), (7.72, 81.70), (8.12, 81.45), (8.58, 81.23), (9.00, 80.95), (9.27, 80.82), (9.60, 80.55)]
INDIA_TIP = [(11.8, 75.3), (10.0, 76.25), (9.0, 76.55), (8.35, 77.15), (8.08, 77.55), (8.40, 78.05), (8.80, 78.15),
             (9.15, 78.55), (9.28, 79.10), (9.28, 79.30), (9.60, 78.95), (10.30, 79.30), (10.30, 79.85), (11.10, 79.85),
             (13.4, 80.3), (16.0, 81.5), (16.0, 73.5)]                      # (the top runs far outside the fix)
BENGAL_EAST = [(22.0, 86.0), (21.9, 89.8), (22.2, 90.6), (22.5, 91.3), (22.33, 91.82), (21.43, 92.0), (20.8, 92.3),
               (20.15, 92.9), (19.4, 93.55), (18.8, 93.9), (18.46, 94.35), (17.6, 94.58), (16.0, 94.2),
               (15.0, 110.0), (32.0, 110.0), (32.0, 86.0)]                  # land east / north of the shore
SS = 4
lsel = (a[..., 3] > 150) & (lumA < land_lum + 18)
def redraw(pin_xy, polys, to_px=None, pad=3):
    to_px = to_px or (lambda la, lo: proj(la, lo))
    cx, cy, rad = min(pins, key=lambda p: np.hypot(p[0] - pin_xy[0], p[1] - pin_xy[1]))
    x0, y0, x1, y1 = int(cx - rad - pad - 50), int(cy - rad - pad - 50), int(cx + rad + pad + 50), int(cy + rad + pad + 50)
    def poly_mask(width=0):
        m = Image.new("L", ((x1 - x0) * SS, (y1 - y0) * SS), 0); dr = ImageDraw.Draw(m)
        for pl in polys:
            pts = [((to_px(u, v)[0] - x0) * SS, (to_px(u, v)[1] - y0) * SS) for u, v in pl]
            if width: dr.line(pts + [pts[0]], fill=255, width=int(width * SS), joint="curve")
            else: dr.polygon(pts, fill=255)
        if not width: m = m.filter(ImageFilter.MaxFilter(2 * SS + 1))    # land runs on under its coast stroke (no gap)
        return np.asarray(m.resize((x1 - x0, y1 - y0), Image.LANCZOS)) / 255.0
    landm, coastm = poly_mask(), poly_mask(2.0)
    glowm = np.asarray(Image.fromarray((coastm * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.2))) / 255.0
    reg = out[y0:y1, x0:x1]
    dz = np.hypot(xx[y0:y1, x0:x1] - cx, yy[y0:y1, x0:x1] - cy)
    zone = dz < rad + pad                                # the old pin's disc: everything in it is redrawn
    # land colour + translucency blended in from the clean land around the disc
    # (normalised convolution), with the land's own fine mottle borrowed nearby
    cl = (lsel[y0:y1, x0:x1] & ~zone & (np.clip(((a[y0:y1, x0:x1, 0] - a[y0:y1, x0:x1, 1]) - 40) / 55, 0, 1) < 0.05)).astype(np.float64)
    dn = blur(cl, 16)                                    # (wide enough to reach a disc's centre)
    lcm = np.dstack([blur(a[y0:y1, x0:x1, c] * cl, 16) for c in range(4)]) / np.maximum(dn[..., None], 1e-6)
    far = dn < 0.02                                      # …and where even that is thin, the land's median
    lcm[far] = np.median(a[y0:y1, x0:x1][cl > 0.5], axis=0)
    hf_ = np.clip(a[y0:y1, x0:x1, :3] - np.dstack([blur(a[y0:y1, x0:x1, c], 3) for c in range(3)]), -6, 6)
    mott = np.roll(np.roll(hf_ * cl[..., None], 23, 0), -31, 1) * 0.4
    lc = lcm[..., :3] + mott; la_ = lcm[..., 3]
    feather = np.clip((rad + pad + 3 - dz) / 4, 0, 1)    # (the redrawn coast meets the map's own at the edge)
    A_ = np.where(zone, landm * la_, reg[..., 3])
    RGB = np.where(zone[..., None], lc, reg[..., :3])
    g = np.clip(glowm * 1.4, 0, 1) * feather             # the coastline: the map's cream stroke and its soft glow
    RGB = RGB * (1 - g[..., None] * 0.35) + line * g[..., None] * 0.35; A_ = np.maximum(A_, g * 120)
    cz = coastm * feather
    RGB = RGB * (1 - cz[..., None]) + line * cz[..., None]; A_ = np.maximum(A_, cz * 250)
    # feather the redrawn colour into what surrounds it (land on both sides only),
    # so the disc doesn't read as a patch
    both = (landm > 0.5) & (reg[..., 3] > 150)
    w = np.clip((rad + pad - dz) / 14, 0, 1)
    w = np.where(both, w, zone.astype(np.float64))
    RGB = reg[..., :3] * (1 - w[..., None]) + RGB * w[..., None]
    reg[..., :3] = RGB; reg[..., 3] = A_
redraw((1150.5, 547.0), [SRI_LANKA, INDIA_TIP])
redraw((1234.0, 476.5), [BENGAL_EAST])

# East Africa and Madagascar don't share that projection (the map is drawn,
# not projected, there): their coasts are traced in image px from the parts
# that show above and below each pin, joined as the real coastline runs
px = lambda x, y: (x, y)
EAST_AFRICA = [(1000, 540), (975, 572), (960.4, 586.8), (953.5, 594.5), (949.6, 602.4), (949.3, 620), (949.6, 636),
               (948.4, 645.6), (947.5, 657), (945.5, 668), (942, 677), (935.2, 684.5), (927, 692), (921.5, 700),
               (919.5, 712), (900, 760), (700, 760), (700, 540)]            # land west of the shore
MADAGASCAR = [(994, 649.2), (998.8, 653), (998.4, 661), (997.6, 669.6), (996.4, 677), (994.6, 685), (991.8, 694),
              (988.6, 701.5), (985.6, 708), (982.5, 715), (980.8, 722.4), (976, 729), (970, 733.4), (965.2, 729),
              (962.8, 722.4), (960.6, 715), (960.4, 708), (961.2, 700.5), (962.8, 693.6), (966, 688.2), (970.8, 684),
              (976, 679.5), (981.2, 673.6), (985.4, 667), (988.4, 660.5), (990.8, 655), (992.6, 651)]
redraw((933.5, 598.0), [EAST_AFRICA], px, pad=9)     # (the two discs overlap: one clean coast between them)
redraw((922.5, 669.0), [EAST_AFRICA], px, pad=9)
redraw((983.5, 691.5), [MADAGASCAR], px)

Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8)).save(os.path.join(ROOT, "map.png"))

k = 1254 / W
print("removed", len(pins), "pins,", len(DOTS), "leader lines")
for cx, cy, _ in sorted(pins):
    print(f"  pin at design ({93 + cx * k:.1f}, {159 + cy * k:.1f})")
