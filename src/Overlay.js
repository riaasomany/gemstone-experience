// =========================================================================
//  Overlay.js — the editorial annotation layer. Pure DOM + CSS transitions;
//  every element dissolves in and out, and floating labels are positioned
//  by projecting 3D anchors so type appears to live in the same space as
//  the stone. No cards, no buttons.
// =========================================================================

import { hexCss, wait } from "./utils.js";

const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  (parent || document.body).appendChild(e);
  return e;
};

export class Overlay {
  constructor(root) {
    this.root = root;
    // headline (attract) — centred
    this.headline = el("div", "headline", root);
    this.headlineText = el("div", "headline-text", this.headline);
    // hero typography
    this.hero = el("div", "hero", root);
    this.heroLabel = el("div", "label", this.hero);
    this.heroTitle = el("h1", "title", this.hero);
    this.heroMeta = el("div", "meta", this.hero);
    this.heroTraits = el("div", "traits", root);
    // caption — a single line under the object during story beats
    this.caption = el("div", "caption", root);
    this.captionLabel = el("div", "label", this.caption);
    this.captionTitle = el("div", "caption-title", this.caption);
    this.captionLine = el("div", "caption-line", this.caption);
    // side note — small metadata block (origin coordinates, formula…)
    this.note = el("div", "note", root);
    // gesture cue — bottom, whisper-quiet
    this.cue = el("div", "cue", root);
    this.cueText = el("span", null, this.cue);
    // anchors, dial, qualities — populated on demand
    this.anchorLayer = el("div", "anchors", root);
    // editorial panels around the presented stone (origin / composition / birth month / jewellery)
    this.panelLayer = el("div", "panels", root);
    this.arcs = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.arcs.setAttribute("class", "arcs"); this.arcs.setAttribute("preserveAspectRatio", "none");
    this.panelLayer.appendChild(this.arcs);
    this.panels = new Map();
    this.dialLayer = el("div", "dial", root);
    this.qualityLayer = el("div", "qualities", root);
    // hand cursor
    this.cursor = el("div", "hand-cursor", root);
    this.cursorRing = el("div", "ring", this.cursor);
    // veil for fades between worlds (very rare — camera does most of it)
    this.veil = el("div", "veil", root);
    // debug
    this.debug = el("div", "debug-readout", root);
    this.anchors = new Map();
  }

  // ------------------------------------------------------------ helpers
  _swap(node, html, visibleClassNode) {
    // dissolve: out → swap → in. Returns after the swap.
    const target = visibleClassNode || node;
    if (node.innerHTML === html && target.classList.contains("is-visible")) return Promise.resolve();
    target.classList.remove("is-visible");
    return wait(html ? 700 : 0).then(() => { node.innerHTML = html; target.classList.add("is-visible"); });
  }

  show(node) { node.classList.add("is-visible"); }
  hide(node) { node.classList.remove("is-visible"); }

  place(node, nx, ny) {
    node.style.left = (nx * 100).toFixed(3) + "%";
    node.style.top = (ny * 100).toFixed(3) + "%";
  }

  // ----------------------------------------------------------- headline
  async headlineTo(text) {
    await this._swap(this.headlineText, text, this.headline);
  }
  hideHeadline() { this.hide(this.headline); }

  // --------------------------------------------------------------- hero
  async heroTo(def, { traits = true } = {}) {
    if (!def) { this.hide(this.hero); this.hide(this.heroTraits); return; }
    const meta = [def.month, ...def.traits].map((s) => s.toUpperCase()).join(" <span class=\"sep\">·</span> ");
    this.hide(this.hero); this.hide(this.heroTraits);
    await wait(650);
    this.heroLabel.textContent = `Gemstone / ${def.index}`;
    this.heroTitle.textContent = def.name;
    this.heroMeta.innerHTML = meta;
    this.heroTraits.innerHTML = [def.month, ...def.traits].map((t, i) => `<span style="transition-delay:${0.25 + i * 0.18}s">${t}</span>`).join("");
    this.show(this.hero);
    if (traits) wait(500).then(() => this.show(this.heroTraits));
  }
  setHeroCompact(compact) { this.hero.classList.toggle("is-compact", compact); this.heroTraits.classList.toggle("is-hidden", compact); }

