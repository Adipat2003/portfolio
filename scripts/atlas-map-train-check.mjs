import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const hooks = registerHooks({
	resolve(specifier, context, next) {
		if (/^\.\.\//.test(specifier) && !/\.\w+$/.test(specifier)) return next(`${specifier}.ts`, context);
		if (/^\.\//.test(specifier) && !/\.\w+$/.test(specifier)) return next(`${specifier}.ts`, context);
		return next(specifier, context);
	},
	load(url, context, next) {
		if (url.endsWith("/cta-network.json")) return { format: "module", source: `export default ${readFileSync(new URL(url), "utf8")}`, shortCircuit: true };
		return next(url, context);
	},
});
const { featuredRoute, guidedTrainOn } = await import("../src/lib/atlas-guided-route.ts");
const { guidedTrainMapData } = await import("../src/lib/atlas-guided-train-map.ts");
hooks.deregister();

const atFirstStop = guidedTrainMapData(featuredRoute, 1);
const moving = guidedTrainMapData(featuredRoute, 2.4);
const train = guidedTrainOn(featuredRoute, 2.4);
assert.equal(atFirstStop.features.length, 2, "the guided map draws both authored cars at a stop");
assert.equal(moving.features.length, train.cars.length, "the map uses the route model's car count");
for (const [index, feature] of moving.features.entries()) {
	const [longitude, latitude] = feature.geometry.coordinates;
	assert.ok(Math.abs(longitude) < 180 && Math.abs(latitude) < 90, "car positions are valid WGS84 coordinates");
	assert.equal(feature.properties.sprite, `atlas-train-${train.color}`);
	assert.ok(Number.isFinite(feature.properties.bearing));
}
assert.notDeepEqual(moving.features[0].geometry.coordinates, atFirstStop.features[0].geometry.coordinates,
	"scroll progress moves the map train along the authored CTA geometry");
assert.deepEqual(guidedTrainMapData(featuredRoute, 4.5).features, [], "walking transfer phases do not place fake railcars");
assert.deepEqual(guidedTrainMapData().features, [], "free exploration has no guided train");

const component = readFileSync(new URL("../src/components/atlas/AtlasMapLibreExplore.tsx", import.meta.url), "utf8");
assert.match(component, /id: GUIDED_TRAIN_LAYER, type: "symbol", source: GUIDED_TRAIN_SOURCE/);
assert.match(component, /trainSource\?\.setData\(guidedTrainMapData\(guideRoute, guideProgress\)\)/,
	"the map source tracks ride progress updates");
console.log("atlas-map-train-check: PASS (shared route positions, moving progress, transfer, exploration, map layer wiring)");
