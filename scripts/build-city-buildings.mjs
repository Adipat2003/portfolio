import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoJSONToTile } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const root = fileURLToPath(new URL('..', import.meta.url));
const plan = JSON.parse(readFileSync(resolve(root, 'content/chicago-building-grid.json')));
const zoom = 14;
const world = 2 ** zoom;
const extent = 4096;
const buffer = 64;
const maxTileBytes = 350_000;
const coveragePath = resolve(root, 'content/chicago-building-coverage.json');
const published = resolve(root, 'public/atlas-city/buildings');
const sourceFiles = Object.keys(plan.areas).sort();
const halfWidth = plan.tileSizeMetres / 2 + plan.paddingMetres;
const rectangles = sourceFiles.map((name) => {
  const [lon, lat] = plan.areas[name];
  const dx = halfWidth / (111320 * Math.cos(lat * Math.PI / 180));
  const dy = halfWidth / 110574;
  return [lon - dx, lat - dy, lon + dx, lat + dy];
});
const bounds = [Math.min(...rectangles.map((b) => b[0])), Math.min(...rectangles.map((b) => b[1])),
  Math.max(...rectangles.map((b) => b[2])), Math.max(...rectangles.map((b) => b[3]))];
const tileOf = ([lon, lat]) => [Math.floor((lon + 180) / 360 * world),
  Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * world)];
const [minX, minY] = tileOf([bounds[0], bounds[3]]);
const [maxX, maxY] = tileOf([bounds[2], bounds[1]]);
const tilejson = {
  tilejson: '3.0.0', name: 'Chicago building footprints', scheme: 'xyz', bounds, minzoom: zoom, maxzoom: zoom,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  tiles: [`https://adipat2003.github.io/portfolio/atlas-city/buildings/{z}/{x}/{y}.pbf`],
  vector_layers: [{ id: 'buildings', minzoom: zoom, maxzoom: zoom, fields: {
    height: 'Number', min_height: 'Number', measured: 'Boolean',
  } }],
};
const writeJson = (filename, data) => writeFileSync(filename, `${JSON.stringify(data, null, 2)}\n`);

// Trace the outside edges of the covered cells in the grid of rectangle boundaries.
function coverageGeometry() {
  const sorted = (values) => [...new Set(values)].sort((a, b) => a - b);
  const xs = sorted(rectangles.flatMap(([west, , east]) => [west, east]));
  const ys = sorted(rectangles.flatMap(([, south, , north]) => [south, north]));
  const occupied = xs.slice(1).map((x, i) => ys.slice(1).map((y, j) => rectangles.some(
    ([west, south, east, north]) => west <= xs[i] && x <= east && south <= ys[j] && y <= north,
  )));
  const edges = new Map();
  const point = (i, j) => i * ys.length + j;
  function edge(i, j, k, l) {
    assert(!edges.has(point(i, j)), 'Ambiguous coverage boundary');
    edges.set(point(i, j), point(k, l));
  }
  occupied.forEach((column, i) => column.forEach((cell, j) => {
    if (!cell) return;
    if (!column[j - 1]) edge(i, j, i + 1, j);
    if (!occupied[i + 1]?.[j]) edge(i + 1, j, i + 1, j + 1);
    if (!column[j + 1]) edge(i + 1, j + 1, i, j + 1);
    if (!occupied[i - 1]?.[j]) edge(i, j + 1, i, j);
  }));
  const rings = [];
  while (edges.size) {
    const start = edges.keys().next().value;
    const ring = [];
    let id = start;
    do {
      ring.push([xs[Math.floor(id / ys.length)], ys[id % ys.length]]);
      const next = edges.get(id);
      assert(next != null, 'Open coverage boundary');
      edges.delete(id);
      id = next;
    } while (id !== start);
    const corners = ring.filter(([x, y], i) => {
      const [px, py] = ring.at(i - 1);
      const [nx, ny] = ring[(i + 1) % ring.length];
      return (x !== px || x !== nx) && (y !== py || y !== ny);
    });
    rings.push([...corners, corners[0]]);
  }
  assert(rings.length === 1, 'Expected a contiguous Chicago coverage polygon without holes');
  return { type: 'Polygon', coordinates: rings };
}

function writeMetadata() {
  mkdirSync(published, { recursive: true });
  writeJson(resolve(published, 'tilejson.json'), tilejson);
  writeJson(coveragePath, { bounds, geometry: coverageGeometry() });
}

