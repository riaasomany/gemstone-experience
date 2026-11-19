// =========================================================================
//  JourneyText.js — the editorial typography, as DOM laid out in Figma
//  design px (a 1440 × 1024 frame scaled to fit the screen).
//
//  Every block is driven by a timeline channel: 0 → 1 enters, 1 → 2 leaves.
//  Blocks enter from the direction the camera is travelling from and leave
//  the way the world leaves, so the words feel like part of the move. All
//  of it is a pure function of scroll (no CSS transitions), except the two
//  footer, which also eases in time so the loop back to the start is soft.
// =========================================================================

import { COPY, SHOP, shopImage } from "./story.js";

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeIO = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const seg = (x, a, b) => clamp01((x - a) / (b - a));
const A = "assets/ruby/";

const el = (tag, cls, html = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const chars = (text) => [...text].map((c) => `<span class="ch">${c === " " ? "&nbsp;" : c}</span>`).join("");

// write a style only when it changes (the layer updates every frame)
function set(e, prop, value) {
  const c = e._s || (e._s = {});
  if (c[prop] === value) return;
  c[prop] = value;
  if (prop.startsWith("--")) e.style.setProperty(prop, value); else e.style[prop] = value;
}

export class JourneyText {
  constructor(root) {
    this.root = root;
    root.innerHTML = "";
    this.floor = root.appendChild(el("div", "jr-floor"));
    this.frame = root.appendChild(el("div", "jr-frame"));
    this.note = root.appendChild(el("div", "jr-note", COPY.soon));
    this._foot = 1;
    this._build();
  }

  _build() {
    const F = this.frame, C = COPY;

    // hero title (Figma "Hero"): THE WORLD OF / GEMSTONES / DISCOVER WHAT LIES WITHIN
    this.hero = F.appendChild(el("div", "jr-hero",
      `<div class="jr-hero-lead">${C.heroLead}</div><div class="jr-hero-word">${C.heroWord}</div><div class="jr-sub">${C.heroSub}</div>`));

    // RUBY (Figma "Ruby selected"): the header rises in with the new world,
    // its line is typed out once we are underground
    this.ruby = F.appendChild(el("div", "jr-ruby", `<div class="jr-ruby-word">${chars(C.ruby)}</div>`));
    this.rubyWordChars = [...this.ruby.querySelectorAll(".jr-ruby-word .ch")];
    const line = this.ruby.appendChild(el("div", "jr-ruby-sub"));
    line.innerHTML = `<i>${chars(C.rubySub[0])}</i>${chars(C.rubySub[1])}<span class="jr-caret"></span>`;
    this.rubyChars = [...line.querySelectorAll(".ch")];
    this.rubySub = line; this.caret = line.querySelector(".jr-caret");

    this.foot = F.appendChild(el("div", "jr-foot", C.foot));

    // corundum: "Before there is Red, RUBY begins in" / CORUNDUM
    this.cor = F.appendChild(el("div", "jr-cor"));
    this.corBefore = this.cor.appendChild(el("span", "jr-it24", C.corundum.before));
    this.corRed = this.cor.appendChild(el("span", "jr-script jr-red", C.corundum.red));
    this.corBegins = this.cor.appendChild(el("span", "jr-it24", C.corundum.begins));
    // (the word CORUNDUM itself is drawn in the 3D scene — see SceneTitle.js)

    this.forged = F.appendChild(el("div", "jr-caption", chars(C.forged)));
    this.heat = F.appendChild(el("div", "jr-caption", chars(C.heat)));

    this.formed = F.appendChild(el("div", "jr-formed"));
    this.formedScript = this.formed.appendChild(el("span", "jr-script jr-white", C.formed.script));
    this.formedRest = this.formed.appendChild(el("span", "jr-display40", C.formed.rest));
    this.formedLine = F.appendChild(el("div", "jr-caption jr-line251", chars(C.formed.line)));

    // character of ruby
    this.char = F.appendChild(el("div", "jr-char"));
    this.charLead = this.char.appendChild(el("div", "jr-char-lead", C.character.lead));
    this.charWord = this.char.appendChild(el("div", "jr-char-word", C.character.word));
    this.callouts = C.character.callouts.map((c) => {
      const [x, y, s] = c.box;
      const box = F.appendChild(el("div", "jr-box"));
      Object.assign(box.style, { left: x + "px", top: y + "px", width: s + "px", height: s + "px" });
      box.innerHTML = `<svg viewBox="0 0 ${s} ${s}"><rect x="1" y="1" width="${s - 2}" height="${s - 2}" pathLength="100"/></svg>`;
      const lab = F.appendChild(el("div", "jr-callout jr-" + c.align, `<div class="h">${c.head}</div><div class="l">${c.line}</div>`));
      Object.assign(lab.style, { left: c.at[0] + "px", top: c.at[1] + "px" });
      return { box, rect: box.querySelector("rect"), lab };
    });

    // origins
    this.orTitle = F.appendChild(el("div", "jr-or-title", `<div class="t">${C.origins.title}</div><div class="l">${C.origins.line}</div>`));
    this.places = F.appendChild(el("div", "jr-places"));
    const dirs = { right: "to left", left: "to right", top: "to bottom", "bottom-right": "to top left" };
    // the map's line work, TRACED on like the routes: every coastline and
    // border is a vector path (tools/trace-map.py) drawn along its length,
    // roughly west → east, longer coasts taking longer
    this.trace = this.places.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg"));
    this.trace.setAttribute("class", "jr-map-trace");
    fetch(A + "map-trace.json").then((r) => r.json()).then((d) => {
      this.trace.setAttribute("viewBox", `0 0 ${d.w} ${d.h}`);
      this.trace.setAttribute("preserveAspectRatio", "none");
      let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const html = d.paths.map((p) => {
        let len = 0, dpath = `M${p[0]} ${p[1]}`;
        for (let i = 2; i < p.length; i += 2) { len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); dpath += `L${p[i]} ${p[i + 1]}`; }
        const x0 = Math.min(...p.filter((_, i) => i % 2 === 0)) / d.w;
        const start = x0 * 0.72 + rnd() * 0.1;                        // when this stroke starts (0..~0.82)
        const dur = Math.min(0.22, Math.max(0.035, len / (d.w * 0.35))); // how long it takes to draw
        return `<path d="${dpath}" pathLength="1" style="--d:${start.toFixed(3)};--s:${(1 / dur).toFixed(2)}"/>`;
      }).join("");
      this.trace.innerHTML = html;
    }).catch(() => {});
    this.placeEls = C.origins.places.map((p, i) => {
      const [rx, ry, rw, rh] = p.route, [sx, sy, sw, sh] = p.stone, [lx, ly, lw, la] = p.label;
      const glow = this.places.appendChild(el("img", "jr-route-glow"));
      glow.src = `${A}route-${p.key}-glow.svg`;
      Object.assign(glow.style, { left: rx - 6 + "px", top: ry - 6 + "px", width: rw + 12 + "px", height: rh + 12 + "px" });
      const route = this.places.appendChild(el("img", "jr-route"));
      route.src = `${A}route-${p.key}.svg`;
      Object.assign(route.style, { left: rx + "px", top: ry + "px", width: rw + "px", height: rh + "px" });
      for (const r of [route, glow]) set(r, "--dir", dirs[p.from]);
      const stone = this.places.appendChild(el("img", "jr-or-stone" + (p.screen ? " is-screen" : "")));
      stone.src = A + p.img;
      Object.assign(stone.style, { left: sx + "px", top: sy + "px", width: sw + "px", height: sh + "px" });
      const lab = this.places.appendChild(el("div", "jr-place jr-" + la, `<div class="n">${p.name}</div><div class="l">${p.line}</div>`));
      Object.assign(lab.style, { left: lx + "px", top: ly + "px" }); if (lw) lab.style.width = lw + "px";
      // our own pin, where the route starts: it drops in as the land fills in under it
      const pin = this.places.appendChild(el("div", "jr-pin", `<i class="halo"></i><i class="pulse"></i><i class="core"></i>`));
      Object.assign(pin.style, { left: p.pin[0] + "px", top: p.pin[1] + "px" });
      pin.style.setProperty("--delay", (-(i * 0.7)).toFixed(1) + "s");             // pulses out of step
      // when the map's fill (shaders.js mapShader: order ≈ 0.72·u + 0.06) reaches it
      const u = (p.pin[0] - 93) / 1254;
      return { route, glow, stone, lab, pin, pinAt: (u * 0.72 + 0.12) / 1.12 };
    });

    // the Qween standard
    this.std = F.appendChild(el("div", "jr-std", `<div class="row"><span>${C.standard.the}</span><img src="${A}qween-logo.svg" alt="QWEEN"><span>${C.standard.word}</span></div><div class="l">${C.standard.line}</div>`));
    this.stdRow = this.std.querySelector(".row"); this.stdLine = this.std.querySelector(".l");

    // 4 %
    this.pct = F.appendChild(el("div", "jr-pct", `<div class="num"><span class="n">4</span><span class="p">%</span></div><div class="l">${COPY.pct.lines[0]}</div><div class="l">${COPY.pct.lines[1]}</div>`));
    this.pctNum = this.pct.querySelector(".n");
    // (the seal is drawn in the 3D scene, behind the ruby: SealPlane.js)

    // refined
    this.refined = F.appendChild(el("div", "jr-refined", `<div class="t">${COPY.refined.title}</div><div class="l">${COPY.refined.line}</div>`));

    // ruby in jewellery: real pieces on qween.com (each opens its page in a
    // new tab) and the ruby listing. Images load only when the frame is near.
    const J = COPY.jewellery, esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    this.shop = F.appendChild(el("div", "jr-shop", `
      <div class="t">${J.title}</div><div class="l">${J.line}</div>
      <div class="cards">${SHOP.products.map((p) => `
        <a class="card" href="${esc(p.url)}" target="_blank" rel="noopener" data-src="${esc(shopImage(p.image))}">
          <span class="ph"><img alt="${esc(p.name)}" decoding="async"></span>
          <span class="n">${esc(p.name)}</span><span class="p">${esc(p.price)}</span>
        </a>`).join("")}
      </div>
      <a class="cta" href="${esc(SHOP.plpUrl)}" target="_blank" rel="noopener">${J.cta}<span class="arr">↗</span></a>`));
    this.shopCards = [...this.shop.querySelectorAll(".card")];
  }

  layout(L) {
    const x = (L.vw - 1440 * L.fs) / 2, y = (L.vh - 1024 * L.fs) / 2;
    // CSS zoom (not a transform scale): the browser lays out and rasterises
    // the type at its real on-screen size, so it stays crisp at any scale.
    // Offsets inside a zoomed element are in its own (design px) space.
    Object.assign(this.frame.style, { zoom: L.fs, left: x / L.fs + "px", top: y / L.fs + "px", transform: "none" });
    this._ends = null;   // the caret re-measures after a relayout
    this.floor.style.height = 246 * L.fs + "px";
    this.fs = L.fs;
  }

  // enter/leave: v 0 → 1 → 2, dir +1 = the world is moving up past us
  vis(e, v, dir, { dist = 26, blur = 6, keepX = "" } = {}) {
    let o, y, b;
    if (v <= 1) { const k = ease(v); o = k; y = dir * (1 - k) * dist; b = (1 - k) * blur; }
    else { const k = easeIO(v - 1); o = 1 - k; y = -dir * k * dist; b = k * blur; }
    set(e, "opacity", o.toFixed(3));
    set(e, "visibility", o < 0.002 ? "hidden" : "visible");
    set(e, "transform", `${keepX} translateY(${y.toFixed(1)}px)`);
    set(e, "filter", b > 0.05 ? `blur(${b.toFixed(1)}px)` : "none");
    return o;
  }
  // letters arrive one after another (entry only); leaving is one breath
  stagger(e, v, dir, keepX) {
    const o = this.vis(e, v <= 1 ? 1 : v, dir, { keepX, blur: v <= 1 ? 0 : 6 });
    const cs = e._chars || (e._chars = [...e.querySelectorAll(".ch")]);
    const n = cs.length, p = v <= 1 ? v : 1;
    cs.forEach((c, i) => {
      const k = ease(seg(p * 1.35 - (i / n) * 0.35, 0, 1));
      set(c, "opacity", k.toFixed(3));
      set(c, "transform", `translateY(${((1 - k) * 8 * dir).toFixed(1)}px)`);
    });
    if (v <= 0) set(e, "visibility", "hidden");
    return o;
  }

  // letters out of blur, each at its own moment (a fixed shuffle): p 0 → 1.
  // size: how far a letter grows / blurs from (in em-ish px at the frame's scale)
  scatter(cs, p, size, seed) {
    const n = cs.length;
    const order = cs._order || (cs._order = (() => {
      let s = seed * 9301 + 49297; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      return cs.map(() => r());
    })());
    cs.forEach((c, i) => {
      const k = ease(seg(p * 1.7 - order[i] * 0.7, 0, 1));
      set(c, "opacity", k.toFixed(3));
      const b = (1 - k) * 9 * size;
      set(c, "filter", b > 0.15 ? `blur(${b.toFixed(1)}px)` : "none");
      set(c, "transform", k >= 0.999 ? "none" : `scale(${(1 + (1 - k) * 0.35).toFixed(3)})`);
    });
  }

  update(S, smp, dt, api) {
    const dir = smp.move === "up" ? -1 : 1;     // camera rising → words arrive from above
    const X = "translateX(-50%)";

    // ---- hero
    this.vis(this.hero, S["t.hero"], dir, { keepX: X, dist: 40 });

    // RUBY, then its line: each letter arrives on its own, in a scattered
    // order, out of a soft blur (scroll-led, so scrolling back un-writes it);
    // leaving is one breath for the whole block
    const tr = S["t.ruby"], tv = S["t.rubySub"];
    this.vis(this.ruby, tr <= 1 ? (tr > 0 ? 1 : 0) : tr, dir, { keepX: X, dist: 0, blur: 8 });
    this.scatter(this.rubyWordChars, tr <= 1 ? tr : 1, 2.2, 1);
    this.scatter(this.rubyChars, tv <= 1 ? tv : 1, 1.0, 7);
    set(this.rubySub, "opacity", (tv <= 1 ? 1 : 1 - easeIO(tv - 1)).toFixed(3));
    set(this.caret, "opacity", "0");

    // the footer also eases in time, so the loop back to the start never snaps
    const k = 1 - Math.exp(-dt * 5);
    this._foot += (S["t.foot"] * (this.footHold ? 0 : 1) - this._foot) * k;   // (steps aside for the birthstone months)
    this.vis(this.foot, this._foot, 1, { keepX: X, dist: 12 });

    // ---- corundum
    const cv = S["t.corundum"];
    this.vis(this.cor, cv <= 1 ? Math.min(1, cv * 3) : cv, dir, { keepX: X });
    if (cv <= 1) {
      set(this.corBefore, "opacity", ease(seg(cv, 0, 0.4)).toFixed(3));
      set(this.corRed, "clipPath", `inset(-20% ${(100 - 100 * easeIO(seg(cv, 0.25, 0.7))).toFixed(1)}% -20% 0)`);   // written on, left to right
      set(this.corBegins, "opacity", ease(seg(cv, 0.55, 0.9)).toFixed(3));
    }
    // CORUNDUM is drawn in the 3D scene (SceneTitle) so the stone stands in
    // front of it; here we only work out its entrance / exit
    const wv = cv <= 1 ? seg(cv, 0.35, 1) : cv;
    {
      let o, dy;
      if (wv <= 1) { const k2 = ease(wv); o = k2; dy = dir * (1 - k2) * 26; }
      else { const k2 = easeIO(wv - 1); o = 1 - k2; dy = -dir * k2 * 26; }
      const kk = cv <= 1 ? easeIO(wv) : 1;
      this.corWordState = { opacity: o, dy, ls: 6 + 34 * (1 - kk), wipe: kk * 1.3 - 0.15 };   // (−0.15 → 1.15: fully written once kk ≈ 1)
    }

    // ---- formation captions
    this.stagger(this.forged, S["t.forged"], dir, X);
    this.stagger(this.heat, S["t.heat"], dir, X);
    const fv = S["t.formed"];
    this.vis(this.formed, fv <= 1 ? Math.min(1, fv * 4) : fv, dir, { keepX: X });
    if (fv <= 1) {
      set(this.formedScript, "clipPath", `inset(-20% ${(100 - 100 * easeIO(seg(fv, 0.05, 0.6))).toFixed(1)}% -20% 0)`);
      set(this.formedRest, "opacity", ease(seg(fv, 0.45, 0.85)).toFixed(3));
    }
    this.stagger(this.formedLine, fv <= 1 ? seg(fv, 0.4, 1) : fv, dir, X);

    // ---- character
    const chv = S["t.character"];
    this.vis(this.char, chv, dir, { keepX: X, dist: 40 });
    set(this.charWord, "letterSpacing", (4.32 + (chv < 1 ? (1 - ease(chv)) * 24 : 0)).toFixed(2) + "px");
    const cl = S.callouts;
    this.callouts.forEach((c, i) => {
      const draw = cl <= 1 ? seg(cl * 1.5 - i * 0.25, 0, 0.7) : 1;
      const lab = cl <= 1 ? seg(cl * 1.5 - i * 0.25, 0.45, 1) : 1;
      const out = cl > 1 ? 1 - easeIO(cl - 1) : 1;
      set(c.rect, "strokeDashoffset", (100 - 100 * easeIO(draw)).toFixed(1));
      set(c.box, "opacity", (draw > 0 ? out : 0).toFixed(3));
      set(c.lab, "opacity", (ease(lab) * out).toFixed(3));
      set(c.lab, "transform", `translateX(${((1 - ease(lab)) * (c.lab.classList.contains("jr-right") ? 14 : -14)).toFixed(1)}px)`);
    });

    // ---- origins: title, then routes drawn outward from each pin
    this.vis(this.orTitle, S["t.origins"], dir, {});
    const mt = api.mapTransform(S["map.z"]);
    set(this.places, "transform", `translateY(${mt.dy.toFixed(1)}px) scale(${mt.scale.toFixed(4)})`);
    set(this.places, "opacity", S["map.op"].toFixed(3));
    set(this.places, "visibility", S["map.op"] < 0.002 ? "hidden" : "visible");
    set(this.places, "--play", S["map.op"] < 0.002 ? "paused" : "running");        // (the pins' pulse only while seen)
    const md = S["map.draw"] ?? 1, mf = S["map.fill"] ?? 1;
    set(this.trace, "--t", (md >= 0.999 ? 2 : md).toFixed(4));
    // once the whole map is drawn, the traced lines hand over to the map's own
    set(this.trace, "opacity", (1 - Math.max(0, Math.min(1, (mf - 0.93) / 0.07))).toFixed(3));
    this.placeEls.forEach((p, i) => {
      // the pin pops in (a small overshoot) as the fill reaches it
      const pk = clamp01((mf - p.pinAt) / 0.08);
      set(p.pin, "opacity", Math.min(1, pk * 2).toFixed(3));
      set(p.pin, "--k", (pk <= 0 ? 0.4 : 0.4 + 0.6 * (1 - Math.pow(1 - pk, 3)) + Math.sin(pk * Math.PI) * 0.12).toFixed(3));
      const q = clamp01(S.routes - i);
      const d = easeIO(seg(q, 0, 0.6));
      set(p.route, "--p", (d * 125).toFixed(1) + "%"); set(p.glow, "--p", (d * 125).toFixed(1) + "%");
      set(p.route, "opacity", d > 0 ? "1" : "0"); set(p.glow, "opacity", d > 0 ? "0.9" : "0");
      const s = ease(seg(q, 0.45, 0.8));
      set(p.stone, "opacity", s.toFixed(3));
      set(p.stone, "transform", `scale(${(0.6 + 0.4 * s).toFixed(3)})`);
      const l = ease(seg(q, 0.6, 1));
      set(p.lab, "opacity", l.toFixed(3));
      set(p.lab, "transform", `translateY(${((1 - l) * 8).toFixed(1)}px)`);
    });

    // ---- standard, 4 %, seal
    const sv = S["t.standard"];
    this.vis(this.std, sv, dir, { keepX: X });
    set(this.stdRow, "letterSpacing", (5.2 + (sv < 1 ? (1 - ease(sv)) * 14 : 0)).toFixed(1) + "px");   // (tracks in to its 5.2 px)
    set(this.stdLine, "opacity", (sv <= 1 ? ease(seg(sv, 0.4, 1)) : 1).toFixed(3));
    this.vis(this.pct, S["t.pct"], dir, {});
    // 100 → 4 %: plays once, by itself (not tied to scroll), as the frame
    // arrives; scroll back before it and it resets to play again next time
    const pv = S["t.pct"];
    if (pv < 0.2) this._countT = null;
    else if (pv >= 0.55 && this._countT == null) this._countT = performance.now();
    const ck = this._countT == null ? 0 : Math.min(1, (performance.now() - this._countT) / 1800);
    const pctText = String(Math.round(100 - 96 * (1 - Math.pow(1 - ck, 3))));
    if (this.pctNum.textContent !== pctText) this.pctNum.textContent = pctText;
    // the seal is STAMPED (a one-shot, not scroll-driven): it comes down from
    // above the glass, strikes, squashes a touch and settles as if pressed into
    // wax — a ring of warm light pushes out from its rim and an impression
    // forms beneath — then it keeps turning, slowly. Scroll back past the frame
    // and it resets to stamp again.
    const se = S.seal;
    if (se < 0.15) this._stampT = null;
    else if (se >= 0.5 && this._stampT == null) this._stampT = performance.now();
    const T = this._stampT == null ? -1 : (performance.now() - this._stampT) / 1000;
    const DROP = 0.38, SETTLE = 0.26, BASE = 16.12;          // Figma: the seal sits at 16.12°
    let sc = 1.9, rot = BASE + 30, op = 0, blur = 1, lift = 1, ring = 0, press = 0;
    if (T >= 0) {
      if (T < DROP) {                                         // coming down: accelerating onto the glass
        const k = T / DROP, e = k * k * k;
        sc = 1.9 - 0.97 * e; rot = BASE + 30 * (1 - e); op = clamp01(T / 0.14); blur = 1 - e; lift = 1 - e;
      } else {
        const k = clamp01((T - DROP) / SETTLE);              // impact → settle (a small overshoot back to size)
        sc = 0.93 + 0.07 * (1 - Math.pow(1 - k, 3)) + Math.sin(k * Math.PI) * 0.025;
        rot = BASE + Math.max(0, T - DROP - SETTLE) * 5;      // …then it keeps turning, subtly (5°/s)
        op = 1; blur = 0; lift = 0;
        ring = clamp01((T - DROP) / 0.75);
        press = clamp01((T - DROP) / 0.4);
      }
    }
    const exit = se > 1 ? 1 - easeIO(Math.min(1, se - 1)) : 1;
    this.sealState = { op, rot, sc, blur, lift, ring, press, exit };

    // ---- refined
    this.vis(this.refined, S["t.refined"], dir, { keepX: X });

    // ---- ruby in jewellery
    const jv = S["t.jewellery"];
    const jo = this.vis(this.shop, jv <= 1 ? Math.min(1, jv * 2) : jv, dir, { keepX: X });
    set(this.shop, "pointerEvents", jo > 0.6 ? "auto" : "none");     // hidden links are never clickable
    if (jv > 0.02 && !this._shopLoaded) {                              // fetch the product images only now
      this._shopLoaded = true;
      for (const c of this.shopCards) c.querySelector("img").src = c.dataset.src;
    }
    this.shopCards.forEach((c, i) => {
      const k = jv <= 1 ? ease(seg(jv * 1.5 - 0.2 - i * 0.1, 0, 0.6)) : 1;
      set(c, "opacity", k.toFixed(3));
      set(c, "transform", `translateY(${((1 - k) * 18).toFixed(1)}px)`);
    });
    set(this.floor, "opacity", S.floor.toFixed(3));
  }

  /** "Coming soon" under a gem that is not yet part of the experience. */
  showNote(pos) {
    if (!pos) return;
    const n = this.note;
    n.style.left = pos.x * 100 + "%"; n.style.top = pos.y * 100 + "%";
    n.classList.remove("is-on"); void n.offsetWidth; n.classList.add("is-on");
    clearTimeout(this._noteT); this._noteT = setTimeout(() => n.classList.remove("is-on"), 2200);
  }
}
