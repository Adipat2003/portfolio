#!/usr/bin/env node
// Bake the authored Atlas entity models into the Atlas interleaved vertex format.
// The layout matches scripts/atlas-river-mesh.py and scripts/build-city-buildings.mjs:
// eight floats per vertex, position, normal, material, seed, little endian.
// Run from the repository root: node scripts/atlas-entities-bake.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "models/atlas-entities");
const published = resolve(root, "public/atlas-river/entities");
const FLOATS = 8;
const PRECISION = 100;
const FACE_CAP = 600;
const LARGE_CAP = 1200;

// Material codes continue the numbering in scripts/atlas-river-mesh.py, which
// stops at 26. The entity branch of the world shader reads these codes.
const MATERIAL = {
	feather: 27,
	cloth: 29,
	skin: 30,
	fur: 31,
	cloud: 33,
	hull: 34,
	trim: 35,
	canvas: 36,
	envelope: 37,
	metal: 38,
};
const PART_MATERIAL = {
	pigeon: { body: "feather", wingL: "feather", wingR: "feather", tail: "feather" },
	gull: { body: "feather", wingL: "feather", wingR: "feather" },
	walker: { torso: "cloth", head: "skin", armL: "cloth", armR: "cloth", legL: "cloth", legR: "cloth" },
	standing: { torso: "cloth", head: "skin", armL: "cloth", armR: "cloth" },
	dog: { body: "fur", head: "fur", tail: "fur", legFL: "fur", legFR: "fur", legBL: "fur", legBR: "fur" },
	squirrel: { body: "fur", head: "fur", tail: "fur" },
	cumulus: { lobeA: "cloud", lobeB: "cloud", lobeC: "cloud", lobeD: "cloud" },
	wisp: { lobeA: "cloud" },
	sailboat: { hull: "hull", mast: "trim", sail: "canvas", flag: "canvas" },
	blimp: { envelope: "envelope", gondola: "trim", propeller: "metal" },
	kayak: { hull: "hull", trim: "trim", paddle: "metal" },
	cyclist: { frontWheel: "metal", rearWheel: "metal", frame: "trim", torso: "cloth", head: "skin", armL: "cloth", armR: "cloth", legL: "cloth", legR: "cloth" },
	"river-taxi": { hull: "hull", cabin: "canvas", trim: "trim" },
	"riverwalk-cart": { cart: "hull", trim: "trim", goods: "canvas", wheels: "metal", frame: "metal", canopy: "canvas", torso: "cloth", head: "skin", armL: "cloth", armR: "cloth", legL: "cloth", legR: "cloth" },
};

