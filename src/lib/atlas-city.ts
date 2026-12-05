import meshes from "../../content/atlas-city-meshes.json" with { type: "json" };
import neighborhoods from "../../content/atlas-neighborhoods.json" with { type: "json" };

export const CITY_MIN_ZOOM = .012;
export const CITY_OVERVIEW = meshes.overview;
export const CITY_DESTINATIONS = [
	{ name: "West Loop", point: [-1901, 311] },
	{ name: "Wrigleyville", point: [-1891, -7064] },
	{ name: "Hyde Park", point: [3474, 10051] },
	{ name: "O’Hare", point: [-22776, -9966] },
] as const;

export const CITY_GPU_TILES = 4;
export const CITY_CPU_TILES = 10;
export const CITY_DETAIL_DISTANCE = 5200;
export const CITY_EDGE_MARGIN = 1800;
const downtown = [-1380, 1460, -1470, 1580];
const cityTiles = new Map([...neighborhoods, ...meshes.tiles].map(({ id, bounds }) => [id, bounds]));
const pilotIds = new Set(neighborhoods.map(({ id }) => id));
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export function clampCityPoint(east: number, south: number): [number, number] {
	const [west, eastEdge, north, southEdge] = CITY_OVERVIEW.bounds;
	return [clamp(east, west + CITY_EDGE_MARGIN, eastEdge - CITY_EDGE_MARGIN),
		clamp(south, north + CITY_EDGE_MARGIN, southEdge - CITY_EDGE_MARGIN)];
}

export function cityOverviewCenter(): [number, number] {
	const [west, east, north, south] = CITY_OVERVIEW.bounds;
	return [(west + east) / 2, (north + south) / 2];
}

function distanceToBounds(x: number, z: number, [west, east, north, south]: number[]) {
	return Math.hypot(x - clamp(x, west, east), z - clamp(z, north, south));
}

const preloadDistance = (distance: number) => clamp(distance * 1.1, 810, 2100);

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
	const inDowntown = distanceToBounds(x, z, downtown) === 0;
	return [...cityTiles].flatMap(([id, bounds]) => {
		if (inDowntown && !pilotIds.has(id)) return [];
		const gap = distanceToBounds(x, z, bounds);
		return gap > preload ? [] : [{ id, gap }];
	}).sort((a, b) => a.gap - b.gap).slice(0, CITY_GPU_TILES).map(({ id }) => id);
}
