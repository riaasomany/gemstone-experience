// =========================================================================
//  story.js — THE RUBY JOURNEY. Content + choreography, no engine code.
//
//  The Figma frames are storyboards: what the camera sees at points along
//  one continuous journey. Each KEY below is one of those frames. Scroll is
//  the master timeline; between two keys every channel interpolates, and
//  the camera physically travels (descends / ascends) between environments.
//
//    CRYSTAL WORLD ─▶ enter ruby ─▶ underground ─▶ origin (corundum)
//      ─▶ formation ─▶ raw ruby ─▶ character ─▶ origins ─▶ emergence
//      ─▶ Qween standard ─▶ transformation ─▶ refined ─▶ CRYSTAL WORLD
//
//  Units
//    design px   positions / sizes in the 1440 × 1024 Figma frame
//    set Y       environments stack on a vertical spine, in plate heights
//    scroll      `dur` (the move into a key) and `hold` (rest on it) are in
//                viewports of scroll
//
//  Channels carry forward from key to key, so each key lists only what
//  changes. Text channels t.* read 0 = not yet shown, 1 = shown, 2 = gone:
//  every reveal is a pure function of scroll, so scrolling back rewinds it.
//  `win` staggers a channel inside its transition ([start, end] of 0..1);
//  `pulse` adds a bell-shaped peak at [centre, width] (flashes, heat).
// =========================================================================

const A = "assets/ruby/";

export const ASSETS = {
  plates: {
    hero: A + "env-hero.webp", entry: A + "env-entry.webp", origin: A + "env-origin.webp",
    formation: A + "env-formation.webp", chamber: A + "env-chamber.webp",
    // the Standard → Transformation frames use the red chamber's image in Figma
    // (the ENV_05 master is a hazier render of it with no crystal walls)
    upper: A + "env-chamber.webp",
    stage: A + "env-stage.webp",
  },
  // the protagonist's forms, in order: the stone grows from clear corundum
  // to rough ruby (shared silhouette → a chromium bloom, never a swap)
  forms: [A + "stone-corundum.webp", A + "stone-bloom1.webp", A + "stone-bloom2.webp", A + "stone-rough.webp", A + "stone-shatter.webp"],
  formAspect: [0.5064, 0.4971, 0.5071, 0.5136, 0.9143],
  polished: A + "stone-polished.webp", polishedAspect: 0.7844,
  gems: {
    amethyst: [A + "gem-amethyst.webp", 0.9946], emerald: [A + "gem-emerald.webp", 0.7356], ruby: [A + "gem-ruby.webp", 0.7844],
    aquamarine: [A + "gem-aquamarine.webp", 0.6736], sapphire: [A + "gem-sapphire.webp", 1.0235],
  },
  map: A + "map.webp", mapLines: A + "map-lines.webp",
};

// Where the visible stone sits in each storyboard (centre x, centre y,
// height of the stone itself), measured from the Figma layers by
// tools/prep-ruby-assets.py. One deliberate change: Figma sits the Character
// stone at y 750 (on the floor); it is raised to 620.8 so it holds the height
// of "Ruby is formed" while it turns.
export const SLOTS = {
  "hero.amethyst": [198.2, 626.8, 123.1], "hero.emerald": [439.6, 614.3, 152.5], "hero.ruby": [715.3, 583.2, 197.0],
  "hero.aquamarine": [966.4, 609.1, 171.7], "hero.sapphire": [1209.1, 620.7, 133.2],
  "sel.ruby": [723.4, 531.6, 233.7], "sel.aquamarine": [966.5, 642.9, 108.6], "sel.emerald": [440.3, 640.3, 104.6],
  "sel.sapphire": [1209.1, 646.0, 95.4], "sel.amethyst": [198.1, 650.1, 79.7],
  "fall.mid": [720.0, 560.0, 250.0],      // where the falling ruby softens behind the RUBY title
  "origin.corundum": [719.5, 621.8, 530.2], "form.bloom1": [707.7, 620.5, 540.7], "form.bloom2": [707.9, 619.5, 553.4],
  "form.rough": [704.1, 620.4, 557.5], character: [640.6, 620.8, 523.0], "origins.parked": [707.9, 794.1, 219.5],
  standard: [704.3, 603.1, 591.2], "standard.pct": [850.0, 600.0, 591.0], shatter: [714.4, 552.1, 636.4],
  "shatter.cut": [707.5, 561.2, 456.2], refined: [962.5, 541.2, 456.2],
  // the polished ruby in the Qween standard frames (it now arrives before them):
  // centred under THE STANDARD; then right of the 4 %, its crown over the seal
  // (standing ON the cave floor: the stone's base at ≈ y 880, where the rough
  // stone stands in the Figma frames)
  "standard.core": [720.0, 653.0, 440.0], "stamped.core": [850.0, 658.0, 430.0],
};

