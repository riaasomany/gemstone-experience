// =========================================================================
//  JourneyAudio.js — optional sound hooks (off unless AUDIO.enabled).
//
//  One ambient bed runs under the whole journey and is low-passed by depth
//  (bright at the surface, muffled underground); short cues fire when the
//  guest arrives at a frame going forward. Browsers only start audio after
//  a gesture, so the bed begins on the first interaction.
// =========================================================================

import { AUDIO } from "./story.js";

export class JourneyAudio {
  constructor() {
    this.enabled = AUDIO.enabled && !new URLSearchParams(location.search).has("mute");
    this.cues = {};
    if (!this.enabled) return;
    const start = () => { this._start(); removeEventListener("pointerdown", start); removeEventListener("keydown", start); removeEventListener("wheel", start); };
    addEventListener("pointerdown", start); addEventListener("keydown", start); addEventListener("wheel", start, { passive: true });
  }

  async _start() {
    if (this.ctx) return;
    try {
      const ctx = this.ctx = new AudioContext();
      const load = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(url); return ctx.decodeAudioData(await r.arrayBuffer()); };
      this.filter = ctx.createBiquadFilter(); this.filter.type = "lowpass"; this.filter.frequency.value = 18000;
      this.gain = ctx.createGain(); this.gain.gain.value = 0;
      this.filter.connect(this.gain).connect(ctx.destination);
      const bed = await load(AUDIO.bed).catch(() => null);
      if (bed) { const s = ctx.createBufferSource(); s.buffer = bed; s.loop = true; s.connect(this.filter); s.start(); this.gain.gain.setTargetAtTime(0.5, ctx.currentTime, 2); }
      for (const [id, url] of Object.entries(AUDIO.cues)) load(url).then((b) => (this.cues[id] = b)).catch(() => {});
    } catch (err) { console.warn("[journey] audio unavailable", err); this.enabled = false; }
  }

  /** depth: 0 at the surface → 1 at the deepest point */
  setDepth(depth) {
    if (!this.filter) return;
    this.filter.frequency.setTargetAtTime(18000 * Math.pow(0.05, Math.max(0, Math.min(1, depth))), this.ctx.currentTime, 0.4);
  }

  cue(id) {
    const b = this.cues[id]; if (!b || !this.ctx) return;
    const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start();
  }
}
