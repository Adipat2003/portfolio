/**
 * The walkthrough route model: one continuous route coordinate per chapter,
 * measured in cumulative metres along the CTA shape that serves the selected
 * stops. Every chapter (the featured ride and the eight line chapters) resolves
 * to the same structure, so the guide target, the train anchor and the car
 * headings share one coordinate. Project slugs and copy come from
 * content/atlas-walkthrough.ts; stop names, route colors and geometry come from
 * content/cta-network.json. A missing station, or a line that cannot connect its
 * designated stops, throws here at build time instead of shipping a chord.
 */

import network from "../../content/cta-network.json";
import { coordinateFromPoint } from "../content/geographic-map";
import { riverPoint, insideRiverScene } from "./atlas-river-cta";
import {
	CHAPTERS,
	CHAPTER_BY_ID,
	FEATURED_CHAPTER,
	type ChapterId,
	type ChapterSpec,
	type WalkthroughStop,
} from "../content/atlas-walkthrough";

type Point = readonly [east: number, south: number];
type Segment = { start: Point; end: Point; length: number; offset: number };

/** A projected point on a shape: the arrival distance and its offset from track. */
type Projected = { meter: number; gap: number; point: Point };

// A projected platform sits on the alignment; a wider gap means the wrong shape.
const MAX_TRACK_GAP = 250;
// Consecutive arrivals keep this much route between them.
const MIN_LEG = 25;

export const RAIL_CAR_LENGTH = 26;
const CAR_SPACING = RAIL_CAR_LENGTH + 2;
const HEADING_SAMPLE = RAIL_CAR_LENGTH * .35;

type ShapeTrack = { id: string; segments: Segment[]; total: number };

const lineTracks = new Map(network.routes.map((route) => {
	const tracks: ShapeTrack[] = route.shapes.map((shape) => {
		const points = shape.points.map((point) => riverPoint(...coordinateFromPoint(point, network.projection)));
		const segments: Segment[] = [];
		let total = 0;
		for (let i = 1; i < points.length; i += 1) {
			const start = points[i - 1], end = points[i];
			const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
			if (!length) continue;
			segments.push({ start, end, length, offset: total });
			total += length;
		}
		return { id: shape.id, segments, total };
	});
	return [route.id, { name: route.name, color: route.color, tracks }];
}));

const stationRecords = new Map(network.stations.map((station) => [station.id, station]));

function stationById(id: string) {
	const station = stationRecords.get(id);
	if (!station) throw new Error(`The walkthrough names no CTA station: ${id}`);
	return station;
}

function projectAgainst(segments: Segment[], point: Point): Projected[] {
	const found: Projected[] = [];
	for (const segment of segments) {
		const dx = segment.end[0] - segment.start[0], dz = segment.end[1] - segment.start[1];
		const along = ((point[0] - segment.start[0]) * dx + (point[1] - segment.start[1]) * dz) / (segment.length * segment.length);
		const t = Math.max(0, Math.min(1, along));
		const projected: Point = [segment.start[0] + t * dx, segment.start[1] + t * dz];
		found.push({
			meter: segment.offset + t * segment.length,
			gap: Math.hypot(point[0] - projected[0], point[1] - projected[1]),
			point: projected,
		});
	}
	return found.sort((a, b) => a.gap - b.gap);
}

/** Travel direction along a shape: a chapter may run either way along its line. */
type Direction = 1 | -1;

// A station can sit between the two legs of a doubled track, so the nearest
// projection alone can pick the wrong side; consider the closest few.
const CHAIN_CANDIDATES = 8;

/** The plausible projections of one station: closest first, on-track only. */
function projectCandidates(track: ShapeTrack, point: Point): Projected[] {
	return projectAgainst(track.segments, point)
		.filter((candidate) => candidate.gap <= MAX_TRACK_GAP)
		.slice(0, CHAIN_CANDIDATES);
}

/**
 * Walk the stations in travel order and keep the closest projections that stay
 * ahead of the last arrival, backtracking when the nearest one strands a later
 * station. This is the projection neighbourhood constraint: the path the
 * chapter actually rides, not the nearest segment per station.
 */
function chainOnTrack(track: ShapeTrack, points: Point[], direction: Direction): Projected[] | null {
	const options = points.map((point) => projectCandidates(track, point));
	if (options.some((list) => !list.length)) return null;
	const chain: Projected[] = [];
	const walk = (index: number, previous: number): boolean => {
		if (index === points.length) return true;
		for (const candidate of options[index]) {
			const ahead = direction === 1
				? candidate.meter >= previous + MIN_LEG
				: candidate.meter <= previous - MIN_LEG;
			if (!ahead) continue;
			chain.push(candidate);
			if (walk(index + 1, candidate.meter)) return true;
			chain.pop();
		}
		return false;
	};
	return walk(0, direction === 1 ? -Infinity : Infinity) ? [...chain] : null;
}

