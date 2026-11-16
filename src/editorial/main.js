// =========================================================================
//  editorial/main.js — Ruby, as an editorial chaptered story (editorial.html).
//
//  Prologue → I Origin → II Birth → III Character → IV Origins →
//  V Transformation → VI Heritage. Each chapter is a tall section with a
//  sticky stage; one rAF loop (Lenis smooth scroll) turns the scroll into
//  each chapter's progress p (0 → 1) and writes CSS variables. The story's
//  beats are the Ruby journey's: the ruby falls into the earth and becomes
//  corundum; the crystal turns red evenly; its character; where it is found;
//  it breaks open into a polished ruby; the Qween Standard; the jewellery.
// =========================================================================

import Lenis from "lenis";
import { COPY, SHOP, shopImage } from "../journey/story.js";

const A = "assets/ruby/";
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (x, a, b) => clamp01((x - a) / (b - a));
const ease = (x) => 1 - Math.pow(1 - x, 3);
const easeIn = (x) => x * x * x;
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const bell = (x, a, b) => Math.sin(Math.PI * seg(x, a, b));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixHex = (a, b, k) => { const A1 = hex(a), B1 = hex(b); return `rgb(${A1.map((v, i) => Math.round(v + (B1[i] - v) * k)).join(",")})`; };

// write a CSS variable only when it changes (the loop runs every frame)
const memo = new WeakMap();
function v(el, name, value) {
  if (!el) return;
  let m = memo.get(el); if (!m) memo.set(el, (m = {}));
  const s = typeof value === "number" ? value.toFixed(4) : value;
  if (m[name] === s) return;
  m[name] = s; el.style.setProperty(name, s);
}
function tf(el, value) {
  if (!el) return;
  let m = memo.get(el); if (!m) memo.set(el, (m = {}));
  if (m.tf === value) return; m.tf = value; el.style.transform = value;
}
// rise in over [a, b] of p, out over [c, d]
const rise = (el, p, a, b, c = 2, d = 3) => { v(el, "--t", ease(seg(p, a, b))); v(el, "--o", easeIO(seg(p, c, d))); };

// ---------------------------------------------------------------- content
const sections = [...document.querySelectorAll(".ch")];
const $ = (ch, sel) => document.querySelector(`[data-ch="${ch}"] ${sel}`);
const $$ = (ch, sel) => [...document.querySelectorAll(`[data-ch="${ch}"] ${sel}`)];
for (const el of document.querySelectorAll(".kicker, .ruby-word, .sub-intro, .lead, .facts, .beat, .meter, .specimen, .callouts li, .word-behind, .end"))
  el.classList.add("rise");

// IV · origins: places and pins from the journey's copy (pins in the map's design frame)
const MAP = [93, 159, 1254, 706];
const pins = $("origins", ".pins"), placesEl = $("origins", ".places");
const places = COPY.origins.places.map((p) => {
  const pin = pins.appendChild(document.createElement("i"));
  pin.className = "pin";
  pin.style.left = ((p.pin[0] - MAP[0]) / MAP[2]) * 100 + "%";
  pin.style.top = ((p.pin[1] - MAP[1]) / MAP[3]) * 100 + "%";
  const li = placesEl.appendChild(document.createElement("li"));
  li.innerHTML = `<img src="${A}${p.img}" alt=""><b>${p.name}</b><span>${p.line.replace(/<br>/g, " ")}</span>`;
  return { pin, li };
});

// VI · heritage: the pieces, from the journey's shop list (images load near the end)
const cardsEl = $("heritage", ".cards");
const cards = SHOP.products.map((p) => {
  const a = cardsEl.appendChild(document.createElement("a"));
  a.className = "card"; a.href = p.url; a.target = "_blank"; a.rel = "noopener";
  a.innerHTML = `<div class="ph"><img alt="${p.name}" loading="lazy" data-src="${shopImage(p.image, 480, 600)}"></div><b>${p.name}</b><span>${p.price}</span>`;
  return a;
});
$("heritage", ".cta").href = SHOP.plpUrl;
let shopLoaded = false;

// ---------------------------------------------------------------- layout
let vh = innerHeight, tops = [], lens = [], docMax = 1;
function measure() {
  vh = innerHeight;
  tops = sections.map((s) => s.offsetTop);
  lens = sections.map((s) => Math.max(1, s.offsetHeight - vh));
  docMax = Math.max(1, document.documentElement.scrollHeight - vh);
}
addEventListener("resize", measure);
measure();

