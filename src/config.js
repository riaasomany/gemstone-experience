// =========================================================================
//  config.js — content, timing, gesture and quality tuning for the
//  gemstone installation. Nothing here touches the DOM or WebGL.
// =========================================================================

export const ASSET_ROOT = "assets/models/";

// The three supplied raw gemstone models. `env` is the dedicated cinematic
// presentation environment for each stone (haze tint, key light warmth,
// pool of light behind the object, particle tint).
export const GEMS = [
  {
    key: "amethyst",
    index: "01",
    name: "Amethyst",
    file: "amethyst.glb",
    month: "February",
    monthIndex: 1,
    traits: ["Clarity", "Calm"],
    tagline: "The stone of clarity",
    colour: 0x7a4bb0,
    colourName: "Violet to deep purple",
    origin: { place: "Minas Gerais", country: "Brazil", lat: -19.9, lon: -43.9 },
    mineral: "Quartz",
    formula: "SiO₂",
    system: "Trigonal",
    hardness: "7",
    rarity: "Abundant · prized for saturation",
    character: "Clarity, composure and quiet strength",
    ior: 1.55,
    dispersion: 0.013,
    // material dressing for the raw model
    raw: { roughness: 0.32, clearcoat: 0.55, clearcoatRoughness: 0.18, transmission: 0.0, thickness: 0.0, envIntensity: 1.35, normalScale: 0.9 },
    env: { haze: 0x161219, pool: 0x231c2f, key: 0xfff1e0, rim: 0xc9b8ff, particle: 0xd8c8ff, fog: 0x090810 },
    // orientation tweaks so the model presents its best face
    baseRotation: [0.1, 0.5, 0.0],
    baseScale: 1.0,
    panels: {
      origin: "From the geodes of Minas Gerais, Brazil, where volcanic rock cradles violet quartz.",
      composition: "A variety of quartz, its violet comes from traces of iron and the slow work of natural radiation.",
      birth: "A stone of clarity, composure and a steady mind.",
      jewellery: "From a raw geode to a jewel of quiet strength.",
    },
    originCrop: "22% 18%",
  },
  {
    key: "emerald",
    index: "02",
    name: "Emerald",
    file: "emerald.glb",
    month: "May",
    monthIndex: 4,
    traits: ["Renewal", "Wisdom"],
    tagline: "The stone of renewal",
    colour: 0x1f8a5a,
    colourName: "Verdant green · born of chromium",
    origin: { place: "Muzo", country: "Colombia", lat: 5.53, lon: -74.1 },
    mineral: "Beryl",
    formula: "Be₃Al₂Si₆O₁₈",
    system: "Hexagonal",
    hardness: "7.5 – 8",
    rarity: "Rarer than diamond in fine grades",
    character: "Growth, patience and renewal",
    ior: 1.58,
    dispersion: 0.014,
    raw: { roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.25, transmission: 0.0, thickness: 0.5, envIntensity: 1.3, normalScale: 1.0 },
    env: { haze: 0x0e1512, pool: 0x12271e, key: 0xfff4e6, rim: 0xb8ffd8, particle: 0xc8f0dc, fog: 0x070a09 },
    baseRotation: [0.0, 0.3, 0.0],
    baseScale: 1.0,
    panels: {
      origin: "From the lush mountains of Colombia, where time and nature create wonders.",
      composition: "A variety of beryl, its green colour comes from trace amounts of chromium and sometimes vanadium.",
      birth: "A stone of renewal, growth and new beginnings.",
      jewellery: "From a rare crystal to a timeless piece of art.",
    },
    originCrop: "72% 22%",
  },
  {
    key: "ruby",
    index: "03",
    name: "Ruby",
    file: "ruby.glb",
    month: "July",
    monthIndex: 6,
    traits: ["Passion", "Courage"],
    tagline: "The stone of passion",
    colour: 0xa8122e,
    colourName: "Pigeon's blood red",
    origin: { place: "Mogok", country: "Myanmar", lat: 22.92, lon: 96.5 },
    mineral: "Corundum",
    formula: "Al₂O₃",
    system: "Trigonal",
    hardness: "9",
    rarity: "Among the rarest of all coloured stones",
    character: "Passion, vitality and courage",
    ior: 1.77,
    dispersion: 0.018,
    raw: { roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.22, transmission: 0.0, thickness: 0.5, envIntensity: 1.3, normalScale: 1.0 },
    env: { haze: 0x170f11, pool: 0x2c1017, key: 0xffefdc, rim: 0xffc8c8, particle: 0xffd8d0, fog: 0x0b0708 },
    baseRotation: [0.15, 0.2, 0.0],
    baseScale: 1.0,
    panels: {
      origin: "From the Mogok valley of Myanmar, where marble gives up the finest red on earth.",
      composition: "A variety of corundum, its red comes from traces of chromium held in the crystal.",
      birth: "A stone of passion, vitality and courage.",
      jewellery: "From rough crystal to a jewel of fire.",
    },
    originCrop: "90% 30%",
  },
];

