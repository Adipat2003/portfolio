#!/usr/bin/env python3
"""Bake two gen-map preset B archives into separately loaded Atlas meshes."""
import argparse
from collections import Counter
import gzip
import importlib.util
import io
import json
import math
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("river_mesh", ROOT / "scripts/atlas-river-mesh.py")
river = importlib.util.module_from_spec(spec)
spec.loader.exec_module(river)
TILES = json.loads((ROOT / "content/atlas-neighborhoods.json").read_text())
DOWNTOWN = river.BOUNDS
ORIGIN = (41.8848, -87.6325)
DOWNTOWN_BOUNDS = (-1380, 1460, -1470, 1580)
MAX_TRIANGLES = 8_000
MAX_BYTES = 180_000
MAX_TREE_INSTANCES = 64
TREE_CELL = 140


def tangent(latitude, longitude):
    lat, lon = map(math.radians, (latitude, longitude))
    e2 = 0.00669437999014
    radius = 6378137 / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    east = (-math.sin(lon), math.cos(lon), 0)
    south = (math.sin(lat) * math.cos(lon), math.sin(lat) * math.sin(lon), -math.cos(lat))
    point = (radius * math.cos(lat) * math.cos(lon), radius * math.cos(lat) * math.sin(lon),
             radius * (1 - e2) * math.sin(lat))
    return point, east, south


def dot(left, right):
    return sum(a * b for a, b in zip(left, right))


def transform(origin, target=ORIGIN):
    point, east, south = tangent(*origin)
    base, *axes = tangent(*target)
    shift = tuple(a - b for a, b in zip(point, base))
    coefficients = [(dot(shift, axis), dot(east, axis), dot(south, axis)) for axis in axes]

    def place(vertex):
        x, height, z = vertex
        east_m, south_m = (offset + x * dx + z * dz for offset, dx, dz in coefficients)
        return east_m, height, south_m

    return place


def archive_features(path, origin):
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("scene_manifest.json"))
        crs = manifest["crs"]
        lat, lon = origin
        if (manifest["preset"] != "B" or crs["axis"] != "glTF y-up: x=east, y=up(z), z=-north"
                or crs["units"] != "m" or not crs["proj4"].startswith("+proj=tmerc ")
                or abs(crs["origin_lat"] - lat) > 1e-6 or abs(crs["origin_lon"] - lon) > 1e-6):
            raise ValueError(f"Unexpected preset or projection in {path.name}")
        for name in sorted(archive.namelist()):
            if not (name.startswith("Meshes_DCC/") and name.endswith(".glb")):
                continue
            with archive.open(name) as glb:
                metadata, binary = river.read_glb(glb)
            for node in metadata["nodes"]:
                extras = node.get("extras", {})
                if extras.get("type") not in {"building", "road", "tree", "water"}:
                    continue
                if type(extras.get("osm_id")) is not int or any(
                    key in node for key in ("matrix", "translation", "rotation", "scale")
                ):
                    raise ValueError(f"Invalid feature in {path.name}/{name}")
                primitives = metadata["meshes"][node["mesh"]]["primitives"]
                yield extras, primitives, metadata, binary


def downtown_building_ids(path):
    """Read legacy building IDs in the Atlas frame, even if the archive origin differs."""
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("scene_manifest.json"))
        crs = manifest["crs"]
        if (manifest["preset"] != "B" or crs["axis"] != "glTF y-up: x=east, y=up(z), z=-north"
                or crs["units"] != "m" or manifest["area_m"] != {"width": 4000, "height": 4000}):
            raise ValueError(f"Unexpected legacy archive format in {path.name}")
        source_origin = (crs["origin_lat"], crs["origin_lon"])
        if not (41.7 <= source_origin[0] <= 42.1 and -88.0 <= source_origin[1] <= -87.5):
            raise ValueError(f"Unexpected Chicago archive origin in {path.name}")
        place = transform(source_origin, ORIGIN)
        buildings = set()
        for name in sorted(archive.namelist()):
            if not (name.startswith("Meshes_DCC/") and name.endswith(".glb")):
                continue
            with archive.open(name) as glb:
                metadata, binary = river.read_glb(glb)
            for node in metadata["nodes"]:
                extras = node.get("extras", {})
                osm_id = extras.get("osm_id")
                if extras.get("type") != "building" or type(osm_id) is not int:
                    continue
                if any(key in node for key in ("matrix", "translation", "rotation", "scale")):
                    raise ValueError(f"Unexpected node transform in {path.name}/{name}")
                primitives = metadata["meshes"][node["mesh"]]["primitives"]
                low, high = river.position_bounds(metadata, primitives)
                center = place(tuple((a + b) / 2 for a, b in zip(low, high)))
                if DOWNTOWN_BOUNDS[0] <= center[0] <= DOWNTOWN_BOUNDS[1] and DOWNTOWN_BOUNDS[2] <= center[2] <= DOWNTOWN_BOUNDS[3]:
                    buildings.add(osm_id)
        return buildings


