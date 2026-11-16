# Every Gemstone Has a Story — luxury gemstone installation

A real-time, gesture-driven installation for a large in-store display with a
camera. Three raw gemstones (amethyst geode, raw emerald, raw ruby) are
presented as museum objects in a dark studio; the guest's hand influences
the stone through MediaPipe hand tracking. Three.js / WebGL, no build step.

## Run

The camera and the hand-tracking model need a secure context, so serve it
(localhost counts):

```bash
node tools/serve.js 8765
```

Open **http://localhost:8765** in Chrome, full-screen (F11 / kiosk mode), and
allow camera access. Three.js, fonts and the MediaPipe model load from CDN,
so the first run needs an internet connection; the gemstone models are local.

Add `?debug` to show a small status readout (state, FPS, quality tier, hand).
The front of the installation is the **Ruby journey** (below); add `?classic`
to boot straight into the gesture-driven 3D collection, or press `L` to switch.

## Kiosk launch checklist

- Mains power, never battery. Chrome's **Energy Saver** caps pages at 30 FPS on
  battery / below 20 % — turn it off at `chrome://settings/performance`, and
  keep macOS Low Power Mode off.
- Chrome full-screen or kiosk mode, in a clean profile with no extensions
  (`--kiosk --autoplay-policy=no-user-gesture-required`).
- Camera permission granted once for `http://localhost:8765`.
- Hand tracking runs in a worker on the CPU delegate by default; add
  `?delegate=GPU` to try the GPU delegate on the kiosk machine.

## The Ruby journey (front of the installation) — src/journey/

One continuous, scroll-driven camera journey built from the Figma storyboards
(Handoff-Qween-Web › RUBY). The frames are keyframes of what the camera sees;
between them the camera physically travels a vertical spine of environments
and the stone transforms in place:

```
CRYSTAL WORLD ─▶ ruby chosen ─▶ descent through the crystal floor into rock
  (an alternative — the ruby FALLING into its world, FallFX.js, after
  diamond-journey.com — is built but switched off; see the descent key)
  ─▶ the first chamber (RUBY) ─▶ deeper: the corundum is found at the origin
  ─▶ the camera turns and rises through heat: the crystal turns red — ONE
     layer (the clear corundum's own art), its red rising evenly from faint to
     full across forged → heat → formed (CorundumModel uOneLayer; 0 = the
     older four-stage art with a front blooming from the core)
  ─▶ rough ruby (discovery glint) ─▶ the red chamber: its character
  ─▶ ORIGINS: the ruby stays — dimmed, out of focus — as the map rises over it:
     its coastlines and borders are TRACED on (vector paths from
     tools/trace-map.py, drawn along their length west → east) with the land
     filling in right behind each line; our own pins (a small faceted ruby in
     a cream rim, pulsing) pop in as the fill reaches them — Mozambique,
     Tanzania, Madagascar, Myanmar (Mogok) and Vietnam (Luc Yen). The Figma
     map's baked-in pins and leader lines are painted out
     (tools/clean-map-pins.py), and what they hid — Sri Lanka and India's tip,
     the Bay of Bengal's shore, the East African coast, Madagascar — redrawn
     from coordinates in the map's style, so a pin can be restyled or moved
     (`pin` per place in story.js; each route's box is fitted to start at its
     pin) — and the routes are drawn from each pin; then it retracts and the
     ruby comes back into focus
  ─▶ (one scroll: the map retracts, the ruby takes the centre and the cave
     comes back up to full light) ─▶ cleavage lines → fragments part → the polished ruby
     emerges (the transformation now comes BEFORE the standard)
  ─▶ THE QWEEN STANDARD, met by the polished ruby (it comes down to stand on
     the cave floor, with a soft contact shadow — `core.ground`) · "Stamped Sealed" (Figma
     51812:1847): 4 % (a one-shot count), the polished ruby with the Qween
     Standard seal STAMPED like wax BEHIND it (SealPlane.js), then turning slowly
  ─▶ the floor polishes outward from the ruby: THE RUBY, REFINED
  ─▶ RUBY, IN JEWELLERY: four Qween pieces set with ruby (each opens its
     product page in a new tab) + "See ruby in jewellery" → the ruby listing;
     header + cards and the ruby centred as one group, the ruby level with the cards
  ─▶ up through rock turning to crystal: the ruby lands on its pedestal
  ─▶ CRYSTAL WORLD · "CHOOSE A STONE…" (identical to the start → seamless loop)
```

