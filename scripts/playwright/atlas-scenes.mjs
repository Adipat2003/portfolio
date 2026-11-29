import assert from "node:assert/strict";

const views = [
	{ name: "waterfront", width: 1440, height: 900 },
	{ name: "washington", width: 1440, height: 900, station: true },
	{ name: "phone", width: 390, height: 844, station: true },
	{ name: "short", width: 1280, height: 600, station: true },
];
const conditions = [
	["daylight", "clear"], ["dusk", "clear"], ["night", "clear"],
	["daylight", "partly-cloudy"], ["daylight", "overcast"], ["daylight", "fog"],
	["daylight", "rain"], ["dusk", "rain"], ["night", "rain"], ["daylight", "snow"], ["daylight", "storm"],
];

export async function checkAtlasScenes(browser, baseUrl, capture, mockStreetTiles) {
	const frameTimes = [];
	for (const { name, width, height, station } of views) {
		const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
		const errors = [];
		page.on("pageerror", (error) => errors.push(error.message));
		if (name === "waterfront") {
			await page.addInitScript(() => {
				const draw = WebGLRenderingContext.prototype.drawArrays;
				WebGLRenderingContext.prototype.drawArrays = function (...args) {
					if (this.canvas.matches(".riverfront-canvas")) {
						this.canvas.atlasDraws = (this.canvas.atlasDraws ?? 0) + 1;
					}
					return draw.apply(this, args);
				};
			});
		}
		await page.clock.setFixedTime(new Date("2026-07-15T18:00:00Z"));
		await mockStreetTiles(page);
		await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		const scene = page.locator(".willis-riverfront[data-entry=true][data-renderer=ready]");
		const canvas = scene.locator("canvas");
		await canvas.waitFor();
		if (station) {
			await scene.getByRole("button", { name: "Start ride" }).click();
			await page.getByRole("button", { name: "Jump to Washington", exact: true }).click();
			await scene.locator('a[href="/portfolio/projects/cross-platform-rollout/"]').waitFor();
		}
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		const bounds = await canvas.boundingBox();
		assert.ok(bounds.width > 100 && bounds.height > 100);
		const pose = await canvas.evaluate((element) =>
			[element.dataset.landmarkFrame, element.dataset.pan, element.dataset.ride]);
		const settings = scene.locator('summary[aria-label="Conditions"]');
		for (const [time, weather] of name === "short" ? conditions.slice(0, 3) : conditions) {
			await settings.click();
			await scene.getByLabel("Time", { exact: true }).selectOption(time);
			await scene.getByLabel("Weather", { exact: true }).selectOption(weather);
			await settings.click();
			await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
			assert.deepEqual(await canvas.evaluate((element) =>
				[element.dataset.landmarkFrame, element.dataset.pan, element.dataset.ride]), pose,
			"condition previews preserve the reference camera");
			await capture(page, `${name}-${time}-${weather}`);
			if (name === "washington" && time === "daylight" && weather === "rain") {
				const subway = scene.getByRole("checkbox", { name: "CTA subway" });
				await subway.uncheck();
				await scene.locator(".cta-route-line").first().waitFor({ state: "detached" });
				await capture(page, "washington-rain-streets");
				await subway.check();
			}
		}
		if (name === "waterfront") {
			const draws = await canvas.evaluate((element) => element.atlasDraws);
			assert.ok(draws > 0);
			await page.waitForTimeout(350);
			assert.equal(await canvas.evaluate((element) => element.atlasDraws), draws,
				"reduced motion pauses ambient passes");
			await page.emulateMedia({ reducedMotion: "no-preference" });
			await page.waitForFunction((before) => document.querySelector(".riverfront-canvas").atlasDraws > before, draws);
			await canvas.evaluate((element) => { window.atlasCanvas = element; });
			await scene.getByRole("button", { name: "Skip to the live map" }).click();
			await canvas.waitFor({ state: "detached" });
			const afterScroll = await page.evaluate(() => window.atlasCanvas.atlasDraws);
			await page.waitForTimeout(350);
			assert.equal(await page.evaluate(() => window.atlasCanvas.atlasDraws), afterScroll,
				"the offscreen riverfront stops drawing");
		}

		if (name === "washington") {
			await settings.click();
			await scene.getByRole("button", { name: "Back to now" }).click();
			assert.equal(await scene.getByLabel("Weather", { exact: true }).inputValue(), "live");
			await scene.getByLabel("Time", { exact: true }).selectOption("daylight");
			await settings.click();
			const gpu = await canvas.evaluate((element) => {
				const gl = element.getContext("webgl");
				const debug = gl.getExtension("WEBGL_debug_renderer_info");
				return gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
			});
			await page.emulateMedia({ reducedMotion: "no-preference" });
			for (const weather of ["clear", "rain"]) {
				await settings.click();
				await scene.getByLabel("Weather", { exact: true }).selectOption(weather);
				await settings.click();
				for (let pass = 0; pass < 3; pass++) {
					await page.getByRole("button", { name: "Jump to Washington", exact: true }).click();
					await page.mouse.move(width * .7, height * .45);
					await page.evaluate(() => {
						window.atlasFrameTimes = new Promise((resolve) => {
							const samples = [];
							let start, previous;
							function frame(now) {
								start ??= now;
								if (previous !== undefined) samples.push(now - previous);
								previous = now;
								if (now - start < 1100) requestAnimationFrame(frame);
								else resolve(samples);
							}
							requestAnimationFrame(frame);
						});
					});
					for (const step of [360, -180, 280, -140]) {
						if (browser.browserType().name() === "webkit") {
							await page.evaluate((delta) => window.scrollBy({ top: delta, behavior: "instant" }), step);
						} else await page.mouse.wheel(0, step);
						await page.waitForTimeout(125);
					}
					const samples = await page.evaluate(() => window.atlasFrameTimes);
					samples.sort((a, b) => a - b);
					const percentile = (fraction) => Number(samples[Math.floor((samples.length - 1) * fraction)].toFixed(2));
					frameTimes.push({ gpu, weather, sampleCount: samples.length, p50: percentile(.5), p95: percentile(.95) });
				}
			}
		}
		assert.deepEqual(errors, [], "no uncaught preview errors");
		await page.close();
	}
	console.log(JSON.stringify({ result: "passed", browser: browser.browserType().name(), frameTimes }, null, 2));
}
