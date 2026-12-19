#!/usr/bin/env python3
"""Bake 65 locally archived Chicago areas into the primary Atlas vertex format."""
import argparse
from array import array
from collections import Counter, defaultdict
import gzip
import json
import math
from pathlib import Path
import re
from runpy import run_path
from statistics import median
import sys
import zipfile

from importlib.util import module_from_spec, spec_from_file_location

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("neighborhood_mesh", ROOT / "scripts/atlas-neighborhood-mesh.py")
neighborhood = module_from_spec(spec)
spec.loader.exec_module(neighborhood)
river = neighborhood.river
build_grid = json.loads((ROOT / "content/chicago-building-grid.json").read_text())
simplify = run_path(str(ROOT / "scripts/build-cta-basemap.py"))["simplify"]
protected = [river.BOUNDS, *(tile["bounds"] for tile in neighborhood.TILES)]
world = (-29400, 23100, -18375, 29400)  # West, east, north, south in Atlas metres.
step = 525
building_cell = 90
road_cell = 210
detail_buildings = 1_800
detail_street_triangles = 2_500
detail_arterial_triangles = 550
detail_triangles = 20_000
detail_bytes = 300_000
detail_tree_instances = 128
tree_cell = 140
road_widths = {
    "motorway": 15, "trunk": 13, "primary": 11, "secondary": 9, "tertiary": 7,
    "residential": 5, "unclassified": 5, "living_street": 4, "pedestrian": 4,
    "motorway_link": 7, "trunk_link": 6, "primary_link": 6, "secondary_link": 5, "tertiary_link": 5,
    "runway": 46, "taxiway": 20,
}
major_roads = {"motorway", "trunk", "primary", "secondary", "tertiary", "runway", "taxiway"}
origin, *axes = neighborhood.tangent(*neighborhood.ORIGIN)


def point(lat, lon):
    lat, lon = math.radians(lat), math.radians(lon)
    e2 = 0.00669437999014
    s, c = math.sin(lat), math.cos(lat)
    r = 6378137 / math.sqrt(1 - e2 * s * s)
    xyz = (r * c * math.cos(lon), r * c * math.sin(lon), r * (1 - e2) * s)
    delta = tuple(a - b for a, b in zip(xyz, origin))
    return tuple(neighborhood.dot(delta, axis) for axis in axes)


def dem(path, local_origin):
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("scene_manifest.json"))
        crs = manifest["crs"]
        if (manifest["preset"] != "B" or manifest["area_m"] != {"width": 4000, "height": 4000}
                or manifest["dem"]["zoom"] != 15 or "Terrarium" not in manifest["dem"]["name"]
                or (crs["origin_lat"], crs["origin_lon"]) != local_origin
                or not all(s["osm_timestamp"] == build_grid["snapshot"] for s in manifest["sectors"])):
            raise ValueError(f"Unexpected coverage or DEM in {path.name}")
        heightmap = manifest["heightmap"]
        raster = heightmap["unity"]
        if raster["byte_order"] != "little-endian" or raster["depth_bits"] != 16 or raster["flip_vertically"]:
            raise ValueError(f"Unexpected elevation format in {path.name}")
        samples = array("H", archive.read(raster["file"]))
    if sys.byteorder != "little":
        samples.byteswap()
    size = raster["size"]
    if len(samples) != size * size:
        raise ValueError(f"Invalid elevation raster in {path.name}")
    place = neighborhood.transform(neighborhood.ORIGIN, local_origin)
    low, high = heightmap["z_min_m"], heightmap["z_max_m"]

    def read(x, z):
        east, _, south = place((x, 0, z))
        if max(abs(east), abs(south)) <= 2000:
            px, pz = ((value + 2000) * (size - 1) / 4000 for value in (east, south))
            col, row = min(size - 2, int(px)), min(size - 2, int(pz))
            u, v = px - col, pz - row
            i = row * size + col
            north = samples[i] * (1 - u) + samples[i + 1] * u
            south = samples[i + size] * (1 - u) + samples[i + size + 1] * u
            return low + (north * (1 - v) + south * v) * (high - low) / 65535 - 181
        return None

    return read


def box_distance(x, z, box):
    west, east, north, south = box
    return math.hypot(max(west - x, x - east, 0), max(north - z, z - south, 0))


