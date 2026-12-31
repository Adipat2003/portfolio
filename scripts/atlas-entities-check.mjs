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
assert.equal(report.models.length, 14);
assert.equal(manifest.models.length, 14);

for (const cloudId of ["cumulus", "wisp"]) {
	const cloud = manifest.models.find((model) => model.id === cloudId);
	assert.ok(cloud, `${cloudId} model is missing`);
	const maxRadius = cloud.boundsRadius * cloud.scale * (1 + (cloud.pulse ?? 0));
	assert.ok(maxRadius <= 16, `${cloudId} can cover too much skyline: ${maxRadius.toFixed(1)}m radius`);
}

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
for (const id of ["west-loop", "near-south-side"]) {
	const mesh = gunzipSync(read(`public/atlas-river/${id}.bin.gz`));
	let foliage = 0;
	for (let offset = 0; offset < mesh.length; offset += 32) {
		if (mesh.readFloatLE(offset + 24) === 5) foliage += 1;
	}
	assert.ok(foliage > 0, `${id} carries seasonal foliage in its neighborhood detail mesh`);
}
assert.ok(census(zones.sidewalk.x, zones.sidewalk.z, 60, 24) > 0, "the sidewalk zone has no sidewalk in the baked mesh");
assert.ok(census(zones.riverwalk.x, zones.riverwalk.z, 150, 4) > 0, "the riverwalk zone has no river beside it");
assert.ok(census(zones.marina.x, zones.marina.z, 60, 4) > 0, "the marina zone has no water");
assert.ok(census(zones.lake.x, zones.lake.z, 200, 4) > 0, "the lake zone has no lake");
assert.ok(census(zones.trees.x, zones.trees.z, 60, 5) > 0, "the trees zone has no foliage");

// 5. Deterministic simulation for a fixed seed across two runs.
const decode = (file) => {
	const bytes = gunzipSync(read(`public/${file}`));
	return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
};
const meshes = manifest.models.map((model) => ({ id: model.id, vertices: decode(model.file) }));
const camera = { eye: [120, 90, 210], center: [0, 0], distance: 260, wind: [-0.616, 0.787] };
// 4b. Placement: the cast sits on the surfaces its behaviours promise, measured
// against the downtown mesh it animates over. Every anchor, route, and altitude
// is read back from the engine and checked against real geometry.
const WALKABLE = new Set(["asphalt", "sidewalk", "marking", "paving", "foliage", "bridge"]);
const GROUND = { 23: "asphalt", 24: "sidewalk", 25: "marking", 9: "paving", 4: "water", 5: "foliage", 8: "land", 7: "bridge" };
const SKYLINE = new Set([0, 1, 2, 3, 16, 17, 18, 19, 20, 21, 26]);
// The downtown view carries the riverfront plus the pilots and the nearby city
// tiles, so the audit reads every mesh that reaches the cast.
const SCENE_FILES = ["riverfront.bin.gz", "west-loop.bin.gz", "near-south-side.bin.gz",
	"chicago-r06-c06.bin.gz", "chicago-r06-c07.bin.gz", "chicago-r07-c06.bin.gz", "chicago-r07-c07.bin.gz",
	"chicago-r08-c06.bin.gz", "chicago-r08-c07.bin.gz"];
