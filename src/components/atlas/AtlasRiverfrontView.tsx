"use client";

import { riverLandmarks, type RiverLandmark } from "@/content/river-landmarks";
import seasonalGeometry from "../../../content/atlas-seasonal-geometry.json" with { type: "json" };

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent, RefObject } from "react";
import { addWillisTower, moveOrbit, WILLIS_ORBIT_DEFAULT } from "@/content/willis-tower";
import { addMarinaCity } from "@/lib/atlas-marina-city";
import { mountRiverRenderer, riverCamera, riverEntryZoom, RIVER_MARINA, RIVER_WILLIS } from "@/lib/atlas-river-renderer";
import { CITY_CAPTURE_ZOOM, CITY_CPU_TILES, CITY_DESCENT_ZOOM, CITY_DESTINATIONS, CITY_LABEL_ZOOM, CITY_MIN_ZOOM, CITY_OVERVIEW, cityFoliageAsset, nearbyCityDetails } from "@/lib/atlas-city";
import type { CityDestination } from "@/lib/atlas-city";
import type { getRiverEnvironment } from "@/lib/atlas-river-environment";
import type { ChicagoSeason } from "@/content/atlas-seasons";
import { railcarWorldVertices, railRouteWorldVertices, RAIL_ELEVATION } from "@/lib/atlas-railcar";
import { createEntityEngine, entityRequests } from "@/lib/atlas-entities";
import { atlasDiscoveries, type AtlasDiscovery } from "@/content/atlas-discoveries";
import { riverPointFromCoordinate } from "@/lib/atlas-geo";
import { countyImageryParent, countyImageryTiles } from "@/lib/atlas-county-imagery";
import { groundPointAt, measurePinch, panForZoomAnchor } from "@/lib/atlas-cursor-zoom";
import { orbitKeys } from "./WillisTowerOrbit";
import highlightStyles from "./AtlasHighlightMarks.module.css";
import { guidedPositionOn, guidedTrainOn, legTraceAt, type ChapterRoute } from "@/lib/atlas-guided-route";
import { riverCtaRoutes, riverCtaStations } from "@/lib/atlas-river-cta";
import type { RiverGuide, RiverPan } from "@/lib/atlas-river-renderer";
import type { PanView, TowerOrbit } from "./WillisTowerOrbit";
import AtlasHighlightMaps, { updateHighlightShapes, type HighlightCamera, type HighlightShapeRefs } from "./AtlasHighlightMarks";
import type { AtlasHighlight, LocalMetres } from "@/content/atlas-highlights";

/**
 * One controller, three modes, one canvas. The guided ride owns the itinerary
 * and keeps native scrolling; free roam owns the map interactions; the chooser
 * is a read-only preview until a choice. The renderer never decides the mode.
 */
export type RiverfrontMode = "guide" | "explore" | "choose";

type Props = {
	orbit: TowerOrbit;
	env: ReturnType<typeof getRiverEnvironment>;
	season: ChicagoSeason;
	place: RiverLandmark;
	landmarkSelected?: boolean;
	snow: number;
	mode: RiverfrontMode;
	autoZoom: boolean;
	onCityReady?: () => void;
	showCta: boolean;
	/** The chapter under ride; the walkthrough moves this coordinate. */
	route?: ChapterRoute;
	guideProgress?: number;
	/** Wells Street Bridge reveal blend, 0 for every other leg and jump. */
	reveal?: number;
	activeStop?: string;
	exploreGuide?: RiverGuide;
	exploreOnDrag?: PanView;
	selectStop?: (id: string) => void;
	selectOtherStop?: (id: string) => void;
	selectLandmark?: (landmark: RiverLandmark, trigger: HTMLElement) => void;
	/** City-anchored highlight records, already filtered for the mode. */
	highlights?: readonly AtlasHighlight[];
	/** Selected highlight record id. */
	selectedHighlight?: string | null;
	/** Highlight record a CTA stop names, emphasised without a selection. */
	relatedHighlight?: string | null;
	/** The settled stop or selection the marks stay related to. */
	highlightFocus?: LocalMetres | null;
	selectHighlight?: (highlight: AtlasHighlight, trigger: SVGGElement) => void;
	discoveries?: readonly AtlasDiscovery[];
	activeDiscovery?: AtlasDiscovery | null;
	showDiscoveries?: boolean;
	onSelectDiscovery?: (discovery: AtlasDiscovery | null, trigger: SVGGElement) => void;
	pan: RiverPan;
	setPan: (pan: RiverPan) => void;
	movePan?: PanView;
	alternatePan?: PanView;
	cityFlight: { id: number; destination?: CityDestination };
	cityControls: RefObject<CityFlightControls | null>;
	selectDestination?: (destination: CityDestination) => void;
	close: () => void;
	status: (status: "ready" | "fallback") => void;
};

export type CityFlightControls = { zoom: (factor: number) => void; interrupt: () => boolean };
type CameraPose = { view: TowerOrbit["view"]; pan: RiverPan; guide?: RiverGuide; place: Props["place"]; center: RiverPan };
type CityPin = { destination: CityDestination; x: number; y: number; width: number };

/**
 * The Wells Street Bridge reveal: a wider river framing that frames the
 * crossing, the train and the Merchandise Mart together. The blend in
 * AtlasRide drives it from route progress, so it never displaces the train.
 */
const REVEAL_VIEW = { yaw: 123, pitch: -4, zoom: .5 };

const meshPromises = new Map<string, Promise<Float32Array>>();
const tilePromises = new Map<string, Promise<Float32Array>>();
const foliagePromises = new Map<string, Promise<Float32Array>>();
const foliageCacheBytes = new Map<string, number>();
const FOLIAGE_CPU_CACHE_BYTES = 6_000_000;
const FOLIAGE_TILE_BYTES = 2_000_000;
let foliageCacheTotalBytes = 0;
const SEASONAL_GEOMETRY_FLOATS = seasonalGeometry.reduce((end, item) => Math.max(end, item.offset + item.vertices * 8), 0);
let seasonalGeometryPromise: Promise<Float32Array> | undefined;
const discoveryHighlightPairs: Readonly<Record<string, string>> = {
	"spring-desusable-bridge": "seasonal-spring-desusable-bridge",
	"spring-jackson-park-blossoms": "seasonal-spring-jackson-park-blossoms",
	"spring-the-606": "seasonal-spring-the-606",
	"shared-willis-tower": "building-willis-tower",
	"shared-marina-city": "building-marina-city-east",
	"shared-wrigley-building": "building-wrigley-building-north-tower",
};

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
	if (!permanent && cache.size > CITY_CPU_TILES) cache.delete(cache.keys().next().value!);
	return promise;
}

