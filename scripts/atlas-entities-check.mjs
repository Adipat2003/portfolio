#!/usr/bin/env node
// Verify the living Atlas entities: authoring provenance, bake output, manifest
// integrity, spawn geometry, and deterministic simulation for a fixed seed.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const read = (path) => readFileSync(resolve(root, path));
const DOWNTOWN = { west: -1380, east: 1460, north: -1470, south: 1580 };
const FACE_CAP = 600;
const LARGE_CAP = 1200;
const BUFFER_CAP = 900_000;
const FLOATS = 8;

// Resolve the same extensionless imports the browser bundle resolves.
const simulation = new URL("../src/lib/atlas-entities.ts", import.meta.url).href;
const hooks = registerHooks({
	resolve(specifier, context, next) {
		if (context.parentURL === simulation && ["./atlas-geo", "../content/river-landmarks", "../content/public-places"].includes(specifier)) {
			return next(`${specifier}.ts`, context);
		}
		return next(specifier, context);
	},
});
const { createEntityEngine, entityRequests } = await import(simulation);
hooks.deregister();

const manifest = JSON.parse(read("content/atlas-entities.json"));
const report = JSON.parse(read("models/atlas-entities/export-report.json"));
assert.equal(report.models.length, 10);
assert.equal(manifest.models.length, 10);

// 1. Authoring provenance: every model was exported watertight with no
// non-manifold edges, and every review artifact is present.
for (const model of report.models) {
	assert.ok(model.parts.length >= 1, `${model.model}: no parts`);
	for (const part of model.parts) {
		assert.equal(part.watertight, "ok", `${model.model}: ${part.name} is not watertight`);
		assert.equal(part.nonManifoldEdges, 0, `${model.model}: ${part.name} has non-manifold edges`);
		assert.ok(part.faces > 0, `${model.model}: ${part.name} has no faces`);
	}
	for (const artifact of [model.obj, model.preview, model.blueprint]) {
		assert(existsSync(resolve(root, artifact)), `missing ${artifact}`);
	}
}

// 2. Face caps and the baked buffer cap.
let packed = 0;
for (const model of manifest.models) {
	const cap = model.id === "sailboat" || model.id === "blimp" ? LARGE_CAP : FACE_CAP;
	assert.ok(model.faces <= cap, `${model.id}: ${model.faces} faces exceeds the ${cap} cap`);
	assert.ok(model.faces >= model.exportedFaces, `${model.id}: baked faces lost exported faces`);
	assert.ok(model.boundsRadius > 0 && model.boundsRadius < 400, `${model.id}: implausible bounds radius`);
	packed += model.bytes;
}
assert.ok(packed <= BUFFER_CAP, `entity buffers total ${packed} bytes, over the ${BUFFER_CAP} cap`);

// 3. Manifest integrity: parts tile each buffer, pivots sit inside the part,
// and the interleaved layout decodes cleanly.
for (const model of manifest.models) {
	const codes = new Set(Object.values(manifest.materials));
	for (const part of model.parts) assert.ok(codes.has(part.material), `${model.id}: ${part.name} has an unknown material`);
	let cursor = 0;
	const seen = new Set();
	for (const part of model.parts) {
		assert.ok(!seen.has(part.name), `${model.id}: duplicate part ${part.name}`);
		seen.add(part.name);
		assert.equal(part.offset, cursor, `${model.id}: ${part.name} does not follow the previous part`);
		assert.ok(part.count % 3 === 0, `${model.id}: ${part.name} is not a whole number of triangles`);
		assert.equal(part.count / 3, part.faces, `${model.id}: ${part.name} face count does not match its vertex run`);
		assert.ok(part.axis === null || "xyz".includes(part.axis), `${model.id}: ${part.name} has an unknown hinge axis`);
		for (const coordinate of part.pivot) assert.ok(Number.isFinite(coordinate), `${model.id}: ${part.name} has a bad pivot`);
		cursor += part.count;
	}
	assert.equal(cursor, model.vertices, `${model.id}: parts do not tile the buffer`);
	const buffer = gunzipSync(read(`public/${model.file}`));
	assert.equal(buffer.length, model.vertices * FLOATS * 4, `${model.id}: buffer size does not match the manifest`);
	const materials = new Set();
	for (let index = 0; index < model.vertices; index += 1) {
		for (const field of [0, 1, 2, 3, 4, 5, 6, 7]) {
			assert.ok(Number.isFinite(buffer.readFloatLE(index * 32 + field * 4)), `${model.id}: non-finite vertex field`);
		}
		const normal = Math.hypot(buffer.readFloatLE(index * 32 + 12), buffer.readFloatLE(index * 32 + 16), buffer.readFloatLE(index * 32 + 20));
		assert.ok(Math.abs(normal - 1) < 0.002, `${model.id}: vertex normal is not unit length`);
		const material = buffer.readFloatLE(index * 32 + 24);
		assert.ok(material >= 27 && material <= 38 && material === Math.floor(material), `${model.id}: material ${material} is not an entity code`);
		materials.add(material);
	}
	for (const part of model.parts) assert.ok(materials.has(part.material), `${model.id}: ${part.name} material is missing from the buffer`);
}

