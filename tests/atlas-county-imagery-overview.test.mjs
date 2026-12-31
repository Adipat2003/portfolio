import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../src/components/atlas/AtlasMapLibreExplore.tsx", import.meta.url), "utf8");

test("Cook County aerial imagery remains available at the city overview zoom", () => {
	const rasterLayer = source.match(/instance\.addLayer\(\{ id: "cook-county-2025"[^\n]+/);
	assert.ok(rasterLayer, "Cook County raster layer is configured");
	assert.match(rasterLayer[0], /minzoom: 8\.5/, "imagery starts at the city overview zoom");
	assert.match(source, /instance\.addSource\("cook-county-2025",\s*\{[^}]*maxzoom: 19/s, "imagery tiles remain available through city detail zooms");
	assert.match(source, /const COUNTY_TILE = `\$\{IMAGE_SERVER\}\?bbox=\{bbox-epsg-3857\}[^`]*size=512,512/);
});
