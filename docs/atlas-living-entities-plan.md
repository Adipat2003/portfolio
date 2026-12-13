# Living Atlas: moving 3D entities

Plan for adding animated 3D life to the Chicago Atlas. This document is the
implementation contract. Every item is mandatory unless marked stretch.

## Goal

The Atlas gains moving entities in its detailed 3D scenes: birds in the sky,
people and a dog on the ground, clouds drifting, and a sailboat plus a blimp
over the water. Entities are generated as geometry, baked like all other Atlas
geometry, and animated procedurally in the renderer. The map stays fast and
diffable, and the Dispatch facade is untouched.

## Hard constraints (from AGENTS.md, non-negotiable)

- No new dependencies and no dependency upgrades. Models are authored at
  authoring time with Sculta (already available on the host: `npx -y sculta-3d`
  CLI and the `sculta` Codex MCP server). Nothing from Sculta enters
  package.json. Baked geometry lands in the existing buffers pattern.
- No em dashes in any user-facing string, label, comment, doc, or message.
- No secrets. No public-facing content changes.
- Authorship: Aditya Patel is the author of record. AI contribution is credited
  only through a `Co-authored-by` trailer.
- Portfolio first: entities are world enhancement only. No Atlas-only facts.
- Respect reduced motion: with `prefers-reduced-motion`, entities hold a calm
  static pose and do not drift. The no-JavaScript view is unaffected.

## Model inventory (all authored with Sculta, strict mode, WT=ok required)

Every model is a Sculta-Pipe script under `models/atlas-entities/*.sculta`,
exported to `.obj` with per-part groups, plus a 4-view PNG preview and an SVG
blueprint for review. Parts exist so the runtime can animate them
independently. Keep each model small: a hard cap of 600 faces per entity and
1200 faces for the sailboat and blimp.

| Entity | Parts | Behavior in scene |
| --- | --- | --- |
| Pigeon | body, wingL, wingR, tail | Flocks of 3 to 7 circle the Loop, wing flap, occasional standstill glide |
| Gull | body, wingL, wingR | Wider lazy arcs over the lake and river, slower flap |
| Walker (person) | torso, head, armL, armR, legL, legR | Walks sidewalk routes near landmarks, arms and legs swing, idle pauses |
| Standing person | torso, head, armL, armR | Faces the river or a landmark, occasional head turn |
| Dog | body, head, tail, 4 legs | Trots a short loop with its walker owner, tail wags |
| Squirrel | body, head, tail | Darts between two tree spots near the river, pauses, repeats |
| Cumulus cloud | 3 to 4 lobes | Drifts with wind, slow scale pulse |
| Wisp cloud | 1 stretched lobe | Faster high drift, faint |
| Sailboat | hull, mast, sail, flag | Slow figure-eight on the river near the marina |
| Blimp | envelope, gondola, propeller | Slow wide circle over downtown, gentle bob |

The .sculta sources are checked in as the source of truth. Exported .obj and
previews live beside them under `models/atlas-entities/`.

## Architecture

Follow the existing pattern: data and manifests in `content/`, baked binaries
under `public/`, runtime code in `src/lib/`, a check script in `scripts/`.

- `scripts/atlas-entities-bake.mjs`: reads the exported .obj files, converts
  each part into the same interleaved vertex-buffer layout the Atlas meshes
  already use (mirror `scripts/atlas-river-mesh.py` and
  `scripts/build-city-buildings.mjs` conventions), and writes
  `public/atlas-river/entities/*.bin` plus a manifest
  `content/atlas-entities.json` describing each entity: parts, per-part pivot,
  face counts, spawn zones, counts, speeds, and behavior parameters.
- `src/lib/atlas-entities.ts`: the simulation. Seeded deterministic RNG (no
  Math.random at module scope), spawn points derived from the existing
  landmark and neighborhood data, time-based procedural animation per behavior
  (flap, walk cycle, drift, bob, circle paths), distance culling, and an
  exported `updateEntities(time, view)` plus a visibility/budget query the
  renderer calls per frame.
- Integration in `src/lib/atlas-river-renderer.ts`: one batched draw path per
  part family so entities do not multiply draw calls, depth-tested against the
  existing scene, rendered only in the detailed scenes.
- Entities never collide with or occlude interactive elements: routes,
  stations, guides, and discoveries keep their hit behavior.

## Budgets

- At most 40 visible entity instances per scene at any time.
- Per-entity instance budget: 3 draw calls maximum by part family batching.
- Baked buffers capped at 900 KB compressed in total, asserted by the check.
- Entities fade out beyond the detail distance so the overview handoff stays
  clean.

## Verification (required before done, per AGENTS.md)

Run and pass, in order:

1. `npm run typecheck`
2. Every existing check script, especially `atlas-river-environment-check.mjs`,
   `atlas-city-mesh-check.mjs`, `atlas-city-loading-check.mjs`, and
   `basemap-check.mjs`, with their normal `--check` modes unchanged.
3. New `scripts/atlas-entities-check.mjs`: asserts WT-ok provenance for every
   model (recorded at export time), face-count caps, buffer-size cap, manifest
   integrity, and deterministic simulation output for a fixed seed across two
   runs.
4. Model previews: every entity has a 4-view PNG generated by Sculta. Look at
   each one and confirm the silhouette reads as the intended animal, person,
   bird, cloud, boat, or blimp. Iterate the .sculta sources until they do.
5. The nine-viewport matrix from AGENTS.md on the Atlas facade: serve the
   production build locally, switch facades, and capture at each viewport with
   a viewport-only `cdp('Page.captureScreenshot', format='jpeg', quality=88)`
   (create the destination directory first, never full-page). Confirm entities
   appear, animate, cull at distance, and never break layout or labels at
   phone width.
6. Accessibility paths: keyboard navigation, visible focus, reduced motion
   (entities static), and the no-JavaScript static view.
7. Performance sanity: frame pacing stays smooth with the entity budget met on
   the headless browser run.

## Deliverables checklist

- [ ] All ten models authored, exported, WT=ok, previewed, and good.
- [ ] Bake script plus baked buffers and manifest.
- [ ] Simulation module plus renderer integration.
- [ ] Entities check script passing.
- [ ] All existing checks and typecheck passing.
- [ ] Nine-viewport screenshots captured and reviewed.
- [ ] Everything committed on the feature branch with conventional commits.

## Branch and commits

Branch: `feat/atlas-living-entities`, based on `feat/chicago-four-seasons`.
Conventional commit messages. No merge to main in this branch's work. Push the
branch to origin when the checklist is complete so the PR can be opened.