function loadSeasonalGeometry() {
	seasonalGeometryPromise ??= fetch("/portfolio/atlas-river/seasonal-geometry.bin.gz").then(async (response) => {
		if (!response.ok || !response.body || typeof DecompressionStream === "undefined") throw Error("Seasonal geometry unavailable");
		const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
		if (bytes.byteLength !== SEASONAL_GEOMETRY_FLOATS * Float32Array.BYTES_PER_ELEMENT) throw Error("Invalid seasonal geometry");
		return new Float32Array(bytes);
	}).catch((error) => {
		seasonalGeometryPromise = undefined;
		throw error;
	});
	return seasonalGeometryPromise;
}

function loadFoliage(id: string) {
	const asset = cityFoliageAsset(id);
	if (!asset) return Promise.resolve(new Float32Array());
	const cached = foliagePromises.get(id);
	if (cached) {
		foliagePromises.delete(id);
		foliagePromises.set(id, cached);
		return cached;
	}
	const promise = fetch(`/portfolio/atlas-river/${asset.id}.bin.gz`).then(async (response) => {
		if (!response.ok || !response.body || typeof DecompressionStream === "undefined") {
			throw Error("City foliage mesh unavailable");
		}
		const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
		if (bytes.byteLength !== asset.triangles * 96 || bytes.byteLength > FOLIAGE_TILE_BYTES || bytes.byteLength % 96) {
			throw Error("Invalid city foliage mesh");
		}
		return new Float32Array(bytes);
	}).then((mesh) => {
		if (foliagePromises.get(id) === promise) {
			foliageCacheBytes.set(id, mesh.byteLength);
			foliageCacheTotalBytes += mesh.byteLength;
			while (foliageCacheTotalBytes > FOLIAGE_CPU_CACHE_BYTES || foliagePromises.size > CITY_CPU_TILES) {
				const victim = [...foliagePromises.keys()].find((key) => key !== id && foliageCacheBytes.has(key));
				if (!victim) break;
				foliageCacheTotalBytes -= foliageCacheBytes.get(victim)!;
				foliageCacheBytes.delete(victim);
				foliagePromises.delete(victim);
			}
		}
		return mesh;
	}).catch((error) => {
		if (foliagePromises.get(id) === promise) foliagePromises.delete(id);
		foliageCacheTotalBytes -= foliageCacheBytes.get(id) ?? 0;
		foliageCacheBytes.delete(id);
		throw error;
	});
	foliagePromises.set(id, promise);
	return promise;
}

async function loadEntities() {
	const settled = await Promise.allSettled(entityRequests.map(async (request) => {
		const response = await fetch(request.url);
		if (!response.ok || !response.body || typeof DecompressionStream === "undefined") throw Error("Entity mesh unavailable");
		const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
		if (bytes.byteLength !== request.vertices * 32) throw Error("Invalid entity mesh");
		return { id: request.id, vertices: new Float32Array(bytes) };
	}));
	return settled.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
}

type GroundPoint = [number, number, number];

/** The chapter's own overlay: its line paths and designated stops. */
function chapterOverlay(route: ChapterRoute) {
	const ground = RAIL_ELEVATION;
	const spans: GroundPoint[][] = route.legs.map((leg) => leg.transfer ? [] :
		leg.segments.flatMap(({ start, end }) =>
			[[start[0], ground, start[1]] as GroundPoint, [end[0], ground, end[1]] as GroundPoint]));
	return {
		spans,
		stops: route.stops.map((stop) => ({ ...stop, x: stop.marker[0], z: stop.marker[1] })),
	};
}

/** Polyline path for a chapter leg, skipping the part behind the camera. */
function chapterPath(camera: ReturnType<typeof riverCamera>, points: GroundPoint[], width: number, height: number, near: number) {
	let path = "";
	let open = false;
	for (const point of points) {
		if (camera.depthOf(point) <= near) { open = false; continue; }
		const [u, v] = camera.project(point);
		const x = (u * width).toFixed(1), y = (v * height).toFixed(1);
		path += `${open ? "L" : "M"}${x},${y}`;
		open = true;
	}
	return path;
}

