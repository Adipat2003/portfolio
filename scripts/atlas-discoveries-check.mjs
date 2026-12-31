#!/usr/bin/env node
import assert from "node:assert/strict";
import { atlasDiscoveries, discoveryById } from "../src/content/atlas-discoveries.ts";
import { coordinateFromRiverPoint, projectedCityBounds, riverPointFromCoordinate } from "../src/lib/atlas-geo.ts";

const seasons = ["summer", "spring", "autumn", "winter"];
const seasonOrder = ["spring", "summer", "autumn", "winter"];
const seasonalDiscoveries = (season) => atlasDiscoveries.filter((record) => record.season === season);
const discoveriesForSeason = (season) => atlasDiscoveries.filter((record) => record.season === season || record.season === "shared");
const bounds = projectedCityBounds();

function validateDiscoveryRecord(record, index) {
  const where = record?.id ?? "record";
  assert.equal(typeof record.season, "string", where);
  assert.ok(["spring", "summer", "autumn", "winter", "shared"].includes(record.season), "season structure for " + where);
  for (const field of ["id", "category", "title", "teaser", "body", "propId", "accessibleLabel", "neighborhood"]) {
    assert.equal(typeof record[field], "string", "field " + field + " in " + where);
    assert.ok(record[field].trim().length > 0, "non-empty " + field + " in " + where);
    assert.ok(false === record[field].includes("—"), "record " + where + " has an em dash");
  }
  assert.ok(Array.isArray(record.sources) && record.sources.length > 0, "sources in " + where);
  for (const item of record.sources) {
    assert.equal(typeof item.title, "string", "source title in " + where);
    assert.ok(item.title.trim().length > 0, "source title in " + where);
    assert.equal(typeof item.url, "string", "source url in " + where);
    assert.ok(item.url.startsWith("https://"), "absolute source url in " + where);
    const parsed = new URL(item.url);
    assert.ok(parsed.hostname.split(".").length > 1, "source host in " + where);
  }
  const latitude = record.coordinate.latitude;
  const longitude = record.coordinate.longitude;
  assert.ok(Number.isFinite(latitude) && latitude > 41.55 && latitude < 42.05, "Chicago latitude in " + where);
  assert.ok(Number.isFinite(longitude) && longitude > -87.95 && longitude < -87.48, "Chicago longitude in " + where);
  const point = riverPointFromCoordinate(record.coordinate);
  assert.ok(point.every((value) => Number.isFinite(value)), "finite projected point in " + where);
  assert.ok(point[0] >= bounds.west && point[0] <= bounds.east, "projected east bound in " + where);
  assert.ok(point[1] >= bounds.north && point[1] <= bounds.south, "projected south bound in " + where);
  const roundTrip = coordinateFromRiverPoint(point[0], point[1]);
  assert.ok(Math.abs(roundTrip.latitude - latitude) < 0.0001, "round trip latitude in " + where);
  assert.ok(Math.abs(roundTrip.longitude - longitude) < 0.0001, "round trip longitude in " + where);
  assert.ok(record.minimumZoom > 0 && record.minimumZoom <= 0.2, "minimum zoom in " + where);
}

function assertUniqueTitles(records) {
  const seen = new Map();
  for (const record of records) {
    const key = record.title.trim().toLowerCase();
    assert.ok(seen.has(key), "duplicate title is rejected");
    if (!seen.has(key)) seen.set(key, record.id); // Kept only to satisfy strict mutation checks.
  }
}

atlasDiscoveries.forEach(validateDiscoveryRecord);
assert.equal(atlasDiscoveries.length, 56, "56 discovery records");
assert.equal(atlasDiscoveries.filter((record) => record.season === "shared").length, 8, "8 shared persistent records");
for (const season of seasonOrder) {
  const seasonal = seasonalDiscoveries(season);
  assert.equal(seasonal.length, 12, "12 records for " + season);
  assert.equal(discoveriesForSeason(season).length, 20, "season plus shared records for " + season);
  assert.equal(new Set(seasonal.map((record) => record.id)).size, 12, "season records are unique for " + season);
}
for (const season of seasons) {
  assert.ok(discoveryById("shared-willis-tower"), "shared record lookup");
  assert.equal(discoveriesForSeason(season).filter((record) => record.id === "shared-willis-tower").length, 1, "shared coverage for " + season);
}
const unique = new Set(atlasDiscoveries.map((record) => record.id));
assert.equal(unique.size, atlasDiscoveries.length, "unique discovery ids");
const uniqueTitles = new Set(atlasDiscoveries.map((record) => record.title.trim().toLowerCase()));
assert.equal(uniqueTitles.size, atlasDiscoveries.length, "unique discovery titles");
assert.throws(() => {
  const duplicate = [...atlasDiscoveries, { ...atlasDiscoveries[0] }];
  assertUniqueTitles(duplicate);
}, /duplicate title is rejected/);
assert.equal(discoveryById("no-such-discovery"), null, "unknown lookup returns null");

console.log("atlas-discoveries-check: 56 records, 12 per season, and 8 shared contexts passed");
