"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import DispatchFacade from "./DispatchFacade";
import { atlas, LINE_COLORS, site } from "@/content/load";
import AskLauncher from "./AskLauncher";
import styles from "./FacadeSwitch.module.css";

const AtlasFacade = lazy(() => import("./AtlasFacade"));

function JourneyTransition({ direction }: { direction: "atlas" | "dispatch" }) {
	const beaconRoute = atlas.routes.find((route) => route.line === "blue")?.d;
	const routeSequence = [...atlas.routes].sort((a, b) => a.line === b.line ? 0 : a.line === "blue" ? -1 : 1);
	return (
		<div className={`${styles.journeyScene} ${direction === "atlas" ? styles.toAtlas : styles.toDispatch}`} aria-hidden="true" data-journey-transition={direction}>
			<svg viewBox={atlas.viewBox} preserveAspectRatio="xMidYMid meet" focusable="false">
				<defs>
					<radialGradient id="journey-glow"><stop offset="0" stopColor="#d3a758" stopOpacity=".19" /><stop offset="1" stopColor="#101820" stopOpacity="0" /></radialGradient>
					<filter id="journey-beacon-glow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="9" /></filter>
				</defs>
				<rect width="1200" height="470" fill="url(#journey-glow)" />
				<g className={styles.cityReveal}>
					{atlas.buildings.map((building) => <path key={building.name} d={building.d} />)}
				</g>
				<g className={styles.routeReveal}>
					{routeSequence.map((route, index) => <path key={`${route.line}-${route.d}`} d={route.d} pathLength={1} style={{ stroke: LINE_COLORS[route.line], animationDelay: `${140 + index * 130}ms` }} />)}
				</g>
				{beaconRoute ? <g className={styles.beacon}>
					<circle r="14" filter="url(#journey-beacon-glow)" />
					<circle r="6" />
					<animateMotion dur="690ms" begin="60ms" fill="freeze" path={beaconRoute} keyPoints={direction === "atlas" ? "0;1" : "1;0"} keyTimes="0;1" calcMode="linear" />
				</g> : null}
			</svg>
			<img className={styles.towerDrawing} src="/portfolio/art/willis-tower.svg" alt="" />
		</div>
	);
}

