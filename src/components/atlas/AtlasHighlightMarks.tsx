import type { AtlasHighlight, HighlightCategory, HighlightMark, LocalMetres } from "@/content/atlas-highlights";
import styles from "./AtlasHighlightMarks.module.css";

/**
 * City-anchored highlight marks, drawn over the riverfront canvas in the same
 * projection the CTA overlay uses. The scene's paint loop calls
 * updateHighlightShapes once per frame, so a mark stays bound to its anchor in
 * the city instead of to a screen position.
 *
 * Restaurants draw a small awning at the approximate address position the
 * record carries and trace the storefront band on selection. Seasons and public
 * spaces draw the verified boundary, trail corridor, bridge deck or park
 * outline they were matched against. Architecture draws the building's own City
 * footprint outline from the building registry.
 *
 * A reveal follows the record's sourced building feature or its fixed City
 * footprint outline. Footprint sequences never imply unverified facade detail
 * or move the city geometry. Reduced motion paints the final state with no
 * reveal at all, so a mark is never left half drawn.
 */

export type HighlightShapeRef = {
  group: SVGGElement;
  shape: SVGPathElement;
  orbit?: SVGPathElement;
  hit: SVGPathElement;
  marker: SVGGElement;
  label: SVGTextElement;
  record: AtlasHighlight;
};

export type HighlightShapeRefs = Map<string, HighlightShapeRef>;

/** The camera surface the scene hands the update: projection and centre. */
export type HighlightCamera = {
  project(point: readonly [number, number, number]): readonly [number, number];
  depthOf(point: readonly [number, number, number]): number;
  center: readonly [number, number];
};

export type HighlightFrame = {
  camera: HighlightCamera;
  layer: SVGSVGElement | null;
  refs: HighlightShapeRefs;
  width: number;
  height: number;
  zoom: number;
  /** Selected record id, or null. */
  selected: string | null;
  /** Record id emphasised because a CTA stop named it, or null. */
  related: string | null;
  /** City-scale sparsity: below this zoom only marks near the camera draw. */
  sparseZoom: number;
  /** The settled stop or the selection the marks stay related to. */
  focus: LocalMetres | null;
  /** Marks stay suppressed beyond this radius from the focus. */
  revealRadius: number;
};

const GROUND = 4;
const AWNING_RISE = 9;
const RADIANS = Math.PI / 180;
const AWNING_FLAP = 2.6;
/** Below this zoom the marks hold only the sparse city tier. */
const CITY_SPARSE_FLOOR = 0.01;
/** How long one traced step of a reveal runs, in milliseconds. */
const TRACE_MS = 320;
/** The gap between revealed steps when the registry names no stagger. */
const STAGGER_MS = 200;
/** How much of the perimeter a balcony sweep leaves behind its leading edge. */
const SWEEP_TAIL = 0.55;
// Only this named building is rendered as an authored landmark mesh in the
// city scene. Other registry footprints stay in the place card and are not
// projected above unrelated geometry.
const AUTHORED_BUILDING_MODELS = new Set(["building-willis-tower"]);

const categoryGlyph: Record<HighlightCategory, string> = {
  architecture: "M-4 5V-5H4V5ZM-2 3V1M0 3V1M2 3V1",
  restaurant: "M-4 -5V-1M-2 -5V-1M0 -5V-1M-4 -1H0V5M3 -5V5M1 -2Q3 -4 5 -2",
  seasonal: "M0 -5V5M-4 -3L4 3M4 -3L-4 3M-5 0H5",
  "public-space": "M0 -5C-2 -2 -5 -1 -5 2A5 5 0 0 0 5 2C5 -1 2 -2 0 -5ZM0 1V5",
};

/** A heading in degrees clockwise from north, as a direction in x and z. */
function headingVector(headingDegrees: number): [number, number] {
  return [Math.sin(headingDegrees * RADIANS), -Math.cos(headingDegrees * RADIANS)];
}

