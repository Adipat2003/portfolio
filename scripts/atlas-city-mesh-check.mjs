#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const { overview, tiles } = JSON.parse(read("content/atlas-city-meshes.json"));
const riverfront = gunzipSync(read("public/atlas-river/riverfront.bin.gz"));
const { areas } = JSON.parse(read("content/chicago-building-grid.json"));
const boundsContain = ([west, east, north, south], [x, z]) => x >= west && x <= east && z >= north && z <= south;
const anchors = {
  "O’Hare": [-22776, -9966],
  Wrigleyville: [-1891, -7064],
  "Hyde Park": [3474, 10051],
  Pullman: [1906, 21625],
};
assert.equal(tiles.length, 65);
assert.equal(overview.runways, 8);
let legacyTreeShapes = 0;
for (let offset = 0; offset < riverfront.length; ) {
  if (riverfront.readFloatLE(offset + 24) !== 5) {
    offset += 32;
    continue;
  }
  const seed = riverfront.readFloatLE(offset + 28);
  let end = offset;
  while (end < riverfront.length && riverfront.readFloatLE(end + 24) === 5 && riverfront.readFloatLE(end + 28) === seed) end += 32;
  assert.equal(end - offset, 24 * 32, "each authored riverfront foliage batch keeps its complete tree shape");
  legacyTreeShapes += 1;
  offset = end;
}
assert.equal(legacyTreeShapes, 357, "the guided authored scene keeps its 357 legacy downtown tree shapes");
assert.deepEqual(tiles.map(({ id }) => id), Object.keys(areas).sort().map((name) => name.split(".")[0]));
for (const [name, point] of Object.entries(anchors)) {
  assert(tiles.some(({ bounds, roads, buildings }) => boundsContain(bounds, point) && roads && buildings), name);
}

assert(tiles.reduce((sum, tile) => sum + tile.buildings, 0) >= 44_000, "citywide detailed building coverage");
assert(tiles.reduce((sum, tile) => sum + tile.roads, 0) >= 32_000, "citywide detailed street coverage");
assert(tiles.reduce((sum, tile) => sum + tile.legacyInfill, 0) >= 1_500, "infill in the original scene bounds");

const densityProbes = new Map([
  ["chicago-r08-c06", { label: "Wicker Park", point: [-3908, -2667], roofs: 15, streetCells: 55 }],
  ["chicago-r05-c07", { label: "Bronzeville", point: [366, 6775], roofs: 22, streetCells: 55 }],
  ["chicago-r07-c07", { label: "Loop infill", point: [0, 0], roofs: 35, streetCells: 0 }],
]);

