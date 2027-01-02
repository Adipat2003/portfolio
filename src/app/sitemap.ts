import type { MetadataRoute } from "next";
import { publishedProjects } from "@/content/load";

const siteRoot = "https://adipat2003.github.io/portfolio";
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
	return [
		{ url: `${siteRoot}/` },
		...publishedProjects.map(({ slug }) => ({ url: `${siteRoot}/projects/${slug}/` })),
	];
}
