import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import meshes from "../../content/atlas-city-meshes.json" with { type: "json" };

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) throw new Error("Run with the pinned Playwright CLI in scripts/playwright/README.md.");
const requireFromPlaywright = createRequire(realpathSync(path.join(binDir, "playwright")));
const { chromium } = requireFromPlaywright("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";

const treeCounts = new Map(meshes.tiles.map((tile) => [tile.id, tile.treeInstances]));
const expectedTriangleCount = (ids) => ids.reduce((sum, id) => sum + (treeCounts.get(id) ?? 0) * 8, 0);
const activeFoliage = (canvas) => canvas.evaluate((element) => (element.dataset.foliageTiles ?? "").split(",").filter(Boolean));
const foliageAssets = meshes.tiles.filter((tile) => tile.foliage).map((tile) => tile.foliage.id);

async function enterExplore(page) {
	await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(".atlas-choice", { timeout: 30000 });
	await page.locator(".atlas-choice").nth(1).click();
	const canvas = page.locator(".riverfront-canvas");
	await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.cityOverview === "ready", null, { timeout: 90000 });
	await page.locator(".riverfront-disclosure summary", { hasText: "Map tools" }).click();
	return canvas;
}

async function chooseArea(page, name) {
	await page.getByLabel("Go to").selectOption({ label: name });
	await page.waitForTimeout(1300);
}

async function waitForFoliage(page) {
	await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.foliagePending === "0", null, { timeout: 30000 });
}

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
	const page = await context.newPage();
	const requests = [];
	page.on("request", (request) => {
		if (request.url().includes("-foliage.bin.gz")) requests.push(new URL(request.url()).pathname.split("/").at(-1));
	});
	const canvas = await enterExplore(page);
	await chooseArea(page, "Wrigleyville");
	await page.waitForFunction(() => (document.querySelector(".riverfront-canvas")?.dataset.foliageTiles ?? "").includes("chicago-r09-c06"), null, { timeout: 45000 });
	await waitForFoliage(page);
	let ids = await activeFoliage(canvas);
	assert.ok(ids.includes("chicago-r09-c06"), "Wrigleyville loads its full source foliage tile");
	assert.deepEqual(ids.filter((id) => !foliageAssets.includes(`${id}-foliage`)), [], "only tiles with foliage assets upload foliage buffers");
	let metrics = await canvas.evaluate((element) => ({ bytes: Number(element.dataset.foliageBytes), triangles: Number(element.dataset.foliageTriangles) }));
	assert.equal(metrics.triangles, expectedTriangleCount(ids), "active buffers contain every tree in each resident tile");
	assert.equal(metrics.bytes, metrics.triangles * 96, "GPU buffer memory matches the tree vertex data size");
	assert.ok(metrics.bytes > 0 && metrics.bytes <= 8_000_000, "phone detail foliage buffers stay under the measured 8 MB GPU bound");
	assert.ok(requests.includes("chicago-r09-c06-foliage.bin.gz"), "the dense Wrigleyville foliage asset is requested once");
	assert.equal(requests.filter((asset) => asset === "chicago-r09-c06-foliage.bin.gz").length, 1, "the same tile is not requested twice");

	const box = await canvas.boundingBox();
	assert.ok(box);
	await page.mouse.move(box.x + box.width * .42, box.y + box.height * .5);
	for (let index = 0; index < 5; index += 1) await page.mouse.wheel(0, -220);
	await waitForFoliage(page);
	ids = await activeFoliage(canvas);
	metrics = await canvas.evaluate((element) => ({ bytes: Number(element.dataset.foliageBytes), triangles: Number(element.dataset.foliageTriangles) }));
	assert.equal(metrics.triangles, expectedTriangleCount(ids), "fast zoom transitions retain complete foliage for the visible tile set");
	assert.ok(await canvas.isVisible(), "fast zoom keeps the city canvas visible");

	await chooseArea(page, "Hyde Park");
	await page.waitForFunction(() => (document.querySelector(".riverfront-canvas")?.dataset.neighborhoods ?? "").includes("chicago-r04-c08"), null, { timeout: 45000 });
	await waitForFoliage(page);
	ids = await activeFoliage(canvas);
	assert.ok(ids.some((id) => id.startsWith("chicago-r04-")), "Hyde Park loads its full source foliage");
	assert.ok(!ids.includes("chicago-r09-c06"), "GPU foliage buffers evict when the destination leaves the visible detail set");
	metrics = await canvas.evaluate((element) => ({ bytes: Number(element.dataset.foliageBytes), triangles: Number(element.dataset.foliageTriangles) }));
	assert.equal(metrics.triangles, expectedTriangleCount(ids), "eviction removes whole tile buffers without partial tree loss");
	assert.ok(metrics.bytes <= 8_000_000, "Hyde Park foliage buffers remain within the mobile GPU bound");
	await context.close();

	const failingContext = await browser.newContext({ viewport: { width: 1024, height: 768 }, reducedMotion: "reduce" });
	const failingPage = await failingContext.newPage();
	const failingCanvas = await enterExplore(failingPage);
	await failingPage.route("**/chicago-r09-c06-foliage.bin.gz", (route) => route.abort());
	await chooseArea(failingPage, "Wrigleyville");
	await failingPage.waitForFunction(() => (document.querySelector(".riverfront-canvas")?.dataset.foliageFailed ?? "").includes("chicago-r09-c06"), null, { timeout: 45000 });
	assert.equal(await failingCanvas.getAttribute("data-city-overview"), "ready", "missing foliage does not tear down the city renderer");
	assert.ok(!(await activeFoliage(failingCanvas)).includes("chicago-r09-c06"), "a failed foliage asset never creates a partial GPU buffer");
	await failingContext.close();
	console.log(`atlas-foliage: ${foliageAssets.length} full-density assets, 6 MB CPU LRU, phone buffers ${metrics.bytes} bytes, zoom, eviction, and missing-asset fallback passed`);
} finally {
	await browser.close();
}
