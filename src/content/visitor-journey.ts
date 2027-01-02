import { atlasDiscoveries } from "./atlas-discoveries";
import { CHAPTERS, FEATURED_CHAPTER, type ChapterId } from "./atlas-walkthrough";
import { landmarkKeys } from "./river-landmarks";
import ctaNetwork from "../../content/cta-network.json";

const SESSION_KEY = "portfolio:atlas-journey-v1";
const LIFETIME_KEY = "portfolio:atlas-progress-v1";
const HINTS_KEYS = { guide: "portfolio:atlas-guide-hints-enabled", explore: "portfolio:atlas-explore-hints-enabled" } as const;
export const VISITOR_JOURNEY_EVENT = "portfolio:journey-change";
const CHAPTERS_ALL = [FEATURED_CHAPTER, ...CHAPTERS];
const chapterFor = (value: unknown) => CHAPTERS_ALL.find((chapter) => chapter.id === value);
const discoveryFor = (value: unknown) => atlasDiscoveries.find((discovery) => discovery.id === value);
const validLandmark = (value: unknown): value is (typeof landmarkKeys)[number] => typeof value === "string" && landmarkKeys.includes(value as (typeof landmarkKeys)[number]);

export type AtlasDeepLinkState =
  | { mode: "guide"; chapterId: ChapterId; stopId?: string }
  | { mode: "explore"; discoveryId?: string; landmarkId?: string; stationId?: string };

type StoredJourney = {
  version: 1;
  startedAt: string;
  updatedAt: string;
  currentChapter?: ChapterId;
  currentStopId?: string;
  currentDiscoveryId?: string;
  routeIds: ChapterId[];
  completedRouteIds: ChapterId[];
  stopIds: string[];
  discoveryIds: string[];
  neighborhoods: string[];
};

type LifetimeProgress = {
  version: 1;
  routeIds: ChapterId[];
  completedRouteIds: ChapterId[];
  stopIds: string[];
  discoveryIds: string[];
  neighborhoods: string[];
};

let memoryJourney: StoredJourney | null = null;
let memoryLifetime: LifetimeProgress | null = null;

export type JourneySummaryData = {
  startedAt: string | null;
  currentChapter: { id: ChapterId; name: string } | null;
  currentStopId: string | null;
  currentDiscoveryId: string | null;
  routes: Array<{ id: ChapterId; name: string }>;
  stopCount: number;
  discoveries: Array<{ id: string; title: string; neighborhood: string }>;
  neighborhoods: string[];
  completedRoutes: Array<{ id: ChapterId; name: string }>;
  lifetime: { routeCount: number; completedRouteCount: number; stopCount: number; discoveryCount: number };
};

export function parseAtlasDeepLink(location: string | URL): AtlasDeepLinkState | null {
  let url: URL;
  try { url = location instanceof URL ? location : new URL(location, "https://portfolio.invalid"); }
  catch { return null; }
  const params = url.searchParams;
  if (url.hash === "#atlas-ride") {
    const chapter = chapterFor(params.get("chapter") ?? "featured");
    if (!chapter) return { mode: "guide", chapterId: "featured" };
    const rawStop = params.get("stop");
    const stopId = rawStop && (rawStop === "terminal" || chapter.stops.some((stop) => stop.id === rawStop)) ? rawStop : undefined;
    return { mode: "guide", chapterId: chapter.id, ...(stopId ? { stopId } : {}) };
  }
  if (url.hash === "#atlas-explore") {
    const discovery = discoveryFor(params.get("discovery"));
    const rawStation = params.get("station");
    const stationId = rawStation && ctaNetwork.stations.some((station) => station.id === rawStation) ? rawStation : undefined;
    const rawLandmark = params.get("place");
    const landmarkId = validLandmark(rawLandmark) ? rawLandmark : undefined;
    if (discovery) return { mode: "explore", discoveryId: discovery.id };
    if (stationId) return { mode: "explore", stationId };
    if (landmarkId) return { mode: "explore", landmarkId };
    return { mode: "explore" };
  }
  return null;
}

/** Returns a relative Pages URL containing only validated route, station, place, or discovery IDs. */
export function atlasDeepLink(state: AtlasDeepLinkState): string | null {
  const params = new URLSearchParams();
  if (state.mode === "guide") {
    const chapter = chapterFor(state.chapterId);
    if (!chapter) return null;
    params.set("chapter", chapter.id);
    if (state.stopId) {
      if (state.stopId !== "terminal" && !chapter.stops.some((stop) => stop.id === state.stopId)) return null;
      params.set("stop", state.stopId);
    }
    return `/portfolio/?${params.toString()}#atlas-ride`;
  }
  if (state.discoveryId) {
    const discovery = discoveryFor(state.discoveryId);
    if (!discovery) return null;
    params.set("discovery", discovery.id);
  } else if (state.stationId) {
    if (!ctaNetwork.stations.some((station) => station.id === state.stationId)) return null;
    params.set("station", state.stationId);
  } else if (state.landmarkId) {
    if (!validLandmark(state.landmarkId)) return null;
    params.set("place", state.landmarkId);
  }
  const query = params.toString();
  return `/portfolio/${query ? `?${query}` : ""}#atlas-explore`;
}

