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
const foliageAlphas = (canvas) => canvas.evaluate((element) => Object.fromEntries((element.dataset.foliageOpacity ?? "").split(",").filter(Boolean).map((entry) => {
	const separator = entry.lastIndexOf(":");
	return [entry.slice(0, separator), Number(entry.slice(separator + 1))];
})));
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

async function enterGuide(page) {
	await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(".atlas-choice", { timeout: 30000 });
	await page.locator(".atlas-choice").first().click();
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "guide", null, { timeout: 45000 });
	const canvas = page.locator(".riverfront-canvas");
	await page.locator(".station-panel .station-heading").waitFor();
	return canvas;
}

async function chooseArea(page, name) {
	await page.getByLabel("Go to").selectOption({ label: name });
	await page.waitForTimeout(1300);
}

async function waitForFoliage(page) {
	await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.foliagePending === "0", null, { timeout: 30000 });
}

async function framePacing(page) {
	return page.evaluate(async () => {
		const intervals = [];
		let previous = performance.now();
		await new Promise((resolve) => {
			const sample = (time) => {
				intervals.push(time - previous);
				previous = time;
				if (intervals.length < 36) requestAnimationFrame(sample);
				else resolve();
			};
			requestAnimationFrame(sample);
		});
		intervals.sort((a, b) => a - b);
		return { medianMs: intervals[18], p95Ms: intervals[34], samples: intervals.length };
	});
}

