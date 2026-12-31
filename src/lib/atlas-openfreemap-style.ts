import type { StyleSpecification } from "maplibre-gl";

const SHIELD_LAYER_IDS = new Set([
	"highway-shield-non-us",
	"highway-shield-us-interstate",
	"road_shield_us",
]);

/** Guard the upstream ref_length comparison when a tile omits that property. */
export function normalizeOpenFreeMapShieldFilters(style: StyleSpecification): StyleSpecification {
	const layers = style.layers.map((layer) => {
		if (!SHIELD_LAYER_IDS.has(layer.id) || !("filter" in layer) || !Array.isArray(layer.filter)) return layer;
		const filter = layer.filter as unknown[];
		const lengthFilter = filter[1];
		if (filter[0] !== "all" || !Array.isArray(lengthFilter) || lengthFilter[0] !== "<=" || !Array.isArray(lengthFilter[1]) ||
			lengthFilter[1][0] !== "get" || lengthFilter[1][1] !== "ref_length" || typeof lengthFilter[2] !== "number") return layer;
		const safeLengthFilter = ["<=", ["number", ["get", "ref_length"], lengthFilter[2] + 1], lengthFilter[2]];
		return { ...layer, filter: [filter[0], safeLengthFilter, ...filter.slice(2)] } as unknown as typeof layer;
	});
	return { ...style, layers };
}