export default function AtlasRiverfrontView(props: Props) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const highlightLayer = useRef<SVGSVGElement>(null);
	const discoveryLayer = useRef<SVGSVGElement>(null);
	const highlightFrame = useRef("");
	const highlightSelection = useRef<{ selected: string | null; related: string | null; focus: readonly [number, number] | null }>({ selected: null, related: null, focus: null });
	highlightSelection.current = { selected: props.selectedHighlight ?? null, related: props.relatedHighlight ?? null, focus: props.highlightFocus ?? null };
	const highlightShapes = useRef<HighlightShapeRefs>(new Map());
	const discoveryPoints = useMemo(() => (props.discoveries ?? atlasDiscoveries).map((discovery) => ({
		discovery,
		point: riverPointFromCoordinate(discovery.coordinate),
	})).filter(({ discovery }) => !discoveryHighlightPairs[discovery.id]), [props.discoveries]);
	const guideJump = useRef<string | null>(null);
	const cityPins = useRef<(HTMLButtonElement | null)[]>([]);
	const visibleCityPins = useRef<CityPin[]>([]);
	const interaction = useRef<HTMLDivElement>(null);
	const trainMarker = useRef<SVGGElement>(null);
	const ctaLayer = useRef<SVGSVGElement>(null);
	const [selectedStop, setSelectedStop] = useState<string | null>(null);
	const ctaFrame = useRef("");
	const discoveryFrame = useRef("");
	const current = useRef(props);
	const activeSeason = useRef(props.season);
	activeSeason.current = props.season;
	const entryFinished = useRef(!props.autoZoom);
	const entryFactor = useRef(1);
	const redraw = useRef<(() => void) | null>(null);
	const displayed = useRef<CameraPose | null>(null);
	const priorGuideFrame = useRef({ progress: 0, time: 0 });
	const cameraLead = useRef(0);
	// Wheel events can arrive several times between renderer frames. Keep the
	// predicted pose synchronous so each event anchors against the previous one.
	const pendingWheelZoom = useRef<{ view: TowerOrbit["view"]; pan: RiverPan } | null>(null);
	const flight = useRef<{ from: CameraPose; start: number; city: boolean } | null>(null);
	const pointer = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
	const { view, adjust } = props.orbit;
	const guided = props.mode === "guide";
	const exploring = props.mode === "explore";
	const choosing = props.mode === "choose";
	const chapter = props.route;
	const overlay = useMemo(() => (guided && chapter ? chapterOverlay(chapter) : null), [guided, chapter]);
	const displayedOverlay = useRef(overlay);
	const scaleKeyPan = (pan?: PanView): PanView | undefined => pan && ((right, forward) => {
		const scale = Math.max(1, .45 / (displayed.current?.view.zoom ?? view.zoom));
		interruptCityFlight();
		pan(right * scale, forward * scale);
	});
	const progress = props.guideProgress ?? 0;
	const train = useMemo(() => (guided && props.route ? guidedTrainOn(props.route, progress) : null), [guided, props.route, progress]);
	const shownTrain = guided && (props.showCta || progress > .25);
	const displayedTrain = useRef(train);

	function updateCityPins(camera: ReturnType<typeof riverCamera>, element: HTMLCanvasElement, zoom: number) {
		const pins: CityPin[] = [];
		visibleCityPins.current = pins;
		const opacity = current.current.mode === "guide" || element.dataset.cityOverview !== "ready" ? 0 :
			Math.max(0, Math.min(1, (CITY_LABEL_ZOOM - zoom) / (CITY_LABEL_ZOOM - CITY_CAPTURE_ZOOM)));
		const rect = opacity > 0 ? element.getBoundingClientRect() : null;
		const scene = rect && element.closest(".willis-riverfront");
		const panels = scene ? Array.from(scene.querySelectorAll(".riverfront-dock, .explore-chrome, .explore-drawer, .willis-details, details[open] > .riverfront-popover"))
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

	function updateDiscoveries(camera: ReturnType<typeof riverCamera>, element: HTMLCanvasElement, frameKey: string) {
		const layer = discoveryLayer.current;
		if (!layer) return;
		const width = element.clientWidth, height = element.clientHeight;
		const panels = Array.from(layer.closest(".willis-riverfront")?.querySelectorAll(
			".explore-chrome,.explore-drawer,.willis-details,.guide-conditions,.riverfront-discovery-panel,.riverfront-discovery-guide,details[open] > .riverfront-popover",
		) ?? []).map((panel) => panel.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
		const panelKey = panels.map(({ left, top, width: panelWidth, height: panelHeight }) =>
			`${left.toFixed(1)},${top.toFixed(1)},${panelWidth.toFixed(1)},${panelHeight.toFixed(1)}`).join(";");
		const key = `${frameKey}:${width}:${height}:${current.current.mode}:${current.current.showDiscoveries}:${current.current.activeDiscovery?.id ?? ""}:${panelKey}`;
		if (key === discoveryFrame.current) return;
		discoveryFrame.current = key;
		const layerRect = layer.getBoundingClientRect();
		layer.setAttribute("viewBox", `0 0 ${width} ${height}`);
		for (const { discovery, point } of discoveryPoints) {
			const marker = layer.querySelector<SVGGElement>(`[data-discovery="${discovery.id}"]`);
			if (!marker) continue;
			const [u, v] = camera.project([point[0], 2, point[1]]);
			const x = u * width, y = v * height;
			const active = current.current.activeDiscovery?.id === discovery.id;
			const onScreen = x >= 24 && x <= width - 24 && y >= 24 && y <= height - 24;
			const inFront = camera.depthOf([point[0], 2, point[1]]) > 4;
			const underPanel = panels.some((rect) => rect.left <= layerRect.left + x && rect.right >= layerRect.left + x &&
				rect.top <= layerRect.top + y && rect.bottom >= layerRect.top + y);
			const visible = !underPanel && (active || current.current.showDiscoveries) && onScreen && inFront;
			marker.style.display = visible ? "" : "none";
			marker.setAttribute("tabindex", visible ? "0" : "-1");
			marker.setAttribute("aria-hidden", String(!visible));
			marker.setAttribute("aria-pressed", String(active));
			if (visible) {
				marker.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
			}
		}
	}

	function updateCta(camera: ReturnType<typeof riverCamera>, element: HTMLCanvasElement, frameKey: string) {
		const layer = ctaLayer.current;
		if (!layer) {
			ctaFrame.current = "";
			return;
		}
		const width = element.clientWidth, height = element.clientHeight;
		const key = `${frameKey}:${width}:${height}`;
		if (key === ctaFrame.current) return;
		ctaFrame.current = key;
		layer.setAttribute("viewBox", `0 0 ${width} ${height}`);
		const ground = RAIL_ELEVATION;
		const near = 4;
		function screen(x: number, z: number) {
			const [u, v] = camera.project([x, ground, z]);
			return [u * width, v * height];
		}
		const drawing = current.current;
		const routeOverlay = drawing.mode === "guide" ? displayedOverlay.current : null;
		const trainPoint = displayedTrain.current?.point;
		const trainScreen = trainPoint ? screen(trainPoint[0], trainPoint[1]) : null;
		const activeStop = routeOverlay?.stops.find((stop) => stop.id === drawing.activeStop);
		const dockedStop = activeStop && trainScreen && camera.depthOf([activeStop.x, ground, activeStop.z]) > near ? screen(activeStop.x, activeStop.z) : null;
		const trainDocked = Boolean(dockedStop && trainScreen && Math.hypot(trainScreen[0] - dockedStop[0], trainScreen[1] - dockedStop[1]) <= 56);

		const marker = trainMarker.current;
		if (marker) {
			const { point } = displayedTrain.current!;
			const [x, y] = screen(...point);
			const visible = camera.depthOf([point[0], ground, point[1]]) > near &&
				x >= -40 && x <= width + 40 && y >= -24 && y <= height + 24;
			marker.style.display = visible && drawing.mode === "guide" && !trainDocked ? "" : "none";
			marker.dataset.docked = String(trainDocked);
			marker.setAttribute("aria-hidden", String(!visible || trainDocked));
			if (visible) {
				marker.querySelector("[data-train-anchor]")?.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
			}
		}
		if (drawing.mode === "guide") {
			// The chapter's own line and stops: one active route, its designated
			// stops, and nothing from the rest of the network. The bright trace
			// advances from the boarding platform with the train's actual leg and
			// fraction, including the walking transfer.
			const ridePosition = drawing.route ? guidedPositionOn(drawing.route, drawing.guideProgress ?? 0) : null;
			for (const [index, leg] of (drawing.route?.legs ?? []).entries()) {
				const points: GroundPoint[] = leg.segments.flatMap(({ start, end }) =>
					[[start[0], ground, start[1]] as GroundPoint, [end[0], ground, end[1]] as GroundPoint]);
				const fullPath = chapterPath(camera, points, width, height, near);
				layer.querySelectorAll(`[data-chapter="${index}"], [data-transfer-base="${index}"]`).forEach((path) => path.setAttribute("d", fullPath));
				const fraction = ridePosition && index < ridePosition.leg ? 1
					: ridePosition?.leg === index ? ridePosition.fraction : 0;
				const trace = legTraceAt(drawing.route!, index, fraction).map(([x, z]) => [x, ground, z] as GroundPoint);
				const progressPath = chapterPath(camera, trace, width, height, near);
				layer.querySelector(`[data-leg-progress="${index}"]`)?.setAttribute("d", progressPath);
			}
			layer.querySelectorAll<SVGGElement>("[data-chapter-stop]").forEach((station) => {
				const stop = routeOverlay?.stops[Number(station.dataset.chapterStop)];
				if (!stop) return;
				const [u, v] = screen(stop.x, stop.z);
				const visible = camera.depthOf([stop.x, ground, stop.z]) > near && u > 8 && v > 8 && u < width - 8 && v < height - 8;
				station.style.display = visible ? "" : "none";
				if (visible) station.setAttribute("transform", `translate(${u.toFixed(1)} ${v.toFixed(1)})`);
			});
			return;
		}
		if (!drawing.showCta) return;

		// Free roam: draw only the lines whose geometry is near the camera.
		for (const route of riverCtaRoutes) {
			const far = route.segments.every(([x1, z1]) => {
				const [cx, cz] = camera.center;
				return Math.hypot(x1 - cx, z1 - cz) > camera.distance + 1500;
			});
			if (far) {
				layer.querySelectorAll(`[data-route="${route.id}"]`).forEach((element) => element.setAttribute("d", ""));
				continue;
			}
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
			layer.querySelectorAll(`[data-route="${route.id}"]`).forEach((element) => element.setAttribute("d", path));
		}
		for (const [i, stop] of riverCtaStations.entries()) {
			const station = layer.querySelector<SVGGElement>(`[data-stop-index="${i}"]`);
			if (!station) continue;
			const [x, z] = stop.point;
			const [u, v] = screen(x, z);
			const visible = camera.depthOf([x, ground, z]) > near && u > 8 && v > 8 && u < width - 8 && v < height - 8;
			station.style.display = visible ? "" : "none";
			if (visible) station.setAttribute("transform", `translate(${u.toFixed(1)} ${v.toFixed(1)})`);
		}
	}

	useLayoutEffect(() => {
		if (current.current.mode !== "guide") canvas.current?.focus({ preventScroll: true });
	}, []);

	useLayoutEffect(() => {
		const pendingWheel = pendingWheelZoom.current;
		if (pendingWheel) {
			const view = props.orbit.view;
			const matches = props.mode === "explore" && Math.abs(view.yaw - pendingWheel.view.yaw) < 1e-7 &&
				Math.abs(view.pitch - pendingWheel.view.pitch) < 1e-7 && Math.abs(view.zoom - pendingWheel.view.zoom) < 1e-7 &&
				Math.abs(props.pan[0] - pendingWheel.pan[0]) < 1e-4 && Math.abs(props.pan[1] - pendingWheel.pan[1]) < 1e-4;
			if (!matches) pendingWheelZoom.current = null;
		}
		if (current.current.orbit.view !== props.orbit.view ||
			current.current.pan !== props.pan || current.current.place !== props.place || (props.guideProgress ?? 0) > .02) {
			entryFinished.current = true;
		}
		if (current.current.showCta !== props.showCta || current.current.mode !== props.mode || current.current.route !== props.route) ctaFrame.current = "";
		const selectingStop = props.activeStop && (props.activeStop !== current.current.activeStop || current.current.mode !== props.mode);
		if (current.current.mode !== "guide" && current.current.cityFlight.id !== props.cityFlight.id && displayed.current) {
			flight.current = { from: displayed.current, start: performance.now(), city: true };
		} else if (selectingStop && displayed.current &&
			(!guided || guideJump.current === props.activeStop)) {
			flight.current = { from: displayed.current, start: performance.now(), city: false };
			guideJump.current = null;
		} else if (current.current.guideProgress !== props.guideProgress ||
			current.current.pan !== props.pan || current.current.orbit.view !== props.orbit.view) {
			flight.current = null;
		}
		current.current = props;
		displayedTrain.current = train;
		displayedOverlay.current = overlay;
		redraw.current?.();
	}, [props, train]);

	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		let cleanup: (() => void) | undefined;
		let stopped = false;
		const unavailable = () => current.current.status("fallback");
		element.addEventListener("webglcontextlost", unavailable);

		const seasonal = loadSeasonalGeometry().then((vertices) => {
			if (!stopped) element.dataset.seasonalGeometry = "ready";
			return vertices;
		}).catch(() => {
			if (!stopped) element.dataset.seasonalGeometry = "fallback";
			return new Float32Array();
		});
		Promise.all([loadMesh("riverfront"), seasonal]).then(([mesh, seasonalVertices]) => {
			if (stopped) return;
			const landmarks: number[] = [];
			addWillisTower(landmarks, RIVER_WILLIS[0], RIVER_WILLIS[2]);
			addMarinaCity(landmarks);
			const renderer = mountRiverRenderer(element, mesh, new Float32Array(landmarks), seasonalVertices);
			if (!renderer) return unavailable();
			void loadEntities().then((models) => {
				if (!stopped && models.length) {
					renderer.setEntities(createEntityEngine(models));
					schedule();
				}
			}).catch(() => {});

			const reduced = matchMedia("(prefers-reduced-motion: reduce)");
			let frame = 0;
			let previous = 0;
			let inView = true;
			let ambientTime = 0;
			let ambientFrame: number | undefined;
			const started = performance.now();
			const pending = new Set<string>();
			const failed = new Set<string>();
			const pendingFoliage = new Set<string>();
			const failedFoliage = new Set<string>();
			const pendingCounty = new Set<string>();
			const failedCounty = new Set<string>();
			const countyParent = countyImageryParent();
			let countyParentPending = false;
			let countyParentReady = false;
			let countyParentFailed = false;
			let activeCountyIds: string[] = [];
			let targetCountyIds: string[] = [];
			let previousCountyCenter: readonly [number, number] | undefined;
			let wanted: string[] = [];
			let overviewRetry: ReturnType<typeof setTimeout> | undefined;
			function loadOverview(retry = true) {
				loadMesh(CITY_OVERVIEW.id).then((mesh) => {
					if (stopped || !renderer?.addOverview(mesh)) return;
					element!.dataset.cityOverview = "ready";
					current.current.onCityReady?.();
					schedule();
				}).catch(() => {
					if (!stopped && retry) overviewRetry = setTimeout(() => loadOverview(false), 1500);
				});
			}
			const paint = (time: number) => {
				const { orbit, env, place, snow, pan, mode, guideProgress = 0, exploreGuide, reveal = 0, route } = current.current;
				const guided = mode === "guide";
				const exploring = mode === "explore";
				const previous = priorGuideFrame.current;
				const elapsed = Math.max(8, Math.min(100, time - previous.time));
				const delta = guideProgress - previous.progress;
				const predictedLead = Math.abs(delta) > .25
					? 0 : Math.max(-.075, Math.min(.075, delta * 36 / elapsed));
				const leadBlend = 1 - Math.exp(-elapsed / 130);
				if (!guided || reduced.matches) cameraLead.current = 0;
				else cameraLead.current += (predictedLead - cameraLead.current) * leadBlend;
				priorGuideFrame.current = { progress: guideProgress, time };
				const cameraProgress = route ? Math.max(0, Math.min(route.phases, guideProgress + cameraLead.current)) : guideProgress;
				const guide = guided && route && cameraProgress > .02
					? { ...guidedPositionOn(route, cameraProgress), progress: cameraProgress, orbitOrigin: WILLIS_ORBIT_DEFAULT }
					: undefined;
				let cameraGuide = guided ? guide : exploreGuide;
				entryFactor.current = entryFinished.current || reduced.matches ? 1 : riverEntryZoom(time - started);
				entryFinished.current ||= entryFactor.current >= 1;
				const baseView = guided ? WILLIS_ORBIT_DEFAULT : orbit.view;
				let cameraPan = guided ? [0, 0] as const : pan;
				let view = { ...baseView, zoom: baseView.zoom * entryFactor.current };
				// The Wells Street Bridge reveal blends the ride camera toward the
				// wide river framing over route progress; the guide point stays on
				// the train, so the reveal never displaces it.
				if (guided && reveal > 0 && !reduced.matches) {
					const shortest = ((REVEAL_VIEW.yaw - baseView.yaw + 540) % 360) - 180;
					view = {
						yaw: view.yaw + shortest * reveal,
						pitch: view.pitch + (REVEAL_VIEW.pitch - baseView.pitch) * reveal,
						zoom: view.zoom * Math.exp(Math.log(REVEAL_VIEW.zoom / baseView.zoom) * reveal),
					};
				}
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
				const overlaySegments: [number, number, number, number, string][] = [];
				if (guided && current.current.route) {
					for (const [index, span] of (displayedOverlay.current?.spans ?? []).entries()) {
						const color = current.current.route.legs[index]?.color ?? "#d9d4c7";
						for (let i = 1; i < span.length; i += 1) overlaySegments.push([span[i - 1][0], span[i - 1][2], span[i][0], span[i][2], color]);
					}
				}
				const overlayVertices = railRouteWorldVertices(overlaySegments);
				const ride = displayedTrain.current;
				if (ride) for (const car of ride.cars) overlayVertices.push(...railcarWorldVertices(car, ride.color));
				const camera = renderer.draw(view, target,
					env, scheduledColors, reduced.matches ? 0 : ambientTime, snow, cameraPan, cameraGuide, reduced.matches, activeSeason.current,
					overlayVertices.length ? new Float32Array(overlayVertices) : undefined);
				let countyCenter = camera.center;
				if (previousCountyCenter) {
					const dx = camera.center[0] - previousCountyCenter[0];
					const dz = camera.center[1] - previousCountyCenter[1];
					const step = Math.hypot(dx, dz);
					if (step > .01) {
						const lead = Math.min(1200, camera.distance * .18);
						const scale = Math.min(8, lead / step);
						countyCenter = [camera.center[0] + dx * scale, camera.center[1] + dz * scale];
					}
				}
				previousCountyCenter = camera.center;
				const footprint = [[0, 0], [element.width, 0], [0, element.height], [element.width, element.height]]
					.map(([x, y]) => groundPointAt(camera, x, y, element.width, element.height))
					.filter((point): point is readonly [number, number] => Boolean(point));
				const visibleBounds = footprint.length ? [
					Math.min(...footprint.map((point) => point[0])), Math.max(...footprint.map((point) => point[0])),
					Math.min(...footprint.map((point) => point[1])), Math.max(...footprint.map((point) => point[1])),
				] as const : undefined;
			const forecastX = countyCenter[0] - camera.center[0];
			const forecastZ = countyCenter[1] - camera.center[1];
			const forecastBounds = visibleBounds ? [visibleBounds[0] + forecastX, visibleBounds[1] + forecastX,
				visibleBounds[2] + forecastZ, visibleBounds[3] + forecastZ] as const : undefined;
			const countyTiles = exploring || guided ? countyImageryTiles(countyCenter, camera.distance, forecastBounds,
				guided && element.clientWidth >= 860) : [];
				const countyIds = countyTiles.map((tile) => tile.id);
				if ((exploring || guided) && !countyParentReady && !countyParentPending && !countyParentFailed) {
					countyParentPending = true;
					const image = new Image();
					image.crossOrigin = "anonymous";
					image.onload = () => {
						countyParentPending = false;
						countyParentReady = !stopped && renderer.setCountyParentImagery(countyParent.bounds, image);
						countyParentFailed = !countyParentReady;
						if (countyParentReady) schedule();
					};
					image.onerror = () => { countyParentPending = false; countyParentFailed = true; schedule(); };
					image.src = countyParent.url;
				}
				if (countyIds.join(",") !== targetCountyIds.join(",")) {
					targetCountyIds = countyIds;
					if (!countyIds.length) {
						activeCountyIds = [];
						failedCounty.clear();
						renderer.keepCountyImagery([]);
					}
				}
				if (countyIds.length) {
					renderer.keepCountyImagery([...activeCountyIds, ...countyIds]);
					for (const tile of countyTiles) {
						if (renderer.countyImageryIds.includes(tile.id) || pendingCounty.has(tile.id) || failedCounty.has(tile.id) || pendingCounty.size + Number(countyParentPending) >= 2) continue;
						pendingCounty.add(tile.id);
						const image = new Image();
						image.crossOrigin = "anonymous";
						image.onload = () => {
							pendingCounty.delete(tile.id);
							if (!stopped && targetCountyIds.includes(tile.id)) {
								if (!renderer.addCountyImagery(tile.id, tile.bounds, image)) failedCounty.add(tile.id);
								const resident = renderer.countyImageryIds;
								if (targetCountyIds.every((id) => resident.includes(id))) {
									activeCountyIds = [...targetCountyIds];
									renderer.setCountyImagery(activeCountyIds);
									renderer.keepCountyImagery(activeCountyIds);
								}
								schedule();
							} else if (!stopped) schedule();
						};
						image.onerror = () => { pendingCounty.delete(tile.id); failedCounty.add(tile.id); if (!stopped) schedule(); };
						image.src = tile.url;
					}
				}
				if (countyIds.length) {
					element.dataset.countyImagery = renderer.countyImageryIds.length === countyIds.length ? "ready" : failedCounty.size ? "limited" : "loading";
					element.dataset.countyImageryTiles = String(renderer.countyImageryIds.length);
					element.dataset.countyImageryTarget = String(countyIds.length);
					element.dataset.countyImageryParent = countyParentReady ? "ready" : countyParentFailed ? "fallback" : "loading";
				} else {
					delete element.dataset.countyImagery;
					delete element.dataset.countyImageryTiles;
					delete element.dataset.countyImageryTarget;
					delete element.dataset.countyImageryParent;
				}
				updateDiscoveries(camera, element, `${place}:${view.yaw}:${view.pitch}:${view.zoom}:${cameraPan}:${cameraGuide?.progress}:${cameraGuide?.point}`);
				const entityState = renderer.entityState;
				element.dataset.entities = String(entityState?.models ?? 0);
				element.dataset.entityVisible = String(entityState?.visible ?? 0);
				element.dataset.entityDraws = String(entityState?.drawCalls ?? 0);
				displayed.current = { view, pan: cameraPan, guide: cameraGuide, place, center: camera.center };
				const pendingWheel = pendingWheelZoom.current;
				if (pendingWheel && Math.abs(view.zoom - pendingWheel.view.zoom) < 1e-7 &&
					Math.abs(cameraPan[0] - pendingWheel.pan[0]) < 1e-4 && Math.abs(cameraPan[1] - pendingWheel.pan[1]) < 1e-4) {
					pendingWheelZoom.current = null;
				}
				element.dataset.cityFlight = selecting?.city && flight.current ? "descending" : "idle";
				const destination = flight.current?.city && flight.current.from.view.zoom <= CITY_LABEL_ZOOM && !reduced.matches
					? current.current.cityFlight.destination : undefined;
				// Request the landing area before its detail is visible. The existing fade still follows the camera.
				wanted = guided || element.dataset.cityOverview !== "ready" ? [] : destination
					? nearbyCityDetails(destination.point[0], destination.point[1], Math.min(camera.distance, 4500))
					: nearbyCityDetails(...camera.center, camera.distance);
				// The authored ride mesh already supplies its downtown buildings and
				// legacy trees. Stream only separate full-source tree assets along the
				// moving guide camera, without loading overlapping solid city meshes.
				const wantedFoliage = guided ? nearbyCityDetails(...camera.center, camera.distance)
					: element.dataset.cityOverview === "ready" ? wanted : [];
				renderer.keepDetails(wanted, wantedFoliage);
				const resident = renderer.detailIds;
				for (const id of failed) if (!wanted.includes(id)) failed.delete(id);
				for (const id of wanted) {
					if (pending.size >= 3) break;
					if (pending.has(id) || resident.includes(id) || failed.has(id)) continue;
					pending.add(id);
					loadMesh(id).then((detail) => {
						if (!stopped && wanted.includes(id) && !renderer.addDetail(id, detail)) failed.add(id);
					}).catch(() => failed.add(id)).finally(() => {
						pending.delete(id);
						if (!stopped) schedule();
					});
				}
				for (const id of failedFoliage) if (!wantedFoliage.includes(id)) failedFoliage.delete(id);
				let foliageResident = renderer.foliageIds;
				for (const id of wantedFoliage) {
					if (!cityFoliageAsset(id) || foliageResident.includes(id) || pendingFoliage.has(id) || failedFoliage.has(id)) continue;
					pendingFoliage.add(id);
					loadFoliage(id).then((trees) => {
						if (!stopped && wantedFoliage.includes(id) && !renderer.addFoliage(id, trees)) failedFoliage.add(id);
					}).catch(() => failedFoliage.add(id)).finally(() => {
						pendingFoliage.delete(id);
						if (!stopped) schedule();
					});
				}
				foliageResident = renderer.foliageIds;
				if (foliageResident.length) element.dataset.foliageTiles = foliageResident.join(",");
				else delete element.dataset.foliageTiles;
				element.dataset.foliageBytes = String(renderer.foliageByteSize);
				element.dataset.foliageTriangles = String(renderer.foliageTriangleCount);
				element.dataset.foliagePending = String(pendingFoliage.size);
				const foliageOpacity = renderer.foliageOpacity;
				if (foliageOpacity.length) element.dataset.foliageOpacity = foliageOpacity.map(([id, alpha]) => `${id}:${alpha.toFixed(3)}`).join(",");
				else delete element.dataset.foliageOpacity;
				if (failedFoliage.size) element.dataset.foliageFailed = [...failedFoliage].sort().join(",");
				else delete element.dataset.foliageFailed;
				if (resident.length) element.dataset.neighborhoods = resident.join(",");
				else delete element.dataset.neighborhoods;
				element.dataset.cityCenter = camera.center.map((value) => value.toFixed(2)).join(",");
				if (exploring) updateCityPins(camera, element, view.zoom);
				const [x] = target;
				const focus = place === "willis" ? [x - 22.86, 521, RIVER_WILLIS[2]] as const : [x, riverLandmarks[place].target[1] * 2, riverLandmarks[place].target[2]] as const;
				const foot = place === "willis" ? [x, -6, RIVER_WILLIS[2]] as const : [x, -6, riverLandmarks[place].target[2]] as const;
				element.dataset.landmarkFrame = JSON.stringify({ tip: camera.project(focus), base: camera.project(foot) });
				element.dataset.mastColors = scheduledColors.join(",");
				element.dataset.renderZoom = view.zoom.toFixed(4);
				element.dataset.initialZoom ??= element.dataset.renderZoom;
				element.dataset.weather = env.weather.precipitation ?? "unknown";
				element.dataset.snow = String(snow);
				element.dataset.foliage = env.foliage.cover.toFixed(3);
				element.dataset.ride = guided ? guideProgress.toFixed(4) : "explore";
				element.dataset.reveal = guided ? reveal.toFixed(3) : "0";
				const frameKey = `${place}:${view.yaw}:${view.pitch}:${view.zoom}:${cameraPan}:${guideProgress}:${cameraGuide?.progress}:${cameraGuide?.point}:${env.sun.direction}:${env.daylight}`;
				updateCta(camera, element, frameKey);
				// The marks ride the same frame key as the CTA overlay: they
				// re-trace when the camera moves and skip when it does not.
				const highlightState = highlightSelection.current;
				const highlightKey = frameKey + ":" + (highlightState.selected ?? "") + ":" + (highlightState.related ?? "") + ":" + (highlightState.focus ? "1" : "0");
				if (props.highlights?.length && highlightKey !== highlightFrame.current) {
					highlightFrame.current = highlightKey;
					updateHighlightShapes({
						camera: camera as unknown as HighlightCamera,
						layer: highlightLayer.current,
						refs: highlightShapes.current,
						width: element.clientWidth,
						height: element.clientHeight,
						zoom: view.zoom,
						selected: highlightState.selected,
						related: highlightState.related,
						sparseZoom: .07,
						focus: highlightState.focus,
						revealRadius: highlightState.focus ? 450 : Infinity,
					});
				}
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
				clearTimeout(overviewRetry);
				cancelAnimationFrame(frame);
				resize.disconnect();
				visibility.disconnect();
				document.removeEventListener("visibilitychange", onVisibility);
				reduced.removeEventListener("change", schedule);
				renderer.dispose();
				redraw.current = null;
			};

			paint(started);
			if (!entryFinished.current) schedule();
			current.current.status("ready");
			// The chooser preview and free roam both fly the city overview; the
			// guide loads it only when its chapter leaves the authored scene.
			const overviewNow = current.current.mode !== "guide" ||
				Boolean(current.current.route?.stops.some((stop) => !stop.covered));
			if (overviewNow) loadOverview();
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

	function zoomAt(factor: number, client?: readonly [number, number]): boolean {
		const { mode, orbit, selectDestination } = current.current;
		if (mode !== "explore") return false;
		const activeFlight = flight.current;
		if (activeFlight?.city && factor > 1 && orbit.view.zoom > activeFlight.from.view.zoom) return false;
		interruptCityFlight();
		const frame = displayed.current;
		const pending = pendingWheelZoom.current;
		const zoom = pending?.view.zoom ?? frame?.view.zoom ?? orbit.view.zoom;
		const rect = canvas.current?.getBoundingClientRect();
		if (selectDestination && rect && zoom <= CITY_CAPTURE_ZOOM && zoom * factor > CITY_CAPTURE_ZOOM) {
			const [x, y] = client ? [client[0] - rect.left, client[1] - rect.top] : [rect.width / 2, rect.height / 2];
			const radius = Math.min(104, Math.max(52, rect.width * .17));
			let nearest: CityDestination | undefined;
			let gap = radius;
			for (const pin of visibleCityPins.current) {
				const distance = Math.hypot(pin.x - x, pin.y - y);
				if (distance < gap) {
					gap = distance;
					nearest = pin.destination;
				}
			}
			if (nearest) {
				pendingWheelZoom.current = null;
				selectDestination(nearest);
				return true;
			}
		}
		if (rect) {
			const view = pending?.view ?? frame?.view ?? orbit.view;
			const pan = pending?.pan ?? frame?.pan ?? current.current.pan;
			const target = riverLandmarks[frame?.place ?? current.current.place].target;
			const guide = frame?.guide ?? current.current.exploreGuide;
			const x = client ? client[0] - rect.left : rect.width / 2;
			const y = client ? client[1] - rect.top : rect.height / 2;
			const aspect = rect.width / Math.max(1, rect.height);
			const before = riverCamera(view, target, aspect, pan, guide);
			const nextView = moveOrbit(view, 0, 0, factor, CITY_MIN_ZOOM);
			const after = riverCamera(nextView, target, aspect, pan, guide);
			const anchoredPan = panForZoomAnchor(before, after, pan, x, y, rect.width, rect.height);
			const nextPan = anchoredPan ?? pan;
			pendingWheelZoom.current = { view: nextView, pan: nextPan };
			if (anchoredPan) current.current.setPan(anchoredPan);
		}
		orbit.adjust(0, 0, factor);
		return false;
	}

	useLayoutEffect(() => {
		if (props.mode !== "explore") return;
		const controls = props.cityControls;
		controls.current = { zoom: zoomAt, interrupt: interruptCityFlight };
		return () => { controls.current = null; };
	}, []);

	useEffect(() => {
		const element = interaction.current;
		if (!element || current.current.mode !== "explore") return;
		let baseline: { x: number; y: number; span: number } | null = null;
		let claimed = false;
		function measure(touches: TouchList) {
			const [first, second] = Array.from(touches).slice(0, 2);
			return measurePinch(first, second);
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
				const captured = zoomAt(zoom, [next.x, next.y]);
				if (!captured && !flight.current?.city) dragBy(element!, dx, dy);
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

	// Free exploration claims drags and wheel over the canvas; the guided ride
	// keeps native one-finger scrolling, and the chooser stays read-only.
	useEffect(() => {
		const element = interaction.current;
		if (!element) return;
		let touch: { id: number; x: number; y: number } | null = null;
		function startTouch(event: TouchEvent) {
			if (current.current.mode !== "explore" || event.touches.length !== 1) {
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
			const { mode } = current.current;
			if (mode !== "explore" || !event.cancelable || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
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
		const { mode, guideProgress = 0, movePan, exploreOnDrag, exploreGuide, orbit, place } = current.current;
		const panView = exploreOnDrag ?? movePan;
		if (mode !== "explore" || !panView) return;
		const { width, height } = element.getBoundingClientRect();
		const target = riverLandmarks[place].target;
		const { distance, focal } = riverCamera({ ...orbit.view, zoom: zoom ?? orbit.view.zoom }, target,
			width / Math.max(1, height), undefined, exploreGuide);
		const metresPerPixel = 2 * distance * focal[1] / Math.max(1, height);
		panView(-dx * metresPerPixel, dy * metresPerPixel * 1.5);
	}

	function drag(event: PointerEvent<HTMLDivElement>) {
		const old = pointer.current;
		if (!old || old.id !== event.pointerId) return;
		const { mode } = current.current;
		const dx = event.clientX - old.x, dy = event.clientY - old.y;
		const firstMove = !old.dragging;
		if (Math.hypot(dx, dy) < (firstMove ? 5 : 2)) return;
		if (mode !== "explore") return;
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
		// The guide and the chooser keep native scrolling; only free roam claims the gesture.
		<div className="riverfront-interaction" ref={interaction} data-guided={guided || choosing} data-entry={exploring || choosing}
			onPointerDown={start} onPointerMove={drag} onPointerUp={finish}
			onPointerLeave={(event) => { if (!pointer.current?.dragging) finish(event); }}
			onLostPointerCapture={(event) => { if (event.target === event.currentTarget) finish(event); }} onPointerCancel={finish}>
			<canvas ref={canvas} className={`riverfront-canvas tower-orbit-model${guided ? "" : " tower-orbit-drag"}`}
				role={choosing ? "img" : "application"} tabIndex={choosing ? -1 : 0}
				aria-label={choosing ? "Preview of the Chicago River 3D scene" : "Chicago River 3D view"}
				aria-describedby={guided ? "atlas-riverfront-guide-help" : exploring ? "atlas-explore-controls-help" : undefined} data-yaw={view.yaw} data-pitch={view.pitch} data-zoom={view.zoom} data-pan={props.pan.join(",")}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						if (guided) return;
						event.stopPropagation();
						const interrupted = interruptCityFlight();
						if (props.landmarkSelected || !interrupted) props.close();
					} else if (exploring) {
						orbitKeys(event, (yaw, pitch, zoom) => {
							if (zoom && exploring) zoomAt(zoom);
							else {
								interruptCityFlight();
								adjust(yaw, pitch, zoom);
							}
						}, scaleKeyPan(props.movePan), scaleKeyPan(props.alternatePan));
					}
				}}
			/>
			{exploring || guided ? <div className="riverfront-imagery-credit" role="note">
				<a href="https://gis.cookcountyil.gov/imagery/rest/services/CookOrtho2025/ImageServer/info/iteminfo" target="_blank" rel="noreferrer">Cook County 2025 aerial imagery</a>
				<span>{guided ? "2025 aerial ground texture; night lighting is simulated." : "Live stream; availability and reuse terms are not guaranteed."}</span>
			</div> : null}
			{exploring && CITY_DESTINATIONS.map((destination, i) => (
				<button type="button" className="riverfront-city-label" key={destination.name} hidden
					aria-label={`Fly to ${destination.name}`}
					ref={(pin) => { cityPins.current[i] = pin; }} onClick={() => {
						canvas.current?.focus({ preventScroll: true });
						props.selectDestination?.(destination);
					}}><span>{destination.name}</span></button>
			))}
			{props.highlights?.length ? (
				<AtlasHighlightMaps highlights={props.highlights} selected={props.selectedHighlight ?? null}
					related={props.relatedHighlight ?? null} onSelect={(highlight, trigger) => props.selectHighlight?.(highlight, trigger)}
					layerRef={highlightLayer} refs={highlightShapes.current} />
			) : null}
			<svg className="riverfront-discoveries" ref={discoveryLayer} role="group" aria-label="Chicago discoveries">
				{discoveryPoints.map(({ discovery }) => (
					<g key={discovery.id} data-discovery={discovery.id} className="riverfront-discovery" role="button" tabIndex={0}
						aria-label={discovery.accessibleLabel} aria-pressed={props.activeDiscovery?.id === discovery.id}
						onClick={(event) => props.onSelectDiscovery?.(props.activeDiscovery?.id === discovery.id ? null : discovery, event.currentTarget)}
						onKeyDown={(event) => {
							if (event.key !== "Enter" && event.key !== " ") return;
							event.preventDefault();
							props.onSelectDiscovery?.(props.activeDiscovery?.id === discovery.id ? null : discovery, event.currentTarget);
						}}>
						<circle r="14" fill="transparent" />
						<path className="riverfront-discovery-star" d="M0 -9 7.8 -4.5 7.8 4.5 0 9 -7.8 4.5 -7.8 -4.5Z" />
						<path className={highlightStyles.discoveryGlyph} d="M-4 -2H4M-4 2H4M-2 -4V4M2 -4V4" />
						<text y="-13">{discovery.title}</text>
					</g>
				))}
			</svg>
			{(guided || props.showCta) ? (
				<svg className="riverfront-cta" ref={ctaLayer} role="group" aria-label={guided ? "Walkthrough route" : "CTA network routes"}>
					{guided && chapter ? (
						<>
							{chapter.legs.map((leg, index) => leg.transfer ? (
								<g key={`t${index}`} aria-hidden="true">
									<path className="cta-route-casing" data-transfer-base={index} />
									<path className="cta-transfer-line" data-transfer-base={index} />
									<path className="cta-route-progress cta-transfer-progress" data-leg-progress={index} />
								</g>
							) : (
								<g key={`l${index}`} aria-hidden="true">
									<path className="cta-route-casing" data-chapter={`${index}`} />
									<path className="cta-route-line" data-chapter={`${index}`} stroke={leg.color} />
									<path className="cta-route-progress" data-leg-progress={index} stroke={leg.color} />
								</g>
							))}
							{chapter.stops.map((stop) => !stop.terminal && (
								<g key={stop.id} data-chapter-stop={stop.index - 1} role="button" tabIndex={0} className={`riverfront-cta-stop${stop.covered ? "" : " riverfront-cta-stop-schematic"}`}
									aria-label={`${stop.name}, ${stop.lineName}`}
									aria-pressed={props.activeStop === stop.id || selectedStop === stop.id}
									onClick={() => props.selectStop?.(stop.id)} onKeyDown={(event) => {
										if (event.key === " " || event.key === "Enter") { event.preventDefault(); props.selectStop?.(stop.id); }
									}}>
									<circle r="22" fill="transparent" />
									<circle className="riverfront-cta-dot" r="5" stroke={stop.color} />
									<text x="9" y="-8" aria-hidden="true">{stop.name}</text>
								</g>
							))}
						</>
					) : riverCtaRoutes.map((route) => (
						<g key={route.id} aria-hidden="true">
							<path className="cta-route-casing" data-route={route.id} />
							<path className="cta-route-line" data-route={route.id} stroke={route.color} />
						</g>
					))}
					{props.showCta && !guided ? riverCtaStations.map((stop, i) => (
						<g key={`${stop.route}-${stop.id}`} data-stop-index={i} role="button" tabIndex={0} className="riverfront-cta-stop"
							aria-label={`${stop.name}, CTA ${stop.route === "red" ? "Red" : stop.route === "blue" ? "Blue" : stop.route.toUpperCase()} Line`}
							aria-pressed={props.activeStop === stop.id || selectedStop === `${stop.route}-${stop.id}`}
							onClick={() => {
								setSelectedStop(selectedStop === `${stop.route}-${stop.id}` ? null : `${stop.route}-${stop.id}`);
								props.selectOtherStop?.(stop.id);
							}} onKeyDown={(event) => {
								if (event.key === " " || event.key === "Enter") { event.preventDefault(); setSelectedStop(selectedStop === `${stop.route}-${stop.id}` ? null : `${stop.route}-${stop.id}`); props.selectOtherStop?.(stop.id); }
							}}>
							<circle r="22" fill="transparent" />
							<circle className="riverfront-cta-dot" r="5" stroke={stop.color} />
							<text x="9" y="-8" aria-hidden="true">{stop.name}</text>
						</g>
					)) : null}
					{shownTrain ? (
						<g ref={trainMarker} className="riverfront-ride-train riverfront-ride-position-marker" role="img"
							aria-label={train?.transfer ? "Schematic position in the transfer" : "Schematic train position on the walkthrough route"}
							data-train-progress={progress.toFixed(4)}
							data-transfer-marker={train?.transfer}>
							<g data-train-anchor="">
								<circle className="riverfront-ride-position-ring" r="10" />
								<circle className="riverfront-ride-position-dot" r="3.5" />
								<text x="14" y="3.5">TRAIN</text>
							</g>
						</g>
					) : null}
				</svg>
			) : null}
		</div>
	);
}
