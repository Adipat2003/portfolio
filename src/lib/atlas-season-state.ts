import type { RiverSeason } from "./atlas-river-preview";

const STORAGE_KEY = "atlas-season-override-v1";
const seasonNames = ["spring", "summer", "autumn", "winter"] as const;

/** Read a season override from a normal query or from a hash query string. */
export function seasonFromLocation(search: string, hash = ""): RiverSeason | null {
  const query = (value: string) => {
    const params = new URLSearchParams(value.startsWith("?") ? value.slice(1) : value);
    const requested = params.get("season");
    return seasonNames.includes(requested as (typeof seasonNames)[number]) ? requested as RiverSeason : null;
  };
  return query(search) ?? query(hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "");
}

/** The visitor's last explicit season choice, used only when no URL override exists. */
export function storedSeasonOverride(): RiverSeason | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return seasonNames.includes(stored as (typeof seasonNames)[number]) ? stored as RiverSeason : null;
  } catch {
    return null;
  }
}

export function rememberSeasonOverride(season: RiverSeason) {
  try {
    if (season === "auto") window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, season);
  } catch {
    /* A private browser still gets the current season; persistence is a convenience. */
  }
}

/** Keep the URL shareable without adding a navigation or a second router. */
export function writeSeasonOverride(season: RiverSeason) {
  const url = new URL(window.location.href);
  if (url.hash.includes("?")) {
    const [route, query] = url.hash.slice(1).split("?", 2);
    const params = new URLSearchParams(query);
    if (season === "auto") params.delete("season");
    else params.set("season", season);
    const encoded = params.toString();
    url.hash = route + (encoded ? "?" + encoded : "");
  } else {
    if (season === "auto") url.searchParams.delete("season");
    else url.searchParams.set("season", season);
  }
  window.history.replaceState(window.history.state, "", url);
}
