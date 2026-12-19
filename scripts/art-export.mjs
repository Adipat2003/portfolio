#!/usr/bin/env node
/**
 * Exports the Atlas landmarks from content/atlas.json into standalone SVG
 * files, one per building, each naming its source building in a comment.
 *
 * The geometry is hand-authored inside content/atlas.json. These files are an
 * export of it, so a landmark can be opened and edited on its own. --check
 * verifies the files on disk match what the content model produces, so the
 * export can never drift from the source of truth.
 *
 * Usage: node scripts/art-export.mjs [--check]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const atlas = JSON.parse(readFileSync(join(root, "content", "atlas.json"), "utf8"));
const outDir = join(root, "art");
const check = process.argv.includes("--check");

function stops(g) {
  return g.stops.map((s) => `      <stop offset="${s.offset}" stop-color="${s.color}"/>`).join("\n");
}

function landmarkSvg(b) {
  if (b.angle) {
    const [x, y, width, height] = b.angle.view_box;
    const paths = b.angle.paths.map((path) => {
      const stroke = path.stroke ? ` stroke="${path.stroke}" stroke-width="${path.stroke_width ?? 1}"` : "";
      return `    <path d="${path.d}" fill="${path.fill}"${stroke}/>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${b.name}: ${b.feature}. Authored perspective geometry from content/atlas.json, exported by scripts/art-export.mjs. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.angle.view_box.join(" ")}" width="${width * 2}" height="${height * 2}">
  <title>${b.name}: ${b.feature}</title>
  <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#0b0e18"/>
${paths.join("\n")}
  <path d="${b.angle.outline}" fill="none" stroke="#c99963" stroke-linejoin="round"/>
</svg>
`;
  }
  const fill = `url(#${atlas.building_fill.id})`;
  const [sceneX, sceneY, sceneWidth, sceneHeight] = atlas.viewBox.split(" ").map(Number);
  const coords = [...`${b.d} ${b.extra ?? ""}`.matchAll(/[ML]([\d.]+)\s+([\d.]+)/g)].map((match) => [Number(match[1]), Number(match[2])]);
  // One file per building: frame the building itself, with a small margin, so
  // the standalone export reads as a portrait of that landmark rather than
  // the skyline scene with the building lost inside it.
  const margin = 14;
  const left = Math.max(sceneX, Math.min(...coords.map(([x]) => x)) - margin);
  const right = Math.min(sceneX + sceneWidth, Math.max(...coords.map(([x]) => x)) + margin);
  const top = Math.max(sceneY, Math.min(...coords.map(([, y]) => y)) - margin);
  const bottom = Math.min(sceneY + sceneHeight, Math.max(...coords.map(([, y]) => y)) + margin);
  const crop = [left, top, right - left, bottom - top];
  const windows = atlas.window_lights.filter(([x]) => x >= left && x <= right).map(([x, y]) => `        <rect x="${x}" y="${y}" width="${atlas.window_size[0]}" height="${atlas.window_size[1]}"/>`).join("\n");
  const paths = [
    `      <path d="${b.d}" fill="${fill}" stroke="#3a4a6e" stroke-width="1"/>`,
    `      <g clip-path="url(#landmark-windows)" fill="#e8b04b" opacity=".7">\n${windows}\n      </g>`,
    b.extra && b.extra_fill
      ? `      <path d="${b.extra}" fill="${b.extra_fill}" stroke="none"/>`
      : b.extra
        ? `      <path d="${b.extra}" stroke="${b.extra_stroke}" stroke-width="${b.extra_width}" fill="none"/>`
        : null,
  ]
    .filter(Boolean)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${b.name}: ${b.feature}. Authored geometry from content/atlas.json, exported by scripts/art-export.mjs. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${crop.join(" ")}" width="${crop[2] * 2}" height="${crop[3] * 2}">
  <defs>
    <linearGradient id="${atlas.building_fill.id}" x1="${atlas.building_fill.x1}" y1="${atlas.building_fill.y1}" x2="${atlas.building_fill.x2}" y2="${atlas.building_fill.y2}">
${stops(atlas.building_fill)}
    </linearGradient>
    <clipPath id="landmark-windows"><path d="${b.d}"/></clipPath>
  </defs>
  <rect x="${crop[0]}" y="${crop[1]}" width="${crop[2]}" height="${crop[3]}" fill="#0b0e18"/>
  <g>
    <title>${b.name}: ${b.feature}</title>
${paths}
  </g>
</svg>
`;
}

/**
 * Willis Tower -> willis-tower, Marina City (west) -> marina-city-west.
 * Parenthesised qualifiers are kept, so two halves of one building stay
 * distinct files instead of overwriting each other.
 */
function slugify(name) {
  return name
    .toLowerCase()
    .replace(/\(([^)]*)\)/g, "-$1")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

const expected = new Map();
for (const b of atlas.buildings) {
  expected.set(`${slugify(b.name)}.svg`, landmarkSvg(b));
}

if (expected.size !== atlas.buildings.length) {
  console.error(
    `art-export: ${atlas.buildings.length} landmarks collide into ${expected.size} filenames`,
  );
  process.exit(1);
}

if (check) {
  let drift = 0;
  for (const [name, want] of expected) {
    let have = null;
    try {
      have = readFileSync(join(outDir, name), "utf8");
    } catch {
      console.error(`MISSING art/${name}`);
      drift += 1;
      continue;
    }
    if (have !== want) {
      console.error(`STALE   art/${name}`);
      drift += 1;
    }
  }
  if (drift) {
    process.exit(1);
  }
  console.log(`art-export: check PASS (${expected.size} landmarks)`);
} else {
  mkdirSync(outDir, { recursive: true });
  for (const [name, svg] of expected) {
    writeFileSync(join(outDir, name), svg);
  }
  console.log(`art-export: wrote ${expected.size} landmarks to art/`);
}
