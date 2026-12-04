import type { RailNetwork, Point } from "./cta-geometry";
import type { FeatureCollection, LineString, Point as GeoPoint } from "geojson";
import type { ExpressionSpecification, FillExtrusionLayerSpecification, GeoJSONSourceSpecification, LightSpecification, Map as NativeMap, SkySpecification, StyleSpecification } from "maplibre-gl";
import { applyStyleTheme, mapThemeFor, type MapTheme, type ParkPattern, type SeasonName } from "./map-theme";
import { riverDyeActive } from "./season";
import { chevronImageName, chevronShapes, drawMapSprite, foodPinImageName, foodPinShapes, MAP_SPRITE_PIXEL_RATIO, mapSpriteImageSize, patternImageName, seasonalPatternSpec, stationStarImageName, stationStarShapes, type SeasonalPatternName, type SpriteShape } from "./map-sprites";

// Re-exported in the lazy `export from` form so the plain-Node check loaders,
// which resolve every import except ./cta-geometry to null, still load this
// module; the getters only fire where a real DOM theme exists.
export { applyStyleTheme, mapThemeFor } from "./map-theme";
export type { MapTheme, ParkPattern, SeasonName } from "./map-theme";
export { riverDyeActive } from "./season";
export { chevronImageName, chevronShapes, drawMapSprite, foodPinImageName, foodPinShapes, MAP_SPRITE_PIXEL_RATIO, mapSpriteImageSize, patternImageName, seasonalPatternSpec, stationStarImageName, stationStarShapes } from "./map-sprites";
export type { SeasonalPatternName, SpriteShape } from "./map-sprites";

export type MapBox = [number, number, number, number];
export type MapMode = "2d" | "3d";
export const DEFAULT_MAP_STYLE = "https://tiles.openfreemap.org/styles/dark";

/** Invert the local CTA equirectangular data, then let the engine project Mercator. */
export function coordinateFromPoint(point: number[], projection: RailNetwork["projection"]): Point {
	const { origin, radius, metresPerUnit } = projection;
	return [origin[1] + point[0] * metresPerUnit / (radius * Math.cos(origin[0] * Math.PI / 180)) * 180 / Math.PI,
		origin[0] - point[1] * metresPerUnit / radius * 180 / Math.PI];
}

export function boundsFromBox([x, y, width, height]: MapBox, projection: RailNetwork["projection"]): [Point, Point] {
	return [coordinateFromPoint([x, y + height], projection), coordinateFromPoint([x + width, y], projection)];
}

export function networkGeoJSON(network: RailNetwork, colors: Record<string, string>) {
	const routes: FeatureCollection<LineString> = { type: "FeatureCollection", features: network.routes.flatMap((route) => route.shapes.map((shape) => ({
		type: "Feature" as const, properties: { route: route.id, color: colors[route.id] ?? route.color },
		geometry: { type: "LineString" as const, coordinates: shape.points.map((point) => coordinateFromPoint(point, network.projection)) },
	}))) };
	const stations: FeatureCollection<GeoPoint> = { type: "FeatureCollection", features: network.stations.map((station) => ({
		type: "Feature", properties: { id: station.id, name: station.name, routes: station.routes.join(",") },
		geometry: { type: "Point", coordinates: coordinateFromPoint(station.point, network.projection) },
	})) };
	return { routes, stations };
}

export function placeSource(items: { id: string; point: Point }[], projection: RailNetwork["projection"]): GeoJSONSourceSpecification & { data: FeatureCollection<GeoPoint> } {
	return {
		type: "geojson", cluster: true, clusterRadius: 42, clusterMaxZoom: 18, maxzoom: 20,
		data: { type: "FeatureCollection", features: items.map((item) => ({
			type: "Feature", properties: { id: item.id },
			geometry: { type: "Point", coordinates: coordinateFromPoint(item.point, projection) },
		})) },
	};
}

export function modeCamera(mode: MapMode, reducedMotion: boolean) {
	return { pitch: mode === "3d" ? 55 : 0, bearing: 0, duration: reducedMotion ? 0 : 420 };
}