const buildingTag = (value) => value && !['no', 'demolished', 'proposed', 'construction'].includes(value);
const numericTag = (value) => /^\d+(?:\.\d+)?$/.test(value ?? '') ? Number(value) : undefined;

function lengthMetres(value = '') {
  const decimal = value.trim().match(/^(\d+(?:\.\d+)?)\s*(m|ft|')?$/i);
  if (decimal) return Number(decimal[1]) * (['ft', "'"].includes(decimal[2]?.toLowerCase()) ? .3048 : 1);
  const feetAndInches = value.trim().match(/^(\d+)'\s*(\d+(?:\.\d+)?)"$/);
  return feetAndInches ? Number(feetAndInches[1]) * .3048 + Number(feetAndInches[2]) * .0254 : undefined;
}

function dimensions(tags) {
  const measured = lengthMetres(tags.height);
  const levels = numericTag(tags['building:levels']);
  const roof = lengthMetres(tags['roof:height']) ?? 0;
  const base = lengthMetres(tags.min_height) ?? (numericTag(tags['building:min_level']) ?? 0) * 3.1;
  const fallback = ['shed', 'garage', 'garages', 'carport', 'roof', 'hut'].includes(tags.building ?? tags['building:part']) ? 3 : 6;
  const top = measured || (levels ? levels * 3.1 + roof : base + fallback);
  const height = Math.max(.1, Math.round(Math.min(top, 800) * 10) / 10);
  const min_height = Math.round(Math.min(base, Math.max(0, height - .1)) * 10) / 10;
  return { height, ...(min_height ? { min_height } : {}), ...(measured ? { measured: true } : {}) };
}

// Subtract the first point before summing to keep small footprints precise in lon/lat.
function area2(ring) {
  const [ox, oy] = ring[0];
  let total = 0;
  for (let i = 1; i + 1 < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    total += (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
  }
  return total;
}

function ringKey(ring) {
  const points = ring.slice(0, -1);
  const first = points.reduce((best, [x, y], i) => {
    const [bx, by] = points[best];
    return x < bx || (x === bx && y < by) ? i : best;
  }, 0);
  const ordered = [...points.slice(first), ...points.slice(0, first)];
  return JSON.stringify(area2(ring) > 0 ? ordered : [ordered[0], ...ordered.slice(1).reverse()]);
}

function footprint(points) {
  if (!points || points.length < 4) return;
  const ring = points.map(({ lon, lat }) => [lon, lat]);
  if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) return;
  if (ring.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat)) && area2(ring)) return ring;
}

function contains(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function feature(id, properties, polygons) {
  const geometry = polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons };
  return { type: 'Feature', id, properties, geometry };
}

function readBuildings(source) {
  const ways = new Map();
  const relations = new Map();
  const skipped = new Set();
  const inputs = [];
  const actual = readdirSync(source).filter((name) => name.endsWith('.zip.json')).sort();
  assert.deepEqual(actual, sourceFiles, 'Source inputs must match the complete 65-area plan');
  for (const name of sourceFiles) {
    const bytes = readFileSync(resolve(source, name));
    const { elements, osm3s } = JSON.parse(bytes);
    assert.equal(osm3s?.timestamp_osm_base, plan.snapshot, name);
    assert(elements.length, `Empty source input: ${name}`);
    let candidates = 0;
    for (const { type, id, tags, geometry, members } of elements) {
      if (!tags || (!buildingTag(tags.building) && !buildingTag(tags['building:part']))) continue;
      if (type !== 'way' && type !== 'relation') continue;
      assert(Number.isSafeInteger(id) && id > 0);
      candidates++;
      if (type === 'way') {
        if (ways.has(id)) continue;
        const ring = footprint(geometry);
        if (ring) ways.set(id, feature(id * 2, dimensions(tags), [[ring]]));
        else skipped.add(id * 2);
        continue;
      }
      const relation = relations.get(id) ?? { properties: dimensions(tags), outer: new Map(), inner: new Map() };
      for (const member of members ?? []) {
        const ring = footprint(member.geometry);
        if (ring && (member.role === 'outer' || member.role === 'inner')) relation[member.role].set(ringKey(ring), ring);
      }
      relations.set(id, relation);
    }
    inputs.push({ name, sha256: createHash('sha256').update(bytes).digest('hex'), candidates });
  }
  const relationBoundaries = new Map();
  const features = [];
  for (const [id, { properties, outer, inner }] of relations) {
    const polygons = [...outer.values()].map((ring) => [ring]);
    for (const ring of inner.values()) {
      const parent = polygons.find(([outerRing]) => contains(outerRing, ring[0]));
      if (parent) parent.push(ring);
    }
    if (polygons.length) {
      features.push(feature(id * 2 + 1, properties, polygons));
      for (const key of outer.keys()) relationBoundaries.set(key, properties);
    } else skipped.add(id * 2 + 1);
  }
  let duplicateOutlines = 0;
  for (const way of ways.values()) {
    const matching = relationBoundaries.get(ringKey(way.geometry.coordinates[0]));
    if (matching?.height === way.properties.height && matching.min_height === way.properties.min_height) duplicateOutlines++;
    else features.push(way);
  }
  return { features: features.sort((a, b) => a.id - b.id), skipped: skipped.size, inputs, duplicateOutlines };
}

function bucketFeatures(features) {
  const buckets = new Map();
  const padding = buffer / extent;
  for (const feature of features) {
    const geometry = feature.geometry;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const [outer] of polygons) for (const [lon, lat] of outer) {
      west = Math.min(west, (lon + 180) / 360 * world);
      east = Math.max(east, (lon + 180) / 360 * world);
      const y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * world;
      north = Math.min(north, y);
      south = Math.max(south, y);
    }
    for (let x = Math.max(minX, Math.floor(west - padding)); x <= Math.min(maxX, Math.floor(east + padding)); x++) {
      for (let y = Math.max(minY, Math.floor(north - padding)); y <= Math.min(maxY, Math.floor(south + padding)); y++) {
        const key = `${x}/${y}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(feature);
      }
    }
  }
  return buckets;
}

function encodeTile(features, x, y) {
  const standard = [], detailed = [];
  for (const feature of features) {
    (feature.properties.measured || feature.properties.height >= 45 ? detailed : standard).push(feature);
  }
  const tile = geoJSONToTile({ type: 'FeatureCollection', features: standard }, zoom, x, y, {
    clip: true, extent, buffer, maxZoom: zoom + 1, tolerance: .8,
  });
  if (detailed.length) {
    const preserved = geoJSONToTile({ type: 'FeatureCollection', features: detailed }, zoom, x, y, {
      clip: true, extent, buffer,
    });
    tile.features.push(...preserved.features);
    tile.features.sort((a, b) => a.id - b.id);
  }
  tile.features = tile.features.filter((feature) => {
    feature.geometry = feature.geometry.map((ring) => ring.filter(([x, y], index) =>
      !index || x !== ring[index - 1][0] || y !== ring[index - 1][1],
    )).filter((ring) => ring.length >= 4 && area2(ring));
    return feature.geometry.length && area2(feature.geometry[0]) > 0;
  });
  return fromGeojsonVt({ buildings: tile }, { extent, version: 2 });
}

function buildTiles(source, output) {
  const { features, skipped, inputs, duplicateOutlines } = readBuildings(source);
  console.info(`Read ${inputs.length} areas and ${features.length} distinct OSM building polygons`);
  const buckets = bucketFeatures(features);
  for (let x = minX; x <= maxX; x++) {
    mkdirSync(resolve(output, `${zoom}/${x}`), { recursive: true });
    for (let y = minY; y <= maxY; y++) {
      const bytes = encodeTile(buckets.get(`${x}/${y}`) ?? [], x, y);
      writeFileSync(resolve(output, `${zoom}/${x}/${y}.pbf`), bytes);
    }
  }
  return { snapshot: plan.snapshot, source: plan.source, inputs, sourcePolygons: features.length, duplicateOutlines, nonPolygonWaysOrRelations: skipped };
}

function checkSeam() {
  const [x, y] = tileOf([-87.6298, 41.8781]);
  const project = ([dx, dy]) => {
    const lon = (x + dx / extent) / world * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + dy / extent) / world))) * 180 / Math.PI;
    return [lon, lat];
  };
  const outer = [[-32, 100], [32, 100], [32, 200], [-32, 200], [-32, 100]].map(([dx, dy]) => project([dx + extent, dy]));
  const hole = [[-16, 120], [-16, 140], [16, 140], [16, 120], [-16, 120]].map(([dx, dy]) => project([dx + extent, dy]));
  const sample = feature(42, { height: 20 }, [[outer, hole]]);
  const left = new VectorTile(new PbfReader(encodeTile([sample], x, y))).layers.buildings.feature(0);
  const right = new VectorTile(new PbfReader(encodeTile([sample], x + 1, y))).layers.buildings.feature(0);
  assert.equal(left.id, right.id);
  assert.equal(left.loadGeometry().length, 2, 'Courtyard lost during clipping');
  assert.deepEqual(left.loadGeometry().map((ring) => ring.map(({ x, y }) => [x - extent, y])),
    right.loadGeometry().map((ring) => ring.map(({ x, y }) => [x, y])), 'Boundary geometry differs');
}

function inspectTiles(output) {
  checkSeam();
  const unique = new Set();
  let measured = 0, totalBytes = 0, empty = 0, maxTileFeatures = 0;
  const hash = createHash('sha256');
  const files = [];
  const airport = tileOf([-87.9067, 41.9786]);
  const loop = tileOf([-87.6298, 41.8781]);
  const sampleFeatures = {};
  const columns = readdirSync(resolve(output, `${zoom}`)).sort();
  assert.deepEqual(columns, Array.from({ length: maxX - minX + 1 }, (_, i) => String(minX + i)));
  for (const x of columns) assert.deepEqual(readdirSync(resolve(output, `${zoom}/${x}`)).sort(),
    Array.from({ length: maxY - minY + 1 }, (_, i) => `${minY + i}.pbf`));
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
    const name = `${zoom}/${x}/${y}.pbf`;
    const bytes = readFileSync(resolve(output, name));
    assert(bytes.length <= maxTileBytes, `${name} is ${bytes.length} bytes (cap ${maxTileBytes})`);
    const decoded = new VectorTile(new PbfReader(bytes));
    const layer = decoded.layers.buildings;
    if (layer) {
      assert.equal(layer.version, 2);
      assert.equal(layer.extent, extent);
      assert.deepEqual(Object.keys(decoded.layers), ['buildings']);
      maxTileFeatures = Math.max(maxTileFeatures, layer.length);
    } else {
      assert.deepEqual(Object.keys(decoded.layers), []);
      empty++;
    }
    if (x === airport[0] && y === airport[1]) sampleFeatures.ohare = layer?.length ?? 0;
    if (x === loop[0] && y === loop[1]) sampleFeatures.loop = layer?.length ?? 0;
    const tileIds = new Set();
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer.feature(i);
      assert.equal(f.type, 3);
      assert(Number.isSafeInteger(f.id) && !tileIds.has(f.id), `Missing or repeated building id in ${name}`);
      tileIds.add(f.id);
      const { height, min_height = 0, measured: hasHeight = false } = f.properties;
      assert(Object.keys(f.properties).every((key) => ['height', 'min_height', 'measured'].includes(key)));
      assert(Number.isFinite(height) && Number.isFinite(min_height) && min_height >= 0 && height > min_height && typeof hasHeight === 'boolean');
      const rings = f.loadGeometry();
      assert(rings.length > 0 && rings.every((ring) => ring.length >= 4));
      assert(rings.every((ring) => ring.every(({ x, y }) =>
        x >= -buffer && x <= extent + buffer && y >= -buffer && y <= extent + buffer,
      )), `Invalid clipped geometry in ${name}`);
      if (!unique.has(f.id) && hasHeight) measured++;
      unique.add(f.id);
    }
    hash.update(`${name}\0${bytes.length}\0`);
    hash.update(bytes);
    files.push({ name, bytes: bytes.length });
    totalBytes += bytes.length;
  }
  assert(sampleFeatures.ohare > 100 && sampleFeatures.loop > 100, 'Coverage gaps at O’Hare or downtown');
  files.sort((a, b) => a.bytes - b.bytes);
  return { files: files.length, empty, bytes: totalBytes, medianPopulatedBytes: files[Math.floor((empty + files.length) / 2)].bytes, p95Bytes: files[Math.floor(files.length * .95)].bytes,
    largest: files.slice(-5).reverse(), maxTileFeatures, buildings: unique.size, measured, sampleFeatures, sha256: hash.digest('hex') };
}

const [source, destination] = process.argv.slice(2);
if (source === '--metadata') {
  writeMetadata();
} else if (source === '--check') {
  const output = resolve(destination ?? published);
  const report = JSON.parse(readFileSync(resolve(output, 'provenance.json')));
  assert.deepEqual(inspectTiles(output), report.tiles, 'Tile files differ from the audited build');
  console.info(JSON.stringify(report.tiles));
} else {
  assert(source, 'Usage: node scripts/build-city-buildings.mjs <source-osm folder> [output folder]');
  const output = resolve(destination ?? published);
  const report = buildTiles(resolve(source), output);
  const tiles = inspectTiles(output);
  writeJson(resolve(output, 'provenance.json'), { ...report, tiles });
  if (!destination) writeMetadata();
  console.info(JSON.stringify(tiles));
}
