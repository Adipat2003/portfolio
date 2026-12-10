import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createExpression } from "@maplibre/maplibre-gl-style-spec";

const root = (file) => new URL(file, import.meta.url);
const read = (file) => readFileSync(root(file), "utf8");

const sprite = (() => {
  const js = ts.transpileModule(read("../src/content/train-sprite.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)((path) => { throw new Error(`Unexpected dependency ${path}`); }, module, module.exports);
  return module.exports;
})();
const network = JSON.parse(read("../content/cta-network.json"));
const projection = network.projection;
const vector = (() => {
  const js = ts.transpileModule(read("../src/content/geographic-map.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)((path) => {
    if (path.endsWith(".json")) return JSON.parse(readFileSync(new URL(path, root("../src/content/geographic-map.ts"))));
    if (path === "./cta-geometry") {
      const geometry = ts.transpileModule(read("../src/content/cta-geometry.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
      const nested = { exports: {} };
      new Function("require", "module", "exports", geometry)(() => null, nested, nested.exports);
      return nested.exports;
    }
    return null;
  }, module, module.exports);
  return module.exports;
})();

/* ---------------------------------------------------------------- module --- */
const colorHex = "#f25b70";
const tinted = sprite.trainSprite(colorHex);
const neutral = sprite.trainSprite(sprite.SPRITE_FALLBACK_TINT);
assert.equal(sprite.trainSprite(colorHex).length, neutral.length, "an authored sprite has a stable shape count");
assert.equal(sprite.trainSprite("#123456").length, neutral.length);
assert.deepEqual(sprite.trainSprite("#zzzzzz"), neutral, "a malformed tint falls back to the neutral roof instead of drawing an unreadable band");

for (const [index, shapes] of [tinted, neutral].entries()) {
  const expectedTint = index === 0 ? colorHex : sprite.SPRITE_FALLBACK_TINT;
  for (const shape of shapes) {
    if (shape.shape === "rect") {
      assert.ok(shape.x >= -12.5 && shape.x + shape.w <= 12.5, `sprite stays inside its 25 unit footprint: ${JSON.stringify(shape)}`);
      assert.ok(shape.y >= -6 && shape.y + shape.h <= 6.2, `sprite stays inside its 12 unit height: ${JSON.stringify(shape)}`);
      assert.ok(shape.w > 0 && shape.h > 0, "no degenerate rects");
      assert.ok(shape.r >= 0 && shape.r <= Math.min(shape.w, shape.h) / 2, "corner radii stay drawable");
    } else {
      assert.ok(Math.abs(shape.cx) + shape.r <= 12.5, `circle stays inside the footprint: ${JSON.stringify(shape)}`);
      assert.ok(Math.abs(shape.cy) + shape.r <= 6.2, `circle stays inside the height: ${JSON.stringify(shape)}`);
      assert.ok(shape.r > 0, "no degenerate circles");
    }
    assert.match(shape.fill, /^#[0-9a-f]{6}$/i, `authored palette only: ${shape.fill}`);
  }
  assert.equal(shapes.filter((shape) => shape.shape === "circle" && shape.fill === sprite.SPRITE_PALETTE.lamp).length, 1, "exactly one warm headlamp");
  assert.equal(shapes.filter((shape) => shape.shape === "circle" && shape.fill === sprite.SPRITE_PALETTE.tail).length, 1, "exactly one tail marker");
  assert.equal(shapes.filter((shape) => shape.shape === "rect" && /^#[0-9a-f]{6}$/i.test(shape.fill) && shape.h > 2.5 && shape.w > 15).length, 2, "body plus roof band, and only those two large masses");
  assert.equal(shapes.filter((shape) => shape.shape === "rect" && shape.fill === sprite.SPRITE_PALETTE.glass && shape.h === 2.8).length, 4, "four passenger windows");
  assert.equal(shapes.filter((shape) => shape.fill === expectedTint).length, 1, "exactly one tinted roof band");
  assert.ok(shapes.some((shape) => shape.shape === "circle" && shape.cx > 8), "the headlamp belongs at the nose");
  assert.ok(shapes.some((shape) => shape.shape === "circle" && shape.cx < -8), "the tail marker belongs at the rear");
  assert.notEqual(shapes.find((shape) => shape.cx > 8).fill, shapes.find((shape) => shape.cx < -8).fill, "front and rear markers are distinct");
}
assert.equal(neutral.filter((shape) => shape.fill === colorHex).length, 0, "the neutral sprite carries no route colour");
assert.equal(tinted.filter((shape) => shape.fill === sprite.SPRITE_FALLBACK_TINT).length, 0, "the tinted sprite carries no leftover neutral roof");

assert.equal(sprite.spriteBearing(90), 0, "east heading stays level with the +x nose");
assert.equal(sprite.spriteBearing(0), -90, "north heading faces up");
assert.equal(sprite.spriteBearing(180), 90, "south heading faces down");
assert.equal(sprite.spriteBearing(270), 180, "west heading faces back");
assert.equal(sprite.spriteBearing(NaN), 0, "a missing heading must not rotate the sprite");
assert.equal(sprite.spriteBearing(Infinity), 0);
assert.equal(sprite.spriteBearing(undefined), 0);
assert.equal(sprite.spriteImageName("red"), "atlas-train-red");
assert.equal(sprite.spriteImageName("brn"), "atlas-train-brn");
assert.equal(sprite.spriteTint("#bd9271"), "#bd9271");
assert.equal(sprite.spriteTint("not-a-color"), sprite.SPRITE_FALLBACK_TINT);
assert.equal(sprite.spriteTint(undefined), sprite.SPRITE_FALLBACK_TINT);
assert.match(sprite.SPRITE_FALLBACK_TINT, /^#[0-9a-f]{6}$/i, "the fallback tint is an authored colour");
assert.deepEqual(sprite.spriteImageSize(), { width: 48, height: 24 }, "2x device pixels for a 24x12 sprite");
assert.deepEqual(sprite.spriteImageSize(3), { width: 72, height: 36 });
assert.equal(sprite.TRAIN_SPRITE_GRID.width / sprite.TRAIN_SPRITE_GRID.height, 2, "the sprite is a 2:1 car body");
assert.equal(sprite.TRAIN_SPRITE_PIXEL_RATIO, 2, "retina sprites stay cheap");

/* --------------------------------------------------------------- raster --- */
const meterW = 48, meterH = 24, meterTotal = meterW * meterH, unit = 2;
function paint(shapes) {
  const grid = { width: meterW, height: meterH, pixels: new Map() };
  const put = (x, y, shape) => {
    if (x < 0 || y < 0 || x >= meterW || y >= meterH) return;
    grid.pixels.set(`${x},${y}`, [shape.fill, Math.round((shape.opacity ?? 1) * 255)]);
  };
  for (const shape of shapes) {
    if (shape.shape === "rect") {
      const x0 = Math.round(meterW / 2 + shape.x * unit), y0 = Math.round(meterH / 2 + shape.y * unit);
      const x1 = Math.round(meterW / 2 + (shape.x + shape.w) * unit), y1 = Math.round(meterH / 2 + (shape.y + shape.h) * unit);
      const r = Math.round(shape.r * unit);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        if (r > 0) {
          const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
          if (Math.hypot(x - cx, y - cy) > r) continue;
        }
        put(x, y, shape);
      }
    } else {
      const cx = Math.round(meterW / 2 + shape.cx * unit), cy = Math.round(meterH / 2 + shape.cy * unit), rr = Math.round(shape.r * unit);
      for (let y = cy - rr; y <= cy + rr; y++) for (let x = cx - rr; x <= cx + rr; x++) if (Math.hypot(x - cx, y - cy) <= rr) put(x, y, shape);
    }
  }
  return grid;
}
const pixels = paint(tinted);
assert.ok(pixels.pixels.size > meterTotal * 0.5 && pixels.pixels.size < meterTotal * 0.95,
  `the sprite reads as a solid car, not a blank frame: coverage ${(pixels.pixels.size / meterTotal * 100).toFixed(1)}%`);
assert.ok(new Set([...pixels.pixels.values()].map(([fill]) => fill)).size >= 8, "the sprite carries its authored palette");
// The route tint must be painted, and it must live on the roof band, not on an edge or the skirt.
const roof = tinted.find((shape) => shape.fill === colorHex);
const tintRows = [...pixels.pixels].filter(([, [fill]]) => fill === colorHex).map(([key]) => Number(key.split(",")[1]));
assert.ok(tintRows.length > 60, `the route stripe is a real band: ${tintRows.length} painted pixels`);
assert.ok(Math.min(...tintRows) >= Math.round(meterH / 2 + roof.y * unit) - 1, "the tint starts at the roof, not on the body");
assert.ok(Math.max(...tintRows) <= Math.round(meterH / 2 + (roof.y + roof.h) * unit), "the tint never paints below the roof band");
// Direction: a warm lamp paints in the nose box, and no warm headlamp sits in the mirrored tail box.
const lamp = tinted.find((shape) => shape.fill === sprite.SPRITE_PALETTE.lamp);
const tail = tinted.find((shape) => shape.fill === sprite.SPRITE_PALETTE.tail);
const box = (shape) => [Math.round(meterW / 2 + shape.cx * unit) - Math.round(shape.r * unit), Math.round(meterH / 2 + shape.cy * unit) - Math.round(shape.r * unit),
  Math.round(meterW / 2 + shape.cx * unit) + Math.round(shape.r * unit), Math.round(meterH / 2 + shape.cy * unit) + Math.round(shape.r * unit)];
const channels = (fill) => [parseInt(fill.slice(1, 3), 16), parseInt(fill.slice(3, 5), 16), parseInt(fill.slice(5, 7), 16)];
const filledIn = (fill, [x0, y0, x1, y1]) => [...pixels.pixels].filter(([key, [painted]]) => {
  const [x, y] = key.split(",").map(Number);
  return painted === fill && x >= x0 && x <= x1 && y >= y0 && y <= y1;
}).length;
assert.ok(filledIn(sprite.SPRITE_PALETTE.lamp, box(lamp)) > 0, "the headlamp paints its warm light at the nose");
assert.equal(filledIn(sprite.SPRITE_PALETTE.lamp, box(tail)), 0, "no warm headlamp light sits in the tail box");
assert.ok(filledIn(sprite.SPRITE_PALETTE.tail, box(tail)) > 0, "the tail marker paints its own dim red at the rear");
const [lampR, lampG, lampB] = channels(sprite.SPRITE_PALETTE.lamp);
const [tailR, tailG, tailB] = channels(sprite.SPRITE_PALETTE.tail);
assert.ok(lampR > tailR && lampG > tailG, `the headlamp is brighter than the tail marker: ${lampR}/${lampG}/${lampB} vs ${tailR}/${tailG}/${tailB}`);
// Tinted and neutral sprites are the same drawing with one band swapped.
const neutralPixels = paint(neutral);
let different = 0;
for (const [key, [fill]] of pixels.pixels) if (neutralPixels.pixels.get(key)?.[0] !== fill) different++;
assert.ok(different > 60, `the route tint must be visible, not an edge artifact: ${different} pixels`);

/* -------------------------------------------------------------- canvas --- */
function recordingContext() {
  const calls = [];
  return Object.assign(Object.create({
    calls,
    beginPath() { calls.push(["beginPath"]); }, closePath() { calls.push(["closePath"]); },
    moveTo(x, y) { calls.push(["moveTo", x, y]); }, lineTo(x, y) { calls.push(["lineTo", x, y]); },
    arcTo(x1, y1, x2, y2, r) { calls.push(["arcTo", x1, y1, x2, y2, r]); },
    fill() { calls.push(["fill", this.fillStyle, this.globalAlpha]); }, stroke() { calls.push(["stroke", this.strokeStyle, this.lineWidth]); },
    save() { calls.push(["save"]); }, restore() { calls.push(["restore"]); },
    translate(x, y) { calls.push(["translate", x, y]); }, scale(sx, sy) { calls.push(["scale", sx, sy]); },
  }), { fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1 });
}
const context = recordingContext();
assert.deepEqual(sprite.drawTrainSprite(context, colorHex), { width: 48, height: 24 });
const fills = context.calls.filter(([op]) => op === "fill");
const strokes = context.calls.filter(([op]) => op === "stroke");
assert.equal(fills.length, tinted.length, "every authored shape is filled by the canvas renderer");
assert.equal(strokes.length, 1, "only the car body carries an outline");
assert.ok(context.calls.some(([op, x, y]) => op === "translate" && x === 24 && y === 12), "the canvas is centred on the sprite origin");
assert.ok(fills.some(([, style]) => style === colorHex), "the canvas renderer paints the route tint");
assert.ok(context.calls.filter(([op]) => op === "arcTo").length >= tinted.length * 4, "rounded corners are drawn as arcs, not skipped");
assert.ok(context.calls.some(([op, , alpha]) => op === "fill" && Math.abs(alpha - 0.4) < 1e-9), "the shadow keeps its authored opacity");

/* ------------------------------------------------------- vector layer --- */
const iconImage = createExpression(["case", ["any", ["!", ["has", "route"]], ["==", ["get", "route"], ""]], sprite.spriteImageName(""), ["concat", "atlas-train-", ["get", "route"]]], "layout.icon-image");
const iconRotate = createExpression(["get", "bearing"], "layout.icon-rotate");
assert.equal(iconImage.result, "success", "the sprite selection expression must validate");
assert.equal(iconRotate.result, "success", "the bearing expression must validate");
assert.equal(iconImage.value.evaluate({ zoom: 16 }, { type: 3, properties: { route: "red" } }), "atlas-train-red");
assert.equal(iconImage.value.evaluate({ zoom: 16 }, { type: 3, properties: {} }), sprite.spriteImageName(""), "trains without a route still resolve a registered image");
assert.equal(iconImage.value.evaluate({ zoom: 16 }, { type: 3, properties: { route: "" } }), sprite.spriteImageName(""), "empty routes explicitly resolve the neutral sprite");
assert.equal(iconRotate.value.evaluate({ zoom: 16 }, { type: 3, properties: { bearing: 45 } }), 45);

assert.match(read("../src/components/atlas/AtlasTrains.tsx"), /<TrainSprite/, "the shared SVG sprite renders the ride train");
assert.match(read("../src/components/atlas/TrainSprite.tsx"), /trainSprite\(/, "the SVG component draws the shared authored shapes");
console.log("train-sprite-check: PASS (authored shapes, raster coverage, canvas renderer, vector expressions, shared geometry)");
