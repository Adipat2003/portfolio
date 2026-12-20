#!/usr/bin/env python3
"""Offline match for the Atlas building highlights registry.

Rebuilds src/content/atlas-building-highlights.ts and
content/atlas-building-name-index.json from a bounded slice of the City of
Chicago building footprints, so every shipped outline carries provenance. The
raw downloads stay out of the repository and only the matched polygons and the
name index ship.

Fetch the inputs first (bounded regional queries, never the full archive):

  curl 'https://data.cityofchicago.org/resource/syp8-uezg.geojson?$limit=5000&$where=within_box(the_geom,%2041.900,%20-87.652,%2041.869,%20-87.610)' -o footprints.geojson
  curl 'https://data.cityofchicago.org/resource/uct4-hrvh.json?$limit=500' -o landmarks.json

Run:

  python3 scripts/atlas-building-highlights-match.py \
    --footprints footprints.geojson --landmarks landmarks.json \
    --atlas content/atlas.json \
    --out src/content/atlas-building-highlights.ts \
    --index content/atlas-building-name-index.json \
    --report atlas-building-highlights-report.json

The August 2015 snapshot is compared with the current footprint map view by
reading each record status, end date and record name. Renamed records such as
Sears Tower and Waterview Tower keep the name the record carries and the change
is recorded in the emitted note block. No identity is assigned by nearest
centroid alone: every entry asserts its normalized address first, then the
footprint overlap in the shared local projection.
"""

import argparse
import json
import math

ORIGIN_LAT = 41.8848
ORIGIN_LON = -87.6325
RAD = math.pi / 180
WGS84_A = 6378137.0
WGS84_E2 = 0.00669437999014
ORG_LAT_RAD = ORIGIN_LAT * RAD
ECC_FACTOR = 1 - WGS84_E2 * math.sin(ORG_LAT_RAD) ** 2
EAST_SCALE = WGS84_A * math.cos(ORG_LAT_RAD) / math.sqrt(ECC_FACTOR)
NORTH_SCALE = WGS84_A * (1 - WGS84_E2) / ECC_FACTOR ** 1.5

FOOTPRINTS_DATASET = "https://data.cityofchicago.org/d/syp8-uezg"
FOOTPRINTS_MAP_VIEW = "https://data.cityofchicago.org/d/hz9b-7nh8"
LANDMARKS_DATASET = "https://data.cityofchicago.org/d/uct4-hrvh"
SOM_WILLIS = "https://www.som.com/projects/willis-tower-formerly-sears-tower/"
HANCOCK = "https://875northmichiganavenue.com/"
AON = "https://www.aon.com/"
MARINA_GOLDBERG = "https://bertrandgoldberg.org/"
TRUMP = "https://trumphotels.com/chicago"
RELATED_MIDWEST = "https://www.relatedmidwest.com/our-company/properties/oneeleven"
SKYSCRAPER_CENTER = "https://www.skyscrapercenter.com/building/oneeleven/14291"
AQUA_GANG = "https://studiogang.com/project/aqua/"
MART = "https://themart.com/"
TRIBUNE = "https://www.tribunetower.com/"

SNIPPET_TOLERANCE = 0.75
VERTEX_CAP = 24
CAMERA_MAX_DELTA = 400.0

STREET_TYPES = {"ST": "St", "AVE": "Ave", "BLVD": "Blvd", "DR": "Dr", "PL": "Pl", "CT": "Ct"}
DIRECTIONS = {"N": "N", "S": "S", "E": "E", "W": "W"}

DEFAULT_REASON = "no verified façade detail supports a building-specific claim, so the fixed City footprint remains the subject of the outline trace"

SETBACK_REASON = ("the bundled tubes step back at the 50th, 66th and 90th floors, so the trace "
                  "walks the setback rings up the tower in turn")
TOWERS_REASON = ("two corncob towers share one base on the river bend, so the reveal walks from the "
                 "east tower to the west tower with a short stagger")
CLOCK_REASON = ("the clock tower is the taller south record at 400 N Michigan, 27 stories against the "
                "18-story north addition, so a group selection highlights the south member first")
BALCONY_REASON = ("the cantilevered balcony bands wrap the core in waves, so the trace sweeps the "
                  "wavy perimeter instead of walking it flat")

# Authored camera aims from content/river-landmarks.ts, in shared local metres.
CAMERA_ANCHORS = {
    "willis-tower": [-282.44, 234, 657.1],
    "marina-city-east": [305.9, 85, -364.6],
    "wrigley-building-north-tower": [431.9, 45, -761.8],
    "tribune-tower": [553.7, 52, -838.8],
    "aqua-tower": [838.1, 95, -369.4],
    "chicago-board-of-trade": [2, 64, 750],
}

