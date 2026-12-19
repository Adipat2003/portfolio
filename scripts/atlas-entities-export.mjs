#!/usr/bin/env node
// Export the authored Atlas entity models and record their provenance.
// Run from the repository root: node scripts/atlas-entities-export.mjs
// Sculta is an authoring-time tool only. Nothing it produces enters package.json.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "models/atlas-entities");
const models = readdirSync(source).filter((name) => name.endsWith(".sculta")).sort();
if (!models.length) throw new Error("No .sculta sources found in models/atlas-entities");

const report = { tool: "sculta-3d", view: "quad", size: 1024, models: [] };
for (const model of models) {
	const base = model.slice(0, -".sculta".length);
	const script = resolve(source, model);
	const output = execFileSync("npx", ["-y", "sculta-3d", "eval", "--scene", "--strict",
		"--out", `${base}.obj`, "--render", `${base}.png`, "--view", "quad", "--size", "1024",
		"--draw", `${base}.svg`, model], { cwd: source, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
	const parts = [];
	for (const line of output.split("\n")) {
		const match = /^-\s+(\S+):\s+V=(\d+)\s+F=(\d+)\s+WT=(\S+)\s+NM=(\d+)\s+B=(\d+)\s+g=(\d+)\s+vol=([-\d.e+]+)\s+bbox=\[([^\]]+)\]\.\.\[([^\]]+)\]/.exec(line);
		if (!match) continue;
		const [, name, vertices, faces, watertight, nonmanifold, , , volume, low, high] = match;
		const point = (value) => value.split(",").map(Number);
		parts.push({ name, vertices: Number(vertices), faces: Number(faces), watertight, nonManifoldEdges: Number(nonmanifold), volume: Number(volume), bounds: { low: point(low), high: point(high) } });
	}
	if (parts.length < 1) throw new Error(`${model}: expected at least one exported part`);
	for (const part of parts) {
		if (part.watertight !== "ok") throw new Error(`${model}: ${part.name} is not watertight`);
		if (part.nonManifoldEdges !== 0) throw new Error(`${model}: ${part.name} has non-manifold edges`);
	}
	report.models.push({ model: base, source: `models/atlas-entities/${model}`, obj: `models/atlas-entities/${base}.obj`, preview: `models/atlas-entities/${base}.png`, blueprint: `models/atlas-entities/${base}.svg`, parts });
	if (![".obj", ".png", ".svg"].every((suffix) => existsSync(resolve(source, base + suffix)))) {
		throw new Error(`${model}: export did not write every artifact`);
	}
}
writeFileSync(resolve(source, "export-report.json"), `${JSON.stringify(report, null, 1)}\n`);
console.log(`atlas-entities-export: ${report.models.length} models exported with WT=ok and zero non-manifold edges`);
for (const model of report.models) {
	const faces = model.parts.reduce((sum, part) => sum + part.faces, 0);
	console.log(`  ${model.model}: ${model.parts.length} parts, ${faces} faces, ${model.parts.map((part) => part.name).join("/")}`);
}
