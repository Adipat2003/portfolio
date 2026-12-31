import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";

const metadata = JSON.parse(readFileSync(new URL("../content/atlas-seasonal-geometry.json", import.meta.url), "utf8"));
const packed = gunzipSync(readFileSync(new URL("../public/atlas-river/seasonal-geometry.bin.gz", import.meta.url)));

test("packed seasonal geometry preserves the existing Float32 vertices", () => {
	assert.equal(createHash("sha256").update(packed).digest("hex"), "6fd0504599b61f32ad7d54faad3e4e0728c0c9d4b8e61cece76afe29cf1f0d07");
	assert.ok(readFileSync(new URL("../public/atlas-river/seasonal-geometry.bin.gz", import.meta.url)).byteLength < 120_000);
	let nextOffset = 0;
	for (const item of metadata) {
		assert.equal(item.offset, nextOffset);
		assert.ok(item.vertices > 0 && item.vertices % 3 === 0);
		nextOffset += item.vertices * 8;
	}
	assert.equal(packed.byteLength, nextOffset * Float32Array.BYTES_PER_ELEMENT);
});