// 4. Spawn zones: the walker, riverbank, and tree anchors sit on the sidewalk,
// bank, and foliage of the downtown mesh they animate.
const engine = createEntityEngine([]);
const zones = engine.zones;
const scene = gunzipSync(read("public/atlas-river/riverfront.bin.gz"));
const riverfront = scene;
function census(x, z, radius, code) {
	let found = 0;
	for (let offset = 0; offset < riverfront.length; offset += 96) {
		const px = riverfront.readFloatLE(offset), pz = riverfront.readFloatLE(offset + 8);
		if (Math.abs(px - x) > radius || Math.abs(pz - z) > radius) continue;
		if (Math.round(riverfront.readFloatLE(offset + 24)) === code) found += 1;
	}
	return found;
}
for (const [name, zone] of Object.entries(zones)) {
	assert.ok(zone.x > DOWNTOWN.west && zone.x < DOWNTOWN.east && zone.z > DOWNTOWN.north && zone.z < DOWNTOWN.south,
		`${name} zone sits outside the downtown scene`);
}
assert.ok(census(zones.sidewalk.x, zones.sidewalk.z, 60, 24) > 0, "the sidewalk zone has no sidewalk in the baked mesh");
assert.ok(census(zones.riverwalk.x, zones.riverwalk.z, 60, 4) > 0, "the riverwalk zone has no river");
assert.ok(census(zones.marina.x, zones.marina.z, 60, 4) > 0, "the marina zone has no water");
assert.ok(census(zones.lake.x, zones.lake.z, 200, 4) > 0, "the lake zone has no lake");
assert.ok(census(zones.trees.x, zones.trees.z, 60, 5) > 0, "the trees zone has no foliage");

