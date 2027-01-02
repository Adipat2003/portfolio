import type { CSSProperties, ComponentType, ReactNode } from "react";
import type { RiverSeason, RiverTime, RiverWeatherMode } from "@/lib/atlas-river-preview";

/**
 * The Atlas conditions rail: time and weather as direct map controls.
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

const seasonChoices: Choice<RiverSeason>[] = [
	{ value: "auto", label: "Auto", Icon: LiveSignalIcon },
	{ value: "spring", label: "Spring", Icon: CloudyIcon },
	{ value: "summer", label: "Summer", Icon: SunIcon },
	{ value: "autumn", label: "Autumn", Icon: SunIcon },
	{ value: "winter", label: "Winter", Icon: SnowIcon },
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

const chicagoHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" });
const hourLabel = (hour: number) => `${String(hour % 12 || 12).padStart(2, "0")}:00 ${hour < 12 ? "AM" : "PM"}`;

function ClockSelector({ time, onTime }: { time: RiverTime; onTime: (time: RiverTime) => void }) {
	const hour = typeof time === "number" ? Math.max(0, Math.min(23, Math.round(time))) :
		time === "dawn" ? 6 : time === "dusk" ? 18 : time === "night" ? 23 : time === "live" ? Number(chicagoHour.format(new Date())) : 12;
	const angle = hour / 24 * 360;
	return (
		<div className="atlas-clock" role="group" aria-label="Time of day">
			<div className="atlas-clock-face" aria-hidden="true" style={{ "--clock-angle": `${angle}deg` } as CSSProperties}>
				<span className="atlas-clock-sun">☼</span><span className="atlas-clock-moon">☾</span><span className="atlas-clock-hand" />
			</div>
			<label className="atlas-clock-control">
				<span>{time === "live" ? "Live in Chicago" : hourLabel(hour)}</span>
				<input type="range" min="0" max="23" step="1" value={hour} aria-label="Choose hour in Chicago"
					aria-valuetext={hourLabel(hour)} onChange={(event) => onTime(Number(event.currentTarget.value))} />
			</label>
			<button type="button" className="atlas-rail-chip atlas-clock-live" aria-pressed={time === "live"}
				aria-label="Time: Live" onClick={() => onTime("live")}><LiveSignalIcon /><span>Live</span></button>
		</div>
	);
}

/**
 * Time and weather in one rail. Time keeps its live wall-clock hour
 * when the preview slider is in use, so a custom hour reads as no chip active
 * instead of falsely claiming a named time of day.
 */
export default function AtlasConditionsRail({
	time, weather, season = "auto", simulated, onTime, onWeather, onSeason, onNow,
}: {
	time: RiverTime;
	weather: RiverWeatherMode;
	season?: RiverSeason;
	simulated: boolean;
	onTime: (time: RiverTime) => void;
	onWeather: (weather: RiverWeatherMode) => void;
	onSeason?: (season: RiverSeason) => void;
	onNow: () => void;
}) {
	return (
		<div className="atlas-conditions" role="group" aria-label="Atlas conditions">
			<div className="atlas-rail-group atlas-time-group" role="group" aria-label="Time of day" style={{ "--atlas-line": "var(--signal)" } as CSSProperties}>
				<span className="atlas-rail-label" aria-hidden="true">Time</span>
				<div className="atlas-clock-choices"><ClockSelector time={time} onTime={onTime} /></div>
			</div>
			<ConditionGroup label="Weather" line="var(--flag-blue)" choices={weatherChoices} value={weather} onSelect={onWeather} />
			{onSeason ? <ConditionGroup label="Season" line="#698357" choices={seasonChoices} value={season} onSelect={onSeason} /> : null}
			<button type="button" className="atlas-rail-now" disabled={!simulated} onClick={onNow}
				aria-label="Back to live conditions">
				<LiveSignalIcon />
				<span className="atlas-rail-chip-label">Now</span>
			</button>
		</div>
	);
}
