"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { landmarkKeys, riverLandmarks, type RiverLandmark } from "@/content/river-landmarks";
import { atlas } from "@/content/load";
import { coordinateFromRiver } from "@/lib/atlas-river-cta";
import rawNetwork from "../../../content/cta-network.json";
import { stations as portfolioStations } from "@/content/load";
import { positionOnRoute, projectCoordinate, type RailNetwork, type RailStation, type RailRoute, type Point } from "@/content/cta-geometry";
import CtaLive from "./CtaLive";
import RailBasemap from "./RailBasemap";
import GeographicMap, { type GeographicCamera, type GeographicMapHandle } from "./GeographicMap";
import TrainSprite from "./TrainSprite";
import { spriteBearing } from "@/content/train-sprite";
import { numpadArrow, type MapMode } from "@/content/geographic-map";
import { publicPlaces, type PublicPlace } from "@/content/public-places";
import geography from "../../../content/chicago-basemap.json";
import { TransitDisruptions, TransitGuide } from "./TransitPanel";

const network = rawNetwork as unknown as RailNetwork;
const SERVICE_URL = process.env.NEXT_PUBLIC_SERVICE_URL ?? "";
const routeColors: Record<string, string> = { red: "#f25b70", blue: "#36b9ee", brn: "#bd9271", g: "#48c17b", org: "#ff814d", p: "#b49be4", pink: "#ed9fc5", y: "#f9e300" };
type Train = { id: string; route: string; lat: number; lon: number; heading: number; destination: string; nextStation: string; nextStationId: string; isDelayed: boolean; isScheduled?: boolean };
type Feed = { kind: "loading" | "live" | "empty" | "offline"; trains: Train[]; asOf: string };
const initialFeed: Feed = { kind: SERVICE_URL ? "loading" : "offline", trains: [], asOf: "" };