**One scroll in:** on the home frame the first scroll forward (wheel, swipe,
↓ / space, a wave) is the choice — the ruby scales up and the whole descent
plays through to RUBY by itself (JourneyInput `_intro` → `select("ruby")`,
a locked glide the guest's scrolling can't stall).

**Find my birthstone** (hero, BirthstoneFinder.js): a pill above the footer
opens the twelve months. Hovering or choosing a month lights its stone on the
pedestals (the others step back). July → the ruby glows and the choice becomes
the selection: the same journey. Other pedestal stones, and months without a
pedestal stone, are named with "its story is coming soon". Month → stone data
is `BIRTHSTONES` in story.js. Pinch-taps work on the months in Gestures mode;
auto-play waits while the panel is open, and it closes itself after 25 s.

- **Modes** (small switch, bottom right; `M` `A` `G`; remembered per screen):
  *Manual* — only scroll / swipe / keys move it · *Automatic* — plays itself
  frame to frame, pauses on any input and resumes ~3 s after (frames marked
  `pass` in story.js are glided through without a rest) · *Gestures* — the
  camera hand drives it.
- **Input → one progress value.** Scroll / swipe (Lenis, on the shared frame
  loop), keys (`↓` `Space` `PageDown` next frame, `↑` `PageUp` back, `Home`),
  tap or pinch-tap a stone, a scanned ruby (`X` simulates), and hands: open
  hand held = reveal (plays forward), push / wave = next frame, pinch + move =
  turn the stone. Idle → auto-play glides frame to frame and loops.
- **Only the ruby is live**; the other hero stones say "Coming soon".
- **Everything is a function of scroll** (`Timeline.sample(u)`), so scrolling
  back rewinds exactly — including the type, which enters from the direction
  the camera travels from.
- **Depth:** plates · the stone and map · dust in three depths, with pointer /
  hand parallax on every layer.
- **Copy fixes against the file:** CORRUNDUM → CORUNDUM; the route labelled
  VIETNAM ends on the Sri Lanka pin, so it reads SRI LANKA (its copy — bright,
  pink-touched reds — is right for Sri Lankan ruby). The repeated COLOUR
  SPECTRUM callout and Madagascar's "elongated" are kept as designed.

```
story.js         THE STORY: assets, stone slots (from Figma), environments,
                 keyframes (channels, staggers, pulses), copy, pacing, audio
Timeline.js      keys → sample(u): channel interpolation, windows, pulses
Journey.js       2.5D engine: pixel-exact perspective scene, plates (liquid / morph / red), dust,
                 hero gems, the stone (forms, bloom, cleavage, shatter), map
shaders.js       liquid front · plate (liquid, morph, reveal, red) · dust · stone · sprite GLSL
JourneyText.js   editorial type as DOM in Figma design px (1440 × 1024 frame)
JourneyInput.js  Lenis scroll, keys, hand mapping, auto-play + loop
JourneyAudio.js  optional ambient bed (low-passed by depth) + cues — AUDIO in story.js
HoverPass.js     the dreamy pointer / hand lens (post pass)
CorundumModel.js the supplied corundum GLB as a physical crystal + the chromium red
StoneMesh.js     fallback 3D stone reconstructed from the photos (stone-depth.png)
RubyJourney.js   composes the above; swaps the Stage composer to the journey
```

**The opening.** Choosing the ruby *is* the transition — one move, no stop:
it rises and grows while the others step back and the title leaves, and
straight on from that the **descent from ground level**, the
Cartier liquid cross-dissolve: the Crystal World sinks away overhead and
pushes in while the world beneath rises through it on a domain-warped front
with a luminous seam, a chromatic shimmer and a dreamy veil of light. The
stones on the pedestals dissolve with their place. As the cave arrives the
RUBY header rises in; only once we are underground does its line type itself
out, letter by letter, with scroll. The return at the end is the same move
upwards — daylight pours in from above.