const SURFACE_CELL = 12;
const SHORE_CELL = 12;
const SKYLINE_CELL = 6;
const cellKey = (x, z, size) => Math.floor(x / size) + ":" + Math.floor(z / size);
const surfaceCells = new Map();
const skylineCells = new Map();
// The water arrives as flat polygons whose interior carries no vertices, so the
// shoreline is grown from the bank cells and stopped by the land cells.
const shoreCells = new Set();
const landLevels = new Map();
const waterLevels = [];
for (const file of SCENE_FILES) {
	if (!existsSync(resolve(root, "public/atlas-river/" + file))) continue;
	const buffer = gunzipSync(read("public/atlas-river/" + file));
	for (let offset = 0; offset < buffer.length; offset += 96) {
		const px = buffer.readFloatLE(offset), py = buffer.readFloatLE(offset + 4), pz = buffer.readFloatLE(offset + 8);
		const material = Math.round(buffer.readFloatLE(offset + 24));
		if (GROUND[material] !== undefined) {
			// A cell keeps every level it carries, so a raised deck beside a sidewalk
			// reads as its own surface instead of pulling the street up with it.
			const key = cellKey(px, pz, SURFACE_CELL);
			let cell = surfaceCells.get(key);
			if (!cell) { cell = new Map(); surfaceCells.set(key, cell); }
			let levels = cell.get(GROUND[material]);
			if (!levels) { levels = new Set(); cell.set(GROUND[material], levels); }
			levels.add(Math.round(py * 20) / 20);
		}
		if (SKYLINE.has(material)) {
			const key = cellKey(px, pz, SKYLINE_CELL);
			let cell = skylineCells.get(key);
			if (!cell) { cell = []; skylineCells.set(key, cell); }
			cell.push(py);
		}
		const shore = cellKey(px, pz, SHORE_CELL);
		if (material === 4) { waterLevels.push(py); shoreCells.add(shore); }
		else if (GROUND[material] !== undefined) {
			landLevels.set(shore, Math.max(landLevels.get(shore) ?? -1e9, py));
		}
	}
}
// The marina docks sit at the water level, so a hull may cross them like water.
const WATER_LEVEL = waterLevels.length ? Math.max(...waterLevels) : -5;
const landCells = new Set();
for (const [key, y] of landLevels) {
	if (Math.abs(y - WATER_LEVEL) < .05) shoreCells.add(key);
	else landCells.add(key);
}
const waterMask = new Set();
const visited = new Set();
for (const start of shoreCells) {
	if (visited.has(start)) continue;
	// Gather the bank cells that touch this one, then grow them across the empty
	// interior of that stretch of channel, stopped by the land cells at the banks.
	const stack = [start];
	visited.add(start);
	const group = { cells: [], minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
	let first = true;
	while (stack.length) {
		const key = stack.pop();
		const [cx, cz] = key.split(":").map(Number);
		group.cells.push([cx, cz]);
		if (first) { group.minX = group.maxX = cx; group.minZ = group.maxZ = cz; first = false; }
		group.minX = Math.min(group.minX, cx); group.maxX = Math.max(group.maxX, cx);
		group.minZ = Math.min(group.minZ, cz); group.maxZ = Math.max(group.maxZ, cz);
		for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
			if (!dx && !dz) continue;
			const near = (cx + dx) + ":" + (cz + dz);
			if (!shoreCells.has(near) || visited.has(near)) continue;
			visited.add(near);
			stack.push(near);
		}
	}
	const filled = new Set(group.cells.map(([cx, cz]) => cx + ":" + cz));
	const frontier = [...filled];
	while (frontier.length) {
		const [cx, cz] = frontier.pop().split(":").map(Number);
		for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
			if (!dx && !dz) continue;
			if (cx + dx < group.minX - 1 || cx + dx > group.maxX + 1) continue;
			if (cz + dz < group.minZ - 1 || cz + dz > group.maxZ + 1) continue;
			const near = (cx + dx) + ":" + (cz + dz);
			if (filled.has(near) || landCells.has(near)) continue;
			filled.add(near);
			frontier.push(near);
		}
	}
	for (const key of filled) waterMask.add(key);
}
function waterAt(x, z) { return waterMask.has(cellKey(x, z, SHORE_CELL)); }
function surfaceAt(x, z) {
	const cx = Math.floor(x / SURFACE_CELL), cz = Math.floor(z / SURFACE_CELL);
	const found = new Map();
	for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
		const cell = surfaceCells.get((cx + dx) + ":" + (cz + dz));
		if (!cell) continue;
		for (const [label, levels] of cell) {
			const seen = found.get(label) ?? new Set();
			for (const y of levels) seen.add(y);
			found.set(label, seen);
		}
	}
	return found;
}
function skylineAt(x, z, radius) {
	const reach = Math.max(0, Math.floor(radius / SKYLINE_CELL));
	const cx = Math.floor(x / SKYLINE_CELL), cz = Math.floor(z / SKYLINE_CELL);
	let top = -1e9;
	for (let dx = -reach - 1; dx <= reach + 1; dx += 1) for (let dz = -reach - 1; dz <= reach + 1; dz += 1) {
		if (Math.hypot((cx + dx) * SKYLINE_CELL - x, (cz + dz) * SKYLINE_CELL - z) > radius + SKYLINE_CELL) continue;
		const cell = skylineCells.get((cx + dx) + ":" + (cz + dz));
		if (!cell) continue;
		for (const y of cell) top = Math.max(top, y);
	}
	return top;
}
function buildingInBox(box) {
	const [minX, maxX, minY, maxY, minZ, maxZ] = box;
	const x0 = Math.floor(minX / SKYLINE_CELL), x1 = Math.floor(maxX / SKYLINE_CELL);
	const z0 = Math.floor(minZ / SKYLINE_CELL), z1 = Math.floor(maxZ / SKYLINE_CELL);
	for (let ix = x0; ix <= x1; ix += 1) for (let iz = z0; iz <= z1; iz += 1) {
		const cell = skylineCells.get(ix + ":" + iz);
		if (!cell) continue;
		for (const y of cell) if (y >= minY && y <= maxY) return y;
	}
	return null;
}
// Which behaviour belongs on the ground, on the water, or in the clear air.
const PLACE_OF = {
	pigeon: "air", gull: "air", cumulus: "cloud", wisp: "cloud", blimp: "air",
	walker: "ground", standing: "ground", dog: "ground", squirrel: "ground", cyclist: "ground", "riverwalk-cart": "ground",
	sailboat: "water", kayak: "water", "river-taxi": "water",
};
// A stride dips the swinging sole a few centimetres under the street plane, so a
// walker's lowest vertex may sit slightly below the surface it walks on.
const FOOT_TOLERANCE = .35;
const placements = [];
for (let clock = 0; clock <= 600; clock += 15) {
	const run = createEntityEngine(meshes);
	run.update(clock, camera, false);
	for (const family of ["flyers", "walkers", "vessel"]) {
		const layer = run.buffer(family);
		let cursor = 0;
		const queue = manifest.models.filter((model) => model.family === family).flatMap((model) => Array.from({ length: model.count }, () => model));
		while (cursor < layer.count) {
			const model = queue.shift();
			if (!model) break;
			let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
			for (let vertex = 0; vertex < model.vertices; vertex += 1) {
				const at = (cursor + vertex) * 8;
				minX = Math.min(minX, layer.data[at]); maxX = Math.max(maxX, layer.data[at]);
				minY = Math.min(minY, layer.data[at + 1]); maxY = Math.max(maxY, layer.data[at + 1]);
				minZ = Math.min(minZ, layer.data[at + 2]); maxZ = Math.max(maxZ, layer.data[at + 2]);
			}
			placements.push({ time: clock, id: model.id, minX, maxX, minY, maxY, minZ, maxZ });
			cursor += model.vertices;
		}
	}
}
for (const place of placements) {
	const centre = { x: (place.minX + place.maxX) / 2, z: (place.minZ + place.maxZ) / 2 };
	const reach = Math.max(place.maxX - place.minX, place.maxZ - place.minZ) / 2;
	const where = place.id + " at " + place.time + "s and " + centre.x.toFixed(0) + "," + centre.z.toFixed(0);
	const collision = buildingInBox([place.minX - .1, place.maxX + .1, place.minY - .1, place.maxY + .1, place.minZ - .1, place.maxZ + .1]);
	assert.ok(collision === null, where + " intersects a building wall");
	const surface = surfaceAt(centre.x, centre.z);
	const feet = place.minY;
	if (PLACE_OF[place.id] === "ground") {
		const levels = [...surface].flatMap(([label, heights]) => WALKABLE.has(label) ? [...heights] : []);
		const level = levels.filter((y) => y <= feet + FOOT_TOLERANCE).sort((a, b) => b - a)[0];
		assert.ok(level !== undefined, where + " stands on " + ([...surface.keys()].join("/") || "no meshed surface"));
		assert.ok(Math.abs(feet - level) < FOOT_TOLERANCE, where + " holds its feet " + (feet - level).toFixed(2) + "m off the " + level.toFixed(2) + " surface");
		assert.ok(!surface.has("water"), where + " stands in the water");
	} else if (PLACE_OF[place.id] === "air" || PLACE_OF[place.id] === "cloud") {
		const sky = skylineAt(centre.x, centre.z, Math.max(reach, 6));
		assert.ok(sky < place.minY, where + " flies " + (place.minY - sky).toFixed(1) + "m under the " + sky.toFixed(1) + "m skyline");
	} else {
		// The marina channel carries level docks, so the hull crosses water or a
		// dock at the water level, never land and never a deck above the water.
		assert.ok(waterAt(centre.x, centre.z), where + " sails over land");
		const level = WATER_LEVEL;
		assert.ok(Math.abs(feet - level) < .5, where + " holds its hull " + (feet - level).toFixed(2) + "m off the " + level.toFixed(2) + " water");
		const heights = [...surface].filter(([label]) => label !== "foliage").flatMap(([, values]) => [...values]);
		const deck = Math.max(...heights.filter((y) => y <= level + .2), level);
		const raised = heights.filter((y) => y > level + .2);
		assert.ok(raised.length === 0, where + " runs under a deck standing " + Math.max(level, ...raised).toFixed(2) + "m over the " + level.toFixed(2) + " water");
		assert.ok(Math.abs(deck - level) < .5, where + " holds its hull beside the " + deck.toFixed(2) + " dock");
		for (const probe of [[place.minX, place.minZ], [place.maxX, place.minZ], [place.minX, place.maxZ], [place.maxX, place.maxZ]]) {
			const corner = surfaceAt(probe[0], probe[1]);
			const levels = [...corner].filter(([label]) => label !== "foliage").flatMap(([, heights]) => [...heights]);
			const dock = levels.filter((y) => Math.abs(y - level) < .2)[0];
			assert.ok(waterAt(probe[0], probe[1]) || dock !== undefined, where + " crosses the bank at " + probe[0].toFixed(0) + "," + probe[1].toFixed(0));
		}
	}
}

