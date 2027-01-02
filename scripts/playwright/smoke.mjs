import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkAtlasNeighborhoods, checkAtlasScenes } from "./atlas-scenes.mjs";

const playwrightBinDir = process.env.PATH
	?.split(path.delimiter)
	.find((directory) => existsSync(path.join(directory, "playwright")));

if (!playwrightBinDir) {
	throw new Error(
		"Playwright was not found. Run this script with the npm exec command in scripts/playwright/README.md.",
	);
}

const playwrightCli = realpathSync(path.join(playwrightBinDir, "playwright"));
const requireFromPlaywright = createRequire(playwrightCli);
const { chromium, webkit } = requireFromPlaywright("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
const errors = [];
const screenshotDir = process.env.SCREENSHOT_DIR;
async function capture(page, name) {
	if (!screenshotDir) return;
	mkdirSync(screenshotDir, { recursive: true });
	if (page.context().browser().browserType().name() === "webkit") {
		await page.screenshot({ path: path.join(screenshotDir, `${name}.jpg`), type: "jpeg", quality: 88 });
		return;
	}
	const session = await page.context().newCDPSession(page);
	const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
	writeFileSync(path.join(screenshotDir, `${name}.jpg`), Buffer.from(data, "base64"));
	await session.detach();
}

function conditionChip(page, group, value) {
	return page.locator(`.atlas-rail-group[data-group="${group}"] .atlas-rail-chip[data-condition="${value}"]`);
}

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

function assertGeometry(geometry, label) {
	assert.ok(geometry.stage, `${label}: Atlas ride stage exists`);
	assert.ok(Math.abs(geometry.stage.top) <= 1, `${label}: stage is pinned to the viewport top`);
	assert.ok(
		Math.abs(geometry.stage.height - geometry.viewport.height) <= 1,
		`${label}: stage fills the viewport height`,
	);
	assert.ok(geometry.city, `${label}: city map exists`);
	assert.ok(
		geometry.city.top < geometry.viewport.height && geometry.city.bottom > 0 && geometry.city.width > 100,
		`${label}: city map is visible`,
	);
	assert.ok(geometry.strip, `${label}: trip strip exists`);
	assert.ok(
		geometry.strip.top >= geometry.header.bottom,
		`${label}: trip strip clears the measured header`,
	);
	assert.ok(geometry.card?.visible, `${label}: ride card is visible`);
	assert.ok(geometry.overflow <= 0, `${label}: no horizontal page overflow`);
	const overlaps = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
	assert.ok(geometry.launcher, `${label}: guide launcher is visible`);
	assert.ok(!overlaps(geometry.launcher, geometry.card), `${label}: guide launcher clears the ride card`);
	assert.ok(!overlaps(geometry.launcher, geometry.strip), `${label}: guide launcher clears the trip strip`);
}

async function readGeometry(page) {
	return page.evaluate(() => {
		const bounds = (selector) => {
			const element = document.querySelector(selector);
			if (!element) return null;
			const { top, bottom, height, width, left, right } = element.getBoundingClientRect();
			return { top, bottom, height, width, left, right };
		};
		const card = document.querySelector(".station-panel, .willis-details");
		const cardBounds = card?.getBoundingClientRect();
		return {
			viewport: { width: innerWidth, height: innerHeight },
			stage: bounds(".ride-stage"),
			city: bounds(".riverfront-canvas"),
			strip: bounds(".trip-strip"),
			header: bounds(".concept-bar"),
			launcher: bounds(".ask-launcher"),
			card: cardBounds
				? { left: cardBounds.left, right: cardBounds.right, top: cardBounds.top, bottom: cardBounds.bottom, visible: cardBounds.top < innerHeight && cardBounds.bottom > 0 }
				: null,
			overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
		};
	});
}

/** The nine-viewport matrix for the walkthrough, at mid-ride, in the given mode. */
async function checkMatrix(page, mode, spots) {
	const matrix = [];
	for (const viewport of viewports) {
		if (spots && !(viewport.width === 1920 || viewport.height === 600 || viewport.width === 390)) continue;
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.locator(".trip-stop").nth(4).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40560");
		await page.waitForFunction(() => {
			const canvas = document.querySelector(".riverfront-canvas");
			return canvas?.dataset.ride === "5.0000" && canvas.width >= canvas.clientWidth;
		});
		await page.waitForTimeout(300);
		const geometry = await readGeometry(page);
		assertGeometry(geometry, `${viewport.name} ${mode}`);
		const strip = await page.locator(".trip-strip").evaluate((element) => {
			const lane = element.querySelector(".trip-dots");
			const counter = element.querySelector(".strip-counter");
			return {
				laneScrolls: lane.scrollWidth > lane.clientWidth,
				laneRight: lane.getBoundingClientRect().right,
				stripRight: element.getBoundingClientRect().right,
				counter: counter?.textContent ?? "",
				line: element.querySelector(".trip-line")?.textContent?.trim() ?? "",
			};
		});
		assert.ok(
			strip.laneRight <= strip.stripRight + 1,
			`${viewport.name}: the stop lane stays inside the transit sign`,
		);
		assert.ok(!!strip.counter, `${viewport.name}: stop count and position stay readable`);
		assert.ok(!!strip.line, `${viewport.name}: the line badge names the line`);
		const panelCap = await page.locator(".station-panel").evaluate((panel) => parseFloat(getComputedStyle(panel).maxHeight));
		const small = viewport.width < 860 || viewport.height <= 620;
		assert.ok(
			small ? Math.abs(panelCap - Math.min(viewport.height * .42, 420)) <= 1 : panelCap > 300,
			`${viewport.name}: the panel caps its height at 42% on small stages`,
		);
		assert.equal(strip.counter, "STOP 5 OF 9", `${viewport.name}: the matrix is measured at the middle stop`);
		await capture(page, `matrix-${mode}-${viewport.width}x${viewport.height}`);
		matrix.push({
			viewport: `${viewport.width}x${viewport.height}`,
			stageTop: Math.round(geometry.stage.top),
			stageHeight: Math.round(geometry.stage.height),
			cityTop: Math.round(geometry.city.top),
			cityBottom: Math.round(geometry.city.bottom),
			cityWidth: Math.round(geometry.city.width),
			stripTop: Math.round(geometry.strip.top),
			headerBottom: Math.round(geometry.header.bottom),
			cardTop: Math.round(geometry.card.top),
			cardBottom: Math.round(geometry.card.bottom),
			overflow: geometry.overflow,
			counter: strip.counter,
		});
	}
	return matrix;
}

/**
 * Wheel the ride to a stop with native input and let it settle. Keep the wheel
 * stream continuous until the target phase is active, since the ride settles
 * after one second of inactivity. If an event overshoots the target, reverse
 * based on the visible phase, like a reader correcting a heavy flick.
 */
async function rideToStop(page, stopId, { label, idle = true } = {}) {
	const reached = async () => (await page.locator(".willis-riverfront").getAttribute("data-guide-stop")) === stopId;
	const phasePill = async () => page.evaluate(() => {
		const pills = [...document.querySelectorAll(".trip-dots .trip-stop")];
		return pills.findIndex((pill) => pill.getAttribute("aria-current") === "step");
	});
	const target = label === undefined ? -1 : await page.evaluate((text) =>
		[...document.querySelectorAll(".trip-dots .trip-stop")]
			.findIndex((pill) => pill.getAttribute("aria-label") === text), label);
	if (label !== undefined) assert.ok(target >= 0, `the trip strip exposes ${label}`);
	for (let step = 0; step < 24 && !(await reached()); step++) {
		const phase = await phasePill();
		if (target >= 0 && phase === target) break;
		const backward = target >= 0 && phase > target;
		const before = await page.evaluate(() => window.scrollY);
		await page.mouse.wheel(0, backward ? -120 : 120);
		await page.waitForTimeout(140);
		const after = await page.evaluate(() => window.scrollY);
		assert.ok(backward ? after < before : after > before,
			`native wheel input moves toward ${label ?? stopId}: ${before} -> ${after}`);
		if (await reached()) break;
	}
	if (idle) {
		// Idle begins at 1 s and the settle animation takes another 450 ms.
		await page.waitForTimeout(1600);
	}
	assert.ok(await reached(), `the ride reaches ${stopId}`);
	if (idle) assert.equal(await page.locator(".willis-riverfront").getAttribute("data-guide-stop"), stopId, `the ride settles at ${stopId}`);
}

async function checkTerminalBoard(page) {
	const board = page.locator(".terminal-card .transit-board");
	if (!await board.count()) return;
	const stations = board.getByRole("group", { name: "Choose a Loop station" });
	assert.equal(await stations.getByRole("button").count(), 4);
	assert.equal(await page.locator(".terminal-card").evaluate((node) => getComputedStyle(node).overscrollBehaviorY), "contain", "the terminal card contains vertical scroll input");
	for (const [station, stationId, state] of [["State/Lake", "40260", "available"], ["Clark/Lake", "40380", "empty"], ["State/Lake", "40260", "unavailable"]]) {
		let release;
		const pending = new Promise((resolve) => { release = resolve; });
		const endpoint = (url) => url.pathname.endsWith("/transit") && url.searchParams.get("station") === stationId;
		await page.route(endpoint, async (route) => {
			await pending;
			await route.fulfill({
				headers: { "access-control-allow-origin": baseUrl.origin },
				json: {
					available: state !== "unavailable", station, station_id: stationId,
					arrivals: state === "available" ? [{ line: "brn", destination: "Kimball", direction: "Outer Loop platform",
						minutes: 7, isScheduled: true, isDelayed: true, isApproaching: false }] : [],
				},
			});
		});
		const before = await page.evaluate(() => scrollY);
		const boardNode = await board.elementHandle();
		await stations.getByRole("button", { name: station, exact: true }).click();
		await page.locator(`.transit-board[data-station="${stationId}"][data-state="loading"]`).waitFor({ timeout: 6000 });
		const after = await page.evaluate((originalBoard) => {
			const ride = document.querySelector("#atlas-ride");
			const stage = document.querySelector(".ride-stage");
			const rideTop = ride.getBoundingClientRect().top + scrollY;
			const terminalOffset = rideTop + .88 * (ride.offsetHeight - stage.clientHeight);
			return {
				y: scrollY,
				stop: document.querySelector(".willis-riverfront")?.dataset.guideStop,
				sameBoard: originalBoard === document.querySelector(".terminal-card .transit-board"),
				withinBuffer: Math.abs(scrollY - terminalOffset) <= stage.clientHeight * 2,
			};
		}, boardNode);
		assert.ok(after.stop === "terminal" && after.withinBuffer && after.sameBoard,
			`terminal selection stays inside the reading area (${before} → ${after.y})`);
		assert.equal(await stations.getByRole("button", { name: station, exact: true }).getAttribute("aria-pressed"), "true");
		await boardNode?.dispose();
		release();
		await page.locator(`.transit-board[data-state="${state}"]`).waitFor();
		assert.match(await board.locator(state === "available" ? ".transit-arrival" : ".transit-empty").innerText(),
			state === "available" ? /Scheduled · Delay flagged/i : state === "empty" ? /No upcoming arrivals/ : /unavailable|could not provide live arrivals/i);
		await page.unroute(endpoint);
		if (state === "unavailable") {
			await page.route(endpoint, (route) => route.fulfill({
				headers: { "access-control-allow-origin": baseUrl.origin },
				json: { available: true, station, station_id: stationId, arrivals: [{ line: "red", destination: "Howard", direction: "Northbound", minutes: 3 }] },
			}));
			await board.getByRole("button", { name: "Retry live arrivals" }).click();
			await page.locator(`.transit-board[data-state="available"][data-station="${stationId}"]`).waitFor();
			assert.match(await board.innerText(), /\bRED\b/i, "retry shows the requested route name");
			await page.unroute(endpoint);
		}
	}
	await page.locator(".terminal-overlay").evaluate((element) => { element.scrollTop = 0; });
}

const sceneEngine = process.env.ATLAS_SCENES === "1" || process.env.ATLAS_NEIGHBORHOODS === "1"
	? process.env.ATLAS_ENGINE : undefined;
const browser = sceneEngine === "webkit" ? await webkit.launch() :
	await chromium.launch(sceneEngine === "chrome" ? { channel: "chrome", headless: false } :
		{ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
	if (process.env.ATLAS_NEIGHBORHOODS === "1") {
		await checkAtlasNeighborhoods(browser, baseUrl, capture);
	} else if (process.env.ATLAS_SCENES === "1") {
		await checkAtlasScenes(browser, baseUrl, capture);
	} else if (process.env.SPOT_CHECK === "1") {
		const page = await browser.newPage();
		const session = await page.context().newCDPSession(page);
		await session.send("Network.enable");
		await session.send("Network.setCacheDisabled", { cacheDisabled: true });
		await page.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.locator(".station-panel .station-heading").waitFor();
		// The post-deploy spot check runs three viewports; MATRIX_FULL runs all nine.
		const matrix = await checkMatrix(page, "guide", process.env.MATRIX_FULL !== "1");
		await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.locator(".explore-context-help").waitFor();
		const exploreHelpMatrix = [];
		for (const viewport of [{ width: 320, height: 844 }, { width: 390, height: 844 }, { width: 1280, height: 600 }]) {
			await page.setViewportSize(viewport);
			const geometry = await page.evaluate(() => {
				const dock = document.querySelector(".explore-dock").getBoundingClientRect();
				const hint = document.querySelector(".explore-context-help").getBoundingClientRect();
				return { dockBottom: dock.bottom, hintTop: hint.top, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
			});
			assert.ok(geometry.hintTop >= geometry.dockBottom, `${viewport.width}x${viewport.height}: Explore hint clears the dock`);
			assert.ok(geometry.overflow <= 0, `${viewport.width}x${viewport.height}: Explore has no horizontal overflow`);
			await capture(page, `spot-explore-help-${viewport.width}x${viewport.height}`);
			exploreHelpMatrix.push({ viewport: `${viewport.width}x${viewport.height}`, dockBottom: Math.round(geometry.dockBottom), hintTop: Math.round(geometry.hintTop), overflow: geometry.overflow });
		}
		console.log(JSON.stringify({ result: "passed", baseUrl: baseUrl.href, cacheDisabled: true, matrix, exploreHelpMatrix }, null, 2));
	} else {
		// Keyboard focus is visible from the first control, and the facade switch
		// keeps both titles.
		const keyboardPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		keyboardPage.on("pageerror", (error) => errors.push(error.message));
		await keyboardPage.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
		await keyboardPage.keyboard.press("Tab");
		assert.equal(await keyboardPage.locator(":focus").getAttribute("class"), "skip-link", "the first keyboard stop is the skip link");
		const skipOutline = await keyboardPage.locator(".skip-link").evaluate((link) => {
			const style = getComputedStyle(link);
			return { width: parseFloat(style.outlineWidth) };
		});
		assert.ok(skipOutline.width >= 3, "the skip link has visible keyboard focus");
		await keyboardPage.keyboard.press("Tab");
		assert.equal(await keyboardPage.evaluate(() => document.activeElement?.id), "btn-dispatch");
		await keyboardPage.keyboard.press("Shift+Tab");
		await keyboardPage.keyboard.press("Enter");
		assert.equal(await keyboardPage.evaluate(() => document.activeElement?.id), "view-dispatch", "the skip link focuses the Dispatch without leaving the mode");
		await keyboardPage.keyboard.press("Tab");
		assert.equal(await keyboardPage.locator(":focus").getAttribute("class"), "hero-action-primary", "skip moves keyboard focus past the facade switch");
		const focusOutline = await keyboardPage.locator(".hero-action-primary").evaluate((button) => {
			const style = getComputedStyle(button);
			return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
		});
		assert.equal(focusOutline.style, "solid");
		assert.ok(focusOutline.width >= 3, "keyboard focus is visibly outlined");
		await keyboardPage.close();

		// The no-JavaScript view still renders the Dispatch.
		const noJsContext = await browser.newContext({ javaScriptEnabled: false });
		const noJsPage = await noJsContext.newPage();
		await noJsPage.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
		await noJsPage.waitForSelector("#view-dispatch");
		assert.ok(await noJsPage.locator(".seg").isHidden(), "facade controls are hidden without JavaScript");
		assert.ok(await noJsPage.getByRole("heading", { level: 1 }).isVisible(), "the Dispatch renders without JavaScript");
		assert.equal(await noJsPage.locator(".atlas-chooser").count(), 0, "the Atlas needs its script");
		assert.equal(await noJsPage.locator('section[aria-labelledby="f1-ask"] .ask-row button').count(), 0, "no JavaScript hides the nonfunctional inline Ask AI submit and prompts");
		assert.ok(await noJsPage.getByText("Enable JavaScript to open Ask AI from this section.", { exact: true }).isVisible(), "no JavaScript explains the static Dispatch Ask fallback");
		assert.equal(await noJsPage.locator(".ask-launcher:visible").count(), 0, "no JavaScript hides the nonfunctional floating Ask AI button");
		const dispatchOnlyLink = noJsPage.locator(".project-card h3 a[href='/portfolio/projects/glanss/']");
		assert.ok(await dispatchOnlyLink.isVisible(), "a project without an Atlas station renders in the index");
		const dispatchOnlyDetail = await noJsContext.newPage();
		await dispatchOnlyDetail.goto(await dispatchOnlyLink.evaluate((link) => link.href));
		await dispatchOnlyDetail.getByRole("heading", { name: "Glanss" }).waitFor();
		assert.ok(await dispatchOnlyDetail.getByText(/moving the backend to Rust/).isVisible(), "project detail includes the Rust decision");
		const dispatchFallback = dispatchOnlyDetail.locator(".detail-head .back a").first();
		assert.equal(await dispatchFallback.getAttribute("href"), "/portfolio/", "direct project entry keeps a no-JavaScript Dispatch fallback");
		await dispatchFallback.click();
		await dispatchOnlyDetail.waitForURL("**/portfolio/");
		assert.ok(await dispatchOnlyDetail.locator("#view-dispatch").isVisible(), "the no-JavaScript return link opens Dispatch");
		await dispatchOnlyDetail.goto(new URL("projects/metaglasses/", baseUrl).href);
		await dispatchOnlyDetail.waitForURL("**/projects/glanss/");
		await dispatchOnlyDetail.getByRole("heading", { name: "Glanss" }).waitFor();
		await dispatchOnlyDetail.close();
		const featuredStories = noJsPage.locator(".dispatch-featured article");
		assert.equal(await featuredStories.count(), 3, "the three featured project stories render without JavaScript");
		assert.equal(await featuredStories.locator("h3 a[href^='/portfolio/projects/']").count(), 3, "each featured project title remains a direct link without JavaScript");
		assert.equal(await featuredStories.locator(".dispatch-featured-more").count(), 3, "each featured story keeps its read-more link without JavaScript");
		assert.ok(await noJsPage.locator(".public-food").getByText(/Bavette/).count() >= 1, "public food content is available in Dispatch without JavaScript");
		await noJsContext.close();

		// The illustrated fallback: the mesh request fails and the walkthrough
		// keeps its itinerary, strip, and keyboard actions.
		const fallbackPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		await fallbackPage.route("**/atlas-river/riverfront.bin.gz", (route) => route.abort());
		fallbackPage.on("pageerror", (error) => errors.push(error.message));
		await fallbackPage.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
		await fallbackPage.locator(".willis-riverfront[data-renderer=fallback]").waitFor();
		await fallbackPage.locator(".station-panel .station-heading").waitFor();
		assert.equal(await fallbackPage.locator(".station-panel .station-heading").textContent(), "Clark/Lake");
		await fallbackPage.getByRole("button", { name: "Jump to Washington" }).click();
		await fallbackPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40370");
		assert.equal(await fallbackPage.locator(".station-panel .station-heading").textContent(), "Washington");
		assert.equal(await fallbackPage.locator(".station-panel .station-project a").textContent(), "Taking an inspection app from one phone platform to both");
		// Clark/Lake's project carries its figures; the fold keeps their sourcing.
		await fallbackPage.getByRole("button", { name: "Jump to Clark/Lake" }).click();
		await fallbackPage.locator(".station-details summary").click();
		assert.ok(await fallbackPage.locator(".station-evidence li").first().isVisible(), "the fallback panel keeps project evidence and its sources");
		assert.ok(await fallbackPage.getByText(/Source:/).first().isVisible(), "the figures keep their source attribution");
		await capture(fallbackPage, "walkthrough-fallback");
		await fallbackPage.close();

		// Reduced motion: the same arrival without the settle animation.
		const motionPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
		await motionPage.route("**/atlas-river/riverfront.bin.gz", (route) => route.abort());
		motionPage.on("pageerror", (error) => errors.push(error.message));
		await motionPage.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
		const reducedMotionLauncher = motionPage.getByRole("button", { name: /^Ask AI\./ });
		await reducedMotionLauncher.click();
		const reducedMotionDialog = motionPage.getByRole("dialog", { name: "Ask about Aditya's work" });
		await reducedMotionDialog.waitFor();
		assert.equal(await reducedMotionDialog.locator(".ask-input").evaluate((input) => document.activeElement === input), true, "reduced-motion Ask AI opens directly into the focused composer");
		assert.equal(await reducedMotionDialog.evaluate((dialog) => getComputedStyle(dialog).transitionDuration), "0s", "Ask AI respects reduced motion");
		await motionPage.keyboard.press("Escape");
		await reducedMotionDialog.waitFor({ state: "hidden" });
		assert.equal(await reducedMotionLauncher.evaluate((button) => document.activeElement === button), true, "reduced-motion close restores focus to Ask AI");
		await motionPage.locator(".station-panel .station-heading").waitFor();
		await motionPage.mouse.move(720, 450);
		await motionPage.mouse.wheel(0, 300);
		await motionPage.waitForTimeout(1400);
		assert.equal(
			await motionPage.evaluate(() => document.querySelector(".riverfront-canvas")?.dataset.reveal ?? "0"),
			"0",
			"reduced motion skips the Wells Street camera blend",
		);
		await motionPage.getByRole("button", { name: "Routes" }).click();
		await motionPage.getByRole("button", { name: /Brown Line/ }).click();
		await motionPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40730");
		await motionPage.getByRole("button", { name: "Jump to Merchandise Mart (Brown/Purple)" }).click();
		await motionPage.locator('.willis-riverfront[data-guide-stop="40460"]').waitFor();
		assert.ok(await motionPage.locator(".station-artifact-sign").isVisible(), "the reduced-motion bridge stop shows the still composition with its sourced caption");
		assert.ok(await motionPage.locator(".station-panel").getByText(/Brown Line crosses the Chicago River on the Wells Street Bridge/).isVisible());
		for (const [line, first, stops] of [["Blue", "40380", 4], ["Red", "40560", 5], ["Green", "40170", 4],
			["Orange", "41400", 3], ["Pink", "40170", 4], ["Purple", "40460", 5], ["Yellow", "40900", 3]]) {
			await motionPage.getByRole("button", { name: "Routes", exact: true }).click();
			await motionPage.getByRole("dialog").getByRole("button", { name: new RegExp(`^${line} Line (?!to )`) }).click();
			await motionPage.locator(`.willis-riverfront[data-guide-stop="${first}"]`).waitFor();
			assert.equal((await motionPage.locator(".trip-line").textContent()).trim(), `${line} Line`);
			assert.equal(await motionPage.locator(".strip-counter").textContent(), `STOP 1 OF ${stops}`);
		}
		assert.deepEqual(await motionPage.locator(".station-schematic li").allTextContents(), ["Howard", "Oakton-Skokie", "Dempster-Skokie"]);
		await motionPage.close();

		const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		let failNextGlanss = false;
		await page.route("**/ask-model", async (route) => {
			const question = route.request().postDataJSON()?.question;
			if (question === "tell me about glanss" && failNextGlanss) {
				failNextGlanss = false;
				await route.fulfill({ status: 503, body: "service unavailable" });
				return;
			}
			if (question === "tell me about glanss") {
				await new Promise((resolve) => setTimeout(resolve, 2200));
				try {
					await route.fulfill({ json: { grounded: true, model_polish: true, answer: "STALE answer from the earlier question", sources: [] } });
				} catch { /* The client should abort superseded requests. */ }
				return;
			}
			if (question === "what language is the kernel written in") {
				await route.fulfill({ json: { grounded: true, model_polish: true, answer: "CURRENT answer for the latest question", sources: ["Kernel project record"] } });
				return;
			}
			await route.fulfill({ json: { grounded: false, answer: "" } });
		});
		const lightingDate = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", dateStyle: "long" }).format(new Date());
		await page.route("**/willis-lighting", (route) => route.fulfill({
			json: { lighting: { date: lightingDate, colors: "Red & Black", palette: ["#e24353", "#33333b"] } },
		}));
		await page.route("https://api.weather.gov/stations/KMDW/observations/latest", (route) => route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: { properties: { timestamp: new Date().toISOString(), textDescription: "Mostly Cloudy", cloudLayers: [{ amount: "BKN" }] } },
		}));
		page.on("pageerror", (error) => errors.push(error.message));

		await page.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
		await page.waitForSelector("#view-dispatch");
		const dispatchDesktopOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
		);
		assert.ok(dispatchDesktopOverflow <= 0, "desktop Dispatch has no horizontal page overflow");
		await capture(page, "dispatch-desktop");

		// The chooser: two equal doors on #atlas.
		await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.locator(".atlas-chooser").waitFor();
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom);
		assert.match(await page.title(), /The Atlas/);
		await page.locator("#btn-dispatch").click({ noWaitAfter: true });
		await page.waitForFunction(() => document.title.includes("The Dispatch"));
		await page.locator("#btn-atlas").click({ noWaitAfter: true });
		await page.waitForFunction(() => document.title.includes("The Atlas"));
		await page.locator(".atlas-chooser").waitFor();
		await page.locator("#btn-dispatch").click({ noWaitAfter: true });
		await page.waitForFunction(() => document.title.includes("The Dispatch"));
		const askLauncher = page.getByRole("button", { name: /^Ask AI\./ });
		assert.ok(await askLauncher.isVisible(), "the persistent guide launcher is visible in Dispatch");
		assert.equal((await askLauncher.innerText()).replace(/\s+/g, " ").trim(), "✳ Ask AI", "the persistent Ask AI launcher has a visible label");
		await askLauncher.click();
		const askDialog = page.getByRole("dialog", { name: "Ask about Aditya's work" });
		const askInput = askDialog.getByRole("searchbox", { name: "Ask a question about Aditya's work" });
		await askInput.waitFor();
		assert.equal(await askInput.evaluate((input) => document.activeElement === input), true, "opening the guide moves focus to the question field");
		assert.equal(await page.locator(".ask-input").count(), 2, "Dispatch keeps its local draft input while the shared guide owns the answer composer");
		await page.waitForFunction(() => document.querySelector(".ask-dialog")?.dataset.entered === "true");
		await page.waitForTimeout(240);
		const openingGeometry = await page.evaluate(() => {
			const button = document.querySelector(".ask-launcher");
			const panel = document.querySelector(".ask-dialog");
			if (!button || !panel) return null;
			const buttonRect = button.getBoundingClientRect();
			const parent = panel.offsetParent;
			const parentRect = parent instanceof HTMLElement ? parent.getBoundingClientRect() : { left: 0, top: 0 };
			const layoutLeft = parentRect.left + (parent instanceof HTMLElement ? parent.clientLeft : 0) + panel.offsetLeft;
			const layoutTop = parentRect.top + (parent instanceof HTMLElement ? parent.clientTop : 0) + panel.offsetTop;
			const origin = getComputedStyle(panel).transformOrigin.split(" ").map((value) => Number.parseFloat(value));
			return { x: origin[0], y: origin[1], expectedX: buttonRect.left + buttonRect.width / 2 - layoutLeft, expectedY: buttonRect.top + buttonRect.height / 2 - layoutTop };
		});
		assert.ok(openingGeometry && Math.abs(openingGeometry.x - openingGeometry.expectedX) <= 1 && Math.abs(openingGeometry.y - openingGeometry.expectedY) <= 1,
			"the Ask AI composer opens from the launcher's actual unscaled position");
		await page.keyboard.press("Shift+Tab");
		assert.equal(await askDialog.getByRole("button", { name: "Close guide" }).evaluate((button) => document.activeElement === button), true, "the dialog keeps a visible close control in the focus order");
		await page.keyboard.press("Shift+Tab");
		assert.equal(await askDialog.locator('button:not([disabled]):visible, input:not([disabled]):visible, a[href]:visible, summary:visible').last().evaluate((item) => document.activeElement === item), true, "Shift+Tab wraps within the guide dialog");
		await page.keyboard.press("Tab");
		assert.equal(await askDialog.getByRole("button", { name: "Close guide" }).evaluate((button) => document.activeElement === button), true, "Tab wraps within the guide dialog");
		await page.keyboard.press("Tab");
		await askInput.fill("tell me about glanss");
		await askDialog.getByRole("button", { name: "Ask", exact: true }).click();
		await page.waitForFunction(() => document.querySelector(".ask-dialog .answer-question")?.textContent === "tell me about glanss");
		await askInput.fill("what language is the kernel written in");
		await askDialog.getByRole("button", { name: "Ask", exact: true }).click();
		await askDialog.getByText("CURRENT answer for the latest question", { exact: true }).waitFor();
		const verifiedProjectLinks = askDialog.locator('.ask-source-links a[href^="/portfolio/projects/"]');
		await verifiedProjectLinks.first().waitFor();
		assert.equal(await verifiedProjectLinks.first().getAttribute("href"), "/portfolio/projects/ece391-os-kernel/", "grounded model citations link only to the locally matched project record");
		assert.equal(await askDialog.locator('.ask-source-links a[href^="http"]').count(), 0, "model-provided source labels cannot create arbitrary external links");
		assert.equal(await askDialog.locator('.ask-result a[href^="javascript:"]').count(), 0, "guide answers never make script URLs clickable");
		await page.keyboard.press("Escape");
		await askDialog.waitFor({ state: "hidden" });
		assert.equal(await askLauncher.evaluate((button) => document.activeElement === button), true, "Escape closes the guide and restores launcher focus");
		await page.keyboard.press("?");
		await page.getByRole("dialog", { name: "Ask about Aditya's work" }).waitFor();
		await page.keyboard.press("Escape");
		await page.locator("#btn-atlas").click({ noWaitAfter: true });
		await page.waitForFunction(() => document.title.includes("The Atlas"));
		assert.equal(new URL(page.url()).hash, "#atlas");
		const choices = page.locator(".atlas-choice");
		assert.equal(await choices.count(), 2, "the chooser offers exactly two doors");
		const rideDoor = page.getByRole("button", { name: /Ride the L/ });
		const exploreDoor = page.getByRole("button", { name: /Explore Chicago/ });
		assert.ok(await rideDoor.getByText("A stop-by-stop story, guided by the CTA network.").isVisible());
		assert.ok(await exploreDoor.getByText("Free roam with the map, places, time, and weather.").isVisible());
		const doorBoxes = await choices.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
		assert.ok(Math.abs(doorBoxes[0] - doorBoxes[1]) <= 2, "the two choices are equal-sized on desktop");
		assert.equal(await page.locator(".trip-strip").count(), 0, "the preview has no ride chrome before a choice");
		assert.equal(await page.locator(".explore-dock").count(), 0, "the preview has no free-roam dock before a choice");
		await page.mouse.move(20, 290);
		await page.mouse.wheel(0, 95);
		await page.waitForFunction(() => scrollY > 0);
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-mode"), "choose");
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
		await capture(page, "chooser");
		const aerialTile = page.waitForResponse((response) => response.url().includes("ImageServer") && response.status() === 200, { timeout: 90_000 });
		await page.getByRole("button", { name: /Explore Chicago/ }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "explore");
		assert.equal(new URL(page.url()).hash, "#atlas-explore", "choosing a door records its deep link");
		assert.ok(await page.getByRole("button", { name: /^Ask AI\./ }).isVisible(), "the persistent Ask AI launcher stays available in free roam");

		// Explore uses an interactive MapLibre map with a dock and drawers.
		await page.locator('.willis-riverfront[data-mode="explore"][data-renderer="ready"] .atlas-maplibre-explore .maplibregl-canvas').waitFor({ timeout: 90_000 });
		await aerialTile;
		const exploreHelp = page.locator("#atlas-explore-help");
		const exploreHelpToggle = page.getByRole("button", { name: "Help", exact: true });
		assert.ok(await exploreHelp.isVisible(), "first entry to Explore explains the map controls");
		assert.equal(await exploreHelpToggle.getAttribute("aria-expanded"), "true");
		await exploreHelpToggle.click();
		assert.equal(await exploreHelp.count(), 0, "the Explore help toggle dismisses the hint");
		await exploreHelpToggle.click();
		await exploreHelp.waitFor();
		await exploreHelp.getByRole("button", { name: "Dismiss" }).click();
		assert.equal(await exploreHelp.count(), 0, "the Explore hint has a working Dismiss action");
		await exploreHelpToggle.click();
		await exploreHelp.waitFor();
		for (const viewport of [{ width: 320, height: 844 }, { width: 390, height: 844 }, { width: 1280, height: 600 }]) {
			await page.setViewportSize(viewport);
			const chrome = await page.evaluate(() => {
				const dock = document.querySelector(".explore-dock").getBoundingClientRect();
				const hint = document.querySelector(".explore-context-help").getBoundingClientRect();
				return { dock: { top: dock.top, bottom: dock.bottom }, hint: { top: hint.top, bottom: hint.bottom }, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
			});
			assert.ok(chrome.hint.top >= chrome.dock.bottom, `${viewport.width}x${viewport.height}: Explore hint clears the wrapped dock`);
			assert.ok(chrome.overflow <= 0, `${viewport.width}x${viewport.height}: Explore dock and hint do not cause page overflow`);
		}
		await page.setViewportSize({ width: 390, height: 844 });
		const mobileDismiss = page.locator("#atlas-explore-help button");
		const dismissReceivesPointer = await mobileDismiss.evaluate((button) => {
			const bounds = button.getBoundingClientRect();
			const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
			return hit === button || button.contains(hit);
		});
		assert.ok(dismissReceivesPointer, "the phone Explore hint Dismiss button receives pointer input above the Ask launcher");
		await mobileDismiss.click();
		assert.equal(await page.locator("#atlas-explore-help").count(), 0, "the phone Explore hint dismisses on a real click");
		await page.setViewportSize({ width: 1440, height: 900 });
		const exploreScroll = await page.evaluate(() => scrollY);
		await page.mouse.move(720, 450);
		await page.mouse.wheel(0, -400);
		await page.waitForTimeout(400);
		assert.equal(await page.evaluate(() => scrollY), exploreScroll, "the wheel stays on the exploration map");
		const dock = page.getByRole("navigation", { name: "Explore map" });
		assert.equal(await dock.getByRole("button", { name: "Return to Chicago overview" }).count(), 1, "Explore offers a city overview reset");
		assert.equal(await dock.getByRole("button", { name: "Places", exact: true }).count(), 1, "Explore offers the accessible places drawer");
		assert.equal(await dock.getByRole("button", { name: "Conditions", exact: true }).count(), 1, "Explore offers the accessible conditions drawer");
		assert.equal(await dock.getByRole("button", { name: "Zoom in" }).count(), 1, "Explore offers one zoom-in control");
		assert.equal(await dock.getByRole("button", { name: "Zoom out" }).count(), 1, "Explore offers one zoom-out control");
		assert.equal(await dock.getByRole("button", { name: "Ride the L", exact: true }).count(), 1, "Explore links back to the guided ride");
		assert.equal(await page.getByRole("button", { name: "Simple view" }).count(), 0, "the public Simple view action is gone");
		await capture(page, "explore-dock");

		await dock.getByRole("button", { name: "Conditions", exact: true }).click();
		const conditions = page.getByLabel("Map conditions", { exact: true });
		await conditions.waitFor();
		assert.equal(await conditions.locator(".atlas-conditions").count(), 1, "the Conditions drawer contains the time and weather controls");
		const hour = page.getByRole("slider", { name: "Choose hour in Chicago" });
		await hour.focus();
		// Chicago can already be at the maximum hour when the smoke runs. Move
		// to the other endpoint first so End verifies a real keyboard change.
		await page.keyboard.press("Home");
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.time === "0");
		assert.equal(await hour.getAttribute("aria-valuetext"), "12:00 AM", "the hour slider reports its Home endpoint");
		await page.keyboard.press("End");
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.time === "23");
		assert.equal(await hour.getAttribute("aria-valuetext"), "11:00 PM", "the hour slider reports its chosen Chicago time");
		await conditionChip(page, "weather", "snow").click();
		assert.equal(await conditionChip(page, "weather", "snow").getAttribute("aria-pressed"), "true", "snow is selected");
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.weather === "snow");
		await page.getByRole("button", { name: "Back to live conditions" }).click();
		assert.equal(await page.getByRole("button", { name: "Time: Live" }).getAttribute("aria-pressed"), "true", "reset restores live time");
		assert.equal(await conditionChip(page, "weather", "live").getAttribute("aria-pressed"), "true", "reset restores live weather");
		await dock.getByRole("button", { name: "Conditions", exact: true }).click();

		await dock.getByRole("button", { name: "Places", exact: true }).click();
		const places = page.getByLabel("Places in Chicago", { exact: true });
		await places.waitFor();
		const willis = places.locator('[data-highlight-button="building-willis-tower"]');
		await willis.click();
		const selected = page.getByLabel("Selected place", { exact: true });
		await selected.waitFor();
		assert.ok(await selected.getByRole("heading", { name: "Willis Tower" }).isVisible(), "the selected place drawer describes Willis Tower");
		await page.keyboard.press("Escape");
		await selected.waitFor({ state: "detached" });
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-mode"), "explore", "Escape releases the selected place without leaving Explore");

		const canvas = page.locator(".atlas-maplibre-explore .maplibregl-canvas");
		const grip = await canvas.boundingBox();
		assert.ok(grip && grip.width > 100 && grip.height > 100, "the interactive map canvas fills the Explore stage");
		await page.mouse.move(grip.x + grip.width * .5, grip.y + grip.height * .5);
		await page.mouse.down();
		await page.mouse.move(grip.x + grip.width * .5 + 90, grip.y + grip.height * .5 + 40, { steps: 6 });
		await page.mouse.up();
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-mode"), "explore", "a drag never changes the mode");

		// Explore returns to the guided ride, where Routes opens and Escape closes the menu.
		await dock.getByRole("button", { name: "Ride the L", exact: true }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "guide");
		await page.getByRole("button", { name: "Routes", exact: true }).click();
		await page.locator(".atlas-route-menu").waitFor();
		assert.equal(await page.locator(".ask-launcher:visible").count(), 0, "the Ask AI pill hides while the Routes dialog is open");
		assert.equal(await page.locator(".atlas-route-option").count(), 9, "the route menu lists the featured ride and eight chapters");
		const mapLines = await page.locator(".atlas-route-map-line").evaluateAll((lines) => lines.map((line) => ({
			active: line.classList.contains("is-active"),
			opacity: Number(getComputedStyle(line).opacity),
		})));
		assert.ok(mapLines.some((line) => line.active && line.opacity === 1), "the shared map keeps the active route strongest");
		assert.ok(mapLines.some((line) => !line.active && line.opacity < 1), "the shared map mutes inactive lines");
		await page.keyboard.press("Escape");
		await page.locator(".atlas-route-menu").waitFor({ state: "hidden" });
		assert.equal(await page.locator(".ask-launcher:visible").count(), 1, "the Ask AI pill returns after the Routes dialog closes");
		assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Routes", "Escape returns focus to the menu button");

		// Ride the L: the walkthrough starts at Clark/Lake with the card visible.
		await page.getByRole("button", { name: "Routes", exact: true }).click();
		await page.getByRole("dialog").getByRole("button", { name: /Blue Line to Red Line/ }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "guide");
		await page.locator(".station-panel .station-heading").waitFor();
		assert.equal(await page.locator(".station-panel .station-heading").textContent(), "Clark/Lake");
		assert.equal(await page.locator(".trip-strip .strip-counter").textContent(), "STOP 1 OF 9");
		const rideHelp = page.locator("#atlas-ride-help");
		const rideHelpToggle = page.getByRole("button", { name: "Ride help", exact: true });
		assert.ok(await rideHelp.isVisible(), "first entry to the guided ride explains scrolling and stops");
		assert.equal(await rideHelpToggle.getAttribute("aria-expanded"), "true");
		await rideHelpToggle.click();
		assert.equal(await rideHelp.count(), 0, "the Ride help toggle dismisses the hint");
		await rideHelpToggle.click();
		await rideHelp.waitFor();
		await rideHelp.getByRole("button", { name: "Dismiss" }).click();
		assert.equal(await rideHelp.count(), 0, "the Ride hint has a working Dismiss action");
		assert.equal((await page.locator(".trip-strip .trip-line").textContent()).trim(), "Blue Line");
		assert.ok(await page.locator(".station-panel .station-project a").isVisible(), "the project stop links its Dispatch detail page");
		await capture(page, "ride-clark-lake");

		// Native scroll drives the ride; after one second of stillness it settles
		// at the nearest stop of the leg and the card announces once. The first
		// 300px wheel advances the track but remains closest to Clark/Lake.
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40380" &&
			document.querySelector(".riverfront-canvas")?.dataset.ride === "1.0000");
		const rideBeforeWheel = await page.locator(".riverfront-canvas").getAttribute("data-ride");
		const scrollBeforeWheel = await page.evaluate(() => scrollY);
		await page.mouse.move(720, 450);
		await page.mouse.wheel(0, 300);
		await page.waitForFunction((before) => document.querySelector(".riverfront-canvas")?.dataset.ride !== before, rideBeforeWheel);
		assert.ok(await page.evaluate((before) => scrollY > before, scrollBeforeWheel), "native wheel input advances the ride scroll");
		await page.waitForTimeout(1600);
		await page.locator('.willis-riverfront[data-guide-stop="40380"]').waitFor({ timeout: 10_000 });
		assert.equal(await page.locator(".station-panel .station-heading").textContent(), "Clark/Lake", "the first wheel settles to its nearest station");
		await capture(page, "ride-settled");

		// A stop pill jumps straight there with no intermediate station.
		const pill = page.getByRole("button", { name: "Jump to Monroe (Red)" });
		await pill.click();
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-guide-stop"), "41090", "a pill jump lands immediately");
		await page.waitForTimeout(300);
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-guide-stop"), "41090", "the jump shows no intermediate station");
		assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Jump to Monroe (Red)", "focus stays on the activating pill");
		assert.equal(await page.locator(".station-panel .station-heading").textContent(), "Monroe (Red)");
		assert.equal(await page.locator(".station-panel .station-project a").textContent(), "Connecting mobile reports to a long-lived reporting system");
		const activeStopLabel = await pill.evaluate((button) => {
			const label = button.querySelector("em");
			const buttonBounds = button.getBoundingClientRect();
			const laneBounds = button.closest(".trip-dots").getBoundingClientRect();
			const labelBounds = label.getBoundingClientRect();
			return { display: getComputedStyle(label).display, width: labelBounds.width,
				left: labelBounds.left, right: labelBounds.right, buttonLeft: buttonBounds.left, buttonRight: buttonBounds.right,
				laneLeft: laneBounds.left, laneRight: laneBounds.right };
		});
		assert.notEqual(activeStopLabel.display, "none", "the active Monroe pill keeps its label visible");
		assert.ok(activeStopLabel.width > 0 && activeStopLabel.left >= activeStopLabel.buttonLeft && activeStopLabel.right <= activeStopLabel.buttonRight,
			"the active Monroe label stays inside its stop pill");
		assert.ok(activeStopLabel.left >= activeStopLabel.laneLeft && activeStopLabel.right <= activeStopLabel.laneRight,
			"the active Monroe label stays inside the visible stop lane");
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-mode"), "guide", "a stop pill never opens free roam");

		// A station marker on the map jumps without leaving the ride.
		await page.waitForTimeout(1300);
		const parked = await page.locator(".station-panel .station-heading").textContent();
		const markerLabel = await page.evaluate((currentName) => {
			const markers = [...document.querySelectorAll(".riverfront-cta-stop[data-chapter-stop]")]
				.filter((node) => node.style.display !== "none" && node.getBoundingClientRect().width > 0);
			const other = markers.find((node) => !node.getAttribute("aria-label").startsWith(`${currentName},`));
			return other ? other.getAttribute("aria-label") : null;
		}, parked);
		assert.ok(markerLabel, "the map draws another chapter stop marker while parked");
		const markerName = markerLabel.split(",")[0];
		await page.locator(`.riverfront-cta-stop[aria-label='${markerLabel}'] .riverfront-cta-dot`).click();
		await page.waitForFunction((name) => document.querySelector(".station-panel .station-heading")?.textContent === name, markerName);
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-mode"), "guide", "a station marker never opens free roam");
		await page.getByRole("button", { name: "Jump to Grand (Red)" }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40330");
		assert.ok(await page.locator(".station-artifact img").isVisible(), "the landmark stop shows its authored illustration");
		assert.ok(await page.locator(".station-panel").getByText(/Marina City/).first().isVisible(), "the panel names the landmark it illustrates");

		// The Jackson transfer walks between the two projected platforms.
		await page.getByRole("button", { name: "Jump to Jackson (Red)" }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40560");
		assert.equal((await page.locator(".trip-line").textContent()).trim(), "Red Line");
		await page.getByRole("button", { name: "Jump to Jackson (Blue)" }).click();
		assert.ok(await page.getByText(/Transfer to the Red Line at Jackson/).count() >= 1, "the transfer is labeled");
		await page.mouse.move(720, 450);
		await page.mouse.wheel(0, 130);
		// The walking leg is a transient state: the one-second idle settle pulls
		// the ride back to the Jackson platform, so the car removal is waited on
		// rather than sampled after the capture has spent the window.
		await page.waitForFunction(() => {
			const marker = document.querySelector(".riverfront-ride-train");
			return marker?.dataset.transferMarker === "true" &&
				document.querySelectorAll(".riverfront-ride-train [data-train-car]").length === 0;
		}, null, { timeout: 5000 });
		assert.equal(await page.locator(".riverfront-ride-train [data-train-car]").count(), 0, "the train hides on the walking leg");
		await capture(page, "jackson-transfer");
		await page.mouse.wheel(0, -130);
		await page.waitForTimeout(1300);

		// The terminal keeps its inline guide and CTA board without a duplicate floating launcher.
		await page.getByRole("button", { name: "Jump to The terminal" }).click();
		await page.locator(".terminal-card").waitFor();
		await page.locator(".terminal-transit summary").click();
		await checkTerminalBoard(page);
		assert.ok(await page.locator(".terminal-card").getByRole("searchbox", { name: "Ask a question about Aditya's work" }).isVisible(), "the terminal exposes its inline Ask AI composer");
		assert.equal(await page.locator(".ask-launcher").isVisible().catch(() => false), false, "the floating Ask AI launcher is hidden while the terminal is open");
		const terminalInput = page.locator(".terminal-card .ask-input");
		await page.keyboard.press("?");
		assert.equal(await terminalInput.evaluate((input) => document.activeElement === input), true, "the question mark shortcut focuses the inline terminal composer");
		assert.equal(await page.locator(".ask-dialog").count(), 0, "the question mark shortcut does not open a duplicate global dialog in the terminal");
		assert.ok(await page.getByRole("button", { name: "Finish ride", exact: true }).isVisible(), "the terminal offers Finish ride");
		await page.getByRole("button", { name: /Next chapter/ }).waitFor();
		assert.ok(await page.getByRole("button", { name: /Next chapter/ }).isVisible(), "the terminal links the next chapter");
		await page.locator(".terminal-card details").getByText("Try a question", { exact: true }).click();
		const terminalChip = page.locator(".terminal-card .chip:not(.ask-submit)").first();
		await terminalChip.click();
		await page.locator(".terminal-card .ask-result").first().waitFor();
		await page.locator(".terminal-card .answer .src").first().waitFor({ state: "visible" });
		assert.ok(await page.locator(".terminal-card .ask-result").first().isVisible(), "the terminal chip answer renders inline");
		assert.ok(await page.locator(".terminal-card .answer .src").first().isVisible(), "the inline answer keeps its source");
		await capture(page, "terminal");
		await page.getByRole("button", { name: /Next chapter/ }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40730");
		assert.equal((await page.locator(".trip-strip .trip-line").textContent()).trim(), "Brown Line", "the next chapter rides the Brown Line");

		// The Wells Street Bridge reveal follows route progress on the first
		// forward crossing and returns the camera after the middle third.
		await capture(page, "wells-before");
		await page.mouse.move(720, 450);
		for (let step = 0; step < 6; step++) {
			await page.mouse.wheel(0, 120);
			await page.waitForTimeout(90);
		}
		await page.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.reveal) > .1);
		await capture(page, "wells-mid");
		await rideToStop(page, "40460", { label: "Jump to Merchandise Mart (Brown/Purple)", idle: true });
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.reveal === "0.000");
		await capture(page, "wells-after");
		assert.ok(await page.locator(".station-artifact-sign").isVisible(), "the Mart stop shows the authored platform sign");
		assert.ok(await page.locator(".station-panel").getByText(/Wells Street Bridge/).count() >= 1, "the bridge caption carries its source");

		// The free-roam dock returns to the guided ride, where Routes opens.
		await page.getByRole("button", { name: "Routes", exact: true }).click();
		await page.getByRole("button", { name: "Explore Chicago", exact: true }).click();
		await page.locator('.willis-riverfront[data-mode="explore"]').waitFor();
		await page.getByRole("navigation", { name: "Explore map" }).getByRole("button", { name: /Ride the L|Resume ride/ }).click();
		await page.locator('.willis-riverfront[data-mode="guide"]').waitFor();
		await page.locator(".station-panel .station-heading").waitFor();

		await page.getByRole("button", { name: "Routes", exact: true }).click();
		await page.getByRole("dialog").getByRole("button", { name: /Blue Line to Red Line/ }).click();
		const guidedMatrix = await checkMatrix(page, "guide");
		await page.setViewportSize({ width: 1440, height: 900 });

		// Skip lands on the footer and moves focus to its first action.
		await page.getByRole("button", { name: "Routes", exact: true }).click();
		await page.getByRole("button", { name: "Skip the ride", exact: true }).click();
		await page.waitForFunction(() => document.querySelector("#atlas-end a") === document.activeElement);
		assert.ok(await page.locator("#atlas-end").isVisible(), "skip lands on the Atlas footer");
		await page.goto(new URL("?verify=explore#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.locator('.willis-riverfront[data-mode="explore"]').waitFor();

		// The same nine-view matrix in free roam, with the Conditions drawer open.
		await page.locator(".atlas-maplibre-explore .maplibregl-canvas").waitFor();
		const exploreDock = page.getByRole("navigation", { name: "Explore map" });
		await exploreDock.getByRole("button", { name: "Places", exact: true }).click();
		await exploreDock.getByRole("button", { name: "Conditions", exact: true }).click();
		await page.getByLabel("Map conditions", { exact: true }).waitFor();
		const exploreMatrix = [];
		for (const viewport of viewports) {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.locator(".ride").evaluate((ride) => {
				const bounds = ride.getBoundingClientRect();
				const stage = ride.querySelector(".ride-stage");
				window.scrollTo({ top: window.scrollY + bounds.top + (bounds.height - stage.clientHeight) / 2, behavior: "instant" });
			});
			await page.waitForTimeout(250);
			const geometry = await page.evaluate(() => {
				const bounds = (selector) => {
					const element = document.querySelector(selector);
					if (!element) return null;
					const { top, bottom, height, width, left, right } = element.getBoundingClientRect();
					return { top, bottom, height, width, left, right };
				};
				return {
					viewport: { width: innerWidth, height: innerHeight },
					stage: bounds(".ride-stage"),
					city: bounds(".atlas-maplibre-explore"),
					panel: bounds(".explore-conditions-drawer"),
					panelClose: bounds(".explore-conditions-drawer .explore-drawer-head button"),
					askSafeArea: bounds(".explore-conditions-drawer [data-ask-launcher-safe-area]"),
					header: bounds(".concept-bar"),
					launcher: bounds(".ask-launcher"),
					dock: bounds(".explore-dock"),
					overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
				};
			});
			assert.ok(Math.abs(geometry.stage.top) <= 1, `${viewport.name} explore: stage is pinned`);
			assert.ok(Math.abs(geometry.stage.height - geometry.viewport.height) <= 1, `${viewport.name} explore: stage fills the viewport`);
			assert.ok(geometry.city.top < geometry.viewport.height && geometry.city.bottom > 0 && geometry.city.width > 100, `${viewport.name} explore: city is on screen`);
			assert.ok(geometry.panel.top >= geometry.header.bottom, `${viewport.name} explore: Conditions drawer clears the measured header`);
			assert.ok(geometry.dock.bottom <= geometry.viewport.height, `${viewport.name} explore: map dock fits the viewport`);
			assert.ok(geometry.panel.bottom <= geometry.viewport.height, `${viewport.name} explore: Conditions drawer fits the viewport`);
			assert.ok(geometry.overflow <= 0, `${viewport.name} explore: no horizontal overflow`);
			const overlaps = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
			assert.ok(geometry.askSafeArea && geometry.askSafeArea.left <= geometry.launcher.left && geometry.askSafeArea.right >= geometry.launcher.right &&
				geometry.askSafeArea.top <= geometry.launcher.top && geometry.askSafeArea.bottom >= geometry.launcher.bottom,
			`${viewport.name} explore: launcher sits in the reserved drawer header slot`);
			assert.ok(!overlaps(geometry.launcher, geometry.panelClose), `${viewport.name} explore: launcher clears the drawer Close control`);
			assert.ok(!overlaps(geometry.launcher, geometry.dock), `${viewport.name} explore: launcher clears the dock`);

			await capture(page, `matrix-explore-${viewport.width}x${viewport.height}`);
			exploreMatrix.push({ viewport: `${viewport.width}x${viewport.height}`, panelTop: Math.round(geometry.panel.top), dockBottom: Math.round(geometry.dock.bottom), overflow: geometry.overflow });
		}
		if (screenshotDir) writeFileSync(path.join(screenshotDir, "matrix-results.json"), JSON.stringify({ guidedMatrix, exploreMatrix }, null, 2) + "\n");

		// The Dispatch: filters, the guide, a project page, and the way back.
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.locator("#btn-dispatch").click({ noWaitAfter: true });
		await page.waitForFunction(() => document.title.includes("The Dispatch"));
		assert.equal(new URL(page.url()).hash, "");
		await page.locator("#btn-atlas").click({ noWaitAfter: true });
		await page.waitForFunction(() => document.title.includes("The Atlas"));
		assert.equal(new URL(page.url()).hash, "#atlas");
		await page.locator("#btn-dispatch").click({ noWaitAfter: true });
		await page.waitForFunction(() => document.title.includes("The Dispatch"));
		const projectCount = await page.locator(".project-card").count();
		const projectSearch = page.getByRole("searchbox", { name: "Find a project" });
		await projectSearch.fill("75-path");
		const apiCard = page.locator(".project-card").filter({ hasText: "Access control for a 75-path inspection API" });
		assert.ok(await apiCard.getByText("75", { exact: true }).count());
		assert.ok(await apiCard.getByText("API paths on the platform").count());
		assert.ok(await apiCard.getByText("self-reported").count());
		await projectSearch.fill("");
		await page.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: "offline-first" }).click();
		assert.match(await page.getByRole("status").first().innerText(), new RegExp(`^1 of ${projectCount} projects$`, "i"));
		await projectSearch.fill("offline");
		assert.match(await page.getByRole("status").first().innerText(), /[1-9]\d* of \d+ projects/i);
		await page.getByRole("button", { name: "Clear filters" }).click();
		const offlinePrompt = page.getByRole("button", { name: "How does the offline sync stay correct?" });
		await offlinePrompt.click();
		const dispatchGuideDialog = page.getByRole("dialog", { name: "Ask about Aditya's work" });
		await dispatchGuideDialog.locator(".answer .ask-result").first().waitFor();
		assert.ok(await dispatchGuideDialog.locator(".answer .src").first().isVisible(), "the Dispatch guide answer keeps its source");
		await page.keyboard.press("Escape");
		await dispatchGuideDialog.waitFor({ state: "hidden" });
		assert.equal(await offlinePrompt.evaluate((button) => document.activeElement === button), true, "closing a prompt-opened guide restores focus to its prompt");
		await askLauncher.click();
		const qaAskDialog = page.getByRole("dialog", { name: "Ask about Aditya's work" });
		const qaAskInput = qaAskDialog.getByRole("searchbox", { name: "Ask a question about Aditya's work" });
		await qaAskInput.fill("tell me about glanss");
		await qaAskDialog.getByRole("button", { name: "Ask", exact: true }).click();
		await qaAskInput.fill("what language is the kernel written in");
		await qaAskDialog.getByRole("button", { name: "Ask", exact: true }).click();
		await qaAskDialog.getByText("CURRENT answer for the latest question", { exact: true }).waitFor();
		await page.waitForTimeout(2400);
		assert.equal(await qaAskDialog.getByText("STALE answer from the earlier question", { exact: true }).count(), 0, "a late service response cannot replace the latest answer");
		failNextGlanss = true;
		await qaAskInput.fill("tell me about glanss");
		await qaAskDialog.getByRole("button", { name: "Ask", exact: true }).click();
		await qaAskDialog.getByRole("heading", { name: "Glanss", exact: true }).waitFor();
		await page.keyboard.press("Escape");
		await page.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: "offline-first" }).click();
		await projectSearch.fill("offline");
		const dispatchReturnProjectLink = page.locator(".project-card a[href^='/portfolio/projects/offline-sync-engine/']").first();
		await dispatchReturnProjectLink.evaluate((link) => link.addEventListener("click", () => {
			sessionStorage.setItem("portfolio:qa-click-scroll", String(window.scrollY));
		}, { once: true }));
		await dispatchReturnProjectLink.click();
		await page.waitForURL(/\/projects\/offline-sync-engine\/$/);
		const dispatchReturnScroll = await page.evaluate(() => {
			const y = Number(sessionStorage.getItem("portfolio:qa-click-scroll"));
			sessionStorage.removeItem("portfolio:qa-click-scroll");
			return y;
		});
		assert.ok(Number.isFinite(dispatchReturnScroll), "the smoke captures the actual scroll position on project entry");
		const returnLink = page.getByRole("link", { name: /Return to previous view/ });
		const filteredReturn = new URL(await returnLink.getAttribute("href"), baseUrl);
		assert.equal(filteredReturn.searchParams.get("q"), "offline", "the project return link preserves the text filter");
		assert.equal(filteredReturn.searchParams.get("tag"), "offline-first", "the project return link preserves the tag filter");
		await returnLink.click();
		await page.waitForFunction(() => {
			const url = new URL(location.href);
			return url.pathname === "/portfolio/" && url.searchParams.get("q") === "offline" && url.searchParams.get("tag") === "offline-first";
		});
		assert.equal(await projectSearch.inputValue(), "offline", "returning from a project restores the text filter");
		assert.equal(await page.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: "offline-first" }).getAttribute("aria-pressed"), "true", "returning from a project restores the tag filter");
		await page.waitForFunction((expected) => Math.abs(scrollY - expected) <= 2, dispatchReturnScroll);
		await page.getByRole("button", { name: "Clear filters" }).click();
		await Promise.all([
			page.waitForURL(/\/projects\/offline-sync-engine\/?$/),
			page.locator(".dispatch-experience").getByRole("link", { name: "Offline sync for rail-yard inspections" }).click(),
		]);
		assert.equal(await page.locator("h1").innerText(), "Offline sync for rail-yard inspections");
		await capture(page,"project-detail-desktop");
		await page.setViewportSize({width:390,height:844});
		assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),"project details fit phone width");
		await capture(page,"project-detail-phone");
		await page.setViewportSize({width:1440,height:900});
		await Promise.all([
			page.waitForURL(/\/portfolio\/?$/),
			page.getByRole("link", { name: /Return to previous view/ }).click(),
		]);
		assert.ok(await page.locator("#view-dispatch").count());

		await page.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.locator(".station-panel .station-heading").waitFor();
		await page.locator(".trip-stop").nth(4).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40560");
		const atlasScroll = await page.evaluate(() => scrollY);
		const atlasProject = page.locator(".station-panel .station-project a");
		await Promise.all([page.waitForURL(/\/projects\/[^/]+\/$/), atlasProject.click()]);
		assert.ok(await page.locator('.detail-head .back a').getByText("The Dispatch", { exact: true }).count() >= 1, "Atlas-origin project detail keeps a direct Dispatch link");
		assert.ok(await page.locator('.detail-head .back a').getByText("The Atlas", { exact: true }).count() >= 1, "Atlas-origin project detail keeps a direct Atlas link");
		await page.getByRole("link", { name: /Return to previous view/ }).click();
		await page.waitForURL(/#atlas-ride$/);
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40560");
		await page.waitForFunction((expected) => Math.abs(scrollY - expected) <= 2, atlasScroll);
		assert.equal(new URL(page.url()).hash, "#atlas-ride", "Atlas project return restores the ride facade");
		await page.close();

		// The phone: two full phases by touch, and the strip drags horizontally.
		const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
		const touchPage = await touchContext.newPage();
		touchPage.on("pageerror", (error) => errors.push(error.message));
		await touchPage.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
		await touchPage.locator(".station-panel .station-heading").waitFor();
		await touchPage.waitForFunction(() => {
			const canvas = document.querySelector(".riverfront-canvas");
			return Boolean(canvas?.dataset.renderZoom) && Number(canvas?.dataset.entities ?? 0) > 0;
		}, null, { polling: 200, timeout: 60000 });
		const touchSession = await touchContext.newCDPSession(touchPage);
		const swipe = async (distance) => {
			await touchSession.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 7, x: 195, y: 460 }] });
			for (const fraction of [.3, .6, 1]) {
				await touchSession.send("Input.dispatchTouchEvent", {
					type: "touchMove",
					touchPoints: [{ id: 7, x: 195, y: 460 - Math.round(distance * fraction) }],
				});
				await touchPage.waitForTimeout(36);
			}
			await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		};
		let phases = 0;
		let previous = await touchPage.locator(".willis-riverfront").getAttribute("data-guide-stop");
		for (let step = 0; step < 30 && phases < 2; step++) {
			await swipe(420);
			await touchPage.waitForFunction((prior) => {
				const stop = document.querySelector(".willis-riverfront")?.dataset.guideStop;
				return Boolean(stop && stop !== prior);
			}, previous, { timeout: 3000 }).catch(() => {});
			const current = await touchPage.locator(".willis-riverfront").getAttribute("data-guide-stop");
			if (current && current !== previous) { phases += 1; previous = current; }
		}
		assert.ok(phases >= 2, "two full phone phases advance by native touch scrolling");
		const phoneActiveLabel = await touchPage.locator('.trip-stop[aria-current="step"]').evaluate((button) => {
			const label = button.querySelector("em");
			const buttonBounds = button.getBoundingClientRect();
			const laneBounds = button.closest(".trip-dots").getBoundingClientRect();
			const labelBounds = label.getBoundingClientRect();
			return { text: label.textContent?.trim(), display: getComputedStyle(label).display, width: labelBounds.width,
				left: labelBounds.left, right: labelBounds.right, buttonLeft: buttonBounds.left, buttonRight: buttonBounds.right,
				laneLeft: laneBounds.left, laneRight: laneBounds.right };
		});
		assert.ok(phoneActiveLabel.text && phoneActiveLabel.display !== "none" && phoneActiveLabel.width > 0,
			"the active phone stop label remains visible");
		assert.ok(phoneActiveLabel.left >= phoneActiveLabel.buttonLeft && phoneActiveLabel.right <= phoneActiveLabel.buttonRight,
			"the active phone stop label stays inside its pill");
		assert.ok(phoneActiveLabel.left >= phoneActiveLabel.laneLeft && phoneActiveLabel.right <= phoneActiveLabel.laneRight,
			"the active phone stop label stays inside the visible stop lane");
		await touchPage.setViewportSize({ width: 320, height: 844 });
		await touchPage.waitForTimeout(120);
		const narrowActiveLabel = await touchPage.locator('.trip-stop[aria-current="step"] em').evaluate((label) => {
			const bounds = label.getBoundingClientRect();
			const lane = label.closest(".trip-dots").getBoundingClientRect();
			return { text: label.textContent?.trim(), left: bounds.left, right: bounds.right, laneLeft: lane.left, laneRight: lane.right };
		});
		assert.ok(narrowActiveLabel.text && narrowActiveLabel.left >= narrowActiveLabel.laneLeft && narrowActiveLabel.right <= narrowActiveLabel.laneRight,
			"the active phone stop label remains inside the strip after narrowing to 320px");
		await touchPage.setViewportSize({ width: 390, height: 844 });
		const lane = touchPage.locator(".trip-dots");
		await lane.evaluate((element) => { element.scrollLeft = 0; });
		const laneStart = await lane.evaluate((element) => element.scrollLeft);
		const laneBox = await lane.boundingBox();
		const x = Math.round(laneBox.x + laneBox.width - 10);
		const y = Math.round(laneBox.y + laneBox.height / 2);
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 8, x, y }] });
		for (const fraction of [.35, .7, 1]) {
			await touchSession.send("Input.dispatchTouchEvent", {
				type: "touchMove",
				touchPoints: [{ id: 8, x: x - Math.round(75 * fraction), y }],
			});
			await touchPage.waitForTimeout(36);
		}
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await touchPage.waitForTimeout(200);
		assert.ok(await lane.evaluate((element) => element.scrollLeft) !== laneStart, "the trip strip scrolls horizontally with a touch drag");
		assert.ok(await touchPage.locator(".strip-counter").isVisible(), "the strip counter stays readable on the phone");
		await capture(touchPage, "phone-ride");
		await touchPage.getByRole("button", { name: "Routes", exact: true }).tap();
		await capture(touchPage, "phone-routes");
		await touchContext.close();

		assert.deepEqual(errors, [], "no uncaught browser errors");
		console.log(JSON.stringify({ result: "passed", baseUrl: baseUrl.href, guidedMatrix, exploreMatrix }, null, 2));
	}
} finally {
	await browser.close();
}