export const GEM_BY_KEY = Object.fromEntries(GEMS.map((g) => [g.key, g]));

// Twelve birthstones for the circular month dial. Stones without a raw
// model are shown as a procedurally cut, physically based gemstone.
export const BIRTHSTONES = [
  { month: "January",   name: "Garnet",     colour: 0x7a1b2e, ior: 1.79, tagline: "The stone of constancy",   gem: null },
  { month: "February",  name: "Amethyst",   colour: 0x7a4bb0, ior: 1.55, tagline: "The stone of clarity",     gem: "amethyst" },
  { month: "March",     name: "Aquamarine", colour: 0x6fb7d6, ior: 1.58, tagline: "The stone of serenity",    gem: null },
  { month: "April",     name: "Diamond",    colour: 0xf2f2f5, ior: 2.42, tagline: "The stone of light",       gem: null, dispersion: 0.044 },
  { month: "May",       name: "Emerald",    colour: 0x1f8a5a, ior: 1.58, tagline: "The stone of renewal",     gem: "emerald" },
  { month: "June",      name: "Alexandrite",colour: 0x5f7f6a, ior: 1.75, tagline: "The stone of two lights",  gem: null },
  { month: "July",      name: "Ruby",       colour: 0xa8122e, ior: 1.77, tagline: "The stone of passion",     gem: "ruby" },
  { month: "August",    name: "Peridot",    colour: 0x9bb83c, ior: 1.65, tagline: "The stone of the sun",     gem: null },
  { month: "September", name: "Sapphire",   colour: 0x1e3f9a, ior: 1.77, tagline: "The stone of wisdom",      gem: null },
  { month: "October",   name: "Tourmaline", colour: 0xd66a9c, ior: 1.64, tagline: "The stone of spectrum",    gem: null },
  { month: "November",  name: "Citrine",    colour: 0xd9a23a, ior: 1.55, tagline: "The stone of warmth",      gem: null },
  { month: "December",  name: "Tanzanite",  colour: 0x3f4fb8, ior: 1.70, tagline: "The stone of transformation", gem: null },
];

// "Find your stone" — six qualities, each resolving to a stone.
export const QUALITIES = [
  { key: "passion",    label: "Passion",    stone: "Ruby",      gem: "ruby",     colour: 0xa8122e, ior: 1.77, line: "For those who burn quietly and brightly" },
  { key: "calm",       label: "Calm",       stone: "Amethyst",  gem: "amethyst", colour: 0x7a4bb0, ior: 1.55, line: "For a mind that keeps its stillness" },
  { key: "power",      label: "Power",      stone: "Sapphire",  gem: null,       colour: 0x1e3f9a, ior: 1.77, line: "For a will that does not waver" },
  { key: "love",       label: "Love",       stone: "Garnet",    gem: null,       colour: 0x7a1b2e, ior: 1.79, line: "For devotion that outlasts seasons" },
  { key: "creativity", label: "Creativity", stone: "Citrine",   gem: null,       colour: 0xd9a23a, ior: 1.55, line: "For the light that makes new things" },
  { key: "protection", label: "Protection", stone: "Emerald",   gem: "emerald",  colour: 0x1f8a5a, ior: 1.58, line: "For those who keep what matters safe" },
];

// Information anchors that float in space around the hero gemstone.
// `dir` is a direction in the gem's local frame; the anchor sits at
// dir × distance. Pointing at one and dwelling opens that journey.
export const INFO_ANCHORS = [
  { key: "origin",     label: "Origin",      dir: [-1.0, 0.55, 0.2] },
  { key: "birthstone", label: "Birth Month", dir: [1.0, 0.6, 0.2] },
  { key: "character",  label: "Character",   dir: [-1.05, -0.45, 0.2] },
  { key: "jewellery",  label: "Jewellery",   dir: [1.05, -0.5, 0.2] },
];

