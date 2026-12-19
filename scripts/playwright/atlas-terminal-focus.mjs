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
	}));
	assert.equal(selection.stop, "terminal", "focused terminal interaction keeps the terminal mounted");
	assert.ok(selection.progress >= 0.80 && selection.progress <= 0.92, `terminal interaction stays inside its reading area: ${selection.progress}`);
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
	await page.getByRole("button", { name: "Jump to The terminal", exact: true }).focus();
	await page.keyboard.press("PageUp");
	await page.locator(".terminal-overlay").waitFor({ state: "detached", timeout: 2000 });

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
	console.log(`Terminal station click passed at progress ${selection.progress.toFixed(3)}; scrolling away exited the terminal.`);
} finally {
	releaseSelected();
	await browser.close();
}