/** The mark's painted outline, as polylines in the scene's local metres. */
function markPolylines(mark: HighlightMark): readonly (readonly LocalMetres[])[] {
  if (mark.kind === "ring") return [[...mark.ring, mark.ring[0]]];
  if (mark.kind === "segment") return [[mark.start, mark.end]];
  const [dx, dz] = headingVector(mark.heading);
  const [px, pz] = [-dz, dx];
  const half = mark.width / 2;
  const near: LocalMetres = [mark.center[0] - dx * half, mark.center[1] - dz * half];
  const far: LocalMetres = [mark.center[0] + dx * half, mark.center[1] + dz * half];
  if (mark.kind === "awning") {
    // The canopy bar plus its two short awning flaps, the entrance mark.
    return [[near, far],
      [near, [near[0] + px * AWNING_FLAP, near[1] + pz * AWNING_FLAP]],
      [far, [far[0] + px * AWNING_FLAP, far[1] + pz * AWNING_FLAP]]];
  }
  // The storefront band traced on selection.
  return [[[near[0] - px * 1.4, near[1] - pz * 1.4], [far[0] - px * 1.4, far[1] - pz * 1.4],
    [far[0] + px * 1.4, far[1] + pz * 1.4], [near[0] + px * 1.4, near[1] + pz * 1.4],
    [near[0] - px * 1.4, near[1] - pz * 1.4]]];
}

/** The wider invisible target, so a thin mark still takes a pointer. */
function hitPolylines(mark: HighlightMark): readonly (readonly LocalMetres[])[] {
  if (mark.kind === "ring") return [[...mark.ring, mark.ring[0]]];
  if (mark.kind === "segment") return [[mark.start, mark.end]];
  const [dx, dz] = headingVector(mark.heading);
  return [[[mark.center[0] - dx * mark.width, mark.center[1] - dz * mark.width],
    [mark.center[0] + dx * mark.width, mark.center[1] + dz * mark.width]]];
}

const markHeight = (mark: HighlightMark) =>
  mark.kind === "awning" || mark.kind === "storefront" ? AWNING_RISE : GROUND;

/** One traced stroke: a polyline in the scene's local metres and its height. */
type HighlightStroke = { line: readonly LocalMetres[]; height: number };

/** A ring closed by its own first point, so a trace returns where it started. */
function closedRing(ring: readonly LocalMetres[]): LocalMetres[] {
  return [...ring, ring[0]];
}

/** The strokes a mark paints, at the height its kind draws at. */
function markStrokes(mark: HighlightMark): HighlightStroke[] {
  const height = markHeight(mark);
  return markPolylines(mark).map((line) => ({ line, height }));
}

/** The invisible pointer target for a mark, at the height its kind draws at. */
function hitStrokes(mark: HighlightMark): HighlightStroke[] {
  const height = markHeight(mark);
  return hitPolylines(mark).map((line) => ({ line, height }));
}

/**
 * Every stroke a record paints with no reveal running: its own mark, and, when
 * the record is emphasised, the registry setbacks at the height each one is
 * drawn at.
 */
function recordStrokes(record: AtlasHighlight, mark: HighlightMark, emphasised: boolean): HighlightStroke[] {
  const strokes = markStrokes(mark);
  if (emphasised) {
    for (const setback of record.setbacks ?? []) {
      strokes.push({ line: closedRing(setback.ring), height: setback.height });
    }
  }
  return strokes;
}

/** The part of a traced line between two fractions of its own length. */
function arcOf(line: readonly LocalMetres[], from: number, to: number): LocalMetres[] {
  const spans: { start: LocalMetres; end: LocalMetres; length: number; at: number }[] = [];
  let total = 0;
  for (let index = 1; index < line.length; index += 1) {
    const start = line[index - 1];
    const end = line[index];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    spans.push({ start, end, length, at: total });
    total += length;
  }
  if (!(total > 0)) return [];
  const pointAt = (fraction: number): LocalMetres => {
    const want = Math.min(Math.max(fraction, 0), 1) * total;
    for (const span of spans) {
      if (want <= span.at + span.length) {
        const t = span.length > 0 ? (want - span.at) / span.length : 0;
        return [span.start[0] + (span.end[0] - span.start[0]) * t,
          span.start[1] + (span.end[1] - span.start[1]) * t];
      }
    }
    return [spans[spans.length - 1].end[0], spans[spans.length - 1].end[1]];
  };
  const points: LocalMetres[] = [pointAt(from)];
  for (const span of spans) {
    const end = (span.at + span.length) / total;
    if (end >= from && end <= to) points.push([span.end[0], span.end[1]]);
  }
  if (to < 1) points.push(pointAt(to));
  return points;
}