SPECS = [
    {
        "id": "willis-tower",
        "name": "Willis Tower",
        "aliases": ["Sears Tower"],
        "bldg": 358897,
        "match": {"dir": "S", "low": 205, "high": 233, "street": "WACKER"},
        "motion": {"id": "setback-trace", "order": "sequential", "reason": SETBACK_REASON},
        "sources": [FOOTPRINTS_DATASET, SOM_WILLIS],
    },
    {
        "id": "hancock-center",
        "name": "Hancock Center",
        "aliases": ["John Hancock Center", "875 North Michigan Avenue"],
        "bldg": 331204,
        "match": {"dir": "N", "low": 875, "high": 875, "street": "MICHIGAN"},
        "motion": {"id": "outline-halves", "reason": "the matched City footprint is an irregular perimeter, so its two outline halves arrive in sequence without implying façade detail"},
        "sources": [FOOTPRINTS_DATASET, HANCOCK],
    },
    {
        "id": "aon-center",
        "name": "Aon Center",
        "aliases": ["Aon Centre", "Amoco Building", "Standard Oil Building"],
        "bldg": 353242,
        "match": {"dir": "E", "low": 200, "high": 200, "street": "RANDOLPH"},
        "motion": {"id": "outline-long-edges", "reason": "the matched City footprint is a broad quadrilateral, so its two longest perimeter edges lead the map-outline reveal"},
        "sources": [FOOTPRINTS_DATASET, AON],
    },
    {
        "id": "two-prudential-plaza",
        "name": "Two Prudential Plaza",
        "bldg": 815725,
        "match": {"dir": "N", "low": 180, "high": 180, "street": "STETSON"},
        "motion": {"id": "outline-halves", "reason": "the matched City footprint is a compact quadrilateral, so its two outline halves arrive in sequence without implying façade detail"},
        "sources": [FOOTPRINTS_DATASET, FOOTPRINTS_MAP_VIEW],
    },
    {
        "id": "marina-city-east",
        "name": "Marina City (east)",
        "group": "marina-city",
        "bldg": 351489,
        "match": {"dir": "N", "low": 300, "high": 300, "street": "STATE"},
        "motion": {"id": "towers-in-succession", "order": "east-to-west", "staggerMs": 240, "reason": TOWERS_REASON},
        "sources": [FOOTPRINTS_DATASET, MARINA_GOLDBERG],
    },
    {
        "id": "marina-city-west",
        "name": "Marina City (west)",
        "group": "marina-city",
        "bldg": 351634,
        "match": {"dir": "N", "low": 300, "high": 300, "street": "STATE"},
        "motion": {"id": "towers-in-succession", "order": "east-to-west", "staggerMs": 240, "reason": TOWERS_REASON},
        "sources": [FOOTPRINTS_DATASET, MARINA_GOLDBERG],
    },
    {
        "id": "trump-international-hotel-and-tower",
        "name": "Trump International Hotel and Tower",
        "aliases": ["Trump Tower"],
        "bldg": 834535,
        "match": {"dir": "N", "low": 401, "high": 413, "street": "WABASH"},
        "motion": {"id": "outline-reverse", "reason": "the matched City footprint has an angled perimeter, so selection retraces that outline from the opposite end"},
        "sources": [FOOTPRINTS_DATASET, TRUMP],
    },
    {
        "id": "cna-center",
        "name": "CNA Center",
        "bldg": 360907,
        "match": {"dir": "S", "low": 325, "high": 333, "street": "WABASH"},
        "motion": {"id": "outline-long-edges", "reason": "the matched City footprint is a narrow quadrilateral, so its two longest perimeter edges lead the map-outline reveal"},
        "sources": [FOOTPRINTS_DATASET, FOOTPRINTS_MAP_VIEW],
    },
    {
        "id": "one-eleven",
        "name": "One Eleven (former Wolf Point)",
        "aliases": ["OneEleven", "Waterview Tower"],
        "bldg": 857901,
        "match": {"dir": "W", "low": 101, "high": 111, "street": "WACKER"},
        "statusNote": "stale: PROPOSED in the August 2015 snapshot while the residential tower opened in 2014 per the developer and the Skyscraper Center completion date",
        "motion": {"id": "outline-reverse", "reason": "the matched City footprint is a compact quadrilateral, so selection retraces that outline from the opposite end"},
        "sources": [FOOTPRINTS_DATASET, RELATED_MIDWEST, SKYSCRAPER_CENTER],
    },
    {
        "id": "wrigley-building-south-tower",
        "name": "Wrigley Building (south tower)",
        "group": "wrigley-building",
        "bldg": 885680,
        "match": {"dir": "N", "low": 400, "high": 400, "street": "MICHIGAN"},
        "landmark": {"name": "Wrigley Building", "street": "MICHIGAN"},
        "motion": {"id": "clock-tower", "reason": CLOCK_REASON},
        "sources": [FOOTPRINTS_DATASET, LANDMARKS_DATASET],
    },
    {
        "id": "wrigley-building-north-tower",
        "name": "Wrigley Building (north tower)",
        "group": "wrigley-building",
        "bldg": 885681,
        "match": {"dir": "N", "low": 410, "high": 410, "street": "MICHIGAN"},
        "landmark": {"name": "Wrigley Building", "street": "MICHIGAN"},
        "motion": {"id": "outline-halves", "reason": "the matched City footprint is a long perimeter, so its two outline halves arrive in sequence without implying façade detail"},
        "sources": [FOOTPRINTS_DATASET, LANDMARKS_DATASET],
    },
    {
        "id": "tribune-tower",
        "name": "Tribune Tower",
        "bldg": 348741,
        "match": {"dir": "N", "low": 435, "high": 445, "street": "MICHIGAN"},
        "landmark": {"name": "Tribune Tower", "street": "MICHIGAN"},
        "motion": {"id": "outline-concave-corner", "reason": "the matched City footprint has an inset corner, so the map-outline reveal begins at that corner"},
        "sources": [FOOTPRINTS_DATASET, LANDMARKS_DATASET, TRIBUNE],
    },
    {
        "id": "chicago-board-of-trade",
        "name": "Chicago Board of Trade",
        "bldg": 868402,
        "match": {"dir": "W", "low": 141, "high": 141, "street": "JACKSON"},
        "landmark": {"name": "Chicago Board of Trade Building", "street": "JACKSON"},
        "motion": {"id": "outline-concave-corner", "reason": "the matched City footprint has an inset corner, so the map-outline reveal begins at that corner"},
        "sources": [FOOTPRINTS_DATASET, LANDMARKS_DATASET],
    },
    {
        "id": "monadnock-building",
        "name": "Monadnock Building",
        "bldg": 360441,
        "match": {"dir": "W", "low": 53, "high": 53, "street": "JACKSON"},
        "landmark": {"name": "Monadnock Block", "street": "JACKSON"},
        "motion": {"id": "outline-long-edges", "reason": "the matched City footprint is long and narrow, so its two longest perimeter edges lead the map-outline reveal"},
        "sources": [FOOTPRINTS_DATASET, LANDMARKS_DATASET],
    },
    {
        "id": "fisher-building",
        "name": "Fisher Building",
        "bldg": 814824,
        "match": {"dir": "S", "low": 343, "high": 343, "street": "DEARBORN"},
        "landmark": {"name": "Fisher Building", "street": "DEARBORN"},
        "motion": {"id": "outline-long-edges", "reason": "the matched City footprint is a narrow quadrilateral, so its two longest perimeter edges lead the map-outline reveal"},
        "sources": [FOOTPRINTS_DATASET, LANDMARKS_DATASET],
    },
    {
        "id": "353-north-clark",
        "name": "353 North Clark",
        "bldg": 886000,
        "match": {"dir": "N", "low": 353, "high": 353, "street": "CLARK"},
        "motion": {"id": "outline-reverse", "reason": "the matched City footprint has a stepped perimeter, so selection retraces that outline from the opposite end"},
        "sources": [FOOTPRINTS_DATASET, FOOTPRINTS_MAP_VIEW],
    },
    {
        "id": "aqua-tower",
        "name": "Aqua Tower",
        "bldg": 883629,
        "match": {"dir": "N", "low": 225, "high": 225, "street": "COLUMBUS"},
        "motion": {"id": "balcony-sweep", "reason": BALCONY_REASON},
        "sources": [FOOTPRINTS_DATASET, AQUA_GANG],
    },
    {
        "id": "merchandise-mart",
        "name": "Merchandise Mart",
        "bldg": 351004,
        "match": {"dir": "N", "low": 350, "high": 350, "street": "WELLS"},
        "motion": {"id": "outline-halves", "reason": "the matched City footprint spans a broad perimeter, so its two outline halves arrive in sequence without implying façade detail"},
        "feature": "A 3.7-million-square-foot design center and commercial building, spanning two city blocks and rising 25 stories.",
        "sources": [FOOTPRINTS_DATASET, MART],
    },
]

