#!/usr/bin/env python3
"""Lighten a GLB's textures for the installation (a TV has little memory).

    python3 tools/optimize-glb.py assets/models/src/clear-corundum.glb assets/models/corundum.glb

Geometry is copied untouched. Textures are re-encoded as JPEG: base colour
and normal at up to 2048 px (q 90), metallic-roughness at 512 px; an
emissive texture that is entirely black (common in generated models) is
dropped. No dependencies beyond Pillow.
"""
import io, json, struct, sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
f = open(src, "rb").read()
jlen, _ = struct.unpack("<II", f[12:20]); j = json.loads(f[20:20 + jlen])
o = 20 + jlen; blen, _ = struct.unpack("<II", f[o:o + 8]); B = f[o + 8:o + 8 + blen]
views = j["bufferViews"]
data = lambda bv: B[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]

role = {}                                        # image index → how it is used
for m in j.get("materials", []):
    pbr = m.get("pbrMetallicRoughness", {})
    for key, r in [("baseColorTexture", "color"), ("metallicRoughnessTexture", "mr")]:
        if key in pbr: role[j["textures"][pbr[key]["index"]]["source"]] = r
    if "normalTexture" in m: role[j["textures"][m["normalTexture"]["index"]]["source"]] = "normal"
    if "emissiveTexture" in m:
        img = j["textures"][m["emissiveTexture"]["index"]]["source"]
        im = Image.open(io.BytesIO(data(views[j["images"][img]["bufferView"]]))).convert("RGB")
        if max(im.getextrema()[c][1] for c in range(3)) < 4:        # all black → drop it
            del m["emissiveTexture"]; m.pop("emissiveFactor", None)
            role[img] = "drop"

new_images = {}
for i, im in enumerate(j["images"]):
    r = role.get(i, "color")
    if r == "drop": continue
    I = Image.open(io.BytesIO(data(views[im["bufferView"]]))).convert("RGB")
    size = 512 if r == "mr" else 2048
    if max(I.size) > size: I = I.resize((size, size), Image.LANCZOS)
    buf = io.BytesIO(); I.save(buf, "JPEG", quality=90 if r != "mr" else 85, optimize=True)
    new_images[i] = buf.getvalue()

# rebuild the binary buffer: every non-image view as-is, images replaced
out, nviews, remap = bytearray(), [], {}
image_views = {im["bufferView"]: i for i, im in enumerate(j["images"])}
for vi, bv in enumerate(views):
    if vi in image_views and image_views[vi] not in new_images: continue      # dropped image
    payload = new_images[image_views[vi]] if vi in image_views else data(bv)
    while len(out) % 4: out.append(0)
    nb = {k: v for k, v in bv.items() if k not in ("byteOffset", "byteLength")}
    nb["byteOffset"] = len(out); nb["byteLength"] = len(payload)
    remap[vi] = len(nviews); nviews.append(nb); out += payload
j["bufferViews"] = nviews
for acc in j.get("accessors", []):
    if "bufferView" in acc: acc["bufferView"] = remap[acc["bufferView"]]

# drop removed images / textures and renumber
keep = [i for i in range(len(j["images"])) if i in new_images]
img_map = {old: new for new, old in enumerate(keep)}
j["images"] = [dict(j["images"][i], bufferView=remap[j["images"][i]["bufferView"]], mimeType="image/jpeg") for i in keep]
tex_keep = [t for t in j["textures"] if t["source"] in img_map]
tex_map = {j["textures"].index(t): n for n, t in enumerate(tex_keep)}
j["textures"] = [dict(t, source=img_map[t["source"]]) for t in tex_keep]
def fix(ref):
    if isinstance(ref, dict) and "index" in ref: ref["index"] = tex_map[ref["index"]]
for m in j.get("materials", []):
    pbr = m.get("pbrMetallicRoughness", {})
    for k in ("baseColorTexture", "metallicRoughnessTexture"): fix(pbr.get(k))
    for k in ("normalTexture", "occlusionTexture", "emissiveTexture"): fix(m.get(k))
while len(out) % 4: out.append(0)
j["buffers"] = [{"byteLength": len(out)}]

js = json.dumps(j, separators=(",", ":")).encode()
while len(js) % 4: js += b" "
glb = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(out))
glb += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(out), 0x004E4942) + bytes(out)
open(dst, "wb").write(glb)
print(f"{src}: {len(f)/1e6:.1f} MB → {dst}: {len(glb)/1e6:.1f} MB")
