import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (relative) => readFileSync(fileURLToPath(new URL(relative, root)), "utf8");
const generator = read("scripts/build-atlas-highlights.py");
const registryGenerator = read("scripts/atlas-building-highlights-match.py");
const highlights = read("src/content/atlas-highlights.ts");
const registry = read("src/content/atlas-building-highlights.ts");
const places = JSON.parse(read("content/public-places.json"));

let checks = 0;
function ok(name, condition, detail) {
	checks += 1;
	console.log((condition ? "ok   " : "FAIL ") + name + (detail ? " :: " + detail : ""));
	assert.ok(condition, name + (detail ? " :: " + detail : ""));
}

/**
 * One authored restaurant record as the generator emits it, so the committed
 * copy and the generator cannot drift apart. The dict bodies use plain double
 * quoted strings, so a keyed capture is exact.
 */
function operatorBlock(key) {
	const start = generator.indexOf('    "' + key + '": dict(');
	assert.notEqual(start, -1, "generator carries the operator " + key);
	const end = generator.indexOf("\n    ),", start);
	assert.notEqual(end, -1, "operator " + key + " closes its dict");
	return generator.slice(start, end);
}

function field(block, name) {
	const match = block.match(new RegExp('(?:^|\\n)\\s+' + name + '="([^"]*)"', "m"));
	assert.ok(match, "operator block carries the field " + name);
	return match[1];
}

// 1. The module templates the generator ships must be the ones the committed
//    file carries, so a regeneration reproduces the file rather than dropping
//    the motion wiring or the disclosure wording.
const headerMatch = generator.match(/HEADER = """([\s\S]*?)"""/);
const typesMatch = generator.match(/TYPES = """([\s\S]*?)"""/);
const archMatch = generator.match(/ARCH = """([\s\S]*?)"""/);
assert.ok(headerMatch && typesMatch && archMatch, "the generator ships its module templates");
ok("the generator header opens the committed module", highlights.startsWith(headerMatch[1]),
	headerMatch[1].split("\n")[0]);
ok("the generator types block is the committed one", highlights.includes(typesMatch[1]));
ok("the generator architecture block is the committed one", highlights.includes(archMatch[1]));
ok("the architecture mapping carries the registry motion preset",
	archMatch[1].includes("motion: building.motion,") &&
	archMatch[1].includes('group: "group" in building ? building.group : undefined,') &&
	archMatch[1].includes('setbacks: "setbacks" in building ? building.setbacks : undefined,'));
ok("the motion preset and its setbacks reach the highlight type",
	typesMatch[1].includes("export type HighlightMotion = AtlasBuildingMotion;") &&
	typesMatch[1].includes("export type HighlightSetback = { height: number; ring: readonly LocalMetres[] };") &&
	typesMatch[1].includes("motion?: HighlightMotion;") &&
	typesMatch[1].includes("setbacks?: readonly HighlightSetback[];"));

// 2. Every restaurant record keeps its sourced copy, and every access line
//    discloses that the mark is an approximate position, not an entrance.
const disclosureMatch = generator.match(/DISCLOSURE = "([^"]*)"/);
assert.ok(disclosureMatch, "the generator names the disclosure sentence");
const disclosure = disclosureMatch[1];
ok("the disclosure sentence is short and carries no entrance claim",
	disclosure.length > 20 && disclosure.includes("approximate") && disclosure.includes("not a verified entrance"),
	disclosure);
for (const place of places.places) {
	const block = operatorBlock(place.id);
	const detail = field(block, "detail");
	const access = field(block, "access");
	ok('the committed detail for ' + place.id + ' is the generated one',
		highlights.includes('    detail: "' + detail + '",'));
	ok('the committed access for ' + place.id + ' discloses the approximate position',
		highlights.includes('    access: "' + access + ' ' + disclosure + '",'));
}
ok("every restaurant access line carries the disclosure",
	(highlights.match(new RegExp(disclosure.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length === places.places.length,
	places.places.length + " records");
ok("the stale Bavette closure text is gone from the copy and the source data",
	!/mid-November|temporary-closure/.test(highlights) &&
	!/mid-November|temporary-closure/.test(JSON.stringify(places)) &&
	!/mid-November|temporary-closure/.test(generator));

// 3. The registry that drives the marks must keep shipping its motion presets,
//    and the registry generator must keep emitting them.
const motionCount = (registry.match(/\n    motion: \{/g) ?? []).length;
const registryEntries = (registry.match(/\n    id: "/g) ?? []).length;
ok("every registry entry carries a motion preset", motionCount === registryEntries,
	motionCount + " presets over " + registryEntries + " entries");
ok("the Willis setbacks ship with the registry", registry.includes("    setbacks: ["));
ok("the grouped presets ship with the registry",
	registry.includes('group: "marina-city"') && registry.includes('group: "wrigley-building"'));
ok("the registry generator emits the group, setback and motion fields",
	registryGenerator.includes('lines.append(\'    group: "%s",\' % spec["group"])') &&
	registryGenerator.includes("lines.append(\"    setbacks: [\")") &&
	registryGenerator.includes('motion = "    motion: { id: %s" % quote(spec["motion"]["id"])'));
ok("the highlight records carry the preset fields through the mapping",
	archMatch[1].includes("motion: building.motion,") &&
	highlights.includes("motion?: HighlightMotion;") &&
	highlights.includes('group: "group" in building ? building.group : undefined,'));

console.log("ok atlas highlights copy and generator templates agree: " + checks + " assertions passed");
