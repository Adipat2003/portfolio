import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const rail = await readFile(new URL("../src/components/atlas/AtlasConditionsRail.tsx", import.meta.url), "utf8");
const riverfront = await readFile(new URL("../src/components/atlas/WillisRiverfront.tsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");

test("the Chicago clock selects numeric hours and retains a live reset", () => {
	assert.match(rail, /time === "live" \? Number\(chicagoHour\.format\(new Date\(\)\)\)/);
	assert.match(rail, /type="range" min="0" max="23" step="1"/);
	assert.match(rail, /onChange=\{\(event\) => onTime\(Number\(event\.currentTarget\.value\)\)\}/);
	assert.match(rail, /onClick=\{\(\) => onTime\("live"\)\}/);
	assert.match(rail, /aria-valuetext=\{hourLabel\(hour\)\}/);
});

test("weather and season remain separate condition control groups", () => {
	assert.match(rail, /<ConditionGroup label="Weather"[\s\S]*?value=\{weather\} onSelect=\{onWeather\}/);
	assert.match(rail, /<ConditionGroup label="Season"[\s\S]*?value=\{season\} onSelect=\{onSeason\}/);
	assert.match(riverfront, /data-season=\{preview\.season\}/);
	assert.match(riverfront, /riverPreview\(now, observation, time, weather, season\)/);
});

test("the guided 3D scene uses shared clock, weather, and season state", () => {
	assert.match(riverfront, /riverPreview\(now, observation, time, weather, season\)/);
	assert.match(riverfront, /season=\{preview\.season\}/);
	assert.match(riverfront, /const snow = preview\.snow/);
	assert.match(styles, /#view-atlas\{--accent:#c07b16/);
	assert.match(riverfront, /<details className="guide-conditions">[\s\S]*?<AtlasConditionsRail time=\{time\} weather=\{weather\} season=\{season\}/);
	assert.match(riverfront, /data-season=\{preview\.season\}/);
});
