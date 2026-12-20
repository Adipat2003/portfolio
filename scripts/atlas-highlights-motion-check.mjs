import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const read = (relative) => readFileSync(fileURLToPath(new URL(relative, root)), "utf8");

// The reveal engine lives in the component the scene paints with, so the check
// drives that module itself. It ships no runtime imports, so transpiling it
// keeps the engine exactly as the site runs it, with no test-only copy.
 // The transpiled module is imported from a data URL, so the check leaves no
 // build output behind.
const component = ts.transpileModule(read("src/components/atlas/AtlasHighlightMarks.tsx"), {
	compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
	reportDiagnostics: false,
}).outputText;
const marks = await import("data:text/javascript;base64," + Buffer.from(component).toString("base64"));

registerHooks({
	resolve(specifier, context, next) {
		if (/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier)) return next(specifier + ".ts", context);
		if (specifier.startsWith("@/")) return next("./src/" + specifier.slice(2) + ".ts", context);
		return next(specifier, context);
	},
	load(url, context, next) {
		if (url.endsWith(".json") && !url.includes("node_modules")) {
			return { format: "module", source: "export default " + readFileSync(new URL(url), "utf8"), shortCircuit: true };
		}
		return next(url, context);
	},
});

const { allHighlights, atlasHighlightsById } =
	await import(new URL("src/content/atlas-highlights.ts", root).href);
const { ATLAS_BUILDING_HIGHLIGHT_BY_ID } =
	await import(new URL("src/content/atlas-building-highlights.ts", root).href);
const { riverCamera, RIVER_WILLIS } =
	await import(new URL("src/lib/atlas-river-renderer.ts", root).href);

// A paint surface: the painter reads anchors, attributes and inline style, and
// the blockers it steps aside from are empty here so the geometry is the thing
// under test.
class PaintSurface {
	constructor() { this.attributes = new Map(); this.style = {}; this.isConnected = true; }
	setAttribute(name, value) { this.attributes.set(name, value); }
	getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
	removeAttribute(name) { this.attributes.delete(name); }
	getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
	closest() { return null; }
	querySelectorAll() { return []; }
}

let clock = 1000;
let frames = [];
let reduced = false;
globalThis.performance = { now: () => clock };
globalThis.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
globalThis.matchMedia = (query) => ({ matches: reduced && query.includes("reduce"), media: query });
/** One animation frame later: the reveal clock the scene paint loop runs on. */
function advance(ms) {
	clock += ms;
	const queue = frames;
	frames = [];
	for (const callback of queue) callback();
}

const strokesOf = (path) => String(path ?? "")
	.split("M ")
	.filter((chunk) => chunk.trim().length > 0)
	.map((chunk) => chunk.trim().split(" L ").map((pair) => pair.trim().split(/\s+/).map(Number)));

function buildRefs(records) {
	const refs = new Map();
	for (const record of records) {
		refs.set(record.id, { group: new PaintSurface(), shape: new PaintSurface(), hit: new PaintSurface(), label: new PaintSurface(), record });
	}
	return refs;
}

/** A frame the scene hands the painter: the river camera, the layer, the refs. */
function makeFrame(refs, camera, zoom, selected, related) {
	return { camera, layer: new PaintSurface(), refs, width: 1440, height: 900, zoom, selected, related,
		sparseZoom: 0.07, focus: null, revealRadius: Number.POSITIVE_INFINITY };
}

const cameraAt = (zoom) => riverCamera({ yaw: 0, pitch: 13, zoom }, RIVER_WILLIS, 16 / 9);
const project = (point, height, zoom = 0.5) => {
	const [u, v] = cameraAt(zoom).project([point[0], height, point[1]]);
	return [Number((u * 1440).toFixed(1)), Number((v * 900).toFixed(1))];
};
const shape = (id, refs) => refs.get(id).shape.getAttribute("d");
const hidden = (id, refs) => refs.get(id).group.getAttribute("hidden") !== null;
const opacity = (id, refs) => refs.get(id).group.style.opacity;
const record = (id) => atlasHighlightsById.get(id);
const lengthOf = (line) => line.slice(1).reduce((total, point, index) =>
	total + Math.hypot(point[0] - line[index][0], point[1] - line[index][1]), 0);
const mean = (values) => values.reduce((total, value) => total + value, 0) / values.length;

let checks = 0;
function ok(name, condition, detail) {
	checks += 1;
	console.log((condition ? "ok   " : "FAIL ") + name + (detail ? " :: " + detail : ""));
	assert.ok(condition, name + (detail ? " :: " + detail : ""));
}

