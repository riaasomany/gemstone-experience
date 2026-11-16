// Minimal static server for the installation (no dependencies).
//   node tools/serve.js [port]
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..");
const port = +(process.argv[2] || process.env.PORT || 8765);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".glb": "model/gltf-binary", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".woff2": "font/woff2", ".otf": "font/otf", ".ttf": "font/ttf" };
const shotDir = process.env.SHOT_DIR || path.join(root, ".shots");
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  // debug telemetry: POST JSON to /__diag → .shots/diag.json
  if (req.method === "POST" && p === "/__diag") {
    let body = ""; req.on("data", (c) => (body += c));
    const tab = (new URL(req.url, "http://x").searchParams.get("tab") || "").replace(/[^a-z0-9_-]/gi, "_");
    req.on("end", () => { fs.mkdirSync(shotDir, { recursive: true }); fs.writeFileSync(path.join(shotDir, tab ? `diag-${tab}.json` : "diag.json"), body); res.writeHead(200); res.end("ok"); });
    return;
  }
  // rehearsal capture: POST a data URL to /__shot?name=x → .shots/x.jpg
  if (req.method === "POST" && p === "/__shot") {
    const name = (new URL(req.url, "http://x").searchParams.get("name") || "shot").replace(/[^a-z0-9_-]/gi, "_");
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", () => {
      fs.mkdirSync(shotDir, { recursive: true });
      const b64 = body.replace(/^data:image\/\w+;base64,/, "");
      fs.writeFileSync(path.join(shotDir, name + ".jpg"), Buffer.from(b64, "base64"));
      res.writeHead(200, { "Content-Type": "text/plain" }); res.end("ok");
    });
    return;
  }
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Content-Length": st.size, "Cache-Control": "no-cache", "Accept-Ranges": "bytes" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}).listen(port, () => console.log(`gemstone installation → http://localhost:${port}`));
