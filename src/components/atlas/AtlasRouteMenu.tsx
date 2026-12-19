"use client";

import { useEffect, useMemo, useRef } from "react";
import { ctaMapLines, ctaMapViewBox } from "@/lib/atlas-river-cta";
import { CHAPTERS, FEATURED_CHAPTER, type ChapterId } from "@/content/atlas-walkthrough";
import { chapterRoute } from "@/lib/atlas-guided-route";

/**
 * The Route menu sheet: the featured ride plus the eight line chapters, the
 * shared network map with the active route strongest, and a footer that
 * switches mode or skips the ride. Escape closes it and returns focus to the
 * control that opened it.
 */
export default function AtlasRouteMenu({ open, chapter, mode, onSelect, onMode, onSkip, onClose, resumeLabel }: {
	open: boolean;
	chapter: ChapterId;
	mode: "guide" | "explore" | "choose";
	onSelect: (id: ChapterId) => void;
	onMode: () => void;
	onSkip: () => void;
	onClose: () => void;
	resumeLabel: string;
}) {
	const sheet = useRef<HTMLDivElement>(null);
	const active = chapterRoute(chapter);

	// The shared map: one trace per line, the active route strongest.
	const map = useMemo(() => ctaMapLines.map((line) => ({
		id: line.id,
		color: line.color,
		points: line.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
	})), []);
	const activeLines = useMemo(() => new Set(active.legs.map((leg) => leg.line)), [active]);

	useEffect(() => {
		if (!open) return;
		const opener = document.activeElement as HTMLElement | null;
		const sheetElement = sheet.current;
		sheetElement?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
		const trap = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				onClose();
				return;
			}
			if (event.key !== "Tab" || !sheetElement) return;
			const stops = Array.from(sheetElement.querySelectorAll<HTMLElement>("button, [href], summary, select, input"))
				.filter((element) => element.offsetParent !== null);
			if (!stops.length) return;
			const first = stops[0], last = stops[stops.length - 1];
			if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
			if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
		};
		document.addEventListener("keydown", trap, true);
		return () => {
			document.removeEventListener("keydown", trap, true);
			if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body || sheetElement?.contains(document.activeElement))) {
				opener.focus({ preventScroll: true });
			}
		};
	}, [open, onClose]);

	if (!open) return null;
	const entries = [FEATURED_CHAPTER, ...CHAPTERS];
	return (
		<div className="atlas-route-menu" role="dialog" aria-modal="false" aria-labelledby="atlas-route-menu-heading" ref={sheet}>
			<div className="atlas-route-menu-card">
				<div className="atlas-route-menu-head">
					<h2 id="atlas-route-menu-heading">Routes</h2>
					<button type="button" className="atlas-route-menu-close" onClick={onClose} aria-label="Close the route menu">Close</button>
				</div>
				<ul className="atlas-route-list">
					{entries.map((entry) => {
						const route = chapterRoute(entry.id);
						const selected = entry.id === chapter;
						return (
							<li key={entry.id}>
								<button type="button" className={`atlas-route-option${selected ? " is-active" : ""}`}
									aria-current={selected ? "true" : undefined}
									data-autofocus={selected ? "" : undefined}
									style={{ ["--line-accent" as string]: route.stops[0].color }}
									onClick={() => onSelect(entry.id)}>
									<b>{entry.name}</b>
									<span>{entry.title}</span>
									<small>{route.stops.length - 1} stops</small>
								</button>
							</li>
						);
					})}
				</ul>
				<div className="atlas-route-map" aria-hidden="true">
					<svg viewBox={ctaMapViewBox.join(" ")} role="presentation">
						{map.map((line) => (
							<polyline key={line.id} points={line.points} fill="none" stroke={line.color}
								className={`atlas-route-map-line${activeLines.has(line.id) ? " is-active" : ""}`} />
						))}
					</svg>
				</div>
				<div className="atlas-route-menu-footer">
					<button type="button" className="atlas-route-menu-mode" onClick={onMode}>
						{mode === "explore" ? resumeLabel : "Explore Chicago"}
					</button>
					<button type="button" className="atlas-route-menu-skip" onClick={onSkip}>Skip the ride</button>
				</div>
			</div>
		</div>
	);
}
