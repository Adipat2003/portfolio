import raw from "../../content/easter-eggs.json";

export type EggSeason = "spring" | "summer" | "fall" | "winter";

export type EggSource = { title: string; url: string };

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
  coordinate?: { longitude: number; latitude: number };
};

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