  // ------------------------------------------------------------ caption
  async captionTo(label, title, line = "") {
    const html = `${label || ""}${title || ""}${line || ""}`;
    if (this.caption.dataset.html === html && this.caption.classList.contains("is-visible")) return;
    this.hide(this.caption);
    await wait(650);
    this.caption.dataset.html = html;
    this.captionLabel.textContent = label || "";
    this.captionTitle.innerHTML = title || "";
    this.captionLine.innerHTML = line || "";
    this.captionLabel.style.display = label ? "" : "none";
    this.captionLine.style.display = line ? "" : "none";
    this.show(this.caption);
  }
  hideCaption() { this.hide(this.caption); this.caption.dataset.html = ""; }

  async noteTo(lines, side = "right") {
    this.hide(this.note);
    if (!lines) return;
    await wait(500);
    this.note.className = `note note-${side}`;
    this.note.innerHTML = lines.map(([k, v]) => `<div class="note-row"><span class="label">${k}</span><span class="value">${v}</span></div>`).join("");
    this.show(this.note);
  }
  hideNote() { this.hide(this.note); }

  cueTo(text) {
    if (!text) { this.hide(this.cue); return; }
    if (this.cueText.textContent === text && this.cue.classList.contains("is-visible")) return;
    this._swap(this.cueText, text, this.cue);
  }

  // ------------------------------------------------------------ anchors
  setAnchors(list) {
    this.anchorLayer.innerHTML = "";
    this.anchors.clear();
    for (const a of list) {
      const node = el("div", "anchor", this.anchorLayer, `<span class="dot"></span><span class="hair"></span><span class="text">${a.label}</span><span class="progress"></span>`);
      this.anchors.set(a.key, { def: a, node });
    }
  }
  showAnchors(v) { this.anchorLayer.classList.toggle("is-visible", v); }
  updateAnchor(key, nx, ny, state, progress = 0) {
    const a = this.anchors.get(key); if (!a) return;
    this.place(a.node, nx, ny);
    a.node.classList.toggle("is-hover", state === "hover");
    a.node.classList.toggle("is-left", nx < 0.5);
    a.node.style.setProperty("--p", progress.toFixed(3));
  }

  // --------------------------------------------------------------- dial
  setDial(months) {
    this.dialLayer.innerHTML = "";
    this.dialNodes = months.map((m, i) => el("div", "month", this.dialLayer, `<span class="m">${m.month}</span><span class="s">${m.name}</span>`));
  }
  showDial(v) { this.dialLayer.classList.toggle("is-visible", v); }
  updateDial(cx, cy, rx, ry, selected, hovered) {
    this.dialNodes?.forEach((n, i) => {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const grow = i === selected ? 1.12 : 1;
      this.place(n, cx + Math.cos(a) * rx * grow, cy + Math.sin(a) * ry * grow);
      n.classList.toggle("is-selected", i === selected);
      n.classList.toggle("is-hover", i === hovered && i !== selected);
    });
  }

  // ---------------------------------------------------------- qualities
  setQualities(list) {
    this.qualityLayer.innerHTML = "";
    this.qualityNodes = list.map((q) => el("div", "quality", this.qualityLayer, `<span class="text">${q.label}</span><span class="progress"></span>`));
  }
  showQualities(v) { this.qualityLayer.classList.toggle("is-visible", v); }
  updateQuality(i, nx, ny, hover, progress) {
    const n = this.qualityNodes?.[i]; if (!n) return;
    this.place(n, nx, ny);
    n.classList.toggle("is-hover", hover);
    n.style.setProperty("--p", progress.toFixed(3));
  }