def terrain(elevation_sources):
    elevations = {}
    west, east, north, south = world
    for x in range(west, east + 1, step):
        for z in range(north, south + 1, step):
            # Average the overlapping DEM samples so original export boundaries leave no height seam.
            nearby = [(read(x, z), math.hypot(x - cx, z - cz))
                      for cx, cz, read in elevation_sources if abs(x - cx) < 2075 and abs(z - cz) < 2075]
            nearby = [(height, 1 / (1 + distance / 700)) for height, distance in nearby if height is not None]
            height = sum(height * weight for height, weight in nearby) / sum(weight for _, weight in nearby) if nearby else -8
            # Retain a continuous surface a little below the original scenes' flat ground.
            fade = min(1, max(0, min(box_distance(x, z, box) for box in protected) - step * math.sqrt(2)) / 1400)
            elevations[x, z] = round((-8 * (1 - fade) + height * fade) * 16) / 16
    mesh = bytearray()
    for x in range(west, east, step):
        for z in range(north, south, step):
            a, b, c, d = [(px, elevations[px, pz], pz) for px, pz in
                          ((x, z), (x, z + step), (x + step, z + step), (x + step, z))]
            river.encode_triangle(mesh, (a, b, c), river.LAND, 0)
            river.encode_triangle(mesh, (a, c, d), river.LAND, 0)

    def height_at(x, z):
        left = min(east - step, max(west, math.floor(x / step) * step))
        top = min(south - step, max(north, math.floor(z / step) * step))
        u = max(0, min(1, (x - left) / step))
        v = max(0, min(1, (z - top) / step))
        a, c = elevations[left, top], elevations[left + step, top + step]
        b = elevations[left, top + step] if v > u else elevations[left + step, top]
        return a * (1 - max(u, v)) + b * abs(u - v) + c * min(u, v)

    return mesh, height_at


def clip_interval(a, b, box):
    left, right = 0, 1
    for index, (low, high) in enumerate((box[:2], box[2:])):
        value, delta = a[index], b[index] - a[index]
        if not delta:
            if not low <= value <= high:
                return None
            continue
        limits = sorted(((low - value) / delta, (high - value) / delta))
        left, right = max(left, limits[0]), min(right, limits[1])
    return (left, right) if left < right else None


def uncovered(a, b, bounds):
    interval = clip_interval(a, b, bounds)
    intervals = [interval] if interval else []
    for box in protected:
        cut = clip_interval(a, b, box)
        if cut:
            intervals = [(l, r) for start, end in intervals
                         for l, r in ((start, min(end, cut[0])), (max(start, cut[1]), end)) if l < r]
    return intervals


def road_segments(points, bounds):
    for a, b in zip(points, points[1:]):
        dx, dz = (b[i] - a[i] for i in range(2))
        for start, end in uncovered(a, b, bounds):
            length = math.hypot(dx, dz) * (end - start)
            if length > 1.8:
                yield length, (a[0] + dx * start, a[1] + dz * start), (a[0] + dx * end, a[1] + dz * end)


def face(mesh, vertices, material):
    (x, _, z), (y, _, w), (v, _, s) = vertices
    area = (y - x) * (s - z) - (w - z) * (v - x)
    if abs(area) < 0.03:
        return
    if area > 0:
        vertices = (vertices[0], vertices[2], vertices[1])
    for xyz in vertices:
        mesh.extend(river.VERTEX.pack(*(round(value * 16) / 16 for value in xyz), 0, 1, 0, material, 0))


def spread(items, cell_size, location):
    ranks = Counter()
    ranked = []
    for item in sorted(items):
        x, z = location(item)
        cell = math.floor(x / cell_size), math.floor(z / cell_size)
        ranked.append((ranks[cell], item))
        ranks[cell] += 1
    return (item for _, item in sorted(ranked))


def select_tree_instances(candidates):
    """Choose a stable, spatially spread sample that fits the tile geometry budget."""
    cells = {}
    for tree in candidates:
        osm_id, x, z = tree[:3]
        cell = math.floor(x / tree_cell), math.floor(z / tree_cell)
        rank = (osm_id * 2_654_435_761) & 0xFFFFFFFF
        previous = cells.get(cell)
        if previous is None or (rank, osm_id) < (previous[0], previous[1][0]):
            cells[cell] = rank, tree
    selected = sorted(cells.values(), key=lambda item: (item[0], item[1][0]))[:detail_tree_instances]
    return [tree for _, tree in selected]


def render_city_tree(mesh, x, z, height, width, ground, seed):
    top = (x, ground + height, z)
    bottom = (x, ground + height * .22, z)
    ring = [(x + ox * width, ground + height * .63, z + oz * width)
            for ox, oz in ((1, 0), (0, -1), (-1, 0), (0, 1))]
    for first, second in zip(ring, ring[1:] + ring[:1]):
        river.encode_triangle(mesh, (top, first, second), river.FOLIAGE, seed)
        river.encode_triangle(mesh, (bottom, second, first), river.FOLIAGE, seed)


