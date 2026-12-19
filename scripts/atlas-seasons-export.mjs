#!/usr/bin/env node
// Export authored seasonal 3D accents with the temporary Sculta CLI.
// Run from the repository root: node scripts/atlas-seasons-export.mjs
import { execFileSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const dir = resolve(root, "models/atlas-seasons");
const sources = readdirSync(dir).filter((name) => name.endsWith(".sculta")).sort();
const report = { tool: "sculta-3d", version: execFileSync("npx", ["-y", "sculta-3d", "--version"], { encoding: "utf8" }).trim(), elements: [] };
for (const source of sources) {
  const base = source.slice(0, -7);
  const output = execFileSync("npx", ["-y", "sculta-3d", "eval", "--scene", "--strict", "--out", `${base}.obj`, "--render", `${base}.png`, "--draw", `${base}.svg`, "--view", "quad", "--size", "512", source], { cwd: dir, encoding: "utf8" });
  const parts = [...output.matchAll(/^-\s+(\S+):\s+V=(\d+)\s+F=(\d+)\s+WT=(\S+)\s+NM=(\d+)/gm)].map(([, name, vertices, faces, watertight, nonManifoldEdges]) => ({ name, vertices: Number(vertices), faces: Number(faces), watertight, nonManifoldEdges: Number(nonManifoldEdges) }));
  if (!parts.length || parts.some((part) => part.watertight !== "ok" || part.nonManifoldEdges !== 0)) throw Error(`${source}: invalid manifold export`);
  report.elements.push({ source: `models/atlas-seasons/${source}`, mesh: `models/atlas-seasons/${base}.obj`, preview: `models/atlas-seasons/${base}.png`, blueprint: `models/atlas-seasons/${base}.svg`, parts });
}
if (report.elements.length !== 4) throw Error(`Expected four seasonal elements, found ${report.elements.length}`);
writeFileSync(resolve(dir, "export-report.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(`atlas-seasons-export: ${report.elements.length} seasonal models, all parts watertight with zero non-manifold edges`);
