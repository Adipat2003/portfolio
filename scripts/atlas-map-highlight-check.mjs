import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const source = readFileSync(new URL("src/components/atlas/AtlasMapLibreExplore.tsx", root), "utf8");
const highlightRecords = readFileSync(new URL("src/content/atlas-highlights.ts", root), "utf8");
const syntax = ts.createSourceFile("AtlasMapLibreExplore.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declaration = syntax.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === "highlightData");
assert.ok(declaration, "the component keeps a map feature builder for the focused check");
const js = ts.transpileModule(declaration.getText(syntax) + "\nmodule.exports = { highlightData };", { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const module = { exports: {} };
const geoSource = readFileSync(new URL("src/lib/atlas-geo.ts", root), "utf8");
const geoJs = ts.transpileModule(geoSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const geoModule = { exports: {} };
new Function("module", "exports", geoJs)(geoModule, geoModule.exports);
const { coordinateFromRiverPoint } = geoModule.exports;
new Function("coordinateFromRiverPoint", "module", "exports", js)(coordinateFromRiverPoint, module, module.exports);
const { highlightData } = module.exports;
const records = [
	{ id: "architecture", category: "architecture", name: "Architecture", anchor: [120, -80] },
	{ id: "restaurant", category: "restaurant", name: "Restaurant", anchor: [-20, 65] },
	{ id: "seasonal", category: "seasonal", name: "Seasonal", anchor: [0, 0] },
	{ id: "public-space", category: "public-space", name: "Public space", anchor: [240, 310] },
];
const data = highlightData(records, "restaurant");
assert.equal(data.features.length, records.length, "all place categories remain selectable map features");
assert.deepEqual(data.features.filter((feature) => feature.properties.selected).map((feature) => feature.properties.id), ["restaurant"], "only the selected record receives the selected marker");
for (const feature of data.features) {
	const record = records.find((entry) => entry.id === feature.properties.id);
	const coordinate = coordinateFromRiverPoint(...record.anchor);
	assert.deepEqual(feature.geometry.coordinates, [coordinate.longitude, coordinate.latitude], "the marker uses its record's anchor");
}
for (const record of records) {
	const selected = highlightData(records, record.id).features.filter((feature) => feature.properties.selected);
	assert.deepEqual(selected.map((feature) => feature.properties.id), [record.id], `${record.category} selection receives the selected marker`);
}

assert.match(source, /SELECTED_HIGHLIGHT_LAYER[\s\S]*?filter: \["==", \["get", "selected"\], true\]/, "the selected circle only paints the selected point");
assert.match(highlightRecords, /Approximate map location near/, "the selected label does not claim a verified footprint");
assert.doesNotMatch(source, /fill-extrusion-outline/, "selection adds no footprint outline over buildings");
console.log("Atlas map highlight selection checks passed.");
