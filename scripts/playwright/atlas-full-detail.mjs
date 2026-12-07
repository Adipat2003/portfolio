/** Full-detail Atlas acceptance: neighborhood evidence, anchored zoom, streaming bounds. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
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
const shotDir = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null;
if (shotDir) mkdirSync(shotDir, { recursive: true });

const viewports = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "small laptop", width: 1366, height: 768 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "squarish", width: 1024, height: 768 },
  { name: "short laptop", width: 1280, height: 600 },
  { name: "tablet portrait", width: 820, height: 1180 },
  { name: "tablet landscape-ish", width: 768, height: 1024 },
  { name: "phone", width: 390, height: 844 },
];

const neighborhoods = [
  { name: "downtown", pin: null, settle: 2500 },
  { name: "logan-square", pin: "Logan Square", settle: 3000 },
  { name: "rogers-park", pin: "Rogers Park", settle: 3000 },
  { name: "hyde-park", pin: "Hyde Park", settle: 3000 },
  { name: "ohare", pin: "O\u2019Hare", settle: 3500 },
];

const report = { neighborhoods: [], zoom: [], matrix: [], network: { requests: 0, bytes: 0 } };

async function capture(page, client, name) {
  if (!shotDir) return;
  const { data } = await client.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
  writeFileSync(path.join(shotDir, `${name}.jpg`), Buffer.from(data, "base64"));
}

async function readCanvas(page) {
  return page.locator(".riverfront-canvas").evaluate((canvas) => ({
    detailIndex: canvas.dataset.detailIndex ?? "pending",
    chunks: Number(canvas.dataset.detailChunks ?? "0"),
    bytes: Number(canvas.dataset.detailBytes ?? "0"),
    requests: Number(canvas.dataset.detailRequests ?? "0"),
    cpuBytes: Number(canvas.dataset.detailCpuBytes ?? "0"),
    resident: canvas.dataset.residentTiles ?? "",
    center: canvas.dataset.cityCenter ?? "",
    zoom: Number(canvas.dataset.renderZoom ?? "0"),
    flight: canvas.dataset.cityFlight ?? "idle",
    overview: canvas.dataset.cityOverview ?? "waiting",
    anchorPx: canvas.dataset.zoomAnchorPx === undefined ? null : Number(canvas.dataset.zoomAnchorPx),
  }));
}

async function openAtlas(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  page.setDefaultNavigationTimeout(90000);
  await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
  await page.locator(".riverfront-canvas").waitFor();
  await page.waitForFunction(
    () => document.querySelector(".riverfront-canvas")?.dataset.initialReady === "true",
    undefined, { timeout: 90000 });
  return page;
}

/** Zoom out until the destination label is on screen, then fly to it. */
async function flyTo(page, name) {
  const pin = page.locator(`button.riverfront-city-label:has-text("${name}")`).first();
  const box = await page.locator(".riverfront-canvas").boundingBox();
  const positions = [[.5, .5], [.3, .5], [.7, .5], [.5, .35], [.35, .65], [.65, .6]];
  for (let attempt = 0; attempt < 40 && !(await pin.isVisible()); attempt += 1) {
    const [fx, fy] = positions[attempt % positions.length];
    await wheel(page, box.x + box.width * fx, box.y + box.height * fy, 240);
    await page.waitForTimeout(140);
  }
  await pin.waitFor({ state: "visible", timeout: 60000 });
  await pin.click();
}

async function settle(page, ms) {
  const deadline = Date.now() + ms;
  let last = -1;
  while (Date.now() < deadline) {
    const state = await readCanvas(page);
    if (state.flight === "idle" && state.chunks === last && state.chunks > 0) return state;
    last = state.chunks;
    await page.waitForTimeout(400);
  }
  return readCanvas(page);
}

async function wheel(page, x, y, deltaY) {
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, deltaY);
}

