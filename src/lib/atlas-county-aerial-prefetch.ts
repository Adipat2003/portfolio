const IMAGE_SERVER = "https://gis.cookcountyil.gov/imagery/rest/services/CookOrtho2025/ImageServer/exportImage";
const WORLD = 20037508.342789244;
const COVERAGE = { west: -87.96671049596681, east: -87.49463089727116, south: 41.62465422187494, north: 42.04744797812506 };
const MAX_PREFETCHES = 6;

export function countyAerialPrefetchTile(longitude: number, latitude: number, zoom: number) {
	if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || !Number.isFinite(zoom)) return null;
	if (longitude < COVERAGE.west || longitude > COVERAGE.east || latitude < COVERAGE.south || latitude > COVERAGE.north) return null;
	const z = Math.max(9, Math.min(19, Math.round(zoom)));
	const dimension = 2 ** z;
	const x = Math.floor((longitude + 180) / 360 * dimension);
	const latitudeRadians = latitude * Math.PI / 180;
	const y = Math.floor((1 - Math.asinh(Math.tan(latitudeRadians)) / Math.PI) / 2 * dimension);
	const tileExtent = 2 * WORLD / dimension;
	const minX = -WORLD + x * tileExtent;
	const minY = -WORLD + (dimension - y - 1) * tileExtent;
	const bbox = [minX, minY, minX + tileExtent, minY + tileExtent].join(",");
	const key = `${z}/${x}/${y}`;
	return {
		key,
		url: `${IMAGE_SERVER}?bbox=${bbox}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&transparent=true&f=image`,
	};
}

export function createCountyAerialPrefetcher() {
	const requested = new Set<string>();
	let active: HTMLImageElement | null = null;
	let lastRequest = 0;
	return {
		prefetch(longitude: number, latitude: number, zoom: number) {
			if (requested.size >= MAX_PREFETCHES || active || Date.now() - lastRequest < 1000) return;
			const tile = countyAerialPrefetchTile(longitude, latitude, zoom);
			if (!tile || requested.has(tile.key)) return;
			requested.add(tile.key);
			lastRequest = Date.now();
			const image = new Image();
			image.crossOrigin = "anonymous";
			image.fetchPriority = "low";
			image.onload = image.onerror = () => { if (active === image) active = null; };
			active = image;
			image.src = tile.url;
		},
	};
}