def inside(x, z, bounds):
    west, east, north, south = bounds
    return west <= x <= east and north <= z <= south


def road_faces(metadata, binary, primitive):
    if metadata["materials"][primitive["material"]]["name"] != "OSM_Road":
        return
    vertices = river.accessor(metadata, binary, primitive["attributes"]["POSITION"])
    sections = river.street_sections(vertices, river.accessor(metadata, binary, primitive["indices"]))
    if sections:
        for (a, b), (d, c) in zip(sections, sections[1:]):
            yield tuple((x, 0, z) for x, z in (a, b, c, d))
    else:
        yield from river.triangles(metadata, binary, primitive)


def export(source, tile, building_ids):
    bounds = tuple(tile["bounds"])
    west, east, north, south = bounds
    if any(min(east, other[1]) > max(west, other[0]) and min(south, other[3]) > max(north, other[2])
           for other in [DOWNTOWN, *(other["bounds"] for other in TILES if other is not tile)]):
        raise ValueError(f"Overlapping asset bounds for {tile['id']}")
    place = transform(tile["origin"])
    to_source = transform(ORIGIN, tile["origin"])
    for x in (west, east):
        for z in (north, south):
            sx, _, sz = to_source((x, 0, z))
            if not inside(sx, sz, (-2000, 2000, -2000, 2000)):
                raise ValueError(f"Tile {tile['id']} exceeds scene coverage")
    river.BOUNDS = bounds
    result = bytearray()
    river.draw_plane(result, (west, north), (east, south), river.GROUND, river.LAND)
    candidates, trees, water, roads, triangles = [], [], [], [], set()
    counts = Counter()
    for extras, primitives, metadata, binary in archive_features(source, tile["origin"]):
        kind, osm_id = extras["type"], extras["osm_id"]
        tags = extras.get("tags", {})
        if kind == "building":
            low, high = river.position_bounds(metadata, primitives)
            width, height, depth = (b - a for a, b in zip(low, high))
            corners = [place((x, 0, z)) for x in (low[0], high[0]) for z in (low[2], high[2])]
            if (osm_id in building_ids or width * depth < 100 or height < 3
                    or not all(inside(x, z, bounds) for x, _, z in corners)):
                continue
            roof = next((p for p in primitives
                         if "Roof" in metadata["materials"][p["material"]]["name"]), None)
            if roof is None:
                continue
            points = [place(p) for p in river.accessor(metadata, binary, roof["attributes"]["POSITION"])]
            batch = bytearray()
            river.compact_building(batch, points, river.GROUND, height, river.building_material(tags, osm_id),
                                   (osm_id % 7919) / 7919)
            if batch:
                candidates.append((-(width * depth) * math.sqrt(height), osm_id, batch))
            continue
        if kind == "tree":
            low, high = river.position_bounds(metadata, primitives)
            width = min(3, max(.9, (high[0] - low[0]) * .42))
            x, _, z = place(tuple((a + b) / 2 for a, b in zip(low, high)))
            if not (west + width <= x <= east - width and north + width <= z <= south - width):
                continue
            height = min(12, max(3, high[1] - low[1]))
            rank = (osm_id * 2_654_435_761) & 0xFFFFFFFF
            trees.append((rank, osm_id, x, z, height, width, (osm_id % 7919) / 7919))
            continue
        if kind == "water" and (tags.get("natural") == "water" or tags.get("waterway") in {"river", "canal"}):
            level, material = river.WATER, river.RIVER
        elif (kind == "road" and tags.get("highway") in river.STREET_CLASSES and
              tags.get("bridge") in (None, "no") and tags.get("tunnel") in (None, "no") and
              tags.get("layer") in (None, "0")):
            level, material = river.GROUND + .44, river.ASPHALT
        else:
            continue
        low, high = river.position_bounds(metadata, primitives)
        corners = [place((x, 0, z)) for x in (low[0], high[0]) for z in (low[2], high[2])]
        if (max(x for x, _, _ in corners) < west or min(x for x, _, _ in corners) > east
                or max(z for _, _, z in corners) < north or min(z for _, _, z in corners) > south):
            continue
        faces = road_faces if kind == "road" else river.triangles
        batch = bytearray()
        touches = False
        for primitive in primitives:
            for face in faces(metadata, binary, primitive):
                points = tuple((x, level, z) for x, _, z in map(place, face))
                for clipped in river.clip(points):
                    key = material, tuple(sorted(tuple(round(v * 16) for v in point) for point in clipped))
                    if key in triangles or len(set(key[1])) < 3:
                        continue
                    if not river.normal(*(tuple(v / 16 for v in point) for point in key[1])):
                        continue
                    triangles.add(key)
                    cut_axis, edge = (0, east) if tile["id"] == "west-loop" else (2, north)
                    touches |= any(p[cut_axis] == edge * 16 for p in key[1])
                    river.encode_triangle(batch, clipped, material, 0, up=True)
        if batch:
            if kind == "water":
                water.append((not touches, osm_id, batch))
            else:
                major = tags["highway"] in {"trunk", "primary", "secondary", "tertiary"}
                roads.append(((not touches, not major), osm_id, batch))
    for source_batches, budget, kind in ((water, 650, "water"), (roads, 3_850, "road")):
        limit = len(result) + budget * river.TRIANGLE_SIZE
        for _, _, batch in sorted(source_batches):
            if len(result) + len(batch) <= limit:
                result.extend(batch)
                counts[kind] += 1
    cells = {}
    for tree in trees:
        rank, osm_id, x, z, *_ = tree
        cell = math.floor(x / TREE_CELL), math.floor(z / TREE_CELL)
        previous = cells.get(cell)
        if previous is None or (rank, osm_id) < (previous[0], previous[1][1]):
            cells[cell] = rank, tree
    selected_trees = sorted(cells.values(), key=lambda item: (item[0], item[1][1]))[:MAX_TREE_INSTANCES]
    counts["source trees"] = len(trees)
    counts["trees"] = len(selected_trees)
    for _, tree in selected_trees:
        _, _, x, z, height, width, seed = tree
        river.render_tree(result, x, z, height, width, seed)
    tile_triangle_limit = MAX_TRIANGLES + len(selected_trees) * 8
    for _, osm_id, batch in sorted(candidates, key=lambda item: item[:2]):
        if osm_id not in building_ids and len(result) + len(batch) <= tile_triangle_limit * river.TRIANGLE_SIZE:
            result.extend(batch)
            building_ids.add(osm_id)
            counts["building"] += 1
    if not counts["building"] or not counts["road"]:
        raise ValueError(f"Incomplete scene in {tile['id']}")
    archive = io.BytesIO()
    with gzip.GzipFile(fileobj=archive, mode="wb", mtime=0) as stream:
        stream.write(result)
    compressed = archive.getvalue()
    if len(compressed) > MAX_BYTES:
        raise ValueError(f"Compressed mesh exceeds its budget in {tile['id']}")
    print(f"{tile['id']}: {len(compressed):,} bytes, {len(result) // river.TRIANGLE_SIZE:,} triangles, {dict(counts)}")
    return compressed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, help="Chicago-3D-genmap directory")
    parser.add_argument("downtown_archive", type=Path, help="original downtown Atlas export")
    parser.add_argument("--check", action="store_true", help="verify the checked-in meshes match a fresh export")
    args = parser.parse_args()
    building_ids = set(river.EXCLUDED_BUILDINGS) | downtown_building_ids(args.downtown_archive)
    outputs = [(tile["id"], export(args.archives / "offline" / tile["source"], tile, building_ids)) for tile in TILES]
    for name, content in outputs:
        target = ROOT / f"public/atlas-river/{name}.bin.gz"
        if args.check:
            if target.read_bytes() != content:
                raise ValueError(f"Checked-in mesh differs from the generated mesh: {target.name}")
        else:
            target.write_bytes(content)


if __name__ == "__main__":
    main()
