import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import neighborhoods from "../content/atlas-neighborhoods.json" with { type: "json" };
import meshes from "../content/atlas-city-meshes.json" with { type: "json" };

const cityModule = new URL("../src/lib/atlas-city.ts", import.meta.url).href;
const cityImports = registerHooks({
  resolve(specifier, context, next) {
    return next(context.parentURL === cityModule && specifier === "./atlas-geo" ? `${specifier}.ts` : specifier, context);
  },
});
const { CITY_DESTINATIONS, CITY_EDGE_MARGIN, CITY_GPU_TILES, CITY_MIN_ZOOM, CITY_OVERVIEW, cityFoliageAsset, cityWarmQueue,
  initialCityDetails, nearbyCityDetails, planCityDestination } = await import(cityModule);
cityImports.deregister();

const detailIds = [...neighborhoods, ...meshes.tiles].map((tile) => tile.id);
const uniqueIds = new Set(detailIds);
assert.equal(uniqueIds.size, detailIds.length, "city tile ids are unique");
assert.equal(uniqueIds.size, 67, "65 city tiles plus two downtown pilots");
assert.ok(!uniqueIds.has(CITY_OVERVIEW.id), "overview is not a street detail tile");
const foliageTiles = meshes.tiles.filter((tile) => tile.sourceTrees > 0);
assert.equal(foliageTiles.reduce((sum, tile) => sum + tile.sourceTrees, 0), 20_191,
  "the foliage records preserve every downloaded valid tree node");
assert.equal(foliageTiles.reduce((sum, tile) => sum + tile.treeInstances, 0), 20_191,
  "no tree sampling is applied after source validation");
assert.equal(foliageTiles.length, 54, "only tiles with source trees request a foliage asset");
for (const tile of meshes.tiles) {
  const foliage = cityFoliageAsset(tile.id);
  assert.equal(Boolean(foliage), tile.sourceTrees > 0, tile.id + " foliage asset presence matches source data");
  if (foliage) assert.equal(foliage.triangles, tile.sourceTrees * 8, tile.id + " preserves every source tree");
}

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

console.log("atlas-city-loading-check: full source foliage, initial details, destination plans, warm queue, bounds, and Save-Data passed");
