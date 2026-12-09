import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";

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

export async function checkAtlasScenes(browser, baseUrl, capture) {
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
		await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
		const scene = page.locator(`.willis-riverfront[data-mode='${station ? "guide" : "explore"}'][data-renderer=ready]`);
		const canvas = scene.locator("canvas");
		await canvas.waitFor();
		if (station) {
			await page.getByRole("button", { name: "Jump to Washington", exact: true }).click();
			await page.locator('.station-panel a[href="/portfolio/projects/cross-platform-rollout/"]').waitFor();
		}
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		const bounds = await canvas.boundingBox();
		assert.ok(bounds.width > 100 && bounds.height > 100);
		const pose = await canvas.evaluate((element) =>
			[element.dataset.landmarkFrame, element.dataset.pan, element.dataset.ride]);
		const settings = scene.locator(".riverfront-disclosure summary");
		for (const [time, weather] of name === "short" ? conditions.slice(0, 3) : conditions) {
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await scene.getByLabel("Time", { exact: true }).selectOption(time);
			await scene.getByLabel("Weather", { exact: true }).selectOption(weather);
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
			assert.deepEqual(await canvas.evaluate((element) =>
				[element.dataset.landmarkFrame, element.dataset.pan, element.dataset.ride]), pose,
			"condition previews preserve the reference camera");
			await capture(page, `${name}-${time}-${weather}`);
			if (name === "washington" && time === "daylight" && weather === "rain") {
				const subway = scene.getByRole("checkbox", { name: "CTA network" });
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
			await scene.getByRole("button", { name: "Citywide map" }).click().catch(async () => {
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await scene.getByRole("button", { name: "All Chicago", exact: true }).click();
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			});
			await canvas.waitFor({ state: "detached" });
			const afterScroll = await page.evaluate(() => window.atlasCanvas.atlasDraws);
			await page.waitForTimeout(350);
			assert.equal(await page.evaluate(() => window.atlasCanvas.atlasDraws), afterScroll,
				"the offscreen riverfront stops drawing");
		}

		if (name === "washington") {
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await scene.getByRole("button", { name: "Back to now" }).click();
			assert.equal(await scene.getByLabel("Weather", { exact: true }).inputValue(), "live");
			await scene.getByLabel("Time", { exact: true }).selectOption("daylight");
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			const gpu = await canvas.evaluate((element) => {
				const gl = element.getContext("webgl");
				const debug = gl.getExtension("WEBGL_debug_renderer_info");
				return gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
			});
			await page.emulateMedia({ reducedMotion: "no-preference" });
			for (const weather of ["clear", "rain"]) {
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
				await scene.getByLabel("Weather", { exact: true }).selectOption(weather);
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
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

async function checkPilotEdge(browser, baseUrl, capture) {
	const page = await browser.newPage({ viewport: { width: 960, height: 620 }, reducedMotion: "reduce" });
	try {
		await page.addInitScript(() => {
			const getContext = HTMLCanvasElement.prototype.getContext;
			HTMLCanvasElement.prototype.getContext = function (type, options) {
				return getContext.call(this, type, type === "webgl" ? { ...options, preserveDrawingBuffer: true } : options);
			};
		});
		// A uniform, identifiable base measures actual compositing independently of city asset changes.
		const plane = (west, east, north, south, y, material) => {
			const vertices = [[west, north], [west, south], [east, south], [west, north], [east, south], [east, north]];
			return Buffer.from(Float32Array.from(vertices.flatMap(([x, z]) => [x, y, z, 0, 1, 0, material, 0])).buffer);
		};
		await page.route("**/atlas-river/city-overview.bin.gz", (route) =>
			route.fulfill({ body: gzipSync(plane(-5000, 0, -2000, 2000, -8, 22)) }));
		await page.route("**/atlas-river/west-loop.bin.gz", (route) =>
			route.fulfill({ body: gzipSync(Buffer.concat([
				plane(-3870, -1380, -1470, 1580, -6, 8),
				plane(-3840, -3760, 420, 580, 35, 0),
			])) }));
		await page.route("**/atlas-river/chicago-*.bin.gz", (route) => route.abort());
		await page.clock.setFixedTime(new Date("2026-07-15T18:00:00Z"));
		await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
		const scene = page.locator('.willis-riverfront[data-mode="explore"]');
		const canvas = scene.locator('canvas[data-city-overview="ready"]');
		await canvas.waitFor();
		const settings = scene.locator(".riverfront-disclosure summary");
		await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
		await scene.getByLabel("Time", { exact: true }).selectOption("daylight");
		await scene.getByLabel("Weather", { exact: true }).selectOption("clear");
		await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
		await scene.getByLabel("Go to", { exact: true }).selectOption("West Loop");
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas").dataset.cityCenter === "-1901.00,311.00");
		await canvas.evaluate((element) => {
			const press = (key, shiftKey = false) => element.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));
			for (let index = 0; index < 36; index++) press("ArrowLeft");
			for (let index = 0; index < 5; index++) press("ArrowUp", true);
		});
		await page.waitForFunction(() => {
			const { cityCenter, neighborhoods } = document.querySelector(".riverfront-canvas").dataset;
			return Number(cityCenter.split(",")[0]) < -3650 && neighborhoods?.includes("west-loop");
		});
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		const pixels = await canvas.evaluate((element) => {
			const gl = element.getContext("webgl");
			const program = gl.getParameter(gl.CURRENT_PROGRAM);
			const uniform = (name) => gl.getUniform(program, gl.getUniformLocation(program, name));
			const eye = uniform("uEye"), back = uniform("uBack"), right = uniform("uRight"), up = uniform("uUp");
			const [focalX, focalY] = uniform("uFocal");
			const shift = uniform("uShift");
			function countBase(elevation, south) {
				const local = [-3800 - eye[0], elevation - eye[1], south - eye[2]];
				const dot = (axis) => axis.reduce((sum, coordinate, index) => sum + coordinate * local[index], 0);
				const depth = -dot(back);
				const x = Math.round((1 + dot(right) / (focalX * depth) + shift) * element.width / 2);
				const y = Math.round((1 + dot(up) / (focalY * depth)) * element.height / 2);
				if (x < 8 || x >= element.width - 8 || y < 8 || y >= element.height - 8) return null;
				const sample = new Uint8Array(16 * 16 * 4);
				gl.readPixels(x - 8, y - 8, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, sample);
				let base = 0;
				for (let offset = 0; offset < sample.length; offset += 4) {
					const matchesBase = Math.abs(sample[offset] - 62) <= 1 && Math.abs(sample[offset + 1] - 77) <= 1 &&
						Math.abs(sample[offset + 2] - 87) <= 1;
					if (matchesBase) base++;
				}
				return base;
			}
			return { ground: countBase(-6, 311), roof: countBase(35, 500), scale: uniform("uMapScale") };
		});
		await capture(page, "atlas-west-loop-edge");
		assert.ok(pixels.scale < 1.5 && pixels.ground > 140 && pixels.ground < 250,
			`the close West Loop fade reveals the painted basemap underneath the pilot: ${JSON.stringify(pixels)}`);
		assert.equal(pixels.roof, 0, "the edge fade keeps buildings opaque");
	} finally {
		await page.close();
	}
}

export async function checkAtlasNeighborhoods(browser, baseUrl, capture) {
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
			await page.goto(baseUrl.href, { waitUntil: "networkidle" });
			await page.locator("#view-dispatch").waitFor();
			assert.deepEqual(requests, [], "plain Dispatch requests no Atlas meshes");
			await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
			const scene = page.locator('.willis-riverfront[data-mode="explore"][data-renderer=ready]');
			const canvas = scene.locator("canvas");
			await canvas.waitFor();
			await scene.locator('canvas[data-city-overview="ready"]').waitFor();
			assert.deepEqual(requests.slice(0, 2), ["riverfront", "city-overview"], "downtown loads before the broad city mesh and infill");
			if (presses) {
				for (let index = 0; index < presses; index++) await canvas.press(key);
				if (delayed) {
					assert.ok(!(await canvas.getAttribute("data-neighborhoods") ?? "").split(",").includes(id),
						"the camera stays usable while its nearest detail loads");
					assert.ok(Number((await canvas.getAttribute("data-pan")).split(",")[0]) < -1100, "the delayed chunk does not block panning across the cutline");
					releaseMesh();
				}
				await page.waitForFunction((tile) => document.querySelector(".riverfront-canvas")?.dataset.neighborhoods?.split(",").includes(tile), id);
				assert.equal(requests.filter((mesh) => mesh === id).length, 1, "the nearby pilot loads only once");
				const [east, south] = (await canvas.getAttribute("data-pan")).split(",").map(Number);
				assert.ok(id === "west-loop" ? east < -1100 : south > 930, "the camera crossed the downtown cutline");
			}
			await scene.getByRole("link", { name: "© OpenStreetMap contributors" }).waitFor();
			if (profile) {
				const settings = scene.locator(".riverfront-disclosure summary");
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
				await scene.getByLabel("Time", { exact: true }).selectOption("daylight");
				await scene.getByLabel("Weather", { exact: true }).selectOption("clear");
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			}
			await capture(page, `atlas-pilot-${id}-${width}`);
			if (profile) timings.push({ id, viewport: [width, height], ...await profileNeighborhoodPan(page, canvas) });
			assert.equal(requests.filter((mesh) => mesh === id).length, Number(Boolean(presses)), "panning inside the pilot does not refetch it");
		} finally {
			await page.close();
		}
	}
	for (const [width, height] of [[1440, 900], [390, 844]]) {
		const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, reducedMotion: "reduce" });
		try {
			await page.clock.setFixedTime(new Date("2026-07-15T18:00:00Z"));
			await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
			const scene = page.locator('.willis-riverfront[data-mode="explore"][data-renderer=ready]');
			const canvas = scene.locator('canvas[data-city-overview="ready"]');
			await canvas.waitFor();
			const settings = scene.locator(".riverfront-disclosure summary");
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await scene.getByLabel("Time", { exact: true }).selectOption("daylight");
			await scene.getByLabel("Weather", { exact: true }).selectOption("clear");
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			const downtown = (await canvas.getAttribute("data-city-center")).split(",").map(Number);
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await scene.getByRole("button", { name: "All Chicago", exact: true }).click();
			await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === "0.0120");
			const center = (await canvas.getAttribute("data-city-center")).split(",").map(Number);
			const cityHome = scene.getByRole("button", { name: "Downtown", exact: true });
			const button = await cityHome.boundingBox();
			assert.ok(button && button.x >= 0 && button.x + button.width <= width, "city extent control fits horizontally");
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = false; });
			const pullman = scene.getByRole("button", { name: "Fly to Pullman", exact: true });
			await pullman.waitFor();
			if (width < 500) await pullman.tap();
			else await pullman.press("Enter");
			await page.waitForFunction(() => {
				const canvas = document.querySelector(".riverfront-canvas");
				return canvas.dataset.cityCenter === "1972.00,21154.00" && canvas.dataset.cityFlight === "idle";
			});
			assert.equal(await pullman.isVisible(), false, "reduced-motion descent arrives immediately and removes aerial labels");
			const beacon = scene.locator(".riverfront-city-beacon");
			assert.equal(await beacon.evaluate((node) => getComputedStyle(node).opacity), "0", "reduced motion skips the beacon animation");
			await canvas.press("Equal");
			await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === "0.6000");
			if (width > 500 && browser.browserType().name() === "chromium") {
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
				await scene.getByRole("button", { name: "All Chicago", exact: true }).click();
				await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === "0.0120");
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = false; });
				const vicinity = scene.getByRole("button", { name: "Fly to Hyde Park", exact: true });
				for (const expected of ["0.0234", "0.5000"]) {
					const area = await vicinity.boundingBox();
					assert.ok(area, "Hyde Park remains labelable as the camera aims inland");
					await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
					await page.mouse.wheel(0, -300);
					await page.waitForFunction((zoom) => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === zoom, expected);
				}
				assert.equal(await canvas.getAttribute("data-city-center"), "3474.00,10051.00", "wheel capture descends to the visible destination nearest the cursor");
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
				await scene.getByRole("button", { name: "All Chicago", exact: true }).click();
				await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === "0.0120");
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = false; });
				await page.emulateMedia({ reducedMotion: "no-preference" });
				const hydePark = scene.getByRole("button", { name: "Fly to Hyde Park", exact: true });
				await hydePark.click();
				await page.waitForFunction(() => {
					const beacon = document.querySelector(".riverfront-city-beacon");
					return Number(beacon?.style.opacity) > .3 && parseFloat(beacon.style.getPropertyValue("--beacon-height")) > 10;
				}, undefined, { polling: "raf" });
				await capture(page, "atlas-destination-beacon-1440");
				await page.waitForFunction(() => {
					const canvas = document.querySelector(".riverfront-canvas");
					return canvas.dataset.cityFlight === "idle" && canvas.dataset.cityCenter === "3474.00,10051.00";
				});
				assert.equal(await beacon.evaluate((node) => getComputedStyle(node).opacity), "0", "landing clears the beacon");
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
				await scene.getByRole("button", { name: "All Chicago", exact: true }).click();
				await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === "0.0120");
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = false; });
				await scene.locator('canvas[data-city-flight="idle"]').waitFor();
				await canvas.evaluate((node) => {
					// Cancel on the first rendered flight frame, even when software WebGL is slow.
					const observer = new MutationObserver(() => {
						if (node.dataset.cityFlight !== "descending") return;
						observer.disconnect();
						node.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
						node.dataset.testEscape = "sent";
					});
					observer.observe(node, { attributes: true, attributeFilter: ["data-city-flight"] });
				});
				await pullman.click();
				await scene.locator('canvas[data-city-flight="idle"][data-test-escape="sent"]').waitFor();
				assert.ok(Number(await canvas.getAttribute("data-render-zoom")) < .5, "Escape holds the current descent view");
				assert.ok(await pullman.isVisible(), "cancelling the descent leaves the view at aerial altitude");
				assert.equal(await beacon.evaluate((node) => getComputedStyle(node).opacity), "0", "Escape clears the beacon");
				await page.emulateMedia({ reducedMotion: "reduce" });
				if (await cityHome.isVisible()) await cityHome.click();
			}
			if (await page.evaluate(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom !== "0.0120")) {
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
				await scene.getByRole("button", { name: "All Chicago", exact: true }).click();
			}
			await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === "0.0120");
			await capture(page, `atlas-all-chicago-${width}`);
			const sceneBox = await canvas.boundingBox();
			const dragFromX = width * .22;
			const dragY = sceneBox.y + sceneBox.height * .42;
			// Start the drag on a measured point of the canvas, never on a label.
			const grip = await page.evaluate(() => {
				const canvas = document.querySelector(".riverfront-canvas");
				const rect = canvas.getBoundingClientRect();
				for (const y of [.42, .3, .55]) {
					for (const x of [.22, .14, .3]) {
						const point = { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
						if (document.elementFromPoint(point.x, point.y)?.closest(".riverfront-canvas")) return point;
					}
				}
				throw new Error("No visible canvas point to drag");
			});
			await page.mouse.move(grip.x, grip.y);
			await page.mouse.down();
			await page.mouse.move(grip.x + width * .35, grip.y, { steps: 3 });
			await page.mouse.up();
			await page.waitForFunction(([x, z]) => {
				const [east, south] = document.querySelector(".riverfront-canvas").dataset.cityCenter.split(",").map(Number);
				return Math.hypot(east - x, south - z) > 10_000;
			}, center);

			for (const [name, point, tile] of [
				["O’Hare", [-22776, -9966], "chicago-r10-c01"],
				["Hyde Park", [3474, 10051], "chicago-r04-c08"],
				["Wrigleyville", [-1891, -7064], "chicago-r09-c06"],
				["West Loop", [-1901, 311], "west-loop"],
			]) {
				await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
				await scene.getByLabel("Go to", { exact: true }).selectOption(name);
				await page.waitForFunction(({ point, tile }) => {
					const canvas = document.querySelector(".riverfront-canvas");
					const [x, z] = canvas.dataset.cityCenter.split(",").map(Number);
					const resident = canvas.dataset.neighborhoods?.split(",");
					return Math.hypot(x - point[0], z - point[1]) < 1 && resident?.includes(tile) && resident.length <= 4;
				}, { point, tile });
				await capture(page, `atlas-city-${tile}-${width}`);
			}
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await scene.getByRole("button", { name: "All Chicago", exact: true }).click();
			await scene.locator(".riverfront-disclosure").evaluate((element) => { element.open = true; });
			await cityHome.click();
			await page.waitForFunction(([x,z]) => document.querySelector(".riverfront-canvas")?.dataset.cityCenter === `${x.toFixed(2)},${z.toFixed(2)}`, downtown);
		} finally {
			await page.close();
		}
	}
	await checkPilotEdge(browser, baseUrl, capture);
	console.log("Atlas city overview and neighborhood browser checks passed");
	if (profile) console.log(JSON.stringify(timings, null, 2));
}
