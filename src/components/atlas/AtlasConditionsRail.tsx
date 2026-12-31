import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ComponentType, ReactNode } from "react";
import type { RiverSeason, RiverTime, RiverWeatherMode } from "@/lib/atlas-river-preview";

/**
 * The Atlas conditions rail: season, time, and weather as direct map controls.
 *
 * Each choice is one activation and reports its own state with aria-pressed,
 * so no environmental control lives behind a menu. The rail reads as a transit
 * line plate: one colored stub per group with the choices as stops along it,
 * the active stop filled. It scrolls horizontally on narrow viewports instead
 * of wrapping, so the map, the route strip, and the cards never shift when a
 * condition changes.
 */
const stroke = {
	fill: "none",
	stroke: "currentColor",
	strokeWidth: 1.9,
	strokeLinecap: "round",
	strokeLinejoin: "round",
} as const;

function Icon({ children }: { children: ReactNode }) {
	return (
		<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" {...stroke}>
			{children}
		</svg>
	);
}

// Authored for this rail: the shapes carry the group they belong to, and none
// of them is used as a standalone graphic anywhere else.
function SeasonStarIcon() {
	return <Icon><path d="M12 3.4l2.1 6.5 6.5 2.1-6.5 2.1L12 20.6l-2.1-6.5-6.5-2.1 6.5-2.1z" /></Icon>;
}

function BlossomIcon() {
	return (
		<Icon>
			<circle cx="12" cy="6.4" r="2.5" />
			<circle cx="17.8" cy="10.6" r="2.5" />
			<circle cx="15.2" cy="17.4" r="2.5" />
			<circle cx="8.8" cy="17.4" r="2.5" />
			<circle cx="6.2" cy="10.6" r="2.5" />
			<circle cx="12" cy="12.4" r="1.5" />
		</Icon>
	);
}

function SummerLeafIcon() {
	return (
		<Icon>
			<path d="M5 19.2C5 12 9.4 7 19 6.6c.4 8.6-4 12.6-14 12.6z" />
			<path d="M5.4 18.8C9 15 12.2 11.4 17.6 7.6" />
		</Icon>
	);
}

function AutumnLeafIcon() {
	return (
		<Icon>
			<path d="M12 3.2v5.4" />
			<path d="M7.6 9.6C4.2 11 3 13.6 3 16.2c0 3 3 4.8 6.6 4.8 3.4 0 6.2-1.6 7.6-4.2 1.2-2.2.6-5-1.6-6.4a4.4 4.4 0 0 0-4.4-.6z" />
			<path d="M9.6 12.4c1.6 1 3 2.6 4 4.8M13.4 11.6c.4 2 .2 3.8-.6 5.6" />
		</Icon>
	);
}

function SnowflakeIcon() {
	return (
		<Icon>
			<path d="M12 2.8v18.4M3.8 7.4l16.4 9.2M20.2 7.4 3.8 16.6" />
			<path d="M12 6.2l1.8-1.8M12 6.2l-1.8-1.8M12 17.8l1.8 1.8M12 17.8l-1.8 1.8" />
		</Icon>
	);
}

function LiveSignalIcon() {
	return (
		<Icon>
			<circle cx="12" cy="13.4" r="1.9" />
			<path d="M8.2 9.8a4.8 4.8 0 0 0 0 7.2M15.8 9.8a4.8 4.8 0 0 1 0 7.2" />
			<path d="M5.4 7a8.6 8.6 0 0 0 0 12.8M18.6 7a8.6 8.6 0 0 1 0 12.8" />
		</Icon>
	);
}

function SunIcon() {
	return (
		<Icon>
			<circle cx="12" cy="12" r="4.1" />
			<path d="M12 2.6v2.4M12 19v2.4M4.4 12H2M22 12h-2.4M6.3 6.3 4.6 4.6M19.4 19.4l-1.7-1.7M17.7 6.3l1.7-1.7M4.6 19.4l1.7-1.7" />
		</Icon>
	);
}

function SunriseIcon() {
	return (
		<Icon>
			<path d="M12 3v3.4M6.6 6.6 8 8M17.4 6.6 16 8M3.4 15.6h2.6M18 15.6h2.6" />
			<path d="M7.4 15.8a4.6 4.6 0 0 1 9.2 0z" />
			<path d="M3 19.6h18" />
		</Icon>
	);
}

function SunsetIcon() {
	return (
		<Icon>
			<path d="M12 9.4V6M6.6 6.6 8 8M17.4 6.6 16 8M3.4 13.4h2.6M18 13.4h2.6" />
			<path d="M7.4 13.2a4.6 4.6 0 0 1 9.2 0z" />
			<path d="M3 18.4h18" />
		</Icon>
	);
}

function MoonIcon() {
	return <Icon><path d="M20.4 14.8A8.8 8.8 0 0 1 9.2 3.6a8.2 8.2 0 1 0 11.2 11.2z" /></Icon>;
}

const CLOUD = "M17.6 18.4H7.2a4.3 4.3 0 0 1-.5-8.6 5.7 5.7 0 0 1 10.9-1.1 3.7 3.7 0 0 1 .2 9.7z";

function CloudyIcon() {
	return <Icon><path d={CLOUD} /></Icon>;
}

function FogIcon() {
	return (
		<Icon>
			<path d="M16.8 12.6H7.6a3.4 3.4 0 0 1-.4-6.8 4.5 4.5 0 0 1 8.6-.9 3 3 0 0 1 .2 7.7z" />
			<path d="M4.4 17.4h15.2M6.6 20.6h10.8" />
		</Icon>
	);
}

