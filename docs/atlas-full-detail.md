# Full-detail Atlas level

The Atlas renders in three levels. The city overview mesh paints terrain, water,
parks, major streets, and airport runways. The 65 baked detail tiles
(`public/atlas-river/chicago-rXX-cYY.bin.gz`) carry neighborhood-scale
streets and simplified buildings. This document covers the third level: the
finest corpus repacked from the local gen-map export, streamed on demand as
GLB chunks and converted to the renderer's vertex layout in the browser.

The corpus is a local implementation input, not repository content. It is
16,142,568,508 bytes of geometry across 10,169 chunks and 2,339,413 source
nodes, over the 1 GB GitHub Pages limit. It stays outside the repository and
outside the Pages output. The generator writes a small `index.json` beside the
corpus that carries everything the renderer needs: per-area affines and chunk
bounds in the Atlas frame.

## Coordinate contract

Source GLBs are glTF y-up, local metres, x=east, y=up, z=south. The area
transform is the original column-major 3D Tiles matrix, and the swizzle
`[east, north, up] = [x, -z, y]` is applied once before it. The result goes
through the Atlas tangent frame at the reference origin
(41.8848, -87.6325) from `scripts/atlas-neighborhood-mesh.py`. Heights use the
same datum as the baked meshes: source ASL minus 181. The generator proves the
chain against two fixtures, the Willis Tower and Marina City landmark records.

Each index chunk record is
`[uri, west, east, north, south, minUp, maxUp, nodes, bytes]`, the tile-bounds
layout. `toAtlas` is four `[constant, x, y, z]` rows mapping a source point to
Atlas east, up, south. `landmarkBuildings` lists the OSM ids whose authored
geometry keeps priority, so Willis Tower and Marina City are not drawn twice.
`legacySceneBounds` records the downtown riverfront scene extent.

## Commands

```sh
# Rebuild index.json beside the corpus and verify the fixtures (run after any
# change to the corpus or to the coordinate contract).
python3 scripts/atlas-full-detail-index.py /path/to/corpus
python3 scripts/atlas-full-detail-index.py /path/to/corpus --check

# Validate the index and the GLB contract from Node.
node scripts/atlas-detail-check.mjs /path/to/corpus

# Serve the corpus over loopback for local rendering.
node scripts/atlas-detail-server.mjs --root /path/to/corpus --port 8787

# Browser acceptance: neighborhood evidence, anchored zoom, streaming bounds,
# and the AGENTS.md nine-viewport matrix at mid-ride.
BASE_URL=http://localhost:3000/portfolio/ SCREENSHOT_DIR=.preview-browser \
  npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/atlas-full-detail.mjs
```

The client finds the server on 127.0.0.1:8787 whenever the page is served from
localhost, and the finest level stays absent everywhere else. Set
`window.__ATLAS_DETAIL_SERVER__` to point at a different origin.

## Rendering model

- Selection runs in `src/lib/atlas-detail.ts`: true chunk bounds against the
  camera frustum, then a projected screen size, then priority (cursor anchor,
  view centre, leading margin). A chunk refines once it spans roughly three
  percent of the view.
- Coarse tiles stay on the GPU for the active view. A tile stops drawing only
  when every selected fine chunk for that area is still on the GPU and fully
  visible. A pan that exposes a missing chunk restores the coarse tile in the
  same frame. The renderer evicts fine layers first under the 96 MB GPU
  budget. The 48 MB decoded CPU cache counts all retained chunks, including
  offscreen chunks, and evicts the least recently used copies first. The
  stream runs at most three live fetches and aborts stale requests.
- Feature types map to the shader's material vocabulary, and building walls
  reuse `river.building_material` so facades match the baked scenes.
- Wheel and pinch zoom keep the world anchor under the cursor
  (`zoomAt` in `AtlasRiverfrontView.tsx`); keyboard and buttons stay centred.
- The map default is neutral daylight. Live conditions remain one selection
  away in the environment controls.

## Attribution

Streets, buildings, and terrain keep the gen-map credits: OpenStreetMap
contributors under ODbL 1.0, and Terrain Tiles with USGS 3DEP and, in Poland,
GUGiK NMT. The served corpus is derived OSM data, so publishing feature ids,
tags, or extracted geometry carries the same obligations as the city meshes.
See `docs/atlas-city-mesh.md` for the standing attribution text.

## Open item

The corpus exceeds the Pages budget, so the published site needs a visually
lossless transcode and a chosen asset origin. That decision is Aditya's; no
dependency or paid hosting has been added.
