import { riverLandmarks, landmarkKeys, type RiverLandmark } from "@/content/river-landmarks";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { fetchRiverObservation } from "@/lib/atlas-river-environment";
import { riverPreview } from "@/lib/atlas-river-preview";
import type { RiverTime, RiverWeatherMode, RiverSeason } from "@/lib/atlas-river-preview";
import type { RiverObservation } from "@/lib/atlas-river-environment";
import { guidedPosition, guidedStops } from "@/lib/atlas-guided-route";
import { CITY_DESCENT_ZOOM, CITY_DESTINATIONS, CITY_MIN_ZOOM, cityOverviewCenter } from "@/lib/atlas-city";
import type { CityDestination } from "@/lib/atlas-city";
import { moveRiverPan, RIVER_CENTER } from "@/lib/atlas-river-renderer";
import type { RiverPan } from "@/lib/atlas-river-renderer";
import AtlasRiverfrontView from "./AtlasRiverfrontView";
import type { CityFlightControls } from "./AtlasRiverfrontView";
	import AtlasSeasonControls from "./AtlasSeasonControls";
	import AtlasDiscoveryPanel from "./AtlasDiscoveryPanel";
	import AtlasDiscoveryGuide from "./AtlasDiscoveryGuide";
	import { atlasDiscoveries, discoveriesForSeason, type AtlasDiscovery } from "@/content/atlas-discoveries";
	import { riverPointFromCoordinate } from "@/lib/atlas-geo";
	import { readSeenDiscoveries, writeSeenDiscoveries } from "@/lib/atlas-discovery-progress";
	import { rememberSeasonOverride, seasonFromLocation, storedSeasonOverride, writeSeasonOverride } from "@/lib/atlas-season-state";
	import { prepareCityDestination } from "./AtlasRiverfrontView";import { atlas, landmarkNote } from "@/content/load";
import { WILLIS_ORBIT_DEFAULT, WILLIS_TOWER } from "@/content/willis-tower";
import WillisTowerOrbit, { TowerOrbitControls } from "./WillisTowerOrbit";
import type { PanView, TowerOrbit } from "./WillisTowerOrbit";

const skyline = atlas.buildings.filter((building) => building.name !== WILLIS_TOWER);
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

