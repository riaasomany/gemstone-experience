// =========================================================================
//  Recognizer.js — "show a stone to the screen" (physical → digital)
//
//  One job: decide WHICH stone the guest is holding up, and emit its key.
//  The rest of the experience does not care HOW — it only listens to
//  onDetect(key). So the detection METHOD is deferred and swappable:
//
//     colour signature (default) → trained classifier → marker/QR → NFC
//
//  Only `_read()` changes when the method is finalised; the interface,
//  the arming/locking logic and the flow stay exactly as they are.
//
//  Default strategy: sample the centre of the existing webcam feed, take the
//  average of the saturated/bright pixels (the stone, not the backdrop),
//  and match its hue to the nearest stone. Works because the V1 stones are
//  colour-distinct (amethyst purple · emerald green · ruby red). A steady,
//  confident reading held for a few frames fires once, then locks until the
//  stone leaves the frame — so it never re-triggers while a stone is shown.
// =========================================================================

const rgbToHsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return [h, s, l];
};
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

export class Recognizer {
  /**
   * @param {HTMLVideoElement} video  the shared webcam element (#webcam)
   * @param {{key:string, colour:number}[]} stones  the recognisable stones
   * @param {{onDetect?:(key:string,conf:number)=>void, onProgress?:(p:number,key:string|null)=>void, onLost?:()=>void}} handlers
   */
  constructor(video, stones, handlers = {}) {
    this.video = video;
    this.h = handlers;
    this.armed = false;
    this.running = false;
    this.locked = false;         // a detection has fired; wait for the stone to leave
    this._streak = 0; this._streakKey = null;
    this._empty = 0;

    // stone colour targets in HSL (hue is what discriminates them)
    this.targets = stones.map((s) => {
      const r = (s.colour >> 16) & 255, g = (s.colour >> 8) & 255, b = s.colour & 255;
      const [h] = rgbToHsl(r, g, b);
      return { key: s.key, hue: h };
    });

    // tunables (a good place to finalise sensitivity later)
    this.cfg = { need: 6, satMin: 0.28, valMin: 0.16, hueTol: 42, minPixels: 0.06, interval: 120 };

    this._canvas = document.createElement("canvas");
    this._canvas.width = 48; this._canvas.height = 48;
    this._ctx = this._canvas.getContext("2d", { willReadFrequently: true });
  }

  start() { if (this.running) return; this.running = true; this._timer = setInterval(() => this._tick(), this.cfg.interval); }
  stop() { this.running = false; clearInterval(this._timer); this._timer = null; }
  stop() { this.running = false; clearInterval(this._timer); }

  /** Only listen while the attract/browse screen is up. */
  arm() { this.armed = true; this.locked = false; this._streak = 0; this._streakKey = null; }
  disarm() { this.armed = false; this._streak = 0; this._streakKey = null; this.h.onProgress?.(0, null); }

  /** Force a detection — used by rehearsal keys and future hardware paths. */
  simulate(key) { if (this.targets.some((t) => t.key === key)) this._fire(key, 1); }

  _fire(key, conf) {
    if (this.locked) return;
    this.locked = true; this._streak = 0; this._streakKey = null;
    this.h.onProgress?.(0, null);
    this.h.onDetect?.(key, conf);
  }

  _tick() {
    if (!this.armed || this.locked) return;
    const v = this.video;
    if (!v || v.readyState < 2 || !v.videoWidth) return;   // no camera / not ready
    const key = this._read();
    if (!key) {                                            // nothing distinct in view
      this._empty++;
      if (this._empty > 4) { this._streak = 0; this._streakKey = null; this.h.onProgress?.(0, null); }
      return;
    }
    this._empty = 0;
    if (key === this._streakKey) this._streak++; else { this._streakKey = key; this._streak = 1; }
    this.h.onProgress?.(Math.min(1, this._streak / this.cfg.need), key);
    if (this._streak >= this.cfg.need) this._fire(key, Math.min(1, this._streak / this.cfg.need));
  }

  // ---- the ONLY method that changes when the detection method is finalised
  _read() {
    const v = this.video, s = 48;
    // centre square crop of the feed (the guest holds the stone centre-frame)
    const side = Math.min(v.videoWidth, v.videoHeight) * 0.5;
    const sx = (v.videoWidth - side) / 2, sy = (v.videoHeight - side) / 2;
    try { this._ctx.drawImage(v, sx, sy, side, side, 0, 0, s, s); } catch (_) { return null; }
    const data = this._ctx.getImageData(0, 0, s, s).data;

    // average the saturated, bright pixels (the stone), ignore the dim backdrop
    let sh = 0, ch = 0, count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [h, sat, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      if (sat >= this.cfg.satMin && l >= this.cfg.valMin && l <= 0.92) {
        // circular mean of hue
        const rad = (h * Math.PI) / 180; sh += Math.sin(rad); ch += Math.cos(rad); count++;
      }
    }
    const total = data.length / 4;
    if (count / total < this.cfg.minPixels) return null;   // not enough colour = no stone
    let hue = (Math.atan2(sh / count, ch / count) * 180) / Math.PI; if (hue < 0) hue += 360;

    // nearest stone by hue, within tolerance
    let best = null, bestD = Infinity;
    for (const t of this.targets) { const d = hueDist(hue, t.hue); if (d < bestD) { bestD = d; best = t; } }
    return best && bestD <= this.cfg.hueTol ? best.key : null;
  }
}
