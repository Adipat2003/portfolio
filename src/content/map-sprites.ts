/**
 * Authored map sprites for the geographic Atlas, drawn as vector shapes.
 *
 * Every icon and seasonal tile below is hand-authored geometry in a 100 by 100
 * design box (origin top-left, y down, the canvas convention). Nothing here is
 * fetched, generated, or stock. MapLibre registers the rendered buffers with
 * map.addImage(id, image, { pixelRatio }), and the power-of-two pattern tiles
 * are usable as fill-pattern images.
 *
 * The six-point station star is computed once from an outer and inner radius
 * with the same proportions as the kicker star clip-path in globals.css, so
 * the map marker and the page chrome carry the same Chicago flag star.
 */
import type { SpriteCanvas } from "./train-sprite";

export type { SpriteCanvas } from "./train-sprite";

export type SpriteShape =
  | { shape: "rect"; x: number; y: number; w: number; h: number; r: number; fill: string; opacity?: number; stroke?: string; strokeWidth?: number }
  | { shape: "circle"; cx: number; cy: number; r: number; fill: string; opacity?: number }
  | { shape: "polygon"; points: ReadonlyArray<readonly [number, number]>; fill: string; opacity?: number; stroke?: string; strokeWidth?: number };

/** Authored palette for map sprite chrome. */
export const MAP_SPRITE_PALETTE = {
  edge: "#0b1c28",
  core: "#ffffff",
} as const;

/** Neutral tint when a caller passes a non-hex color. */
export const MAP_SPRITE_FALLBACK_TINT = "#8fb6cf";

/** Design box shared by every icon sprite: 100 by 100 units, origin top-left. */
export const MAP_SPRITE_GRID = { width: 100, height: 100 } as const;
/** Device pixels per design unit when a sprite buffer is rendered. */
export const MAP_SPRITE_PIXEL_RATIO = 2;

/** Star geometry in design units; the CSS clip-path uses the same proportions. */
export const STAR_CENTER = 50;
export const STAR_OUTER_RADIUS = 48;
export const STAR_INNER_RADIUS = 22;

function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

/** Twelve vertices, outer and inner radius alternating, first point at the top. */
function starPoints(): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (let i = 0; i < 12; i++) {
    const radius = i % 2 === 0 ? STAR_OUTER_RADIUS : STAR_INNER_RADIUS;
    const angle = (-90 + i * 30) * Math.PI / 180;
    points.push([STAR_CENTER + radius * Math.cos(angle), STAR_CENTER + radius * Math.sin(angle)]);
  }
  return points;
}

/** Computed once at module load; every station star reuses these vertices. */
const STAR_POINTS: ReadonlyArray<readonly [number, number]> = starPoints();

/**
 * Teardrop outline: a circular head and a tip, joined at the two tangent
 * points, with the head arc sampled between them. One closed polygon, so the
 * stroke never seams across the pin.
 */
function teardropPoints(cx: number, cy: number, r: number, tipX: number, tipY: number): Array<[number, number]> {
  const dx = tipX - cx;
  const dy = tipY - cy;
  const distance = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx);
  const alpha = Math.asin(r / distance);
  const right = base - alpha;
  const left = base + alpha;
  const sweep = Math.PI * 2 - (left - right);
  const points: Array<[number, number]> = [[tipX, tipY], [cx + r * Math.cos(right), cy + r * Math.sin(right)]];
  const steps = 20;
  for (let i = 1; i < steps; i++) {
    const angle = right - (sweep * i) / steps;
    points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  points.push([cx + r * Math.cos(left), cy + r * Math.sin(left)]);
  return points;
}

/** Pin: head circle at (50, 40), tip at (50, 92). */
const PIN_POINTS: ReadonlyArray<readonly [number, number]> = teardropPoints(50, 40, 27, 50, 92);

/** Chevron band pointing +x (east); the inner edge stays parallel to the outer. */
function chevronPoints(x: number, tipX: number, cy: number, halfSpan: number, thickness: number): Array<[number, number]> {
  const innerTipX = x + ((tipX - x) * (halfSpan - thickness)) / halfSpan;
  return [
    [x, cy - halfSpan],
    [tipX, cy],
    [x, cy + halfSpan],
    [x, cy + halfSpan - thickness],
    [innerTipX, cy],
    [x, cy - halfSpan + thickness],
  ];
}