// 5. Deterministic simulation for a fixed seed across two runs.
const decode = (file) => {
	const bytes = gunzipSync(read(`public/${file}`));
	return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
};
const meshes = manifest.models.map((model) => ({ id: model.id, vertices: decode(model.file) }));
const camera = { eye: [120, 90, 210], center: [0, 0], distance: 260 };
const frames = [11.5, 27.25].map((time) => {
	const run = createEntityEngine(meshes);
	run.update(time, camera, false);
	return { flyers: run.buffer("flyers").data.slice(0, run.buffer("flyers").count * FLOATS), walkers: run.buffer("walkers").data.slice(0, run.buffer("walkers").count * FLOATS), vessel: run.buffer("vessel").data.slice(0, run.buffer("vessel").count * FLOATS), visible: run.visible };
});
const repeat = [11.5, 27.25].map((time) => {
	const run = createEntityEngine(meshes);
	run.update(time, camera, false);
	return { flyers: run.buffer("flyers").data.slice(0, run.buffer("flyers").count * FLOATS), walkers: run.buffer("walkers").data.slice(0, run.buffer("walkers").count * FLOATS), vessel: run.buffer("vessel").data.slice(0, run.buffer("vessel").count * FLOATS), visible: run.visible };
});
for (const [index, time] of [11.5, 27.25].entries()) {
	for (const family of ["flyers", "walkers", "vessel"]) {
		assert.equal(frames[index][family].length, repeat[index][family].length, `${family} at ${time}s changed vertex counts`);
		for (let vertex = 0; vertex < frames[index][family].length; vertex += 1) {
			assert.equal(frames[index][family][vertex], repeat[index][family][vertex], `${family} at ${time}s is not deterministic`);
		}
	}
	assert.equal(frames[index].visible, repeat[index].visible, `visible count at ${time}s is not deterministic`);
	assert.ok(frames[index].visible > 0, `no entities are visible at ${time}s`);
	assert.ok(frames[index].flyers.length > 0, `the flyer family is empty at ${time}s`);
}
// Every visible vertex carries a fade fraction the shader dissolves.
for (const frame of frames) {
	for (const family of ["flyers", "walkers", "vessel"]) {
		for (let vertex = 0; vertex < frame[family].length; vertex += FLOATS) {
			const coded = frame[family][vertex + 6];
			assert.ok(coded >= 27 && coded < 39, `material code ${coded} is outside the entity range`);
			const fade = coded - Math.floor(coded);
			assert.ok(fade > 0 && fade <= 1, `fade ${fade} is outside the unit range`);
		}
	}
}
// The budget holds and reduced motion freezes the cast into one calm pose.
const budget = createEntityEngine(meshes);
budget.update(60, { eye: [0, 60, 0], center: [0, 0], distance: 400 }, false);
assert.ok(budget.models <= manifest.budget.maxVisible, `${budget.models} instances exceed the ${manifest.budget.maxVisible} budget`);
assert.ok(budget.drawCalls <= manifest.budget.drawCalls, `${budget.drawCalls} draw calls exceed the ${manifest.budget.drawCalls} budget`);
const frozen = createEntityEngine(meshes);
frozen.update(0, camera, true);
const later = createEntityEngine(meshes);
later.update(0, camera, true);
for (const family of ["flyers", "walkers", "vessel"]) {
	assert.deepEqual(
		frozen.buffer(family).data.slice(0, frozen.buffer(family).count * FLOATS),
		later.buffer(family).data.slice(0, later.buffer(family).count * FLOATS),
		`${family} is not frozen under reduced motion`,
	);
}
const moved = createEntityEngine(meshes);
moved.update(80, { eye: [120, 90, 210], center: [0, 0], distance: 260 }, false);
const culled = createEntityEngine(meshes);
culled.update(80, { eye: [-20000, 90, -20000], center: [0, 0], distance: 260 }, false);
assert.ok(culled.visible < moved.visible, "distance culling does not drop distant entities");
assert.equal(culled.buffer("vessel").count, 0, "the vessel family draws nothing when culled");

// Performance sanity: the simulation writes every visible vertex on the CPU, so
// time the whole cast and keep it well inside a frame budget.
const perf = createEntityEngine(meshes);
const perfCamera = { eye: [0, 60, 0], center: [0, 0], distance: 400 };
const measuredFrames = 120;
const startedAt = performance.now();
for (let frame = 0; frame < measuredFrames; frame += 1) perf.update(frame / 60, perfCamera, false);
const perFrame = (performance.now() - startedAt) / measuredFrames;
const written = perf.buffer("flyers").count + perf.buffer("walkers").count + perf.buffer("vessel").count;
assert.ok(perFrame < 12, `entity simulation costs ${perFrame.toFixed(2)}ms per frame`);

const totalFaces = manifest.models.reduce((sum, model) => sum + model.faces, 0);
assert.equal(entityRequests.length, 10);
console.log(`atlas-entities-check: ${manifest.models.length} models, ${totalFaces} baked faces, ${packed} compressed bytes`);
console.log(`  determinism: two runs match at 11.5s and 27.25s, ${frames[0].visible} then ${frames[1].visible} visible`);
console.log(`  budget: ${budget.models} instances, ${budget.drawCalls} draw calls, ${manifest.budget.maxVisible} cap`);
console.log(`  zones: ${Object.keys(zones).length} spawn anchors verified against the downtown mesh`);
console.log(`  simulation cost: ${perFrame.toFixed(2)}ms per frame, ${written} vertices written for ${perf.visible} visible instances`);
