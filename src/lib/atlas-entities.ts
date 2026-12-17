import manifest from "../../content/atlas-entities.json" with { type: "json" };
import { riverLandmarks } from "../content/river-landmarks";
import { publicPlaces } from "../content/public-places";
import { riverPointFromCoordinate } from "./atlas-geo";

export type EntityVector = readonly [number, number, number];
export type EntityFamily = "flyers" | "walkers" | "vessel";

type Axis = "x" | "y" | "z" | null;
type ManifestPart = { name: string; offset: number; count: number; faces: number; axis: Axis; pivot: number[] };
type ManifestModel = {
	id: string;
	file: string;
	bytes: number;
	vertices: number;
	faces: number;
	exportedFaces: number;
	boundsRadius: number;
	centre: number[];
	parts: ManifestPart[];
	family: EntityFamily;
	zone: string;
	count: number;
	behaviour: string;
	detail: number;
	fadeEnd: number;
	speed?: number;
	radius?: number;
	altitude?: number;
	spread?: number;
	scale?: number;
	foot?: number;
	flap?: number;
	glide?: number;
	pulse?: number;
	alpha?: number;
	bob?: number;
	route?: number;
	pauseEvery?: number;
	pauseFor?: number;
	lead?: number;
	span?: number;
	aim?: number;
	turnEvery?: number;
	reach?: number;
};

const MODELS = (manifest as unknown as { models: ManifestModel[] }).models;
const FAMILIES = (manifest as unknown as { families: EntityFamily[] }).families;
const MAX_VISIBLE = (manifest as unknown as { budget: { maxVisible: number; drawCalls: number } }).budget.maxVisible;
const FLOATS = (manifest as unknown as { layout: { floats: number } }).layout.floats;

// The GPU path carries the part hinge beside the baked vertex, so the static
// layer holds thirteen floats per vertex against the eight that are published.
const GPU_FLOATS = FLOATS + 5;
/** Byte stride of the static family layer, which the renderer binds per vertex. */
export const ENTITY_STRIDE = GPU_FLOATS * 4;
/** The widest part tree and the largest family, which size the shader palette. */
const PART_COUNT = Math.max(...MODELS.map((entry) => entry.parts.length));
const SEAT_COUNT = Math.max(...FAMILIES.map((family) =>
	MODELS.filter((entry) => entry.family === family).reduce((sum, entry) => sum + entry.count, 0)));
export const ENTITY_CAST = { cast: SEAT_COUNT, slots: SEAT_COUNT * PART_COUNT, parts: PART_COUNT };
// A culled instance collapses to one point far below the scene, so a whole family
// still draws in one call without painting anything invisible.
const CULL_DEPTH = -1000000;

type Vec = readonly [number, number, number];

/** The camera and wind slice the simulation needs, read from riverCamera() each frame. */
export type EntityCamera = { eye: Vec; center: readonly [number, number]; distance: number; wind: readonly [number, number] };

export type EntityMesh = { id: string; vertices: Float32Array };

type LoadedModel = { entry: ManifestModel; vertices: Float32Array; partIndex: Map<string, number>; foot: number };
type Instance = {
	model: LoadedModel;
	family: EntityFamily;
	slot: number;
	zone: { x: number; z: number };
	phase: number;
	seat: number;
	home: number;
	x: number;
	y: number;
	z: number;
	heading: number;
	bank: number;
	scale: number;
	fade: number;
	angles: number[];
	// Walkers carry their own pause state so a freeze holds position.
	held: number;
	marked: number;
};
type FamilyPose = { body: Float32Array; lift: Float32Array; angles: Float32Array; visible: number };
type StaticLayer = { data: Float32Array; vertices: number; instances: number; parts: number };

// Spawn zones are anchored to the landmark and public place records the Atlas
// already ships, then offset onto the sidewalk, bank, or water channel that the
// baked downtown mesh carries there.
const MARINA = riverLandmarks.marina.target;
const TRADE = riverLandmarks.trade.target;
const WILLIS = riverLandmarks.willis.target;
const lakePlace = publicPlaces.places.find((place) => place.id === "roberts-pizza")!;
const LAKE = riverPointFromCoordinate({ longitude: lakePlace.lon, latitude: lakePlace.lat });

