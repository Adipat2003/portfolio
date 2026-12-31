import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const explore = await readFile(new URL("../src/components/atlas/AtlasMapLibreExplore.tsx", import.meta.url), "utf8");
const riverfront = await readFile(new URL("../src/components/atlas/WillisRiverfront.tsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");

test("Explore weather overlays the aerial map without replacing its imagery", () => {
	assert.match(riverfront, /<AtlasMapLibreExplore[^>]*weather=\{mapWeather\}/);
	assert.match(riverfront, /weather === "live"[\s\S]*?liveWeather\.status !== "current" \? "live"/);
	assert.match(riverfront, /liveWeather\.precipitation === "snow"/);
	assert.match(riverfront, /liveWeather\.cloudCover !== null && liveWeather\.cloudCover >= 0\.8/);
	assert.match(explore, /className="atlas-map-weather" data-weather=\{weather\} aria-hidden="true"/);
	assert.match(styles, /\.atlas-map-weather\[data-weather="rain"\]/);
	assert.match(styles, /\.atlas-map-weather\[data-weather="snow"\]/);
	assert.match(styles, /prefers-reduced-motion:reduce\)\{\.atlas-map-weather,\.atlas-map-weather::before,\.atlas-map-weather::after\{animation:none!important\}/);
	assert.match(styles, /\.atlas-maplibre-explore\{position:absolute/);
});

test("weather presets and live weather use the same aerial overlay", () => {
	assert.match(riverfront, /\t\t: weather;/);
	assert.match(explore, /className="atlas-map-weather" data-weather=\{weather\} aria-hidden="true"/);
});