const CHEVRON_POINTS: ReadonlyArray<readonly [number, number]> = chevronPoints(26, 70, 50, 32, 20);

export function stationStarImageName(): string {
  return "atlas-station-star";
}

export function foodPinImageName(): string {
  return "atlas-food-pin";
}

export function chevronImageName(): string {
  return "atlas-chevron";
}

export function mapSpriteImageSize(pixelRatio: number = MAP_SPRITE_PIXEL_RATIO) {
  return { width: MAP_SPRITE_GRID.width * pixelRatio, height: MAP_SPRITE_GRID.height * pixelRatio };
}

/** The station marker: the flag star with a light core, in a route or season tint. */
export function stationStarShapes(tint: string = MAP_SPRITE_FALLBACK_TINT): SpriteShape[] {
  const color = isHexColor(tint) ? tint : MAP_SPRITE_FALLBACK_TINT;
  return [
    { shape: "polygon", points: STAR_POINTS, fill: color, stroke: MAP_SPRITE_PALETTE.edge, strokeWidth: 4 },
    { shape: "circle", cx: STAR_CENTER, cy: STAR_CENTER, r: 9, fill: MAP_SPRITE_PALETTE.core, opacity: 0.95 },
  ];
}

/** The food marker: a teardrop pin with a fork glyph knocked out in white. */
export function foodPinShapes(color: string = MAP_SPRITE_FALLBACK_TINT): SpriteShape[] {
  const fill = isHexColor(color) ? color : MAP_SPRITE_FALLBACK_TINT;
  return [
    { shape: "polygon", points: PIN_POINTS, fill, stroke: MAP_SPRITE_PALETTE.edge, strokeWidth: 4 },
    { shape: "rect", x: 41.4, y: 26, w: 3.2, h: 9, r: 1.2, fill: MAP_SPRITE_PALETTE.core },
    { shape: "rect", x: 48.4, y: 26, w: 3.2, h: 9, r: 1.2, fill: MAP_SPRITE_PALETTE.core },
    { shape: "rect", x: 55.4, y: 26, w: 3.2, h: 9, r: 1.2, fill: MAP_SPRITE_PALETTE.core },
    { shape: "rect", x: 41.4, y: 33, w: 17.2, h: 6, r: 2, fill: MAP_SPRITE_PALETTE.core },
    { shape: "rect", x: 48.4, y: 39, w: 3.2, h: 15, r: 1.6, fill: MAP_SPRITE_PALETTE.core },
  ];
}

/** The route direction marker: one chevron pointing east. */
export function chevronShapes(color: string = MAP_SPRITE_FALLBACK_TINT): SpriteShape[] {
  const fill = isHexColor(color) ? color : MAP_SPRITE_FALLBACK_TINT;
  return [{ shape: "polygon", points: CHEVRON_POINTS, fill, stroke: MAP_SPRITE_PALETTE.edge, strokeWidth: 3 }];
}

function roundedRect(context: SpriteCanvas, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + w - radius, y);
  context.arcTo(x + w, y, x + w, y + radius, radius);
  context.lineTo(x + w, y + h - radius);
  context.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  context.lineTo(x + radius, y + h);
  context.arcTo(x, y + h, x, y + h - radius, radius);
  context.lineTo(x, y + radius);
  context.arcTo(x, y, x + radius, y, radius);
  context.closePath();
}

function circlePath(context: SpriteCanvas, cx: number, cy: number, r: number) {
  context.beginPath();
  context.arcTo(cx, cy - r, cx - r, cy, r);
  context.arcTo(cx - r, cy, cx, cy + r, r);
  context.arcTo(cx, cy + r, cx + r, cy, r);
  context.arcTo(cx + r, cy, cx, cy - r, r);
  context.closePath();
}

