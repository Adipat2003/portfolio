/** Validate the full-detail Atlas index and the corpus GLB contract. */
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = process.argv[2] ?? "/private/tmp/atlas-full-detail-v1";
const index = JSON.parse(await readFile(path.join(root, "index.json"), "utf8"));
const catalog = JSON.parse(await readFile(path.join(root, "catalog.json"), "utf8"));

assert.equal(index.schemaVersion, 1);
assert.deepEqual(Object.keys(index.areas).length, catalog.areaCount);
assert.equal(index.stats.chunks, catalog.chunkCount);
assert.equal(index.stats.nodes, catalog.nodeCount);
assert.equal(index.stats.bytes, catalog.geometryBytes);
assert.ok(index.landmarkBuildings.length >= 20, "authored landmarks are listed");
assert.deepEqual(index.legacySceneBounds, [-1380, 1460, -1470, 1580]);

let chunks = 0;
let nodes = 0;
let bytes = 0;
let insideArea = 0;
for (const [area, record] of Object.entries(index.areas)) {
  assert.equal(record.toAtlas.length, 12);
  assert.ok(record.origin.length === 2);
  for (const chunk of record.chunks) {
    const [uri, west, east, north, south, minUp, maxUp, chunkNodes, chunkBytes] = chunk;
    assert.ok(uri.startsWith(`geometry/${area}/`), `${uri} belongs to ${area}`);
    const file = path.join(root, uri);
    assert.ok(existsSync(file), `${uri} exists`);
    const size = statSync(file).size;
    assert.equal(size, chunkBytes, `${uri} byte size matches the index`);
    // A single feature collapses to a point; bins may also be perfectly flat.
    assert.ok(east >= west && south >= north && maxUp >= minUp && chunkNodes >= 1, `${uri} bounds are ordered`);
    assert.ok(west >= record.bounds[0] - 1 && east <= record.bounds[1] + 1
      && north >= record.bounds[2] - 1 && south <= record.bounds[3] + 1, `${uri} sits inside its area`);
    insideArea += 1;
    chunks += 1;
    nodes += chunkNodes;
    bytes += chunkBytes;
  }
}
assert.equal(chunks, index.stats.chunks);
assert.equal(nodes, index.stats.nodes);
assert.equal(bytes, index.stats.bytes);
console.log(`index: ${chunks} chunks, ${nodes} nodes, ${bytes} bytes, ${insideArea} inside areas`);

// Sample GLB headers across all areas: node counts and the attribute contract.
const areas = Object.keys(index.areas);
let sampled = 0;
for (let step = 0; step < areas.length; step += 3) {
  const record = index.areas[areas[step]];
  const probe = record.chunks[step % record.chunks.length];
  const buffer = await readFile(path.join(root, probe[0]));
  const magic = buffer.toString("latin1", 0, 4);
  const version = buffer.readUInt32LE(4);
  const jsonLength = buffer.readUInt32LE(12);
  const jsonType = buffer.toString("latin1", 16, 20);
  assert.equal(magic, "glTF");
  assert.equal(version, 2);
  assert.equal(jsonType, "JSON");
  const metadata = JSON.parse(buffer.toString("utf8", 20, 20 + jsonLength));
  assert.equal(metadata.nodes.length, probe[7], `${probe[0]} node count matches the index`);
  assert.ok((metadata.meshes ?? []).length > 0);
  assert.ok((metadata.materials ?? []).some((material) => material.name.startsWith("OSM_")));
  assert.ok(!metadata.extensionsRequired, "no GLB requires an extension");
  for (const primitive of metadata.meshes[0].primitives) {
    assert.ok(primitive.attributes.POSITION !== undefined, "positions exist");
    assert.ok(primitive.attributes.NORMAL !== undefined, "normals exist");
  }
  sampled += 1;
}
console.log(`glb: ${sampled} sampled headers match the index node counts`);
console.log("atlas-detail-check passed");
