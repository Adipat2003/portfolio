import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const riverfront = await readFile(new URL("src/components/atlas/AtlasRiverfrontView.tsx", root), "utf8");
const askLauncher = await readFile(new URL("src/components/AskLauncher.tsx", root), "utf8");
const styles = await readFile(new URL("src/app/globals.css", root), "utf8");
const mapLibre = await readFile(new URL("src/components/atlas/AtlasMapLibreExplore.tsx", root), "utf8");
const shieldStyle = await readFile(new URL("src/lib/atlas-openfreemap-style.ts", root), "utf8");
const layout = await readFile(new URL("src/app/layout.tsx", root), "utf8");
const favicon = await readFile(new URL("public/favicon.svg", root), "utf8");

test("a docked train yields the active station label and sole interactive target", () => {
	assert.match(riverfront, /Math\.hypot\(trainScreen\[0\] - dockedStop\[0\], trainScreen\[1\] - dockedStop\[1\]\) <= 56/);
	assert.match(riverfront, /visible && drawing\.mode === "guide" && !trainDocked/);
	assert.match(riverfront, /marker\.dataset\.docked = String\(trainDocked\)/);
	assert.match(riverfront, /marker\.setAttribute\("aria-hidden", String\(!visible \|\| trainDocked\)\)/);
	assert.match(riverfront, /data-chapter-stop=.*?role="button" tabIndex=\{0\}/);
	assert.match(styles, /\.riverfront-cta-stop\{pointer-events:auto;cursor:pointer/);
	assert.match(styles, /\.riverfront-cta\{position:absolute;z-index:1/);
	assert.match(styles, /paint-order:stroke;font:600 12px var\(--sans\);pointer-events:none/);
	assert.match(styles, /\.riverfront-ride-position-marker\{pointer-events:none\}/);
	assert.match(askLauncher, /\.concept-bar,[^\"]*\.guide-conditions/);
});

test("OpenFreeMap shield length comparisons default missing values out and keep the label filters", () => {
	for (const layer of ["highway-shield-non-us", "highway-shield-us-interstate", "road_shield_us"]) {
		assert.ok(shieldStyle.includes(`"${layer}"`));
	}
	assert.match(shieldStyle, /\["number", \["get", "ref_length"\], lengthFilter\[2\] \+ 1\]/);
	assert.match(shieldStyle, /\.\.\.filter\.slice\(2\)/);
	assert.match(mapLibre, /transformStyle: \(_previous, next\) => normalizeOpenFreeMapShieldFilters\(next\)/);
});

test("the shield style transformer preserves the basemap and falls back for missing ref_length", () => {
	const exports = {};
	new Function("exports", ts.transpile(shieldStyle, { module: ts.ModuleKind.CommonJS }))(exports);
	const routeCondition = ["match", ["get", "network"], ["us-highway"], true, false];
	const style = { version: 8, sources: {}, layers: [
		{ id: "highway-shield-non-us", type: "symbol", source: "openmaptiles", filter: ["all", ["<=", ["get", "ref_length"], 6], routeCondition] },
		{ id: "highway-shield-us-interstate", type: "symbol", source: "openmaptiles", filter: ["all", ["<=", ["get", "ref_length"], 6], routeCondition] },
		{ id: "road_shield_us", type: "symbol", source: "openmaptiles", filter: ["all", ["<=", ["get", "ref_length"], 6], routeCondition] },
		{ id: "road_label", type: "symbol", source: "openmaptiles", filter: ["all", ["<=", ["get", "ref_length"], 6], routeCondition] },
	] };
	const normalized = exports.normalizeOpenFreeMapShieldFilters(style);
	for (const layer of normalized.layers.slice(0, 3)) {
		assert.deepEqual(layer.filter[1], ["<=", ["number", ["get", "ref_length"], 7], 6]);
		assert.strictEqual(layer.filter[2], routeCondition);
	}
	assert.strictEqual(normalized.layers[3], style.layers[3], "unrelated base labels are not rewritten");
});

test("the exported site advertises its authored favicon under the Pages base path", () => {
	assert.match(layout, /url: "\/portfolio\/favicon\.svg"/);
	assert.match(favicon, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
	assert.match(favicon, /fill="#172631"/);
});
