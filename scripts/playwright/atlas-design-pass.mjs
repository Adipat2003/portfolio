import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const playwrightBinDir = process.env.PATH
	?.split(path.delimiter)
	.find((directory) => existsSync(path.join(directory, "playwright")));
if (!playwrightBinDir) throw new Error("Playwright was not found. Run with the npm exec command in scripts/playwright/README.md.");
const playwrightCli = realpathSync(path.join(playwrightBinDir, "playwright"));
const requireFromPlaywright = createRequire(playwrightCli);
const { chromium } = requireFromPlaywright("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3002/portfolio/");
const screenshotDir = process.env.SCREENSHOT_DIR;
const captures = [];

async function capture(page, name) {
	captures.push(name);
	if (!screenshotDir) return;
	mkdirSync(screenshotDir, { recursive: true });
	const session = await page.context().newCDPSession(page);
	const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
	writeFileSync(path.join(screenshotDir, name + ".jpg"), Buffer.from(data, "base64"));
	await session.detach();
}

async function enterExplore(page) {
	await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.locator('.willis-riverfront[data-mode="explore"]').waitFor({ timeout: 30000 });
	await page.waitForFunction(() => {
		const canvas = document.querySelector(".riverfront-canvas");
		return canvas?.dataset.cityOverview === "ready" || Boolean(canvas?.dataset.cityCenter);
	}, null, { timeout: 60000 });
	await page.waitForTimeout(700);
	// Map tools holds the compact controls and the place list, so it opens before
	// the check reaches for either.
	const tools = page.locator("details.riverfront-disclosure");
	const summary = page.locator("details.riverfront-disclosure > summary");
	await summary.click();
	await page.locator("details.riverfront-disclosure[open]").waitFor({ timeout: 10000 });
	if (!(await tools.evaluate((node) => node.open))) await summary.click();
	assert.ok(await tools.evaluate((node) => node.open), "Map tools opens for the check");
	await page.locator(".riverfront-popover .map-tools-icon").first().waitFor({ state: "visible", timeout: 30000 });
}

