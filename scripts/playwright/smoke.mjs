import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkAtlasHandoff, checkAtlasNeighborhoods, checkAtlasScenes } from "./atlas-scenes.mjs";

const playwrightBinDir = process.env.PATH
	?.split(path.delimiter)
	.find((directory) => existsSync(path.join(directory, "playwright")));

if (!playwrightBinDir) {
	throw new Error(
		"Playwright was not found. Run this script with the npm exec command in scripts/playwright/README.md.",
	);
}

const playwrightCli = realpathSync(path.join(playwrightBinDir, "playwright"));
const requireFromPlaywright = createRequire(playwrightCli);
const { chromium, webkit } = requireFromPlaywright("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://localhost:3000/portfolio/");
const errors = [];
// Exercise the local SVG fallback without contacting public map providers.
async function mockStreetTiles(page) {
	await page.route("https://tiles.openfreemap.org/**", (route) => route.abort());
	await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
}
const screenshotDir = process.env.SCREENSHOT_DIR;
async function capture(page, name) {
	if (!screenshotDir) return;
	await page.waitForFunction(() => document.querySelector(".rail-network")?.getAttribute("data-camera") !== "moving");
	await page.evaluate(() => Promise.allSettled(Array.from(document.querySelectorAll(".rail-sheet,.rail-paths path,.rail-route-reveal")).flatMap((element) => element.getAnimations().map((animation) => animation.finished))));
	mkdirSync(screenshotDir, { recursive: true });
	if (page.context().browser().browserType().name() === "webkit") {
		await page.screenshot({ path: path.join(screenshotDir, `${name}.jpg`), type: "jpeg", quality: 88 });
		return;
	}
	const session = await page.context().newCDPSession(page);
	const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
	writeFileSync(path.join(screenshotDir, `${name}.jpg`), Buffer.from(data, "base64"));
	await session.detach();
}
async function towerGrip(model, surface = ".tower-orbit-drag") {
	return model.evaluate((element, surface) => {
		const rect = element.getBoundingClientRect();
		for (const y of [.58, .70, .43]) {
			for (const x of [.5, .47, .53, .43, .57]) {
				const point = { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
				if (document.elementFromPoint(point.x, point.y)?.closest(surface)) return point;
			}
		}
		throw new Error("No visible tower surface to drag");
	}, surface);
}

async function dragRiverfront(page, opening) {
	const grip = await towerGrip(opening.locator(".riverfront-canvas"), ".riverfront-canvas");
	await page.mouse.move(grip.x, grip.y);
	await page.mouse.down();
	await page.mouse.move(grip.x + 72, grip.y + 35, { steps: 6 });
	await page.mouse.up();
	await opening.getByRole("button", { name: /^(Start|Resume) ride$/ }).waitFor();
}

async function openConditions(opening) {
	const summary = opening.locator('summary[aria-label="Conditions"]');
	if (!await summary.evaluate((element) => element.parentElement.open)) await summary.click();
}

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

if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";

function assertGeometry(geometry, label) {
	assert.ok(geometry.stage, `${label}: Atlas ride stage exists`);
	assert.ok(Math.abs(geometry.stage.top) <= 1, `${label}: stage is pinned to the viewport top`);
	assert.ok(
		Math.abs(geometry.stage.height - geometry.viewport.height) <= 1,
		`${label}: stage fills the viewport height`,
	);
	assert.ok(geometry.city, `${label}: city map exists`);
	assert.ok(
		geometry.city.top < geometry.viewport.height && geometry.city.bottom > 0 && geometry.city.width > 100,
		`${label}: city map is visible`,
	);
	assert.ok(geometry.strip, `${label}: trip strip exists`);
	assert.ok(
		geometry.strip.top >= geometry.header.bottom,
		`${label}: trip strip clears the measured header`,
	);
	assert.ok(geometry.card?.visible, `${label}: ride card is visible`);
	assert.ok(geometry.overflow <= 0, `${label}: no horizontal page overflow`);
}

async function readGeometry(page, guided) {
	return page.evaluate((guided) => {
		const bounds = (selector) => {
			const element = document.querySelector(selector);
			if (!element) return null;
			const { top, bottom, height, width } = element.getBoundingClientRect();
			return { top, bottom, height, width };
		};
		const card = document.querySelector(".ride-overlay .chi-card");
		const cardBounds = card?.getBoundingClientRect();
		return {
			viewport: { width: innerWidth, height: innerHeight },
			stage: bounds(".ride-stage"),
			city: bounds(guided ? ".riverfront-canvas" : ".atlas-scroll .chi-map"),
			strip: bounds(".trip-strip"),
			header: bounds(".concept-bar"),
			card: cardBounds
				? { top: cardBounds.top, bottom: cardBounds.bottom, visible: cardBounds.top < innerHeight && cardBounds.bottom > 0 }
				: null,
			overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
		};
	}, guided);
}

async function readWaterfrontGeometry(page) {
	return page.locator(".willis-riverfront").evaluate((scene) => {
		const art = scene.querySelector(".willis-vista").getBoundingClientRect();
		const controls = scene.querySelector(".willis-details").getBoundingClientRect();
		const strip = document.querySelector(".trip-strip").getBoundingClientRect();
		const canvas = scene.querySelector(".riverfront-canvas");
		const { tip, base } = JSON.parse(canvas.dataset.landmarkFrame);
		const towerTop = art.top + tip[1] * art.height;
		const towerBottom = art.top + base[1] * art.height;
		return {
			towerTop: Math.round(towerTop), towerHeight: Math.round(towerBottom - towerTop),
			waterTop: Math.round(towerBottom), controlsBottom: Math.round(controls.bottom),
			fits: towerTop >= strip.bottom - 2 && tip[0] >= 0 && tip[0] <= 1 &&
				controls.bottom <= innerHeight + 1 && (controls.top >= art.bottom - 1 || art.left + tip[0] * art.width < controls.left),
			anchored: base[1] > tip[1] && base[1] <= 1,
			prominent: towerBottom - towerTop >= art.height * .43,
		};
	});
}

async function checkMatrix(page, viewports, guided = false) {
	const matrix = [];
	for (const viewport of viewports) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.locator(".ride").evaluate((ride) => {
			const bounds = ride.getBoundingClientRect();
			const stage = ride.querySelector(".ride-stage");
			window.scrollTo(0, window.scrollY + bounds.top + (bounds.height - stage.offsetHeight) / 2);
		});
		await page.waitForTimeout(250);
		if (guided) {
			await page.locator(".willis-riverfront[data-guided=true][data-renderer=ready] .riverfront-project-card .station-card").waitFor();
		}
		const geometry = await readGeometry(page, guided);
		assertGeometry(geometry, `${viewport.name} ${viewport.width}x${viewport.height}`);
		if (viewport.width <= 860) {
			assert.ok(await page.locator(".trip-strip").evaluate((strip) => {
				const lane = strip.querySelector(".trip-dots").getBoundingClientRect();
				const counter = strip.querySelector(".strip-counter");
				const bounds = counter.getBoundingClientRect();
				return lane.right <= bounds.left && bounds.right <= strip.getBoundingClientRect().right &&
					counter.scrollWidth <= counter.clientWidth;
			}), `${viewport.name}: the counter fits alongside the independently scrolling stops`);
		}
		if (guided) {
			const controls = await page.locator(".riverfront-dock").evaluate((dock) => {
				const { top, right, bottom, left } = dock.getBoundingClientRect();
				const panel = dock.parentElement.querySelector(".willis-details").getBoundingClientRect();
				const targets = Array.from(dock.querySelectorAll("summary, .riverfront-rail-toggle"));
				return {
					fits: top >= document.querySelector(".concept-bar").getBoundingClientRect().bottom &&
						left >= 0 && right <= innerWidth && bottom <= innerHeight,
					separate: left >= panel.right || right <= panel.left || top >= panel.bottom || bottom <= panel.top,
					touchTargets: targets.every((target) => target.getBoundingClientRect().height >= 44),
				};
			});
			assert.ok(controls.fits && controls.separate && controls.touchTargets,
				`${viewport.name}: map controls fit, clear the details panel, and supply 44px targets: ${JSON.stringify(controls)}`);
			await capture(page, `guided-${viewport.width}x${viewport.height}`);
			matrix.push({ name: viewport.name, ...geometry });
			continue;
		}
		if (viewport.width <= 860) {
			if (viewport.width <= 390) {
				assert.ok(geometry.header.height <= 64, "phone facade header fits in one compact row");
			}
			assert.equal(
				await page.locator(".chi-map .station text").first().evaluate((element) => getComputedStyle(element).display),
				"none",
				`${viewport.name}: full station names stay in the trip strip and project card`,
			);
			assert.equal(
				await page.locator(".trip-stop.hit em").evaluate((element) => getComputedStyle(element).display),
				"none",
				`${viewport.name}: active stop label does not clip in the narrow trip strip`,
			);
		}
		await capture(page, `atlas-${viewport.width}x${viewport.height}`);
		const landmark = page.getByRole("button", { name: /Willis Tower:/ });
		await landmark.evaluate((element) => element.focus({ preventScroll: true }));
		await page.keyboard.press("Enter");
		const model = page.locator(".willis-riverfront[data-renderer=ready] .riverfront-canvas");
		await model.waitFor();
		await page.getByLabel("Time").selectOption("daylight");
		await page.locator(".willis-riverfront[data-time=daylight]").waitFor();
		const waterfront = await readWaterfrontGeometry(page);
		assert.ok(waterfront.fits && waterfront.anchored && waterfront.prominent,
			`${viewport.name}: the tower stays above the river, fills the scene and clears its controls: ${JSON.stringify(waterfront)}`);
		if (screenshotDir) {
			await page.locator(".willis-riverfront").evaluate((scene) =>
				Promise.allSettled(scene.getAnimations().map((animation) => animation.finished)));
			await capture(page, `willis-${viewport.width}x${viewport.height}`);
		}
		await model.press("Escape");
		await model.waitFor({ state: "detached" });
		matrix.push({ name: viewport.name, ...geometry, waterfront });
	}

	return matrix;
}

