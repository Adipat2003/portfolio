"use client";

import type { MouseEvent } from "react";
import type { AskContext } from "@/content/ask-context";
import { askWithSharedGuide } from "./AskPrompts";

export default function ProjectAskLink({ slug, title, className }: { slug: string; title: string; className?: string }) {
	const context: AskContext = { kind: "project", projectSlug: slug, projectTitle: title };
	const openAsk = (event: MouseEvent<HTMLAnchorElement>) => {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		askWithSharedGuide(undefined, context);
	};

	return <a className={className} href="/portfolio/#f1-ask" onClick={openAsk}>Ask AI about this project <span aria-hidden="true">↗</span></a>;
}
