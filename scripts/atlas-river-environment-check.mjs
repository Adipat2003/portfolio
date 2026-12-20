import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { fetchRiverObservation, getRiverEnvironment, parseRiverObservation } from "../src/lib/atlas-river-environment.ts";
import { riverSeasonForMonth, riverSeasonThemes } from "../src/content/atlas-seasons.ts";

// Resolve the same extensionless import that Next resolves in the browser bundle.
const previewModule = new URL("../src/lib/atlas-river-preview.ts", import.meta.url).href;
const previewImports = registerHooks({
  resolve(specifier, context, next) {
    return next(context.parentURL === previewModule && ["./atlas-river-environment", "../content/atlas-seasons"].includes(specifier) ? `${specifier}.ts` : specifier, context);
  },
});
const { riverPreview } = await import(previewModule);
previewImports.deregister();

// JPL Horizons observer ephemerides for 41.8848 N, 87.6325 W, 0.18 km.
// Targets Sun (10) and Moon (301), airless elevation, quantities 4, 10, 13.
// https://ssd.jpl.nasa.gov/horizons/manual.html
const fixtures = [
  ["2026-06-21T00:00Z", [289.062799, 14.027179, 1887.948], [199.565887, 49.012639, 1894.614, 40.69336]],
  ["2026-06-21T06:00Z", [1.945239, -24.655125, 1887.868], [277.815678, -7.222241, 1859.766, 42.89169]],
  ["2026-06-21T18:00Z", [185.495442, 71.483976, 1887.921], [94.198761, 1.536262, 1850.523, 49.21557]],
  ["2026-12-21T00:00Z", [253.872840, -17.473762, 1950.039], [108.393638, 50.038898, 1979.186, 86.79945]],
  ["2026-12-21T06:00Z", [8.313557, -71.396134, 1950.021], [258.149092, 46.385024, 1985.153, 88.14991]],
  ["2026-12-21T18:00Z", [182.846052, 24.623446, 1950.208], [36.256450, -15.431077, 1964.502, 92.15118]],
];