export default function FacadeSwitch() {
  const [facade, setFacade] = useState<"dispatch" | "atlas">("dispatch");
  const [journeyCue, setJourneyCue] = useState<"atlas" | "dispatch" | null>(null);
  const lastFacade = useRef<"dispatch" | "atlas" | null>(null);
  const cueTimer = useRef<number | null>(null);

  const showJourneyCue = (next: "dispatch" | "atlas") => {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			setJourneyCue(null);
			return;
		}
    setJourneyCue(next);
    if (cueTimer.current !== null) window.clearTimeout(cueTimer.current);
    cueTimer.current = window.setTimeout(() => setJourneyCue(null), 980);
  };

  useEffect(() => {
    const syncFromHash = () => {
      if (typeof window === "undefined") return;
      // The Atlas owns its mode hashes: #atlas is the chooser, #atlas-ride the
      // walkthrough, #atlas-explore and the legacy #map free roam.
      const next = ["#atlas", "#atlas-ride", "#atlas-explore", "#map", "#view-atlas"].includes(window.location.hash) ? "atlas" : "dispatch";
      if (lastFacade.current !== null && lastFacade.current !== next) showJourneyCue(next);
      lastFacade.current = next;
      setFacade(next);
    };

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => {
      window.removeEventListener("hashchange", syncFromHash);
      if (cueTimer.current !== null) window.clearTimeout(cueTimer.current);
    };
  }, []);

  useEffect(() => {
    const captureReturn = (event: Event) => {
      if (event.type === "click" && (event as MouseEvent).button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (!link) return;
      try {
        const projectUrl = new URL(link.href, window.location.href);
        const match = projectUrl.origin === window.location.origin && projectUrl.pathname.match(/^\/portfolio\/projects\/([^/]+)\/?$/);
        if (!match) return;
        const ride = document.querySelector<HTMLElement>("#atlas-ride");
        sessionStorage.setItem(`portfolio:return:${match[1]}`, JSON.stringify({
          href: `${window.location.pathname}${window.location.search}${window.location.hash}`,
          scrollY: Math.round(window.scrollY),
          rideChapter: window.location.hash === "#atlas-ride" ? ride?.dataset.guideChapter : undefined,
          ridePhase: window.location.hash === "#atlas-ride" ? Number(ride?.dataset.guidePhase) : undefined,
          savedAt: Date.now(),
        }));
      } catch {
        // Regular browser history remains the fallback when storage is unavailable.
      }
    };
    document.addEventListener("click", captureReturn, true);
    return () => {
      document.removeEventListener("click", captureReturn, true);
    };
  }, []);

  useEffect(() => {
    let restore: { scrollY: number; rideChapter?: string; ridePhase?: number } | null = null;
    try {
      const raw = sessionStorage.getItem("portfolio:return-scroll");
      if (raw) restore = JSON.parse(raw) as { scrollY: number; rideChapter?: string; ridePhase?: number };
    } catch {
      return;
    }
    if (!restore || !Number.isFinite(restore.scrollY) || restore.scrollY < 0) return;
    sessionStorage.removeItem("portfolio:return-scroll");
    const atlasHash = ["#atlas", "#atlas-ride", "#atlas-explore", "#map", "#view-atlas"].includes(window.location.hash);
    if (window.location.hash === "#atlas-ride" && restore.rideChapter && Number.isFinite(restore.ridePhase)) {
      sessionStorage.setItem("portfolio:return-ride", JSON.stringify({ chapter: restore.rideChapter, phase: restore.ridePhase }));
      return;
    }
    const hasFilterState = new URLSearchParams(window.location.search).has("q") || new URLSearchParams(window.location.search).has("tag");
    const restoreWhenReady = () => {
      const atlasReady = !atlasHash || (document.querySelector("#view-atlas") && !document.querySelector(".atlas-loading") && (window.location.hash !== "#atlas-ride" || document.querySelector("#atlas-ride .ride-stage")));
      const dispatchReady = atlasHash || !hasFilterState || document.querySelector('.filter-bar[data-filter-ready="true"]');
      if (!atlasReady || !dispatchReady) return false;
      window.scrollTo(0, restore!.scrollY);
      return true;
    };
    if (restoreWhenReady()) return;
    const observer = new MutationObserver(() => {
      if (restoreWhenReady()) observer.disconnect();
    });
    observer.observe(document.documentElement, { attributes: true, childList: true, subtree: true, attributeFilter: ["data-filter-ready"] });
    return () => observer.disconnect();
  }, []);

  const setFacadeWithHash = (next: "dispatch" | "atlas") => {
    if (next !== facade) showJourneyCue(next);
    lastFacade.current = next;
    setFacade(next);
    if (typeof window === "undefined") return;
    if (next !== facade) window.scrollTo({ top: 0, behavior: "instant" });
    const nextUrl = new URL(window.location.href);
    nextUrl.hash = next === "atlas" ? "#atlas" : "";
    if (window.location.href !== nextUrl.href) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  };

  useEffect(() => {
    const next =
      facade === "dispatch"
        ? "Aditya Patel: The Dispatch"
        : "Aditya Patel: The Atlas";
    // Keep the selected facade title when lazy content hydrates.
    const syncTitle = () => { if (document.title !== next) document.title = next; };
    syncTitle();
    const observer = new MutationObserver(syncTitle);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [facade]);

  return (
    <>
      <a className="skip-link" href={facade === "atlas" ? "#view-atlas" : "#view-dispatch"} onClick={(event) => { event.preventDefault(); document.getElementById(facade === "atlas" ? "view-atlas" : "view-dispatch")?.focus(); }}>Skip to content</a>
      <div className="concept-bar" id="concept-bar" data-facade={facade} role="region" aria-label="Facade switch">
        <div className="concept-bar-inner">
          <span className="concept-title">{site.owner}</span>
          <div className="seg" role="group" aria-label="Choose a facade">
            <button
              type="button"
              id="btn-dispatch"
              aria-pressed={facade === "dispatch"}
              onClick={() => setFacadeWithHash("dispatch")}
            >
              {site.facades.dispatch.name}
            </button>
            <button
              type="button"
              id="btn-atlas"
              aria-pressed={facade === "atlas"}
              onClick={() => setFacadeWithHash("atlas")}
            >
              {site.facades.atlas.name}
            </button>
          </div>
        </div>
      </div>
      {journeyCue ? (
        <JourneyTransition direction={journeyCue} />
      ) : null}
      {facade === "dispatch" ? <DispatchFacade /> : <Suspense fallback={<div className="atlas-loading" role="status">Opening the Atlas…</div>}><AtlasFacade /></Suspense>}
      <AskLauncher />
    </>
  );
}