// hero collection, left → right as on the pedestals
export const GEMS = [
  { key: "amethyst", name: "Amethyst" }, { key: "emerald", name: "Emerald" }, { key: "ruby", name: "Ruby", live: true },
  { key: "aquamarine", name: "Aquamarine" }, { key: "sapphire", name: "Sapphire" },
];

// Find my birthstone (hero): month → stone. `gem` = the stone on a pedestal
// here (its story, when live, is entered straight from the choice)
export const BIRTHSTONES = [
  { m: "January", stone: "Garnet" }, { m: "February", stone: "Amethyst", gem: "amethyst" },
  { m: "March", stone: "Aquamarine", gem: "aquamarine" }, { m: "April", stone: "Diamond" },
  { m: "May", stone: "Emerald", gem: "emerald" }, { m: "June", stone: "Pearl & Alexandrite" },
  { m: "July", stone: "Ruby", gem: "ruby" }, { m: "August", stone: "Peridot" },
  { m: "September", stone: "Sapphire", gem: "sapphire" }, { m: "October", stone: "Opal & Tourmaline" },
  { m: "November", stone: "Topaz & Citrine" }, { m: "December", stone: "Tanzanite & Turquoise" },
];

// Environments on the vertical spine (Y in plate heights; up is positive).
// The surface is at 0; everything underground is ONE cave at -1 — its looks
// (below) morph into each other in place while the red rises with the
// story, so the background stays the same world. Each is only drawn while
// the camera is at or moving to it.
export const SETS = {
  hero: { plate: "hero", y: 0, frame: true },   // frame-exact in Figma: the pedestals line up with the stones
  entry: { plate: "entry", y: -1 },       // the first chamber below the surface
  origin: { plate: "origin", y: -1 },     // the deepest point: where corundum forms
  formation: { plate: "formation", y: -1 },
  chamber: { plate: "chamber", y: -1 },
  upper: { plate: "upper", y: -1 },
  stage: { plate: "stage", y: -1 },        // shares the upper chamber's height: its floor is polished in place
  hero2: { plate: "hero", y: 0, frame: true },         // back at the surface
};

const S = (name) => { const [cx, cy, h] = SLOTS[name]; return { "stone.cx": cx, "stone.cy": cy, "stone.h": h }; };
const C = (name) => { const [cx, cy, h] = SLOTS[name]; return { "core.cx": cx, "core.cy": cy, "core.h": h }; };