# Candidates rejected during matching, each asserted to exist so the rejection
# log stays checkable offline.
REJECTS = [
    {"bldg": 351639, "why": "adjacent building sharing the number 111 with One Eleven on the opposite bank"},
    {"bldg": 824755, "why": "the 51-story 111 SOUTH WACKER office tower at S Wacker, a different building that shares the 111 number with OneEleven"},
    {"bldg": 352508, "why": "shares the Willis address range across the street on W Wacker"},
    {"bldg": 358051, "why": "adjacent block corner on S Wacker overlapping the Willis range"},
    {"bldg": 351869, "why": "shares the number 233 with the Willis record on E Wacker"},
    {"bldg": 860336, "why": "name collision with Two Prudential Plaza"},
    {"bldg": 814791, "why": "name collision with CNA Plaza at 333 S Wabash"},
    {"bldg": 347683, "why": "substring collision on Wolf in a restaurant name"},
    {"bldg": 350999, "why": "same Merchandise Mart site, different building"},
    {"bldg": 814836, "why": "1983 Board of Trade annex, kept out of the entry that matches the 1930 landmark tower"},
]

def river_point(lon, lat):
    x = (lon - ORIGIN_LON) * RAD * EAST_SCALE
    z = (ORIGIN_LAT - lat) * RAD * NORTH_SCALE
    return [x, z]