export function mapStyleURL(value?: string): string {
	try { const url = new URL(value ?? DEFAULT_MAP_STYLE); return url.protocol === "https:" ? url.href : DEFAULT_MAP_STYLE; }
	catch { return DEFAULT_MAP_STYLE; }
}

/** Tile/source failures and network-backed sprite/glyph errors need not destroy a usable map. */
export function isRecoverableMapError(event: { sourceId?: unknown; tile?: unknown; error?: { name?: string; message?: string; url?: unknown } }): boolean {
	if (event.tile || typeof event.sourceId === "string" || typeof event.error?.url === "string") return true;
	// The root style JSON is parsed before construction; later JSON parse failures are resources.
	if (event.error?.name === "SyntaxError") return true;
	return /failed to fetch|networkerror|network request|source image could not be decoded|(?:load|loading|decode)[^\n]*(?:sprite|glyph)|(?:sprite|glyph)[^\n]*(?:load|loading|decode)/i.test(event.error?.message ?? "");
}

/** Resolve resources before passing a fetched style object to MapLibre, which has no base URL. */
export function normalizeStyleResources(input: StyleSpecification, responseURL: string): StyleSpecification {
	const resource = (value: string) => {
		const url = new URL(value, responseURL);
		if (url.protocol !== "https:" || url.username || url.password) throw new Error("Style resources require HTTPS without credentials");
		// URL encodes braces; MapLibre must still receive its literal substitution tokens.
		return url.href.replace(/%7B/gi, "{").replace(/%7D/gi, "}");
	};
	const style = structuredClone(input);
	if (style.glyphs) style.glyphs = resource(style.glyphs);
	if (typeof style.sprite === "string") style.sprite = resource(style.sprite);
	else if (style.sprite) style.sprite = style.sprite.map((sprite) => ({ ...sprite, url: resource(sprite.url) }));
	for (const source of Object.values(style.sources)) {
		if ("url" in source && typeof source.url === "string") source.url = resource(source.url);
		if ("tiles" in source && source.tiles) source.tiles = source.tiles.map(resource);
		if (source.type === "geojson" && typeof source.data === "string") source.data = resource(source.data);
		if (source.type === "video") source.urls = source.urls.map(resource);
	}
	return style;
}

/** OpenMapTiles derives render_height from height, levels * 3.66, or a 5 m default, rounded up.
 * A positive value is not proof of a surveyed height. Absent values stay at zero. */
export function buildingLayer(style: StyleSpecification): FillExtrusionLayerSpecification | null {
	const footprint = style.layers.find((layer) => "source-layer" in layer && layer["source-layer"] === "building" && "source" in layer && style.sources[layer.source]?.type === "vector");
	if (!footprint || !("source" in footprint)) return null;
	return {
		id: "atlas-buildings", type: "fill-extrusion", source: footprint.source, "source-layer": "building", minzoom: 14,
		filter: ["all", ["!=", ["to-string", ["get", "hide_3d"]], "true"], ["has", "render_height"], [">", ["to-number", ["get", "render_height"], 0], 0]],
		layout: { visibility: "none" },
		paint: {
			"fill-extrusion-color": "#59788a", "fill-extrusion-opacity": .72,
			"fill-extrusion-height": ["max", 0, ["to-number", ["get", "render_height"], 0]],
			"fill-extrusion-base": ["max", 0, ["to-number", ["get", "render_min_height"], 0]],
		},
	};
}

/* --------------------------------------------------------- seasonal theme */

const SEASON_NAMES: readonly string[] = ["winter", "spring", "summer", "fall"];
const NEUTRAL_THEME_INPUT = {
	accent: "#8fb6cf",
	sky: ["#0b111c", "#16283a", "#2b4a63"] as [string, string, string],
	lights: "#ffd890",
};

/** Park pattern tokens map onto the four authored pattern tiles. */
const PARK_TILES: Record<NonNullable<ParkPattern>, SeasonalPatternName> = { snow: "snow", leaf: "petals", shimmer: "haze", litter: "leaves" };

