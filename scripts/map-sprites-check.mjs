import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Same transpileModule loader as map-layers-check.mjs: map-sprites.ts has no
// runtime imports (the train-sprite import is type-only and elided), so any
// require call here is a bug and fails loudly.
const load = (file) => {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(() => { throw new Error(`unexpected runtime import in ${file}`); }, module, module.exports);
  return module.exports;
};

const sprites = load("../src/content/map-sprites.ts");

// Recording canvas stub: no node:canvas here, so a Proxy records every call,
// capturing fillStyle/globalAlpha at each fill() and stroke().
function makeStub() {
  const state = { fillStyle: "#000000", strokeStyle: "#000000", lineWidth: 1, globalAlpha: 1 };
  const fills = [];
  const strokes = [];
  const paths = { beginPath: 0, moveTo: 0, lineTo: 0, arcTo: 0, closePath: 0, save: 0, restore: 0, translate: 0, scale: 0 };
  const ctx = new Proxy(state, {
    get(target, key) {
      if (typeof key === "string" && key in target && typeof target[key] !== "function") return target[key];
      if (key === "fill") return () => fills.push({ style: String(target.fillStyle), alpha: target.globalAlpha });
      if (key === "stroke") return () => strokes.push({ style: String(target.strokeStyle), alpha: target.globalAlpha });
      return () => { if (typeof key === "string" && key in paths) paths[key]++; };
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { ctx, fills, strokes, paths };
}

// (a) The station star is one closed polygon of 12 alternating outer/inner
// vertices whose ratios match the kicker clip-path in globals.css within 1%.
const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const clip = css.match(/clip-path:\s*polygon\(([^)]+)\)/);
assert.ok(clip, "globals.css carries the kicker star clip-path");
const cssPoints = clip[1].trim().split(",").map((pair) => pair.trim().split(/\s+/).map((value) => parseFloat(value)));
assert.equal(cssPoints.length, 12, "CSS star has 12 vertices");
const starShapes = sprites.stationStarShapes("#f25b70");
const starPolygon = starShapes.find((shape) => shape.shape === "polygon");
assert.ok(starPolygon, "station star includes a polygon");
assert.equal(starPolygon.points.length, 12, "star polygon has 12 vertices");
const grid = sprites.MAP_SPRITE_GRID;
for (let i = 0; i < 12; i++) {
  const [x, y] = starPolygon.points[i];
  const ratioX = (x / grid.width) * 100;
  const ratioY = (y / grid.height) * 100;
  assert.ok(Math.abs(ratioX - cssPoints[i][0]) <= 1, `vertex ${i} x ratio ${ratioX} vs CSS ${cssPoints[i][0]}`);
  assert.ok(Math.abs(ratioY - cssPoints[i][1]) <= 1, `vertex ${i} y ratio ${ratioY} vs CSS ${cssPoints[i][1]}`);
  const radius = Math.hypot(x - grid.width / 2, y - grid.height / 2);
  const expected = i % 2 === 0 ? sprites.STAR_OUTER_RADIUS : sprites.STAR_INNER_RADIUS;
  assert.ok(Math.abs(radius - expected) < 1e-9, `vertex ${i} sits on the ${i % 2 === 0 ? "outer" : "inner"} radius`);
}
const starStub = makeStub();
const starSize = sprites.drawMapSprite(starStub.ctx, starShapes, 2);
assert.ok(starStub.paths.closePath >= 1, "star polygon path is closed when drawn");
assert.ok(starStub.fills.length > 0, "star paints fills");
assert.deepEqual(starSize, sprites.mapSpriteImageSize(2), "drawMapSprite returns the buffer size");
assert.equal(sprites.stationStarShapes("not-a-color")[0].fill, sprites.MAP_SPRITE_FALLBACK_TINT, "bad tint falls back");
for (const [label, shapes] of [["food pin", sprites.foodPinShapes("#e0665e")], ["chevron", sprites.chevronShapes("#6fb3ff")]]) {
  const stub = makeStub();
  sprites.drawMapSprite(stub.ctx, shapes, 2);
  assert.ok(stub.fills.length > 0 && stub.paths.closePath >= 1, `${label} draws a closed, filled shape set`);
}
console.log("PASS station star: 12 alternating outer/inner vertices, closed polygon, ratios match the CSS clip-path within 1%");

// (b) Every seasonal pattern is a power-of-two tile of at most 512 px whose
// draw paints non-transparent fills with valid colors on the stub canvas.
assert.deepEqual([...sprites.seasonalPatternNames], ["snow", "petals", "haze", "leaves"]);
const validColor = /^(#[0-9a-f]{6}|rgba?\([^)]*\))$/i;
const patternColors = { primary: "#ffffff", secondary: "#9fbf6a", soft: "#ffd9a0" };
for (const name of sprites.seasonalPatternNames) {
  const spec = sprites.seasonalPatternSpec(name, patternColors);
  assert.ok(Number.isInteger(spec.size) && spec.size > 0 && (spec.size & (spec.size - 1)) === 0, `${name} tile size ${spec.size} is a power of two`);
  assert.ok(spec.size <= 512, `${name} tile size ${spec.size} is at most 512`);
  const stub = makeStub();
  spec.draw(stub.ctx, spec.size, patternColors);
  assert.ok(stub.paths.beginPath > 0, `${name} opens paths`);
  assert.ok(stub.fills.length > 0, `${name} paints fill calls`);
  for (const fill of stub.fills) {
    assert.ok(validColor.test(fill.style), `${name} fill color ${fill.style} is a valid color`);
    assert.ok(fill.alpha > 0, `${name} fill is not fully transparent`);
  }
  assert.ok(stub.fills.length >= 9, `${name} wraps motifs across tile edges for seamless tiling`);
}
assert.throws(() => sprites.seasonalPatternSpec("bogus", patternColors), /unknown seasonal pattern/, "unknown pattern name is rejected");
console.log("PASS seasonal patterns: snow/petals/haze/leaves tiles are power-of-two <= 512 and paint non-transparent fills with valid colors");

// (c) Image names are unique and atlas- prefixed.
const names = [
  sprites.stationStarImageName(),
  sprites.foodPinImageName(),
  sprites.chevronImageName(),
  ...sprites.seasonalPatternNames.map((name) => sprites.patternImageName(name)),
];
for (const name of names) assert.ok(name.startsWith("atlas-"), `${name} is atlas- prefixed`);
assert.equal(new Set(names).size, names.length, "image names are unique");
assert.deepEqual(names, ["atlas-station-star", "atlas-food-pin", "atlas-chevron", "atlas-pattern-snow", "atlas-pattern-petals", "atlas-pattern-haze", "atlas-pattern-leaves"]);
console.log("PASS image names: unique and atlas- prefixed (" + names.join(", ") + ")");

console.log("map-sprites-check: PASS (station star vs CSS clip-path, seasonal pattern tiles, image names)");
