import styles from "./AtlasCaseStudy.module.css";

const sourceBase = "https://github.com/Adipat2003/portfolio/blob/main/";
const chapters = [
	{
		number: "01",
		title: "One record, two ways in",
		body: "projects.json is the project source for Dispatch, detail pages, station cards, and guide retrieval. atlas.json supplies station labels and geometry. The typed loader joins each station slug to a published project and fails the build when that join is invalid.",
		sources: [["project records", "content/projects.json"], ["typed joins", "src/content/load.ts"], ["Atlas geometry", "content/atlas.json"]],
	},
	{
		number: "02",
		title: "A ride is an authored itinerary",
		body: "The featured ride and line chapters are declared in atlas-walkthrough.ts. AtlasRide turns native page scroll into bounded chapter progress, stop arrivals, and camera positions. Stop pills jump to named phases, while returning from a project restores the saved chapter and phase.",
		sources: [["chapter data", "src/content/atlas-walkthrough.ts"], ["ride state", "src/components/atlas/AtlasRide.tsx"], ["route geometry", "src/lib/atlas-guided-route.ts"]],
	},
	{
		number: "03",
		title: "Different renderers, shared coordinates",
		body: "The guided city view and free-roam map use the same Chicago coordinate frame. Explore uses MapLibre with the checked-in city meshes and route overlays. If that renderer cannot start, the illustrated riverfront remains available. Authored SVG landmarks and map data stay versioned as source.",
		sources: [["Explore renderer", "src/components/atlas/AtlasMapLibreExplore.tsx"], ["renderer selection", "src/components/atlas/WillisRiverfront.tsx"], ["mesh notes", "docs/atlas-city-mesh.md"]],
	},
	{
		number: "04",
		title: "A guide with bounded evidence",
		body: "The guide retrieves from the same portfolio records shown on the page. Answers keep their source labels, avoid upgrading projected or self-reported figures, and return a service-unavailable fallback when the optional service cannot answer. It is a reading path over published facts, not a second project database.",
		sources: [["retrieval rules", "src/content/retrieval.ts"], ["guide prompts", "src/components/AskPrompts.tsx"], ["evidence policy", "docs/ai-exposure.md"]],
	},
	{
		number: "05",
		title: "Static first, enhancement layered on",
		body: "Next exports the project pages and Dispatch as static HTML. The Atlas adds client-side interaction after load; direct project URLs, section links, and the Dispatch remain readable without the map runtime. Browser checks exercise stop geometry, filtering, navigation return, touch, keyboard, and reduced motion.",
		sources: [["facade boundary", "src/components/FacadeSwitch.tsx"], ["static route", "src/app/projects/[slug]/page.tsx"], ["project scripts", "package.json"]],
	},
] as const;

export default function AtlasCaseStudy() {
	return (
		<section className={styles.caseStudy} aria-labelledby="atlas-build-title">
			<header>
				<p className={styles.eyebrow}>Behind the build</p>
				<h2 id="atlas-build-title">How the Atlas is put together</h2>
				<p>The city is a presentation layer over a portfolio model. These links point to the public source for each implementation decision.</p>
			</header>
			<ol className={styles.chapters}>
				{chapters.map((chapter) => (
					<li key={chapter.number}>
						<span className={styles.number}>{chapter.number}</span>
						<div>
							<h3>{chapter.title}</h3>
							<p>{chapter.body}</p>
							<ul aria-label={`Source files for ${chapter.title}`}>
								{chapter.sources.map(([label, path]) => <li key={path}><a href={`${sourceBase}${path}`}>{label}<span aria-hidden="true"> ↗</span></a></li>)}
							</ul>
						</div>
					</li>
				))}
			</ol>
		</section>
	);
}
