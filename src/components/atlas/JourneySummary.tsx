"use client";

import { useEffect, useRef, useState } from "react";
import { ctaNetwork } from "@/content/load";
import { atlasDiscoveries } from "@/content/atlas-discoveries";
import {
  atlasDeepLink,
  readJourneySummary,
  VISITOR_JOURNEY_EVENT,
  type AtlasDeepLinkState,
  type JourneySummaryData,
} from "@/content/visitor-journey";

function emptySummary(): JourneySummaryData {
  return {
    startedAt: null,
    currentChapter: null,
    currentStopId: null,
    currentDiscoveryId: null,
    routes: [],
    completedRoutes: [],
    stopCount: 0,
    discoveries: [],
    neighborhoods: [],
    lifetime: { routeCount: 0, completedRouteCount: 0, stopCount: 0, discoveryCount: 0 },
  };
}

function shareState(summary: JourneySummaryData): AtlasDeepLinkState {
  if (summary.currentDiscoveryId) return { mode: "explore", discoveryId: summary.currentDiscoveryId };
  if (summary.currentChapter) {
    return {
      mode: "guide",
      chapterId: summary.currentChapter.id,
      ...(summary.currentStopId ? { stopId: summary.currentStopId } : {}),
    };
  }
  return { mode: "explore" };
}

export default function JourneySummary() {
  const [summary, setSummary] = useState<JourneySummaryData>(emptySummary);
  const [shareStatus, setShareStatus] = useState("");
  const [discoveryFeedback, setDiscoveryFeedback] = useState("");
  const previousDiscoveryCount = useRef(0);
  const feedbackTimer = useRef<number | null>(null);

  useEffect(() => {
    const update = () => {
      const next = readJourneySummary();
      if (next.discoveries.length > previousDiscoveryCount.current) {
        const newest = next.discoveries.at(-1);
        if (newest) {
          setDiscoveryFeedback(`Field note added: ${newest.title}.`);
          if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
          feedbackTimer.current = window.setTimeout(() => setDiscoveryFeedback(""), 3200);
        }
      }
      previousDiscoveryCount.current = next.discoveries.length;
      setSummary(next);
    };
    update();
    window.addEventListener(VISITOR_JOURNEY_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(VISITOR_JOURNEY_EVENT, update);
      window.removeEventListener("storage", update);
      if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
    };
  }, []);

  async function shareJourney() {
    const deepLink = atlasDeepLink(shareState(summary));
    if (!deepLink) return;
    const url = new URL(deepLink, window.location.origin).toString();
    const routeCount = summary.routes.length;
    const text = `My Atlas visit: ${routeCount} ${routeCount === 1 ? "route" : "routes"}, ${summary.stopCount} stops, and ${summary.discoveries.length} field notes.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "My Chicago Atlas visit", text, url });
        setShareStatus("Share sheet opened.");
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setShareStatus("Journey link copied.");
      } else {
        setShareStatus("Sharing is unavailable in this browser.");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareStatus("Could not share this visit. Try again.");
    }
  }

  const hasVisit = Boolean(summary.routes.length || summary.stopCount || summary.discoveries.length);
  const currentStopName = summary.currentStopId === "terminal"
    ? "Terminal"
    : ctaNetwork.stations.find((station) => station.id === summary.currentStopId)?.name;
  const currentDiscovery = atlasDiscoveries.find((discovery) => discovery.id === summary.currentDiscoveryId);
  return (
    <section className="journey-summary" aria-labelledby="journey-summary-heading">
      <div className="journey-summary-heading">
        <div>
          <p className="kicker">Your visit</p>
          <h3 id="journey-summary-heading">Journey stamps</h3>
        </div>
        {hasVisit ? <button type="button" className="chip" onClick={shareJourney}>Share visit</button> : null}
      </div>
      {hasVisit ? (
        <>
          {discoveryFeedback ? <p className="journey-discovery-feedback" aria-live="polite">{discoveryFeedback}</p> : null}
          {summary.currentChapter ? <p className="journey-current">Current route: {summary.currentChapter.name}{currentStopName ? `, ${currentStopName}` : ""}.</p> : null}
          {currentDiscovery ? <p className="journey-current">Current field note: {currentDiscovery.title}.</p> : null}
          <ul className="journey-stamps" aria-label="This visit's progress">
            <li><span aria-hidden="true">↗</span>{summary.routes.length} {summary.routes.length === 1 ? "route visited" : "routes visited"}</li>
            <li><span aria-hidden="true">✓</span>{summary.completedRoutes.length} {summary.completedRoutes.length === 1 ? "route completed" : "routes completed"}</li>
            <li><span aria-hidden="true">●</span>{summary.stopCount} {summary.stopCount === 1 ? "stop" : "stops"}</li>
            <li><span aria-hidden="true">✳</span>{summary.discoveries.length} {summary.discoveries.length === 1 ? "field note" : "field notes"}</li>
          </ul>
          {summary.neighborhoods.length ? <p className="journey-neighborhoods">Neighborhoods: {summary.neighborhoods.join(", ")}</p> : null}
          <p className="journey-lifetime">All visits: {summary.lifetime.routeCount} routes visited, {summary.lifetime.completedRouteCount} completed, {summary.lifetime.stopCount} stops, {summary.lifetime.discoveryCount} field notes.</p>
        </>
      ) : <p className="journey-empty">Ride a route or open a field note to collect your first stamp.</p>}
      {shareStatus ? <p className="journey-share-status" aria-live="polite">{shareStatus}</p> : null}
    </section>
  );
}