async function checkNetwork(page) {
	const map = page.locator(".rail-network");
	assert.equal(await map.count(), 1);
	assert.ok(await page.evaluate(() => document.querySelector(".ride").compareDocumentPosition(document.querySelector(".rail-network")) & Node.DOCUMENT_POSITION_FOLLOWING), "scenic route comes first");
	await map.evaluate((element) => element.scrollIntoView({ block: "start" }));
	assert.equal(await map.locator(".rail-paths path").count(), 8);
	assert.equal(await map.locator(".rail-station").count(), 143);
	assert.equal(await map.locator(".rail-sheet").count(), 0, "map opens without a word-heavy panel");
	assert.equal(await map.locator(".rail-station text").count(), 0, "station words appear only after selection");
	await page.waitForFunction(() => document.querySelector(".rail-feed-status")?.getAttribute("data-state") !== "loading", null, {timeout:25000});
	await page.waitForTimeout(1100);
	assert.ok(await map.locator(".rail-water path").count() > 100, "real water geometry replaces the illustrative shoreline");
	assert.ok(await map.locator(".rail-parks path").count() > 100, "local park geometry is available without tile requests");
	assert.equal(await map.locator(".rail-streets path").count(),3);
	await map.getByText("Vector map unavailable. Local flat reference map shown.", { exact: true }).waitFor();
	assert.equal(await map.locator(".rail-map-pane").getAttribute("data-renderer"), "local", "failed vector style selects the local SVG renderer");
	assert.ok(await map.locator(".rail-map-svg").isVisible(), "the local map remains visible without public tiles");
	assert.ok(await map.getByRole("button", { name: "3D tilted map", exact: true }).isDisabled(), "3D is unavailable in the flat SVG fallback");
	assert.ok(await map.getByRole("link",{name:"© OpenStreetMap contributors",exact:true}).isVisible());
	assert.equal(await map.locator(".rail-food-places [role=button]").evaluateAll((elements)=>elements.reduce((sum,e)=>sum+Number(e.dataset.placeCount),0)),10,"both public lists appear directly on the map");
	await map.getByRole("button",{name:"Food places and layers"}).click();
	assert.ok(await map.getByRole("button",{name:/Beli × Resy top-rated/}).count());
	assert.ok(await map.getByRole("button",{name:/OpenTable weekly most-booked/}).count());
	await map.getByRole("button",{name:/OpenTable weekly most-booked/}).click();
	assert.equal(await map.locator(".rail-food-places [role=button]").evaluateAll((elements)=>elements.reduce((sum,e)=>sum+Number(e.dataset.placeCount),0)),5,"food sources toggle independently");
	await map.getByRole("button",{name:/OpenTable weekly most-booked/}).click();
	await capture(page,"food-lists-desktop");
	await map.getByRole("button",{name:/Bavette/}).click();
	assert.match(await map.locator(".rail-sheet").innerText(),/temporary closure/);
	await map.getByRole("button",{name:"Close map details"}).click();
	await map.getByRole("button",{name:"Chicago",exact:true}).click();
	await capture(page, "network-desktop");
	await map.getByRole("combobox", { name: "Choose a CTA line" }).selectOption("brn");
	assert.ok(await map.locator(".rail-station").count() < 143);
	await map.getByRole("searchbox").fill("Kimball");
	await map.getByRole("group", { name: "Matching stations" }).getByRole("button", { name: "Kimball" }).click();
	assert.match(await map.locator(".rail-sheet-heading h3").innerText(), /Kimball/);
	if (await map.locator(".transit-board").count()) await page.waitForFunction(() => document.querySelector(".rail-network .transit-board")?.getAttribute("data-state") !== "loading", null, { timeout:25_000 });
	const stationFocus = await map.locator('.rail-station[aria-pressed="true"]').evaluate((element) => ({ outline:getComputedStyle(element).outlineStyle, width:element.querySelector(".rail-stop-dot").getBoundingClientRect().width }));
	assert.equal(stationFocus.outline, "none", "SVG stations have no scaled native focus ring");
	assert.ok(stationFocus.width <= 12, "selected station marker stays screen-sized");
	await map.getByRole("button", { name: "Close map details" }).click();
	await map.getByRole("combobox", { name: "Choose a CTA line" }).selectOption("all");
	await map.getByRole("searchbox").fill("ohare");
	assert.ok(await map.getByRole("group", { name: "Matching stations" }).getByRole("button", { name: "O'Hare" }).count(),"station search tolerates omitted punctuation");
	await map.getByRole("searchbox").fill("Clark");
	await map.getByRole("group", { name: "Matching stations" }).getByRole("button").first().press("Escape");
	assert.equal(await map.getByRole("group", { name: "Matching stations" }).count(), 0);
	await map.getByRole("searchbox").fill("Clark/Lake");
	await map.getByRole("group", { name: "Matching stations" }).getByRole("button", { name: "Clark/Lake" }).click();
	assert.ok(await map.locator('.rail-projects a[href$="offline-sync-engine/"]').count());
	await capture(page, "network-station");
	await map.getByRole("button", { name: "Close map details" }).click();
	await map.getByRole("button", { name: "Loop", exact:true }).click();
	await page.waitForFunction(() => document.querySelector(".rail-network")?.getAttribute("data-camera") === "idle");
	assert.equal(await map.getByRole("button", { name: "Loop", exact:true }).getAttribute("aria-pressed"), "true");
	assert.ok(await map.locator(".rail-station text").count() <= 1, "zoom does not bring back label clutter");
	await capture(page, "network-loop");
	await map.getByRole("button", { name: "Chicago", exact:true }).click();
	for (const size of [{ width:1920,height:1080 }, { width:1280,height:600 }, { width:820,height:1180 }, { width:390,height:844 }, { width:320,height:740 }]) {
		await page.setViewportSize(size);
		await map.evaluate((element) => element.scrollIntoView({ block:"start" }));
		await page.waitForTimeout(500);
		const geometry = await map.evaluate((element) => {
			const r=element.getBoundingClientRect(), toolbar=element.querySelector(".rail-topbar").getBoundingClientRect(), header=document.querySelector(".concept-bar").getBoundingClientRect();
			return { height:r.height, top:r.top, toolbar:toolbar.top, header:header.bottom, overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth };
		});
		assert.equal(geometry.height,size.height,"network fills the screen");
		assert.ok(Math.abs(geometry.top)<=1 && geometry.toolbar>=geometry.header && geometry.overflow<=0,"full-screen controls clear the real header without overflow");
		assert.ok(await map.evaluate((element) => {
			const svg=element.querySelector(".rail-map-svg").getBoundingClientRect(),label=element.querySelector(".rail-lake-name")?.getBoundingClientRect();
			return !label || (label.left>=svg.left && label.right<=svg.right && label.top>=svg.top && label.bottom<=svg.bottom);
		}),"water label is hidden when it cannot fit on screen");
		const controls = await map.locator("button,select,input").evaluateAll((elements) => elements.filter((e) => e.getBoundingClientRect().height>0).map((e) => e.getBoundingClientRect().height));
		assert.ok(controls.every((height)=>height>=44));
		assert.ok(await map.evaluate((element) => {
			const notice=element.querySelector("p.rail-map-alert")?.getBoundingClientRect(), tools=element.querySelector(".rail-dimension-tools").getBoundingClientRect();
			return !notice || notice.right <= tools.left || notice.left >= tools.right || notice.bottom <= tools.top || notice.top >= tools.bottom;
		}), `fallback notice clears the dimension dock at ${size.width}`);
		const clearance = await map.evaluate((element) => ({tools:element.querySelector(".rail-map-tools").getBoundingClientRect().right,credit:element.querySelector(".rail-map-credit").getBoundingClientRect().left}));
		assert.ok(clearance.tools <= clearance.credit,`map controls and attribution never overlap at ${size.width}: ${JSON.stringify(clearance)}`);
		const clutter = await map.locator(".rail-live-train").evaluateAll((elements)=>elements.map((e)=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}));
		for(let i=0;i<clutter.length;i++)for(let k=i+1;k<clutter.length;k++)assert.ok(Math.hypot(clutter[i].x-clutter[k].x,clutter[i].y-clutter[k].y)>=35);
		await capture(page, `network-${size.width}x${size.height}`);
	}
	await page.route("**/disruptions",(route)=>route.fulfill({ headers:{"access-control-allow-origin":baseUrl.origin},contentType:"application/json",body:JSON.stringify({available:true,as_of:new Date().toISOString(),alerts:[{id:"1",headline:"Fixture station closure",description:"Use the adjacent station.",url:"https://www.transitchicago.com/alerts/"}]}) }));
	await map.getByRole("button",{name:"Alerts",exact:true}).click();
	await map.getByText("Fixture station closure",{exact:true}).waitFor();
	await map.getByText("Fixture station closure",{exact:true}).click();
	assert.ok(await map.getByText("Use the adjacent station.").isVisible());
	await map.getByRole("button",{name:"Close map details"}).press("Escape");
	await page.route("**/ask-transit",(route)=>route.fulfill({headers:{"access-control-allow-origin":baseUrl.origin},contentType:"application/json",body:JSON.stringify({answer:"Blue Line: 12 trains reporting positions.\n\n" + Array(6).fill("Fixture service context for a long sourced answer. Conditions can change; use the linked official notice for the full details.").join("\n\n"),evidence:[{id:"r1",source:"https://www.transitchicago.com/traintracker/",as_of:new Date().toISOString()}]})}));
	await map.getByRole("button",{name:"Ask CTA",exact:true}).click();
	await map.getByRole("textbox",{name:"Your question"}).fill("Where are Blue Line trains?");
	await map.locator(".transit-guide form").getByRole("button",{name:"Ask CTA",exact:true}).click();
	await map.locator(".transit-guide-answer p").waitFor();
	assert.match(await map.locator(".transit-guide-answer p").innerText(), /^Blue Line: 12/);
	assert.ok(await map.getByRole("link",{name:"CTA source ↗"}).isVisible());
	await map.locator(".rail-sheet").evaluate((element)=>{element.scrollTop=element.scrollHeight;});
	const dismiss = await map.getByRole("button",{name:"Close map details"}).evaluate((button)=>{
		const r=button.getBoundingClientRect(),panel=button.closest(".rail-sheet").getBoundingClientRect();return r.top>=panel.top && r.bottom<=panel.bottom;
	});
	assert.ok(dismiss,"long answers keep the close control on screen");
	await capture(page,"network-guide-phone");
	await map.getByRole("button",{name:"Close map details"}).click();
	await map.getByRole("button",{name:"Food places and layers"}).click();
	await capture(page,"food-lists-phone");
	await map.getByRole("button",{name:"Close map details"}).click();
	await page.setViewportSize({width:1440,height:900});
	for(let step=0;step<3;step++){await map.getByRole("button",{name:"Zoom out",exact:true}).click();await page.waitForTimeout(320);}
	assert.equal(await map.locator(".rail-map-pane").getAttribute("data-renderer"), "local", "zooming preserves the local SVG fallback");
	assert.equal(await map.locator(".rail-geography").evaluate((element)=>getComputedStyle(element).visibility),"visible","vector style failure retains the local geography");
	assert.ok(await map.getByText("Vector map unavailable. Local flat reference map shown.", { exact: true }).isVisible());
	assert.ok(await map.getByRole("button", { name: "3D tilted map", exact: true }).isDisabled());
	assert.equal(await map.locator(".rail-paths path").count(),8);
	const atlasEnd = page.locator(".atlas-end");
	await atlasEnd.scrollIntoViewIfNeeded();
	assert.ok(await atlasEnd.isVisible(), "the map ends with a visible portfolio closing section");
	assert.ok(await atlasEnd.getByRole("link", { name: "Read the Dispatch" }).isVisible());
	assert.ok(await atlasEnd.getByRole("link", { name: "GitHub profile" }).isVisible());
	assert.ok(await atlasEnd.evaluate((footer) => footer.getBoundingClientRect().bottom <= innerHeight + 2 && document.documentElement.scrollWidth <= innerWidth), "the Atlas closing section fits without horizontal overflow");
	await atlasEnd.getByRole("link", { name: "Read the Dispatch" }).click();
	await page.waitForFunction(() => document.title.includes("The Dispatch") && scrollY <= 1);
	await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
	await map.waitFor();
	await map.scrollIntoViewIfNeeded();
	await map.getByRole("button",{name:"Ask CTA",exact:true}).click();
	await map.getByRole("link",{name:"Back to downtown Chicago"}).click();
	assert.equal(await map.locator(".rail-sheet").count(),0,"leaving the map closes its guide panel");
	await page.evaluate(()=>window.scrollTo(0,0));
}

