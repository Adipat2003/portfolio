import PublicPlaces from "./chicago/PublicPlaces";
import { site, featuredProjects, projects, publishedProjects } from "@/content/load";
import FilterBar from "./FilterBar";
import DispatchAsk from "./DispatchAsk";
import ChicagoSpots from "./chicago/ChicagoSpots";
import RotatingEvents from "./chicago/RotatingEvents";
import LandmarksList from "./chicago/LandmarksList";
import HighlightPlaces from "./chicago/HighlightPlaces";
import DiscoveryFieldGuide from "./chicago/DiscoveryFieldGuide";
import BiteRadar from "./chicago/BiteRadar";
import journeyStyles from "./DispatchJourney.module.css";
import "./dispatch.css";

export default function DispatchFacade() {
  return (
    <div className="toggle-view dispatch" id="view-dispatch" tabIndex={-1} data-active="true" aria-label={site.facades.dispatch.name}>
      <header className="hero">
        <span className="ghost-star" aria-hidden="true" />
        <div className="wrap dispatch-hero">
          <div className="dispatch-hero-copy">
            <span className="kicker hero-kicker">
              <span>{site.owner}</span>
              <span aria-hidden="true">&middot;</span>
              <span>{site.role}, {site.location}</span>
            </span>
            <h1>{site.tagline}</h1>
            <p className="lede">{site.intro}</p>
            <div className="hero-actions">
              <a className="hero-action-primary" href="#f1-featured">Browse selected work</a>
              <a className="hero-action-atlas" href="#atlas">
                <span className={journeyStyles.atlasRoute} aria-hidden="true">
                  <img src="/portfolio/art/willis-tower.svg" alt="" />
                  <svg viewBox="0 0 112 24" focusable="false">
                    <path className={journeyStyles.route} d="M4 12h104" />
                    <circle className={journeyStyles.stop} cx="4" cy="12" r="3" />
                    <circle className={journeyStyles.stop} cx="56" cy="12" r="3" />
                    <circle className={journeyStyles.stop} cx="108" cy="12" r="3" />
                    <circle className={journeyStyles.train} cx="4" cy="12" r="3.5" />
                  </svg>
                  <span>Chicago, by the L</span>
                </span>
                <span>Explore the Atlas <i aria-hidden="true">↗</i></span>
                <small>A guided ride through the work, or free exploration of Chicago</small>
              </a>
              {site.contact?.github ? (
                <a className="hero-action-secondary" href={site.contact.github}>GitHub profile</a>
              ) : null}
              {site.resumes.map(({ label, file }) => (
                <a className="hero-action-secondary" href={`/portfolio/resumes/${file}`} download key={file}>{label}</a>
              ))}
            </div>
            <nav className="dispatch-index" aria-label="Portfolio sections">
              <a href="#f1-work"><span>01</span> Project index</a>
              <a href="#f1-experience"><span>02</span> Experience</a>
              <a href="#f1-landmarks"><span>03</span> Chicago notes</a>
            </nav>
          </div>
          <aside className="dispatch-hero-note" aria-label="Portfolio focus">
            <div className="dispatch-landmark-art">
              <img src="/portfolio/art/willis-tower.svg" alt="Authored perspective drawing of Willis Tower" />
              <div className="dispatch-route-mark" aria-hidden="true"><i /><i /><i /></div>
            </div>
            <div className="dispatch-landmark-caption">
              <span className="dispatch-note-label">Chicago / 01</span>
              <p>Willis Tower</p>
              <a href="#f1-landmarks">A few city landmarks <span aria-hidden="true">↗</span></a>
            </div>
          </aside>
        </div>
      </header>

      <section className="dispatch-section" aria-labelledby="f1-featured">
        <div className="wrap">
          <h2 id="f1-featured">Selected work</h2>
          <p className="dispatch-section-intro">A few systems, from offline field work to hardware close to the metal.</p>
          <div className="dispatch-featured">
            {featuredProjects.map((project) => (
              <article key={project.slug}>
                <div className="dispatch-featured-meta"><span>{project.line} line</span><span>{project.tags.slice(0, 2).join(" · ")}</span></div>
                <h3><a href={`/portfolio/projects/${project.slug}/`}>{project.title}<span aria-hidden="true"> ↗</span></a></h3>
                <p>{project.summary}</p>
              <a className="dispatch-featured-more" href={`/portfolio/projects/${project.slug}/`}>Read the project story <span aria-hidden="true">→</span></a>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="dispatch-section" aria-labelledby="f1-about">
        <div className="wrap">
          <h2 id="f1-about">Backstory</h2>
          <p className="lede">{site.about}</p>
        </div>
      </section>

      <section className="dispatch-section" aria-labelledby="f1-experience">
        <div className="wrap">
          <h2 id="f1-experience">Experience</h2>
          <p>
            {site.resumes.map(({ label, file }, index) => (
              <span key={file}>
                {index > 0 ? <> &middot; </> : null}
                <a href={`/portfolio/resumes/${file}`} download>{label}</a>
              </span>
            ))}
          </p>
          <div className="dispatch-experience">
            {site.experience.map((job) => (
              <article key={job.employer}>
                <div>
                  <h3>{job.employer}</h3>
                  <p>{job.role}</p>
                  <p className="dispatch-period">{job.period}</p>
                </div>
                <ul>
                  {job.highlights.map((highlight) => <li key={highlight}>{highlight}</li>)}
                  {job.case_studies?.length ? (
                    <li>
                      <span>Case studies</span>
                      <ul>
                        {job.case_studies.map((slug) => {
                          const project = projects.find((entry) => entry.slug === slug);
                          return project ? (
                            <li key={slug}><a href={`/portfolio/projects/${slug}/`}>{project.title}</a></li>
                          ) : null;
                        })}
                      </ul>
                    </li>
                  ) : null}
                </ul>
              </article>
            ))}
          </div>
          <details className="dispatch-impact">
            <summary>Reported project figures</summary>
            <ul>
              {site.impact.map((figure) => (
                <li key={figure.label}>
                  <strong>{figure.value}</strong> {figure.label} ({figure.kind})
                  <small>{figure.source}</small>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </section>

      <section className="dispatch-section" aria-labelledby="f1-work">
        <div className="wrap">
          <h2 id="f1-work">Project index</h2>
          <p className="dispatch-section-intro">Search {publishedProjects.length} projects by title, skill, or technology. Open a story for its context, documented decisions, and links to keep reading.</p>
          <FilterBar projects={publishedProjects} />
        </div>
      </section>

      <div className="wrap dispatch-profile">
        <section className="dispatch-section" aria-labelledby="f1-skills">
          <h2 id="f1-skills">Skills</h2>
          <dl className="dispatch-skills">
            {site.skills.map(({ label, tools }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{tools.join(", ")}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="dispatch-section dispatch-education" aria-labelledby="f1-education">
          <h2 id="f1-education">Education</h2>
          <h3>{site.education.school}</h3>
          <p>{site.education.degree}, {site.education.minor}</p>
          <p className="dispatch-period">{site.education.graduation}</p>
          <ul>
            {site.education.honors.map((honor) => <li key={honor}>{honor}</li>)}
          </ul>
        </section>
      </div>

      <ChicagoSpots
        id="f1-chicago"
        kicker="Aditya in Chicago"
        heading="Places I return to"
      />

      <BiteRadar id="f1-bites" />

      <PublicPlaces />

      <RotatingEvents />

      <LandmarksList id="f1-landmarks" />

      <DiscoveryFieldGuide id="f1-discoveries" />

      <HighlightPlaces />

      <section aria-labelledby="f1-ask">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <span className="kicker">Ask the guide</span>
              <h2 id="f1-ask">Ask about my work</h2>
            </div>
          </div>
          <DispatchAsk examples={site.ask_examples} />
        </div>
      </section>

      <hr className="flag-rule" aria-hidden="true" />
      <footer className="wrap site-foot">
        <span>{site.owner} &middot; {site.location}</span>
        <span>
          Machine-readable content: <a href="/portfolio/api/portfolio.json">portfolio.json</a>
        </span>
      </footer>
    </div>
  );
}
