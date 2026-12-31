import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const riverfront = await readFile(new URL("../src/components/atlas/WillisRiverfront.tsx", import.meta.url), "utf8");
const renderer = await readFile(new URL("../src/components/atlas/AtlasRiverfrontView.tsx", import.meta.url), "utf8");
const webgl = await readFile(new URL("../src/lib/atlas-river-renderer.ts", import.meta.url), "utf8");
const railcar = await readFile(new URL("../src/lib/atlas-railcar.ts", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");

test("the guided ride keeps the authored 3D renderer and loads aerial ground imagery", () => {
	assert.match(riverfront, /<AtlasRiverfrontView[\s\S]*?mode=\{mode\}/);
	assert.doesNotMatch(riverfront, /exploring \|\| guided\s*\?/);
	assert.match(renderer, /const countyTiles = exploring \|\| guided \?/);
	assert.match(renderer, /if \(\(exploring \|\| guided\) && !countyParentReady/);
	assert.match(renderer, /2025 aerial ground texture; night lighting is simulated\./);
});

test("guided CTA route and train render through the city's WebGL depth buffer", () => {
	assert.match(railcar, /export function railcarWorldVertices/);
	assert.match(railcar, /export function railRouteWorldVertices/);
	assert.match(renderer, /railcarWorldVertices\(car, ride\.color\)/);
	assert.match(webgl, /paintScene\(false\);[\s\S]*?if \(overlay\?\.length && overlayBuffer\)[\s\S]*?gl\.enable\(gl\.DEPTH_TEST\)[\s\S]*?gl\.drawArrays\(gl\.TRIANGLES/);
	assert.match(renderer, /riverfront-ride-position-marker/);
	assert.match(renderer, /Schematic train position on the walkthrough route/);
	assert.match(renderer, /<text x="14" y="3\.5">TRAIN<\/text>/);
	assert.match(styles, /\.willis-riverfront\[data-mode="guide"\] \.riverfront-cta \.cta-route-line\{display:none\}/);
	assert.doesNotMatch(styles, /\.willis-riverfront\[data-mode="guide"\].*?\.riverfront-ride-train\{display:none\}/);
});

test("aerial imagery follows scene night lighting as a simulated grade", () => {
	assert.match(webgl, /uniform float uOpacity, uNight;/);
	assert.match(webgl, /mix\(sampleColor\.rgb,nightColor,uNight\)/);
	assert.match(webgl, /mix\(parentSample\.rgb,nightColor,uNight\)/);
	assert.match(webgl, /mix\(tileSample\.rgb,nightColor,uNight\)/);
	assert.match(webgl, /countyImageryPass\.value\("uNight", Math\.max\(env\.night, \.64 \* env\.twilight\)\)/);
});