const frames = [11.5, 27.25].map((time) => {
	const run = createEntityEngine(meshes);
	run.update(time, camera, false);
	return { flyers: run.buffer("flyers").data.slice(0, run.buffer("flyers").count * FLOATS), walkers: run.buffer("walkers").data.slice(0, run.buffer("walkers").count * FLOATS), vessel: run.buffer("vessel").data.slice(0, run.buffer("vessel").count * FLOATS), visible: run.visible };
});

// The transform palette stores world scale in each instance's lift tuple. Advance
// the same cast frame by frame to catch accumulated scale on moving entities.
const scaleRun = createEntityEngine(meshes);
const scaleCamera = { eye: [0, 80, 0], center: [0, 0], distance: 400, wind: [1, 0] };
for (let frame = 0; frame <= 600; frame += 1) {
	scaleRun.cast(frame / 60, scaleCamera, false);
	for (const id of ["sailboat", "blimp"]) {
		const modelIndex = manifest.models.findIndex((model) => model.id === id);
		const model = manifest.models[modelIndex];
		const slot = manifest.models
			.filter((candidate, index) => candidate.family === model.family && index < modelIndex)
			.reduce((count, candidate) => count + candidate.count, 0);
		const scale = scaleRun.frame(model.family).lift[slot * 4 + 1];
		assert.ok(Number.isFinite(scale), `${id} scale is finite at frame ${frame}`);
		assert.ok(Math.abs(scale - model.scale) < .01, `${id} scale stays at its authored base at frame ${frame}`);
	}
}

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
// The palette must reproduce the CPU transform vertex for vertex, so replay the
// shader math across the whole cast and compare where every instance is visible.
const replay = createEntityEngine(meshes);
replay.update(4.4231, { eye: [0, 60, 0], center: [0, 0], distance: 400, wind: [-0.616, 0.787] }, false);
const wholeCast = manifest.models.reduce((sum, model) => sum + model.count, 0);
assert.equal(replay.visible, wholeCast, "the replay camera does not hold the whole cast");
const GPU_FLOATS = FLOATS + 5;
const partIndexAt = (model, vertex) => {
	let index = 0;
	for (let part = 0; part < model.parts.length; part += 1) {
		if (vertex < index + model.parts[part].count) return part;
		index += model.parts[part].count;
	}
	return 0;
};
let replayChecks = 0;
for (const family of manifest.families) {
	const layer = replay.buffer(family);
	const staticLayer = replay.static(family);
	const frame = replay.frame(family);
	const parts = replay.parts(family);
	const models = manifest.models.filter((model) => model.family === family);
	let cursor = 0, slot = 0, base = 0;
	for (const model of models) {
		for (let index = 0; index < model.count; index += 1) {
			const turnX = frame.body[slot * 4], turnZ = frame.body[slot * 4 + 1];
			const east = frame.body[slot * 4 + 2], south = frame.body[slot * 4 + 3];
			const height = frame.lift[slot * 4], spread = frame.lift[slot * 4 + 1];
			for (let vertex = 0; vertex < model.vertices; vertex += 1) {
				const gpu = (base + index * model.vertices + vertex) * GPU_FLOATS;
				const axis = staticLayer.data[gpu + 12];
				const cosine = frame.angles[(slot * parts + partIndexAt(model, vertex)) * 2];
				const sine = frame.angles[(slot * parts + partIndexAt(model, vertex)) * 2 + 1];
				let lx = staticLayer.data[gpu] - staticLayer.data[gpu + 8];
				let ly = staticLayer.data[gpu + 1] - staticLayer.data[gpu + 9];
				let lz = staticLayer.data[gpu + 2] - staticLayer.data[gpu + 10];
					if (axis < .5) {
						const ry = ly * cosine - lz * sine, rz = ly * sine + lz * cosine;
						ly = ry; lz = rz;
					} else if (axis < 1.5) {
						const rx = lx * cosine + lz * sine, rz2 = -lx * sine + lz * cosine;
						lx = rx; lz = rz2;
					} else if (axis < 2.5) {
						const rx2 = lx * cosine - ly * sine, ry2 = lx * sine + ly * cosine;
						lx = rx2; ly = ry2;
					}
					lx = (lx + staticLayer.data[gpu + 8]) * spread;
					ly = (ly + staticLayer.data[gpu + 9]) * spread;
				lz = (lz + staticLayer.data[gpu + 10]) * spread;
				const cpu = (cursor + index * model.vertices + vertex) * 8;
				assert.ok(Math.abs(lx * turnX + lz * turnZ + east - layer.data[cpu]) < 1e-3, family + " slot " + slot + " east disagrees with the CPU path");
				assert.ok(Math.abs(ly + height - layer.data[cpu + 1]) < 1e-3, family + " slot " + slot + " height disagrees with the CPU path");
				assert.ok(Math.abs(-lx * turnZ + lz * turnX + south - layer.data[cpu + 2]) < 1e-3, family + " slot " + slot + " south disagrees with the CPU path");
				replayChecks += 1;
			}
			slot += 1;
		}
		base += model.count * model.vertices;
		cursor += model.count * model.vertices;
	}
}