// The downtown detail scene spans x -1380..1460 by z -1470..1580, which is the
// bounds the baked riverfront mesh carries, so the cloud spread wraps just past
// the edges and nothing pops into view.
const SKY_EAST = 40;
const SKY_SOUTH = 55;
const SKY_HALF_EAST = 1420 + 300;
const SKY_HALF_SOUTH = 1525 + 300;

const ZONES: Record<string, { x: number; z: number; label: string }> = {
	loop: { x: WILLIS[0], z: WILLIS[2], label: "Willis Tower landmark record" },
	sidewalk: { x: TRADE[0] + 10, z: TRADE[2] - 10, label: "Chicago Board of Trade landmark record, offset onto the Board of Trade sidewalk" },
	riverwalk: { x: MARINA[0] - 306, z: MARINA[2] + 135, label: "Marina City landmark record, offset to the riverwalk along the marina channel's south bank" },
	lake: { x: LAKE[0] + 13, z: LAKE[1] + 301, label: "Streeterville public place record, offset onto the lake channel at the river mouth" },
	marina: { x: MARINA[0] - 126, z: MARINA[2] + 65, label: "Marina City landmark record, offset onto the marina channel between its bridges" },
	downtown: { x: TRADE[0], z: TRADE[2], label: "Chicago Board of Trade landmark record" },
	sky: { x: SKY_EAST, z: SKY_SOUTH, label: "downtown scene centre from the riverfront mesh bounds" },
	trees: { x: MARINA[0] - 217, z: MARINA[2] + 113, label: "Marina City landmark record, offset onto the riverside trees on the channel's south bank" },
};

function mulberry(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = state;
		value = Math.imul(value ^ (value >>> 15), value | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
	};

}

