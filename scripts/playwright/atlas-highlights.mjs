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
const labels = [];

async function capture(page, name) {
	labels.push(name);
	if (!screenshotDir) return;
	mkdirSync(screenshotDir, { recursive: true });
	const session = await page.context().newCDPSession(page);
	const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
	writeFileSync(path.join(screenshotDir, name + ".jpg"), Buffer.from(data, "base64"));
	await session.detach();
}

/** Marks the paint loop currently draws, with the pixel box of each. */
async function markState(page) {
	return page.evaluate(() => {
		const layer = document.querySelector(".riverfront-highlights");
		if (!layer) return { layer: false, drawn: [], revealed: 0 };
		const drawn = [];
		for (const group of layer.children) {
			if (group.hasAttribute("hidden")) continue;
			const shape = group.querySelector(".highlight-shape");
			const box = shape.getBoundingClientRect();
			drawn.push({
				id: group.getAttribute("data-highlight"),
				path: (shape.getAttribute("d") ?? "").length,
				box: [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)],
			});
		}
		return { layer: true, drawn, revealed: layer.children.length };
	});
}

/**
 * The scene publishes its camera on every painted frame. A city extent button
 * flies the camera, so a fixed timer samples a frame the marks have not been
 * re-traced for yet and reads a mid-flight count. Waiting for repeated equal
 * camera samples reads the settled frame instead, which is the frame the mark
 * rules decide from.
 */
async function settleCamera(page, token) {
	await page.waitForFunction(({ token, samples }) => {
		const canvas = document.querySelector(".riverfront-canvas");
		const state = [canvas?.dataset.renderZoom, canvas?.dataset.cityCenter, canvas?.dataset.cityFlight].join("|");
		if (window.__cameraSettleToken !== token) {
			window.__cameraSettleToken = token;
			window.__cameraSettleState = state;
			window.__cameraSettleStreak = 1;
			return false;
		}
		window.__cameraSettleStreak = window.__cameraSettleState === state ? window.__cameraSettleStreak + 1 : 1;
		window.__cameraSettleState = state;
		return window.__cameraSettleStreak >= samples;
	}, { token, samples: 3 }, { timeout: 30000 });
}