export const TIMING = {
  attractLoop: 9000,          // ms per attract headline
  attractReturn: 45000,       // ms without a hand before returning to attract
  presentIdleDwell: 60000,    // ms without gestures before attract, while presenting
  storyBeat: 4200,            // ms per storytelling beat
  originBeat: 4600,
  qualityRevealHold: 14000,
  jewelleryHold: 30000,
};

export const GESTURE = {
  detectHz: 30,          // MediaPipe cadence
  stableFrames: 3,       // rolling history for the label vote (2 of 3 frames ≈ 70 ms at 30 Hz)
  cursorSmooth: 0.6,     // pointer low-pass (light — the hand should feel immediate)
  // pinch hysteresis (thumb–index gap relative to palm width)
  pinchOn: 0.32,
  pinchOff: 0.5,
  // rotation: hand travel → angular velocity
  rotateDirect: 4.8,     // radians per normalized screen width, applied immediately
  rotateGain: 1.6,       // extra momentum that carries on after the hand stops
  rotateDeadzone: 0.0025,
  // point → poke
  aimHoldMs: 200,        // pointing must be steady before a poke can count
  pokeWindowMs: 280,     // the push happens within this window
  pokeSizeGain: 0.13,    // apparent hand size grows ≥ 13 % …
  pokeDepth: 0.35,       // … or the fingertip depth drops ≥ 35 % of hand size
  pokeMaxDrift: 0.55,    // while the fingertip barely moves sideways (× hand size)
  // pinch tap (a click): quick close-and-release without travel
  tapMaxMs: 450,
  tapMaxTravel: 0.45,    // × hand size
  // wave
  waveWindowMs: 900,
  waveMinTravel: 0.09,   // normalized frame width, scaled up for near hands
  waveCooldownMs: 1000,
  // fist
  fistHoldMs: 600,
  // two-hand zoom
  zoomGain: 2.6,         // hand-distance delta → zoom (0..1)
};

// Quality tiers. `maxPixels` caps the drawing buffer (width × height after
// the pixel ratio) so a 4K wall never renders more than a ~2.5-megapixel
// frame; the ratio is reduced to fit. The experience starts on `medium`
// and climbs to `high` only after the frame rate proves it can.
export const QUALITY_TIERS = {
  high:   { pixelRatio: 1.5,  maxPixels: 2.6e6, bloom: true,  shadow: 1536, transmission: true,  particles: 170, msaa: 4 },
  medium: { pixelRatio: 1.25, maxPixels: 2.1e6, bloom: true,  shadow: 1024, transmission: true,  particles: 120, msaa: 2 },
  low:    { pixelRatio: 1.0,  maxPixels: 1.4e6, bloom: false, shadow: 512,  transmission: false, particles: 60,  msaa: 0 },
};

// Development conveniences. Keyboard/mouse mirror the hand gestures so the
// installation can be rehearsed without a camera.
export const DEV = {
  pointerFallback: true,
  showDebug: new URLSearchParams(location.search).has("debug"),
};

// Explore mode — scrollytelling through the collection (Lenis). One beat per
// viewport of scroll; each beat rests, and scroll scrubs the liquid dissolve
// between them. States are the same moments the gestures reach.
export const EXPLORE = {
  beats: [
    { state: "attract", label: "The collection" },
    { gem: "amethyst", state: "present", label: "Amethyst" },
    { gem: "amethyst", state: "story", label: "Amethyst · raw to polished" },
    { gem: "emerald", state: "present", label: "Emerald" },
    { gem: "emerald", state: "story", label: "Emerald · raw to polished" },
    { gem: "ruby", state: "present", label: "Ruby" },
    { gem: "ruby", state: "story", label: "Ruby · raw to polished" },
  ],
};

// Motion defaults for cuts + Explore. Live-tunable in Theatre Studio
// (?studio); an exported assets/theatre-state.json overrides them.
export const MOTION = {
  cutDuration: 1.6,   // seconds per timed liquid cut
  distortion: 0.55,   // turbulence of the liquid front
  edgeGlow: 1,        // luminous seam strength
  split: 1,           // chromatic split while cutting
  hold: 0.22,         // Explore: fraction of each scroll span resting on the beat
  scrollSpin: 1,      // Explore: how much scroll turns the stone
};
