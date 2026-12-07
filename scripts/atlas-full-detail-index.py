"""Build the runtime index for the full-detail Atlas corpus.

Reads the local gen-map repack (default /private/tmp/atlas-full-detail-v1) and
writes a compact index.json beside it. The index carries each chunk's bounds in
the Atlas frame and the per-area affine from source glTF east/up/south metres,
so the browser can stream chunks straight from the served corpus without
committing 16 GB of geometry to the repository.
"""
import argparse
import importlib.util
import json
import math
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CORPUS = Path("/private/tmp/atlas-full-detail-v1")
ORIGIN = (41.8848, -87.6325)  # The Atlas frame reference from scripts/atlas-neighborhood-mesh.py.
DATUM = 181  # The city meshes bake terrain at source ASL minus this offset.

spec = importlib.util.spec_from_file_location("river_mesh", ROOT / "scripts/atlas-river-mesh.py")
river = importlib.util.module_from_spec(spec)
spec.loader.exec_module(river)


def tangent(latitude, longitude):
    lat, lon = math.radians(latitude), math.radians(longitude)
    e2 = 0.00669437999014
    radius = 6378137 / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    east = (-math.sin(lon), math.cos(lon), 0)
    south = (math.sin(lat) * math.cos(lon), math.sin(lat) * math.sin(lon), -math.cos(lat))
    point = (radius * math.cos(lat) * math.cos(lon), radius * math.cos(lat) * math.sin(lon),
             radius * (1 - e2) * math.sin(lat))
    return point, east, south


BASE, EAST_AXIS, SOUTH_AXIS = tangent(*ORIGIN)


def ecef_atlas(point):
    delta = [point[i] - BASE[i] for i in range(3)]
    east = sum(delta[i] * EAST_AXIS[i] for i in range(3))
    south = sum(delta[i] * SOUTH_AXIS[i] for i in range(3))
    return east, south


def tile_bounds():
    meshes = json.loads((ROOT / "content/atlas-city-meshes.json").read_text())
    return {tile["id"]: tile["bounds"] for tile in meshes["tiles"]}


def area_transforms(catalog):
    """Map every area id to its column-major 3D Tiles transform."""
    areas = {}

    def walk(node, transform=None):
        content = node.get("content")
        if content:
            areas[Path(content["index"]).parts[1]] = transform
            return
        for child in node.get("children", []):
            walk(child, child.get("transform", transform))

    walk(catalog["sourceTileset"]["root"])
    return areas


def affine(transform):
    """Rows of [constant, x, y, z] mapping source glTF east/up/south to Atlas east/up/south."""
    rows = []
    for axis in (EAST_AXIS, SOUTH_AXIS):
        # (east, north, up) = (x, -z, y) is the glTF y-up to 3D Tiles z-up swizzle.
        linear = [sum(transform[component * 4 + i] * factor * axis[i] for i in range(3))
                  for component, factor in ((0, 1), (2, 1), (1, -1))]
        constant = sum(transform[12 + i] * axis[i] for i in range(3)) \
            - sum(BASE[i] * axis[i] for i in range(3))
        rows.extend([constant, *linear])
    rows.extend([-DATUM, 0.0, 1.0, 0.0])
    return rows


def to_atlas(rows, x, y, z):
    return (rows[0] + rows[1] * x + rows[2] * y + rows[3] * z,
            rows[4] + rows[5] * x + rows[6] * y + rows[7] * z,
            rows[8] + rows[9] * x + rows[10] * y + rows[11] * z)