function safeParse<T>(storage: Storage | undefined, key: string, fallback: T): T {
  if (!storage) return fallback;
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? "null");
    return value && typeof value === "object" ? value as T : fallback;
  } catch { return fallback; }
}

function sessionStorageOrUndefined(): Storage | undefined {
  try { return typeof window !== "undefined" ? window.sessionStorage : undefined; }
  catch { return undefined; }
}

function localStorageOrUndefined(): Storage | undefined {
  try { return typeof window !== "undefined" ? window.localStorage : undefined; }
  catch { return undefined; }
}

function unique<T>(values: T[]): T[] { return [...new Set(values)]; }

function cleanStored(value: unknown): StoredJourney | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<StoredJourney>;
  const routeIds = unique((Array.isArray(raw.routeIds) ? raw.routeIds : []).filter((id): id is ChapterId => Boolean(chapterFor(id))));
  const stopIds = unique((Array.isArray(raw.stopIds) ? raw.stopIds : []).filter((id): id is string =>
    typeof id === "string" && id !== "terminal" && CHAPTERS_ALL.some((chapter) => chapter.stops.some((stop) => stop.id === id))));
  const completedRouteIds = unique((Array.isArray(raw.completedRouteIds) ? raw.completedRouteIds : []).filter((id): id is ChapterId => Boolean(chapterFor(id))));
  const discoveryIds = unique((Array.isArray(raw.discoveryIds) ? raw.discoveryIds : []).filter((id): id is string => Boolean(discoveryFor(id))));
  const neighborhoods = unique(discoveryIds.map((id) => discoveryFor(id)!.neighborhood));
  const currentChapter = chapterFor(raw.currentChapter)?.id;
  const currentStopId = typeof raw.currentStopId === "string" && currentChapter && (raw.currentStopId === "terminal" || chapterFor(currentChapter)?.stops.some((stop) => stop.id === raw.currentStopId))
    ? raw.currentStopId : undefined;
  const currentDiscoveryId = typeof raw.currentDiscoveryId === "string" && discoveryFor(raw.currentDiscoveryId) ? raw.currentDiscoveryId : undefined;
  const now = new Date().toISOString();
  return {
    version: 1,
    startedAt: typeof raw.startedAt === "string" && !Number.isNaN(Date.parse(raw.startedAt)) ? raw.startedAt : now,
    updatedAt: typeof raw.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : now,
    ...(currentChapter ? { currentChapter } : {}),
    ...(currentStopId ? { currentStopId } : {}),
    ...(currentDiscoveryId ? { currentDiscoveryId } : {}),
    routeIds,
    completedRouteIds,
    stopIds,
    discoveryIds,
    neighborhoods,
  };
}

function readSession(): StoredJourney {
  const storage = sessionStorageOrUndefined();
  const saved = cleanStored(safeParse<unknown>(storage, SESSION_KEY, null));
  if (memoryJourney) return memoryJourney;
  if (saved) return saved;
  const now = new Date().toISOString();
  return { version: 1, startedAt: now, updatedAt: now, routeIds: [], completedRouteIds: [], stopIds: [], discoveryIds: [], neighborhoods: [] };
}

function cleanLifetime(value: unknown): LifetimeProgress {
  const empty: LifetimeProgress = { version: 1, routeIds: [], completedRouteIds: [], stopIds: [], discoveryIds: [], neighborhoods: [] };
  if (!value || typeof value !== "object") return empty;
  const raw = value as Partial<LifetimeProgress>;
  const discoveryIds = unique((Array.isArray(raw.discoveryIds) ? raw.discoveryIds : []).filter((id): id is string => Boolean(discoveryFor(id))));
  return {
    version: 1,
    routeIds: unique((Array.isArray(raw.routeIds) ? raw.routeIds : []).filter((id): id is ChapterId => Boolean(chapterFor(id)))),
    completedRouteIds: unique((Array.isArray(raw.completedRouteIds) ? raw.completedRouteIds : []).filter((id): id is ChapterId => Boolean(chapterFor(id)))),
    stopIds: unique((Array.isArray(raw.stopIds) ? raw.stopIds : []).filter((id): id is string => typeof id === "string" && CHAPTERS_ALL.some((chapter) => chapter.stops.some((stop) => stop.id === id)))),
    discoveryIds,
    neighborhoods: unique(discoveryIds.map((id) => discoveryFor(id)!.neighborhood)),
  };
}