export function parkPatternTile(pattern: ParkPattern): SeasonalPatternName | null {
	return pattern ? PARK_TILES[pattern] : null;
}

/**
 * Reads the season theme from the document root the layout and SeasonSync
 * maintain: data-season plus the --accent, --atlas-sky-1..3 and --atlas-lights
 * variables, the Chicago local hour, and the river dye window.
 */
export function readSeasonTheme(): MapTheme {
	const root = document.documentElement;
	const raw = root.dataset.season ?? "";
	const season: SeasonName = SEASON_NAMES.includes(raw) ? (raw as SeasonName) : "winter";
	const styles = typeof getComputedStyle === "function" ? getComputedStyle(root) : null;
	const cssVar = (name: string, fallback: string) => {
		const value = styles?.getPropertyValue(name)?.trim();
		return value ? value : fallback;
	};
	const hourPart = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" })
		.formatToParts(new Date()).find((part) => part.type === "hour")?.value ?? "0";
	const hour = Math.min(23, Math.max(0, Number(hourPart) || 0));
	return mapThemeFor({
		season,
		accent: cssVar("--accent", NEUTRAL_THEME_INPUT.accent),
		sky: [cssVar("--atlas-sky-1", NEUTRAL_THEME_INPUT.sky[0]), cssVar("--atlas-sky-2", NEUTRAL_THEME_INPUT.sky[1]), cssVar("--atlas-sky-3", NEUTRAL_THEME_INPUT.sky[2])],
		lights: cssVar("--atlas-lights", NEUTRAL_THEME_INPUT.lights),
		dyeActive: riverDyeActive(new Date()),
		hour,
	});
}

/** Themed copy of the fetched style; park fill-pattern points at a registered tile image name. */
export function themedMapStyle(style: StyleSpecification, theme: MapTheme | null): StyleSpecification {
	if (!theme) return style;
	const next = applyStyleTheme(style, theme);
	const tile = parkPatternTile(theme.parkPattern);
	if (tile) {
		for (const layer of next.layers) {
			if ((layer.id === "landuse_park" || layer.id === "landcover_wood") && "paint" in layer && layer.paint) {
				(layer.paint as Record<string, unknown>)["fill-pattern"] = patternImageName(tile);
			}
		}
	}
	return next;
}

/** Icon zoom ramp shared by the station star and food pin symbol layers. */
export const ICON_SIZE_ZOOM: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 8, 0.3, 12, 0.55, 15, 0.8, 20, 1.15];

/** Register (or re-register, tinted) the authored sprite and pattern images. */
export function registerThemeImages(engine: NativeMap, theme: MapTheme): void {
	const size = mapSpriteImageSize(MAP_SPRITE_PIXEL_RATIO);
	const iconBuffer = (shapes: SpriteShape[]) => {
		const canvas = document.createElement("canvas");
		canvas.width = size.width; canvas.height = size.height;
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Map sprite canvas unavailable");
		drawMapSprite(context, shapes, MAP_SPRITE_PIXEL_RATIO);
		return context.getImageData(0, 0, size.width, size.height);
	};
	const put = (id: string, image: ImageData) => {
		if (typeof engine.hasImage === "function" && engine.hasImage(id)) engine.removeImage(id);
		engine.addImage(id, image, { pixelRatio: MAP_SPRITE_PIXEL_RATIO });
	};
	put(stationStarImageName(), iconBuffer(stationStarShapes(theme.stationCore)));
	put(foodPinImageName(), iconBuffer(foodPinShapes(theme.food)));
	put(chevronImageName(), iconBuffer(chevronShapes(theme.stationCore)));
	const colors = { primary: theme.stationRing, secondary: theme.stationCore, soft: theme.waterEdge };
	const tiles = new Set<SeasonalPatternName>([theme.overlay]);
	const parkTile = parkPatternTile(theme.parkPattern);
	if (parkTile) tiles.add(parkTile);
	for (const name of tiles) {
		const spec = seasonalPatternSpec(name, colors);
		const pixels = spec.size * MAP_SPRITE_PIXEL_RATIO;
		const canvas = document.createElement("canvas");
		canvas.width = pixels; canvas.height = pixels;
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Map pattern canvas unavailable");
		context.scale(MAP_SPRITE_PIXEL_RATIO, MAP_SPRITE_PIXEL_RATIO);
		spec.draw(context, spec.size, colors);
		put(patternImageName(name), context.getImageData(0, 0, pixels, pixels));
	}
}

