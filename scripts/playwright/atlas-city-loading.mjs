import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

const binDir = process.env.PATH
  ?.split(path.delimiter)
  .find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) {
  throw new Error("Run with the npm exec command in scripts/playwright/README.md.");
}
const requireFromPlaywright = createRequire(realpathSync(path.join(binDir, "playwright")));
const { chromium } = requireFromPlaywright("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";

function tileId(url) {
  const match = new URL(url).pathname.match(/\/atlas-river\/([^/]+)\.bin\.gz$/);
  return match ? match[1] : null;
}

function unique(values) {
  return [...new Set(values)];
}

async function openAtlas(context, requests) {
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.setDefaultNavigationTimeout(60000);
  page.on("request", (request) => {
    const id = tileId(request.url());
    if (id) requests.push(id);
  });
  await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
  const canvas = page.locator(".riverfront-canvas");
  await canvas.waitFor({ timeout: 30000 });
  await page.waitForSelector(String.raw`.riverfront-canvas[data-initial-ready="true"]`, { timeout: 90000 });
  return page;
}

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const dispatch = await context.newPage();
  dispatch.setDefaultTimeout(60000);
  dispatch.setDefaultNavigationTimeout(60000);
  const dispatchRequests = [];
  dispatch.on("request", (request) => {
    const id = tileId(request.url());
    if (id) dispatchRequests.push(id);
  });
  await dispatch.goto(new URL("#dispatch", baseUrl).href, { waitUntil: "domcontentloaded" });
  await dispatch.locator("#view-dispatch").waitFor({ timeout: 30000 });
  assert.deepEqual(unique(dispatchRequests), [], "the Dispatch requests no Atlas mesh");
  await dispatch.close();

  const requests = [];
  const page = await openAtlas(context, requests);
  const canvas = page.locator(".riverfront-canvas");
  assert.equal(await canvas.getAttribute("data-city-ready"), "true");
  assert.ok(requests.includes("city-overview"), "first frame includes the city overview");
  assert.ok(requests.includes("west-loop"), "first frame includes the west seam mesh");
  assert.ok(requests.includes("near-south-side"), "first frame includes the south seam mesh");
  assert.deepEqual(unique(requests), requests, "the first frame requests each mesh once");

  const box = await canvas.boundingBox();
  assert.ok(box && box.width > 100 && box.height > 100, "the WebGL canvas has a real size");
  await page.mouse.move(box.x + box.width * .5, box.y + box.height * .55);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .58, box.y + box.height * .63, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await page.waitForSelector(String.raw`.riverfront-canvas[data-neighborhoods]`, { timeout: 20000 });
  assert.deepEqual(unique(requests), requests, "panning does not refetch a resident mesh");

  await page.locator(".riverfront-disclosure summary", { hasText: "Map view" }).click();
  await page.getByLabel("Go to").selectOption("Wrigleyville");
  await page.waitForSelector(String.raw`.riverfront-canvas[data-destination-ready="true"]`, { timeout: 45000 });
  assert.ok(requests.includes("chicago-r09-c06"), "Wrigleyville prepares its neighborhood mesh");
  assert.deepEqual(unique(requests), requests, "a destination jump does not refetch a resident mesh");
  assert.equal(await canvas.getAttribute("data-destination-ready"), "true");
  await context.close();

  const fixtureContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const fixtureRequests = [];
  const fixturePage = await openAtlas(fixtureContext, fixtureRequests);
  await fixturePage.route(/(\/atlas-river\/chicago-r09-c06\.bin\.gz)$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const fixtureCanvas = fixturePage.locator(".riverfront-canvas");
  const fixtureBox = await fixtureCanvas.boundingBox();
  assert.ok(fixtureBox && fixtureBox.width > 100 && fixtureBox.height > 100, "the delayed canvas keeps a real size");
  await fixturePage.locator(".riverfront-disclosure summary", { hasText: "Map view" }).click();
  await fixturePage.getByLabel("Go to").selectOption("Wrigleyville");
  await fixturePage.waitForTimeout(350);
  assert.equal(await fixtureCanvas.getAttribute("data-initial-ready"), "true",
    "the initial scene stays ready while the destination mesh is delayed");
  assert.equal(await fixtureCanvas.getAttribute("data-destination-ready"), "false",
    "the delayed destination waits before it changes the camera");
  assert.ok(fixtureBox.width > 100, "the scene keeps a viewport while the destination loads");
  await fixturePage.waitForSelector(String.raw`.riverfront-canvas[data-destination-ready="true"]`, { timeout: 45000 });
  assert.equal(fixtureRequests.filter((id) => id === "chicago-r09-c06").length, 1,
    "the delayed destination mesh is requested exactly once");
  assert.deepEqual(unique(fixtureRequests), fixtureRequests, "the fixture has no duplicate mesh request");
  await fixtureContext.close();

  console.log("atlas-city-loading smoke: dispatch, initial frame, pan, destination, and delayed destination passed");
} finally {
  await browser.close();
}
