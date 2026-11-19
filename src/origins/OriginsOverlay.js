// =========================================================================
//  OriginsOverlay.js — the editorial layer over Origins V2 (DOM): the chapter
//  title, the overview line, the region headings, and one country label at a
//  time — the origin's stone, its name and its line (story.js), joined to its
//  inlay by a hairline. Used by the test page and by the journey.
// =========================================================================

import { COPY } from "../journey/story.js";
import { blackout } from "./OriginsV2.js";

const A = "assets/ruby/";
const ease = (x) => 1 - Math.pow(1 - x, 3);
const seg = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const el = (tag, cls, html = "") => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
const setVar = (e, name, v) => { const s = v.toFixed(3); if (e["_" + name] !== s) { e["_" + name] = s; e.style.setProperty(name, s); } };

export class OriginsOverlay {
  constructor(container, origins) {
    const root = this.root = container.appendChild(el("div", "o2-type"));
    const O = COPY.origins;
    this.veil = root.appendChild(el("div", "o2-veil"));       // the black between the journey and the map
    this.intro = root.appendChild(el("div", "o2-block o2-intro",
      `<p class="kicker">The earth within</p><h1>${O.title.charAt(0) + O.title.slice(1).toLowerCase()}</h1><p class="line">${O.line}</p>`));
    this.world = root.appendChild(el("div", "o2-block o2-world",
      `<p class="kicker">Five origins</p><p class="list">${["Mozambique", "Tanzania", "Madagascar", "Myanmar", "Vietnam"].filter((n) => origins.some((o) => o.name === n)).join(" · ")}</p>`));
    this.africa = root.appendChild(el("div", "o2-block o2-region",
      `<p class="kicker">Africa</p><h2>The eastern shore</h2><p class="line">Mozambique, Tanzania and the island of Madagascar.</p>`));
    this.asia = root.appendChild(el("div", "o2-block o2-region",
      `<p class="kicker">Asia</p><h2>The northern highlands</h2><p class="line">Myanmar and Vietnam.</p>`));
    const labels = root.appendChild(el("div", "o2-labels"));
    const places = Object.fromEntries(O.places.map((p) => [p.key, p]));
    this.labels = {};
    for (const o of origins) {
      const pl = places[o.name.toLowerCase()];
      this.labels[o.name] = labels.appendChild(el("div", "o2-label",
        `${pl ? `<img src="${A}${pl.img}" alt="">` : ""}<div class="tx"><b>${o.name}</b><span>${pl ? pl.line.replace(/<br>/g, " ") : ""}</span></div>`));
    }
    this.shown = true;
  }

  setVisible(v) { if (this.shown !== v) { this.shown = v; this.root.style.visibility = v ? "visible" : "hidden"; } }

  /** p: chapter progress; projected: OriginsV2.project(w, h) */
  update(p, projected) {
    setVar(this.veil, "--b", blackout(p));
    setVar(this.intro, "--t", ease(seg(p, 0.1, 0.17)) * (1 - seg(p, 0.27, 0.33)));
    setVar(this.world, "--t", ease(seg(p, 0.42, 0.47)) * (1 - seg(p, 0.5, 0.54)));
    setVar(this.africa, "--t", ease(seg(p, 0.53, 0.58)) * (1 - seg(p, 0.65, 0.68)));
    setVar(this.asia, "--t", ease(seg(p, 0.69, 0.74)) * (1 - seg(p, 0.8, 0.83)));
    for (const l of projected) {
      const e = this.labels[l.name], a = l.label * l.shown;
      setVar(e, "--a", a);
      // sub-pixel and eased, so a label glides with the map rather than shimmering
      if (e._x == null || a < 0.001) { e._x = l.x; e._y = l.y; }
      e._x += (l.x - e._x) * 0.5; e._y += (l.y - e._y) * 0.5;
      if (a > 0.001) e.style.transform = `translate3d(${(e._x + 44).toFixed(2)}px, ${(e._y - 30).toFixed(2)}px, 0)`;
    }
  }
}