const useChrome = process.env.ATLAS_ENGINE === "chrome";
const browser = await chromium.launch(useChrome
	? { channel: "chrome", headless: true, args: ["--use-angle=metal"] }
	: { headless: true, args: ["--enable-unsafe-swiftshader"] });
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

	const noFoliageContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: "no-preference" });
	const noFoliagePage = await noFoliageContext.newPage();
	await noFoliagePage.route("**/*-foliage.bin.gz", (route) => route.abort());
	const noFoliageCanvas = await enterGuide(noFoliagePage);
	await noFoliagePage.waitForFunction(() => {
		const canvas = document.querySelector(".riverfront-canvas");
		return canvas?.dataset.foliagePending === "0" && Boolean(canvas.dataset.foliageFailed);
	}, null, { timeout: 45000 });
	await noFoliagePage.waitForTimeout(500);
	const noFoliagePacing = await framePacing(noFoliagePage);
	assert.equal((await activeFoliage(noFoliageCanvas)).length, 0, "the controlled frame sample omits all OSM foliage buffers");
	await noFoliageContext.close();

	const guideContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: "no-preference" });
	const guidePage = await guideContext.newPage();
	let delayedNorthboundTile = false;
	await guidePage.route("**/chicago-r08-c07-foliage.bin.gz", async (route) => {
		delayedNorthboundTile = true;
		await new Promise((resolve) => setTimeout(resolve, 500));
		await route.continue();
	});
	const guideCanvas = await enterGuide(guidePage);
	const guideStages = [];
	await guidePage.waitForFunction(() => {
		const canvas = document.querySelector(".riverfront-canvas");
		return canvas?.dataset.foliagePending === "0" && (canvas.dataset.foliageTiles ?? "").includes("chicago-r07-c07");
	}, null, { timeout: 45000 });
	await waitForFoliage(guidePage);
	let guideIds = await activeFoliage(guideCanvas);
	let guideMetrics = await guideCanvas.evaluate((element) => ({
		bytes: Number(element.dataset.foliageBytes),
		triangles: Number(element.dataset.foliageTriangles),
		detailTiles: element.dataset.neighborhoods ?? "",
	}));
	assert.ok(guideIds.includes("chicago-r07-c07"), "the guided downtown view loads the full Loop foliage tile");
	assert.ok(guideIds.includes("chicago-r07-c06"), "the guided downtown view loads its neighboring source foliage tile");
	assert.equal(guideMetrics.triangles, expectedTriangleCount(guideIds), "guided buffers contain every source tree in each active foliage tile");
	assert.equal(guideMetrics.bytes, guideMetrics.triangles * 96, "guided GPU memory matches full source foliage geometry");
	assert.equal(guideMetrics.detailTiles, "", "guided foliage does not load building or road detail meshes");
	assert.ok(guideMetrics.bytes <= 8_000_000, "guided phone buffers stay within the mobile GPU bound");
	guideStages.push({ stop: await guidePage.locator(".station-panel .station-heading").innerText(), tiles: guideIds, ...guideMetrics });

	await guidePage.getByRole("button", { name: "Jump to Jackson (Blue)" }).click();
	await guidePage.waitForTimeout(800);
	await waitForFoliage(guidePage);
	guideIds = await activeFoliage(guideCanvas);
	guideMetrics = await guideCanvas.evaluate((element) => ({
		bytes: Number(element.dataset.foliageBytes),
		triangles: Number(element.dataset.foliageTriangles),
		detailTiles: element.dataset.neighborhoods ?? "",
	}));
	assert.ok(guideIds.includes("chicago-r06-c07"), "the guided Blue/Red route brings the north Loop source tile into view");
	assert.equal(guideMetrics.triangles, expectedTriangleCount(guideIds), "guided route transitions keep complete tile foliage");
	assert.equal(guideMetrics.detailTiles, "", "guided tile transitions still exclude building and road detail meshes");
	assert.ok(guideMetrics.bytes <= 8_000_000, "the guided route remains within the mobile GPU bound");
	guideStages.push({ stop: await guidePage.locator(".station-panel .station-heading").innerText(), tiles: guideIds, ...guideMetrics });

	await guidePage.getByRole("button", { name: "Jump to Chicago (Red)" }).click();
	await guidePage.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.foliagePending ?? 0) > 0, null, { timeout: 15000 });
	assert.ok(delayedNorthboundTile, "the next northbound source asset starts an asynchronous load during the real ride transition");
	const loadingIds = await activeFoliage(guideCanvas);
	assert.ok(loadingIds.length > 0 && !loadingIds.includes("chicago-r08-c07"), "resident foliage remains stable while the destination tile is delayed");
	const loadingMetrics = await guideCanvas.evaluate((element) => ({
		bytes: Number(element.dataset.foliageBytes),
		triangles: Number(element.dataset.foliageTriangles),
		detailTiles: element.dataset.neighborhoods ?? "",
	}));
	const loadingAlpha = await foliageAlphas(guideCanvas);
	assert.equal(loadingMetrics.triangles, expectedTriangleCount(loadingIds), "a delayed asset never uploads partial guided foliage");
	assert.equal(loadingMetrics.detailTiles, "", "the asynchronous guide path still renders foliage without solid neighborhood tiles");
	assert.ok(Object.values(loadingAlpha).some((alpha) => alpha > .5), "existing nearby trees stay visible while the destination asset is pending");
	guideStages.push({ stop: await guidePage.locator(".station-panel .station-heading").innerText(), pendingTile: "chicago-r08-c07", tiles: loadingIds, opacity: loadingAlpha });
	await waitForFoliage(guidePage);
	guideIds = await activeFoliage(guideCanvas);
	const firstNorthboundAlpha = (await foliageAlphas(guideCanvas))["chicago-r08-c07"];
	assert.ok(guideIds.includes("chicago-r08-c07"), "the northbound Red Line loads the next source foliage tile");
	assert.ok(firstNorthboundAlpha >= 0 && firstNorthboundAlpha < 1, "new tree geometry starts under the renderer fade instead of appearing at full opacity");
	await guidePage.waitForTimeout(400);
	const settledNorthboundAlpha = (await foliageAlphas(guideCanvas))["chicago-r08-c07"];
	assert.ok(settledNorthboundAlpha > firstNorthboundAlpha, "new source trees fade into view after asynchronous upload");
	assert.ok(settledNorthboundAlpha < .5, "the tile's existing distance fade prevents a hard edge at its outer overlap");
	await waitForFoliage(guidePage);
	guideIds = await activeFoliage(guideCanvas);
	guideMetrics = await guideCanvas.evaluate((element) => ({
		bytes: Number(element.dataset.foliageBytes),
		triangles: Number(element.dataset.foliageTriangles),
		detailTiles: element.dataset.neighborhoods ?? "",
	}));
	assert.ok(guideIds.includes("chicago-r08-c07"), "the northbound Red Line loads the next source foliage tile");
	assert.equal(guideMetrics.triangles, expectedTriangleCount(guideIds), "northbound guide buffers remain full density");
	assert.equal(guideMetrics.detailTiles, "", "northbound guide foliage does not displace its authored building scene");
	assert.ok(guideMetrics.bytes <= 8_000_000, "northbound guide buffers remain within the mobile GPU bound");
	guideStages.push({ stop: await guidePage.locator(".station-panel .station-heading").innerText(), tiles: guideIds, opacity: await foliageAlphas(guideCanvas), newTileFade: [firstNorthboundAlpha, settledNorthboundAlpha], ...guideMetrics });
	const gpu = await guideCanvas.evaluate((element) => {
		const gl = element.getContext("webgl");
		const extension = gl?.getExtension("WEBGL_debug_renderer_info");
		return extension ? {
			vendor: gl.getParameter(extension.UNMASKED_VENDOR_WEBGL),
			renderer: gl.getParameter(extension.UNMASKED_RENDERER_WEBGL),
		} : { renderer: "unavailable" };
	});
	const pacing = await framePacing(guidePage);
	await guideContext.close();
	console.log(`atlas-foliage: ${foliageAssets.length} full-density assets, 6 MB CPU LRU, free-roam buffers ${metrics.bytes} bytes; guided stages ${JSON.stringify(guideStages)}; renderer ${JSON.stringify(gpu)}; phone frame pacing without foliage ${JSON.stringify(noFoliagePacing)}, with foliage ${JSON.stringify(pacing)}; zoom, eviction, and missing-asset fallback passed`);
} finally {
	await browser.close();
}
