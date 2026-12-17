import { atlasDiscoveries } from "@/content/atlas-discoveries";
import type { AtlasDiscovery } from "@/content/atlas-discoveries";

const groups: Array<{ title: string; seasons: AtlasDiscovery["season"][] }> = [
  { title: "Spring notes", seasons: ["spring"] },
  { title: "Summer notes", seasons: ["summer"] },
  { title: "Autumn notes", seasons: ["autumn"] },
  { title: "Winter notes", seasons: ["winter"] },
  { title: "Year-round city notes", seasons: ["shared"] },
];

/**
 * The readable seasonal field guide on the Dispatch. Every Atlas discovery is
 * published here, so no seasonal fact lives only behind the interactive world.
 */
export default function DiscoveryFieldGuide({ id }: { id: string }) {
  return (
    <section className="dispatch-section" aria-labelledby={id}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            <span className="kicker">Chicago in four seasons</span>
            <h2 id={id}>Seasonal discoveries and city notes</h2>
          </div>
        </div>
        <div className="dispatch-discovery-guide">
          {groups.map((group) => (
            <article key={group.title} aria-labelledby={id + "-" + group.title.replaceAll(" ", "-")}>
              <h3 id={id + "-" + group.title.replaceAll(" ", "-")}>{group.title}</h3>
              <ul>
                {atlasDiscoveries.filter((discovery) => group.seasons.includes(discovery.season)).map((discovery) => (
                  <li key={discovery.id}>
                    <h4>{discovery.title}</h4>
                    <p className="dispatch-discovery-teaser">{discovery.teaser}</p>
                    <p>{discovery.body}</p>
                    <p className="dispatch-discovery-location">{discovery.neighborhood}</p>
                    <ul className="dispatch-discovery-sources">
                      {discovery.sources.map((source) => (
                        <li key={source.url}>
                          <a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
