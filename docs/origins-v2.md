# Origins V2 — "The Earth Within" · implementation report

Branch `origins-v2`. Test page: `origins-v2.html` (debug panel on; add `?clean`
to hide it, `?p=0.6` to hold a progress). Nothing outside Origins was changed.

## Architecture

| Piece | Role | Reuses |
|---|---|---|
| `src/origins/OriginsV2.js` | The chapter: one Three.js scene + camera, `update(p)` with p 0 → 1; `blackout(p)`, `showMap(p)` | — |
| `src/origins/harness.js` + `origins-v2.html` + `css/origins-v2.css` | Separately testable page: editorial type, country labels, debug scrubber | `Timeline` + `JourneyInput` (Lenis smooth scroll, Automatic playback, ↑/↓ stepping, the hooks the gesture flow drives) — no new scroll engine |
| `tools/build-geo.py` → `assets/geo/world.json` | Geography | — |

The seven beats are timeline keys over one channel `o2`; OriginsV2 reads
only that value, so every state (camera position/target, vein and contour
visibility, relief height, markers, labels, the black veil) is a pure
function of it. Verified: a forward sweep and a backward sweep over 101
positions give identical states (0 mismatches). Ambient motion (the camera's
breath, inlay glow) is time-based and switches off
with `prefers-reduced-motion`.

## Beats (p)

1. 0.00–0.07 the journey fades to black
2. 0.07–0.28 the map fades up out of the black; thin crimson veins spread from the Indian Ocean and turn into contour lines (isolines of a softened land field, so they echo the coasts)
3. 0.24–0.40 every country rises out of the slab as shallow extruded relief, spreading outward
4. 0.38–0.50 world overview; five crimson inlays appear
5. 0.50–0.80 Africa (Mozambique → Tanzania → Madagascar), then Asia (Myanmar → Vietnam); each inlay activates with a fine incised ring, its label reveals one at a time
6. 0.78–0.90 relief sinks back; contours briefly run across the land
7. 0.86–1.00 the map fades to black and the journey fades back in

(An earlier version opened the journey's cave around the ruby onto a rock
formation; it was dropped as off the design language — see git history.)

## Geography

- Source: Natural Earth 1:50m Admin 0 countries (public domain) via `world-atlas@2.0.2`, kept in `tools/data/countries-50m.json`.
- Equal Earth projection, Douglas–Peucker simplified (≈ 12k points), antimeridian rings unwrapped, Antarctica omitted, sub-pixel islands dropped. 179 countries.
- Markers are **country-level**: the pole of inaccessibility of each country's largest polygon (documented in `world.json`): Mozambique −14.03, 38.18 · Tanzania −5.55, 34.04 · Madagascar −18.39, 46.70 · Myanmar 21.64, 95.92 · Vietnam 21.69, 105.38.
- The point the veins and the rise spread from (central Indian Ocean, 72° E 6° S) is compositional, not geographic.

## Performance

Plain draw: ≈ 20 draw calls, ≈ 284k triangles (the extruded relief), no
post-processing, no shadow maps. Device pixel ratio capped at 1.75; 30 fps when nothing moves. CPU frame
time under 1 ms in testing.

## Placeholders needing final assets / sign-off

1. **Mine locations** — exact coordinates for each origin (e.g. Montepuez, Winza, Ilakaka, Mogok, Luc Yen) from QWEEN's approved gemstone documentation, to replace the country-level markers.
2. **Region copy** — "The eastern shore", "The northern highlands" and the region lines are placeholder editorial copy; the per-country lines come from `story.js`.
3. **Materials** — graphite slab and mineral-ivory relief are procedural stand-ins; final textures (stone normal/roughness, a subtle relief edge treatment) from the design team.
4. **Inlay gem** — a simple 8-sided cut stands in for a designed ruby inlay.

## In the journey (done)

`story.js`: after Character, the `origins` key fades Character's words out
while the chapter starts (o2 0 → 0.25), then six more V2 beats on the
channel `o2`. `RubyJourney.js` renders the OriginsV2 scene instead of the
journey's while `showMap(o2)`; the black between them is a DOM veil in the
chapter's overlay (`blackout(o2)`). Automatic mode and gestures drive it
unchanged. The ruby stays in the journey (moved to the centre unseen, in
the black).

Palette: `?palette=graphite` (default) or `?palette=oxblood`, on both
`index.html` and `origins-v2.html`. Labels carry the origin stone images
from `assets/ruby/origin-*.webp`.
