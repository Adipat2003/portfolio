"""Recover the Chicago import inputs from the original public OSM snapshot."""
import argparse
from contextlib import ExitStack
import hashlib
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

# Optional source-recovery tool, using the same pyosmium version as the gen-map export.
import osmium

PLAN = json.loads((Path(__file__).resolve().parents[1] / 'content/chicago-building-grid.json').read_text())
DIMENSION_TAGS = ('building', 'building:part', 'height', 'min_height',
                  'building:levels', 'building:min_level', 'roof:height')


def clip_large_ring(points, box):
    # The original extraction clipped only closed rings above 5,000 points.
    if len(points) <= 5000 or points[0] != points[-1]:
        return points
    ring = points[:-1]
    for axis, limit, sign in [('lon', box[0], 1), ('lon', box[2], -1),
                              ('lat', box[1], 1), ('lat', box[3], -1)]:
        if not ring:
            return []
        clipped = []
        previous = ring[-1]
        for point in ring:
            was_inside = sign * (previous[axis] - limit) >= 0
            inside = sign * (point[axis] - limit) >= 0
            if was_inside != inside:
                fraction = (limit - previous[axis]) / (point[axis] - previous[axis])
                clipped.append({key: previous[key] + fraction * (point[key] - previous[key]) for key in point})
            if inside:
                clipped.append(point)
            previous = point
        ring = clipped
    return [*ring, ring[0]] if len(ring) >= 3 else []


def ring_data(nodes):
    return [{'lat': node.location.lat, 'lon': node.location.lon} for node in nodes if node.location.valid()]


def extent(ring):
    lons = [p['lon'] for p in ring]
    lats = [p['lat'] for p in ring]
    return min(lons), min(lats), max(lons), max(lats)


def overlaps(a, b):
    return a[0] <= b[2] and a[2] >= b[0] and a[1] <= b[3] and a[3] >= b[1]


def extract(source, destination):
    digest = hashlib.sha256()
    with source.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    assert digest.hexdigest() == PLAN['snapshotSha256'], 'Wrong Illinois snapshot'
    destination.mkdir(parents=True, exist_ok=True)
    half_width = PLAN['tileSizeMetres'] / 2 + PLAN['paddingMetres']
    separator = {}
    boxes = {}
    with TemporaryDirectory(dir=destination) as temporary, ExitStack() as stack:
        writers = {}
        for name, (lon, lat) in PLAN['areas'].items():
            dx = half_width / (111320 * math.cos(math.radians(lat)))
            dy = half_width / 110574
            boxes[name] = lon - dx, lat - dy, lon + dx, lat + dy
            writer = stack.enter_context((destination / name).open('w', encoding='utf-8'))
            writer.write('{"osm3s":{"timestamp_osm_base":' + json.dumps(PLAN['snapshot']) + '},"elements":[')
            writers[name] = writer
            separator[name] = ''

        def emit(name, element):
            writers[name].write(separator[name] + json.dumps(element, separators=(',', ':')))
            separator[name] = ','

        buildings = osmium.filter.KeyFilter('building', 'building:part')
        objects = osmium.FileProcessor(source).with_locations(f'sparse_file_array,{temporary}/nodes')
        objects.with_areas(buildings).with_filter(buildings)
        coverage = extent([{'lon': lon, 'lat': lat} for box in boxes.values()
                           for lon, lat in [box[:2], box[2:]]])
        for obj in objects:
            tags = {key: obj.tags[key] for key in DIMENSION_TAGS if key in obj.tags}
            if obj.is_way():
                ring = ring_data(obj.nodes)
                if len(ring) < 2:
                    continue
                bounds = extent(ring)
                if not overlaps(bounds, coverage):
                    continue
                for name, box in boxes.items():
                    if overlaps(bounds, box) and (points := clip_large_ring(ring, box)):
                        emit(name, {'type': 'way', 'id': obj.id, 'geometry': points, 'tags': tags})
            elif obj.is_area() and not obj.from_way():
                members = []
                for outer in obj.outer_rings():
                    members.append(('outer', ring_data(outer)))
                    members.extend(('inner', ring_data(inner)) for inner in obj.inner_rings(outer))
                members = [(role, ring, extent(ring)) for role, ring in members if ring]
                for name, box in boxes.items():
                    if not any(role == 'outer' and overlaps(bounds, box) for role, _, bounds in members):
                        continue
                    clipped = [{'role': role, 'geometry': points} for role, ring, bounds in members
                               if overlaps(bounds, box) and len(points := clip_large_ring(ring, box)) >= 4]
                    if clipped:
                        emit(name, {'type': 'relation', 'id': obj.orig_id(), 'tags': tags, 'members': clipped})
        for writer in writers.values():
            writer.write(']}\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('snapshot', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    extract(args.snapshot, args.destination)