**Ruby in jewellery.** `SHOP` in `story.js` lists the pieces (name, price,
product URL, image path on Qween's CDN — requested at the size needed via
`shopImage()`) and `plpUrl`, the ruby-filtered listing. Links open in a new tab
(a pinch-tap in Gestures mode opens them too). Images load only when the frame
is near. CORUNDUM (the title at the start) is drawn inside the 3D scene
(`SceneTitle.js`) so the stone stands in front of it.

**One world, getting redder.** Everything underground is **one cave** at one
camera height: its looks morph into each other in place on a broad, soft
liquid front, and a `red` channel in `story.js` pulls the cave towards ruby as
the stone is revealed — colourless at the corundum, heat, chromium, deepest
at the Standard and the cut, warm gold for the refined stone.

**The hover lens.** Anywhere on screen the pointer (or a tracked hand)
carries a dreamy liquid lens — refraction, a faint chromatic split, a soft
halo — that trails behind fast moves and settles to a gentle ripple
(`src/journey/HoverPass.js`, a post pass before the grade).

**Lenis × Theatre.js.** Theatre loads when Studio is open (`?studio`) or a
saved `assets/theatre-state.json` exists (otherwise the code defaults are
used and nothing extra downloads); the Lenis scroll position *is* the
playhead of the "Ruby Journey" sheet (the sequence spans
the whole journey whatever length it is given). Open `?studio`, scroll to a
moment, and keyframe:
- `Cave morph` — softness, breathe, seam (the in-place underground changes)
- `Liquid` — distortion, drift, push, settle, veil (the descent and the return)
- `Hover lens` — radius, warp, halo, split
- `Camera` — tilt, roll, zoom, x, y on top of the storyboard pose

Export from Studio into `assets/theatre-state.json` and the kiosk plays it
back. `?nomotion` skips Theatre entirely (code defaults).

**The corundum model.** The supplied `Clear Corrundum.glb` (source kept in
`assets/models/src/`) is optimised by `tools/optimize-glb.py` to
`assets/models/corundum.glb` (11.9 → 3.2 MB: the all-black emissive map is
dropped, colour + normal re-encoded at 2048 px, roughness at 512) and shown
with a physical crystal material (`src/journey/CorundumModel.js`): light
transmission refracting the cave behind it (the cave plates sit in three's
opaque list for this), ior 1.77, clearcoat, a light-box environment, key + rim
lights. For a true crystal look the Figma stone artwork (corundum → first
bloom → deeper bloom → rough ruby) is projected front-on onto the model
(mirrored on the back): its facets, striations and translucency sit on the
model's shape, whose own surface shows only on the sides. The red stages are
the artwork's own, blooming from the core, graded to a true red (blue kept
near green — more reads pink, and maroon in the darks); the light through the
stone turns red with them (`RED` in CorundumModel.js).

The transformation is 3D too: at load the model is pre-split into ~15
irregular fragments (`fragment()` in CorundumModel.js), and the cleavage lines
are drawn exactly on their borders. On "Transformation" the lines glow, the
stone breaks along them and the fragments part (`stone.shatter`: 0.35 at the
frame, 1 = gone), each turning on its own axis, some towards the lens; the
polished ruby (the same asset as the hero stone, so the rest of the journey and
the loop match) emerges from inside — depth-tested at the stone's heart so the
fragments in front cover it, growing to full size as they part. If a machine can't hold the frame rate, transmission switches off. The
reconstructed relief below remains the fallback if the model fails to load.

**The stone in 3D.** From corundum to rough ruby the stone is a real 3D
object reconstructed from the photographs: `tools/make-stone-depth.py` turns
the four forms' shared silhouette into a height field
(`assets/ruby/stone-depth.png`), `src/journey/StoneMesh.js` builds a closed
front + back relief mesh (~37 k triangles), and the photos are projected onto
it (the back shows them mirrored) with a key light, travelling specular and a
warm fresnel rim. Every effect — the chromium bloom, the glint, the cleavage
lines, the heat — runs on its surface. It sways, turns towards the pointer /
hand, orbits fully on the Character frame, turns with pinch + move in
Gestures mode, and settles face-on as it cracks so the hand-off to the
fragments (still a photograph) happens unseen in the flash. Re-run the depth
script if the stone images change. For sculpted 360° models, drop in GLBs
from an image-to-3D service and replace the mesh.