/** One step of a reveal: the strokes it traces, and when the trace runs. */
type RevealStep = {
  /** Delay after the reveal starts, in milliseconds. */
  offset: number;
  /** How long the trace runs, in milliseconds. */
  duration: number;
  strokes: readonly HighlightStroke[];
  /** A sweep leaves a tail behind its leading edge instead of growing from the line's start. */
  sweep: boolean;
};

/**
 * A record's reveal: its steps, the clock the plan started on, and the state it
 * paints for. A state change replays the reveal, and a settled mark paints its
 * final state without starting again.
 */
type RevealPlan = {
  startedAt: number;
  emphasised: boolean;
  mark: HighlightMark;
  steps: readonly RevealStep[];
};

/** The state a record's reveal was scheduled for, keyed by record id. */
type RevealState = { emphasised: boolean; mark: HighlightMark };

/**
 * Reveals in flight, keyed by record id. A plan is the single source of a
 * mark's geometry while it runs, so the paint loop and the reveal never write
 * the same path from two places.
 */
const revealPlans = new Map<string, RevealPlan>();
const revealStates = new Map<string, RevealState>();
/** The last frame the scene painted, so a reveal can keep repainting it. */
let revealFrame: HighlightFrame | null = null;
let revealRaf = 0;

function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Drops the finished reveals, so a settled mark paints its final state. */
function pruneReveals(now: number) {
  for (const [id, plan] of revealPlans) {
    const last = plan.steps[plan.steps.length - 1];
    if (now - plan.startedAt >= last.offset + last.duration) revealPlans.delete(id);
  }
}

/** The strokes a plan paints at a moment, tracing only what has started. */
function planStrokes(plan: RevealPlan, now: number): HighlightStroke[] {
  const strokes: HighlightStroke[] = [];
  for (const step of plan.steps) {
    const elapsed = now - plan.startedAt - step.offset;
    if (elapsed <= 0) continue;
    const progress = Math.min(1, elapsed / step.duration);
    for (const stroke of step.strokes) {
      if (progress >= 1) {
        strokes.push(stroke);
        continue;
      }
      if (stroke.line.length < 2) continue;
      // The tail sweep leaves a length of perimeter behind its leading edge,
      // and the trace grows from the start of the line and completes to the
      // whole line at the end.
      const from = step.sweep ? Math.max(0, progress * (1 + SWEEP_TAIL) - SWEEP_TAIL) : 0;
      strokes.push({ line: arcOf(stroke.line, from, progress), height: stroke.height });
    }
  }
  return strokes;
}

/** The mark's own step progress, which drives its fade in. */
function planFade(plan: RevealPlan, now: number): number {
  const first = plan.steps[0];
  const elapsed = now - plan.startedAt - first.offset;
  if (elapsed <= 0) return 0;
  return Math.min(1, elapsed / first.duration);
}

/**
 * The order the registry motion names for a group of same-block records. A
 * succession walks the towers in its own order; the clock tower preset names
 * the taller member, so it leads and the rest follow in registry order.
 */
function orderedGroup(record: AtlasHighlight, refs: HighlightShapeRefs): AtlasHighlight[] {
  const members = [...refs.values()]
    .map((ref) => ref.record)
    .filter((entry) => entry.group !== undefined && entry.group === record.group);
  const motion = record.motion!;
  if (motion.id === "clock-tower") {
    return members.sort((a, b) => (b.id === record.id ? 1 : 0) - (a.id === record.id ? 1 : 0));
  }
  // Local metres run x east and z south, so an east-to-west order sorts by
  // descending x and a north-to-south order by ascending z.
  if (motion.order === "east-to-west") return members.sort((a, b) => b.anchor[0] - a.anchor[0]);
  if (motion.order === "west-to-east") return members.sort((a, b) => a.anchor[0] - b.anchor[0]);
  if (motion.order === "north-to-south") return members.sort((a, b) => a.anchor[1] - b.anchor[1]);
  return members;
}

