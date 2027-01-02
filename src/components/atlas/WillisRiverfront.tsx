import { riverLandmarks, landmarkKeys, type RiverLandmark } from "@/content/river-landmarks";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { fetchRiverObservation } from "@/lib/atlas-river-environment";
import { riverPreview } from "@/lib/atlas-river-preview";
import type { RiverSeason, RiverTime, RiverWeatherMode } from "@/lib/atlas-river-preview";
import type { RiverObservation } from "@/lib/atlas-river-environment";
import { CITY_DESCENT_ZOOM, CITY_DESTINATIONS } from "@/lib/atlas-city";
import type { CityDestination } from "@/lib/atlas-city";
import { moveRiverPan, RIVER_CENTER } from "@/lib/atlas-river-renderer";
import type { RiverPan } from "@/lib/atlas-river-renderer";
import { featuredRoute, type ChapterRoute, type ChapterStop } from "@/lib/atlas-guided-route";
import AtlasRiverfrontView from "./AtlasRiverfrontView";
import type { CityFlightControls, RiverfrontMode } from "./AtlasRiverfrontView";
import AtlasMapLibreExplore from "./AtlasMapLibreExplore";
import type { AtlasMapLibreHandle } from "./AtlasMapLibreExplore";
import AtlasChooser from "./AtlasChooser";
import AtlasConditionsRail from "./AtlasConditionsRail";
import { atlas, ctaNetwork, landmarkNote } from "@/content/load";
import { atlasDeepLink, getHintsEnabled, recordAtlasDiscovery, setHintsEnabled } from "@/content/visitor-journey";
import { WALKTHROUGH_CHOOSER } from "@/content/atlas-walkthrough";
import { WILLIS_ORBIT_DEFAULT, WILLIS_ORBIT_MAX_ZOOM, WILLIS_TOWER } from "@/content/willis-tower";
import WillisTowerOrbit from "./WillisTowerOrbit";
import HighlightList from "./HighlightList";
import AtlasDiscoveryPanel from "./AtlasDiscoveryPanel";
import AtlasDiscoveryGuide from "./AtlasDiscoveryGuide";
import { atlasDiscoveries, type AtlasDiscovery } from "@/content/atlas-discoveries";
import { coordinateFromRiverPoint, riverPointFromCoordinate } from "@/lib/atlas-geo";
import { BridgeJointIcon, CloseIcon } from "./AtlasIcons";
import discoveryProgressStyles from "./DiscoveryProgress.module.css";

import { allHighlights, type AtlasHighlight, type LocalMetres } from "@/content/atlas-highlights";
import type { PanView, TowerOrbit } from "./WillisTowerOrbit";

const skyline = atlas.buildings.filter((building) => building.name !== WILLIS_TOWER);
const HIGHLIGHT_CATEGORY_LABEL: Record<AtlasHighlight["category"], string> = {
	restaurant: "Restaurant note",
	seasonal: "Place note",
	"public-space": "Public-space note",
	architecture: "Architecture note",
};
function highlightSourceName(url: string) {
	const host = new URL(url).hostname.replace(/^www\./, "");
	const known: Record<string, string> = {
		"geocoding.geo.census.gov": "US Census Geocoder",
		"data.cityofchicago.org": "City of Chicago data",
		"www.chicagoparkdistrict.com": "Chicago Park District",
		"chicagoparkdistrict.com": "Chicago Park District",
		"www.architecture.org": "Chicago Architecture Center",
		"architecture.org": "Chicago Architecture Center",
		"www.beli.com": "Beli",
		"beli.com": "Beli",
		"www.opentable.com": "OpenTable",
		"opentable.com": "OpenTable",
	};
	return known[host] ?? host;
}
const willis = atlas.buildings.find((building) => building.name === WILLIS_TOWER)!;
const lamps = [38, 122, 218, 328, 455, 572, 696, 812, 944, 1077, 1198, 1328, 1416];
const ripples = Array.from({ length: 140 }, (_, i) => ({
	x: (i * 197 + 33) % 1440,
	y: 606 + ((i * 71) % 191),
	width: 9 + ((i * 143) % 61),
	opacity: .07 + .11 * ((i * 11) % 8) / 7,
}));

