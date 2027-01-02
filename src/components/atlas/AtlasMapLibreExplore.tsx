"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { FeatureCollection, LineString, Point as GeoPoint } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap, MapLayerMouseEvent } from "maplibre-gl";
import { ctaNetwork } from "@/content/load";
import { coordinateFromPoint, networkGeoJSON } from "@/content/geographic-map";
import { CITY_BUILDING_SOURCE_ID, cityBuildingLayer, cityBuildingSource } from "@/content/geographic-map";
import { coordinateFromRiverPoint } from "@/lib/atlas-geo";
import { normalizeOpenFreeMapShieldFilters } from "@/lib/atlas-openfreemap-style";
import { createCountyAerialPrefetcher } from "@/lib/atlas-county-aerial-prefetch";
import { guidedTrainMapData } from "@/lib/atlas-guided-train-map";
import { guidedPositionOn, type ChapterRoute } from "@/lib/atlas-guided-route";
import { drawTrainSprite, spriteImageName, spriteTint, TRAIN_SPRITE_PIXEL_RATIO } from "@/content/train-sprite";
import type { AtlasHighlight } from "@/content/atlas-highlights";
import type { AtlasDiscovery } from "@/content/atlas-discoveries";
import type { RailNetwork } from "@/content/cta-geometry";
import type { RiverSeason, RiverWeatherMode } from "@/lib/atlas-river-preview";
import highlightStyles from "./AtlasHighlightMarks.module.css";

type MapLibreMarkerConstructor = typeof import("maplibre-gl").Marker;
type MapLibreMarker = InstanceType<MapLibreMarkerConstructor>;

const IMAGE_SERVER = "https://gis.cookcountyil.gov/imagery/rest/services/CookOrtho2025/ImageServer/exportImage";
const COUNTY_TILE = `${IMAGE_SERVER}?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&transparent=true&f=image`;
const CITY_BOUNDS: [[number, number], [number, number]] = [[-87.71, 41.84], [-87.54, 41.93]];
const ROUTE_SOURCE = "atlas-cta-routes";
const STATION_SOURCE = "atlas-cta-stations";
const STATION_HIT_LAYER = "atlas-cta-station-hit-targets";
const HIGHLIGHT_SOURCE = "atlas-map-highlights";
const DISCOVERY_SOURCE = "atlas-map-discoveries";
const SELECTED_HIGHLIGHT_LAYER = "atlas-map-selected-place";
const BUILDINGS_LAYER = "atlas-building-extrusions";
const GUIDED_TRAIN_SOURCE = "atlas-guided-train";
const GUIDED_TRAIN_LAYER = "atlas-guided-train-cars";
const BASEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
const cameraOffset = (instance: MapLibreMap, interactive: boolean): [number, number] => interactive && instance.getContainer().clientWidth > 760 ? [-168, 0] : [0, 0];
const transitionDuration = (duration: number) => window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration;

export type AtlasMapLibreHandle = {
	fitCity: () => void;
	flyTo: (center: [number, number], zoom: number) => void;
	focusStation: (id: string) => void;
	zoomBy: (factor: number) => void;
	panBy: (x: number, y: number) => void;
};

type Props = {
	showCta: boolean;
	weather: RiverWeatherMode;
	season: RiverSeason;
	light: "day" | "twilight" | "night";
	activeStationId?: string | null;
	guideRoute?: ChapterRoute;
	guideProgress?: number;
	interactive?: boolean;
	highlights: readonly AtlasHighlight[];
	selectedHighlight: string | null;
	discoveries: readonly AtlasDiscovery[];
	showDiscoveries: boolean;
	onReady: () => void;
	onError: () => void;
	onSelectHighlight: (id: string) => void;
	onSelectStation: (id: string) => void;
	onSelectDiscovery: (discovery: AtlasDiscovery) => void;
};

const routeData = networkGeoJSON(ctaNetwork as unknown as RailNetwork, Object.fromEntries(ctaNetwork.routes.map((route) => [route.id, route.color])));