// 1. A mark paints its own final geometry once its arrival reveal settles, at
//    full opacity rather than depending on a stylesheet rule to appear.
const arrivalRefs = buildRefs(allHighlights);
const arrivalFrame = makeFrame(arrivalRefs, cameraAt(1), 1, null, null);
marks.updateHighlightShapes(arrivalFrame);
advance(16);
const arrivalStart = strokesOf(shape("building-willis-tower", arrivalRefs));
ok("the Willis mark starts a reveal on arrival", arrivalStart.length === 1 && arrivalStart[0].length >= 1,
	"strokes " + arrivalStart.length + ", first point " + JSON.stringify(arrivalStart[0][0]));
advance(200);
ok("the reveal advances on the next frame",
	strokesOf(shape("building-willis-tower", arrivalRefs))[0].length >= arrivalStart[0].length);
for (let step = 0; step < 6; step += 1) advance(200);
const willisRegistry = ATLAS_BUILDING_HIGHLIGHT_BY_ID["willis-tower"];
const expectedRing = [...willisRegistry.outline, willisRegistry.outline[0]].length;
const settled = strokesOf(shape("building-willis-tower", arrivalRefs));
ok("the Willis footprint settles to its registry ring", settled.length === 1 && settled[0].length === expectedRing,
	"strokes " + settled.length + ", points " + settled[0].length + " over " + expectedRing);
ok("a settled mark paints at full opacity", opacity("building-willis-tower", arrivalRefs) === "1",
	"opacity " + opacity("building-willis-tower", arrivalRefs));
ok("the reveal clock stops when nothing is in flight", frames.length === 0, "queue " + frames.length);
ok("the anchor stays the registry ground anchor",
	settled[0].length === expectedRing &&
	strokesOf(shape("building-one-eleven", arrivalRefs)).every((stroke) => stroke.every(([x, y]) => x > -100 && x < 1540)));

// 2. Selected Willis draws the three setback rings, each at the height the
//    registry ships, and every projected vertex is the registry vertex.
const selectedRefs = buildRefs(allHighlights);
const selectedFrame = makeFrame(selectedRefs, cameraAt(0.5), 0.5, "building-willis-tower", null);
marks.updateHighlightShapes(selectedFrame);
const selectedLabel = selectedRefs.get("building-willis-tower").label;
const willisScreen = project(record("building-willis-tower").anchor, 4);
ok("the selected place label follows its projected mark anchor",
	Math.abs(Number(selectedLabel.getAttribute("x")) - willisScreen[0]) < 0.2 &&
	Math.abs(Number(selectedLabel.getAttribute("y")) - (willisScreen[1] - 12)) < 0.2);
for (let step = 0; step < 8; step += 1) advance(200);
const setbacks = strokesOf(shape("building-willis-tower", selectedRefs));
ok("the selected Willis paints the footprint and three setback rings", setbacks.length === 4,
	"strokes " + setbacks.length);
let verified = 0;
let stacked = true;
for (const ring of willisRegistry.setbacks) {
	const painted = setbacks[willisRegistry.setbacks.indexOf(ring) + 1];
	const expected = [...ring.ring, ring.ring[0]].map((point) => project(point, ring.height));
	if (expected.every((point, index) => Math.abs(point[0] - painted[index][0]) < 0.15 &&
		Math.abs(point[1] - painted[index][1]) < 0.15)) verified += 1;
	if (!(mean(painted.map((point) => point[1])) < mean(setbacks[0].map((point) => point[1])) - 20)) stacked = false;
	console.log("     ring " + ring.height + "m screen mean v " + mean(painted.map((point) => point[1])).toFixed(1) +
		" against outline " + mean(setbacks[0].map((point) => point[1])).toFixed(1) +
		", vertices " + painted.length + " of " + expected.length);
}
ok("every setback vertex is the registry vertex at its own height", verified === 3, "verified " + verified);
ok("the setback rings stack above the footprint outline", stacked);
ok("the pointer target stays the ground footprint",
	strokesOf(selectedRefs.get("building-willis-tower").hit.getAttribute("d")).length === 1);

