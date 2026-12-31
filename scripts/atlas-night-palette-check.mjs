#!/usr/bin/env node
import assert from "node:assert/strict";
import { riverSeasonThemes } from "../src/content/atlas-seasons.ts";

const nights = Object.entries(riverSeasonThemes).map(([season, theme]) => ({
  season,
  sky: theme.zenithNight,
  horizon: theme.horizonNight,
  ground: theme.groundNight,
}));

for (const { season, sky, horizon, ground } of nights) {
  assert.ok(sky.every((channel) => channel >= 0.07), `${season} zenith remains visibly colored at night: ${sky}`);
  assert.ok(horizon.every((channel) => channel >= 0.18), `${season} horizon stays readable at night: ${horizon}`);
  assert.ok(ground.some((channel) => channel >= 0.12), `${season} ground keeps visible night color: ${ground}`);
}

const signatures = nights.map(({ sky, horizon }) => [...sky, ...horizon]);
for (let left = 0; left < signatures.length; left += 1) {
  for (let right = left + 1; right < signatures.length; right += 1) {
    const distance = signatures[left].reduce((total, channel, index) => total + Math.abs(channel - signatures[right][index]), 0);
    assert.ok(distance >= 0.25, `${nights[left].season} and ${nights[right].season} retain distinct night skies (difference ${distance.toFixed(2)})`);
  }
}

console.log(`atlas-night-palette-check: PASS (${nights.length} readable, season-distinct night palettes)`);
