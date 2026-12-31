import meshes from "../../content/atlas-city-meshes.json" with { type: "json" };
import neighborhoods from "../../content/atlas-neighborhoods.json" with { type: "json" };
import coverage from "../../content/chicago-building-coverage.json" with { type: "json" };
import { riverPointFromCoordinate } from "./atlas-geo";

export const CITY_MIN_ZOOM = .012;
export const CITY_DESCENT_ZOOM = .5;
export const CITY_LABEL_ZOOM = .076;
export const CITY_CAPTURE_ZOOM = .027;
export const CITY_OVERVIEW = meshes.overview;
const coverageRing = coverage.geometry.coordinates[0].map(([longitude, latitude]) => riverPointFromCoordinate({ longitude, latitude }));
export const CITY_COVERAGE_BOUNDS = [
	Math.min(...coverageRing.map(([east]) => east)), Math.max(...coverageRing.map(([east]) => east)),
	Math.min(...coverageRing.map(([, south]) => south)), Math.max(...coverageRing.map(([, south]) => south)),
] as const;
export const CITY_MAP_BOUNDS = [
	Math.min(CITY_OVERVIEW.bounds[0], CITY_COVERAGE_BOUNDS[0]), Math.max(CITY_OVERVIEW.bounds[1], CITY_COVERAGE_BOUNDS[1]),
	Math.min(CITY_OVERVIEW.bounds[2], CITY_COVERAGE_BOUNDS[2]), Math.max(CITY_OVERVIEW.bounds[3], CITY_COVERAGE_BOUNDS[3]),
] as const;
// District anchors use CTA stations, the Humboldt and South Shore park landmarks, and the NPS Pullman visitor center.
export const CITY_DESTINATIONS = [
	{ name: "Downtown", point: [0, 0] },
	{ name: "Rogers Park", point: [-2768, -13725] },
	{ name: "Wrigleyville", point: [-1891, -7064] },
	{ name: "Hyde Park", point: [3474, 10051] },
	{ name: "O’Hare", point: [-22776, -9966] },
	{ name: "Midway", point: [-8760, 10900] },
	{ name: "Pullman", point: [1972, 21154] },
	{ name: "South Shore", point: [5797, 12780] },
	{ name: "Austin", point: [-11051, -296] },
	{ name: "Logan Square", point: [-6236, -4971] },
	{ name: "Pilsen", point: [-3042, 2986] },
	{ name: "Albany Park", point: [-6678, -9233] },
	{ name: "Bronzeville", point: [1136, 8395] },
	{ name: "Englewood", point: [-2599, 11766] },
	{ name: "Lincoln Park", point: [-1689, -4498] },
	{ name: "Humboldt Park", point: [-5670, -2308] },
	{ name: "Uptown", point: [-2108, -8962] },
	{ name: "Chinatown", point: [127, 3509] },
	{ name: "West Loop", point: [-1901, 311] },
] as const;
export type CityDestination = typeof CITY_DESTINATIONS[number];

export const CITY_GPU_TILES = 4;
export const CITY_CPU_TILES = 10;
export const CITY_DETAIL_DISTANCE = 5200;
export const CITY_EDGE_MARGIN = 2600;
const downtown = [-1380, 1460, -1470, 1580];
const cityTiles = new Map([...neighborhoods, ...meshes.tiles].map(({ id, bounds }) => [id, bounds]));
const foliageAssets = new Map(meshes.tiles.filter(({ foliage }) => foliage).map(({ id, foliage }) => [id, foliage]));
const pilotIds = new Set(neighborhoods.map(({ id }) => id));
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export function clampCityPoint(east: number, south: number): [number, number] {
	const [west, eastEdge, north, southEdge] = CITY_OVERVIEW.bounds;
	return [clamp(east, west + CITY_EDGE_MARGIN, eastEdge - CITY_EDGE_MARGIN),
		clamp(south, north + CITY_EDGE_MARGIN, southEdge - CITY_EDGE_MARGIN)];
}

export function cityOverviewCenter(): [number, number] {
	const [west, east, north, south] = CITY_MAP_BOUNDS;
	return [(west + east) / 2, (north + south) / 2];
}

function distanceToBounds(x: number, z: number, [west, east, north, south]: number[]) {
	return Math.hypot(x - clamp(x, west, east), z - clamp(z, north, south));
}

const preloadDistance = (distance: number) => clamp(distance * 1.1, 1200, 2600);

export function cityDetailOpacity(id: string, x: number, z: number, distance: number) {
	const bounds = cityTiles.get(id);
	if (!bounds) return 0;
	const preload = preloadDistance(distance);
	const t = clamp((preload - distanceToBounds(x, z, bounds)) / (preload * .5), 0, 1);
	return t * t * (3 - 2 * t);
}

export function nearbyCityDetails(x: number, z: number, distance: number) {
	if (distance >= CITY_DETAIL_DISTANCE) return [];
	const preload = preloadDistance(distance);
	return [...cityTiles].flatMap(([id, bounds]) => {
		const gap = distanceToBounds(x, z, bounds);
		return gap > preload ? [] : [{ id, gap }];
	}).sort((a, b) => a.gap - b.gap).slice(0, CITY_GPU_TILES).map(({ id }) => id);
}

/** A separate small renderer layer preserves every source tree without crowding detail geometry. */
export function cityFoliageAsset(id: string) {
	return foliageAssets.get(id) ?? null;
}

/** The adjacent detail meshes that close the opening downtown seams. */
export function initialCityDetails(x: number, z: number, distance: number) {
	const preload = preloadDistance(distance);
	const inDowntown = distanceToBounds(x, z, downtown) === 0;
	const candidates = [...cityTiles].flatMap(([id, bounds]) => {
		if (inDowntown && !pilotIds.has(id)) return [];
		const gap = distanceToBounds(x, z, bounds);
		return gap > preload ? [] : [{ id, gap, pilot: pilotIds.has(id) }];
	});
	// The two downtown-adjacent pilots close the seams, so they win over a
	// nearer general tile that would leave a visible edge inside the first view.
	return [...new Set([
		...candidates.filter(({ pilot }) => pilot),
		...candidates.filter(({ pilot }) => !pilot),
	].map(({ id }) => id))].slice(0, CITY_GPU_TILES + 2);
}

/** The CPU warm-up queue. Save-Data mode skips bulk decoding. */
export function cityWarmQueue(resident: readonly string[] = [], saveData = false) {
	if (saveData) return [];
	const loaded = new Set(resident);
	return [...cityTiles.keys()].filter((id) => !loaded.has(id)).sort();
}

/** The details a destination needs before the camera leaves the overview. */
export function planCityDestination(point: readonly [number, number], zoom: number) {
	// Destination jumps use the street-scale zoom, so the p80 viewport distance
	// from riverCamera is enough for the plan and keeps this module renderer-free.
	if (zoom <= CITY_MIN_ZOOM * 2.1) return [];
	return nearbyCityDetails(point[0], point[1], zoom < .8 ? 230 / zoom : 740 / zoom);
}
