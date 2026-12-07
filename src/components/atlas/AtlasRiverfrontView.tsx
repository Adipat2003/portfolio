"use client";

import { riverLandmarks, type RiverLandmark } from "@/content/river-landmarks";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent, RefObject } from "react";
import { addWillisTower, WILLIS_ORBIT_DEFAULT } from "@/content/willis-tower";
import { addMarinaCity } from "@/lib/atlas-marina-city";
import { mountRiverRenderer, riverCamera, riverEntryZoom, RIVER_MARINA, RIVER_WILLIS } from "@/lib/atlas-river-renderer";
import { CITY_CAPTURE_ZOOM, CITY_DESCENT_ZOOM, CITY_DESTINATIONS, CITY_GPU_TILES, CITY_LABEL_ZOOM, CITY_MIN_ZOOM, CITY_OVERVIEW, cityWarmQueue, clampCityPoint, initialCityDetails, nearbyCityDetails, planCityDestination } from "@/lib/atlas-city";
import { DETAIL_LIMITS, DetailStream, detailOrigin, loadDetailIndex, selectDetailChunks } from "@/lib/atlas-detail";
import type { DetailIndex } from "@/lib/atlas-detail";
import type { CityDestination } from "@/lib/atlas-city";import type { getRiverEnvironment } from "@/lib/atlas-river-environment";
import { projectRailcar } from "@/lib/atlas-railcar";
import { orbitKeys } from "./WillisTowerOrbit";
import { guidedPosition, guidedTrain, guidedTransfer } from "@/lib/atlas-guided-route";
import { riverCtaRoutes, riverCtaStations } from "@/lib/atlas-river-cta";
import { atlasDiscoveries, type AtlasDiscovery } from "@/content/atlas-discoveries";
import { riverPointFromCoordinate } from "@/lib/atlas-geo";
import type { RiverGuide, RiverPan } from "@/lib/atlas-river-renderer";
import type { PanView, TowerOrbit } from "./WillisTowerOrbit";

type Props = {
	orbit: TowerOrbit;
	env: ReturnType<typeof getRiverEnvironment>;
	place: RiverLandmark;
	landmarkSelected?: boolean;
	snow: number;
	entry: boolean;
	autoZoom: boolean;
	onCityReady?: () => void;
	showCta: boolean;
	guided?: boolean;
	guideProgress?: number;
	guideStops?: readonly string[];
	activeStop?: string;
	exploreGuide?: RiverGuide;
	exploreOnDrag?: PanView;
	selectStop?: (id: string) => void;
	selectOtherStop?: () => void;
	pan: RiverPan;
	setPan: (pan: RiverPan) => void;
	movePan?: PanView;
	alternatePan?: PanView;
	cityFlight: { id: number; destination?: CityDestination };
	cityControls: RefObject<CityFlightControls | null>;
	selectDestination?: (destination: CityDestination) => void;
	discoveries?: readonly AtlasDiscovery[];
	activeDiscovery?: AtlasDiscovery | null;
	onSelectDiscovery?: (discovery: AtlasDiscovery | null) => void;	close: () => void;
	status: (status: "ready" | "fallback") => void;
};

export type CityFlightControls = { zoom: (factor: number) => void; interrupt: () => boolean };
type CameraPose = { view: TowerOrbit["view"]; pan: RiverPan; guide?: RiverGuide; place: Props["place"]; center: RiverPan };
type CityPin = { destination: CityDestination; x: number; y: number; width: number };

/** Warm a destination's CPU meshes before the camera commits the jump. */
export async function prepareCityDestination(point: RiverPan, zoom: number): Promise<string[]> {
	const ids = planCityDestination(point, zoom);
	await Promise.all(ids.map((id) => loadMesh(id).catch(() => null)));
	return ids;
}

const meshPromises = new Map<string, Promise<Float32Array>>();
const tilePromises = new Map<string, Promise<Float32Array>>();

function loadMesh(id: string) {
	const permanent = id === "riverfront" || id === CITY_OVERVIEW.id;
	const cache = permanent ? meshPromises : tilePromises;
	const cached = cache.get(id);
	if (cached) {
		cache.delete(id);
		cache.set(id, cached);
		return cached;
	}
	const promise = fetch(`/portfolio/atlas-river/${id}.bin.gz`).then(async (response) => {
		if (!response.ok || !response.body || typeof DecompressionStream === "undefined") {
			throw Error("Riverfront mesh unavailable");
		}
		const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
		const budget = id === "riverfront" ? 5_000_000 : id === CITY_OVERVIEW.id ? CITY_OVERVIEW.triangles * 96 : 2_000_000;
		if (!bytes.byteLength || bytes.byteLength % 96 || bytes.byteLength > budget) {
			throw Error("Invalid riverfront mesh");
		}
		return new Float32Array(bytes);
	}).catch((error) => {
		if (cache.get(id) === promise) cache.delete(id);
		throw error;
	});
	cache.set(id, promise);
	return promise;
}

