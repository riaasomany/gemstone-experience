#!/usr/bin/env python3
"""GLB → glTF JSON with the binary embedded (a data: URI), so hosts that don't
serve .glb (e.g. claude.ai artifacts) can still serve the model as .json.

    python3 tools/glb-to-gltf-json.py assets/models/corundum.glb assets/models/corundum.gltf.json
"""
import base64, json, struct, sys
src, dst = sys.argv[1], sys.argv[2]
f = open(src, "rb").read()
jl, _ = struct.unpack("<II", f[12:20]); j = json.loads(f[20:20 + jl])
o = 20 + jl; bl, _ = struct.unpack("<II", f[o:o + 8]); B = f[o + 8:o + 8 + bl]
j["buffers"] = [{"byteLength": len(B), "uri": "data:application/octet-stream;base64," + base64.b64encode(B).decode()}]
open(dst, "w").write(json.dumps(j, separators=(",", ":")))
print(src, "→", dst)