// Moves between environments are the liquid cross-dissolve, rising from below
// going down and pouring from above going up, its seam lit in `seam`. Between
// places at different heights (surface ↔ cave) the camera also travels
// (`travel` scales how far); inside the cave the change happens in place.
export const KEYS = [
  { id: "hero", label: "The world of gemstones", set: "hero", gemsOn: "hero", hold: 0.7, v: {
    "cam.y": 0, "cam.zoom": 1, grad: 0, tint: "#ffffff", heat: 0, red: 0, veil: 0, dust: 0.22, dustColor: "#fff1dc", floor: 0,
    "op.hero": 1, "op.entry": 0.7, "op.origin": 0.9, "op.formation": 1, "op.chamber": 0.5, "op.upper": 1, "op.stage": 1, "op.hero2": 1,
    "reveal.stage": 0,
    "gems.sel": 0, "gems.dim": 0, "gems.ruby": 1, "gems.op": 1, "gems.glow": 0,
    ...S("origin.corundum"), "stone.cy": 1700, "stone.op": 0, "stone.form": 0, "stone.crack": 0, "stone.shatter": 0,
    "stone.glint": 0, "stone.turn": 0, "stone.glow": 0, "stone.tilt": 0, "stone.assemble": 0,
    ...C("refined"), "core.op": 0, "core.flash": 0, "core.ground": 0,
    "map.op": 0, "map.z": 0, "map.draw": 0, "map.fill": 0, routes: 0, seal: 0, callouts: 0, fall: 0, o2: 0,
    "t.hero": 1, "t.foot": 1, "t.ruby": 0, "t.rubySub": 0,
    "t.corundum": 0, "t.forged": 0, "t.heat": 0, "t.formed": 0, "t.character": 0, "t.origins": 0,
    "t.standard": 0, "t.pct": 0, "t.refined": 0, "t.jewellery": 0,
  } },

  // A + B — choosing the ruby IS the transition: in one move the ruby rises
  // and grows while the others step back and the title leaves, and straight
  // on from that the descent from ground level — the Crystal World sinks away
  // overhead and pushes in as the world beneath rises through it on the
  // liquid front, in a dreamy veil of light (`lead`: the dissolve starts once
  // the stone has risen; `travel` scales the drift; Theatre "Liquid"). As the
  // cave arrives the RUBY header rises in over it. `pass`: auto-play glides
  // through without resting here.
  // (The ruby's FALL into its world — FallFX.js — is built but switched off:
  // to bring it back, add `fall: true` + lead 0.42, dur 3.0 and `fall: 1` to
  // this key, as in the README.)
  // (the chosen ruby FALLS — FallFX.updateDrop, `fall` 0 → 1 here: it sinks
  // with the dreamy descent to the middle of the cave and softens — blurred,
  // translucent — as the RUBY title and its line arrive over it; the
  // corundum key carries on the fall, 1 → 2, where it becomes the corundum)
  { id: "descent", label: "Ruby", set: "entry", move: "down", travel: 2.6, lead: 0.22, pass: true, seam: "#ffe2c4", dur: 3.8, hold: 0.15, pulse: { veil: [0.6, 0.24] }, v: {
    red: 0.05,
    "cam.y": -1, "cam.zoom": 1, "op.hero": 0.5, "gems.sel": 1, "gems.dim": 1, "gems.glow": 1, tint: "#ffffff",
    "t.hero": 2, "t.foot": 2, "t.ruby": 1, dust: 0.45, dustColor: "#ffcf9e", fall: 1,
  }, win: { "gems.sel": [0, 0.18], "gems.dim": [0, 0.25], "gems.glow": [0, 0.18], "op.hero": [0, 0.3], "t.hero": [0, 0.16], "t.foot": [0, 0.15], "cam.y": [0.2, 1], "t.ruby": [0.72, 1] } },

  // …and only once we have arrived underground does its line type itself
  // out, letter by letter, as the guest keeps scrolling
  { id: "rubyline", label: "The stone of passion", set: "entry", dur: 1.5, hold: 0.7, v: { "t.rubySub": 1 } },

  // C — deeper, to the origin: the shards of the upper chamber stream past,
  // a layer of rock closes and opens, and the corundum is found in the dark
  // …once the text is read: the ruby comes back into focus and plunges on
  // through the next dissolve; where it lands, the corundum's crystal shards
  // fly in and close over it, seams glowing as they meet, and the ruby sinks
  // into the heart of the sealed clear crystal — the stone back at its origin
  // (fall 1 → 2, stone.assemble 0 → 1: the transformation, in reverse)
  { id: "corundum", label: "Corundum", set: "origin", move: "down", seam: "#e9dccb", dur: 3.6, hold: 0.8, oneScroll: 4.2, v: {
    red: 0,
    "cam.y": -1, "t.ruby": 2, "t.rubySub": 2, "gems.ruby": 0, ...S("origin.corundum"), "stone.op": 1, "t.corundum": 1, dust: 0.5, dustColor: "#e9dccb", fall: 2, "stone.assemble": 1,
  }, win: { "t.ruby": [0, 0.25], "t.rubySub": [0, 0.2], "stone.cx": [0, 0.01], "stone.cy": [0, 0.01], "stone.h": [0, 0.01], "stone.op": [0.3, 0.44], "stone.assemble": [0.36, 0.88], "t.corundum": [0.8, 1] } },

  // D — the deepest point turns: the camera begins to rise through heat;
  // chromium blooms from the stone's core outward
  { id: "forged", label: "Forged", set: "formation", move: "up", seam: "#ff8a6a", dur: 2.0, hold: 0.6, v: {
    red: 0.3,
    "cam.y": -1, ...S("form.bloom1"), "stone.form": 1, "stone.glow": 0.35, heat: 0.35, "t.corundum": 2, "t.forged": 1,
    tint: "#fff0ec", dustColor: "#ffb7a3",
  }, win: { "t.corundum": [0, 0.3], "stone.form": [0.3, 1], "t.forged": [0.65, 1] }, pulse: { heat: [0.5, 0.3] } },

  { id: "heat", label: "Heat and pressure", set: "formation", dur: 1.3, hold: 0.6, v: {
    red: 0.48,
    "op.formation": 0.9, ...S("form.bloom2"), "stone.form": 2, "stone.glow": 0.55, heat: 0.9, "cam.zoom": 1.03,
    "t.forged": 2, "t.heat": 1, dust: 0.62,
  }, win: { "t.forged": [0, 0.35], "t.heat": [0.5, 1] } },

  // the rough ruby: the chromium fills the crystal (no glint — the colour is the reveal)
  { id: "formed", label: "Ruby is formed", set: "formation", dur: 1.3, hold: 0.8, v: {
    red: 0.62,
    "op.formation": 0.7, ...S("form.rough"), "stone.form": 3, "stone.glow": 0.7, heat: 0, "cam.zoom": 1.05,
    "t.heat": 2, "t.formed": 1,
  }, win: { "t.heat": [0, 0.35], "stone.form": [0, 0.7], "t.formed": [0.5, 1] } },

  // E — rising into the red chamber; the camera orbits in and the stone's
  // character is annotated
  { id: "character", label: "Character", set: "chamber", move: "up", seam: "#ff5a6e", dur: 2.0, hold: 1.0, v: {
    red: 0.7,
    "cam.y": -1, "cam.zoom": 1, ...S("character"), "stone.turn": 1, "stone.glow": 0.5, heat: 0, "t.formed": 2, "t.character": 1, callouts: 1,
    dust: 0.45, dustColor: "#ffc2b5",
  }, win: { "t.formed": [0, 0.3], "stone.turn": [0.25, 0.95], "t.character": [0.55, 1], callouts: [0.6, 1] } },

  // F — ORIGINS, "the earth within" (src/origins/OriginsV2.js): one channel,
  // o2 (0 → 1), drives seven beats. The ruby first takes the centre of the
  // cave; then the cave opens around it, the camera pulls back over red veins
  // that become contours, the continents rise as relief, the five origins
  // are explored (Africa, then Asia), the relief sinks back, and the camera
  // returns to the same ruby as the cave closes. The journey's cave keeps
  // rendering underneath (it is the backdrop at both ends).
  { id: "origins", label: "Origins", set: "chamber", dur: 1.4, hold: 0.3, v: {
    "t.character": 2, callouts: 2, ...S("standard"), "stone.glow": 0.45, o2: 0,
  }, win: { "t.character": [0, 0.3], callouts: [0, 0.3], "stone.cx": [0.15, 1], "stone.cy": [0.15, 1], "stone.h": [0.15, 1] } },
  { id: "o2-open", label: "The earth within", set: "chamber", dur: 2.2, hold: 0.3, v: { o2: 0.25 } },
  { id: "o2-rise", label: "", set: "chamber", dur: 1.6, hold: 0.3, v: { o2: 0.38 } },
  // (with the world in view, the cave behind it takes on the next frames' light)
  { id: "o2-world", label: "Where ruby is found", set: "chamber", dur: 1.4, hold: 0.9, v: {
    o2: 0.48, "op.chamber": 1, grad: 0, red: 0.8, dust: 0.5, dustColor: "#ffd2c2",
  } },
  { id: "o2-africa", label: "Africa", set: "chamber", dur: 1.8, hold: 1.0, v: { o2: 0.64 } },
  { id: "o2-asia", label: "Asia", set: "chamber", dur: 1.8, hold: 1.0, v: { o2: 0.79 } },
  { id: "o2-sink", label: "", set: "chamber", dur: 1.4, hold: 0.2, v: { o2: 0.9 } },
  { id: "o2-return", label: "", set: "chamber", dur: 1.8, hold: 0.4, v: { o2: 1 } },

  // H — the hero transformation, in 3D on the corundum model: cleavage planes
  // glow, the stone breaks along them, its fragments part and the polished
  // ruby emerges from inside (stone.shatter 0.35 = open, the ruby revealed)
  { id: "shatter", label: "Transformation", set: "upper", dur: 2.4, hold: 0.6, v: {
    red: 0.92,
    ...S("shatter"), "stone.form": 4, "stone.crack": 1, "stone.shatter": 0.35, "stone.glow": 0.8,
    ...C("shatter.cut"), "core.op": 1,
  }, win: { "stone.crack": [0.1, 0.5], "stone.form": [0.48, 0.58], "stone.shatter": [0.55, 1], "core.op": [0.52, 0.8] },
     pulse: { "core.flash": [0.56, 0.12] } },

  // the Qween standard — met by the POLISHED ruby: the last fragments drift
  // away and it settles under the title
  { id: "standard", label: "The Qween standard", set: "upper", dur: 1.8, hold: 0.4, v: {
    red: 0.86,
    // …and it comes down to stand on the floor (core.ground: its contact shadow, no float)
    "stone.shatter": 1, "stone.op": 0, "stone.glow": 0, ...C("standard.core"), "core.ground": 1,
  }, win: { "stone.shatter": [0, 0.7], "stone.op": [0.15, 0.7], "core.cx": [0.2, 0.9], "core.cy": [0.2, 0.9], "core.h": [0.2, 0.9], "core.ground": [0.55, 0.95] } },

  { id: "standard2", label: "", set: "upper", dur: 1.1, hold: 0.6, v: { "t.standard": 1 } },

  // Figma 51812:1847 "Stamped Sealed": the ruby moves right; the seal is
  // stamped BEHIND it, then keeps slowly turning
  { id: "stamped", label: "Four percent", set: "upper", dur: 1.6, hold: 1.1, v: {
    ...C("stamped.core"), "t.standard": 2, "t.pct": 1, seal: 1,
  }, win: { "t.standard": [0, 0.3], "t.pct": [0.2, 0.7], seal: [0.7, 1] } },

  // I — the cave floor becomes polished stone; warm light, the finished ruby
  { id: "refined", label: "Refined", set: "stage", also: "upper", dur: 2.2, hold: 1.0, v: {
    red: 0.35,
    "reveal.stage": 1, ...C("refined"), floor: 1, "t.refined": 1, "t.pct": 2, seal: 2, "core.ground": 0,   // (on the polished floor its reflection grounds it)
    tint: "#fff1e2", dust: 0.35, dustColor: "#ffe0b8",
  }, win: { "t.pct": [0, 0.25], seal: [0, 0.25], "reveal.stage": [0.15, 0.85], "core.cx": [0.1, 0.8], "core.cy": [0.1, 0.8], "core.h": [0.1, 0.8], "core.ground": [0.05, 0.4], "t.refined": [0.55, 1] } },

  // the ruby in Qween jewellery: the stone stays where it rests; its title
  // gives way to four pieces set with ruby and a way into the collection
  // (each piece → its page, the button → the ruby listing, both in a new tab)
  { id: "jewellery", label: "Ruby in jewellery", set: "stage", dur: 1.4, hold: 1.8, v: {
    "t.refined": 2, "t.jewellery": 1,
    // the ruby makes room: smaller, to the right of the header + cards, level
    // with the cards (css .jr-shop: the two centred on the frame as one group)
    "core.cx": 1135, "core.cy": 526.5, "core.h": 390,
  }, win: { "t.refined": [0, 0.4], "t.jewellery": [0.3, 1], "core.cx": [0, 0.8], "core.cy": [0, 0.8], "core.h": [0, 0.8] } },

  // J — back up out of the ground with the finished stone: the daylight pours
  // in from above, the ruby lands on its pedestal, the world waits for the
  // next stone
  { id: "return", label: "Back to the surface", set: "hero2", gemsOn: "hero2", move: "up", travel: 2.6, seam: "#fff1dc", dur: 2.6, hold: 1.2, pulse: { veil: [0.5, 0.28] }, v: {
    red: 0,
    "cam.y": 0, ...C("hero.ruby"), "t.jewellery": 2, floor: 0, grad: 0, tint: "#ffffff", dust: 0.22, dustColor: "#fff1dc",
    "gems.sel": 0, "gems.dim": 0, "gems.glow": 0, "gems.ruby": 0,
    "t.hero": 1, "t.foot": 1, fall: 0,
  }, win: { "t.jewellery": [0, 0.3], "core.cy": [0.1, 1], "t.hero": [0.6, 1], "t.foot": [0.8, 1], fall: [0, 0.01] } },
];

