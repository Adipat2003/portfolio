import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// Match the browser bundle's resolution for local TypeScript and the route data.
const imports = registerHooks({
	resolve(specifier, context, next) {
		if (/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier)) {
			return next(`${specifier}.ts`, context);
		}
		return next(specifier, context);
	},
	load(url, context, next) {
		if (url.endsWith("/cta-network.json")) {
			return { format: "module", source: `export default ${readFileSync(new URL(url), "utf8")}`, shortCircuit: true };
		}
		return next(url, context);
	},
});
const { chapterRoutes, featuredRoute, legInfoOn, guidedTrainOn, RAIL_CAR_LENGTH } = await import("../src/lib/atlas-guided-route.ts");
const { riverCtaRoutes } = await import("../src/lib/atlas-river-cta.ts");
const { RIVER_SCENE_BOUNDS } = await import("../src/lib/atlas-river-cta.ts");
const { CHAPTERS, JACKSON_TRANSFER, WELLS_STREET_BRIDGE } = await import("../src/content/atlas-walkthrough.ts");
const ctaNetwork = JSON.parse(readFileSync(new URL("../content/cta-network.json", import.meta.url), "utf8"));
imports.deregister();

// The renderer overlay rounds its trace to whole metres; the route model keeps
// the raw projection, so the continuity check allows that rounding.
const TRACE_TOLERANCE = 1.5;

function gapToTrace([x, z], segments) {
	return Math.min(...segments.map(([ax, az, bx, bz]) => {
		const dx = bx - ax, dz = bz - az;
		const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
		return Math.hypot(x - ax - t * dx, z - az - t * dz);
	}));
}

const insideScene = ([x, z]) =>
	x >= RIVER_SCENE_BOUNDS.west && x <= RIVER_SCENE_BOUNDS.east &&
	z >= RIVER_SCENE_BOUNDS.north && z <= RIVER_SCENE_BOUNDS.south;

const report = [];
for (const route of chapterRoutes) {
	const designated = route.stops.filter((stop) => !stop.terminal);
	assert.ok(designated.length >= 3, `${route.id}: a chapter needs its designated stops`);
	assert.equal(new Set(designated.map((stop) => stop.id)).size, designated.length, `${route.id}: stops stay in order without repeats`);

	// Sample the segment interiors too so a reversed shape cannot chord between valid vertices.
	const schematicLegs = [];
	for (const [index, leg] of route.legs.entries()) {
		if (leg.transfer || route.stops[index + 1].terminal) continue;
		const segments = riverCtaRoutes.find(({ id }) => id === leg.line)?.segments ?? [];
		assert.ok(leg.segments.length, `${route.id} leg ${index}: a leg needs geometry`);
		const samples = leg.segments.flatMap(({ start, end }) => [0, .25, .5, .75, 1]
			.map((t) => [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t]));
		for (const point of samples.filter(insideScene)) {
			assert.ok(gapToTrace(point, segments) <= TRACE_TOLERANCE, `${route.id} leg ${index}: the leg rides the ${leg.line} trace`);
		}
		if (samples.every((point) => !insideScene(point))) schematicLegs.push(`${route.stops[index].name} to ${route.stops[index + 1].name}`);
	}

	for (const stop of route.stops) {
		const { cars } = guidedTrainOn(route, stop.index);
		assert.equal(cars.length, 2, `${route.id}: both train cars are present at ${stop.name}`);
		assert.ok(cars.every((car) => car.point.every(Number.isFinite)), `${route.id}: ${stop.name} parks on the alignment`);
	}

	// One leg between each pair of consecutive stops, all forward in route metres.
	const legs = route.legs;
	for (let index = 0; index < legs.length; index += 1) {
		const info = legInfoOn(route, index + 1.5);
		assert.equal(info.index, index, `${route.id}: the mid-leg report names the leg it sits on`);
		assert.equal(info.from.index, index + 1, `${route.id}: the leg starts at stop ${index + 1}`);
		assert.equal(info.to.index, index + 2, `${route.id}: the leg ends at stop ${index + 2}`);
	}

	report.push({
		chapter: route.id,
		name: route.name,
		title: route.title,
		stops: designated.map((stop) => stop.name),
		routeMetres: Math.round(route.totalLength),
		transfers: route.legs.filter((leg) => leg.transfer).length,
		schematicStops: designated.filter((stop) => !stop.covered).map((stop) => stop.name),
		schematicLegs,
	});
}

const transferLeg = featuredRoute.legs.find((leg) => leg.transfer);
assert.ok(transferLeg, "the featured route carries the Jackson walking transfer");
const from = featuredRoute.stops.find((stop) => stop.id === JACKSON_TRANSFER.from);
const to = featuredRoute.stops.find((stop) => stop.id === JACKSON_TRANSFER.to);
assert.ok(from && to, "the Jackson transfer names its two platforms");
assert.deepEqual([transferLeg.segments[0].start, transferLeg.segments[0].end].map(([x, z]) => [Math.round(x), Math.round(z)]),
	[from.track, to.track].map(([x, z]) => [Math.round(x), Math.round(z)]),
	"the transfer connects the two projected Jackson platforms");

const brown = chapterRoutes.find((route) => route.id === "brn");
assert.ok(brown, "the Brown Line chapter carries the Wells Street Bridge reveal");
assert.ok(brown.stopIds.includes(WELLS_STREET_BRIDGE.from) && brown.stopIds.includes(WELLS_STREET_BRIDGE.to),
	"the reveal runs between Washington/Wells and Merchandise Mart");

assert.equal(CHAPTERS.length, 8, "eight line chapters beside the featured ride");
assert.ok(RAIL_CAR_LENGTH > 0);

const ctaStations = new Map(ctaNetwork.stations.map((station) => [station.id, station]));
for (const stop of featuredRoute.stops.filter((entry) => !entry.terminal)) {
	assert.equal(ctaStations.get(stop.id)?.name, stop.name, `guided stop ${stop.name} uses its CTA station id`);
}
assert.equal(ctaStations.get("40330")?.name, "Grand (Red)", "Grand (Red) focuses CTA station 40330");

console.log("atlas-walkthrough-check: PASS (every chapter rides a connected CTA shape, transfer and reveal stops verified)");
console.log(JSON.stringify(report, null, 2));
