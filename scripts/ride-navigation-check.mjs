import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/content/ride-navigation.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new Function("exports", "module", js)(mod.exports, mod);
const { ridePhaseOffset, ridePhaseAtProgress, rideSettleTarget, rideSkipOffset, jumpInstantly, motionEase, springRide, settleEase, RIDE_IDLE_MS, RIDE_SETTLE_MS } = mod.exports;

const remaining60 = Math.pow(1 - motionEase(1000 / 60, false), 60);
const remaining15 = Math.pow(1 - motionEase(1000 / 15, false), 15);
assert.ok(Math.abs(remaining60 - remaining15) < 1e-12, "camera settling must depend on elapsed time, not frame rate");
assert.equal(motionEase(100, true), 1);
assert.equal(motionEase(0, false), 0);
assert.equal(motionEase(-5, false), 0);
assert.equal(motionEase(5000, false), motionEase(100, false), "returning from a suspended tab must not snap the ride camera in one frame");

const initial = { progress: .2, velocity: 0 };
const coarse = springRide(initial, .7, 1000 / 60);
assert.ok(coarse.progress > initial.progress && coarse.progress < .7, "the first frame moves partway toward a coarse wheel target");
const advance = (state, target, frames, elapsed) => {
  for (let frame = 0; frame < frames; frame++) state = springRide(state, target, elapsed);
  return state;
};
assert.ok(Math.abs(advance(initial, .7, 10, 10).progress - advance(initial, .7, 5, 20).progress) < 1e-12);
let moving = advance(initial, .7, 6, 1000 / 60);
for (const target of [.16, .76, .34]) {
  const from = moving.progress;
  for (let frame = 0; frame < 3; frame++) {
    moving = springRide(moving, target, 1000 / 60);
    assert.ok((moving.progress - target) * (from - target) >= 0, "reversal cannot overshoot");
  }
}
assert.deepEqual(advance(moving, .34, 60, 1000 / 60), { progress: .34, velocity: 0 }, "rest is exact, including between stations");

const total = 12 * 844 - 844;
const stops = 8;
assert.equal(ridePhaseOffset({ rideTop: 300, rideHeight: 12 * 844, viewportHeight: 844, target: 1, stopCount: stops }), 300 + total * (.84 / stops));
assert.equal(ridePhaseOffset({ rideTop: 300, rideHeight: 12 * 844, viewportHeight: 844, target: stops, stopCount: stops }), 300 + total * .88, "terminal jumps land inside the reading area");
for (let target = 0; target <= stops; target++) {
  const offset = ridePhaseOffset({ rideTop: 300, rideHeight: 12 * 844, viewportHeight: 844, target, stopCount: stops });
  assert.ok(Math.abs(ridePhaseAtProgress((offset - 300) / total, stops) - target) < 1e-12);
}
assert.equal(ridePhaseAtProgress(.88, stops), stops, "the terminal holds while scrolling through its section");
assert.equal(ridePhaseAtProgress(1, stops), stops + 1);
assert.equal(RIDE_IDLE_MS, 1000, "the idle wait before settling is one second");
assert.equal(RIDE_SETTLE_MS, 450, "scroll and train align over 450 ms");

// The settle sweep is monotonic and symmetric, and reduced motion is exact.
let previous = -1;
for (let step = 0; step <= 20; step++) {
  const value = settleEase(step / 20);
  assert.ok(value > previous && value >= 0 && value <= 1, "the settle curve only moves forward");
  assert.ok(Math.abs(value + settleEase(1 - step / 20) - 1) < 1e-12, "the settle curve is symmetric around its midpoint");
  previous = value;
}
assert.ok(Math.abs(settleEase(0)) === 0 && Math.abs(settleEase(1) - 1) < 1e-12, "the sweep spans the whole target");
assert.ok(Math.abs(settleEase(.5) - .5) < 1e-12, "the sweep eases both ways of the midpoint");

// Settling picks the nearest endpoint of the current leg; an exact tie falls
// to the last travel direction, and the opening and the terminal stay free.
const approach = (phase) => phase / stops * .84;
const phaseAt = (progress) => ridePhaseAtProgress(progress, stops);
assert.equal(rideSettleTarget(phaseAt(approach(1.4)), stops), 1, "a nearby stop is selected looking back");
assert.equal(rideSettleTarget(phaseAt(approach(1.6)), stops), 2, "a nearby stop is selected looking ahead");
assert.equal(rideSettleTarget(phaseAt(approach(1.5)), stops, 1), 2, "an exact tie follows the last forward direction");
assert.equal(rideSettleTarget(phaseAt(approach(1.5)), stops, -1), 1, "an exact tie follows the last backward direction");
assert.equal(rideSettleTarget(phaseAt(approach(.3)), stops), null, "the opening scene stays free");
assert.equal(rideSettleTarget(phaseAt(approach(1)), stops), 1, "a parked stop keeps itself");
assert.equal(rideSettleTarget(phaseAt(approach(stops - .3)), stops), stops, "the terminal can be reached by settling");
assert.equal(rideSettleTarget(phaseAt(.88), stops), null, "the terminal hold does not pull readers back");
assert.equal(rideSettleTarget(phaseAt(1), stops), null, "the ride exit stays free");
assert.equal(rideSkipOffset({ rideTop: 300, rideHeight: 12 * 844 }), 300 + 12 * 844 + 8);
let call;
jumpInstantly(1234, (options) => { call = options; });
assert.deepEqual(call, { top: 1234, behavior: "instant" }, "a stop jump must never inherit smooth scrolling from the page");
console.log("ride-navigation-check: PASS (stable phase positions, skip destination, instant input response)");
