"use client";

import { atlas, landmarkNote, projectBySlug } from "@/content/load";
import { WELLS_STREET_BRIDGE, JACKSON_TRANSFER, SCHEMATIC_NOTE } from "@/content/atlas-walkthrough";
import type { ChapterRoute, ChapterStop } from "@/lib/atlas-guided-route";

/** The art export names a file after its building: spaces and parens to hyphens. */
function artFile(building: string) {
	return `/portfolio/art/${building.toLowerCase().replaceAll(/[()]/g, "").replaceAll(/\s+/g, "-")}.svg`;
}

function captionFor(building: string) {
	return landmarkNote(building) ?? atlas.buildings.find((item) => item.name === building)?.feature ?? "";
}

/**
 * One station panel, centered near the bottom: the line badge, the stop
 * heading, the main artifact or illustration, and the existing project lead or
 * landmark caption. A project stop links its Dispatch detail page and folds
 * its evidence into a Project details disclosure with sourcing intact.
 */
export default function StationPanel({ stop, next, route, transfer, motion }: {
	stop: ChapterStop | null;
	next: ChapterStop | undefined;
	route: ChapterRoute;
	transfer: boolean;
	motion?: { from: ChapterStop; to: ChapterStop; lineName: string; fraction: number; transfer: boolean };
}) {
	if (!stop) {
		const movingTransfer = motion?.transfer ?? transfer;
		const fraction = Math.max(0, Math.min(1, motion?.fraction ?? 0));
		return (
			<aside className="station-panel is-moving" aria-label={movingTransfer ? "Walking transfer" : "Train in motion"} aria-live="off">
				<p className="station-line" style={{ ["--line-accent" as string]: motion?.to.color ?? next?.color ?? route.stops[0].color }}>
					<span className="station-line-badge" aria-hidden="true" />
					{movingTransfer ? "Walking transfer" : motion?.lineName ?? next?.lineName ?? route.name}
				</p>
				<p className="station-next">
					{movingTransfer ? <>{motion?.from.name ?? JACKSON_TRANSFER.from} <span aria-hidden="true">→</span> {motion?.to.name ?? JACKSON_TRANSFER.to}</> : next ? <>Next stop <b>{next.name}</b></> : "Scroll to ride."}
				</p>
				<div className={`station-progress${movingTransfer ? " is-transfer" : ""}`} role="progressbar" aria-label={movingTransfer ? "Walking transfer progress" : "Ride progress to next stop"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} style={{ ["--leg-progress" as string]: fraction }}>
					<span />
				</div>
			</aside>
		);
	}
	const project = stop.slug ? projectBySlug(stop.slug) : undefined;
	const building = stop.landmark ? atlas.buildings.find((item) => item.name === stop.landmark) : undefined;
	const bridge = stop.id === WELLS_STREET_BRIDGE.to;
	return (
		<aside className="station-panel" aria-live="polite" aria-label={`Station panel: ${stop.name}`}>
			<p className="station-line" style={{ ["--line-accent" as string]: stop.color }}>
				<span className="station-line-badge" aria-hidden="true" />
				{stop.lineName} <span className="station-chapter">· {route.title}</span>
			</p>
			<h2 className="station-heading">{stop.name}</h2>
			{building ? (
				<figure className="station-artifact">
					<img src={artFile(building.name)} alt={`Authored illustration of ${building.name}: ${building.feature}.`} loading="lazy"
					/>
					<figcaption>{building.name}: {captionFor(building.name)}</figcaption>
				</figure>
			) : null}
			{bridge ? (
				<figure className="station-artifact station-artifact-sign">
					<div className="platform-sign" role="img" aria-label="Authored elevated platform sign for the Wells Street Bridge crossing">
						<span className="platform-sign-line">Brown Line</span>
						<span className="platform-sign-stop">Wells St Bridge</span>
					</div>
					<figcaption>
						{WELLS_STREET_BRIDGE.caption}{" "}
						<a href={WELLS_STREET_BRIDGE.sourceUrl} target="_blank" rel="noreferrer">{WELLS_STREET_BRIDGE.source}</a>
					</figcaption>
				</figure>
			) : null}
			{project ? (
				<>
					<h3 className="station-project">
						<a href={`/portfolio/projects/${project.slug}/`}>{project.title}</a>
					</h3>
					<p className="station-feature">{project.summary}</p>
					{project.figures.length ? (
						<details className="station-details">
							<summary>Project details</summary>
							<ul className="station-evidence">
								{project.figures.map((figure) => (
									<li key={`${figure.value}-${figure.label}`}>
										<div className="station-evidence-heading">
											<b>{figure.value}</b>
											<span>{figure.kind}</span>
										</div>
										<p>{figure.label}</p>
										<small>Source: {figure.source}</small>
									</li>
								))}
							</ul>
						</details>
					) : null}
				</>
			) : null}
			{stop.id === JACKSON_TRANSFER.from ? <p className="station-note">{JACKSON_TRANSFER.label}</p> : null}
			{!stop.covered ? (
				<figure className="station-artifact station-schematic">
					<figcaption>{SCHEMATIC_NOTE}</figcaption>
					<ol aria-label={`${route.name} stations in travel order`} style={{ ["--line-accent" as string]: stop.color }}>
						{route.stops.filter((item) => !item.terminal).map((item) => (
							<li key={item.id} aria-current={stop.id === item.id ? "step" : undefined}>{item.name}</li>
						))}
					</ol>
				</figure>
			) : null}
			{stop.nearby?.length ? (
				<div className="station-nearby">
					<span className="station-nearby-label">Nearby</span>
					<ul>
						{stop.nearby.map((name) => (
							<li key={name}>
								{stop.id === "41450" || stop.id === "40040" ? <img src={artFile(name)} alt={`Authored illustration of ${name}`} loading="lazy" /> : null}
								<b>{name}</b><span>{captionFor(name)}</span>
							</li>
						))}
					</ul>
				</div>
			) : null}
		</aside>
	);
}
