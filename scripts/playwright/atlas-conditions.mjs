// Exercise the MapLibre Explore conditions drawer: Chicago hour slider, weather
// presets, reset, keyboard focus, contrast, all nine aspect ratios, and no-JS.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) throw new Error("Run with the npm exec command in scripts/playwright/README.md.");
const { chromium } = createRequire(realpathSync(path.join(binDir, "playwright")))("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";
const screenshotDir = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null;
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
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
const chip = (page, value) => page.locator(`.atlas-rail-group[data-group="weather"] .atlas-rail-chip[data-condition="${value}"]`);
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
const errors = [];
try {
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const page = await context.newPage();
	page.on("pageerror", (error) => errors.push(error.message));
	page.setDefaultTimeout(90_000);
	await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.locator('.willis-riverfront[data-mode="explore"][data-renderer="ready"]').waitFor({ timeout: 90_000 });
	await page.locator(".atlas-maplibre-explore .maplibregl-canvas").waitFor();
	const dock = page.getByRole("navigation", { name: "Explore map" });
	await dock.getByRole("button", { name: "Conditions", exact: true }).click();
	const drawer = page.getByLabel("Map conditions", { exact: true });
	await drawer.waitFor();
	const groups = await drawer.locator(".atlas-rail-group").evaluateAll((elements) => elements.map((element) => ({
		group: element.classList.contains("atlas-time-group") ? "time" : element.dataset.group,
		label: element.getAttribute("aria-label"),
		choices: Array.from(element.querySelectorAll(".atlas-rail-chip")).map((choice) => ({
			value: choice.dataset.condition,
			name: choice.getAttribute("aria-label"),
			text: choice.textContent?.trim(),
			pressed: choice.getAttribute("aria-pressed"),
		})),
	})));
	assert.deepEqual(groups.map((group) => group.group), ["time", "weather"], "Explore has time and weather groups");
	assert.equal(groups[0].label, "Time of day");
	assert.equal(groups[1].label, "Weather");
	assert.deepEqual(groups[1].choices.map((choice) => choice.value), ["live", "clear", "partly-cloudy", "overcast", "fog", "rain", "snow", "storm"]);
	assert.equal(groups[1].choices.filter((choice) => choice.pressed === "true").length, 1, "weather keeps one active choice");
	for (const choice of groups[1].choices) {
		assert.ok(choice.name.startsWith("Weather: ") && choice.text, `${choice.value} has a visible descriptive name`);
	}
	assert.equal(await page.locator('.atlas-rail-group[data-group="season"]').count(), 0, "Explore does not expose a duplicate season selector");
	assert.equal(await page.locator('summary[aria-label="Conditions"]').count(), 0, "conditions are in the named drawer");

	const hour = page.getByRole("slider", { name: "Choose hour in Chicago" });
	assert.equal(await hour.getAttribute("min"), "0");
	assert.equal(await hour.getAttribute("max"), "23");
	await hour.focus();
	assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Choose hour in Chicago");
	await page.keyboard.press("End");
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.time === "23");
	assert.equal(await hour.getAttribute("aria-valuetext"), "11:00 PM", "the slider announces the selected Chicago hour");
	assert.equal(await page.getByRole("button", { name: "Time: Live" }).getAttribute("aria-pressed"), "false", "a preview hour is not reported as live");
	await page.keyboard.press("Home");
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.time === "0");
	assert.equal(await hour.getAttribute("aria-valuetext"), "12:00 AM");
	await page.getByRole("button", { name: "Time: Live" }).click();
	assert.equal(await page.getByRole("button", { name: "Time: Live" }).getAttribute("aria-pressed"), "true", "live time can be restored directly");

	for (const weather of ["clear", "partly-cloudy", "overcast", "fog", "rain", "snow", "storm"]) {
		await chip(page, weather).click();
		await page.waitForFunction((value) => document.querySelector(".willis-riverfront")?.dataset.weather === value, weather);
		assert.equal(await chip(page, weather).getAttribute("aria-pressed"), "true", `${weather} reports active`);
		assert.equal(await chip(page, "live").getAttribute("aria-pressed"), "false", "the previous weather choice turns off");
	}
	assert.equal(await page.locator(".atlas-map-weather").getAttribute("data-weather"), "storm", "the weather preset reaches the map overlay");
	await page.getByRole("button", { name: "Back to live conditions" }).click();
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.time === "live" && document.querySelector(".willis-riverfront")?.dataset.weather === "live");
	assert.equal(await chip(page, "live").getAttribute("aria-pressed"), "true", "Now resets weather in one activation");

	const targetSizes = await drawer.locator(".atlas-rail-group[data-group=weather] .atlas-rail-chip").evaluateAll((elements) => elements.map((element) => {
		const rect = element.getBoundingClientRect();
		return { name: element.getAttribute("aria-label"), width: rect.width, height: rect.height };
	}));
	for (const target of targetSizes) assert.ok(target.width >= 44 && target.height >= 44, `${target.name} keeps a 44px touch target: ${JSON.stringify(target)}`);
	await chip(page, "overcast").focus();
	await page.keyboard.press("Tab");
	assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Weather: Fog", "Tab reaches the next weather preset");
	const focus = await chip(page, "fog").evaluate((element) => ({
		visible: element.matches(":focus-visible"),
		outline: getComputedStyle(element).outlineWidth,
	}));
	assert.ok(focus.visible && parseFloat(focus.outline) >= 2, `weather chip has visible keyboard focus: ${JSON.stringify(focus)}`);
	await page.keyboard.press("Enter");
	assert.equal(await chip(page, "fog").getAttribute("aria-pressed"), "true", "Enter activates the focused weather choice");
	await page.keyboard.press("Space");
	assert.equal(await chip(page, "fog").getAttribute("aria-pressed"), "true", "Space keeps the selected weather choice active");

	await chip(page, "clear").click();
	await hour.focus();
	await page.keyboard.press("End");
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.time === "23");
	const contrast = await drawer.locator(".atlas-conditions").evaluate((element) => {
		const luminance = (color) => {
			const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(Number).map((channel) => {
				const value = channel / 255;
				return value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
			});
			return .2126 * r + .7152 * g + .0722 * b;
		};
		const style = getComputedStyle(element);
		const text = Math.min(...Array.from(element.querySelectorAll(".atlas-rail-chip-label")).map((node) => luminance(getComputedStyle(node).color)));
		return { plate: luminance(style.backgroundColor), text, background: style.backgroundColor };
	});
	assert.notEqual(contrast.background, "rgba(0, 0, 0, 0)", "the condition rail has an opaque reading surface");
	assert.ok(Math.abs(contrast.text - contrast.plate) > .3, `weather labels remain readable over the conditions surface: ${JSON.stringify(contrast)}`);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await chip(page, "rain").click();
	assert.equal(await chip(page, "rain").getAttribute("aria-pressed"), "true", "reduced motion keeps weather controls usable");
	assert.equal(await chip(page, "rain").evaluate((element) => getComputedStyle(element).transitionDuration), "0s", "reduced motion removes chip transitions");

	const matrix = [];
	for (const viewport of viewports) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.locator(".ride").evaluate((ride) => {
			const bounds = ride.getBoundingClientRect();
			const stage = ride.querySelector(".ride-stage");
			window.scrollTo({ top: window.scrollY + bounds.top + (bounds.height - stage.clientHeight) / 2, behavior: "instant" });
		});
		await page.waitForTimeout(180);
		const geometry = await page.evaluate(() => {
			const rect = (selector) => {
				const bounds = document.querySelector(selector)?.getBoundingClientRect();
				return bounds ? { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right, height: bounds.height, width: bounds.width } : null;
			};
			return {
				viewport: { width: innerWidth, height: innerHeight },
				stage: rect(".ride-stage"),
				map: rect(".atlas-maplibre-explore"),
				strip: rect(".trip-strip"),
				header: rect(".concept-bar"),
				drawer: rect(".explore-conditions-drawer"),
				dock: rect(".explore-dock"),
				overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
			};
		});
		const label = `${viewport.name} ${viewport.width}x${viewport.height}`;
		assert.ok(geometry.stage && Math.abs(geometry.stage.top) <= 1 && Math.abs(geometry.stage.height - viewport.height) <= 1, `${label}: sticky stage fills the viewport: ${JSON.stringify(geometry.stage)}`);
		assert.ok(geometry.map && geometry.map.top < viewport.height && geometry.map.bottom > 0 && geometry.map.width > 100, `${label}: the city map stays on screen`);
		assert.ok(geometry.drawer && geometry.drawer.top >= geometry.header.bottom && geometry.drawer.bottom <= viewport.height, `${label}: Conditions drawer clears the measured header and fits: ${JSON.stringify(geometry.drawer)}`);
		assert.ok(geometry.dock && geometry.dock.bottom <= geometry.drawer.top, `${label}: dock clears the drawer: ${JSON.stringify(geometry.dock)}`);
		assert.ok(geometry.overflow <= 0, `${label}: no horizontal overflow (${geometry.overflow})`);
		matrix.push({ viewport: `${viewport.width}x${viewport.height}`, stage: geometry.stage, map: geometry.map, drawer: geometry.drawer, dock: geometry.dock, overflow: geometry.overflow });
		if (screenshotDir) {
			const session = await page.context().newCDPSession(page);
			const shot = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
			writeFileSync(path.join(screenshotDir, `conditions-${viewport.width}x${viewport.height}.jpg`), Buffer.from(shot.data, "base64"));
			await session.detach();
		}
	}
	console.log(JSON.stringify(matrix, null, 2));

	const plain = await browser.newContext({ javaScriptEnabled: false });
	const noScript = await plain.newPage();
	await noScript.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
	assert.ok(await noScript.locator("#view-dispatch").count(), "the Dispatch renders without JavaScript");
	assert.ok(await noScript.getByRole("heading", { level: 1 }).isVisible(), "the no-JavaScript page exposes its main heading");
	assert.equal(await noScript.locator(".atlas-chooser").count(), 0, "Atlas requires JavaScript enhancement");
	await plain.close();
	assert.deepEqual(errors, [], "no uncaught browser errors during conditions use");
	console.log("atlas-conditions: the hour slider, weather states, keyboard, nine-view matrix, and static fallback passed");
} finally {
	await browser.close();
}
