import network from "../../content/cta-network.json";
import { coordinateFromPoint } from "../content/geographic-map";

type RiverPoint = readonly [x: number, z: number];
type RiverSegment = readonly [startX: number, startZ: number, endX: number, endZ: number];

// The gen-map scene manifest uses a local WGS84 transverse Mercator origin.
const ORIGIN_LAT = 41.8848;
const ORIGIN_LON = -87.6325;
const radians = Math.PI / 180;
const originLatitude = ORIGIN_LAT * radians;
const WGS84_EQUATORIAL_RADIUS = 6378137;
const WGS84_ECCENTRICITY_SQUARED = 0.00669437999014;
const eccentricityFactor = 1 - WGS84_ECCENTRICITY_SQUARED * Math.sin(originLatitude) ** 2;
const eastScale = WGS84_EQUATORIAL_RADIUS * Math.cos(originLatitude) / Math.sqrt(eccentricityFactor);
const northScale = WGS84_EQUATORIAL_RADIUS * (1 - WGS84_ECCENTRICITY_SQUARED) / eccentricityFactor ** 1.5;

// The authored riverfront scene extent: the only verified detailed 3D coverage.
// Chapters beyond it ride the city overview mesh and carry a labeled schematic.
export const RIVER_SCENE_BOUNDS = { west: -1380, east: 1460, north: -1470, south: 1580 };
const west = RIVER_SCENE_BOUNDS.west;
const east = RIVER_SCENE_BOUNDS.east;
const north = RIVER_SCENE_BOUNDS.north;
const south = RIVER_SCENE_BOUNDS.south;

export function coordinateFromRiver(x: number, z: number): [number, number] {
  return [ORIGIN_LON + x / (radians * eastScale), ORIGIN_LAT - z / (radians * northScale)];
}

function toRiverPoint(lon: number, lat: number): RiverPoint {
  // This local linearization is suitable for the few kilometres in the mesh.
  return [(lon - ORIGIN_LON) * radians * eastScale, (ORIGIN_LAT - lat) * radians * northScale];
}

/** Station and shape coordinates in the river scene's local metres. */
export function riverPoint(lon: number, lat: number): RiverPoint {
  return toRiverPoint(lon, lat);
}

export function insideRiverScene([x, z]: RiverPoint): boolean {
  return x >= west && x <= east && z >= north && z <= south;
}

function clipSegment([x, z]: RiverPoint, [endX, endZ]: RiverPoint): RiverSegment | null {
  const dx = endX - x;
  const dz = endZ - z;
  let start = 0;
  let end = 1;

  for (const [coordinate, delta, min, max] of [[x, dx, west, east], [z, dz, north, south]]) {
    if (delta === 0) {
      if (coordinate < min || coordinate > max) return null;
      continue;
    }
    const a = (min - coordinate) / delta;
    const b = (max - coordinate) / delta;
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
  }

  if ((end - start) * Math.hypot(dx, dz) < 0.01) return null;
  return [x + start * dx, z + start * dz, x + end * dx, z + end * dz];
}

// The overlay draws every line: the free-roam map shows the whole network and
// the route menu's shared map lights one chapter at a time. Per-line culling
// lives in the renderer, so this stays one trace per line.
export const riverCtaRoutes = network.routes.map((route) => {
  const segments: RiverSegment[] = [];
  const seen = new Set<string>();

  // The supplemental service patterns share the same downtown tracks. Use the
  // complete pattern so simplification differences do not draw parallel traces.
  const shape = route.shapes.reduce((longest, candidate) => candidate.points.length > longest.points.length
    ? candidate
    : longest);
  const points = shape.points.map((point) => toRiverPoint(...coordinateFromPoint(point, network.projection)));
  for (let i = 1; i < points.length; i += 1) {
    const segment = clipSegment(points[i - 1], points[i]);
    if (!segment) continue;

    const [ax, az, bx, bz] = segment.map(Math.round);
    const key = [`${ax},${az}`, `${bx},${bz}`].sort().join("/");
    if (seen.has(key)) continue;
    seen.add(key);
    segments.push(segment);
  }

  return { id: route.id, color: route.color, segments };
});

export const riverCtaStations = network.stations.flatMap((station) => {
  const point = toRiverPoint(station.lon, station.lat);
  const [x, z] = point;
  if (x < west || x > east || z < north || z > south) return [];
  return riverCtaRoutes.flatMap(({ id: route, color }) => station.routes.includes(route)
    ? [{ id: station.id, name: station.name, route, color, point }]
    : []);
});

/** One trace per line for the route menu's shared map, in the feed's own coordinates. */
export const ctaMapLines = network.routes.map((route) => {
	const shape = route.shapes.reduce((longest, candidate) => (candidate.points.length > longest.points.length ? candidate : longest));
	return { id: route.id, name: route.name, color: route.color, points: shape.points as unknown as [number, number][] };
});
export const ctaMapViewBox = network.viewBox as [number, number, number, number];