function near(actual, expected, tolerance, subject) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${subject}: expected ${expected}, received ${actual}`);
}

for (const [date, solar, lunar] of fixtures) {
  const { sun, moon } = getRiverEnvironment(new Date(date));
  for (const [body, [azimuth, elevation, diameter], tolerance] of [[sun, solar, 0.07], [moon, lunar, 0.15]]) {
    near(body.azimuth, azimuth, tolerance, `${date} azimuth`);
    near(body.elevation, elevation, tolerance, `${date} elevation`);
    near(body.angularDiameter * 3600, diameter, 6, `${date} disk width (arcseconds)`);
    near(Math.hypot(...body.direction), 1, 1e-8, `${date} normalized vector`);
  }
  near(moon.illumination * 100, lunar[3], 0.35, `${date} lunar illumination percentage`);
}

const at = (date) => getRiverEnvironment(new Date(date));
assert.ok(at("2026-06-21T12:00Z").sun.direction[0] > 0, "morning sun is east");
assert.ok(at("2026-06-21T00:00Z").sun.direction[0] < 0, "evening sun is west");
assert.equal(at("2026-06-21T18:00Z").daylight, 1);
assert.equal(at("2026-06-21T06:00Z").night, 1);
assert.equal(at("2026-01-30T18:00Z").foliage.cover, 0);
assert.equal(at("2026-06-21T18:00Z").foliage.cover, 1);
assert.ok(at("2026-10-15T18:00Z").foliage.autumn > 0.8);
assert.deepEqual(at("2026-10-16T04:59Z").foliage, at("2026-10-15T18:00Z").foliage);

const now = new Date("2026-11-25T23:58Z");
const quantity = (value, unitCode) => ({ value, unitCode });
const observation = parseRiverObservation({
  properties: {
    timestamp: "2026-11-25T23:53:00+00:00",
    textDescription: "Light Rain Snow",
    cloudLayers: [{ amount: "BKN" }, { amount: "OVC" }],
    visibility: quantity(8000, "wmoUnit:m"),
    windSpeed: quantity(25.92, "wmoUnit:km_h-1"),
    windDirection: quantity(360, "wmoUnit:degree_(angle)"),
    temperature: quantity(-1, "wmoUnit:degC"),
  },
});
assert.deepEqual(getRiverEnvironment(now, observation).weather, {
  status: "current",
  observedAt: "2026-11-25T23:53:00+00:00",
  description: "Light Rain Snow",
  cloudCover: 1,
  visibilityKm: 8,
  windSpeedKmh: 25.92,
  windFromDegrees: 0,
  precipitation: "mixed",
  temperatureC: -1,
});
const stale = getRiverEnvironment(new Date("2026-11-26T02:00Z"), observation).weather;
assert.equal(stale.status, "stale");
assert.equal(stale.observedAt, observation.observedAt);
assert.equal(stale.description, observation.description);
assert.equal(stale.precipitation, null);
assert.equal(stale.cloudCover, null);
assert.equal(getRiverEnvironment(new Date("2026-11-25T23:00Z"), observation).weather.status, "unavailable");
assert.equal(getRiverEnvironment(now).weather.status, "unavailable");
assert.equal(parseRiverObservation({ properties: { timestamp: "bad", textDescription: "Snow" } }), null);
assert.equal(parseRiverObservation({ properties: { timestamp: observation.observedAt } }), null);
assert.equal(parseRiverObservation({ properties: {
  timestamp: observation.observedAt,
  textDescription: "Rain in Vicinity Ice Pellets",
  presentWeather: [{ weather: "rain", inVicinity: true }, { weather: "ice_pellets" }],
} }).precipitation, "snow");
assert.equal(parseRiverObservation({ properties: {
  timestamp: observation.observedAt,
  textDescription: "Flurries",
} }).precipitation, "snow");
assert.equal(await fetchRiverObservation(AbortSignal.abort()), null);

const sceneTime = (date, hour) => riverPreview(new Date(date), null, hour, "live", "auto").sceneTime.toISOString();
assert.equal(sceneTime("2026-11-26T00:30Z", 0), "2026-11-25T06:00:00.000Z", "use Chicago's local date");
assert.equal(sceneTime("2026-03-08T15:00Z", 0), "2026-03-08T06:00:00.000Z", "pre-transition Chicago midnight");
assert.equal(sceneTime("2026-03-08T15:00Z", 2), "2026-03-08T08:00:00.000Z", "spring skips to 03:00");
assert.equal(sceneTime("2026-11-01T18:00Z", 1), "2026-11-01T06:00:00.000Z", "fall chooses the first occurrence");
assert.equal(sceneTime("2026-11-01T18:00Z", 2), "2026-11-01T08:00:00.000Z", "fall uses standard time after the fold");
assert.equal(sceneTime("2026-11-01T07:15Z", "live"), "2026-11-01T07:15:00.000Z", "live preserves the second repeated hour");
const live = riverPreview(now, observation, "live", "live", "auto");
assert.equal(live.sceneTime, now);
assert.equal(live.simulated, false);
assert.equal(live.season, "autumn");
assert.equal(live.env.theme, riverSeasonThemes.autumn);
assert.equal(live.snow, 0);
const partlyCloudy = riverPreview(now, observation, 12, "partly-cloudy", "auto");
assert.equal(partlyCloudy.simulated, true);
assert.equal(partlyCloudy.env.daylight, 1);
assert.equal(partlyCloudy.env.weather.cloudCover, 0.46);
assert.deepEqual(partlyCloudy.liveWeather, live.liveWeather);
const fog = riverPreview(new Date("2026-11-26T02:00Z"), observation, "night", "fog", "auto");
assert.equal(fog.env.weather.precipitation, "none");
assert.ok(fog.env.weather.visibilityKm < 1);
assert.deepEqual(fog.liveWeather, stale, "preview keeps the timestamped stale observation available");
const rain = riverPreview(now, null, "live", "rain", "auto").env.weather;
const storm = riverPreview(now, null, "live", "storm", "auto").env.weather;
assert.equal(storm.precipitation, "rain");
assert.ok(storm.windSpeedKmh > rain.windSpeedKmh && storm.visibilityKm < rain.visibilityKm);

assert.deepEqual(Object.keys(riverSeasonThemes), ["spring", "summer", "autumn", "winter"]);
assert.deepEqual([2, 3, 5, 6, 8, 9, 11, 12].map(riverSeasonForMonth),
  ["winter", "spring", "spring", "summer", "summer", "autumn", "autumn", "winter"]);
const themeSignatures = new Set();
for (const [season, theme] of Object.entries(riverSeasonThemes)) {
  const colors = Object.values(theme).filter((value) => Array.isArray(value));
  assert.ok(colors.length >= 15 && colors.every((rgb) => rgb.length === 3 && rgb.every((channel) => channel >= 0 && channel <= 1)),
    `${season} has a complete in-gamut palette`);
  assert.equal(theme.bloom, season === "spring" ? 1 : 0);
  assert.equal(theme.snow > 0, season === "winter");
  assert.equal(theme.gulls, season !== "winter");
  themeSignatures.add(JSON.stringify(colors));
}
assert.equal(themeSignatures.size, 4, "each season has a distinct palette");
const winter = riverPreview(new Date("2026-07-15T18:00Z"), null, "daylight", "clear", "winter");
assert.equal(winter.season, "winter");
assert.equal(winter.env.theme, riverSeasonThemes.winter);
assert.equal(winter.snow, .82, "winter opens with its signature snow cover");
assert.equal(winter.env.weather.cloudCover, .08, "season-first scenes retain independent weather controls");
const spring = riverPreview(new Date("2026-11-25T23:58Z"), null, "daylight", "clear", "spring");
assert.equal(spring.env.theme, riverSeasonThemes.spring);
assert.equal(spring.snow, 0);
assert.equal(riverPreview(now, observation, "live", "snow", "winter").snow, .85);
console.log("atlas-river-environment-check: ephemerides, seasons, and observation fallback passed");

const { readFileSync } = await import("node:fs");
const { gunzipSync } = await import("node:zlib");
const rawMesh = readFileSync(new URL("../public/atlas-river/riverfront.bin.gz", import.meta.url));
assert.ok(rawMesh.length < 600_000, "bundled mesh remains under 600 KB");
const triangleBytes = 3 * 8 * Float32Array.BYTES_PER_ELEMENT;
const mesh = gunzipSync(rawMesh);
assert.ok(mesh.length > 0 && mesh.length % triangleBytes === 0);
const materialCounts = new Map();
const sampleSites = [
  { name: "West Adams Street", point: [-322, 605], materials: new Set() },
  { name: "Dearborn Street near Washington", point: [260, 199], materials: new Set() },
];
for (let offset = 0; offset < mesh.length; offset += 32) {
  const vertex = Array.from({ length: 8 }, (_, i) => mesh.readFloatLE(offset + i * 4));
  assert.ok(vertex.every(Number.isFinite));
  near(Math.hypot(...vertex.slice(3, 6)), 1, 0.001, "mesh normal");
  const [x, height, z, nx, ny, nz, material, seed] = vertex;
  const supported = material >= 0 && material <= 9 || material >= 16 && material <= 21 || material >= 23 && material <= 26;
  assert.ok(Number.isInteger(material) && supported && seed >= 0 && seed <= 1);
  materialCounts.set(material, (materialCounts.get(material) ?? 0) + 1);
  if (material === 4) assert.ok(height === -5 && nx === 0 && ny === 1 && nz === 0, "level water");
  if (material === 8) assert.equal(height, -6, "land stays below the water");
  if (material === 23) assert.equal(height, -5.5625, "street surfaces clear the land and stay below the river");
  if (material >= 23 && material <= 25) {
    for (const { point, materials } of sampleSites) {
      if (Math.hypot(x - point[0], z - point[1]) < 42) materials.add(material);
    }
  }
}
for (const material of [0, 1, 2, 3, 4, 5, 7, 8, 9, 16, 17, 18, 19, 20, 21]) assert.ok(materialCounts.get(material) > 0);
for (const material of [23, 24, 25, 26]) assert.ok(materialCounts.get(material) >= 500, `material ${material} has continuous scene coverage`);
for (const { name, materials } of sampleSites) {
  assert.deepEqual([...materials].sort(), [23, 24, 25], `${name} has street, sidewalk, and painted markings`);
}
console.log("atlas-river-environment-check: river mesh, water level, streets, sidewalks, crossings, and roof edges passed");

const rendererImports = registerHooks({
  resolve(specifier, context, next) {
    return next(["../content/river-landmarks", "../content/public-places", "../content/atlas-seasons", "./atlas-city", "./atlas-entities", "./atlas-geo", "./atlas-seasonal-geometry"].includes(specifier) ? `${specifier}.ts` : specifier, context);
  },
});
const { moveRiverPan, riverCamera, riverEntryZoom, RIVER_WILLIS } = await import("../src/lib/atlas-river-renderer.ts");
rendererImports.deregister();
const { CITY_DESTINATIONS, CITY_EDGE_MARGIN, CITY_GPU_TILES, CITY_MIN_ZOOM, CITY_OVERVIEW, cityDetailOpacity,
  cityOverviewCenter, nearbyCityDetails } = await import("../src/lib/atlas-city.ts");
const defaultView = { yaw: -28, pitch: 13, zoom: 1 };
const initial = riverCamera(defaultView, RIVER_WILLIS, 1.5);
assert.deepEqual(moveRiverPan(defaultView, RIVER_WILLIS, [0, 0], 70, 40), [70, -40]);
const moved = riverCamera(defaultView, RIVER_WILLIS, 1.5, [70, -40]);
near(moved.eye[0] - initial.eye[0], 70, 0.001, "pan east");
near(moved.eye[2] - initial.eye[2], -40, 0.001, "pan north");
assert.deepEqual(moved.back, initial.back, "panning does not rotate the city");
const [cityWest, cityEast, cityNorth, citySouth] = CITY_OVERVIEW.bounds;
const clamped = moveRiverPan(defaultView, RIVER_WILLIS, [0, 0], 1e6, -1e6);
near(RIVER_WILLIS[0] + clamped[0], cityEast - CITY_EDGE_MARGIN, 0.001, "east city edge");
near(RIVER_WILLIS[2] + clamped[1], citySouth - CITY_EDGE_MARGIN, 0.001, "south city edge");
const outerWest = moveRiverPan(defaultView, RIVER_WILLIS, [0, 0], -1e6, 0);
near(RIVER_WILLIS[0] + outerWest[0], cityWest + CITY_EDGE_MARGIN, 0.001, "west city edge");
assert.deepEqual(moveRiverPan(defaultView, RIVER_WILLIS, outerWest, -120, 0), outerWest);
assert.deepEqual(moveRiverPan(defaultView, RIVER_WILLIS, outerWest, 50, 0), [outerWest[0] + 50, outerWest[1]]);
assert.ok(nearbyCityDetails(0, 0, 740).includes("chicago-r07-c07"), "downtown exploration streams building infill");
assert.ok(nearbyCityDetails(-650, 500, 740).includes("west-loop"), "preloads detail before the downtown cutline");
assert.ok(nearbyCityDetails(100, 1570, 740).includes("near-south-side"), "preloads detail at the south cutline");assert.equal(cityDetailOpacity("west-loop", -1800, 500, 740), 1);
assert.ok(cityDetailOpacity("west-loop", -710, 500, 740) > 0 && cityDetailOpacity("west-loop", -710, 500, 740) < 1, "a mesh fades in across its preload margin");
assert.equal(cityDetailOpacity("west-loop", 0, 500, 740), 0);
const [centerX, centerZ] = cityOverviewCenter();
const cityPan = [centerX - RIVER_WILLIS[0], centerZ - RIVER_WILLIS[2]];
for (const aspect of [1920 / 1080, 1280 / 600, 390 / 844]) {
  const camera = riverCamera({ ...defaultView, zoom: CITY_MIN_ZOOM }, RIVER_WILLIS, aspect, cityPan);
  for (const x of [cityWest, cityEast]) {
    for (const z of [cityNorth, citySouth]) {
      const [u, v] = camera.project([x, 0, z]);
      assert.ok(u > .04 && u < .96 && v > .04 && v < .96, `Chicago bounds fit aspect ${aspect}`);
    }
  }
  assert.deepEqual(nearbyCityDetails(centerX, centerZ, camera.distance), [], "overview skips street-scale tiles");
}
for (const { name, point } of CITY_DESTINATIONS) {
  const ids = nearbyCityDetails(...point, 1500);
  assert.ok(ids.length > 0 && ids.length <= CITY_GPU_TILES, `${name} streams bounded street detail`);
  const pan = [point[0] - RIVER_WILLIS[0], point[1] - RIVER_WILLIS[2]];
  const camera = riverCamera({ ...defaultView, zoom: .5 }, RIVER_WILLIS, 390 / 844, pan);
  const [u, v] = camera.project([point[0], 0, point[1]]);
  assert.ok(u > .3 && u < .7 && v > .3 && v < .7, `${name} stays centered at street scale`);
}
const { default: neighborhoods } = await import("../content/atlas-neighborhoods.json", { with: { type: "json" } });
const usedBounds = [[-1380, 1460, -1470, 1580]];
function seamStreets(mesh, offset, edge) {
  const crossing = new Set();
  for (let i = 0; i < mesh.length; i += 32) {
    if (mesh.readFloatLE(i + 24) === 23 && mesh.readFloatLE(i + offset) === edge) {
      crossing.add(mesh.readFloatLE(i + 8 - offset));
    }
  }
  return [...crossing];
}
for (const { id, bounds: [west, east, north, south] } of neighborhoods) {
  assert.ok(usedBounds.every(([w, e, n, s]) => east <= w || west >= e || south <= n || north >= s), `${id} bounds overlap`);
  usedBounds.push([west, east, north, south]);
  const compressed = readFileSync(new URL(`../public/atlas-river/${id}.bin.gz`, import.meta.url));
  assert.ok(compressed.length < 180_000, `${id} compressed budget`);
  const bytes = gunzipSync(compressed);
  assert.ok(bytes.length % triangleBytes === 0 && bytes.length <= 8_512 * triangleBytes);
  const materials = new Set();
  for (let offset = 0; offset < bytes.length; offset += 32) {
    const [x, y, z, nx, ny, nz, material, seed] = Array.from({ length: 8 }, (_, i) => bytes.readFloatLE(offset + i * 4));
    assert.ok([x, y, z, nx, ny, nz, material, seed].every(Number.isFinite));
    assert.ok(x >= west && x <= east && z >= north && z <= south, `${id} geometry crosses the cutline`);
    near(Math.hypot(nx, ny, nz), 1, 0.001, "pilot mesh normal");
    materials.add(material);
  }
  for (const material of [0, 8, 23]) assert.ok(materials.has(material), `${id} includes roofs, land, and streets`);
  const [axis, edge] = id === "west-loop" ? [0, east] : [8, north];
  const pilotStreets = seamStreets(bytes, axis, edge);
  const downtownStreets = seamStreets(mesh, axis, edge);
  const matches = downtownStreets.filter((point) => pilotStreets.some((other) => Math.abs(other - point) <= 5));
  assert.ok(matches.length >= 2 && Math.max(...matches) - Math.min(...matches) > 75,
    `${id} continues at least two downtown streets across the cutline`);
  console.log(`${id}: ${compressed.length} compressed bytes, ${bytes.length / triangleBytes} triangles`);
}
assert.equal(riverEntryZoom(0), .76);
assert.ok(riverEntryZoom(475) > .76 && riverEntryZoom(475) < 1);
assert.equal(riverEntryZoom(950), 1);
console.log("atlas-river-environment-check: camera pan and entry zoom passed");

const blueJackson = { point: [266, 735], progress: 4 };
const jackson = riverCamera(defaultView, RIVER_WILLIS, 1.5, [0, 0], blueJackson);
assert.ok(jackson.eye[1] > 400, "the guided view stays above the Loop streets");
near(jackson.project([266, 36, 735])[0], .5, 0.001, "camera centers on the mapped station");
const state = riverCamera(defaultView, RIVER_WILLIS, 1.5, [0, 0], { point: [408, 738], progress: 5 });
near(state.eye[0] - jackson.eye[0], 142, 0.001, "Jackson transfer spans Dearborn to State");

const exploreGuide = { ...blueJackson, orbitOrigin: defaultView };
const exploreAtJackson = riverCamera(defaultView, RIVER_WILLIS, 1.5, [0, 0], exploreGuide);
assert.deepEqual(exploreAtJackson.eye, jackson.eye, "Explore starts at the guided camera");
assert.deepEqual(exploreAtJackson.back, jackson.back, "Explore retains the guided camera angle");
const dragged = moveRiverPan(defaultView, RIVER_WILLIS, [0, 0], 50, 0, exploreGuide);
const exploreAfterDrag = riverCamera(defaultView, RIVER_WILLIS, 1.5, dragged, exploreGuide);
near(Math.hypot(exploreAfterDrag.eye[0] - jackson.eye[0], exploreAfterDrag.eye[2] - jackson.eye[2]), 50, .001, "the first drag moves the guided camera");