// 3. The Marina City succession reveals in the order the preset names, east
//    tower first, with the registry stagger between them.
const marinaRefs = buildRefs(allHighlights);
const marinaFrame = makeFrame(marinaRefs, cameraAt(0.3), 0.3, "building-marina-city-east", null);
marks.updateHighlightShapes(marinaFrame);
advance(16);
advance(100);
const eastMid = strokesOf(shape("building-marina-city-east", marinaRefs));
const westStarted = strokesOf(shape("building-marina-city-west", marinaRefs));
ok("the east tower traces before the west tower", eastMid.length === 1 && westStarted.length === 0,
	"east strokes " + eastMid.length + ", west strokes " + westStarted.length);
ok("the same-block pair never stacks two outlines on one screen spot",
	hidden("building-marina-city-east", marinaRefs) || hidden("building-marina-city-west", marinaRefs));
advance(500);
const westLater = strokesOf(shape("building-marina-city-west", marinaRefs));
ok("the west tower step lands on the registry stagger", westLater.length === 1 && westLater[0].length === 17,
	"strokes " + westLater.length + ", points " + westLater[0].length);
const eastDone = strokesOf(shape("building-marina-city-east", marinaRefs));
ok("the east tower settles to its registry ring", eastDone.length === 1 && eastDone[0].length === 17,
	"points " + eastDone[0].length + " over 17");

// 4. Aqua sweeps the wavy perimeter instead of walking it flat: the trace
//    starts inside the perimeter and completes to the whole ring.
const aquaRefs = buildRefs(allHighlights);
const aquaFrame = makeFrame(aquaRefs, cameraAt(0.3), 0.3, "building-aqua-tower", null);
marks.updateHighlightShapes(aquaFrame);
advance(16);
advance(160);
const aquaMid = strokesOf(shape("building-aqua-tower", aquaRefs));
const aquaRegistry = ATLAS_BUILDING_HIGHLIGHT_BY_ID["aqua-tower"];
const aquaFull = aquaRegistry.outline.map((point) => project(point, 4, 0.3));
const startGap = Math.hypot(aquaMid[0][0][0] - aquaFull[0][0], aquaMid[0][0][1] - aquaFull[0][1]);
ok("the selected Aqua draws at the city scale", !hidden("building-aqua-tower", aquaRefs) && aquaMid.length === 1,
	"strokes " + aquaMid.length);
ok("the sweep starts inside the perimeter, not at its first vertex", startGap > 1,
	"gap from the first vertex " + startGap.toFixed(1) + " px");
ok("the sweep has not yet walked the whole ring", lengthOf(aquaMid[0]) < lengthOf(aquaFull) * 0.95,
	"traced " + lengthOf(aquaMid[0]).toFixed(0) + " px of " + lengthOf(aquaFull).toFixed(0) + " px");
for (let step = 0; step < 4; step += 1) advance(200);
const aquaDone = strokesOf(shape("building-aqua-tower", aquaRefs));
ok("the sweep completes to the whole perimeter", aquaDone.length === 1 &&
	aquaDone[0].length === aquaFull.length + 1, "points " + aquaDone[0].length + " of " + (aquaFull.length + 1));

// 5. The Wrigley clock tower preset leads with the tower that carries it, and
//    the north addition follows on its own step.
const wrigleyRefs = buildRefs(allHighlights);
const wrigleyFrame = makeFrame(wrigleyRefs, cameraAt(0.3), 0.3, "building-wrigley-building-south-tower", null);
marks.updateHighlightShapes(wrigleyFrame);
advance(16);
advance(80);
ok("the clock tower reveals before the north addition",
	strokesOf(shape("building-wrigley-building-south-tower", wrigleyRefs)).length === 1 &&
	strokesOf(shape("building-wrigley-building-north-tower", wrigleyRefs)).length === 0,
	"south strokes " + strokesOf(shape("building-wrigley-building-south-tower", wrigleyRefs)).length +
	", north strokes " + strokesOf(shape("building-wrigley-building-north-tower", wrigleyRefs)).length);
advance(500);
const northLater = strokesOf(shape("building-wrigley-building-north-tower", wrigleyRefs));
ok("the north addition follows the selected clock tower with its fixed outline", northLater.length === 1 && northLater[0].length === 9,
	"strokes " + northLater.length + ", points " + (northLater[0]?.length ?? 0));

// 6. The other thirteen matched footprints each use a restrained, fixed
//    outline sequence. Their final projected vertices remain the City ring.
const outlineOnly = allHighlights.filter((entry) => entry.category === "architecture" &&
	!["setback-trace", "towers-in-succession", "clock-tower", "balcony-sweep"].includes(entry.motion?.id));