const gapOf = (chain: Projected[]) => chain.reduce((sum, stop) => sum + stop.gap, 0);

/**
 * Among the patterns that reach every designated stop, ride the most complete
 * one: it is the same shape the map overlay draws (the longest per line), so
 * the train and the drawn route never disagree, and a shorter variant is the
 * branch that does not serve the selected stops.
 */
function chooseTrack(lineId: string, points: Point[]) {
	const line = lineTracks.get(lineId);
	if (!line) throw new Error(`The walkthrough names no CTA line: ${lineId}`);
	const attempts = line.tracks.flatMap((track) =>
		([1, -1] as const).flatMap((direction) => {
			const chain = chainOnTrack(track, points, direction);
			return chain ? [{ track, chain, direction }] : [];
		}));
	if (attempts.length) {
		return attempts.reduce((best, attempt) =>
			(attempt.track.total > best.track.total ||
				(attempt.track.total === best.track.total && gapOf(attempt.chain) < gapOf(best.chain))
				? attempt : best));
	}
	// No pattern covers every stop inside the tolerance: ride the longest line
	// and let the release note name the missing geometry as a schematic leg.
	const longest = line.tracks.reduce((best, track) => (track.total > best.total ? track : best));
	const chain = chainOnTrack(longest, points, 1) ?? chainOnTrack(longest, points, -1);
	if (!chain) throw new Error(`No ${line.name} shape reaches ${points.length} designated stops`);
	const direction: Direction = chain[1] && chain[1].meter > chain[0].meter ? 1 : -1;
	return { track: longest, chain, direction, schematic: true };
}

export type ChapterStop = {
	index: number;
	id: string;
	/** Physical stop name from the checked-in CTA feed. */
	name: string;
	slug?: string;
	landmark?: string;
	nearby?: readonly string[];
	line: string;
	lineName: string;
	color: string;
	/** Display location: the station's own coordinates. */
	marker: Point;
	/** Arrival point: the projection onto the serving shape. */
	track: Point;
	/** Inside the authored riverfront scene: verified detailed 3D coverage. */
	covered: boolean;
	terminal?: boolean;
};

type Leg = {
	segments: Segment[];
	total: number;
	/** A walking transfer between two projected platforms. */
	transfer: boolean;
	line: string;
	color: string;
};

export type ChapterRoute = {
	id: ChapterId;
	name: string;
	title: string;
	direction: string;
	stops: ChapterStop[];
	/** Phase count including the terminal, matching the ride scroll model. */
	phases: number;
	legs: Leg[];
	approaches: { boardingMeter: number; leg: Leg }[];
	totalLength: number;
	stopIds: readonly string[];
};

/** The shape points between two arrivals, in travel order. */
function traceOnTrack(track: ShapeTrack, from: Projected, to: Projected): Point[] {
	const [low, high] = from.meter <= to.meter ? [from, to] : [to, from];
	const between = track.segments.filter((segment) => segment.offset > low.meter && segment.offset < high.meter)
		.map((segment) => segment.start);
	if (from.meter > to.meter) between.reverse();
	return [from.point, ...between, to.point];
}

function pointOnSegment(segment: Segment, meter: number): Point {
	const t = segment.length ? (meter - segment.offset) / segment.length : 0;
	return [segment.start[0] + (segment.end[0] - segment.start[0]) * t,
		segment.start[1] + (segment.end[1] - segment.start[1]) * t];
}

function pointOnLeg(leg: { segments: Segment[] }, meter: number): Point {
	const segment = leg.segments.find(({ offset, length }) => meter <= offset + length) ?? leg.segments.at(-1)!;
	return pointOnSegment(segment, meter);
}

function legFrom(points: Point[], line: string, color: string, transfer: boolean): Leg {
	const segments: Segment[] = [];
	let total = 0;
	for (let i = 1; i < points.length; i += 1) {
		const start = points[i - 1], end = points[i];
		const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
		segments.push({ start, end, length, offset: total });
		total += length;
	}
	return { segments, total, transfer, line, color };
}

function lineForStop(spec: ChapterSpec, station: { id: string; routes: string[] }): string {
	if (spec.id === "featured") {
		// The featured ride runs Blue into Red; the feed's own routes decide.
		return station.routes.includes("blue") ? "blue" : "red";
	}
	if (!station.routes.includes(spec.id)) {
		throw new Error(`CTA station ${station.id} does not serve the ${spec.name}`);
	}
	return spec.id;
}