def street_center(item):
    _, a, b = item[3]
    return tuple((left + right) / 2 for left, right in zip(a, b))


def roads(mesh, segments, ground, triangle_limit):
    first = len(mesh)
    used = 0
    remaining = []
    for item in segments:
        _, _, _, segment, width, bridge = item
        length, (ax, az), (bx, bz) = segment
        parts = max(1, math.ceil(length / 145))
        if len(mesh) - first + parts * 2 * river.TRIANGLE_SIZE > triangle_limit * river.TRIANGLE_SIZE:
            remaining.append(item)
            continue
        dx, dz = bx - ax, bz - az
        ox, oz = dz * width / (2 * length), -dx * width / (2 * length)
        previous = None
        for n in range(parts + 1):
            x, z = ax + dx * n / parts, az + dz * n / parts
            level = ground(x, z) + (4.25 if bridge else .42)
            pair = ((x + ox, level, z + oz), (x - ox, level, z - oz))
            if previous:
                face(mesh, (*previous, pair[1]), river.ASPHALT)
                face(mesh, (previous[0], pair[1], pair[0]), river.ASPHALT)
            previous = pair
        used += 1
    return used, remaining


def airport_runways(mesh, ground):
    runways = json.loads((ROOT / "content/atlas-airport-runways.json").read_text())["runways"]
    segments = []
    for i, runway in enumerate(runways):
        a, b = (point(*end) for end in runway["ends"])
        length = math.dist(a, b)
        segments.append((0, -length, i, (length, a, b), runway["width"], False))
    count, _ = roads(mesh, sorted(segments), lambda x, z: ground(x, z) + .85, 600)
    assert count == len(runways)
    return count


def triangle_outline(outline):
    def cross(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])

    outline = list(dict.fromkeys(outline))
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, outline[1:] + outline[:1]))
    if area < 0:
        outline.reverse()
    while len(outline) > 3:
        for i, b in enumerate(outline):
            a, c = outline[i - 1], outline[(i + 1) % len(outline)]
            if cross(a, b, c) <= 0.001:
                continue
            if any(cross(a, b, p) >= 0 and cross(b, c, p) >= 0 and cross(c, a, p) >= 0
                   for p in outline if p not in (a, b, c)):
                continue
            yield a, b, c
            outline.pop(i)
            break
        else:
            return
    if len(outline) == 3:
        yield tuple(outline)


def surfaces(mesh, ground):
    basemap = json.loads((ROOT / "content/chicago-basemap.json").read_text())
    projection = basemap["metadata"]["projection"]
    lat, lon = projection["origin"]
    units = math.degrees(projection["metresPerUnit"] / projection["radius"])
    lon_units = units / math.cos(math.radians(lat))
    river.BOUNDS = world
    for layer, material in (("parks", river.FOLIAGE), ("water", river.RIVER)):
        for feature in basemap[layer]:
            lake = feature["name"] == "LAKE MICHIGAN"
            # shortcut: covers source polygon rings individually, upgrade if small island or park holes matter at city scale.
            for path in feature["path"].split("Z"):
                outline = [point(lat - float(z) * units, lon + float(x) * lon_units)
                           for x, z in re.findall(r"([\d.-]+),([\d.-]+)", path)]
                for triangle in triangle_outline(outline):
                    vertices = tuple((x, max(-5.25, ground(x, z) + .45) if lake else
                                      ground(x, z) + (.63 if layer == "water" else .22), z) for x, z in triangle)
                    for clipped in river.clip(vertices):
                        face(mesh, clipped, material)


def legacy_buildings():
    slots = defaultdict(list)
    materials = {river.ROOF, river.GLASS, river.STONE, river.DARK_GLASS,
                 *river.FACADE_MATERIALS.values(), river.ROOF_EDGE}
    for name in ("riverfront", *(tile["id"] for tile in neighborhood.TILES)):
        raw = gzip.decompress((ROOT / f"public/atlas-river/{name}.bin.gz").read_bytes())
        previous = None
        footprint = []
        # The original mesh groups each building in a contiguous batch with a shared seed.
        for x, _, z, _, _, _, material, seed in river.VERTEX.iter_unpack(raw):
            if material not in materials:
                continue
            if seed != previous:
                if footprint:
                    add_footprint(slots, footprint)
                    footprint = []
                previous = seed
            footprint.append((x, z))
        if footprint:
            add_footprint(slots, footprint)
    return slots


def add_footprint(slots, points):
    box = footprint_bounds(points)
    for cell in footprint_cells(box):
        slots[cell].append(box)