export default function AtlasRiverfrontView(props: Props) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const cityBeacon = useRef<HTMLSpanElement>(null);
	const landmarkPin = useRef<HTMLSpanElement>(null);
	const cityPins = useRef<(HTMLButtonElement | null)[]>([]);
	const visibleCityPins = useRef<CityPin[]>([]);
	const interaction = useRef<HTMLDivElement>(null);
	const trainMarker = useRef<SVGGElement>(null);
	const ctaLayer = useRef<SVGSVGElement>(null);
	const [selectedStop, setSelectedStop] = useState<string | null>(null);
	const ctaFrame = useRef("");
	const current = useRef(props);
	const entryFinished = useRef(!props.autoZoom);
	const discoveryLayer = useRef<SVGSVGElement | null>(null);
	const discoveryPoints = useMemo(() => (props.discoveries ?? atlasDiscoveries).map((discovery) => {
		const point = riverPointFromCoordinate(discovery.coordinate);
		return { id: discovery.id, discovery, point };
	}), [props.discoveries]);
	const entryFactor = useRef(1);
	const redraw = useRef<(() => void) | null>(null);
	const displayed = useRef<CameraPose | null>(null);
	const flight = useRef<{ from: CameraPose; start: number; city: boolean } | null>(null);
	const rendererReady = useRef(false);
	const destinationReady = useRef(false);
	// The world point under the last cursor, and the direction of the last zoom.
	const detailAnchor = useRef<{ point: readonly [number, number] | null; lead: number }>({ point: null, lead: 0 });
	const pointer = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
	const { view, adjust } = props.orbit;
	const scaleKeyPan = (pan?: PanView): PanView | undefined => pan && ((right, forward) => {
		const scale = Math.max(1, .45 / (displayed.current?.view.zoom ?? view.zoom));
		interruptCityFlight();
		pan(right * scale, forward * scale);
	});
	const progress = props.guideProgress ?? 0;
	const train = useMemo(() => guidedTrain(progress), [progress]);
	const shownTrain = props.entry && (props.showCta || progress > .25);
	const displayedTrain = useRef(train);

	function updateCityPins(camera: ReturnType<typeof riverCamera>, element: HTMLCanvasElement, zoom: number) {
		const pins: CityPin[] = [];
		visibleCityPins.current = pins;
		const opacity = current.current.guided || element.dataset.cityOverview !== "ready" ? 0 :
			Math.max(0, Math.min(1, (CITY_LABEL_ZOOM - zoom) / (CITY_LABEL_ZOOM - CITY_CAPTURE_ZOOM)));
		const rect = opacity > 0 ? element.getBoundingClientRect() : null;
		const scene = rect && element.closest(".willis-riverfront");
		const panels = scene ? Array.from(scene.querySelectorAll(".riverfront-dock, .willis-details, details[open] > .riverfront-popover"))
			.map((panel) => panel.getBoundingClientRect()) : [];
		const header = scene?.ownerDocument.getElementById("concept-bar")?.getBoundingClientRect().bottom ?? 0;
		for (const [i, pin] of cityPins.current.entries()) {
			if (!pin) continue;
			const hide = () => {
				if (pin === document.activeElement) element.focus({ preventScroll: true });
				pin.hidden = true;
			};
			if (!rect) { hide(); continue; }
			const destination = CITY_DESTINATIONS[i];
			const [east, south] = destination.point;
			const point = [east, Math.min(850, camera.distance * .019), south] as const;
			if (camera.depthOf(point) <= 0) { hide(); continue; }
			const [left, top] = camera.project(point);
			const x = left * rect.width, y = top * rect.height - 18;
			const width = Math.max(66, destination.name.length * 8 + 14);
			if (x < width / 2 || x > rect.width - width / 2 || y < Math.max(24, header - rect.top + 24) || y > rect.height - 26) { hide(); continue; }
			if (panels.some((panel) => panel.width > 0 && panel.height > 0 &&
				rect.left + x + width / 2 > panel.left && rect.left + x - width / 2 < panel.right &&
				rect.top + y + 25 > panel.top && rect.top + y - 25 < panel.bottom)) { hide(); continue; }
			if (pins.some((other) => Math.abs(x - other.x) < (width + other.width) / 2 + 4 && Math.abs(y - other.y) < 43)) { hide(); continue; }
			pins.push({ destination, x, y, width });
			pin.style.left = `${left * 100}%`;
			pin.style.top = `${top * 100}%`;
			pin.style.setProperty("--city-label-opacity", String(opacity));
			pin.hidden = false;
		}
	}

	function updateCityBeacon(camera: ReturnType<typeof riverCamera>, element: HTMLCanvasElement, destination: CityDestination | undefined, zoom: number) {
		const beacon = cityBeacon.current;
		if (!beacon) return;
		if (!destination) { beacon.style.opacity = "0"; return; }
		const [x, z] = destination.point;
		const ground = [x, 0, z] as const;
		const height = Math.min(2400, camera.distance * .08);
		const [left, top] = camera.project(ground);
		const [tipX, tipY] = camera.project([x, height, z]);
		const opacity = Math.max(0, Math.min(1, (CITY_DESCENT_ZOOM - zoom) / .32));
		if (camera.depthOf(ground) <= 0 || left < 0 || left > 1 || top < 0 || top > 1) {
			beacon.style.opacity = "0";
			return;
		}
		const { clientWidth, clientHeight } = element;
		const dx = (tipX - left) * clientWidth;
		const dy = (tipY - top) * clientHeight;
		beacon.style.left = `${left * 100}%`;
		beacon.style.top = `${top * 100}%`;
		beacon.style.opacity = String(opacity * opacity);
		// Keep the light upright and legible when the aerial camera is nearly overhead.
		beacon.style.setProperty("--beacon-height", `${Math.max(52, Math.hypot(dx, dy)) * opacity}px`);
	}


	function updateDiscoveries(camera: ReturnType<typeof riverCamera>, element: HTMLCanvasElement) {
			const overlay = discoveryLayer.current;
			if (!overlay) return;
			const width = element.clientWidth, height = element.clientHeight;
			const placed: Array<readonly [number, number]> = [];
			for (const { id, discovery, point } of discoveryPoints) {
				const group = overlay.querySelector<SVGGElement>(`[data-discovery="${id}"]`);
				if (!group) continue;
				const [x, z] = point;
				const [u, v] = camera.project([x, 2, z]);
				const screenX = u * width, screenY = v * height;
				const active = current.current.activeDiscovery?.id === id;
				const onScreen = screenX >= 20 && screenX <= width - 20 && screenY >= 20 && screenY <= height - 20;
				const close = camera.depthOf([x, 2, z]) > 4;
				const crowded = placed.some(([left, top]) => Math.hypot(left - screenX, top - screenY) < 36);
				group.style.display = active || (onScreen && close && !crowded) ? '' : 'none';
				if (group.style.display !== 'none') {
					group.setAttribute('transform', `translate(${screenX.toFixed(1)} ${screenY.toFixed(1)})`);
						if (!active) placed.push([screenX, screenY]);
				}
				group.setAttribute('aria-pressed', String(active));
				group.setAttribute('data-label-visible', String(active || close));
				void discovery;
			}
		}
	function updateCta(camera: ReturnType<typeof riverCamera>, element: HTMLCanvasElement, frameKey: string) {
			updateDiscoveries(camera, element);
		const overlay = ctaLayer.current;
		if (!overlay) {
			ctaFrame.current = "";
			return;
		}
		const width = element.clientWidth, height = element.clientHeight;
		const key = `${frameKey}:${width}:${height}`;
		if (key === ctaFrame.current) return;
		ctaFrame.current = key;
		overlay.setAttribute("viewBox", `0 0 ${width} ${height}`);
		const ground = -3;
		const near = 4;
		function screen(x: number, z: number) {
			const [u, v] = camera.project([x, ground, z]);
			return [u * width, v * height];
		}

		const marker = trainMarker.current;
		if (marker) {
			const { env } = current.current;
			const { point, cars, color } = displayedTrain.current;
			const [x, y] = screen(...point);
			const visible = camera.depthOf([point[0], ground, point[1]]) > near &&
				x >= -40 && x <= width + 40 && y >= -24 && y <= height + 24;
			marker.style.display = visible ? "" : "none";
			if (visible) {
				marker.querySelector("[data-train-anchor]")?.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
				const groups = Array.from(marker.querySelectorAll("[data-train-car]"));
				const ordered = [...cars].sort((a, b) =>
					camera.depthOf([b.point[0], 2, b.point[1]]) - camera.depthOf([a.point[0], 2, a.point[1]]));
				for (const [index, car] of ordered.entries()) {
					const group = groups[index];
					if (!group) continue;
					const polygons = projectRailcar(car, camera, width, height, env.sun.direction, env.daylight, color);
					for (const [face, { points, fill, shell }] of polygons.entries()) {
						const polygon = group.children[face] ?? group.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "polygon"));
						polygon.setAttribute("points", points);
						polygon.setAttribute("fill", fill);
						polygon.classList.toggle("riverfront-railcar-shell", shell);
					}
					while (group.children.length > polygons.length) group.lastElementChild?.remove();
				}
			}
		}
		if (!current.current.showCta) return;

		for (const route of riverCtaRoutes) {
			let path = "";
			for (let [x1, z1, x2, z2] of route.segments) {
				const a = camera.depthOf([x1, ground, z1]), b = camera.depthOf([x2, ground, z2]);
				if (a <= near && b <= near) continue;
				if (a < near) {
					const t = (near - a) / (b - a);
					x1 += (x2 - x1) * t;
					z1 += (z2 - z1) * t;
				} else if (b < near) {
					const t = (near - b) / (a - b);
					x2 += (x1 - x2) * t;
					z2 += (z1 - z2) * t;
				}
				const [u1, v1] = screen(x1, z1);
				const [u2, v2] = screen(x2, z2);
				path += `M${u1.toFixed(1)},${v1.toFixed(1)}L${u2.toFixed(1)},${v2.toFixed(1)}`;
			}
			overlay.querySelectorAll(`[data-route="${route.id}"]`).forEach((element) => element.setAttribute("d", path));
		}
		if (current.current.guided) {
			const visible = guidedTransfer.every(([x, z]) => camera.depthOf([x, ground, z]) > near);
			const transfer = visible ? guidedTransfer.map(([x, z]) => screen(x, z).map((coordinate) => coordinate.toFixed(1)).join(",")).join("L") : "";
			overlay.querySelectorAll("[data-transfer]").forEach((element) => element.setAttribute("d", transfer ? `M${transfer}` : ""));
		}
		for (const [i, stop] of riverCtaStations.entries()) {
			const station = overlay.querySelector<SVGGElement>(`[data-stop-index="${i}"]`);
			if (!station) continue;
			const [x, z] = stop.point;
			const [u, v] = screen(x, z);
			const visible = camera.depthOf([x, ground, z]) > near && u > 8 && v > 8 && u < width - 8 && v < height - 8;
			station.style.display = visible ? "" : "none";
			if (visible) station.setAttribute("transform", `translate(${u.toFixed(1)} ${v.toFixed(1)})`);
		}
	}

	useLayoutEffect(() => {
		if (!current.current.entry) canvas.current?.focus({ preventScroll: true });
	}, []);

	useLayoutEffect(() => {
		if (current.current.orbit.view !== props.orbit.view ||
			current.current.pan !== props.pan || current.current.place !== props.place || (props.guideProgress ?? 0) > .02) {
			entryFinished.current = true;
		}
		if (current.current.showCta !== props.showCta || current.current.guided !== props.guided) ctaFrame.current = "";
		const selectingStop = props.activeStop && (props.activeStop !== current.current.activeStop || current.current.guided);
		if (!props.guided && current.current.cityFlight.id !== props.cityFlight.id && displayed.current) {
			flight.current = { from: displayed.current, start: performance.now(), city: true };
		} else if (!props.guided && selectingStop && displayed.current?.place === props.place) {
			flight.current = { from: displayed.current, start: performance.now(), city: false };
		} else if (props.guided || current.current.pan !== props.pan || current.current.orbit.view !== props.orbit.view) {
			flight.current = null;
		}
			current.current = props;
			displayedTrain.current = train;
			redraw.current?.();
	}, [props, train]);

	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		let cleanup: (() => void) | undefined;
		let stopped = false;
		const unavailable = () => current.current.status("fallback");
		element.addEventListener("webglcontextlost", unavailable);

		const initialPoint: RiverPan = [RIVER_WILLIS[0], RIVER_WILLIS[2]];
		const initialIds = initialCityDetails(initialPoint[0], initialPoint[1], 2300);
		element.dataset.cityReady = "false";
		element.dataset.initialReady = "false";
		element.dataset.destinationReady = "false";
		element.dataset.warmState = "scheduled";
		element.dataset.warmedCount = "0";
		element.dataset.requestedTiles = "0";
		element.dataset.residentTiles = "";
		element.dataset.detailChunks = "0";
		element.dataset.detailBytes = "0";
		element.dataset.detailRequests = "0";
		element.dataset.detailCpuBytes = "0";
		element.dataset.detailIndex = "pending";
		destinationReady.current = false;

		Promise.allSettled([
			loadMesh("riverfront"),
			loadMesh(CITY_OVERVIEW.id),
		]).then((results) => {
			if (stopped) return;
			const [riverfrontResult, overviewResult] = results;
			if (riverfrontResult.status === "rejected") throw riverfrontResult.reason;
			if (overviewResult.status === "rejected") throw overviewResult.reason;
			if (riverfrontResult.status !== "fulfilled" || overviewResult.status !== "fulfilled") throw Error("Riverfront mesh unavailable");
			const mesh = riverfrontResult.value;
			const landmarks: number[] = [];
			addWillisTower(landmarks, RIVER_WILLIS[0], RIVER_WILLIS[2]);
			addMarinaCity(landmarks);
			const renderer = mountRiverRenderer(element, mesh, new Float32Array(landmarks));
			if (!renderer) return unavailable();
			const scene = renderer;
			const view = element;
			rendererReady.current = true;

			const reduced = matchMedia("(prefers-reduced-motion: reduce)");
			let frame = 0;
			let previous = 0;
			let inView = true;
			let ambientTime = 0;
			let ambientFrame: number | undefined;
			const started = performance.now();
			const pending = new Set<string>();
			const requestedTiles = new Set<string>(["riverfront", CITY_OVERVIEW.id, ...initialIds]);
			const warmed = new Set<string>();
			const failed = new Set<string>();
			let wanted: string[] = [];
			let retention: string[] = [];
			let initialReady = false;
			let detailIndex: DetailIndex | null = null;
			let stream: DetailStream | null = null;
			const fineResident: string[] = [];
			const fineReady = new Map<string, boolean>();
			const failedFine = new Set<string>();
			let overviewReady = false;
			let warmState: "scheduled" | "running" | "complete" | "skipped" = "scheduled";

			function writeDebugData(resident: readonly string[]) {
				view.dataset.cityOverview = overviewReady ? "ready" : "waiting";
				view.dataset.cityReady = String(overviewReady);
				view.dataset.initialReady = String(initialReady);
				view.dataset.destinationReady = String(destinationReady.current);
				view.dataset.warmState = warmState;
				view.dataset.warmedCount = String(warmed.size);
				view.dataset.requestedTiles = String(requestedTiles.size);
				view.dataset.residentTiles = resident.join(",");
				view.dataset.failedDetails = [...failed].join(",");
				view.dataset.detailChunks = String(fineResident.length);
				view.dataset.detailBytes = String(scene.detailBytes);
				view.dataset.detailRequests = stream ? String(stream.stats().requested) : "0";
				view.dataset.detailCpuBytes = stream ? String(stream.stats().cpuBytes) : "0";
			}

			function startWarm(resident: readonly string[]) {
				if (typeof window === "undefined") return;
				const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
				const saveData = Boolean(connection?.saveData);
				if (saveData) {
					warmState = "skipped";
					writeDebugData(scene.detailIds);
					return;
				}
				const queue = cityWarmQueue(resident, saveData);
				if (!queue.length) {
					warmState = "complete";
					writeDebugData(scene.detailIds);
					return;
				}
				let loaded = 0;
				const retries = new Set<string>();
				const nextBatch = () => {
					if (stopped) return;
					if (loaded >= queue.length) {
						warmState = "complete";
					writeDebugData(scene.detailIds);
						return;
					}
					warmState = "running";
					const batch = queue.slice(loaded, loaded + 3);
					loaded += batch.length;
					void Promise.all(batch.map((id) => {
						requestedTiles.add(id);
						const attempt = () => loadMesh(id).then(() => { warmed.add(id); }, () => {});
						return attempt().catch(() => {
							if (retries.has(id)) return;
							retries.add(id);
							return new Promise<void>((resolve) => {
								setTimeout(() => { void attempt().finally(resolve); }, 1500);
							});
						});
					})).then(() => {
						if (stopped) return;
						writeDebugData(scene.detailIds);
						const idle = window as Window & { requestIdleCallback?: (callback: () => void, options: { timeout: number }) => number };
						if (idle.requestIdleCallback) idle.requestIdleCallback(nextBatch, { timeout: 2000 });
						else window.setTimeout(nextBatch, 250);
					});
				};
				nextBatch();
			}

			overviewReady = Boolean(renderer.addOverview(overviewResult.value));
			if (overviewReady) {
				element.dataset.cityOverview = "ready";
				current.current.onCityReady?.();
			} else {
				throw Error("City overview unavailable");
			}
				// The adjacent seams stream without blocking the first interactive city view.
				initialIds.forEach((id) => {
					void loadMesh(id).then((detail) => {
						if (!stopped && renderer.addDetail(id, detail)) warmed.add(id);
						else if (!stopped) failed.add(id);
					}).catch(() => {
						if (!stopped) failed.add(id);
					}).finally(() => {
						if (!stopped) schedule();
					});
				});
			const paint = (time: number) => {
				const { orbit, env, place, snow, pan, guided, guideProgress = 0, exploreGuide } = current.current;
				const guide = guided && guideProgress > .02 ? { ...guidedPosition(guideProgress), progress: guideProgress } : undefined;
				let cameraGuide = guided ? guide : exploreGuide;
				entryFactor.current = entryFinished.current || reduced.matches ? 1 : riverEntryZoom(time - started);
				entryFinished.current ||= entryFactor.current >= 1;
				const baseView = guided ? WILLIS_ORBIT_DEFAULT : orbit.view;
				let cameraPan = guided ? [0, 0] as const : pan;
				let view = { ...baseView, zoom: baseView.zoom * entryFactor.current };
				const selecting = flight.current;
				const target = riverLandmarks[place].target;
				if (selecting?.city && !reduced.matches && time - selecting.start < 1120) {
					const { from } = selecting;
					const fraction = Math.max(0, (time - selecting.start) / 1120);
					const eased = fraction * fraction * (3 - 2 * fraction);
					const mix = (a: number, b: number) => a + (b - a) * eased;
					const yaw = from.view.yaw + (from.place === place ? 0 : from.place === "willis" ? -87 : 87);
					const turn = ((view.yaw - yaw + 540) % 360) - 180;
					cameraPan = [mix(from.center[0] - target[0], cameraPan[0]), mix(from.center[1] - target[2], cameraPan[1])];
					view = { yaw: yaw + turn * eased, pitch: mix(from.view.pitch, view.pitch), zoom: Math.exp(mix(Math.log(from.view.zoom), Math.log(view.zoom))) };
				} else if (selecting && !selecting.city && !reduced.matches && cameraGuide && time - selecting.start < 280) {
					const { from } = selecting;
					const fraction = Math.max(0, (time - selecting.start) / 280);
					const mix = (a: number, b: number) => a + (b - a) * (1 - (1 - fraction) ** 3);
					const start = from.guide ?? { point: cameraGuide.point, progress: 0 };
					cameraGuide = {
						...cameraGuide,
						point: [mix(start.point[0], cameraGuide.point[0]), mix(start.point[1], cameraGuide.point[1])],
						progress: mix(start.progress, cameraGuide.progress),
					};
					cameraPan = [mix(from.pan[0], cameraPan[0]), mix(from.pan[1], cameraPan[1])];
					view = { yaw: mix(from.view.yaw, view.yaw), pitch: mix(from.view.pitch, view.pitch), zoom: mix(from.view.zoom, view.zoom) };
				} else flight.current = null;
				const scheduledColors = orbit.lighting?.palette ?? [];
				const animating = inView && !document.hidden && !reduced.matches;
				if (animating && ambientFrame !== undefined) ambientTime += Math.min(140, time - ambientFrame) / 1000;
				ambientFrame = animating ? time : undefined;
				const camera = renderer.draw(view, target,
					env, scheduledColors, reduced.matches ? 0 : ambientTime, snow, cameraPan, cameraGuide, reduced.matches);
					displayed.current = { view, pan: cameraPan, guide: cameraGuide, place, center: camera.center };
					element.dataset.cityFlight = selecting?.city && flight.current ? "descending" : "idle";
					const destination = flight.current?.city && flight.current.from.view.zoom <= CITY_LABEL_ZOOM && !reduced.matches
						? current.current.cityFlight.destination : undefined;
					// Request the landing area before its detail is visible. The existing fade still follows the camera.
					wanted = guided || element.dataset.cityOverview !== "ready" ? [] : destination
						? nearbyCityDetails(destination.point[0], destination.point[1], Math.min(camera.distance, 4500))
					: nearbyCityDetails(...camera.center, camera.distance);
					updateCityBeacon(camera, element, destination, view.zoom);
					// The finest level streams only once the first interactive view is up.
					const fineKeep: string[] = [];
					if (stream && detailIndex && initialReady && !guided && element.dataset.cityOverview === "ready") {
						const choices = selectDetailChunks(detailIndex, camera, detailAnchor.current.point,
							camera.center, camera.distance, DETAIL_LIMITS.residentChunks);
						const wantedFine = choices.filter((choice) => !failedFine.has(choice.uri)).map((choice) => choice.uri);
						let started = 0;
						for (const uri of wantedFine) {
							if (started >= DETAIL_LIMITS.liveFetches) break;
							if (fineResident.includes(uri)) continue;
							const request = stream.want(uri, DETAIL_LIMITS.liveFetches);
							if (!request) continue;
							started += 1;
							void request.then((vertices) => {
								if (stopped) return;
								if (!vertices) return;
								if (!wantedFine.includes(uri) && !fineResident.includes(uri)) return;
								if (renderer.addDetail(uri, vertices) && !fineResident.includes(uri)) fineResident.push(uri);
								else failedFine.add(uri);
							}).catch(() => failedFine.add(uri)).finally(() => {
								if (!stopped) schedule();
							});
						}
						stream.settle([...wantedFine, ...fineResident]);
						// A coarse tile retires only once its own chunks are resident.
						const wantedByArea = new Map<string, number>();
						for (const choice of choices) wantedByArea.set(choice.area, (wantedByArea.get(choice.area) ?? 0) + 1);
						const residentByArea = new Map<string, number>();
						for (const uri of fineResident) {
							const area = uri.split("/")[1];
							residentByArea.set(area, (residentByArea.get(area) ?? 0) + 1);
						}
						for (const [area, count] of wantedByArea) {
							const residentNow = residentByArea.get(area) ?? 0;
							const settled = fineReady.get(area) ?? false;
							fineReady.set(area, settled ? residentNow >= count * .5 : count > 0 && residentNow >= count);
						}
						const rank = new Map(wantedFine.map((uri, index) => [uri, index]));
						const residentNow = renderer.detailIds;
						fineKeep.push(...fineResident
							.filter((uri) => residentNow.includes(uri))
							.sort((left, right) => (rank.get(left) ?? 999) - (rank.get(right) ?? 999))
							.slice(0, DETAIL_LIMITS.residentChunks));
						stream.prune(fineKeep);
						stream.trackGpu(renderer.detailBytes, residentNow.filter((id) => id.includes("/")).length);
					}
					// Keep the last few resident meshes through a fast pan so the GPU
					// does not unload geometry that is still on screen. Tiles the
					// finest level has taken over stop counting here.
					const settledTiles = [...fineReady].filter(([, ready]) => ready).map(([area]) => area);
					const keep = wanted.filter((id) => !settledTiles.includes(id));
					const retentionWindow = keep.length
						? [...new Set([...keep, ...retention])].slice(0, CITY_GPU_TILES + 2)
						: [];
					// Fine chunks arrive in priority order and are evicted first.
					renderer.keepDetails([...retentionWindow, ...fineKeep], DETAIL_LIMITS.gpuBytes);
					const resident = renderer.detailIds;
					// A destination is prepared once its own coarse meshes are resident,
					// so the camera never waits on the landing area.
					const prepared = current.current.cityFlight.destination;
					if (prepared && !destinationReady.current) {
						const landing = planCityDestination(prepared.point, view.zoom);
						if (landing.length && landing.every((id) => resident.includes(id))) {
							destinationReady.current = true;
							writeDebugData(resident);
						}
					}
					for (let index = fineResident.length - 1; index >= 0; index -= 1) {
						if (!resident.includes(fineResident[index])) fineResident.splice(index, 1);
					}
				retention = resident.length
					? [...new Set([...keep, ...resident.filter((id) => !id.includes("/"))])].slice(0, CITY_GPU_TILES + 2)
					: [];
				for (const id of failed) if (!keep.includes(id)) failed.delete(id);
				for (const id of keep) {
					if (pending.size >= 3) break;
					if (pending.has(id) || resident.includes(id) || failed.has(id)) continue;
					pending.add(id);
					requestedTiles.add(id);
					loadMesh(id).then((detail) => {
						if (!stopped && wanted.includes(id) && !renderer.addDetail(id, detail)) failed.add(id);
					}).catch(() => failed.add(id)).finally(() => {
						pending.delete(id);
						if (!stopped) schedule();
					});
				}
				if (resident.length) element.dataset.neighborhoods = resident.join(",");
				else delete element.dataset.neighborhoods;
				writeDebugData(resident);
				element.dataset.cityCenter = camera.center.map((value) => value.toFixed(2)).join(",");
				if (current.current.entry) updateCityPins(camera, element, view.zoom);
				const [x] = target;
				if (landmarkPin.current) {
					const [left, top] = camera.project(target);
					landmarkPin.current.hidden = camera.depthOf(target) <= 0 || left < 0 || left > 1 || top < 0 || top > 1;
					landmarkPin.current.style.left = `${left * 100}%`;
					landmarkPin.current.style.top = `${top * 100}%`;
				}
				const focus = place === "willis" ? [x - 22.86, 521, RIVER_WILLIS[2]] as const : [x, riverLandmarks[place].target[1] * 2, riverLandmarks[place].target[2]] as const;
				const foot = place === "willis" ? [x, -6, RIVER_WILLIS[2]] as const : [x, -6, riverLandmarks[place].target[2]] as const;
				element.dataset.landmarkFrame = JSON.stringify({ tip: camera.project(focus), base: camera.project(foot) });
				element.dataset.mastColors = scheduledColors.join(",");
				element.dataset.renderZoom = view.zoom.toFixed(4);
				element.dataset.initialZoom ??= element.dataset.renderZoom;
				element.dataset.weather = env.weather.precipitation ?? "unknown";
				element.dataset.snow = String(snow);
				element.dataset.foliage = env.foliage.cover.toFixed(3);
				element.dataset.ride = guided ? (guideProgress ?? 0).toFixed(4) : "explore";
				updateCta(camera, element, `${place}:${view.yaw}:${view.pitch}:${view.zoom}:${cameraPan}:${guideProgress}:${cameraGuide?.progress}:${cameraGuide?.point}:${env.sun.direction}:${env.daylight}`);
				element.dataset.frame = `${orbit.view.yaw}:${orbit.view.pitch}:${orbit.view.zoom}:${place}:${env.sun.elevation.toFixed(2)}`;
			};
			const schedule = () => {
				if (frame) return;
				frame = requestAnimationFrame((time) => {
					frame = 0;
					previous = time;
					paint(time);
					if (!entryFinished.current || flight.current) schedule();
				});
			};
			// Cap atmospheric animation while retaining immediate direct manipulation.
			const timer = window.setInterval(() => {
				if (reduced.matches || document.hidden || !inView || performance.now() - previous < 80) return;
				schedule();
			}, 100);
			const resize = new ResizeObserver(schedule);
			resize.observe(element);
			const visibility = new IntersectionObserver(([entry]) => {
				inView = entry.isIntersecting;
				if (inView) schedule();
				else ambientFrame = undefined;
			});
			visibility.observe(element);
			const onVisibility = () => {
				if (document.hidden) ambientFrame = undefined;
				else if (inView) schedule();
			};
			document.addEventListener("visibilitychange", onVisibility);
			redraw.current = schedule;
			reduced.addEventListener("change", schedule);
			cleanup = () => {
				window.clearInterval(timer);
				rendererReady.current = false;
				cancelAnimationFrame(frame);
				resize.disconnect();
				visibility.disconnect();
				document.removeEventListener("visibilitychange", onVisibility);
				reduced.removeEventListener("change", schedule);
				renderer.dispose();
				redraw.current = null;
			};

			if (interaction.current) {
				interaction.current.style.transition = reduced.matches ? "none" : "opacity 320ms ease";
				interaction.current.style.opacity = "0";
			}
			paint(started);
			if (!entryFinished.current) schedule();
			initialReady = true;
			writeDebugData(renderer.detailIds);
			current.current.status("ready");
			if (interaction.current && !reduced.matches) {
				requestAnimationFrame(() => {
					if (interaction.current) interaction.current.style.opacity = "1";
				});
			} else if (interaction.current) interaction.current.style.opacity = "1";
			startWarm(renderer.detailIds);
			// The corpus index waits for the first interactive view; the finest
			// level never blocks first paint.
			const detailServer = detailOrigin();
			if (detailServer) {
				void loadDetailIndex(detailServer).then((index) => {
					if (stopped) return;
					if (!index) {
						element.dataset.detailIndex = "missing";
						return;
					}
					detailIndex = index;
					stream = new DetailStream(detailServer, index);
					element.dataset.detailIndex = "ready";
					schedule();
				});
			} else element.dataset.detailIndex = "absent";
		}).catch(() => {
			if (!stopped) unavailable();
		});
		return () => {
			stopped = true;
			cleanup?.();
			element.removeEventListener("webglcontextlost", unavailable);
		};
	}, []);

	function stopEntryZoom() {
		if (entryFinished.current) return;
		entryFinished.current = true;
		current.current.orbit.adjust(0, 0, entryFactor.current);
	}

	function interruptCityFlight() {
		const pose = displayed.current;
		if (!flight.current?.city || !pose) return false;
		flight.current = null;
		current.current.setPan(pose.pan);
		current.current.orbit.setView?.(pose.view);
		return true;
	}