**Heat & memory (built for a TV).** The camera + MediaPipe hand model run
only in *Gestures* mode (and the classic flow) and fully release the webcam
otherwise. The classic 3D stones load only if someone switches to them (`L`).
At rest (nobody scrolling, nothing moving) the frame loop drops to 30 fps and
only three passes run: bloom switches on just for flashes / the veil, the hover
lens only while the pointer is near. Images decode to ImageBitmaps, upload to
the GPU once and free their RAM copy; backgrounds skip mipmaps; screens up to
~2200 device px wide (1080p TVs) load the `…-1920.webp` backgrounds. Budget
on a 1080p TV ≈ 140 MB of textures + ~50 MB of render targets; ~11 MB JS heap.

**Sharpness.** The journey renders at up to 2× density within a budget of
~4.2 M device px (≈1.9× on a Retina laptop, 1× on a 1080p TV) and steps
down to 1.5× only if the machine can't hold ~45 fps while moving. Plates are 3072 px
(native width on a 2× laptop). The red chamber, the refined stage and the map
only exist as 1672 px Figma uploads, so the prep script upscales them 2×
(Lanczos + light sharpening); drop larger exports into `assets/ruby/src/` and
rerun it. Type is laid out with CSS `zoom`, so it rasterises at its real size.

**The living backgrounds** (all in the plate shader, no extra passes): a 2.5D
depth parallax — the floor moves most, the far wall least — led by the
pointer / hand, or by a slow drift of its own when nobody is there; a camera
that pushes in and drifts with the scroll, and lags a fast scroll a little;
bright passages that slowly breathe; a soft light following the pointer.
`Journey._warp` mirrors it so the hero's stones stay seated on their pedestals.

