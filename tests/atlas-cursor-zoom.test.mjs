import assert from "node:assert/strict";
import test from "node:test";
import { groundPointAt, measurePinch, panForZoomAnchor } from "../src/lib/atlas-cursor-zoom.ts";

function camera(focal = 1, eye = [0, 10, 0]) {
	return { eye, right: [1, 0, 0], up: [0, 0, 1], back: [0, 1, 0], focal: [focal, focal], shift: 0 };
}

test("off-center zoom keeps the same ground point beneath the cursor", () => {
	const before = camera(1);
	const after = camera(.5);
	const pointBefore = groundPointAt(before, 75, 35, 100, 100);
	const pan = panForZoomAnchor(before, after, [0, 0], 75, 35, 100, 100);
	assert.ok(pan);
	const pointAfter = groundPointAt(after, 75, 35, 100, 100);
	assert.ok(Math.abs(pointAfter[0] + pan[0] - pointBefore[0]) < 1e-9);
	assert.ok(Math.abs(pointAfter[1] + pan[1] - pointBefore[1]) < 1e-9);
});

test("pinch span includes vertical separation", () => {
	assert.equal(measurePinch({ clientX: 100, clientY: 80 }, { clientX: 100, clientY: 180 }).span, 100);
});

test("pinch span includes diagonal separation", () => {
	assert.equal(measurePinch({ clientX: 10, clientY: 20 }, { clientX: 70, clientY: 100 }).span, 100);
});

test("sky, near-horizon and outside-canvas pointers fall back to centered zoom", () => {
	const sky = { ...camera(), back: [0, -1, 0] };
	assert.equal(groundPointAt(sky, 50, 50, 100, 100), null);
	const horizon = {
		...camera(),
		back: [0, Math.SQRT1_2, Math.SQRT1_2],
		up: [0, -Math.SQRT1_2, Math.SQRT1_2],
	};
	assert.equal(groundPointAt(horizon, 50, 100, 100, 100), null);
	assert.equal(panForZoomAnchor(camera(), camera(.5), [4, 9], -1, 50, 100, 100), null);
});