// ---------------------------------------------------------------- chapters
const root = document.documentElement;
const labelN = document.querySelector(".ed-chapter .n"), labelT = document.querySelector(".ed-chapter .t");
const t0 = performance.now();

const CH = {
  prologue(p) {
    const load = ease(clamp01((performance.now() - t0) / 1400));   // the opening fades in by itself
    for (const el of [$("prologue", ".kicker"), $("prologue", ".ruby-word"), $("prologue", ".sub-intro")]) { v(el, "--t", load); v(el, "--o", easeIO(seg(p, 0.42, 0.68))); }
    // the ruby drops from above, through the title, into the earth: gravity,
    // a slow turn, a slight stretch with its speed
    const g = $("prologue", ".fall-gem"), d = seg(p, 0.12, 0.92), y = -0.32 * vh + easeIn(d) * 1.5 * vh;
    const vel = 3 * d * d, stretch = 1 + Math.min(0.12, vel * 0.04);
    g.style.opacity = d > 0 && d < 1 ? "1" : "0";
    tf(g, `translate3d(0, ${y.toFixed(1)}px, 0) rotate(${(d * 24).toFixed(2)}deg) scale(${(1 / Math.sqrt(stretch)).toFixed(3)}, ${stretch.toFixed(3)})`);
  },
  origin(p) {
    // …it falls in from above, slows, and as it comes to rest it pales into
    // clear crystal: the ruby becomes the corundum it began as
    const r = $("origin", ".land-ruby"), c = $("origin", ".corundum");
    const rh = r.offsetHeight || 200, ch = c.offsetHeight || 300;
    const k = ease(seg(p, 0.02, 0.36));
    const yR = -rh - 40 + (vh * 0.52 - rh / 2 + rh + 40) * k;
    const m = seg(p, 0.3, 0.5);                                    // the change
    r.style.opacity = (1 - easeIO(m)).toFixed(3);
    r.style.filter = `blur(${(m * 6).toFixed(1)}px) brightness(${(1 + m * 0.8).toFixed(2)}) saturate(${(1 - m * 0.8).toFixed(2)})`;
    tf(r, `translate3d(0, ${yR.toFixed(1)}px, 0) scale(${(1 - 0.1 * m).toFixed(3)})`);
    const cm = easeIO(seg(p, 0.34, 0.52));
    c.style.opacity = cm.toFixed(3);
    tf(c, `translate3d(0, ${(vh * 0.52 - ch / 2 + (1 - cm) * 10).toFixed(1)}px, 0) scale(${(0.9 + 0.1 * cm).toFixed(3)})`);
    c.style.filter = `blur(${((1 - cm) * 5).toFixed(1)}px)`;
    rise($("origin", ".word-behind"), p, 0.46, 0.62, 0.9, 1);
    rise($("origin", ".lead-origin"), p, 0.52, 0.66, 0.9, 1);
    rise($("origin", ".facts"), p, 0.62, 0.76, 0.9, 1);
  },
  birth(p) {
    // the crystal turns red as one layer, evenly, faint → full
    const red = seg(p, 0.12, 0.78);
    const st = document.querySelector('[data-ch="birth"] .stage');
    v(st, "--red", red); v(st, "--heat", 0.35 * red + 0.4 * bell(p, 0.25, 0.7));
    rise($("birth", ".b1"), p, 0.04, 0.14, 0.32, 0.4);
    rise($("birth", ".b2"), p, 0.36, 0.46, 0.6, 0.68);
    rise($("birth", ".b3"), p, 0.68, 0.8, 2, 3);
    rise($("birth", ".meter"), p, 0.08, 0.18, 0.92, 1);
  },
  character(p) {
    rise($("character", ".lead-char"), p, 0.04, 0.18, 0.9, 1);
    rise($("character", ".specimen"), p, 0, 0.14, 2, 3);
    $$("character", ".callouts li").forEach((li, i) => rise(li, p, 0.2 + i * 0.14, 0.32 + i * 0.14, 0.9, 1));
  },
  origins(p) {
    rise($("origins", ".lead-map"), p, 0.04, 0.18, 0.92, 1);
    v($("origins", ".map-wrap"), "--map", easeIO(seg(p, 0.08, 0.3)));
    places.forEach(({ pin, li }, i) => {
      const t = ease(seg(p, 0.3 + i * 0.1, 0.38 + i * 0.1));
      v(pin, "--t", t); v(li, "--t", t);
      pin.classList.toggle("on", t > 0.99);
    });
  },
  transformation(p) {
    const st = document.querySelector('[data-ch="transformation"] .stage');
    // the rough ruby glows along its cleavage, breaks, its shards burst apart
    // and the polished ruby emerges from inside in a flash
    v(st, "--glow", bell(p, 0.12, 0.42));
    v(st, "--crack", easeIO(seg(p, 0.3, 0.42)));
    v(st, "--burst", ease(seg(p, 0.3, 0.5)));
    v(st, "--burst-out", seg(p, 0.44, 0.6));
    v(st, "--flash", bell(p, 0.34, 0.5));
    v(st, "--polish", ease(seg(p, 0.36, 0.52)));
    // the seal forms behind it with the Qween Standard, and keeps turning
    v(st, "--seal", ease(seg(p, 0.54, 0.68)) * (1 - seg(p, 0.9, 0.97)));
    v(st, "--spin", p * 140);
    rise($("transformation", ".t1"), p, 0.02, 0.12, 0.24, 0.3);
    rise($("transformation", ".t2"), p, 0.52, 0.6, 0.67, 0.72);
    rise($("transformation", ".t3"), p, 0.72, 0.78, 0.88, 0.92);
    rise($("transformation", ".t4"), p, 0.92, 0.98);
    const n = $("transformation", ".pct .n");
    const txt = String(Math.round(100 - 96 * ease(seg(p, 0.73, 0.87))));
    if (n.textContent !== txt) n.textContent = txt;
  },
  heritage(p) {
    rise($("heritage", ".lead-shop"), p, 0.04, 0.18);
    cards.forEach((c, i) => v(c, "--t", ease(seg(p, 0.14 + i * 0.06, 0.3 + i * 0.06))));
    rise($("heritage", ".end"), p, 0.38, 0.5);
  },
};