/**
 * Map-outline sequences use only the matched footprint vertices. They give
 * each silhouette a different reading order while keeping every point fixed
 * to the City footprint. These are selection cues, not façade animations.
 */
function outlineSteps(record: AtlasHighlight, mark: HighlightMark, offset: number): RevealStep[] {
  const strokes = markStrokes(mark);
  const motion = record.motion?.id;
  if (motion === "outline-reverse") {
    return [{ offset, duration: TRACE_MS, strokes: strokes.map((stroke) => ({ ...stroke, line: [...stroke.line].reverse() })), sweep: false }];
  }
  if (motion === "outline-halves") {
    return strokes.flatMap((stroke) => {
      const midpoint = 0.5;
      return [
        { offset, duration: TRACE_MS, strokes: [{ ...stroke, line: arcOf(stroke.line, 0, midpoint) }], sweep: false },
        { offset: offset + 110, duration: TRACE_MS, strokes: [{ ...stroke, line: arcOf(stroke.line, midpoint, 1) }], sweep: false },
      ];
    });
  }
  if (motion === "outline-long-edges") {
    return strokes.flatMap((stroke) => {
      const edges = stroke.line.slice(1).map((end, index) => ({
        index,
        line: [stroke.line[index], end] as LocalMetres[],
        length: Math.hypot(end[0] - stroke.line[index][0], end[1] - stroke.line[index][1]),
      }));
      const leading = [...edges].sort((a, b) => b.length - a.length).slice(0, 2);
      const leadingIndices = new Set(leading.map((edge) => edge.index));
      const rest = edges.filter((edge) => !leadingIndices.has(edge.index));
      return [
        { offset, duration: TRACE_MS, strokes: leading.map((edge) => ({ line: edge.line, height: stroke.height })), sweep: false },
        { offset: offset + 110, duration: TRACE_MS, strokes: rest.map((edge) => ({ line: edge.line, height: stroke.height })), sweep: false },
      ];
    });
  }
  if (motion === "outline-concave-corner") {
    return strokes.map((stroke) => {
      const ring = stroke.line.slice(0, -1);
      let twiceArea = 0;
      for (let index = 0; index < ring.length; index += 1) {
        const here = ring[index];
        const next = ring[(index + 1) % ring.length];
        twiceArea += here[0] * next[1] - next[0] * here[1];
      }
      const orientation = Math.sign(twiceArea) || 1;
      const concave = ring.findIndex((point, index) => {
        const previous = ring[(index + ring.length - 1) % ring.length];
        const next = ring[(index + 1) % ring.length];
        const turn = (point[0] - previous[0]) * (next[1] - point[1]) -
          (point[1] - previous[1]) * (next[0] - point[0]);
        return turn * orientation < -0.001;
      });
      const start = concave < 0 ? 0 : concave;
      const ordered = [...ring.slice(start), ...ring.slice(0, start)];
      return { offset, duration: TRACE_MS, strokes: [{ ...stroke, line: [...ordered, ordered[0]] }], sweep: false };
    });
  }
  return [{ offset, duration: TRACE_MS, strokes, sweep: motion === "balcony-sweep" }];
}

/** The plan one record plays: its outline cue, then any sourced setbacks. */
function planFor(record: AtlasHighlight, mark: HighlightMark, offset: number, emphasised: boolean, now: number): RevealPlan {
  const footprintOnly = record.motion?.id.startsWith("outline-") && record.motion.id !== "outline-trace";
  const steps = footprintOnly && !emphasised
    ? [{ offset, duration: TRACE_MS, strokes: markStrokes(mark), sweep: false }]
    : outlineSteps(record, mark, offset);
  if (emphasised) {
    for (const setback of record.setbacks ?? []) {
      steps.push({
        offset: offset + steps.length * STAGGER_MS,
        duration: TRACE_MS,
        strokes: [{ line: closedRing(setback.ring), height: setback.height }],
        sweep: false,
      });
    }
  }
  return { startedAt: now, emphasised, mark, steps };
}

