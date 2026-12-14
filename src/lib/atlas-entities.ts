import manifest from "../../content/atlas-entities.json" with { type: "json" };
import { riverLandmarks } from "../content/river-landmarks";
import { publicPlaces } from "../content/public-places";
import { riverPointFromCoordinate } from "./atlas-geo";

export type EntityVector = readonly [number, number, number];
export type EntityFamily = "flyers" | "walkers" | "vessel";

type Axis = "x" | "y" | "z";
type ManifestPart = { name: string; offset: number; count: number; faces: number; axis: Axis | null; pivot: number[] };
type ManifestModel = {
	id: string;
	file: string;
	bytes: number;
	vertices: number;
	faces: number;
	exportedFaces: number;
	boundsRadius: number;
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
	turnEvery?: number;
	reach?: number;
};

const MODELS = (manifest as unknown as { models: ManifestModel[] }).models;
const FAMILIES = (manifest as unknown as { families: EntityFamily[] }).families;
const MAX_VISIBLE = (manifest as unknown as { budget: { maxVisible: number; drawCalls: number } }).budget.maxVisible;
const FLOATS = (manifest as unknown as { layout: { floats: number } }).layout.floats;

type Vec = readonly [number, number, number];

/** The camera slice the simulation needs, read from riverCamera() each frame. */
export type EntityCamera = { eye: Vec; center: readonly [number, number]; distance: number };

export type EntityMesh = { id: string; vertices: Float32Array };

type LoadedModel = { entry: ManifestModel; vertices: Float32Array; partIndex: Map<string, number> };

// Spawn zones are anchored to the landmark and public place records the Atlas
// already ships, then offset onto the sidewalk, bank, or water channel that the
// baked downtown mesh carries there.
const MARINA = riverLandmarks.marina.target;
const TRADE = riverLandmarks.trade.target;
const WILLIS = riverLandmarks.willis.target;
const lakePlace = publicPlaces.places.find((place) => place.id === "roberts-pizza")!;
const LAKE = riverPointFromCoordinate({ longitude: lakePlace.lon, latitude: lakePlace.lat });

const ZONES: Record<string, { x: number; z: number; label: string }> = {
	loop: { x: WILLIS[0], z: WILLIS[2], label: "Willis Tower landmark record" },
	sidewalk: { x: TRADE[0], z: TRADE[2], label: "Chicago Board of Trade landmark record" },
	riverwalk: { x: MARINA[0] - 56, z: MARINA[2] + 64, label: "Marina City landmark record, offset to the riverwalk" },
	lake: { x: LAKE[0], z: LAKE[1], label: "Streeterville public place record" },
	marina: { x: MARINA[0] - 206, z: MARINA[2] + 65, label: "Marina City landmark record, offset onto the river channel" },
	downtown: { x: TRADE[0], z: TRADE[2], label: "Chicago Board of Trade landmark record" },
	sky: { x: TRADE[0], z: TRADE[2] - 450, label: "Board of Trade landmark record, offset over downtown" },
	trees: { x: MARINA[0] + 170, z: MARINA[2] + 50, label: "Marina City landmark record, offset onto the riverside trees" },
};

