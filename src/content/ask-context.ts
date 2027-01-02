export type AskContext =
  | { kind: "project"; projectSlug: string; projectTitle?: string; chapterId?: string; stationId?: string }
  | { kind: "station"; stationId: string; stationName?: string; chapterId?: string; projectSlug?: string }
  | { kind: "landmark"; landmarkId: string; landmarkName?: string }
  | { kind: "discovery"; discoveryId: string; discoveryTitle?: string };

export type AskContextCatalog = {
  projects: Array<{ slug: string; title: string; problem?: string | null; role?: string | null; outcome?: string | null; figures: unknown[] }>;
  stations: Array<{ id: string; name: string; routes: string[] }>;
  chapters: Array<{ id: string; name: string; stops: Array<{ id: string; slug?: string }> }>;
  landmarks: Array<{ id: string; name: string }>;
  discoveries: Array<{ id: string; title: string; neighborhood: string }>;
};

/** Accept IDs only when they resolve to records already present in the page corpus. */
export function normalizeAskContext(value: unknown, catalog: AskContextCatalog): AskContext | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const chapter = typeof raw.chapterId === "string" ? catalog.chapters.find((item) => item.id === raw.chapterId) : undefined;
  const stationId = typeof raw.stationId === "string" ? raw.stationId : undefined;
  const station = stationId ? catalog.stations.find((item) => item.id === stationId) : undefined;

  if (raw.kind === "project" && typeof raw.projectSlug === "string") {
    const project = catalog.projects.find((item) => item.slug === raw.projectSlug);
    if (!project) return null;
    const routeStop = chapter?.stops.find((stop) => stop.slug === project.slug && (!stationId || stop.id === stationId));
    return {
      kind: "project",
      projectSlug: project.slug,
      projectTitle: project.title,
      ...(routeStop && chapter ? { chapterId: chapter.id, stationId: routeStop.id } : {}),
    };
  }

  if (raw.kind === "station" && station) {
    const routeStop = chapter?.stops.find((stop) => stop.id === station.id);
    const requestedProject = typeof raw.projectSlug === "string" ? catalog.projects.find((item) => item.slug === raw.projectSlug) : undefined;
    const projectSlug = routeStop?.slug ?? requestedProject?.slug;
    return {
      kind: "station",
      stationId: station.id,
      stationName: station.name,
      ...(chapter && routeStop ? { chapterId: chapter.id } : {}),
      ...(projectSlug ? { projectSlug } : {}),
    };
  }

  if (raw.kind === "landmark" && typeof raw.landmarkId === "string") {
    const landmark = catalog.landmarks.find((item) => item.id === raw.landmarkId);
    return landmark ? { kind: "landmark", landmarkId: landmark.id, landmarkName: landmark.name } : null;
  }

  if (raw.kind === "discovery" && typeof raw.discoveryId === "string") {
    const discovery = catalog.discoveries.find((item) => item.id === raw.discoveryId);
    return discovery ? { kind: "discovery", discoveryId: discovery.id, discoveryTitle: discovery.title } : null;
  }

  return null;
}

/** Read only stable IDs from the rendered page, never user text or external URLs. */
export function readAskContextFromDom(documentRef: Document): AskContext | null {
  const projectMatch = documentRef.location.pathname.match(/^\/portfolio\/projects\/([^/]+)\/?$/);
  if (projectMatch) {
    try { return { kind: "project", projectSlug: decodeURIComponent(projectMatch[1]) }; }
    catch { return null; }
  }

  const atlas = documentRef.querySelector<HTMLElement>("#view-atlas .willis-riverfront");
  if (!atlas) return null;
  const kind = atlas.dataset.contextKind;
  const id = atlas.dataset.contextId;
  const chapterId = atlas.dataset.guideChapter;
  if (kind === "project" && id) {
    return { kind: "project", projectSlug: id, chapterId, stationId: atlas.dataset.guideStop };
  }
  if (kind === "discovery" && id) return { kind: "discovery", discoveryId: id };
  if (kind === "landmark" && id) return { kind: "landmark", landmarkId: id };
  if (kind === "station" && id) return { kind: "station", stationId: id, chapterId };
  if (atlas.dataset.mode === "guide" && atlas.dataset.guideStop && atlas.dataset.guideStop !== "terminal") {
    return { kind: "station", stationId: atlas.dataset.guideStop, chapterId };
  }
  return null;
}

/** Follow-up prompts are created only when the corresponding field exists in the verified record. */
export function askContextSuggestions(context: AskContext | null, catalog: AskContextCatalog): string[] {
  if (!context) return [];
  if (context.kind === "project") {
    const project = catalog.projects.find((item) => item.slug === context.projectSlug);
    if (!project) return [];
    const questions: string[] = [];
    if (project.problem) questions.push(`What problem did ${project.title} address?`);
    if (project.role) questions.push(`What was Aditya's role in ${project.title}?`);
    if (project.outcome || project.figures.length) questions.push(`What results are recorded for ${project.title}?`);
    return questions.slice(0, 3);
  }
  if (context.kind === "station") {
    const station = catalog.stations.find((item) => item.id === context.stationId);
    const project = context.projectSlug ? catalog.projects.find((item) => item.slug === context.projectSlug) : undefined;
    if (!station) return [];
    const questions = [`Which CTA lines serve ${station.name}?`];
    if (project) questions.push(`What project is connected to ${station.name}?`);
    return questions;
  }
  if (context.kind === "discovery") {
    const discovery = catalog.discoveries.find((item) => item.id === context.discoveryId);
    return discovery ? [`What does the field note say about ${discovery.title}?`, `Where is ${discovery.title}?`] : [];
  }
  const landmark = catalog.landmarks.find((item) => item.id === context.landmarkId);
  return landmark ? [`Where does the Atlas show ${landmark.name}?`] : [];
}