/**
 * Schedules the reveal a record plays, and records the state it plays for. A
 * grouped preset reveals every member in the order it names, so a Marina City or
 * Wrigley selection walks its pair.
 */
function scheduleReveal(record: AtlasHighlight, mark: HighlightMark, refs: HighlightShapeRefs, emphasised: boolean, now: number) {
  if (prefersReducedMotion()) return;
  const motion = record.motion;
  const grouped = Boolean(record.group !== undefined && motion !== undefined &&
    (motion.id === "towers-in-succession" || motion.id === "clock-tower"));
  if (grouped) {
    orderedGroup(record, refs).forEach((member, index) => {
      // Only the record that carries the preset is the selection; its sibling
      // traces its own city-scale mark and stays unemphasised, so its state
      // matches what the painter reads for it.
      const carrier = member.id === record.id;
      const memberMark = carrier ? mark : member.mark;
      const memberEmphasised = carrier ? emphasised : false;
      revealPlans.set(member.id, planFor(member, memberMark, index * (motion!.staggerMs ?? STAGGER_MS), memberEmphasised, now));
      revealStates.set(member.id, { emphasised: memberEmphasised, mark: memberMark });
    });
    return;
  }
  revealPlans.set(record.id, planFor(record, mark, 0, emphasised, now));
  revealStates.set(record.id, { emphasised, mark });
}

/** Keeps the layer painting while a reveal runs. */
function pumpReveals() {
  revealRaf = 0;
  const frame = revealFrame;
  if (!frame || frame.layer === null || !frame.layer.isConnected) {
    revealPlans.clear();
    return;
  }
  updateHighlightShapes(frame);
  if (revealPlans.size > 0) revealRaf = requestAnimationFrame(pumpReveals);
}