async function checkLandmarkJourney(browser) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
	try {
		await mockStreetTiles(page);
		await page.goto(new URL("#atlas", baseUrl).href);
		const scene = page.locator(".willis-riverfront[data-renderer=ready]");
		assert.equal(await scene.getAttribute("data-guided"), "false");
		await scene.locator('summary:has-text("Map view")').click();
		await scene.getByLabel("Landmark", { exact: true }).selectOption("marina");
		await scene.getByRole("heading", { name: "Marina City" }).waitFor();
		await scene.locator('summary:has-text("Map view")').click();
		await scene.getByRole("button", { name: "Citywide map" }).click();
		const map = page.locator(".rail-network");
		await map.getByRole("heading", { name: "Marina City" }).waitFor();
		await map.getByRole("button", { name: "Close map details" }).click();
		await map.getByRole("searchbox").fill("Bavette");
		await map.locator(".rail-search-results button").first().click();
		await map.getByRole("heading", { name: /Bavette/ }).waitFor();
		await map.getByRole("link", { name: "Back to downtown Chicago" }).click();
		await scene.getByRole("heading", { name: "Marina City" }).waitFor().catch(async (error) => {
			console.error("Landmark handoff", await page.evaluate(() => ({
				hash: location.hash,
				scroll: scrollY,
				scene: { ...document.querySelector(".willis-riverfront")?.dataset },
				heading: document.querySelector(".willis-details :is(h1,h2)")?.textContent,
				frame: document.querySelector(".riverfront-canvas")?.dataset.frame,
			})));
			throw error;
		});
	} finally { await page.close(); }
}

async function checkLiveUpdates(browser) {
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await mockStreetTiles(page);
	page.on("pageerror", (error) => errors.push(error.message));
	await page.clock.install();
	await page.route("**/transit-alerts", (route) => route.fulfill({ headers: { "access-control-allow-origin": baseUrl.origin }, contentType: "application/json", body: JSON.stringify({ available: true, routes: [{ route: "p", status: "Normal Service" }, { route: "pexp", status: "Planned Work" }] }) }));
	let requests = 0;
	await page.route("**/positions", async (route) => {
		requests++;
		const train = { id: "blue-123", route: "blue", lat: requests === 1 ? 41.901 : requests === 2 ? 41.902 : 41.9033, lon: -87.6643, heading: 180, destination: "Forest Park", nextStation: "Washington", nextStationId: "40370", isDelayed: false };
		await route.fulfill({ headers: { "access-control-allow-origin": baseUrl.origin }, contentType: "application/json", body: JSON.stringify({ available: requests !== 4,
			trains: requests === 6 ? [] : [train], as_of: new Date(await page.evaluate(() => Date.now()) + (requests === 7 ? 180_000 : requests === 5 ? -180_000 : 0)).toISOString() }) });
	});
	await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(".rail-network");
	await page.waitForFunction(() => document.querySelector(".rail-feed-status")?.getAttribute("data-state") !== "loading");
	if (!requests) { await page.close(); return; }
	await page.locator('.rail-network .rail-feed-status[data-state="live"]').waitFor();
	// Keep real browser wait time from advancing the feed between explicit clock steps.
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
	assert.equal(requests, 1, "camera and station changes do not duplicate the positions poll");
	const networkExtent = await page.locator(".rail-map-svg").getAttribute("viewBox");
	await page.getByRole("button", {name:"Loop",exact:true}).click();
	await page.clock.runFor(120);
	assert.equal(await page.getByRole("button", {name:"Loop",exact:true}).getAttribute("aria-pressed"),"true","Loop target is selected during camera travel");
	await page.getByRole("button", {name:"Chicago",exact:true}).click();
	await page.clock.runFor(320);
	assert.equal(await page.locator(".rail-network").getAttribute("data-camera"),"idle","camera can be interrupted and settles on the latest target");
	assert.equal(await page.locator(".rail-map-svg").getAttribute("viewBox"),networkExtent);
	await page.emulateMedia({reducedMotion:"reduce"});
	await page.getByRole("button", {name:"Loop",exact:true}).click();
	assert.equal(await page.locator(".rail-network").getAttribute("data-camera"),"idle","reduced-motion camera changes are immediate");
	assert.equal(await page.locator(".rail-sheet").count(),0);
	await page.emulateMedia({reducedMotion:"no-preference"});
	await page.getByRole("button", {name:"Chicago",exact:true}).focus();
	await page.keyboard.press("Enter");
	assert.equal(await page.locator(".rail-network").getAttribute("data-camera"),"idle","keyboard navigation never waits for camera motion");
	assert.equal(await page.getByRole("button", {name:"Chicago",exact:true}).getAttribute("aria-pressed"),"true");

	assert.equal(await page.locator('.rail-live-train[data-train="blue-123"]').count(), 1);
	const marker = page.locator('.rail-network .rail-live-train').first();
	const firstPosition = await marker.getAttribute("transform");
	for (const tick of [2, 3, 4, 5, 6, 7]) {
		if (tick === 3) await page.emulateMedia({ reducedMotion: "reduce" });
		const response = page.waitForResponse((result) => result.url().endsWith("/positions"));
		await page.clock.fastForward(15_000);
		await response;
		await page.clock.runFor(tick === 2 ? 1100 : 60);
		assert.equal(requests, tick);
		if (tick === 2) assert.notEqual(await marker.getAttribute("transform"), firstPosition, "marker moves when its real fix changes");
		if (tick === 3) assert.equal(await marker.evaluate((element) => getComputedStyle(element).transitionDuration), "0s", "reduced-motion fixes do not interpolate with CSS");
		if (tick >= 4) {
			await page.locator(`.rail-network .rail-feed-status[data-state="${tick === 6 ? "empty" : "offline"}"]`).waitFor();
			assert.equal(await page.locator(".rail-live-train").count(), 0, "empty/stale/unavailable feeds never leave fake moving trains");
			assert.equal(await page.locator(".rail-paths path").count(), 8, "static network survives feed failure");
		}
	}
	await page.close();
}

async function checkMapDeepLink(browser) {
	const page=await browser.newPage({viewport:{width:390,height:844}});
	await mockStreetTiles(page);
	await page.goto(new URL("#map",baseUrl).href,{waitUntil:"domcontentloaded"});
	await page.locator('.rail-network[data-ready="true"]').waitFor();
	assert.equal(await page.title(),"Aditya Patel: The Atlas");
	assert.ok(Math.abs(await page.locator(".rail-network").evaluate((element)=>element.getBoundingClientRect().top))<=1,"direct map links enter at the complete city view");
	await capture(page,"map-deep-link-phone");
	await page.getByRole("link", { name: "Back to downtown Chicago" }).click();
	await page.locator('.willis-riverfront[data-entry="true"][data-renderer="ready"]').waitFor();
	assert.equal(new URL(page.url()).hash, "#atlas", "returning from a direct citywide link opens downtown");
	assert.ok(await page.evaluate(() => scrollY <= 1), "downtown return restores the top of the Atlas");
	await page.close();
}

const sceneEngine = process.env.ATLAS_SCENES === "1" || process.env.ATLAS_NEIGHBORHOODS === "1"
	? process.env.ATLAS_ENGINE : undefined;
