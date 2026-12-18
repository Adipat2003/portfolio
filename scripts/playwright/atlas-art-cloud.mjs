import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) throw new Error("Run with the npm exec command in scripts/playwright/README.md.");
const { chromium } = createRequire(realpathSync(path.join(binDir, "playwright")))("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:4173/portfolio/");
if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";
const screenshotDir = process.env.SCREENSHOT_DIR ?? ".preview-atlas-art-cloud";
mkdirSync(screenshotDir, { recursive: true });

async function capture(page, name) {
	const session = await page.context().newCDPSession(page);
	const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
	await session.detach();
	writeFileSync(path.join(screenshotDir, `${name}.jpg`), Buffer.from(data, "base64"));
}

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
	const base = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
	const page = await base.newPage();
	page.setDefaultTimeout(90_000);
	const assetUrl = new URL("art/marina-city-east.svg", baseUrl);
	const assetResponse = await page.request.get(assetUrl.href);
	assert.equal(assetResponse.status(), 200, `${assetUrl.pathname} must be served by the GitHub Pages export`);
	assert.match(assetResponse.headers()["content-type"] ?? "", /image\/svg\+xml/i, "landmark illustration is served as SVG");
	const image = await page.evaluate(async (src) => {
		const node = new Image();
		node.src = src;
		await node.decode();
		return { width: node.naturalWidth, height: node.naturalHeight, src: node.src };
	}, assetUrl.href);
	assert.ok(image.width > 0 && image.height > 0, "Marina City illustration decodes in the browser");
	assert.equal(new URL(image.src).pathname, "/portfolio/art/marina-city-east.svg", "image resolves under the GitHub Pages base path");

	await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.locator(".atlas-chooser").waitFor();
	await page.getByRole("button", { name: /Explore Chicago/ }).click();
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "explore");
	await page.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.entities ?? 0) > 0, null, { polling: 200 });
	await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.cityOverview === "ready", null, { polling: 200 });
	await page.waitForTimeout(900);
	await capture(page, "atlas-cloud-normal-motion");
	const animationState = await page.locator(".riverfront-canvas").evaluate((canvas) => ({
		entities: canvas.dataset.entities,
		visible: canvas.dataset.entityVisible,
		drawCalls: canvas.dataset.entityDraws,
	}));
	assert.ok(Number(animationState.visible) > 0, "Atlas entity cast renders in free roam");

	const reduced = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
	const reducedPage = await reduced.newPage();
	reducedPage.setDefaultTimeout(90_000);
	await reducedPage.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
	await reducedPage.locator(".atlas-chooser").waitFor();
	await reducedPage.getByRole("button", { name: /Explore Chicago/ }).click();
	await reducedPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.mode === "explore");
	await reducedPage.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.entities ?? 0) > 0, null, { polling: 200 });
	await reducedPage.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.cityOverview === "ready", null, { polling: 200 });
	const canvas = reducedPage.locator(".riverfront-canvas");
	const firstFrame = await canvas.screenshot();
	await reducedPage.waitForTimeout(700);
	const secondFrame = await canvas.screenshot();
	assert.deepEqual(secondFrame, firstFrame, "reduced-motion Atlas entities remain visually static");
	await capture(reducedPage, "atlas-cloud-reduced-motion");
	console.log(JSON.stringify({ result: "passed", asset: { url: assetUrl.href, status: assetResponse.status(), ...image }, animationState, reducedMotion: "canvas stable across 700ms" }, null, 2));
	await reduced.close();
	await base.close();
} finally {
	await browser.close();
}