const VIEWPORTS = [
	{ name: "desktop", width: 1440, height: 900 },
	{ name: "short laptop", width: 1280, height: 600 },
	{ name: "phone", width: 390, height: 844 },
];

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
const problems = [];
try {
	// 1. The popover stays inside the viewport at every measured size, with the
	//    contents scrolling inside it.
	for (const viewport of VIEWPORTS) {
		const page = await browser.newPage({ viewport });
		page.on("pageerror", (error) => problems.push(viewport.name + ": " + error.message));
		await enterExplore(page);
		await page.waitForTimeout(400);
		const box = await page.evaluate(() => {
			const popover = document.querySelector(".riverfront-popover").getBoundingClientRect();
			const lane = document.querySelector(".highlight-list");
			return {
				popover: [Math.round(popover.top), Math.round(popover.bottom)],
				viewport: window.innerHeight,
				scrollY: window.scrollY,
				laneScrolls: lane.scrollHeight > lane.clientHeight,
				popoverOverflow: getComputedStyle(document.querySelector(".riverfront-popover")).overflowY,
			};
		});
		assert.ok(box.popover[1] <= box.viewport,
			viewport.name + ": the open Map tools popover stays inside the viewport, bottom " + box.popover[1] + " of " + box.viewport);
		assert.ok(box.popover[0] >= 0, viewport.name + ": the popover top stays on screen");
		assert.equal(box.scrollY, 0, viewport.name + ": the open state needs no page scroll");
		assert.ok(box.laneScrolls, viewport.name + ": the place list scrolls inside the popover");
		assert.equal(box.popoverOverflow, "auto", viewport.name + ": the popover scrolls its own contents");
		if (viewport.name === "desktop") await capture(page, "design-desktop-open");
		if (viewport.name === "phone") await capture(page, "design-phone-open");
		await page.locator("details.riverfront-disclosure > summary").click();
		await page.waitForTimeout(300);
		if (viewport.name === "desktop") await capture(page, "design-desktop-closed");
		if (viewport.name === "phone") await capture(page, "design-phone-closed");
		await page.close();
	}

	// 2. The route strip reads as an enamel platform sign with the active stop at
	//    the strongest contrast and the station-dot rule under the active line.
	const ride = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	ride.on("pageerror", (error) => problems.push("ride: " + error.message));
	await ride.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
	await ride.locator(".station-panel .station-heading").waitFor({ timeout: 30000 });
	await ride.waitForTimeout(1600);
	const strip = await ride.evaluate(() => {
		const sign = document.querySelector(".trip-strip");
		const line = document.querySelector(".trip-line");
		const active = document.querySelector(".trip-stop.hit");
		const styles = (node) => {
			const s = getComputedStyle(node);
			return { fill: s.backgroundColor, color: s.color, radius: s.borderRadius, min: s.minHeight };
		};
		const rule = line ? getComputedStyle(line, "::after") : null;
		const dot = active ? getComputedStyle(active, "::after") : null;
		return {
			sign: styles(sign),
			line: line ? styles(line) : null,
			active: active ? styles(active) : null,
			rule: rule ? { height: rule.height, background: rule.backgroundColor } : null,
			dot: dot ? { width: dot.width, background: dot.backgroundColor } : null,
			targets: Array.from(document.querySelectorAll(".trip-stop")).map((node) => node.getBoundingClientRect().height),
		};
	});
	assert.equal(strip.sign.radius, "6px", "the sign keeps the shared 6 px radius");
	assert.equal(strip.active.fill, "rgb(18, 16, 14)", "the active stop inverts to the ink fill");
	assert.equal(strip.active.color, "rgb(247, 244, 238)", "the active stop carries paper type");
	assert.ok(strip.rule && parseFloat(strip.rule.height) <= 1.01, "the station-dot rule is a hairline under the active line");
	assert.ok(strip.dot && parseFloat(strip.dot.width) >= 5, "the active stop carries its line-color dot");
	assert.ok(strip.targets.every((height) => height >= 44), "every stop pill keeps a 44 px target");
	await capture(ride, "design-ride");
	await ride.close();

	// 3. A selected place reads as a printed map card: the bridge joint divider,
	//    the sourced prose, the signal highlight on the mark, and a close that
	//    returns focus.
	const select = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	select.on("pageerror", (error) => problems.push("select: " + error.message));
	await enterExplore(select);
	// Map tools is already open from entering free roam, so the list is the
	// keyboard path to the first record.
	await select.locator(".highlight-list button").first().click();
	await select.waitForFunction(() => Boolean(document.querySelector('.riverfront-highlight[aria-pressed="true"]')));
	// The reveal is a short line settle, so wait for it to finish rather than
	// guessing a duration and reading a mid-transition color.
	await select.evaluate(() => new Promise((resolve) => {
		const shape = document.querySelector('.riverfront-highlight[aria-pressed="true"] .highlight-shape');
		const running = shape ? shape.getAnimations() : [];
		if (!running.length) { resolve(); return; }
		Promise.all(running.map((animation) => animation.finished)).then(resolve, resolve);
	}));
	const card = await select.evaluate(() => {
		const panel = document.querySelector(".willis-details");
		const joint = document.querySelector(".detail-head .detail-joint");
		const mark = document.querySelector('.riverfront-highlight[aria-pressed="true"] .highlight-shape');
		return {
			radius: getComputedStyle(panel).borderRadius,
			joint: Boolean(joint),
			jointPaths: joint ? joint.querySelectorAll("path, circle").length : 0,
			markId: mark?.closest(".riverfront-highlight")?.getAttribute("data-highlight") ?? null,
			markPressed: mark?.closest(".riverfront-highlight")?.getAttribute("aria-pressed") ?? null,
			markStroke: mark ? getComputedStyle(mark).stroke : null,
			markWidth: mark ? getComputedStyle(mark).strokeWidth : null,
			prose: (document.querySelector(".highlight-detail")?.textContent ?? "").length,
			close: Boolean(document.querySelector(".detail-close")),
		};
	});
	assert.equal(card.radius, "6px", "the detail card keeps the shared radius");
	assert.ok(card.joint && card.jointPaths >= 3, "the open detail header carries the bridge joint divider");
	assert.equal(card.markStroke, "rgb(232, 176, 75)", "the selected mark carries the signal gold");
	assert.ok(parseFloat(card.markWidth) >= 2, "the selected mark keeps a 2 px edge");
	assert.ok(card.prose > 120, "the card keeps the sourced prose");
	// The capture is taken with the card and its mark still on screen.
	await capture(select, "design-selected-place");
	const trigger = await select.evaluate(() => document.activeElement?.getAttribute("data-highlight-button") ?? document.activeElement?.className);
	await select.locator(".detail-close").click();
	await select.waitForTimeout(120);
	await select.waitForFunction(() => !document.querySelector('.riverfront-highlight[aria-pressed="true"]'));
	assert.equal(await select.evaluate(() => document.activeElement?.getAttribute("data-highlight-button") ?? document.activeElement?.className), trigger,
		"the close button returns focus to the control that opened the card");
	await select.close();

	// 4. A selected building draws its own City footprint outline.
	const building = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await enterExplore(building);
	const target = await building.evaluate(() => {
		const layer = document.querySelector(".riverfront-highlights");
		const visible = Array.from(layer.children).filter((group) => !group.hasAttribute("hidden"));
		const pick = visible.find((group) => group.getAttribute("data-highlight")?.startsWith("building-")) ?? visible[0];
		return pick?.getAttribute("data-highlight") ?? null;
	});
	assert.ok(target, "a building outline is on screen to select");
	await building.locator('.riverfront-highlight[data-highlight="' + target + '"]').click({ timeout: 20000 });
	await building.waitForFunction(() => Boolean(document.querySelector('.riverfront-highlight[aria-pressed="true"]')));
	await capture(building, "design-selected-building");
	await building.close();

	// 5. The routes drawer and the guide keep their own surfaces.
	const drawer = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await drawer.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
	await drawer.getByRole("button", { name: "Route menu" }).click();
	await drawer.locator(".atlas-route-menu").waitFor();
	assert.equal(await drawer.locator(".atlas-route-option").count(), 9, "the drawer lists the featured ride and eight chapters");
	await capture(drawer, "design-routes-drawer");
	await drawer.keyboard.press("Escape");
	await drawer.waitForTimeout(400);
	await drawer.close();

	// 6. Reduced motion holds the final state with no transitions.
	const reduced = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
	await enterExplore(reduced);
	const reducedStyles = await reduced.evaluate(() => {
		const mark = document.querySelector(".riverfront-highlight");
		const stop = document.querySelector(".trip-stop");
		return {
			mark: mark ? getComputedStyle(mark).transitionDuration : null,
			summary: getComputedStyle(document.querySelector("details.riverfront-disclosure summary")).transitionDuration,
			stop: stop ? getComputedStyle(stop).transitionDuration : null,
		};
	});
	for (const [name, value] of Object.entries(reducedStyles)) {
		if (value) assert.match(value, /^0s/, "reduced motion turns the " + name + " transition off, saw " + value);
	}
	await capture(reduced, "design-reduced-motion");
	await reduced.close();

	// 7. The no-JavaScript view still carries the same records.
	const noJs = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
	await noJs.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
	const staticList = await noJs.locator("#highlight-places-title").count();
	assert.equal(staticList, 1, "the Dispatch place list ships in the static HTML");
	await noJs.close();

	assert.deepEqual(problems, [], "no page errors during the design pass");
	console.log(JSON.stringify({ result: "passed", captures }, null, 2));
} finally {
	await browser.close();
}