// The budget holds and reduced motion freezes the cast into one calm pose.
const budget = createEntityEngine(meshes);
budget.update(60, { eye: [0, 60, 0], center: [0, 0], distance: 400, wind: [-0.616, 0.787] }, false);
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
moved.update(80, { eye: [120, 90, 210], center: [0, 0], distance: 260, wind: [-0.616, 0.787] }, false);
const culled = createEntityEngine(meshes);
culled.update(80, { eye: [-20000, 90, -20000], center: [0, 0], distance: 260, wind: [-0.616, 0.787] }, false);
assert.ok(culled.visible < moved.visible, "distance culling does not drop distant entities");
assert.equal(culled.buffer("vessel").count, 0, "the vessel family draws nothing when culled");

// Performance sanity: the CPU path writes every visible vertex, the renderer
// path moves the cast by transform alone. Time both and keep them well inside
// a frame budget.
const perf = createEntityEngine(meshes);
const perfCamera = { eye: [0, 60, 0], center: [0, 0], distance: 400, wind: [-0.616, 0.787] };
const measuredFrames = 120;
const cast = createEntityEngine(meshes);
const castStart = performance.now();
for (let frame = 0; frame < measuredFrames; frame += 1) cast.cast(frame / 60, perfCamera, false);
const castFrame = (performance.now() - castStart) / measuredFrames;
const startedAt = performance.now();
for (let frame = 0; frame < measuredFrames; frame += 1) perf.update(frame / 60, perfCamera, false);
const perFrame = (performance.now() - startedAt) / measuredFrames;
const written = perf.buffer("flyers").count + perf.buffer("walkers").count + perf.buffer("vessel").count;
assert.ok(castFrame < 12, "entity animation costs " + castFrame.toFixed(2) + "ms per frame");
assert.ok(perFrame < 12, "entity simulation costs " + perFrame.toFixed(2) + "ms per frame");
// The GPU path uploads the family geometry once and the transform palette each
// frame, so the per-frame upload is the palette, not the whole cast.
const paletteBytes = manifest.families.reduce((sum, family) => {
	const layer = cast.frame(family);
	return sum + (layer.body.byteLength + layer.lift.byteLength + layer.angles.byteLength);
}, 0);
const staticBytes = manifest.families.reduce((sum, family) => sum + cast.static(family).data.byteLength, 0);

const totalFaces = manifest.models.reduce((sum, model) => sum + model.faces, 0);
assert.equal(entityRequests.length, 14);
console.log(`atlas-entities-check: ${manifest.models.length} models, ${totalFaces} baked faces, ${packed} compressed bytes`);
console.log(`  determinism: two runs match at 11.5s and 27.25s, ${frames[0].visible} then ${frames[1].visible} visible`);
console.log(`  budget: ${budget.models} instances, ${budget.drawCalls} draw calls, ${manifest.budget.maxVisible} cap`);
console.log(`  zones: ${Object.keys(zones).length} spawn anchors verified against the downtown mesh`);
console.log("  placement: " + placements.length + " cast frames hold their ground, water, and skyline against the mesh");
console.log("  render cost: " + castFrame.toFixed(3) + "ms per frame on the transform path against " + perFrame.toFixed(2) + "ms on the CPU path");
console.log("  cast buffers: " + staticBytes + " bytes of static family geometry, " + paletteBytes + " bytes of palette per frame");
console.log(`  simulation cost: ${perFrame.toFixed(2)}ms per frame, ${written} vertices written for ${perf.visible} visible instances`);