function drawShape(context: SpriteCanvas, shape: SpriteShape) {
  // Same explicit-alpha discipline as train-sprite: a caller may supply a
  // partial 2D context, so alpha is reset by hand, not only by restore.
  const previousAlpha = context.globalAlpha;
  context.save();
  if (shape.opacity !== undefined) context.globalAlpha = shape.opacity;
  if (shape.shape === "circle") {
    circlePath(context, shape.cx, shape.cy, shape.r);
  } else if (shape.shape === "polygon") {
    context.beginPath();
    context.moveTo(shape.points[0][0], shape.points[0][1]);
    for (let i = 1; i < shape.points.length; i++) context.lineTo(shape.points[i][0], shape.points[i][1]);
    context.closePath();
  } else {
    roundedRect(context, shape.x, shape.y, shape.w, shape.h, shape.r);
  }
  if (shape.shape !== "circle" && shape.stroke && shape.strokeWidth) {
    context.strokeStyle = shape.stroke;
    context.lineWidth = shape.strokeWidth;
    context.stroke();
  }
  context.fillStyle = shape.fill;
  context.fill();
  context.globalAlpha = previousAlpha;
  context.restore();
}

/**
 * Render icon shapes into a MapLibre sprite buffer. The design box maps onto
 * the buffer at pixelRatio device pixels per unit, so a 2x buffer is 200 by
 * 200 for the 100 by 100 grid.
 */
export function drawMapSprite(context: SpriteCanvas, shapes: SpriteShape[], pixelRatio: number = MAP_SPRITE_PIXEL_RATIO) {
  const size = mapSpriteImageSize(pixelRatio);
  context.save();
  context.scale(pixelRatio, pixelRatio);
  for (const shape of shapes) drawShape(context, shape);
  context.restore();
  return size;
}

/** The four seasonal fill patterns the Atlas can tile over the basemap. */
export const seasonalPatternNames = ["snow", "petals", "haze", "leaves"] as const;
export type SeasonalPatternName = (typeof seasonalPatternNames)[number];

export type SeasonalPatternColors = {
  /** Main motif color: snow white, petal pink, leaf orange. */
  primary: string;
  /** Secondary motif color: petal green, leaf rust. */
  secondary: string;
  /** Soft accent for streaks, haze blobs, and leaf veins. */
  soft: string;
};

export const PATTERN_FALLBACK_COLORS: SeasonalPatternColors = {
  primary: "#ffffff",
  secondary: "#9fbf6a",
  soft: "#ffd9a0",
};

/** Tile side in pixels: a power of two within the 512 limit for fill patterns. */
export const PATTERN_TILE_SIZE = 128;

export type SeasonalPatternSpec = {
  size: number;
  draw(context: SpriteCanvas, size: number, colors?: SeasonalPatternColors): void;
};

export function patternImageName(name: SeasonalPatternName): string {
  return `atlas-pattern-${name}`;
}

function isSeasonalPatternName(name: string): name is SeasonalPatternName {
  return (seasonalPatternNames as readonly string[]).includes(name);
}

function resolvePatternColors(colors: SeasonalPatternColors): SeasonalPatternColors {
  return {
    primary: isHexColor(colors.primary) ? colors.primary : PATTERN_FALLBACK_COLORS.primary,
    secondary: isHexColor(colors.secondary) ? colors.secondary : PATTERN_FALLBACK_COLORS.secondary,
    soft: isHexColor(colors.soft) ? colors.soft : PATTERN_FALLBACK_COLORS.soft,
  };
}

/** Deterministic PRNG so every build tiles the same authored motif layout. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Paint one motif at all nine wrapped offsets, so a motif crossing a tile
 * edge continues seamlessly on the opposite side.
 */
function eachWrap(context: SpriteCanvas, size: number, x: number, y: number, paint: (ctx: SpriteCanvas) => void) {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      context.save();
      context.translate(x + dx, y + dy);
      paint(context);
      context.restore();
    }
  }
}

/** Pointed-oval motif (petal or leaf) centered on the origin, along angle. */
function petalPath(context: SpriteCanvas, len: number, wid: number, angle: number) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const steps = 8;
  context.beginPath();
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i <= steps; i++) {
      const t = side === 0 ? i / steps : 1 - i / steps;
      const along = (t - 0.5) * len;
      const half = Math.sin(Math.PI * t) * wid * (side === 0 ? 1 : -1);
      const px = along * cos - half * sin;
      const py = along * sin + half * cos;
      if (side === 0 && i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
  }
  context.closePath();
}

