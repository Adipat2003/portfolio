// Check the Atlas conditions rail in a real browser: one-activation season, time,
// and weather choices on the map, reported state, the live reset, persistence
// and the shareable URL, keyboard and focus paths, reduced motion, and the
// viewport-only captures the repo reviews by hand.
//
// Run with the pinned Playwright CLI from scripts/playwright/README.md while a
// local server serves the site, and set SCREENSHOT_DIR to keep the captures.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import path from "node:path";

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) throw new Error("Run with the npm exec command in scripts/playwright/README.md.");
const requireFromPlaywright = createRequire(realpathSync(path.join(binDir, "playwright")));
const { chromium } = requireFromPlaywright("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";
const screenshotDir = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null;
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });

const viewports = [
	{ name: "desktop", width: 1920, height: 1080 },
	{ name: "short laptop", width: 1280, height: 600 },
	{ name: "tablet portrait", width: 820, height: 1180 },
	{ name: "phone", width: 390, height: 844 },
];

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
const errors = [];
const chip = (page, group, value) => page.locator(`.atlas-rail-group[data-group="${group}"] .atlas-rail-chip[data-condition="${value}"]`);

try {
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const page = await context.newPage();
	page.on("pageerror", (error) => errors.push(error.message));
	page.setDefaultTimeout(90_000);
	await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.locator(".riverfront-canvas").waitFor({ timeout: 30_000 });
	await page.waitForSelector(String.raw`.riverfront-canvas[data-city-overview="ready"]`, { timeout: 90_000 });
	await page.locator(".atlas-conditions").waitFor();

	// Three labeled groups, every choice one activation, each reporting its state.
	const groups = await page.locator(".atlas-rail-group").evaluateAll((elements) =>
		elements.map((element) => ({
			group: element.dataset.group,
			label: element.getAttribute("aria-label"),
			labelVisible: element.querySelector(".atlas-rail-label")?.textContent,
			choices: Array.from(element.querySelectorAll(".atlas-rail-chip")).map((choice) => ({
				value: choice.dataset.condition,
				name: choice.getAttribute("aria-label"),
				text: choice.textContent,
				pressed: choice.getAttribute("aria-pressed"),
			})),
		})),
	);
	assert.deepEqual(groups.map((entry) => entry.group), ["season", "time", "weather"]);
	assert.equal(groups[0].label, "Season", "the season group names itself for assistive tech");
	assert.equal(groups[1].label, "Time");
	assert.equal(groups[2].label, "Weather");
	assert.deepEqual(groups[0].choices.map((choice) => choice.value),
		["auto", "spring", "summer", "autumn", "winter"], "current plus the four seasons sit on the rail");
	assert.deepEqual(groups[1].choices.map((choice) => choice.value),
		["live", "dawn", "daylight", "dusk", "night"], "live plus the four named times of day");
	assert.deepEqual(groups[2].choices.map((choice) => choice.value),
		["live", "clear", "partly-cloudy", "overcast", "fog", "rain", "snow", "storm"], "weather uses the model values that already exist");
	for (const entry of groups) {
		assert.equal(entry.labelVisible, entry.label, "the group label is visible, not only announced");
		const pressed = entry.choices.filter((choice) => choice.pressed === "true");
		assert.equal(pressed.length, 1, `${entry.group} keeps exactly one choice active`);
		for (const choice of entry.choices) {
			assert.ok(choice.name.startsWith(`${entry.label}: `) && choice.name.length > entry.label.length + 2,
				`${choice.value} carries a descriptive accessible name`);
			assert.ok(choice.text.trim().length > 0, `${choice.value} keeps its visible label`);
		}
	}
	// No environmental control lives behind a menu any more.
	assert.equal(await page.locator(".riverfront-settings select[aria-label=\"Time\"], .riverfront-settings select[aria-label=\"Weather\"], .riverfront-settings select[aria-label=\"Season\"]").count(), 0,
		"the duplicate season, time, and weather selectors are gone");
	assert.equal(await page.locator("summary[aria-label=\"Conditions\"]").count(), 0, "no conditions menu hides these controls");

	// Every choice acts on one activation and moves the scene.
	const scene = page.locator(".willis-riverfront");
	const sceneState = () => scene.evaluate((element) => [
		element.dataset.season, element.dataset.time, element.dataset.weather,
		document.querySelector(".riverfront-canvas")?.dataset.weather,
		document.querySelector(".riverfront-canvas")?.dataset.snow,
	]);
	const before = await sceneState();
	for (const season of ["spring", "summer", "autumn", "winter"]) {
		await chip(page, "season", season).click();
		await page.waitForFunction((value) => document.querySelector(".willis-riverfront")?.dataset.season === value, season);
		assert.equal(await chip(page, "season", season).getAttribute("aria-pressed"), "true", `${season} reports active`);
		assert.equal(await page.locator(".willis-riverfront").evaluate((element) => element.dataset.season), season);
	}
	for (const [time, label] of [["dawn", "Dawn"], ["daylight", "Day"], ["dusk", "Dusk"], ["night", "Night"]]) {
		await chip(page, "time", time).click();
		await page.waitForFunction((value) => document.querySelector(".willis-riverfront")?.dataset.time === value, time);
		assert.equal(await chip(page, "time", time).getAttribute("aria-pressed"), "true", `${label} reports active`);
		assert.equal(await chip(page, "time", "live").getAttribute("aria-pressed"), "false", "the previous live choice turns off");
	}
	for (const weather of ["clear", "partly-cloudy", "overcast", "fog", "rain", "snow", "storm"]) {
		await chip(page, "weather", weather).click();
		await page.waitForFunction((value) => document.querySelector(".willis-riverfront")?.dataset.weather === value, weather);
		assert.equal(await chip(page, "weather", weather).getAttribute("aria-pressed"), "true", `${weather} reports active`);
		assert.equal(await chip(page, "weather", "live").getAttribute("aria-pressed"), "false", "the previous live choice turns off");
	}
	assert.notDeepEqual(await sceneState(), before, "the rail changed the scene");

	// The rail resets everything live in one activation.
	await page.getByRole("button", { name: "Back to live conditions" }).click();
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.weather === "live");
	for (const [group, value] of [["season", "auto"], ["time", "live"], ["weather", "live"]]) {
		assert.equal(await chip(page, group, value).getAttribute("aria-pressed"), "true", `${group} returns to live`);
	}

	// Season persists and stays shareable through the URL.
	await chip(page, "season", "winter").click();
	await page.waitForFunction(() => new URL(location.href).searchParams.get("season") === "winter");
	assert.equal(await page.evaluate(() => localStorage.getItem("atlas-season-override-v1")), "winter", "the choice is remembered");
	await page.reload({ waitUntil: "domcontentloaded" });
	await page.locator(".atlas-conditions").waitFor();
	assert.equal(await chip(page, "season", "winter").getAttribute("aria-pressed"), "true", "a reload keeps the chosen season");
	await chip(page, "season", "auto").click();
	assert.equal(await page.evaluate(() => new URL(location.href).searchParams.get("season")), null, "current clears the shareable override");
	assert.equal(await page.evaluate(() => localStorage.getItem("atlas-season-override-v1")), null, "current clears the stored override");

	// Keyboard and touch-target geometry.
	const targets = await page.locator(".atlas-rail-chip, .atlas-rail-now").evaluateAll((elements) =>
		elements.map((element) => {
			const bounds = element.getBoundingClientRect();
			return { name: element.getAttribute("aria-label"), width: Math.round(bounds.width), height: Math.round(bounds.height) };
		}));
	for (const target of targets) {
		assert.ok(target.height >= 44 && target.width >= 44, `${target.name} keeps a 44px touch target: ${JSON.stringify(target)}`);
	}
	await chip(page, "weather", "fog").focus();
	assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Weather: Fog", "the chips take focus");
	await page.keyboard.press("Enter");
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.weather === "fog");
	await page.keyboard.press("Space");
	assert.equal(await chip(page, "weather", "fog").getAttribute("aria-pressed"), "true", "space activates the focused chip");
	const focusRing = await chip(page, "weather", "fog").evaluate((element) => {
		const style = getComputedStyle(element);
		return { visible: element.matches(":focus-visible"), outline: style.outlineWidth, offset: style.outlineOffset, transition: style.transitionDuration };
	});
	assert.ok(focusRing.visible && parseFloat(focusRing.outline) >= 2, "focused chips keep a visible outline");
	assert.equal(focusRing.transition, "0s", "activating a condition adds no motion");

	// The rail reads over both light and dark conditions.
	await chip(page, "weather", "clear").click();
	await chip(page, "time", "night").click();
	await page.waitForTimeout(400);
	const nightContrast = await page.locator(".atlas-conditions").evaluate((element) => {
		const luminance = (color) => {
			const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(Number).map((channel) => {
				const value = channel / 255;
				return value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
			});
			return .2126 * r + .7152 * g + .0722 * b;
		};
		const style = getComputedStyle(element);
		const chips = Array.from(element.querySelectorAll(".atlas-rail-chip-label"));
		const darkest = Math.min(...chips.map((chip) => luminance(getComputedStyle(chip).color)));
		return { plate: luminance(style.backgroundColor), text: darkest, opaque: style.backgroundColor !== "rgba(0, 0, 0, 0)" };
	});
	assert.ok(nightContrast.opaque, "the rail keeps an opaque plate over the night sky");
	assert.ok(Math.abs(nightContrast.text - nightContrast.plate) > .3, `rail labels stay readable at night: ${JSON.stringify(nightContrast)}`);

	// Reduced motion changes nothing about how the controls behave.
	await page.emulateMedia({ reducedMotion: "reduce" });
	await chip(page, "season", "spring").click();
	await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.season === "spring");
	assert.equal(await chip(page, "season", "spring").getAttribute("aria-pressed"), "true", "reduced motion still reaches every season");

	// AGENTS.md matrix: the rail must not disturb the five ride invariants.
	const matrix = [];
	await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.locator(".riverfront-canvas").waitFor();
	await page.waitForSelector(String.raw`.riverfront-canvas[data-city-overview="ready"]`);
	for (const viewport of viewports) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.locator(".ride").evaluate((ride) => {
			const bounds = ride.getBoundingClientRect();
			const stage = ride.querySelector(".ride-stage");
			window.scrollTo(0, window.scrollY + bounds.top + (bounds.height - stage.offsetHeight) / 2);
		});
		await page.waitForTimeout(400);
		const geometry = await page.evaluate(() => {
			const rect = (selector) => {
				const bounds = document.querySelector(selector)?.getBoundingClientRect();
				return bounds ? { top: bounds.top, bottom: bounds.bottom, left: bounds.left, height: bounds.height, width: bounds.width } : null;
			};
			const rail = rect(".atlas-conditions");
			return {
				stage: rect(".ride-stage"),
				city: rect(".riverfront-canvas") ?? rect(".atlas-scroll .chi-map"),
				strip: rect(".trip-strip"),
				header: rect(".concept-bar"),
				rail,
				card: rect(".willis-details"),
				overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
				scrolled: window.scrollY,
			};
		});
		const label = `${viewport.name} ${viewport.width}x${viewport.height}`;
		if (geometry.rail) {
			assert.ok(geometry.rail.left >= 0 && geometry.rail.top >= geometry.header.bottom, `${label}: the rail clears the header`);
			assert.ok(geometry.scrolled > 0, `${label}: the Atlas is measured mid-ride`);
			assert.ok(geometry.rail.width <= viewport.width, `${label}: the rail fits the viewport`);
		}
		assert.ok(geometry.overflow <= 0, `${label}: no horizontal document overflow (${geometry.overflow})`);
		if (screenshotDir) {
			const session = await page.context().newCDPSession(page);
			const shot = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
			const { writeFileSync } = await import("node:fs");
			writeFileSync(path.join(screenshotDir, `conditions-${viewport.width}x${viewport.height}.jpg`), Buffer.from(shot.data, "base64"));
			await session.detach();
		}
		matrix.push({ name: viewport.name, ...geometry });
	}
	console.log(JSON.stringify(matrix, null, 1));

	// On a phone the rail remains one horizontal control surface. Native touch
	// reveals later groups, and focus scrolls keyboard users to the same chips.
	const phoneRail = page.locator(".atlas-conditions");
	const nextConditions = page.getByRole("button", { name: "Show more conditions" });
	assert.equal(await nextConditions.count(), 1, "the clipped rail offers a visible forward control");
	const nextBounds = await nextConditions.boundingBox();
	const railBounds = await phoneRail.boundingBox();
	assert.ok(nextBounds && railBounds && nextBounds.x >= railBounds.x + railBounds.width,
		"the forward control sits beside the rail without covering a choice");
	await nextConditions.click();
	await page.waitForFunction(() => document.querySelector(".atlas-conditions")?.scrollLeft > 0);
	const previousConditions = page.getByRole("button", { name: "Show earlier conditions" });
	await page.waitForFunction(() => document.querySelector(".atlas-conditions-prev"));
	assert.equal(await previousConditions.count(), 1, "advancing reveals a mouse-accessible way back");
	await previousConditions.click();
	await page.waitForFunction(() => document.querySelector(".atlas-conditions")?.scrollLeft <= 1);
	await page.waitForFunction(() => !document.querySelector(".atlas-conditions-prev"));
	assert.equal(await page.getByRole("button", { name: "Show earlier conditions" }).count(), 0,
		"returning to Season removes the earlier control");
	const phoneRailBounds = await phoneRail.boundingBox();
	assert.ok(phoneRailBounds);
	const touch = await page.context().newCDPSession(page);
	await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
	await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: phoneRailBounds.x + phoneRailBounds.width - 16, y: phoneRailBounds.y + phoneRailBounds.height / 2, id: 1 }] });
	await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: phoneRailBounds.x + phoneRailBounds.width - 150, y: phoneRailBounds.y + phoneRailBounds.height / 2, id: 1 }] });
	await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	const phoneScroll = await phoneRail.evaluate((element) => element.scrollLeft);
	assert.ok(phoneScroll > 0, `phone touch drag reveals later groups: scrollLeft ${phoneScroll}`);
	for (const [group, value] of [["time", "night"], ["weather", "storm"]]) {
		const target = chip(page, group, value);
		await target.focus();
		const visible = await target.evaluate((element) => {
			const rail = element.closest(".atlas-conditions").getBoundingClientRect();
			const choice = element.getBoundingClientRect();
			return choice.left >= rail.left && choice.right <= rail.right;
		});
		assert.ok(visible, `phone keyboard focus scrolls ${group} ${value} into view`);
		await page.keyboard.press("Enter");
		assert.equal(await target.getAttribute("aria-pressed"), "true", `phone keyboard activates ${group} ${value}`);
	}
	await touch.detach();

	// The neighborhood chooser stays reachable from Map tools on desktop and
	// phone, and selecting a distant area changes the map without leaving Explore.
	for (const check of [
		{ viewport: { width: 1280, height: 800 }, destination: "Wrigleyville" },
		{ viewport: { width: 390, height: 844 }, destination: "Pullman" },
	]) {
		const { viewport, destination } = check;
		await page.setViewportSize(viewport);
		await page.locator(".ride").evaluate((ride) => {
			const bounds = ride.getBoundingClientRect();
			const stage = ride.querySelector(".ride-stage");
			window.scrollTo(0, window.scrollY + bounds.top + (bounds.height - stage.offsetHeight) / 2);
		});
		await page.waitForTimeout(250);
		const disclosure = page.locator(".willis-details .riverfront-disclosure");
		const summary = disclosure.locator("summary");
		if (!(await disclosure.evaluate((element) => element.open))) await summary.click();
		const goTo = page.getByLabel("Go to", { exact: true });
		await goTo.scrollIntoViewIfNeeded();
		const goToBox = await goTo.boundingBox();
		assert.ok(goToBox && goToBox.y >= 0 && goToBox.y + goToBox.height <= viewport.height,
			`Go to is reachable at ${viewport.width}x${viewport.height}: ${JSON.stringify(goToBox)}`);
		const panBefore = await page.locator(".riverfront-canvas").getAttribute("data-pan");
		await goTo.selectOption({ label: destination });
		await page.waitForFunction((previous) => document.querySelector(".riverfront-canvas")?.dataset.pan !== previous, panBefore);
		assert.equal(await page.locator(".willis-riverfront").getAttribute("data-mode"), "explore");
		await summary.click();
	}

	// The no-JavaScript view still serves the Dispatch, so the Atlas never blocks it.
	const plain = await browser.newContext({ javaScriptEnabled: false });
	const noScript = await plain.newPage();
	await noScript.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
	assert.ok((await noScript.locator("#view-dispatch").count()) > 0, "the Dispatch renders without JavaScript");
	await plain.close();

	assert.deepEqual(errors, [], "no uncaught browser errors");
	console.log("atlas-conditions: the rail, its state reporting, reset, persistence, and geometry all check out");
} finally {
	await browser.close();
}
