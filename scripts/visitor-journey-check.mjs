import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    if (/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier)) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith("/content/cta-network.json")) {
      return { format: "module", source: `export default ${readFileSync(new URL(url), "utf8")}`, shortCircuit: true };
    }
    return next(url, context);
  },
});

const storage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
};
const sessionStorage = storage();
const localStorage = storage();
const events = [];
globalThis.window = {
  sessionStorage,
  localStorage,
  dispatchEvent: (event) => events.push(event.type),
};
globalThis.CustomEvent = class CustomEvent { constructor(type) { this.type = type; } };

const journey = await import("../src/content/visitor-journey.ts");
const askContext = await import("../src/content/ask-context.ts");
const ride = journey.atlasDeepLink({ mode: "guide", chapterId: "featured", stopId: "40380" });
assert.equal(ride, "/portfolio/?chapter=featured&stop=40380#atlas-ride");
assert.deepEqual(journey.parseAtlasDeepLink(`https://example.test${ride}`), { mode: "guide", chapterId: "featured", stopId: "40380" });
assert.deepEqual(journey.parseAtlasDeepLink("https://example.test/portfolio/?chapter=unknown&stop=40380#atlas-ride"), { mode: "guide", chapterId: "featured" });
const discoveryUrl = journey.atlasDeepLink({ mode: "explore", discoveryId: "spring-osaka-garden" });
assert.deepEqual(journey.parseAtlasDeepLink(`https://example.test${discoveryUrl}`), { mode: "explore", discoveryId: "spring-osaka-garden" });
const stationUrl = journey.atlasDeepLink({ mode: "explore", stationId: "40380" });
assert.deepEqual(journey.parseAtlasDeepLink(`https://example.test${stationUrl}`), { mode: "explore", stationId: "40380" });
assert.equal(journey.atlasDeepLink({ mode: "explore", stationId: "not-a-station" }), null);
assert.equal(journey.atlasDeepLink({ mode: "guide", chapterId: "featured", stopId: "not-a-stop" }), null);
const terminalUrl = journey.atlasDeepLink({ mode: "guide", chapterId: "blue", stopId: "terminal" });
assert.deepEqual(journey.parseAtlasDeepLink(`https://example.test${terminalUrl}`), { mode: "guide", chapterId: "blue", stopId: "terminal" });

journey.recordAtlasRoute("blue");
journey.recordAtlasStop("blue", "40380");
journey.recordAtlasStop("blue", "terminal");
assert.equal(journey.recordAtlasDiscovery("spring-osaka-garden"), true);
assert.equal(journey.recordAtlasDiscovery("spring-osaka-garden"), false);
const summary = journey.readJourneySummary();
assert.deepEqual(summary.routes.map((route) => route.id), ["blue"]);
assert.deepEqual(summary.completedRoutes.map((route) => route.id), ["blue"]);
assert.equal(summary.stopCount, 1);
assert.equal(summary.discoveries[0]?.id, "spring-osaka-garden");
assert.deepEqual(summary.neighborhoods, ["Hyde Park"]);
assert.equal(summary.lifetime.discoveryCount, 1);
assert.equal(events.length, 5);
assert.equal(journey.getHintsEnabled("guide"), true);
assert.equal(journey.getHintsEnabled("explore"), true);
journey.setHintsEnabled("guide", false);
assert.equal(journey.getHintsEnabled("guide"), false);
assert.equal(journey.getHintsEnabled("explore"), true);

const catalog = {
  projects: [{ slug: "offline-sync-engine", title: "Offline Sync", problem: "Offline work", role: "Engineer", outcome: "Reliable sync", figures: [] }],
  stations: [{ id: "40380", name: "Oak Park", routes: ["blue"] }],
  chapters: [{ id: "featured", name: "Featured", stops: [{ id: "40380", slug: "offline-sync-engine" }] }],
  landmarks: [{ id: "willis", name: "Willis Tower" }],
  discoveries: [{ id: "spring-osaka-garden", title: "Osaka Garden", neighborhood: "Hyde Park" }],
};
const normalized = askContext.normalizeAskContext({ kind: "project", projectSlug: "offline-sync-engine", projectTitle: "Injected title" }, catalog);
assert.deepEqual(normalized, { kind: "project", projectSlug: "offline-sync-engine", projectTitle: "Offline Sync" });
assert.equal(askContext.normalizeAskContext({ kind: "project", projectSlug: "missing" }, catalog), null);
assert.equal(askContext.normalizeAskContext({ kind: "discovery", discoveryId: "../../external" }, catalog), null);
assert.deepEqual(askContext.askContextSuggestions({ kind: "station", stationId: "40380", chapterId: "featured", projectSlug: "offline-sync-engine" }, catalog), ["Which CTA lines serve Oak Park?", "What project is connected to Oak Park?"]);
assert.deepEqual(askContext.askContextSuggestions({ kind: "discovery", discoveryId: "spring-osaka-garden" }, catalog), ["What does the field note say about Osaka Garden?", "Where is Osaka Garden?"]);

console.log("visitor-journey-check: deep links and ask contexts validate IDs; session/lifetime progress, discovery novelty, event updates, and hint preference pass");
