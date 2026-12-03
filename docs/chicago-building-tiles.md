# Chicago building tiles

The Atlas uses a local Mapbox Vector Tile building layer made from all 65
Chicago gen-map export inputs. Those inputs were extracted from Geofabrik's
Illinois OpenStreetMap snapshot of November 30, 2026 at 21:26:17 UTC. The
coverage follows the original 4 km export grid and its padded overlaps,
including the Loop, Chicago neighborhoods, and O’Hare. Footprint and height
coverage depends on OpenStreetMap. [Illinois downloads](https://download.geofabrik.de/north-america/us/illinois.html)

The import deduplicates OpenStreetMap ways and relations by ID across the 65
inputs. It preserves multipolygon parts and courtyards and clips them into
buffered z14 XYZ tiles. Coincident outlines with matching extrusion heights
use the relation geometry so courtyards stay open. Ordinary footprints use
submeter simplification, while explicitly tagged or tall buildings keep their
source resolution up to the tile's coordinate grid. The tiles contain geometry,
numeric feature IDs, and height properties. `height` is the top of the extrusion in meters. The
optional `min_height` is the base in meters and defaults to zero. The optional
`measured` field identifies an explicit OpenStreetMap `height` tag. OpenStreetMap
height tags can include estimates. Where a height tag is absent, the import
estimates height from mapped levels or the building type.

## Rebuild and verify

From the repository root, use the existing lockfile packages and the local
`offline/source-osm` directory from the exports.

```sh
npm ci
node scripts/build-city-buildings.mjs /path/to/Chicago-3D-genmap/offline/source-osm
node scripts/build-city-buildings.mjs --check
```

To reconstruct the building inputs independently, download the dated Illinois
PBF listed in `content/chicago-building-grid.json`. The optional extractor
uses Python and pyosmium 4.3.2, the version used for the original exports. It
validates the snapshot checksum and recovers the building geometry and tags for
the same areas. The recovered inputs contain only the tags needed by the build,
so their input checksums differ from those of the original gen-map inputs.
Compare the generated tile digest in `provenance.json` to verify the resulting
tile data.

```sh
python3 scripts/extract-city-building-inputs.py /path/to/illinois-261130.osm.pbf .preview-city-source
node scripts/build-city-buildings.mjs .preview-city-source .preview-city-rebuild
node scripts/build-city-buildings.mjs --check .preview-city-rebuild
```

`provenance.json` records all inputs, the snapshot, the audited feature counts,
tile sizes, and an aggregate SHA-256 digest of tile paths and bytes. The audit
verifies every expected tile, including empty ones, and caps uncompressed tile
size at 350 kB. The Atlas requests tiles around the current camera at z14 and
reuses them at closer zooms.

## License and download

© OpenStreetMap contributors. The complete derived database is available
under the Open Data Commons Open Database License 1.0. The download is the
same collection of raw XYZ `.pbf` files the Atlas reads at runtime.
[Download the database](https://github.com/Adipat2003/portfolio/tree/main/public/atlas-city/buildings)
[OpenStreetMap attribution](https://www.openstreetmap.org/copyright)
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
