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

/** The shared local map frame of the opening Atlas: east metres and south metres. */
export type RiverPoint = readonly [east: number, south: number];

/** The requested point frame for sourced discovery records. */
export type GeoCoordinate = { latitude: number; longitude: number };

/** Localizing coordinates in one place keeps discovery records diffable. */
export function riverPointFromCoordinate({ longitude, latitude }: GeoCoordinate): RiverPoint {
  return [(longitude - ORIGIN_LON) * radians * eastScale, (ORIGIN_LAT - latitude) * radians * northScale];
}

/** The inverse lets content checks prove a projected point stays near its source. */
export function coordinateFromRiverPoint(x: number, z: number): GeoCoordinate {
  return {
    longitude: ORIGIN_LON + x / (radians * eastScale),
    latitude: ORIGIN_LAT - z / (radians * northScale),
  };
}

/** The projected bounds of the current city overview, for check fixtures. */
export function projectedCityBounds(): { west: number; east: number; north: number; south: number } {
  return { west: -29400, east: 23100, north: -18375, south: 29400 };
}