// ---------------------------------------------------------------- loop
const lenis = new Lenis({ lerp: 0.085, smoothWheel: true, wheelMultiplier: 0.9 });
let last = -1, lastT = 0;
function frame(time) {
  requestAnimationFrame(frame);
  lenis.raf(time);
  const y = lenis.scroll;
  // at rest nothing moves but the opening fade: skip the work
  if (Math.abs(y - last) < 0.05 && time - t0 > 1600 && time - lastT < 1000) return;
  last = y; lastT = time;

  // which chapter is on screen, and each chapter's progress
  let cur = 0;
  sections.forEach((s, i) => {
    const p = clamp01((y - tops[i]) / lens[i]);
    if (y + vh * 0.5 >= tops[i]) cur = i;
    if (y + vh >= tops[i] && y <= tops[i] + lens[i] + vh) CH[s.dataset.ch]?.(p);
  });

  // the page colour: each chapter's, blending into the next over its last stretch
  const s = sections[cur], nx = sections[cur + 1];
  const pc = clamp01((y - tops[cur]) / lens[cur]), k = nx ? easeIO(seg(pc, 0.86, 1)) : 0;
  const bg = nx ? mixHex(s.dataset.bg, nx.dataset.bg, k) : s.dataset.bg;
  const ink = nx ? mixHex(s.dataset.ink, nx.dataset.ink, k) : s.dataset.ink;
  root.style.setProperty("--bg", bg); root.style.setProperty("--ink", ink);
  if (labelN.textContent !== s.dataset.n) { labelN.textContent = s.dataset.n; labelT.textContent = s.dataset.t; }

  root.style.setProperty("--story", clamp01(y / docMax).toFixed(4));
  root.style.setProperty("--cue-off", y > 40 ? "1" : "0");

  if (!shopLoaded && cur >= sections.length - 2) {
    shopLoaded = true;
    for (const img of document.querySelectorAll(".card img")) img.src = img.dataset.src;
  }
}
requestAnimationFrame(frame);
addEventListener("load", measure);

// rehearsal / screenshots: ?ch=origin@0.5 opens there
const at = new URLSearchParams(location.search).get("ch");
if (at) {
  const [id, f] = at.split("@"); const i = sections.findIndex((s) => s.dataset.ch === id);
  if (i >= 0) addEventListener("load", () => { measure(); lenis.scrollTo(tops[i] + lens[i] * (+f || 0), { immediate: true, force: true }); });
}
