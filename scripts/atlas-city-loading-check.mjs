import assert from "node:assert/strict";
import { CITY_DESTINATIONS, CITY_EDGE_MARGIN, CITY_GPU_TILES, CITY_MIN_ZOOM, CITY_OVERVIEW, cityWarmQueue,
  initialCityDetails, nearbyCityDetails, planCityDestination } from "../src/lib/atlas-city.ts";
import neighborhoods from "../content/atlas-neighborhoods.json" with { type: "json" };
import meshes from "../content/atlas-city-meshes.json" with { type: "json" };

const detailIds = [...neighborhoods, ...meshes.tiles].map((tile) => tile.id);
const uniqueIds = new Set(detailIds);
assert.equal(uniqueIds.size, detailIds.length, "city tile ids are unique");
assert.equal(uniqueIds.size, 67, "65 city tiles plus two downtown pilots");
assert.ok(!uniqueIds.has(CITY_OVERVIEW.id), "overview is not a street detail tile");

const [west, east, north, south] = CITY_OVERVIEW.bounds;
for (const { id, bounds } of [...neighborhoods, ...meshes.tiles]) {
  const [tileWest, tileEast, tileNorth, tileSouth] = bounds;
  assert.ok([tileWest, tileEast, tileNorth, tileSouth].every(Number.isFinite), id + " has finite bounds");
  assert.ok(tileWest >= west && tileEast <= east && tileNorth >= north && tileSouth <= south,
    id + " stays inside the overview");
  assert.ok(tileWest < tileEast && tileNorth < tileSouth, id + " has positive bounds");
}

const willis = [-282.44, 657.10];
const initial = initialCityDetails(...willis, 2300);
assert.ok(initial.includes("west-loop"), "initial scene closes the west seam");
assert.ok(initial.includes("near-south-side"), "initial scene closes the south seam");
assert.ok(initial.length <= CITY_GPU_TILES + 2, "initial set stays bounded");
assert.equal(new Set(initial).size, initial.length, "initial set has no duplicate mesh");

const warm = cityWarmQueue();
assert.equal(warm.length, 67, "warm queue covers every city detail mesh");
assert.equal(new Set(warm).size, warm.length, "warm queue has no duplicate mesh");
const warmResident = cityWarmQueue(["west-loop", "near-south-side"]);
assert.ok(!warmResident.includes("west-loop") && !warmResident.includes("near-south-side"),
  "resident meshes are not warmed again");
assert.deepEqual(cityWarmQueue(warm, true), [], "Save-Data skips bulk warm-up");

for (const { name, point } of CITY_DESTINATIONS) {
  const destination = planCityDestination(point, .5);
  assert.ok(destination.length > 0 && destination.length <= CITY_GPU_TILES,
    name + " destination prepares bounded detail");
  const pan = [point[0] - willis[0], point[1] - willis[1]];
  assert.ok(Math.hypot(...pan) > 0, name + " is away from the opening pose");
}
assert.deepEqual(planCityDestination([0, 0], CITY_MIN_ZOOM), [],
  "the overview view requests no street-scale tile");
assert.ok(CITY_EDGE_MARGIN >= 2600, "the camera stays away from an untextured overview edge");

console.log("atlas-city-loading-check: initial details, destination plans, warm queue, bounds, and Save-Data passed");
