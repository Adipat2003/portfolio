import { riverLandmarks, landmarkKeys, type RiverLandmark } from "@/content/river-landmarks";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { fetchRiverObservation } from "@/lib/atlas-river-environment";
import { riverPreview } from "@/lib/atlas-river-preview";
import type { RiverTime, RiverWeatherMode, RiverSeason } from "@/lib/atlas-river-preview";
import type { RiverObservation } from "@/lib/atlas-river-environment";
import { CITY_DESCENT_ZOOM, CITY_DESTINATIONS, CITY_MIN_ZOOM, cityOverviewCenter } from "@/lib/atlas-city";
import type { CityDestination } from "@/lib/atlas-city";
import { moveRiverPan, RIVER_CENTER } from "@/lib/atlas-river-renderer";
import type { RiverPan } from "@/lib/atlas-river-renderer";
import { featuredRoute, type ChapterRoute, type ChapterStop } from "@/lib/atlas-guided-route";
import AtlasRiverfrontView from "./AtlasRiverfrontView";
import type { CityFlightControls, RiverfrontMode } from "./AtlasRiverfrontView";
import AtlasChooser from "./AtlasChooser";
import AtlasConditionsRail from "./AtlasConditionsRail";
import { atlas, landmarkNote } from "@/content/load";
import { WALKTHROUGH_CHOOSER } from "@/content/atlas-walkthrough";
import { WILLIS_ORBIT_DEFAULT, WILLIS_TOWER } from "@/content/willis-tower";
import WillisTowerOrbit, { TowerOrbitControls } from "./WillisTowerOrbit";
import HighlightList from "./HighlightList";
import AtlasDiscoveryPanel from "./AtlasDiscoveryPanel";
import AtlasDiscoveryGuide from "./AtlasDiscoveryGuide";
import { atlasDiscoveries, discoveriesForSeason, type AtlasDiscovery } from "@/content/atlas-discoveries";
import { rememberSeasonOverride, seasonFromLocation, storedSeasonOverride, writeSeasonOverride } from "@/lib/atlas-season-state";
import { BridgeJointIcon, ChevronDownIcon, CloseIcon, CompassIcon, LayersIcon } from "./AtlasIcons";

import { allHighlights, type AtlasHighlight, type HighlightCategory, type LocalMetres } from "@/content/atlas-highlights";
import type { PanView, TowerOrbit } from "./WillisTowerOrbit";