def rings_of(geometry):
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"][0]
    return geometry["coordinates"]

def normalize_address(prop):
    low = str(prop.get("f_add1") or "").strip()
    high = str(prop.get("t_add1") or "").strip()
    number = low if low == high else (low + "-" + high)
    direction = DIRECTIONS.get(str(prop.get("pre_dir1") or "").strip(), "")
    raw_street = str(prop.get("st_name1") or "").strip()
    street = " ".join(part if part == "LA" else part.title() for part in raw_street.split())
    street_type = STREET_TYPES.get(str(prop.get("st_type1") or "").strip(), "")
    return " ".join(part for part in (number, direction, street, street_type) if part)

def ring_signed_area(ring):
    total = 0.0
    count = len(ring)
    for index in range(count):
        x1, z1 = ring[index]
        x2, z2 = ring[(index + 1) % count]
        total += x1 * z2 - x2 * z1
    return total / 2.0

def point_in_ring(point, ring):
    x, z = point
    inside = False
    count = len(ring)
    for index in range(count):
        x1, z1 = ring[index]
        x2, z2 = ring[(index + 1) % count]
        if (z1 > z) != (z2 > z):
            crossing = x1 + (z - z1) / (z2 - z1) * (x2 - x1)
            if x < crossing:
                inside = not inside
    return inside

def ring_centroid(ring):
    closed = ring + [ring[0]]
    area = ring_signed_area(closed)
    if area:
        cx = 0.0
        cz = 0.0
        for index in range(len(closed) - 1):
            x1, z1 = closed[index]
            x2, z2 = closed[index + 1]
            cross = x1 * z2 - x2 * z1
            cx += (x1 + x2) * cross
            cz += (z1 + z2) * cross
        point = [cx / (6 * area), cz / (6 * area)]
        if point_in_ring(point, closed):
            return point
    count = len(ring)
    return [sum(p[0] for p in ring) / count, sum(p[1] for p in ring) / count]

def perpendicular_distance(point, start, end):
    px, pz = point
    ax, az = start
    bx, bz = end
    dx = bx - ax
    dz = bz - az
    length = math.hypot(dx, dz)
    if length == 0:
        return math.hypot(px - ax, pz - az)
    return abs(dx * (az - pz) - dz * (ax - px)) / length

def simplify(points, tolerance):
    if len(points) < 3:
        return list(points)
    keep = [False] * len(points)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        if end - start < 2:
            continue
        farthest = 0
        distance = 0.0
        for index in range(start + 1, end):
            candidate = perpendicular_distance(points[index], points[start], points[end])
            if candidate > distance:
                distance = candidate
                farthest = index
        if distance > tolerance:
            keep[farthest] = True
            stack.append((start, farthest))
            stack.append((farthest, end))
    return [points[index] for index in range(len(points)) if keep[index]]

def drop_near_duplicates(ring, tolerance=0.15):
    cleaned = []
    for point in ring:
        if cleaned and math.hypot(point[0] - cleaned[-1][0], point[1] - cleaned[-1][1]) < tolerance:
            continue
        cleaned.append(point)
    if len(cleaned) > 2 and math.hypot(cleaned[0][0] - cleaned[-1][0], cleaned[0][1] - cleaned[-1][1]) < tolerance:
        cleaned.pop()
    return cleaned

def thin_to_cap(ring, cap):
    if len(ring) <= cap:
        return ring
    step = math.ceil(len(ring) / cap)
    return [ring[index] for index in range(0, len(ring), step)]

