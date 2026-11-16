#!/usr/bin/env python3
"""Grade the HD environment masters to the look of the Figma frames.

    python3 tools/grade-plates.py        (after prep-ruby-assets.py)

The masters (assets/ruby/environments, 5760 px) are the same scenes as the
images placed in the Figma storyboards (1672 px uploads), but rendered with a
red haze and lifted blacks, so on screen they read soft next to the file. Here
each master is tone-matched to its Figma counterpart — a luminance curve by
histogram matching plus a colour balance, measured on the part of the Figma image the 1440 frame shows — and
the curve is applied to the full-resolution master: the Figma look, at 5760 px.

Writes assets/ruby/env-{entry,origin,formation}.webp (3072) + -1920 variants.
"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "ruby")
P = lambda *a: os.path.join(ROOT, *a)

PAIRS = {   # plate: (master, the Figma image of that storyboard)
    "entry": ("ENV_02_TRANSITION_DARK.png", "cavern-ruby.png"),
    "origin": ("ENV_03_CORUNDUM_ORIGIN.png", "cavern-corundum.png"),
    "formation": ("ENV_04_CORRUNDUM_RUBYCOLOUR.png", "cavern-red.png"),
}

def frame_crop(im):
    """the part of a 1820 × 1024 cover-fitted Figma image a 1440 frame shows"""
    w = round(im.height * 1440 / 1024); x0 = (im.width - w) // 2
    return im.crop((x0, 0, x0 + w, im.height))

Y = np.array([0.2126, 0.7152, 0.0722])

def curve(src, ref):
    """a 256-entry curve taking src's distribution onto ref's (smooth, monotonic)"""
    hs = np.bincount(src.ravel(), minlength=256).astype(np.float64)
    hr = np.bincount(ref.ravel(), minlength=256).astype(np.float64)
    cs, cr = np.cumsum(hs) / hs.sum(), np.cumsum(hr) / hr.sum()
    lut = np.interp(cs, cr, np.arange(256))
    k = np.ones(9) / 9; lut = np.convolve(np.pad(lut, 4, mode="edge"), k, mode="valid")
    return np.clip(np.maximum.accumulate(lut), 0, 255)

BINS = 24

def grade(a, lut, gain):
    """tone by luminance (per-channel curves tint near-black), then colour by
    luminance: each tonal band takes the Figma image's hue for that band (the
    haze in the shadows, the warmth of the light beams)"""
    y = a @ Y
    ny = np.interp(y, np.arange(256), lut)
    t = np.clip(ny / 256 * BINS - 0.5, 0, BINS - 1)
    g = np.stack([np.interp(t, np.arange(BINS), gain[:, c]) for c in range(3)], -1)
    return a * (ny / np.maximum(y, 1e-3))[..., None] * g

def fit(probe, ref):
    p, r = probe.astype(np.float64).reshape(-1, 3), ref.astype(np.float64).reshape(-1, 3)
    lut = curve(np.clip(p @ Y + 0.5, 0, 255).astype(np.uint8), np.clip(r @ Y + 0.5, 0, 255).astype(np.uint8))
    toned = grade(p, lut, np.ones((BINS, 3)))
    # per tonal band: the mean colour (as a ratio to luminance) of ref vs ours
    gain = np.ones((BINS, 3))
    for i in range(BINS):
        lo, hi = i * 256 / BINS, (i + 1) * 256 / BINS
        m = ((toned @ Y) >= lo) & ((toned @ Y) < hi)
        mr = ((r @ Y) >= lo) & ((r @ Y) < hi)
        if m.sum() < 200 or mr.sum() < 200: gain[i] = np.nan; continue
        cr = r[mr].mean(0); cr /= max(cr @ Y, 1e-3)
        co = toned[m].mean(0); co /= max(co @ Y, 1e-3)
        gain[i] = cr / np.maximum(co, 1e-3)
    ok = ~np.isnan(gain[:, 0])
    for c in range(3): gain[:, c] = np.interp(np.arange(BINS), np.flatnonzero(ok), gain[ok, c])
    k = np.array([1, 2, 3, 2, 1]) / 9                       # smooth across bands
    gain = np.stack([np.convolve(np.pad(gain[:, c], 2, mode="edge"), k, mode="valid") for c in range(3)], -1)
    return lut, gain / (gain @ Y)[:, None]                  # hue only: luminance stays the curve's

for key, (m, f) in PAIRS.items():
    ref = np.asarray(frame_crop(Image.open(P("src", f)).convert("RGB")))
    master = Image.open(P("environments", m)).convert("RGB")
    probe = np.asarray(master.resize((ref.shape[1], ref.shape[0]), Image.LANCZOS))
    lut, gain = fit(probe, ref)
    out = master.resize((3072, 2185), Image.LANCZOS)
    g = grade(np.asarray(out).astype(np.float64), lut, gain)
    # re-quantise with a whisper of noise so the deepened shadows don't band
    g += np.random.default_rng(1).uniform(-0.5, 0.5, g.shape)
    im = Image.fromarray(np.clip(g + 0.5, 0, 255).astype(np.uint8))
    im.save(P(f"env-{key}.webp"), "WEBP", quality=93, method=6)
    im.resize((1920, round(2185 * 1920 / 3072)), Image.LANCZOS).save(P(f"env-{key}-1920.webp"), "WEBP", quality=92, method=6)
    d = np.abs(np.asarray(im.resize((ref.shape[1], ref.shape[0]))).astype(float) - ref).mean()
    print(f"env-{key}: graded to {f} (mean diff to Figma {d:.1f})")
