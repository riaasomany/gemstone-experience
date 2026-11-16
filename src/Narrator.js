// =========================================================================
//  Narrator.js — the voice of the installation.
//
//  Lines live in assets/voice/narration.json. For each key the narrator
//  plays assets/voice/<key>.mp3 when that clip exists (generate them with
//  tools/make-voice.py), otherwise it speaks the line with the browser's
//  speech voice — slow, low, and quiet. One line at a time; a new moment
//  fades the current line out rather than talking over it.
//
//  Browsers block sound until the page has had a user gesture. In the store,
//  launch Chrome with --autoplay-policy=no-user-gesture-required; during
//  rehearsal any click or key unlocks it. `?mute` silences the narrator.
// =========================================================================

export class Narrator {
  constructor({ root = "assets/voice/", muted = false } = {}) {
    this.root = root;
    this.muted = muted;
    this.lines = {};
    this.clips = new Map();       // key → HTMLAudioElement | null (null = no clip)
    this.current = null;          // { key, audio?, utterance? }
    this.unlocked = false;
    this.volume = 0.85;
    this.lastKey = null; this.lastAt = 0;
    this._unlock = () => { this.unlocked = true; this._resumeSpeech(); };
    addEventListener("pointerdown", this._unlock, { once: true });
    addEventListener("keydown", this._unlock, { once: true });
  }

  async load() {
    try { this.lines = await (await fetch(this.root + "narration.json")).json(); } catch (_) { this.lines = {}; }
    delete this.lines._notes;
    // clips.json (written by tools/make-voice.py) lists the clips that exist,
    // so playback never waits on a request and the console stays quiet
    let have = [];
    try { const r = await fetch(this.root + "clips.json"); if (r.ok) have = await r.json(); } catch (_) { /* no clips yet */ }
    for (const key of Object.keys(this.lines)) {
      if (have.includes(key)) { const a = new Audio(this.root + key + ".mp3"); a.preload = "auto"; a.volume = this.volume; this.clips.set(key, a); }
      else this.clips.set(key, null);
    }
    this.clipCount = [...this.clips.values()].filter(Boolean).length;
  }

  setMuted(m) { this.muted = m; if (m) this.stop(); }

  // Speak a moment. Repeats of the same key within 20 s are ignored so a
  // guest wandering back and forth is not lectured twice.
  say(key, { interrupt = true, delay = 0 } = {}) {
    if (this.muted) return;
    const text = this.lines[key]; if (!text) return;
    const now = performance.now();
    if (key === this.lastKey && now - this.lastAt < 20000) return;
    this.lastKey = key; this.lastAt = now;
    if (this.current && !interrupt) return;
    this.stop();
    const start = () => {
      const clip = this.clips.get(key);
      if (clip) this._playClip(key, clip);
      else this._speak(key, text);
    };
    if (delay > 0) this._pending = setTimeout(start, delay); else start();
  }

  stop() {
    clearTimeout(this._pending);
    const c = this.current; if (!c) return;
    this.current = null;
    if (c.audio) this._fadeOut(c.audio);
    if (c.utterance && "speechSynthesis" in window) speechSynthesis.cancel();
  }

  // --------------------------------------------------------------- clips
  _playClip(key, audio) {
    audio.currentTime = 0; audio.volume = this.volume;
    this.current = { key, audio };
    audio.onended = () => { if (this.current?.audio === audio) this.current = null; };
    audio.play().catch(() => { /* blocked until a gesture; the moment simply passes in silence */ });
  }
  _fadeOut(audio) {
    const step = () => { audio.volume = Math.max(0, audio.volume - 0.08); if (audio.volume > 0.01) setTimeout(step, 40); else { audio.pause(); audio.volume = this.volume; } };
    step();
  }

  // -------------------------------------------------------------- speech
  _pickVoice() {
    if (!("speechSynthesis" in window)) return null;
    const voices = speechSynthesis.getVoices();
    const prefer = ["Google UK English Female", "Daniel", "Serena", "Kate", "Samantha", "Google UK English Male", "Moira"];
    for (const name of prefer) { const v = voices.find((x) => x.name === name); if (v) return v; }
    return voices.find((v) => /^en(-|_)GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || voices[0] || null;
  }
  _speak(key, text) {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    const voice = this._pickVoice(); if (voice) u.voice = voice;
    u.rate = 0.86; u.pitch = 0.92; u.volume = this.volume;
    this.current = { key, utterance: u };
    u.onend = u.onerror = () => { if (this.current?.utterance === u) this.current = null; };
    speechSynthesis.speak(u);
  }
  _resumeSpeech() { if ("speechSynthesis" in window && speechSynthesis.paused) speechSynthesis.resume(); }
}
