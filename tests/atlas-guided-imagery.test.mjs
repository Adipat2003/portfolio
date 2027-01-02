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
	assert.match(styles, /\.willis-riverfront\[data-mode="guide"\] \.riverfront-cta :is\(\.cta-route-line,\.cta-transfer-line\)\{opacity:\.22;stroke-width:2\.8\}/);
	assert.doesNotMatch(styles, /\.willis-riverfront\[data-mode="guide"\].*?\.riverfront-ride-train\{display:none\}/);
});

test("aerial imagery follows scene night lighting as a simulated grade", () => {
	assert.match(webgl, /uniform float uOpacity, uNight;/);
	assert.match(webgl, /mix\(sampleColor\.rgb,nightColor,uNight\)/);
	assert.match(webgl, /mix\(parentSample\.rgb,nightColor,uNight\)/);
	assert.match(webgl, /mix\(tileSample\.rgb,nightColor,uNight\)/);
	assert.match(webgl, /countyImageryPass\.value\("uNight", Math\.max\(env\.night, \.64 \* env\.twilight\)\)/);
});

test("Cook County aerial textures preserve north-to-south map orientation and requested bounds", async () => {
	const imagery = await readFile(new URL("../src/lib/atlas-county-imagery.ts", import.meta.url), "utf8");
	assert.equal((webgl.match(/UNPACK_FLIP_Y_WEBGL, 0/g) ?? []).length, 2,
		"the parent image and north-to-south tile mosaic keep their top row at v=0");
	assert.doesNotMatch(webgl, /UNPACK_FLIP_Y_WEBGL, 1/);
	assert.doesNotMatch(webgl, /1\.0\s*-\s*vUv/, "the imagery shader does not invert UVs a second time");
	assert.equal((imagery.match(/adjustAspectRatio: "false"/g) ?? []).length, 2,
		"ArcGIS must preserve the bbox that the renderer maps into local space");
});

test("interpolated material codes cannot floor into the preceding city material", () => {
	assert.match(webgl, /float mat = floor\(vStyle\.x \+ \.0001\), seed = vStyle\.y;/);
	assert.match(webgl, /float fade = max\(0\.0, vStyle\.x - mat\);/);
});

test("large guided views use sharper close imagery within the WebGL texture limit", async () => {
	const imagery = await readFile(new URL("../src/lib/atlas-county-imagery.ts", import.meta.url), "utf8");
	assert.match(renderer, /guided && element\.clientWidth >= 860/);
	assert.match(imagery, /highResolution && zoom >= 15 \? 768 : 512/);
	assert.match(imagery, /size: `\$\{tileSize\},\$\{tileSize\}`/);
	assert.match(imagery, /id: `\$\{zoom\}\/\$\{x\}\/\$\{y\}\/\$\{tileSize\}`/,
		"image size is part of the tile cache identity");
	assert.match(webgl, /gl\.getParameter\(gl\.MAX_TEXTURE_SIZE\)/);
	assert.match(webgl, /maxTextureSize \/ \(columns\.length \* cell\)/);
});