function hashSeed(key: string) {
	let hash = 2166136261;
	for (let i = 0; i < key.length; i += 1) {
		hash ^= key.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return hash >>> 0;
}

const smoothstep = (from: number, to: number, value: number) => {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;
const wrap = (value: number, span: number) => ((value % span) + span) % span;
// The renderer reports the wind direction the sky and water already use, so the
// clouds follow the same line. A still day drifts east and the normalised vector
// keeps the wrap span stable.
const windUnit = (wind: readonly [number, number] | undefined): readonly [number, number] => {
	const magnitude = Math.hypot(wind ? wind[0] : 1, wind ? wind[1] : 0);
	if (!wind || !Number.isFinite(magnitude) || magnitude < .0001) return [1, 0];
	return [wind[0] / magnitude, wind[1] / magnitude];
};

export type EntityFrame = { visible: number; models: number; drawCalls: number };

/**
 * Seeded deterministic simulation of the Atlas living entities. The same seed and
 * the same time produce the same pose, so checks can compare two runs.
 */
export function createEntityEngine(meshes: readonly EntityMesh[], seed = 20261213) {
	const byId = new Map(meshes.map((mesh) => [mesh.id, mesh]));
	const loaded: LoadedModel[] = [];
	for (const entry of MODELS) {
		const mesh = byId.get(entry.id);
		if (!mesh) continue;
		if (mesh.vertices.length !== entry.vertices * FLOATS) throw new Error(entry.id + ": baked buffer does not match the manifest");
		// The manifest records the level the model's lowest vertex stands on, and
		// the origin offset follows from the world scale that rests on it.
		let low = Infinity;
		for (let vertex = 0; vertex < entry.vertices; vertex += 1) {
			low = Math.min(low, mesh.vertices[vertex * FLOATS + 1]);
		}
		const scaledBase = entry.centre[1] + (low - entry.centre[1]) * (entry.scale ?? 1);
		loaded.push({
			entry,
			vertices: mesh.vertices,
			partIndex: new Map(entry.parts.map((part, index) => [part.name, index])),
			foot: (entry.foot ?? 0) - scaledBase,
		});
	}
	// The CPU path keeps the transformed cast in one contiguous buffer per family,
	// which the renderer falls back to when the GPU path cannot run.
	const families = new Map<EntityFamily, { data: Float32Array; count: number }>();
	// The GPU path uploads the family geometry once and moves the instances by
	// transform alone, so its static layer carries every instance of every model.
	const staticLayers = new Map<EntityFamily, StaticLayer>();
	const poses = new Map<EntityFamily, FamilyPose>();
	const familyParts = new Map<EntityFamily, number>();
	const instances: Instance[] = [];
	for (const family of FAMILIES) {
		let capacity = 0;
		for (const model of loaded) {
			if (model.entry.family !== family) continue;
			capacity += model.entry.count * model.entry.vertices;
		}
		families.set(family, { data: new Float32Array(capacity * FLOATS), count: 0 });
		// The whole family draws in one call, so the static layer, the instance
		// count, and the widest part tree all come from the loaded models.
		let vertices = 0, seats = 0, parts = 0;
		for (const model of loaded) {
			if (model.entry.family !== family) continue;
			vertices += model.entry.count * model.entry.vertices;
			seats += model.entry.count;
			parts = Math.max(parts, model.entry.parts.length);
		}
		const data = new Float32Array(vertices * GPU_FLOATS);
		let cursor = 0, seatAt = 0;
		for (const model of loaded) {
			if (model.entry.family !== family) continue;
			const random = mulberry(hashSeed(model.entry.id + "/" + seed));
			const zone = ZONES[model.entry.zone];
			if (!zone) throw new Error(model.entry.id + ": unknown spawn zone " + model.entry.zone);
			const [centreX, centreY, centreZ] = model.entry.centre;
			for (let index = 0; index < model.entry.count; index += 1) {
				const phase = random(), seat = random(), home = random();
				instances.push({
					model,
					family,
						slot: seatAt,
					zone,
					phase,
					seat,
					home,
					x: zone.x, y: 0, z: zone.z,
					heading: 0, bank: 0, scale: 1, fade: 1,
					angles: model.entry.parts.map(() => 0),
					held: 0,
					marked: 0,
				});
				// One instance slot carries the part hinge beside its own share of
				// the family geometry, so a single draw call covers the whole cast.
				for (let part = 0; part < model.entry.parts.length; part += 1) {
					const meta = model.entry.parts[part];
					const axis = meta.axis === null ? 3 : meta.axis === "x" ? 0 : meta.axis === "y" ? 1 : 2;
					for (let vertex = 0; vertex < meta.count; vertex += 1) {
						const source = (meta.offset + vertex) * FLOATS, target = cursor * GPU_FLOATS;
						// Positions sit relative to the model centre so a world scale
						// stretches the assembly about itself, and the hinge pivots
						// ride out with them.
						data[target] = model.vertices[source] - centreX;
						data[target + 1] = model.vertices[source + 1] - centreY;
						data[target + 2] = model.vertices[source + 2] - centreZ;
						data[target + 3] = model.vertices[source + 3];
						data[target + 4] = model.vertices[source + 4];
						data[target + 5] = model.vertices[source + 5];
						data[target + 6] = model.vertices[source + 6];
						data[target + 7] = model.vertices[source + 7];
						data[target + 8] = meta.pivot[0] - centreX;
						data[target + 9] = meta.pivot[1] - centreY;
						data[target + 10] = meta.pivot[2] - centreZ;
						data[target + 11] = seatAt * parts + part;
						data[target + 12] = axis;
						cursor += 1;
					}
				}
				seatAt += 1;
			}
		}
		const tiled = vertices;
		if (cursor !== tiled) throw new Error(family + ": static layer does not tile the family geometry");
		staticLayers.set(family, { data, vertices, instances: seats, parts });
		familyParts.set(family, parts);
		poses.set(family, {
			body: new Float32Array(seats * 4),
			lift: new Float32Array(seats * 4),
			angles: new Float32Array(seats * parts * 2),
			visible: 0,
		});
	}
	let visibleCount = 0;

	function pose(instance: Instance, time: number, camera: EntityCamera, live: boolean) {
		const entry = instance.model.entry;
		const set = (name: string, value: number) => {
			const index = instance.model.partIndex.get(name);
			if (index !== undefined) instance.angles[index] = value;
		};
		const swing = (rate: number, amplitude: number) => Math.sin(time * rate + instance.phase * TAU) * amplitude;
		instance.fade = 1;
		const foot = instance.model.foot;
		const wind = windUnit(camera.wind);
		switch (entry.behaviour) {
			case "flock": {
				const radius = entry.radius! * (.55 + instance.seat * .9);
				const loop = time * entry.speed! / radius + instance.phase * TAU;
				const glide = Math.sin(time * .21 + instance.phase * 9) > .55;
				instance.x = instance.zone.x + Math.sin(loop) * radius;
				instance.z = instance.zone.z + Math.cos(loop) * radius;
				instance.y = entry.altitude! + instance.home * 26;
				instance.heading = Math.atan2(Math.cos(loop), -Math.sin(loop));
				instance.bank = Math.cos(loop) * .18;
				const beat = glide ? .12 : 1;
				const flap = swing(entry.flap!, .95 * beat);
				set("wingL", flap);
				set("wingR", -flap);
				set("tail", Math.sin(time * 1.4 + instance.phase * TAU) * .12);
				break;
			}
			case "arc": {
				const radius = entry.radius! * (.7 + instance.seat * .6);
				const loop = time * entry.speed! / radius + instance.phase * TAU;
				instance.x = instance.zone.x + Math.sin(loop) * radius * 1.45;
				instance.z = instance.zone.z + Math.cos(loop) * radius * .55;
				instance.y = entry.altitude! + instance.home * 18;
				instance.heading = Math.atan2(Math.cos(loop) * 1.45, -Math.sin(loop) * .55);
				instance.bank = Math.cos(loop) * .12;
				const flap = swing(entry.flap!, .62);
				set("wingL", flap);
				set("wingR", -flap);
				break;
			}
			case "drift":
			case "highdrift": {
				// Clouds spread across the whole scene and wrap on the wind line, so
				// the arc they travel never lets one pop in or out at the scene edge.
				const half = Math.abs(wind[0]) * SKY_HALF_EAST + Math.abs(wind[1]) * SKY_HALF_SOUTH;
				const span = half * 2;
				const along = wrap(time * entry.speed! + instance.home * span, span) - half;
				const across = Math.abs(-wind[1]) * SKY_HALF_EAST + Math.abs(wind[0]) * SKY_HALF_SOUTH;
				const cross = (instance.seat - .5) * across * 2;
				instance.x = SKY_EAST + wind[0] * along - wind[1] * cross;
				instance.z = SKY_SOUTH + wind[1] * along + wind[0] * cross;
				instance.y = foot + entry.altitude! + instance.home * (entry.spread ?? 0);
				instance.scale = 1 + swing(.09, entry.pulse ?? .04);
				instance.heading = swing(.05, .12);
				instance.fade = entry.alpha ?? 1;
				break;
			}
			case "circle": {
				const radius = entry.radius!;
				const loop = time * entry.speed! / radius + instance.phase * TAU;
				instance.x = instance.zone.x + Math.sin(loop) * radius;
				instance.z = instance.zone.z + Math.cos(loop) * radius;
				instance.y = entry.altitude! + Math.sin(time * .18 + instance.phase * TAU) * (entry.bob ?? 2);
				instance.heading = Math.atan2(Math.cos(loop), -Math.sin(loop));
				instance.bank = Math.cos(loop) * .06;
				set("propeller", time * 2.6);
				break;
			}
			case "walk": {
				const perimeter = TAU * entry.route!;
				// Idle pauses hold the walker in place instead of sliding it backwards.
				const paused = Math.sin(time * .5 + instance.phase * TAU) > .72;
				if (live) instance.held += paused ? time - instance.marked : 0;
				instance.marked = live ? time : instance.marked;
				const stride = (time - instance.held) * entry.speed! / perimeter * TAU + instance.phase * TAU;
				const radius = entry.route! * (1 + instance.home * .12);
				instance.x = instance.zone.x + Math.sin(stride) * radius;
				instance.z = instance.zone.z + Math.cos(stride) * radius;
				instance.heading = Math.atan2(Math.cos(stride), -Math.sin(stride));
				const gait = paused ? 0 : Math.sin(stride * 2 + instance.phase * TAU);
				set("legL", gait * .5);
				set("legR", -gait * .5);
				set("armL", -gait * .38);
				set("armR", gait * .38);
				set("head", Math.sin(time * .5 + instance.phase * TAU) * .1);
				instance.y = foot + (paused ? 0 : Math.max(0, Math.cos(stride * 2 + instance.phase * TAU)) * .05);
				break;
			}
			case "trot": {
				const perimeter = TAU * entry.route!;
				const stride = time * entry.speed! / perimeter * TAU - entry.lead! / perimeter * TAU + instance.phase * TAU;
				const radius = entry.route! * (1 + instance.home * .12);
				instance.x = instance.zone.x + Math.sin(stride) * radius;
				instance.z = instance.zone.z + Math.cos(stride) * radius;
				instance.heading = Math.atan2(Math.cos(stride), -Math.sin(stride));
				const beat = Math.sin(stride * 4);
				set("legFL", beat * .58);
				set("legFR", -beat * .58);
				set("legBL", -beat * .58);
				set("legBR", beat * .58);
				set("tail", Math.sin(time * 9 + instance.phase * TAU) * .38);
				set("head", Math.sin(time * 1.7 + instance.phase * TAU) * .16);
				instance.y = foot + Math.abs(Math.sin(stride * 4)) * .035;
				break;
			}
			case "stand": {
				const turn = Math.sin(time * .4 + instance.phase * TAU);
				instance.x = instance.zone.x + instance.seat * 40 - 20;
				instance.z = instance.zone.z + instance.home * 40 - 20;
				instance.heading = Math.atan2(instance.zone.x - instance.x, instance.zone.z - instance.z);
				instance.bank = turn * .02;
				set("head", turn * .5);
				set("armL", Math.sin(time * .6 + instance.phase * TAU) * .07);
				set("armR", Math.sin(time * .6 + instance.phase * TAU + 1) * .07);
				instance.y = foot;
				break;
			}
			case "dart": {
				const span = entry.span!;
				const aim = (entry.aim ?? 0) * Math.PI / 180;
				const cycle = (span * 2) / entry.speed! + entry.pauseFor! * 2;
				const clock = ((time + instance.home * cycle) % cycle + cycle) % cycle;
				const leg = cycle / 4;
				const near = { x: instance.zone.x + instance.seat * 12 - 6, z: instance.zone.z + instance.home * 12 - 6 };
				const far = {
					x: near.x + Math.sin(aim) * span,
					z: near.z + Math.cos(aim) * span,
				};
				const eased = clock < leg ? smoothstep(0, 1, clock / leg)
					: clock < leg * 2 ? 1
					: clock < leg * 3 ? 1 - smoothstep(0, 1, (clock - leg * 2) / leg)
					: 0;
				instance.x = near.x + (far.x - near.x) * eased;
				instance.z = near.z + (far.z - near.z) * eased;
				instance.heading = aim;
				instance.y = foot + Math.sin(eased * Math.PI) * .12;
				set("tail", Math.sin(time * 7 + instance.phase * TAU) * .3);
				set("head", Math.sin(time * 12 + instance.phase * TAU) * .2);
				break;
			}
			case "figureeight": {
				const reach = entry.reach!;
				const loop = time * entry.speed! / reach;
				const across = Math.cos(loop) * reach * .78;
				const along = Math.cos(loop * 2) * reach * .42;
				instance.x = instance.zone.x + Math.sin(loop) * reach * .78;
				instance.z = instance.zone.z + Math.sin(loop * 2) * reach * .42;
				instance.y = foot + Math.sin(time * .6 + instance.phase * TAU) * .12;
				instance.heading = Math.atan2(across, along);
				instance.bank = Math.cos(loop * 2) * .07;
				set("sail", Math.cos(loop) * .22);
				set("flag", Math.sin(time * 1.1) * .12);
				break;
			}
			default:
				throw new Error(entry.id + ": unsupported behaviour " + entry.behaviour);
		}
		// The birds, people, and animals keep their authored size, while the boats
		// and clouds take a world scale that reads at the city scale.
		instance.scale = (entry.scale ?? 1) * instance.scale;
	}

	function writeInstance(target: Float32Array, cursor: number, instance: Instance, fade: number) {
		const { entry, vertices } = instance.model;
		const [centreX, centreY, centreZ] = entry.centre;
		const headingCos = Math.cos(instance.heading), headingSin = Math.sin(instance.heading);
		const bankCos = Math.cos(instance.bank), bankSin = Math.sin(instance.bank);
		for (let part = 0; part < entry.parts.length; part += 1) {
			const meta = entry.parts[part];
			const [px, py, pz] = meta.pivot;
			const axis = meta.axis;
			const spin = axis ? instance.angles[part] : 0;
			const spinCos = Math.cos(spin), spinSin = Math.sin(spin);
			const begin = meta.offset * FLOATS, end = (meta.offset + meta.count) * FLOATS;
			for (let index = begin; index < end; index += FLOATS) {
				let lx = vertices[index] - px, ly = vertices[index + 1] - py, lz = vertices[index + 2] - pz;
				let nx = vertices[index + 3], ny = vertices[index + 4], nz = vertices[index + 5];
				if (axis === "x") {
					const ry = ly * spinCos - lz * spinSin, rz = ly * spinSin + lz * spinCos;
					ly = ry; lz = rz;
					const normalY = ny * spinCos - nz * spinSin, normalZ = ny * spinSin + nz * spinCos;
					ny = normalY; nz = normalZ;
				} else if (axis === "y") {
					const rx = lx * spinCos + lz * spinSin, rz = -lx * spinSin + lz * spinCos;
					lx = rx; lz = rz;
					const normalX = nx * spinCos + nz * spinSin, normalZ = -nx * spinSin + nz * spinCos;
					nx = normalX; nz = normalZ;
				} else if (axis === "z") {
					const rx = lx * spinCos - ly * spinSin, ry = lx * spinSin + ly * spinCos;
					lx = rx; ly = ry;
					const normalX = nx * spinCos - ny * spinSin, normalY = nx * spinSin + ny * spinCos;
					nx = normalX; ny = normalY;
				}
				// A world scale stretches the hinge about the model centre, so the pivot
				// rides out with the assembly rather than growing about itself.
				lx = (lx + px - centreX) * instance.scale + centreX;
				ly = (ly + py - centreY) * instance.scale + centreY;
				lz = (lz + pz - centreZ) * instance.scale + centreZ;
				const rollX = lx * bankCos + lz * bankSin, rollZ = -lx * bankSin + lz * bankCos;
				const rollNX = nx * bankCos + nz * bankSin, rollNZ = -nx * bankSin + nz * bankCos;
				// The family cursor is the first float of this instance, and each part
				// keeps its place in the contiguously baked model.
				const out = cursor + index;
				target[out] = rollX * headingCos + rollZ * headingSin + instance.x;
				target[out + 1] = ly + instance.y;
				target[out + 2] = -rollX * headingSin + rollZ * headingCos + instance.z;
				const squared = rollNX * rollNX + ny * ny + rollNZ * rollNZ;
				const invLength = 1 / (Math.sqrt(squared) || 1);
				target[out + 3] = rollNX * invLength;
				target[out + 4] = ny * invLength;
				target[out + 5] = rollNZ * invLength;
				// The material code keeps its part number and the fraction carries the
				// distance fade, so the entity dissolves into the haze at range. The
				// full-visibility fade stays under one to never roll the material over.
				target[out + 6] = vertices[index + 6] + fade * .999;
				target[out + 7] = vertices[index + 7];
			}
		}
	}

	// The cast path poses the instances and fills the palette; the CPU path also
	// writes every vertex into its family buffer for the fallback renderer.
	const update = (time: number, camera: EntityCamera, reducedMotion = false, vertices = true) => {
		for (const family of families.values()) family.count = 0;
		for (const frame of poses.values()) frame.visible = 0;
		visibleCount = 0;
		for (const instance of instances) {
			const entry = instance.model.entry;
			pose(instance, reducedMotion ? 0 : time, camera, !reducedMotion);
			const range = Math.hypot(camera.eye[0] - instance.x, camera.eye[2] - instance.z);
			const fade = (1 - smoothstep(entry.detail, entry.fadeEnd, range)) * instance.fade;
			const alive = fade > .002 && visibleCount < MAX_VISIBLE;
			const family = families.get(instance.family)!;
			const frame = poses.get(instance.family)!;
			const partCount = familyParts.get(instance.family)!;
			if (alive) {
				visibleCount += 1;
				frame.visible += 1;
				if (vertices) {
					writeInstance(family.data, family.count * FLOATS, instance, fade);
					family.count += entry.vertices;
				}
				const [centreX, centreY, centreZ] = entry.centre;
				// Bank and heading are both turns about the vertical, so their composite
				// is one turn the GPU applies to every vertex at once.
				const bankCos = Math.cos(instance.bank), bankSin = Math.sin(instance.bank);
				const headingCos = Math.cos(instance.heading), headingSin = Math.sin(instance.heading);
				const turnX = headingCos * bankCos - headingSin * bankSin;
				const turnZ = headingCos * bankSin + headingSin * bankCos;
				frame.body[instance.slot * 4] = turnX;
				frame.body[instance.slot * 4 + 1] = turnZ;
				// The static layer carries geometry relative to the model centre, so the
				// translation rides the centre back through the same turn.
				frame.body[instance.slot * 4 + 2] = instance.x + centreX * turnX + centreZ * turnZ;
				frame.body[instance.slot * 4 + 3] = instance.z - centreX * turnZ + centreZ * turnX;
				frame.lift[instance.slot * 4] = instance.y + centreY;
				frame.lift[instance.slot * 4 + 1] = instance.scale;
				frame.lift[instance.slot * 4 + 2] = fade;
				for (let part = 0; part < entry.parts.length; part += 1) {
					frame.angles[(instance.slot * partCount + part) * 2] = Math.cos(instance.angles[part]);
					frame.angles[(instance.slot * partCount + part) * 2 + 1] = Math.sin(instance.angles[part]);
				}
			} else {
				// A culled instance collapses to one degenerate point below the scene,
				// which leaves no fragment and no depth write behind.
				frame.body[instance.slot * 4] = 1;
				frame.body[instance.slot * 4 + 1] = 0;
				frame.body[instance.slot * 4 + 2] = 0;
				frame.body[instance.slot * 4 + 3] = 0;
				frame.lift[instance.slot * 4] = CULL_DEPTH;
				frame.lift[instance.slot * 4 + 1] = 0;
				frame.lift[instance.slot * 4 + 2] = 0;
			}
		}
	};
	return {
		/** The renderer path: pose the cast by transform alone, no vertex writes. */
		cast: (time: number, camera: EntityCamera, reducedMotion = false) => update(time, camera, reducedMotion, false),
		update,
		buffer(family: EntityFamily) {
			return families.get(family)!;
		},
		/** The static family geometry the GPU path uploads once, with its slot layout. */
		static(family: EntityFamily) {
			return staticLayers.get(family)!;
		},
		/** The per-frame instance transforms behind the GPU path. */
		frame(family: EntityFamily) {
			return poses.get(family)!;
		},
		parts(family: EntityFamily) {
			return familyParts.get(family)!;
		},
		get visible() { return visibleCount; },
		get models() { return instances.length; },
		/** One draw call per family that has instances on screen. */
		get drawCalls() { return [...poses.values()].filter((frame) => frame.visible > 0).length; },
		zones: ZONES,
	};
}

export type EntityEngine = ReturnType<typeof createEntityEngine>;

/** The gzipped buffers to fetch before the cast can render. */
export const entityRequests = MODELS.map((entry) => ({
	id: entry.id,
	url: "/portfolio/" + entry.file,
	vertices: entry.vertices,
	bytes: entry.bytes,
}));
export type EntityZone = typeof ZONES;
