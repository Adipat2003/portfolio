"use client";

import { useEffect, useState } from "react";

/**
 * Live CTA arrivals from the server-side proxy. The browser only sees
 * normalized station/arrival data; the CTA key stays in the Node service.
 *
 * Shared by the terminal's Loop selector and the geographic map's selected
 * station. Predictions retain their direction and source status flags.
 */

const SERVICE_URL = process.env.NEXT_PUBLIC_SERVICE_URL ?? "";

type Station = { id: string; name: string };
type Arrival = {
	line: string;
	destination: string;
	direction: string;
	minutes: number;
	isApproaching: boolean;
	isDelayed: boolean;
	isScheduled: boolean;
};
type TransitResponse = {
	available?: boolean;
	station?: string;
	station_id?: string;
	stations?: Station[];
	arrivals?: Arrival[];
	as_of?: string;
	reason?: string;
};
type UnavailableReason = "not-configured" | "upstream" | "network";
type BoardState = {
	kind: "loading" | "available" | "empty" | "unavailable";
	station: string;
	stationId: string;
	stations: Station[];
	arrivals: Arrival[];
	asOf: string;
	checkedAt: string;
	reason: UnavailableReason | null;
};

const LINE_NAMES: Record<string, string> = {
	red: "Red", blue: "Blue", brn: "Brown", g: "Green",
	org: "Orange", p: "Purple", pink: "Pink", pnk: "Pink", y: "Yellow",
};
const DEFAULT_STATION = "40380";
const STATIONS: Station[] = [
	{ id: "40380", name: "Clark/Lake" },
	{ id: "40260", name: "State/Lake" },
	{ id: "40730", name: "Washington/Wells" },
	{ id: "40040", name: "Quincy/Wells" },
];

function clockOf(iso: string): string {
	try {
		if (!iso || !Number.isFinite(Date.parse(iso))) return "";
		return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
	} catch {
		return "";
	}
}

function unavailableReason(reason: unknown): UnavailableReason {
	if (typeof reason === "string" && /not configured/i.test(reason)) return "not-configured";
	return "upstream";
}

