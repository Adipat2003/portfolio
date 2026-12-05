#!/usr/bin/env node
/**
 * Content checks for the seasonal Chicago field guide, over the committed JSON.
 * The JSON is the single source of truth for the Dispatch guide and Atlas
 * detail cards, so the check keeps ids stable, seasons bounded, sources
 * present, and unsafe or placeholder text out of the public facade.
 *
 * Usage: node scripts/easter-egg-check.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const raw = JSON.parse(
  readFileSync(new URL("../content/easter-eggs.json", import.meta.url), "utf8"),
);

let failures = 0;
function check(description, ok, detail) {
  if (ok) {
    console.log("  ok   " + description);
    return;
  }
  failures += 1;
  console.error("  FAIL " + description);
  if (detail) console.error("       " + detail);
}

const allowedSeasons = new Set(["spring", "summer", "fall", "winter"]);
const allowedCoordinateBasis = new Set(["local-park-path", "local-river-path", "transit-station-proxy"]);
const minimumCounts = { spring: 8, summer: 8, fall: 8, winter: 8 };
const forbidden = /lorem|placeholder|todo|\btbd\b|employer internal|metaglasses|issue name|repository name/i;

check("the file is marked public safe", raw.public_safe_reviewed === true);
check("records is an array", Array.isArray(raw.records));

const ids = new Set();
const titles = new Set();
const counts = { spring: 0, summer: 0, fall: 0, winter: 0 };
const coordinateCounts = {};
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

for (const record of raw.records) {
  check(
    "record id is kebab-case: " + record.id,
    typeof record.id === "string" && idPattern.test(record.id),
  );
  check("record id is unique: " + record.id, !ids.has(record.id));
  ids.add(record.id);
  check("record season is allowed: " + record.id, allowedSeasons.has(record.season));
  if (allowedSeasons.has(record.season)) counts[record.season] += 1;
  check(
    "record fields are non-empty: " + record.id,
    ["title", "teaser", "detail", "category", "neighborhood", "touchNote"].every(
      (field) => typeof record[field] === "string" && record[field].trim().length > 0,
    ),
  );
  check(
    "record text has no placeholder or unsafe phrase: " + record.id,
    !forbidden.test(
      [record.title, record.teaser, record.detail, record.neighborhood, record.category, record.touchNote].join(" "),
    ),
  );
  check("sources array is non-empty: " + record.id, Array.isArray(record.sources) && record.sources.length > 0);
  for (const source of record.sources ?? []) {
    check(
      "source has a title: " + record.id,
      typeof source.title === "string" && source.title.trim().length > 0,
    );
    check(
      "source url is https: " + record.id,
      typeof source.url === "string" && source.url.startsWith("https://"),
    );
    try {
      new URL(source.url);
    } catch {
      check("source url parses: " + record.id, false, source.url);
    }
  }
  check(
    "detail is substantive: " + record.id,
    typeof record.detail === "string" && record.detail.trim().length >= 80,
  );
  check("record title is unique: " + record.id, !titles.has(record.title));
  titles.add(record.title);
  if (record.artKey !== undefined) {
    check("artKey is kebab-case: " + record.id, idPattern.test(record.artKey));
  }
  const hasCoordinate = record.coordinate !== undefined;
  check(
    "coordinate fields are paired: " + record.id,
    hasCoordinate === (record.coordinateBasis !== undefined) &&
      hasCoordinate === (record.coordinateSource !== undefined),
    hasCoordinate ? JSON.stringify(record.coordinate ?? null) : "record intentionally has no coordinate",
  );
  if (hasCoordinate) {
    const coordinate = record.coordinate ?? {};
    check(
      "map coordinate is valid: " + record.id,
      Number.isFinite(coordinate.latitude) && Number.isFinite(coordinate.longitude) &&
        coordinate.latitude > 41.6 && coordinate.latitude < 42.1 &&
        coordinate.longitude > -88.5 && coordinate.longitude < -87.4,
      JSON.stringify(coordinate),
    );
    check(
      "coordinate basis is honest: " + record.id,
      allowedCoordinateBasis.has(record.coordinateBasis),
      String(record.coordinateBasis),
    );
    check(
      "coordinate source names local content: " + record.id,
      typeof record.coordinateSource === "string" && record.coordinateSource.startsWith("content/") && record.coordinateSource.length > 12,
      String(record.coordinateSource),
    );
    if (allowedCoordinateBasis.has(record.coordinateBasis)) {
      coordinateCounts[record.coordinateBasis] = (coordinateCounts[record.coordinateBasis] ?? 0) + 1;
    }
  }
}

for (const [season, minimum] of Object.entries(minimumCounts)) {
  check(season + " has at least " + minimum + " records", counts[season] >= minimum, "got " + counts[season]);
}

check("the field guide has at least 40 records", raw.records.length >= 40, "got " + raw.records.length);
check(
  "map anchors use honest local sources",
  Object.entries(coordinateCounts).every(([basis, count]) => allowedCoordinateBasis.has(basis) && Number.isFinite(count) && count > 0),
  JSON.stringify(coordinateCounts),
);

console.log(
  failures === 0
    ? "easter-egg-check: PASS (" + raw.records.length + " records, " + JSON.stringify(coordinateCounts) + " map anchors)"
    : "easter-egg-check: FAIL (" + failures + ")",
);
process.exit(failures === 0 ? 0 : 1);
