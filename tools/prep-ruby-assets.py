#!/usr/bin/env python3
"""Prepare the Ruby journey assets.

    python3 tools/prep-ruby-assets.py

Inputs  assets/ruby/environments/*.png   5760x4096 environment masters
        assets/ruby/stones/*.png         stone masters
        assets/ruby/src/*.png            layers exported from the Figma file
Outputs assets/ruby/env-*.webp, stone-*.webp, gem-*.webp (web-sized)
        assets/ruby/manifest.json        stone slots measured from every Figma
                                         storyboard frame (centre + height in the
                                         1440x1024 design frame), so the engine
                                         places each stone exactly where the
                                         storyboard shows it.
"""
import json
import os

from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "ruby")
P = lambda *a: os.path.join(ROOT, *a)


def bbox(im, thresh=10):
    a = im.split()[-1].point(lambda v: 255 if v > thresh else 0)
    return a.getbbox()


def save_webp(im, name, q=86):
    im.save(P(name), "WEBP", quality=q, method=6)
    return os.path.getsize(P(name))


def crop_stone(src, name, max_h=1400):
    im = Image.open(src).convert("RGBA")
    b = bbox(im)
    pad = int(0.015 * max(b[2] - b[0], b[3] - b[1]))
    b = (max(0, b[0] - pad), max(0, b[1] - pad), min(im.width, b[2] + pad), min(im.height, b[3] + pad))
    c = im.crop(b)
    if c.height > max_h:
        c = c.resize((round(c.width * max_h / c.height), max_h), Image.LANCZOS)
    size = save_webp(c, name, 88)
    return {"file": name, "aspect": round(c.width / c.height, 4), "kb": size // 1024}


manifest = {"frame": [1440, 1024], "plates": {}, "stones": {}, "slots": {}}

# ---- environment plates (masters are exactly the 1440x1024 frame aspect)
plates = {
    "hero": "ENV_01_CRYSTAL_WORLD.webp.png",
    "entry": "ENV_02_TRANSITION_DARK.png",
    "origin": "ENV_03_CORUNDUM_ORIGIN.png",
    "formation": "ENV_04_CORRUNDUM_RUBYCOLOUR.png",
    "upper": "ENV_05_RUBY_REFINED_WORLD.png",
}
# 3072 wide = the native width of a 2× (Retina) laptop panel; the plate box
# spans the screen width, so this is ~1:1 on the display
for key, f in plates.items():
    im = Image.open(P("environments", f)).convert("RGB").resize((3072, 2185), Image.LANCZOS)
    size = save_webp(im, f"env-{key}.webp", 93)   # high: dark red gradients band and block at lower quality
    manifest["plates"][key] = {"file": f"env-{key}.webp", "aspect": round(3072 / 2185, 4), "kb": size // 1024}

# The red chamber, the refined stage and the map exist only as 1672 px Figma
# uploads (no larger original). Upscale them 2× here with Lanczos + a light
# unsharp mask — much cleaner than the GPU's bilinear magnification. Replace
# the sources with larger exports when they exist.
def upscale(src, name, mode="RGB", q=93):
    im = Image.open(P("src", src)).convert(mode)
    im = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
    if mode == "RGBA":
        rgb, a = im.convert("RGB"), im.getchannel("A")
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))
        im = Image.merge("RGBA", (*rgb.split(), a))
    else:
        im = im.filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))
    save_webp(im, name, q)
    return im
for key, src in {"chamber": "cavern-red-glow.png", "stage": "stage-refined.png"}.items():
    im = upscale(src, f"env-{key}.webp")
    manifest["plates"][key] = {"file": f"env-{key}.webp", "aspect": round(im.width / im.height, 4), "upscaled": True}
upscale("map.png", "map.webp", "RGBA", 90)

# The map's line work (coastlines + borders: cream strokes, lighter than the
# land) as its own layer, so the journey can draw the lines on and then fill
import numpy as _np
_m = Image.open(P("src", "map.png")).convert("RGBA")
_a = _np.asarray(_m, _np.float32) / 255
_lum = _a[..., :3] @ _np.array([0.299, 0.587, 0.114])
_line = _np.clip((_lum - 0.52) / 0.14, 0, 1) * _a[..., 3]
_out = _np.dstack([_a[..., :3], _line])
Image.fromarray((_out * 255).astype(_np.uint8)).save(P("src", "map-lines.png"))
upscale("map-lines.png", "map-lines.webp", "RGBA", 90)
manifest["map"] = {"file": "map.webp", "rect": [93, 159, 1254, 706]}

# ---- stones: masters for the journey, Figma cut-outs where no master exists
masters = {
    "corundum": "1.CORUNDUM_RAW.png",
    "bloom1": "2.RUBY_CORUNDUM.png",
    "bloom2": "3.RUBY_CORUNDUM 1.png",
    "rough": "4.RUBY_ROUGH.png",
    "polished": "0.RUBY_POLISHED.png",
}
for key, f in masters.items():
    manifest["stones"][key] = crop_stone(P("stones", f), f"stone-{key}.webp")
for key, f in {"shatter": "stone-shattering.png", "character": "stone-character.png", "gem-ruby": "gem-ruby.png", "gem-amethyst": "gem-amethyst.png",
               "gem-emerald": "gem-emerald.png", "gem-aquamarine": "gem-aquamarine.png", "gem-sapphire": "gem-sapphire.png"}.items():
    manifest["stones"][key] = crop_stone(P("src", f), f"{key if key.startswith('gem') else 'stone-' + key}.webp")