const skyline = atlas.buildings.filter((building) => building.name !== WILLIS_TOWER);
const HIGHLIGHT_CATEGORY_LABEL: Record<AtlasHighlight["category"], string> = {
	restaurant: "Restaurant note",
	seasonal: "Seasonal note",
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

const chicagoTime = new Intl.DateTimeFormat("en-US", {
	timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
const chicagoHour = new Intl.DateTimeFormat("en-US", {
	timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23",
});

function closeDisclosure(event: KeyboardEvent<HTMLDetailsElement>) {
	if (event.key !== "Escape" || !event.currentTarget.open) return;
	event.preventDefault();
	event.stopPropagation();
	event.currentTarget.open = false;
	event.currentTarget.querySelector("summary")?.focus({ preventScroll: true });
}


/**
 * The Atlas city: one renderer behind an explicit mode. Guide rides the
 * walkthrough itinerary; Explore owns the free-roam map interactions; Choose is
 * the read-only preview with two doors. Mode changes arrive as props from
 * AtlasRide, so no wheel, drag, pinch, landmark click, or station click can
 * ever change the mode by itself.
 */
export default function WillisRiverfront({
	orbit, active, close, mode, route, guideProgress = 0, reveal = 0, guideStop,
	enterGuide, enterGuideLabel = "Ride the L", onSelectStop, onChooseRide, onChooseExplore, onOpenMenu,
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
	enterGuide?: () => void;
	enterGuideLabel?: string;
	onSelectStop?: (id: string) => void;
	onChooseRide?: () => void;
	onChooseExplore?: () => void;
	onOpenMenu?: () => void;
	pan?: RiverPan;
	setPan?: (pan: RiverPan) => void;
	onFallback?: () => void;
}) {
	const [renderer, setRenderer] = useState<"loading" | "ready" | "fallback">("loading");
	const [cityReady, setCityReady] = useState(false);
	const [place, setPlace] = useState<RiverLandmark>("willis");
	const [dragMode, setDragMode] = useState<"pan" | "orbit">(mode === "explore" ? "pan" : "orbit");
	const [internalPan, setInternalPan] = useState<RiverPan>(RIVER_CENTER);
	const pan = panProp ?? internalPan;
	const position = useRef<RiverPan>(RIVER_CENTER);
	const [cityFlight, setCityFlight] = useState<{ id: number; destination?: CityDestination }>({ id: 0 });
	const cityControls = useRef<CityFlightControls>(null);
	const [selection, setSelection] = useState<{ kind: "station"; id: string } | { kind: "landmark" } | { kind: "highlight"; id: string } | null>(null);
	const detailTrigger = useRef<SVGElement | HTMLElement | null>(null);
	const [highlightCategories, setHighlightCategories] = useState<HighlightCategory[]>(["restaurant", "seasonal", "public-space", "architecture"]);
	const [season, setSeason] = useState<RiverSeason>(() => typeof window === "undefined" ? "auto" : seasonFromLocation(window.location.search, window.location.hash) ?? storedSeasonOverride() ?? "auto");
	const [activeDiscovery, setActiveDiscovery] = useState<AtlasDiscovery | null>(null);
	const [guideOpen, setGuideOpen] = useState(false);
	const guideTrigger = useRef<HTMLButtonElement>(null);
	const exploreStation = selection?.kind === "station" ? selection.id : null;
	const guided = mode === "guide";
	const choosing = mode === "choose";
	const exploring = mode === "explore";
	const landmarkSelected = !guided && selection?.kind === "landmark";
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
	const [time, setTime] = useState<RiverTime>("daylight");
	const [weather, setWeather] = useState<RiverWeatherMode>("clear");
	const [showCta, setShowCta] = useState<boolean | null>(null);
	const hasOpened = useRef(false);
	const [now, setNow] = useState(() => new Date());
	const [observation, setObservation] = useState<RiverObservation | null>(null);
	const resolvedSeason = useMemo(() => season === "auto" ? riverPreview(now, observation, time, weather, "auto").season : season, [season, now, observation, time, weather]);
	const visibleDiscoveries = useMemo(() => discoveriesForSeason(resolvedSeason), [resolvedSeason]);

	useEffect(() => {
		rememberSeasonOverride(season);
		writeSeasonOverride(season);
	}, [season]);

	useEffect(() => {
		if (activeDiscovery && activeDiscovery.season !== "shared" && activeDiscovery.season !== resolvedSeason) {
			setActiveDiscovery(null);
		}
	}, [activeDiscovery, resolvedSeason]);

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
		// The guided scene holds neutral daylight and asks for no weather feed.
		if (guided) {
			setObservation(null);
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
		setDragMode("pan");
		const [x, , z] = riverLandmarks.willis.target;
		setPan(point ? [point[0] - x, point[1] - z] : RIVER_CENTER);
		orbit.setView?.({ ...WILLIS_ORBIT_DEFAULT, zoom });
		setCityFlight(({ id }) => ({ id: id + 1, destination }));
	}
	function selectDestination(destination: CityDestination) {
		if (destination.name === "Downtown") selectCityView(undefined, 1, destination);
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
				setActiveDiscovery(discovery);
				return;
			}
		}
		if (highlight.category === "architecture") {
			const key = landmarkKeyByBuilding.get(highlight.name);
			if (key) { selectLandmark(key as unknown as typeof place, trigger as HTMLElement); return; }
		}
		detailTrigger.current = trigger;
		setSelection({ kind: "highlight", id: highlight.id });
		const [x, , z] = riverLandmarks.willis.target;
		setPan([highlight.anchor[0] - x, highlight.anchor[1] - z]);
		orbit.setView?.({ ...WILLIS_ORBIT_DEFAULT, zoom: CITY_DESCENT_ZOOM });
		setCityFlight(({ id }) => ({ id: id + 1 }));
	}

	function selectStation(id: string) {
		const index = featuredRoute.stops.findIndex((stop) => stop.id === id);
		if (index >= 0) {
			setPan(RIVER_CENTER);
			setPlace("willis");
			orbit.reset();
		}
		setSelection({ kind: "station", id });
	}
	function selectLandmark(value: typeof place, trigger: HTMLElement) {
		detailTrigger.current = trigger;
		setPlace(value);
		setSelection({ kind: "landmark" });
		resetView();
		setCityFlight(({ id }) => ({ id: id + 1 }));
	}
	const panControl = exploring && renderer === "ready" && dragMode === "pan" ? movePan : undefined;
	const scalePan = (panView?: PanView): PanView | undefined => panView && ((right, forward) => {
		cityControls.current?.interrupt();
		const scale = Math.max(1, .45 / orbit.view.zoom);
		panView(right * scale, forward * scale);
	});
	const overview = !guided && orbit.view.zoom <= CITY_MIN_ZOOM * 2;
	const { env, snow, simulated, sceneTime, liveWeather } = useMemo(() =>
		guided
			? riverPreview(now, null, "daylight", "clear", "auto")
			: riverPreview(now, observation, time, weather, season), [now, observation, time, weather, season, guided]);
	if (!active) return null;

	const visiblePlace = renderer === "fallback" ? "willis" : place;
	const heading = riverLandmarks[visiblePlace].name;
	const landmark = atlas.buildings.find((building) => building.name === riverLandmarks[visiblePlace].building)!;
	const note = landmarkNote(landmark.name);
	const selectedStation = !guided ? featuredRoute.stops.find((stop) => stop.id === exploreStation) : undefined;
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

	const conditions = exploring && renderer === "ready" ? (
		<AtlasConditionsRail season={season} time={time} weather={weather} simulated={simulated}
			onSeason={setSeason} onTime={setTime} onWeather={setWeather} onNow={resetConditions} />
	) : null;
	// One Map tools disclosure in the bottom panel holds every free-roam control.
	const mapTools = !guided ? (
		<details className="riverfront-disclosure" name="atlas-map-tools" onKeyDown={closeDisclosure} onToggle={measureMapTools}>
			<summary>Map tools<ChevronDownIcon /></summary>
			<div className="riverfront-popover">
				<div className="map-tools-row">
					<button type="button" className="map-tools-icon" aria-label="Face north" disabled={!cityReady}
						onClick={() => selectCityView(overview ? undefined : cityOverviewCenter(), overview ? 1 : CITY_MIN_ZOOM)}>
						<CompassIcon />
					</button>
					<button type="button" className="map-tools-icon" aria-pressed={ctaVisible} disabled={!cityReady}
						onClick={() => setShowCta(!ctaVisible)}>
						<LayersIcon />
						<span>CTA network</span>
					</button>
				</div>
				<button ref={guideTrigger} type="button" className="riverfront-details-toggle" aria-expanded={guideOpen} onClick={() => setGuideOpen(true)}>Field guide</button>
				<HighlightList highlights={highlightList} selected={selectedHighlight}
					categories={highlightCategories.filter((category) => category !== "seasonal")} onCategoriesChange={(categories) => setHighlightCategories([...categories.filter((category) => category !== "seasonal"), "seasonal"])}
					onSelect={selectHighlight} />
				<div className="riverfront-settings">
					<label>Landmark
						<select aria-label="Landmark" value={place} onChange={(event) => selectLandmark(event.currentTarget.value as typeof place, event.currentTarget)}>
							{landmarkKeys.map((key) => <option key={key} value={key}>{riverLandmarks[key].name}</option>)}
						</select>
					</label>
					<label>Drag
						<select aria-label="Drag" value={dragMode} onChange={(event) => setDragMode(event.currentTarget.value as typeof dragMode)}>
							<option value="pan">Pan</option>
							<option value="orbit">Orbit</option>
						</select>
					</label>
				</div>
				{exploring && cityReady ? (
					<label className="riverfront-destination">Go to
						<select aria-label="Go to" value="" onChange={(event) => {
							const destination = CITY_DESTINATIONS.find(({ name }) => name === event.currentTarget.value);
							if (destination) selectDestination(destination);
						}}>
							<option value="" disabled>Choose an area</option>
							{[...CITY_DESTINATIONS].sort((a, b) => a.name.localeCompare(b.name)).map(({ name }) => <option key={name}>{name}</option>)}
						</select>
					</label>
				) : null}
				<p className="riverfront-condition-time">{chicagoTime.format(now)} in Chicago</p>
				<p className="riverfront-status">{weatherStatus}</p>
				<label className="riverfront-hour">
					<span>Preview hour <output>{chicagoTime.format(sceneTime)}</output></span>
					<input type="range" min={0} max={23} step={1}
						value={typeof time === "number" ? time : Number(chicagoHour.format(sceneTime))}
						aria-label="Preview hour" aria-valuetext={chicagoTime.format(sceneTime)}
						onChange={(event) => setTime(event.currentTarget.valueAsNumber)} />
				</label>
				<div className="riverfront-tool-row">
					<button type="button" className="riverfront-city-extent" disabled={!cityReady}
						onClick={() => (overview ? selectCityView() : selectCityView(cityOverviewCenter(), CITY_MIN_ZOOM))}>
						{overview ? "Downtown" : "All Chicago"}
					</button>
					<TowerOrbitControls {...orbit} reset={resetView} pan={scalePan(panControl)} alternatePan={panControl ? undefined : scalePan(movePan)}
						adjust={(yaw, pitch, zoom) => {
							if (!yaw && !pitch && zoom && cityControls.current) {
								cityControls.current.zoom(zoom);
								return;
							}
							cityControls.current?.interrupt();
							orbit.adjust(yaw, pitch, zoom);
						}}
						showLighting={visiblePlace === "willis"} />
				</div>

			</div>
		</details>
	) : null;
	// Escape closes the landmark detail and returns focus to the control that
	// opened it; the mode never changes.
	const closeDetail = () => {
		if (guided) { close(); return; }
		setSelection(null);
		detailTrigger.current?.focus({ preventScroll: true });
	};
	// The popover must stay inside the viewport. Downward is the reference
	// layout, so it is measured first and kept whenever the room below the
	// summary holds a usable popover; only when that room runs out does the
	// popover open upward, capped to the room above the header. Either way the
	// contents scroll inside the popover instead of pushing the page.
	function measureMapTools(event: React.SyntheticEvent<HTMLDetailsElement>) {
		const details = event.currentTarget;
		const popover = details.querySelector<HTMLElement>(".riverfront-popover");
		const summary = details.querySelector("summary");
		if (!popover || !summary) return;
		if (!details.open) {
			popover.dataset.mapTools = "down";
			popover.style.removeProperty("--map-tools-limit");
			return;
		}
		const header = document.getElementById("concept-bar")?.getBoundingClientRect().bottom ?? 0;
		popover.dataset.mapTools = "down";
		popover.style.removeProperty("--map-tools-limit");
		const below = window.innerHeight - summary.getBoundingClientRect().bottom - 12;
		if (below >= 200) {
			popover.style.setProperty("--map-tools-limit", Math.round(Math.max(160, below)) + "px");
			return;
		}
		popover.dataset.mapTools = "up";
		const above = Math.max(160, summary.getBoundingClientRect().top - header - 12);
		popover.style.setProperty("--map-tools-limit", Math.round(above) + "px");
	}
	return (
		<section className="willis-riverfront" aria-labelledby="willis-heading" data-renderer={renderer} data-mode={mode} data-guide-stop={guideStop?.id} data-time={time} data-weather={weather} data-season={season}>
			{renderer === "fallback" ? <IllustratedRiverfront orbit={orbit} close={close} /> :
				<div className="willis-vista riverfront-vista">
					<AtlasRiverfrontView orbit={orbit} env={env} season={resolvedSeason} place={place} landmarkSelected={landmarkSelected} close={closeDetail} status={(status) => {
							if (status === "ready") hasOpened.current = true;
							else if (mode !== "guide") onFallback?.();
							setRenderer(status);
						}} mode={mode} autoZoom={mode !== "guide" && !hasOpened.current} onCityReady={mode !== "guide" ? () => setCityReady(true) : undefined} pan={pan} setPan={setPan} movePan={panControl} alternatePan={panControl ? undefined : movePan}
						cityFlight={cityFlight} cityControls={cityControls} selectDestination={exploring ? selectDestination : undefined}
						showCta={Boolean(guided) || ctaVisible} guideProgress={guideProgress} reveal={reveal} route={route}
						activeStop={guided ? guideStop?.id : exploreStation ?? undefined} selectStop={guided ? onSelectStop : undefined}
						selectOtherStop={exploring ? selectStation : undefined} selectLandmark={exploring ? selectLandmark : undefined}
						highlights={highlightList} selectedHighlight={selectedHighlight} relatedHighlight={relatedHighlight}
						highlightFocus={guided ? guideStop?.marker ?? null : null}
						discoveries={visibleDiscoveries} activeDiscovery={activeDiscovery}
						onSelectDiscovery={(discovery, trigger) => {
							setSelection(null);
							setActiveDiscovery(discovery);
							if (discovery) detailTrigger.current = trigger;
						}}
						selectHighlight={exploring ? selectHighlight : undefined}
						exploreOnDrag={exploring ? movePan : undefined}
						snow={snow} />
					{renderer === "ready" ? <a className="riverfront-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> : null}
				</div>}
			{conditions}

			{choosing ? (
				<AtlasChooser onRide={onChooseRide ?? enterGuide ?? (() => {})} onExplore={onChooseExplore ?? (() => {})} copy={WALKTHROUGH_CHOOSER} />
			) : null}

			<AtlasDiscoveryPanel discovery={activeDiscovery} onClose={() => {
				setActiveDiscovery(null);
				requestAnimationFrame(() => detailTrigger.current?.focus({ preventScroll: true }));
			}} />
			<AtlasDiscoveryGuide season={resolvedSeason} open={guideOpen} triggerRef={guideTrigger} onClose={() => setGuideOpen(false)} onSelect={(discovery) => {
				setSelection(null);
				detailTrigger.current = guideTrigger.current;
				setActiveDiscovery(discovery);
				setGuideOpen(false);
			}} />
			<div className="willis-details" hidden={Boolean(activeDiscovery || guideOpen)} onKeyDown={(event) => {
				if (event.key === "Escape" && !event.defaultPrevented && selection) closeDetail();
			}}>
				{guided ? (
					<>
						<h2 id="willis-heading" className="sr-only">{stopForLabel?.name ?? "The walkthrough"}</h2>
						<p id="atlas-riverfront-guide-help" className="sr-only">Scroll to ride. Open Routes to explore.</p>
					</>
				) : (
					<>
						{landmarkSelected || selectedStation || selectedHighlightRecord ? (
							<div className="detail-head">
								<span className="detail-joint"><BridgeJointIcon /></span>
								<h2 id="willis-heading">{selectedStation?.name ?? selectedHighlightRecord?.name ?? heading}</h2>
								<button type="button" className="map-tools-icon detail-close" onClick={closeDetail}>
									<CloseIcon />
									<span className="sr-only">Close the selected place</span>
								</button>
							</div>
						) : <h1 id="willis-heading" tabIndex={-1}>Explore Chicago</h1>}
						{selectedHighlightRecord ? (
							<div className="highlight-detail">
								<p className="highlight-detail-category">{HIGHLIGHT_CATEGORY_LABEL[selectedHighlightRecord.category]}</p>
								<p className="highlight-detail-lead">{selectedHighlightRecord.lead}</p>
								<p className="highlight-detail-cadence">{selectedHighlightRecord.cadence}{selectedHighlightRecord.neighborhood ? " · " + selectedHighlightRecord.neighborhood : ""}</p>
								<p className="willis-feature">{selectedHighlightRecord.detail}</p>
								{selectedHighlightRecord.listing ? <p className="highlight-detail-listing">{selectedHighlightRecord.listing}</p> : null}
								{selectedHighlightRecord.access ? <p className="highlight-detail-access">{selectedHighlightRecord.access}</p> : null}
								{selectedHighlightRecord.notice ? <p className="highlight-detail-notice">{selectedHighlightRecord.notice}</p> : null}
								<p className="highlight-detail-sources">
									{selectedHighlightRecord.sources.map((url, index) => (
										<a key={url} href={url} target="_blank" rel="noreferrer" aria-label={`Source ${index + 1}: ${highlightSourceName(url)}`}>{highlightSourceName(url)}</a>
									))}
								</p>
							</div>
						) : landmarkSelected ? (
							<>
								<p className="willis-feature">{landmark.feature}</p>
								{note ? <p className="willis-feature">{note}</p> : null}
							</>
						) : (
							<p className="willis-feature">{exploring ? "Pan and zoom around the city. Open Route menu to return to the ride." : "The ride waits here; open Route menu to resume it."}</p>
						)}
						<div className="riverfront-entry-actions">
							{enterGuide ? <button type="button" className="riverfront-projects" onClick={enterGuide}>{enterGuideLabel}</button> : null}
							{onOpenMenu ? <button type="button" className="riverfront-menu" onClick={onOpenMenu}>Route menu</button> : null}
						</div>
						{mapTools}
						{!guided ? <p className="riverfront-status">{renderer === "fallback" ? "Illustrated waterfront" : renderer === "loading" ? "Loading riverfront…" : `${simulated ? "Preview · " : ""}${weatherStatus}`}</p> : null}
					</>
				)}
			</div>
		</section>
	);
}
