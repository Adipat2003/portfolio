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
await page.route("**/transit?*", async (route) => {
	const stationId = new URL(route.request().url()).searchParams.get("station");
	if (stationId === "40260") await selectedPending;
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
	await page.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
	await page.locator(".trip-strip").waitFor({ timeout: 12000 });
	await page.getByRole("button", { name: "Jump to The terminal", exact: true }).click({ timeout: 6000 });
	await page.locator(".terminal-card .transit-board").waitFor({ timeout: 6000 });
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal");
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
		await shortPage.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
		await shortPage.locator(".trip-strip").waitFor({ timeout: 12000 });
		await shortPage.getByRole("button", { name: "Jump to The terminal", exact: true }).click({ timeout: 6000 });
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
		await touchPage.getByRole("button", { name: "Jump to The terminal", exact: true }).click({ timeout: 6000 });
		await touchPage.locator(".terminal-card .transit-board").waitFor({ timeout: 6000 });
		await touchPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal");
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
	console.log(`Terminal station click passed at progress ${selection.progress.toFixed(3)}; scrolling away exited the terminal.`);
} finally {
	releaseSelected();
	await browser.close();
}