async function pinch(page, client, scale) {
  const box = await page.locator(".riverfront-canvas").boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const start = 90, end = 90 * scale;
  const touch = (type, x1, y1, x2, y2) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: [
      { x: x1, y: y1, id: 1 },
      { x: x2, y: y2, id: 2 },
    ],
  });
  await touch("touchStart", cx - start / 2, cy, cx + start / 2, cy);
  await touch("touchMove", cx - end / 2, cy, cx + end / 2, cy);
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  // Request accounting comes from the renderer's own dataset counters.
  const page = await openAtlas(context);
  const client = await context.newCDPSession(page);

  const opening = await readCanvas(page);
  assert.equal(opening.detailIndex, "ready", "the local corpus index is served");
  assert.equal(opening.overview, "ready", "the city overview is resident");
  await page.waitForTimeout(3000);
  await capture(page, client, "full-detail-downtown");

  for (const place of neighborhoods) {
    if (place.pin) await flyTo(page, place.pin);
    const state = await settle(page, place.settle);
    assert.ok(state.chunks > 0, `${place.name}: fine chunks are resident`);
    assert.ok(state.bytes > 0, `${place.name}: fine geometry is on the GPU`);
    await capture(page, client, `full-detail-${place.name}`);
    report.neighborhoods.push({
      name: place.name,
      chunks: state.chunks,
      bytes: state.bytes,
      requests: state.requests,
      cpuBytes: state.cpuBytes,
      coarseTiles: state.resident.split(",").filter((id) => id && !id.includes("/")).length,
      zoom: state.zoom,
    });
  }

  // Zoom anchoring: a landmark near each side of the view, both directions,
  // with reversals and rapid input.
  const desktopBox = await page.locator(".riverfront-canvas").boundingBox();
  const anchorPoints = [
    { name: "left", fraction: .25 },
    { name: "right", fraction: .75 },
  ];
  for (const point of anchorPoints) {
    const x = desktopBox.x + desktopBox.width * point.fraction;
    const y = desktopBox.y + desktopBox.height * .55;
    // Both directions, reversals, and rapid double input.
    const steps = [240, 240, -240, -240, 480, -480];
    for (const [index, delta] of steps.entries()) {
      await wheel(page, x, y, delta);
      await page.waitForTimeout(index === 0 ? 900 : 260);
      const state = await readCanvas(page);
      assert.ok(state.anchorPx !== null, `anchor residual is recorded at ${point.name}`);
      report.zoom.push({
        side: point.name,
        delta,
        residualPx: state.anchorPx,
        zoom: state.zoom,
      });
      assert.ok(state.anchorPx < 8, `${point.name} delta ${delta}: anchor drifts ${state.anchorPx}px`);
    }
    // Rapid input: two wheels inside one frame window.
    await wheel(page, x, y, 240);
    await wheel(page, x, y, 240);
    await page.waitForTimeout(400);
    const rapid = await readCanvas(page);
    assert.ok(rapid.anchorPx !== null && rapid.anchorPx < 8, `${point.name} rapid: ${rapid.anchorPx}px`);
    report.zoom.push({ side: point.name, delta: "rapid 2x240", residualPx: rapid.anchorPx, zoom: rapid.zoom });
  }

  // Pinch midpoint keeps its own anchor.
  await pinch(page, client, 1.6);
  await page.waitForTimeout(700);
  const pinched = await readCanvas(page);
  assert.ok(pinched.anchorPx !== null && pinched.anchorPx < 10, `pinch anchor residual ${pinched.anchorPx}`);
  report.zoom.push({ side: "pinch", step: "in", residualPx: pinched.anchorPx, zoom: pinched.zoom });
  await pinch(page, client, .6);
  await page.waitForTimeout(700);
  const pinchedOut = await readCanvas(page);
  assert.ok(pinchedOut.anchorPx !== null && pinchedOut.anchorPx < 10, `pinch-out anchor residual ${pinchedOut.anchorPx}`);
  report.zoom.push({ side: "pinch", step: "out", residualPx: pinchedOut.anchorPx, zoom: pinchedOut.zoom });

  // Throttled cold cache: coarse coverage stays while fine chunks arrive.
  const cold = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const coldPage = await cold.newPage();
  const coldClient = await cold.newCDPSession(coldPage);
  await coldClient.send("Network.enable");
  await coldClient.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 350,
    downloadThroughput: 900 * 1024,
    uploadThroughput: 900 * 1024,
  });
  coldPage.setDefaultTimeout(90000);
  coldPage.setDefaultNavigationTimeout(90000);
  await coldPage.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
  await coldPage.locator(".riverfront-canvas").waitFor();
  await coldPage.waitForFunction(
    () => document.querySelector(".riverfront-canvas")?.dataset.initialReady === "true",
    undefined, { timeout: 90000 });
  await flyTo(coldPage, "Hyde Park");
  const coldState = await settle(coldPage, 12000);
  assert.ok(coldState.chunks > 0, "throttled stream still brings chunks");
  await capture(coldPage, coldClient, "full-detail-throttled-hyde-park");
  report.throttled = { chunks: coldState.chunks, bytes: coldState.bytes, requests: coldState.requests };
  await cold.close();

  // The AGENTS.md nine-viewport matrix, at mid-ride as the matrix specifies.
  const startRide = page.getByRole("button", { name: "Start ride" });
  if (await startRide.count()) {
    if (await startRide.first().isVisible()) await startRide.first().click();
    await page.locator(".willis-riverfront[data-guided=true]").waitFor({ timeout: 30000 });
    await page.waitForTimeout(1200);
  }
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.locator(".ride").evaluate((ride) => {
      const bounds = ride.getBoundingClientRect();
      const stage = ride.querySelector(".ride-stage");
      window.scrollTo(0, window.scrollY + bounds.top + (bounds.height - stage.offsetHeight) / 2);
    });
    await page.waitForTimeout(900);
    const geometry = await page.evaluate(() => {
      const bounds = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const { top, bottom, height, width } = element.getBoundingClientRect();
        return { top, bottom, height, width };
      };
      const card = document.querySelector(".ride-overlay .chi-card");
      const cardBounds = card?.getBoundingClientRect();
      return {
        viewport: { width: innerWidth, height: innerHeight },
        stage: bounds(".ride-stage"),
        city: bounds(".riverfront-canvas"),
        strip: bounds(".trip-strip"),
        header: bounds(".concept-bar"),
        card: cardBounds
          ? { top: cardBounds.top, bottom: cardBounds.bottom, visible: cardBounds.top < innerHeight && cardBounds.bottom > 0 }
          : null,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    const label = `${viewport.name} ${viewport.width}x${viewport.height}`;
    assert.ok(Math.abs(geometry.stage.top) <= 1, `${label}: stage pinned to the viewport top`);
    assert.ok(
      Math.abs(geometry.stage.height - geometry.viewport.height) <= 1,
      `${label}: stage fills the viewport height`,
    );
    assert.ok(
      geometry.city.top < geometry.viewport.height && geometry.city.bottom > 0 && geometry.city.width > 100,
      `${label}: city is on screen`,
    );
    assert.ok(geometry.strip.top >= geometry.header.bottom, `${label}: stop strip clears the header`);
    assert.ok(geometry.card?.visible, `${label}: overlay card is visible`);
    assert.ok(geometry.overflow <= 0, `${label}: no horizontal overflow`);
    await capture(page, client, `full-detail-matrix-${viewport.name}-${viewport.width}x${viewport.height}`);
    report.matrix.push({
      viewport: `${viewport.width}x${viewport.height}`,
      stageTop: Math.round(geometry.stage.top),
      stageHeight: Math.round(geometry.stage.height),
      cityTop: Math.round(geometry.city.top),
      cityWidth: Math.round(geometry.city.width),
      stripTop: Math.round(geometry.strip.top),
      headerBottom: Math.round(geometry.header.bottom),
      overflow: geometry.overflow,
    });
  }

  const final = await readCanvas(page);
  report.network = {
    requests: report.neighborhoods.at(-1).requests,
    bytes: report.neighborhoods.at(-1).bytes,
    cpuBytes: report.neighborhoods.at(-1).cpuBytes,
  };
  report.final = { chunks: final.chunks, bytes: final.bytes, requests: final.requests, cpuBytes: final.cpuBytes };
  const worst = Math.max(...report.zoom.map((entry) => entry.residualPx));
  report.worstAnchorPx = worst;
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
  console.log("atlas-full-detail passed");
} catch (error) {
  await browser.close();
  console.error(error);
  process.exit(1);
}