def footprint_bounds(points):
    xs, zs = zip(*points)
    return min(xs), max(xs), min(zs), max(zs)


def footprint_cells(box):
    west, east, north, south = box
    return ((col, row) for col in range(math.floor(west / 60), math.floor(east / 60) + 1)
            for row in range(math.floor(north / 60), math.floor(south / 60) + 1))


def overlaps_legacy(points, slots):
    west, east, north, south = bounds = footprint_bounds(points)
    # shortcut: use bounding boxes until preserving infill in legacy courtyards matters.
    return any(min(east, e) - max(west, w) > 1 and min(south, s) - max(north, n) > 1
               for cell in footprint_cells(bounds) for w, e, n, s in slots.get(cell, ()))


def source_features(path, bounds, legacy):
    data = json.loads(path.read_bytes())
    if data["osm3s"]["timestamp_osm_base"] != build_grid["snapshot"]:
        raise ValueError(f"OSM snapshot mismatch in {path.name}")
    buildings, trees = [], []
    arterials, streets = [], []
    for element in data["elements"]:
        tags = element.get("tags", {})
        osm_id = element["id"]
        if element["type"] == "node" and tags.get("natural") == "tree":
            x, z = point(element["lat"], element["lon"])
            height = river.tag_metres(tags.get("height")) or 8.0
            height = min(12, max(3, height))
            crown = river.tag_metres(tags.get("diameter_crown"))
            width = min(3, max(.9, crown / 2 if crown else height * .25))
            west, east, north, south = bounds
            if (west + width <= x <= east - width and north + width <= z <= south - width
                    and not any(box_distance(x, z, box) == 0 for box in protected)):
                trees.append((osm_id, x, z, height, width, (osm_id % 7919) / 7919))
            continue
        kind = tags.get("highway", tags.get("aeroway"))
        building = tags.get("building:part", tags.get("building"))
        if element["type"] != "way" or not (kind in road_widths or building not in (None, "no")):
            continue
        geometry = element.get("geometry", [])
        if len(geometry) < 2:
            continue
        points = [point(p["lat"], p["lon"]) for p in geometry]
        if kind in road_widths and tags.get("tunnel") in (None, "no"):
            width = min(85, river.tag_metres(tags.get("width")) or road_widths[kind])
            major = kind in major_roads
            priority = 0 if kind in {"motorway", "trunk", "primary", "runway"} else 1
            if kind == "tertiary" and not tags.get("name"):
                continue
            for segment in road_segments(simplify(points, 5 if major else 2.5), bounds):
                (arterials if major else streets).append((priority, -segment[0], osm_id, segment, width,
                                                         tags.get("bridge") not in (None, "no")))
        elif building and geometry[0] == geometry[-1] and len(points) >= 4:
            x, z = (sum(axis) / (len(points) - 1) for axis in zip(*points[:-1]))
            west, east, north, south = bounds
            if not (west <= x < east and north <= z < south):
                continue
            area = abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:]))) / 2
            if area < 30 or osm_id in river.EXCLUDED_BUILDINGS or overlaps_legacy(points, legacy):
                continue
            height = river.tag_metres(tags.get("height")) or 3.15 * river.tag_metres(tags.get("building:levels"))
            if not height:
                height = 4.5 if building in {"house", "detached", "garage", "garages"} else 7 + osm_id % 4
            seed = (osm_id % 7919) / 7919
            buildings.append((-min(area, 9000) * math.sqrt(height), osm_id, x, z, height, seed, tags, points))
    return buildings, arterials, streets, trees


def structures(overview, detail, ground, candidates):
    broad = set()
    blocks = set()
    counts = Counter(buildings=0, residential=0, legacyInfill=0)
    for _, osm_id, x, z, height, seed, tags, points in spread(candidates, building_cell, lambda item: item[2:4]):
        if counts["buildings"] >= detail_buildings:
            break
        inside_legacy = any(box_distance(x, z, box) == 0 for box in protected)
        batch = bytearray()
        # Sink the walls into the terrain and the original flat scene overlays.
        level = min(ground(px, pz) for px, pz in points) - .22
        kind = tags.get("building")
        residential = kind in {"house", "detached", "semidetached_house", "terrace", "residential", "apartments"}
        material = river.building_material(tags, osm_id)
        if residential and not (tags.get("building:material") or tags.get("building:colour")):
            material = river.WARM_MASONRY
        river.compact_building(batch, [(px, 0, pz) for px, pz in points], level, min(430, height), material, seed)
        if not batch:
            continue
        coarse_block = math.floor(x / 1050), math.floor(z / 1050)
        if not inside_legacy and coarse_block not in broad and len(broad) < 12:
            overview.extend(batch)
            broad.add(coarse_block)
        elif len(detail) + len(batch) <= detail_triangles * river.TRIANGLE_SIZE:
            detail.extend(batch)
            blocks.add((math.floor(x / building_cell), math.floor(z / building_cell)))
            counts["buildings"] += 1
            counts["residential"] += residential
            counts["legacyInfill"] += inside_legacy
    return {**counts, "buildingCells": len(blocks)}, len(broad)


