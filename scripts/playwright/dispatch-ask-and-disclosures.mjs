import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

const playwrightBinDir = process.env.PATH
	?.split(path.delimiter)
	.find((directory) => existsSync(path.join(directory, "playwright")));
if (!playwrightBinDir) throw new Error("Playwright was not found on PATH.");
const playwrightCli = realpathSync(path.join(playwrightBinDir, "playwright"));
const { chromium } = createRequire(playwrightCli)("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://127.0.0.1:4173/portfolio/");
const screenshotDir = process.env.SCREENSHOT_DIR;
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
let submittedQuestion = null;
page.on("pageerror", (error) => errors.push(error.message));
await page.route("**/ask-model", async (route) => {
	submittedQuestion = route.request().postDataJSON()?.question ?? null;
	await route.fulfill({
		status: 200,
		json: { grounded: true, model_polish: true, answer: "The shared Ask AI response loaded.", sources: ["Portfolio records"] },
	});
});

try {
	await page.goto(baseUrl.href, { waitUntil: "domcontentloaded", timeout: 15000 });
	const lists = page.locator(".public-food details");
	await lists.nth(1).locator("summary").waitFor({ state: "visible", timeout: 10000 });
	assert.equal(await lists.count(), 2, "both public food list disclosures render");
	const beliResy = lists.nth(0);
	const openTable = lists.nth(1);
	assert.match(await beliResy.locator("summary > span").nth(1).innerText(), /^\d+ places$/);
	assert.equal(await beliResy.locator("li").count(), 5, "Beli and Resy card has five listed places");
	assert.equal(await openTable.locator("li").count(), 5, "OpenTable card has five listed places");
	await openTable.locator("summary").click();
	await assertOpen(openTable, true);
	const mixedGeometry = await page.evaluate(() => {
		const cards = [...document.querySelectorAll(".public-food details")];
		return cards.map((card) => ({
			open: card.open,
			height: Math.round(card.getBoundingClientRect().height),
			width: Math.round(card.getBoundingClientRect().width),
		}));
	});
	assert.ok(mixedGeometry[0].height < mixedGeometry[1].height / 2,
		`closed card stays content-sized beside open card: ${JSON.stringify(mixedGeometry)}`);
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "dispatch-food-desktop.png") });

	await beliResy.locator("summary").focus();
	await page.keyboard.press("Enter");
	await assertOpen(beliResy, true);
	await page.keyboard.press("Space");
	await assertOpen(beliResy, false);
	await page.keyboard.press("Tab");
	assert.equal(await openTable.locator("summary").evaluate((node) => node === document.activeElement), true,
		"keyboard tab moves focus to the next disclosure summary");
	const focusStyle = await openTable.locator("summary").evaluate((node) => getComputedStyle(node).outlineStyle);
	assert.notEqual(focusStyle, "none", "summary shows a visible keyboard focus outline");

	await page.setViewportSize({ width: 390, height: 844 });
	await page.waitForTimeout(80);
	const phoneGeometry = await page.evaluate(() => {
		const cards = [...document.querySelectorAll(".public-food details")];
		return {
			overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
			cards: cards.map((card) => {
				const box = card.getBoundingClientRect();
				return { left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width) };
			}),
		};
	});
	assert.equal(phoneGeometry.overflow, 0, `no phone overflow: ${JSON.stringify(phoneGeometry)}`);
	assert.ok(phoneGeometry.cards[0].left === phoneGeometry.cards[1].left,
		`food disclosures stack on phone: ${JSON.stringify(phoneGeometry)}`);
	const phoneDotCollisions = await dotCollisions(page);
	assert.deepEqual(phoneDotCollisions, [], `Ask dot stays clear of mobile controls: ${JSON.stringify(phoneDotCollisions)}`);
	const phoneTitleHit = await page.evaluate(() => {
		const link = [...document.querySelectorAll("a[href]")].find((node) => node.textContent?.includes("Helping a team adopt AI-assisted engineering"));
		const dot = document.querySelector(".ask-launcher")?.getBoundingClientRect();
		if (!link || !dot) return null;
		const range = document.createRange();
		range.selectNodeContents(link);
		const textRects = [...range.getClientRects()].map((box) => ({ left: Math.round(box.left), top: Math.round(box.top), right: Math.round(box.right), bottom: Math.round(box.bottom) }));
		const dotRect = { left: Math.round(dot.left), top: Math.round(dot.top), right: Math.round(dot.right), bottom: Math.round(dot.bottom) };
		const overlaps = textRects.some((box) => dot.left < box.right && dot.right > box.left && dot.top < box.bottom && dot.bottom > box.top);
		const hits = textRects.map((box) => {
			const target = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
			return Boolean(target && (target === link || link.contains(target)) && !target.closest(".ask-launcher"));
		});
		return { textRects, dotRect, overlaps, centerHitTargetsTitle: hits };
	});
	assert.ok(phoneTitleHit && !phoneTitleHit.overlaps && phoneTitleHit.centerHitTargetsTitle.every(Boolean),
		`actual title glyph rectangles stay visible and hit-test to their link: ${JSON.stringify(phoneTitleHit)}`);
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "dispatch-phone-scroll-state.png") });
	await lists.nth(0).locator("summary").scrollIntoViewIfNeeded();
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "dispatch-food-phone.png") });

	const askSection = page.locator("#f1-ask").locator("xpath=ancestor::section[1]");
	const draft = askSection.locator("input.ask-input");
	await draft.scrollIntoViewIfNeeded();
	const phoneAskLayout = await askSection.locator("form.ask-row").evaluate((form) => {
		const input = form.querySelector("input.ask-input").getBoundingClientRect();
		const submit = form.querySelector("button[type=submit]").getBoundingClientRect();
		return {
			input: { left: Math.round(input.left), right: Math.round(input.right), top: Math.round(input.top), bottom: Math.round(input.bottom) },
			submit: { left: Math.round(submit.left), right: Math.round(submit.right), top: Math.round(submit.top), bottom: Math.round(submit.bottom) },
			overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
		};
	});
	assert.ok(phoneAskLayout.input.left >= 0 && phoneAskLayout.input.right <= 390 && phoneAskLayout.submit.right <= 390 && phoneAskLayout.overflow === 0,
		`inline Ask form is usable at phone width: ${JSON.stringify(phoneAskLayout)}`);
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "dispatch-ask-phone-form.png") });
	const question = "What was built for field officers working without a signal?";
	await draft.fill(question);
	const submit = askSection.getByRole("button", { name: "Ask AI", exact: true });
	assert.equal(await submit.isEnabled(), true, "typed draft enables the shared Ask AI submit action");
	await submit.click();
	const dialog = page.getByRole("dialog", { name: "Ask about Aditya's work" });
	await dialog.waitFor({ state: "visible", timeout: 5000 });
	await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.getAttribute("data-entered") === "true", null, { timeout: 3000 });
	await page.waitForTimeout(260);
	const sharedInput = dialog.locator("input.ask-input");
	await sharedInput.waitFor({ state: "visible", timeout: 5000 });
	await page.waitForFunction((value) => document.querySelector('[role="dialog"] input.ask-input')?.value === value, question);
	await dialog.locator(".ask-result").first().waitFor({ state: "visible", timeout: 5000 });
	if (submittedQuestion !== null) assert.equal(submittedQuestion, question, "the shared composer submits the typed draft to its configured service");
	assert.equal(await sharedInput.evaluate((node) => node === document.activeElement), true,
		"opening the shared Ask dialog focuses its composer");
	assert.equal(await submit.isDisabled(), true, "cleared inline submit is disabled while the shared response is open");
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "dispatch-ask-dialog.png") });
	await dialog.getByRole("button", { name: "Close guide" }).click();
	await dialog.waitFor({ state: "detached", timeout: 3000 });
	assert.equal(await draft.evaluate((node) => node === document.activeElement), true,
		"closing the shared Ask dialog returns focus to the still-enabled draft input");
	assert.deepEqual(await dotCollisions(page), [], "the floating Ask dot stays clear of visible interactive content");

	if (process.env.SKIP_NO_JS !== "1") {
		const noJs = await browser.newPage({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
		await noJs.goto(baseUrl.href, { waitUntil: "domcontentloaded", timeout: 15000 });
		const askFallback = noJs.getByText("Enable JavaScript to open Ask AI from this section.", { exact: true });
		await askFallback.waitFor({ state: "visible", timeout: 5000 });
		const noJsLauncherHidden = await noJs.locator(".ask-launcher").evaluate((node) => node.hasAttribute("hidden") || getComputedStyle(node).display === "none");
		assert.equal(noJsLauncherHidden, true, "no-JS view hides the nonfunctional floating dot");
		assert.equal(await noJs.locator("#f1-ask form").count(), 0, "no-JS view hides the nonfunctional draft form");
		assert.deepEqual(await dotCollisions(noJs), [], "static dot shell does not cover visible interactive content");
		await askFallback.scrollIntoViewIfNeeded();
		if (screenshotDir) await noJs.screenshot({ path: path.join(screenshotDir, "dispatch-ask-nojs.png") });
		await noJs.close();
	}

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(baseUrl.href, { waitUntil: "domcontentloaded", timeout: 15000 });
	const atlasEntry = page.locator(".hero-action-atlas");
	await atlasEntry.waitFor({ state: "visible", timeout: 5000 });
	assert.equal(await atlasEntry.locator("svg circle").count(), 4, "Atlas CTA renders the authored transit motif");
	const towerArt = await atlasEntry.locator("img").evaluate((node) => node.complete && node.naturalWidth > 0);
	assert.equal(towerArt, true, "CTA reuses the authored Willis Tower art");
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "dispatch-hero-desktop.png") });
	await page.setViewportSize({ width: 390, height: 844 });
	const mobileEntry = await atlasEntry.evaluate((node) => {
		const box = node.getBoundingClientRect();
		return { left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
	});
	assert.ok(mobileEntry.left >= 0 && mobileEntry.right <= 390 && mobileEntry.overflow === 0,
		`Atlas CTA fits phone width: ${JSON.stringify(mobileEntry)}`);
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "dispatch-hero-phone.png") });
	const reduced = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
	await reduced.goto(baseUrl.href, { waitUntil: "domcontentloaded", timeout: 15000 });
	const markerTransition = await reduced.locator(".hero-action-atlas svg circle:last-child").evaluate((node) => getComputedStyle(node).transitionDuration);
	assert.equal(markerTransition, "0s", "Atlas route marker disables movement transition for reduced motion");
	await reduced.close();

	await page.goto(new URL("#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
	const fieldGuide = page.getByRole("button", { name: "Field guide", exact: true });
	await fieldGuide.waitFor({ state: "visible", timeout: 12000 });
	await fieldGuide.click();
	const discoveryGuide = page.getByRole("dialog", { name: "Chicago field guide" });
	await discoveryGuide.waitFor({ state: "visible", timeout: 5000 });
	await discoveryGuide.locator("li button").first().click();
	await page.getByRole("button", { name: "Places", exact: true }).click();
	const progress = page.locator('[role="progressbar"][aria-label="Field notes explored"]');
	await progress.waitFor({ state: "visible", timeout: 5000 });
	assert.equal(await progress.getAttribute("aria-valuenow"), "1", "opening a field note increments distinct discovery progress");
	assert.ok(Number(await progress.getAttribute("aria-valuemax")) > 1, "progress denominator matches available field notes");
	if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "atlas-discovery-progress.png") });

	assert.deepEqual(errors, [], "no uncaught browser errors during disclosure and Ask interactions");
	console.log(JSON.stringify({ mixedGeometry, phoneGeometry, phoneTitleHit, ask: "shared composer, answer, and return focus passed", noJavaScript: process.env.SKIP_NO_JS === "1" ? "skipped for pre-fix export" : "fallback and hidden controls passed", mobileEntry, markerTransition, discoveryProgress: await progress.getAttribute("aria-valuenow") }, null, 2));
} finally {
	await browser.close();
}