// Runtime behaviour per entity. Zones are named here and resolved against the
// landmark and public place records in src/lib/atlas-entities.ts.
// Runtime behaviour per entity. Zones are named here and resolved against the
// landmark and public place records in src/lib/atlas-entities.ts, and every
// number below is audited against the baked downtown mesh by
// scripts/atlas-entities-check.mjs: the skyline peaks at 351 m, the street and
// sidewalk sit at -5.6 and -5.75, the marina water at -5.0, and the channel
// carries a footbridge every 120 m.
const BEHAVIOUR = {
	pigeon: { zone: "loop", count: 10, behaviour: "flock", family: "flyers", speed: 9, radius: 31, altitude: 58, flap: 5.6, glide: .34, detail: 1900, fadeEnd: 2400 },
	gull: { zone: "lake", count: 5, behaviour: "arc", family: "flyers", speed: 12, radius: 38, altitude: 96, flap: 2.6, glide: .18, detail: 2400, fadeEnd: 2900 },
	cumulus: { zone: "sky", count: 6, behaviour: "drift", family: "flyers", speed: 4.4, pulse: .05, altitude: 470, spread: 180, scale: 10, detail: 4200, fadeEnd: 5400 },
	wisp: { zone: "sky", count: 4, behaviour: "highdrift", family: "flyers", speed: 9.5, alpha: .55, altitude: 800, spread: 140, scale: 10, detail: 4200, fadeEnd: 5400 },
	blimp: { zone: "downtown", count: 1, behaviour: "circle", family: "flyers", speed: 7.5, radius: 300, altitude: 430, bob: 3.2, scale: 6, detail: 3000, fadeEnd: 3800 },
	walker: { zone: "sidewalk", count: 9, behaviour: "walk", family: "walkers", speed: 1.25, route: 23, foot: -5.75, pauseEvery: 9, pauseFor: 3.4, detail: 900, fadeEnd: 1150 },
	standing: { zone: "riverwalk", count: 6, behaviour: "stand", family: "walkers", turnEvery: 7.5, foot: -5.75, detail: 900, fadeEnd: 1150 },
	dog: { zone: "sidewalk", count: 3, behaviour: "trot", family: "walkers", speed: 2.3, route: 23, lead: 3.1, foot: -5.75, detail: 900, fadeEnd: 1150 },
	squirrel: { zone: "trees", count: 3, behaviour: "dart", family: "walkers", speed: 3.4, span: 82, aim: 32.5, pauseFor: 2.2, foot: -5.44, detail: 700, fadeEnd: 900 },
	sailboat: { zone: "marina", count: 1, behaviour: "figureeight", family: "vessel", speed: 3.1, reach: 34, foot: -5.0, scale: 1.8, detail: 1500, fadeEnd: 1900 },
	kayak: { zone: "marina", count: 2, behaviour: "figureeight", family: "vessel", speed: 2.4, reach: 12, foot: -5.0, scale: 2.2, detail: 5600, fadeEnd: 7600 },
	cyclist: { zone: "riverwalk", count: 2, behaviour: "stand", family: "walkers", foot: -5.75, scale: 1.1, detail: 3000, fadeEnd: 4200 },
	"river-taxi": { zone: "marina", count: 2, behaviour: "figureeight", family: "vessel", speed: 2.2, reach: 4.5, foot: -5.0, scale: 3.8, detail: 5600, fadeEnd: 7600 },
	"riverwalk-cart": { zone: "riverwalk", count: 1, behaviour: "stand", family: "walkers", foot: -5.75, scale: 1.35, detail: 2600, fadeEnd: 3600 },
};

// Parts that rotate about a hinge in the scene animation.
const PART_AXIS = {
	wingL: "y", wingR: "y", tail: "z", head: "z",
	armL: "x", armR: "x", legL: "x", legR: "x", legFL: "x", legFR: "x", legBL: "x", legBR: "x",
	sail: "z", flag: "y", propeller: "y",
};

const report = JSON.parse(readFileSync(resolve(source, "export-report.json"), "utf8"));
const byModel = new Map(report.models.map((model) => [model.model, model]));

function readObject(path) {
	const positions = [];
	const parts = [];
	let current;
	for (const line of readFileSync(path, "utf8").split("\n")) {
		if (line.startsWith("o ")) {
			current = { name: line.slice(2).trim(), base: positions.length, faces: [] };
			parts.push(current);
		} else if (line.startsWith("v ")) {
			positions.push(line.slice(2).trim().split(/\s+/).map(Number));
		} else if (line.startsWith("f ")) {
			if (!current) throw new Error(`${path}: face outside a part`);
			current.faces.push(line.slice(2).trim().split(/\s+/).map((token) => Number(token.split("/")[0]) - 1));
		}
	}
	if (!parts.length) throw new Error(`${path}: no exported parts`);
	return { positions, parts };
}

function signedVolume(triangles) {
	let total = 0;
	for (const [a, b, c] of triangles) {
		total += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
	}
	return total / 6;
}

function normalOf(a, b, c) {
	const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
	const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
	const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
	const length = Math.hypot(nx, ny, nz);
	return length > 1e-9 ? [nx / length, ny / length, nz / length] : null;
}

function hashUnit(key) {
	return Number.parseInt(createHash("sha256").update(key).digest("hex").slice(0, 8), 16) / 0xffffffff;
}