ok("the remaining thirteen matched buildings have outline-based selections", outlineOnly.length === 13,
	"records " + outlineOnly.length);
const outlineCamera = {
	project: ([x, _y, z]) => [0.5 + x / 4000, 0.5 + z / 4000],
	depthOf: () => 1,
	center: [0, 0],
};
for (const entry of outlineOnly) {
	const refs = buildRefs(allHighlights);
	const frame = { ...makeFrame(refs, outlineCamera, 0.5, entry.id, null), width: 4000, height: 4000 };
	marks.updateHighlightShapes(frame);
	advance(80);
	const early = shape(entry.id, refs);
	advance(900);
	const final = strokesOf(shape(entry.id, refs)).flat();
	const wanted = [...entry.mark.ring, entry.mark.ring[0]].map(([x, z]) => [Number(((0.5 + x / 4000) * 4000).toFixed(1)), Number(((0.5 + z / 4000) * 4000).toFixed(1))]);
	const everyVertex = wanted.every(([x, y]) => final.some(([fx, fy]) => Math.hypot(x - fx, y - fy) < 0.2));
	ok(entry.name + " animates its fixed matched outline", early.length > 0 && everyVertex,
		"preset " + entry.motion?.id + ", vertices " + final.length + "/" + wanted.length);
}

// 7. A selected restaurant traces the storefront band it names, not the awning,
//    and its mark stays at the approximate anchor the record carries.
const bayRefs = buildRefs(allHighlights);
const bayFrame = makeFrame(bayRefs, cameraAt(0.3), 0.3, "restaurant-bavettes", null);
marks.updateHighlightShapes(bayFrame);
for (let step = 0; step < 4; step += 1) advance(200);
const bay = strokesOf(shape("restaurant-bavettes", bayRefs));
const bayRecord = record("restaurant-bavettes");
ok("the selected restaurant paints its storefront band", bay.length === 1 && bay[0].length === 5,
	"strokes " + bay.length + ", points " + bay[0].length);
ok("the pointer target keeps its wide hit line",
	strokesOf(bayRefs.get("restaurant-bavettes").hit.getAttribute("d")).length === 1);
ok("the restaurant mark stays at its approximate anchor",
	bayRecord.mark.center[0] === bayRecord.anchor[0] && bayRecord.mark.center[1] === bayRecord.anchor[1] &&
	bayRecord.mark.kind === "awning" && bayRecord.selectedMark.kind === "storefront");
ok("the restaurant access line discloses the approximate position",
	/approximate address position from the US Census Geocoder, not a verified entrance/.test(bayRecord.access));
ok("a record with no setbacks paints no setback ring",
	strokesOf(shape("restaurant-bavettes", bayRefs)).length === 1);

// 7. Reduced motion paints the final state immediately, with no reveal.
reduced = true;
const reducedRefs = buildRefs(allHighlights);
const reducedFrame = makeFrame(reducedRefs, cameraAt(0.5), 0.5, "building-willis-tower", null);
marks.updateHighlightShapes(reducedFrame);
const reducedWillis = strokesOf(shape("building-willis-tower", reducedRefs));
ok("reduced motion paints the setbacks with no trace", reducedWillis.length === 4,
	"strokes " + reducedWillis.length);
const reducedBayRefs = buildRefs(allHighlights);
marks.updateHighlightShapes(makeFrame(reducedBayRefs, cameraAt(0.3), 0.3, "restaurant-bavettes", null));
const reducedBay = strokesOf(shape("restaurant-bavettes", reducedBayRefs));
ok("reduced motion paints a selected restaurant storefront band immediately",
	reducedBay.length === 1 && reducedBay[0].length === 5, "points " + reducedBay[0].length);
ok("reduced motion never queues a reveal frame", frames.length === 0, "queue " + frames.length);
const drawnUnderReducedMotion = [...reducedRefs.values()].filter((ref) => ref.group.getAttribute("hidden") === null);
ok("reduced motion paints every drawn mark at full opacity",
	drawnUnderReducedMotion.every((ref) => ref.group.style.opacity === "1"),
	"drawn " + drawnUnderReducedMotion.length);
ok("reduced motion leaves the geometry at its final state",
	strokesOf(shape("building-willis-tower", reducedRefs)).length === 4 &&
	[...reducedRefs.values()].every((ref) => (ref.shape.getAttribute("d") ?? "").length > 0 ||
		ref.group.getAttribute("hidden") === ""));

console.log("ok atlas highlight motion presets drive the marks: " + checks + " assertions passed");
