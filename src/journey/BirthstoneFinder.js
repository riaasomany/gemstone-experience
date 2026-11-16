// =========================================================================
//  BirthstoneFinder.js — "Find my birthstone" on the hero frame.
//
//  The same touchpoint as choosing a stone: the guest picks their birth
//  month and the matching stone on the pedestals lights up (the others step
//  back). If its story is live (the ruby) we dive straight in — the choice
//  becomes the selection, and the journey is the same one; otherwise the
//  stone is named and its story is "coming soon".
//
//  DOM only (design px, inside .jr-frame); RubyJourney wires it to the
//  engine (focus a gem) and to select().
// =========================================================================

import { BIRTHSTONES, COPY } from "./story.js";

const el = (tag, cls, html = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

export class BirthstoneFinder {
  /** @param {HTMLElement} frame  @param {{preview:(gem:string|null)=>void, choose:(b:object)=>void, touch:()=>void}} on */
  constructor(frame, on) {
    this.on = on; this.open = false; this.busy = false;
    const C = COPY.birth;
    const root = this.root = frame.appendChild(el("div", "jr-birth"));
    this.pill = root.appendChild(el("button", "jr-birth-pill", `<span class="gem"></span>${C.open}`));
    this.pill.type = "button";
    const panel = this.panel = root.appendChild(el("div", "jr-birth-panel"));
    panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", C.open);
    panel.innerHTML = `<div class="head"><span>${C.ask}</span><button type="button" class="x" aria-label="Close">×</button></div>
      <div class="months">${BIRTHSTONES.map((b, i) => `<button type="button" data-i="${i}"><b>${b.m.slice(0, 3)}</b><i>${b.stone.split(" & ")[0]}</i></button>`).join("")}</div>
      <div class="result" aria-live="polite"></div>`;
    this.result = panel.querySelector(".result");
    this.buttons = [...panel.querySelectorAll(".months button")];

    root.addEventListener("pointerdown", (e) => e.stopPropagation());       // not a tap on the scene
    this.pill.addEventListener("click", () => this.setOpen(true));
    panel.querySelector(".x").addEventListener("click", () => this.setOpen(false));
    panel.addEventListener("click", (e) => { const b = e.target.closest(".months button"); if (b) this.pick(+b.dataset.i); });
    // hovering a month previews its stone on the pedestals
    panel.addEventListener("pointerover", (e) => {
      const b = e.target.closest(".months button"); if (!b || this.busy) return;
      this.on.preview(BIRTHSTONES[+b.dataset.i].gem || null);
    });
    panel.addEventListener("pointerleave", () => { if (!this.busy) this.on.preview(this.chosen?.gem || null); });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && this.open) this.setOpen(false); });
  }

  setOpen(v) {
    if (this.open === v) return;
    this.open = v; this.busy = false; this.chosen = null;
    this.root.classList.toggle("is-open", v);
    this.result.textContent = "";
    this.buttons.forEach((b) => b.classList.remove("is-on"));
    this.on.preview(null);
    this.on.touch();
    clearTimeout(this._idleT);
    if (v) this._armIdle();
  }
  // left open with nobody there (an installation): it closes by itself
  _armIdle() { clearTimeout(this._idleT); this._idleT = setTimeout(() => this.setOpen(false), 25000); }

  pick(i) {
    if (this.busy) return;
    const b = BIRTHSTONES[i], C = COPY.birth;
    this.chosen = b; this._armIdle(); this.on.touch();
    this.buttons.forEach((x, j) => x.classList.toggle("is-on", j === i));
    this.on.preview(b.gem || null);
    const live = b.gem === "ruby";
    this.result.innerHTML = `<b>${b.m}</b><span class="dot">·</span><b>${b.stone}</b><span class="dash">—</span><i>${live ? C.enter : C.soon}</i>`;
    this.result.classList.remove("is-in"); void this.result.offsetWidth; this.result.classList.add("is-in");
    if (live) {
      // the stone lights up and, a breath later, the choice becomes the selection
      // (the panel fades as the ruby starts to rise)
      this.busy = true;
      setTimeout(() => { this.root.classList.remove("is-open"); this.open = false; this.busy = false; this.on.choose(b); this.on.preview(null); }, 350);
    } else this.on.choose(b);
  }

  /** shown with the hero footer only (0..1) */
  update(v) {
    const on = v > 0.5;
    this.root.style.opacity = v.toFixed(3);
    this.root.style.visibility = v < 0.01 ? "hidden" : "visible";
    this.root.style.pointerEvents = on ? "auto" : "none";
    if (!on && this.open && !this.busy) this.setOpen(false);
  }
}
