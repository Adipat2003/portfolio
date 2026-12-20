#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// Match the browser bundle's resolution for local TypeScript and the JSON records.
registerHooks({
	resolve(specifier, context, next) {
		if (/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier)) {
			return next(specifier + ".ts", context);
		}
		return next(specifier, context);
	},
	load(url, context, next) {
		if (url.endsWith("/atlas.json")) {
			return { format: "module", source: "export default " + readFileSync(new URL(url), "utf8"), shortCircuit: true };
		}
		return next(url, context);
	},
});

const { ATLAS_BUILDING_HIGHLIGHTS, ATLAS_BUILDING_HIGHLIGHT_BY_ID, ATLAS_BUILDING_FRAME } =
	await import("../src/content/" + "atlas-building-highlights.ts");
const { riverLandmarks } = await import("../src/content/" + "river-landmarks.ts");
const walkthrough = await import("../src/content/" + "atlas-walkthrough.ts");
const atlas = JSON.parse(readFileSync(new URL("../content/atlas.json", import.meta.url), "utf8"));
const index = JSON.parse(readFileSync(new URL("../content/atlas-building-name-index.json", import.meta.url), "utf8"));

const MOTION_IDS = new Set(["outline-trace", "outline-reverse", "outline-halves", "outline-long-edges", "outline-concave-corner", "setback-trace", "towers-in-succession", "clock-tower", "balcony-sweep"]);
const MOTION_ORDERS = new Set(["west-to-east", "east-to-west", "north-to-south", "sequential"]);
const FOOTPRINT_MOTIONS = new Map([
	["hancock-center", "outline-halves"],
	["aon-center", "outline-long-edges"],
	["two-prudential-plaza", "outline-halves"],
	["trump-international-hotel-and-tower", "outline-reverse"],
	["cna-center", "outline-long-edges"],
	["one-eleven", "outline-reverse"],
	["wrigley-building-north-tower", "outline-halves"],
	["tribune-tower", "outline-concave-corner"],
	["chicago-board-of-trade", "outline-concave-corner"],
	["monadnock-building", "outline-long-edges"],
	["fisher-building", "outline-long-edges"],
	["353-north-clark", "outline-reverse"],
	["merchandise-mart", "outline-halves"],
]);
const CAP = 24;
const MIN_AREA = 300;
const CAMERA_BY_ID = {
	"willis-tower": "willis",
	"marina-city-east": "marina",
	"wrigley-building-north-tower": "wrigley",
	"tribune-tower": "tribune",
	"aqua-tower": "aqua",
	"chicago-board-of-trade": "trade",
};

const ringArea = (ring) => {
	let total = 0;
	for (let i = 0; i < ring.length; i += 1) {
		const [x1, z1] = ring[i];
		const [x2, z2] = ring[(i + 1) % ring.length];
		total += x1 * z2 - x2 * z1;
	}
	return total / 2;
};

const entries = ATLAS_BUILDING_HIGHLIGHTS;
assert.ok(entries.length >= 18, "the registry must cover the 17 authored buildings plus the Mart, has " + entries.length);
assert.equal(Object.keys(ATLAS_BUILDING_HIGHLIGHT_BY_ID).length, entries.length, "the id index must match the registry");

