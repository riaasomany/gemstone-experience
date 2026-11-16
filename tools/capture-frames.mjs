// =========================================================================
//  capture-frames.mjs — screenshot the journey for review / ideation
//  (docs/ideation/frames). Needs the local server running (node tools/serve.js
//  8766) and Google Chrome installed; uses a throwaway headless profile.
//
//     node tools/capture-frames.mjs                 every shot in SHOTS
//     node tools/capture-frames.mjs stamped corundum@0.5
//
//  A shot is a frame id (resting on it) or id@fraction (part-way through the
//  move into it). Saved as docs/ideation/frames/NN-name.jpg, 1440 × 1024.
// =========================================================================
import { spawn } from "node:child_process";
import { writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(ROOT, "docs/ideation/frames");
const PORT = process.env.PORT || 8766;
export const SHOTS = [
  "hero", "descent@0.45", "descent@0.62", "descent", "rubyline",
  "corundum@0.25", "corundum@0.5", "corundum@0.66", "corundum@0.8", "corundum",
  "forged", "heat", "formed", "character", "origins", "routes", "retract",
  "shatter@0.75", "standard", "standard2", "stamped", "refined", "jewellery", "return@0.6",
];
const shots = process.argv.slice(2).length ? process.argv.slice(2) : SHOTS;

mkdirSync(OUT, { recursive: true });
const prof = join(tmpdir(), "qgems-capture-profile");
rmSync(prof, { recursive: true, force: true });
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  "--headless=new", `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--disable-sync",
  "--disable-background-networking", "--use-angle=metal", "--hide-scrollbars", "--mute-audio",
  "--remote-debugging-port=9339", "--window-size=1440,1024", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok0; for (let i = 0; i < 60 && !ok0; i++) { try { ok0 = await (await fetch("http://127.0.0.1:9339/json/version")).json(); } catch { await sleep(200); } }
const page = (await (await fetch("http://127.0.0.1:9339/json")).json()).find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.result?.value;
await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1024, deviceScaleFactor: 1, mobile: false });
for (const [n, shot] of shots.entries()) {
  await send("Page.navigate", { url: `http://localhost:${PORT}/?mute&at=${shot}` });
  let ok = false;
  for (let i = 0; i < 120 && !ok; i++) { await sleep(500); ok = await evaluate("!!(window.__gem && __gem.journey && __gem.journey.engine.ready && __gem.journey.engine.corundum)"); }
  await sleep(4500);                                    // settle: fades, one-shots
  const shotImg = await send("Page.captureScreenshot", { format: "jpeg", quality: 84 });
  const name = `${String(n + 1).padStart(2, "0")}-${shot.replace("@", "-at-")}.jpg`;
  writeFileSync(join(OUT, name), Buffer.from(shotImg.result.data, "base64"));
  console.log(name, ok ? "" : "(not fully loaded)");
}
ws.close(); chrome.kill("SIGKILL");
await sleep(800);
try { rmSync(prof, { recursive: true, force: true }); } catch (_) {}
process.exit(0);
