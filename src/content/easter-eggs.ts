import raw from "../../content/easter-eggs.json";
import { projectCoordinate, type RailNetwork, type Point } from "./cta-geometry";

export type EggSeason = "spring" | "summer" | "fall" | "winter";

export type EggSource = { title: string; url: string };
export type EggCoordinate = { latitude: number; longitude: number };
export type EggCoordinateBasis = "local-park-path" | "local-river-path" | "transit-station-proxy";

export type EasterEgg = {
  id: string;
  season: EggSeason;
  title: string;
  teaser: string;
  detail: string;
  category: string;
  neighborhood: string;
  touchNote: string;
  sources: EggSource[];
  artKey?: string;
  coordinate?: EggCoordinate;
  coordinateBasis?: EggCoordinateBasis;
  coordinateSource?: string;
};

export type MappableEgg = EasterEgg & {
  coordinate: EggCoordinate;
  coordinateBasis: EggCoordinateBasis;
  coordinateSource: string;
};

export type PlacedEgg = MappableEgg & { point: Point };

export const easterEggs = raw.records as EasterEgg[];

export const easterEggSeasons: EggSeason[] = [
  "spring",
  "summer",
  "fall",
  "winter",
];

export function eggsForSeason(season: EggSeason): EasterEgg[] {
  return easterEggs.filter((egg) => egg.season === season);
}

export function easterEggsBySeason(): {
  season: EggSeason;
  records: EasterEgg[];
}[] {
  return easterEggSeasons.map((season) => ({
    season,
    records: eggsForSeason(season),
  }));
}

export function isMappableEgg(egg: EasterEgg): egg is MappableEgg {
  return Boolean(egg.coordinate && egg.coordinateBasis && egg.coordinateSource);
}

export function mappableEggsForSeason(season: EggSeason): MappableEgg[] {
  return eggsForSeason(season).filter(isMappableEgg);
}

export function eggPointsForSeason(season: EggSeason, projection: RailNetwork["projection"]): PlacedEgg[] {
  return mappableEggsForSeason(season).map((egg) => ({
    ...egg,
    point: projectCoordinate(egg.coordinate.latitude, egg.coordinate.longitude, projection),
  }));
}
