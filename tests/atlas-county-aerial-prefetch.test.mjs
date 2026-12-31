import assert from "node:assert/strict";
import test from "node:test";

const { countyAerialPrefetchTile, createCountyAerialPrefetcher } = await import("../src/lib/atlas-county-aerial-prefetch.ts");

test("County aerial prefetch targets one 512 pixel tile at a rounded zoom", () => {
	const tile = countyAerialPrefetchTile(-87.6325, 41.8848, 14.5);
	assert.equal(tile.key, "15/8407/12178");
	assert.match(tile.url, /bbox=-9755810\.794093616,5142683\.263026658,-9754587\.801641053,5143906\.255479221/);
	assert.match(tile.url, /size=512,512&format=png32&transparent=true&f=image$/);
});

test("County aerial prefetch skips invalid and out-of-coverage coordinates", () => {
	assert.equal(countyAerialPrefetchTile(Number.NaN, 41.88, 15), null);
	assert.equal(countyAerialPrefetchTile(-88, 41.88, 15), null);
});

test("prefetch is single-flight and capped at six tiles per map", () => {
	const originalImage = globalThis.Image;
	const originalNow = Date.now;
	const images = [];
	let now = 2000;
	globalThis.Image = class {
		constructor() { images.push(this); }
		set src(value) { this.url = value; }
	};
	Date.now = () => now;
	try {
		const prefetcher = createCountyAerialPrefetcher();
		for (let index = 0; index < 7; index += 1) {
			prefetcher.prefetch(-87.6325 + index * 0.003, 41.8848, 18);
			if (images[index]) images[index].onload();
			now += 1001;
		}
		assert.equal(images.length, 6);
		assert.equal(images[0].crossOrigin, "anonymous");
		assert.equal(images[0].fetchPriority, "low");
	} finally {
		globalThis.Image = originalImage;
		Date.now = originalNow;
	}
});
