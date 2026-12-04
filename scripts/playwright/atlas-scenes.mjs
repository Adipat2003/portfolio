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
			await scene.getByRole("button", { name: "Citywide map" }).click();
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

async function profileNeighborhoodPan(page, canvas) {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await canvas.focus();
	const intervals = [];
	let gpu;
	for (let pass = 0; pass < 3; pass++) {
		await page.evaluate(() => {
			const gl = document.querySelector(".riverfront-canvas").getContext("webgl");
			const debug = gl.getExtension("WEBGL_debug_renderer_info");
			const gpu = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
			window.neighborhoodTiming = new Promise((resolve) => {
				const elapsed = [];
				let start, previous;
				function sample(now) {
					start ??= now;
					if (previous !== undefined) elapsed.push(now - previous);
					previous = now;
					if (now - start < 4000) requestAnimationFrame(sample);
					else resolve({ gpu, elapsed });
				}
				requestAnimationFrame(sample);
			});
		});
		const until = performance.now() + 4000;
		for (let step = 0; performance.now() < until; step++) {
			await page.keyboard.press(step % 2 ? "ArrowRight" : "ArrowLeft");
			await page.waitForTimeout(45);
		}
		const result = await page.evaluate(() => window.neighborhoodTiming);
		gpu = result.gpu;
		intervals.push(...result.elapsed);
	}
	intervals.sort((a, b) => a - b);
	const percentile = (fraction) => Number(intervals[Math.floor((intervals.length - 1) * fraction)].toFixed(2));
	return {
		gpu, sampleCount: intervals.length,
		mean: Number((intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length).toFixed(2)),
		p50: percentile(.5), p95: percentile(.95),
	};
}

export async function checkAtlasNeighborhoods(browser, baseUrl, capture, mockStreetTiles) {
	const west = { id: "west-loop", key: "ArrowLeft", presses: 33, width: 1440, height: 900 };
	const south = { id: "near-south-side", key: "ArrowDown", presses: 28, width: 1440, height: 900 };
	const downtown = { ...west, id: "downtown", presses: 0 };
	const profile = process.env.ATLAS_NEIGHBORHOODS === "1";
	const cases = profile ? [downtown, west, south, { ...downtown, width: 390, height: 844 }, { ...west, width: 390, height: 844 }] : [west, south];
	const timings = [];
	for (const { id, key, presses, width, height } of cases) {
		const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, reducedMotion: "reduce" });
		try {
			const requests = [];
			let releaseMesh;
			const meshGate = new Promise((resolve) => { releaseMesh = resolve; });
			const delayed = id === "west-loop" && width === 1440;
			if (delayed) await page.route("**/atlas-river/west-loop.bin.gz", async (route) => {
				await meshGate;
				await route.continue();
			});
			page.on("request", (request) => {
				const mesh = new URL(request.url()).pathname.match(/\/atlas-river\/([^/]+)\.bin\.gz$/);
				if (mesh) requests.push(mesh[1]);
			});
			await page.clock.setFixedTime(new Date("2026-07-15T18:00:00Z"));
			await mockStreetTiles(page);
			await page.goto(baseUrl.href, { waitUntil: "networkidle" });
			await page.locator("#view-dispatch").waitFor();
			assert.deepEqual(requests, [], "plain Dispatch requests no Atlas meshes");
			await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
			const scene = page.locator(".willis-riverfront[data-entry=true][data-renderer=ready]");
			const canvas = scene.locator("canvas");
			await canvas.waitFor();
			assert.deepEqual(requests, ["riverfront"], "initial downtown requests only its own mesh");
			if (presses) {
				for (let index = 0; index < presses; index++) await canvas.press(key);
				if (delayed) {
					assert.equal(await canvas.getAttribute("data-neighborhoods"), null, "the downtown camera remains usable while nearby detail loads");
					assert.ok(Number((await canvas.getAttribute("data-pan")).split(",")[0]) < -1100, "the delayed chunk does not block panning across the cutline");
					releaseMesh();
				}
				await scene.locator(`canvas[data-neighborhoods="${id}"]`).waitFor();
				assert.deepEqual(requests, ["riverfront", id], "free Explore fetches only the nearby neighborhood once");
				const [east, south] = (await canvas.getAttribute("data-pan")).split(",").map(Number);
				assert.ok(id === "west-loop" ? east < -1100 : south > 930, "the camera crossed the downtown cutline");
			}
			await scene.getByRole("link", { name: "© OpenStreetMap contributors" }).waitFor();
			if (profile) {
				const settings = scene.locator('summary[aria-label="Conditions"]');
				await settings.click();
				await scene.getByLabel("Time", { exact: true }).selectOption("daylight");
				await scene.getByLabel("Weather", { exact: true }).selectOption("clear");
				await settings.click();
			}
			await capture(page, `atlas-pilot-${id}-${width}`);
			if (profile) timings.push({ id, viewport: [width, height], ...await profileNeighborhoodPan(page, canvas) });
			assert.deepEqual(requests, presses ? ["riverfront", id] : ["riverfront"], "panning inside a scene does not refetch meshes");
		} finally {
			await page.close();
		}
	}
	console.log("Atlas neighborhood browser checks passed");
	if (profile) console.log(JSON.stringify(timings, null, 2));
}