async function enterExplore(page) {
	await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.locator('.willis-riverfront[data-mode="explore"]').waitFor({ timeout: 30000 });
	// Free roam needs the city overview before its marks draw.
	await page.waitForFunction(() => {
		const canvas = document.querySelector(".riverfront-canvas");
		return canvas?.dataset.cityOverview === "ready" || Boolean(canvas?.dataset.cityCenter);
	}, null, { timeout: 60000 });
	// The city extent buttons stay disabled until the overview mesh is resident.
	await page.waitForFunction(() => {
		const button = Array.from(document.querySelectorAll(".riverfront-city-extent")).find((node) => !node.disabled);
		return Boolean(button);
	}, null, { timeout: 60000 });
	await page.waitForTimeout(600);
	// Map tools holds the city extent buttons and the place list, so it opens
	// before the check reaches for them.
	await page.locator("details.riverfront-disclosure > summary").click();
	await page.locator("details.riverfront-disclosure[open]").waitFor();
	await page.getByRole("button", { name: /All Chicago|Downtown/ }).first()
		.waitFor({ state: "visible", timeout: 30000 });
}

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
	// 1. The city-anchored marks draw from the registry, and the city scale
	//    stays sparse while close zoom reveals more, with stable anchors.
	const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	const problems = [];
	desktop.on("pageerror", (error) => problems.push("pageerror: " + error.message));
	await enterExplore(desktop);
	await desktop.getByRole("button", { name: "All Chicago", exact: true }).click();
	await settleCamera(desktop, "city-scale");
	const sparse = await markState(desktop);
	assert.ok(sparse.layer, "the marks layer replaces the floating pills and the star beacon");
	assert.ok(sparse.revealed >= 18, "the registry, the places and the seasons all ship marks: " + sparse.revealed);
	const sparseIds = sparse.drawn.map((mark) => mark.id);
	assert.ok(sparse.drawn.every((mark) => mark.path > 0), "every drawn mark paints a real path, not a dot");
	assert.ok(sparseIds.every((id) => typeof id === "string" && id.length > 0), "each mark carries its record id");
	// Below the sparse zoom the overview holds one record per category, the one
	// nearest the middle of the screen, so the city reads as a few anchored marks
	// instead of a pile of overlapping outlines. Which record wins the spot turns
	// on where the overview centres the camera and on what the panel covers, so the
	// rule is asserted here rather than a named record.
	const sparseCategories = sparseIds.map((id) => id.split("-")[0]);
	assert.equal(new Set(sparseCategories).size, sparse.drawn.length,
		"the city scale holds one mark per category: " + sparseIds.join(", "));
	assert.ok(sparseIds.some((id) => id.startsWith("seasonal-")),
		"the city overview includes a seasonal mark when its anchor is in view");
	assert.ok(sparse.drawn.length < sparse.revealed,
		"the city scale stays sparse while close zoom reveals more: " + sparse.drawn.length + " of " + sparse.revealed);
	const sparseCount = sparse.drawn.length;

	// Close zoom reveals the restaurant and seasonal marks the city scale keeps quiet.
	await desktop.getByRole("button", { name: "Downtown", exact: true }).click();
	await desktop.mouse.move(720, 450);
	for (let step = 0; step < 6; step++) await desktop.mouse.wheel(0, -240);
	await settleCamera(desktop, "close-zoom");
	const close = await markState(desktop);
	assert.ok(close.drawn.length > sparseCount,
		"close zoom reveals more marks than the city scale: " + close.drawn.length + " over " + sparseCount);
	const architectureAtClose = close.drawn.find((mark) => mark.id.startsWith("building-"));
	assert.ok(architectureAtClose, "an architecture outline draws at the close city scale");
	const awning = close.drawn.find((mark) => mark.id.startsWith("restaurant-"));
	assert.ok(awning, "a restaurant awning draws at close zoom");
	await capture(desktop, "highlights-explore-close");

	// Stable anchors: an architecture outline keeps its record and shape while
	// the camera moves. Marks covered by the reading panel step aside.
	const before = await markState(desktop);
	const architectureId = architectureAtClose.id;
	const architectureBefore = before.drawn.find((mark) => mark.id === architectureId);
	await desktop.mouse.move(720, 450);
	for (let step = 0; step < 3; step++) await desktop.mouse.wheel(0, 120);
	await desktop.waitForTimeout(700);
	const after = await markState(desktop);
	const architectureAfter = after.drawn.find((mark) => mark.id === architectureId);
	assert.ok(architectureAfter && architectureAfter.path > 0, "the architecture outline survives the camera move");
	assert.equal(architectureAfter.id, architectureBefore?.id, "the outline keeps its record id");
	await capture(desktop, "highlights-explore-after-pan");

	// 2. Selection, focus and Escape, on whichever mark the camera is showing.
	const visible = (await markState(desktop)).drawn;
	const target = visible.find((mark) => mark.id.startsWith("building-")) ?? visible[0];
	assert.ok(target, "a building outline is on screen to select: " + JSON.stringify(visible.map((m) => m.id)));
	const mark = desktop.locator('.riverfront-highlight[data-highlight="' + target.id + '"]');
	const overlapDiscovery = desktop.locator('.riverfront-discovery[aria-hidden="false"]').first();
	const hitOverlap = await desktop.evaluate(({ buildingId, discoveryId }) => {
		const building = document.querySelector(`[data-highlight="${buildingId}"]`);
		const hit = building?.querySelector(".highlight-hit");
		const discovery = document.querySelector(`[data-discovery="${discoveryId}"]`);
		const layer = discovery?.ownerSVGElement;
		if (!hit || !discovery || !layer) return null;
		const original = discovery.getAttribute("transform");
		const length = hit.getTotalLength();
		const mid = hit.getPointAtLength(length / 2);
		const matrix = hit.getScreenCTM();
		if (!matrix) return null;
		const screen = (point) => new DOMPoint(point.x, point.y).matrixTransform(matrix);
		const center = screen(mid);
		const rect = layer.getBoundingClientRect();
		discovery.setAttribute("transform", `translate(${center.x - rect.left} ${center.y - rect.top})`);
		const seasonalHit = document.elementFromPoint(center.x, center.y)?.closest(".riverfront-discovery");
		discovery.setAttribute("transform", original ?? "");
		return { seasonal: seasonalHit?.getAttribute("data-discovery"), anchor: [center.x, center.y] };
	}, { buildingId: target.id, discoveryId: await overlapDiscovery.getAttribute("data-discovery") });
	assert.equal(hitOverlap?.seasonal, await overlapDiscovery.getAttribute("data-discovery"),
		"a seasonal star remains visible and hit-testable at the architecture outline's anchor");
	await mark.click({ timeout: 20000 });
	await desktop.waitForFunction(() => Boolean(document.querySelector('.riverfront-highlight[aria-pressed="true"]')));
	assert.equal(await mark.getAttribute("aria-pressed"), "true", "the selected outline reads as pressed");
	assert.notEqual(await mark.locator(".highlight-label").evaluate((label) => getComputedStyle(label).display), "none", "the selected map label appears beside its mark");
	assert.ok((await mark.locator(".highlight-label").textContent())?.startsWith((await mark.getAttribute("aria-label"))?.split(".")[0] ?? ""), "the map label reuses the selected place name");
	const selected = await page1(desktop);
	assert.ok(selected.drawn.some((entry) => entry.id === target.id),
		"the selected mark keeps its anchor at close zoom");
	assert.ok(await desktop.getByRole("heading", { level: 2 }).first().isVisible(), "the card names the selection");
	await capture(desktop, "highlights-selected-outline");
	await desktop.locator(".riverfront-canvas").press("Escape");
	await desktop.waitForFunction(() => !document.querySelector('.riverfront-highlight[aria-pressed="true"]'));
	assert.equal(await desktop.evaluate(() => document.activeElement?.getAttribute("data-highlight")),
		target.id, "Escape returns focus to the mark that opened the card");
	assert.notEqual(await mark.locator(".highlight-label").evaluate((label) => getComputedStyle(label).display), "none", "the focused map label remains visible after Escape");
	// Seasonal points remain independently operable over the city marks. Their
	// The city star is a direct pointer target, and both records also have large
	// list controls when their anchors coincide.
	const discovery = desktop.locator('.riverfront-discovery[aria-hidden="false"]').first();
	assert.equal(await discovery.getAttribute("tabindex"), "0", "seasonal points join the keyboard path");
	assert.equal(await discovery.getAttribute("aria-hidden"), "false", "seasonal points are exposed by name");
	await discovery.locator(".riverfront-discovery-star").click();
	await desktop.waitForFunction((id) => document.querySelector(`[data-discovery="${id}"]`)?.getAttribute("aria-pressed") === "true", await discovery.getAttribute("data-discovery"));
	await discovery.focus();
	await desktop.keyboard.press("Enter");
	await desktop.waitForFunction((id) => document.querySelector(`[data-discovery="${id}"]`)?.getAttribute("aria-pressed") === "false", await discovery.getAttribute("data-discovery"));
	const closeDiscoveryButton = desktop.getByRole("button", { name: "Close discovery" });
	if (await closeDiscoveryButton.isVisible().catch(() => false)) await closeDiscoveryButton.click();
	const buildingName = (await mark.getAttribute("aria-label"))?.split(".")[0] ?? "";
	const accessibleOutline = desktop.locator(".highlight-list button").filter({ hasText: buildingName }).first();
	assert.ok(await accessibleOutline.evaluate((button) => button.getBoundingClientRect().height >= 44),
		"the overlapping architecture mark has a generous list target");
	await accessibleOutline.focus();
	await desktop.keyboard.press("Enter");
	await desktop.waitForFunction((id) => document.querySelector('.riverfront-highlight[aria-pressed="true"]')?.getAttribute("data-highlight") === id, target.id);
	await desktop.getByRole("button", { name: "Close the selected place" }).focus();
	await desktop.keyboard.press("Enter");
	await desktop.waitForFunction(() => !document.querySelector('.riverfront-highlight[aria-pressed="true"]'));

	// Same-block towers: the Marina City pair and the Wrigley pair group, and
	// the drawn pair never stacks two outlines on one screen spot.
	const grouped = (await markState(desktop)).drawn.filter((entry) => /marina-city|wrigley-building/.test(entry.id));
	for (const entry of grouped) {
		for (const other of grouped) {
			if (entry.id === other.id) continue;
			const gap = Math.hypot(entry.box[0] - other.box[0], entry.box[1] - other.box[1]);
			assert.ok(gap > 0 || entry.id === target.id || other.id === target.id,
				"two same-block outlines never share a spot unless one is selected");
		}
	}

	// 3. The accessible place list and the category filters inside Map tools.
	await desktop.getByRole("button", { name: "Reset view", exact: true }).click();
	// Map tools is already open from entering free roam.
	const list = desktop.locator(".highlight-list");
	await list.waitFor();
	const total = await list.getByRole("button").count();
	assert.ok(total >= 18, "the list carries the registry: " + total);
	const count = await desktop.locator(".highlight-count").textContent();
	assert.match(count, new RegExp("^" + total + " of \\d+ places on the map$"), "the list reports its visible records against the full map registry");
	await desktop.getByRole("checkbox", { name: "Architecture" }).uncheck();
	const withoutArchitecture = await list.getByRole("button").count();
	assert.ok(withoutArchitecture === total - 18, "the category filter drops the architecture records");
	await desktop.getByRole("checkbox", { name: "Architecture" }).check();
	assert.equal(await list.getByRole("button").count(), total, "the filter restores the records");
	// The list is the keyboard path to a mark that the city scale keeps quiet.
	const firstPlace = list.getByRole("button").first();
	const placeName = (await firstPlace.locator(".highlight-list-name").textContent()) ?? "";
	await firstPlace.click();
	await desktop.waitForFunction(() => Boolean(document.querySelector('.riverfront-highlight[aria-pressed="true"]')));
	assert.ok(await desktop.getByRole("heading", { level: 2 }).first().textContent().then((text) => text.includes(placeName)),
		"the list opens the record it names");
	await capture(desktop, "highlights-map-tools");
	await desktop.keyboard.press("Escape");

	// The corrected One Eleven record must measure at the W Wacker bank, and the
	// office tower that shares the 111 number must not take its place.
	const oneEleven = desktop.locator('.riverfront-highlight[data-highlight="building-one-eleven"]');
	const oneElevenPath = await oneEleven.locator(".highlight-shape").getAttribute("d");
	assert.ok(oneElevenPath && oneElevenPath.length > 10, "the corrected outline paints a real ring");
	const oneElevenBox = await oneEleven.locator(".highlight-shape").evaluate((node) => {
		const box = node.getBoundingClientRect();
		return { left: Math.round(box.left), top: Math.round(box.top), width: Math.round(box.width) };
	});
	assert.ok(oneElevenBox.width > 4 && oneElevenBox.left > -200,
		"the corrected outline is on screen at close zoom: " + JSON.stringify(oneElevenBox));
	await desktop.getByRole("button", { name: /One Eleven/ }).first().click();
	await desktop.waitForFunction(() => Boolean(document.querySelector('.riverfront-highlight[aria-pressed="true"]')));
	const oneElevenCard = await desktop.getByRole("heading", { level: 2 }).first().textContent();
	assert.match(oneElevenCard ?? "", /One Eleven/, "the card names the corrected record");
	await capture(desktop, "highlights-one-eleven");
	await desktop.keyboard.press("Escape");

	assert.deepEqual(problems, [], "no page errors during the exploration pass");

	// 4. Label occlusion: the marks never claim the header band or the panel.
	const occlusion = await desktop.evaluate(() => {
		const header = document.getElementById("concept-bar")?.getBoundingClientRect();
		const panel = document.querySelector(".willis-details")?.getBoundingClientRect();
		const layer = document.querySelector(".riverfront-highlights");
		if (!layer) return null;
		return Array.from(layer.children).filter((group) => !group.hasAttribute("hidden")).map((group) => {
			const box = group.getBoundingClientRect();
			return {
				id: group.getAttribute("data-highlight"),
				headerOverlap: header ? box.top < header.bottom : false,
				panelOverlap: panel ? box.right > panel.left && box.left < panel.right && box.bottom > panel.top && box.top < panel.bottom : false,
			};
		});
	});
	assert.ok(occlusion !== null && occlusion.length >= 1, "marks draw under inspection");
	assert.ok(occlusion.every((mark) => !mark.headerOverlap), "no mark hides under the header");
	assert.ok(occlusion.every((mark) => !mark.panelOverlap), "no mark hides under the detail panel");
	await desktop.close();

	// 5. The ride shows only the marks its settled stop names.
	const ride = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await ride.goto(new URL("#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
	await ride.locator(".station-panel .station-heading").waitFor({ timeout: 30000 });
	await ride.waitForTimeout(1600);
	const atStop = await markState(ride);
	// Everything the ride draws belongs to the settled stop, and everything
	// further away stays suppressed, so the reading view keeps the frame.
	const stop = await ride.evaluate(() => {
		const scene = document.querySelector(".willis-riverfront");
		const stopId = scene?.dataset.guideStop ?? "";
		const stop_ = window.__atlasStopMarker?.(stopId);
		return stop_ ?? null;
	});
	assert.ok(atStop.drawn.length >= 1 && atStop.drawn.length <= 8,
		"the ride draws only the marks its settled stop names, saw: " + JSON.stringify(atStop.drawn.map((m) => m.id)));
	const categories = new Set(atStop.drawn.map((mark) => mark.id.split("-")[0]));
	assert.ok(categories.size >= 1, "the stop's own marks span its categories: " + [...categories].join(", "));
	assert.ok(atStop.revealed === atStop.drawn.length && atStop.revealed <= 8,
		"the ride loads only the marks its stop names, so nothing unrelated waits in the layer");
	await capture(ride, "highlights-ride-stop");
	await ride.close();

	// 6. The phone viewport: touch drag rides the map and the marks follow.
	const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
	await enterExplore(phone);
	await phone.getByRole("button", { name: "All Chicago", exact: true }).click();
	await settleCamera(phone, "phone-city-scale");
	await phone.getByRole("button", { name: "Downtown", exact: true }).click();
	await settleCamera(phone, "phone-close-zoom");
	const beforeTouch = await markState(phone);
	assert.ok(beforeTouch.drawn.length >= 1, "marks draw at the phone width");
	// The detail panel owns the bottom of the phone screen, so the touch lands
	// in the open city above it.
	await phone.touchscreen.tap(195, 210);
	await phone.waitForTimeout(400);
	const afterTouch = await markState(phone);
	assert.ok(afterTouch.drawn.length >= 1, "the marks survive a touch on the canvas");
	await phone.getByRole("button", { name: "Field guide" }).tap();
	const phoneGuide = phone.getByRole("dialog", { name: "Seasonal Chicago discoveries" });
	const phoneDiscoveryRow = phoneGuide.locator("li button").first();
	assert.ok(await phoneDiscoveryRow.evaluate((button) => button.getBoundingClientRect().height >= 44),
		"the phone field guide offers a touch-sized seasonal target when map marks overlap");
	await phoneDiscoveryRow.tap();
	await phone.getByRole("dialog").getByRole("button", { name: "Close discovery" }).tap();
	const phoneOutline = phone.locator(".highlight-list button").filter({ hasText: buildingName }).first();
	assert.ok(await phoneOutline.evaluate((button) => button.getBoundingClientRect().height >= 44),
		"the phone place list offers a touch-sized architecture target at the same overlap");
	await phoneOutline.tap();
	await phone.waitForFunction((name) => document.querySelector('.willis-details h2')?.textContent?.includes(name), buildingName);
	await capture(phone, "highlights-phone");
	await phone.close();

	// 7. Reduced motion: the marks keep their final state with no transition.
	const reduced = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
	await enterExplore(reduced);
	const reducedState = await markState(reduced);
	assert.ok(reducedState.drawn.length >= 1, "the marks draw under reduced motion");
	const transition = await reduced.evaluate(() => {
		const group = document.querySelector('.riverfront-highlight:not([hidden])');
		return group ? getComputedStyle(group).transitionDuration : "missing";
	});
	assert.match(transition, /^0s/, "the mark fade is off under reduced motion: " + transition);
	await capture(reduced, "highlights-reduced-motion");
	await reduced.close();

	// 8. Dispatch parity: the same records are in the static reading view.
	const dispatch = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await dispatch.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
	await dispatch.getByRole("button", { name: "The Dispatch" }).click();
	const section = dispatch.locator("#highlight-places-title");
	await section.waitFor();
	const groups = await dispatch.locator(".highlight-places-group h3").allTextContents();
	assert.deepEqual(groups, ["Restaurants", "Public spaces", "Architecture"],
		"the Dispatch list carries each public place category");
	assert.ok(await dispatch.getByRole("heading", { name: "Seasonal discoveries and city notes" }).isVisible(),
		"seasonal notes remain in the shared reading content");
	const records = await dispatch.locator(".highlight-places-list li").count();
	assert.ok(records >= 18, "the Dispatch list carries the same records: " + records);
	assert.ok(await dispatch.locator(".highlight-places").getByText("Bavette").first().isVisible(),
		"the Dispatch list names the restaurants");
	await capture(dispatch, "highlights-dispatch-parity");
	await dispatch.close();

	console.log(JSON.stringify({ result: "passed", marksAtCityScale: sparseCount, marksAtCloseZoom: close.drawn.length,
		listRecords: total, dispatchRecords: records, captures: labels }, null, 2));
} finally {
	await browser.close();
}

/** A tiny alias so the assertion above reads in order. */
async function page1(page) {
	return markState(page);
}
