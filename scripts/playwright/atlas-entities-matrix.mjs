// Nine-viewport matrix for the living Atlas entities. Drives the real Atlas ride,
// asserts the five AGENTS.md geometry invariants, and captures viewport-only CDP
// JPEGs for visual review. Run it like the other browser checks:
//   BASE_URL=http://localhost:3000/portfolio/ npm exec --yes --package=playwright@1.64.1 -- \
//     node scripts/playwright/atlas-entities-matrix.mjs
// On a software-WebGL host the run is slow, so VIEWPORTS=1920x1080,390x844 selects
// a batch and REDUCED_ONLY=1 runs just the reduced-motion and pacing passes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, realpathSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const playwrightBinDir = process.env.PATH
	?.split(path.delimiter)
	.find((directory) => existsSync(path.join(directory, "playwright")));
if (!playwrightBinDir) throw new Error("Playwright was not found. Run this script with the npm exec command in scripts/playwright/README.md.");
const { chromium } = (await import("node:module")).createRequire(realpathSync(path.join(playwrightBinDir, "playwright")))("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";
const shots = process.env.SCREENSHOT_DIR ?? ".preview-entities-matrix";
mkdirSync(shots, { recursive: true });

const sizes = [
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
const selected = (process.env.VIEWPORTS ?? "").trim();
const viewports = selected
	? sizes.filter((size) => selected.toLowerCase().replace(/\s/g, "").split(",").includes(`${size.width}x${size.height}`))
	: sizes;
if (selected && !viewports.length) throw new Error(`VIEWPORTS=${selected} matched none of the nine sizes`);
if (process.env.REDUCED_ONLY === "1") viewports.length = 0;

async function capture(page, name) {
	const session = await page.context().newCDPSession(page);
	const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
	await session.detach();
	const bytes = Buffer.from(data, "base64");
	writeFileSync(path.join(shots, `${name}.jpg`), bytes);
	return createHash("sha256").update(bytes).digest("hex");
}

function readState() {
	return page.evaluate(() => {
		const bounds = (selector) => {
			const element = document.querySelector(selector);
			if (!element) return null;
			const { top, bottom, height, width } = element.getBoundingClientRect();
			return { top, bottom, height, width };
		};
		const scene = document.querySelector(".willis-riverfront");
		const canvas = scene?.querySelector(".riverfront-canvas");
		const card = document.querySelector(".ride-overlay .chi-card, .riverfront-project-card .station-card, .station-panel");
		const cardBounds = card?.getBoundingClientRect();
		return {
			viewport: { width: innerWidth, height: innerHeight },
			stage: bounds(".ride-stage"),
			city: bounds(".riverfront-canvas"),
			strip: bounds(".trip-strip"),
			header: bounds(".concept-bar"),
			card: cardBounds ? { top: cardBounds.top, bottom: cardBounds.bottom, visible: cardBounds.top < innerHeight && cardBounds.bottom > 0 } : null,
			overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
			entities: Number(canvas?.dataset.entities ?? 0),
			visible: Number(canvas?.dataset.entityVisible ?? 0),
			draws: Number(canvas?.dataset.entityDraws ?? 0),
		};
	});
}

let page;
const problems = [];
const matrix = [];
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
	page = await context.newPage();
	page.on("pageerror", (error) => problems.push(String(error)));
	page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
	// Poll by interval: a busy software-WebGL page starves the default rAF poller.
	page.setDefaultTimeout(180_000);
	await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.waitForFunction(() => Boolean(document.querySelector(".willis-riverfront .riverfront-canvas")), null, { polling: 200 });
	if (await page.locator(".atlas-chooser").count()) {
		await page.getByRole("button", { name: /Ride the L/ }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "guide", null, { polling: 200 });
	}
	await page.waitForFunction(() => document.querySelector(".willis-riverfront .riverfront-canvas")?.dataset.renderZoom === "1.0000", null, { polling: 200 });
	await page.waitForFunction(() => Number(document.querySelector(".willis-riverfront .riverfront-canvas")?.dataset.entities ?? 0) > 0, null, { polling: 200 });
	assert.deepEqual(problems, [], "the Atlas ride loads without console errors");

	for (const viewport of viewports) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		// Mid-ride is an absolute scroll position: the ride is already engaged, so a
		// relative scroll would walk back out of it.
		await page.evaluate(() => {
			const ride = document.querySelector(".ride");
			const stage = ride?.querySelector(".ride-stage");
			if (!ride || !stage) return;
			const travel = ride.offsetHeight - stage.offsetHeight;
			window.scrollTo(0, ride.offsetTop + Math.round(travel / 2));
		});
		await page.waitForTimeout(900);
		// A resize can drop the ride out of its station, so wait for the card again.
		await page.waitForFunction(() => {
			const card = document.querySelector(".ride-overlay .chi-card, .riverfront-project-card .station-card, .station-panel");
			if (!card) return false;
			const box = card.getBoundingClientRect();
			return box.top < innerHeight && box.bottom > 0;
		}, null, { polling: 250 });
		const geometry = await readState();
		const label = `${viewport.name} ${viewport.width}x${viewport.height}`;
		assert.ok(geometry.stage, `${label}: Atlas ride stage exists`);
		assert.ok(Math.abs(geometry.stage.top) <= 1, `${label}: stage is pinned to the viewport top`);
		assert.ok(Math.abs(geometry.stage.height - geometry.viewport.height) <= 1, `${label}: stage fills the viewport height`);
		assert.ok(geometry.city, `${label}: city map exists`);
		assert.ok(geometry.city.top < geometry.viewport.height && geometry.city.bottom > 0 && geometry.city.width > 100, `${label}: city map is visible`);
		assert.ok(geometry.strip, `${label}: trip strip exists`);
		assert.ok(geometry.strip.top >= geometry.header.bottom, `${label}: trip strip clears the measured header`);
		assert.ok(geometry.card?.visible, `${label}: ride card is visible`);
		assert.ok(geometry.overflow <= 0, `${label}: no horizontal page overflow`);
		assert.ok(geometry.entities > 0, `${label}: the entity cast is loaded`);
		assert.ok(geometry.visible > 0, `${label}: entities are on screen`);
		assert.ok(geometry.draws <= 3, `${label}: entity draw calls stay within the family budget`);
		const still = await capture(page, `atlas-entities-${viewport.width}x${viewport.height}`);
		// Two frames at the desktop and phone sizes prove motion, the same short
		// list AGENTS.md uses for the post-deploy spot check.
		if (viewport.width === 1920 || viewport.width === 390) {
			await page.waitForTimeout(1300);
			const moved = await capture(page, `atlas-entities-${viewport.width}x${viewport.height}-later`);
			assert.notEqual(still, moved, `${label}: the cast is animating between frames`);
		}
		matrix.push({ name: viewport.name, ...viewport, ...geometry });
		console.log(`  ${label}: ${geometry.visible} of ${geometry.entities} entities visible in ${geometry.draws} draw calls`);
	}

	const extras = process.env.REDUCED_ONLY === "1" || !selected;
	if (extras) {
		// Reduced motion holds one calm pose and stops the drift.
		const calm = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
		const calmPage = await calm.newPage();
		calmPage.setDefaultTimeout(180_000);
		await calmPage.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		if (await calmPage.locator(".atlas-chooser").count()) {
			await calmPage.getByRole("button", { name: /Ride the L/ }).click();
			await calmPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "guide", null, { polling: 200 });
		}
		await calmPage.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.entities ?? 0) > 0, null, { polling: 200 });
		await calmPage.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.cityOverview === "ready", null, { polling: 400 });
		await calmPage.waitForTimeout(2500);
		const first = await capture(calmPage, "atlas-entities-reduced-motion");
		await calmPage.waitForTimeout(1400);
		const second = await capture(calmPage, "atlas-entities-reduced-motion-later");
		assert.equal(first, second, "reduced motion leaves the cast in a static pose");
		await calm.close();
		console.log("  reduced motion: the cast holds one static pose");

		// The no-JavaScript view keeps the Atlas content available.
		const scriptless = await browser.newContext({ viewport: { width: 1280, height: 800 }, javaScriptEnabled: false });
		const plainPage = await scriptless.newPage();
		plainPage.setDefaultTimeout(60_000);
		await plainPage.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		await plainPage.waitForSelector(".ride-stage, .dispatch");
		assert.ok(await plainPage.locator(".project-card").count(), "static project content renders without JavaScript");
		assert.match(await plainPage.locator("h1").innerText(), /I build systems that keep working/);
		console.log("  no JavaScript: the static Dispatch content renders beside the Atlas route");
		await scriptless.close();

		// Frame pacing with the whole cast on screen.
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.waitForTimeout(600);
		const measured = await page.evaluate(async () => {
			const deltas = [];
			let last = performance.now();
			await new Promise((resolve) => {
				const tick = (now) => {
					deltas.push(now - last);
					last = now;
					if (deltas.length < 90) requestAnimationFrame(tick);
					else resolve();
				};
				requestAnimationFrame(tick);
			});
			return deltas;
		});
		const sorted = [...measured].sort((a, b) => a - b);
		const median = sorted[Math.floor(sorted.length / 2)];
		const worst = sorted[Math.floor(sorted.length * .95)];
		console.log(`  frame pacing with the cast on screen: median ${median.toFixed(1)}ms, 95th ${worst.toFixed(1)}ms over ${sorted.length} frames`);
	}
	if (matrix.length) console.log(JSON.stringify(matrix.map(({ name, width, height, visible, entities, draws }) => ({ name, width, height, visible, entities, draws }))));
	console.log(`atlas-entities-matrix: ${matrix.length} viewports verified, captures in ${shots}`);
} finally {
	await browser.close();
}
