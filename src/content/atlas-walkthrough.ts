/**
 * Editorial spec for the Atlas walkthrough: the featured itinerary, the eight
 * line chapters, and their copy. Stop names, route colors and geometry are
 * derived from content/cta-network.json at build time; this file only records
 * order and words, so the tour stays diffable source like every other record.
 * The Dispatch renders the same chapter copy through LandmarksList.
 */

export type ChapterId = "featured" | "blue" | "red" | "brn" | "g" | "org" | "p" | "pink" | "y";

/** One designated stop on a chapter, in travel order. */
export type WalkthroughStop = {
	/** CTA station id from content/cta-network.json, or "terminal". */
	id: string;
	/** Project slug from content/projects.json when the stop carries a project. */
	slug?: string;
	/** Main landmark for the station panel: a building in art/ and atlas.json. */
	landmark?: string;
	/** Landmarks named as nearby, never as buildings at the station. */
	nearby?: readonly string[];
};

export type ChapterSpec = {
	id: ChapterId;
	/** Written line name for the transit sign, e.g. "Blue Line". */
	name: string;
	/** Route menu subtitle, e.g. "Downtown subway". */
	title: string;
	/** Station-panel direction: what the chapter's panels emphasize. */
	direction: string;
	stops: readonly WalkthroughStop[];
};

const TERMINAL_STOP: WalkthroughStop = { id: "terminal" };

export const FEATURED_CHAPTER: ChapterSpec = {
	id: "featured",
	name: "Blue Line to Red Line",
	title: "The featured ride",
	direction: "One project per stop, west to east, with the Jackson transfer on foot.",
	stops: [
		{ id: "40380", slug: "offline-sync-engine" },
		{ id: "40370", slug: "cross-platform-rollout" },
		{ id: "40790", slug: "inspection-platform-api" },
		{ id: "40070", slug: "ece391-os-kernel" },
		{ id: "40560", slug: "supervised-automation" },
		{ id: "41090", slug: "legacy-report-pipeline" },
		{ id: "41660", slug: "cs411-la-crime", nearby: ["Aqua Tower"] },
		{ id: "40330", landmark: "Marina City (east)" },
		{ id: "41450", nearby: ["Tribune Tower", "Wrigley Building (north tower)"] },
		TERMINAL_STOP,
	],
};

/** Blue and Red chapters reuse the featured route's project cards. */
export const CHAPTERS: readonly ChapterSpec[] = [
	{
		id: "blue",
		name: "Blue Line",
		title: "Downtown subway",
		direction: "The featured project cards on the real subway platform approach.",
		stops: [
			{ id: "40380", slug: "offline-sync-engine" },
			{ id: "40370", slug: "cross-platform-rollout" },
			{ id: "40790", slug: "inspection-platform-api" },
			{ id: "40070", slug: "ece391-os-kernel" },
		],
	},
	{
		id: "red",
		name: "Red Line",
		title: "North through downtown",
		direction: "The featured project and skyline cards along the State Street subway.",
		stops: [
			{ id: "40560", slug: "supervised-automation" },
			{ id: "41090", slug: "legacy-report-pipeline" },
			{ id: "41660", slug: "cs411-la-crime", nearby: ["Aqua Tower"] },
			{ id: "40330", landmark: "Marina City (east)" },
			{ id: "41450", nearby: ["Tribune Tower", "Wrigley Building (north tower)"] },
		],
	},
	{
		id: "brn",
		name: "Brown Line",
		title: "Cross the river",
		direction: "The Wells Street Bridge crossing, then the elevated Mart platform.",
		stops: [
			{ id: "40730" },
			{ id: "40460", landmark: "Merchandise Mart" },
			{ id: "40710" },
		],
	},
	{
		id: "g",
		name: "Green Line",
		title: "West into the Loop",
		direction: "The elevated alignment and the river approach into the Loop.",
		stops: [
			{ id: "40170" },
			{ id: "41510" },
			{ id: "41160" },
			{ id: "40380" },
		],
	},
	{
		id: "org",
		name: "Orange Line",
		title: "South Loop to downtown",
		direction: "The Loop approach, with the Board of Trade nearby at Quincy.",
		stops: [
			{ id: "41400" },
			{ id: "40850" },
			{ id: "40040", nearby: ["Chicago Board of Trade"] },
		],
	},
	{
		id: "pink",
		name: "Pink Line",
		title: "West Loop approach",
		direction: "The shared Green and Pink alignment on the Loop 'L'.",
		stops: [
			{ id: "40170" },
			{ id: "41510" },
			{ id: "41160" },
			{ id: "40380" },
		],
	},
	{
		id: "p",
		name: "Purple Line",
		title: "Express north",
		direction: "The express variant north of the Loop to Howard.",
		stops: [
			{ id: "40460" },
			{ id: "40710" },
			{ id: "41220" },
			{ id: "40540" },
			{ id: "40900" },
		],
	},
	{
		id: "y",
		name: "Yellow Line",
		title: "Skokie branch",
		direction: "The Skokie branch, shown as a labeled schematic outside 3D coverage.",
		stops: [
			{ id: "40900" },
			{ id: "41680" },
			{ id: "40140" },
		],
	},
];

export const CHAPTER_BY_ID: Record<ChapterId, ChapterSpec> = {
	featured: FEATURED_CHAPTER,
	blue: CHAPTERS[0],
	red: CHAPTERS[1],
	brn: CHAPTERS[2],
	g: CHAPTERS[3],
	org: CHAPTERS[4],
	pink: CHAPTERS[5],
	p: CHAPTERS[6],
	y: CHAPTERS[7],
};

/** Chapter suggested after the featured ride ends. */
export const NEXT_CHAPTER: ChapterId = "brn";

/** The chooser on #atlas: a preview with two equal choices. */
export const WALKTHROUGH_CHOOSER = {
	heading: "How would you like to see Chicago?",
	lede: "Take a guided ride through the work, or step off the train and explore the city at your own pace.",
	ride: { label: "Ride the L", description: "A stop-by-stop story, guided by the CTA network." },
	explore: { label: "Explore Chicago", description: "Free roam with map, place, season, and time controls." },
} as const;

/**
 * The Wells Street Bridge shot. The Brown Line crossing is a route fact from
 * the checked-in CTA geometry; the caption cites the CTA reference that
 * documents the crossing, and makes no schedule claim.
 */
export const WELLS_STREET_BRIDGE = {
	caption: "The Brown Line crosses the Chicago River on the Wells Street Bridge.",
	source: "CTA historical calendar",
	sourceUrl: "https://www.transitchicago.com/assets/1/6/historical_calendar_2025.pdf#page=13",
	/** The reveal runs between these two designated stations. */
	from: "40730",
	to: "40460",
} as const;

/** The Jackson transfer is a walking leg between two projected platforms. */
export const JACKSON_TRANSFER = {
	from: "40070",
	to: "40560",
	label: "Transfer to the Red Line at Jackson",
} as const;

/** Labeled schematic note for stops outside verified 3D coverage. */
export const SCHEMATIC_NOTE = "Labeled schematic: outside the detailed 3D coverage.";