export default function WillisRiverfront({
	orbit, entry = false, active, close, showSimple, guided = false, guideProgress = 0,
	guideStop, explore, resume, skip, onStation, stationDetails, onFallback, children,
}: {
	orbit: TowerOrbit;
	entry?: boolean;
	active: boolean;
	close: () => void;
	showSimple?: () => void;
	guided?: boolean;
	guideProgress?: number;
	guideStop?: typeof guidedStops[number];
	explore?: () => void;
	resume?: () => void;
	skip?: () => void;
	onStation?: (id: string | null) => void;
	stationDetails?: (id: string) => ReactNode;
	onFallback?: () => void;
	children?: ReactNode;
}) {
	const [renderer, setRenderer] = useState<"loading" | "ready" | "fallback">("loading");
	const [cityReady, setCityReady] = useState(false);
	const [place, setPlace] = useState<RiverLandmark>("willis");
	const [dragMode, setDragMode] = useState<"pan" | "orbit">(entry ? "pan" : "orbit");
	const [pan, setPanState] = useState<RiverPan>(RIVER_CENTER);
	const position = useRef<RiverPan>(RIVER_CENTER);
	const [cityFlight, setCityFlight] = useState<{ id: number; destination?: CityDestination }>({ id: 0 });
	const cityControls = useRef<CityFlightControls>(null);
	const [exploreProgress, setExploreProgress] = useState(0);
	const [selection, setSelection] = useState<{ kind: "station"; id: string } | { kind: "landmark" } | null>(null);
	const exploreStation = selection?.kind === "station" ? selection.id : null;
	const landmarkSelected = !guided && selection?.kind === "landmark";
	// The map default is neutral daylight: no dark cast on first paint or on a
	// restored session. Live conditions stay one selection away.
	const [time, setTime] = useState<RiverTime>("daylight");
	const [weather, setWeather] = useState<RiverWeatherMode>("live");
	const [season, setSeason] = useState<RiverSeason>(() => seasonFromLocation(window.location.search, window.location.hash) ?? storedSeasonOverride() ?? "auto");
		const [activeDiscovery, setActiveDiscovery] = useState<AtlasDiscovery | null>(null);
		const [guideOpen, setGuideOpen] = useState(false);
		const guideTrigger = useRef<HTMLButtonElement | null>(null);
		const [seenDiscoveries, setSeenDiscoveries] = useState<readonly string[]>(readSeenDiscoveries);
	const [showCta, setShowCta] = useState<boolean | null>(null);
	const hasOpened = useRef(false);
	const [now, setNow] = useState(() => new Date());
	const [observation, setObservation] = useState<RiverObservation | null>(null);

	useEffect(() => {
		rememberSeasonOverride(season);
		writeSeasonOverride(season);
	}, [season]);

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
	}, [active]);

	const target = riverLandmarks[place].target;
	const exploreGuide = exploreProgress > .02
		? { ...guidedPosition(exploreProgress), progress: exploreProgress, orbitOrigin: WILLIS_ORBIT_DEFAULT }
		: undefined;
	function setPan(pan: RiverPan) {
		position.current = pan;
		setPanState(pan);
	}
	const movePan = (right: number, forward: number) => {
		setPan(moveRiverPan(orbit.view, target, position.current, right, forward, exploreGuide));
	};
	const resetView = () => {
		setExploreProgress(0);
		setPan(RIVER_CENTER);
		orbit.reset();
	};
	function selectCityView(point?: RiverPan, zoom = 1, destination?: CityDestination) {
		explore?.();
		onStation?.(null);
		setSelection(null);
		setPlace("willis");
		setDragMode("pan");
		setExploreProgress(0);
		const [x, , z] = riverLandmarks.willis.target;
		if (point) void prepareCityDestination(point, zoom);
		setPan(point ? [point[0] - x, point[1] - z] : RIVER_CENTER);
		orbit.setView?.({ ...WILLIS_ORBIT_DEFAULT, zoom });
		setCityFlight(({ id }) => ({ id: id + 1, destination }));
	}
	function selectDestination(destination: CityDestination) {
		if (destination.name === "Downtown") selectCityView(undefined, 1, destination);
		else selectCityView(destination.point, CITY_DESCENT_ZOOM, destination);
	}
	function exploreFromRoute(right = 0, forward = 0) {
		setExploreProgress(guideProgress);
		if (guideProgress > .02) {
			const guide = { ...guidedPosition(guideProgress), progress: guideProgress, orbitOrigin: WILLIS_ORBIT_DEFAULT };
			setPan(moveRiverPan(WILLIS_ORBIT_DEFAULT, target, RIVER_CENTER, right, forward, guide));
			orbit.reset();
		} else if (right || forward) {
			movePan(right, forward);
		}
		if (right || forward) setDragMode("pan");
		explore?.();
	}
	function selectStation(id: string) {
		const index = guidedStops.findIndex((station) => station.id === id);
		if (index >= 0) {
			setExploreProgress(index + 1);
			setPan(RIVER_CENTER);
			setPlace("willis");
			orbit.reset();
		} else if (guided) {
			exploreFromRoute();
		}
		setSelection({ kind: "station", id });
		explore?.();
		onStation?.(index >= 0 ? id : null);
	}
	function selectLandmark(value: typeof place) {
		if (guided) explore?.();
		setPlace(value);
		setSelection({ kind: "landmark" });
		resetView();
		const [x, , z] = riverLandmarks[value].target;
		const distance = ({ point }: typeof guidedStops[number]) => Math.hypot(point[0] - x, point[1] - z);
		const nearest = guidedStops.reduce((best, stop) => distance(stop) < distance(best) ? stop : best);
		onStation?.(nearest.id);
	}

	function selectDiscovery(discovery: AtlasDiscovery) {
		if (guided) explore?.();
		setSelection(null);
		setPlace("willis");
		setActiveDiscovery(discovery);
		const point = riverPointFromCoordinate(discovery.coordinate);
		const [x, , z] = riverLandmarks.willis.target;
		setPan([point[0] - x, point[1] - z]);
		orbit.setView?.({ ...WILLIS_ORBIT_DEFAULT, zoom: Math.max(discovery.minimumZoom, .04) });
		setSeenDiscoveries((seen) => (seen.includes(discovery.id) ? seen : [...seen, discovery.id]));
	}
	useEffect(() => {
		writeSeenDiscoveries(seenDiscoveries);
	}, [seenDiscoveries]);
	const panControl = !guided && renderer === "ready" && dragMode === "pan" ? movePan : undefined;
	const scalePan = (pan?: PanView): PanView | undefined => pan && ((right, forward) => {
		cityControls.current?.interrupt();
		const scale = Math.max(1, .45 / orbit.view.zoom);
		pan(right * scale, forward * scale);
	});
	const overview = !guided && orbit.view.zoom <= CITY_MIN_ZOOM * 2;
	const beyondRiverfront = !guided && (orbit.view.zoom < .2 || Math.hypot(...pan) > 2700);
	const atGuideStop = guided && Boolean(children);
	const { env, snow, simulated, sceneTime, liveWeather, season: resolvedSeason } = useMemo(() =>
		riverPreview(now, observation, time, weather, season), [now, observation, time, weather, season]);
		const discoveryChoices = useMemo(() => discoveriesForSeason(resolvedSeason), [resolvedSeason]);
	if (!active) return null;

	const visiblePlace = renderer === "fallback" ? "willis" : place;
	const heading = riverLandmarks[visiblePlace].name;
	const landmark = atlas.buildings.find((building) => building.name === riverLandmarks[visiblePlace].building)!;
	const note = landmarkNote(landmark.name);
	const selectedStation = !guided && guidedStops.find((stop) => stop.id === exploreStation);
	const canResume = Boolean(selectedStation) || guideProgress > 0;
	const detailStation = selectedStation || guideStop;
	const ctaVisible = showCta ?? (Boolean(exploreStation) || (guided && guideProgress > .25));
	const weatherStatus = liveWeather.observedAt
		? `${liveWeather.status === "stale" ? "Last Midway report" : "Midway"} · ${liveWeather.description ?? "Conditions reported"} · ${chicagoTime.format(new Date(liveWeather.observedAt))}`
		: "Midway weather unavailable";
	const resetConditions = () => {
		setTime("live");
		setWeather("live");
		setSeason("auto");
	};

	const settings = renderer === "ready" ? (
		<div className="riverfront-settings">
			<label>Time
				<select aria-label="Time" value={typeof time === "number" ? "custom" : time} onChange={(event) => setTime(event.currentTarget.value as RiverTime)}>
					{typeof time === "number" ? <option value="custom" disabled>Custom hour</option> : null}
					<option value="live">Live time</option>
					<option value="dawn">Dawn</option>
					<option value="daylight">Daylight</option>
					<option value="dusk">Blue hour</option>
					<option value="night">Night</option>
				</select>
			</label>
			<label>Weather
				<select aria-label="Weather" value={weather} onChange={(event) => setWeather(event.currentTarget.value as RiverWeatherMode)}>
					<option value="live">Live weather</option>
					<option value="clear">Clear</option>
					<option value="partly-cloudy">Partly cloudy</option>
					<option value="overcast">Overcast</option>
					<option value="fog">Fog</option>
					<option value="rain">Rain</option>
					<option value="snow">Snow</option>
					<option value="storm">Storm</option>
				</select>
			</label>
		</div>
	) : null;
	const mapView = (
		<>
			<div className="riverfront-settings">
				<label>Landmark
					<select aria-label="Landmark" value={entry && !landmarkSelected ? "" : place} onChange={(event) => selectLandmark(event.currentTarget.value as typeof place)}>
						{entry ? <option value="" disabled>Choose landmark</option> : null}
						{landmarkKeys.map((key) => <option key={key} value={key}>{riverLandmarks[key].name}</option>)}
					</select>
				</label>
				<label>Drag
					<select aria-label="Drag" value={dragMode} onChange={(event) => {
						if (guided) exploreFromRoute();
						setDragMode(event.currentTarget.value as typeof dragMode);
					}}>
						<option value="pan">Pan</option>
						<option value="orbit">Orbit</option>
					</select>
				</label>
			</div>
			{entry && cityReady ? (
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
			<TowerOrbitControls {...orbit} reset={() => {
				if (entry) selectCityView();
				else resetView();
			}} pan={guided ? exploreFromRoute : scalePan(panControl)} alternatePan={panControl ? undefined : scalePan(movePan)}
				adjust={(yaw, pitch, zoom) => {
					if (guided) exploreFromRoute();
					else if (!yaw && !pitch && zoom && cityControls.current) {
						cityControls.current.zoom(zoom);
						return;
					} else cityControls.current?.interrupt();
					orbit.adjust(yaw, pitch, zoom);
				}}
				showLighting={visiblePlace === "willis" && !entry} />
		</>
	);
	const ctaToggle = (
		<label className="riverfront-rail-toggle">
			<input type="checkbox" checked={ctaVisible} onChange={(event) => setShowCta(event.currentTarget.checked)} />
			<span>CTA subway</span>
		</label>
	);
	return (
		<section className="willis-riverfront" aria-labelledby="willis-heading" data-renderer={renderer} data-entry={entry} data-guided={guided} data-guide-stop={guideStop?.id} data-guide-card={atGuideStop} data-time={time} data-weather={weather} data-season={resolvedSeason}>
			{renderer === "fallback" ? <IllustratedRiverfront orbit={orbit} close={close} /> :
				<div className="willis-vista riverfront-vista">
					<AtlasRiverfrontView orbit={orbit} env={env} place={place} landmarkSelected={landmarkSelected} close={entry && !guided && resume ? resume : close} status={(status) => {
							if (status === "ready") hasOpened.current = true;
							else if (entry) onFallback?.();
							setRenderer(status);
						}} entry={entry} autoZoom={entry && !hasOpened.current} onCityReady={entry ? () => setCityReady(true) : undefined} pan={pan} movePan={panControl} alternatePan={panControl ? undefined : movePan}
						cityFlight={cityFlight} cityControls={cityControls} selectDestination={entry ? selectDestination : undefined} setPan={setPan}
						discoveries={entry ? discoveryChoices : []}
						activeDiscovery={activeDiscovery}
						onSelectDiscovery={(discovery) => {
							if (discovery) selectDiscovery(discovery);
							else setActiveDiscovery(null);
						}}						showCta={ctaVisible} guided={guided} guideProgress={guideProgress}
						guideStops={entry ? guidedStops.map(({ id }) => id) : undefined}
						activeStop={guided ? guideStop?.id : exploreStation ?? undefined} selectStop={entry ? selectStation : undefined}
						selectOtherStop={entry ? () => {
							setSelection(null);
							onStation?.(null);
						} : undefined}
						exploreGuide={exploreGuide} exploreOnDrag={entry && guided ? exploreFromRoute : undefined}
						snow={snow} />
					{renderer === "ready" ? <a className="riverfront-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> : null}
				</div>}

			{entry && settings ? (
				<div className="riverfront-dock" aria-label="Map controls" role="group">
					<details className="riverfront-disclosure" name="atlas-map-tools" onKeyDown={closeDisclosure}>
						<summary aria-label="Conditions">Conditions{simulated ? <span className="riverfront-preview">Preview</span> : null}</summary>
						<div className="riverfront-popover">
							<p className="riverfront-condition-time">{chicagoTime.format(now)} in Chicago</p>
							<p className="riverfront-status">{weatherStatus}</p>
							{settings}
							<label className="riverfront-hour">
								<span>Preview hour <output>{chicagoTime.format(sceneTime)}</output></span>
								<input type="range" min={0} max={23} step={1}
									value={typeof time === "number" ? time : Number(chicagoHour.format(sceneTime))}
									aria-label="Preview hour" aria-valuetext={chicagoTime.format(sceneTime)}
									onChange={(event) => setTime(event.currentTarget.valueAsNumber)} />
							</label>
							<button type="button" className="riverfront-now" disabled={!simulated} onClick={resetConditions}>Back to now</button>
						</div>
					</details>
					<details className="riverfront-disclosure" name="atlas-map-tools" onKeyDown={closeDisclosure}>
						<summary>Map view</summary>
						<div className="riverfront-popover">{mapView}</div>
					</details>
					<AtlasSeasonControls value={season} onChange={(next) => setSeason(next)} />
					<button ref={guideTrigger} type="button" className="riverfront-details-toggle" onClick={() => setGuideOpen(true)}>Field guide {seenDiscoveries.length}/{atlasDiscoveries.length}</button>
					{ctaToggle}
					<button className="riverfront-city-extent" type="button" disabled={!cityReady}
						onClick={() => overview ? selectCityView() : selectCityView(cityOverviewCenter(), CITY_MIN_ZOOM)}>
						{overview ? "Downtown" : "All Chicago"}
					</button>
				</div>
			) : null}

			<AtlasDiscoveryPanel discovery={activeDiscovery} onClose={() => setActiveDiscovery(null)} />
			<AtlasDiscoveryGuide season={resolvedSeason} open={guideOpen} triggerRef={guideTrigger} onClose={() => setGuideOpen(false)} onSelect={(discovery) => { selectDiscovery(discovery); setGuideOpen(false); }} />
			<div className="willis-details">
				{entry ? (
					<>
						{atGuideStop || selectedStation ? (
							<>
								{detailStation ? <p className="riverfront-line" style={{ borderColor: detailStation.color }}>{detailStation.route === "blue" ? "Blue Line" : "Red Line"}</p> : null}
								<h2 id="willis-heading">{detailStation?.name ?? "The terminal"}</h2>
							</>
						) : landmarkSelected ? (
							<h2 id="willis-heading">{heading}</h2>
						) : <h1 id="willis-heading">{beyondRiverfront ? "Explore Chicago" : "Chicago riverfront"}</h1>}
						{guided ? <p id="atlas-riverfront-guide-help" className={atGuideStop && guideStop?.id !== "40070" ? "sr-only" : "riverfront-guide-help"}>
							{guideStop?.id === "40070" ? "Transfer to the Red Line at Jackson." : (
								<>
									<span className="riverfront-guide-pointer">Scroll to ride. Drag to explore.</span>
									<span className="riverfront-guide-touch">Swipe to ride. Use two fingers to explore.</span>
								</>
							)}
						</p> : null}
						{children}
						<div className="riverfront-entry-actions">
							{guided ? (
								!atGuideStop ? <button className="riverfront-projects" type="button" onClick={close}>Start ride <span aria-hidden="true">→</span></button> : null
							) : <button className="riverfront-projects" type="button" onClick={canResume ? resume : close}>{canResume ? "Resume ride" : "Start ride"} <span aria-hidden="true">→</span></button>}
							<button className="riverfront-simple" type="button" onClick={showSimple}>Simple view</button>
							{!atGuideStop ? <button type="button" className="riverfront-skip" onClick={skip}>Skip the ride</button> : null}
						</div>
						{selectedStation && stationDetails ? (
							<div className="ride-overlay riverfront-project-card" role="status" aria-live="polite">{stationDetails(selectedStation.id)}</div>
						) : null}
						{landmarkSelected ? (
							<>
								<p className="willis-feature">{landmark.feature}</p>
								{note ? <p className="willis-feature">{note}</p> : null}
							</>
						) : null}
					</>
				) : (
					<>
						<button className="tower-orbit-close" type="button" onClick={close}><span aria-hidden="true">←</span> Back to the ride</button>
						<h2 id="willis-heading">{heading}</h2>
					</>
				)}
				{!entry ? <p className="willis-feature">{landmark.feature}</p> : null}
				{note && !entry ? <p className="willis-feature">{note}</p> : null}
				{!entry ? (
					<>
						{settings}
						{renderer === "ready" ? mapView : <TowerOrbitControls {...orbit} reset={resetView} />}
						{renderer === "ready" ? ctaToggle : null}
						<p className="riverfront-status">{renderer === "fallback" ? "Illustrated waterfront" : renderer === "loading" ? "Loading riverfront…" : `${simulated ? "Preview · " : ""}${weatherStatus}`}</p>
					</>
				) : null}
			</div>
		</section>
	);
}