function RainIcon() {
	return (
		<Icon>
			<path d={CLOUD} />
			<path d="M8.4 20.6 7 22.6M12.6 20.6l-1.4 2M16.8 20.6l-1.4 2" />
		</Icon>
	);
}

function SnowIcon() {
	return (
		<Icon>
			<path d={CLOUD} />
			<path d="M8.2 20.4v2M7.2 21.4h2M12.8 20.4v2M11.8 21.4h2M17.4 20.4v2M16.4 21.4h2" />
		</Icon>
	);
}

function StormIcon() {
	return (
		<Icon>
			<path d={CLOUD} />
			<path d="M13.2 18.4 9.6 22.6h3.2l-1.2 2.6" />
		</Icon>
	);
}

type Choice<T> = { value: T; label: string; Icon: ComponentType };

const seasonChoices: Choice<RiverSeason>[] = [
	{ value: "auto", label: "Current", Icon: SeasonStarIcon },
	{ value: "spring", label: "Spring", Icon: BlossomIcon },
	{ value: "summer", label: "Summer", Icon: SummerLeafIcon },
	{ value: "autumn", label: "Autumn", Icon: AutumnLeafIcon },
	{ value: "winter", label: "Winter", Icon: SnowflakeIcon },
];

const timeChoices: Choice<RiverTime>[] = [
	{ value: "live", label: "Live", Icon: LiveSignalIcon },
	{ value: "dawn", label: "Dawn", Icon: SunriseIcon },
	{ value: "daylight", label: "Day", Icon: SunIcon },
	{ value: "dusk", label: "Dusk", Icon: SunsetIcon },
	{ value: "night", label: "Night", Icon: MoonIcon },
];

const weatherChoices: Choice<RiverWeatherMode>[] = [
	{ value: "live", label: "Live", Icon: LiveSignalIcon },
	{ value: "clear", label: "Clear", Icon: SunIcon },
	{ value: "partly-cloudy", label: "Cloudy", Icon: CloudyIcon },
	{ value: "overcast", label: "Overcast", Icon: CloudyIcon },
	{ value: "fog", label: "Fog", Icon: FogIcon },
	{ value: "rain", label: "Rain", Icon: RainIcon },
	{ value: "snow", label: "Snow", Icon: SnowIcon },
	{ value: "storm", label: "Storm", Icon: StormIcon },
];

function ConditionGroup<T extends string | number>({ label, line, choices, value, onSelect }: {
	label: string;
	line: string;
	choices: Choice<T>[];
	value: T;
	onSelect: (value: T) => void;
}) {
	return (
		<div className="atlas-rail-group" role="group" aria-label={label} data-group={label.toLowerCase()} style={{ "--atlas-line": line } as CSSProperties}>
			<span className="atlas-rail-label" aria-hidden="true">{label}</span>
			<div className="atlas-rail-choices">
				{choices.map(({ value: choice, label: choiceLabel, Icon }) => (
					<button key={choice} type="button" className="atlas-rail-chip" data-condition={choice}
						aria-pressed={value === choice} aria-label={`${label}: ${choiceLabel}`}
					onClick={() => onSelect(choice as T)}>
						<Icon />
						<span className="atlas-rail-chip-label">{choiceLabel}</span>
					</button>
				))}
			</div>
		</div>
	);
}

/**
 * Season, time, and weather in one rail. Time keeps its live wall-clock hour
 * when the preview slider is in use, so a custom hour reads as no chip active
 * instead of falsely claiming a named time of day.
 */
export default function AtlasConditionsRail({
	season, time, weather, simulated, onSeason, onTime, onWeather, onNow,
}: {
	season: RiverSeason;
	time: RiverTime;
	weather: RiverWeatherMode;
	simulated: boolean;
	onSeason: (season: RiverSeason) => void;
	onTime: (time: RiverTime) => void;
	onWeather: (weather: RiverWeatherMode) => void;
	onNow: () => void;
}) {
	const rail = useRef<HTMLDivElement>(null);
	const [hasMore, setHasMore] = useState(false);
	const [hasPrevious, setHasPrevious] = useState(false);
	useEffect(() => {
		const element = rail.current;
		if (!element) return;
		const update = () => {
			setHasPrevious(element.scrollLeft > 1);
			setHasMore(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
		};
		update();
		element.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update);
		return () => {
			element.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
		};
	}, []);
	return (
		<div className="atlas-conditions-wrap">
			{hasPrevious ? <button type="button" className="atlas-conditions-prev" aria-label="Show earlier conditions"
				onClick={() => rail.current?.scrollTo({ left: 0 })}>‹</button> : null}
			<div className="atlas-conditions" ref={rail} role="group" aria-label="Atlas conditions">
				<ConditionGroup label="Season" line="var(--flag-red)" choices={seasonChoices} value={season} onSelect={onSeason} />
				<ConditionGroup label="Time" line="var(--signal)" choices={timeChoices} value={time} onSelect={onTime} />
				<ConditionGroup label="Weather" line="var(--flag-blue)" choices={weatherChoices} value={weather} onSelect={onWeather} />
				<button type="button" className="atlas-rail-now" disabled={!simulated} onClick={onNow}
					aria-label="Back to live conditions">
					<LiveSignalIcon />
					<span className="atlas-rail-chip-label">Now</span>
				</button>
			</div>
			{hasMore ? <button type="button" className="atlas-conditions-next" aria-label="Show more conditions"
				onClick={() => rail.current?.scrollBy({ left: Math.round(rail.current.clientWidth * 0.8) })}>›</button> : null}
		</div>
	);
}