function resolveChapter(spec: ChapterSpec): ChapterRoute {
	const planned = spec.stops.filter((stop): stop is WalkthroughStop => stop.id !== "terminal");
	const stops: ChapterStop[] = planned.map((plannedStop, index) => {
		const station = stationById(plannedStop.id);
		const line = lineForStop(spec, station);
		const served = lineTracks.get(line)!;
		const marker = riverPoint(station.lon, station.lat);
		return {
			index: index + 1,
			id: station.id,
			name: station.name,
			slug: plannedStop.slug,
			landmark: plannedStop.landmark,
			nearby: plannedStop.nearby,
			line,
			lineName: `${served.name} Line`,
			color: served.color,
			marker,
			track: marker,
			covered: insideRiverScene(marker),
		};
	});
	// Runs of one line, so each run projects onto its own best shape.
	const runs: { line: string; stops: ChapterStop[]; chain: Projected[]; track: ShapeTrack; direction: Direction }[] = [];
	for (let start = 0; start < stops.length; ) {
		const line = stops[start].line;
		let end = start;
		while (end + 1 < stops.length && stops[end + 1].line === line) end += 1;
		const run = stops.slice(start, end + 1);
		const { track, chain, direction } = chooseTrack(line, run.map((stop) => stop.marker));
		run.forEach((stop, offset) => { stop.track = chain[offset].point; });
		runs.push({ line, stops: run, chain, track, direction });
		start = end + 1;
	}
	const legs: Leg[] = [];
	const approaches: ChapterRoute["approaches"] = [];
	runs.forEach((run, index) => {
		const boarding = run.chain[0];
		const approachMeter = Math.max(0, Math.min(run.track.total, boarding.meter - run.direction * (CAR_SPACING + HEADING_SAMPLE)));
		const approach = { meter: approachMeter, gap: 0, point: pointOnLeg(run.track, approachMeter) };
		approaches.push({
			boardingMeter: legs.reduce((sum, leg) => sum + leg.total, 0),
			leg: legFrom(traceOnTrack(run.track, approach, boarding), run.line, run.stops[0].color, false),
		});
		for (let i = 1; i < run.chain.length; i += 1) {
			legs.push(legFrom(traceOnTrack(run.track, run.chain[i - 1], run.chain[i]), run.line, lineTracks.get(run.line)!.color, false));
		}
		const next = runs[index + 1];
		if (next) {
			// A line change is a walking transfer between the projected platforms.
			legs.push(legFrom([run.chain[run.chain.length - 1].point, next.chain[0].point], next.line, lineTracks.get(next.line)!.color, true));
		}
	});
	const last = stops[stops.length - 1];
	const terminal: ChapterStop = {
		index: stops.length + 1,
		id: "terminal",
		name: "The terminal",
		line: last.line,
		lineName: last.lineName,
		color: last.color,
		marker: last.marker,
		track: last.track,
		covered: last.covered,
		terminal: true,
	};
	// The terminal is a reading area at the last station, so its leg holds the
	// train there while the camera glides on to the footer.
	legs.push(legFrom([last.track, last.track], last.line, lineTracks.get(last.line)!.color, false));
	return {
		id: spec.id,
		name: spec.name,
		title: spec.title,
		direction: spec.direction,
		stops: [...stops, terminal],
		phases: stops.length + 1,
		legs,
		approaches,
		totalLength: legs.reduce((sum, leg) => sum + leg.total, 0),
		stopIds: stops.map((stop) => stop.id),
	};
}

const routes = new Map<ChapterId, ChapterRoute>();
export function chapterRoute(id: ChapterId): ChapterRoute {
	let route = routes.get(id);
	if (!route) {
		route = resolveChapter(CHAPTER_BY_ID[id]);
		routes.set(id, route);
	}
	return route;
}

export const featuredRoute: ChapterRoute = chapterRoute("featured");
export const chapterRoutes: readonly ChapterRoute[] = [featuredRoute, ...CHAPTERS.map((spec) => chapterRoute(spec.id))];

const clampPhase = (route: ChapterRoute, position: number) =>
	Math.min(route.stops.length, Math.max(1, Number.isNaN(position) ? 1 : position));

function legEnd(route: ChapterRoute, index: number): number {
	let sum = 0;
	for (let i = 0; i < index && i < route.legs.length; i += 1) sum += route.legs[i].total;
	return sum;
}

function pointAt(route: ChapterRoute, meter: number): Point {
	const target = Math.min(route.totalLength, Math.max(0, meter));
	let start = 0;
	for (const leg of route.legs) {
		const end = start + leg.total;
		const local = target - start;
		if (target > end && leg !== route.legs[route.legs.length - 1]) { start = end; continue; }
		return pointOnLeg(leg, local);
	}
	return route.legs[route.legs.length - 1].segments.at(-1)?.end ?? route.stops[0].track;
}

export type RidePosition = { point: Point; leg: number; fraction: number; meter: number; transfer: boolean };