function saveVisit(update: (journey: StoredJourney) => StoredJourney, updateLifetime: (progress: LifetimeProgress) => LifetimeProgress) {
  const sessionStorage = sessionStorageOrUndefined();
  const localStorage = localStorageOrUndefined();
  const journey = update(readSession());
  const progress = updateLifetime(memoryLifetime ?? cleanLifetime(safeParse<unknown>(localStorage, LIFETIME_KEY, null)));
  memoryJourney = journey;
  memoryLifetime = progress;
  try { sessionStorage?.setItem(SESSION_KEY, JSON.stringify(journey)); } catch { /* session summary remains in memory in the view */ }
  try { localStorage?.setItem(LIFETIME_KEY, JSON.stringify(progress)); } catch { /* lifetime progress is optional */ }
  try { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(VISITOR_JOURNEY_EVENT)); } catch { /* server rendering has no event target */ }
}

export function recordAtlasRoute(chapterId: string): void {
  const chapter = chapterFor(chapterId);
  if (!chapter) return;
  saveVisit(
    (journey) => ({ ...journey, currentChapter: chapter.id, currentStopId: undefined, currentDiscoveryId: undefined, updatedAt: new Date().toISOString(), routeIds: unique([...journey.routeIds, chapter.id]) }),
    (progress) => ({ ...progress, routeIds: unique([...progress.routeIds, chapter.id]) }),
  );
}

export function recordAtlasStop(chapterId: string, stopId: string): void {
  const chapter = chapterFor(chapterId);
  if (!chapter || (stopId !== "terminal" && !chapter.stops.some((stop) => stop.id === stopId))) return;
  saveVisit(
    (journey) => ({
      ...journey,
      currentChapter: chapter.id,
      currentStopId: stopId,
      currentDiscoveryId: undefined,
      updatedAt: new Date().toISOString(),
      routeIds: unique([...journey.routeIds, chapter.id]),
      completedRouteIds: stopId === "terminal" ? unique([...journey.completedRouteIds, chapter.id]) : journey.completedRouteIds,
      stopIds: stopId === "terminal" ? journey.stopIds : unique([...journey.stopIds, stopId]),
    }),
    (progress) => ({
      ...progress,
      routeIds: unique([...progress.routeIds, chapter.id]),
      completedRouteIds: stopId === "terminal" ? unique([...progress.completedRouteIds, chapter.id]) : progress.completedRouteIds,
      stopIds: stopId === "terminal" ? progress.stopIds : unique([...progress.stopIds, stopId]),
    }),
  );
}

export function recordAtlasDiscovery(discoveryId: string): boolean {
  const discovery = discoveryFor(discoveryId);
  if (!discovery) return false;
  const isNewThisJourney = !readSession().discoveryIds.includes(discovery.id);
  saveVisit(
    (journey) => ({
      ...journey,
      updatedAt: new Date().toISOString(),
      currentDiscoveryId: discovery.id,
      discoveryIds: unique([...journey.discoveryIds, discovery.id]),
      neighborhoods: unique([...journey.neighborhoods, discovery.neighborhood]),
    }),
    (progress) => ({
      ...progress,
      discoveryIds: unique([...progress.discoveryIds, discovery.id]),
      neighborhoods: unique([...progress.neighborhoods, discovery.neighborhood]),
    }),
  );
  return isNewThisJourney;
}

export function readJourneySummary(): JourneySummaryData {
  const journey = readSession();
  const lifetime = memoryLifetime ?? cleanLifetime(safeParse<unknown>(localStorageOrUndefined(), LIFETIME_KEY, null));
  const chapter = chapterFor(journey.currentChapter);
  const completedRoutes = journey.completedRouteIds.map(chapterFor).filter((item): item is NonNullable<typeof item> => Boolean(item)).map((item) => ({ id: item.id, name: item.name }));
  return {
    startedAt: journey.routeIds.length || journey.stopIds.length || journey.discoveryIds.length ? journey.startedAt : null,
    currentChapter: chapter ? { id: chapter.id, name: chapter.name } : null,
    currentStopId: journey.currentStopId ?? null,
    currentDiscoveryId: journey.currentDiscoveryId ?? null,
    routes: journey.routeIds.map((id) => chapterFor(id)).filter((item): item is NonNullable<typeof item> => Boolean(item)).map((item) => ({ id: item.id, name: item.name })),
    completedRoutes,
    stopCount: journey.stopIds.length,
    discoveries: journey.discoveryIds.map(discoveryFor).filter((item): item is NonNullable<typeof item> => Boolean(item)).map((item) => ({ id: item.id, title: item.title, neighborhood: item.neighborhood })),
    neighborhoods: journey.neighborhoods,
    lifetime: { routeCount: lifetime.routeIds.length, completedRouteCount: lifetime.completedRouteIds.length, stopCount: lifetime.stopIds.length, discoveryCount: lifetime.discoveryIds.length },
  };
}

export function getHintsEnabled(mode: "guide" | "explore"): boolean {
  try { return localStorageOrUndefined()?.getItem(HINTS_KEYS[mode]) !== "false"; }
  catch { return true; }
}

export function setHintsEnabled(mode: "guide" | "explore", enabled: boolean): void {
  try { localStorageOrUndefined()?.setItem(HINTS_KEYS[mode], enabled ? "true" : "false"); }
  catch { /* hints remain enabled for this view if preferences cannot persist */ }
}