# ---- origin stones: cut each stone out of the Figma sprite sheet. The sheet
# carries baked labels (and pin / route art) under the stones: each column is
# cut at the first clear gap below its stone — a fixed cut sliced the stones'
# bases (and their glow) off
def cut_origin_stones():
    import numpy as _n
    sheet = Image.open(P("src", "origin-stones.png")).convert("RGBA")
    A = _n.asarray(sheet)[..., 3]
    band = A[: int(sheet.height * 0.6)]
    cols = (band > 40).any(0)
    runs, start = [], None
    for x, v in enumerate(list(cols) + [False]):
        if v and start is None: start = x
        elif not v and start is not None: runs.append((start, x)); start = None
    runs = [r for r in runs if r[1] - r[0] > 40][:5]
    for (x0, x1), n in zip(runs, ["mozambique", "tanzania", "madagascar", "myanmar", "pear"]):
        # (the stone and its glow are near-opaque; between it and its label the
        # sheet dips to a faint glow — cut at the first dip below the stone's middle)
        prof = A[:, x0:x1].max(1)
        top = int(_n.argmax(prof > 40))
        y, gap, bottom = top + 120, 0, None
        while y < sheet.height:
            gap = gap + 1 if prof[y] < 130 else 0
            if gap >= 3: bottom = y - gap + 1; break
            y += 1
        c = sheet.crop((x0, 0, x1, bottom or sheet.height))
        c = c.crop(c.split()[3].point(lambda v: 255 if v > 40 else 0).getbbox())
        save_webp(c, f"origin-{n}.webp", 88)
        print("origin", n, c.size)
cut_origin_stones()

# ---- slots: where the visible stone sits in each storyboard frame
def slot(src_png, rect, fit="cover", img_rect=None):
    """rect = the Figma layer box; img_rect overrides where the image is drawn
    (for layers whose image is cropped/offset inside the box)."""
    im = Image.open(P("src", src_png)).convert("RGBA")
    b = bbox(im)
    x, y, w, h = img_rect or rect
    if img_rect is None and fit == "contain":
        s = min(w / im.width, h / im.height)
        dw, dh = im.width * s, im.height * s
        x, y, w, h = x + (w - dw) / 2, y + (h - dh) / 2, dw, dh
    sx, sy = w / im.width, h / im.height
    x0, y0, x1, y1 = x + b[0] * sx, y + b[1] * sy, x + b[2] * sx, y + b[3] * sy
    return {"cx": round((x0 + x1) / 2, 1), "cy": round((y0 + y1) / 2, 1), "h": round(y1 - y0, 1)}

S = manifest["slots"]
S["hero.amethyst"] = slot("gem-amethyst.png", (127, 551, 142, 142))
S["hero.emerald"] = slot("gem-emerald.png", (327, 506, 226, 226))
S["hero.ruby"] = slot("gem-ruby.png", (591.84, 459.84, 247.78, 247.78))
S["hero.aquamarine"] = slot("gem-aquamarine.png", (874, 516, 185, 185))
S["hero.sapphire"] = slot("gem-sapphire.png", (1121, 534, 176, 176))
S["sel.ruby"] = slot("gem-ruby.png", (576.87, 385.19, 293.9, 293.9))
S["sel.aquamarine"] = slot("gem-aquamarine.png", (908, 584, 117, 117))
S["sel.emerald"] = slot("gem-emerald.png", None, img_rect=(363, 566, 155, 155))
S["sel.sapphire"] = slot("gem-sapphire.png", (1146, 584, 126, 126))
S["sel.amethyst"] = slot("gem-amethyst.png", (152, 601, 92, 92))
S["origin.corundum"] = slot("stone-corundum.png", (522, 309, 398, 596))
S["form.bloom1"] = slot("stone-forming-1.png", (420, 328, 579, 579))
S["form.bloom2"] = slot("stone-forming-2.png", (420, 328, 579, 579), "contain")
S["form.rough"] = slot("stone-raw.png", (420, 328, 579, 579), "contain")
S["character"] = slot("stone-character.png", None, img_rect=(423.5, 479.63, 433.8, 542.05))
S["origins.parked"] = slot("stone-raw.png", (596, 679, 228, 228), "contain")
S["standard"] = slot("stone-raw.png", (403, 293, 614, 614), "contain")
S["standard.pct"] = slot("stone-raw.png", (523, 210, 697, 697), "contain")
S["shatter"] = slot("stone-shattering.png", (372, 210, 697, 697), "contain")
S["shatter.cut"] = slot("stone-refined.png", (390, 246, 635, 635))
S["refined"] = slot("stone-refined.png", (645, 226, 635, 635))

# ---- 1920 px versions of the backgrounds for 1080p screens (TVs): the
# journey picks them when the screen can't show more
for f in [v["file"] for v in manifest["plates"].values()] + ["map.webp", "map-lines.webp"]:
    im = Image.open(P(f))
    if im.width <= 1920: continue
    small = im.resize((1920, round(im.height * 1920 / im.width)), Image.LANCZOS)
    save_webp(small, f.replace(".webp", "-1920.webp"), 92)

json.dump(manifest, open(P("manifest.json"), "w"), indent=1)
total = sum(os.path.getsize(P(f)) for f in os.listdir(ROOT) if f.endswith(".webp"))
print(json.dumps(S, indent=1))
print(f"web assets: {total / 1e6:.1f} MB")
