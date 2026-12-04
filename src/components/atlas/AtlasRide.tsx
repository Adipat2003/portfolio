"use client";

import type { RiverLandmark } from "@/content/river-landmarks";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import AtlasMap from "@/components/atlas/AtlasMap";
import AtlasScene from "@/components/atlas/AtlasScene";
import TrainSprite from "@/components/atlas/TrainSprite";
import WillisRiverfront from "@/components/atlas/WillisRiverfront";
import type { CitywideHandoff } from "@/components/atlas/CtaRailMap";
import type { TowerOrbit } from "@/components/atlas/WillisTowerOrbit";
import { guidedStops } from "@/lib/atlas-guided-route";
import { useWillisLighting } from "@/components/chicago/WillisLighting";
import AskBox from "@/components/AskBox";
import { clampedCamera } from "@/content/cta-geometry";
import { jumpInstantly, motionEase, ridePhaseAtProgress, ridePhaseOffset, rideSkipOffset, rideSnapPhase, springRide } from "@/content/ride-navigation";
import CtaLive from "@/components/atlas/CtaLive";
import { atlas, landmarkNote, LINE_COLORS, stations, site } from "@/content/load";
import { moveOrbit, WILLIS_ORBIT_DEFAULT, WILLIS_TOWER } from "@/content/willis-tower";

/**
 * The Night Ride: the secondary portfolio tour inside Atlas.
 *
 * One tall scroll track, one sticky stage, one experience on every screen
 * size. Animation frames settle the camera between stop focuses,
 * moves the you-are-here train (the glowing one) along the stop polyline,
 * deepens the sky from dusk through night toward dawn, and swaps the overlay
 * card as each phase arrives. The stops are project stations and the terminal,
 * where the ticket-booth ask box answers questions from inside the scene. Project
 * figures stay with their owning station instead of becoming separate stops.
 * Clicking a station on
 * the map or a dot on the trip strip jumps the ride to that stop.
 *
 * Phones get the same ride with lighter geometry (shorter phases, gentler
 * zoom, dynamic viewport heights), not a different product. Under
 * prefers-reduced-motion the lerps snap instantly, so the same content
 * arrives without motion, and the Dispatch remains the canonical readable
 * surface.
 */

const [, , vw, vh] = atlas.viewBox.split(/\s+/).map(Number);

type Stop =
	| { kind: "station"; slug: string; label: string; x: number; y: number }
	| { kind: "terminal"; label: string; x: number; y: number };

/** The journey: west to east across project stations, then the terminal. */
const stops: Stop[] = [
	...[...stations]
		.sort((a, b) => a.station.cx - b.station.cx)
		.map((s) => ({
			kind: "station" as const,
			slug: s.slug,
			label: s.station.label,
			x: s.station.cx,
			y: s.station.cy,
		})),
].sort((a, b) => a.x - b.x);

/** The terminal ends the line at the east edge: the ticket booth lives here. */
const TERMINAL: Stop = { kind: "terminal", label: "The terminal", x: 1140, y: 300 };
stops.push(TERMINAL);

type Focus = { x: number; y: number; zoom: number };
type LandmarkFocus = Pick<Focus, "x" | "y"> & { height: number; name: string };

const wideFocus: Focus = { x: vw / 2, y: vh / 2 - 30, zoom: 1 };

function rideFocuses(narrow: boolean): Focus[] {
	const destinations = stops.map(({ x, y, kind }) => ({
		x, y, zoom: kind === "terminal" ? (narrow ? 1.15 : 1.3) : (narrow ? 1.3 : 2),
	}));
	return [wideFocus, ...destinations, destinations[destinations.length - 1]];
}

const desktopFocuses = rideFocuses(false);
const mobileFocuses = rideFocuses(true);

/** Train polyline: enters from the west edge and parks at the terminal.
    The exit point used to sit past the viewBox, so the train clipped off
    the map during the outro; now it arrives and stays, which is what
    "end of the line" should look like. */
