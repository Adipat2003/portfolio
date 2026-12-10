import type { AtlasHighlight, HighlightMark, LocalMetres } from "@/content/atlas-highlights";

/**
 * City-anchored highlight marks, drawn over the riverfront canvas in the same
 * projection the CTA overlay uses. The scene's paint loop calls
 * updateHighlightShapes once per frame, so a mark stays bound to its anchor in
 * the city instead of to a screen position.
 *
 * Restaurants draw a small entrance awning and trace the storefront on
 * selection. Seasons and public spaces draw the verified boundary, trail
 * corridor, bridge deck or park outline they were matched against. Architecture
 * draws the building's own City footprint outline from the building registry.
 */

export type HighlightShapeRef = {
  group: SVGGElement;
  shape: SVGPathElement;
  hit: SVGPathElement;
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

export function updateHighlightShapes(frame: HighlightFrame) {
  const { camera, layer, refs, width, height, zoom, selected, related, sparseZoom, focus, revealRadius } = frame;
  if (!layer) return;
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

  const toPath = (polylines: readonly (readonly LocalMetres[])[], height_metres: number) =>
    polylines.map((line) => "M " + line.map((point) => {
      const [x, y] = screen(point, height_metres);
      return `${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(" L ")).join(" ");
  // Stable anchors with collision priority for selection: the selected mark
  // always draws, then the mark nearest the camera centre, then the rest.
  const claims: { id: string; category: string; x: number; y: number; keep: boolean; order: number }[] = [];
  for (const [id, ref] of refs) {
    const record = ref.record;
    // The city scale draws a sparse tier of every record; the record's own
    // minimumZoom is where its mark becomes the full mark.
    const showing = zoom >= Math.min(record.minimumZoom, CITY_SPARSE_FLOOR) &&
      (focus === null || Math.hypot(record.anchor[0] - focus[0], record.anchor[1] - focus[1]) <= revealRadius);
    if (!showing) {
      ref.group.setAttribute("hidden", "");
      continue;
    }
    const height_metres = markHeight(record.mark);
    // The mark decides its own visibility from its own points, so a bridge
    // deck that reaches into the frame draws even when its anchor sits outside.
    const painted = markPolylines(record.mark).map((line) => line.map((point) => screen(point, height_metres)));
    const onScreen = painted.some((line) => line.some(([x, y]) =>
      camera.depthOf([record.anchor[0], height_metres, record.anchor[1]]) > 0 &&
      x > -80 && x < width + 80 && y > -60 && y < height + 60));
    if (!onScreen || painted.some((line) => line.some(([x, y]) => covered(x, y)))) {
      ref.group.setAttribute("hidden", "");
      continue;
    }
    const anchor = screen(record.anchor, height_metres);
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
    ref.shape.setAttribute("d", toPath(markPolylines(record.mark), height_metres));
    ref.hit.setAttribute("d", toPath(hitPolylines(record.mark), height_metres));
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
            const hit = group.querySelector(".highlight-hit");
            if (shape instanceof SVGPathElement && hit instanceof SVGPathElement) {
              refs.set(highlight.id, { group, shape, hit, record: highlight });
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
          <path className="highlight-hit" />
        </g>
      ))}
    </svg>
  );
}