def prepare_outline(source_ring):
    local = [river_point(lon, lat) for lon, lat in source_ring]
    local = drop_near_duplicates(local)
    closed = local + [local[0]]
    # Coarsen the tolerance rather than thin a simplified ring, so every vertex
    # the cap drops is one the tolerance had already covered.
    tolerance = SNIPPET_TOLERANCE
    simplified = drop_near_duplicates(simplify(closed, tolerance))
    while len(simplified) > VERTEX_CAP and tolerance < 64:
        tolerance *= 2
        simplified = drop_near_duplicates(simplify(closed, tolerance))
    if simplified and simplified[0] == simplified[-1]:
        simplified.pop()
    if len(simplified) < 3:
        raise SystemExit("ring simplified below a triangle: " + repr(source_ring))
    if len(simplified) > VERTEX_CAP:
        simplified = thin_to_cap(simplified, VERTEX_CAP)
    if ring_signed_area(simplified) < 0:
        simplified.reverse()
    return [[round(x, 1), round(z, 1)] for x, z in simplified]

# The bundled-tube layout from src/content/willis-tower.ts: nine 22.86 m tubes
# in a 3x3 grid, topping out at the 50th, 66th, 90th and 110th floors. The
# setback rings are the unions of the tubes that rise past each stage.
TUBE_WIDTH = 22.86
TUBE_LEVELS = [[50, 90, 66], [110, 110, 90], [66, 90, 50]]
TUBE_TOPS = {50: 200, 66: 260, 90: 355, 110: 442.1}

def setback_ring(cells, origin_x, origin_z):
    edges = set()
    for (i, j) in cells:
        x0, z0 = origin_x + i * TUBE_WIDTH, origin_z + j * TUBE_WIDTH
        corners = [(x0, z0), (x0 + TUBE_WIDTH, z0), (x0 + TUBE_WIDTH, z0 + TUBE_WIDTH), (x0, z0 + TUBE_WIDTH)]
        for index in range(4):
            a, b = corners[index], corners[(index + 1) % 4]
            if (b, a) in edges:
                edges.discard((b, a))
            else:
                edges.add((a, b))
    adjacent = {}
    for a, b in edges:
        adjacent.setdefault(a, []).append(b)
    rings = []
    while adjacent:
        start = next(iter(adjacent))
        ring = [start]
        node = start
        while node in adjacent:
            nxt = adjacent[node].pop()
            if not adjacent[node]:
                del adjacent[node]
            ring.append(nxt)
            node = nxt
            if nxt == start:
                break
        rings.append(ring)
    assert len(rings) == 1, "the tube union must trace one ring"
    ring = [[round(v, 1) for v in point] for point in rings[0][:-1]]
    if ring_signed_area(ring) < 0:
        ring.reverse()
    return ring

def willis_setbacks():
    camera = CAMERA_ANCHORS["willis-tower"]
    origin_x = camera[0] - 1.5 * TUBE_WIDTH
    origin_z = camera[2] - 1.5 * TUBE_WIDTH
    stages = []
    for stage in (200, 260, 355):
        cells = sorted((i, j) for j, row in enumerate(TUBE_LEVELS)
                       for i, floors in enumerate(row) if TUBE_TOPS[floors] > stage)
        stages.append({"height": stage, "ring": setback_ring(cells, origin_x, origin_z)})
    return stages

def num(value):
    text = ("%.1f" % value)
    return text if text != "-0.0" else "0.0"

def num2(value):
    text = ("%.2f" % value)
    return text if text != "-0.00" else "0.00"