const browser = sceneEngine === "webkit" ? await webkit.launch() :
	await chromium.launch(sceneEngine === "chrome" ? { channel: "chrome", headless: false } :
		{ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
	if (process.env.ATLAS_NEIGHBORHOODS === "1") {
		await checkAtlasNeighborhoods(browser, baseUrl, capture, mockStreetTiles);
	} else if (process.env.ATLAS_HANDOFF === "1") {
		await checkAtlasHandoff(browser, baseUrl, capture, mockStreetTiles);
	} else if (process.env.ATLAS_SCENES === "1") {
		await checkAtlasScenes(browser, baseUrl, capture, mockStreetTiles);
	} else if (process.env.NETWORK_ONLY === "1") {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		await mockStreetTiles(page);
		await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.waitForSelector("#view-atlas");
		await capture(page, "atlas-intro-desktop");
		await checkNetwork(page);
		await checkLiveUpdates(browser);
		await checkMapDeepLink(browser);
		await checkLandmarkJourney(browser);
		console.log("Network browser checks passed");
	} else if (process.env.SPOT_CHECK === "1") {
		const page = await browser.newPage();
		await mockStreetTiles(page);
		const session = await page.context().newCDPSession(page);
		await session.send("Network.enable");
		await session.send("Network.setCacheDisabled", { cacheDisabled: true });
		await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.waitForSelector("#view-atlas");
		const spotViewports = viewports.filter(({ width, height }) => width === 1920 || height === 600 || width === 390);
		const guidedMatrix = await checkMatrix(page, spotViewports, true);
		await page.getByRole("button", { name: "Simple view" }).click();
		const matrix = await checkMatrix(page, spotViewports);
		console.log(JSON.stringify({ result: "passed", baseUrl: baseUrl.href, cacheDisabled: true, matrix, guidedMatrix }, null, 2));
	} else {
		await checkAtlasNeighborhoods(browser, baseUrl, capture, mockStreetTiles);
		await checkAtlasHandoff(browser, baseUrl, capture, mockStreetTiles);
		const keyboardPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		await mockStreetTiles(keyboardPage);
		keyboardPage.on("pageerror", (error) => errors.push(error.message));
		await keyboardPage.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
		await keyboardPage.keyboard.press("Tab");
		assert.equal(await keyboardPage.evaluate(() => document.activeElement?.id), "btn-dispatch");
		const focusOutline = await keyboardPage.locator("#btn-dispatch").evaluate((button) => {
			const style = getComputedStyle(button);
			return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
		});
		assert.equal(focusOutline.style, "solid");
		assert.ok(focusOutline.width >= 3, "keyboard focus is visibly outlined");
		await keyboardPage.close();

		const noJsContext = await browser.newContext({
			javaScriptEnabled: false,
			viewport: { width: 1440, height: 900 },
		});
		const noJsPage = await noJsContext.newPage();
		await mockStreetTiles(noJsPage);
		await noJsPage.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
		assert.match(await noJsPage.locator("h1").innerText(), /I build systems that keep working/);
		assert.ok(await noJsPage.locator(".project-card").count(), "static project content renders without JavaScript");
		const dispatchOnlyLink = noJsPage.locator(".project-card a[href='/portfolio/projects/glanss/']");
		assert.ok(await dispatchOnlyLink.isVisible(), "a project without an Atlas station renders in the index");
		assert.ok(await noJsPage.getByText(/In college, I built Pac-Man on an FPGA/).isVisible(), "backstory renders without JavaScript");
		const dispatchOnlyDetail = await noJsContext.newPage();
		await dispatchOnlyDetail.goto(await dispatchOnlyLink.evaluate((link) => link.href));
		await dispatchOnlyDetail.getByRole("heading", { name: "Glanss" }).waitFor();
		assert.ok(await dispatchOnlyDetail.getByText(/moving the backend to Rust/).isVisible(), "project detail includes the Rust decision");
		await dispatchOnlyDetail.goto(new URL("projects/metaglasses/", baseUrl).href);
		await dispatchOnlyDetail.waitForURL("**/projects/glanss/");
		await dispatchOnlyDetail.getByRole("heading", { name: "Glanss" }).waitFor();
		await dispatchOnlyDetail.close();

		assert.equal(await noJsPage.locator(".dispatch-featured a").count(), 3, "featured project links render without JavaScript");
		assert.ok(await noJsPage.getByRole("heading", { name: "BNSF Railway" }).isVisible(), "experience renders without JavaScript");
		assert.ok(await noJsPage.getByRole("heading", { name: "University of Illinois Urbana-Champaign" }).isVisible(), "education renders without JavaScript");
		await noJsPage.locator(".public-food-lists summary").first().click();
		assert.ok(await noJsPage.locator(".public-food-lists").getByRole("link",{name:/Bavette/}).isVisible(),"public food content is available in Dispatch without JavaScript");
		await noJsContext.close();

		const motionPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		await motionPage.route("**/atlas-river/riverfront.bin.gz", (route) => route.abort());
		await mockStreetTiles(motionPage);
		motionPage.on("pageerror", (error) => errors.push(error.message));
		await motionPage.emulateMedia({ reducedMotion: "reduce" });
		await motionPage.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		await motionPage.waitForSelector(".ride-copy");
		assert.equal(
			await motionPage.locator(".ride-copy").evaluate((element) => getComputedStyle(element).transitionDuration),
			"0s",
			"Atlas transitions respect reduced motion",
		);
		await motionPage.getByRole("button", { name: "Jump to Offline sync engine" }).click();
		await motionPage.waitForFunction(() => document.querySelector(".trip-stop.hit")?.getAttribute("aria-label") === "Jump to Offline sync engine");
		await motionPage.getByRole("button", { name: /Willis Tower:/ }).evaluate((tower) => tower.focus({ preventScroll: true }));
		await motionPage.keyboard.press("Enter");
		await motionPage.locator(".willis-riverfront[data-renderer=fallback]").waitFor();
		await motionPage.locator(".willis-reflection use").waitFor();
		assert.equal(await motionPage.locator(".willis-riverfront").evaluate((element) => getComputedStyle(element).animationName),
			"none", "reduced motion shows the inline tower immediately");
		await motionPage.close();

		const stillOpening = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
		await mockStreetTiles(stillOpening);
		await stillOpening.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		const stillCanvas = stillOpening.locator(".willis-riverfront[data-entry=true][data-renderer=ready] .riverfront-canvas");
		await stillCanvas.waitFor();
		assert.equal(await stillCanvas.getAttribute("data-render-zoom"), "1.0000", "reduced motion skips the opening zoom");
		await stillOpening.close();

		const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		await mockStreetTiles(page);
		const lightingDate = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", dateStyle: "long" }).format(new Date());
		await page.route("**/willis-lighting", (route) => route.fulfill({
			json: { lighting: { date: lightingDate, colors: "Red & Black", palette: ["#e24353", "#33333b"] } },
		}));
		await page.route("https://api.weather.gov/stations/KMDW/observations/latest", (route) => route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: { properties: { timestamp: new Date().toISOString(), textDescription: "Mostly Cloudy", cloudLayers: [{ amount: "BKN" }] } },
		}));
		page.on("pageerror", (error) => errors.push(error.message));

		await page.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
		await page.waitForSelector("#view-dispatch");
		assert.equal(await page.locator("#view-dispatch .impact-band").count(), 0, "Dispatch has no detached impact figures");
		const dispatchDesktopOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
		);
		assert.ok(dispatchDesktopOverflow <= 0, "desktop Dispatch has no horizontal page overflow");
		await capture(page, "dispatch-desktop");

		await page.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		await page.waitForSelector("#view-atlas");
		await page.waitForFunction(() => document.title.includes("The Atlas"));
		assert.equal(await page.locator("#btn-atlas").getAttribute("aria-pressed"), "true");
		assert.equal(await page.locator(".mosaics").count(), 0, "Atlas has no detached impact-number mosaics");
		await checkNetwork(page);
		await checkLiveUpdates(browser);
		await checkMapDeepLink(browser);
		await checkLandmarkJourney(browser);
		await page.locator("#btn-dispatch").click();
		await page.waitForFunction(() => document.title.includes("The Dispatch"));
		assert.equal(new URL(page.url()).hash, "");
		await page.locator("#btn-atlas").click();
		await page.waitForFunction(() => document.title.includes("The Atlas"));
		assert.equal(new URL(page.url()).hash, "#atlas");
		const opening = page.locator(".willis-riverfront[data-entry=true]");
		await opening.getByRole("heading", { name: "Chicago riverfront", level: 1 }).waitFor();
		const openingCanvas = opening.locator(".riverfront-canvas");
		await opening.locator(".riverfront-canvas[data-initial-zoom]").waitFor();
		assert.equal(await openingCanvas.getAttribute("data-initial-zoom"), "0.7600", "the first rendered scene starts wide");
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.renderZoom === "1.0000");
		assert.equal(await opening.getByRole("button", { name: "Explore", exact: true }).count(), 0, "map gestures replace the Explore button");
		await openConditions(opening);
		await opening.getByLabel("Time").selectOption("daylight");
		await capture(page, "atlas-opening-desktop");
		assert.ok(await openingCanvas.evaluate((canvas) => canvas.width >= canvas.clientWidth), "desktop city renders at native width");
		const openingYaw = await openingCanvas.getAttribute("data-yaw");
		await dragRiverfront(page, opening);
		const mapView = opening.locator("summary").filter({ hasText: /^Map view$/ });
		await mapView.click();
		assert.equal(await opening.getByLabel("Drag").inputValue(), "pan");
		await page.waitForFunction(() => {
			const p = document.querySelector(".riverfront-canvas")?.dataset.pan?.split(",").map(Number);
			return p && Math.abs(p[0]) > 20 && Math.abs(p[1]) > 20;
		});
		assert.equal(await openingCanvas.getAttribute("data-yaw"), openingYaw, "panning moves the camera without rotating the city");
		const [eastBefore, southBefore] = (await openingCanvas.getAttribute("data-pan")).split(",").map(Number);
		await openingCanvas.dispatchEvent("keydown", { key: "4", code: "Numpad4", bubbles: true, cancelable: true });
		await page.waitForFunction(([east, south]) => {
			const [x, z] = (document.querySelector(".riverfront-canvas")?.dataset.pan ?? "").split(",").map(Number);
			return Math.abs(x - (east - 50)) < .01 && Math.abs(z - south) < .01;
		}, [eastBefore, southBefore]);
		const panned = await openingCanvas.getAttribute("data-pan");
		await openingCanvas.press("Shift+ArrowUp");
		assert.ok(Number(await openingCanvas.getAttribute("data-pitch")) > 13, "Shift+ArrowUp tilts while drag is in Pan mode");
		assert.equal(await openingCanvas.getAttribute("data-pan"), panned);
		await opening.getByLabel("Drag").selectOption("orbit");
		await openingCanvas.press("Shift+ArrowRight");
		assert.notEqual(await openingCanvas.getAttribute("data-pan"), panned, "Shift+ArrowRight pans while drag is in Orbit mode");
		await openingCanvas.press("Shift+ArrowLeft");
		const orbitPan = await openingCanvas.getAttribute("data-pan");
		await openingCanvas.press("ArrowRight");
		assert.notEqual(await openingCanvas.getAttribute("data-yaw"), openingYaw, "orbit rotates around the panned view");
		assert.equal(await openingCanvas.getAttribute("data-pan"), orbitPan);
		await openConditions(opening);
		await opening.getByLabel("Weather").selectOption("snow");
		await opening.getByLabel("Season").selectOption("winter");
		await opening.getByLabel("Time").selectOption("night");
		await page.waitForFunction(() => {
			const scene = document.querySelector(".riverfront-canvas");
			return scene?.dataset.weather === "snow" && Number(scene.dataset.snow) > .8 &&
				Number(scene.dataset.foliage) < .01 && Number(scene.dataset.frame?.split(":")[4]) < -15;
		});
		await capture(page, "atlas-winter-snow-night");
		await opening.getByLabel("Time").selectOption("dawn");
		await page.waitForFunction(() => {
			const scene = document.querySelector(".riverfront-canvas");
			const altitude = Number(scene?.dataset.frame?.split(":")[4]);
			return scene?.dataset.weather === "snow" && Number(scene.dataset.foliage) < .01 && altitude < -2 && altitude > -8;
		});
		await opening.getByRole("button", { name: "Simple view" }).click();
		await opening.waitFor({ state: "detached" });
		await page.getByRole("heading", { name: "Take the scenic route." }).waitFor();
		const introTower = page.getByRole("button", { name: "Explore the riverfront in 3D" });
		await introTower.click();
		await openingCanvas.waitFor();
		assert.equal(await opening.getAttribute("data-guided"), "false", "returning from Simple view restores Explore");
		await page.waitForFunction((before) => document.querySelector(".riverfront-canvas")?.dataset.pan === before, orbitPan);
		assert.equal(await openingCanvas.getAttribute("data-initial-zoom"), "1.0000", "returning skips the opening zoom");
		await openConditions(opening);
		assert.equal(await opening.getByLabel("Weather").inputValue(), "snow");
		assert.equal(await opening.getByLabel("Season").inputValue(), "winter");

		await dragRiverfront(page, opening);
		const previewHour = opening.getByRole("slider", { name: "Preview hour" });
		const previewPan = await openingCanvas.getAttribute("data-pan");
		await previewHour.press("Home");
		await previewHour.press("End");
		assert.equal(await previewHour.inputValue(), "23", "the slider previews an arbitrary Chicago hour");
		assert.match(await previewHour.getAttribute("aria-valuetext"), /11:00\s*PM/);
		assert.equal(await openingCanvas.getAttribute("data-pan"), previewPan, "previewing conditions keeps the camera position");
		assert.ok(await opening.getByText(/Midway · Mostly Cloudy/).isVisible(), "preview keeps the current observation available");
		await opening.getByRole("button", { name: "Back to now" }).click();
		assert.equal(await opening.getByLabel("Time").inputValue(), "live", "reset restores live Chicago time");
		assert.equal(await opening.getByLabel("Weather").inputValue(), "live", "reset restores observed weather");
		assert.equal(await opening.getByLabel("Season").inputValue(), "auto", "reset restores the current season");
		await mapView.click();
		await opening.getByRole("button", { name: "Reset view" }).click();
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.pan === "0,0");
		await openConditions(opening);
		await opening.getByLabel("Weather").selectOption("clear");
		await opening.getByLabel("Season").selectOption("winter");
		await opening.getByLabel("Time").selectOption("daylight");
		await opening.locator('summary[aria-label="Conditions"]').click();
		await opening.getByLabel("CTA subway").check();
		const cta = opening.getByRole("group", { name: "CTA Red and Blue subway routes" });
		await cta.waitFor();
		await page.waitForFunction(() => [...document.querySelectorAll(".cta-route-line")].length === 2 &&
			[...document.querySelectorAll(".cta-route-line")].every((line) => line.getAttribute("d")?.includes("L")));
		assert.equal(await cta.locator('[data-stop-index]').count(), 13, "all downtown Red and Blue stops are plotted");
		await capture(page, "atlas-cta-subway");
		await opening.getByRole("button", { name: "Start ride" }).click();
		await opening.locator(".riverfront-project-card .station-card h3 a").waitFor();
		const firstProject = opening.locator(".riverfront-project-card .station-card h3 a");
		assert.equal(await firstProject.getAttribute("href"), "/portfolio/projects/offline-sync-engine/");
		assert.equal(await opening.getAttribute("data-guide-stop"), "40380");
		assert.ok(await firstProject.evaluate((link) => document.activeElement === link), "project view receives focus");
		assert.equal(await cta.locator("[data-stop-index]").count(), 7, "the guide shows all seven project stations");
		const rideTrain = opening.getByRole("img", { name: "Your train on the Atlas route" });
		await rideTrain.waitFor();
		const cars = rideTrain.locator("[data-train-car]");
		assert.equal(await cars.count(), 2, "the ride projects two cars");
		await page.waitForFunction(() => [...document.querySelectorAll("[data-train-car]")].every((car) =>
			car.querySelectorAll(".riverfront-railcar-shell").length >= 2));
		const clarkLakeProgress = await openingCanvas.getAttribute("data-ride");
		const stationOffset = () => cta.getByRole("button", { name: "Clark/Lake, CTA Blue Line", exact: true }).evaluate((station) => {
			const dot = station.querySelector(".riverfront-cta-dot").getBoundingClientRect();
			const train = station.ownerSVGElement.querySelector(".riverfront-ride-train [data-train-anchor] circle").getBoundingClientRect();
			return Math.hypot(dot.x - train.x, dot.y - train.y);
		});
		assert.ok(await stationOffset() < 5, "the train starts at Clark/Lake");
		await page.mouse.move(420, 440);
		const phasePixels = await page.locator(".ride").evaluate((ride) =>
			.84 * (ride.offsetHeight - ride.querySelector(".ride-stage").offsetHeight) /
			ride.querySelectorAll(".trip-stop").length);
		const startY = await page.evaluate(() => scrollY);
		const coarseStep = Math.round(phasePixels * .36);
		await page.mouse.wheel(0, coarseStep);
		await page.waitForFunction(({ start, end }) => {
			const rendered = Number(document.querySelector(".riverfront-canvas")?.dataset.ride);
			return rendered > start && rendered < end - .005;
		}, { start: Number(clarkLakeProgress), end: 1 + coarseStep / phasePixels });
		await page.mouse.wheel(0, -180);
		await page.waitForFunction((y) => Math.abs(scrollY - y) <= 1, startY + coarseStep - 180);
		await page.mouse.wheel(0, 144);
		const expectedProgress = 1 + (coarseStep - 36) / phasePixels;
		await page.waitForFunction((progress) => {
			const marker = document.querySelector(".riverfront-ride-train");
			const camera = document.querySelector(".riverfront-canvas");
			return Math.abs(Number(marker?.dataset.trainProgress) - progress) < .002 &&
				marker.dataset.trainProgress === camera?.dataset.ride;
		}, expectedProgress);
		await page.waitForTimeout(350);
		assert.ok(Math.abs(await page.evaluate(() => scrollY) - startY - coarseStep + 36) <= 1,
			"coarse steps and reversals settle between stations without snapping the document");
		assert.ok(await stationOffset() > 15, "the train moves down the line away from Clark/Lake");
		const idleProgress = await openingCanvas.getAttribute("data-ride");
		await page.waitForTimeout(150);
		assert.equal(await openingCanvas.getAttribute("data-ride"), idleProgress, "ride progress stops changing at rest");
		const savedProgress = await rideTrain.getAttribute("data-train-progress");
		const savedY = await page.evaluate(() => scrollY);
		await page.mouse.down();
		await page.mouse.move(480, 470, { steps: 5 });
		await page.mouse.up();
		await opening.getByRole("button", { name: "Resume ride" }).waitFor();
		await page.waitForFunction(() => {
			const pan = (document.querySelector(".riverfront-canvas")?.dataset.pan ?? "").split(",").map(Number);
			return Math.hypot(...pan) > 20;
		});
		assert.equal(await rideTrain.getAttribute("data-train-progress"), savedProgress, "the train holds its exact route position while exploring");
		assert.equal(await page.evaluate(() => scrollY), savedY, "a drag moves the camera in the same gesture without scrolling");
		await capture(page, "atlas-train-explore");
		await opening.getByRole("button", { name: "Resume ride" }).click();
		await page.waitForFunction((progress) => Math.abs(Number(document.querySelector(".riverfront-canvas")?.dataset.ride) - Number(progress)) < .002, savedProgress);
		assert.ok(Math.abs(await page.evaluate(() => scrollY) - savedY) <= 1, "resume returns to the same position between stations");
		await dragRiverfront(page, opening);
		const wheelStart = await page.evaluate(() => scrollY);
		const wheelZoom = await openingCanvas.getAttribute("data-zoom");
		await page.mouse.wheel(0, 120);
		await page.waitForFunction((zoom) => Number(document.querySelector(".riverfront-canvas")?.dataset.zoom) < Number(zoom), wheelZoom);
		assert.equal(await page.evaluate(() => scrollY), wheelStart, "wheel zoom stays on the free exploration map");
		await opening.getByRole("button", { name: "Resume ride" }).click();
		await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guided === "true");
		await opening.getByLabel("CTA subway").check();
		await page.getByRole("button", { name: "Jump to Washington", exact: true }).click();
		await cta.getByRole("button", { name: "Washington, CTA Blue Line", exact: true }).locator(".riverfront-cta-dot").click();
		await opening.getByRole("button", { name: "Resume ride" }).waitFor();
		assert.equal(await opening.getAttribute("data-guided"), "false", "a station selection opens Explore");
		await opening.getByRole("button", { name: "Resume ride" }).click();
		await opening.locator('a[href="/portfolio/projects/cross-platform-rollout/"]').waitFor();
		assert.equal(await opening.getAttribute("data-guide-stop"), "40370", "resuming continues at the selected station");
		await page.getByRole("button", { name: "Jump to Jackson (Blue)", exact: true }).click();
		await opening.locator('a[href="/portfolio/projects/ece391-os-kernel/"]').waitFor();
		assert.equal(await opening.getAttribute("data-guide-stop"), "40070");
		assert.ok(await opening.getByText("Transfer to the Red Line at Jackson.").isVisible());
		await page.waitForFunction(() => document.querySelector(".cta-transfer-line")?.getAttribute("d")?.includes("L"));
		await page.mouse.move(830, 520);
		await page.mouse.wheel(0, Math.round(phasePixels * .45));
		const walking = opening.getByRole("img", { name: "Your position in the Jackson transfer" });
		await walking.waitFor();
		assert.equal(await walking.locator("[data-train-car]").count(), 0);
		assert.equal(await walking.locator("[data-train-anchor] path").count(), 1);
		await capture(page, "guided-jackson-transfer");
		await page.getByRole("button", { name: "Jump to Jackson (Red)", exact: true }).click();
		await opening.locator('a[href="/portfolio/projects/supervised-automation/"]').waitFor();
		assert.equal(await opening.getAttribute("data-guide-stop"), "40560");
		await dragRiverfront(page, opening);
		assert.ok(await opening.getByLabel("CTA subway").isChecked(), "Explore restores the user's CTA layer setting");
		assert.equal(await opening.getByLabel("Season").inputValue(), "winter");
		await opening.getByRole("button", { name: "Resume ride" }).click();
		await opening.locator('a[href="/portfolio/projects/supervised-automation/"]').waitFor();
		assert.equal(await opening.getAttribute("data-guide-stop"), "40560", "resuming restores the last project station");
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
		await opening.getByRole("button", { name: "Citywide map" }).click();
		await page.waitForFunction(() => window.scrollY > 1000);
		assert.ok(await page.locator(".rail-network").evaluate((element) => { const top = element.getBoundingClientRect().top; return top <= 1 && top >= -10; }), "Skip the ride places the full-screen network in view before the closing footer");
		await opening.waitFor({ state: "detached" });
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
		await opening.getByRole("button", { name: "Start ride" }).waitFor().catch(async (error) => {
			console.error("Atlas after returning from the live map", await page.evaluate(() => ({
				y: scrollY,
				title: document.querySelector(".willis-details h1, .willis-details h2")?.textContent,
				mode: document.querySelector(".willis-riverfront")?.dataset.guided,
				renderer: document.querySelector(".willis-riverfront")?.dataset.renderer,
				buttons: [...document.querySelectorAll(".willis-details button")].map((button) => button.textContent),
				stage: document.querySelector(".ride-stage")?.getBoundingClientRect().top,
			})));
			throw error;
		});

		const guidedMatrix = await checkMatrix(page, viewports, true);
		await opening.getByRole("button", { name: "Simple view" }).click();
		const matrix = await checkMatrix(page, viewports);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.locator(".ride").evaluate((ride) => {
			const bounds = ride.getBoundingClientRect();
			const travel = bounds.height - ride.querySelector(".ride-stage").offsetHeight;
			window.scrollTo({ top: scrollY + bounds.top + travel / 2, behavior: "instant" });
		});
		const scenicTrain = page.locator(".you-train");
		await page.waitForTimeout(1100);
		const idleWrites = await scenicTrain.evaluate((train) => new Promise((resolve) => {
			let mutations = 0;
			const observer = new MutationObserver((records) => { mutations += records.length; });
			observer.observe(train, { attributeFilter: ["transform"] });
			setTimeout(() => { observer.disconnect(); resolve(mutations); }, 150);
		}));
		assert.equal(idleWrites, 0, "the scenic train stops writing transforms once the ride settles");
		await page.mouse.move(850, 550);
		for (const delta of [16, 120, -120]) {
			const before = await page.evaluate(() => scrollY);
			const trainBefore = await scenicTrain.getAttribute("transform");
			const cameraBefore = await page.locator(".chi-map.riding").evaluate((svg) => svg.style.transform);
			await page.mouse.wheel(0, delta);
			await page.waitForFunction(({ before, delta, trainBefore, cameraBefore }) =>
				Math.abs(scrollY - before - delta) <= 1 &&
				document.querySelector(".you-train").getAttribute("transform") !== trainBefore &&
				document.querySelector(".chi-map.riding").style.transform !== cameraBefore,
			{ before, delta, trainBefore, cameraBefore });
		}

		await page.getByRole("button", { name: /Jump to Offline sync engine/ }).click();
		const firstStopY = await page.evaluate(() => scrollY);
		const stopInterval = await page.locator(".ride").evaluate((ride) =>
			.84 * (ride.offsetHeight - ride.querySelector(".ride-stage").offsetHeight) /
				ride.querySelectorAll(".trip-stop").length,
		);
		for (const step of [1, 2]) {
			await page.mouse.wheel(0, 60);
			await page.waitForFunction((y) => Math.abs(scrollY - y) <= 1, firstStopY + step * 60);
			await page.waitForTimeout(300);
			assert.ok(Math.abs(await page.evaluate(() => scrollY) - firstStopY - step * 60) <= 1,
				"small wheel steps can leave the station without being pulled back");
		}
		const approachDelta = Math.round(stopInterval * .76 - 120);
		await page.mouse.wheel(0, approachDelta);
		await page.waitForFunction(() => document.querySelector(".trip-stop.hit")?.getAttribute("aria-label") === "Jump to Android rollout");
		await page.waitForTimeout(350);
		assert.ok(Math.abs(await page.evaluate(() => scrollY) - firstStopY - 120 - approachDelta) <= 2,
			"the simple view also settles at the wheel destination");

		await page.getByRole("button", { name: /Jump to Offline sync engine/ }).click();
		await page.waitForFunction(() =>
			document.querySelector(".ride-overlay .station-card h3")?.textContent?.includes("Offline sync for rail-yard inspections"),
		);
		await page.getByRole("button", { name: /Offline sync engine station/ }).click();
		await page.waitForFunction(() => document.querySelector(".ride-overlay .station-card h3") !== null);
		assert.match(await page.locator(".ride-overlay .station-card h3").innerText(), /Offline sync for rail-yard inspections/);
		assert.ok(await page.locator(".station-evidence").getByText("541", { exact: true }).count());
		assert.ok(await page.locator(".station-evidence").getByText("commits on the mobile monorepo").count());
		assert.ok(await page.locator(".station-evidence").getByText("self-reported").count());
		const landmark = page.locator('.atlas-building[aria-label^="Willis Tower:"]');
		const flatOutline = await landmark.locator(".building-body").getAttribute("d");
		await landmark.focus();
		await landmark.press(" ");
		const tower = page.locator(".tower-orbit-model");
		await tower.waitFor();
		await page.waitForTimeout(700);
		assert.equal(await landmark.getAttribute("aria-expanded"), "true", "browser focus scrolling retains the selection");
		assert.equal(await page.locator("dialog[open]").count(), 0, "tower opens directly in the skyline");
		assert.equal(await landmark.evaluate((element) => getComputedStyle(element).outlineStyle), "none");
		await page.locator(".willis-riverfront[data-renderer=ready]").waitFor();
		assert.equal(await tower.evaluate((element) => getComputedStyle(element).outlineStyle),
			"solid", "keyboard focus is visible around the scene");
		assert.equal(await page.locator(".window-lights").getAttribute("clip-path"), "url(#atlas-window-mask)");
		assert.equal(await page.locator(".atlas-scroll").getAttribute("inert"), "", "the ride map cannot take focus under the waterfront");
		assert.ok(await page.locator(".window-lights").evaluate((group) => {
			const mask = document.querySelector("#atlas-window-mask path");
			return [...group.querySelectorAll("rect")].every((rect) => {
				const x = Number(rect.getAttribute("x")), y = Number(rect.getAttribute("y"));
				const w = Number(rect.getAttribute("width")), h = Number(rect.getAttribute("height"));
				return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].every(([a, b]) => mask.isPointInFill(new DOMPoint(a, b)));
			});
		}), "every shared window fits an authored silhouette");
		assert.equal(await page.locator("#willis-heading").innerText(), "Willis Tower");
		const lightingNote = page.locator(".willis-details .willis-lighting-note");
		await lightingNote.getByText("Scheduled tonight · Red & Black", { exact: false }).waitFor();
		assert.match(await lightingNote.getByRole("link").getAttribute("href"), /theskydeck\.com\/willis-tower-antennas-and-lights/);
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.mastColors === "#e24353,#33333b");
		await page.getByText(/^Midway · Mostly Cloudy · /).waitFor();
		const conditions = page.getByLabel("Time");
		await conditions.selectOption("daylight");
		const facing = () => tower.getAttribute("data-frame");
		await page.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.frame?.split(":")[4]) > 10);
		await capture(page, "skyline-selected");
		await conditions.selectOption("dusk");
		await page.waitForFunction(() => Number(document.querySelector(".riverfront-canvas")?.dataset.frame?.split(":")[4]) < -4);
		await capture(page, "riverfront-blue-hour");
		await page.getByLabel("Weather").selectOption("snow");
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.weather === "snow");
		await capture(page, "riverfront-snow");
		await page.getByLabel("Season").selectOption("autumn");
		await page.locator(".willis-riverfront[data-season=autumn]").waitFor();
		await page.getByLabel("Weather").selectOption("clear");
		await conditions.selectOption("daylight");
		await page.getByLabel("Landmark").selectOption("marina");
		await page.getByRole("heading", { name: "Marina City", exact: true }).waitFor();
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.frame?.includes(":marina:"));
		await capture(page, "riverfront-marina-city");
		await page.getByLabel("Landmark").selectOption("willis");
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.frame?.includes(":willis:"));
		const controls = page.getByRole("group", { name: "Tower view controls" });
		const frontFaces = await facing();
		const pageY = await page.evaluate(() => scrollY);
		const grip = await towerGrip(tower);
		await page.mouse.move(grip.x, grip.y);
		await page.mouse.down();
		await page.mouse.move(grip.x + 142, grip.y + 55, { steps: 10 });
		await page.mouse.up();
		assert.notEqual(await facing(), frontFaces, "drag rotates the facade geometry in the skyline");
		assert.ok(Number(await tower.getAttribute("data-pitch")) > 13, "vertical drag tilts the tower");
		await capture(page, "tower-inline-turned");
		await controls.getByRole("button", { name: "Reset view" }).click();
		const rotateRight = controls.getByRole("button", { name: "Rotate right" });
		for (let step = 0; step < 12; step++) {
			await rotateRight.click();
			if (step === 5) assert.notEqual(await facing(), frontFaces, "the rear has different geometry");
		}
		await page.waitForFunction((before) => document.querySelector(".riverfront-canvas")?.dataset.frame === before, frontFaces);
		const tiltUp = controls.getByRole("button", { name: "Tilt up" });
		for (let step = 0; step < 5; step++) await tiltUp.click();
		assert.equal(await tower.getAttribute("data-pitch"), "78");
		await page.waitForFunction(() => document.querySelector(".riverfront-canvas")?.dataset.frame?.split(":")[1] === "78");
		const headroom = await tower.evaluate((model) => JSON.parse(model.dataset.landmarkFrame).tip[1]);
		assert.ok(headroom >= 0 && headroom < .35, `antenna stays high in the skyline at maximum tilt: ${headroom}`);
		await capture(page, "tower-inline-max-tilt");
		await controls.getByRole("button", { name: "Reset view" }).click();

		await tower.focus();
		await page.keyboard.press("ArrowUp");
		assert.equal(await tower.getAttribute("data-pitch"), "23");
		await page.keyboard.press("+");
		assert.equal(await tower.getAttribute("data-zoom"), "1.2");
		assert.equal(await page.evaluate(() => scrollY), pageY, "tower gestures and keys leave the ride position intact");
		await tower.press("Escape");
		await tower.waitFor({ state: "detached" });
		assert.equal(await landmark.locator(".building-body").getAttribute("d"), flatOutline, "Escape returns the skyline silhouette");
		await landmark.press("Enter");
		await tower.waitFor();
		const wheelGrip = await towerGrip(tower);
		await page.mouse.move(wheelGrip.x, wheelGrip.y);
		await page.mouse.wheel(0, 80);
		await tower.waitFor({ state: "detached" });
		await page.waitForFunction((before) => scrollY > before, pageY);
		const hancock = page.getByRole("button", { name: /Hancock Center:/ });
		await hancock.locator(".building-body").click();
		await hancock.locator(".bld-selected").waitFor();
		await page.locator(".ride-overlay").getByRole("heading", { name: "Hancock Center" }).waitFor();
		await hancock.press("Escape");
		await hancock.locator(".bld-selected").waitFor({ state: "detached" });

		await page.evaluate(() => { document.documentElement.style.scrollBehavior = "smooth"; });
		await page.getByRole("button", { name: "Jump to Android rollout" }).click();
		const immediateJump = await page.evaluate(() => {
			const ride = document.querySelector(".ride");
			const stopCount = document.querySelectorAll(".trip-stop").length;
			const expected = ride.getBoundingClientRect().top + scrollY + (.84 * 2 / stopCount) * (ride.offsetHeight - innerHeight);
			return Math.abs(scrollY - expected);
		});
		assert.ok(immediateJump < 3, "stop navigation responds instantly even if the page requests smooth scrolling");
		await page.evaluate(() => { document.documentElement.style.scrollBehavior = ""; });
		await page.waitForFunction(() => /STOP 2 OF \d+/.test(document.querySelector('[aria-label="Trip progress"]')?.textContent ?? ""));
		assert.match(await page.getByRole("group", { name: "Trip progress" }).innerText(), /STOP 2 OF \d+/);
		await page.getByRole("button", { name: /Jump to The terminal/ }).click();
		await page.waitForSelector(".terminal-card");
		assert.equal(await page.locator(".terminal-overlay").evaluate((element) => getComputedStyle(element).overscrollBehaviorY), "contain", "terminal scrolling cannot chain into the ride");
		await page.waitForTimeout(600);
		await capture(page, "terminal-desktop");
		if (await page.locator(".terminal-card .transit-board").count()) {
			const transitStations = page.getByRole("group", { name: "Choose a Loop station" });
			assert.equal(await transitStations.getByRole("button").count(), 4);
			await page.waitForFunction(() => document.querySelector(".terminal-card .transit-board")?.getAttribute("data-state") !== "loading", null, { timeout: 25_000 });
			await capture(page, "terminal-live-clark-lake");
			await page.evaluate(() => {
				const ride = document.querySelector(".ride");
				window.scrollTo({ top: ride.getBoundingClientRect().top + scrollY + .88 * (ride.offsetHeight - innerHeight), behavior: "instant" });
			});
			await page.waitForFunction(() => document.querySelector(".ride-stage")?.style.getPropertyValue("--ride-progress") >= .879);
			const beforeStationFilter = await page.evaluate(() => scrollY);
			await transitStations.getByRole("button", { name: "State/Lake" }).click();
			assert.ok(Math.abs(await page.evaluate(() => scrollY) - beforeStationFilter) < 3, "changing a terminal station must not rewind the ride");
			await page.waitForFunction(() => {
				const board = document.querySelector(".terminal-card .transit-board");
				return board?.getAttribute("data-station") === "40260" && board.getAttribute("data-state") !== "loading";
			}, null, { timeout: 25_000 }).catch(async (error) => {
				console.error(await page.evaluate(() => ({ board: document.querySelector(".terminal-card .transit-board")?.outerHTML, scrollY, card: document.querySelector(".ride-overlay")?.outerHTML, errors: document.body.innerText.slice(-500) })));
				await capture(page, "terminal-failure");
				throw error;
			});
			assert.match(await page.locator(".terminal-card .transit-board-heading h3").innerText(), /State\/Lake/);
			assert.ok(["available", "empty", "unavailable"].includes(await page.locator(".terminal-card .transit-board").getAttribute("data-state")));
			await page.locator(".terminal-overlay").evaluate((element) => { element.scrollTop = 0; });
			await page.waitForTimeout(600);
			await capture(page, "terminal-desktop");
			await transitStations.getByRole("button", { name: "Clark/Lake", exact: true }).click();
			await page.waitForFunction(() => document.querySelector(".terminal-card .transit-board")?.getAttribute("data-state") !== "loading", null, { timeout: 25_000 });
			for (const viewport of [{ width: 1280, height: 600 }, { width: 390, height: 844 }]) {
				await page.setViewportSize(viewport);
				await page.getByRole("button", { name: /Jump to The terminal/ }).click();
				await page.waitForTimeout(600);
				await page.locator(".terminal-overlay").evaluate((element) => { element.scrollTop = 0; });
				const terminal = await page.locator(".terminal-overlay").evaluate((element) => {
					const box = element.getBoundingClientRect();
					const strip = document.querySelector(".trip-strip").getBoundingClientRect();
					return { top: box.top, bottom: box.bottom, stripBottom: strip.bottom, height: innerHeight };
				});
				assert.ok(terminal.top >= terminal.stripBottom, "terminal clears the trip strip");
				assert.ok(terminal.bottom <= terminal.height, "terminal stays inside viewport");
				await capture(page, `terminal-${viewport.width}x${viewport.height}`);
				const edge = await page.locator(".chi-map.riding").evaluate((element) => ({ left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right, width: innerWidth }));
				assert.ok(edge.left <= 1 && edge.right >= edge.width - 1, `terminal covers screen edges: ${JSON.stringify(edge)}`);
			}
			await page.setViewportSize({ width: 1440, height: 900 });
			await page.getByRole("button", { name: /Jump to The terminal/ }).click();
			await page.waitForTimeout(600);
			for (const [index, kind] of ["available", "empty", "unavailable"].entries()) {
				const stationId = index === 1 ? "40380" : "40260";
				const station = stationId === "40380" ? "Clark/Lake" : "State/Lake";
				let release;
				const pending = new Promise((resolve) => { release = resolve; });
				await page.route("**/transit?station=*", async (route) => {
					await pending;
					await route.fulfill({ headers: { "access-control-allow-origin": baseUrl.origin }, contentType: "application/json", body: JSON.stringify({
						available: kind !== "unavailable", station, station_id: stationId,
						arrivals: kind === "available" ? [{ line: "brn", destination: "Kimball", direction: "Outer Loop platform", minutes: 7, isScheduled: true, isDelayed: true, isApproaching: false }] : [],
					}) });
				});
				await transitStations.getByRole("button", { name: station, exact: true }).click();
				await page.locator(`.terminal-card .transit-board[data-station="${stationId}"][data-state="loading"]`).waitFor();
				assert.equal(await page.locator(".terminal-card .transit-board-heading h3").innerText(), station);
				release();
				await page.locator(`.terminal-card .transit-board[data-state="${kind}"]`).waitFor().catch(async (error) => {
					console.error(await page.evaluate(() => ({ y:scrollY, board:document.querySelector(".terminal-card .transit-board")?.outerHTML, overlay:document.querySelector(".ride-overlay")?.outerHTML })));
					await capture(page, "fixture-failure");
					throw error;
				});
				if (kind === "available") {
					assert.match(await page.locator(".terminal-card .transit-status").innerText(), /Scheduled/i);
					assert.match(await page.locator(".terminal-card .transit-arrival").innerText(), /Scheduled · Delay flagged/i);
				} else {
					assert.match(await page.locator(".terminal-card .transit-empty").innerText(), kind === "empty" ? /No upcoming arrivals/ : /unavailable/);
				}
				await page.unroute("**/transit?station=*");
			}
		}
		await page.getByRole("button", { name: "How does the offline sync stay correct?" }).click();
		await page.waitForFunction(() => document.querySelector(".terminal-card .answer")?.textContent?.includes("Single-writer"));

		await page.locator("#btn-dispatch").click();
		await page.waitForFunction(() => document.title.includes("The Dispatch"));
		await page.locator(".willis-lighting-details summary").click();
		await page.locator(".willis-lighting-details").getByText("Scheduled tonight · Red & Black", { exact: false }).waitFor();
		const profileSections = await page.locator("#view-dispatch [aria-labelledby]").evaluateAll((sections) =>
			sections.map((section) => section.getAttribute("aria-labelledby"))
				.filter((id) => ["f1-featured", "f1-experience", "f1-work", "f1-skills", "f1-education"].includes(id)),
		);
		assert.deepEqual(profileSections, ["f1-featured", "f1-experience", "f1-work", "f1-skills", "f1-education"]);
		assert.deepEqual(
			await page.locator(".dispatch-featured article a").evaluateAll((links) => links.map((link) => link.pathname)),
			["/portfolio/projects/glanss/", "/portfolio/projects/ece385-fpga-pacman/", "/portfolio/projects/ece391-os-kernel/"],
		);
		for (const stem of ["full-stack", "embedded-systems"]) {
			const pdfUrl = new URL(`resumes/aditya-patel-${stem}.pdf`, baseUrl);
			await page.locator(`a[download][href="${pdfUrl.pathname}"]`).waitFor();
			const pdf = await page.request.get(pdfUrl.href);
			assert.ok(pdf.ok());
			assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
		}
		assert.equal(await page.locator(".dispatch-experience article").count(), 3);
		await page.getByRole("heading", { name: "University of Illinois Urbana-Champaign" }).waitFor();
		const projectCount = await page.locator(".project-card").count();
		const projectSearch = page.getByRole("searchbox", { name: "Find a project" });
		await projectSearch.fill("75-path");
		const apiCard = page.locator(".project-card").filter({ hasText: "Access control for a 75-path inspection API" });
		assert.ok(await apiCard.getByText("75", { exact: true }).count());
		assert.ok(await apiCard.getByText("API paths on the platform").count());
		assert.ok(await apiCard.getByText("self-reported").count());
		await projectSearch.fill("");
		await page.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: "offline-first" }).click();
		assert.match(await page.getByRole("status").first().innerText(), new RegExp(`^1 of ${projectCount} projects$`, "i"));
		await projectSearch.fill("offline");
		assert.match(await page.getByRole("status").first().innerText(), /[1-9]\d* of \d+ projects/i);
		await page.getByRole("button", { name: "Clear filters" }).click();
		await page.getByRole("button", { name: "How does the offline sync stay correct?" }).click();
		await page.waitForFunction(() => document.querySelector(".answer")?.textContent?.includes("Single-writer fact logs"));
		await Promise.all([
			page.waitForURL(/\/projects\/offline-sync-engine\/?$/),
			page.locator(".dispatch-experience").getByRole("link", { name: "Offline sync for rail-yard inspections" }).click(),
		]);
		assert.equal(await page.locator("h1").innerText(), "Offline sync for rail-yard inspections");
		await capture(page,"project-detail-desktop");
		await page.setViewportSize({width:390,height:844});
		assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),"project details fit phone width");
		await capture(page,"project-detail-phone");
		await page.setViewportSize({width:1440,height:900});
		await Promise.all([
			page.waitForURL(/\/portfolio\/?$/),
			page.locator('.detail-head a[href="/portfolio/"]').click(),
		]);
		assert.ok(await page.locator("#view-dispatch").count());
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
		await page.waitForSelector("#view-dispatch");
		await capture(page, "dispatch-phone");
		const dispatchPhoneOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
		);
		assert.ok(dispatchPhoneOverflow <= 0, "phone Dispatch has no horizontal page overflow");
		assert.equal(
			await page.locator(".ghost-star").evaluate((star) => getComputedStyle(star).display),
			"none",
			"phone Dispatch keeps the decorative star clear of the headline",
		);

		for (const size of [{width:1440,height:900},{width:390,height:844}]) {
			await page.setViewportSize(size);
			for (const section of ["f1-featured","f1-experience","f1-work","f1-skills","f1-education","f1-chicago","f1-landmarks","f1-ask"]) {
				const heading=page.locator(`#${section}`);
				if (!(await heading.count())) continue;
				await heading.evaluate((element)=>element.closest("section").scrollIntoView({block:"start"}));
				assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
				await capture(page,`dispatch-${section}-${size.width}`);
			}
			await page.locator(".site-foot").scrollIntoViewIfNeeded();
			const footerDivider = await page.locator("#view-dispatch .flag-rule").evaluate((element) => {
				const style = getComputedStyle(element);
				return { top: style.borderTopWidth, bottom: style.borderBottomWidth, height: element.getBoundingClientRect().height };
			});
			assert.deepEqual(footerDivider, { top: "1px", bottom: "0px", height: 1 }, `${size.width}px Dispatch footer has a single quiet divider`);
			await capture(page,`dispatch-footer-${size.width}`);
		}

		const touchContext = await browser.newContext({
			viewport: { width: 390, height: 844 },
			hasTouch: true,
		});
		const touchPage = await touchContext.newPage();
		await mockStreetTiles(touchPage);
		touchPage.on("pageerror", (error) => errors.push(error.message));
		await touchPage.goto(new URL("#atlas", baseUrl).href, { waitUntil: "domcontentloaded" });
		await touchPage.waitForSelector("#view-atlas");
		const touchSession = await touchContext.newCDPSession(touchPage);
		const mobileOpening = touchPage.locator(".willis-riverfront[data-entry=true][data-renderer=ready]");
		await mobileOpening.waitFor();
		await openConditions(mobileOpening);
		await mobileOpening.getByLabel("Time").selectOption("daylight");
		await mobileOpening.locator('summary[aria-label="Conditions"]').tap();
		const ctaControl = await mobileOpening.getByLabel("CTA subway").boundingBox();
		assert.ok(ctaControl && ctaControl.y >= 0 && ctaControl.y + ctaControl.height <= 844, "CTA toggle fits on the opening phone view");
		await capture(touchPage, "atlas-intro-phone");
		const mobileCanvas = mobileOpening.locator(".riverfront-canvas");
		const { x: gripX, y: gripY } = await towerGrip(mobileCanvas, ".riverfront-canvas");
		const openingScroll = await touchPage.evaluate(() => scrollY);
		await touchSession.send("Input.dispatchTouchEvent", {
			type: "touchStart", touchPoints: [{ id: 5, x: gripX, y: gripY }],
		});
		await touchSession.send("Input.dispatchTouchEvent", {
			type: "touchMove", touchPoints: [{ id: 5, x: gripX - 65, y: gripY }],
		});
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		assert.equal(await mobileOpening.getAttribute("data-guided"), "false", "the phone opens in Explore");
		const twoFingerZoom = Number(await mobileCanvas.getAttribute("data-zoom"));
		const fingers = (offset, opening) => [
			{ id: 5, x: gripX - opening + offset, y: gripY },
			{ id: 6, x: gripX + opening + offset, y: gripY },
		];
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(0, 20) });
		for (const step of [1, 2, 3]) {
			await touchSession.send("Input.dispatchTouchEvent", {
				type: "touchMove", touchPoints: fingers(-step * 14, 20 + step * 4),
			});
			await touchPage.waitForTimeout(32);
		}
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await mobileOpening.getByRole("button", { name: "Start ride" }).waitFor();
		await touchPage.waitForFunction((beforeZoom) => {
			const canvas = document.querySelector(".riverfront-canvas");
			return Math.abs(Number(canvas?.dataset.pan?.split(",")[0])) > 20 && Number(canvas?.dataset.zoom) > beforeZoom;
		}, twoFingerZoom);
		assert.equal(await touchPage.evaluate(() => scrollY), openingScroll, "two-finger pan and pinch leave page scroll in place");
		assert.equal(await mobileOpening.getAttribute("data-guided"), "false", "two fingers enter Explore on the phone");
		const previousPan = await mobileCanvas.getAttribute("data-pan");
		await touchSession.send("Input.dispatchTouchEvent", {
			type: "touchStart", touchPoints: [{ id: 5, x: gripX, y: gripY }],
		});
		for (const delta of [18, 37, 60]) {
			await touchSession.send("Input.dispatchTouchEvent", {
				type: "touchMove", touchPoints: [{ id: 5, x: gripX, y: gripY - delta }],
			});
			await touchPage.waitForTimeout(32);
		}
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await touchPage.waitForFunction((pan) => document.querySelector(".riverfront-canvas")?.dataset.pan !== pan, previousPan);
		assert.equal(await touchPage.evaluate(() => scrollY), openingScroll, "one-finger panning stays on the free exploration map");
		await mobileOpening.getByRole("button", { name: /^(Start|Resume) ride$/ }).tap();
		await touchPage.locator(".riverfront-project-card .station-card").waitFor();
		for (let station = 0; station < 2; station++) {
			const departedFrom = await mobileOpening.getAttribute("data-guide-stop");
			for (let swipe = 0; swipe < 5 && await mobileOpening.getAttribute("data-guide-stop") === departedFrom; swipe++) {
				const box = await mobileCanvas.boundingBox();
				const x = Math.round(box.x + box.width * .85);
				const y = Math.round(box.y + box.height * .48);
				const length = Math.round(box.height * .27);
				await touchSession.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 6, x, y }] });
				for (const fraction of [.25, .5, .75, 1]) {
					await touchSession.send("Input.dispatchTouchEvent", {
						type: "touchMove", touchPoints: [{ id: 6, x, y: y - Math.round(length * fraction) }],
					});
					await touchPage.waitForTimeout(32);
				}
				await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				await touchPage.waitForTimeout(250);
			}
			assert.notEqual(await mobileOpening.getAttribute("data-guide-stop"), departedFrom, "phone swipes advance to another CTA project station");
		}
		assert.equal(await mobileOpening.getAttribute("data-guided"), "true", "phone swipes keep the 3D ride active");
		await capture(touchPage, "guided-touch-phone");
		await mobileOpening.getByRole("button", { name: "Simple view" }).tap();
		await touchPage.locator(".ride").evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
		await touchPage.waitForFunction(() => !document.querySelector(".trip-stop.hit"));
		const swipedStops = [];
		for (let gesture = 0; gesture < 2; gesture++) {
			const before = await touchPage.evaluate(() => ({
				y: scrollY,
				stop: document.querySelector(".trip-stop.hit")?.getAttribute("aria-label") ?? null,
			}));
			const points = [710, 610, 510, 410, 310, 210, 150];
			for (const [index, y] of points.entries()) {
				await touchSession.send("Input.dispatchTouchEvent", {
					type: index === 0 ? "touchStart" : "touchMove",
					touchPoints: [{ id: 3, x: 330, y }],
				});
				await touchPage.waitForTimeout(40);
			}
			await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			await touchPage.waitForFunction(({ y, stop }) => {
				const active = document.querySelector(".trip-stop.hit")?.getAttribute("aria-label");
				return scrollY > y + 300 && active && active !== stop;
			}, before).catch(async (error) => {
				console.error("Touch phase before", before, "after", await touchPage.evaluate(() => ({
					y: scrollY, stop: document.querySelector(".trip-stop.hit")?.getAttribute("aria-label"),
				})));
				throw error;
			});
			swipedStops.push(await touchPage.locator(".trip-stop.hit").getAttribute("aria-label"));
		}
		assert.notEqual(swipedStops[0], swipedStops[1], "phone swipes advance through distinct ride phases");
		await touchPage.waitForFunction(() => {
			const ride = document.querySelector(".ride");
			const stop = [...ride.querySelectorAll(".trip-stop")].findIndex((pill) => pill.classList.contains("hit")) + 1;
			const interval = .84 * (ride.offsetHeight - ride.querySelector(".ride-stage").offsetHeight) /
				ride.querySelectorAll(".trip-stop").length;
			return stop > 0 && Math.abs(-ride.getBoundingClientRect().top - stop * interval) <= 2;
		}, null, { timeout: 2500 }).catch(async (error) => {
			console.error(await touchPage.locator(".ride").evaluate((ride) => ({
				y: scrollY, top: ride.getBoundingClientRect().top, rideHeight: ride.offsetHeight,
				stageHeight: ride.querySelector(".ride-stage").offsetHeight, stops: ride.querySelectorAll(".trip-stop").length,
				active: ride.querySelector(".trip-stop.hit")?.getAttribute("aria-label"),
			})));
			throw error;
		});

		const strip = touchPage.locator(".trip-strip .trip-dots");
		const stripMetrics = await strip.evaluate((element) => ({
			left: element.scrollLeft,
			scrollWidth: element.scrollWidth,
			clientWidth: element.clientWidth,
			rect: element.getBoundingClientRect().toJSON(),
		}));
		assert.ok(stripMetrics.scrollWidth > stripMetrics.clientWidth, "phone trip strip has horizontal overflow to pan");
		const touchY = stripMetrics.rect.y + stripMetrics.rect.height / 2;
		const touchStartX = stripMetrics.rect.x + stripMetrics.clientWidth * (stripMetrics.left > 1 ? .24 : .76);
		const touchEndX = touchStartX + stripMetrics.clientWidth * (stripMetrics.left > 1 ? .5 : -.5);
		await touchSession.send("Input.dispatchTouchEvent", {
			type: "touchStart",
			touchPoints: [{ id: 1, x: touchStartX, y: touchY, radiusX: 2, radiusY: 2, force: 1 }],
		});
		await touchSession.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: [{ id: 1, x: touchEndX, y: touchY, radiusX: 2, radiusY: 2, force: 1 }],
		});
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await touchPage.waitForTimeout(200);
		assert.notEqual(await strip.evaluate((element) => element.scrollLeft), stripMetrics.left, "phone trip strip responds to touch dragging");
		await touchPage.getByRole("button", { name: "Jump to Offline sync engine" }).click();
		await touchPage.waitForFunction(() =>
			document.querySelector(".trip-stop.hit")?.getAttribute("aria-label") === "Jump to Offline sync engine",
		);
		const mobileTower = touchPage.getByRole("button", { name: /Willis Tower:/ });
		const towerSurface = '.atlas-building[aria-label^="Willis Tower:"] .building-body';
		const hitPoint = await touchPage.waitForFunction((selector) => {
			const body = document.querySelector(selector);
			const rect = body?.getBoundingClientRect();
			if (!rect) return null;
			for (const fraction of [.65, .5, .8, .35]) {
				const x = rect.left + rect.width / 2;
				const y = rect.top + rect.height * fraction;
				if (document.elementFromPoint(x, y) === body) return { x, y };
			}
			return null;
		}, towerSurface);
		const towerTap = await hitPoint.jsonValue();
		await touchPage.touchscreen.tap(towerTap.x, towerTap.y);
		const phoneTower = touchPage.locator(".tower-orbit-model");
		await touchPage.locator(".willis-riverfront[data-renderer=ready]").waitFor();
		await phoneTower.waitFor();
		await touchPage.getByLabel("Time").selectOption("daylight");
		await touchPage.locator(".willis-riverfront").evaluate((scene) =>
			Promise.allSettled(scene.getAnimations().map((animation) => animation.finished)));
		assert.ok((await readWaterfrontGeometry(touchPage)).fits, "the artwork and controls fit on the phone");
		await capture(touchPage, "skyline-selected-phone");
		const phoneGrip = await towerGrip(phoneTower);
		const phoneRideY = await touchPage.evaluate(() => scrollY);
		await touchSession.send("Input.dispatchTouchEvent", {
			type: "touchStart", touchPoints: [{ id: 4, x: phoneGrip.x, y: phoneGrip.y }],
		});
		await touchSession.send("Input.dispatchTouchEvent", {
			type: "touchMove", touchPoints: [{ id: 4, x: phoneGrip.x + 105, y: phoneGrip.y + 42 }],
		});
		await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await touchPage.waitForFunction(() => Number(document.querySelector(".tower-orbit-model")?.dataset.yaw) > 0);
		assert.equal(await touchPage.evaluate(() => scrollY), phoneRideY, "touch drag on the tower keeps the ride in place");
		await touchPage.getByRole("group", { name: "Tower view controls" }).getByRole("button", { name: "Zoom in" }).tap();
		assert.equal(await phoneTower.getAttribute("data-zoom"), "1.2");
		await touchPage.setViewportSize({ width: 844, height: 390 });
		assert.equal(await phoneTower.getAttribute("data-zoom"), "1.2", "the selected tower keeps its view when the phone rotates");
		await touchPage.waitForTimeout(650);
		await towerGrip(phoneTower);
		const landscapeControls = await touchPage.getByRole("group", { name: "Tower view controls" }).boundingBox();
		assert.ok(landscapeControls.y >= 0 && landscapeControls.y + landscapeControls.height <= 390,
			"the tower and its controls are available in phone landscape");
		await capture(touchPage, "tower-inline-landscape");
		await touchPage.setViewportSize({ width: 390, height: 844 });
		await touchPage.getByRole("button", { name: "Back to the ride" }).tap();
		await phoneTower.waitFor({ state: "detached" });
		assert.ok(await mobileTower.evaluate((element) => document.activeElement === element), "closing the tower controls restores focus");


		await touchPage.getByRole("button", { name: "Jump to Android rollout" }).click();
		await touchPage.waitForFunction(() => document.querySelector(".trip-stop.hit")?.getAttribute("aria-label") === "Jump to Android rollout");
		assert.ok(await strip.evaluate((element) => {
			const lane = element.getBoundingClientRect();
			const active = element.querySelector(".trip-stop.hit").getBoundingClientRect();
			return active.left >= lane.left - 1 && active.right <= lane.right + 1;
		}), "phone active stop is completely inside the scrolling lane");
		await touchPage.getByRole("button", { name: /Jump to The terminal/ }).click();
		await touchPage.locator(".terminal-overlay").waitFor();
		if (await touchPage.locator(".terminal-card .transit-board").count()) {
			await touchPage.waitForFunction(() => {
				const board = document.querySelector(".terminal-card .transit-board");
				return board && board.getAttribute("data-state") !== "loading";
			}, null, { timeout: 25_000 });
		}
		assert.ok(await touchPage.locator(".terminal-overlay").evaluate((element) => element.scrollHeight > element.clientHeight), "the phone terminal actually has content to scroll");
		await touchPage.locator(".terminal-overlay").evaluate((element) => { element.scrollTop = element.scrollHeight; });
		await touchPage.locator(".terminal-overlay").hover();
		const beforeTerminalWheel = await touchPage.evaluate(() => scrollY);
		await touchPage.mouse.wheel(0, 600);
		await touchPage.waitForTimeout(150);
		assert.ok(Math.abs(await touchPage.evaluate(() => scrollY) - beforeTerminalWheel) < 2, "reading the terminal does not scroll the ride away");
		assert.ok(await touchPage.locator(".terminal-continue").evaluate((button) => {
			const control = button.getBoundingClientRect();
			const overlay = button.closest(".terminal-overlay").getBoundingClientRect();
			return control.top >= overlay.top && control.bottom <= overlay.bottom && control.bottom <= innerHeight;
		}), "the phone's exit control is visible after reading the terminal");
		await touchPage.getByRole("button", { name: "Continue to live map" }).click();
		await touchPage.waitForFunction(() => {
			const bounds = document.querySelector(".rail-network")?.getBoundingClientRect();
			return bounds && bounds.top < innerHeight && bounds.bottom > 0;
		});
		await touchPage.locator(".rail-network").evaluate((element)=>element.scrollIntoView({block:"start"}));
		await touchPage.locator('.rail-network[data-ready="true"][data-entered="true"][data-camera="idle"]').waitFor();
		await touchPage.locator(".rail-map-svg").evaluate((svg) => {
			const y = svg.getBoundingClientRect().top;
			return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => {
				resolve(y === svg.getBoundingClientRect().top);
			})));
		});
		const beforePan = await touchPage.locator(".rail-map-svg").getAttribute("viewBox");
		const panOrigin = await touchPage.locator(".rail-map-svg").evaluate((svg)=>{
			const r=svg.getBoundingClientRect();
			for(const [dx,dy] of [[65,r.height-100],[r.width-65,r.height-100],[65,100]]){
				const x=r.x+dx,y=r.y+dy,hit=document.elementFromPoint(x,y);
				if(hit?.closest("svg")===svg && !hit.closest('[role="button"]'))return {x,y};
			}
			throw new Error("No clear map canvas for the touch gesture");
		});
		const scrollBeforePan=await touchPage.evaluate(()=>scrollY);
		await touchSession.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{id:2,x:panOrigin.x,y:panOrigin.y}]});
		for (const distance of [1 / 3, 2 / 3, 1]) {
			await touchSession.send("Input.dispatchTouchEvent", {
				type: "touchMove", touchPoints: [{ id: 2, x: panOrigin.x - 45 * distance, y: panOrigin.y - 55 * distance }],
			});
			await touchPage.waitForTimeout(40);
		}
		await touchSession.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
		await touchPage.waitForFunction((before) => document.querySelector(".rail-map-svg")?.getAttribute("viewBox") !== before, beforePan, { timeout: 3000 });
		assert.equal(await touchPage.evaluate(()=>scrollY),scrollBeforePan,"map drag does not move the page");
		await capture(touchPage, "network-end-phone");
		await touchPage.locator(".atlas-end").scrollIntoViewIfNeeded();
		assert.ok(await touchPage.locator(".atlas-end").evaluate((footer) => {
			const bounds = footer.getBoundingClientRect();
			return bounds.top >= 0 && bounds.bottom <= innerHeight + 2 && document.documentElement.scrollWidth <= innerWidth &&
				[...footer.querySelectorAll("a")].every((link) => { const box = link.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.height >= 44; });
		}), "phone Atlas ending and both exit links fit the viewport");
		await touchPage.locator(".atlas-end").getByRole("link", { name: "Read the Dispatch" }).click();
		await touchPage.waitForFunction(() => document.title.includes("The Dispatch") && scrollY <= 1);
		await touchContext.close();

		assert.deepEqual(errors, [], "no uncaught browser errors");
		console.log(
			JSON.stringify(
				{ result: "passed", baseUrl: baseUrl.href, dispatchDesktopOverflow, matrix, guidedMatrix, dispatchPhoneOverflow },
				null,
				2,
			),
		);
	}
} finally {
	await browser.close();
}