function drawSnowPattern(context: SpriteCanvas, size: number, colors: SeasonalPatternColors) {
  const rand = seededRandom(20261203);
  for (let i = 0; i < 16; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = size * (0.012 + rand() * 0.02);
    const alpha = 0.45 + rand() * 0.55;
    eachWrap(context, size, x, y, (ctx) => {
      circlePath(ctx, 0, 0, r);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colors.primary;
      ctx.fill();
    });
  }
  for (let i = 0; i < 6; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = size * 0.14;
    const angle = -Math.PI / 6 + rand() * 0.2;
    eachWrap(context, size, x, y, (ctx) => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len * Math.cos(angle), len * Math.sin(angle));
      ctx.strokeStyle = colors.soft;
      ctx.lineWidth = Math.max(1, size * 0.008);
      ctx.globalAlpha = 0.16;
      ctx.stroke();
    });
  }
}

function drawPetalsPattern(context: SpriteCanvas, size: number, colors: SeasonalPatternColors) {
  const rand = seededRandom(4102);
  for (let i = 0; i < 12; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = size * (0.07 + rand() * 0.05);
    const wid = size * (0.028 + rand() * 0.016);
    const angle = rand() * Math.PI * 2;
    const fill = rand() < 0.7 ? colors.primary : colors.secondary;
    const alpha = 0.55 + rand() * 0.4;
    eachWrap(context, size, x, y, (ctx) => {
      petalPath(ctx, len, wid, angle);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.fill();
    });
  }
}

function drawHazePattern(context: SpriteCanvas, size: number, colors: SeasonalPatternColors) {
  const rand = seededRandom(777);
  for (let i = 0; i < 5; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const radius = size * (0.1 + rand() * 0.08);
    eachWrap(context, size, x, y, (ctx) => {
      for (let ring = 3; ring >= 1; ring--) {
        circlePath(ctx, 0, 0, (radius * ring) / 3);
        ctx.globalAlpha = (4 - ring) * 0.05;
        ctx.fillStyle = colors.soft;
        ctx.fill();
      }
    });
  }
}

function drawLeavesPattern(context: SpriteCanvas, size: number, colors: SeasonalPatternColors) {
  const rand = seededRandom(911);
  for (let i = 0; i < 9; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = size * (0.12 + rand() * 0.06);
    const wid = size * (0.035 + rand() * 0.015);
    const angle = rand() * Math.PI * 2;
    const fill = rand() < 0.6 ? colors.primary : colors.secondary;
    const alpha = 0.6 + rand() * 0.4;
    eachWrap(context, size, x, y, (ctx) => {
      petalPath(ctx, len, wid, angle);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo((-len / 2) * Math.cos(angle), (-len / 2) * Math.sin(angle));
      ctx.lineTo((len / 2) * Math.cos(angle), (len / 2) * Math.sin(angle));
      ctx.strokeStyle = colors.soft;
      ctx.lineWidth = Math.max(1, size * 0.006);
      ctx.globalAlpha = 0.5;
      ctx.stroke();
    });
  }
}

function drawSeasonalPattern(context: SpriteCanvas, size: number, name: SeasonalPatternName, colors: SeasonalPatternColors) {
  if (name === "snow") drawSnowPattern(context, size, colors);
  else if (name === "petals") drawPetalsPattern(context, size, colors);
  else if (name === "haze") drawHazePattern(context, size, colors);
  else drawLeavesPattern(context, size, colors);
}

/**
 * One seamless seasonal tile. The returned draw paints the tile at 1:1 into a
 * size by size buffer; scale the context by the pixel ratio first if the
 * buffer is larger. Motifs wrap at all four edges, so adjacent tiles match.
 */
export function seasonalPatternSpec(name: SeasonalPatternName, colors: SeasonalPatternColors): SeasonalPatternSpec {
  if (!isSeasonalPatternName(name)) throw new Error(`unknown seasonal pattern: ${name}`);
  const palette = resolvePatternColors(colors);
  return {
    size: PATTERN_TILE_SIZE,
    draw(context: SpriteCanvas, size: number, paint: SeasonalPatternColors = palette): void {
      drawSeasonalPattern(context, size, name, resolvePatternColors(paint));
    },
  };
}