/** Global route metres: the legs concatenate in travel order. */
function positionOn(route: ChapterRoute, position: number): RidePosition {
	const clamped = clampPhase(route, position);
	if (Number.isInteger(clamped)) {
		const stop = route.stops[clamped - 1];
		// Parked at a platform: the leg index points at the leg just travelled.
		return { point: stop.track, leg: Math.max(0, clamped - 2), fraction: 1, meter: legEnd(route, clamped - 1), transfer: false };
	}
	const index = Math.floor(clamped);
	const leg = route.legs[index - 1];
	const fraction = clamped - index;
	const meter = leg.total * fraction;
	return { point: pointAt(route, legEnd(route, index - 1) + meter), leg: index - 1, fraction, meter: legEnd(route, index - 1) + meter, transfer: leg.transfer };
}

export function guidedPositionOn(route: ChapterRoute, position: number) {
	return positionOn(route, position);
}

/** Keep the rear car on the serving track while the lead car is at the boarding stop. */
function carHeads(route: ChapterRoute, center: number): { point: Point; heading: number }[] {
	const { boardingMeter, leg } = route.approaches.findLast((approach) => approach.boardingMeter <= center)!;
	const at = (meter: number) => meter < boardingMeter
		? pointOnLeg(leg, Math.max(0, meter - boardingMeter + leg.total))
		: pointAt(route, meter);
	const end = route.legs.findIndex((candidate, index) => candidate.transfer && legEnd(route, index) >= center);
	const limit = end === -1 ? route.totalLength : legEnd(route, end);
	return [0, CAR_SPACING].map((offset) => {
		const meter = center - offset;
		const front = at(Math.min(limit, meter + HEADING_SAMPLE));
		const rear = at(meter - HEADING_SAMPLE);
		return { point: at(meter), heading: Math.atan2(front[1] - rear[1], front[0] - rear[0]) };
	});
}

export type GuidedTrain = { point: Point; meter: number; transfer: boolean; color: string; cars: { point: Point; heading: number }[]; leg: number };

export function guidedTrainOn(route: ChapterRoute, position: number): GuidedTrain {
	const clamped = clampPhase(route, position);
	const stop = Math.round(clamped);
	// A scroll position rounded to a pixel parks the train exactly at a platform.
	const phase = Math.abs(stop - clamped) <= .002 ? stop : clamped;
	const ride = positionOn(route, phase);
	const center = ride.meter;
	const stopRecord = route.stops[Math.min(route.stops.length, Math.max(1, Math.ceil(phase))) - 1];
	return {
		point: ride.point,
		meter: center,
		transfer: ride.transfer,
		color: stopRecord.color,
		cars: ride.transfer ? [] : carHeads(route, center),
		leg: ride.leg,
	};
}

/** The leg the phase sits on: its two stops and the fraction of the way along. */
export function legInfoOn(route: ChapterRoute, position: number) {
	const ride = positionOn(route, clampPhase(route, position));
	const leg = route.legs[ride.leg];
	const from = route.stops[ride.leg];
	const to = route.stops[ride.leg + 1] ?? route.stops.at(-1)!;
	return { index: ride.leg, fraction: ride.fraction, transfer: ride.transfer, from, to, line: leg?.line ?? to.line, color: leg?.color ?? to.color };
}

/** The route prefix reached at a fractional progress through one leg. */
export function legTraceAt(route: ChapterRoute, legIndex: number, fraction: number): Point[] {
	const leg = route.legs[legIndex];
	if (!leg) return [];
	const distance = leg.total * Math.max(0, Math.min(1, fraction));
	if (distance <= 0) return [];
	let travelled = 0;
	const points: Point[] = [];
	for (const segment of leg.segments) {
		const remaining = distance - travelled;
		if (remaining <= 0) break;
		const share = Math.min(1, remaining / segment.length);
		const end: Point = [
			segment.start[0] + (segment.end[0] - segment.start[0]) * share,
			segment.start[1] + (segment.end[1] - segment.start[1]) * share,
		];
		if (!points.length || points.at(-1)![0] !== segment.start[0] || points.at(-1)![1] !== segment.start[1]) points.push(segment.start);
		points.push(end);
		travelled += segment.length * share;
		if (share < 1) break;
	}
	return points;
}

/** Featured-route conveniences used by the ride controller and the railcar check. */
export const guidedStops = featuredRoute.stops;
export const guidedTransfer: readonly [Point, Point] = (() => {
	const leg = featuredRoute.legs.find((candidate) => candidate.transfer) ?? featuredRoute.legs[0];
	return [leg.segments[0]?.start ?? featuredRoute.stops[0].track,
		leg.segments[leg.segments.length - 1]?.end ?? featuredRoute.stops.at(-1)!.track] as const;
})();

export function guidedPosition(position: number) {
	return guidedPositionOn(featuredRoute, position);
}

export function guidedTrain(position: number) {
	return guidedTrainOn(featuredRoute, position);
}
