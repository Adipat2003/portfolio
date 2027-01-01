import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { projects } from "@/content/load";
import ProjectReturnLink from "@/components/ProjectReturnLink";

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

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="detail-head">
        <div className="wrap">
          <p className="back">
            <ProjectReturnLink slug={project.slug} /> &middot;{" "}
            <a href="/portfolio/">The Dispatch</a> &middot;{" "}
            <a href="/portfolio/#atlas">The Atlas</a>
          </p>
          {project.course ? <span className="kicker">{project.course}</span> : null}{" "}
          <span className="kicker">{project.line} line</span>
          <h1>{project.title}</h1>
          <p className="lede">{project.summary}</p>
          {project.github ? <p><a href={project.github}>Source on GitHub</a></p> : null}
        </div>
      </header>

      <main id="main-content" className="wrap detail-body">
        {project.problem ? (
          <section aria-labelledby="d-problem">
            <h2 id="d-problem">The problem</h2>
            <p>{project.problem}</p>
          </section>
        ) : null}
        {project.role ? (
          <section aria-labelledby="d-role">
            <h2 id="d-role">What was owned</h2>
            <p>{project.role}</p>
          </section>
        ) : null}
        {steps ? (
          <section aria-labelledby="d-approach">
            <h2 id="d-approach">Approach</h2>
            <ol className="steps">
              {steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </section>
        ) : null}
        {project.outcome ? (
          <section aria-labelledby="d-outcome">
            <h2 id="d-outcome">Outcome</h2>
            <p>{project.outcome}</p>
          </section>
        ) : null}
        {project.figures.length > 0 ? (
          <section aria-labelledby="d-figures">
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
        <section aria-labelledby="d-tags">
          <h2 id="d-tags">Tags</h2>
          <ul className="tags">
            {project.tags.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
