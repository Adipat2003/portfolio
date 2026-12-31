import { coordinateFromRiverPoint, riverPointFromCoordinate } from "./atlas-geo";
import type { RiverPoint } from "./atlas-geo";
import coverage from "../../content/chicago-building-coverage.json" with { type: "json" };

const IMAGE_SERVER = "https://gis.cookcountyil.gov/imagery/rest/services/CookOrtho2025/ImageServer/exportImage";
const ORIGIN_LON = -87.6325;
const ORIGIN_LAT = 41.8848;
const RADIUS = 6378137;

export type CountyImageryTile = {
	id: string;
	bounds: readonly [west: number, east: number, north: number, south: number];
	url: string;
};

export type CountyImageryParent = {
	id: "chicago-parent";
	bounds: readonly [west: number, east: number, north: number, south: number];
	url: string;
};

function tileX(longitude: number, zoom: number) {
	return Math.floor((longitude + 180) / 360 * 2 ** zoom);
}

function tileY(latitude: number, zoom: number) {
	const radians = latitude * Math.PI / 180;
	return Math.floor((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2 * 2 ** zoom);
}

function longitudeForTile(x: number, zoom: number) {
	return x / 2 ** zoom * 360 - 180;
}

function latitudeForTile(y: number, zoom: number) {
	return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** zoom))) * 180 / Math.PI;
}

function mercator(longitude: number, latitude: number): readonly [number, number] {
	const lat = Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI / 180;
	return [RADIUS * longitude * Math.PI / 180, RADIUS * Math.log(Math.tan(Math.PI / 4 + lat / 2))];
}

/** One low-resolution aerial parent covers the verified city footprint before child tiles load. */
export function countyImageryParent(): CountyImageryParent {
	// Fit the parent to the verified city footprint so transparent County edges
	// never enter the camera frame during the overhead overview.
	const [west, south, east, north] = coverage.bounds;
	const northWest = { longitude: west, latitude: north };
	const southEast = { longitude: east, latitude: south };
	const northWestLocal = riverPointFromCoordinate(northWest);
	const southEastLocal = riverPointFromCoordinate(southEast);
	const [minX, maxY] = mercator(northWest.longitude, northWest.latitude);
	const [maxX, minY] = mercator(southEast.longitude, southEast.latitude);
	const query = new URLSearchParams({
		bbox: [minX, minY, maxX, maxY].join(","),
		bboxSR: "3857",
		imageSR: "3857",
		size: "2048,2560",
		adjustAspectRatio: "false",
		format: "png32",
		transparent: "true",
		f: "image",
	});
	return { id: "chicago-parent", bounds: [northWestLocal[0], southEastLocal[0], northWestLocal[1], southEastLocal[1]], url: `${IMAGE_SERVER}?${query}` };
}

/** A viewport-covering child level, capped at twelve live tiles. */
export function countyImageryTiles(
	center: RiverPoint,
	distance: number,
	visibleBounds?: readonly [west: number, east: number, north: number, south: number],
	highResolution = false,
): CountyImageryTile[] {
	if (distance > 10000) return [];
	const coordinate = coordinateFromRiverPoint(center[0], center[1]);
	let zoom = Math.max(13, Math.min(18, Math.round(17 - Math.log2(Math.max(1, distance) / 750))));
	let minX = 0, maxX = 0, minY = 0, maxY = 0;
	const bounds = visibleBounds ?? [center[0] - distance * .55, center[0] + distance * .55, center[1] - distance * .48, center[1] + distance * .48] as const;
	const topLeft = coordinateFromRiverPoint(bounds[0], bounds[2]);
	const bottomRight = coordinateFromRiverPoint(bounds[1], bounds[3]);
	const updateRange = () => {
		minX = tileX(topLeft.longitude, zoom);
		maxX = tileX(bottomRight.longitude, zoom);
		minY = tileY(topLeft.latitude, zoom);
		maxY = tileY(bottomRight.latitude, zoom);
	};
	updateRange();
	while ((maxX - minX + 1) * (maxY - minY + 1) > 12 && zoom > 8) { zoom -= 1; updateRange(); }
	while ((maxX - minX + 1) * (maxY - minY + 1) < 4 && zoom < 18) { zoom += 1; updateRange(); }
	const tileSize = highResolution && zoom >= 15 ? 768 : 512;
	const tiles: CountyImageryTile[] = [];
	for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
		const west = longitudeForTile(x, zoom), east = longitudeForTile(x + 1, zoom);
		const north = latitudeForTile(y, zoom), south = latitudeForTile(y + 1, zoom);
		const nw = riverPointFromCoordinate({ longitude: west, latitude: north });
		const se = riverPointFromCoordinate({ longitude: east, latitude: south });
		const [minX, maxX] = [nw[0], se[0]].sort((a, b) => a - b);
		const [minZ, maxZ] = [nw[1], se[1]].sort((a, b) => a - b);
		const [minMercatorX, minMercatorY] = mercator(west, south);
		const [maxMercatorX, maxMercatorY] = mercator(east, north);
		const bbox = [minMercatorX, minMercatorY, maxMercatorX, maxMercatorY].join(",");
		const query = new URLSearchParams({ bbox, bboxSR: "3857", imageSR: "3857", size: `${tileSize},${tileSize}`, adjustAspectRatio: "false", format: "png32", transparent: "true", f: "image" });
		tiles.push({ id: `${zoom}/${x}/${y}/${tileSize}`, bounds: [minX, maxX, minZ, maxZ], url: `${IMAGE_SERVER}?${query}` });
	}
	return tiles;
}