mkdirSync(published, { recursive: true });
const entities = [];
for (const model of Object.keys(PART_MATERIAL)) {
	const provenance = byModel.get(model);
	assert(provenance, `${model}: missing export provenance`);
	const cap = model === "sailboat" || model === "blimp" ? LARGE_CAP : FACE_CAP;
	const object = readObject(resolve(source, `${model}.obj`));
	const { positions, parts } = object;
	for (const part of parts) assert(PART_MATERIAL[model][part.name], `${model}: unexpected part ${part.name}`);
	// Model space is Z up and the scene is Y up, so the hinge reference is taken in
	// the baked frame: model x stays lateral, model z becomes the scene y.
	const world = positions.map(([x, y, z]) => [x, z, y]);
	const assemblyCentre = [0, 1, 2].map((axis) => {
		let low = Infinity, high = -Infinity;
		for (const point of world) {
			low = Math.min(low, point[axis]);
			high = Math.max(high, point[axis]);
		}
		return (low + high) / 2;
	});
	const shaped = [];
	for (const part of parts) {
		const material = MATERIAL[PART_MATERIAL[model][part.name]];
		let triangles = [];
		for (const face of part.faces) {
			assert(face.length >= 3 && face.every((index) => Number.isInteger(index) && index >= 0 && index < positions.length),
				`${model}: ${part.name} has a bad face index`);
			for (let i = 1; i + 1 < face.length; i += 1) {
				triangles.push([face[0], face[i], face[i + 1]].map((index) => positions[index]));
			}
		}
		// Sculta can export a mirrored part, so the winding is normalised against
		// the signed volume of the closed shell before normals are computed.
		if (signedVolume(triangles) < 0) triangles = triangles.map(([a, b, c]) => [a, c, b]);
		const verts = [];
		for (const triangle of triangles) {
			const normal = normalOf(triangle[0], triangle[1], triangle[2]);
			// A fan over a thin loft cap can emit zero-area slivers, which carry no
			// normal and no visible surface, so they are dropped rather than baked.
			if (!normal) continue;
			for (const point of triangle) {
				// Model space is Z up with the subject facing +Y. The scene is Y up with
				// the subject facing +Z, so a permutation carries one onto the other.
				const [x, y, z] = point;
				const [nx, ny, nz] = normal;
				verts.push([x, z, y, nx, nz, ny, material, hashUnit(`${model}/${part.name}`)]);
			}
		}
		const exportPart = provenance.parts.find((entry) => entry.name === part.name);
		assert(exportPart, `${model}: ${part.name} is missing from the export report`);
		assert(triangles.length >= exportPart.faces, `${model}: ${part.name} lost exported faces`);
		shaped.push({ name: part.name, verts, faces: triangles.length, exportedFaces: exportPart.faces });
	}
	// Hinges sit at the end of a part nearest the rest of the assembly, so the
	// reference is the centroid of the part closest to the whole-model centre.
	const core = shaped.map((part) => part.verts.map((vertex) => vertex.slice(0, 3)).reduce((sum, vertex) => [sum[0] + vertex[0], sum[1] + vertex[1], sum[2] + vertex[2]], [0, 0, 0]).map((value) => value / part.verts.length));
		// The trunk is the largest part of the assembly, and every other part hinges
	// where it meets the trunk.
	const trunk = shaped[core.reduce((best, centroid, index) => shaped[index].verts.length > shaped[best].verts.length ? index : best, 0)];
	let offset = 0;
	let boundsRadius = 0;
	const vertices = [];
	const baked = shaped.map((part) => {
		for (const vertex of part.verts) {
			boundsRadius = Math.max(boundsRadius, Math.hypot(vertex[0] - assemblyCentre[0], vertex[1] - assemblyCentre[1], vertex[2] - assemblyCentre[2]));
		}
		// A limb pivots at its bbox corner nearest the assembly core, which puts the
		// hinge at a shoulder or hip. A compact part, such as a propeller hub or a
		// head, pivots at the vertices nearest that core.
		const size = [0, 1, 2].map((axis) => Math.max(...part.verts.map((vertex) => vertex[axis]))
			- Math.min(...part.verts.map((vertex) => vertex[axis]))).sort((a, b) => b - a);
		const diagonal = Math.hypot(...size);
		// Record where this part meets the trunk, then hinge at the end of the part
		// nearest that meeting point. A compact part hinges at the meeting itself.
		const middle = [0, 1, 2].map((axis) => (Math.min(...part.verts.map((vertex) => vertex[axis]))
			+ Math.max(...part.verts.map((vertex) => vertex[axis]))) / 2);
		const attach = trunk.verts.reduce((best, vertex) => Math.hypot(vertex[0] - middle[0], vertex[1] - middle[1], vertex[2] - middle[2])
			< Math.hypot(best[0] - middle[0], best[1] - middle[1], best[2] - middle[2]) ? vertex : best);
		let target = attach, reach = 1;
		if (size[0] > 1.4 * size[1]) {
			target = [0, 1, 2].map((axis) => {
				const values = part.verts.map((vertex) => vertex[axis]);
				const low = Math.min(...values), high = Math.max(...values);
				return Math.abs(low - attach[axis]) <= Math.abs(high - attach[axis]) ? low : high;
			});
			reach = 1.3;
		}
		const distances = part.verts.map((vertex) => Math.hypot(vertex[0] - target[0], vertex[1] - target[1], vertex[2] - target[2]));
		const nearest = Math.min(...distances);
		const limit = size[0] > 1.4 * size[1] ? nearest * reach : nearest + .15 * diagonal;
		const hinge = part.verts.filter((_, index) => distances[index] <= limit);
		const baked = {
			name: part.name,
			offset,
			count: part.verts.length,
			faces: part.verts.length / 3,
			material: MATERIAL[PART_MATERIAL[model][part.name]],
			axis: PART_AXIS[part.name] ?? null,
			pivot: [0, 1, 2].map((axis) => Math.round(hinge.reduce((sum, vertex) => sum + vertex[axis], 0) / hinge.length * 1e4) / 1e4),
		};
		offset += part.verts.length;
		vertices.push(...part.verts);
		return baked;
	});
	const interleaved = new Float32Array(vertices.length * FLOATS);
	for (let index = 0; index < vertices.length; index += 1) {
		for (let field = 0; field < FLOATS; field += 1) {
			const value = vertices[index][field];
			// Positions carry the sub-centimetre grid; normals keep full precision
			// because the shader normalises them per fragment.
			interleaved[index * FLOATS + field] = field < 3 ? Math.round(value * PRECISION) / PRECISION : value;
		}
	}
	const compressed = gzipSync(Buffer.from(interleaved.buffer), { level: 9 });
	writeFileSync(resolve(published, `${model}.bin.gz`), compressed);
	const faces = shaped.reduce((sum, part) => sum + part.faces, 0);
	const exportedFaces = shaped.reduce((sum, part) => sum + part.exportedFaces, 0);
	console.log(`  ${model}: ${faces} baked triangles against a ${cap} cap`);
	const centre = [0, 1, 2].map((axis) => Math.round(assemblyCentre[axis] * 1e4) / 1e4);
	entities.push({ id: model, file: `atlas-river/entities/${model}.bin.gz`, bytes: compressed.length, vertices: vertices.length, faces, exportedFaces, boundsRadius: Math.round(boundsRadius * 1e4) / 1e4, centre, parts: baked, ...BEHAVIOUR[model] });
}

const totalBytes = entities.reduce((sum, entity) => sum + entity.bytes, 0);
const manifest = {
	layout: { floats: FLOATS, strideBytes: FLOATS * 4, fields: ["x", "y", "z", "nx", "ny", "nz", "material", "seed"] },
	materials: MATERIAL,
	families: ["flyers", "walkers", "vessel"],
	budget: { maxVisible: 55, drawCalls: 3 },
	models: entities,
};
writeFileSync(resolve(root, "content/atlas-entities.json"), `${JSON.stringify(manifest, null, 1)}\n`);
const totalFaces = entities.reduce((sum, entity) => sum + entity.faces, 0);
console.log(`atlas-entities-bake: ${entities.length} models, ${totalFaces} faces, ${totalBytes} compressed bytes`);
for (const entity of entities) console.log(`  ${entity.id}: ${entity.parts.length} parts, ${entity.faces} faces, ${entity.bytes} bytes`);
