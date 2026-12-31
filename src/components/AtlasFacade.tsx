import { site } from "@/content/load";
import AtlasRide from "./atlas/AtlasRide";

export default function AtlasFacade() {
  return (
    <div className="toggle-view atlas" id="view-atlas" tabIndex={-1} data-active="true" aria-label={site.facades.atlas.name}>
      <AtlasRide />
      <footer className="atlas-end" id="atlas-end" aria-labelledby="atlas-end-title">
        <div className="atlas-end-copy">
          <span className="atlas-end-kicker">End of the line</span>
          <h2 id="atlas-end-title">The work keeps moving.</h2>
          <p>Read the projects in the Dispatch, or see the work on GitHub.</p>
        </div>
        <nav className="atlas-end-actions" aria-label="After the Atlas">
          <a href="/portfolio/#atlas">Return to the mode choice</a>
          <a href="/portfolio/#atlas-explore">Explore Chicago</a>
          <a href="/portfolio/#dispatch" onClick={() => window.scrollTo({ top: 0, behavior: "instant" })}>Read the Dispatch</a>
          {site.contact?.github ? <a href={site.contact.github}>GitHub profile</a> : null}
        </nav>
      </footer>

    </div>
  );
}
