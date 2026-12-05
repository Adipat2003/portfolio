import type { MapTheme, SeasonName } from "./schema";

export type { MapTheme, SeasonName };

/** The source order used by the switcher, not the calendar walk. */
export const mapSeasonNames: readonly SeasonName[] = ["winter", "spring", "summer", "fall"];

export function isSeasonName(value: unknown): value is SeasonName {
  return typeof value === "string" && mapSeasonNames.includes(value as SeasonName);
}

/** A shareable season override, read from a query string. */
export function seasonFromQuery(search: string): SeasonName | null {
  const value = new URLSearchParams(search).get("season");
  return isSeasonName(value) ? value : null;
}

/** CSS bridge for the local SVG fallback and any season-specific chrome. */
export function mapThemeVariables(theme: MapTheme): Record<string, string> {
  return {
    "--map-background": theme.background,
    "--map-sky": theme.sky,
    "--map-fog": theme.fog,
    "--map-land": theme.land,
    "--map-water": theme.water,
    "--map-park": theme.park,
    "--map-road": theme.road,
    "--map-rail": theme.rail,
    "--map-building": theme.buildingFill,
    "--map-building-opacity": String(theme.buildingOpacity),
    "--map-light-color": theme.lightColor,
  };
}
