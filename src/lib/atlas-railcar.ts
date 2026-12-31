import { RAIL_CAR_LENGTH } from "./atlas-guided-route";
import type { riverCamera } from "./atlas-river-renderer";

type Point = readonly [number, number, number];
type Face = { vertices: Point[]; normal: Point; material: "steel" | "rubber"; details: { vertices: Point[]; material: string }[] };

const halfLength = 11;
const modelScale = RAIL_CAR_LENGTH / (2 * halfLength);
export const RAIL_ELEVATION = -3;
// The stainless-steel CTA 7000-series profile, widened slightly for the Atlas scale.
const section = [[-2.15, 0], [2.15, 0], [2.15, 4.5], [1.45, 5.25], [-1.45, 5.25], [-2.15, 4.5]] as const;
const edges: Point[] = [[0, -1, 0], [0, 0, 1], [0, .7, .7], [0, 1, 0], [0, .7, -.7], [0, 0, -1]];
const sides: Face[] = section.map(([z, y], edge) => {
	const [nextZ, nextY] = section[(edge + 1) % section.length];
	const details: Face["details"] = [];
	if (edge === 1 || edge === 5) {
		const panel = (left: number, right: number, low: number, high: number): Point[] =>
			[[left, low, z], [right, low, z], [right, high, z], [left, high, z]];
		for (const start of [-9.8, -6, -2.2, 1.6, 5.4, 9.2]) {
			details.push({ material: "glass", vertices: panel(start, Math.min(start + 2.6, 10.25), 2.78, 4.12) });
		}
		for (const x of [-7, 0, 7]) {
			details.push({ material: "seam", vertices: panel(x, x + .18, 1.1, 4.3) });
		}
		details.push({ material: "route", vertices: panel(-10.4, 10.4, 2.3, 2.55) });
		details.push({ material: "rubber", vertices: panel(-10.7, 10.7, 0, .74) });
	}
	if (edge === 3) {
		for (const x of [-7.7, 5.4]) {
			details.push({ material: "seam", vertices: [[x, y, -.82], [x + 2.3, y, -.82], [x + 2.3, y, .82], [x, y, .82]] });
		}
	}
	return {
		material: edge === 0 ? "rubber" : "steel",
		normal: edges[edge], details,
		vertices: [[-halfLength, y, z], [halfLength, y, z], [halfLength, nextY, nextZ], [-halfLength, nextY, nextZ]],
	};
});
const ends: Face[] = [-1, 1].map((direction) => {
	const x = direction * halfLength;
	const panel = (lo: number, hi: number, low: number, high: number): Point[] =>
		[[x, low, lo], [x, low, hi], [x, high, hi], [x, high, lo]];
	return {
		normal: [direction, 0, 0], material: "steel",
		vertices: section.map(([z, y]) => [x, y, z]),
		details: [
			{ material: "glass", vertices: panel(-1.9, 1.9, 2.52, 4.28) },
			{ material: "route", vertices: panel(-.56, .56, 3.55, 3.95) },
			...[-1.48, 1.48].map((z) => ({
				material: direction > 0 ? "headlight" : "taillight", vertices: panel(z - .29, z + .29, 1.24, 1.83),
			})),
		],
	};
});
const faces = [...sides, ...ends];
const palette: Record<string, string> = {
	rubber: "#293742", glass: "#172b3a", seam: "#596e7b", headlight: "#fff2c6", taillight: "#fe7062",
};

const rgb = (hex: string): Point => [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset + 1, offset + 3), 16) / 255) as unknown as Point;

/** World-space triangles for the shared WebGL depth buffer. */
export function railcarWorldVertices(car: { point: readonly [number, number]; heading: number }, lineColor: string) {
	const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
	const rotate = ([x, y, z]: Point): Point => [x * cos - z * sin, y, x * sin + z * cos];
	const at = (local: Point): Point => {
		const [x, y, z] = rotate(local);
		return [car.point[0] + modelScale * x, RAIL_ELEVATION + modelScale * y, car.point[1] + modelScale * z];
	};
	const result: number[] = [];
	const add = (vertices: Point[], hex: string) => {
		const color = rgb(hex);
		for (let i = 1; i < vertices.length - 1; i += 1) {
			for (const local of [vertices[0], vertices[i], vertices[i + 1]]) result.push(...at(local), ...color, 1);
		}
	};
	for (const face of faces) {
		const base = face.material === "steel" ? "#aebfca" : palette[face.material];
		add(face.vertices, base);
		for (const detail of face.details) add(detail.vertices, detail.material === "route" ? lineColor : palette[detail.material]);
	}
	return result;
}

/** Thin world-space quads let CTA lines share the city's actual depth test. */
export function railRouteWorldVertices(segments: readonly (readonly [number, number, number, number, string])[], y = RAIL_ELEVATION) {
	const result: number[] = [];
	for (const [x1, z1, x2, z2, hex] of segments) {
		const length = Math.hypot(x2 - x1, z2 - z1);
		if (!length) continue;
		const dx = (z2 - z1) * 3 / length, dz = (x1 - x2) * 3 / length;
		const color = [...rgb(hex), 1];
		const a: Point = [x1 + dx, y, z1 + dz], b: Point = [x1 - dx, y, z1 - dz];
		const c: Point = [x2 - dx, y, z2 - dz], d: Point = [x2 + dx, y, z2 + dz];
		for (const point of [a, b, c, a, c, d]) result.push(...point, ...color);
	}
	return result;
}

export function projectRailcar(
	car: { point: readonly [number, number]; heading: number },
	camera: ReturnType<typeof riverCamera>,
	width: number,
	height: number,
	sun: Point,
	daylight: number,
	color: string,
) {
	const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
	const rotate = ([x, y, z]: Point): Point => [x * cos - z * sin, y, x * sin + z * cos];
	const at = (local: Point): Point => {
		const [x, y, z] = rotate(local);
		// Match the route overlay datum so the car stays seated on its track.
		return [car.point[0] + modelScale * x, RAIL_ELEVATION + modelScale * y, car.point[1] + modelScale * z];
	};
	if (faces.some(({ vertices }) => vertices.some((vertex) => camera.depthOf(at(vertex)) <= 4))) return [];
	const project = (vertices: Point[]) => vertices.map((vertex) => {
		const [u, v] = camera.project(at(vertex));
		return `${(u * width).toFixed(2)},${(v * height).toFixed(2)}`;
	}).join(" ");
	return faces.flatMap(({ vertices, normal, material, details }) => {
		const direction = rotate(normal);
		const origin = at(vertices[0]);
		const dot = (p: Point) => direction[0] * p[0] + direction[1] * p[1] + direction[2] * p[2];
		if (dot([camera.eye[0] - origin[0], camera.eye[1] - origin[1], camera.eye[2] - origin[2]]) <= 0) return [];
		const exposure = .67 + normal[1] * .17 + daylight * (.045 + .14 * Math.max(0, dot(sun)));
		const shade = material === "steel" ? `rgb(${[208, 224, 233].map((channel) => Math.round(channel * exposure)).join(" ")})` : palette[material];
		return [
			{ points: project(vertices), fill: shade, shell: true },
			...details.map(({ vertices, material }) => ({
				points: project(vertices), fill: material === "route" ? color : palette[material], shell: false,
			})),
		];
	});
}
