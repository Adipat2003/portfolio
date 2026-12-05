#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const { overview, tiles } = JSON.parse(read("content/atlas-city-meshes.json"));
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
assert.deepEqual(tiles.map(({ id }) => id), Object.keys(areas).sort().map((name) => name.split(".")[0]));
for (const [name, point] of Object.entries(anchors)) {
  assert(tiles.some(({ bounds, roads, buildings }) => boundsContain(bounds, point) && roads && buildings), name);
}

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
  assert(mesh.bytes <= (mesh === overview ? 850_000 : 140_000), mesh.id);
  const materials = new Set();
  for (let offset = 0; offset < unpacked.length; offset += 32) {
    const x = unpacked.readFloatLE(offset);
    const y = unpacked.readFloatLE(offset + 4);
    const z = unpacked.readFloatLE(offset + 8);
    const material = unpacked.readFloatLE(offset + 24);
    assert(boundsContain(overview.bounds, [x, z]) && Number.isFinite(y), mesh.id);
    assert(Number.isInteger(material) && material >= 0 && material <= 26, mesh.id);
    materials.add(material);
  }
  assert(materials.has(23), `${mesh.id} has mapped roads`);
  assert(materials.has(0), `${mesh.id} has building roofs`);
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
  }
}
console.log(`${tiles.length} Chicago neighborhood meshes plus the overview verified`);
