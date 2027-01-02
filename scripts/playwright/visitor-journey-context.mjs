import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, "playwright")));
if (!binDir) throw new Error("Playwright was not found on PATH.");
const cliPath = realpathSync(path.join(binDir, "playwright"));
const requireFromCli = createRequire(cliPath);
const { chromium } = requireFromCli("playwright");
const baseUrl = new URL(process.env.BASE_URL ?? "http://127.0.0.1:4181/portfolio/");
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
let serviceCalls = 0;
let releaseSlowService;
let notifySlowService;
const slowServiceEntered = new Promise((resolve) => { notifySlowService = resolve; });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/ask-model", async (route) => {
    serviceCalls += 1;
    if (serviceCalls === 1) {
      notifySlowService();
      await new Promise((resolve) => { releaseSlowService = resolve; });
      await route.fulfill({ json: { grounded: true, model_polish: true, answer: "Fixture confirms the project record and role.", sources: ["project:offline-sync-engine"] } });
      return;
    }
    await route.fulfill({ status: 503, json: { error: "fixture unavailable" } });
  });

  await page.goto(new URL("projects/offline-sync-engine/", baseUrl).href, { waitUntil: "domcontentloaded" });
  const projectAsk = page.getByRole("link", { name: /Ask AI about this project/i });
  await projectAsk.click();
  const dialog = page.getByRole("dialog", { name: "Ask about Aditya's work" });
  await dialog.waitFor({ state: "visible" });
  const input = dialog.getByRole("searchbox", { name: "Ask a question about Aditya's work" });
  await input.fill("What was your role?");
  await input.press("Enter");
  await slowServiceEntered;
  await page.waitForTimeout(1900);
  await dialog.getByText(/Role:/).waitFor({ timeout: 8000 });
  assert.match(await dialog.locator(".answer").innerText(), /Role:/, "project context answers a supported role follow-up from the canonical project record");
  assert.match(await dialog.locator(".answer .src").first().innerText(), /Project record: offline-sync-engine/);
  releaseSlowService?.();
  await dialog.getByText("Fixture confirms the project record and role.").waitFor({ timeout: 3000 });
  const callsAfterSupported = serviceCalls;
  await input.fill("what is the favorite pizza topping QA-RAW-9517");
  await input.press("Enter");
  await dialog.getByText(/records here do not support an answer/i).waitFor({ timeout: 3000 });
  assert.equal(serviceCalls, callsAfterSupported, "unsupported questions stop before model service calls");
  const stored = await page.evaluate(() => JSON.stringify(Object.values(localStorage)) + JSON.stringify(Object.values(sessionStorage)));
  assert.equal(stored.includes("QA-RAW-9517"), false, "raw questions are not persisted");
  await dialog.getByRole("button", { name: "Close guide" }).click();

  await page.goto(new URL("?discovery=spring-osaka-garden#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const map = document.querySelector(".willis-riverfront");
    return map?.dataset.mode === "explore" && map.dataset.contextKind === "discovery" && map.dataset.contextId === "spring-osaka-garden";
  }, null, { timeout: 15000 });
  const discoveryContext = await page.evaluate(() => ({ kind: document.querySelector(".willis-riverfront")?.dataset.contextKind, id: document.querySelector(".willis-riverfront")?.dataset.contextId }));
  assert.deepEqual(discoveryContext, { kind: "discovery", id: "spring-osaka-garden" }, "validated discovery deep link selects the sourced record");
  await page.getByRole("button", { name: /Ask AI/ }).click();
  const discoveryDialog = page.getByRole("dialog", { name: "Ask about Aditya's work" });
  await discoveryDialog.locator(".ask-suggestions summary").click();
  await discoveryDialog.getByRole("button", { name: "What does the field note say about Osaka Garden?" }).click();
  await discoveryDialog.getByText(/Osaka Garden began as part of Japan's presence/).waitFor();
  assert.ok(await discoveryDialog.getByRole("link", { name: "Open Osaka Garden in the Atlas" }).isVisible(), "field-note answer includes a verified direct Atlas link");
  assert.ok(await discoveryDialog.getByRole("link", { name: "Chicago Park District" }).isVisible(), "field-note answer links its curated source");
  await discoveryDialog.getByRole("button", { name: "Close guide" }).click();

  await page.goto(new URL("?station=40380#atlas-explore", baseUrl).href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const map = document.querySelector(".willis-riverfront");
    return map?.dataset.mode === "explore" && map.dataset.contextKind === "station" && map.dataset.contextId === "40380";
  }, null, { timeout: 15000 });
  const stationLink = new URL(page.url());
  assert.equal(stationLink.searchParams.get("station"), "40380", "station deep link keeps its validated station id");
  await page.getByRole("button", { name: /Ask AI/ }).click();
  const stationDialog = page.getByRole("dialog", { name: "Ask about Aditya's work" });
  await stationDialog.locator(".ask-suggestions summary").click();
  const lineQuestion = stationDialog.getByRole("button", { name: /Which CTA lines serve/ });
  await lineQuestion.click();
  await stationDialog.getByText(/is served by the Blue, Brown, Green, Orange, Purple, and Pink Lines/).waitFor();
  assert.ok(await stationDialog.getByRole("link", { name: /Open .* in the Atlas/ }).isVisible(), "station answer links its validated station deep link");
  await stationDialog.getByRole("button", { name: "Close guide" }).click();

  await page.goto(new URL("?chapter=featured&stop=40380#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "40380", null, { timeout: 15000 });
  await page.locator("#atlas-ride").evaluate((element) => element.scrollIntoView({ block: "start" }));
  const progress = await page.evaluate(() => ({
    current: document.querySelector(".willis-riverfront")?.dataset.guideStop,
    session: sessionStorage.getItem("portfolio:atlas-journey-v1"),
    lifetime: localStorage.getItem("portfolio:atlas-progress-v1"),
  }));
  assert.equal(progress.current, "40380");
  assert.ok(progress.session?.includes('"stopIds":["40380"]'), "the visited station is recorded in this session");
  assert.ok(progress.lifetime?.includes('"stopIds":["40380"]'), "the station id persists in local progress");
  assert.equal(progress.session?.includes("QA-RAW-9517"), false);

  await page.goto(new URL("?chapter=blue&stop=terminal#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal", null, { timeout: 15000 });
  const terminalSummary = page.locator(".journey-summary");
  await terminalSummary.waitFor({ state: "visible", timeout: 15000 });
  assert.match(await terminalSummary.innerText(), /1 route completed/i, "the terminal summary marks the route complete only after terminal arrival");
  assert.ok((await page.evaluate(() => JSON.parse(localStorage.getItem("portfolio:atlas-progress-v1") ?? "{}"))).completedRouteIds?.includes("blue"), "completed route persists locally as a validated ID");

  const stressPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const stressErrors = [];
  stressPage.on("pageerror", (error) => stressErrors.push(error.message));
  await stressPage.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("portfolio:atlas-")) throw new DOMException("Storage unavailable in QA", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await stressPage.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
  await stressPage.locator("#btn-atlas").click({ noWaitAfter: true });
  await stressPage.waitForFunction(() => document.title.includes("The Atlas"));
  await stressPage.locator("#btn-dispatch").click({ noWaitAfter: true });
  await stressPage.waitForFunction(() => document.title.includes("The Dispatch"));
  await stressPage.locator("#btn-atlas").click({ noWaitAfter: true });
  await stressPage.waitForFunction(() => document.title.includes("The Atlas"));
  for (const viewport of [{ width: 320, height: 844 }, { width: 390, height: 844 }, { width: 1280, height: 600 }, { width: 1920, height: 1080 }]) {
    await stressPage.setViewportSize(viewport);
    await stressPage.waitForTimeout(100);
    const overflow = await stressPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `mode switching stays within ${viewport.width}x${viewport.height} with storage unavailable`);
  }
  await stressPage.goto(new URL("?chapter=blue&stop=terminal#atlas-ride", baseUrl).href, { waitUntil: "domcontentloaded" });
  await stressPage.waitForFunction(() => document.querySelector(".willis-riverfront")?.dataset.guideStop === "terminal", null, { timeout: 15000 });
  await stressPage.locator(".journey-summary").waitFor({ state: "visible", timeout: 15000 });
  assert.match(await stressPage.locator(".journey-summary").innerText(), /1 route completed/i, "the in-memory journey summary survives unavailable storage");
  await stressPage.goBack({ waitUntil: "domcontentloaded" });
  assert.equal(new URL(stressPage.url()).pathname, baseUrl.pathname, "browser Back returns from the deep link without losing the site");
  await stressPage.waitForLoadState("load", { timeout: 15000 });
  assert.deepEqual(stressErrors, [], "storage failures and mode/viewport churn leave no uncaught errors");
  const metrics = await stressPage.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource");
    return {
      domInteractiveMs: Math.round(navigation?.domInteractive ?? 0),
      loadEventMs: Math.round(navigation?.loadEventEnd ?? 0),
      resourceCount: resources.length,
      scriptCount: resources.filter((resource) => resource.name.includes(".js")).length,
      transferBytes: resources.reduce((total, resource) => total + ("transferSize" in resource ? resource.transferSize : 0), 0),
    };
  });

  console.log(JSON.stringify({ result: "passed", projectContext: true, slowServiceLocalFallback: true, unsupportedQuestionSkippedModel: true, rawInputNotStored: true, discoveryDeepLink: true, stationDeepLink: true, visitProgress: true, terminalCompletion: true, storageFailure: true, facadeResizeBack: true, serviceCalls, browserMetrics: metrics }, null, 2));
} finally {
  await browser.close();
}