  // -------------------------------------------------------------- panels
  // meds: { origin: {image, crop}, composition: {image}, birth: {svg}, jewellery: {image} }
  setPanels(def, meds) {
    const L = this.panelLayer;
    [...L.children].forEach((c) => { if (c !== this.arcs) c.remove(); });
    this.panels.clear();
    const back = el("div", "panel-back", L, `<span class="ring"><span class="arrow">←</span></span><span class="label">Explore<br>gemstones</span>`);
    this.panels.set("back", { node: back, hot: back.querySelector(".ring") });
    el("div", "panel-tag", L, `<span class="label">A deeper<br>connection awaits</span><span class="hair"></span>`);
    const spec = [
      { key: "origin", num: "01", title: "Origin", side: "left", row: "top", body: def.panels.origin },
      { key: "composition", num: "02", title: "Composition", side: "right", row: "top", body: def.panels.composition },
      { key: "birth", num: "03", title: "Birth Month", side: "left", row: "bottom", lead: def.month, body: def.panels.birth },
      { key: "jewellery", num: "04", title: "Jewellery", side: "right", row: "bottom", body: def.panels.jewellery },
    ];
    for (const p of spec) {
      const m = meds[p.key] || {};
      const tint = "#" + (def.colour ?? 0x555555).toString(16).padStart(6, "0");
      const glow = `radial-gradient(circle at 50% 45%, ${tint}66 0%, ${tint}22 38%, #06080a 78%)`;
      const medStyle = m.image
        ? (m.crop ? `background-image:url('${m.image}');background-position:${m.crop};background-size:300%` : `background-image:url('${m.image}'), ${glow};background-size:cover, cover`)
        : `background-image:${glow}`;
      const node = el("div", `panel panel-${p.side} panel-${p.row}`, L, `
        <div class="medallion med-${p.key}" style="${medStyle}">${m.svg || ""}<span class="med-ring"></span></div>
        <div class="copy">
          <div class="label num">${p.num}</div>
          <div class="ptitle"><span>${p.title}</span><span class="hair"></span></div>
          ${p.lead ? `<div class="lead">${p.lead}</div>` : ""}
          <div class="body">${p.body}</div>
          <div class="explore"><span>Explore</span><span class="arrow">→</span></div>
        </div>`);
      node.dataset.key = p.key;
      this.panels.set(p.key, { node, hot: node.querySelector(".medallion"), explore: node.querySelector(".explore") });
    }
    this.layoutArcs();
  }
  showPanels(v) { this.panelLayer.classList.toggle("is-visible", v); if (v) this.layoutArcs(); }
  setPanelHover(key) { for (const [k, p] of this.panels) p.node.classList.toggle("is-hover", k === key); }
  // normalized hit targets: medallion centre + explore link for each panel, and the back control
  panelTargets() {
    const vw = innerWidth || 1920, vh = innerHeight || 1080, out = [];
    for (const [key, p] of this.panels) {
      for (const node of [p.hot, p.explore]) {
        if (!node) continue;
        const r = node.getBoundingClientRect();
        if (r.width === 0) continue;
        out.push({ key, x: (r.left + r.width / 2) / vw, y: (r.top + r.height / 2) / vh, radius: Math.max(0.05, (r.width / 2) / Math.min(vw, vh) + 0.02) });
      }
    }
    return out;
  }
  // thin arcs from the medallions toward the stone, with small champagne dots
  layoutArcs() {
    const vw = innerWidth || 1920, vh = innerHeight || 1080;
    this.arcs.setAttribute("viewBox", `0 0 ${vw} ${vh}`);
    const c = (key) => { const p = this.panels.get(key); if (!p) return null; const r = p.hot.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 } : null; };
    const L1 = c("origin"), L2 = c("birth"), R1 = c("composition"), R2 = c("jewellery");
    if (!L1 || !L2 || !R1 || !R2) { this.arcs.innerHTML = ""; return; }
    const arc = (a, b, dir) => {
      const ax = a.x + dir * (a.r + 6), bx = b.x + dir * (b.r + 6);
      const cx = (ax + bx) / 2 + dir * vw * 0.11, cy = (a.y + b.y) / 2;
      return `<path d="M ${ax} ${a.y} Q ${cx} ${cy} ${bx} ${b.y}" /><circle cx="${ax}" cy="${a.y}" r="3.2" class="dot"/><circle cx="${bx}" cy="${b.y}" r="3.2" class="dot"/><circle cx="${(ax + 2 * cx + bx) / 4}" cy="${cy}" r="2.4" class="dot dim"/>`;
    };
    this.arcs.innerHTML = arc(L1, L2, 1) + arc(R1, R2, -1);
  }

  // --------------------------------------------------------------- misc
  // Fingertip halo — the only trace of the tracking the guest ever sees.
  // Visible while pointing; brightens once the aim is steady; pulses on a poke.
  updateCursor(it, show) {
    if (!show || !(it.aiming || it.label === "pinch")) { this.cursor.classList.remove("is-visible"); return; }
    this.cursor.classList.add("is-visible");
    this.place(this.cursor, it.cursor.x, it.cursor.y);
    this.cursor.classList.toggle("is-stable", it.aimStable);
    if (it.poke || it.click) { this.cursor.classList.remove("is-poke"); void this.cursor.offsetWidth; this.cursor.classList.add("is-poke"); }
  }
  setAccent(hex) { this.root.style.setProperty("--accent", hexCss(hex, 1)); }
  veilTo(v) { this.veil.style.opacity = v; }
  setDebug(text) { this.debug.textContent = text; }
}
