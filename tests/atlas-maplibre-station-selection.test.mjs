import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const mapLibre = await readFile(new URL("../src/components/atlas/AtlasMapLibreExplore.tsx", import.meta.url), "utf8");
const riverfront = await readFile(new URL("../src/components/atlas/WillisRiverfront.tsx", import.meta.url), "utf8");
const network = JSON.parse(await readFile(new URL("../content/cta-network.json", import.meta.url), "utf8"));

test("MapLibre CTA stations can be selected from their markers, labels, and nearby route segments", () => {
	assert.match(mapLibre, /const STATION_HIT_LAYER = "atlas-cta-station-hit-targets"/);
	assert.match(mapLibre, /"circle-radius": 12, "circle-color": "#fffaf0", "circle-opacity": 0\.01/);
	assert.match(mapLibre, /instance\.on\("click", STATION_HIT_LAYER, selectStationFeature\)/);
	assert.match(mapLibre, /instance\.on\("click", "atlas-cta-station-labels", selectStationFeature\)/);
	assert.match(mapLibre, /queryRenderedFeatures\(event\.point, \{ layers: \["atlas-cta-stations", STATION_HIT_LAYER, "atlas-cta-station-labels"\] \}\)\.length > 0\) return/,
		"a station hit takes precedence over the overlapping route line");
	assert.match(mapLibre, /instance\.on\("click", "atlas-cta-routes"[\s\S]*?distance <= 24[\s\S]*?onStationRef\.current\(nearest\.id\)/);
	assert.match(mapLibre, /for \(const layer of \["atlas-cta-routes", "atlas-cta-stations", "atlas-cta-selected-station", STATION_HIT_LAYER, "atlas-cta-station-labels"\]\) setVisible\(map\.current, layer, showCta\)/,
		"the selected station halo follows the same CTA visibility state");
	assert.match(mapLibre, /instance\.setFilter\("atlas-cta-selected-station", \["==", \["get", "id"\], activeStationId \?\? ""\]\)/,
		"the selected marker remains filtered to the active CTA station");
});

test("CTA station focus and route hit testing use the CTA network projection", () => {
	const quincy = network.stations.find((station) => station.id === "40040");
	assert.ok(quincy, "the CTA network contains Quincy/Wells");
	const [lat0, lon0] = network.projection.origin;
	const [x, y] = quincy.point;
	const expectedLongitude = lon0 + (x * network.projection.metresPerUnit) /
		(network.projection.radius * Math.cos(lat0 * Math.PI / 180)) * 180 / Math.PI;
	const expectedLatitude = lat0 - (y * network.projection.metresPerUnit) /
		network.projection.radius * 180 / Math.PI;
	assert.ok(Math.abs(expectedLongitude - (-87.633739)) < 0.000002);
	assert.ok(Math.abs(expectedLatitude - 41.878722) < 0.000002);
	assert.equal((mapLibre.match(/coordinateFromPoint\(station\.point, ctaNetwork\.projection\)/g) ?? []).length, 3,
		"camera sync, explicit station focus, and route-nearest hit testing use the CTA projection");
	assert.doesNotMatch(mapLibre, /coordinateFromRiverPoint\(station\.point\[0\], station\.point\[1\]\)/);
});

test("free-roam station details resolve every CTA network station", () => {
	const quincy = network.stations.find((station) => station.id === "40040");
	assert.equal(quincy?.name, "Quincy");
	assert.match(riverfront, /const selectedStation = !guided \? ctaNetwork\.stations\.find\(\(station\) => station\.id === exploreStation\) : undefined/);
	assert.match(riverfront, /CTA station in the Chicago network\./);
	assert.doesNotMatch(riverfront, /featuredRoute\.stops\.find\(\(stop\) => stop\.id === exploreStation\)/);
});
