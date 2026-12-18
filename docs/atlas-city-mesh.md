# Primary Atlas city meshes

The primary WebGL Atlas shares one Chicago coordinate frame with the downtown scene. It loads one overview mesh for terrain, water, parks, major streets, airport runways, and an initial set of buildings. Explore streams denser neighborhood streets and buildings as the camera approaches. The downtown, West Loop, and Near South Side meshes provide the original detailed streets and landmark geometry. The overview terrain continues underneath those scenes.

The overview covers 52.5 by 47.8 km, including O’Hare, the North Side, the South Side, and part of Lake Michigan. It samples elevation on a shared 525 m grid. The 65 detail tiles prioritize one building per 90 m cell before sampling additional buildings in the same cells. Local street segments are distributed over 210 m cells, with spare major street segments added where the overview budget runs out. Individual OpenStreetMap tree nodes add deterministic seasonal canopies, sampled to at most one tree per 140 m cell and capped at 128 instances per tile. Tree geometry shares the detail tile triangle budget. The building meshes simplify footprints and estimate missing heights from levels or building type. Infill in the three original scene bounds skips footprints that overlap the existing building meshes and the authored landmark records.

## Rebuild

Run from the repository root using the local `Chicago-3D-genmap` bundle. The script uses the Python standard library and the checked-in Chicago basemap. It reads elevation from the preset B archives and roads and buildings from the matching `offline/source-osm` files. It also reads the checked-in `riverfront`, `west-loop`, and `near-south-side` mesh buffers to locate legacy buildings. Rebuild the city meshes alongside any geometry change to those meshes. `--check` reruns the same bake and compares every resulting file.

```sh
python3 scripts/atlas-city-mesh.py /path/to/Chicago-3D-genmap
python3 scripts/atlas-city-mesh.py /path/to/Chicago-3D-genmap --check
node scripts/atlas-city-mesh-check.mjs
```

`content/chicago-building-grid.json` records the origin of every export area and the Illinois OpenStreetMap snapshot. `content/atlas-city-meshes.json` records tile bounds, candidate and baked feature counts, triangle counts, and compressed size. Candidate counts use each tile’s owned area after clipping roads and filtering building footprints. Detail tiles are capped at 20,000 triangles and 300 kB compressed, with the browser loader's 2 MB decoded tile limit still enforced. The geometry check verifies the budgets and samples building, tree, and street coverage in Bronzeville and Wicker Park, along with building infill in the Loop. The archives and source records stay local.

## Data credits

- Streets and buildings use the Illinois OpenStreetMap snapshot of November 30, 2026 at 21:26:17 UTC. © OpenStreetMap contributors. [OpenStreetMap attribution and ODbL terms](https://www.openstreetmap.org/copyright) · [Geofabrik Illinois extracts](https://download.geofabrik.de/north-america/us/illinois.html) · [Atlas building dataset and license](chicago-building-tiles.md)
- Elevation uses AWS Terrain Tiles in Terrarium format, through gen-map preset B. United States 3DEP elevation is courtesy of the U.S. Geological Survey. [Terrain Tiles attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
- Surface water and park outlines use the City of Chicago Data Portal. [Water](https://data.cityofchicago.org/d/knfe-65pw) · [Parks](https://data.cityofchicago.org/d/ejsh-fztr)
- O’Hare runway layout uses the Federal Aviation Administration’s published runway thresholds and widths. [FAA Aeronautical Information Publication](https://www.faa.gov/air_traffic/publications/atpubs/aip_html/part3_ad_2.0_illinois.html)
