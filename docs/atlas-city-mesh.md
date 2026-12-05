# Primary Atlas city meshes

The primary WebGL Atlas shares one Chicago coordinate frame with the downtown scene. It loads one overview mesh for terrain, water, parks, major streets, airport runways, and an initial set of buildings. It loads neighborhood streets and buildings as the camera approaches. Downtown, West Loop, and Near South Side keep their existing higher-detail meshes. The overview terrain continues underneath those scenes.

The overview covers 52.5 by 47.8 km, including O’Hare, the North Side, the South Side, and part of Lake Michigan. The detail meshes cover the 65 input areas. The overview samples elevation on a shared 525 m grid. The building mesh simplifies footprints and estimates missing heights from levels or building type. The data is intended for visualization.

## Rebuild

Run from the repository root using the local `Chicago-3D-genmap` bundle. The script uses the Python standard library and the checked-in Chicago basemap. It reads elevation from the preset B archives and roads and buildings from the matching `offline/source-osm` files. `--check` reruns the same bake and compares every resulting file.

```sh
python3 scripts/atlas-city-mesh.py /path/to/Chicago-3D-genmap
python3 scripts/atlas-city-mesh.py /path/to/Chicago-3D-genmap --check
```

`content/chicago-building-grid.json` records the origin of every export area and the Illinois OpenStreetMap snapshot. `content/atlas-city-meshes.json` records the bounds, triangle counts, and compressed size of each served mesh. The browser receives gzip-compressed vertex buffers from `public/atlas-river/`. The archives and source records stay local.

## Data credits

- Streets and buildings use the Illinois OpenStreetMap snapshot of November 30, 2026 at 21:26:17 UTC. © OpenStreetMap contributors. [OpenStreetMap attribution and ODbL terms](https://www.openstreetmap.org/copyright) · [Geofabrik Illinois extracts](https://download.geofabrik.de/north-america/us/illinois.html) · [Atlas building dataset and license](chicago-building-tiles.md)
- Elevation uses AWS Terrain Tiles in Terrarium format, through gen-map preset B. United States 3DEP elevation is courtesy of the U.S. Geological Survey. [Terrain Tiles attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
- Surface water and park outlines use the City of Chicago Data Portal. [Water](https://data.cityofchicago.org/d/knfe-65pw) · [Parks](https://data.cityofchicago.org/d/ejsh-fztr)
- O’Hare runway layout uses the Federal Aviation Administration’s published runway thresholds and widths. [FAA Aeronautical Information Publication](https://www.faa.gov/air_traffic/publications/atpubs/aip_html/part3_ad_2.0_illinois.html)
