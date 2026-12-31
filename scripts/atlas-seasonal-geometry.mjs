#!/usr/bin/env node
// Bake compact static WebGL buffers from the authored seasonal Sculta OBJ exports.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
const root = process.cwd();
const sites = [
  { sourcePoint: [89.0, 1.2, -251.8], yaw: 8 },
  { sourcePoint: [133.1, 1.5, -183.4], yaw: 38 },
  { sourcePoint: [349.9, 0.3, -254.0], yaw: 82 },
  { sourcePoint: [463.0, -1.2, -268.3], yaw: 145 },
  { sourcePoint: [498.3, 0.9, -332.4], yaw: 214 },
  { sourcePoint: [599.7, -1.2, -407.7], yaw: 286 },
];
const placements = (scale) => sites.map((site) => ({
  sourcePoint: site.sourcePoint,
  offset: [6, 0, -4],
  anchor: [site.sourcePoint[0] + 6, 0, site.sourcePoint[2] - 4],
  yaw: site.yaw,
  scale,
}));
const models = [
  { season: "spring", file: "spring-blossom.obj", placements: placements(5.5), material: 39, materials: { stemA: 43, stemB: 43, stemC: 43, leafA: 44, leafB: 44, leafC: 44 }, location: "six planting spots offset from riverfront OSM foliage centers", source: "public/atlas-river/riverfront.bin.gz material-5 triangle centroids, deterministic 6m east/4m north offset, base y=0" },
  { season: "summer", file: "summer-river-greenery.obj", placements: placements(5), material: 40, materials: { stem: 43 }, location: "six planting spots offset from riverfront OSM foliage centers", source: "public/atlas-river/riverfront.bin.gz material-5 triangle centroids, deterministic 6m east/4m north offset, base y=0" },
  { season: "autumn", file: "autumn-leaf-cluster.obj", placements: placements(6), material: 41, location: "six ground spots offset from riverfront OSM foliage centers", source: "public/atlas-river/riverfront.bin.gz material-5 triangle centroids, deterministic 6m east/4m north offset, base y=0" },
  { season: "winter", file: "winter-snow-drift.obj", placements: placements(4.5), material: 42, location: "six snow spots offset from riverfront OSM foliage centers", source: "public/atlas-river/riverfront.bin.gz material-5 triangle centroids, deterministic 6m east/4m north offset, base y=0" },
];
const triangles = [];
for (const model of models) {
  const text = readFileSync(resolve(root, "models/atlas-seasons", model.file), "utf8");
  const vertices = [];
  const faces = [];
  let object = "";
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("o ")) object = line.slice(2).trim();
    else if (line.startsWith("v ")) vertices.push(line.trim().split(/\s+/).slice(1).map(Number));
    else if (line.startsWith("f ")) faces.push({ object, indices: line.trim().split(/\s+/).slice(1).map((token) => Number(token.split("/")[0]) - 1) });
  }
  const data = [];
  for (const placement of model.placements) {
    const yaw = (placement.yaw ?? 0) * Math.PI / 180;
    const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw);
    for (const { object: part, indices } of faces) {
      const material = model.materials?.[part] ?? model.material;
      for (let i = 1; i < indices.length - 1; i += 1) {
        const points = [vertices[indices[0]], vertices[indices[i]], vertices[indices[i + 1]]];
        const edgeA = points[1].map((v, axis) => v - points[0][axis]);
        const edgeB = points[2].map((v, axis) => v - points[0][axis]);
        const cross = [edgeA[1] * edgeB[2] - edgeA[2] * edgeB[1], edgeA[2] * edgeB[0] - edgeA[0] * edgeB[2], edgeA[0] * edgeB[1] - edgeA[1] * edgeB[0]];
        const length = Math.hypot(...cross) || 1;
        const normal = [cross[0] / length, cross[2] / length, cross[1] / length];
        for (const [x, y, z] of points) data.push(placement.anchor[0] + (x * cosYaw - y * sinYaw) * placement.scale, placement.anchor[1] + z * placement.scale, placement.anchor[2] + (x * sinYaw + y * cosYaw) * placement.scale, normal[0] * cosYaw - normal[2] * sinYaw, normal[1], normal[0] * sinYaw + normal[2] * cosYaw, material, .5);
      }
    }
  }
  if (!data.length || data.length % 8) throw Error(`${model.file}: malformed geometry`);
  triangles.push({ ...model, count: model.placements.length, vertices: data.length / 8, data });
}
const vertexCount = triangles.reduce((count, item) => count + item.data.length / 8, 0);
const packed = Buffer.alloc(vertexCount * 8 * Float32Array.BYTES_PER_ELEMENT);
let offset = 0;
const metadata = triangles.map(({ data, ...item }) => {
  const start = offset / Float32Array.BYTES_PER_ELEMENT;
  for (const value of data) {
    packed.writeFloatLE(value === 0 ? 0 : value, offset);
    offset += Float32Array.BYTES_PER_ELEMENT;
  }
  return { ...item, offset: start };
});
const metadataPath = resolve(root, "content/atlas-seasonal-geometry.json");
const packedPath = resolve(root, "public/atlas-river/seasonal-geometry.bin.gz");
if (process.argv.includes("--check")) {
  const committedMetadata = JSON.parse(readFileSync(metadataPath, "utf8"));
  const committedPacked = gunzipSync(readFileSync(packedPath));
  if (JSON.stringify(committedMetadata) !== JSON.stringify(metadata)) {
    throw Error("content/atlas-seasonal-geometry.json is stale; run node scripts/atlas-seasonal-geometry.mjs locally");
  }
  if (!committedPacked.equals(packed)) {
    throw Error("public/atlas-river/seasonal-geometry.bin.gz geometry is stale; run node scripts/atlas-seasonal-geometry.mjs locally");
  }
  console.log("atlas-seasonal-geometry: metadata and uncompressed geometry match the authored OBJ sources");
} else {
  writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);
  writeFileSync(packedPath, gzipSync(packed, { level: 9 }));
  console.log(`atlas-seasonal-geometry: ${triangles.map(({ season, count, vertices }) => `${season} ${count} placements/${vertices} vertices`).join(", ")}`);
}