type Instance = {
	model: LoadedModel;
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
		if (mesh.vertices.length !== entry.vertices * FLOATS) throw new Error(`${entry.id}: baked buffer does not match the manifest`);
		loaded.push({
			entry,
			vertices: mesh.vertices,
			partIndex: new Map(entry.parts.map((part, index) => [part.name, index])),
		});
	}
	const families = new Map<EntityFamily, { data: Float32Array; count: number }>();
	for (const family of FAMILIES) {
		let capacity = 0;
		for (const model of loaded) {
			if (model.entry.family !== family) continue;
			capacity += model.entry.count * model.entry.vertices;
		}
		families.set(family, { data: new Float32Array(capacity * FLOATS), count: 0 });
	}
	const instances: Instance[] = [];
	for (const model of loaded) {
		const random = mulberry(hashSeed(`${model.entry.id}/${seed}`));
		const zone = ZONES[model.entry.zone];
		if (!zone) throw new Error(`${model.entry.id}: unknown spawn zone ${model.entry.zone}`);
		for (let index = 0; index < model.entry.count; index += 1) {
			instances.push({
				model,
				zone,
				phase: random(),
				seat: random(),
				home: random(),
				x: zone.x, y: 0, z: zone.z,
				heading: 0, bank: 0, scale: 1, fade: 1,
				angles: model.entry.parts.map(() => 0),
					held: 0,
					marked: 0,
			});
		}
	}
	let visibleCount = 0;

	function pose(model: LoadedModel, instance: Instance, time: number, live: boolean) {
		const entry = model.entry;
		const set = (name: string, value: number) => {
			const index = model.partIndex.get(name);
			if (index !== undefined) instance.angles[index] = value;
		};
		const swing = (rate: number, amplitude: number) => Math.sin(time * rate + instance.phase * TAU) * amplitude;
		instance.scale = 1;
		instance.fade = 1;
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
			case "drift": {
				const span = 4200;
				const along = ((time * entry.speed! + instance.home * span) % span + span) % span;
				instance.x = instance.zone.x - span / 2 + along;
				instance.z = instance.zone.z + instance.seat * 260 - 130;
				instance.y = 340 + instance.home * 210;
				instance.scale = 1 + swing(.09, entry.pulse ?? .04);
				instance.heading = swing(.05, .12);
				break;
			}
			case "highdrift": {
				const span = 5200;
					const along = ((time * entry.speed! + instance.home * span) % span + span) % span;
				instance.x = instance.zone.x - span / 2 + along;
				instance.z = instance.zone.z + instance.seat * 420 - 210;
				instance.y = 430 + instance.home * 150;
				instance.fade = entry.alpha ?? .55;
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
				instance.y = paused ? 0 : Math.max(0, Math.cos(stride * 2 + instance.phase * TAU)) * .05;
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
				instance.y = Math.abs(Math.sin(stride * 4)) * .035;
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
				break;
			}
			case "dart": {
				const span = entry.span!;
				const cycle = (span * 2) / entry.speed! + entry.pauseFor! * 2;
				const clock = ((time + instance.home * cycle) % cycle + cycle) % cycle;
				const leg = cycle / 4;
				const near = { x: instance.zone.x + instance.seat * 12 - 6, z: instance.zone.z + instance.home * 12 - 6 };
				const far = { x: near.x + span * (instance.seat > .5 ? 1 : -1), z: near.z + span * .35 };
				const eased = clock < leg ? smoothstep(0, 1, clock / leg)
					: clock < leg * 2 ? 1
					: clock < leg * 3 ? 1 - smoothstep(0, 1, (clock - leg * 2) / leg)
					: 0;
				instance.x = near.x + (far.x - near.x) * eased;
				instance.z = near.z + (far.z - near.z) * eased;
				instance.heading = far.x > near.x ? 0 : Math.PI;
				instance.y = Math.sin(eased * Math.PI) * .12;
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
				instance.y = Math.sin(time * .6 + instance.phase * TAU) * .12;
				instance.heading = Math.atan2(across, along);
				instance.bank = Math.cos(loop * 2) * .07;
				set("sail", Math.cos(loop) * .22);
				set("flag", Math.sin(time * 1.1) * .12);
				break;
			}
			default:
				throw new Error(`${entry.id}: unsupported behaviour ${entry.behaviour}`);
		}
	}

	function writeInstance(target: Float32Array, cursor: number, instance: Instance, fade: number) {
		const { entry, vertices } = instance.model;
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
				lx = lx * instance.scale + px; ly = ly * instance.scale + py; lz = lz * instance.scale + pz;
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

	const update = (time: number, camera: EntityCamera, reducedMotion = false) => {
		for (const family of families.values()) family.count = 0;
		visibleCount = 0;
		for (const instance of instances) {
			const entry = instance.model.entry;
			pose(instance.model, instance, reducedMotion ? 0 : time, !reducedMotion);
			const range = Math.hypot(camera.eye[0] - instance.x, camera.eye[2] - instance.z);
			const fade = (1 - smoothstep(entry.detail, entry.fadeEnd, range)) * instance.fade;
			if (fade <= .002) continue;
			if (visibleCount >= MAX_VISIBLE) break;
			visibleCount += 1;
			const family = families.get(entry.family)!;
				writeInstance(family.data, family.count * FLOATS, instance, fade);
			family.count += entry.vertices;
		}
	};

	return {
		update,
		buffer(family: EntityFamily) {
			return families.get(family)!;
		},
		get visible() { return visibleCount; },
		get models() { return instances.length; },
		get drawCalls() { return [...families.values()].filter((family) => family.count > 0).length; },
		zones: ZONES,
	};
}

export type EntityEngine = ReturnType<typeof createEntityEngine>;

/** The gzipped buffers to fetch before the cast can render. */
export const entityRequests = MODELS.map((entry) => ({
	id: entry.id,
	url: `/portfolio/${entry.file}`,
	vertices: entry.vertices,
	bytes: entry.bytes,
}));
export type EntityZone = typeof ZONES;
