"use client";

/**
 * The Atlas walkthrough controller. One mode owns the stage at a time:
 *
 * - choose: the #atlas preview with two equal doors, native scrolling until a choice.
 * - guide: the featured route or a line chapter, driven by native scroll, with
 *   the transit strip, the route menu, and one station panel.
 * - explore: independent free roam with its own camera and map tools.
 *
 * The mode is an explicit state that only a named control changes: a wheel,
 * arrow key, drag, pinch, landmark click, or station click never switches it.
 * Mode changes cancel pending settling, and each mode keeps its own scene
 * state, so returning from Explore never inherits a camera inside the ride.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import AtlasMap from "@/components/atlas/AtlasMap";
import AtlasScene from "@/components/atlas/AtlasScene";
import AtlasRouteMenu from "@/components/atlas/AtlasRouteMenu";
import StationPanel from "@/components/atlas/StationPanel";
import WillisRiverfront from "@/components/atlas/WillisRiverfront";
import type { RiverfrontMode } from "@/components/atlas/AtlasRiverfrontView";
import { chapterRoute, legInfoOn } from "@/lib/atlas-guided-route";
import { CHAPTERS, NEXT_CHAPTER, type ChapterId } from "@/content/atlas-walkthrough";
import { WELLS_STREET_BRIDGE } from "@/content/atlas-walkthrough";
import { jumpInstantly, ridePhaseAtProgress, ridePhaseOffset, rideSkipOffset, rideSettleTarget, settleEase, springRide, RIDE_IDLE_MS, RIDE_SETTLE_MS } from "@/content/ride-navigation";
import CtaLive from "@/components/atlas/CtaLive";
import AskBox from "@/components/AskBox";
import JourneySummary from "@/components/atlas/JourneySummary";
import { atlasDeepLink, getHintsEnabled, parseAtlasDeepLink, recordAtlasRoute, recordAtlasStop, setHintsEnabled } from "@/content/visitor-journey";
import { site } from "@/content/load";
import type { RiverPan } from "@/lib/atlas-river-renderer";
import { CITY_MIN_ZOOM } from "@/lib/atlas-city";
import { useWillisLighting } from "@/components/chicago/WillisLighting";
import { WILLIS_ORBIT_DEFAULT, moveOrbit } from "@/content/willis-tower";
import type { TowerOrbit } from "@/components/atlas/WillisTowerOrbit";

type Mode = RiverfrontMode;
type ChapterStopMap = Partial<Record<ChapterId, number>>;
type RideReturn = { chapter: ChapterId; phase: number };

const HASH_FOR_MODE: Record<Mode, string> = { guide: "#atlas-ride", explore: "#atlas-explore", choose: "#atlas" };
const TERMINAL_ALIGNMENT_MAX_VIEWPORTS = 2;
const INITIAL_EXPLORE_VIEW = { ...WILLIS_ORBIT_DEFAULT, pitch: 78, zoom: CITY_MIN_ZOOM };

function modeFromHash(hash: string): Mode {
	if (hash === "#atlas-ride") return "guide";
	if (hash === "#atlas-explore" || hash === "#map") return "explore";
	return "choose";
}

function readRideReturn(): RideReturn | null {
	try {
		const value = JSON.parse(sessionStorage.getItem("portfolio:return-ride") ?? "null") as { chapter?: string; phase?: number } | null;
		if (!value || typeof value.phase !== "number" || !Number.isFinite(value.phase)) return null;
		const chapter = value.chapter;
		if (chapter !== "featured" && !CHAPTERS.some((item) => item.id === chapter)) return null;
		return { chapter: chapter as ChapterId, phase: value.phase };
	} catch {
		return null;
	}
}

function readAtlasDeepLink() {
	if (typeof window === "undefined") return null;
	const url = new URL(window.location.href);
	if (!["chapter", "stop", "discovery", "place", "station"].some((key) => url.searchParams.has(key))) return null;
	return parseAtlasDeepLink(url);
}

function smoothstep(edge0: number, edge1: number, value: number) {
	const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
	return t * t * (3 - 2 * t);
}

/** The Wells Street Bridge reveal ramps in and out across the middle third of the leg. */
function revealFraction(fraction: number) {
	if (fraction < 1 / 3) return 0;
	if (fraction <= 2 / 3) return smoothstep(1 / 3, 2 / 3, fraction);
	return smoothstep(0, 1 / 3, 1 - fraction);
}

