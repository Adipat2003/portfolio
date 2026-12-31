import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) throw new Error("Playwright was not found on PATH.");
const cli = realpathSync(path.join(binDir, "playwright"));
const { chromium } = createRequire(cli)("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
const outputDir = process.env.SCREENSHOT_DIR ?? ".preview-release-current/monroe-daylight";
mkdirSync(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
const results = [];

try {
	for (const viewport of [{ name: "desktop", width: 1920, height: 1080 }, { name: "phone", width: 390, height: 844 }]) {
		const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, reducedMotion: "reduce" });
		await page.clock.setFixedTime(new Date("2026-07-15T18:00:00Z"));
		await page.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
		const canvas = page.locator('.willis-riverfront[data-mode="guide"][data-renderer="ready"] .riverfront-canvas');
		await canvas.waitFor({ timeout: 90_000 });
		await page.locator(".guide-conditions > summary").click();
		const hour = page.getByRole("slider", { name: "Choose hour in Chicago" });
		await hour.focus();
		await page.keyboard.press("Home");
		for (let step = 0; step < 13; step++) await page.keyboard.press("ArrowRight");
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.time === "13");
		await page.locator('.atlas-rail-chip[data-condition="clear"]').click();
		await page.locator(".guide-conditions > summary").click();
		assert.equal(await page.locator(".guide-conditions").evaluate((details) => details.open), false, `${viewport.name}: the Conditions rail is closed for the capture`);
		await page.waitForFunction(() => {
			const element = document.querySelector(".riverfront-canvas");
			return Number(element?.dataset.renderZoom) > 0 && Number(element?.dataset.entities) > 0 && Number(element?.dataset.entityDraws) > 0;
		});
		await page.getByRole("button", { name: "Jump to Monroe (Red)", exact: true }).click();
		await page.locator('.willis-riverfront[data-guide-stop="41090"]').waitFor();
		await page.waitForFunction(() => {
			const canvas = document.querySelector(".riverfront-canvas");
			return canvas?.dataset.countyImagery === "ready" && Number(canvas.dataset.countyImageryTiles) === Number(canvas.dataset.countyImageryTarget);
		}, null, { timeout: 90_000 });
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		const geometry = await page.evaluate(() => {
			const canvas = document.querySelector(".riverfront-canvas");
			const stop = document.querySelector('.riverfront-cta-stop[aria-label="Monroe (Red), Red Line"] text');
			const stopGroup = document.querySelector('.riverfront-cta-stop[aria-label="Monroe (Red), Red Line"]');
			const train = document.querySelector(".riverfront-ride-train text");
			const rect = (node) => {
				const { x, y, width, height } = node.getBoundingClientRect();
				return { x, y, width, height, right: x + width, bottom: y + height };
			};
			const stopRect = rect(stop);
			const stopCircle = rect(stopGroup.querySelector(".riverfront-cta-dot"));
			const trainNode = document.querySelector(".riverfront-ride-train");
			const trainRect = train ? rect(train) : null;
			const trainCircle = trainNode ? rect(trainNode.querySelector(".riverfront-ride-position-ring")) : null;
			const labelsOverlap = trainRect && stopRect.x < trainRect.right && stopRect.right > trainRect.x && stopRect.y < trainRect.bottom && stopRect.bottom > trainRect.y;
			const circleOverlap = trainCircle && Math.hypot(
				(stopCircle.x + stopCircle.width / 2) - (trainCircle.x + trainCircle.width / 2),
				(stopCircle.y + stopCircle.height / 2) - (trainCircle.y + trainCircle.height / 2),
			) < (stopCircle.width + trainCircle.width) / 2;
			return { viewport: { width: innerWidth, height: innerHeight }, stopRect, stopCircle, trainRect, trainCircle,
				labelsOverlap, circleOverlap, trainHidden: trainNode?.getAttribute("aria-hidden") === "true",
				stopText: stop.textContent, trainText: train?.textContent, mode: document.querySelector(".willis-riverfront")?.dataset.mode,
				time: document.querySelector(".willis-riverfront")?.dataset.time, weather: document.querySelector(".willis-riverfront")?.dataset.weather,
				ride: canvas.dataset.ride,
				countyImagery: canvas.dataset.countyImagery, countyImageryTiles: canvas.dataset.countyImageryTiles,
				countyImageryTarget: canvas.dataset.countyImageryTarget };
		});
		const session = await page.context().newCDPSession(page);
		const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 90 });
		writeFileSync(path.join(outputDir, `monroe-daylight-${viewport.name}.jpg`), Buffer.from(data, "base64"));
		await session.detach();
		assert.equal(geometry.mode, "guide");
		assert.equal(geometry.stopText, "Monroe (Red)");
		assert.equal(geometry.time, "13", `${viewport.name}: capture uses 1 PM Chicago daylight`);
		assert.equal(geometry.ride, "6.0000", `${viewport.name}: capture is docked at Monroe`);
		assert.equal(geometry.weather, "clear");
		assert.equal(geometry.trainHidden, true, `${viewport.name}: docked train locator is hidden from the station marker`);
		assert.equal(geometry.circleOverlap, false, `${viewport.name}: docked Monroe and train markers do not overlap`);
		assert.equal(geometry.labelsOverlap, false, `${viewport.name}: docked Monroe and train labels do not overlap`);
		results.push({ viewport: `${viewport.width}x${viewport.height}`, ...geometry });
		if (viewport.name === "desktop") {
			const rideBefore = await canvas.getAttribute("data-ride");
			await page.mouse.move(viewport.width / 2, viewport.height / 2);
			await page.mouse.wheel(0, 280);
			await page.waitForFunction((previous) => document.querySelector(".riverfront-canvas")?.dataset.ride !== previous, rideBefore);
			await page.waitForFunction(() => {
				const train = document.querySelector(".riverfront-ride-train");
				return train?.getAttribute("aria-hidden") !== "true" && getComputedStyle(train.querySelector("text")).visibility === "visible";
			});
			const moving = await page.evaluate(() => ({
				ride: document.querySelector(".riverfront-canvas")?.dataset.ride,
				trainText: document.querySelector(".riverfront-ride-train text")?.textContent,
				trainHidden: document.querySelector(".riverfront-ride-train")?.getAttribute("aria-hidden") === "true",
			}));
			assert.equal(moving.trainText, "TRAIN", "the locator and label return while the train moves");
			assert.equal(moving.trainHidden, false);
			results.push({ viewport: "desktop moving train", ...moving });
		}
		await page.close();
	}
	writeFileSync(path.join(outputDir, "measurements.json"), `${JSON.stringify(results, null, 2)}\n`);
	console.log(JSON.stringify({ result: "passed", baseUrl: baseUrl.href, screenshots: outputDir, results }, null, 2));
} finally {
	await browser.close();
}
