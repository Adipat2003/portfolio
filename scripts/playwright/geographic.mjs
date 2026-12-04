import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GeoJSONVT } from "@maplibre/geojson-vt";
import { fromGeojsonVt } from "@maplibre/vt-pbf";

const bin = process.env.PATH?.split(path.delimiter).find((dir) => existsSync(path.join(dir, "playwright")));
if (!bin) throw new Error("Put an existing Playwright CLI on PATH; see scripts/playwright/README.md");
const { chromium } = createRequire(realpathSync(path.join(bin, "playwright")))("playwright");
const base = process.env.BASE_URL ?? "http://127.0.0.1:8270/portfolio/";
const screenshots = process.env.SCREENSHOT_DIR;
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
// Locally generated fixture geometry. It does not represent real buildings.
const box = (west, south, east, north, properties = {}) => ({ type: "Feature", properties, geometry: { type: "Polygon", coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] } });
const index = (features) => new GeoJSONVT({ type: "FeatureCollection", features }, { maxZoom: 14 });
const buildings = index([box(-87.63, 41.88, -87.629, 41.881, { render_height: 100 }), box(-87.632, 41.88, -87.631, 41.881, { render_height: 150, hide_3d: true })]);
const water = index([box(-87.645, 41.886, -87.615, 41.887)]);
const roads = index([{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[-87.64, 41.86], [-87.64, 41.9], [-87.61, 41.9]] } }]);
const cityBuildings = index([box(-87.63, 41.88, -87.629, 41.881, { height: 100 })]);
const style = { version: 8, sources: { fixture: { type: "vector", tiles: ["https://fixture.invalid/tiles/{z}/{x}/{y}.pbf"], maxzoom: 14 } }, layers: [
 { id: "background", type: "background", paint: { "background-color": "#11232d" } },
 { id: "water", type: "fill", source: "fixture", "source-layer": "water", paint: { "fill-color": "#224d66" } },
 { id: "roads", type: "line", source: "fixture", "source-layer": "roads", paint: { "line-color": "#647782", "line-width": 2 } },
 { id: "footprints", type: "fill", source: "fixture", "source-layer": "building", paint: { "fill-color": "#425664" } },
] };
function encodedTile(url, layers) {
 const [, z, x, y] = new URL(url).pathname.match(/\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
 return Buffer.from(fromGeojsonVt(Object.fromEntries(Object.entries(layers).map(([name, tiles]) => [name, tiles.getTile(Number(z), Number(x), Number(y)) ?? { features: [] }]))));
}
const failures = [], results = [], matrix = [];
async function setup(viewport = { width: 1440, height: 900 }, mode = "fixture") {
 const page = await browser.newPage({ viewport });
 page.setDefaultTimeout(8_000);
 page.on("pageerror", (error) => failures.push(error.message));
 page.on("console", (message) => { if (message.type() === "error") console.error(message.text().slice(0, 500)); });
 let styleRequests = 0, tileRequests = 0, failedTiles = 0, failTiles = false, failCity = mode === "city-delayed", release;
 const cityRequests = new Set(), cityResponses = new Set();
 page.on("response", (response) => {
  if (response.ok() && response.url().includes("/atlas-city/buildings/14/")) cityResponses.add(response.url());
 });
 const gate = new Promise((resolve) => { release = resolve; });
 await page.route("https://tiles.openfreemap.org/**", (route) => {
  styleRequests++;
  return mode === "unavailable" ? route.abort() : route.fulfill({ contentType: "application/json", body: JSON.stringify(style) });
 });
 await page.route("https://fixture.invalid/tiles/**", async (route) => {
  tileRequests++;
  if (mode === "delayed") await gate;
  if (failTiles) { failedTiles++; return route.abort(); }
  return route.fulfill({ contentType: "application/x-protobuf", body: encodedTile(route.request().url(), { building: buildings, water, roads }) });
 });
 await page.route("**/atlas-city/buildings/**/*.pbf", async (route) => {
  const url = route.request().url();
  cityRequests.add(url);
  if (mode === "city-delayed") {
   await gate;
   return failCity ? route.abort() : route.continue();
  }
  return route.fulfill({ contentType: "application/x-protobuf", body: encodedTile(url, { buildings: cityBuildings }) });
 });
 await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
 await page.route("**/positions", (route) => route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ available: true, trains: [], as_of: new Date().toISOString() }) }));
 await page.route("**/transit?*", (route) => route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ available: true, arrivals: [], as_of: new Date().toISOString() }) }));
 await page.route("**/willis-lighting", (route) => route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" }));
 return { page, requests: () => styleRequests, tiles: () => tileRequests, failedTiles: () => failedTiles, release, cityRequests, cityResponses, recoverCity: () => { failCity = false; }, fail: () => { failTiles = true; } };
}
async function viewportScreenshot(page, format = "png") {
 const session = await page.context().newCDPSession(page);
 try {
  const { data } = await session.send("Page.captureScreenshot", { format, ...(format === "jpeg" && { quality: 88 }) });
  return Buffer.from(data, "base64");
 } finally { await session.detach(); }
}
async function capture(page, name) {
 if (!screenshots) return;
 mkdirSync(screenshots, { recursive: true });
 writeFileSync(path.join(screenshots, `${name}.jpg`), await viewportScreenshot(page, "jpeg"));
}
async function verifyUnderlay(page) {
 const screenshot = await viewportScreenshot(page);
 const colors = await page.evaluate(async (bytes) => {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  let water = 0, roads = 0;
  for (let i = 0; i < pixels.length; i += 4) {
   if (pixels[i] === 34 && pixels[i + 1] === 77 && pixels[i + 2] === 102) water++;
   if (pixels[i] === 100 && pixels[i + 1] === 119 && pixels[i + 2] === 130) roads++;
  }
  return { water, roads };
 }, [...screenshot]);
 assert.ok(colors.water > 10 && colors.roads > 10, `fixture water and road pixels stay on screen: ${JSON.stringify(colors)}`);
}
async function ready(page) {
 await page.locator('.rail-map-pane[data-renderer="vector"]').waitFor({ timeout: 25_000 }).catch(async (error) => {
  console.error({ url: page.url(), title: await page.title(), errors: failures, dom: await page.evaluate(() => ({ pane: document.querySelector(".rail-map-pane")?.outerHTML.slice(0, 500), state: document.querySelector(".geographic-map")?.dataset, bounds: document.querySelector(".rail-map-pane")?.getBoundingClientRect().toJSON() })) });
  throw error;
 });
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.renderedRoutes) > 0);
}
async function zoomForDetails(page) {
 const map = page.locator(".geographic-map");
 const button = page.getByRole("button", { name: "Zoom in", exact: true });
 for (let step = 0; step < 6; step++) {
  const zoom = Number(await map.getAttribute("data-zoom"));
  if (zoom >= 14.3) return;
  await button.press("Enter");
  await page.waitForFunction((before) => Number(document.querySelector(".geographic-map")?.dataset.zoom) > before + .1, zoom);
 }
}
try {
 if (process.env.GEOGRAPHIC_CITY_ONLY !== "1") {
 const live = await setup(), { page } = live;
 await page.goto(`${base}#atlas`);
 await page.locator(".ride-stage").waitFor();
 assert.match(await page.title(), /The Atlas/);
 assert.equal(live.requests(), 0, "vector resources are lazy until map entry");
 await page.locator(".rail-network").evaluate((element) => element.scrollIntoView());
 await ready(page);
 console.log("vector ready");
 assert.equal(live.cityRequests.size, 0, "a flat city view does not load building tiles");
 assert.equal(await page.locator(".maplibregl-canvas").count(), 1);
 assert.equal(await page.locator(".rail-map-svg").isVisible(), false);
 await page.getByRole("button", { name: "3D tilted map", exact: true }).click();
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.pitch) > 54);
 await page.getByRole("button", { name: "Loop", exact: true }).press("Enter");
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.zoom) > 12);
 for (let step = 0; step < 3; step++) await page.getByRole("button", { name: "Zoom in", exact: true }).press("Enter");
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.renderedBuildings) > 0).catch(async (error) => {
  console.error("extrusion camera", await page.locator(".geographic-map").evaluate((map) => ({ ...map.dataset })));
  throw error;
 });
 assert.ok([...live.cityRequests].every((url) => url.includes("/atlas-city/buildings/14/")), "the city source uses bounded z14 XYZ requests");
 await capture(page, "vector-3d-fixture");
 await page.getByRole("button", { name: "2D", exact: true }).click();
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.pitch) < 1);
 await page.locator(".maplibregl-canvas").focus();
 await page.keyboard.press("Shift+ArrowUp");
 await page.keyboard.press("Shift+ArrowRight");
 await page.waitForTimeout(450);
 assert.equal(Number(await page.locator(".geographic-map").getAttribute("data-pitch")), 0, "2D stays flat under keyboard pitch gestures");
 assert.equal(Number(await page.locator(".geographic-map").getAttribute("data-bearing")), 0, "2D stays north-up under keyboard rotation gestures");
 await page.emulateMedia({ reducedMotion: "reduce" });
 await page.getByRole("button", { name: "3D tilted map" }).click();
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.pitch) === 55);
 await page.locator(".maplibregl-canvas").focus();
 await page.keyboard.press("Shift+ArrowRight");
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.bearing) > 10);
 await page.getByRole("button", { name: "Reset north" }).click();
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.bearing) === 0);
 await page.getByRole("button", { name: "Rotate left" }).press("Enter");
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.bearing) === -30);
 await page.getByRole("button", { name: "Tilt down" }).click();
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.pitch) === 45);
 await page.getByRole("button", { name: "Loop", exact: true }).click();
 await page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.zoom) > 12);
 assert.equal(Number(await page.locator(".geographic-map").getAttribute("data-pitch")), 45, "focusing downtown preserves a manually adjusted tilt");
 assert.equal(Number(await page.locator(".geographic-map").getAttribute("data-bearing")), -30, "focusing downtown preserves a manually adjusted bearing");
 await page.locator(".maplibregl-canvas").dispatchEvent("keydown", {
  key: "6", code: "Numpad6", bubbles: true, cancelable: true,
 });
 await page.waitForFunction(() => document.querySelector(".rail-view-switch button:last-child")?.getAttribute("aria-pressed") === "false");
 await page.getByRole("button", { name: "Reset map view" }).press("Enter");
 await page.waitForFunction(() => {
  const view = document.querySelector(".geographic-map")?.dataset;
  return Number(view?.bearing) === 0 && Number(view?.pitch) === 55 && Number(view?.zoom) < 12;
 });
 assert.equal(await page.getByRole("button", { name: "Chicago", exact: true }).getAttribute("aria-pressed"), "true");
 await page.getByRole("button", { name: "2D", exact: true }).click();
 results.push("lazy resources, local worker, WebGL extrusion, 2D constraints, 3D keyboard/compass and orientation controls, pan, focus, reset, reduced motion");
 for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 600 }, { width: 820, height: 1180 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
  await page.setViewportSize(viewport);
  await page.locator(".rail-network").evaluate((element) => element.scrollIntoView());
  await page.getByRole("button", { name: "Chicago", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search stations and places", exact: true }).fill("Kimball");
  await page.getByRole("group", { name: "Matching stations" }).getByRole("button", { name: "Kimball" }).click();
  await page.waitForFunction(() => Math.abs(Number(document.querySelector(".geographic-map")?.dataset.center?.split(",")[1]) - 41.967901) < .03);
  await page.locator(".geographic-selected-label").waitFor();
  const geometry = await page.evaluate(() => {
   const r = (selector) => { const { x, y, width, height, right, bottom } = document.querySelector(selector).getBoundingClientRect(); return { x, y, width, height, right, bottom }; };
   return { viewport: { width: innerWidth, height: innerHeight }, pane: r(".rail-map-pane"), canvas: r(".maplibregl-canvas"), label: r(".geographic-selected-label"), sheet: r(".rail-sheet"), toolbar: r(".rail-topbar"), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  assert.ok(Math.abs(geometry.canvas.height - geometry.pane.height) <= 1, "canvas fills the measured map pane within one device pixel");
  assert.ok(geometry.canvas.y >= geometry.toolbar.bottom && geometry.canvas.bottom <= viewport.height);
  assert.equal(geometry.overflow, 0);
  assert.ok(geometry.label.y >= geometry.toolbar.bottom && geometry.label.bottom <= viewport.height, `station clears controls at ${viewport.width}: ${JSON.stringify(geometry)}`);
  assert.ok(geometry.label.right <= viewport.width && geometry.label.x >= 0);
  assert.ok(geometry.label.right <= geometry.sheet.x || geometry.label.x >= geometry.sheet.right || geometry.label.bottom <= geometry.sheet.y || geometry.label.y >= geometry.sheet.bottom, `station clears detail panel at ${viewport.width}: ${JSON.stringify(geometry)}`);
  matrix.push(geometry);
  await capture(page, `vector-station-${viewport.width}`);
  await page.getByRole("button", { name: "Close map details" }).press("Escape");
 }
 results.push("five-width vector geometry, selected station/card clearance, search and Escape");
 await page.setViewportSize({ width: 1440, height: 900 });
 await page.getByRole("button", { name: "Food places and layers" }).click();
 await page.getByRole("button", { name: /Bavette/ }).click();
 assert.match(await page.locator(".rail-sheet").innerText(), /temporary closure/);
 await page.getByRole("button", { name: "Close map details" }).click();
 live.fail();
 for (let step = 0; step < 2; step++) { await page.getByRole("button", { name: "Zoom in", exact: true }).click(); await page.waitForTimeout(450); }
 assert.ok(live.failedTiles() > 0, "the recoverable failure test exercised a real tile request");
 assert.equal(await page.locator(".geographic-map").getAttribute("data-state"), "ready", "isolated tile errors retain the usable renderer");
 await page.locator(".maplibregl-canvas").evaluate((canvas) => canvas.dispatchEvent(new Event("webglcontextlost")));
 await page.getByText("Vector map unavailable. Local flat reference map shown.").waitFor();
 assert.ok(await page.getByRole("button", { name: "3D tilted map" }).isDisabled());
 await page.close();
 results.push("food selection, recoverable resource failure, fatal WebGL fallback");
 const delayed = await setup({ width: 1440, height: 900 }, "delayed");
 await delayed.page.goto(`${base}#map`);
 await delayed.page.locator(".maplibregl-canvas").waitFor({ state: "attached" });
 await delayed.page.getByRole("button", { name: "Loop", exact: true }).click();
 await delayed.page.waitForTimeout(400);
 delayed.release();
 await ready(delayed.page);
 assert.ok(Number(await delayed.page.locator(".geographic-map").getAttribute("data-zoom")) > 12, "latest camera survives delayed initial tiles");
 await delayed.page.close();
 results.push("camera selection during delayed initialization");
 }
 const city = await setup({ width: 1440, height: 900 }, "city-delayed");
 await city.page.goto(`${base}#map`);
 await ready(city.page);
 await city.page.emulateMedia({ reducedMotion: "reduce" });
 await city.page.getByRole("button", { name: "3D tilted map" }).click();
 await city.page.getByRole("button", { name: "Loop", exact: true }).click();
 await city.page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.zoom) > 12);
 await zoomForDetails(city.page);
 if (!city.cityRequests.size) await city.page.waitForRequest((request) => request.url().includes("/atlas-city/buildings/14/"));
 const cityMap = city.page.locator(".geographic-map");
 assert.equal(await cityMap.getAttribute("data-state"), "ready", "pending city tiles leave streets and CTA visible");
 assert.equal(city.cityResponses.size, 0, "the cold-load gate holds all city responses");
 await verifyUnderlay(city.page);
 const pose = await cityMap.getAttribute("data-center");
 await capture(city.page, "city-tiles-pending");
 city.release();
 await city.page.getByRole("button", { name: /Retry map details/ }).waitFor();
 assert.equal(await cityMap.getAttribute("data-state"), "ready", "failed city tiles leave the basemap ready");
 await verifyUnderlay(city.page);
 city.recoverCity();
 await city.page.getByRole("button", { name: /Retry map details/ }).click();
 await city.page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.renderedBuildings) > 0);
 assert.equal(await cityMap.getAttribute("data-center"), pose, "retrying only city tiles preserves the camera");
 const downtownResponses = new Set(city.cityResponses);
 assert.ok(downtownResponses.size > 0, "retry downloads actual downtown tiles");
 await city.page.getByRole("searchbox", { name: "Search stations and places" }).fill("Kimball");
 await city.page.getByRole("group", { name: "Matching stations" }).getByRole("button", { name: "Kimball" }).click();
 await city.page.locator(".geographic-selected-label").waitFor();
 await city.page.waitForFunction(() => Math.abs(Number(document.querySelector(".geographic-map")?.dataset.center?.split(",")[1]) - 41.967901) < .03);
 await zoomForDetails(city.page);
 if (![...city.cityResponses].some((url) => !downtownResponses.has(url))) {
  await city.page.waitForResponse((response) => response.ok() && response.url().includes("/atlas-city/buildings/14/") && !downtownResponses.has(response.url()));
 }
 await city.page.waitForFunction(() => Number(document.querySelector(".geographic-map")?.dataset.renderedBuildings) > 0);
 await capture(city.page, "city-tiles-kimball");
 await city.page.close();
 results.push(`citywide z14 streaming (${downtownResponses.size} downtown tiles, ${city.cityResponses.size - downtownResponses.size} additional tiles at Kimball), independent streets and water, building-only retry without camera reset`);
 const broken = await setup({ width: 390, height: 844 }, "unavailable");
 await broken.page.goto(`${base}#map`);
 await broken.page.getByText("Vector map unavailable. Local flat reference map shown.").waitFor();
 assert.equal(await broken.page.locator(".geographic-map").getAttribute("data-state"), "unavailable");
 const fallbackMap = broken.page.locator(".rail-map-svg");
 assert.ok(await fallbackMap.isVisible());
 const flatBox = await fallbackMap.getAttribute("viewBox");
 await fallbackMap.press("ArrowRight");
 assert.notEqual(await fallbackMap.getAttribute("viewBox"), flatBox, "keyboard pan still works when the vector map is unavailable");
 assert.ok(await broken.page.getByRole("button", { name: "3D tilted map" }).isDisabled());
 await broken.page.close();
 results.push("unavailable style preserves accessible flat fallback");
 assert.deepEqual(failures, []);
 console.log(JSON.stringify({ result: "passed", checks: results, matrix }, null, 2));
} finally { await browser.close(); }