/** Keep the live network feed independent of station and camera changes. */
function useCtaNetwork() {
	const [feed, setFeed] = useState(initialFeed);
	useEffect(() => {
		if (!SERVICE_URL) return;
		const controller = new AbortController();
		let timer = 0;
		async function poll() {
			if (document.hidden) { timer = window.setTimeout(poll, 15_000); return; }
			const get = async (path: string) => {
				const response = await fetch(`${SERVICE_URL}/${path}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
				if (!response.ok) throw new Error("Feed unavailable");
				return response.json();
			};
			const data = await get("positions").catch(() => null);
			if (controller.signal.aborted) return;
			const age = Date.now() - Date.parse(data?.as_of ?? "");
			const fresh = data?.available === true && Number.isFinite(age) && age >= -5_000 && age < 90_000;
			const trains = fresh && Array.isArray(data.trains) ? data.trains.filter((train: Train) =>
				train.isScheduled !== true && typeof train.id === "string" && typeof train.route === "string" && Number.isFinite(train.lat) && Number.isFinite(train.lon)) : [];
			setFeed({ kind: !fresh ? "offline" : trains.length ? "live" : "empty", trains, asOf: fresh ? data.as_of : "" });
			timer = window.setTimeout(poll, 15_000);
		}
		poll();
		return () => { controller.abort(); window.clearTimeout(timer); };
	}, []);
	return feed;
}

type Box = [number, number, number, number];
const cityBox: Box = [-220, -230, 420, 540];
export type CitywideHandoff = { camera: GeographicCamera; arrive: () => void };

function cameraBox({ center: [lon, lat], zoom }: GeographicCamera, width: number, height: number): Box {
	const [x, y] = projectCoordinate(lat, lon, network.projection);
	const metresPerPixel = 2 * Math.PI * 6378137 * Math.cos(lat * Math.PI / 180) / (512 * 2 ** zoom);
	const scale = metresPerPixel / network.projection.metresPerUnit;
	return [x - width * scale / 2, y - height * scale / 2, width * scale, height * scale];
}
const landmarkPoints = landmarkKeys.map((id) => {
	const { target, name, building } = riverLandmarks[id];
	const [lon, lat] = coordinateFromRiver(target[0], target[2]);
	return { id, name, feature: atlas.buildings.find((item) => item.name === building)!.feature,
		point: projectCoordinate(lat, lon, network.projection) };
});
const foodPoints = publicPlaces.places.map((place) => ({...place, point:projectCoordinate(place.lat,place.lon,network.projection)}));
const paths = new Map(network.routes.map((route) => [route.id, route.shapes.map((shape) => `M${shape.points.map((p) => p.join(",")).join("L")}`).join(" ")]));
const termini = new Set(network.routes.flatMap((route) => route.shapes.flatMap((shape) => [shape.points[0], shape.points.at(-1)!])).flatMap((point) => {
	const nearest = [...network.stations].sort((a, b) => Math.hypot(a.point[0] - point[0], a.point[1] - point[1]) - Math.hypot(b.point[0] - point[0], b.point[1] - point[1]))[0];
	return nearest ? [nearest.id] : [];
}));
function fitBox(points: number[][]): Box {
	const x = Math.min(...points.map((p) => p[0])), y = Math.min(...points.map((p) => p[1]));
	const width = Math.max(70, Math.max(...points.map((p) => p[0])) - x), height = Math.max(90, Math.max(...points.map((p) => p[1])) - y);
	return [x - 18, y - 18, width + 36, height + 36];
}

function TrainMarker({ train, point, route, size }: { train: Train; point: Point; route: RailRoute; size: number }) {
	const ref = useRef<SVGGElement>(null);
	const previous = useRef<Point>(point);
	useEffect(() => {
		const from = previous.current;
		const start = performance.now();
		let frame = 0;
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
		const move = (now: number) => {
			// Large fixes snap instead of tracing a speculative trip between branches.
			const t = reduce.matches || Math.hypot(point[0] - from[0], point[1] - from[1]) > 15 ? 1 : Math.min(1, (now - start) / 900);
			const next = positionOnRoute([from[0] + (point[0] - from[0]) * t, from[1] + (point[1] - from[1]) * t], route) ?? point;
			previous.current = next;
			ref.current?.setAttribute("transform", `translate(${next[0]} ${next[1]})`);
			if (t < 1) frame = requestAnimationFrame(move);
		};
		frame = requestAnimationFrame(move);
		return () => cancelAnimationFrame(frame);
	}, [point[0], point[1], route]);
	return <g ref={ref} className="rail-live-train" data-train={train.id} transform={`translate(${previous.current[0]} ${previous.current[1]})`}>
		<title>{route.name}: {train.destination}, next {train.nextStation}{train.isDelayed ? ", delay flagged" : ""}</title>
		<g transform={`rotate(${spriteBearing(train.heading)})`}><g transform={`scale(${size})`}><TrainSprite tint={routeColors[train.route]} /></g></g>
	</g>;
}

export default function CtaRailMap({ destination, onDowntown }: {
	destination?: { key: RiverLandmark | null; handoff?: CitywideHandoff };
	onDowntown: (key: RiverLandmark | null) => void;
}) {
	const [landmark, setLandmark] = useState<typeof landmarkPoints[number] | null>(null);
	const id = useId();
	const feed = useCtaNetwork();
	const [routeId, setRouteId] = useState("all");
	const [selectedId, setSelectedId] = useState("");
	const [selectedPlace,setSelectedPlace]=useState<PublicPlace|null>(null);
	const [foodLayers,setFoodLayers]=useState(["beli-resy","weekly"]);
	const [query, setQuery] = useState("");
	const [sheet, setSheet] = useState<"landmark" | "station" | "alerts" | "guide" | "info" | "places" | "place" | null>(null);
	const sheetRef = useRef<HTMLHeadingElement>(null);
	const returnFocus = useRef<Element | null>(null);
	function openSheet(next: "landmark" | "station" | "alerts" | "guide" | "info" | "places" | "place") { returnFocus.current = document.activeElement; setSheet(next); }
	function closeSheet() {
		setSheet(null);
		requestAnimationFrame(() => {
			const target = returnFocus.current?.isConnected ? returnFocus.current : document.querySelector(".rail-search-control input");
			(target as HTMLElement | SVGElement | null)?.focus({ preventScroll: true });
		});
	}
	useEffect(() => { if (sheet) sheetRef.current?.focus({ preventScroll: true }); }, [sheet, selectedId]);
	const [box, setBox] = useState<Box>(cityBox);
	const [mapReady, setMapReady] = useState(false);
	const [tileState,setTileState]=useState("idle");
	const [mode, setMode] = useState<MapMode>("2d");
	const [cameraPreset, setCameraPreset] = useState("Chicago");
	const vectorRef = useRef<GeographicMapHandle>(null);
	const paneRef = useRef<HTMLDivElement>(null);
	const [canvas, setCanvas] = useState({ width: 700, height: 600 });
	const svgRef = useRef<SVGSVGElement>(null);
	const currentBox = useRef<Box>(cityBox);
	const cameraFrame = useRef(0);
	const keyboard = useRef(false);
	const [moving, setMoving] = useState(false);
	const [entered, setEntered] = useState(false);
	const [handoffStage, setHandoffStage] = useState<"waiting" | "fading" | null>(null);
	const focusAfterHandoff = useRef(false);
	useLayoutEffect(() => {
		const handoff = destination?.handoff;
		const pane = paneRef.current;
		if (!handoff || !pane) {
			setHandoffStage(null);
			return;
		}
		const deadline = window.setTimeout(() => setHandoffStage((stage) => stage === "waiting" ? "fading" : stage), 1100);
		cancelAnimationFrame(cameraFrame.current);
		setMoving(false);
		setCameraPreset("");
		setMode("3d");
		setEntered(true);
		setHandoffStage("waiting");
		setSheet(null);
		setSelectedId("");
		setSelectedPlace(null);
		currentBox.current = cameraBox(handoff.camera, pane.clientWidth, pane.clientHeight);
		setBox(currentBox.current);
		vectorRef.current?.setCamera(handoff.camera);
		return () => window.clearTimeout(deadline);
	}, [destination]);
	useLayoutEffect(() => {
		if (!handoffStage) return;
		const scrollStart = window.scrollY;
		const cancelOnScroll = () => { if (Math.abs(window.scrollY - scrollStart) > 2) setHandoffStage(null); };
		const cancelOnEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			setHandoffStage(null);
		};
		window.addEventListener("scroll", cancelOnScroll, { passive: true });
		window.addEventListener("keydown", cancelOnEscape, true);
		return () => {
			window.removeEventListener("scroll", cancelOnScroll);
			window.removeEventListener("keydown", cancelOnEscape, true);
		};
	}, [handoffStage]);
	useLayoutEffect(() => {
		if (handoffStage === "waiting" && (tileState === "ready" || tileState === "unavailable")) setHandoffStage("fading");
		if (!handoffStage && focusAfterHandoff.current) {
			focusAfterHandoff.current = false;
			const selector = tileState === "ready" ? ".maplibregl-canvas" : ".rail-map-svg";
			paneRef.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
		}
	}, [handoffStage, tileState]);
	useLayoutEffect(() => {
		const handoff = destination?.handoff;
		if (handoffStage !== "fading" || !handoff) return;
		const arrive = () => {
			handoff.arrive();
			paneRef.current?.closest(".atlas-citywide-slot")?.scrollIntoView({ block: "start", behavior: "instant" });
			focusAfterHandoff.current = true;
			setHandoffStage(null);
		};
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) arrive();
		else {
			const section = paneRef.current?.closest(".rail-network");
			const finish = (event: Event) => {
				if (event.target === section && (event as AnimationEvent).animationName === "rail-handoff") arrive();
			};
			section?.addEventListener("animationend", finish);
			const timer = window.setTimeout(arrive, 800);
			return () => {
				section?.removeEventListener("animationend", finish);
				window.clearTimeout(timer);
			};
		}
	}, [destination, handoffStage]);
	useEffect(() => {
		const section = paneRef.current?.closest(".rail-network");
		if (!section) return;
		const observer = new IntersectionObserver(([entry]) => {
			if (entry.isIntersecting) { setEntered(true); observer.disconnect(); }
		}, { threshold: .45 });
		observer.observe(section);
		if(window.location.hash === "#map") requestAnimationFrame(()=>section.scrollIntoView({block:"start"}));
		return () => { observer.disconnect(); cancelAnimationFrame(cameraFrame.current); };
	}, []);
	function moveCamera(target: Box, animate = !keyboard.current, reset = false) {
		cancelAnimationFrame(cameraFrame.current);
		setCameraPreset(target.every((value, index) => cityBox[index] === value) ? "Chicago" : target.every((value, index) => [37, -4, 66, 79][index] === value) ? "Loop" : "");
		if (tileState === "ready") {
			vectorRef.current?.fit(target, animate, reset);
			currentBox.current = target; setBox(target); setMoving(false); return;
		}
		if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			currentBox.current = target; setBox(target); setMoving(false); return;
		}
		const from = [...currentBox.current] as Box;
		const start = performance.now();
		setMoving(true);
		const tick = (now: number) => {
			const progress = Math.min(1, (now - start) / 280);
			const t = 1 - Math.pow(1 - progress, 4);
			const next = progress === 1 ? target : target.map((value, index) => from[index] + (value - from[index]) * t) as Box;
			currentBox.current = next; setBox(next);
			if (progress < 1) cameraFrame.current = requestAnimationFrame(tick);
			else setMoving(false);
		};
		cameraFrame.current = requestAnimationFrame(tick);
	}
	useEffect(() => {
		const update = () => { const top = paneRef.current?.closest(".rail-network")?.getBoundingClientRect().top; setMapReady(top !== undefined && Math.abs(top) <= 2); };
		window.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update);
		update();
		return () => { window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
	}, []);
	const drag = useRef<{ x: number; y: number; box: Box; moved: boolean } | null>(null);
	const station = network.stations.find((entry) => entry.id === selectedId) ?? network.stations.find((entry) => entry.id === "40380")!;
	const route = network.routes.find((entry) => entry.id === routeId);
	const availableStations = network.stations.filter((entry) => routeId === "all" || entry.routes.includes(routeId));
	const searchKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
	const matches = availableStations.filter((entry) => searchKey(entry.name).includes(searchKey(query)));
	const foodMatches=foodPoints.filter((place)=>searchKey(place.name).includes(searchKey(query)));
	const connections = portfolioStations.filter((entry) => entry.station.ctaStation === selectedId);
	const trains = useMemo(() => feed.trains.flatMap((train) => {
		const line = network.routes.find((entry) => entry.id === train.route);
		if (!line || (routeId !== "all" && routeId !== train.route)) return [];
		const point = positionOnRoute(projectCoordinate(train.lat, train.lon, network.projection), line);
		return point ? [{ ...train, point }] : [];
	}), [feed.trains, routeId]);

	const units = Math.max(box[2] / canvas.width, box[3] / canvas.height);
	const visibleFoodPlaces = useMemo(() => foodPoints.filter((place) => foodLayers.includes(place.collection)), [foodLayers]);
	const mappedPlaces = useMemo(() => [...visibleFoodPlaces, ...landmarkPoints], [visibleFoodPlaces]);
	const foodMarkers = useMemo(() => {
		const groups: {places:typeof foodPoints;point:Point}[]=[];
		for(const place of foodPoints.filter((entry)=>foodLayers.includes(entry.collection))){
			const group=groups.find((entry)=>Math.hypot(entry.point[0]-place.point[0],entry.point[1]-place.point[1])<units*42);
			if(group){group.places.push(place);group.point=[group.places.reduce((sum,p)=>sum+p.point[0],0)/group.places.length,group.places.reduce((sum,p)=>sum+p.point[1],0)/group.places.length];}
			else groups.push({places:[place],point:[...place.point]});
		}
		return groups;
	},[foodLayers,units]);
	const showLakeLabel = Math.abs(150 - (box[0] + box[2] / 2)) / units < canvas.width / 2 - 80 && Math.abs(-30 - (box[1] + box[3] / 2)) / units < canvas.height / 2 - 16;
	const visibleTrains = useMemo(() => {
		const visible: typeof trains = [];
		for (const train of trains) {
			if (train.point[0] < box[0] || train.point[0] > box[0] + box[2] || train.point[1] < box[1] || train.point[1] > box[1] + box[3]) continue;
			if (selectedId && Math.hypot(train.point[0] - station.point[0], train.point[1] - station.point[1]) < units * 22) continue;
			if (visible.every((other) => Math.hypot(other.point[0] - train.point[0], other.point[1] - train.point[1]) >= units * 36)) visible.push(train);
		}
		return visible;
	}, [trains, box, units, station, selectedId]);
	// Keep labels and sprites apart in screen pixels at every zoom level.
	const labels = useMemo(() => {
		const font = units * 12;
		const placed = visibleTrains.map((train) => ({ x: train.point[0] - units * 11, y: train.point[1] - units * 11, w: units * 22, h: units * 22 }));
		// Visible station dots also need clear space around their labels.
		for (const entry of availableStations) {
			if (routeId === "all" && box[2] >= 180 && entry.id !== selectedId && entry.routes.length === 1 && !termini.has(entry.id)) continue;
			placed.push({ x: entry.point[0] - units * 6, y: entry.point[1] - units * 6, w: units * 12, h: units * 12 });
		}
		const result = new Map<string, { x: number; y: number; anchor: "start" | "end" }>();
		const candidates = [...availableStations].sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId) || Number(termini.has(b.id)) - Number(termini.has(a.id)));
		for (const entry of candidates) {
			if (entry.id !== selectedId) continue;
			const [x, y] = entry.point;
			const width = entry.name.replace(/ \(.*\)$/, "").length * font * .62;
			for (const side of [1, -1]) {
				const left = side === 1 ? x + units * 15 : x - units * 15 - width;
				const area = { x: left, y: y - font * 1.6, w: width + units * 4, h: font * 1.8 };
				if (left < box[0] + units * 8 || left + width > box[0] + box[2] - units * 8 || y < box[1] + units * 20 || y > box[1] + box[3] - units * 20) continue;
				if (placed.some((p) => area.x < p.x + p.w && area.x + area.w > p.x && area.y < p.y + p.h && area.y + area.h > p.y)) continue;
				result.set(entry.id, { x: side === 1 ? x + units * 15 : x - units * 15, y: y - font * .35, anchor: side === 1 ? "start" : "end" });
				placed.push(area);
				break;
			}
		}
		return result;
	}, [availableStations, selectedId, routeId, box, units, visibleTrains]);
	useEffect(() => {
		const svg = paneRef.current;
		if (!svg) return;
		const header = document.querySelector(".concept-bar");
		const update = () => {
			setCanvas({ width: svg.clientWidth, height: svg.clientHeight });
			(svg.closest(".rail-network") as HTMLElement)?.style.setProperty("--bar-h", `${header?.getBoundingClientRect().height ?? 64}px`);
		};
		const observer = new ResizeObserver(update);
		observer.observe(svg);
		if (header) observer.observe(header);
		update();
		return () => observer.disconnect();
	}, []);

	useEffect(() => { currentBox.current = box; }, [box]);

	function selectStation(entry: RailStation, focus = true) {
		setSelectedId(entry.id);
		setSelectedPlace(null);
		openSheet("station");
		if (routeId !== "all" && !entry.routes.includes(routeId)) setRouteId("all");
		if (focus) moveCamera([entry.point[0] - 58, entry.point[1] - (window.matchMedia("(max-width:760px)").matches ? 42 : 70), 116, 140]);
	}
	function selectRoute(value: string) {
		setRouteId(value);
		setQuery("");
		const next = network.routes.find((entry) => entry.id === value);
		moveCamera(next ? fitBox(next.shapes.flatMap((shape) => shape.points)) : network.viewBox);
		if (next && selectedId && !station.routes.includes(value)) { setSelectedId(""); if (sheet === "station") setSheet(null); }
	}
	function zoom(factor: number, animate: boolean) {
		if (tileState === "ready") { setCameraPreset(""); vectorRef.current?.zoom(-Math.log2(factor), animate); return; }
		const [x, y, w, h] = currentBox.current;
		const width = Math.max(12, Math.min(cityBox[2] * 4, w * factor));
		const height = h * width / w;
		moveCamera([x + (w - width) / 2, y + (h - height) / 2, width, height], animate);
	}
	function offsetBox([x, y, w, h]: Box, dx: number, dy: number): Box {
		return [Math.max(-900, Math.min(500, x + dx)), Math.max(-900, Math.min(500, y + dy)), w, h];
	}
	function pan(event: PointerEvent<SVGSVGElement>) {
		if (!drag.current) return;
		const bounds = event.currentTarget.getBoundingClientRect();
		const scale = Math.max(drag.current.box[2] / bounds.width, drag.current.box[3] / bounds.height);
		const dx = (event.clientX - drag.current.x) * scale, dy = (event.clientY - drag.current.y) * scale;
		if (Math.abs(dx) + Math.abs(dy) > 1) drag.current.moved = true;
		setCameraPreset("");
		setBox(offsetBox(drag.current.box, -dx, -dy));
	}
	function selectLandmark(item: typeof landmarkPoints[number]) {
		setLandmark(item);
		setSelectedId("");
		setSelectedPlace(null);
		setQuery("");
		openSheet("landmark");
		moveCamera([item.point[0]-9, item.point[1]-9, 18, 18], false);
	}
	useEffect(() => {
		if (!destination || destination.handoff) return;
		const item = landmarkPoints.find(({ id }) => id === destination.key);
		if (item) selectLandmark(item);
		else paneRef.current?.closest("section")?.querySelector<HTMLInputElement>("input[type=search]")?.focus({ preventScroll: true });
	}, [destination]);
	const landmarkMatches = query.trim() ? landmarkPoints.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase())) : [];
	function selectPlace(place:typeof foodPoints[number]) {
		setSelectedPlace(place);setSelectedId("");setQuery("");openSheet("place");
		moveCamera([place.point[0]-20,place.point[1]-(window.matchMedia("(max-width:760px)").matches?12:25),40,50]);
	}
	function setRendererState(state: string) {
		const focusedLocalMap = document.activeElement === svgRef.current;
		setTileState(state);
		if (state === "unavailable") setMode("2d");
		if (state === "ready" && focusedLocalMap) requestAnimationFrame(() =>
			paneRef.current?.querySelector<HTMLCanvasElement>(".maplibregl-canvas")?.focus({ preventScroll: true }));
	}
	const statusText = feed.kind === "live" ? `${feed.trains.length} trains reporting` : feed.kind === "loading" ? "Connecting to CTA" : feed.kind === "empty" ? "No trains reported" : "Live feed unavailable";
	return (
		<section className="rail-network" id="cta-network" data-ready={mapReady} data-entered={entered} data-handoff={handoffStage ?? undefined} inert={handoffStage === "fading"} data-camera={moving ? "moving" : "idle"} data-input={keyboard.current ? "keyboard" : "pointer"} onKeyDownCapture={() => { keyboard.current = true; }} onPointerDownCapture={() => { keyboard.current = false; }} aria-labelledby={`${id}-title`} onKeyDown={(event) => { if (event.key === "Escape" && sheet) { event.preventDefault(); closeSheet(); } }}>
			<div className="rail-map-pane" ref={paneRef} data-renderer={tileState === "ready" ? "vector" : "local"}>
				<GeographicMap ref={vectorRef} active={entered} network={network} colors={routeColors} box={box} route={routeId} selected={selectedId} places={mappedPlaces} trains={trains} mode={mode} onState={setRendererState} onStation={(stationId) => { const target = network.stations.find((entry) => entry.id === stationId); if (target) selectStation(target); }} onPlace={(placeId) => { const building = landmarkPoints.find((item) => item.id === placeId); if (building) { selectLandmark(building); return; } const target = foodPoints.find((entry) => entry.id === placeId); if (target) selectPlace(target); }} onGesture={() => setCameraPreset("")} />
						<svg ref={svgRef} style={{ display: tileState === "ready" ? "none" : undefined }} className={`rail-map-svg${routeId === "all" && box[2] >= 180 ? " rail-overview" : " rail-map-detail"}`} viewBox={box.join(" ")} role="group" tabIndex={0} aria-label="Local geographic CTA rail network. Use arrow keys to pan." onKeyDown={(event) => {
							if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
							const current = currentBox.current;
							const delta: Record<string, [number, number]> = {
								ArrowLeft: [-current[2] / 8, 0], ArrowRight: [current[2] / 8, 0],
								ArrowUp: [0, -current[3] / 8], ArrowDown: [0, current[3] / 8],
							};
							const offset = delta[numpadArrow(event.code) ?? event.key];
							if (!offset) return;
							event.preventDefault();
							moveCamera(offsetBox(current, ...offset), false);
						}} onPointerDown={(event) => {
							if (!mapReady || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('[role="button"]')) return;
							cancelAnimationFrame(cameraFrame.current); setMoving(false);
							drag.current = { x: event.clientX, y: event.clientY, box: [...currentBox.current], moved: false };
							event.currentTarget.setPointerCapture(event.pointerId);
						}} onPointerMove={pan} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
							<title>Chicago Transit Authority rail network, eight lines and {network.stations.length} stations</title>
							<desc>Geographic routes from CTA GTFS. Select a station using the map or search. Train symbols are reported live positions, snapped to their route within 500 metres.</desc>
							<RailBasemap />

							{showLakeLabel ? <text className="rail-lake-name" x="150" y="-30" textAnchor="middle" aria-hidden="true" style={{ fontSize: units * 11, letterSpacing: units * 3 }}>LAKE MICHIGAN</text> : null}
							<g fill="none" strokeLinecap="round" strokeLinejoin="round" className="rail-route-casing" aria-hidden="true">
								{network.routes.map((line) => <path key={line.id} d={paths.get(line.id)} strokeWidth={units * (routeId === line.id ? 7 : 5.5)} />)}
							</g>
							<g fill="none" strokeLinecap="round" strokeLinejoin="round" className="rail-route-underlay" aria-hidden="true">
								{network.routes.map((line) => <path key={line.id} d={paths.get(line.id)} stroke={routeColors[line.id]} strokeWidth={units * 2.5} />)}
							</g>
							<g fill="none" strokeLinecap="round" strokeLinejoin="round" className="rail-paths">
								{network.routes.map((line, index) => <path key={line.id} data-route={line.id} pathLength="1" style={{ animationDelay: `${index * 35}ms` }} className={routeId === line.id ? "rail-active-route" : routeId === "all" ? "" : "rail-muted"} d={paths.get(line.id)} stroke={routeColors[line.id]} strokeWidth={units * (routeId === line.id ? 3.5 : 2.5)} />)}
							</g>
							{route ? <path key={route.id} className="rail-route-reveal" aria-hidden="true" fill="none" pathLength="1" d={paths.get(route.id)} stroke={routeColors[route.id]} strokeWidth={units * 3.5} strokeLinecap="round" strokeLinejoin="round" /> : null}
							<g className="rail-stations">
								{availableStations.map((entry) => {
									const selected = selectedId === entry.id;
									const label = labels.get(entry.id);
									return <g key={entry.id} role="button" tabIndex={selected || (!selectedId && entry.id === availableStations[0]?.id) ? 0 : -1} aria-label={`${entry.name} CTA station`} aria-pressed={selected} data-station={entry.id} className={`rail-station${selected ? " rail-selected" : ""}${entry.routes.length === 1 && !termini.has(entry.id) ? " rail-minor" : ""}`} onClick={() => selectStation(entry)} onKeyDown={(event) => {
										if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectStation(entry); }
										if (event.key === "Escape") moveCamera(cityBox, false);
									}}>
										<circle className="rail-station-hit" cx={entry.point[0]} cy={entry.point[1]} r={units * 9} />
										<circle className="rail-stop-dot" cx={entry.point[0]} cy={entry.point[1]} r={units * (selected ? 5 : entry.routes.length > 1 || entry.transfers.length ? 3 : 2)} />
										{label ? <text x={label.x} y={label.y} textAnchor={label.anchor} vectorEffect="non-scaling-stroke" style={{ fontSize: units * 12 }} className={selected ? "rail-selected-label" : "rail-station-label"}>{entry.name.replace(/ \(.*\)$/, "")}</text> : null}
									</g>;
								})}
							</g>
							<g className="rail-live-trains" aria-label="Live train positions">
								{visibleTrains.map((train) => <TrainMarker key={train.id} train={train} point={train.point} size={units} route={network.routes.find((line) => line.id === train.route)!} />)}
							</g>
							<g className="rail-food-places" aria-label="Public food places">{foodMarkers.map((group)=>{
								const many=group.places.length>1,key=group.places.map((place)=>place.id).join("-");
								return <g key={key} role="button" tabIndex={0} data-place-count={group.places.length} aria-label={many?`${group.places.length} food places, zoom to explore`:group.places[0].name} transform={`translate(${group.point.join(" ")})`} onClick={()=>{
									if(!many){selectPlace(group.places[0]);return;}
									const width=Math.max(12,box[2]*.45),height=width*canvas.height/canvas.width;moveCamera([group.point[0]-width/2,group.point[1]-height/2,width,height]);
								}} onKeyDown={(event)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();event.currentTarget.dispatchEvent(new MouseEvent("click",{bubbles:true}));}}}>
									<circle className="rail-food-hit" r={units*22}/><circle className="rail-food-dot" r={units*12}/>
									{many?<text className="rail-food-count" textAnchor="middle" dominantBaseline="central" style={{fontSize:units*11}}>{group.places.length}</text>:<path className="rail-food-glyph" transform={`scale(${units})`} d="M-4-6v5m-2-5v4q0 3 4 3v5m0-12v4M4-6q-3 5 0 6v6"/>}
								</g>;
							})}</g>
							{box[2] < 100 && landmarkPoints.map((item) =>
								<circle key={item.id} cx={item.point[0]} cy={item.point[1]} r={units * 6} fill="#efcb87" stroke="#142530" strokeWidth={units * 2}
									role="button" tabIndex={0} aria-label={item.name} onClick={() => selectLandmark(item)}
									onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectLandmark(item); } }} />)}
						</svg>
			</div>
			{tileState === "unavailable" ? <p className="rail-map-alert" role="status">Vector map unavailable. Local flat reference map shown.</p> : null}
			<div className="rail-topbar">
				<a className="rail-back" href="#atlas" onClick={() => { setSheet(null); setQuery(""); onDowntown(landmark?.id ?? null); }} aria-label="Back to downtown Chicago">←</a>
				<h2 id={`${id}-title`}>Chicago</h2>
				<div className="rail-control-bar">
					<label className="rail-line-picker"><span className="sr-only">Line</span><i className="rail-line-swatch" aria-hidden="true" style={{ background: route ? routeColors[route.id] : undefined }} /><select aria-label="Choose a CTA line" value={routeId} onChange={(event) => selectRoute(event.target.value)}><option value="all">All lines</option>{network.routes.map((line) => <option key={line.id} value={line.id}>{line.name}</option>)}</select></label>
					<div className="rail-search-control" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setQuery(""); event.currentTarget.querySelector("input")?.focus(); } }}>
						<svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg><label htmlFor={`${id}-search`} className="sr-only">Search stations and places</label>
						<input id={`${id}-search`} type="search" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
						{query.trim() ? <div className="rail-search-results" role="group" aria-label="Matching stations">{landmarkMatches.map((item) => <button key={item.id} type="button" onClick={() => selectLandmark(item)}>{item.name}<span>Landmark ↗</span></button>)}{matches.slice(0, 6).map((entry) => <button key={entry.id} type="button" onClick={() => { selectStation(entry); setQuery(""); }}>{entry.name}<span>↗</span></button>)}{foodMatches.slice(0,4).map((place)=><button key={place.id} type="button" onClick={()=>selectPlace(place)}>{place.name}<span>Food ↗</span></button>)}{matches.length === 0 && foodMatches.length === 0 && landmarkMatches.length === 0 ? <p>No places found.</p> : null}</div> : null}
					</div>
					<button className="rail-food-control" type="button" aria-label="Food places and layers" aria-expanded={sheet==="places"} onClick={()=>openSheet("places")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v6m-2-6v5q0 4 4 4v9m0-18v5M17 3q-5 8 0 9v9"/></svg></button>
				</div>
				<div className="rail-top-actions"><button type="button" aria-expanded={sheet === "alerts"} onClick={() => openSheet("alerts")}>Alerts</button><button type="button" className="rail-ask-button" aria-expanded={sheet === "guide"} onClick={() => openSheet("guide")}>Ask CTA</button></div>
			</div>
			<div className="rail-map-tools" role="group" aria-label="Map view">
				<div className="rail-view-switch"><button type="button" aria-pressed={cameraPreset === "Chicago"} onClick={(event) => moveCamera(cityBox, event.detail > 0)}>Chicago</button><button type="button" aria-pressed={cameraPreset === "Loop"} onClick={(event) => moveCamera([37, -4, 66, 79], event.detail > 0)}>Loop</button></div>
				<div className="rail-zoom"><button type="button" aria-label="Zoom out" onClick={(event) => zoom(1.5, event.detail > 0)}>−</button><button type="button" aria-label="Zoom in" onClick={(event) => zoom(.65, event.detail > 0)}>+</button></div>
			</div>
			<div className="rail-dimension-tools" role="group" aria-label="Map dimensions">
				<div className="rail-view-reset">
					<button type="button" className="rail-north" aria-label="Reset north" disabled={tileState !== "ready"} onClick={(event) => vectorRef.current?.orient(null, 0, event.detail > 0)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 4 6 15-6-4-6 4Z"/><path d="M12 4v11"/></svg><span>N</span></button>
					<button type="button" className="rail-reset-view" aria-label="Reset map view" title="Reset map view" onClick={(event) => moveCamera(cityBox, event.detail > 0, true)}>↺</button>
				</div>
				<div className="rail-mode-switch"><button type="button" aria-pressed={mode === "2d"} onClick={() => setMode("2d")}>2D</button><button type="button" aria-pressed={mode === "3d"} disabled={tileState !== "ready"} onClick={() => setMode("3d")} aria-label="3D tilted map">3D</button></div>
				{mode === "3d" ? <div className="rail-orientation" role="group" aria-label="Map orientation">
					<button type="button" aria-label="Rotate left" title="Rotate left" onClick={(event) => vectorRef.current?.orient(-30, 0, event.detail > 0)}>↶</button>
					<button type="button" aria-label="Rotate right" title="Rotate right" onClick={(event) => vectorRef.current?.orient(30, 0, event.detail > 0)}>↷</button>
					<button type="button" aria-label="Tilt up" title="Tilt up" onClick={(event) => vectorRef.current?.orient(0, 10, event.detail > 0)}>↑</button>
					<button type="button" aria-label="Tilt down" title="Tilt down" onClick={(event) => vectorRef.current?.orient(0, -10, event.detail > 0)}>↓</button>
				</div> : null}
			</div>
			<div className="rail-tile-credit"><a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></div>
			<div className="rail-map-credit"><span className="rail-feed-status" role="status" data-state={feed.kind}><span className="rail-status-dot" />{statusText}</span><button type="button" aria-label="Map information and data sources" onClick={() => openSheet("info")}>Map info</button></div>
			{sheet ? <aside key={sheet} className={`rail-sheet${sheet === "guide" || sheet === "places" ? " rail-guide-sheet" : ""}`} aria-labelledby={`${id}-panel-title`}>
				<div className="rail-sheet-heading"><h3 id={`${id}-panel-title`} ref={sheetRef} tabIndex={-1}>{sheet === "landmark" ? landmark?.name : sheet === "station" ? station.name : sheet === "alerts" ? "Service alerts" : sheet === "guide" ? "Ask the transit guide" : sheet === "places" ? "Food around Chicago" : sheet === "place" ? selectedPlace?.name : "About this map"}</h3><button type="button" aria-label="Close map details" onClick={closeSheet}>×</button></div>
				{sheet === "landmark" && landmark ? <p>{landmark.feature}</p> : sheet === "station" ? <div className="rail-station-panel">
					<div className="rail-selected-station"><h3 className="sr-only">{station.name}</h3><div className="rail-station-lines">{station.routes.map((rid) => <span key={rid}><i aria-hidden="true" style={{ background: routeColors[rid] }} />{network.routes.find((entry) => entry.id === rid)!.name}</span>)}</div></div>
					{SERVICE_URL ? <CtaLive stationId={selectedId} showStations={false} /> : <p>Live arrivals are unavailable.</p>}
					{connections.length ? <details className="rail-projects"><summary>Portfolio connections</summary>{connections.map(({ slug, project }) => <a href={`/portfolio/projects/${slug}/`} key={slug}>{project.title} ↗</a>)}</details> : null}
					<button type="button" className="rail-station-ask" onClick={() => openSheet("guide")}>Ask about this station ↗</button>
				</div> : sheet === "places" ? <div className="rail-food-lists"><p>Public lists · {publicPlaces.checked_on}</p>{publicPlaces.collections.map((collection)=><section key={collection.id}><button type="button" className="rail-food-toggle" aria-pressed={foodLayers.includes(collection.id)} onClick={()=>setFoodLayers((before)=>before.includes(collection.id)?before.filter((id)=>id!==collection.id):[...before,collection.id])}>{collection.title}<span>{foodLayers.includes(collection.id)?"Shown":"Hidden"}</span></button><p>{collection.period}</p><ol>{foodPoints.filter((place)=>place.collection===collection.id).map((place)=><li key={place.id}><button type="button" onClick={()=>selectPlace(place)}><b>{place.rank}</b>{place.name}</button></li>)}</ol><a href={collection.url}>Ranking source ↗</a><details><summary>About this list</summary><p>{collection.description}</p></details></section>)}</div> : sheet === "place" && selectedPlace ? <div className="rail-place-details"><p className="rail-place-source">{publicPlaces.collections.find((entry)=>entry.id===selectedPlace.collection)?.title} · #{selectedPlace.rank}</p><p>{selectedPlace.neighborhood}<br/>{selectedPlace.address}</p>{selectedPlace.notice?<p className="rail-place-notice">{selectedPlace.notice}</p>:null}<p>{selectedPlace.coordinate_note}</p><p>Snapshot checked {publicPlaces.checked_on}. Rankings and availability can change.</p><a href={selectedPlace.website}>Restaurant information ↗</a><br/><a href={publicPlaces.collections.find((entry)=>entry.id===selectedPlace.collection)?.url}>Ranking source ↗</a><button type="button" onClick={()=>openSheet("places")}>All food places</button></div> : sheet === "alerts" ? <TransitDisruptions /> : sheet === "guide" ? <TransitGuide station={selectedId || undefined} /> : <div className="rail-map-info">
					<p>All eight lines and {network.stations.length} stations. Select a station for arrivals. Drag or use the arrow keys to pan. In 3D, use the camera controls to rotate and tilt.</p>
					<div className="rail-legend">{network.routes.map((line) => <span key={line.id}><i style={{ background: routeColors[line.id] }} />{line.name}</span>)}</div>
					<p>Train symbols are spaced for clarity; they use reported coordinates snapped to the matching route within 500 metres, not invented positions.</p>
					<details className="rail-station-browser"><summary>Browse all stations</summary>{availableStations.map((entry) => <button key={entry.id} type="button" onClick={() => selectStation(entry)}>{entry.name}</button>)}</details>
					<details className="rail-train-list"><summary>{trains.length} trains reporting</summary><ul>{trains.map((train) => <li key={train.id}>{network.routes.find((line) => line.id === train.route)!.name} · {train.destination}<span>Next: {train.nextStation}{train.isDelayed ? " · Delay flagged" : ""}</span></li>)}</ul></details>
					<p>Zoom in to see neighborhood streets. Choose 3D to see buildings. On a mouse, right-drag to rotate and hold Ctrl or ⌘ to wheel-zoom. On touchscreens, use two fingers to move, zoom or rotate.</p>
					<p>The Chicago building tiles use OpenStreetMap footprints. Heights may be estimates from OpenStreetMap, mapped levels or building type. <a href="/portfolio/atlas-city/buildings/ATTRIBUTION.txt">Building data, download and license</a>.</p>
					<p>Vector streets use <a href="https://openfreemap.org/">OpenFreeMap</a>, <a href="https://openmaptiles.org/">OpenMapTiles</a> and <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>. External tiles and fonts load after map entry and disclose your IP address to those providers.</p>
					<p>The local fallback includes simplified waterways, major streets and parks from the <a href="https://data.cityofchicago.org/">City of Chicago Data Portal</a>. The street and park snapshots date to 2016.</p>
					<ul className="rail-source-list">{geography.metadata.sources.map((source) => <li key={source.layer}><a href={source.url}>{source.layer} source ↗</a></li>)}</ul>
					<p>CTA Train Tracker data. Geographic network: <a href={network.metadata.source}>CTA GTFS ↗</a>. No CTA endorsement. Predictions and conditions can change.</p><p><a href="https://www.transitchicago.com/alerts/">Official CTA service information ↗</a></p>
				</div>}
			</aside> : null}
		</section>
	);
}