const terrainProbes = [
  { point: [8000, 0], material: 4, label: "water east of downtown" },
  { point: [20000, 15000], material: 4, label: "water off the South Side" },
  { point: anchors["O’Hare"], material: 8, label: "terrain at O’Hare", minimumHeight: 0 },
  { point: [0, 0], material: 8, label: "terrain under downtown", maximumHeight: -6 },
];
const side = ([x, z], [ax, az], [bx, bz]) => (x - bx) * (az - bz) - (ax - bx) * (z - bz);
for (const mesh of [overview, ...tiles]) {
  const packed = read(`public/atlas-river/${mesh.id}.bin.gz`);
  const unpacked = gunzipSync(packed);
  assert.equal(packed.length, mesh.bytes, mesh.id);
  assert.equal(unpacked.length, 96 * mesh.triangles, mesh.id);
  assert(mesh.bytes <= (mesh === overview ? 850_000 : 300_000), mesh.id);
  if (mesh !== overview) {
    assert(mesh.triangles <= 20_000, mesh.id);
    assert(mesh.buildings <= mesh.sourceBuildings && mesh.roads <= mesh.sourceRoadSegments, mesh.id);
    assert(mesh.buildingCells <= mesh.buildings && mesh.buildingCells > 0, mesh.id);
    assert.equal(mesh.treeTriangles, mesh.treeInstances * 8, `${mesh.id} tree geometry budget`);
    assert.equal(mesh.sourceTrees, mesh.treeInstances, `${mesh.id} preserves every valid source tree`);
  }
  const materials = new Set();
  let foliageVertices = 0;
  for (let offset = 0; offset < unpacked.length; offset += 32) {
    const x = unpacked.readFloatLE(offset);
    const y = unpacked.readFloatLE(offset + 4);
    const z = unpacked.readFloatLE(offset + 8);
    const material = unpacked.readFloatLE(offset + 24);
    assert(boundsContain(overview.bounds, [x, z]) && Number.isFinite(y), mesh.id);
    assert(Number.isInteger(material) && material >= 0 && material <= 26, mesh.id);
    materials.add(material);
    if (material === 5) foliageVertices += 1;
  }
  assert(materials.has(23), `${mesh.id} has mapped roads`);
  assert(materials.has(0), `${mesh.id} has building roofs`);
  const probe = densityProbes.get(mesh.id);
  if (probe) {
    const roofs = new Set();
    const streets = new Set();
    for (let offset = 0; offset < unpacked.length; offset += 96) {
      const material = unpacked.readFloatLE(offset + 24);
      if (material !== 0 && material !== 23) continue;
      const center = (axis) => [0, 32, 64].reduce((sum, step) => sum + unpacked.readFloatLE(offset + step + axis), 0) / 3;
      const x = center(0);
      const z = center(8);
      if (Math.abs(x - probe.point[0]) >= 400 || Math.abs(z - probe.point[1]) >= 400) continue;
      if (material === 0) roofs.add(unpacked.readFloatLE(offset + 28));
      if (material === 23) streets.add(`${Math.floor(x / 65)},${Math.floor(z / 65)}`);
    }
    assert(roofs.size >= probe.roofs, `${probe.label} has ${roofs.size} building seeds within 400 m`);
    assert(streets.size >= probe.streetCells, `${probe.label} has streets in ${streets.size} local cells`);
  }
  if (mesh === overview) {
    assert(materials.has(5), "Overview has parks");
    const remaining = new Set(terrainProbes);
    for (let offset = 0; offset < unpacked.length; offset += 96) {
      const material = unpacked.readFloatLE(offset + 24);
      for (const probe of remaining) {
        if (probe.material !== material) continue;
        const vertices = [offset, offset + 32, offset + 64].map((i) =>
          [unpacked.readFloatLE(i), unpacked.readFloatLE(i + 8)]);
        const winding = vertices.map((vertex, i) => side(probe.point, vertex, vertices[(i + 1) % 3]));
        if (winding.every((value) => value <= 0) || winding.every((value) => value >= 0)) {
          const heights = [offset + 4, offset + 36, offset + 68].map((i) => unpacked.readFloatLE(i));
          assert(heights.every((y) => y >= (probe.minimumHeight ?? -Infinity) && y <= (probe.maximumHeight ?? Infinity)), probe.label);
          remaining.delete(probe);
        }
      }
    }
    assert.deepEqual([...remaining].map(({ label }) => label), []);
  } else {
    assert.equal(foliageVertices, 0, `${mesh.id} keeps trees out of the road/building detail budget`);
    assert.equal(Boolean(mesh.foliage), mesh.sourceTrees > 0, `${mesh.id} has a foliage asset exactly when source trees exist`);
    if (mesh.foliage) {
      const packedFoliage = read(`public/atlas-river/${mesh.foliage.id}.bin.gz`);
      const unpackedFoliage = gunzipSync(packedFoliage);
      assert.equal(packedFoliage.length, mesh.foliage.bytes, `${mesh.foliage.id} compressed size`);
      assert(packedFoliage.length <= 850_000 && unpackedFoliage.length <= 2_000_000,
        `${mesh.foliage.id} stays inside the compressed and decoded tile budgets`);
      assert.equal(unpackedFoliage.length, 96 * mesh.foliage.triangles, `${mesh.foliage.id} packed triangles`);
      assert.equal(mesh.foliage.triangles, mesh.treeInstances * 8, `${mesh.foliage.id} preserves every source tree`);
      let treeVertices = 0;
      for (let offset = 0; offset < unpackedFoliage.length; offset += 32) {
        const x = unpackedFoliage.readFloatLE(offset);
        const y = unpackedFoliage.readFloatLE(offset + 4);
        const z = unpackedFoliage.readFloatLE(offset + 8);
        assert(boundsContain(mesh.bounds, [x, z]) && boundsContain(overview.bounds, [x, z]) && Number.isFinite(y), mesh.foliage.id);
        assert.equal(unpackedFoliage.readFloatLE(offset + 24), 5, `${mesh.foliage.id} uses the foliage material`);
        treeVertices += 1;
      }
      assert.equal(treeVertices, mesh.treeInstances * 24, `${mesh.foliage.id} has eight triangles per tree`);
    } else {
      assert.equal(mesh.treeInstances, 0, `${mesh.id} has no sampled tree records without source trees`);
      assert.equal(mesh.treeTriangles, 0, `${mesh.id} has no foliage triangles without source trees`);
    }
  }
}
console.log(`${tiles.length} Chicago neighborhood meshes plus full-density foliage assets verified; guided riverfront carries ${legacyTreeShapes} authored tree shapes`);
