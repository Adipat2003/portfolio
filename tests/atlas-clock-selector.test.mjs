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

test("weather remains a separate control group with no season controls", () => {
	assert.match(rail, /<ConditionGroup label="Weather"[\s\S]*?value=\{weather\} onSelect=\{onWeather\}/);
	assert.doesNotMatch(rail, /seasonChoices|showSeason|label="Season"/);
	assert.doesNotMatch(riverfront, /data-season=|setSeason|seasonFromLocation|storedSeasonOverride/);
});

test("the guided 3D scene uses the shared clock and weather state", () => {
	assert.match(riverfront, /riverPreview\(now, observation, time, weather, "auto"\)/);
	assert.match(riverfront, /const ATLAS_SCENE_SEASON = "summer" as const/);
	assert.match(riverfront, /foliage: \{ cover: 1, autumn: 0 \}/);
	assert.match(riverfront, /const snow = mapWeather === "snow" \? 0\.85 : 0/);
	assert.match(styles, /#view-atlas\{--accent:#c07b16/);
	assert.match(riverfront, /<details className="guide-conditions">[\s\S]*?<AtlasConditionsRail time=\{time\} weather=\{weather\}/);
	assert.doesNotMatch(riverfront, /riverPreview\(now, null, "daylight", "clear", "auto"\)/);
});