Rehearse a frame without scrolling: `__gem.journey.show(u)` (null releases),
or `__gem.journey.jump(i)` to scroll to frame *i*. Assets are regenerated from
the masters in `assets/ruby/environments` and `assets/ruby/stones` with
`python3 tools/prep-ruby-assets.py` (resizes, crops every stone to its
outline and measures each stone's slot from the Figma layers), then
`python3 tools/grade-plates.py`, which tone-matches the 5760 px cave masters
to the images placed in the Figma frames (the masters carry a red haze and
lifted blacks that read soft on screen) so the plates have the Figma look at
full resolution. The Standard → Transformation frames use the red chamber's
Figma image, as the file does. The map: `tools/clean-map-pins.py` (once, on
the Figma export; keeps the original in src/raw) → prep → `tools/trace-map.py`.

## Classic flow (gesture-driven 3D collection — `L` or `?classic`)

```
IDLE / BROWSE  three stones in a row · "EVERY GEMSTONE HAS A STORY." / "DISCOVER YOURS."
   │  🖐 wave left / right slides the collection · ☝ point highlights · 👉 poke chooses
SELECTED       one stone, editorial typography, floating information labels
   │  🤏 pinch = hold and turn (deltas → inertia, never snaps) · 👐 two hands = bring closer / further
   │  🖐 wave = previous / next stone
   ├─ ✊ fist ────────▶ STORY       raw → internal structure → polished (fist again returns to raw)
   ├─ 👉 poke ORIGIN ─▶ ORIGIN      earth (graticule world, origin marker) → mineral → crystal → gemstone
   ├─ 👉 poke BIRTH ──▶ BIRTHSTONE  circular month dial: wave or poke through months, fist keeps the stone
   ├─ 👉 poke CHARACTER▶ FIND       six qualities → poke one → darkness → light → the stone emerges
   └─ 👉 poke JEWELLERY▶ JEWELLERY  raw → craft → faceted → set in the ring · "DISCOVER THE JEWELLERY"
   in every story: wave right = next chapter · wave left = back to the stone
   inactivity → back to IDLE
```

## Gestures (src/Gestures.js)

Five words, one physical metaphor. Only the gestures that make sense in a
state are listened to, and priority resolves conflicts:
two hands (zoom) › pinch (rotate) › point + poke (select) › wave (browse) › fist (reveal).

| Hand | Meaning |
| --- | --- |
| 🖐 Wave | one relaxed horizontal sweep = one step through the collection (or chapter). 1 s cooldown, the hand must come to rest before it re-arms |
| ☝ Point → 👉 Poke | the fingertip aims (subtle halo); after a steady 320 ms hold, a small forward push selects. One poke per point, re-armed only after the finger relaxes |
| 🤏 Pinch | rotate only. Movement deltas feed angular velocity with inertia; the stone never snaps. Hysteresis between the close and release thresholds |
| 👐 Two hands | zoom from the *change* in distance between the hands, referenced when the second hand settles, dead-zoned and damped |
| ✊ Fist | steady for 750 ms → the story. Locked until the hand opens again |

Pipeline: landmarks → classifier → confidence filter → rolling majority vote
with hysteresis → gesture state → intent detection (edge events with
cooldowns and locks) → action. With several people in frame the two
largest hands are kept and only paired for zoom when they plausibly belong
to one person. Tracking loss has a 260 ms grace and then releases cleanly.
Mouse and touch work alongside the camera: the pointer is a pointing
finger (hover highlights), a click or tap selects, the wheel zooms; hold `G`
and move = pinch-rotate, hold `P` and move = wave, hold `F` = fist. A moving
mouse takes the lead; after a few still seconds the camera hand leads again.
Hand tracking runs in a Web Worker (`src/hand-worker.js`) so detection never
stalls rendering; the `?debug` readout shows the delegate, Hz and ms/frame.

Reliability suite (synthetic hands on a virtual clock — slow/fast waves,
vertical moves, wrist roll, point without poke, poke without point, pinch
hysteresis, second hand entering, slow/fast zoom, tracking loss, several
people, jitter, near/far guests, fist locking):

```js
const { runAll } = await import('/tools/gesture-test.js');
await runAll(window.__gem.gestures);   // → { passed, failed, results }
```

### Rehearsal keys

`1` `2` `3` present a stone · `S` story · `O` origin · `B` birthstone ·
`C` find your stone · `J` jewellery · `A` attract · `←` `→` wave ·
`Esc` back to present · `V` toggle voice · `D` toggle debug ·
`X` simulate a scanned stone · `E` Explore mode (then `↓` `↑` / `Space` step beats).

## Cuts, Explore mode and authored motion

**Liquid cuts** (`src/LiquidTransition.js`). Every change of moment — a stone
chosen, a story opened, back to attract — dissolves instead of cutting: the
last frame of the old moment is frozen and the live new one rises through it
on an organic front with a luminous seam in the stone's colour, a push/settle
zoom and a brief chromatic split. It is a post-processing pass before the
grade, so vignette and grain stay on top.

**Explore mode** (`src/Explore.js`, beats in `EXPLORE` in `config.js`). A
scrollytelling path that needs no camera: scroll (wheel, trackpad or touch)
on the attract screen and the collection becomes a scrolled story — each
stone, then its raw → polished story. Lenis gives the inertial scroll and is
advanced from the installation's own frame loop (no second rAF). Each beat
rests; between beats the scroll *scrubs the dissolve itself*, forwards and
backwards, and between cuts it turns the stone. A scanned stone, `A`, or
inactivity leaves Explore.

**Authored motion** (`src/Motion.js`, defaults in `MOTION` in `config.js`).
Open `?studio` to load Theatre Studio and tune the cut duration, front
turbulence, seam glow, split, beat hold and scroll spin live; export the state
to `assets/theatre-state.json` to ship it. Without `?studio` and with an empty
state file, Theatre is never loaded.

## Voice-over

Lines live in `assets/voice/narration.json`, keyed by moment (welcome, each
stone's introduction, the story, origin, dial, find and jewellery beats).
`src/Narrator.js` plays `assets/voice/<key>.mp3` when the clip exists and
otherwise speaks the line with the browser's speech voice, slow and low.
One line at a time; a new moment fades the current line out; the same line
is never repeated within 20 s. `?mute` silences it; `V` toggles it.

Generate studio clips with ElevenLabs once a key is available:

```bash
export ELEVENLABS_API_KEY=...            # or put it in a .env in the project
python3 tools/make-voice.py --voice-id <voice id>   # writes assets/voice/*.mp3
```

Browsers block sound until the page has had a user gesture. For the store
display launch Chrome with `--autoplay-policy=no-user-gesture-required`
(and `--kiosk`); during rehearsal any click or key unlocks it.

## Architecture (src/)

```
main.js        Experience — state machine, one continuous cinematic sequence
Stage.js       renderer, studio lighting (soft key / cool rim / fill / sweep),
               PMREM studio + "sparkle box" environments, backdrop shader,
               dust particles, bloom + grain/vignette, adaptive quality tiers
CameraRig.js   the cinematographer: eased shots, damped follow, breathing dolly
GemLibrary.js  GLB loading, PBR dressing of the raw stones, cut-stone material,
               lattice, jewellery ring recolouring
Gem.js         GemActor — float, heavy inertial rotation, settle
Gestures.js    MediaPipe Hand Landmarker → five-gesture intent record
Recognizer.js  scan-a-stone: which physical stone is held up (method swappable)
LiquidTransition.js  screen-space liquid dissolve between moments (post pass)
Explore.js     Lenis scrollytelling: scroll → beats, progress rail
Motion.js      Theatre.js authored/tunable motion (Studio via ?studio)
Overlay.js     editorial annotation layer (DOM), anchors projected from 3D
Narrator.js    voice-over: clips with browser-speech fallback, one line at a time
Geometry.js    procedural brilliant cut, crystal lattice, graticule globe
config.js      content, timings, gesture thresholds, quality tiers
utils.js       easing, tweens, springs, simulation-clock waits
```

All motion runs on one simulation clock (`Tweens.update`), so the story
pauses coherently if the frame loop pauses and can be rehearsed
deterministically (`window.__gem.step(1/60)`).

## Assets

`assets/models/` holds the supplied generated stones, optimised with
gltf-transform (≈170k triangles each, 1024² WebP textures, quantised, no
decoder needed): `amethyst.glb`, `emerald.glb`, `ruby.glb`, plus `ring.glb`
(the jewellery sample, recoloured at runtime so its centre stone takes the
presented gem's colour). Two of the four supplied Trellis files were
byte-identical, so three unique stones ship.

## Performance

The experience starts on the `medium` tier and climbs to `high` only when the
measured frame rate allows; it drops tiers when it does not. Each tier caps
the drawing buffer by a total-pixel budget (`maxPixels` in `config.js`), so
a 4K wall renders a ≈2.1–2.6-megapixel frame with the pixel ratio reduced to
fit, instead of the native resolution. Tiers also trade MSAA, bloom, shadow
resolution, transmission and particle count. Raw stones do not use
transmission (clearcoat carries the mineral look); cut stones and the ring do.
Hand tracking runs at 24 Hz on a 480×360 stream with the GPU delegate.

Measured on an Apple M4 Pro at a 1080p buffer (CPU + GPU, synchronised):
`low` ≈ 2–5 ms, `medium` ≈ 5–7 ms, `high` ≈ 7–8 ms per frame.

## Editorial version — `editorial.html`

The same ruby story as a light, editorial, chaptered page (no WebGL; DOM +
Lenis, transforms and opacity only — cool on a laptop): Prologue (the ruby
falls) → I Origin (it lands and becomes clear corundum) → II Birth (the
crystal turns red evenly) → III Character → IV Origins (map, pins, regions) →
V Transformation (rough → shards → polished, the Qween Standard seal, 100 → 4 %,
refined) → VI Heritage (Qween pieces + the ruby listing). The page colour
shifts chapter by chapter and a red thread on the left fills as you read.
Content comes from `src/journey/story.js` (copy, places, products).
Files: `editorial.html`, `css/editorial.css`, `src/editorial/main.js`.
Open on a chapter: `editorial.html?ch=origins@0.5`.

## Repository notes

- **Not in the repo (by design):** the source masters only the asset-prep
  tools read — `assets/ruby/environments`, `assets/ruby/stones`,
  `assets/ruby/src`, `assets/models/src`, `assets/all` (see `.gitignore`).
  Keep them on a shared drive; the web-ready assets they produce are committed.
- **Fonts:** `assets/fonts` holds Avenir and Richmond web fonts. Check the
  licences cover web embedding before making the repo or a deploy public.
- **Ideation pack for other LLMs / people:** `docs/ideation/` —
  `RUBY-JOURNEY.md` (the flow in words), `frames/` (24 screenshots),
  `contact-sheet.jpg`, and `Ruby-Journey-Ideation.pdf` (all of it in one file
  to upload to ChatGPT etc.). Regenerate after changes:
  `node tools/serve.js 8766` then `node tools/capture-frames.mjs`, rebuild the
  contact sheet / PDF from `docs/ideation/brief.html`.
