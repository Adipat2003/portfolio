import type { FeatureCollection, Point as GeoPoint } from "geojson";
import { coordinateFromRiverPoint } from "./atlas-geo";
import { guidedTrainOn, type ChapterRoute } from "./atlas-guided-route";
import { spriteImageName } from "../content/train-sprite";

/** Map features for the authored walkthrough train, never live CTA positions. */
export function guidedTrainMapData(route?: ChapterRoute, progress = 0): FeatureCollection<GeoPoint> {
	if (!route) return { type: "FeatureCollection", features: [] };
	const train = guidedTrainOn(route, progress);
	return {
		type: "FeatureCollection",
		features: train.cars.map((car, index) => {
			const point = coordinateFromRiverPoint(car.point[0], car.point[1]);
			return {
				type: "Feature",
				properties: { id: index, sprite: spriteImageName(train.color), bearing: car.heading * 180 / Math.PI - 90 },
				geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
			};
		}),
	};
}