export default function AtlasRide() {
	const rideRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const stripRef = useRef<HTMLDivElement>(null);
	const [deepLink] = useState(readAtlasDeepLink);
	const [rideReturn] = useState(readRideReturn);
	const initialChapter = deepLink?.mode === "guide" ? deepLink.chapterId : rideReturn?.chapter ?? "featured";
	const directStopPhase = deepLink?.mode === "guide" && deepLink.stopId
		? chapterRoute(initialChapter).stops.findIndex((stop) => stop.id === deepLink.stopId) + 1
		: 0;
	const restoredPhase = useRef(directStopPhase > 0 ? directStopPhase : rideReturn?.phase ?? null);

	const [mode, setMode] = useState<Mode>(() => deepLink?.mode ?? modeFromHash(typeof window === "undefined" ? "" : window.location.hash));
	// Free roam keeps its own camera, hoisted so a mode round trip restores it.
	const firstExplore = useRef(mode === "explore");
	const willisLighting = useWillisLighting(mode === "explore");
	const [exploreView, setExploreView] = useState(mode === "explore" ? INITIAL_EXPLORE_VIEW : WILLIS_ORBIT_DEFAULT);
	const exploreOrbit: TowerOrbit = useMemo(() => ({
		view: exploreView,
		lighting: willisLighting,
		adjust: (yaw, pitch, zoom) => setExploreView((current) => moveOrbit(current, yaw, pitch, zoom, CITY_MIN_ZOOM)),
		setView: setExploreView,
		reset: () => setExploreView(WILLIS_ORBIT_DEFAULT),
	}), [exploreView, willisLighting]);
	const [chapter, setChapter] = useState<ChapterId>(initialChapter);
	const [initialExploreContext, setInitialExploreContext] = useState(deepLink?.mode === "explore" ? {
		discoveryId: deepLink.discoveryId,
		landmarkId: deepLink.landmarkId,
		stationId: deepLink.stationId,
	} : undefined);
	const settled = useRef<ChapterStopMap>({});
	const [menuOpen, setMenuOpen] = useState(false);
	const [rideHelpOpen, setRideHelpOpen] = useState(true);
	const [coarsePointer, setCoarsePointer] = useState(false);
	const rideHelpTrigger = useRef<HTMLButtonElement>(null);
	const restartFocus = useRef(false);
	const closeMenu = useCallback(() => setMenuOpen(false), []);
	const followMode = useRef(false);
	const [explorePan, setExplorePan] = useState<RiverPan>([0, 0]);

	const route = useMemo(() => chapterRoute(chapter), [chapter]);
	const guided = mode === "guide";
	const declaredStops = route.stops.length - 1;

	// Deep links and browser navigation pick the mode; a named control changes
	// it and records the hash so Back returns to the previous mode.
	const changeMode = useCallback((next: Mode) => {
		if (next === mode) return;
		if (next !== "explore") setInitialExploreContext(undefined);
		if (next === "explore" && !firstExplore.current) {
			setExploreView(INITIAL_EXPLORE_VIEW);
			setExplorePan([0, 0]);
			firstExplore.current = true;
		}
		const url = new URL(window.location.href);
		for (const key of ["chapter", "stop", "discovery", "place"]) url.searchParams.delete(key);
		url.hash = HASH_FOR_MODE[next];
		window.history.pushState(window.history.state, "", url);
		window.scrollTo({ top: 0, behavior: "instant" });
		followMode.current = true;
		setMode(next);
	}, [mode]);

	useLayoutEffect(() => {
		if (!followMode.current) return;
		followMode.current = false;
		stageRef.current?.querySelector<HTMLElement>(guided ? ".trip-stop[aria-current=step], .trip-stop" : "#willis-heading")
			?.focus({ preventScroll: true });
	}, [mode, guided]);

	useEffect(() => {
		const sync = () => {
			const next = modeFromHash(window.location.hash);
			const link = readAtlasDeepLink();
			if (link?.mode === "guide") {
				setChapter(link.chapterId);
				const index = link.stopId ? chapterRoute(link.chapterId).stops.findIndex((stop) => stop.id === link.stopId) : -1;
				restoredPhase.current = index >= 0 ? index + 1 : null;
			}
			setInitialExploreContext(link?.mode === "explore" ? { discoveryId: link.discoveryId, landmarkId: link.landmarkId, stationId: link.stationId } : undefined);
			if (next === "explore" && !firstExplore.current) {
				setExploreView(INITIAL_EXPLORE_VIEW);
				setExplorePan([0, 0]);
				firstExplore.current = true;
			}
			setMode(next);
		};
		window.addEventListener("hashchange", sync);
		window.addEventListener("popstate", sync);
		return () => {
			window.removeEventListener("hashchange", sync);
			window.removeEventListener("popstate", sync);
		};
	}, []);

	const [phase, setPhase] = useState(0);
	const alignActiveStop = useCallback(() => {
		if (!guided) return;
		const lane = stripRef.current?.querySelector<HTMLElement>(".trip-dots");
		const active = lane?.querySelector<HTMLElement>(".trip-stop[aria-current=step]");
		if (!lane || !active) return;
		const left = active.getBoundingClientRect().left - lane.getBoundingClientRect().left + lane.scrollLeft;
		const right = left + active.offsetWidth;
		if (left < lane.scrollLeft) lane.scrollLeft = left;
		else if (right > lane.scrollLeft + lane.clientWidth) lane.scrollLeft = right - lane.clientWidth;
	}, [guided]);
	useLayoutEffect(() => alignActiveStop(), [alignActiveStop, phase]);
	useEffect(() => {
		if (!guided) return;
		window.addEventListener("resize", alignActiveStop);
		return () => window.removeEventListener("resize", alignActiveStop);
	}, [alignActiveStop, guided]);
	const [arrived, setArrived] = useState<number | null>(null);
	const [liveProgress, setLiveProgress] = useState(0);
	useEffect(() => {
		if (guided) recordAtlasRoute(chapter);
	}, [guided, chapter]);
	useEffect(() => {
		if (!guided) return;
		const stopId = arrived === null ? undefined : route.stops[arrived - 1]?.id;
		const link = atlasDeepLink({ mode: "guide", chapterId: chapter, ...(stopId ? { stopId } : {}) });
		if (link) window.history.replaceState(window.history.state, "", link);
	}, [guided, chapter, arrived, route]);
	const parked = useRef<number | null>(null);
	const jumped = useRef(false);
	const sawReveal = useRef(false);
	const revealed = useRef(false);
	const idleTimer = useRef<number | undefined>(undefined);
	const sweep = useRef<number | null>(null);
	const [reduced, setReduced] = useState(false);

	// Reduced motion keeps the itinerary and drops every sweep, including the reveal.
	useEffect(() => {
		const query = window.matchMedia("(prefers-reduced-motion: reduce)");
		const sync = () => setReduced(query.matches);
		sync();
		query.addEventListener("change", sync);
		return () => query.removeEventListener("change", sync);
	}, []);

	useEffect(() => {
		const query = window.matchMedia("(pointer: coarse)");
		const sync = () => setCoarsePointer(query.matches);
		sync();
		query.addEventListener("change", sync);
		return () => query.removeEventListener("change", sync);
	}, []);

	useEffect(() => {
		setRideHelpOpen(getHintsEnabled("guide"));
	}, []);

	const arrive = useCallback((stop: number) => {
		parked.current = stop;
		settled.current[chapter] = stop;
		setArrived(stop);
		const record = route.stops[stop - 1];
		if (record) recordAtlasStop(chapter, record.id);
		if (chapter === "brn" && stop === 2 && sawReveal.current) revealed.current = true;
	}, [chapter, route]);

	const cancelSettle = useCallback(() => {
		window.clearTimeout(idleTimer.current);
		if (sweep.current !== null) {
			cancelAnimationFrame(sweep.current);
			sweep.current = null;
		}
	}, []);

	const jumpToStop = useCallback((target: number) => {
		cancelSettle();
		const ride = rideRef.current;
		const stage = stageRef.current;
		if (!ride || !stage) return;
		const rideTop = ride.getBoundingClientRect().top + window.scrollY;
		const top = ridePhaseOffset({ rideTop, rideHeight: ride.offsetHeight, viewportHeight: stage.clientHeight, target, stopCount: route.phases });
		jumped.current = true;
		jumpInstantly(top, window.scrollTo.bind(window));
		arrive(target);
		setLiveProgress(target);
		setPhase(target);
	}, [arrive, cancelSettle, route]);

	// The jump repeats after native hash navigation has positioned the page.
	useLayoutEffect(() => {
		if (!guided) return;
		const target = restoredPhase.current === null
			? settled.current[chapter] ?? 1
			: Math.min(route.phases, Math.max(1, Math.round(restoredPhase.current)));
		if (restoredPhase.current !== null) {
			settled.current[chapter] = target;
			restoredPhase.current = null;
			sessionStorage.removeItem("portfolio:return-ride");
		}
		jumpToStop(target);
		const frame = requestAnimationFrame(() => jumpToStop(target));
		return () => cancelAnimationFrame(frame);
	}, [guided, chapter, jumpToStop]);

	useEffect(() => {
		if (!guided) return;
		const ride = rideRef.current;
		const stage = stageRef.current;
		if (!ride || !stage) return;
		let layout: { rideTop: number; travel: number } | undefined;
		let raf: number | null = null;
		let previousFrame: number | null = null;
		let spring: ReturnType<typeof springRide> | undefined;
		let lastScroll = window.scrollY;
		let lastDirection = 0;
		let touches = 0;
		let lastExplicitScrollInput = Number.NEGATIVE_INFINITY;
		let scrollbarDragging = false;

		const extent = () => (layout ??= {
			rideTop: ride.getBoundingClientRect().top + window.scrollY,
			travel: Math.max(1, ride.offsetHeight - stage.clientHeight),
		});
		const offsetFor = (target: number) => ridePhaseOffset({
			rideTop: extent().rideTop,
			rideHeight: ride.offsetHeight,
			viewportHeight: stage.clientHeight,
			target,
			stopCount: route.phases,
		});
		const schedule = () => { if (raf === null) raf = requestAnimationFrame(tick); };
		const resize = () => {
			cancelSettle();
			layout = undefined;
			if (parked.current !== null) jumpToStop(parked.current);
			schedule();
		};

		const terminalAt = (position: number) => position === route.phases;
		const positionAt = (progress: number) => {
			const position = ridePhaseAtProgress(progress, route.phases);
			const stop = Math.round(position);
			return stop >= 1 && stop <= route.phases && Math.abs(offsetFor(stop) - window.scrollY) <= 1
				? stop : position;
		};
		const paint = (progress: number, position = positionAt(progress)) => {
			setLiveProgress(position);
			setPhase(Math.round(position));
			stage.style.setProperty("--ride-progress", progress.toFixed(4));
		};
		const scrollProgress = () => Math.min(1, Math.max(0, (window.scrollY - extent().rideTop) / extent().travel));
		const tick = (now: number) => {
			raf = null;
			if (sweep.current !== null) return;
			const elapsed = previousFrame === null ? 1000 / 60 : now - previousFrame;
			previousFrame = now;
			const target = scrollProgress();
			if (!spring || reduced || jumped.current) spring = { progress: target, velocity: 0 };
			else spring = springRide(spring, target, elapsed);
			jumped.current = false;
			const position = spring.progress === target ? positionAt(target) : ridePhaseAtProgress(spring.progress, route.phases);
			paint(spring.progress, position);
			if (spring.progress !== target) schedule();
			else if (parked.current !== position && (terminalAt(position) ||
				(Number.isInteger(position) && position >= 1 && position < route.phases &&
					Math.abs(offsetFor(position) - window.scrollY) <= 1))) arrive(position);
		};

		const scheduleSettle = () => {
			window.clearTimeout(idleTimer.current);
			if (!touches && !menuOpen) idleTimer.current = window.setTimeout(maybeSettle, RIDE_IDLE_MS);
		};
		const maybeSettle = () => {
			const { rideTop, travel } = extent();
			const position = ridePhaseAtProgress((window.scrollY - rideTop) / travel, route.phases);
			const target = rideSettleTarget(position, route.phases, lastDirection);
			if (target === null) return;
			const to = offsetFor(target);
			if (Math.abs(to - window.scrollY) <= 1) return;
			if (reduced) {
				jumpToStop(target);
				return;
			}
			const from = window.scrollY;
			const start = performance.now();
			const step = (now: number) => {
				const t = settleEase((now - start) / RIDE_SETTLE_MS);
				jumpInstantly(from + (to - from) * t, window.scrollTo.bind(window));
				lastScroll = window.scrollY;
				const progress = scrollProgress();
				paint(progress);
				spring = { progress, velocity: 0 };
				if (t < 1) sweep.current = requestAnimationFrame(step);
				else {
					sweep.current = null;
					arrive(target);
				}
			};
			sweep.current = requestAnimationFrame(step);
		};
		const onScroll = () => {
			const y = window.scrollY;
			schedule();
			if (y === lastScroll) return;
			if (!jumped.current && performance.now() - lastExplicitScrollInput < 400) setRideHelpOpen(false);
			lastDirection = Math.sign(y - lastScroll);
			lastScroll = y;
			cancelSettle();
			const position = positionAt(scrollProgress());
			const terminalIsParked = parked.current === route.phases;
			const shouldClearParked = !jumped.current && parked.current !== null &&
				Math.abs(offsetFor(parked.current) - y) > 1 && !(terminalIsParked && terminalAt(position));
			if (shouldClearParked) {
				if (terminalIsParked) {
					const explicitInput = scrollbarDragging || performance.now() - lastExplicitScrollInput < 400;
					// Focus and content reflow can align controls by up to two viewport heights.
					const programmaticControlScroll = !explicitInput &&
						Math.abs(offsetFor(route.phases) - y) <= stage.clientHeight * TERMINAL_ALIGNMENT_MAX_VIEWPORTS;
					if (!programmaticControlScroll) {
						parked.current = null;
						setArrived(null);
					}
				} else {
					parked.current = null;
					setArrived(null);
				}
			}
			scheduleSettle();
		};
		const onInput = () => {
			lastExplicitScrollInput = performance.now();
			cancelSettle();
			scheduleSettle();
		};
		const onPointerDown = (event: PointerEvent) => {
			const root = document.documentElement;
			const scrollbarWidth = window.innerWidth - root.clientWidth;
			if (event.button === 0 && scrollbarWidth > 0 && event.clientX >= root.clientWidth) {
				scrollbarDragging = true;
				lastExplicitScrollInput = performance.now();
			}
		};
		const onPointerUp = () => {
			if (!scrollbarDragging) return;
			scrollbarDragging = false;
			lastExplicitScrollInput = performance.now();
		};
		const onTouch = (event: TouchEvent) => {
			touches = event.touches.length;
			onInput();
		};
		const onKey = (event: KeyboardEvent) => {
			if (!["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) return;
			const target = event.target;
			if (target instanceof Element && target.closest(".terminal-card") && ["PageDown", "PageUp", "Home", "End"].includes(event.key)) return;
			if (target instanceof Element && target.closest("input,textarea,select,[role=slider],[contenteditable=true]")) return;
			if (event.key === " " && target instanceof Element && target.closest("button,a,[role=button],[role=application]")) return;
			onInput();
		};
		const listeners = new AbortController();
		const passive = { passive: true, signal: listeners.signal };
		window.addEventListener("scroll", onScroll, passive);
		window.addEventListener("wheel", onInput, passive);
		window.addEventListener("touchstart", onTouch, passive);
		window.addEventListener("touchmove", onTouch, passive);
		window.addEventListener("touchend", onTouch, passive);
		window.addEventListener("touchcancel", onTouch, passive);
		window.addEventListener("keydown", onKey, { signal: listeners.signal });
		window.addEventListener("pointerdown", onPointerDown, { capture: true, signal: listeners.signal });
		window.addEventListener("pointerup", onPointerUp, { capture: true, signal: listeners.signal });
		window.addEventListener("pointercancel", onPointerUp, { capture: true, signal: listeners.signal });
		window.addEventListener("resize", resize, { signal: listeners.signal });
		const observer = new ResizeObserver(() => { layout = undefined; schedule(); });
		observer.observe(ride);
		observer.observe(stage);
		schedule();
		return () => {
			listeners.abort();
			observer.disconnect();
			cancelSettle();
			if (raf !== null) cancelAnimationFrame(raf);
		};
	}, [guided, menuOpen, route, reduced, arrive, cancelSettle, jumpToStop]);

	// The header height drives the strip and the map tools offset.
	useLayoutEffect(() => {
		const bar = document.getElementById("concept-bar");
		const stage = stageRef.current;
		if (!bar || !stage) return;
		const measure = () => {
			const height = Math.round(bar.getBoundingClientRect().height);
			stage.style.setProperty("--bar-h", `${height}px`);
			const chrome = Math.max(height, (stripRef.current?.offsetTop ?? 0) + (stripRef.current?.offsetHeight ?? 0));
			stage.style.setProperty("--ride-chrome-bottom", `${chrome}px`);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(bar);
		observer.observe(stage);
		if (stripRef.current) observer.observe(stripRef.current);
		return () => observer.disconnect();
	}, [mode]);

	const skipRide = useCallback(() => {
		cancelSettle();
		setMenuOpen(false);
		const ride = rideRef.current;
		if (ride) {
			const rideTop = ride.getBoundingClientRect().top + window.scrollY;
			parked.current = null;
			setArrived(null);
			jumpInstantly(rideSkipOffset({ rideTop, rideHeight: ride.offsetHeight }), window.scrollTo.bind(window));
		}
		document.querySelector<HTMLAnchorElement>("#atlas-end a")?.focus({ preventScroll: true });
	}, [cancelSettle]);

	const switchFromMenu = useCallback(() => {
		setMenuOpen(false);
		changeMode(mode === "guide" ? "explore" : "guide");
	}, [changeMode, mode]);

	const selectChapter = useCallback((id: ChapterId) => {
		setMenuOpen(false);
		if (id !== chapter) setChapter(id);
		if (mode !== "guide") changeMode("guide");
	}, [changeMode, chapter, mode]);

	const enterGuideFromExplore = useCallback(() => {
		changeMode("guide");
	}, [changeMode]);

	// The reveal: the first forward crossing of the Wells Street Bridge leg.
	const leg = useMemo(() => (guided ? legInfoOn(route, liveProgress) : null), [guided, route, liveProgress]);
	const reveal = chapter === "brn" && !revealed.current && !reduced &&
		leg?.from.id === WELLS_STREET_BRIDGE.from && leg.to.id === WELLS_STREET_BRIDGE.to
		? revealFraction(leg.fraction) : 0;
	useEffect(() => {
		if (reveal > 0) sawReveal.current = true;
	}, [reveal]);

	const atTerminal = guided && arrived === route.phases;
	useEffect(() => {
		if (atTerminal) setRideHelpOpen(false);
	}, [atTerminal]);
	const nextChapter = chapter === "featured"
		? NEXT_CHAPTER
		: CHAPTERS[CHAPTERS.findIndex((item) => item.id === chapter) + 1]?.id ?? null;
	const stop = guided && arrived !== null && arrived <= declaredStops ? route.stops[arrived - 1] : null;
	const nextStop = guided ? route.stops[Math.max(0, Math.min(route.phases - 1, Math.ceil(liveProgress) - 1))] : undefined;
	const lineBadge = stop ?? (guided ? route.stops[Math.max(0, Math.min(route.phases - 1, Math.floor(liveProgress) - 1))] : null);
	const lineName = lineBadge?.lineName ?? route.stops[0].lineName;
	const compactLineName = lineName.replace(/\s+Line\b/g, "").replace(/\s+to\s+/g, " → ");
	const resumeLabel = Object.keys(settled.current).length ? "Resume ride" : "Ride the L";
	const counter = atTerminal
		? "TERMINAL"
		: phase >= 1 && phase <= declaredStops
			? `STOP ${phase} OF ${declaredStops}`
			: "";
	const compactCounter = atTerminal ? "END" : phase >= 1 && phase <= declaredStops ? `${phase} / ${declaredStops}` : "";
	useLayoutEffect(() => {
		if (!restartFocus.current || atTerminal) return;
		restartFocus.current = false;
		stripRef.current?.querySelector<HTMLElement>(".trip-stop")?.focus({ preventScroll: true });
	}, [atTerminal, phase]);

	return (
		<div id="atlas-ride" data-city-active={mode !== "guide"} data-guide-chapter={guided ? chapter : undefined} data-guide-phase={guided ? Math.round(liveProgress) : undefined} className={`ride${mode === "choose" ? " ride-preview" : ""}${phase === 0 ? " ride-phase-0" : ""}`} ref={rideRef}
			style={{ ["--ride-phases" as string]: route.phases + 4 }}>
			<div className="ride-stage atlas-hero" ref={stageRef}>
				<AtlasScene>
					<div className="atlas-scroll" aria-hidden="true">
						<AtlasMap classNameOverride="chi-map riding" />
					</div>

					{mode === "guide" ? (
						<>
							<div className="trip-strip" ref={stripRef} role="group" aria-label="Trip progress" aria-describedby="atlas-ride-controls-help">
								<button ref={rideHelpTrigger} type="button" className="atlas-ride-help-toggle" aria-label="Ride help" aria-expanded={rideHelpOpen} aria-controls="atlas-ride-help" onClick={() => {
									const opening = !rideHelpOpen;
									setRideHelpOpen(opening);
										setHintsEnabled("guide", opening);
								}}><span className="trip-help-full">Ride help</span><span className="trip-help-short" aria-hidden="true">Help</span></button>
								<span className="trip-line" role="img" aria-label={lineName} style={{ ["--line-accent" as string]: lineBadge?.color ?? route.stops[0].color }}>
									<span className="trip-line-badge" aria-hidden="true" />
									<span className="trip-line-label" data-compact={compactLineName}>{lineName}</span>
								</span>
								<span className="trip-dots">
									{route.stops.map((stop, index) => (
										<button
											key={stop.terminal ? "terminal" : stop.id}
											type="button"
											aria-label={`Jump to ${stop.name}`}
											aria-current={phase === index + 1 ? "step" : undefined}
											className={`trip-stop${phase === index + 1 ? " hit" : index + 1 < phase ? " past" : ""}${stop.covered ? "" : " is-schematic"}`}
											style={{ ["--accent-dot" as string]: stop.color }}
											onClick={() => { setRideHelpOpen(false); jumpToStop(index + 1); }}
										>
											<i className="trip-stop-dot" aria-hidden="true" />
											<em>{stop.terminal ? "Terminal" : stop.name}</em>
										</button>
									))}
								</span>
								<b className="strip-counter" aria-label={counter} data-compact={compactCounter}>{counter}</b>
								<button type="button" className="trip-strip-menu"
									aria-expanded={menuOpen} aria-haspopup="dialog"
									onClick={() => { cancelSettle(); setMenuOpen((open) => !open); }}>
									Routes
								</button>
							</div>
							{rideHelpOpen ? <aside id="atlas-ride-help" className="atlas-context-help" aria-label="Ride controls">
								<p><b>Ride</b> {coarsePointer ? "by swiping. Tap a stop to jump; connect a keyboard for arrow-key controls." : "by scrolling or using arrow or Page keys. Pick a stop to jump, or open Routes to switch lines."}</p>
								<button type="button" onClick={() => { setRideHelpOpen(false); setHintsEnabled("guide", false); requestAnimationFrame(() => rideHelpTrigger.current?.focus({ preventScroll: true })); }}>Dismiss</button>
							</aside> : null}
										<p id="atlas-ride-controls-help" className="sr-only">Scroll or use the arrow, Page Up, and Page Down keys to ride. Stop buttons jump directly. Open Routes to change chapters. Form fields and sliders keep their normal arrow-key behavior. Space activates focused buttons.</p>

							{atTerminal ? (
								<div className="ride-overlay terminal-overlay">
									<div className="chi-card terminal-card" key="terminal" role="region" aria-labelledby="terminal-title" tabIndex={0} onKeyDown={(event) => {
										if (!(event.target instanceof Element) || event.target.closest("input,textarea,select,[role=slider],[contenteditable=true]")) return;
										const key = event.key;
										if (!["PageDown", "PageUp", "Home", "End"].includes(key)) return;
										const card = event.currentTarget;
										if (card.scrollHeight <= card.clientHeight) return;
										event.preventDefault();
										const maximum = card.scrollHeight - card.clientHeight;
										const next = key === "Home" ? 0 : key === "End" ? maximum
											: card.scrollTop + (key === "PageDown" ? 1 : -1) * Math.max(120, card.clientHeight * 0.82);
										card.scrollTop = Math.max(0, Math.min(maximum, next));
									}}>
										<header className="terminal-summary">
											<p className="terminal-kicker">Your Atlas ride</p>
											<h2 id="terminal-title">End of the line</h2>
											<p>{route.name} <span aria-hidden="true">·</span> {declaredStops} stops</p>
										</header>
										<details className="terminal-transit">
											<summary>Show Loop arrivals and stations</summary>
											<CtaLive />
										</details>
										<AskBox examples={site.ask_examples} headingId="terminal-ask-heading" heading="Ask AI" variant="panel" />
										<JourneySummary />
										<div className="terminal-actions" role="group" aria-label="Continue your Atlas journey">
											{nextChapter ? (
												<button type="button" className="terminal-next-chapter" onClick={() => selectChapter(nextChapter)}>
													Next chapter <span aria-hidden="true">·</span> {chapterRoute(nextChapter).name}
												</button>
											) : null}
											<button type="button" className="terminal-next-chapter terminal-explore" onClick={() => changeMode("explore")}>Explore Chicago</button>
											<button type="button" className="terminal-next-chapter terminal-restart" onClick={() => {
								restartFocus.current = true;
												jumpToStop(1);
											}}>Ride again</button>
											<button type="button" className="terminal-continue" onClick={skipRide}>Finish ride</button>
										</div>
									</div>
								</div>
							) : (
								<StationPanel stop={stop} next={nextStop} route={route} transfer={Boolean(leg?.transfer)}
									motion={leg ? { from: leg.from, to: leg.to, lineName: leg.from.lineName, fraction: leg.fraction, transfer: leg.transfer } : undefined} />
							)}

						</>
					) : null}


				<AtlasRouteMenu open={menuOpen} chapter={chapter} mode={mode}
					onSelect={selectChapter} onMode={switchFromMenu} onSkip={skipRide}
					onClose={closeMenu} resumeLabel={resumeLabel} />

					<WillisRiverfront
						key={mode}
						orbit={exploreOrbit}
						mode={mode}
						coarsePointer={coarsePointer}
						initialExploreContext={initialExploreContext}
						route={guided ? route : undefined}
						guideProgress={guided ? liveProgress : 0}
						reveal={guided ? reveal : 0}
						guideStop={guided && arrived !== null ? route.stops[arrived - 1] : undefined}
						active
						close={() => undefined}
						enterGuide={enterGuideFromExplore}
						enterGuideLabel={resumeLabel}
						onChooseRide={() => { changeMode("guide"); }}
						onChooseExplore={() => { changeMode("explore"); }}
						onSelectStop={(id) => {
							const index = route.stopIds.indexOf(id);
							if (index >= 0) jumpToStop(index + 1);
						}}
						pan={explorePan}
						setPan={setExplorePan}
						onFallback={() => undefined}
					/>

					<div className="ride-progress" aria-hidden="true" />
					<div className="dawn-glow" aria-hidden="true" />
				</AtlasScene>
			</div>
		</div>
	);
}