// Editorial copy (Figma). One copy fix against the file: CORRUNDUM →
// CORUNDUM. (The file's VIETNAM route ended on a Sri Lanka pin; our own pin
// now sits in Vietnam — see origins.places.)
export const COPY = {
  heroLead: "THE WORLD OF", heroWord: "GEMSTONES", heroSub: "DISCOVER WHAT LIES WITHIN",
  ruby: "RUBY", rubySub: ["The stone of passion and vitality; ", "a fire that never dims"],
  foot: "CHOOSE A STONE TO ENTER THE EXPERIENCE", soon: "Coming soon",
  birth: { open: "Find my birthstone", ask: "When were you born?", enter: "Entering its story", soon: "Its story is coming soon" },
  corundum: { before: "Before there is", red: "Red,", begins: "RUBY begins in", word: "CORUNDUM" },
  forged: "FORGED BELOW THE SURFACE,", heat: "UNDER IMMENSE HEAT, PRESSURE AND TIME",
  formed: { script: "Ruby", rest: "is formed", line: "Chromium gives corundum its unmistakable ruby colour" },
  character: {
    lead: "THE CHARACTER OF", word: "RUBY",
    // the file repeats COLOUR SPECTRUM on two callouts; kept as designed
    callouts: [
      // (boxes + labels raised 130 with the stone, so they still mark the same features)
      { box: [584, 224, 144], at: [132, 264], align: "right", head: "COLOUR SPECTRUM", line: "Deep red to vivid pinkish-red tones" },
      { box: [829, 443, 104], at: [955, 463], align: "left", head: "JULY BIRTHSTONE", line: "Associated with vitality, courage and protection" },
      { box: [626, 597, 80], at: [174, 605], align: "right", head: "COLOUR SPECTRUM", line: "from deep red to vivid pinkish-red tones" },
    ],
  },
  origins: {
    title: "ORIGINS", line: "Ruby is found across distinct geological regions of the world.",
    // route = the Figma vector's box, re-fitted so the line starts at the centre
    // of our (smaller) pin and still ends on its stone; from = which end
    // touches the pin (the route is drawn outward from it); stone = sprite box;
    // pin = where our own map pin sits (design px — the Figma pins' centres;
    // they are painted out of the map image by tools/clean-map-pins.py)
    places: [
      { key: "mozambique", pin: [784.9, 660.8], name: "MOZAMBIQUE", line: "Rich, saturated reds with remarkable depth", label: [34, 586, 277, "center"],
        route: [234.8, 513.4, 550.2, 148.4], from: "right", stone: [118, 474, 109, 100], img: "origin-mozambique.webp" },
      // Vietnam: the pin on Luc Yen (22.1° N 104.8° E), its ruby country; the
      // Figma route (drawn to Sri Lanka) is stretched to reach it
      { key: "vietnam", pin: [1049.8, 520.1], name: "VIETNAM", line: "Bright red tones often touched with a hint of pink", label: [879, 147, 277, "left"],
        route: [821.9, 225.2, 229.5, 294.9], from: "bottom-right", stone: [762, 117, 109, 100], img: "origin-vietnam.webp", screen: true },
      { key: "myanmar", pin: [1018.5, 516.4], name: "MYANMAR", line: "Vivid crimson tones prized for<br>their exceptional richness.", label: [1218, 502, 0, "center"],
        route: [1011.9, 430.1, 273.8, 92.9], from: "left", stone: [1282, 390, 92, 100], img: "origin-pear.webp" },
      { key: "tanzania", pin: [793.1, 607.5], name: "TANZANIA", line: "Lively reds with a softer, brighter character", label: [1033, 869, 277, "left"],
        route: [792.8, 603.0, 192.6, 208.4], from: "top", stone: [924, 843, 109, 100], img: "origin-tanzania.webp" },
      // "elongated" describes the stone's shape more than its colour; kept as designed
      { key: "madagascar", pin: [830.6, 677.6], name: "MADAGASCAR", line: "Darker wine-red, elongated and moodier", label: [163, 891, 277, "center"],
        route: [367.5, 676.9, 463.9, 155.1], from: "right", stone: [267, 775, 83, 100], img: "origin-madagascar.webp" },
    ],
  },
  standard: { the: "THE", word: "STANDARD", line: "Where rarity meets discernment" },
  pct: { lines: ["of rough gemstones meet", "QWEEN’s Premium Selection."] },
  refined: { title: "THE RUBY, REFINED", line: "Cut and polished to reveal its depth, fire and brilliance." },
  jewellery: { title: "RUBY, IN JEWELLERY", line: "Pieces from the Qween collection, set with ruby.", cta: "SEE RUBY IN JEWELLERY" },
};

