import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const highlights = await readFile(new URL("../src/content/atlas-highlights.ts", import.meta.url), "utf8");
const renderer = await readFile(new URL("../src/components/atlas/AtlasHighlightMarks.tsx", import.meta.url), "utf8");

test("restaurant selection stays on its address marker without tracing a storefront", () => {
	const records = [...highlights.matchAll(/\{\n    id: "[^"]+",[\s\S]*?\n  \},/g)].map(([record]) => record);
	const restaurants = records.filter((record) => /category: "restaurant"/.test(record));
	assert.equal(restaurants.length, 10);
	assert.ok(restaurants.every((record) => !/selectedMark:/.test(record)));
	assert.match(renderer, /if \(selected === id && record\.category === "restaurant"\) ref\.shape\.style\.opacity = "0"/);
	assert.match(renderer, /ref\.marker\.setAttribute\("transform", `translate\(\$\{anchor\[0\]/);
	assert.match(highlights, /category: "architecture"[\s\S]*?selectedMark: \{ kind: "ring"/);
});