export function updateHighlightShapes(frame: HighlightFrame) {
  const { camera, layer, refs, width, height, zoom, selected, related, sparseZoom, focus, revealRadius } = frame;
  if (!layer) return;
  revealFrame = frame;
  if (prefersReducedMotion()) revealPlans.clear();
  const now = performance.now();
  pruneReveals(now);
  layer.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const screen = (point: LocalMetres, height_metres: number) => {
    const [u, v] = camera.project([point[0], height_metres, point[1]]);
    return [u * width, v * height] as const;
  };
  // The detail panel and the tools popover sit over the canvas, so a mark that
  // would land under them steps aside instead of hiding behind chrome. The
  // rects are read once per trace, never per mark.
  const scene = layer.closest(".willis-riverfront");
  const layer_box = layer.getBoundingClientRect();
  const blockers = Array.from(scene?.querySelectorAll(".willis-details, details[open] > .riverfront-popover") ?? [])
    .map((panel) => panel.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0)
    .map((box) => ({ left: box.left - layer_box.left, top: box.top - layer_box.top,
      right: box.right - layer_box.left, bottom: box.bottom - layer_box.top }));
  const covered = (x: number, y: number) =>
    blockers.some((box) => x > box.left - 14 && x < box.right + 14 && y > box.top - 14 && y < box.bottom + 14);

  const toPath = (strokes: readonly HighlightStroke[]) =>
    strokes.map((stroke) => "M " + stroke.line.map((point) => {
      const [x, y] = screen(point, stroke.height);
      return `${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(" L ")).join(" ");
  // Stable anchors with collision priority for selection: the selected mark
  // always draws, then the mark nearest the camera centre, then the rest.
  const claims: { id: string; category: string; x: number; y: number; keep: boolean; order: number }[] = [];
  for (const [id, ref] of refs) {
    const record = ref.record;
    const emphasised = selected === id || related === id;
    if (!emphasised) {
      ref.group.setAttribute("hidden", "");
      continue;
    }
    if (record.category === "architecture" && !AUTHORED_BUILDING_MODELS.has(id)) {
      ref.group.setAttribute("hidden", "");
      continue;
    }
    // The city scale draws a sparse tier of every record; the record's own
    // minimumZoom is where its mark becomes the full mark.
    const showing = zoom >= Math.min(record.minimumZoom, CITY_SPARSE_FLOOR) &&
      (focus === null || Math.hypot(record.anchor[0] - focus[0], record.anchor[1] - focus[1]) <= revealRadius);
    if (!showing) {
      ref.group.setAttribute("hidden", "");
      continue;
    }
    // A selected record traces the mark it names, so a restaurant awning becomes
    // the storefront band the record describes.
    const mark = selected === id ? record.selectedMark ?? record.mark : record.mark;
    // The reveal replays whenever the state it was scheduled for changes, so a
    // selection traces the selected mark and a settled mark paints at once.
    const shown = revealStates.get(id);
    if (!shown || shown.emphasised !== emphasised || shown.mark !== mark) {
      revealPlans.delete(id);
      scheduleReveal(record, mark, refs, emphasised, now);
    }
    const plan = revealPlans.get(id);
    const strokes = record.category === "architecture" && id === "building-willis-tower"
      ? (record.setbacks ?? []).map((setback) => ({ line: closedRing(setback.ring), height: setback.height }))
      : plan ? planStrokes(plan, now) : recordStrokes(record, mark, emphasised);
    const height_metres = id === "building-willis-tower" ? 355 : markHeight(mark);
    // The mark decides its own visibility from its own points, so a bridge
    // deck that reaches into the frame draws even when its anchor sits outside.
    const painted = strokes.map((stroke) => stroke.line.map((point) => screen(point, stroke.height)));
    const anchor = screen(record.anchor, height_metres);
    ref.label.setAttribute("x", anchor[0].toFixed(1));
    ref.label.setAttribute("y", (anchor[1] - 12).toFixed(1));
    const onScreen = painted.some((line) => line.some(([x, y]) =>
      camera.depthOf([record.anchor[0], height_metres, record.anchor[1]]) > 0 &&
      x > -80 && x < width + 80 && y > -60 && y < height + 60));
    if (!onScreen || painted.some((line) => line.some(([x, y]) => covered(x, y)))) {
      ref.group.setAttribute("hidden", "");
      continue;
    }
    // At city scale the marks stay sparse: the ones nearest the middle of the
    // screen draw, the cap grows with the zoom, and the selection always draws.
    // Close zoom lifts the cap entirely, so the rest of the city arrives
    // without any anchor moving.
    const priority = selected === id ? 3 : related === id ? 2 : 1;
    claims.push({
      id,
      category: record.category,
      x: anchor[0],
      y: anchor[1],
      keep: priority > 1,
      order: Math.hypot(anchor[0] - width / 2, anchor[1] - height / 2),
    });
    ref.group.removeAttribute("hidden");
    // The fade follows the mark's own trace, and a settled mark paints at full
    // opacity, so the layer never depends on a stylesheet rule to appear.
    ref.group.style.opacity = plan ? planFade(plan, now).toFixed(2) : "1";
    const path = toPath(strokes);
    ref.shape.setAttribute("d", path);
    ref.orbit?.setAttribute("d", path);
    // Keep the map calm at city scale: the category beacon stays visible, and
    // sourced footprints open when selected or named by the active route.
    ref.shape.style.opacity = emphasised ? "1" : "0";
    if (selected === id && record.category === "restaurant") ref.shape.style.opacity = "0";
    ref.hit.setAttribute("d", toPath(hitStrokes(mark)));
    ref.marker.setAttribute("transform", `translate(${anchor[0].toFixed(1)} ${anchor[1].toFixed(1)})`);
    ref.label.style.display = "initial";
  }
  // The city-scale cap. Below the sparse zoom the overview holds one record per
  // category, the one nearest the middle of the screen, so the city reads as a
  // few anchored marks instead of a pile of overlapping outlines. Above it the
  // cap grows with the zoom until every record is eligible.
  const keepers = claims.filter((claim) => claim.keep);
  if (zoom < sparseZoom) {
    for (const category of new Set(claims.map((claim) => claim.category))) {
      const nearest = claims
        .filter((claim) => claim.category === category && !claim.keep)
        .sort((a, b) => a.order - b.order)[0];
      if (nearest) keepers.push(nearest);
    }
  } else {
    const cap = Math.round(6 + 26 * Math.min(1, zoom / sparseZoom));
    keepers.push(...claims.filter((claim) => !claim.keep)
      .sort((a, b) => a.order - b.order)
      .slice(0, Math.max(0, cap - keepers.length)));
  }
  for (const claim of claims) {
    if (keepers.includes(claim)) continue;
    const ref = refs.get(claim.id);
    if (ref) ref.group.setAttribute("hidden", "");
  }

  // One mark per screen spot, so a selection never loses its anchor to a
  // neighbour: the first claim at a spot wins and the others step aside.
  const spots: { x: number; y: number }[] = [];
  for (const claim of keepers) {
    if (spots.some((other) => Math.abs(other.x - claim.x) < 26 && Math.abs(other.y - claim.y) < 22)) {
      const ref = refs.get(claim.id);
      if (ref) ref.group.setAttribute("hidden", "");
      continue;
    }
    spots.push(claim);
  }
  // A reveal in flight repaints on its own clock until every step has landed.
  if (revealPlans.size > 0 && revealRaf === 0) revealRaf = requestAnimationFrame(pumpReveals);
}



export default function AtlasHighlightMarks({
  highlights,
  selected,
  related,
  onSelect,
  layerRef,
  refs,
  interactive = true,
}: {
  highlights: readonly AtlasHighlight[];
  selected: string | null;
  related: string | null;
  onSelect: (highlight: AtlasHighlight, trigger: SVGGElement) => void;
  layerRef: React.RefObject<SVGSVGElement | null>;
  refs: HighlightShapeRefs;
  /** Guided marks read as context: presentational, never a selection target. */
  interactive?: boolean;
}) {
  return (
    <svg className="riverfront-highlights" ref={layerRef} role="group" aria-label="City highlights">
      {highlights.map((highlight) => (
        <g
          key={highlight.id}
          className={`riverfront-highlight highlight-${highlight.category}${selected === highlight.id ? " highlight-selected" : ""}`}
          data-highlight={highlight.id}
          role={interactive ? "button" : "img"}
          tabIndex={interactive ? 0 : -1}
          aria-pressed={selected === highlight.id}
          aria-label={`${highlight.name}. ${highlight.lead}`}
          ref={(group) => {
            if (!(group instanceof SVGGElement)) {
              refs.delete(highlight.id);
              return;
            }
            const shape = group.querySelector(".highlight-shape");
            const orbit = group.querySelector(`.${styles.footprintOrbit}`);
            const hit = group.querySelector(".highlight-hit");
            const marker = group.querySelector(".highlight-marker");
            const label = group.querySelector(".highlight-label");
            if (shape instanceof SVGPathElement && orbit instanceof SVGPathElement && hit instanceof SVGPathElement && marker instanceof SVGGElement && label instanceof SVGTextElement) {
              refs.set(highlight.id, { group, shape, orbit, hit, marker, label, record: highlight });
            }
          }}
          onClick={(event) => onSelect(highlight, event.currentTarget)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelect(highlight, event.currentTarget);
            }
          }}
        >
          <path className="highlight-shape" />
          <path className={styles.footprintOrbit} pathLength={100} aria-hidden="true" />
          <path className="highlight-hit" />
          <g className={`${styles.marker} highlight-marker`} data-category={highlight.category} transform="translate(0 0)">
            <circle className={styles.markerHit} r="14" aria-hidden="true" />
            <circle className={styles.markerPlate} r="8" />
            <path className={styles.markerGlyph} d={categoryGlyph[highlight.category]} />
          </g>
          <text className="highlight-label" textAnchor="middle" aria-hidden="true">{highlight.name}</text>
        </g>
      ))}
    </svg>
  );
}
