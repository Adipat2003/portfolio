import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

const playwrightBinDir = process.env.PATH
	?.split(path.delimiter)
	.find((directory) => existsSync(path.join(directory, "playwright")));
if (!playwrightBinDir) throw new Error("Playwright was not found on PATH.");
const playwrightCli = realpathSync(path.join(playwrightBinDir, "playwright"));
const requireFromPlaywright = createRequire(playwrightCli);
const { chromium } = requireFromPlaywright("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://127.0.0.1:4181/portfolio/");
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let releaseSelected;
const selectedPending = new Promise((resolve) => { releaseSelected = resolve; });
let selectedCalls = 0;
await page.route("**/transit?*", async (route) => {
	const stationId = new URL(route.request().url()).searchParams.get("station");
	if (stationId === "40260") {
		selectedCalls += 1;
		if (selectedCalls === 1) await selectedPending;
	}
	const available = stationId !== "40260" || selectedCalls > 1;
	await route.fulfill({
		status: 200,
		json: {
			available,
			station_id: stationId,
			stations: [
				{ id: "40380", name: "Clark/Lake" },
				{ id: "40260", name: "State/Lake" },
				{ id: "40730", name: "Washington/Wells" },
				{ id: "40040", name: "Quincy/Wells" },
			],
			arrivals: available ? [
				{ line: "blue", destination: "Forest Park", direction: "Approaching", minutes: 0, isApproaching: true, isDelayed: false, isScheduled: false },
				{ line: "green", destination: "Ashland/63rd", direction: "Inner Loop platform", minutes: 3, isApproaching: false, isDelayed: false, isScheduled: false },
				{ line: "orange", destination: "Midway", direction: "Inner Loop platform", minutes: 5, isApproaching: false, isDelayed: false, isScheduled: false },
			] : [],
		},
	});
});

async function openTerminal(targetPage) {
	await targetPage.getByRole("button", { name: "Jump to The terminal", exact: true }).click({ timeout: 6000 });
	await targetPage.locator(".terminal-card").waitFor({ timeout: 6000 });
	await targetPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal");
}

async function selectChapter(targetPage, id, label) {
	await targetPage.locator(".trip-strip-menu").click({ timeout: 6000 });
	const menu = targetPage.getByRole("dialog", { name: "Routes" });
	await menu.getByRole("button", { name: new RegExp(label) }).click({ timeout: 6000 });
	await targetPage.waitForFunction((chapter) => document.querySelector("#atlas-ride")?.getAttribute("data-guide-chapter") === chapter, id);
}

