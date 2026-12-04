/**
 * Seasonal map theme engine for the Atlas vector map.
 *
 * mapThemeFor derives every map token from the season palette (accent, sky,
 * lights come from content/seasons.json via season.ts), the river dye window,
 * and the Chicago local hour. The hour only shifts sky and light within the
 * season; it never changes the surface palette. applyStyleTheme returns a new
 * StyleSpecification and never mutates its input, so a caller can keep the
 * fetched base style pristine and re-theme on every season change.
 *
 * No runtime imports: the maplibre-gl import is type-only, so plain-Node
 * checks load this module with ts.transpileModule (see
 * scripts/map-theme-check.mjs).
 */
import type { StyleSpecification } from "maplibre-gl";

export type SeasonName = "winter" | "spring" | "summer" | "fall";
export type ParkPattern = "snow" | "leaf" | "shimmer" | "litter" | null;
export type Overlay = "snow" | "petals" | "haze" | "leaves";

export type MapSky = {
  "sky-color": string;
  "sky-horizon-blend": number;
  "horizon-color": string;
  "horizon-fog-blend": number;
  "fog-color": string;
  "fog-ground-blend": number;
};

export type MapLight = {
  anchor: "map" | "viewport";
  color: string;
  intensity: number;
  position: [number, number, number];
};

export type MapThemeArgs = {
  season: SeasonName;
  accent: string;
  sky: [string, string, string];
  lights: string;
  dyeActive: boolean;
  /** Chicago local hour, 0-23. Only shifts sky and light, never surfaces. */
  hour: number;
};

export type MapTheme = {
  season: SeasonName;
  dyeActive: boolean;
  background: string;
  water: string;
  waterway: string;
  waterEdge: string;
  land: string;
  residential: string;
  park: string;
  parkPattern: ParkPattern;
  roadMinor: string;
  roadMajor: string;
  roadCasing: string;
  roadGlow: string;
  label: string;
  halo: string;
  buildingFill: string;
  buildingOutline: string;
  buildingTop: string;
  buildingEdge3d: string;
  routeGlowOpacity: number;
  stationCore: string;
  stationRing: string;
  stationSelected: string;
  food: string;
  trainGlow: string;
  sky: MapSky;
  light: MapLight;
  overlay: Overlay;
};

/** The river turns dye green only in spring, during the Mar 14-20 window. */
const DYE_WATERWAY = "#2fbf5a";

type SurfaceTokens = Pick<
  MapTheme,
  | "background" | "water" | "waterway" | "waterEdge" | "land" | "residential"
  | "park" | "parkPattern" | "roadMinor" | "roadMajor" | "roadCasing" | "roadGlow"
  | "buildingFill" | "buildingOutline" | "buildingTop" | "buildingEdge3d" | "overlay"
>;

/**
 * Seasonal surface signatures. Winter: icy blue water, snow pattern on parks,
 * frost-blue building outlines. Spring: green parks with leaf pattern. Summer:
 * bright cyan water, shimmer pattern, amber road glow. Fall: rust parks with
 * litter pattern, ember building tops.
 */
const SURFACES: Record<SeasonName, SurfaceTokens> = {
  winter: {
    background: "#0b111c", water: "#2b5876", waterway: "#2b5876", waterEdge: "#a8d4e8",
    land: "#0e1622", residential: "#141f2c", park: "#1a2836", parkPattern: "snow",
    roadMinor: "#2e4054", roadMajor: "#47617a", roadCasing: "#0a101a", roadGlow: "#7fb0d8",
    buildingFill: "#1f3040", buildingOutline: "#a8d4e8", buildingTop: "#2a3f52",
    buildingEdge3d: "#a8d4e8", overlay: "snow",
  },
  spring: {
    background: "#0b1410", water: "#2f6f63", waterway: "#2f6f63", waterEdge: "#a8d8c8",
    land: "#0f1a14", residential: "#14211a", park: "#2a5236", parkPattern: "leaf",
    roadMinor: "#2e4438", roadMajor: "#4a6b52", roadCasing: "#0a120d", roadGlow: "#8fc79a",
    buildingFill: "#20362b", buildingOutline: "#a8d8c8", buildingTop: "#2c4a3a",
    buildingEdge3d: "#9fc4a8", overlay: "petals",
  },
  summer: {
    background: "#0d0f1e", water: "#1e88a8", waterway: "#1e88a8", waterEdge: "#9fe0f0",
    land: "#121528", residential: "#181c33", park: "#1f4034", parkPattern: "shimmer",
    roadMinor: "#33395c", roadMajor: "#5a5f8a", roadCasing: "#0a0c18", roadGlow: "#ffb347",
    buildingFill: "#232a4a", buildingOutline: "#9fb4d8", buildingTop: "#333d66",
    buildingEdge3d: "#8fa0c8", overlay: "haze",
  },
  fall: {
    background: "#161009", water: "#3d5568", waterway: "#3d5568", waterEdge: "#d8b98a",
    land: "#1c150c", residential: "#241b10", park: "#5a3a22", parkPattern: "litter",
    roadMinor: "#4a3a28", roadMajor: "#6b5236", roadCasing: "#120d07", roadGlow: "#ffb347",
    buildingFill: "#33261a", buildingOutline: "#c8a06a", buildingTop: "#e07b39",
    buildingEdge3d: "#e07b39", overlay: "leaves",
  },
};