def chunk_record(corpus: Path, rows, chunk):
    (x0, y0, z0), (x1, y1, z1) = chunk["bounds"]
    corners = [to_atlas(rows, x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    bounds = [min(c[k] for c in corners) for k in range(3)] + \
        [max(c[k] for c in corners) for k in range(3)]
    size = (corpus / chunk["uri"]).stat().st_size
    assert size == chunk["bytes"], f"{chunk['uri']} size drifted: {size} != {chunk['bytes']}"
    # [uri, west, east, north, south, minUp, maxUp, nodes, bytes], the tile-bounds layout.
    return [chunk["uri"], round(bounds[0], 2), round(bounds[3], 2),
            round(bounds[1], 2), round(bounds[4], 2), round(bounds[2], 2),
            round(bounds[5], 2), chunk["nodes"], chunk["bytes"]], bounds


def build(corpus: Path, write: bool = True) -> dict:
    catalog = json.loads((corpus / "catalog.json").read_text())
    transforms = area_transforms(catalog)
    meshes = tile_bounds()
    grids = json.loads((ROOT / "content/chicago-building-grid.json").read_text())

    areas = {}
    total_chunks = 0
    total_bytes = 0
    total_nodes = 0
    for area in sorted(transforms):
        rows = affine(transforms[area])
        chunks = []
        area_min = [1e9] * 3
        area_max = [-1e9] * 3
        for sector_index in sorted((corpus / "geometry" / area).glob("*/index.json")):
            index = json.loads(sector_index.read_text())
            for chunk in index["chunks"]:
                record, bounds = chunk_record(corpus, rows, chunk)
                for k in range(3):
                    area_min[k] = min(area_min[k], bounds[k])
                    area_max[k] = max(area_max[k], bounds[3 + k])
                chunks.append(record)
                total_chunks += 1
                total_bytes += chunk["bytes"]
                total_nodes += chunk["nodes"]
        west, east, north, south = meshes[area]
        # Whole features legitimately cross a boundary, so the corpus keeps a
        # margin past the baked tile. One 512 m bin of overlap is the limit.
        for corner, edge in ((area_min[0], west), (area_max[0], east),
                             (area_min[1], north), (area_max[1], south)):
            assert abs(corner - edge) < 768, f"{area} drifts {corner - edge:.0f} m past {edge}"
        origin = next((value for name, value in grids["areas"].items()
                       if name == area + ".zip.json"), None)
        assert origin, f"{area} has no recorded export origin"
        areas[area] = {
            "origin": origin,
            "bounds": [round(area_min[0], 2), round(area_max[0], 2),
                       round(area_min[1], 2), round(area_max[1], 2)],
            "toAtlas": rows,
            "chunks": chunks,
        }

    assert total_chunks == catalog["chunkCount"], \
        f"{total_chunks} chunks vs catalog {catalog['chunkCount']}"
    assert total_bytes == catalog["geometryBytes"], \
        f"{total_bytes} bytes vs catalog {catalog['geometryBytes']}"
    assert total_nodes == catalog["nodeCount"], \
        f"{total_nodes} nodes vs catalog {catalog['nodeCount']}"

    index = {
        "schemaVersion": 1,
        "cellMetres": catalog["cellMetres"],
        "areas": areas,
        # Authored landmarks keep priority; the corpus still ships their geometry.
        "landmarkBuildings": sorted(river.EXCLUDED_BUILDINGS),
        "legacySceneBounds": list(river.BOUNDS),
        "generatedFrom": str(corpus),
        "stats": {"areas": len(areas), "chunks": total_chunks, "nodes": total_nodes,
                  "bytes": total_bytes},
    }
    if write:
        (corpus / "index.json").write_bytes(json.dumps(index, separators=(",", ":")).encode())
    return index

def check_landmarks(corpus: Path, index: dict) -> None:
    """The alignment fixtures: Willis Tower and Marina City must land on their records."""
    landmarks = {
        "willis": (-282.44, 657.10),
        "marina": (305.9, -364.6),
    }
    for key, (east, south) in landmarks.items():
        best = None
        for area, record in index["areas"].items():
            rows = record["toAtlas"]
            for chunk in record["chunks"]:
                west, east_b, north, south_b = chunk[1], chunk[2], chunk[3], chunk[4]
                if not (west <= east <= east_b and north <= south <= south_b):
                    continue
                raw = (corpus / chunk[0]).read_bytes()
                magic, version, total, metadata_size, kind = struct.unpack_from("<4sIII4s", raw, 0)
                assert (magic, kind) == (b"glTF", b"JSON")
                meta = json.loads(raw[20:20 + metadata_size])
                for node in meta["nodes"]:
                    extras = node.get("extras", {})
                    # Landmarks stay in the corpus; the renderer skips drawing them.
                    if extras.get("type") != "building":
                        continue
                    low = [1e9] * 3
                    high = [-1e9] * 3
                    for primitive in meta["meshes"][node["mesh"]]["primitives"]:
                        accessor = meta["accessors"][primitive["attributes"]["POSITION"]]
                        view = meta["bufferViews"][accessor["bufferView"]]
                        start = 28 + metadata_size + view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
                        count = accessor["count"] * 3
                        values = struct.unpack_from("<" + "f" * count, raw, start)
                        for i in range(0, count, 3):
                            for k in range(3):
                                low[k] = min(low[k], values[i + k])
                                high[k] = max(high[k], values[i + k])
                    centre = [(low[k] + high[k]) / 2 for k in range(3)]
                    point = to_atlas(rows, *centre)
                    gap = math.hypot(point[0] - east, point[1] - south)
                    if best is None or gap < best[0]:
                        best = (gap, area, node.get("name"), round(high[1] - low[1], 1))
        assert best and best[0] < 60, f"{key} fixture drifted: {best}"
        print(f"fixture {key}: {best[0]:.1f} m from its landmark record ({best[2]}, {best[3]} m tall)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", nargs="?", default=str(DEFAULT_CORPUS), type=Path)
    parser.add_argument("--check", action="store_true", help="Compare against the existing index.")
    args = parser.parse_args()
    corpus = args.corpus.resolve()
    write = not args.check or not (corpus / "index.json").exists()
    index = build(corpus, write=write)
    if args.check:
        previous = json.loads((corpus / "index.json").read_text())
        assert previous == index, "The full-detail index does not match a fresh bake"
    check_landmarks(corpus, index)
    stats = index["stats"]
    print(f"indexed {stats['areas']} areas, {stats['chunks']} chunks, "
          f"{stats['nodes']} nodes, {stats['bytes']} bytes")


if __name__ == "__main__":
    main()
