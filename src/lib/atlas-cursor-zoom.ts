export type CameraRay = {
	eye: readonly [number, number, number];
	right: readonly [number, number, number];
	up: readonly [number, number, number];
	back: readonly [number, number, number];
	focal: readonly [number, number];
	shift: number;
};

export type PinchPoint = { clientX: number; clientY: number };

const MAX_GROUND_ANCHOR_DISTANCE = 60_000;

/** Intersect the camera ray through a canvas point with the city ground plane. */
export function groundPointAt(camera: CameraRay, x: number, y: number, width: number, height: number): readonly [number, number] | null {
	if (!(width > 0 && height > 0) || x < 0 || x > width || y < 0 || y > height || camera.eye[1] <= 0) return null;
	const horizontal = (2 * x) / width - 1 - camera.shift;
	const vertical = 1 - (2 * y) / height;
	const direction: [number, number, number] = [0, 1, 2].map((axis) =>
		-camera.back[axis] + horizontal * camera.focal[0] * camera.right[axis] + vertical * camera.focal[1] * camera.up[axis]) as [number, number, number];
	if (direction[1] >= -1e-6) return null;
	const distance = -camera.eye[1] / direction[1];
	if (!Number.isFinite(distance) || distance <= 0 || distance > MAX_GROUND_ANCHOR_DISTANCE) return null;
	return [camera.eye[0] + direction[0] * distance, camera.eye[2] + direction[2] * distance];
}

/** Shift the camera focus so the same ground point stays beneath the pointer. */
export function panForZoomAnchor(before: CameraRay, after: CameraRay, pan: readonly [number, number], x: number, y: number, width: number, height: number): readonly [number, number] | null {
	const oldPoint = groundPointAt(before, x, y, width, height);
	const newPoint = groundPointAt(after, x, y, width, height);
	if (!oldPoint || !newPoint) return null;
	return [pan[0] + oldPoint[0] - newPoint[0], pan[1] + oldPoint[1] - newPoint[1]];
}

export function measurePinch(first: PinchPoint, second: PinchPoint) {
	return {
		x: (first.clientX + second.clientX) / 2,
		y: (first.clientY + second.clientY) / 2,
		span: Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)),
	};
}
