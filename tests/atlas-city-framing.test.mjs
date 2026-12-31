import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
	resolve(specifier, context, next) {
		const typed = ["../content/river-landmarks", "../content/public-places", "../content/atlas-seasons", "./atlas-city", "./atlas-entities", "./atlas-geo"];
		return next(typed.includes(specifier) ? `${specifier}.ts` : specifier, context);
	},
});

const city = await import("../src/lib/atlas-city.ts");
const renderer = await import("../src/lib/atlas-river-renderer.ts");

test("overview and building coverage stay in frame at wide and phone aspects", () => {
	const center = city.cityOverviewCenter();
	const pan = [center[0] - renderer.RIVER_WILLIS[0], center[1] - renderer.RIVER_WILLIS[2]];
	const [west, east, north, south] = city.CITY_MAP_BOUNDS;
	for (const aspect of [1920 / 1080, 1280 / 600, 390 / 844]) {
		const camera = renderer.riverCamera({ yaw: -28, pitch: 13, zoom: city.CITY_MIN_ZOOM }, renderer.RIVER_WILLIS, aspect, pan);
		for (const x of [west, east]) {
			for (const z of [north, south]) {
				const [u, v] = camera.project([x, 0, z]);
				assert.ok(u > .04 && u < .96 && v > .04 && v < .96, `map bounds fit aspect ${aspect}`);
			}
		}
	}
});
