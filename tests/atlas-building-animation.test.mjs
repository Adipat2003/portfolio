import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const marks = await readFile(new URL("../src/components/atlas/AtlasHighlightMarks.tsx", import.meta.url), "utf8");
const mapLibre = await readFile(new URL("../src/components/atlas/AtlasMapLibreExplore.tsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/components/atlas/AtlasHighlightMarks.module.css", import.meta.url), "utf8");
const drawer = await readFile(new URL("../src/components/atlas/WillisRiverfront.tsx", import.meta.url), "utf8");
const highlights = await readFile(new URL("../src/content/atlas-highlights.ts", import.meta.url), "utf8");

test("selected building animation follows the existing footprint and respects reduced motion", () => {
	assert.match(marks, /const path = toPath\(strokes\);[\s\S]*?ref\.shape\.setAttribute\("d", path\);[\s\S]*?ref\.orbit\?\.setAttribute\("d", path\)/);
	assert.match(marks, /className=\{styles\.footprintOrbit\} pathLength=\{100\}/);
	assert.match(styles, /highlight-architecture\[aria-pressed="true"\][\s\S]*?animation: footprint-lap 5\.5s linear infinite/);
	assert.match(styles, /prefers-reduced-motion: reduce[\s\S]*?\.footprintOrbit,[\s\S]*?animation: none/);
});

test("MapLibre selection orbits the selected coordinate without drawing a footprint", () => {
	assert.match(highlights, /id: "restaurant-bavettes"[\s\S]*?anchor: \[-158\.8, -490\.7\]/,
		"the public restaurant record keeps its approximate address anchor");
	assert.match(mapLibre, /const highlight = highlightsRef\.current\.find\(\(entry\) => entry\.id === selectedHighlightRef\.current\)/);
	assert.match(mapLibre, /coordinateFromRiverPoint\(highlight\.anchor\[0\], highlight\.anchor\[1\]\)/);
	assert.match(mapLibre, /new Marker\(\{ element, anchor: "center" \}\)/);
	assert.match(mapLibre, /element\.setAttribute\("aria-hidden", "true"\)/);
	assert.doesNotMatch(mapLibre, /fill-extrusion-outline/);
	assert.match(styles, /\.mapSelectionBeacon::after[\s\S]*?animation: beacon-orbit 4\.8s linear infinite/);
	assert.match(styles, /prefers-reduced-motion: reduce[\s\S]*?\.mapSelectionBeacon::after[\s\S]*?animation: none/);
});

test("selected places keep their sourced detail drawer", () => {
	assert.match(drawer, /selectedHighlightRecord\.lead/);
	assert.match(drawer, /selectedHighlightRecord\.detail/);
	assert.match(drawer, /selectedHighlightRecord\.sources\.map/);
});