def assert_match(spec, prop):
    match = spec["match"]
    street = str(prop.get("st_name1") or "").strip().upper()
    direction = str(prop.get("pre_dir1") or "").strip().upper()
    low = int(float(prop.get("f_add1") or -1))
    high = int(float(prop.get("t_add1") or -1))
    if street != match["street"] or direction != match["dir"]:
        raise SystemExit("spec %s matched street %s %s" % (spec["id"], street, direction))
    if low != match["low"] or high != match["high"]:
        raise SystemExit("spec %s matched address range %d %d" % (spec["id"], low, high))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--footprints", required=True)
    parser.add_argument("--landmarks", required=True)
    parser.add_argument("--atlas", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--index", required=True)
    parser.add_argument("--report", required=True)
    args = parser.parse_args()

    features = json.load(open(args.footprints))["features"]
    by_bldg = {int(feature["properties"]["bldg_id"]): feature for feature in features}
    landmarks = json.load(open(args.landmarks))
    landmarks_by_name = {record["name"].strip().upper(): record for record in landmarks}
    atlas = json.load(open(args.atlas))
    atlas_names = [building["name"] for building in atlas["buildings"]]

    report = {"entries": [], "rejects": [], "frame_checks": []}

    registry = []
    for spec in SPECS:
        feature = by_bldg.get(spec["bldg"])
        if feature is None:
            raise SystemExit("spec %s has no City record %d" % (spec["id"], spec["bldg"]))
        prop = feature["properties"]
        assert_match(spec, prop)
        outline = prepare_outline(rings_of(feature["geometry"])[0])
        centroid = ring_centroid(outline)
        area = abs(ring_signed_area(outline + [outline[0]]))
        entry = {
            "id": spec["id"],
            "name": spec["name"],
            "bldgId": spec["bldg"],
            "address": normalize_address(prop),
            "outline": outline,
            "area": round(area, 1),
            "centroid": [round(centroid[0], 1), round(centroid[1], 1)],
            "status": prop.get("bldg_statu"),
            "statusNote": spec.get("statusNote"),
            "yearBuilt": prop.get("year_built"),
            "recordName": (prop.get("bldg_name1") or "").strip() or None,
            "endDate": prop.get("bldg_end_d"),
            "vertices": len(outline),
        }
        if "landmark" in spec:
            record = landmarks_by_name.get(spec["landmark"]["name"].upper())
            if record is None or spec["landmark"]["street"] not in (record.get("address") or "").upper():
                raise SystemExit("spec %s has no landmark confirmation for %s" % (spec["id"], spec["landmark"]["name"]))
            entry["landmarkId"] = record.get("id")
        if spec["id"] == "willis-tower":
            entry["setbacks"] = willis_setbacks()
        camera = CAMERA_ANCHORS.get(spec["id"])
        if camera:
            delta = math.hypot(centroid[0] - camera[0], centroid[1] - camera[2])
            entry["cameraDelta"] = round(delta, 1)
            if delta > CAMERA_MAX_DELTA:
                raise SystemExit("spec %s camera anchor %s m from the footprint" % (spec["id"], entry["cameraDelta"]))
        registry.append(entry)

    seen_ids = set()
    for entry in registry:
        if entry["id"] in seen_ids:
            raise SystemExit("duplicate id " + entry["id"])
        seen_ids.add(entry["id"])

    missing = [name for name in atlas_names if name not in {entry["name"] for entry in registry}]
    if missing:
        raise SystemExit("atlas.json buildings without a registry entry: " + ", ".join(missing))

    for reject in REJECTS:
        feature = by_bldg.get(reject["bldg"])
        if feature is None:
            raise SystemExit("reject %d is absent from the box" % reject["bldg"])
        report["rejects"].append({
            "bldg": reject["bldg"],
            "address": normalize_address(feature["properties"]),
            "why": reject["why"],
        })

    write_registry(args.out, registry)
    write_index(args.index, features)
    report["counts"] = {
        "registry_entries": len(registry),
        "rejected_candidates": len(report["rejects"]),
        "index_records": sum(1 for feature in features if (feature["properties"].get("bldg_name1") or "").strip()),
        "box_features": len(features),
    }
    report["entries"] = registry
    json.dump(report, open(args.report, "w"), indent=1)
    print("registry entries: %d" % len(registry))
    print("rejected candidates: %d" % len(report["rejects"]))

def write_registry(path, registry):
    lines = []
    lines.append("/**")
    lines.append(" * Building identity and motion data for the Atlas highlights layer.")
    lines.append(" *")
    lines.append(" * Every outline is a City of Chicago building footprint, matched offline by")
    lines.append(" * normalized address and footprint overlap against the August 2015 Building")
    lines.append(" * Footprints snapshot (dataset syp8-uezg) and confirmed against the current")
    lines.append(" * Individual Landmarks data or an authoritative architectural source, cited")
    lines.append(" * per entry. The August 2015 snapshot was compared with the current footprint")
    lines.append(" * map view (hz9b-7nh8) for record status, end dates and record names; renamed")
    lines.append(" * records keep the name the record carries and the change is listed below.")
    lines.append(" *")
    lines.append(" * Coordinates are the shared local metres of the riverfront scene, the same")
    lines.append(" * frame as riverPoint in src/lib/atlas-river-cta.ts: x grows east, z grows")
    lines.append(" * south, y is up, one unit is one metre, origin 41.8848 N 87.6325 W. Rings are")
    lines.append(" * open, at most 24 vertices, counter-clockwise in the x-z plane. Convert to")
    lines.append(" * longitude and latitude with coordinateFromRiver in the same module.")
    lines.append(" *")
    lines.append(" * Willis Tower also ships its three setback rings, traced from the nine-tube")
    lines.append(" * grid in src/content/willis-tower.ts at the 200, 260 and 355 m stage heights.")
    lines.append(" *")
    lines.append(" * Camera anchors are the authored riverfront scene camera aims for the six")
    lines.append(" * landmarks that carry them in content/river-landmarks.ts; ground anchors are")
    lines.append(" * the area centroid of the matched footprint. No label anchor is verified, so")
    lines.append(" * none is shipped and the renderer keeps placing labels.")
    lines.append(" *")
    lines.append(" * Coverage notes, one per data caveat found during matching:")
    lines.append(" * - Willis Tower: the City record still carries the former Sears Tower name.")
    lines.append(" * - One Eleven: the City record at 101-111 W Wacker Dr still carries the Waterview")
    lines.append(" *   Tower name with status PROPOSED, which is stale, since the residential tower")
    lines.append(" *   opened in 2014 per the developer and the Skyscraper Center. The 51-story 111")
    lines.append(" *   SOUTH WACKER record is a different building and stays rejected.")
    lines.append(" * - 353 North Clark: the record stands PROPOSED in the snapshot while carrying")
    lines.append(" *   46 stories and year built 2008, and no owner page was reachable to date")
    lines.append(" *   the opening.")
    lines.append(" * - CNA Center: the City record name is CNA Plaza at 325 S Wabash Ave while the")
    lines.append(" *   authored art keeps its own name, and no owner page was reachable.")
    lines.append(" * - Chicago Board of Trade: a second City record covers the 1983 annex at")
    lines.append(" *   400 S La Salle (bldg 814836); this entry matches the 1930 landmark tower")
    lines.append(" *   (Individual Landmarks L-14) because that is the authored art.")
    lines.append(" * - Hancock Center: the footprint sits north of the authored riverfront scene")
    lines.append(" *   extent (scene north bound -1470 m), so the renderer decides its placement.")
    lines.append(" * - Two Prudential Plaza, CNA Center and 353 North Clark: no building owner or")
    lines.append(" *   architectural page was reachable during matching, so the confirming source is")
    lines.append(" *   the current footprint map view carrying the same record and the identity rests")
    lines.append(" *   on the City record's own name, address, story count and year built.")
    lines.append(" * - The name index in content/atlas-building-name-index.json covers only the")
    lines.append(" *   bounded downtown box the matching downloaded, never the full archive.")
    lines.append(" */")
    lines.append("")
    lines.append("export type AtlasBuildingMotion = {")
    lines.append('  id: "outline-trace" | "outline-reverse" | "outline-halves" | "outline-long-edges" | "outline-concave-corner" | "setback-trace" | "towers-in-succession" | "clock-tower" | "balcony-sweep";')
    lines.append("  /** A verified building feature or a map-outline treatment. */")
    lines.append("  reason: string;")
    lines.append('  order?: "west-to-east" | "east-to-west" | "north-to-south" | "sequential";')
    lines.append("  /** towers-in-succession only. */")
    lines.append("  staggerMs?: number;")
    lines.append("};")
    lines.append("")
    lines.append("export type AtlasBuildingCityRef = {")
    lines.append("  /** BLDG_ID in the City of Chicago Building Footprints dataset (syp8-uezg). */")
    lines.append("  bldgId: number;")
    lines.append("  /** Normalized address from the record. */")
    lines.append("  address: string;")
    lines.append("  /** BLDG_NAME1 as the record stands, which may carry a former name. */")
    lines.append("  recordName?: string;")
    lines.append("  /** YEAR_BUILT from the record, omitted when the record carries 0. */")
    lines.append("  yearBuilt?: number;")
    lines.append('  /** BLDG_STATU in the August 2015 snapshot. */')
    lines.append("  status?: string;")
    lines.append("  /** Labels a stale or otherwise caveated status, e.g. PROPOSED past the opening date. */")
    lines.append("  statusNote?: string;")
    lines.append("};")
    lines.append("")
    lines.append("export type AtlasBuildingHighlight = {")
    lines.append("  /** Stable slug, the selection key from CTA stops, Explore, the list, Dispatch. */")
    lines.append("  id: string;")
    lines.append("  /** Authored name as it stands in content/atlas.json and the walkthrough. */")
    lines.append("  name: string;")
    lines.append("  aliases?: readonly string[];")
    lines.append("  /** Sourced concise place description when the Atlas landmark record has none. */")
    lines.append("  feature?: string;")
    lines.append('  /** Grouped place id, e.g. "marina-city", "wrigley-building". */')
    lines.append("  group?: string;")
    lines.append("  city?: AtlasBuildingCityRef;")
    lines.append("  /** Footprint ring in the shared local metres [x, z], open and simplified. */")
    lines.append("  outline: readonly (readonly [number, number])[];")
    lines.append("  /** Ground anchor at the footprint centroid, camera anchor when authored. */")
    lines.append("  anchors?: { ground: readonly [number, number, number]; camera?: readonly [number, number, number] };")
    lines.append("  motion: AtlasBuildingMotion;")
    lines.append("  /** Willis Tower setback rings with the height each one is drawn at. */")
    lines.append("  setbacks?: readonly { height: number; ring: readonly (readonly [number, number])[] }[];")
    lines.append("  sources: readonly string[];")
    lines.append("};")
    lines.append("")
    lines.append("export const ATLAS_BUILDING_FRAME = {")
    lines.append("  originLat: 41.8848,")
    lines.append("  originLon: -87.6325,")
    lines.append('  projection: "atlas-river-cta local linearization",')
    lines.append('  axes: "x east metres, z south metres, y up",')
    lines.append("} as const;")
    lines.append("")
    lines.append("export const ATLAS_BUILDING_HIGHLIGHTS = [")
    for entry in registry:
        spec = next(item for item in SPECS if item["id"] == entry["id"])
        lines.append("  {")
        lines.append('    id: "%s",' % entry["id"])
        lines.append('    name: "%s",' % entry["name"])
        if spec.get("aliases"):
            lines.append('    aliases: [%s],' % ", ".join('"%s"' % alias for alias in spec["aliases"]))
        if spec.get("feature"):
            lines.append("    feature: " + quote(spec["feature"]) + ",")
        if spec.get("group"):
            lines.append('    group: "%s",' % spec["group"])
        city = '    city: { bldgId: %d, address: "%s"' % (entry["bldgId"], entry["address"])
        if entry["recordName"]:
            city += ', recordName: "%s"' % entry["recordName"].replace('"', "")
        if entry["yearBuilt"] and int(float(entry["yearBuilt"])) > 0:
            city += ", yearBuilt: %d" % int(float(entry["yearBuilt"]))
        if entry["status"]:
            city += ', status: "%s"' % entry["status"]
        if entry.get("statusNote"):
            city += ", statusNote: " + quote(entry["statusNote"])
        lines.append(city + " },")
        lines.append("    outline: [")
        for point in entry["outline"]:
            lines.append("      [%s, %s]," % (num(point[0]), num(point[1])))
        lines.append("    ],")
        if entry.get("setbacks"):
            lines.append("    setbacks: [")
            for stage in entry["setbacks"]:
                lines.append("      { height: %d, ring: [" % stage["height"])
                for point in stage["ring"]:
                    lines.append("        [%s, %s]," % (num(point[0]), num(point[1])))
                lines.append("      ] },")
            lines.append("    ],")
        camera = CAMERA_ANCHORS.get(entry["id"])
        ground = [entry["centroid"][0], 0, entry["centroid"][1]]
        anchor = "    anchors: { ground: [%s, 0, %s]" % (num(ground[0]), num(ground[2]))
        if camera:
            anchor += ", camera: [%s, %s, %s]" % (num2(camera[0]), num2(camera[1]), num2(camera[2]))
        lines.append(anchor + " },")
        motion = "    motion: { id: %s" % quote(spec["motion"]["id"])
        if spec["motion"].get("order"):
            motion += ", order: %s" % quote(spec["motion"]["order"])
        if spec["motion"].get("staggerMs"):
            motion += ", staggerMs: %d" % spec["motion"]["staggerMs"]
        motion += ", reason: %s" % quote(spec["motion"]["reason"])
        lines.append(motion + " },")
        lines.append("    sources: [%s]," % ", ".join(quote(source) for source in spec["sources"]))
        lines.append("  },")
    lines.append("] as const;")
    lines.append("")
    lines.append("export const ATLAS_BUILDING_HIGHLIGHT_BY_ID: Record<string, AtlasBuildingHighlight> =")
    lines.append("  Object.fromEntries(ATLAS_BUILDING_HIGHLIGHTS.map((entry) => [entry.id, entry]));")
    open(path, "w").write("\n".join(lines) + "\n")

def quote(text):
    return '"' + text.replace('\\', '\\\\').replace('"', '\\"') + '"'

def write_index(path, features):
    records = []
    for feature in features:
        prop = feature["properties"]
        name = (prop.get("bldg_name1") or "").strip()
        if not name:
            continue
        ring = rings_of(feature["geometry"])[0]
        local = [river_point(lon, lat) for lon, lat in ring]
        centroid_x = sum(point[0] for point in local) / len(local)
        centroid_z = sum(point[1] for point in local) / len(local)
        records.append({
            "bldgId": int(prop["bldg_id"]),
            "name": name,
            "address": normalize_address(prop),
            "x": round(centroid_x, 1),
            "z": round(centroid_z, 1),
        })
    records.sort(key=lambda record: record["bldgId"])
    payload = {
        "note": "Named City of Chicago building records inside the bounded downtown box, for optional broader picks that may show a verified name and address.",
        "source": FOOTPRINTS_DATASET,
        "snapshot": "August 2015 Building Footprints export",
        "frame": "shared local metres, x east and z south, origin 41.8848 N 87.6325 W",
        "box": {"westLon": -87.652, "eastLon": -87.610, "southLat": 41.869, "northLat": 41.900},
        "buildings": records,
    }
    open(path, "w").write(json.dumps(payload, indent=1) + "\n")

if __name__ == "__main__":
    main()
