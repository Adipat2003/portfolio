import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) throw new Error("Run with the npm exec command in scripts/playwright/README.md.");
const { chromium } = createRequire(realpathSync(path.join(binDir, "playwright")))("playwright");
const baseUrl = process.env.BASE_URL ?? "http://localhost:3000/portfolio/";
const browser = await chromium.launch({
	headless: true,
	args: ["--enable-unsafe-swiftshader"],
	...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
});

try {
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
	const page = await context.newPage();
	page.setDefaultTimeout(90000);
	await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
	const canvas = page.locator(".riverfront-canvas");
	await canvas.waitFor();
	await page.waitForFunction(() => {
		const element = document.querySelector(".riverfront-canvas");
		return element?.dataset.landmarkFrame && Number(element.dataset.renderZoom) > 0;
	});
	await page.waitForTimeout(300);

	const before = await canvas.evaluate((element) => JSON.parse(element.dataset.landmarkFrame).base);
	const bounds = await canvas.boundingBox();
	assert.ok(bounds && before && Number.isFinite(before[0]) && Number.isFinite(before[1]));
	const pointer = { x: bounds.x + before[0] * bounds.width, y: bounds.y + before[1] * bounds.height };
	const initialZoom = Number(await canvas.getAttribute("data-render-zoom"));
	await page.evaluate(({ x, y }) => {
		const target = document.querySelector(".riverfront-interaction");
		for (let index = 0; index < 5; index += 1) {
			target.dispatchEvent(new WheelEvent("wheel", {
				deltaY: -15, deltaMode: WheelEvent.DOM_DELTA_PIXEL,
				clientX: x, clientY: y, bubbles: true, cancelable: true,
			}));
		}
	}, pointer);
	await page.waitForFunction((zoom) => Number(document.querySelector(".riverfront-canvas")?.dataset.renderZoom) > zoom * 1.1, initialZoom);
	await page.waitForTimeout(100);
	const after = await canvas.evaluate((element) => JSON.parse(element.dataset.landmarkFrame).base);
	const drift = Math.hypot(bounds.x + after[0] * bounds.width - pointer.x, bounds.y + after[1] * bounds.height - pointer.y);
	assert.ok(drift <= 3, `ground landmark drifted ${drift.toFixed(2)} px from the wheel pointer`);
	await page.evaluate(() => {
		const element = document.querySelector(".riverfront-interaction");
		for (let index = 0; index < 3; index += 1) element.dispatchEvent(new WheelEvent("wheel", {
			deltaY: -15, deltaMode: WheelEvent.DOM_DELTA_PIXEL, clientX: 700, clientY: 500,
			bubbles: true, cancelable: true,
		}));
		document.querySelector('button[aria-label="Reset view"]')?.click();
	});
	await page.waitForFunction(() => Math.abs(Number(document.querySelector(".riverfront-canvas")?.dataset.renderZoom) - 1) < .001);
	const resetZoom = Number(await canvas.getAttribute("data-render-zoom"));
	const resetFrame = await canvas.evaluate((element) => JSON.parse(element.dataset.landmarkFrame).base);
	const resetBounds = await canvas.boundingBox();
	assert.ok(resetBounds);
	const resetPointer = { x: resetBounds.x + resetFrame[0] * resetBounds.width, y: resetBounds.y + resetFrame[1] * resetBounds.height };
	await page.evaluate(({ x, y }) => {
		const target = document.querySelector(".riverfront-interaction");
		for (let index = 0; index < 5; index += 1) target.dispatchEvent(new WheelEvent("wheel", {
			deltaY: -15, deltaMode: WheelEvent.DOM_DELTA_PIXEL, clientX: x, clientY: y,
			bubbles: true, cancelable: true,
		}));
	}, resetPointer);
	await page.waitForFunction((zoom) => Number(document.querySelector(".riverfront-canvas")?.dataset.renderZoom) > zoom * 1.1, resetZoom);
	await page.waitForTimeout(100);
	const resetAfter = await canvas.evaluate((element) => JSON.parse(element.dataset.landmarkFrame).base);
	const resetDrift = Math.hypot(resetBounds.x + resetAfter[0] * resetBounds.width - resetPointer.x,
		resetBounds.y + resetAfter[1] * resetBounds.height - resetPointer.y);
	assert.ok(resetDrift <= 4, `ground landmark drifted ${resetDrift.toFixed(2)} px after reset and wheel burst`);
	console.log(`Wheel bursts held ground anchors within ${drift.toFixed(2)} px and ${resetDrift.toFixed(2)} px, including after reset.`);
	await context.close();
} finally {
	await browser.close();
}