export default function CtaLive({ stationId, showStations = true }: { stationId?: string; showStations?: boolean }) {
	const [localStation, setSelectedStation] = useState(DEFAULT_STATION);
	const [retryCount, setRetryCount] = useState(0);
	const selectedStation = stationId ?? localStation;
	const [state, setState] = useState<BoardState>({
		kind: "loading",
		station: "Clark/Lake",
		stationId: DEFAULT_STATION,
		stations: STATIONS,
		arrivals: [],
		asOf: "",
		checkedAt: "",
		reason: null,
	});

	useEffect(() => {
		if (!SERVICE_URL) return;
		let cancelled = false;
		let timer = 0;
		const controller = new AbortController();

		async function poll() {
			try {
				const res = await fetch(`${SERVICE_URL}/transit?station=${encodeURIComponent(selectedStation)}`, {
					signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
				});
				if (!res.ok) throw new Error(`transit service ${res.status}`);
				const data = (await res.json()) as TransitResponse;
				if (cancelled) return;
				const stations = Array.isArray(data.stations) && data.stations.length ? data.stations : STATIONS;
				const station = String(data.station ?? stations.find((entry) => entry.id === selectedStation)?.name ?? "Selected station");
				const arrivals = data.available === true && Array.isArray(data.arrivals)
					? data.arrivals.slice(0, 3)
					: [];
				const asOf = clockOf(String(data.as_of ?? ""));
				const kind = data.available !== true ? "unavailable" : arrivals.length > 0 ? "available" : "empty";
				setState({
					kind,
					station,
					stationId: String(data.station_id ?? selectedStation),
					stations,
					arrivals,
					asOf,
					checkedAt: clockOf(new Date().toISOString()),
					reason: kind === "unavailable" ? unavailableReason(data.reason) : null,
				});
			} catch {
				if (!cancelled) {
					setState((current) => ({
						...current,
						kind: "unavailable",
						stationId: selectedStation,
						arrivals: [],
						asOf: "",
						checkedAt: clockOf(new Date().toISOString()),
						reason: "network",
					}));
				}
			} finally {
				if (!cancelled) {
					timer = window.setTimeout(poll, 60_000);
				}
			}
		}

		setState((current) => ({
			...current, kind: "loading", stationId: selectedStation,
			station: current.stations.find((entry) => entry.id === selectedStation)?.name ?? "Selected station",
			arrivals: [], asOf: "", checkedAt: "", reason: null,
		}));
		poll();
		return () => {
			cancelled = true;
			controller.abort();
			window.clearTimeout(timer);
		};
	}, [selectedStation, retryCount]);

	if (!SERVICE_URL) {
		return (
			<div className="transit-board" aria-label={showStations ? "CTA Loop station arrivals" : "CTA station arrivals"} data-state="unavailable" data-station={selectedStation}>
				<div className="transit-board-heading">
					<div>
						<span className="transit-eyebrow">{showStations ? "Loop service" : "Station arrivals"}</span>
						<h3>{STATIONS.find((station) => station.id === selectedStation)?.name ?? "Selected station"}</h3>
					</div>
					<span className="transit-status transit-status-unavailable"><span aria-hidden="true" />Offline</span>
				</div>
				<div className="transit-empty" role="status" aria-live="polite">
					<p>Live CTA arrivals are not configured for this build. {showStations ? "The project ride" : "The network map"} still works.</p>
					<small>Check current arrivals at the CTA Train Tracker.</small>
					<a href="https://www.transitchicago.com/tracker/" target="_blank" rel="noreferrer">CTA Train Tracker</a>
				</div>
				<div className="transit-board-footer"><span>Live arrivals unavailable</span><span className="cta-credit">CTA Train Tracker data</span></div>
			</div>
		);
	}

	const message = state.kind === "loading"
		? "Checking this station…"
		: state.kind === "unavailable"
			? state.reason === "not-configured"
				? `Live arrivals are not configured for this service. ${showStations ? "The project ride" : "The network map"} still works.`
				: state.reason === "upstream"
					? `CTA could not provide live arrivals for this station. ${showStations ? "The project ride" : "The network map"} still works.`
					: `The live arrival service could not be reached. ${showStations ? "The project ride" : "The network map"} still works.`
			: "No upcoming arrivals are reported for this station.";

	return (
		<div className="transit-board" aria-label={showStations ? "CTA Loop station arrivals" : "CTA station arrivals"} data-state={state.kind} data-station={state.stationId} aria-busy={state.kind === "loading"}>
			<div className="transit-board-heading">
				<div>
					<span className="transit-eyebrow">{showStations ? "Loop service" : "Station arrivals"}</span>
					<h3>{state.station}</h3>
				</div>
				<span className={`transit-status transit-status-${state.kind}`}>
					<span aria-hidden="true" />
					{state.kind === "available"
						? state.arrivals.every((arrival) => arrival.isScheduled) ? "Scheduled" : "Live"
						: state.kind === "loading" ? "Updating" : state.kind === "empty" ? "No arrivals" : "Offline"}
				</span>
			</div>
			{showStations && state.stations.length > 1 ? (
				<div className="transit-stations" role="group" aria-label="Choose a Loop station">
					{state.stations.map((station) => (
						<button
							key={station.id}
							type="button"
							aria-pressed={selectedStation === station.id}
							onClick={() => setSelectedStation(station.id)}
						>
							{station.name}
						</button>
					))}
				</div>
			) : null}
			{state.kind === "available" ? (
				<div className="transit-arrivals" role="list" aria-label={`Next trains at ${state.station}`}>
					{state.arrivals.map((arrival, index) => {
						const note = [
							arrival.isScheduled ? "Scheduled" : "Predicted",
							arrival.isDelayed ? "Delay flagged" : "",
							arrival.isApproaching ? "Approaching" : "",
						].filter(Boolean).join(" · ");
						return (
							<div className="transit-arrival" role="listitem" key={`${arrival.line}-${arrival.destination}-${index}`}>
								<b className={`cta-line cta-${arrival.line}`}>{LINE_NAMES[arrival.line] ?? arrival.line.toUpperCase()}</b>
								<div className="transit-arrival-route">
									<strong>{arrival.destination}</strong>
									<span>{arrival.direction || note}</span>
								</div>
								<div className="transit-arrival-time">
									<span className={`${arrival.isDelayed ? "is-delayed " : ""}${arrival.isDelayed || arrival.isScheduled ? "arrival-quality" : ""}`}>{note}</span>
									<b>{arrival.isApproaching || arrival.minutes <= 0 ? "Due" : `${arrival.minutes} min`}</b>
								</div>
							</div>
						);
					})}
				</div>
			) : (
				<div className="transit-empty" role="status" aria-live="polite">
					<p>{message}</p>
					{state.kind === "unavailable" && state.checkedAt ? <small>Checked at {state.checkedAt} CT</small> : state.asOf ? <small>Checked at {state.asOf} CT</small> : null}
					{state.kind === "unavailable" ? <button type="button" className="transit-retry" onClick={() => setRetryCount((count) => count + 1)}>Retry live arrivals</button> : null}
				</div>
			)}
			<noscript><p className="transit-empty">Live arrivals need JavaScript to refresh. Check the <a href="https://www.transitchicago.com/tracker/" target="_blank" rel="noreferrer">CTA Train Tracker</a>.</p></noscript>
			<div className="transit-board-footer">
				{state.asOf ? <span>Updated at {state.asOf} CT</span> : state.kind !== "unavailable" ? <span>Predictions can change</span> : null}
				<span className="cta-credit">CTA Train Tracker data</span>
			</div>
		</div>
	);
}
