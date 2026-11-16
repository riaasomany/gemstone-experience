// =========================================================================
//  Gestures.js — MediaPipe Hand Landmarker → a five-word physical language.
//
//     🖐 WAVE       browse          (one relaxed horizontal wave = one step)
//     ☝ POINT → 👉 POKE  select   (aim, hold, small forward push)
//     🤏 PINCH      rotate          (hold the stone; deltas, never absolute)
//     👐 TWO HANDS  zoom            (change in distance between the hands)
//     ✊ FIST       reveal          (steady fist, locked until reopened)
//
//  Pipeline per frame:
//     landmarks → classifier → confidence filter → temporal smoothing with
//     hysteresis → gesture state → intent detection (edge events with
//     cooldowns / locks / re-arm) → `intent` consumed by the experience.
//
//  Nothing downstream ever sees landmarks. Priority: two hands (zoom) >
//  pinch (rotate) > point/poke (select) > wave (navigate) > fist (story).
//  False positives are treated as worse than missed gestures.
// =========================================================================

import { GESTURE, DEV } from "./config.js";
import { clamp, lerp, viewport } from "./utils.js";

const TASKS_VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Per-hand tracked state (keyed by handedness so the two hands keep their
// own hysteresis when they cross).
class TrackedHand {
  constructor(id) {
    this.id = id;
    this.present = false;
    this.lastSeen = 0;
    this.label = "none";          // smoothed label
    this.labelSince = 0;
    this.hist = [];               // raw labels, newest last
    this.pinching = false;        // hysteresis state
    this.cursor = { x: 0.5, y: 0.5 };  // index tip (point) / pinch midpoint / palm centre
    this.centre = { x: 0.5, y: 0.5 };  // palm centre
    this.rawCursor = null; this.rawCentre = null;
    this.size = 0;                // wrist → middle mcp, proxy for distance to screen
    this.tipZ = 0;                // index tip depth relative to wrist (negative = toward camera)
    this.pinchGap = 1;
    this.trail = [];              // {t, x, y, size, tipZ} for wave / poke
  }
}

export class Gestures {
  constructor(video, handlers = {}) {
    this.video = video;
    this.h = handlers;                 // onStatus(state, text), onPresence(bool)
    this.landmarker = null;
    this.running = false;
    this.status = "idle";
    this.hands = new Map([["Left", new TrackedHand("Left")], ["Right", new TrackedHand("Right")], ["Pointer", new TrackedHand("Pointer")]]);
    this.hands.get("Pointer").virtual = true;   // mouse / touch: never pairs for zoom, yields to a real hand
    this.detectMs = 0; this.detectHz = 0; this._detectCount = 0; this._detectWindow = performance.now(); this.delegate = "";
    this.primary = null;               // the guest's hand (TrackedHand) or null
    this.present = false;
    this._lastDetect = 0; this._lastVideoTime = -1;

    // ---- intent state
    this.wave = { cooldownUntil: 0, armed: true, neutralSince: 0, lastDir: 0 };
    this.poke = { locked: false, aimSince: 0 };
    this.fist = { fired: false, prev: null, stillSince: 0 };
    this.rotate = { active: false, dx: 0, dy: 0, _prev: null };
    this.zoom = { active: false, delta: 0, ref: null, _smooth: 0, _lostAt: 0 };

    // ---- the record the experience reads every frame
    this.intent = {
      mode: "none",          // 'none' | 'zoom' | 'rotate' | 'aim' | 'wave' | 'fist'
      present: false,
      label: "none",
      cursor: { x: 0.5, y: 0.5 },
      aiming: false,         // pointing right now (halo + target highlight)
      aimStable: false,      // pointed long enough that a poke would count
      poke: null,            // {x, y} once, on the frame a poke lands
      click: null,           // {x, y} once, on a quick pinch-and-release (pinch tap)
      wave: 0,               // -1 | 0 | +1 once, on the frame a wave lands
      fist: false,           // true once, when a steady fist is confirmed
      rotate: { active: false, dx: 0, dy: 0 },
      zoom: { active: false, delta: 0 },
      handCount: 0,
    };

    this._pointer = { x: 0.5, y: 0.5, down: false, key: null, active: false, lastMove: 0, wheel: 0 };
    if (DEV.pointerFallback) this._bindPointer();
  }

  // ----------------------------------------------------------- lifecycle
  // The camera and hand tracking are the most expensive thing on the page
  // (webcam decode + a MediaPipe model at 30 Hz), so they only run while
  // something needs them: stop() releases the webcam entirely (its light
  // goes off) and start() brings it back, reusing the loaded model.
  async start() {
    if (this.running || this._starting) return this.running;
    this._starting = true;
    try { return await this._start(); } finally { this._starting = false; }
  }
  stop() {
    this.running = false;
    const s = this.video.srcObject;
    if (s) { for (const t of s.getTracks()) t.stop(); this.video.srcObject = null; }
    this._lastVideoTime = -1; this._busy = false;
    for (const h of this.hands.values()) if (!h.virtual) h.present = false;
    if (this.status === "live") this._status("off", "Camera off");
  }
  async _start() {
    this._status("loading", "Preparing camera");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 30 } }, audio: false,
      });
      this.video.srcObject = stream;
      await this.video.play().catch(() => {});
    } catch (err) { this._status("nocamera", "Camera unavailable"); return false; }

    if (this.worker || this.landmarker) {                  // model already loaded: just resume
      this.running = true; this._status("live", "Camera live"); this._loop(); return true;
    }
    // Detection runs in a worker so a slow frame never stalls rendering.
    const ok = await this._startWorker().catch(() => false);
    if (!ok) {
      try {
        const { FilesetResolver, HandLandmarker } = await import(TASKS_VISION);
        const fileset = await FilesetResolver.forVisionTasks(TASKS_VISION + "/wasm");
        this.landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
          runningMode: "VIDEO", numHands: 2,
          minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.55,
        });
        this.delegate = "main-thread GPU";
      } catch (err) { console.warn("Hand tracking unavailable", err); this._status("nomodel", "Hand tracking unavailable"); return false; }
    }
    this.running = true;
    this._status("live", "Camera live");
    this._loop();
    return true;
  }

  _startWorker() {
    return new Promise((resolve) => {
      let worker;
      // classic worker: MediaPipe's loader relies on importScripts, which module workers forbid
      try { worker = new Worker(new URL("./hand-worker.js", import.meta.url)); } catch (_) { return resolve(false); }
      const t0 = performance.now();
      const timeout = setTimeout(() => { this.workerError = "timeout after 45 s"; worker.terminate(); resolve(false); }, 45000);
      worker.onerror = (e) => { this.workerError = "onerror: " + (e.message || "unknown") + (e.filename ? ` @${e.filename}:${e.lineno}` : ""); clearTimeout(timeout); worker.terminate(); resolve(false); };
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === "ready") { clearTimeout(timeout); this.worker = worker; this.delegate = "worker " + m.delegate; this.workerStartMs = Math.round(performance.now() - t0); resolve(true); }
        else if (m.type === "error") { this.workerError = "init: " + m.message; clearTimeout(timeout); worker.terminate(); resolve(false); }
        else if (m.type === "result") {
          this._busy = false;
          this.detectMs = this.detectMs ? this.detectMs * 0.8 + m.ms * 0.2 : m.ms;
          this._ingest({ landmarks: m.landmarks, handedness: m.handedness }, performance.now());
          this._countDetect();
        }
      };
      worker.postMessage({ type: "init", tasksVision: TASKS_VISION, wasmRoot: TASKS_VISION + "/wasm", modelUrl: MODEL_URL, prefer: new URLSearchParams(location.search).get("delegate") || "CPU" });
    });
  }
  _countDetect() {
    this._detectCount++;
    const now = performance.now();
    if (now - this._detectWindow > 1000) { this.detectHz = Math.round(this._detectCount * 1000 / (now - this._detectWindow)); this._detectCount = 0; this._detectWindow = now; }
  }

  _status(state, text) { this.status = state; this.h.onStatus?.(state, text); }
  _loop() {
    const id = this._loopId = (this._loopId || 0) + 1;       // a restart never leaves two loops running
    const run = () => {
      if (!this.running || id !== this._loopId) return;
      const now = performance.now();
      const fresh = this.video.readyState >= 2 && this.video.currentTime !== this._lastVideoTime;
      if (fresh && now - this._lastDetect >= 1000 / GESTURE.detectHz) {
        this._lastDetect = now; this._lastVideoTime = this.video.currentTime;
        if (this.worker) {
          if (!this._busy) {
            this._busy = true;
            createImageBitmap(this.video).then((bitmap) => this.worker.postMessage({ type: "frame", bitmap, t: now }, [bitmap])).catch(() => { this._busy = false; });
          }
        } else {
          try { const t0 = performance.now(); const res = this.landmarker.detectForVideo(this.video, now); this.detectMs = performance.now() - t0; this._ingest(res, now); this._countDetect(); } catch (_) { /* transient */ }
        }
      }
      requestAnimationFrame(run);
    };
    run();
  }

  // ------------------------------------------------------- landmarks in
  _ingest(res, now) {
    const lms = res?.landmarks || [], hd = res?.handedness || [];
    // Several people: keep the two largest hands, and only pair them for
    // zoom if they are of similar size (same person) — see _updateZoom.
    const cands = lms.map((lm, i) => ({ lm, id: hd[i]?.[0]?.categoryName || (i ? "Right" : "Left"), score: hd[i]?.[0]?.score ?? 1, size: d2(lm[0], lm[9]) }))
      .filter((c) => c.score >= 0.55)
      .sort((a, b) => b.size - a.size).slice(0, 2);
    // resolve duplicate handedness (two "Right" hands from two people)
    if (cands.length === 2 && cands[0].id === cands[1].id) cands[1].id = cands[1].id === "Left" ? "Right" : "Left";
    for (const c of cands) this._ingestHand(this.hands.get(c.id), c.lm, now);
  }

  _ingestHand(hand, lm, now) {
    const palmW = Math.max(0.02, d2(lm[5], lm[17]));
    const size = d2(lm[0], lm[9]);
    const ext = this._fingerStates(lm);
    const count = ext[1] + ext[2] + ext[3] + ext[4];
    const gap = d2(lm[4], lm[8]) / palmW;
    // A pinch is thumb tip meeting index tip with the index reaching out;
    // in a fist the thumb also rests near the index tip, but that tip is
    // tucked in toward the palm — so a tucked index can never pinch.
    const indexTucked = d2(lm[8], lm[0]) < d2(lm[6], lm[0]) * 0.95;
    // pinch hysteresis: must close well below the start threshold and open
    // well above the release threshold
    if (!hand.pinching && gap < GESTURE.pinchOn && !indexTucked) hand.pinching = true;
    else if (hand.pinching && (gap > GESTURE.pinchOff || indexTucked)) hand.pinching = false;

    let raw;
    if (hand.pinching) raw = "pinch";
    else if (count === 0 && !ext[0]) raw = "fist";
    else if (count === 0) raw = "fist";
    else if (count >= 3) raw = "palm";
    else if (ext[1] && !ext[2] && !ext[3] && !ext[4]) raw = "point";
    else raw = "unknown";

    // temporal smoothing: rolling history, a new label needs a clear majority
    hand.hist.push(raw); if (hand.hist.length > GESTURE.stableFrames) hand.hist.shift();
    const counts = {}; for (const l of hand.hist) counts[l] = (counts[l] || 0) + 1;
    const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (hand.label === "none") { hand.label = raw; hand.labelSince = now; }                // first sight: take it, vote thereafter
    else if (best !== hand.label && n >= Math.ceil(GESTURE.stableFrames * 0.66)) { hand.label = best; hand.labelSince = now; }

    const centre = { x: 1 - lm[9].x, y: lm[9].y };
    const tip = hand.label === "point" ? lm[8] : hand.label === "pinch" ? { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 } : lm[9];
    hand.rawCursor = { x: 1 - tip.x, y: tip.y };
    hand.rawCentre = centre;
    hand.size = hand.size ? lerp(hand.size, size, 0.35) : size;
    hand.tipZ = (lm[8].z ?? 0) - (lm[0].z ?? 0);
    hand.pinchGap = gap;
    if (!hand.present) { hand.present = true; hand.cursor = { ...hand.rawCursor }; hand.centre = { ...centre }; hand.trail.length = 0; }
    hand.lastSeen = now;
    hand.trail.push({ t: now, x: centre.x, y: centre.y, cx: hand.rawCursor.x, cy: hand.rawCursor.y, size, tipZ: hand.tipZ });
    while (hand.trail.length && now - hand.trail[0].t > 1400) hand.trail.shift();
  }

  _fingerStates(lm) {
    const w = lm[0];
    const F = [[4, 2, 1.04], [8, 6, 1.12], [12, 10, 1.12], [16, 14, 1.12], [20, 18, 1.12]];
    return F.map(([tip, pip, m]) => (d2(lm[tip], w) > d2(lm[pip], w) * m ? 1 : 0));
  }

  // --------------------------------------------------------- per frame
  update(dt) {
    const now = performance.now();
    this._pointerFallback(now);

    // presence with a short grace so a dropped frame never releases a grip
    let count = 0;
    for (const hand of this.hands.values()) {
      if (hand.present && now - hand.lastSeen > 260) { hand.present = false; hand.label = "none"; hand.hist.length = 0; hand.trail.length = 0; hand.pinching = false; }
      if (hand.present) {
        count++;
        const k = 1 - Math.exp(-dt * 60 * GESTURE.cursorSmooth);
        hand.cursor.x = lerp(hand.cursor.x, hand.rawCursor.x, k); hand.cursor.y = lerp(hand.cursor.y, hand.rawCursor.y, k);
        hand.centre.x = lerp(hand.centre.x, hand.rawCentre.x, k); hand.centre.y = lerp(hand.centre.y, hand.rawCentre.y, k);
      }
    }
    const present = count > 0;
    if (present !== this.present) { this.present = present; this.h.onPresence?.(present); if (!present) this._resetIntents(); }

    // primary hand: the largest (nearest), biased to the centre of frame
    let primary = null, score = -1;
    const mouseRecent = now - this._pointer.lastMove < 1500 || this._pointer.down;
    for (const hand of this.hands.values()) if (hand.present) {
      let s = hand.size * (1.3 - Math.abs(hand.centre.x - 0.5));
      if (hand.virtual) s = mouseRecent ? 10 : -1;          // a moving mouse takes over; otherwise real hands win
      if (s > score) { score = s; primary = hand; }
    }
    this.primary = primary;

    const it = this.intent;
    it.present = present; it.handCount = count;
    it.poke = null; it.click = null; it.wave = 0; it.fist = false; it.aiming = false; it.aimStable = false;
    it.rotate.active = false; it.rotate.dx = 0; it.rotate.dy = 0;
    it.zoom.active = false; it.zoom.delta = 0;
    it.label = primary ? primary.label : "none";
    it.virtual = !!primary?.virtual;      // the lead "hand" is the mouse / touch pointer
    if (primary) { it.cursor.x = primary.cursor.x; it.cursor.y = primary.cursor.y; }
    if (this._pointer.clickPending) { it.click = this._pointer.clickPending; this._pointer.clickPending = null; }

    // ---- priority 1: two hands → zoom (everything else suppressed)
    if (this._updateZoom(now, dt)) { it.mode = "zoom"; this.rotate._prev = null; this.poke.locked = true; return; }
    if (!primary) { it.mode = "none"; return; }

    // ---- priority 2: pinch → rotate
    if (primary.label === "pinch") { it.mode = "rotate"; this._updateRotate(primary, dt); this.wave.armed = false; return; }
    this._pinchReleased(primary, now);
    this.rotate._prev = null; this.rotate.active = false;

    // ---- priority 3: point → aim → poke
    if (primary.label === "point") { it.mode = "aim"; this._updatePoke(primary, now); return; }
    if (this.poke.locked && now - primary.labelSince > 150) this.poke.locked = false;   // released the point → re-arm
    this.poke.aimSince = 0;

    // ---- priority 4: open palm → wave
    // ---- priority 5: fist → turn while moving, reveal when held still
    if (primary.label === "fist") { it.mode = "fist"; this._updateFist(primary, now); return; }
    this.fist.prev = null;
    if (primary.label === "palm" || primary.label === "unknown") { it.mode = "wave"; this._updateWave(primary, now); this.fist.fired = false; return; }
    it.mode = "none";
  }

  _resetIntents() {
    this.rotate._prev = null; this.rotate.active = false; this.rotate.start = null;
    this.zoom.active = false; this.zoom.ref = null;
    this.poke.locked = false; this.poke.aimSince = 0;
    this.fist.fired = false; this.fist.prev = null;
    this.wave.armed = true;
  }

  // ------------------------------------------------------------ intents
  _updateZoom(now, dt) {
    const hands = [...this.hands.values()].filter((h) => h.present && !h.virtual && h.label !== "pinch" && h.label !== "fist");
    const z = this.zoom;
    if (hands.length < 2) {
      if (z.active) { z._lostAt = z._lostAt || now; if (now - z._lostAt > 350) { z.active = false; z.ref = null; z._lostAt = 0; } }
      return false;
    }
    const [a, b] = hands;
    // both hands should belong to one person: similar size, plausible spacing
    const ratio = a.size / Math.max(1e-4, b.size);
    const dist = d2(a.centre, b.centre);
    if (ratio < 0.55 || ratio > 1.8 || dist > 0.85) return false;
    z._lostAt = 0;
    if (!z.active) {
      // avoid a jump when the second hand enters: wait for a steady reading
      if (!z.ref) { z.ref = dist; z._refAt = now; z._smooth = 0; return false; }
      if (now - z._refAt < 180) { z.ref = lerp(z.ref, dist, 0.5); return false; }
      z.active = true;
    }
    const raw = dist - z.ref;
    z._smooth = lerp(z._smooth, raw, 1 - Math.exp(-dt * 6));
    this.intent.zoom.active = true;
    this.intent.zoom.delta = Math.abs(z._smooth) < 0.015 ? 0 : z._smooth;   // dead-zone against jitter
    return true;
  }

  _updateRotate(hand, dt) {
    const r = this.rotate;
    // palm centre, not the fingertips: it does not jump when the label
    // flips between pinch and palm, so releases never kick the stone
    const p = hand.rawCentre;
    if (!r._prev) { r._prev = { x: p.x, y: p.y }; r.start = { t: performance.now(), x: p.x, y: p.y, travel: 0, size: hand.size }; r.active = true; return; }
    let dx = p.x - r._prev.x, dy = p.y - r._prev.y;
    r.start.travel += Math.hypot(dx, dy);
    r._prev = { x: p.x, y: p.y };
    // scale by hand size so a guest far from the screen still has authority
    const s = clamp(0.11 / Math.max(0.04, hand.size), 0.8, 2.2);
    if (Math.abs(dx) < GESTURE.rotateDeadzone) dx = 0;
    if (Math.abs(dy) < GESTURE.rotateDeadzone) dy = 0;
    r.dx = lerp(r.dx, dx * s, 0.85); r.dy = lerp(r.dy, dy * s, 0.85);
    r.active = true;
    this.intent.rotate.active = true; this.intent.rotate.dx = r.dx; this.intent.rotate.dy = r.dy;
  }

  // 🤏 tap: a quick pinch-and-release that barely moved is a click on the
  // spot where the fingers met. A held or travelling pinch is a rotation.
  _pinchReleased(hand, now) {
    const st = this.rotate.start; if (!st) return;
    this.rotate.start = null;
    const held = now - st.t;
    const travel = st.travel / Math.max(0.04, st.size);
    if (held < GESTURE.tapMaxMs && travel < GESTURE.tapMaxTravel) this.intent.click = { x: st.x, y: st.y };
  }

  _updatePoke(hand, now) {
    const it = this.intent, pk = this.poke;
    it.aiming = true;
    if (!pk.aimSince) pk.aimSince = now;
    const aimed = now - pk.aimSince;
    it.aimStable = aimed >= GESTURE.aimHoldMs;
    if (pk.locked || !it.aimStable) return;
    // POKE: a short forward push — the fingertip comes toward the camera
    // (depth decreases / apparent hand size grows) while xy stays put.
    const T = hand.trail; if (T.length < 4) return;
    // only motion that happened after the aim became steady can be a poke
    const t0 = Math.max(now - GESTURE.pokeWindowMs, pk.aimSince + GESTURE.aimHoldMs);
    let i0 = T.length - 1; while (i0 > 0 && T[i0].t > t0) i0--;
    const a = T[i0], b = T[T.length - 1];
    if (b.t - a.t < 90) return;
    const sizeGain = (b.size - a.size) / Math.max(1e-4, a.size);
    const depthPush = (a.tipZ - b.tipZ) / Math.max(0.02, hand.size);   // positive = toward camera
    const drift = Math.hypot(b.cx - a.cx, b.cy - a.cy) / Math.max(0.04, hand.size);
    if (drift < GESTURE.pokeMaxDrift && (sizeGain > GESTURE.pokeSizeGain || depthPush > GESTURE.pokeDepth)) {
      pk.locked = true;                       // one poke per point; re-arms when pointing is released
      it.poke = { x: a.cx, y: a.cy };         // where the finger was aimed before the push
    }
  }

  _updateWave(hand, now) {
    const w = this.wave, T = hand.trail;
    if (T.length < 5) return;
    // neutral (still hand) re-arms the detector after a wave
    const recent = T.filter((p) => now - p.t < 220);
    const vx = recent.length > 1 ? (recent[recent.length - 1].x - recent[0].x) / Math.max(1e-3, (recent[recent.length - 1].t - recent[0].t) / 1000) : 0;
    if (!w.armed && now > w.cooldownUntil) {
      if (Math.abs(vx) < 0.25) { if (!w.neutralSince) w.neutralSince = now; if (now - w.neutralSince > 180) { w.armed = true; w.neutralSince = 0; } }
      else w.neutralSince = 0;
    }
    if (!w.armed || now < w.cooldownUntil) return;
    // one comfortable horizontal sweep: enough travel, mostly horizontal,
    // consistent direction, not too slow and not required to be fast
    const win = T.filter((p) => now - p.t < GESTURE.waveWindowMs);
    if (win.length < 5) return;
    const a = win[0], b = win[win.length - 1];
    const dx = b.x - a.x, dy = b.y - a.y, dur = b.t - a.t;
    const minTravel = clamp(hand.size * 1.6, GESTURE.waveMinTravel, 0.3);
    if (Math.abs(dx) < minTravel || Math.abs(dy) > Math.abs(dx) * 0.6 || dur < 150) return;
    let same = 0, steps = 0;
    for (let i = 1; i < win.length; i++) { const s = win[i].x - win[i - 1].x; if (Math.abs(s) > 0.002) { steps++; if (Math.sign(s) === Math.sign(dx)) same++; } }
    if (steps < 3 || same / steps < 0.75) return;
    w.armed = false; w.cooldownUntil = now + GESTURE.waveCooldownMs; w.neutralSince = 0;
    hand.trail.length = 0;
    this.intent.wave = dx > 0 ? 1 : -1;     // mirrored: hand moves right on screen → next
  }

  // ✊ A fist that moves turns the stone (like pinch); a fist held still
  // for the hold time reveals the story. Any movement restarts the hold.
  _updateFist(hand, now) {
    const f = this.fist, p = hand.rawCentre;
    if (!f.prev) { f.prev = { x: p.x, y: p.y }; f.stillSince = now; return; }
    let dx = p.x - f.prev.x, dy = p.y - f.prev.y;
    f.prev = { x: p.x, y: p.y };
    const s = clamp(0.11 / Math.max(0.04, hand.size), 0.8, 2.2);
    if (Math.abs(dx) < GESTURE.rotateDeadzone) dx = 0;
    if (Math.abs(dy) < GESTURE.rotateDeadzone) dy = 0;
    const moving = dx !== 0 || dy !== 0;
    if (moving) {
      f.stillSince = now;
      this.rotate.dx = lerp(this.rotate.dx, dx * s, 0.85); this.rotate.dy = lerp(this.rotate.dy, dy * s, 0.85);
      this.intent.mode = "rotate"; this.intent.rotate.active = true; this.intent.rotate.dx = this.rotate.dx; this.intent.rotate.dy = this.rotate.dy;
      return;
    }
    this.rotate.dx *= 0.5; this.rotate.dy *= 0.5;
    if (f.fired) return;
    if (now - f.stillSince >= GESTURE.fistHoldMs) { f.fired = true; this.intent.fist = true; }
  }

  // ------------------------------------------------------- dev fallback
  // Mouse = pointing finger, click = poke, wheel = two-hand zoom,
  // hold G + move = pinch rotate, hold P + move = wave, hold F = fist.
  _bindPointer() {
    const p = this._pointer;
    const move = (e) => { const vp = viewport(); p.x = e.clientX / vp.w; p.y = e.clientY / vp.h; p.active = true; p.lastMove = performance.now(); };
    addEventListener("pointermove", move);
    // a click is a tap: it lands as a `click` intent on the next frame
    addEventListener("pointerdown", (e) => { move(e); p.down = true; p.clickPending = { x: p.x, y: p.y }; });
    addEventListener("pointerup", () => { p.down = false; });
    addEventListener("wheel", (e) => { if (this.wheelEnabled === false) return; p.wheel += e.deltaY; p.active = true; p.lastMove = performance.now(); }, { passive: true });
    addEventListener("keydown", (e) => { const map = { p: "palm", f: "fist", g: "pinch" }; const k = e.key.toLowerCase(); if (map[k]) { p.key = map[k]; p.active = true; p.lastMove = performance.now(); } });
    addEventListener("keyup", (e) => { if ("pfg".includes(e.key.toLowerCase())) p.key = null; });
  }
  _pointerFallback(now) {
    const p = this._pointer;
    const hand = this.hands.get("Pointer");
    // the mouse is a hand while it is moving, pressed, or a rehearsal key is held;
    // after a few seconds of stillness it steps back so the camera hand leads
    const active = p.active && (p.key || p.down || now - p.lastMove < 4000);
    if (!active) { if (hand.present) { hand.lastSeen = 0; } return; }
    const label = p.key || "point";
    const centre = { x: p.x, y: p.y };
    hand.rawCursor = centre; hand.rawCentre = centre; hand.size = 0.11; hand.pinchGap = label === "pinch" ? 0.1 : 1;
    if (!hand.present) { hand.present = true; hand.cursor = { ...centre }; hand.centre = { ...centre }; hand.trail.length = 0; }
    if (label !== hand.label) { hand.label = label; hand.labelSince = now; }
    hand.lastSeen = now;
    // click = poke: the trail shows a forward push while the button is down; wheel = zoom
    const size = p.down ? 0.16 : 0.11;
    hand.trail.push({ t: now, x: centre.x, y: centre.y, cx: centre.x, cy: centre.y, size, tipZ: p.down ? -0.06 : 0 });
    while (hand.trail.length && now - hand.trail[0].t > 1400) hand.trail.shift();
    if (p.wheel) { this.intent.wheelZoom = (this.intent.wheelZoom || 0) - p.wheel * 0.0015; p.wheel = 0; }
  }
}