const ids = new Set(), bldgIds = new Set(), names = new Set(), groups = new Map();
for (const entry of entries) {
	assert.ok(/^[a-z0-9-]+$/.test(entry.id), "id " + entry.id + " must be a stable slug");
	assert.ok(!ids.has(entry.id), "duplicate id " + entry.id);
	ids.add(entry.id);
	assert.ok(entry.name.length > 0, "entry " + entry.id + " needs a name");
	assert.ok(!names.has(entry.name), "duplicate name " + entry.name);
	names.add(entry.name);
	assert.ok(entry.sources.length >= 2, "entry " + entry.id + " needs the City dataset plus a confirming source");
	for (const source of entry.sources) {
		assert.match(source, /^https:\/\//, "entry " + entry.id + " cites a non-https source " + source);
	}
	assert.equal(new Set(entry.sources).size, entry.sources.length, "entry " + entry.id + " repeats a source");
	if (entry.city) {
		assert.ok(!bldgIds.has(entry.city.bldgId), "City record " + entry.city.bldgId + " matched twice");
		bldgIds.add(entry.city.bldgId);
		assert.ok(entry.city.address.length > 0, "entry " + entry.id + " needs the matched address");
		assert.match(entry.city.address, /\d/, "entry " + entry.id + " address carries no number");
	}
	assert.ok(MOTION_IDS.has(entry.motion.id), "entry " + entry.id + " uses unknown motion " + entry.motion.id);
	assert.ok(entry.motion.reason.length > 0, "entry " + entry.id + " motion needs its feature or outline reason");
	if (entry.motion.order) assert.ok(MOTION_ORDERS.has(entry.motion.order), "entry " + entry.id + " motion order unknown");
	if (entry.motion.id === "towers-in-succession") assert.ok(entry.motion.staggerMs > 0, "entry " + entry.id + " succession needs a stagger");
	else assert.equal(entry.motion.staggerMs, undefined, "entry " + entry.id + " stagger only belongs to succession");
	if (entry.group) {
		if (!groups.has(entry.group)) groups.set(entry.group, []);
		groups.get(entry.group).push(entry.id);
	}
	assert.ok(entry.outline.length >= 3, "entry " + entry.id + " outline needs a polygon");
	assert.ok(entry.outline.length <= CAP, "entry " + entry.id + " outline exceeds the vertex cap");
	for (const point of entry.outline) {
		assert.equal(point.length, 2, "entry " + entry.id + " outline points are [x, z]");
		assert.ok(point.every(Number.isFinite), "entry " + entry.id + " outline has a non-finite vertex");
	}
	assert.ok(ringArea(entry.outline) > 0, "entry " + entry.id + " outline must stay counter-clockwise");
	assert.ok(Math.abs(ringArea(entry.outline)) > MIN_AREA, "entry " + entry.id + " outline area below the sanity floor");
	for (let i = 1; i < entry.outline.length; i += 1) {
		const [x1, z1] = entry.outline[i - 1], [x2, z2] = entry.outline[i];
		assert.ok(Math.hypot(x2 - x1, z2 - z1) >= 0.15, "entry " + entry.id + " keeps a duplicate vertex");
	}
	const first = entry.outline[0];
	const last = entry.outline[entry.outline.length - 1];
	assert.ok(Math.hypot(first[0] - last[0], first[1] - last[1]) > 0.15, "entry " + entry.id + " repeats a closing vertex");
	if (entry.anchors) {
		const ground = entry.anchors.ground;
		assert.ok(ground.every(Number.isFinite), "entry " + entry.id + " ground anchor must be finite");
		assert.equal(ground[1], 0, "entry " + entry.id + " ground anchor sits on the ground plane");
		if (entry.anchors.camera) {
			const key = CAMERA_BY_ID[entry.id];
			assert.ok(key, "entry " + entry.id + " carries an unverified camera anchor");
			const authored = riverLandmarks[key].target;
			assert.deepEqual(Array.from(entry.anchors.camera), Array.from(authored), "entry " + entry.id + " camera anchor must match the authored aim");
		}
	}
}
assert.ok(groups.size >= 2, "Marina City and the Wrigley Building must group their towers");
for (const members of groups.values()) assert.ok(members.length >= 2, "every group needs both towers");

assert.equal(ATLAS_BUILDING_FRAME.originLat, 41.8848);
assert.equal(ATLAS_BUILDING_FRAME.originLon, -87.6325);

// Identity coverage: every authored building and every named ride landmark resolves.
for (const building of atlas.buildings) {
	assert.ok(names.has(building.name), "atlas.json building " + building.name + " has no registry entry");
}
const rideNames = new Set();
for (const chapter of [...walkthrough.CHAPTERS, walkthrough.FEATURED_CHAPTER]) {
	for (const stop of chapter.stops) {
		if (stop.landmark) rideNames.add(stop.landmark);
		for (const nearby of stop.nearby ?? []) rideNames.add(nearby);
	}
}
for (const name of rideNames) assert.ok(names.has(name), "walkthrough landmark " + name + " has no registry entry");

// Willis Tower ships the three setback rings traced from the nine-tube grid in
// src/content/willis-tower.ts, at the heights the tubes step back.
const willisEntry = entries.find((entry) => entry.id === "willis-tower");
const TUBE = 22.86;
const GRID_BASE_X = -282.44;
const GRID_BASE_Z = 657.1;
const gridLines = (base) => [-1.5, -0.5, 0.5, 1.5].map((step) => base + step * TUBE);
const onGrid = (value, lines) => lines.some((line) => Math.abs(value - line) < 0.11);
assert.ok(Array.isArray(willisEntry.setbacks), "Willis Tower needs its setback rings");
assert.deepEqual(willisEntry.setbacks.map((stage) => stage.height), [200, 260, 355]);
const TUBE_LEVELS = [[50, 90, 66], [110, 110, 90], [66, 90, 50]];
const TUBE_TOPS = { 50: 200, 66: 260, 90: 355, 110: 442.1 };
let previousRing = willisEntry.outline;
for (const stage of willisEntry.setbacks) {
	assert.ok(stage.ring.length >= 4, "a setback ring needs its corners");
	for (const [x, z] of stage.ring) {
		assert.ok(onGrid(x, gridLines(GRID_BASE_X)) && onGrid(z, gridLines(GRID_BASE_Z)),
			"the setback ring at " + stage.height + " m leaves the tube grid");
	}
	const stageCells = TUBE_LEVELS.flat().filter((floors, index) => {
		const row = Math.floor(index / 3);
		return TUBE_TOPS[TUBE_LEVELS[row][index % 3]] > stage.height;
	}).length;
	const expected = stageCells * TUBE * TUBE;
	assert.ok(Math.abs(Math.abs(ringArea(stage.ring)) - expected) < 12,
		"the setback ring at " + stage.height + " m must cover the tubes still standing");
	assert.ok(Math.abs(ringArea(stage.ring)) < Math.abs(ringArea(previousRing)),
		"the setback ring at " + stage.height + " m must nest inside the ring below it");
	previousRing = stage.ring;
}

// One Eleven matches the residential tower at 111 W Wacker, recorded as Waterview Tower.
const oneEleven = entries.find((entry) => entry.id === "one-eleven");
assert.equal(oneEleven.city.bldgId, 857901, "One Eleven must match the Waterview Tower record at 101-111 W Wacker Dr");
assert.match(oneEleven.city.address, /^\d+-\d+ W Wacker Dr$/, "One Eleven must match the W Wacker record");
assert.equal(oneEleven.city.recordName, "Waterview Tower", "the W Wacker record still carries the Waterview Tower name");
assert.equal(oneEleven.city.status, "PROPOSED", "the W Wacker record stands PROPOSED in the snapshot");
assert.match(oneEleven.city.statusNote, /stale/, "the stale PROPOSED status must be labeled");
assert.ok(oneEleven.aliases.includes("Waterview Tower"), "Waterview Tower stays an alias");
const centroid = oneEleven.anchors.ground;
const ringXs = oneEleven.outline.map((point) => point[0]);
const ringZs = oneEleven.outline.map((point) => point[1]);
assert.ok(centroid[0] >= Math.min(...ringXs) && centroid[0] <= Math.max(...ringXs) &&
	centroid[2] >= Math.min(...ringZs) && centroid[2] <= Math.max(...ringZs),
	"the One Eleven ground anchor sits inside the W Wacker footprint");
for (const source of oneEleven.sources) {
	assert.ok(!source.includes("111southwacker"), "One Eleven must not cite the 111 South Wacker operator");
}
assert.ok(oneEleven.sources.some((source) => source.includes("relatedmidwest.com")), "One Eleven cites the developer page");
assert.ok(oneEleven.sources.some((source) => source.includes("skyscrapercenter.com")), "One Eleven cites the Skyscraper Center");
const southWacker = entries.find((entry) => entry.city && entry.city.bldgId === 824755);
assert.equal(southWacker, undefined, "the 111 South Wacker office tower is a different building");
const mart = entries.find((entry) => entry.id === "merchandise-mart");
assert.match(mart.feature, /3\.7-million-square-foot.*two city blocks.*25 stories/,
	"the Mart carries its operator-sourced size and use description");

// The clock tower attribution stays with the south tower, per the landmark record and the cited source.
const wrigley = entries.filter((entry) => entry.group === "wrigley-building");
assert.equal(wrigley.length, 2, "Wrigley groups exactly two towers");
const south = wrigley.find((entry) => entry.id === "wrigley-building-south-tower");
assert.equal(south.motion.id, "clock-tower", "the clock tower motion belongs to the south tower");

// The bounded name index stays ordered, unique and inside the documented box.
const records = index.buildings;
assert.ok(records.length > 500, "the name index must stay bounded and populated, has " + records.length);
for (let i = 1; i < records.length; i += 1) {
	assert.ok(records[i - 1].bldgId < records[i].bldgId, "the name index sorts by City record id");
}
for (const record of records) {
	assert.ok(record.name.length > 0, "index records need names");
	assert.match(record.address, /\d/, "index records need addresses");
	assert.ok(Number.isFinite(record.x) && Number.isFinite(record.z), "index records need local metre points");
	assert.ok(Math.abs(record.x) < 5000 && Math.abs(record.z) < 5000, "index records stay in the downtown box");
}
for (const entry of entries) {
	if (!entry.city || !entry.city.recordName) continue;
	assert.ok(records.some((record) => record.bldgId === entry.city.bldgId), "entry " + entry.id + " is missing from the name index");
}

for (const [id, motion] of FOOTPRINT_MOTIONS) {
	assert.equal(ATLAS_BUILDING_HIGHLIGHT_BY_ID[id]?.motion.id, motion, "entry " + id + " keeps its outline selection sequence");
}

console.log("atlas building highlights: " + entries.length + " entries, " + groups.size + " groups, " + records.length + " index records");