async function assertOpen(disclosure, expected) {
	await page.waitForFunction(({ selector, value }) => document.querySelector(selector)?.open === value,
		{ selector: `.public-food details:nth-of-type(${await disclosure.evaluate((node) => [...node.parentElement.children].indexOf(node) + 1)})`, value: expected });
}

async function dotCollisions(targetPage) {
	return targetPage.evaluate(() => {
		const dotNode = document.querySelector(".ask-launcher");
		const dot = dotNode?.getBoundingClientRect();
		if (!dot) return [];
		return [...document.querySelectorAll('a[href],button,input,select,textarea,summary')]
			.filter((node) => !node.matches(".ask-launcher") && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden")
			.filter((node) => {
				const box = node.getBoundingClientRect();
				return box.width > 0 && box.height > 0 && dot.left < box.right && dot.right > box.left && dot.top < box.bottom && dot.bottom > box.top;
			})
			.map((node) => {
				const box = node.getBoundingClientRect();
				return {
					label: node.getAttribute("aria-label") || node.textContent?.trim() || node.tagName.toLowerCase(),
					tag: node.tagName.toLowerCase(),
					dot: { left: Math.round(dot.left), top: Math.round(dot.top), right: Math.round(dot.right), bottom: Math.round(dot.bottom) },
					control: { left: Math.round(box.left), top: Math.round(box.top), right: Math.round(box.right), bottom: Math.round(box.bottom) },
				};
			});
	});
}
