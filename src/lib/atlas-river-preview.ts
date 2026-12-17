import { getRiverEnvironment } from "./atlas-river-environment";
import type { RiverObservation } from "./atlas-river-environment";
import { riverSeasonForMonth, riverSeasonThemes } from "../content/atlas-seasons";

/** A named time or a wall-clock hour in Chicago. */
export type RiverTime = "live" | "dawn" | "daylight" | "dusk" | "night" | number;
export type RiverWeatherMode = "live" | "clear" | "partly-cloudy" | "overcast" | "fog" | "rain" | "snow" | "storm";
export type RiverSeason = "auto" | "spring" | "summer" | "autumn" | "winter";

const chicagoClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", hourCycle: "h23",
  year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", minute: "numeric", second: "numeric",
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const seasonDates = { spring: [4, 29], summer: [7, 15], autumn: [10, 18], winter: [1, 20] } as const;
const weatherPresets = {
  clear: { cloudCover: 0.08, visibilityKm: 24, windSpeedKmh: 8, precipitation: "none" },
  "partly-cloudy": { cloudCover: 0.46, visibilityKm: 19, windSpeedKmh: 14, precipitation: "none" },
  overcast: { cloudCover: 0.98, visibilityKm: 12, windSpeedKmh: 12, precipitation: "none" },
  fog: { cloudCover: 0.9, visibilityKm: 0.4, windSpeedKmh: 4, precipitation: "none" },
  rain: { cloudCover: 0.96, visibilityKm: 4, windSpeedKmh: 21, precipitation: "rain" },
  snow: { cloudCover: 0.96, visibilityKm: 3, windSpeedKmh: 18, precipitation: "snow" },
  storm: { cloudCover: 1, visibilityKm: 0.9, windSpeedKmh: 48, precipitation: "rain" },
} as const;

function chicagoStamp(instant: number | Date) {
  const parts = chicagoClock.formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
}

function chicagoInstant(wallTime: number) {
  const midnight = Math.floor(wallTime / DAY) * DAY;
  const before = midnight - chicagoStamp(midnight);
  const after = midnight + 18 * HOUR - chicagoStamp(midnight + 18 * HOUR);
  // Choose the first repeated hour in fall and advance through the missing hour in spring.
  const first = wallTime + Math.min(before, after);
  return new Date(before === after || chicagoStamp(first) === wallTime ? first : wallTime + Math.max(before, after));
}

function previewDate(now: Date, time: RiverTime, season: RiverSeason) {
  const wallTime = chicagoStamp(now);
  const localDate = new Date(wallTime);
  const [month, day] = season === "auto" ? [localDate.getUTCMonth() + 1, localDate.getUTCDate()] : seasonDates[season];
  const midnight = Date.UTC(localDate.getUTCFullYear(), month - 1, day);
  if (typeof time === "number") {
    const hour = Number.isFinite(time) ? Math.max(0, Math.min(23, Math.round(time))) : localDate.getUTCHours();
    return chicagoInstant(midnight + hour * HOUR);
  }
  if (time === "live") return chicagoInstant(midnight + wallTime % DAY);
  const noon = chicagoInstant(midnight + 12 * HOUR);
  if (time === "daylight") return noon;
  if (time === "night") return chicagoInstant(midnight + 23 * HOUR);

  const dawn = time === "dawn";
  let early = +(dawn ? chicagoInstant(midnight) : noon);
  let late = +(dawn ? noon : chicagoInstant(midnight + DAY));
  while (late - early > 1000) {
    const mid = (early + late) / 2;
    const belowTwilight = getRiverEnvironment(new Date(mid)).sun.elevation < -5;
    if (belowTwilight === dawn) early = mid;
    else late = mid;
  }
  return new Date((early + late) / 2);
}

export function riverPreview(
  now: Date,
  observation: RiverObservation | null,
  time: RiverTime,
  weather: RiverWeatherMode,
  season: RiverSeason,
) {
  const live = getRiverEnvironment(now, observation);
  const resolvedSeason = season === "auto"
    ? riverSeasonForMonth(Number(chicagoClock.formatToParts(now).find((part) => part.type === "month")?.value))
    : season;
  const theme = riverSeasonThemes[resolvedSeason];
  const sceneTime = time === "live" && season === "auto" ? now : previewDate(now, time, season);
  const sky = sceneTime === now ? live : getRiverEnvironment(sceneTime);
  const conditions = weather === "live" ? live.weather : {
    status: "unavailable" as const,
    observedAt: null,
    description: null,
    windFromDegrees: null,
    temperatureC: null,
    ...weatherPresets[weather],
  };
  return {
    env: { ...sky, weather: conditions, theme },
    season: resolvedSeason,
    sceneTime,
    liveWeather: live.weather,
    snow: Math.max(theme.snow, weather === "snow" ? 0.85 : 0),
    simulated: time !== "live" || weather !== "live" || season !== "auto",
  };
}
