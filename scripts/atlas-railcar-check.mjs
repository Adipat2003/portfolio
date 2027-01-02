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
const { guidedTrain, chapterRoute, legTraceAt } = await import("../src/lib/atlas-guided-route.ts");
const { projectRailcar } = await import("../src/lib/atlas-railcar.ts");
const { riverCamera, RIVER_WILLIS } = await import("../src/lib/atlas-river-renderer.ts");
const { riverCtaRoutes } = await import("../src/lib/atlas-river-cta.ts");
imports.deregister();

const featured = chapterRoute("featured");
assert.deepEqual(legTraceAt(featured, 0, 0), [], "the active route trace starts at the platform");
for (const [index, leg] of featured.legs.entries()) {
	for (const fraction of [0.1, 0.25, 0.5, 0.75, 1]) {
		const trace = legTraceAt(featured, index, fraction);
		let length = 0;
		for (let point = 1; point < trace.length; point++) length += Math.hypot(trace[point][0] - trace[point - 1][0], trace[point][1] - trace[point - 1][1]);
		assert.ok(Math.abs(length - leg.total * fraction) < .02, "route illumination follows the exact leg fraction, including transfer legs");
	}
}

function gapToTrack([x, z], segments) {
	return Math.min(...segments.map(([ax, az, bx, bz]) => {
		const dx = bx - ax, dz = bz - az;
		const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
		return Math.hypot(x - ax - t * dx, z - az - t * dz);
	}));
}
let bends = 0;
for (const [start, end, route] of [[1, 4, "blue"], [5, 7, "red"]]) {
	const { segments } = riverCtaRoutes.find(({ id }) => id === route);
	for (let i = start * 200; i <= end * 200; i++) {
		const { cars } = guidedTrain(i / 200);
		assert.equal(cars.length, 2);
		for (const car of cars) assert.ok(gapToTrack(car.point, segments) < .001, "both cars stay on the CTA trace");
		const change = Math.abs(Math.sin(cars[0].heading - cars[1].heading));
		if (change > .35) bends++;
	}
}
assert.ok(bends > 0, "both cars can face different directions on a curve");
for (const progress of [4.01, 4.5, 4.99]) {
	assert.equal(guidedTrain(progress).transfer, true);
	assert.deepEqual(guidedTrain(progress).cars, []);
}
for (const stop of [1, 4, 5]) {
	const { cars } = guidedTrain(stop);
	assert.equal(cars.length, 2);
	assert.ok(Math.hypot(cars[0].point[0] - cars[1].point[0], cars[0].point[1] - cars[1].point[1]) > 20,
		"cars remain separated at boarding and transfer stops");
}

const train = guidedTrain(2);
const view = { yaw: 10, pitch: 40, zoom: 1 };
const guide = { point: train.point, progress: 2, orbitOrigin: view };
for (const yaw of [0, 90, 180, 270]) {
	const camera = riverCamera({ ...view, yaw }, RIVER_WILLIS, 390 / 844, [0, 0], guide);
	for (const car of train.cars) {
		const polygons = projectRailcar(car, camera, 390, 844, [0, 1, 0], 1, train.color);
		assert.ok(polygons.filter(({ shell }) => shell).length >= 2, "a projected body shows multiple faces");
		assert.ok(polygons.every(({ points }) => !/NaN|Infinity/.test(points)));
	}
}
console.log("atlas-railcar-check: PASS (track alignment, independent corners, platform transfer, four camera headings)");
