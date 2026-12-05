#!/usr/bin/env node
/**
 * Boundary checks for the seasonal theme, over the real definition.
 *
 * The season walk is easy to get subtly wrong around the new year, which is
 * where a date falls before every boundary in its own year and belongs to the
 * season that started in December. Every boundary in both directions, plus a
 * mid-season date, is asserted so a definition edit cannot silently shift a
 * season on one surface.
 *
 * It imports the same module the page uses, so the check tests the shipped
 * logic rather than a copy of it.
 *
 * Usage: node scripts/season-check.mjs
 */
const { buildSeasons, resolveSeason, riverDyeActive } = await import(new URL("../src/content/season.ts", import.meta.url).href);
const rawSeasons = JSON.parse(
  (await import("node:fs")).readFileSync(new URL("../content/seasons.json", import.meta.url), "utf8"),
);
const engine = buildSeasons(rawSeasons);
const { seasonFor } = engine;

/** A UTC timestamp is enough because only month and day are read. */
const at = (month, day) => Date.UTC(2026, month - 1, day, 12);

const BOUNDARIES = [
  ["03-20", "spring"],
  ["06-21", "summer"],
  ["09-22", "fall"],
  ["12-21", "winter"],
];

// The day before a boundary must still be the previous season, and the boundary
// itself must be the new one.
const BEFORE = [
  ["03-19", "winter"],
  ["06-20", "spring"],
  ["09-21", "summer"],
  ["12-20", "fall"],
];

const MID = [
  ["01-15", "winter"],
  ["02-28", "winter"],
  ["04-15", "spring"],
  ["07-04", "summer"],
  ["10-31", "fall"],
  ["11-30", "fall"],
];

let failures = 0;
function check(description, ok, detail) {
  if (ok) {
    console.log(`  ok   ${description}`);
    return;
  }
  failures += 1;
  console.error(`  FAIL ${description}`);
  if (detail) console.error(`       ${detail}`);
}

console.log("season-check: palettes");
for (const [name, expected] of Object.entries(rawSeasons.palettes)) {
  const got = engine.paletteFor(name);
  check(`${name} palette matches content`, JSON.stringify(got) === JSON.stringify(expected));
}

console.log("season-check: map themes");
const THEME_COLORS = ["background", "sky", "fog", "land", "water", "park", "road", "rail", "buildingFill", "eggFill", "eggStroke", "lightColor"];
for (const name of ["winter", "spring", "summer", "fall"]) {
  const theme = engine.mapThemeFor(name);
  for (const field of THEME_COLORS) {
    check(`${name} map theme has ${field}`, typeof theme[field] === "string" && /^#[0-9a-fA-F]{6}$/.test(theme[field]), String(theme[field]));
  }
  check(`${name} building opacity is between zero and one`, theme.buildingOpacity > 0 && theme.buildingOpacity <= 1, String(theme.buildingOpacity));
  check(`${name} light position has three numbers`, theme.lightPosition.length === 3 && theme.lightPosition.every((value) => Number.isFinite(value)), theme.lightPosition.join(","));
}

for (const [date, expected] of BOUNDARIES) {
  const [m, d] = date.split("-").map(Number);
  const got = seasonFor(new Date(at(m, d)));
  check(`${date} -> ${expected}`, got === expected, `got ${got}`);
}

console.log("season-check: day before boundary");
for (const [date, expected] of BEFORE) {
  const [m, d] = date.split("-").map(Number);
  const got = seasonFor(new Date(at(m, d)));
  check(`${date} -> ${expected}`, got === expected, `got ${got}`);
}

console.log("season-check: mid-season");
for (const [date, expected] of MID) {
  const [m, d] = date.split("-").map(Number);
  const got = seasonFor(new Date(at(m, d)));
  check(`${date} -> ${expected}`, got === expected, `got ${got}`);
}

// The river dye window, pinned from both sides so a date edit cannot quietly
// move the green week.
console.log("season-check: river dye window");
const DYE = [
  ["03-13", false],
  ["03-14", true],
  ["03-17", true],
  ["03-20", true],
  ["03-21", false],
  ["07-04", false],
];
let dyeCount = 0;
for (const [date, expected] of DYE) {
  const [m, d] = date.split("-").map(Number);
  const got = riverDyeActive(new Date(at(m, d)));
  dyeCount += 1;
  check(`river dye ${date} -> ${expected}`, got === expected, `got ${got}`);
}

console.log("season-check: manual override");
const OVERRIDE = [
  ["03-19", "summer", "summer"],
  ["06-20", "winter", "winter"],
  ["09-21", "spring", "spring"],
  ["12-20", "fall", "fall"],
  ["03-19", "autumn", "winter"],
  ["03-19", "", "winter"],
];
for (const [date, requested, expected] of OVERRIDE) {
  const [m, d] = date.split("-").map(Number);
  const got = resolveSeason(engine, new Date(at(m, d)), requested);
  check(`${date} + ${requested || "no override"} -> ${expected}`, got === expected, `got ${got}`);
}

console.log(
  failures === 0
    ? `season-check: PASS (${BOUNDARIES.length + BEFORE.length + MID.length} dates, ${dyeCount} dye checks)`
    : `season-check: FAIL (${failures})`,
);
process.exit(failures === 0 ? 0 : 1);