export async function checkAtlasHandoff(browser, baseUrl, capture, mockStreetTiles) {
	for (const scenario of ["wheel", "touch", "delayed"]) {
		const phone = scenario === "touch";
		const reduced = scenario !== "wheel";
		const clockStart = Date.parse("2026-07-15T18:00:00Z");
		const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
		const page = await browser.newPage({ viewport, hasTouch: phone, reducedMotion: reduced ? "reduce" : "no-preference" });
		try {
			let release;
			const styleGate = new Promise((resolve) => { release = resolve; });
			await mockStreetTiles(page);
			await page.route("https://tiles.openfreemap.org/styles/**", async (route) => {
				if (scenario === "delayed") await styleGate;
				await route.fulfill({ json: { version: 8, sources: {}, layers: [
					{ id: "background", type: "background", paint: { "background-color": "#11232d" } },
				] } });
			});
			if (scenario === "delayed") await page.clock.install({ time: clockStart });
			await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
			const city = page.locator(".rail-network");
			const canvas = page.locator(".willis-riverfront[data-renderer=ready] canvas");
			await canvas.waitFor();
			await page.locator('.riverfront-canvas[data-render-zoom="1.0000"]').waitFor();
			await page.evaluate(() => {
				const city = document.querySelector(".rail-network");
				window.atlasHandoffAnimations = [];
				city.addEventListener("animationstart", (event) => window.atlasHandoffAnimations.push(event.animationName));
			});
			if (phone) {
				const touch = await page.context().newCDPSession(page);
				for (let index = 0; index < 14 && (await city.getAttribute("data-entered")) !== "true"; index++) {
					const y = 340;
					await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 35, y }] });
					for (const x of [90, 160, 230, 300, 350]) {
						await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
					}
					await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				}
				await touch.detach();
			} else {
				await canvas.press("Shift+ArrowRight");
				await canvas.press("ArrowLeft");
				if (scenario === "wheel") {
					await page.mouse.move(600, 440);
					await page.mouse.wheel(0, 300);
					await page.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.zoom) < .7);
					await page.mouse.wheel(0, 300);
				} else {
					await page.clock.pauseAt(clockStart + 60_000);
					for (let index = 0; index < 4; index++) await canvas.press("-");
					await page.clock.runFor(50);
				}
			}
			if (scenario === "delayed") {
				await city.locator(".rail-map-pane[data-renderer=local]").waitFor();
				await page.locator('.rail-network[data-handoff="waiting"]').waitFor();
				assert.ok(await canvas.isVisible(), "the downtown canvas remains in view while the city style loads");
				const scroll = await page.evaluate(() => scrollY);
				await canvas.press("Escape");
				await page.locator(".rail-network:not([data-handoff])").waitFor();
				assert.equal(await page.evaluate(() => scrollY), scroll, "Escape cancels the handoff and stays downtown");
				await canvas.press("+");
				await page.clock.runFor(50);
				assert.ok(Number(await canvas.getAttribute("data-render-zoom")) > .55, "zooming back in resets the handoff");
				await canvas.press("-");
				await page.clock.runFor(1250);
				await page.clock.resume();
			}
			await page.locator('.rail-network[data-ready="true"]:not([data-handoff])').waitFor();
			if (scenario === "delayed") {
				assert.equal(await page.evaluate(() => document.activeElement.classList.contains("rail-map-svg")), true, "the SVG fallback opens with keyboard focus");
				release();
			}
			await city.locator('.rail-map-pane[data-renderer=vector]').waitFor();
			const map = city.locator(".geographic-map");
			assert.ok(Number(await map.getAttribute("data-zoom")) > 14, "the map inherits a neighborhood scale");
			const [lon, lat] = (await map.getAttribute("data-center")).split(",").map(Number);
			assert.ok(lat > 41.87 && lat < 41.885, "the same part of the city stays centered");
			assert.ok(phone ? lon > -87.683 && lon < -87.677 : lon > -87.64 && lon < -87.634, "departure position stays in view");
			assert.ok(Math.abs(Number(await map.getAttribute("data-bearing")) - (phone ? 0 : -15)) < 1, "the heading carries through");
			await page.waitForFunction(() => document.activeElement.classList.contains("maplibregl-canvas"));
			const animations = await page.evaluate(() => window.atlasHandoffAnimations);
			assert.equal(animations.includes("rail-handoff"), !reduced, "only the motion-enabled handoff fades");
			await capture(page, `atlas-handoff-${scenario}`);
		} finally {
			await page.close();
		}
	}
	console.log("Atlas handoff browser checks passed");
}