// ---- Ruby in jewellery (the frame after "The Ruby, Refined")
// Products and links on qween.com. Images come from Qween's own CDN at the
// size requested (the key is the product image's path on that CDN).
// Edit this list to change the pieces; PLP_URL is the ruby-filtered listing.
export const SHOP = {
  plpUrl: "https://www.qween.com/catalog?stp=RUBY&stp=RUBY_OMBRE",
  products: [
    { name: "Crisscross Ombre Ring", price: "₹88,949", url: "https://www.qween.com/product/crisscross-ombre-ring",
      image: "products/1244/gold_rose_5386/1789975515792_TZRGL00380-G8R26CLEZRARR1000-RSG-V4-WB.png" },
    { name: "Mirror Ball Pendant", price: "₹1,32,443", url: "https://www.qween.com/product/mirror-ball-pendant",
      image: "products/1887/gold_rose_null/1790591333414_TZPSP00039-G8P26DBA3RARP6000-RSG-V4-WB.png" },
    { name: "Glitterball Burst Earrings", price: "₹1,66,269", url: "https://www.qween.com/product/glitterball-burst-earrings",
      image: "products/1888/gold_rose_null/1790591315023_TZPSE00039-G8E26DBA3RARP6000-RSG-V2-WB.png" },
    { name: "Rare Tulip Bracelet", price: "₹61,952", url: "https://www.qween.com/product/rare-tulip-bracelet",
      image: "products/1596/gold_yellow_671/1788690799490_TZBRL00031_G8A26CLSURBYR1000_14Y_V2_WB.png" },
  ],
};
/** Qween CDN image URL at a given size (the site's own resize service) */
export const shopImage = (key, w = 480, h = 600) =>
  "https://cdn.qweenjewels.com/" + btoa(JSON.stringify({ bucket: "qween-ui", key, edits: { resize: { width: w, height: h, fit: "cover" }, toFormat: "webp", webp: { quality: 85 } } }));

// Scroll length: one timeline unit is this fraction of a viewport of scroll
// (the whole journey is ≈ 23 screen-heights of scrolling)
export const SCROLL = { unit: 0.55 };

// Pacing: idle this long and the journey plays itself (s), speed in
// viewports of scroll per second, how long it rests on a frame
// (Automatic mode: resumes this long after the guest's last input)
// (≈ 3.5–4 s a frame: a glide of ~2 s at `speed` timeline units / s, then a rest
// of `rest` + 0.5 × the frame's hold so copy-heavy frames still read)
export const AUTOPLAY = { idleStart: 2, heroIdle: 3, speed: 1.3, rest: 1.3, holdRest: 0.5, endRest: 4 };

// Optional audio: drop files at these paths and set enabled: true.
export const AUDIO = {
  enabled: false,
  bed: "assets/audio/journey-bed.mp3",        // one continuous ambient bed, filtered with depth
  cues: { selected: "assets/audio/select.mp3", corundum: "assets/audio/discover.mp3", shatter: "assets/audio/cleave.mp3", refined: "assets/audio/shine.mp3" },
};