/** Layer id, paint property, value triples for one theme. */
export function themeLayerPaints(theme: MapTheme): Array<[string, string, unknown]> {
	return [
		["background", "background-color", theme.background],
		["water", "fill-color", theme.water],
		["waterway", "line-color", theme.waterway],
		["land", "fill-color", theme.land],
		["landuse_park", "fill-color", theme.park],
		["landcover_wood", "fill-color", theme.park],
		["landuse_residential", "fill-color", theme.residential],
		["building", "fill-color", theme.buildingFill],
		["building", "fill-outline-color", theme.buildingOutline],
		["highway_minor", "line-color", theme.roadMinor],
		["highway_major_inner", "line-color", theme.roadMajor],
		["highway_major_casing", "line-color", theme.roadCasing],
		["highway_motorway_inner", "line-color", theme.roadGlow],
		["atlas-buildings", "fill-extrusion-color", ["interpolate", ["linear"], ["fill-extrusion-height"], 0, theme.buildingEdge3d, 120, theme.buildingTop]],
		["atlas-buildings", "fill-extrusion-opacity", 0.8],
		["atlas-buildings", "fill-extrusion-vertical-gradient", true],
		["atlas-route-casing", "line-color", theme.roadCasing],
		["atlas-route-glow", "line-color", theme.roadGlow],
		["atlas-route-glow", "line-opacity", theme.routeGlowOpacity],
		["atlas-station-selected", "circle-color", theme.stationSelected],
		["atlas-station-selected", "circle-stroke-color", theme.stationSelected],
	];
}

/**
 * Applies a theme to a live engine without rebuilding the map: known provider
 * and atlas layer paints, root sky and light, tinted sprites, and the park
 * pattern. Missing layers are skipped without error.
 */
export function applyThemeToMap(engine: NativeMap, theme: MapTheme): void {
	for (const [id, property, value] of themeLayerPaints(theme)) {
		if (engine.getLayer(id)) engine.setPaintProperty(id, property as never, value as never);
	}
	const layers = engine.getStyle()?.layers ?? [];
	for (const layer of layers) {
		const id = layer.id;
		const paint = (name: string, value: unknown) => { if (engine.getLayer(id)) engine.setPaintProperty(id, name as never, value as never); };
		if (id.startsWith("place_")) { paint("text-color", theme.label); paint("text-halo-color", theme.halo); }
		else if (id === "water_name") { paint("text-color", theme.waterEdge); paint("text-halo-color", theme.halo); }
		else if (id === "highway_name_other") { paint("text-color", theme.label); paint("text-halo-color", theme.halo); }
		else if (id.startsWith("boundary_")) paint("line-color", theme.roadCasing);
	}
	engine.setSky({ ...theme.sky } as SkySpecification);
	engine.setLight({ ...theme.light } as LightSpecification);
	registerThemeImages(engine, theme);
	const tile = parkPatternTile(theme.parkPattern);
	for (const id of ["landuse_park", "landcover_wood"]) {
		if (tile && engine.getLayer(id)) engine.setPaintProperty(id, "fill-pattern", patternImageName(tile));
	}
	if (engine.getLayer("atlas-park-pattern")) {
		if (tile) {
			engine.setPaintProperty("atlas-park-pattern", "fill-pattern", patternImageName(tile));
			engine.setLayoutProperty("atlas-park-pattern", "visibility", "visible");
		} else {
			engine.setLayoutProperty("atlas-park-pattern", "visibility", "none");
		}
	}
	for (const id of ["atlas-station", "atlas-place", "atlas-place-cluster"]) {
		if (engine.getLayer(id)) engine.setPaintProperty(id, "icon-halo-color", theme.halo);
	}
}