/** Fog tint per season; fall carries the amber fog. */
const FOG: Record<SeasonName, string> = {
  winter: "#8fa8bd",
  spring: "#9fc4a8",
  summer: "#a8b8d8",
  fall: "#e0a35e",
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Linear blend between two #rrggbb colors, t=0 gives a, t=1 gives b. */
function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const channel = (shift: number) =>
    Math.round(((pa >> shift) & 255) + (((pb >> shift) & 255) - ((pa >> shift) & 255)) * clamp01(t));
  return `#${((1 << 24) + (channel(16) << 16) + (channel(8) << 8) + channel(0)).toString(16).slice(1)}`;
}

/** Sky and light for one Chicago local hour, inside the season's own sky. */
function skyAndLight(season: SeasonName, sky: [string, string, string], lights: string, hour: number): { sky: MapSky; light: MapLight } {
  const h = Math.min(23, Math.max(0, hour));
  // Daylight ramp: 0 at 06:00 and 18:00, 1 at noon; 0 through the night.
  const dayT = clamp01((h - 6) / 12);
  const day = Math.sin(Math.PI * dayT);
  const inDaylight = h >= 6 && h <= 18;
  return {
    sky: {
      "sky-color": sky[0],
      "sky-horizon-blend": round2(0.02 + 0.12 * day),
      "horizon-color": mixHex(sky[1], sky[2], 0.4),
      "horizon-fog-blend": round2(0.02 + 0.06 * day),
      "fog-color": FOG[season],
      "fog-ground-blend": round2(0.16 - 0.1 * day),
    },
    light: {
      anchor: "map",
      color: mixHex(lights, "#ffffff", day),
      intensity: round2(0.15 + 0.5 * day),
      position: [1.15, round2(inDaylight ? 90 + 180 * dayT : 210), round2(78 - 48 * day)],
    },
  };
}

export function mapThemeFor(args: MapThemeArgs): MapTheme {
  const surfaces = SURFACES[args.season];
  const { sky, light } = skyAndLight(args.season, args.sky, args.lights, args.hour);
  return {
    season: args.season,
    dyeActive: args.dyeActive,
    ...surfaces,
    // The river dye recolors the waterway in spring only, during the dye window.
    waterway: args.season === "spring" && args.dyeActive ? DYE_WATERWAY : surfaces.waterway,
    label: args.lights,
    halo: args.sky[0],
    routeGlowOpacity: 0.55,
    stationCore: args.accent,
    stationRing: args.lights,
    stationSelected: "#ffd890",
    food: "#e8a25e",
    trainGlow: "#ffd890",
    sky,
    light,
  };
}

type MutableLayer = { id: string; type?: string; paint?: Record<string, unknown> };

/** Paint overrides for known OpenFreeMap dark layer ids; unknown ids are skipped. */
function themedPaint(layer: MutableLayer, theme: MapTheme): Record<string, unknown> | null {
  const id = layer.id;
  if (id.startsWith("place_")) return { "text-color": theme.label, "text-halo-color": theme.halo };
  if (id.startsWith("boundary_")) return { "line-color": theme.roadCasing };
  switch (id) {
    case "background": return { "background-color": theme.background };
    case "water": return { "fill-color": theme.water };
    case "waterway": return { "line-color": theme.waterway };
    case "water_name": return { "text-color": theme.waterEdge, "text-halo-color": theme.halo };
    case "land": return { "fill-color": theme.land };
    case "landuse_park":
      return { "fill-color": theme.park, ...(theme.parkPattern ? { "fill-pattern": theme.parkPattern } : {}) };
    case "landcover_wood": return { "fill-color": theme.park };
    case "landuse_residential": return { "fill-color": theme.residential };
    case "building":
      return layer.type === "fill-extrusion"
        ? { "fill-extrusion-color": theme.buildingTop }
        : { "fill-color": theme.buildingFill, "fill-outline-color": theme.buildingOutline };
    case "highway_minor": return { "line-color": theme.roadMinor };
    case "highway_major_inner": return { "line-color": theme.roadMajor };
    case "highway_major_casing": return { "line-color": theme.roadCasing };
    case "highway_motorway_inner": return { "line-color": theme.roadGlow };
    case "highway_name_other": return { "text-color": theme.label, "text-halo-color": theme.halo };
    default:
      // The app's own extruded building layer takes the seasonal top color.
      return layer.type === "fill-extrusion" ? { "fill-extrusion-color": theme.buildingTop } : null;
  }
}

/**
 * Returns a new StyleSpecification with the theme applied. Root sky and light
 * come from the theme; known layers are recolored by id; layers the style does
 * not have are skipped without error; the input style is never mutated.
 */
export function applyStyleTheme(style: StyleSpecification, theme: MapTheme): StyleSpecification {
  const next = structuredClone(style);
  next.sky = { ...theme.sky } as NonNullable<StyleSpecification["sky"]>;
  next.light = { ...theme.light } as NonNullable<StyleSpecification["light"]>;
  for (const layer of next.layers) {
    const mutable = layer as unknown as MutableLayer;
    const paint = themedPaint(mutable, theme);
    if (paint) mutable.paint = { ...(mutable.paint ?? {}), ...paint };
  }
  return next;
}