def save(path, content, check):
    if check:
        if path.read_bytes() != content:
            raise ValueError(f"Checked-in asset differs from the generated output: {path.name}")
    else:
        path.write_bytes(content)


def mesh_asset(name, bounds, mesh, counts, max_bytes, check):
    if not mesh or len(mesh) % river.TRIANGLE_SIZE:
        raise ValueError(f"Invalid vertex stream for {name}")
    output = gzip.compress(mesh, compresslevel=6, mtime=0)
    # Normalize Gzip's platform byte for reproducibility across Python versions.
    output = output[:9] + b"\xff" + output[10:]
    if len(output) > max_bytes:
        raise ValueError(f"Compressed mesh exceeds {max_bytes} bytes for {name}: {len(output)}")
    save(ROOT / f"public/atlas-river/{name}.bin.gz", output, check)
    record = {"id": name, "bounds": bounds, "bytes": len(output), "triangles": len(mesh) // river.TRIANGLE_SIZE,
              **counts}
    print(record, flush=True)
    return record


def grid_index(filename):
    return tuple(map(int, re.fullmatch(r"chicago-r(\d+)-c(\d+)\.zip\.json", filename).groups()))


def bounds_for(filename, east_zero, south_zero, spacing):
    row, col = grid_index(filename)
    x, z = east_zero + col * spacing, south_zero - row * spacing
    half = spacing / 2
    return (x - half, x + half, z - half, z + half)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, help="Chicago-3D-genmap directory")
    parser.add_argument("--check", action="store_true", help="verify assets against a fresh export")
    args = parser.parse_args()
    offline = args.archives / "offline"
    areas = build_grid["areas"]
    spacing = build_grid["spacingMetres"]
    origins = []
    for name, (lon, lat) in areas.items():
        x, z = point(lat, lon)
        row, col = grid_index(name)
        origins.append((x - col * spacing, z + row * spacing))
    west0, south0 = (round(median(values) / 10) * 10 for values in zip(*origins))
    assert len(areas) == 65 and len({tuple(origin) for origin in areas.values()}) == 65
    assert uncovered((-1450, 0), (1620, 0), world) == [(2910 / 3070, 1)]
    sources = [(*point(lat, lon), dem(offline / Path(name).stem, (lat, lon)))
               for name, (lon, lat) in sorted(areas.items())]
    overview, ground = terrain(sources)
    del sources
    surfaces(overview, ground)
    counts = Counter()
    tiles = []
    legacy = legacy_buildings()
    for name in sorted(areas):
        bounds = bounds_for(name, west0, south0, spacing)
        detail = bytearray()
        buildings, arterials, streets, trees = source_features(offline / "source-osm" / name, bounds, legacy)
        main_roads, remaining = roads(overview, sorted(arterials), ground, 410)
        counts["roads"] += main_roads
        connecting_roads, _ = roads(detail, spread(remaining, road_cell, street_center), ground, detail_arterial_triangles)
        local_roads, _ = roads(detail, spread(streets, road_cell, street_center), ground, detail_street_triangles)
        selected_trees = select_tree_instances(trees)
        for _, x, z, height, width, seed in selected_trees:
            render_city_tree(detail, x, z, height, width, ground(x, z), seed)
        local_buildings, broad_buildings = structures(overview, detail, ground, buildings)
        counts["buildings"] += broad_buildings
        metrics = {"roads": local_roads + connecting_roads, "sourceRoadSegments": len(streets) + len(remaining),
                   "sourceBuildings": len(buildings), "sourceTrees": len(trees),
                   "treeInstances": len(selected_trees), "treeTriangles": len(selected_trees) * 8,
                   **local_buildings}
        tiles.append(mesh_asset(name.split(".")[0], bounds, detail, metrics, detail_bytes, args.check))
    counts["runways"] = airport_runways(overview, ground)
    manifest = {"overview": mesh_asset("city-overview", world, overview, dict(counts), 850_000, args.check),
                "tiles": tiles}
    save(ROOT / "content/atlas-city-meshes.json", (json.dumps(manifest, indent=2) + "\n").encode(), args.check)


if __name__ == "__main__":
    main()