function highlightData(highlights: readonly AtlasHighlight[], selectedId: string | null): FeatureCollection<GeoPoint> {
	return {
		type: "FeatureCollection",
		features: highlights.map((highlight) => {
			const point = coordinateFromRiverPoint(highlight.anchor[0], highlight.anchor[1]);
			return {
				type: "Feature",
				properties: { id: highlight.id, category: highlight.category, name: highlight.name, selected: highlight.id === selectedId },
				geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
			};
		}),
	};
}

function discoveryData(discoveries: readonly AtlasDiscovery[]): FeatureCollection<GeoPoint> {
	return {
		type: "FeatureCollection",
		features: discoveries.map((discovery) => ({
			type: "Feature",
			properties: { id: discovery.id, title: discovery.title },
			geometry: { type: "Point", coordinates: [discovery.coordinate.longitude, discovery.coordinate.latitude] },
		})),
	};
}

function setVisible(map: MapLibreMap, id: string, visible: boolean) {
	if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
}

const AtlasMapLibreExplore = forwardRef<AtlasMapLibreHandle, Props>(function AtlasMapLibreExplore({ showCta, weather, season, light, activeStationId = null, guideRoute, guideProgress = 0, interactive = true, highlights, selectedHighlight, discoveries, showDiscoveries, onReady, onError, onSelectHighlight, onSelectStation, onSelectDiscovery }, ref) {
	const container = useRef<HTMLDivElement>(null);
	const map = useRef<MapLibreMap | null>(null);
	const selectionMarker = useRef<MapLibreMarker | null>(null);
	const markerConstructor = useRef<MapLibreMarkerConstructor | null>(null);
	const highlightsRef = useRef(highlights);
	const selectedHighlightRef = useRef(selectedHighlight);
	const discoveriesRef = useRef(discoveries);
	const showDiscoveriesRef = useRef(showDiscoveries);
	highlightsRef.current = highlights;
	selectedHighlightRef.current = selectedHighlight;
	discoveriesRef.current = discoveries;
	showDiscoveriesRef.current = showDiscoveries;
	const onReadyRef = useRef(onReady);
	const onErrorRef = useRef(onError);
	const onHighlightRef = useRef(onSelectHighlight);
	const onStationRef = useRef(onSelectStation);
	const onDiscoveryRef = useRef(onSelectDiscovery);
	const activeStationRef = useRef(activeStationId);
	const guideRef = useRef({ route: guideRoute, progress: guideProgress });
	const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	const syncSelectionMarker = (instance: MapLibreMap, Marker: MapLibreMarkerConstructor) => {
		selectionMarker.current?.remove();
		selectionMarker.current = null;
		const highlight = highlightsRef.current.find((entry) => entry.id === selectedHighlightRef.current);
		if (!highlight) return;
		const point = coordinateFromRiverPoint(highlight.anchor[0], highlight.anchor[1]);
		const element = document.createElement("span");
		element.className = highlightStyles.mapSelectionBeacon;
		element.setAttribute("aria-hidden", "true");
		selectionMarker.current = new Marker({ element, anchor: "center" })
			.setLngLat([point.longitude, point.latitude])
			.addTo(instance);
	};
	const syncCamera = (instance: MapLibreMap) => {
		const { route, progress } = guideRef.current;
		const duration = transitionDuration(520);
		if (route && progress > 0) {
			const [east, south] = guidedPositionOn(route, progress).point;
			const center = coordinateFromRiverPoint(east, south);
			instance.easeTo({ center: [center.longitude, center.latitude], zoom: 14.5, pitch: 0, bearing: 0, duration, essential: false });
			return;
		}
		const station = ctaNetwork.stations.find((entry) => entry.id === activeStationRef.current);
		if (station) {
			const center = coordinateFromPoint(station.point, ctaNetwork.projection);
			instance.easeTo({ center, zoom: 14.5, pitch: 0, bearing: 0, offset: cameraOffset(instance, interactive), duration, essential: false });
		}
	};
	const fitCity = () => {
		const compact = (container.current?.clientWidth ?? 1000) <= 760;
		map.current?.fitBounds(CITY_BOUNDS, { padding: compact ? { top: 138, right: 24, bottom: 250, left: 24 } : { top: 136, right: 48, bottom: 48, left: 48 }, maxZoom: 11.8, pitch: 0, bearing: 0, duration: transitionDuration(760) });
	};
	useImperativeHandle(ref, () => ({
		fitCity,
		flyTo(center, zoom) {
			if (map.current) map.current.flyTo({ center, zoom, pitch: 0, bearing: 0, offset: cameraOffset(map.current, interactive), duration: transitionDuration(920), essential: false });
		},
		focusStation(id) {
			const station = ctaNetwork.stations.find((entry) => entry.id === id);
			if (!station) return;
			const center = coordinateFromPoint(station.point, ctaNetwork.projection);
			if (map.current) map.current.flyTo({ center, zoom: 14.5, pitch: 0, bearing: 0, offset: cameraOffset(map.current, interactive), duration: transitionDuration(760), essential: false });
		},
		zoomBy(factor) {
			const instance = map.current;
			if (instance) instance.easeTo({ zoom: Math.max(8.5, Math.min(19, instance.getZoom() + Math.log2(factor))), duration: transitionDuration(320) });
		},
		panBy(x, y) {
			map.current?.panBy([x, y], { duration: transitionDuration(280) });
		},
	}));

	useEffect(() => { onReadyRef.current = onReady; onErrorRef.current = onError; onHighlightRef.current = onSelectHighlight; onStationRef.current = onSelectStation; onDiscoveryRef.current = onSelectDiscovery; activeStationRef.current = activeStationId; guideRef.current = { route: guideRoute, progress: guideProgress }; }, [activeStationId, guideRoute, guideProgress, onReady, onError, onSelectHighlight, onSelectStation, onSelectDiscovery]);

	useEffect(() => {
		if (!container.current) return;
		let alive = true;
		let instance: MapLibreMap | null = null;
		void import("maplibre-gl").then(({ Map, Marker, AttributionControl, setWorkerUrl }) => {
			if (!alive || !container.current) return;
			markerConstructor.current = Marker;
			setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
			instance = new Map({
				container: container.current,
				style: BASEMAP_STYLE,
				transformStyle: (_previous, next) => normalizeOpenFreeMapShieldFilters(next),
				center: [-87.6325, 41.8848],
				zoom: 10.5,
				pitch: 0,
				bearing: 0,
				maxPitch: 0,
				dragRotate: false,
				pitchWithRotate: false,
				minZoom: 8.5,
				maxZoom: 19,
				interactive,
				cancelPendingTileRequestsWhileZooming: true,
				attributionControl: false,
				cooperativeGestures: false,
			});
			map.current = instance;
			const countyAerialPrefetcher = createCountyAerialPrefetcher();
			instance.addControl(new AttributionControl({ compact: true }), "bottom-right");
			instance.on("error", () => { if (!instance?.isStyleLoaded()) onErrorRef.current(); });
			instance.on("load", () => {
				if (!instance) return;
				const baseLayers = instance.getStyle().layers;
				for (const layer of baseLayers) {
					if (layer.type === "fill" && /water/i.test(layer.id)) {
						instance.setPaintProperty(layer.id, "fill-color", "#b9d7df");
					} else if (layer.type === "fill") {
						instance.setPaintProperty(layer.id, "fill-opacity", 0.24);
					} else if (layer.type === "line") {
						instance.setPaintProperty(layer.id, "line-opacity", 0.24);
					}
				}
				const waterLayer = baseLayers.find((layer) => layer.type === "fill" && layer.id === "water")?.id;
				const labelLayer = baseLayers.find((layer) => layer.type === "symbol")?.id;
				instance.addSource("cook-county-2025", {
					type: "raster",
					tiles: [COUNTY_TILE],
					tileSize: 512,
					maxzoom: 19,
					attribution: '<a href="https://gis.cookcountyil.gov/imagery/rest/services/CookOrtho2025/ImageServer/info/iteminfo">Cook County 2025 aerial imagery</a>',
				});
				instance.addLayer({ id: "cook-county-2025", type: "raster", source: "cook-county-2025", minzoom: 8.5, paint: { "raster-opacity": 1, "raster-resampling": "linear", "raster-fade-duration": 0 } }, waterLayer ?? labelLayer);
				instance.on("moveend", () => {
					const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
					if (connection?.saveData || /^(slow-2g|2g)$/.test(connection?.effectiveType ?? "") || instance!.getZoom() < 11.5) return;
					const center = instance!.getCenter();
					countyAerialPrefetcher.prefetch(center.lng, center.lat, Math.min(19, instance!.getZoom() + 1));
				});

				instance.addSource(CITY_BUILDING_SOURCE_ID, cityBuildingSource());
				const buildings = cityBuildingLayer();
				buildings.id = BUILDINGS_LAYER;
				buildings.layout = { visibility: "visible" };
				buildings.paint = {
					...buildings.paint,
					"fill-extrusion-color": ["interpolate", ["linear"], ["zoom"], 13, "#89979a", 16, "#536b73"],
					"fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 13, 0.08, 14, 0.68, 16, 0.88],
					"fill-extrusion-vertical-gradient": true,
				};
				instance.addLayer(buildings, labelLayer);

				instance.addSource(ROUTE_SOURCE, { type: "geojson", data: routeData.routes as FeatureCollection<LineString> });
				instance.addLayer({
					id: "atlas-cta-routes", type: "line", source: ROUTE_SOURCE,
					layout: { visibility: showCta ? "visible" : "none", "line-cap": "round", "line-join": "round" },
					paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.1, 13, 2.8, 16, 4.2], "line-opacity": 0.92 },
				}, labelLayer);
				instance.addSource(STATION_SOURCE, { type: "geojson", data: routeData.stations as FeatureCollection<GeoPoint> });
				instance.addLayer({
					id: "atlas-cta-stations", type: "circle", source: STATION_SOURCE,
					layout: { visibility: showCta ? "visible" : "none" },
					paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 1.6, 13, 3.7], "circle-color": "#fffaf0", "circle-stroke-color": "#172834", "circle-stroke-width": 1.5 },
				}, labelLayer);
				instance.addLayer({
					id: "atlas-cta-selected-station", type: "circle", source: STATION_SOURCE,
					filter: ["==", ["get", "id"], activeStationRef.current ?? ""],
					layout: { visibility: showCta ? "visible" : "none" },
					paint: { "circle-radius": 6, "circle-color": "#f4a84d", "circle-stroke-color": "#172834", "circle-stroke-width": 1.5 },
				});
				instance.addLayer({
					id: STATION_HIT_LAYER, type: "circle", source: STATION_SOURCE,
					layout: { visibility: showCta ? "visible" : "none" },
					paint: { "circle-radius": 12, "circle-color": "#fffaf0", "circle-opacity": 0.01, "circle-stroke-width": 0 },
				});
				instance.addLayer({
					id: "atlas-cta-station-labels", type: "symbol", source: STATION_SOURCE,
					minzoom: 12.5, layout: { visibility: showCta ? "visible" : "none", "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10, "text-offset": [0, 1.1], "text-allow-overlap": false },
					paint: { "text-color": "#132430", "text-halo-color": "#fffaf0", "text-halo-width": 1.4 },
				});
				for (const color of new Set(ctaNetwork.routes.map((route) => route.color))) {
					const canvas = document.createElement("canvas");
					const context = canvas.getContext("2d");
					if (!context) continue;
					canvas.width = 48;
					canvas.height = 24;
					drawTrainSprite(context, color);
					instance.addImage(spriteImageName(color), context.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: TRAIN_SPRITE_PIXEL_RATIO });
				}
				instance.addSource(GUIDED_TRAIN_SOURCE, { type: "geojson", data: guidedTrainMapData(guideRef.current.route, guideRef.current.progress) });
				instance.addLayer({
					id: GUIDED_TRAIN_LAYER, type: "symbol", source: GUIDED_TRAIN_SOURCE,
					layout: {
						visibility: guideRef.current.route ? "visible" : "none",
						"icon-image": ["get", "sprite"], "icon-rotate": ["get", "bearing"],
						"icon-rotation-alignment": "map", "icon-size": 1.5, "icon-allow-overlap": true,
						"icon-ignore-placement": true,
					},
				}, labelLayer);
				instance.addSource(HIGHLIGHT_SOURCE, { type: "geojson", data: highlightData(highlights, selectedHighlight) });
				instance.addLayer({
					id: HIGHLIGHT_SOURCE, type: "circle", source: HIGHLIGHT_SOURCE, minzoom: 13.5,
					paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 13.5, 5, 16, 8], "circle-color": "#fff0c4", "circle-stroke-color": "#192d39", "circle-stroke-width": 1.5 },
				});
				instance.addLayer({
					id: SELECTED_HIGHLIGHT_LAYER, type: "circle", source: HIGHLIGHT_SOURCE,
					filter: ["==", ["get", "selected"], true],
					paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 13.5, 12, 16, 16], "circle-color": "#fffaf0", "circle-stroke-color": "#f4a84d", "circle-stroke-width": 3 },
				});
				instance.addLayer({
					id: "atlas-map-selected-place-center", type: "circle", source: HIGHLIGHT_SOURCE,
					filter: ["==", ["get", "selected"], true],
					paint: { "circle-radius": 5, "circle-color": "#f4a84d", "circle-stroke-color": "#172834", "circle-stroke-width": 1.5 },
				});
				instance.addLayer({
					id: "atlas-map-selected-place-label", type: "symbol", source: HIGHLIGHT_SOURCE,
					filter: ["==", ["get", "selected"], true],
					layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-offset": [1.55, 0], "text-anchor": "left", "text-max-width": 22, "text-allow-overlap": true, "text-ignore-placement": true },
					paint: { "text-color": "#172834", "text-halo-color": "#fffaf0", "text-halo-width": 2.5 },
				});
				instance.addSource(DISCOVERY_SOURCE, { type: "geojson", data: discoveryData(discoveriesRef.current) });
				instance.addLayer({
					id: DISCOVERY_SOURCE, type: "circle", source: DISCOVERY_SOURCE, minzoom: 11.5,
					layout: { visibility: showDiscoveriesRef.current ? "visible" : "none" },
					paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11.5, 4, 15, 7], "circle-color": "#f4c16b", "circle-stroke-color": "#101620", "circle-stroke-width": 2 },
				});
				instance.addLayer({
					id: "atlas-map-discovery-labels", type: "symbol", source: DISCOVERY_SOURCE, minzoom: 14,
					layout: { visibility: showDiscoveriesRef.current ? "visible" : "none", "text-field": ["get", "title"], "text-font": ["Noto Sans Regular"], "text-size": 11, "text-offset": [0, 1.2], "text-allow-overlap": false },
					paint: { "text-color": "#172834", "text-halo-color": "#fffaf0", "text-halo-width": 1.6 },
				});
				const selectStationFeature = (event: MapLayerMouseEvent) => {
					const id = event.features?.[0]?.properties?.id;
					if (typeof id === "string") onStationRef.current(id);
				};
				instance.on("click", STATION_HIT_LAYER, selectStationFeature);
				instance.on("click", "atlas-cta-station-labels", selectStationFeature);
				instance.on("click", "atlas-cta-routes", (event: MapLayerMouseEvent) => {
					if (!instance) return;
					// A point can hit both a station and its rail line. Preserve the
					// station feature selection instead of replacing it with the
					// nearest stop to the same click.
					if (instance.queryRenderedFeatures(event.point, { layers: ["atlas-cta-stations", STATION_HIT_LAYER, "atlas-cta-station-labels"] }).length > 0) return;
					const click = event.point;
					let nearest: { id: string; distance: number } | null = null;
					for (const station of ctaNetwork.stations) {
						const point = coordinateFromPoint(station.point, ctaNetwork.projection);
						const pixel = instance.project(point);
						const distance = Math.hypot(pixel.x - click.x, pixel.y - click.y);
						if (distance <= 24 && (!nearest || distance < nearest.distance)) nearest = { id: station.id, distance };
					}
					if (nearest) onStationRef.current(nearest.id);
				});
				instance.on("click", HIGHLIGHT_SOURCE, (event: MapLayerMouseEvent) => {
					const id = event.features?.[0]?.properties?.id;
					if (typeof id === "string") onHighlightRef.current(id);
				});
				instance.on("click", DISCOVERY_SOURCE, (event: MapLayerMouseEvent) => {
					const id = event.features?.[0]?.properties?.id;
					const discovery = typeof id === "string" ? discoveriesRef.current.find((entry) => entry.id === id) : undefined;
					if (discovery) onDiscoveryRef.current(discovery);
				});
				instance.on("mouseenter", "atlas-cta-stations", () => { if (instance) instance.getCanvas().style.cursor = "pointer"; });
				instance.on("mouseleave", "atlas-cta-stations", () => { if (instance) instance.getCanvas().style.cursor = ""; });
				instance.on("mouseenter", HIGHLIGHT_SOURCE, () => { if (instance) instance.getCanvas().style.cursor = "pointer"; });
				instance.on("mouseleave", HIGHLIGHT_SOURCE, () => { if (instance) instance.getCanvas().style.cursor = ""; });
				const compact = (container.current?.clientWidth ?? 1000) <= 760;
				instance.fitBounds(CITY_BOUNDS, { padding: compact ? { top: 138, right: 24, bottom: 250, left: 24 } : { top: 136, right: 48, bottom: 48, left: 48 }, maxZoom: 11.8, duration: 0 });
				syncCamera(instance);
				instance.getCanvas().setAttribute("aria-label", `${interactive ? "Interactive " : ""}aerial map of Chicago with 3D buildings and CTA rail routes`);
				syncSelectionMarker(instance, Marker);
				onReadyRef.current();
			});
		}).catch(() => { if (alive) onErrorRef.current(); });
		return () => {
			alive = false;
			selectionMarker.current?.remove();
			selectionMarker.current = null;
			markerConstructor.current = null;
			instance?.remove();
			map.current = null;
		};
	}, []);

	useEffect(() => {
		if (map.current?.getSource(HIGHLIGHT_SOURCE)) {
			(map.current.getSource(HIGHLIGHT_SOURCE) as GeoJSONSource).setData(highlightData(highlights, selectedHighlight));
		}
		if (map.current && markerConstructor.current) syncSelectionMarker(map.current, markerConstructor.current);
	}, [highlights, selectedHighlight]);
	useEffect(() => {
		const instance = map.current;
		if (!instance) return;
		const source = instance.getSource(DISCOVERY_SOURCE) as GeoJSONSource | undefined;
		source?.setData(discoveryData(discoveries));
		setVisible(instance, DISCOVERY_SOURCE, showDiscoveries);
		setVisible(instance, "atlas-map-discovery-labels", showDiscoveries);
	}, [discoveries, showDiscoveries]);
	useEffect(() => {
		if (!map.current) return;
		const trainSource = map.current.getSource(GUIDED_TRAIN_SOURCE) as GeoJSONSource | undefined;
		trainSource?.setData(guidedTrainMapData(guideRoute, guideProgress));
		setVisible(map.current, GUIDED_TRAIN_LAYER, Boolean(guideRoute));
				for (const layer of ["atlas-cta-routes", "atlas-cta-stations", "atlas-cta-selected-station", STATION_HIT_LAYER, "atlas-cta-station-labels"]) setVisible(map.current, layer, showCta);
	}, [showCta, guideRoute, guideProgress]);
	useEffect(() => {
		const instance = map.current;
		if (!instance) return;
		if (instance.getLayer("atlas-cta-stations")) {
			instance.setFilter("atlas-cta-selected-station", ["==", ["get", "id"], activeStationId ?? ""]);
		}
		syncCamera(instance);
	}, [activeStationId, guideRoute, guideProgress, interactive]);

	return <>
		<div className="atlas-maplibre-explore" ref={container} role="application" aria-label={interactive ? "Chicago aerial map" : "Guided Chicago aerial map"} />
		<div className="atlas-map-atmosphere" data-season={season} data-light={light} aria-hidden="true" />
		<div className="atlas-map-weather" data-weather={weather} aria-hidden="true" />
		<div className="atlas-maplibre-credit" role="note">
			<a href="https://gis.cookcountyil.gov/imagery/rest/services/CookOrtho2025/ImageServer/info/iteminfo" target="_blank" rel="noreferrer">Aerial source: Cook County 2025</a>
			<span>6 in imagery · coverage varies · OpenFreeMap labels</span>
			{guideRoute ? <span>Story train follows ride progress, not live CTA positions.</span> : null}
		</div>
	</>;
});

export default AtlasMapLibreExplore;