const rail: Array<{ x: number; y: number }> = [
	{ x: Math.max(-30, stops[0].x - 170), y: stops[0].y + 70 },
	...stops.map((s) => ({ x: s.x, y: s.y })),
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Sky color helpers: the ride deepens the dusk into night, then lifts it
    toward a pre-dawn glow, all inside the ride stage. */
const hexToRgb = (hex: string): number[] => {
	const h = hex.trim().replace("#", "");
	const full = h.length === 3
		? h
				.split("")
				.map((c) => c + c)
				.join("")
		: h;
	return [
		parseInt(full.slice(0, 2), 16),
		parseInt(full.slice(2, 4), 16),
		parseInt(full.slice(4, 6), 16),
	];
};
const mixRgb = (a: number[], b: number[], t: number): number[] =>
	a.map((v, i) => v + (b[i] - v) * t);
const rgbCss = (c: number[]): string =>
	`rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`;
const PREDAWN: number[][] = [hexToRgb("#241d38"), hexToRgb("#3a2a4a"), hexToRgb("#5c3f52")];

function stopAccent(stop: Stop): string {
	if (stop.kind === "station") {
		return LINE_COLORS[stations.find((st) => st.slug === stop.slug)!.project.line];
	}
	return "var(--night-ink)";
}

/** The overlay card: a landmark, a station, a figure, or a hint. */
function RideCard({ stop, landmark, guided }: {
	stop: Stop | null;
	landmark: string | null;
	guided: boolean;
}) {
	const building = landmark ? atlas.buildings.find((b) => b.name === landmark) ?? null : null;
	const note = landmark ? landmarkNote(landmark) : null;
	const stationRecord =
		stop && stop.kind === "station" ? stations.find((st) => st.slug === stop.slug)! : null;

	if (building) {
		return (
			<div className="chi-card" key={building.name}>
				<h3>{building.name}</h3>
				<p className="chi-feature">{building.feature}</p>
				{note ? <p className="chi-note">{note}</p> : null}
			</div>
		);
	}
	if (stationRecord) {
		return (
			<div className="chi-card station-card" key={stationRecord.slug}>
				{!guided ? (
					<>
						<span
							className="line-band-dot"
							aria-hidden="true"
							style={{ background: LINE_COLORS[stationRecord.project.line] }}
						/>
						<p className="sign">{stationRecord.station.label}</p>
					</>
				) : null}
				<h3>
					<a href={`/portfolio/projects/${stationRecord.slug}/`}>{stationRecord.project.title}</a>
				</h3>
				<p className="chi-feature">{stationRecord.project.summary}</p>
				{stationRecord.project.figures.length > 0 ? (
					<ul className="station-evidence" aria-label={`${stationRecord.project.title} figures`}>
						{stationRecord.project.figures.map((figure) => (
							<li key={`${figure.value}-${figure.label}`}>
								<div className="station-evidence-heading">
									<b>{figure.value}</b>
									<span>{figure.kind}</span>
								</div>
								<p>{figure.label}</p>
								<small>Source: {figure.source}</small>
							</li>
						))}
					</ul>
				) : null}
			</div>
		);
	}
	return (
		<div className="chi-card">
			<p className="chi-hint">
				{stop === null
					? "Your train is the glowing one. Scroll to ride."
					: "End of the line. Scroll on for the dawn."}
			</p>
		</div>
	);
}

export default function AtlasRide({ destination, onCitywide }: {
	destination?: { key: RiverLandmark | null };
	onCitywide: (key: RiverLandmark | null, handoff?: CitywideHandoff) => void;
}) {
	const rideRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const stripRef = useRef<HTMLDivElement>(null);
	const overlayRef = useRef<HTMLDivElement>(null);
	const svgRef = useRef<SVGSVGElement>(null);
	const trainRef = useRef<SVGGElement>(null);
	const phaseRef = useRef(0);
	const wakeScene = useRef<(() => void) | null>(null);
	const interruptSnap = useRef<(() => void) | null>(null);
	const directJump = useRef(false);
	const returningDowntown = useRef(false);

	const [phase, setPhase] = useState(0);
	const [entryOpen, setEntryOpen] = useState(() =>
		typeof window !== "undefined" && !["#map", "#atlas-ride"].includes(window.location.hash));
	const entryRef = useRef(entryOpen);
	const [entryVisited, setEntryVisited] = useState(entryOpen);
	const [exploring, setExploring] = useState(entryOpen);
	const exploringRef = useRef(entryOpen);
	const resumeStop = useRef<number | null>(null);
	const [guideProgress, setGuideProgress] = useState(0);
	const [stageVisible, setStageVisible] = useState(true);
	const guided = entryOpen && !exploring;
	const setExplore = useCallback((on: boolean) => {
		exploringRef.current = on;
		if (!on) resumeStop.current = null;
		setExploring(on);
	}, []);
	const [cityView, setCityView] = useState(WILLIS_ORBIT_DEFAULT);
	const projectFocus = useRef<number | null>(null);
	const lastProject = useRef(1);
	const returnToCity = useRef<HTMLButtonElement>(null);
	const simpleFocus = useRef(false);
	const dismissEntry = useCallback(() => {
		if (!entryRef.current) return;
		entryRef.current = false;
		setEntryOpen(false);
	}, []);
	const [landmark, setLandmark] = useState<string | null>(null);
	const [towerView, setTowerView] = useState(WILLIS_ORBIT_DEFAULT);
	const willisOpen = landmark === WILLIS_TOWER;
	const riverfrontOpen = entryOpen || willisOpen;
	const lighting = useWillisLighting(riverfrontOpen);
	const wasWillisOpen = useRef(false);
	const willisOpener = useRef<HTMLButtonElement | null>(null);
	const landmarkFocusRef = useRef<LandmarkFocus | null>(null);

	const towerOrbit: TowerOrbit = {
		view: towerView,
		lighting,
		adjust: (yaw, pitch, zoom) => setTowerView((current) => moveOrbit(current, yaw, pitch, zoom)),
		reset: () => setTowerView(WILLIS_ORBIT_DEFAULT),
	};

	const cityOrbit: TowerOrbit = {
		view: cityView,
		lighting,
		minZoom: .48,
		adjust: (yaw, pitch, zoom) => setCityView((current) => moveOrbit(current, yaw, pitch, zoom, .48)),
		reset: () => setCityView(WILLIS_ORBIT_DEFAULT),
	};

	function openCity() {
		if (phase > 0 && phase < stops.length) lastProject.current = phase;
		interruptSnap.current?.();
		projectFocus.current = null;
		setLandmark(null);
		entryRef.current = true;
		setExplore(true);
		setEntryVisited(true);
		setEntryOpen(true);
	}

	useEffect(() => {
		if (!destination) return;
		returningDowntown.current = true;
		openCity();
		window.scrollTo({ top: 0, behavior: "instant" });
		requestAnimationFrame(() => stageRef.current?.querySelector<HTMLElement>(".riverfront-canvas")?.focus({ preventScroll: true }));
	}, [destination]);

	function openProjects() {
		projectFocus.current = lastProject.current;
		jumpToPhase(lastProject.current);
	}

	function resumeRide() {
		const target = resumeStop.current ?? guideProgress;
		if (target > 0) projectFocus.current = Math.round(target);
		jumpToPhase(target);
	}

	function exploreCity() {
		if (phase > 0 && phase <= guidedStops.length) lastProject.current = phase;
		interruptSnap.current?.();
		setExplore(true);
	}

	function selectGuidedStop(id: string | null) {
		const index = guidedStops.findIndex((station) => station.id === id);
		resumeStop.current = index < 0 ? null : index + 1;
	}

	function stationDetails(id: string) {
		const station = guidedStops.find((item) => item.id === id);
		const project = stops.find((item) => item.kind === "station" && item.slug === station?.slug);
		return project ? <RideCard stop={project} landmark={null} guided /> : null;
	}

	useLayoutEffect(() => {
		if (riverfrontOpen && !guided) return;
		if (projectFocus.current === phase) {
			const heading = stageRef.current?.querySelector<HTMLElement>(
				".station-card h3 a, .terminal-card input, .terminal-continue",
			);
			heading?.focus({ preventScroll: true });
			projectFocus.current = null;
		} else if (simpleFocus.current) {
			returnToCity.current?.focus({ preventScroll: true });
			simpleFocus.current = false;
		}
	}, [phase, riverfrontOpen, guided]);

	useLayoutEffect(() => {
		if (wasWillisOpen.current && !willisOpen && document.activeElement === document.body) {
			const opener = willisOpener.current ?? svgRef.current?.querySelector<SVGGElement>(`g[aria-label^="${WILLIS_TOWER}:"]`);
			opener?.focus({ preventScroll: true });
		}
		wasWillisOpen.current = willisOpen;
	}, [willisOpen]);

	function selectLandmark(name: string | null, opener?: HTMLButtonElement) {
		dismissEntry();
		interruptSnap.current?.();
		if (name === WILLIS_TOWER && !willisOpen) {
			willisOpener.current = opener ?? null;
			towerOrbit.reset();
		}
		setLandmark(name);
	}

	useLayoutEffect(() => {
		const group = landmark && svgRef.current?.querySelector<SVGGElement>(`g[aria-label^="${landmark}:"] > g`);
		const box = group ? group.getBBox() : null;
		landmarkFocusRef.current = box && landmark ? {
			name: landmark,
			x: box.x + box.width / 2,
			y: box.y + box.height / 2,
			height: box.height,
		} : null;
		wakeScene.current?.();
	}, [landmark]);

	const stop = phase >= 1 && phase <= stops.length ? stops[phase - 1] : null;

	useEffect(() => {
		const ride = rideRef.current;
		const stage = stageRef.current;
		const svg = svgRef.current;
		const strip = stripRef.current;
		const overlay = overlayRef.current;
		const trainSprite = trainRef.current;
		const bar = document.getElementById("concept-bar");
		if (!ride || !stage || !svg || !strip || !overlay || !trainSprite || !bar) return;

		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
		const narrow = window.matchMedia("(max-width: 860px)");
		const cam = { ...wideFocus };
		let anchorY = narrow.matches ? .6 : .5;
		const pos = { ...rail[0] };
		const rootCss = getComputedStyle(document.documentElement);
		const dusk = (["--atlas-sky-1", "--atlas-sky-2", "--atlas-sky-3"] as const).map((key) =>
			hexToRgb(rootCss.getPropertyValue(key)),
		);
		const night = dusk.map((color) => color.map((value) => value * 0.42));

		const measure = () => {
			const headerHeight = Math.round(bar.getBoundingClientRect().height);
			stage.style.setProperty("--bar-h", `${headerHeight}px`);
			const bounds = ride.getBoundingClientRect();
			const stageBounds = stage.getBoundingClientRect();
			const css = getComputedStyle(svg!);
			const chromeBottom = Math.max(headerHeight, strip.offsetTop + strip.offsetHeight);
			stage.style.setProperty("--ride-chrome-bottom", `${chromeBottom}px`);
			return {
				rideTop: bounds.top + window.scrollY,
				rideHeight: bounds.height,
				viewportHeight: stageBounds.height,
				travel: Math.max(1, bounds.height - stageBounds.height),
				chromeBottom,
				cardTop: overlay.offsetTop,
				cardWidth: overlay.clientWidth,
				stage: { width: stage.clientWidth, height: stage.clientHeight },
				map: { width: svg.clientWidth, height: svg.clientHeight, left: parseFloat(css.left) || 0, top: parseFloat(css.top) || 0 },
			};
		};

		let layout: ReturnType<typeof measure> | undefined;
		let raf: number | null = null;
		let previousFrame: number | null = null;
		let previousProgress = -1;
		let spring: ReturnType<typeof springRide> | undefined;
		let previousStageOffset = -1;
		let previousTransform = "";
		let previousTrain = "";

		const schedule = () => {
			if (raf === null) raf = requestAnimationFrame(tick);
		};
		const resize = () => {
			layout = undefined;
			schedule();
		};

		const tick = (now: number) => {
			raf = null;
			const elapsed = previousFrame === null ? 1000 / 60 : now - previousFrame;
			const { rideTop, travel, chromeBottom, cardTop, cardWidth, stage: stageSize, map } = layout ??= measure();
			if (!map.width || !stageSize.height) return;

			const scrollY = window.scrollY;
			const stageOffset = Math.max(0, rideTop - scrollY);
			if (stageOffset !== previousStageOffset) {
				stage.style.setProperty("--entry-stage-offset", `${stageOffset}px`);
				previousStageOffset = stageOffset;
			}
			const targetProgress = Math.min(1, Math.max(0, (scrollY - rideTop) / travel));
			const exploringCity = entryRef.current && exploringRef.current;
			const instant = directJump.current || reduce.matches;
			directJump.current = false;
			if (!spring || instant) {
				spring = { progress: targetProgress, velocity: 0 };
			} else if (exploringCity) {
				spring.velocity = 0;
			} else {
				spring = springRide(spring, targetProgress, elapsed);
			}
			const progress = spring.progress;
			const riding = !exploringCity && progress !== targetProgress;
			const position = Number(ridePhaseAtProgress(progress, stops.length).toFixed(4));
			const next = Math.round(position);
			if (entryRef.current && !exploringRef.current) {
				setGuideProgress(position);
				if (next > 0 && next <= guidedStops.length) lastProject.current = next;
			}
			if (next !== phaseRef.current) {
				phaseRef.current = next;
				setPhase(next);
				if (landmarkFocusRef.current?.name !== WILLIS_TOWER) {
					setLandmark(null);
					landmarkFocusRef.current = null;
				}
			}

			const focuses = narrow.matches ? mobileFocuses : desktopFocuses;
			const i = Math.min(focuses.length - 2, Math.floor(position));
			// Continuous movement through each stop, including small mouse-wheel steps.
			const fraction = position - i;
			const focus = landmarkFocusRef.current;
			const landmarkFocus = focus?.name === WILLIS_TOWER ? null : focus;
			const landmarkTop = chromeBottom + 16;
			const cardBelow = narrow.matches && cardWidth > stageSize.width * .58;
			const landmarkBottom = cardBelow ? cardTop - 14 : stageSize.height - 16;
			const target = landmarkFocus ? {
				...landmarkFocus,
				zoom: Math.min(narrow.matches ? 1.5 : 1.9, Math.max(1, landmarkBottom - landmarkTop) /
					(landmarkFocus.height * Math.min(map.width / vw, map.height / vh))),
			} : {
				x: lerp(focuses[i].x, focuses[i + 1].x, fraction),
				y: lerp(focuses[i].y, focuses[i + 1].y, fraction),
				zoom: lerp(focuses[i].zoom, focuses[i + 1].zoom, fraction),
			};
			const targetAnchor = landmarkFocus ? (landmarkTop + landmarkBottom) / (2 * stageSize.height)
				: narrow.matches ? (next === 0 ? .6 : .42) : .5;

			const trainIndex = Math.min(i, rail.length - 2);
			const trainFraction = Math.min(1, position - trainIndex);
			const train = {
				x: lerp(rail[trainIndex].x, rail[trainIndex + 1].x, trainFraction),
				y: lerp(rail[trainIndex].y, rail[trainIndex + 1].y, trainFraction),
			};
			const remaining = Math.max(
				Math.abs(target.x - cam.x), Math.abs(target.y - cam.y), Math.abs(target.zoom - cam.zoom) * 100,
				Math.abs(targetAnchor - anchorY) * stageSize.height,
				Math.abs(train.x - pos.x), Math.abs(train.y - pos.y),
			);
			const followingScroll = progress !== previousProgress && previousProgress >= 0 && !landmarkFocus;
			const settling = !instant && !followingScroll && remaining > .2;
			const ease = settling ? motionEase(elapsed, false, 110) : 1;
			cam.x = lerp(cam.x, target.x, ease);
			cam.y = lerp(cam.y, target.y, ease);
			cam.zoom = lerp(cam.zoom, target.zoom, ease);
			anchorY = lerp(anchorY, targetAnchor, ease);
			pos.x = lerp(pos.x, train.x, ease);
			pos.y = lerp(pos.y, train.y, ease);

			const camera = clampedCamera(map, stageSize, cam, { width: vw, height: vh }, anchorY);
			const transform = `translate(${camera.x.toFixed(2)}px,${camera.y.toFixed(2)}px) scale(${camera.zoom.toFixed(4)})`;
			const trainTransform = `translate(${pos.x.toFixed(1)} ${pos.y.toFixed(1)})`;
			if (transform !== previousTransform) {
				svg.style.transform = transform;
				previousTransform = transform;
			}
			if (trainTransform !== previousTrain) {
				trainSprite.setAttribute("transform", trainTransform);
				previousTrain = trainTransform;
			}

			if (progress !== previousProgress) {
				const skyT = Math.min(1, progress / .55);
				const dawnT = Math.max(0, (progress - .55) / .45);
				dusk.forEach((from, k) => {
					stage.style.setProperty(`--atlas-sky-${k + 1}`, rgbCss(mixRgb(mixRgb(from, night[k], skyT), PREDAWN[k], dawnT)));
				});
				stage.style.setProperty("--dawn", dawnT.toFixed(3));
				stage.style.setProperty("--ride-progress", progress.toFixed(4));
				previousProgress = progress;
			}

			// Leave no frame loop running while the scene is idle.
			previousFrame = settling || riding ? now : null;
			if (settling || riding) schedule();
		};

		const quietMs = 200;
		let lastInput = -Infinity;
		let lastScrollY = window.scrollY;
		let snapTimer: number | undefined;
		let gesture = false;
		let touching = false;
		let touchEnd: AbortController | undefined;
		let alignedStop: number | null = null;

		const cancelSnap = () => {
			window.clearTimeout(snapTimer);
			gesture = false;
			lastInput = -Infinity;
		};
		const snap = () => {
			cancelSnap();
			if (landmarkFocusRef.current || (entryRef.current && exploringRef.current)) return;
			const extent = layout ??= measure();
			const y = window.scrollY;
			const target = rideSnapPhase((y - extent.rideTop) / extent.travel, stops.length);
			if (target === null || target === alignedStop) return;
			const offset = ridePhaseOffset({ ...extent, target, stopCount: stops.length });
			alignedStop = target;
			if (Math.abs(offset - y) > 1) jumpInstantly(offset, window.scrollTo.bind(window));
		};
		const waitToSnap = () => {
			window.clearTimeout(snapTimer);
			if (gesture && !touching) snapTimer = window.setTimeout(snap, quietMs);
		};
		const onScroll = () => {
			const before = lastScrollY;
			lastScrollY = window.scrollY;
			const handoff = returningDowntown.current && lastScrollY <= 1;
			returningDowntown.current = false;
			if (before !== lastScrollY && exploringRef.current && !handoff) {
				const extent = layout ??= measure();
				const stop = resumeStop.current;
				setExplore(false);
				if (stop !== null) {
					const offset = ridePhaseOffset({ ...extent, target: stop, stopCount: stops.length });
					jumpInstantly(offset + lastScrollY - before, window.scrollTo.bind(window));
					lastScrollY = window.scrollY;
				}
			}
			schedule();
			if (before === lastScrollY || (!gesture && performance.now() - lastInput > quietMs)) return;
			const extent = layout ??= measure();
			const nearest = (y: number) => rideSnapPhase((y - extent.rideTop) / extent.travel, stops.length);
			if (!gesture) {
				const from = nearest(before);
				if (from !== null && Math.abs(ridePhaseOffset({ ...extent, target: from, stopCount: stops.length }) - before) <= 1) {
					alignedStop = from;
				}
			}
			// Leave a stop freely, even if several small wheel steps are needed.
			if (nearest(lastScrollY) !== alignedStop) alignedStop = null;
			gesture = true;
			waitToSnap();
		};
		const release = () => {
			if (!landmarkFocusRef.current) return;
			landmarkFocusRef.current = null;
			setLandmark(null);
			schedule();
		};
		const wheel = (event: WheelEvent) => {
			if (event.target instanceof Element && event.target.closest(".willis-details")) return;
			if (!event.defaultPrevented && !event.ctrlKey && !event.shiftKey &&
				Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
				directJump.current = false;
				cancelSnap();
				release();
			}
		};
		const finishTouch = () => {
			touching = false;
			touchEnd?.abort();
			waitToSnap();
		};
		const touchEndEvent = (event: Event) => {
			if ((event as TouchEvent).touches.length === 0) finishTouch();
		};
		const touchStart = (event: TouchEvent) => {
			if (event.touches.length !== 1) return;
			touching = true;
			lastInput = performance.now();
			touchEnd?.abort();
			touchEnd = new AbortController();
			const options = { passive: true, signal: touchEnd.signal };
			// A stop change can remove the card the finger started on.
			event.target?.addEventListener("touchend", touchEndEvent, options);
			event.target?.addEventListener("touchcancel", touchEndEvent, options);
			waitToSnap();
		};
		const scrollEnd = () => {
			if (touching && gesture) finishTouch();
		};
		const touchMove = (event: TouchEvent) => {
			const target = event.target;
			if (target instanceof Element && (strip.contains(target) || target.closest(".willis-details"))) return;
			if (event.touches.length === 1) {
				directJump.current = false;
				lastInput = performance.now();
				release();
				waitToSnap();
			}
		};
		const key = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				if (event.defaultPrevented) return;
				cancelSnap();
				if (exploringRef.current) {
					const extent = layout ??= measure();
					const stop = resumeStop.current;
					setExplore(false);
					const offset = stop === null
						? extent.rideTop + (spring?.progress ?? 0) * extent.travel
						: ridePhaseOffset({ ...extent, target: stop, stopCount: stops.length });
					directJump.current = true;
					jumpInstantly(offset, window.scrollTo.bind(window));
					schedule();
					return;
				}
				release();
				return;
			}
			const editing = event.target instanceof Element &&
				event.target.closest("input,textarea,select,[contenteditable]");
			const activating = event.key === " " && event.target instanceof Element && event.target.closest("button,[role=button]");
			if (!event.defaultPrevented && !editing && !activating &&
				["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) {
				cancelSnap();
				directJump.current = true;
				release();
			}
		};

		const listeners = new AbortController();
		const passive = { passive: true, signal: listeners.signal };
		window.addEventListener("scroll", onScroll, passive);
		window.addEventListener("wheel", wheel, passive);
		window.addEventListener("touchstart", touchStart, passive);
		window.addEventListener("touchmove", touchMove, passive);
		window.addEventListener("touchend", touchEndEvent, passive);
		window.addEventListener("touchcancel", touchEndEvent, passive);
		document.addEventListener("scrollend", scrollEnd, passive);
		window.addEventListener("keydown", key, { signal: listeners.signal });
		interruptSnap.current = cancelSnap;

		const visibility = new IntersectionObserver(([entry]) => setStageVisible(entry.isIntersecting));
		visibility.observe(stage);
		const observer = new ResizeObserver(resize);
		for (const element of [bar, ride, stage, strip, svg, overlay]) observer.observe(element);
		window.addEventListener("resize", resize);
		narrow.addEventListener("change", resize);
		reduce.addEventListener("change", schedule);
		wakeScene.current = schedule;
		schedule();
		return () => {
			observer.disconnect();
			visibility.disconnect();
			listeners.abort();
			touchEnd?.abort();
			cancelSnap();
			interruptSnap.current = null;
			window.removeEventListener("resize", resize);
			narrow.removeEventListener("change", resize);
			reduce.removeEventListener("change", schedule);
			if (raf !== null) cancelAnimationFrame(raf);
			wakeScene.current = null;
		};
	}, [setExplore]);

	/** Keep the active stop visible without moving the page. */
	useEffect(() => {
		const lane = stripRef.current?.querySelector<HTMLElement>(".trip-dots");
		const hit = lane?.querySelector<HTMLElement>(".trip-stop.hit");
		if (!lane || !hit) return;
		const center = hit.getBoundingClientRect().left - lane.getBoundingClientRect().left + hit.offsetWidth / 2;
		lane.scrollLeft += center - lane.clientWidth / 2;
	}, [phase]);

	function jumpToPhase(target: number) {
		if (entryRef.current) {
			interruptSnap.current?.();
			setExplore(false);
		} else selectLandmark(null);
		const ride = rideRef.current;
		if (!ride) return;
		const rideTop = ride.getBoundingClientRect().top + window.scrollY;
		const top = ridePhaseOffset({ rideTop, rideHeight: ride.offsetHeight, viewportHeight: stageRef.current?.clientHeight ?? window.innerHeight, target, stopCount: stops.length });
		directJump.current = true;
		jumpInstantly(top, window.scrollTo.bind(window));
		wakeScene.current?.();
	}

	/** Clicking a station scrolls the ride to that phase. */
	function goToStation(slug: string | null) {
		if (!slug) return;
		const index = stops.findIndex((s) => s.kind === "station" && s.slug === slug);
		if (index === -1) return;
		jumpToPhase(index + 1);
	}

	function leaveRide() {
		if (entryRef.current) {
			interruptSnap.current?.();
			setExplore(false);
		} else selectLandmark(null);
		directJump.current = true;
	}

	function skipRide() {
		leaveRide();
		const ride = rideRef.current;
		if (!ride) return;
		const rideTop = ride.getBoundingClientRect().top + window.scrollY;
		jumpInstantly(rideSkipOffset({ rideTop, rideHeight: ride.offsetHeight }), window.scrollTo.bind(window));
	}

	const activeStationSlug = stop && stop.kind === "station" ? stop.slug : null;
	const atTerminal = (!riverfrontOpen || guided) && ((stop !== null && stop.kind === "terminal") || phase > stops.length);
	const guideStop = guided && phase > 0 ? guidedStops[phase - 1] : undefined;
	const projectStop = guideStop ? stops.find((item) => item.kind === "station" && item.slug === guideStop.slug) ?? null : stop;
	const card = atTerminal ? (
		<div className="chi-card terminal-card" key="terminal">
			<CtaLive />
			<AskBox variant="panel" examples={site.ask_examples} headingId="ride-ask" heading="Ask the agent" />
			<button type="button" className="terminal-continue" onClick={skipRide}>Continue to live map</button>
		</div>
	) : <RideCard stop={landmark ? null : projectStop} landmark={landmark} guided={guided} />;

	const counter =
		phase >= 1 && phase <= stops.length && !(stop !== null && stop.kind === "terminal")
			? `STOP ${phase} OF ${stops.length}`
			: atTerminal
				? "TERMINAL"
				: "";

	return (
		<div id="atlas-ride" data-city-active={entryOpen && (exploring || phase === 0)} className={`ride${phase === 0 ? " ride-phase-0" : ""}`} ref={rideRef} style={{ ["--ride-phases" as string]: stops.length + 4 }}>
			<div className="ride-stage atlas-hero" ref={stageRef}>
				<AtlasScene>
					<div className="atlas-scroll" inert={riverfrontOpen}>
						<AtlasMap
							svgRef={svgRef}
							selected={landmark}
							onSelect={selectLandmark}
							stationSelected={landmark || atTerminal ? null : activeStationSlug}
							onSelectStation={goToStation}
							activeStation={landmark || atTerminal ? null : activeStationSlug}
							dimStations={atTerminal || landmark !== null || phase === 0}
							classNameOverride={`chi-map riding${landmark ? " figure-focus" : ""}`}
						>
							<g ref={trainRef} className="you-train" aria-hidden="true">
								<circle r="18" cx="10" cy="0" className="you-halo" />
								<g transform="scale(1.25 1)"><TrainSprite tint={LINE_COLORS.blue} /></g>
							</g>
						</AtlasMap>
					</div>

					<div className="trip-strip" ref={stripRef} role="group" aria-label="Trip progress">
						<span className="trip-dots">
							{stops.map((s, i) => (
								<button
									key={s.kind === "station" ? s.slug : `${s.kind}-${i}`}
									type="button"
									aria-label={`Jump to ${guided && s.kind === "station" ? guidedStops[i].name : s.label}`}
									aria-current={phase === i + 1 ? "step" : undefined}
									className={`trip-stop${phase === i + 1 ? " hit" : i + 1 < phase ? " past" : ""}`}
									style={{ ["--accent-dot" as string]: guided && s.kind === "station" ? guidedStops[i].color : stopAccent(s) }}
									onClick={() => jumpToPhase(i + 1)}
								>
									<i className="trip-stop-dot" aria-hidden="true" />
									<em>{s.kind === "terminal" ? "Terminal" : guided ? guidedStops[i].name : s.label}</em>
								</button>
							))}
						</span>
						<b className="strip-counter">{counter}</b>
					</div>

					<div className="ride-progress" aria-hidden="true" />

					<div className={`ride-copy${phase === 0 ? "" : " faded"}`} inert={riverfrontOpen || phase !== 0}>
						<span className="kicker">The portfolio ride</span>
						<h1>Take the scenic route.</h1>
						<p className="lede">My work, one stop at a time. Scroll to ride.</p>
						<p className="dye-note">River dye week: Chicago runs the river green ahead of St. Patrick's Day.</p>
						<div className="ride-actions">
							<button type="button" className="explore-willis" ref={phase === 0 ? returnToCity : null} onClick={openCity}>
								Explore the riverfront in 3D
							</button>
							<button type="button" className="skip-ride" onClick={skipRide}>
								Skip to the live map
							</button>
						</div>
					</div>

					<div className={`ride-overlay${atTerminal ? " terminal-overlay" : ""}`} ref={overlayRef} role="status" aria-live="polite" hidden={riverfrontOpen}>
						{!riverfrontOpen ? card : null}
					</div>

					{!riverfrontOpen && phase > 0 ? (
						<button type="button" className="atlas-city-return" ref={returnToCity} onClick={openCity}>3D city</button>
					) : null}
					{entryVisited ? (
						<WillisRiverfront key="city" orbit={cityOrbit} active={entryOpen && stageVisible} entry close={openProjects}
							guided={guided} guideProgress={guideProgress} guideStop={guideStop}
							returnLandmark={destination} explore={exploreCity} resume={resumeRide} skip={(key) => { skipRide(); onCitywide(key); }} onStation={selectGuidedStop} stationDetails={stationDetails}
							onHandoff={(camera) => onCitywide(null, { camera, arrive: leaveRide })}
							onFallback={dismissEntry}
							showSimple={() => { simpleFocus.current = true; dismissEntry(); }}>
							{guided && phase > 0 ? (
								<div className={`ride-overlay riverfront-project-card${atTerminal ? " terminal-overlay" : ""}`} role="status" aria-live="polite">{card}</div>
							) : null}
						</WillisRiverfront>
					) : null}
					{willisOpen ? <WillisRiverfront key="landmark" orbit={towerOrbit} active close={() => selectLandmark(null)} /> : null}

					<div className="dawn-glow" aria-hidden="true" />
				</AtlasScene>
			</div>
		</div>
	);
}
