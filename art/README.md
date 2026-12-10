# Artwork

Authored SVG landmarks. Hand-placed path data, no generated imagery.

Each file names its real source building in a comment. At silhouette scale,
recognizable massing matters more than detail:

- Willis Tower: bundled setback tubes, twin antennas
  and an angled view of the setbacks, using the tower's published tube layout.
  Selecting the tower in the skyline reveals an orbitable SVG model of the
  nine tubes and both antenna masts. The model uses
  authored geometry in `src/content/willis-tower.ts`. Its charcoal aluminum
  and bronze glass colors follow the architects' material description.
  [Skydeck teachers guide](https://theskydeck.com/wp-content/uploads/2023/10/The-Hows-Whats-and-Wows-of-Willis-Tower-A-Guide-For-Teachers.pdf.pdf)
  · [SOM project notes](https://www.som.com/projects/willis-tower-formerly-sears-tower/)
  · [Published height measurements](https://www.skyscrapercenter.com/building/building/169)
- Hancock Center: tapered body with visible cross-bracing
- Marina City: paired cylindrical corncob towers
- Wrigley / Tribune: clock-tower crowns and buttressed crowns

Standalone files exist so each landmark can be opened and edited alone. The
concept page inlines the same geometry so it stays self-contained. Flat
exports include the shared window grid, clipped to each building body. An
angled export uses its own authored windows and setbacks.
Facade details render over the silhouette, including Hancock bracing and
Fisher's connected crown.

## Source of truth

Landmark, route, station, river, and window-light geometry lives in
`content/atlas.json`, one entry per building with its source building and
identifying feature named. `scripts/build.py` renders it into the Atlas facade,
so the skyline is diffable source rather than inline markup, and the same data
can flatten into the accessible text view.

The early composition probe (`skyline-partial-heightmap.svg`, generic blocks, no
named landmarks) was removed and is not part of the repository.

## Control icons (art/icons/)

Six standard control icons from Lucide, ISC license, pinned to release 1.89.0,
commit e284334dbe0a2d4ec1d6656f829b9c86355b9d8a (published 2026-12-08). Each file
carries the upstream URL and license notice in its header comment, and the
upstream filenames are kept so a re-pin is a diff. Lucide's license text is at
https://github.com/lucide-icons/lucide/blob/e284334dbe0a2d4ec1d6656f829b9c86355b9d8a/LICENSE.

| File | Used for |
| --- | --- |
| compass.svg | the compass reset in Map tools |
| layers.svg | the CTA network layer chip in Map tools |
| plus.svg | zoom in |
| minus.svg | zoom out |
| chevron-down.svg | the Map tools disclosure indicator |
| x.svg | close the selected place card |

bridge-joint.svg is authored here, not licensed from upstream: two bascule
leaves meeting at a center pin, drawn for the divider beside an open city
detail panel header. It is the only place it appears.

The same shapes ship inline in src/components/atlas/AtlasIcons.tsx so the icons
take currentColor, the river blue on enamel and the flag blue at night, without
a second asset. Edit the file first and the inline shape second when re-pinning.
Business logos, CTA branding and borrowed images stay out of this directory.
