import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const binDir = process.env.PATH?.split(path.delimiter).find((directory) => existsSync(path.join(directory, 'playwright')));
if (!binDir) throw new Error('Run with the npm exec command in scripts/playwright/README.md.');
const requireFromPlaywright = createRequire(realpathSync(path.join(binDir, 'playwright')));
const { chromium } = requireFromPlaywright('playwright');
const baseUrl = new URL(process.env.BASE_URL ?? 'http://localhost:3000/portfolio/');
if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
const shots = process.env.SCREENSHOT_DIR ?? '.preview-seasons-discoveries';
mkdirSync(shots, { recursive: true });

async function capture(page, name) {
  const session = await page.context().newCDPSession(page);
  const { data } = await session.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  await session.detach();
  writeFileSync(path.join(shots, `${name}.jpg`), Buffer.from(data, 'base64'));
}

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
  await page.waitForFunction(() => Number(document.querySelector('.riverfront-canvas')?.dataset.entities ?? 0) > 0, null, { polling: 200, timeout: 90000 });
  if (await page.locator('.atlas-chooser').count()) {
    await page.getByRole('button', { name: /Explore Chicago/ }).click();
    await page.waitForFunction(() => document.querySelector('.willis-riverfront')?.dataset.mode === 'explore');
  }
  await page.waitForFunction(() => document.querySelector('.riverfront-canvas')?.dataset.cityOverview === 'ready', null, { polling: 200, timeout: 90000 });
  const mapTools = page.locator('.willis-details .riverfront-disclosure');
  if (await mapTools.count()) await mapTools.locator('summary').click();
  await page.waitForFunction(() => document.querySelectorAll('.riverfront-discovery').length > 0);
  const markerAccessibility = await page.locator('.riverfront-discovery').evaluateAll((markers) => markers.map((marker) => ({
    hidden: marker.getAttribute('aria-hidden') === 'true',
    tabIndex: marker.getAttribute('tabindex'),
  })));
  assert.ok(markerAccessibility.some((marker) => marker.hidden), 'off-screen or duplicate discovery markers are hidden');
  assert.ok(markerAccessibility.filter((marker) => marker.hidden).every((marker) => marker.tabIndex === '-1'), 'hidden discovery markers cannot receive keyboard focus');
  assert.ok(markerAccessibility.filter((marker) => !marker.hidden).every((marker) => marker.tabIndex === '0'), 'visible discovery markers remain keyboard reachable');
  for (const id of ['shared-willis-tower', 'shared-marina-city', 'shared-wrigley-building']) {
    assert.equal(await page.locator(`[data-discovery="${id}"]:not([aria-hidden="true"])`).count(), 0, `${id} reuses its existing map landmark instead of adding a duplicate pin`);
  }

  // The seasons rail keeps every season on the map itself, so the check drives the
  // chips directly instead of opening a menu.
  const seasons = page.locator('.atlas-rail-group[data-group="season"] .atlas-rail-chip');
  assert.equal(await seasons.count(), 5, 'the rail carries current plus four seasons');
  const current = page.locator('.atlas-rail-group[data-group="season"] .atlas-rail-chip[data-condition="auto"]');
  assert.equal(await current.getAttribute('aria-pressed'), 'true', 'the current season starts active');
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    const button = page.locator(String.raw`.atlas-rail-group[data-group="season"] .atlas-rail-chip[data-condition="${season}"]`);
    await button.click();
    await page.waitForFunction((value) => document.querySelector('.willis-riverfront')?.dataset.season === value, season);
    assert.equal(await button.getAttribute('aria-pressed'), 'true', season + ' is active in place');
  }
  await current.click();
  assert.equal(await current.getAttribute('aria-pressed'), 'true', 'current returns to the live season');

  const fieldGuideButton = page.locator('.riverfront-details-toggle');
  await fieldGuideButton.click();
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
  await page.keyboard.press('Escape');
  assert.equal(await panel.count(), 0, "Escape closes the discovery card");
  await page.waitForFunction(() => document.activeElement?.classList.contains('riverfront-details-toggle'));
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'riverfront-details-toggle', 'closing the discovery card returns focus to the field guide trigger');
  await page.locator(".riverfront-details-toggle").click();
  await guide.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await guide.count(), 0, "Escape closes the field guide");
  assert.equal(await panel.count(), 0, 'the detail card closes');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.riverfront-details-toggle').click();
  await guide.waitFor();
  await capture(page, 'phone-field-guide');
  const guideBounds = await guide.boundingBox();
  const headerBounds = await page.locator('#concept-bar').boundingBox();
  assert.ok(guideBounds && headerBounds && guideBounds.y >= headerBounds.y + headerBounds.height, 'the phone field guide clears the measured header');
  assert.ok(guideBounds && guideBounds.y + guideBounds.height <= 844, 'the phone field guide stays within the viewport');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });

  assert.equal(await page.evaluate(() => localStorage.getItem('atlas-season-override-v1')), 'winter', 'a season choice is remembered locally');
  const preference = await context.newPage();
  preference.setDefaultTimeout(90000);
  await preference.addInitScript(() => localStorage.setItem('atlas-season-override-v1', 'winter'));
  await preference.goto(new URL('?season=summer#atlas', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await preference.locator('.atlas-chooser').waitFor();
  await preference.getByRole('button', { name: /Explore Chicago/ }).click();
  await preference.waitForFunction(() => document.querySelector('.willis-riverfront')?.dataset.mode === 'explore');
  await preference.waitForFunction(() => Number(document.querySelector('.riverfront-canvas')?.dataset.entities ?? 0) > 0, null, { polling: 200, timeout: 90000 });
  assert.equal(await preference.locator('.willis-riverfront').getAttribute('data-season'), 'summer', 'the URL season takes precedence over local storage');
  const summer = preference.locator('.atlas-rail-group[data-group="season"] .atlas-rail-chip[data-condition="summer"]');
  assert.equal(await summer.getAttribute('aria-pressed'), 'true');
  await preference.getByRole('button', { name: 'Season: Current' }).click();
  await preference.waitForFunction(() => !new URL(location.href).hash.includes('season='));
  assert.equal(await preference.evaluate(() => localStorage.getItem('atlas-season-override-v1')), null, 'reset clears the stored season override');
  await preference.close();
  await context.close();
  assert.deepEqual(errors, [], 'no page errors during seasonal and discovery interaction');
  console.log('atlas-seasons-discoveries smoke: Dispatch floor, four seasons, field guide, and discovery card passed');
} finally {
  await browser.close();
}
