import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { projects, site } from "@/content/load";
import ProjectReturnLink from "@/components/ProjectReturnLink";
import styles from "./project-detail.module.css";

export function generateStaticParams() {
  return projects.flatMap(({ slug, legacy_slug }) =>
    legacy_slug ? [{ slug }, { slug: legacy_slug }] : [{ slug }],
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const project = projects.find((p) => p.slug === slug || p.legacy_slug === slug);
  return {
    title: project ? `${project.title} | Aditya Patel` : "Not found",
    ...(project ? {
      description: project.summary,
      alternates: { canonical: `/projects/${project.slug}/` },
      openGraph: {
        type: "article",
        url: `/projects/${project.slug}/`,
        title: `${project.title} | Aditya Patel`,
        description: project.summary,
      },
      twitter: {
        card: "summary",
        title: `${project.title} | Aditya Patel`,
        description: project.summary,
      },
    } : {}),
  };
}

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const project = projects.find((p) => p.slug === slug || p.legacy_slug === slug);
  if (!project) notFound();
  if (project.legacy_slug === slug) {
    const href = `/portfolio/projects/${project.slug}/`;
    return (
      <main className="wrap detail-body">
        <meta httpEquiv="refresh" content={`0;url=${href}`} />
        <p>Go to <a href={href}>{project.title}</a>.</p>
      </main>
    );
  }

  const steps = project.approach.length > 0 ? project.approach : null;
  const relatedExperienceSlugs = new Set(
    site.experience
      .filter((experience) => experience.case_studies?.includes(project.slug))
      .flatMap((experience) => experience.case_studies ?? [])
      .filter((slug) => slug !== project.slug),
  );
  const broadTags = new Set(["personal", "school"]);
  const relatedProjects = projects
    .filter((candidate) => candidate.slug !== project.slug && candidate.status !== "pending-content")
    .map((candidate) => ({
      project: candidate,
      sharedTags: candidate.tags.filter((tag) => project.tags.includes(tag) && !broadTags.has(tag)),
      sameExperience: relatedExperienceSlugs.has(candidate.slug),
    }))
    .filter(({ sharedTags, sameExperience }) => sharedTags.length > 0 || sameExperience)
    .sort((a, b) => Number(b.sameExperience) - Number(a.sameExperience) || b.sharedTags.length - a.sharedTags.length || a.project.title.localeCompare(b.project.title))
    .slice(0, 3);

  return (
    <div className={styles.page}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className={`detail-head ${styles.head}`}>
        <div className={`wrap ${styles.headInner}`}>
          <p className={`back ${styles.back}`}>
            <ProjectReturnLink slug={project.slug} />
          </p>
          <div className={styles.meta}>
            {project.course ? <span className="kicker">{project.course}</span> : null}
            <span className="kicker">{project.line} line</span>
          </div>
          <h1>{project.title}</h1>
          <p className={`lede ${styles.lede}`}>{project.summary}</p>
          {project.github ? <p className={styles.source}><a href={project.github}>View source on GitHub <span aria-hidden="true">↗</span></a></p> : null}
        </div>
      </header>

      <main id="main-content" className={`wrap detail-body ${styles.body}`}>
        {project.problem ? (
          <section className={styles.problem} aria-labelledby="d-problem">
            <h2 id="d-problem">The problem</h2>
            <p>{project.problem}</p>
          </section>
        ) : null}
        {project.role ? (
          <section className={styles.ownership} aria-labelledby="d-role">
            <h2 id="d-role">What was owned</h2>
            <p>{project.role}</p>
          </section>
        ) : null}
        {steps ? (
          <section className={styles.approach} aria-labelledby="d-approach">
            <div>
              <p className={styles.eyebrow}>Engineering decisions</p>
              <h2 id="d-approach">How it works</h2>
            </div>
            <ol className="steps">
              {steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </section>
        ) : null}
        {project.outcome ? (
          <section className={styles.result} aria-labelledby="d-outcome">
            <h2 id="d-outcome">Outcome</h2>
            <p>{project.outcome}</p>
          </section>
        ) : null}
        {project.figures.length > 0 ? (
          <section className={styles.figures} aria-labelledby="d-figures">
            <h2 id="d-figures">Figures</h2>
            <ul className="figs">
              {project.figures.map((f) => (
                <li key={`${f.value}-${f.label}`}>
                  <b>{f.value}</b> {f.label}{" "}
                  <i>
                    ({f.kind}, source: {f.source})
                  </i>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section className={styles.tagsSection} aria-labelledby="d-tags">
          <h2 id="d-tags">Tags</h2>
          <ul className="tags">
            {project.tags.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
        {relatedProjects.length > 0 ? (
          <nav className={styles.related} aria-labelledby="d-related">
            <p className={styles.eyebrow}>Continue through the work</p>
            <h2 id="d-related">Related projects</h2>
            <ul>
              {relatedProjects.map(({ project: related, sharedTags, sameExperience }) => (
                <li key={related.slug}>
                  <a href={`/portfolio/projects/${related.slug}/`}>
                    <span>{related.title}</span>
                    <small>{sameExperience ? "Related experience case study" : `Shared focus: ${sharedTags.join(", ")}`}</small>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </main>
    </div>
  );
}