function IllustratedRiverfront({ orbit, close }: { orbit: TowerOrbit; close: () => void }) {
	const id = useId();
	return (
			<div className="willis-vista">
				<svg className="willis-waterfront" viewBox="0 0 1440 800" preserveAspectRatio="none" aria-hidden="true">
					<defs>
						<linearGradient id={`${id}-sky`} x2="0" y2="1">
							<stop offset="0" stopColor="#101620" stopOpacity="0" />
							<stop offset=".45" stopColor="#283d50" />
							<stop offset=".69" stopColor="#4e4d51" />
							<stop offset=".77" stopColor="#735b4f" />
						</linearGradient>
						<radialGradient id={`${id}-horizon`} cx=".44" cy=".97" r=".59">
							<stop offset="0" stopColor="#deb48a" stopOpacity=".62" />
							<stop offset="1" stopColor="#b2826e" stopOpacity="0" />
						</radialGradient>
						<linearGradient id={`${id}-water`} x2="0" y2="1">
							<stop offset="0" stopColor="#28424e" />
							<stop offset=".28" stopColor="#20343e" />
							<stop offset="1" stopColor="#101721" />
						</linearGradient>
						<linearGradient id={`${id}-city`} gradientUnits="userSpaceOnUse" x2="0" y1="120" y2="420">
							<stop offset="0" stopColor="#344855" />
							<stop offset="1" stopColor="#1a2833" />
						</linearGradient>
						<pattern id={`${id}-windows`} width="24" height="17" patternUnits="userSpaceOnUse">
							<path d="M2 2h2v2H2z M14 10h3v1h-3z" fill="#e6bb84" opacity=".54" />
							<path d="M9 4h2v2H9z M20 12h2v2h-2z" fill="#b2bdba" opacity=".36" />
						</pattern>
						<radialGradient id={`${id}-lamp`}>
							<stop offset="0" stopColor="#ffcd89" stopOpacity=".74" />
							<stop offset=".25" stopColor="#efad63" stopOpacity=".22" />
							<stop offset="1" stopColor="#f4a964" stopOpacity="0" />
						</radialGradient>
					</defs>

					<rect width="1440" height="612" fill={`url(#${id}-sky)`} />
					<rect width="1440" height="600" fill={`url(#${id}-horizon)`} />
					<path d="M0 428 Q310 360 557 402 T1120 386 Q1270 371 1440 377 M0 475 Q290 407 600 447 T1440 420"
						fill="none" stroke="#e3ac88" strokeOpacity=".09" strokeWidth="6" />
					<g transform="translate(-168 375) scale(1.55 .52)" fill="#52616a" opacity=".68">
						{skyline.map(({ name, d }) => <path key={name} d={d} />)}
					</g>
					<g transform="translate(-310 304) scale(1.74 .68)">
						{skyline.map(({ name, d, extra, extra_fill }, index) => (
							<g key={name}>
								<path d={d} fill={`url(#${id}-city)`} stroke="#92a2a3" strokeOpacity=".21" />
								<path d={d} fill={`url(#${id}-windows)`} opacity={index % 3 ? .8 : .42} />
								{extra ? <path d={extra} fill={extra_fill ? "#695454" : "none"} stroke="#83949b" strokeOpacity=".43" /> : null}
							</g>
						))}
					</g>

					<rect y="588" width="1440" height="12" fill="#273039" />
					<path d="M0 589H1440M0 597H1440" stroke="#9b7e63" strokeOpacity=".37" />
					<rect className="willis-water" y="600" width="1440" height="200" fill={`url(#${id}-water)`} />
					<path d="M0 601H1440" stroke="#19262d" strokeWidth="3" />
					<path d="M0 621q286 -15 525 -9m476 5q202 -5 439 -2M0 693q244 -23 506 -19M790 695q355 -21 650 5M0 758q313 -29 653 -24m275 21q221 -7 512 12"
						fill="none" stroke="#7497a1" strokeOpacity=".16" strokeWidth="2" />
					{lamps.map((x, i) => (
						<g key={x} transform={`translate(${x} 0)`}>
							<path d="M0 591v-11" stroke="#433a36" />
							<ellipse cy="580" rx="14" ry="14" fill={`url(#${id}-lamp)`} />
							<circle cy="580" r="1.7" fill="#ffe2ab" />
							<ellipse cy={619 + i % 4 * 6} rx="20" ry={20 + i % 5 * 8} fill={`url(#${id}-lamp)`} opacity=".52" />
							<path d={`M-5 611h10 m-16 6h20 m-16 8h10 m-${17 + i % 8} 9h19 m-8 11h12`}
								stroke="#d9aa75" strokeOpacity=".35" fill="none" />
						</g>
					))}
					<g fill="none" stroke="#a1c1c7">
						{ripples.map(({ x, y, width, opacity }) => (
							<path key={y} d={`M${x} ${y}q${width / 2} -1 ${width} 0`} opacity={opacity} />
						))}
					</g>
				</svg>
				<div className="willis-tower-slot">
					<WillisTowerOrbit {...orbit} close={close} />
				</div>
			</div>

	);
}

const landmarkKeyByBuilding = new Map<string, RiverLandmark>(landmarkKeys.map((key) => [riverLandmarks[key].building, key] as const));
const BUILDING_SELECTION_ZOOM = WILLIS_ORBIT_MAX_ZOOM;
const MAP_PLACE_SELECTION_ZOOM = 16.1;

