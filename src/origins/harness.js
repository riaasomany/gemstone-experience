// =========================================================================
//  harness.js — the separately testable Origins V2 page (origins-v2.html).
//
//  Uses the project's own scroll + playback stack, not a new one: Timeline
//  (keys → reversible channels) and JourneyInput (Lenis smooth scroll,
//  Automatic playback, ↑/↓ stepping, the hooks the gesture flow drives).
//  The seven beats are timeline keys over ONE channel, o2 (0 → 1), which is
//  OriginsV2's chapter progress. A debug scrubber can override it.
//
//  In the journey, the same keys replace origins / routes / retract and o2
//  is sampled from the main timeline (see docs/origins-v2.md).
// =========================================================================

import * as THREE from "three";
import { Timeline } from "../journey/Timeline.js";
import { JourneyInput } from "../journey/JourneyInput.js";
import { COPY } from "../journey/story.js";
import { OriginsV2, BEATS } from "./OriginsV2.js";

// one key per beat; o2 eases (sine) between them, rests on each
const KEYS = [
  { id: "b1", label: "Rough ruby, in the rock", hold: 0.8, v: { o2: 0 } },
  { id: "b2", label: "Veins become contours", dur: 2.2, hold: 0.3, v: { o2: 0.25 } },
  { id: "b3", label: "Continents rise", dur: 1.6, hold: 0.3, v: { o2: 0.38 } },
  { id: "b4", label: "The world, five origins", dur: 1.4, hold: 0.9, v: { o2: 0.48 } },
  { id: "b5a", label: "Africa", dur: 1.8, hold: 1.0, v: { o2: 0.64 } },
  { id: "b5b", label: "Asia", dur: 1.8, hold: 1.0, v: { o2: 0.79 } },
  { id: "b6", label: "Relief returns to contour", dur: 1.4, hold: 0.3, v: { o2: 0.9 } },
  { id: "b7", label: "Back to the rough ruby", dur: 1.8, hold: 1.2, v: { o2: 1 } },
];

const canvas = document.getElementById("o2-canvas");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;               // (as the journey: graphite stays graphite, the ground and sky match)
renderer.transmissionResolutionScale = 0.5;               // (the ruby's refraction pass: half resolution)
const DPR = () => Math.min(devicePixelRatio, 1.75);         // heat budget

const origins = await new OriginsV2(renderer).load();
function resize() {
  if (!innerWidth || !innerHeight) return;                  // (a hidden / collapsed window: wait for a real size)
  renderer.setPixelRatio(DPR()); renderer.setSize(innerWidth, innerHeight, false);
  origins.resize(innerWidth, innerHeight);
}
addEventListener("resize", resize); resize();

const timeline = new Timeline(KEYS);
const input = new JourneyInput(timeline, {});
input.mode = "manual";
input.enter(0);

// ---------------------------------------------------------------- editorial
const $ = (s) => document.querySelector(s);
const setT = (el, t) => { const s = t.toFixed(3); if (el._t !== s) { el._t = s; el.style.setProperty("--t", s); } };
const lines = Object.fromEntries(COPY.origins.places.map((p) => [p.name.toLowerCase(), p.line.replace(/<br>/g, " ")]));
const labelsEl = $(".o2-labels");
const labelEls = {};
for (const o of origins.origins) {
  const el = labelsEl.appendChild(document.createElement("div"));
  el.className = "o2-label";
  el.innerHTML = `<b>${o.name}</b><span>${lines[o.name.toLowerCase()] || ""}</span><small>Country-level marker</small>`;
  labelEls[o.name] = el;
}
const ease = (x) => 1 - Math.pow(1 - x, 3);
const seg = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
function editorial(p) {
  setT($(".o2-intro"), ease(seg(p, 0.0, 0.03)) * (1 - seg(p, 0.08, 0.16)) + ease(seg(p, 0.96, 1)) * 0);
  setT($(".o2-world"), ease(seg(p, 0.42, 0.47)) * (1 - seg(p, 0.5, 0.54)));
  setT($(".o2-africa"), ease(seg(p, 0.53, 0.58)) * (1 - seg(p, 0.65, 0.68)));
  setT($(".o2-asia"), ease(seg(p, 0.69, 0.74)) * (1 - seg(p, 0.8, 0.83)));
  const w = innerWidth, h = innerHeight;
  for (const l of origins.project(w, h)) {
    const el = labelEls[l.name], a = l.label * l.shown;
    const s = a.toFixed(3); if (el._a !== s) { el._a = s; el.style.setProperty("--a", s); }
    if (a > 0.001) el.style.transform = `translate3d(${(l.x + 44).toFixed(1)}px, ${(l.y - 14).toFixed(1)}px, 0)`;
  }
}

// ---------------------------------------------------------------- debug
const dbg = $(".o2-debug"), scrub = $(".scrub"), readout = $(".readout");
if (new URLSearchParams(location.search).has("clean")) dbg.classList.add("hidden");
let scrubP = null;
scrub.addEventListener("input", () => { scrubP = scrub.value / 1000; input.touch(); });
$(".release").addEventListener("click", () => { scrubP = null; });
const beatsEl = $(".beats");
BEATS.forEach((b, i) => {
  const btn = beatsEl.appendChild(document.createElement("button"));
  btn.type = "button"; btn.textContent = b.n; btn.title = b.name;
  btn.addEventListener("click", () => {
    scrubP = null;
    const k = timeline.keys[Math.min(KEYS.length - 1, i === 4 ? 4 : i < 4 ? i : i + 1)];
    input.goTo(k.index, { duration: 1.6 });
  });
});
for (const b of document.querySelectorAll("[data-mode]")) b.addEventListener("click", () => {
  input.mode = b.dataset.mode; input.touch();
  for (const x of document.querySelectorAll("[data-mode]")) x.classList.toggle("on", x === b);
});
document.querySelector('[data-mode="manual"]').classList.add("on");
addEventListener("pointermove", (e) => origins.setPointer(e.clientX / innerWidth, e.clientY / innerHeight));
// rehearsal / screenshots: ?p=0.5 holds the chapter at that progress
const qp = new URLSearchParams(location.search).get("p");
if (qp != null) scrubP = +qp;

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let lastP = -1, lastRender = 0;
function frame(time) {
  requestAnimationFrame(frame);
  input.raf(time); input.update();
  const dt = Math.min(0.05, clock.getDelta());
  const p = scrubP ?? timeline.sample(input.u).state.o2;
  // at rest, 30 fps is plenty (the ruby turns, the inlays breathe)
  if (Math.abs(p - lastP) < 1e-5 && time - lastRender < 32) return;
  if (!innerWidth || !innerHeight) return;                   // never draw into an empty canvas
  if (renderer.domElement.width < 2) resize();
  lastP = p; lastRender = time;
  origins.update(p, dt);
  renderer.render(origins.scene, origins.camera);
  editorial(p);
  if (scrubP == null) scrub.value = Math.round(p * 1000);
  const beat = [...BEATS].reverse().find((b) => p >= b.at - 0.02) || BEATS[0];
  readout.textContent = `p ${p.toFixed(3)} · beat ${beat.n} · ${beat.name}`;
}
requestAnimationFrame(frame);
window.__o2 = { origins, input, timeline, set: (p) => (scrubP = p) };
