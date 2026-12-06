import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, 'playwright')));
if (!binDir) throw new Error('Run with the npm exec command in scripts/playwright/README.md.');
const requireFromPlaywright = createRequire(realpathSync(path.join(binDir, 'playwright')));
const { chromium } = requireFromPlaywright('playwright');
const baseUrl = new URL(process.env.BASE_URL ?? 'http://localhost:3000/portfolio/');
if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const dispatch = await context.newPage();
  dispatch.on('pageerror', (error) => errors.push(error.message));
  dispatch.setDefaultTimeout(60000);
  await dispatch.goto(new URL('#dispatch', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await dispatch.locator('#view-dispatch').waitFor();
  const dispatchNotes = dispatch.locator('.dispatch-discovery-guide article > ul > li');
  await dispatchNotes.first().waitFor();
  assert.equal(await dispatchNotes.count(), 56, 'the Dispatch field guide publishes all 56 sourced discoveries');
  await dispatch.getByRole('link', { name: 'OpenStreetMap contributors' }).first().waitFor().catch(() => {});
  await dispatch.close();

  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(90_000);
  await page.goto(new URL('#atlas', baseUrl).href, { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('.riverfront-canvas');
  await canvas.waitFor({ timeout: 30000 });
  await page.waitForSelector(String.raw`.riverfront-canvas[data-initial-ready="true"]`, { timeout: 90000 });

  const seasons = page.locator('.riverfront-season');
  assert.equal(await seasons.count(), 4, 'four season controls render');
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    const button = page.locator(String.raw`.riverfront-season[data-season="${season}"]`);
    await button.click();
    await page.waitForFunction((value) => document.querySelector('.willis-riverfront')?.dataset.season === value, season);
    assert.equal(await button.getAttribute('aria-pressed'), 'true', season + ' is active in place');
  }

  await page.locator('.riverfront-details-toggle').click();
  const guide = page.locator('.riverfront-discovery-guide');
  await guide.waitFor();
  const rows = guide.locator('li');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 20, 'the field guide shows the current season plus shared notes');
  await guide.getByLabel('Search Chicago discoveries').fill('ZooLights');
  assert.equal(await rows.count(), 1, 'field guide search is exact on a known discovery');
  await guide.locator('li button').first().click();

  const panel = page.locator('.riverfront-discovery-panel');
  await panel.waitFor();
  await panel.getByText('ZooLights', { exact: false }).first().waitFor();
  await panel.getByRole('link', { name: 'Lincoln Park Zoo ↗' }).waitFor();
  await page.locator(String.raw`.riverfront-discovery[aria-pressed="true"]`).waitFor();
  await page.locator(".riverfront-canvas").focus();
  await page.keyboard.press("Escape");
  assert.equal(await panel.count(), 0, "Escape closes the discovery card");
  await page.locator(".riverfront-details-toggle").click();
  await guide.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await guide.count(), 0, "Escape closes the field guide");
  assert.equal(await panel.count(), 0, 'the detail card closes');
  await context.close();
  assert.deepEqual(errors, [], 'no page errors during seasonal and discovery interaction');
  console.log('atlas-seasons-discoveries smoke: Dispatch floor, four seasons, field guide, and discovery card passed');
} finally {
  await browser.close();
}