const chicagoTime = new Intl.DateTimeFormat("en-US", {
	timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
const chicagoHour = new Intl.DateTimeFormat("en-US", {
	timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23",
});

/**
 * The Atlas city: one renderer behind an explicit mode. Guide rides the
 * walkthrough itinerary; Explore owns the free-roam map interactions; Choose is
 * the read-only preview with two doors. Mode changes arrive as props from
 * AtlasRide, so no wheel, drag, pinch, landmark click, or station click can
 * ever change the mode by itself.
 */
export default function WillisRiverfront({
	orbit, active, close, mode, route, guideProgress = 0, reveal = 0, guideStop, coarsePointer = false, initialExploreContext,
	enterGuide, enterGuideLabel = "Ride the L", onSelectStop, onChooseRide, onChooseExplore,
	pan: panProp, setPan: setPanProp, onFallback,
}: {
	orbit: TowerOrbit;
	active: boolean;
	close: () => void;
	mode: RiverfrontMode;
	route?: ChapterRoute;
	guideProgress?: number;
	reveal?: number;
	guideStop?: ChapterStop;
	coarsePointer?: boolean;
	initialExploreContext?: { discoveryId?: string; landmarkId?: string; stationId?: string };
	enterGuide?: () => void;
	enterGuideLabel?: string;
	onSelectStop?: (id: string) => void;
	onChooseRide?: () => void;
	onChooseExplore?: () => void;
	pan?: RiverPan;
	setPan?: (pan: RiverPan) => void;
	onFallback?: () => void;
}) {
	const [renderer, setRenderer] = useState<"loading" | "ready" | "fallback">("loading");
	const [cityReady, setCityReady] = useState(false);
	const initialLandmark = initialExploreContext?.landmarkId && landmarkKeys.includes(initialExploreContext.landmarkId as RiverLandmark)
		? initialExploreContext.landmarkId as RiverLandmark : undefined;
	const initialDiscovery = initialExploreContext?.discoveryId
		? atlasDiscoveries.find((entry) => entry.id === initialExploreContext.discoveryId) ?? null : null;
	const initialStation = initialExploreContext?.stationId
		? ctaNetwork.stations.find((entry) => entry.id === initialExploreContext.stationId) ?? null : null;
	const [place, setPlace] = useState<RiverLandmark>(initialLandmark ?? "willis");
	const [internalPan, setInternalPan] = useState<RiverPan>(RIVER_CENTER);
	const pan = panProp ?? internalPan;
	const position = useRef<RiverPan>(RIVER_CENTER);
	const [cityFlight, setCityFlight] = useState<{ id: number; destination?: CityDestination }>({ id: 0 });
	const cityControls = useRef<CityFlightControls>(null);
	const mapLibreExplore = useRef<AtlasMapLibreHandle | null>(null);
	const [selection, setSelection] = useState<{ kind: "station"; id: string } | { kind: "landmark" } | { kind: "highlight"; id: string } | null>(
		initialLandmark ? { kind: "landmark" } : initialStation ? { kind: "station", id: initialStation.id } : null,
	);
	const [previewHighlight, setPreviewHighlight] = useState<string | null>(null);
	const detailTrigger = useRef<SVGElement | HTMLElement | null>(null);
	const [activeDiscovery, setActiveDiscovery] = useState<AtlasDiscovery | null>(initialDiscovery);
	const initialContextApplied = useRef<string | null>(null);
	const [openedDiscoveryIds, setOpenedDiscoveryIds] = useState<Set<string>>(() => new Set());
	const openedDiscoveryIdsRef = useRef(new Set<string>());
	const [guideOpen, setGuideOpen] = useState(false);
	const [explorePanel, setExplorePanel] = useState<"places" | "conditions" | null>(null);
	const [exploreHelpOpen, setExploreHelpOpen] = useState(true);
	const exploreHelpTrigger = useRef<HTMLButtonElement>(null);
	const guideTrigger = useRef<HTMLButtonElement>(null);
	const placesTrigger = useRef<HTMLButtonElement>(null);
	const placeCloseTrigger = useRef<HTMLButtonElement>(null);
	const exploreStation = selection?.kind === "station" ? selection.id : null;
	const guided = mode === "guide";
	const choosing = mode === "choose";
	const exploring = mode === "explore";
	const landmarkSelected = !guided && selection?.kind === "landmark";
	useEffect(() => {
		if (!exploring || !initialExploreContext) {
			initialContextApplied.current = null;
			return;
		}
		const key = `${initialExploreContext.discoveryId ?? ""}:${initialExploreContext.landmarkId ?? ""}:${initialExploreContext.stationId ?? ""}`;
		if (!active || renderer !== "ready" || initialContextApplied.current === key) return;
		initialContextApplied.current = key;
		if (initialDiscovery) {
			setSelection(null);
			openDiscovery(initialDiscovery);
			mapLibreExplore.current?.flyTo([initialDiscovery.coordinate.longitude, initialDiscovery.coordinate.latitude], 14.5);
		} else if (initialLandmark) {
			setActiveDiscovery(null);
			setPlace(initialLandmark);
			setSelection({ kind: "landmark" });
			const target = riverLandmarks[initialLandmark].target;
			const center = coordinateFromRiverPoint(target[0], target[2]);
			mapLibreExplore.current?.flyTo([center.longitude, center.latitude], MAP_PLACE_SELECTION_ZOOM);
		} else if (initialStation) {
			setActiveDiscovery(null);
			setSelection({ kind: "station", id: initialStation.id });
			mapLibreExplore.current?.focusStation(initialStation.id);
		}
	}, [active, exploring, renderer, initialExploreContext, initialDiscovery, initialLandmark, initialStation]);
	useEffect(() => {
		if (!active || !exploring) return;
		const state = activeDiscovery
			? { mode: "explore" as const, discoveryId: activeDiscovery.id }
			: selection?.kind === "landmark"
				? { mode: "explore" as const, landmarkId: place }
				: selection?.kind === "station"
					? { mode: "explore" as const, stationId: selection.id }
				: { mode: "explore" as const };
		const link = atlasDeepLink(state);
		if (link) window.history.replaceState(window.history.state, "", link);
	}, [active, exploring, activeDiscovery?.id, selection?.kind, selection?.kind === "station" ? selection.id : undefined, place]);
	// A landmark selection lights the building mark it belongs to, so the mark
	// and the scene card always agree.
	const selectedHighlight = !guided
		? selection?.kind === "highlight"
			? selection.id
			: selection?.kind === "landmark"
				? allHighlights.find((entry) => entry.category === "architecture" && entry.name === riverLandmarks[place].building)?.id ?? null
				: null
		: null;
	const selectedHighlightRecord = selectedHighlight ? allHighlights.find((entry) => entry.id === selectedHighlight) ?? null : null;
	const [time, setTime] = useState<RiverTime>("live");
	const [weather, setWeather] = useState<RiverWeatherMode>("live");
	const [season, setSeason] = useState<RiverSeason>("auto");
	const [showCta, setShowCta] = useState<boolean | null>(null);
	const hasOpened = useRef(false);
	const [now, setNow] = useState(() => new Date());
	const [observation, setObservation] = useState<RiverObservation | null>(null);

	useEffect(() => {
		try {
			const saved = sessionStorage.getItem("portfolio:atlas-opened-discoveries");
			const parsed: unknown = saved ? JSON.parse(saved) : [];
			if (Array.isArray(parsed)) {
				const valid = parsed.filter((id): id is string => typeof id === "string" && atlasDiscoveries.some((entry) => entry.id === id));
				valid.forEach((id) => openedDiscoveryIdsRef.current.add(id));
				setOpenedDiscoveryIds(new Set(openedDiscoveryIdsRef.current));
			}
		} catch { /* progress remains available for this render when storage is unavailable */ }
	}, []);
	useEffect(() => {
		setExploreHelpOpen(getHintsEnabled("explore"));
	}, []);

	function openDiscovery(discovery: AtlasDiscovery) {
		setActiveDiscovery(discovery);
		recordAtlasDiscovery(discovery.id);
		if (openedDiscoveryIdsRef.current.has(discovery.id)) return;
		openedDiscoveryIdsRef.current.add(discovery.id);
		const next = new Set(openedDiscoveryIdsRef.current);
		setOpenedDiscoveryIds(next);
		try { sessionStorage.setItem("portfolio:atlas-opened-discoveries", JSON.stringify([...next])); } catch { /* progress stays in memory when storage is unavailable */ }
	}

	const updatePan = setPanProp ?? ((next: RiverPan) => { setInternalPan(next); position.current = next; });
	function setPan(next: RiverPan) {
		position.current = next;
		updatePan(next);
	}

	useEffect(() => {
		if (guided) setSelection(null);
	}, [guided]);

	useEffect(() => {
		if (!active) {
			setRenderer("loading");
			setCityReady(false);
			return;
		}
		setNow(new Date());
		const controller = new AbortController();
		const refresh = async () => {
			const latest = await fetchRiverObservation(controller.signal);
			if (!controller.signal.aborted && latest) setObservation(latest);
		};
		void refresh();
		const clock = window.setInterval(() => setNow(new Date()), 30_000);
		const weather = window.setInterval(refresh, 10 * 60_000);
		return () => {
			controller.abort();
			window.clearInterval(clock);
			window.clearInterval(weather);
		};
	}, [active, guided]);

	const target = riverLandmarks[place].target;
	function movePan(right: number, forward: number) {
		setPan(moveRiverPan(orbit.view, target, position.current, right, forward));
	}
	const resetView = () => {
		setPan(RIVER_CENTER);
		orbit.reset();
	};
	// Free-roam selectors change the map without changing the saved itinerary.
	function selectCityView(point?: RiverPan, zoom = 1, destination?: CityDestination) {
		setSelection(null);
		setPlace("willis");
		const [x, , z] = riverLandmarks.willis.target;
		setPan(point ? [point[0] - x, point[1] - z] : RIVER_CENTER);
		orbit.setView?.({ ...WILLIS_ORBIT_DEFAULT, zoom });
		setCityFlight(({ id }) => ({ id: id + 1, destination }));
	}
	function selectDestination(destination: CityDestination) {
		if (exploring) {
			setSelection(null);
			setPlace("willis");
			const center = coordinateFromRiverPoint(destination.point[0], destination.point[1]);
			mapLibreExplore.current?.flyTo([center.longitude, center.latitude], destination.name === "Downtown" ? 14.2 : 13.3);
		} else if (destination.name === "Downtown") selectCityView(undefined, 1, destination);
		else selectCityView(destination.point, CITY_DESCENT_ZOOM, destination);
	}
	// The ride shows the marks its settled stop names; free roam shows them all.
	const highlightList = useMemo(() => {
		if (!guided || !guideStop?.marker) return guided ? [] : allHighlights;
		const [x, z] = guideStop.marker;
		return allHighlights.filter((highlight) =>
			Math.hypot(highlight.anchor[0] - x, highlight.anchor[1] - z) <= 450);
	}, [guided, guideStop?.id, guideStop?.marker]);
	// A CTA stop names the building it stands in, emphasised without a selection.
	const relatedHighlight = useMemo(() => {
		if (guided || selection?.kind !== "station") return null;
		const stop = featuredRoute.stops.find((entry) => entry.id === selection.id);
		if (!stop) return null;
		let best: string | null = null;
		let gap = 260;
		for (const highlight of allHighlights) {
			if (highlight.category !== "architecture") continue;
			const distance = Math.hypot(highlight.anchor[0] - stop.marker[0], highlight.anchor[1] - stop.marker[1]);
			if (distance < gap) { gap = distance; best = highlight.id; }
		}
		return best;
	}, [guided, selection]);
	// A highlight flies the camera to its anchor; a landmark keeps its own scene.
	function selectHighlight(highlight: AtlasHighlight, trigger: SVGElement | HTMLElement) {
		setActiveDiscovery(null);
		setPreviewHighlight(null);
		const sharedDiscoveryId = ({
			"seasonal-spring-desusable-bridge": "spring-desusable-bridge",
			"seasonal-spring-jackson-park-blossoms": "spring-jackson-park-blossoms",
			"seasonal-spring-the-606": "spring-the-606",
		} as Record<string, string>)[highlight.id];
		if (sharedDiscoveryId) {
			const discovery = atlasDiscoveries.find((entry) => entry.id === sharedDiscoveryId);
			if (discovery) {
				detailTrigger.current = trigger;
				setSelection(null);
				openDiscovery(discovery);
				return;
			}
		}
		if (highlight.category === "architecture") {
			const key = landmarkKeyByBuilding.get(highlight.name);
			if (key) { selectLandmark(key as unknown as typeof place, trigger as HTMLElement); return; }
		}
		detailTrigger.current = trigger;
		setSelection({ kind: "highlight", id: highlight.id });
		if (exploring) {
			const center = coordinateFromRiverPoint(highlight.anchor[0], highlight.anchor[1]);
			mapLibreExplore.current?.flyTo([center.longitude, center.latitude], MAP_PLACE_SELECTION_ZOOM);
		} else {
			const [x, , z] = riverLandmarks.willis.target;
			setPan([highlight.anchor[0] - x, highlight.anchor[1] - z]);
			orbit.setView?.({ ...WILLIS_ORBIT_DEFAULT, zoom: highlight.category === "architecture" ? BUILDING_SELECTION_ZOOM : CITY_DESCENT_ZOOM });
			setCityFlight(({ id }) => ({ id: id + 1 }));
		}
	}

	function selectStation(id: string) {
		setActiveDiscovery(null);
		setPreviewHighlight(null);
		const index = featuredRoute.stops.findIndex((stop) => stop.id === id);
		if (index >= 0) {
			setPan(RIVER_CENTER);
			setPlace("willis");
			orbit.reset();
		}
		setSelection({ kind: "station", id });
		if (exploring) mapLibreExplore.current?.focusStation(id);
	}
	function selectLandmark(value: typeof place, trigger: HTMLElement) {
		detailTrigger.current = trigger;
		setPlace(value);
		setSelection({ kind: "landmark" });
		resetView();
		setCityFlight(({ id }) => ({ id: id + 1 }));
		if (exploring) {
			const target = riverLandmarks[value].target;
			const center = coordinateFromRiverPoint(target[0], target[2]);
			mapLibreExplore.current?.flyTo([center.longitude, center.latitude], 16.1);
		}
	}
	const panControl = exploring && renderer === "ready" ? movePan : undefined;
	const scalePan = (panView?: PanView): PanView | undefined => panView && ((right, forward) => {
		if (exploring && renderer === "ready") {
			mapLibreExplore.current?.panBy(right, -forward);
			return;
		}
		cityControls.current?.interrupt();
		const scale = Math.max(1, .45 / orbit.view.zoom);
		panView(right * scale, forward * scale);
	});
	const preview = useMemo(() => riverPreview(now, observation, time, weather, season), [now, observation, time, weather, season]);
	const { simulated, liveWeather } = preview;
	const mapWeather = weather === "live"
		? liveWeather.status !== "current" ? "live"
			: liveWeather.precipitation === "snow" || liveWeather.precipitation === "mixed" ? "snow"
				: liveWeather.precipitation === "rain" ? "rain"
					: liveWeather.visibilityKm !== null && liveWeather.visibilityKm < 1 ? "fog"
						: liveWeather.cloudCover !== null && liveWeather.cloudCover >= 0.8 ? "overcast"
							: liveWeather.cloudCover !== null && liveWeather.cloudCover >= 0.35 ? "partly-cloudy" : "clear"
		: weather;
	const env = preview.env;
	const snow = preview.snow;
	if (!active) return null;

	const visiblePlace = renderer === "fallback" ? "willis" : place;
	const heading = riverLandmarks[visiblePlace].name;
	const landmark = atlas.buildings.find((building) => building.name === riverLandmarks[visiblePlace].building)!;
	const note = landmarkNote(landmark.name);
	const selectedStation = !guided ? ctaNetwork.stations.find((station) => station.id === exploreStation) : undefined;
	const guideContextStop = guided && route
		? route.stops[Math.max(0, Math.min(route.stops.length - 1, Math.ceil(guideProgress) - 1))]
		: undefined;
	const contextKind = guided ? "station"
		: activeDiscovery ? "discovery"
			: selection?.kind;
	const contextId = guided ? guideStop?.id ?? guideContextStop?.id
		: activeDiscovery?.id ?? (selection?.kind === "station" ? selection.id
			: selection?.kind === "highlight" ? selection.id
				: selection?.kind === "landmark" ? place
					: undefined);
	const stopForLabel = selectedStation ?? guideStop;
	const ctaVisible = showCta ?? (Boolean(exploreStation) || (guided && guideProgress > .25));
	const weatherStatus = liveWeather.observedAt
		? `${liveWeather.status === "stale" ? "Last Midway report" : "Midway"} · ${liveWeather.description ?? "Conditions reported"} · ${chicagoTime.format(new Date(liveWeather.observedAt))}`
		: "Midway weather unavailable";
	const resetConditions = () => {
		setTime("live");
		setWeather("live");
		setSeason("auto");
	};
	const resetGuidedConditions = () => {
		setTime("live");
		setWeather("live");
		setSeason("auto");
	};

	const placeDrawerOpen = exploring && (Boolean(selection) || explorePanel === "places");
	const conditionsDrawerOpen = exploring && !selection && explorePanel === "conditions";
	useLayoutEffect(() => {
		if (exploring && selection) placeCloseTrigger.current?.focus({ preventScroll: true });
	}, [exploring, selection]);
	useEffect(() => {
		if (!exploring || !selection) return;
		const handleEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			event.preventDefault();
			event.stopPropagation();
			setSelection(null);
			requestAnimationFrame(() => placesTrigger.current?.focus({ preventScroll: true }));
		};
		document.addEventListener("keydown", handleEscape, true);
		return () => document.removeEventListener("keydown", handleEscape, true);
	}, [exploring, selection]);
	// Escape closes the landmark detail and returns focus to the control that
	// opened it; the mode never changes.
	const closeDetail = () => {
		if (guided) { close(); return; }
		setSelection(null);
		placesTrigger.current?.focus({ preventScroll: true });
	};
	return (
		<section className="willis-riverfront" aria-label={guided ? "Guided Chicago ride" : exploring ? "Explore Chicago map" : "Choose an Atlas route"} data-renderer={renderer} data-mode={mode} data-guide-chapter={guided ? route?.id : undefined} data-guide-stop={guided ? guideStop?.id ?? guideContextStop?.id : undefined} data-context-kind={contextKind} data-context-id={contextId} data-time={time} data-weather={weather} data-season={preview.season} onPointerDown={(event) => {
			if (exploring && (event.target as HTMLElement).closest(".atlas-maplibre-explore,.riverfront-vista")) setExploreHelpOpen(false);
		}} onKeyDown={(event) => {
			if (exploring && ["Enter", " "].includes(event.key) && (event.target as HTMLElement).closest(".atlas-maplibre-explore,.riverfront-vista")) setExploreHelpOpen(false);
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (selection) closeDetail();
			else if (explorePanel) setExplorePanel(null);
		}}>
			{renderer === "fallback" ? <IllustratedRiverfront orbit={orbit} close={close} /> : exploring ?
				<div className="willis-vista riverfront-vista">
					<AtlasMapLibreExplore ref={mapLibreExplore} showCta={ctaVisible} weather={mapWeather} season={preview.season}
						light={preview.env.night > 0.72 ? "night" : preview.env.twilight > 0.25 ? "twilight" : "day"} activeStationId={exploreStation}
						discoveries={atlasDiscoveries} showDiscoveries={guideOpen || Boolean(activeDiscovery)} onSelectDiscovery={(discovery) => {
							setSelection(null);
							setPreviewHighlight(null);
							openDiscovery(discovery);
							setGuideOpen(false);
							detailTrigger.current = guideTrigger.current;
							mapLibreExplore.current?.flyTo([discovery.coordinate.longitude, discovery.coordinate.latitude], 14.5);
						}}
						interactive highlights={highlightList} selectedHighlight={selectedHighlight}
						onReady={() => { setRenderer("ready"); setCityReady(true); }} onError={() => setRenderer("fallback")}
						onSelectStation={selectStation} onSelectHighlight={(id) => {
							const highlight = allHighlights.find((entry) => entry.id === id);
							if (highlight) selectHighlight(highlight, document.activeElement as HTMLElement);
						}} />
				</div> :
				<div className="willis-vista riverfront-vista">
					<AtlasRiverfrontView orbit={orbit} env={env} season={preview.season} place={place} landmarkSelected={landmarkSelected} close={closeDetail} status={(status) => {
							if (status === "ready") hasOpened.current = true;
							else onFallback?.();
							setRenderer(status);
						}} autoZoom={!hasOpened.current} onCityReady={() => setCityReady(true)} pan={pan} setPan={setPan} movePan={panControl} alternatePan={panControl ? undefined : movePan}
						cityFlight={cityFlight} cityControls={cityControls} selectDestination={exploring ? selectDestination : undefined}
						mode={mode} showCta={Boolean(guided) || ctaVisible} guideProgress={guideProgress} reveal={reveal} route={route}
						activeStop={guided ? guideStop?.id : exploreStation ?? undefined} selectStop={guided ? onSelectStop : undefined}
						selectOtherStop={exploring ? selectStation : undefined} selectLandmark={exploring ? selectLandmark : undefined}
						highlights={highlightList} selectedHighlight={selectedHighlight} relatedHighlight={previewHighlight ?? relatedHighlight}
						highlightFocus={guided ? guideStop?.marker ?? null : null}
						discoveries={atlasDiscoveries} activeDiscovery={activeDiscovery} showDiscoveries={guideOpen || Boolean(activeDiscovery)}
						onSelectDiscovery={(discovery, trigger) => {
							setSelection(null);
							setPreviewHighlight(null);
							if (discovery) openDiscovery(discovery);
							else setActiveDiscovery(null);
							if (discovery) detailTrigger.current = trigger;
						}}
						selectHighlight={exploring ? selectHighlight : undefined}
						exploreOnDrag={exploring ? movePan : undefined}
						snow={snow} />
					{renderer === "ready" ? <a className="riverfront-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> : null}
				</div>}
			{guided ? <details className="guide-conditions">
				<summary>Light &amp; weather <span>{preview.env.theme.label} · {time === "live" ? "Chicago now" : typeof time === "number" ? `${String(time % 12 || 12)} ${time < 12 ? "AM" : "PM"}` : time}</span></summary>
				<AtlasConditionsRail time={time} weather={weather} season={season} simulated={simulated}
					onTime={setTime} onWeather={setWeather} onSeason={setSeason} onNow={resetGuidedConditions} />
				<p>{weatherStatus}</p>
			</details> : null}
			{choosing ? (
				<AtlasChooser onRide={onChooseRide ?? enterGuide ?? (() => {})} onExplore={onChooseExplore ?? (() => {})} copy={WALKTHROUGH_CHOOSER} />
			) : null}

			<AtlasDiscoveryPanel discovery={activeDiscovery} onClose={() => {
				setActiveDiscovery(null);
				requestAnimationFrame(() => detailTrigger.current?.focus({ preventScroll: true }));
			}} />
			<AtlasDiscoveryGuide open={guideOpen} triggerRef={guideTrigger} onClose={() => setGuideOpen(false)} onSelect={(discovery) => {
				setSelection(null);
				setPreviewHighlight(null);
				detailTrigger.current = guideTrigger.current;
				openDiscovery(discovery);
				if (exploring) mapLibreExplore.current?.flyTo([discovery.coordinate.longitude, discovery.coordinate.latitude], 14.5);
				else selectCityView(riverPointFromCoordinate(discovery.coordinate), CITY_DESCENT_ZOOM);
				setGuideOpen(false);
			}} />
			{exploring ? <>
				<div className="explore-chrome">
				<nav className="explore-dock" aria-label="Explore map">
					<button type="button" className="explore-dock-brand" onClick={() => { setExplorePanel(null); setSelection(null); mapLibreExplore.current?.fitCity(); }} aria-label="Return to Chicago overview"><span aria-hidden="true">✳</span><b>Chicago</b></button>
					<span className="explore-dock-rule" aria-hidden="true" />
					<button ref={guideTrigger} type="button" className="riverfront-details-toggle" aria-pressed={guideOpen} onClick={() => {
						const opening = !guideOpen;
						setGuideOpen(opening);
						if (opening) { setSelection(null); setExplorePanel(null); setActiveDiscovery(null); }
					}}>Field guide</button>
					<button ref={placesTrigger} type="button" aria-pressed={placeDrawerOpen} onClick={() => {
						setSelection(null); setActiveDiscovery(null); setGuideOpen(false);
						setExplorePanel(explorePanel === "places" ? null : "places");
					}}>Places</button>
					<button type="button" aria-pressed={conditionsDrawerOpen} onClick={() => {
						setSelection(null); setActiveDiscovery(null); setGuideOpen(false);
						setExplorePanel(explorePanel === "conditions" ? null : "conditions");
					}}>Conditions</button>
					<button type="button" aria-label="Zoom out" disabled={!cityReady} onClick={() => mapLibreExplore.current?.zoomBy(1 / 1.5)}>−</button>
					<button type="button" aria-label="Zoom in" disabled={!cityReady} onClick={() => mapLibreExplore.current?.zoomBy(1.5)}>+</button>
					<button ref={exploreHelpTrigger} type="button" className="explore-help-toggle" aria-expanded={exploreHelpOpen} aria-controls="atlas-explore-help" onClick={() => {
						const opening = !exploreHelpOpen;
						setExploreHelpOpen(opening);
						setHintsEnabled("explore", opening);
						if (opening) { setExplorePanel(null); setSelection(null); setActiveDiscovery(null); }
					}}>Help</button>
					<button type="button" aria-pressed={ctaVisible} disabled={!cityReady} onClick={() => setShowCta(!ctaVisible)}>CTA</button>
					<button type="button" className="explore-dock-ride" onClick={enterGuide}>{enterGuideLabel ?? "Ride the L"}</button>
				</nav>
					{exploreHelpOpen && !placeDrawerOpen && !conditionsDrawerOpen ? <aside id="atlas-explore-help" className="atlas-context-help explore-context-help" aria-label="Explore controls">
						<p><b>Explore</b> {coarsePointer ? "Drag to pan. Pinch or tap + and − to zoom. Arrow keys pan; Shift+arrows orbit. Tap a place for notes." : "Drag to pan. Scroll or + and − to zoom. Arrow keys pan; Shift+arrows orbit. Pick a place for notes."}</p>
						<button type="button" onClick={() => { setExploreHelpOpen(false); setHintsEnabled("explore", false); requestAnimationFrame(() => exploreHelpTrigger.current?.focus({ preventScroll: true })); }}>Dismiss</button>
				</aside> : null}
				<p id="atlas-explore-controls-help" className="sr-only">Arrow keys pan the map. Shift plus arrow keys orbit. Plus and minus zoom. Press Escape to close a selected place.</p>
				</div>
				{placeDrawerOpen ? <aside className="explore-drawer" aria-label={selection ? "Selected place" : "Places in Chicago"}>
					{selection ? <>
						<div className="explore-drawer-head"><p>PLACE / FIELD NOTES</p><span className="explore-ask-safe-area" data-ask-launcher-safe-area aria-hidden="true" /><button ref={placeCloseTrigger} type="button" onClick={closeDetail} aria-label="Close place details"><CloseIcon /></button></div>
						<div className="detail-head"><span className="detail-joint"><BridgeJointIcon /></span><h2 id="willis-heading">{selectedStation?.name ?? selectedHighlightRecord?.name ?? heading}</h2></div>
						{selectedHighlightRecord ? <div className="highlight-detail">
							<p className="highlight-detail-category">{HIGHLIGHT_CATEGORY_LABEL[selectedHighlightRecord.category]}</p><p className="highlight-detail-lead">{selectedHighlightRecord.lead}</p>
							<p className="highlight-detail-cadence">{selectedHighlightRecord.cadence}{selectedHighlightRecord.neighborhood ? " · " + selectedHighlightRecord.neighborhood : ""}</p>
							<p className="willis-feature">{selectedHighlightRecord.detail}</p>
							{selectedHighlightRecord.listing ? <p className="highlight-detail-listing">{selectedHighlightRecord.listing}</p> : null}
							{selectedHighlightRecord.access ? <p className="highlight-detail-access">{selectedHighlightRecord.access}</p> : null}
							{selectedHighlightRecord.notice ? <p className="highlight-detail-notice">{selectedHighlightRecord.notice}</p> : null}
							<p className="highlight-detail-sources">{selectedHighlightRecord.sources.map((url, index) => <a key={url} href={url} target="_blank" rel="noreferrer" aria-label={`Source ${index + 1}: ${highlightSourceName(url)}`}>{highlightSourceName(url)}</a>)}</p>
						</div> : selectedStation ? <p className="willis-feature">CTA station in the Chicago network.</p> : <><p className="willis-feature">{landmark.feature}</p>{note ? <p className="willis-feature">{note}</p> : null}</>}
						<button type="button" className="explore-drawer-back" onClick={() => { setSelection(null); setExplorePanel("places"); }}>Browse all places</button>
					</> : <>
						<div className="explore-drawer-head"><div><p>CHICAGO / FIELD ATLAS</p><h2>Places</h2></div><span className="explore-ask-safe-area" data-ask-launcher-safe-area aria-hidden="true" /><button type="button" onClick={() => setExplorePanel(null)} aria-label="Close places"><CloseIcon /></button></div>
						<div className={discoveryProgressStyles.progress}>
							<div className={discoveryProgressStyles.progressLabel}><span>Field notes explored</span><strong>{openedDiscoveryIds.size} / {atlasDiscoveries.length}</strong></div>
							<div className={discoveryProgressStyles.track} role="progressbar" aria-label="Field notes explored" aria-valuemin={0} aria-valuemax={atlasDiscoveries.length} aria-valuenow={openedDiscoveryIds.size}>
								<span style={{ width: `${(openedDiscoveryIds.size / atlasDiscoveries.length) * 100}%` }} />
							</div>
						</div>
						<HighlightList highlights={highlightList} selected={selectedHighlight} onSelect={selectHighlight} onPreview={(id) => { if (id) setActiveDiscovery(null); setPreviewHighlight(id); }} />
					</>}
				</aside> : null}
				{conditionsDrawerOpen ? <aside className="explore-drawer explore-conditions-drawer" aria-label="Map conditions">
					<div className="explore-drawer-head"><div><p>MAP / CONDITIONS</p><h2>Conditions</h2></div><span className="explore-ask-safe-area" data-ask-launcher-safe-area aria-hidden="true" /><button type="button" onClick={() => setExplorePanel(null)} aria-label="Close conditions"><CloseIcon /></button></div>
					<AtlasConditionsRail time={time} weather={weather} season={season} simulated={simulated} onTime={setTime} onWeather={setWeather} onSeason={setSeason} onNow={resetConditions} />
					<p className="explore-condition-status">{weatherStatus}</p>
				</aside> : null}
			</> : null}
			{guided ? <div className="willis-details">
				<h2 id="willis-heading" className="sr-only">{stopForLabel?.name ?? "The walkthrough"}</h2>
				<p id="atlas-riverfront-guide-help" className="sr-only">Scroll to ride. Open Routes to explore.</p>
				<button ref={guideTrigger} type="button" className="riverfront-details-toggle" aria-pressed={guideOpen} onClick={() => setGuideOpen((open) => !open)}>Field guide</button>
			</div> : null}
		</section>
	);
}