try {
	await page.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
	await page.locator(".trip-strip").waitFor({ timeout: 12000 });
	await page.getByRole("button", { name: "Jump to The terminal", exact: true }).click({ timeout: 6000 });
	await page.locator(".terminal-card").waitFor({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal");
	assert.equal(await page.locator(".terminal-card").getAttribute("role"), "region", "terminal content is a labeled region, not a live status wrapper");
	assert.equal(await page.locator(".terminal-transit").evaluate((element) => element.open), false, "Loop arrivals are folded on arrival");
	assert.equal(await page.locator(".terminal-card .transit-board").isVisible(), false, "folded arrivals do not cover the terminal question field");
	const terminalInput = page.getByRole("searchbox", { name: "Ask a question about Aditya's work" });
	assert.equal(await terminalInput.isVisible(), true, "Ask AI input is visible in the terminal");
	await terminalInput.fill("What did you build at the hackathon?");
	await terminalInput.press("Enter");
	await page.waitForFunction(() => [...document.querySelectorAll(".terminal-card .answer .src")]
		.some((element) => Boolean(element.textContent?.trim()) && !/rephrasing|no answer yet/i.test(element.textContent ?? "")));
	assert.ok(await page.locator(".terminal-card .answer .src").evaluateAll((elements) => elements.some((element) => Boolean(element.textContent?.trim()) && !/rephrasing|no answer yet/i.test(element.textContent ?? ""))),
		"inline answer keeps its source attribution");
	await page.locator(".terminal-transit > summary").click();
	await page.locator(".terminal-card .transit-board").waitFor({ state: "visible", timeout: 6000 });
	const terminalGeometry = await page.evaluate(() => {
		const bounds = (selector) => {
			const element = document.querySelector(selector);
			if (!element) return null;
			const rect = element.getBoundingClientRect();
			return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height };
		};
		return {
			viewport: { width: innerWidth, height: innerHeight },
			card: bounds(".terminal-card"),
			strip: bounds(".trip-strip"),
			input: bounds(".terminal-card .ask-input"),
			actions: bounds(".terminal-actions"),
			overflow: document.documentElement.scrollWidth - innerWidth,
			launcherVisible: (() => {
				const launcher = document.querySelector(".ask-launcher");
				return Boolean(launcher && getComputedStyle(launcher).display !== "none" && getComputedStyle(launcher).visibility !== "hidden");
			})(),
		};
	});
	assert.ok(terminalGeometry.card && terminalGeometry.strip && terminalGeometry.card.top >= terminalGeometry.strip.bottom,
		`terminal clears the measured trip strip: ${JSON.stringify(terminalGeometry)}`);
	assert.ok(terminalGeometry.card && terminalGeometry.card.bottom <= terminalGeometry.viewport.height + 1, `terminal fits viewport: ${JSON.stringify(terminalGeometry)}`);
	assert.ok(terminalGeometry.input && terminalGeometry.input.top >= terminalGeometry.card.top && terminalGeometry.input.bottom <= terminalGeometry.viewport.height,
		`inline question field is visible: ${JSON.stringify(terminalGeometry)}`);
	assert.ok(terminalGeometry.actions && terminalGeometry.actions.bottom <= terminalGeometry.viewport.height + 1, `journey actions are visible: ${JSON.stringify(terminalGeometry)}`);
	assert.equal(terminalGeometry.overflow, 0, "terminal has no horizontal overflow");
	assert.equal(terminalGeometry.launcherVisible, false, "terminal uses inline Ask AI without the floating dot");
	const selectedStation = page.getByRole("button", { name: "State/Lake", exact: true });
	await page.evaluate(() => {
		const board = document.querySelector(".transit-board");
		if (!board) throw new Error("Transit board did not mount");
		(window).__terminalBoard = board;
		const ride = document.querySelector("#atlas-ride");
		const stage = document.querySelector(".ride-stage");
		if (!ride || !stage) throw new Error("Ride geometry is missing");
		const rideTop = ride.getBoundingClientRect().top + window.scrollY;
		const travel = Math.max(1, ride.offsetHeight - stage.clientHeight);
		window.scrollTo({ top: rideTop + 0.832 * travel, behavior: "instant" });
	});
	await selectedStation.click({ timeout: 6000 });
	await page.locator('.transit-board[data-station="40260"][data-state="loading"]').waitFor({ timeout: 6000 });
	const selection = await page.evaluate(() => ({
		stop: document.querySelector(".willis-riverfront")?.dataset.guideStop,
		progress: Number(document.querySelector(".ride-stage")?.style.getPropertyValue("--ride-progress")),
		sameBoard: (window).__terminalBoard === document.querySelector(".transit-board"),
		pressed: document.querySelector('.transit-stations button[aria-pressed="true"]')?.textContent,
		alignment: (() => {
			const ride = document.querySelector("#atlas-ride");
			const stage = document.querySelector(".ride-stage");
			if (!ride || !stage) return null;
			const rideTop = ride.getBoundingClientRect().top + window.scrollY;
			const terminalOffset = rideTop + 0.88 * Math.max(0, ride.offsetHeight - stage.clientHeight);
			return { distance: Math.abs(window.scrollY - terminalOffset), limit: stage.clientHeight * 2 };
		})(),
	}));
	assert.equal(selection.stop, "terminal", "focused terminal interaction keeps the terminal mounted");
	assert.ok(selection.alignment && selection.alignment.distance <= selection.alignment.limit,
		`programmatic correction stays within two stage heights: ${JSON.stringify(selection.alignment)}`);
	assert.equal(selection.sameBoard, true, "station selection does not remount the transit board");
	assert.equal(selection.pressed, "State/Lake", "the station selection completes");
	releaseSelected();
	await page.locator('.transit-board[data-station="40260"][data-state="unavailable"]').waitFor({ timeout: 6000 });
	await page.getByRole("button", { name: /Retry live arrivals/i }).click({ timeout: 6000 });
	await page.locator('.transit-board[data-station="40260"][data-state="available"]').waitFor({ timeout: 6000 });
	await page.waitForTimeout(1250);
	const settled = await page.evaluate(() => ({
		stop: document.querySelector(".willis-riverfront")?.dataset.guideStop,
		sameBoard: (window).__terminalBoard === document.querySelector(".transit-board"),
		pressed: document.querySelector('.transit-stations button[aria-pressed="true"]')?.textContent,
	}));
	assert.equal(settled.stop, "terminal", "the terminal remains after idle settle");
	assert.equal(settled.sameBoard, true, "idle settle keeps the selected transit board mounted");
	assert.equal(settled.pressed, "State/Lake", "idle settle keeps the selected station");

	const pageYBeforeInnerWheel = await page.evaluate(() => window.scrollY);
	await page.locator(".terminal-overlay").hover();
	await page.mouse.wheel(0, 120);
	await page.waitForTimeout(100);
	assert.equal(await page.evaluate(() => window.scrollY), pageYBeforeInnerWheel, "wheel inside the terminal overlay does not scroll the ride");
	assert.equal(await page.locator(".terminal-overlay").count(), 1, "contained terminal scrolling keeps the terminal mounted");

	await page.mouse.move(100, 450);
	await page.mouse.wheel(0, -1200);
	await page.locator(".terminal-overlay").waitFor({ state: "detached", timeout: 2000 });
	await page.getByRole("button", { name: "Jump to The terminal", exact: true }).click({ timeout: 6000 });
	await page.locator(".terminal-overlay").waitFor({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal");

	await page.evaluate(() => {
		(document.activeElement instanceof HTMLElement) && document.activeElement.blur();
		const ride = document.querySelector("#atlas-ride");
		const stage = document.querySelector(".ride-stage");
		if (!ride || !stage) throw new Error("Ride geometry is missing");
		const rideTop = ride.getBoundingClientRect().top + window.scrollY;
		const travel = Math.max(1, ride.offsetHeight - stage.clientHeight);
		window.scrollTo({ top: rideTop + 0.74 * travel, behavior: "instant" });
	});
	await page.locator(".terminal-overlay").waitFor({ state: "detached", timeout: 3000 });

	await openTerminal(page);
	await page.getByRole("button", { name: /Next chapter.*Brown Line/ }).click({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector("#atlas-ride")?.getAttribute("data-guide-chapter") === "brn");
	await page.locator(".trip-strip-menu").click({ timeout: 6000 });
	const routeDialog = page.getByRole("dialog", { name: "Routes" });
	await routeDialog.waitFor({ timeout: 6000 });
	await routeDialog.getByRole("button", { name: /Blue Line.*Downtown subway/ }).click({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector("#atlas-ride")?.getAttribute("data-guide-chapter") === "blue");

	await openTerminal(page);
	await page.locator(".trip-strip-menu").click({ timeout: 6000 });
	const stripDialog = page.getByRole("dialog", { name: "Routes" });
	await stripDialog.getByRole("button", { name: /Red Line.*North through downtown/ }).click({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector("#atlas-ride")?.getAttribute("data-guide-chapter") === "red");

	for (const next of [
		{ id: "brn", label: "Brown Line" },
		{ id: "g", label: "Green Line" },
		{ id: "org", label: "Orange Line" },
		{ id: "pink", label: "Pink Line" },
		{ id: "p", label: "Purple Line" },
		{ id: "y", label: "Yellow Line" },
	]) {
		await openTerminal(page);
		await page.getByRole("button", { name: new RegExp(`Next chapter.*${next.label}`) }).click({ timeout: 6000 });
		await page.waitForFunction((chapter) => document.querySelector("#atlas-ride")?.getAttribute("data-guide-chapter") === chapter, next.id);
	}
	await openTerminal(page);
	assert.equal(await page.getByRole("button", { name: /Next chapter/ }).count(), 0, "the last chapter has no unavailable next action");
	const firstStopLabel = await page.locator(".trip-stop").first().getAttribute("aria-label");
	await page.getByRole("button", { name: "Ride again", exact: true }).click({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector("#atlas-ride")?.getAttribute("data-guide-phase") === "1");
	assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), firstStopLabel, "Ride again restores focus to the first stop");
	await openTerminal(page);
	await page.getByRole("button", { name: "Explore Chicago", exact: true }).click({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "explore");
	assert.match(new URL(page.url()).hash, /atlas-explore/, "Explore Chicago changes to the free exploration chapter");

	const finishPage = await browser.newPage({ viewport: { width: 1280, height: 600 } });
	try {
		await finishPage.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
		await finishPage.locator(".trip-strip").waitFor({ timeout: 12000 });
		await openTerminal(finishPage);
		await finishPage.getByRole("button", { name: "Finish ride", exact: true }).click({ timeout: 6000 });
		await finishPage.waitForFunction(() => document.activeElement === document.querySelector("#atlas-end a"));
		assert.equal(await finishPage.locator("#atlas-end").isVisible(), true, "Finish ride reaches the portfolio end chapter");
	} finally {
		await finishPage.close();
	}

	const shortPage = await browser.newPage({ viewport: { width: 1280, height: 600 } });
	let releaseShortSelected;
	const shortSelectedPending = new Promise((resolve) => { releaseShortSelected = resolve; });
	await shortPage.route("**/transit?*", async (route) => {
		const stationId = new URL(route.request().url()).searchParams.get("station");
		if (stationId === "40260") await shortSelectedPending;
		await route.fulfill({
			status: 200,
			json: {
				available: true,
				station_id: stationId,
				stations: [
					{ id: "40380", name: "Clark/Lake" },
					{ id: "40260", name: "State/Lake" },
					{ id: "40730", name: "Washington/Wells" },
					{ id: "40040", name: "Quincy/Wells" },
				],
				arrivals: [],
			},
		});
	});
	try {
		await shortPage.goto(new URL("?chapter=featured&stop=terminal#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
		await shortPage.locator(".trip-strip").waitFor({ timeout: 12000 });
		await shortPage.locator(".terminal-card").waitFor({ timeout: 6000 });
		await shortPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal");
		await shortPage.locator(".terminal-transit > summary").click();
		await shortPage.locator('.transit-board[data-station="40380"][data-state="empty"]').waitFor({ timeout: 6000 });
		await shortPage.evaluate(() => {
			const board = document.querySelector(".transit-board");
			if (!board) throw new Error("Short laptop transit board did not mount");
			(window).__terminalBoard = board;
			const ride = document.querySelector("#atlas-ride");
			const stage = document.querySelector(".ride-stage");
			if (!ride || !stage) throw new Error("Short laptop ride geometry is missing");
			const rideTop = ride.getBoundingClientRect().top + window.scrollY;
			const travel = Math.max(1, ride.offsetHeight - stage.clientHeight);
			window.scrollTo({ top: rideTop + 0.832 * travel, behavior: "instant" });
		});
		await shortPage.getByRole("button", { name: "State/Lake", exact: true }).click({ timeout: 6000 });
		await shortPage.locator('.transit-board[data-station="40260"][data-state="loading"]').waitFor({ timeout: 6000 });
		await shortPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal", null, { timeout: 6000 });
		const shortResult = await shortPage.evaluate(() => ({
			stop: document.querySelector(".willis-riverfront")?.dataset.guideStop,
			sameBoard: (window).__terminalBoard === document.querySelector(".transit-board"),
			alignmentWithinBound: (() => {
				const ride = document.querySelector("#atlas-ride");
				const stage = document.querySelector(".ride-stage");
				if (!ride || !stage) return false;
				const rideTop = ride.getBoundingClientRect().top + window.scrollY;
				const terminalOffset = rideTop + 0.88 * Math.max(0, ride.offsetHeight - stage.clientHeight);
				return Math.abs(window.scrollY - terminalOffset) <= stage.clientHeight * 2;
			})(),
		}));
		assert.equal(shortResult.stop, "terminal", "short laptop alignment keeps terminal mounted");
		assert.equal(shortResult.sameBoard, true, "short laptop station click does not remount the board");
		assert.equal(shortResult.alignmentWithinBound, true, "short laptop auto alignment stays within two stage heights");
		assert.equal(await shortPage.locator(".terminal-card .ask-input").isVisible(), true, "short laptop keeps inline Ask AI visible");
		assert.equal(await shortPage.getByRole("button", { name: "Finish ride", exact: true }).isVisible(), true, "short laptop keeps finish visible");
		assert.equal(await shortPage.evaluate(() => {
			const card = document.querySelector(".terminal-card");
			return Boolean(card && card.scrollHeight > card.clientHeight);
		}), true, "short laptop terminal content is scrollable");
		await shortPage.locator(".terminal-card").evaluate((card) => card.focus({ preventScroll: true }));
		await shortPage.waitForTimeout(100);
		const shortScrollY = await shortPage.evaluate(() => window.scrollY);
		await shortPage.keyboard.press("PageDown");
		await shortPage.waitForFunction(() => (document.querySelector(".terminal-card")?.scrollTop ?? 0) > 0);
		assert.equal(await shortPage.evaluate(() => window.scrollY), shortScrollY, "keyboard scrolling stays inside the short laptop terminal");
		assert.equal(await shortPage.locator(".terminal-card").count(), 1, "keyboard scrolling keeps the terminal mounted");
	} finally {
		releaseShortSelected();
		await shortPage.close();
	}

	const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
	const touchPage = await touchContext.newPage();
	let releaseTouchSelected;
	const touchSelectedPending = new Promise((resolve) => { releaseTouchSelected = resolve; });
	await touchPage.route("**/transit?*", async (route) => {
		const stationId = new URL(route.request().url()).searchParams.get("station");
		if (stationId === "40260") await touchSelectedPending;
		await route.fulfill({
			status: 200,
			json: {
				available: true,
				station_id: stationId,
				stations: [
					{ id: "40380", name: "Clark/Lake" },
					{ id: "40260", name: "State/Lake" },
					{ id: "40730", name: "Washington/Wells" },
					{ id: "40040", name: "Quincy/Wells" },
				],
				arrivals: [],
			},
		});
	});
	try {
		await touchPage.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
		await touchPage.locator(".trip-strip").waitFor({ timeout: 12000 });
		await touchPage.locator(".trip-strip-menu").click({ timeout: 6000 });
		await touchPage.getByRole("dialog", { name: "Routes" }).waitFor({ timeout: 6000 });
		await touchPage.keyboard.press("Escape");
		assert.equal(await touchPage.evaluate(() => document.activeElement?.getAttribute("class")), "trip-strip-menu", "Escape returns focus to the phone trip-strip Routes control");
		await touchPage.getByRole("button", { name: "Jump to The terminal", exact: true }).click({ timeout: 6000 });
		const transitSummary = touchPage.locator(".terminal-transit > summary");
		assert.equal(await transitSummary.evaluate((summary) => {
			const rect = summary.getBoundingClientRect();
			return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest("summary") === summary;
		}), true, "phone transit toggle receives pointer hit at its center");
		await transitSummary.click();
		await touchPage.locator(".terminal-card .transit-board").waitFor({ timeout: 6000 });
		await touchPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal");
		assert.equal(await touchPage.locator(".terminal-card .ask-input").isVisible(), true, "phone keeps inline Ask AI visible");
		assert.equal(await touchPage.getByRole("button", { name: "Finish ride", exact: true }).isVisible(), true, "phone keeps finish visible");
		assert.equal(await touchPage.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "phone terminal has no horizontal overflow");
		assert.equal(await touchPage.locator(".ask-launcher").isVisible(), false, "phone terminal has no duplicate Ask AI dot");
		await touchPage.evaluate(() => {
			const board = document.querySelector(".transit-board");
			if (!board) throw new Error("Touch transit board did not mount");
			(window).__terminalBoard = board;
			const ride = document.querySelector("#atlas-ride");
			const stage = document.querySelector(".ride-stage");
			if (!ride || !stage) throw new Error("Touch ride geometry is missing");
			const rideTop = ride.getBoundingClientRect().top + window.scrollY;
			const travel = Math.max(1, ride.offsetHeight - stage.clientHeight);
			window.scrollTo({ top: rideTop + 0.832 * travel, behavior: "instant" });
		});
		await touchPage.getByRole("button", { name: "State/Lake", exact: true }).click({ timeout: 6000 });
		await touchPage.locator('.transit-board[data-station="40260"][data-state="loading"]').waitFor({ timeout: 6000 });
		assert.equal(await touchPage.locator(".terminal-overlay").count(), 1, "phone programmatic alignment retains the terminal");
		assert.equal(await touchPage.evaluate(() => (window).__terminalBoard === document.querySelector(".transit-board")), true,
			"phone station selection keeps the same transit board");
		assert.equal(await touchPage.evaluate(() => {
			const ride = document.querySelector("#atlas-ride");
			const stage = document.querySelector(".ride-stage");
			if (!ride || !stage) return false;
			const rideTop = ride.getBoundingClientRect().top + window.scrollY;
			const terminalOffset = rideTop + 0.88 * Math.max(0, ride.offsetHeight - stage.clientHeight);
			return Math.abs(window.scrollY - terminalOffset) <= stage.clientHeight * 2;
		}), true, "phone auto alignment stays within two stage heights");
		const touchPoint = await touchPage.evaluate(() => {
			const city = document.querySelector(".riverfront-canvas")?.getBoundingClientRect();
			const overlay = document.querySelector(".terminal-overlay")?.getBoundingClientRect();
			const strip = document.querySelector(".trip-strip")?.getBoundingClientRect();
			if (!city || !overlay || !strip) throw new Error("Touch targets are missing");
			const x = city.left + 2;
			for (let y = Math.max(strip.bottom + 8, city.top + 80); y < innerHeight - 80; y += 8) {
				if (x < overlay.left || x > overlay.right || y < overlay.top || y > overlay.bottom) return { x, y };
			}
			throw new Error("Could not find a canvas point outside the terminal");
		});
		const scrollBeforeTouch = await touchPage.evaluate(() => window.scrollY);
		const touchSession = await touchContext.newCDPSession(touchPage);
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 7, ...touchPoint }] });
		for (const y of [touchPoint.y + 180, touchPoint.y + 360, touchPoint.y + 540]) {
			await touchSession.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ id: 7, x: touchPoint.x, y }] });
			await touchPage.waitForTimeout(40);
		}
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await touchPage.locator(".terminal-overlay").waitFor({ state: "detached", timeout: 3000 });
		assert.ok(await touchPage.evaluate(() => window.scrollY) < scrollBeforeTouch, "one-finger canvas scroll moves backward out of the terminal");
		await touchSession.detach();
		console.log("Phone alignment retained State/Lake; one-finger canvas scroll exited the terminal.");
	} finally {
		releaseTouchSelected();
		await touchContext.close();
	}
	const drawerPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
	try {
		await drawerPage.goto(new URL("?station=40380#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
		const closePlace = drawerPage.getByRole("button", { name: "Close place details", exact: true });
		await closePlace.waitFor({ timeout: 12000 });
		const drawerHit = await closePlace.evaluate((button) => {
			const rect = button.getBoundingClientRect();
			const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			return { hit: hit?.closest("button") === button, label: hit?.closest("button")?.getAttribute("aria-label") };
		});
		assert.equal(drawerHit.hit, true, `phone drawer Close receives pointer hit: ${JSON.stringify(drawerHit)}`);
		await closePlace.click({ timeout: 6000 });
		assert.equal(await drawerPage.locator(".explore-drawer").count(), 0, "phone drawer Close closes the selected station drawer");
	} finally {
		await drawerPage.close();
	}
	console.log(`Terminal station click passed at progress ${selection.progress.toFixed(3)}; scrolling away exited the terminal.`);
} finally {
	releaseSelected();
	await browser.close();
}
