#!/usr/bin/env node
/**
 * Content checks for the seasonal Chicago field guide, over the committed JSON.
 * The JSON is the single source of truth for the Dispatch guide and future
 * Atlas detail cards, so the check keeps ids stable, seasons bounded, sources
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
const minimumCounts = { spring: 8, summer: 8, fall: 8, winter: 8 };
const forbidden = /lorem|placeholder|todo|\btbd\b|employer internal|metaglasses|issue name|repository name/i;

check("the file is marked public safe", raw.public_safe_reviewed === true);
check("records is an array", Array.isArray(raw.records));

const ids = new Set();
const titles = new Set();
const counts = { spring: 0, summer: 0, fall: 0, winter: 0 };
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
}

for (const [season, minimum] of Object.entries(minimumCounts)) {
  check(season + " has at least " + minimum + " records", counts[season] >= minimum, "got " + counts[season]);
}

check("the field guide has at least 40 records", raw.records.length >= 40, "got " + raw.records.length);

console.log(
  failures === 0
    ? "easter-egg-check: PASS (" + raw.records.length + " records)"
    : "easter-egg-check: FAIL (" + failures + ")",
);
process.exit(failures === 0 ? 0 : 1);
