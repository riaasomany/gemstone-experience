# The Ruby Journey — ideation brief

*Qween · scroll-driven WebGL gemstone story · prototype state as of 16 Nov 2026*
*Screenshots: `frames/` (1440 × 1024), overview: `contact-sheet.jpg`, all-in-one: `Ruby-Journey-Ideation.pdf`.*

## What it is

A luxury, Cartier-style scrollytelling experience for Qween. A guest chooses a ruby in a crystal world of five gemstones and follows it down into the earth: it becomes clear corundum, turns red under heat and pressure, is mapped to its origins, breaks open into a polished ruby, passes the Qween Standard and ends in real Qween jewellery set with ruby. It runs in a browser and as an installation (TV kiosk, optional webcam hand gestures). Only the ruby story is built; amethyst, emerald, aquamarine and sapphire are "coming soon".

Tone: dreamy, editorial, classy, never gimmicky. Rich oxblood and crimson underground; ivory and champagne light on the surface.

## How it is driven

- **Scroll is the timeline.** Every frame below is a keyframe; between them every value (stone position, colour, light, text) interpolates and the camera travels between environments. Scrolling back rewinds everything.
- **Three modes:** Manual (scroll, swipe, arrow keys), Automatic (plays itself, ~3.5–4 s a frame, pauses when touched), Gestures (webcam hand tracking: open palm plays, wave steps, pinch selects).
- **One-scroll moments:** on the home screen the first scroll chooses the ruby and plays the whole fall into the cave; after the RUBY text, one scroll plays the ruby's whole transformation into corundum.
- **Find my birthstone:** a pill on the home screen opens the 12 months; the matching stone lights up while everything else blurs. July dives into the ruby story; other stones say "coming soon".
- **Living backgrounds:** 2.5D depth parallax led by the pointer or hand (a slow drift when nobody is there), a scroll-driven camera push-in, breathing light rays, a soft light following the cursor.

## The flow, frame by frame

(Numbers match the screenshot files in `frames/`.)

**01 · The world of gemstones (hero).** A crystal landscape at sunrise; five cut stones on stone pedestals: amethyst, emerald, ruby, aquamarine, an orange sapphire. Copy: *The world of gemstones · Discover what lies within · Choose a stone to enter the experience*, plus a "Find my birthstone" pill.

**02–04 · The fall.** Choosing the ruby: the others step back, the ruby takes a breath upward, then plunges with weight (slow, then all at once, turning and stretching slightly with its speed) while the crystal world dissolves upward into a dark cave on a liquid front, in a dreamy veil of light. The screen washes from warm ivory into deep ruby. It overshoots the middle of the cave and floats back up, as if into water, then softens (blurred, translucent).

**04–05 · RUBY.** Over the softened ruby: *RUBY*, then its line types out letter by letter: *The stone of passion and vitality; a fire that never dims.*

**06–10 · Back to its origin (one scroll).** The ruby comes back into focus and plunges on through the next dissolve; the colour shifts from deep ruby to cool mineral grey. Where it lands, the shards of a clear corundum crystal (a real 3D model) fly in and close over it, their seams glowing red as they meet; the ruby sinks into the heart of the crystal and is sealed in. Then: *Before there is Red, RUBY begins in CORUNDUM* (CORUNDUM written in behind the stone, in the 3D scene).

**11–13 · Forged, heat, formed.** The camera rises through heat shimmer. The clear crystal turns red as one layer, evenly, from faint to full: *Forged below the surface, / Under immense heat, pressure and time / Ruby is formed · Chromium gives corundum its unmistakable ruby colour.*

**14 · The character of ruby.** Into a red chamber; the rough ruby makes a full 3D turn while three callouts mark its colour spectrum and its place as the July birthstone.

**15–16 · Origins.** The ruby stays, dimmed and out of focus, as a world map rises over it; coastlines and borders are traced on as vectors, west to east, with the land filling in right behind each line. Ruby pins pop in; routes draw from each pin to a stone and a line on that region's ruby: Mozambique, Vietnam (Luc Yen), Myanmar (Mogok), Tanzania, Madagascar.

**17 · Back into focus.** One scroll: the map retracts, the rough ruby takes the centre and the cave returns to full light.

**18 · Transformation.** Cleavage lines glow from within exactly where it will break; it breaks along them in 3D, fragments part, and a polished ruby emerges from inside with a flash.

**19–20 · The Qween Standard.** The polished ruby stands on the cave floor with a soft contact shadow. *THE [Qween logo] STANDARD · Where rarity meets discernment.*

**21 · Four percent ("Stamped Sealed").** *4% of rough gemstones meet QWEEN's Premium Selection.* The number counts 100 → 4 once. The gold Qween Standard seal is stamped behind the ruby like wax (drops, strikes, a ring of light, an impression) and keeps turning slowly.

**22 · The ruby, refined.** The cave floor polishes outward from the ruby into a reflective stage in warm champagne light. *The ruby, refined · Cut and polished to reveal its depth, fire and brilliance.*

**23 · Ruby in jewellery.** Four real Qween pieces with prices (Crisscross Ombre Ring ₹88,949; Mirror Ball Pendant ₹1,32,443; Glitterball Burst Earrings ₹1,66,269; Rare Tulip Bracelet ₹61,952), each opening its product page, and *See ruby in jewellery* → the ruby listing on qween.com.

**24 · Return.** Up through rock to the surface; the ruby lands back on its pedestal and the loop begins again.

## How it is built (for feasibility)

- One `requestAnimationFrame` loop drives Lenis smooth scroll, the three.js scene and the DOM type together.
- Backgrounds are high-res images on flat planes with a shader (liquid dissolve, parallax, red grading, light). Not real 3D environments.
- The corundum is a real 3D model with a physical crystal material (light transmission), the Figma artwork projected onto it, pre-split into fragments for the break and the reverse assembly. The polished ruby and hero stones are images.
- Type is DOM on a 1440 × 1024 design frame (Richmond Display, Avenir Next, Exmouth script).
- All copy, timing and positions live in one story file (`src/journey/story.js`).

## Constraints

- **Heat / performance:** must run cool on a MacBook and on a TV kiosk. No heavy full-screen effects, no volumetrics, modest particle counts; 60 fps cap, 30 fps at rest.
- **Taste:** effects that read as "glitchy" or gimmicky (speed lines, rain streaks, lens flares) were tried and removed; the brand wants calm, dreamy, editorial motion.
- **Assets:** some backgrounds exist only at 1672 px from Figma; HD masters exist for the other caves.
- **Five stones, one structure:** the ruby is the template for emerald, sapphire, amethyst, aquamarine.

## Open questions to ideate on

1. How should the other four stones' stories differ so each feels like its own journey, not a re-skin?
2. Is there a stronger final moment than the product grid — e.g. the ruby settling into a piece, or a "find yours in store" handoff at the kiosk?
3. The 4% line says "of rough gemstones…" next to the polished stone — keep or reword?
4. Sound: an ambient bed and cues exist but are muted. What should the journey sound like?
5. What does a guest take away at a kiosk: a QR to the product, a saved birthstone, a photo moment?
6. Should the origins map become fully vector (exact coastlines, any number of regions)?
7. What other "transformation in reverse / echo" moments could tie the story together the way the ruby → corundum → polished ruby arc does?
