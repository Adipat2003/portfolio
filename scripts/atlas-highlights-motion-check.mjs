import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const read = (relative) => readFileSync(fileURLToPath(new URL(relative, root)), "utf8");

// The reveal engine lives in the component the scene paints with, so the check
// drives that module itself. Stub only the CSS module import because the data
// URL test harness has no stylesheet loader; the geometry code stays authored.
const componentSource = read("src/components/atlas/AtlasHighlightMarks.tsx").replace(
	/^import styles from "\.\/AtlasHighlightMarks\.module\.css";\s*$/m,
	'const styles = new Proxy({}, { get: (_target, name) => String(name) });',
);
const component = ts.transpileModule(componentSource, {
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
		refs.set(record.id, { group: new PaintSurface(), shape: new PaintSurface(), orbit: new PaintSurface(), hit: new PaintSurface(), marker: new PaintSurface(), label: new PaintSurface(), record });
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
const mean = (values) => values.reduce((total, value) => total + value, 0) / values.length;

let checks = 0;
function ok(name, condition, detail) {
	checks += 1;
	console.log((condition ? "ok   " : "FAIL ") + name + (detail ? " :: " + detail : ""));
	assert.ok(condition, name + (detail ? " :: " + detail : ""));
}

// 1. A selected mark paints its final geometry after its arrival reveal settles.
const arrivalRefs = buildRefs(allHighlights);
const arrivalId = "public-space-wacker-esplanade";
const arrivalFrame = makeFrame(arrivalRefs, cameraAt(0.3), 0.3, arrivalId, null);
marks.updateHighlightShapes(arrivalFrame);
advance(16);
const arrivalStart = strokesOf(shape(arrivalId, arrivalRefs));
ok("the selected public-space boundary starts a reveal on arrival", arrivalStart.length === 1 && arrivalStart[0].length >= 1,
	"strokes " + arrivalStart.length + ", first point " + JSON.stringify(arrivalStart[0]?.[0]));
advance(200);
ok("the reveal advances on the next frame",
	(strokesOf(shape(arrivalId, arrivalRefs))[0]?.length ?? 0) >= arrivalStart[0].length);
for (let step = 0; step < 6; step += 1) advance(200);
const settled = strokesOf(shape(arrivalId, arrivalRefs));
const boundary = record(arrivalId);
ok("the selected public-space boundary settles to its authored ring", settled.length === 1 && settled[0].length === boundary.mark.ring.length + 1,
	"strokes " + settled.length + ", points " + (settled[0]?.length ?? 0) + " over " + (boundary.mark.ring.length + 1));
ok("the selected footprint orbit follows the same grounded geometry",
	arrivalRefs.get(arrivalId).orbit.getAttribute("d") === shape(arrivalId, arrivalRefs));
ok("a settled mark paints at full opacity", opacity(arrivalId, arrivalRefs) === "1",
	"opacity " + opacity(arrivalId, arrivalRefs));
ok("the reveal clock stops when nothing is in flight", frames.length === 0, "queue " + frames.length);
ok("unselected architecture does not paint floating city outlines",
	hidden("building-one-eleven", arrivalRefs) && shape("building-one-eleven", arrivalRefs) === null);

const relatedRefs = buildRefs(allHighlights);
const relatedId = "building-willis-tower";
marks.updateHighlightShapes(makeFrame(relatedRefs, cameraAt(0.5), 0.5, null, relatedId));
ok("a related Willis record paints its anchored setback geometry",
	!hidden(relatedId, relatedRefs) && strokesOf(shape(relatedId, relatedRefs)).length === 3 &&
	relatedRefs.get(relatedId).orbit.getAttribute("d") === shape(relatedId, relatedRefs));

// 2. Willis selection draws only its three authored setback rings at their
//    registry heights. The projected vertices stay on the matched tower.
const willisRegistry = ATLAS_BUILDING_HIGHLIGHT_BY_ID["willis-tower"];
const selectedRefs = buildRefs(allHighlights);
const selectedFrame = makeFrame(selectedRefs, cameraAt(0.5), 0.5, "building-willis-tower", null);
marks.updateHighlightShapes(selectedFrame);
const selectedLabel = selectedRefs.get("building-willis-tower").label;
const willisScreen = project(record("building-willis-tower").anchor, 355);
ok("the selected place label follows its projected mark anchor",
	Math.abs(Number(selectedLabel.getAttribute("x")) - willisScreen[0]) < 0.2 &&
	Math.abs(Number(selectedLabel.getAttribute("y")) - (willisScreen[1] - 12)) < 0.2);
for (let step = 0; step < 8; step += 1) advance(200);
const setbacks = strokesOf(shape("building-willis-tower", selectedRefs));
ok("the selected Willis paints three setback rings without a ground outline", setbacks.length === 3,
	"strokes " + setbacks.length);
ok("the Willis orbit receives the same three grounded setback paths",
	selectedRefs.get("building-willis-tower").orbit.getAttribute("d") === shape("building-willis-tower", selectedRefs));
let verified = 0;
let stacked = true;
for (const ring of willisRegistry.setbacks) {
	const painted = setbacks[willisRegistry.setbacks.indexOf(ring)];
	const expected = [...ring.ring, ring.ring[0]].map((point) => project(point, ring.height));
	if (expected.every((point, index) => Math.abs(point[0] - painted[index][0]) < 0.15 &&
		Math.abs(point[1] - painted[index][1]) < 0.15)) verified += 1;
	const previous = willisRegistry.setbacks[willisRegistry.setbacks.indexOf(ring) - 1];
	if (previous && !(ring.height > previous.height && mean(painted.map((point) => point[1])) < mean(setbacks[willisRegistry.setbacks.indexOf(previous)].map((point) => point[1])))) stacked = false;
	console.log("     ring " + ring.height + "m screen mean v " + mean(painted.map((point) => point[1])).toFixed(1) +
		", vertices " + painted.length + " of " + expected.length);
}
ok("every setback vertex is the registry vertex at its own height", verified === 3, "verified " + verified);
ok("the setback rings stack at their authored heights", stacked);
ok("the pointer target stays the ground footprint",
	strokesOf(selectedRefs.get("building-willis-tower").hit.getAttribute("d")).length === 1);

// 3. Other building records stay out of the river SVG layer. Their selected
//    map treatment belongs to the MapLibre selection beacon, not a projected
//    footprint that can float above unrelated city geometry.
const buildingRecords = allHighlights.filter((entry) => entry.category === "architecture" && entry.id !== "building-willis-tower");
let hiddenBuildings = 0;
const visibleBuildingIds = [];
for (const entry of buildingRecords) {
	const refs = buildRefs(allHighlights);
	marks.updateHighlightShapes(makeFrame(refs, cameraAt(0.3), 0.3, entry.id, null));
	const ref = refs.get(entry.id);
	if (ref.group.getAttribute("hidden") !== null && shape(entry.id, refs) === null) hiddenBuildings += 1;
	else visibleBuildingIds.push(entry.id);
}
ok("non-Willis building selections do not draw floating river-layer outlines", hiddenBuildings === buildingRecords.length,
	"suppressed " + hiddenBuildings + " of " + buildingRecords.length + (visibleBuildingIds.length ? "; visible " + visibleBuildingIds.join(", ") : ""));

// 4. Reduced motion paints the selected public-space boundary immediately.
reduced = true;
const reducedRefs = buildRefs(allHighlights);
const reducedFrame = makeFrame(reducedRefs, cameraAt(0.3), 0.3, arrivalId, null);
marks.updateHighlightShapes(reducedFrame);
const reducedBoundary = strokesOf(shape(arrivalId, reducedRefs));
ok("reduced motion paints the selected boundary immediately",
	reducedBoundary.length === 1 && reducedBoundary[0].length === boundary.mark.ring.length + 1,
	"points " + (reducedBoundary[0]?.length ?? 0));
ok("reduced motion never queues a reveal frame", frames.length === 0, "queue " + frames.length);
const drawnUnderReducedMotion = [...reducedRefs.values()].filter((ref) => ref.group.getAttribute("hidden") === null);
ok("reduced motion paints every drawn mark at full opacity",
	drawnUnderReducedMotion.every((ref) => ref.group.style.opacity === "1"),
	"drawn " + drawnUnderReducedMotion.length);
ok("reduced motion leaves the geometry at its final state",
	strokesOf(shape(arrivalId, reducedRefs)).length === 1 &&
	[...reducedRefs.values()].every((ref) => (ref.shape.getAttribute("d") ?? "").length > 0 ||
		ref.group.getAttribute("hidden") === ""));

console.log("ok atlas highlight motion presets drive the marks: " + checks + " assertions passed");
