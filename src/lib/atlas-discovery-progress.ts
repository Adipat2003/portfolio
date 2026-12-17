const STORAGE_KEY = "atlas-discovery-seen-v1";

/** Validate stored progress without trusting JSON from a visitor's browser. */
export function parseSeenDiscoveries(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((entry): entry is string => typeof entry === "string");
  return [...new Set(ids)];
}

export function readSeenDiscoveries(): string[] {
  try {
    return parseSeenDiscoveries(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function writeSeenDiscoveries(ids: readonly string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    /* Discovery progress is a convenience, so a failed write must not break the map. */
  }
}