/** The world point where a screen ray meets ground level. */
	function groundPoint(camera: ReturnType<typeof riverCamera>, u: number, v: number): [number, number, number] | null {
		const horizontal = (u - .5) * 2 - camera.shift, vertical = (v - .5) * 2;
		const direction: [number, number, number] = [
			camera.right[0] * (horizontal * camera.focal[0]) - camera.up[0] * (vertical * camera.focal[1]) - camera.back[0],
			camera.right[1] * (horizontal * camera.focal[0]) - camera.up[1] * (vertical * camera.focal[1]) - camera.back[1],
			camera.right[2] * (horizontal * camera.focal[0]) - camera.up[2] * (vertical * camera.focal[1]) - camera.back[2],
		];
		const length = Math.hypot(...direction);
		if (!length || direction[1] / length > -1e-4) return null; // A sky hit keeps the last anchor.
		const travel = -camera.eye[1] / (direction[1] / length); // Ground sits at y = 0.
		if (!(travel > 0) || travel > 60000) return null;
		const scale = travel / length;
		return [camera.eye[0] + direction[0] * scale, 0, camera.eye[2] + direction[2] * scale];
	}

	function clampPanTo(camera: ReturnType<typeof riverCamera>, pan: RiverPan): RiverPan {
		const [east, south] = clampCityPoint(camera.focusX + pan[0], camera.focusZ + pan[1]);
		return [east - camera.focusX, south - camera.focusZ];
	}

	/** Wheel and pinch keep the world anchor under the cursor through the zoom. */
	function zoomAt(factor: number, client?: readonly [number, number]) {
		const { guided, orbit } = current.current;
		const activeFlight = flight.current;
		if (activeFlight?.city && factor > 1 && orbit.view.zoom > activeFlight.from.view.zoom) return;
		interruptCityFlight();
		const pose = displayed.current;
		const rect = canvas.current?.getBoundingClientRect();
		if (guided || !pose || !rect || !client || !rect.width || !rect.height) {
			orbit.adjust(0, 0, factor);
			return;
		}
		const view = pose.view;
		const after = { ...view, zoom: view.zoom * factor };
		const u = (client[0] - rect.left) / rect.width, v = (client[1] - rect.top) / rect.height;
		const camera = riverCamera(view, riverLandmarks[pose.place].target, rect.width / rect.height, pose.pan, pose.guide);
		let anchor = groundPoint(camera, u, v);
		if (!anchor) anchor = detailAnchor.current.point
			? [...detailAnchor.current.point.slice(0, 2), 0] as [number, number, number]
			: groundPoint(camera, .5, .5);
		if (!anchor) {
			orbit.adjust(0, 0, factor);
			return;
		}
		detailAnchor.current = { point: [anchor[0], anchor[2]], lead: Math.sign(Math.log(factor)) };
		orbit.adjust(0, 0, factor);
		let pan = pose.pan;
		let residual = 0;
		for (let step = 0; step < 3; step += 1) {
			const moved = riverCamera(after, riverLandmarks[pose.place].target, rect.width / rect.height, pan, pose.guide);
			const [pu, pv] = moved.project(anchor);
			const error = [u - pu, v - pv];
			const eastProbe = riverCamera(after, riverLandmarks[pose.place].target, rect.width / rect.height, [pan[0] + 1, pan[1]], pose.guide).project(anchor);
			const southProbe = riverCamera(after, riverLandmarks[pose.place].target, rect.width / rect.height, [pan[0], pan[1] + 1], pose.guide).project(anchor);
			const determinant = (eastProbe[0] - pu) * (southProbe[1] - pv) - (southProbe[0] - pu) * (eastProbe[1] - pv);
			if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) break;
			const east = (error[0] * (southProbe[1] - pv) - error[1] * (southProbe[0] - pu)) / determinant;
			const south = ((eastProbe[0] - pu) * error[1] - (eastProbe[1] - pv) * error[0]) / determinant;
			pan = clampPanTo(moved, [pan[0] + east, pan[1] + south]);
			residual = Math.hypot(error[0], error[1]);
			if (residual < 1e-5) break;
		}
		if (canvas.current) canvas.current.dataset.zoomAnchorPx = (residual * rect.height).toFixed(2);
		if (pan[0] !== pose.pan[0] || pan[1] !== pose.pan[1]) current.current.setPan(pan);
	}

	useLayoutEffect(() => {
		if (!props.entry) return;
		const controls = props.cityControls;
		controls.current = { zoom: zoomAt, interrupt: interruptCityFlight };
		return () => { controls.current = null; };
	}, []);

	useEffect(() => {
		const element = interaction.current;
		if (!element || !current.current.entry) return;
		let baseline: { x: number; y: number; span: number } | null = null;
		let claimed = false;
		function measure(touches: TouchList) {
			const [first, second] = Array.from(touches).slice(0, 2);
			return {
				x: (first.clientX + second.clientX) / 2,
				y: (first.clientY + second.clientY) / 2,
				span: Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)),
			};
		}
		function touchStart(event: TouchEvent) {
			if (event.touches.length !== 2 || !event.cancelable) return;
			event.preventDefault();
			claimed = true;
			baseline = measure(event.touches);
		}
		function touchMove(event: TouchEvent) {
			if (!claimed || !event.cancelable) return;
			event.preventDefault();
			event.stopPropagation();
			if (!baseline || event.touches.length !== 2) return;
			const next = measure(event.touches);
			const dx = next.x - baseline.x, dy = next.y - baseline.y;
			if (Math.hypot(dx, dy, next.span - baseline.span) < 3) return;
			const zoom = next.span / baseline.span;
			baseline = next;
			stopEntryZoom();
			if (Math.abs(zoom - 1) > .005) {
				if (!flight.current?.city) dragBy(element!, dx, dy);
				zoomAt(zoom, [next.x, next.y]);
			} else dragBy(element!, dx, dy);
		}
		function touchEnd(event: TouchEvent) {
			baseline = null;
			if (event.type === "touchcancel" || event.touches.length === 0) claimed = false;
		}
		const listeners = new AbortController();
		const options = { passive: false, signal: listeners.signal };
		element.addEventListener("touchstart", touchStart, options);
		element.addEventListener("touchmove", touchMove, options);
		element.addEventListener("touchend", touchEnd, options);
		element.addEventListener("touchcancel", touchEnd, options);
		return () => listeners.abort();
	}, []);

	// Free exploration claims drags over the canvas. The guided ride keeps native one-finger scrolling.
	useEffect(() => {
		const element = interaction.current;
		if (!element) return;
		let touch: { id: number; x: number; y: number } | null = null;
		function startTouch(event: TouchEvent) {
			if ((current.current.entry && current.current.guided) || event.touches.length !== 1) {
				touch = null;
				return;
			}
			const finger = event.touches[0];
			touch = { id: finger.identifier, x: finger.clientX, y: finger.clientY };
		}
		function moveTouch(event: TouchEvent) {
			const finger = event.touches[0];
			if (!touch || !finger || event.touches.length !== 1 || finger.identifier !== touch.id) return;
			const dx = finger.clientX - touch.x, dy = finger.clientY - touch.y;
			if (Math.hypot(dx, dy) < 2) return;
			event.preventDefault();
			event.stopPropagation();
			stopEntryZoom();
			dragBy(element!, dx, dy);
			touch.x = finger.clientX;
			touch.y = finger.clientY;
		}
		function endTouch() { touch = null; }
		function wheelZoom(event: WheelEvent) {
			const { entry, guided } = current.current;
			if (!entry || guided || !event.cancelable || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
			event.preventDefault();
			event.stopPropagation();
			stopEntryZoom();
			const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 320 : 1;
			const delta = Math.max(-300, Math.min(300, event.deltaY * scale));
			zoomAt(Math.exp(-delta / 450), [event.clientX, event.clientY]);
		}
		element.addEventListener("wheel", wheelZoom, { passive: false });
		element.addEventListener("touchstart", startTouch, { passive: false });
		element.addEventListener("touchmove", moveTouch, { passive: false });
		element.addEventListener("touchend", endTouch);
		element.addEventListener("touchcancel", endTouch);
		return () => {
			element.removeEventListener("wheel", wheelZoom);
			element.removeEventListener("touchstart", startTouch);
			element.removeEventListener("touchmove", moveTouch);
			element.removeEventListener("touchend", endTouch);
			element.removeEventListener("touchcancel", endTouch);
		};
	}, []);

	function start(event: PointerEvent<HTMLDivElement>) {
		if (event.pointerType === "touch" || event.button !== 0 || !event.isPrimary || pointer.current) return;
		if (event.target instanceof Element && event.target.closest('[role="button"], button')) return;
		pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
	}

	function dragBy(element: HTMLElement, dx: number, dy: number) {
		if (!dx && !dy) return;
		const zoom = displayed.current?.view.zoom;
		interruptCityFlight();
		const { guided, guideProgress = 0, movePan, exploreOnDrag, exploreGuide, orbit, place } = current.current;
		const panView = exploreOnDrag ?? movePan;
		if (!panView) {
			orbit.adjust(dx * .55, dy * .4);
			return;
		}
		const { width, height } = element.getBoundingClientRect();
		const target = riverLandmarks[place].target;
		const ride = guided && guideProgress > .02
			? { ...guidedPosition(guideProgress), progress: guideProgress }
			: undefined;
		const { distance, focal } = riverCamera(ride ? WILLIS_ORBIT_DEFAULT : { ...orbit.view, zoom: zoom ?? orbit.view.zoom }, target,
			width / Math.max(1, height), undefined, ride ?? exploreGuide);
		const metresPerPixel = 2 * distance * focal[1] / Math.max(1, height);
		panView(-dx * metresPerPixel, dy * metresPerPixel * 1.5);
	}

	function drag(event: PointerEvent<HTMLDivElement>) {
		const old = pointer.current;
		if (!old || old.id !== event.pointerId) return;
		const { guided } = current.current;
		const dx = event.clientX - old.x, dy = event.clientY - old.y;
		const firstMove = !old.dragging;
		if (Math.hypot(dx, dy) < (firstMove ? 5 : 2)) return;
		if (guided && !firstMove) return;
		if (firstMove) {
			old.dragging = true;
			stopEntryZoom();
			canvas.current?.focus({ preventScroll: true });
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		dragBy(event.currentTarget, dx, dy);
		old.x = event.clientX;
		old.y = event.clientY;
	}

	function finish(event: PointerEvent<HTMLDivElement>) {
		if (pointer.current?.id === event.pointerId) pointer.current = null;
	}

	return (
		<div className="riverfront-interaction" ref={interaction} data-guided={Boolean(props.guided)} data-entry={props.entry}
			onPointerDown={start} onPointerMove={drag} onPointerUp={finish}
			onPointerLeave={(event) => { if (!pointer.current?.dragging) finish(event); }}
			onLostPointerCapture={(event) => { if (event.target === event.currentTarget) finish(event); }} onPointerCancel={finish}>
			<canvas ref={canvas} className={`riverfront-canvas tower-orbit-model${props.guided ? "" : " tower-orbit-drag"}`}
				role="application" tabIndex={0} aria-label="Chicago River 3D view"
				aria-describedby={props.guided ? "atlas-riverfront-guide-help" : "atlas-tower-orbit-help"} data-yaw={view.yaw} data-pitch={view.pitch} data-zoom={view.zoom} data-pan={props.pan.join(",")}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						if (props.activeDiscovery) {
							event.stopPropagation();
							props.onSelectDiscovery?.(null);
							return;
						}
						if (props.guided) return;
						event.stopPropagation();
						if (!interruptCityFlight()) props.close();
					} else if (props.guided) {
						orbitKeys(event, (yaw, pitch, zoom) => {
							props.exploreOnDrag?.(0, 0);
							adjust(yaw, pitch, zoom);
						}, props.exploreOnDrag);
					} else orbitKeys(event, (yaw, pitch, zoom) => {
						if (zoom && props.entry) zoomAt(zoom);
						else {
							interruptCityFlight();
							adjust(yaw, pitch, zoom);
						}
					}, scaleKeyPan(props.movePan), scaleKeyPan(props.alternatePan));
				}}
			/>
			{props.entry && <span className="riverfront-city-beacon" ref={cityBeacon} aria-hidden="true"><svg viewBox="0 0 32 18">
				<ellipse cx="16" cy="9" rx="13" ry="5" />
				<circle cx="16" cy="9" r="2" />
			</svg></span>}
			{props.entry && CITY_DESTINATIONS.map((destination, i) => (
				<button type="button" className="riverfront-city-label" key={destination.name} hidden
					aria-label={`Fly to ${destination.name}`}
					ref={(pin) => { cityPins.current[i] = pin; }} onClick={() => {
						canvas.current?.focus({ preventScroll: true });
						props.selectDestination?.(destination);
					}}><span>{destination.name}</span></button>
			))}
			{discoveryPoints.length ? (
				<svg className="riverfront-discoveries" ref={discoveryLayer} role="group" aria-label="Seasonal Chicago discoveries">
					{discoveryPoints.map(({ id, discovery }) => (
						<g key={id} data-discovery={id} className="riverfront-discovery" role="button" tabIndex={0}
							aria-label={discovery.accessibleLabel}
							aria-pressed={props.activeDiscovery?.id === id}
							onClick={() => props.onSelectDiscovery?.(props.activeDiscovery?.id === id ? null : discovery)}
							onKeyDown={(event) => {
								if (event.key !== "Enter" && event.key !== " ") return;
								event.preventDefault();
								props.onSelectDiscovery?.(props.activeDiscovery?.id === id ? null : discovery);
							}}>
							<circle r="26" fill="transparent" />
							<path className="riverfront-discovery-star" d="M0 -8.4 2.5 -2.7 8.5 -1.8 4 2.7 5 8.9 0 5.6 -5 8.9 -4 2.7 -8.5 -1.8 -2.5 -2.7Z" />
							<circle className="riverfront-discovery-dot" r="2.4" />
							<text y="-13">{discovery.title}</text>
						</g>
					))}
				</svg>
			) : null}
			{props.landmarkSelected && <span className="river-landmark-pin" ref={landmarkPin} aria-hidden="true">{riverLandmarks[props.place].name}</span>}
			{props.showCta || shownTrain ? (
				<svg className="riverfront-cta" ref={ctaLayer} role="group" aria-label={props.showCta ? "CTA Red and Blue subway routes" : "Atlas ride position"}>
					{props.showCta ? riverCtaRoutes.map((route) => (
						<g key={route.id} aria-hidden="true">
							<path className="cta-route-casing" data-route={route.id} />
							<path className="cta-route-line" data-route={route.id} stroke={route.color} />
						</g>
					)) : null}
					{props.guided && props.showCta ? (
						<g aria-hidden="true">
							<path className="cta-route-casing" data-transfer="" />
							<path className="cta-transfer-line" data-transfer="" />
						</g>
					) : null}
					{props.showCta ? riverCtaStations.map((stop, i) => {
						const projectStop = props.guideStops?.includes(stop.id);
						if (props.guided && !projectStop) return null;
						const key = `${stop.route}-${stop.id}`;
						const select = () => {
							if (projectStop && props.selectStop) props.selectStop(stop.id);
							else {
								setSelectedStop(selectedStop === key ? null : key);
								props.selectOtherStop?.();
							}
						};
						return (
							<g key={key} data-stop-index={i} role="button" tabIndex={0} className="riverfront-cta-stop"
								aria-label={`${stop.name}, CTA ${stop.route === "red" ? "Red" : "Blue"} Line`}
								aria-pressed={props.activeStop === stop.id || selectedStop === key}
								onClick={select} onKeyDown={(event) => {
									if (event.key === " " || event.key === "Enter") { event.preventDefault(); select(); }
								}}>
								<circle r="15" fill="transparent" />
								<circle className="riverfront-cta-dot" r="5" stroke={stop.color} />
								<text x="9" y="-8" aria-hidden="true">{stop.name}</text>
							</g>
						);
					}) : null}
					{shownTrain ? (
						<g ref={trainMarker} className="riverfront-ride-train" role="img"
							aria-label={train.transfer ? "Your position in the Jackson transfer" : "Your train on the Atlas route"}
							data-train-progress={progress.toFixed(4)}
							data-transfer-marker={train.transfer}>
							<g data-train-anchor="">
								<circle r={train.transfer ? 8 : 2.5} />
								{train.transfer ? <path d="M0 -4.4h.1M-3 0l2-2 2 .6 1.2 1.5H4M1-1.4L0 1l2 3M0 1l-2 3" /> : null}
							</g>
							{!train.transfer ? <><g data-train-car="0" /><g data-train-car="1" /></> : null}
						</g>
					) : null}
				</svg>
			) : null}
		</div>
	);
}
