import { easterEggsBySeason } from "@/content/easter-eggs";

const seasonLabels: Record<string, string> = {
  spring: "Spring",
  summer: "Summer",
  fall: "Fall",
  winter: "Winter",
};

export default function ChicagoFieldGuide({ id }: { id: string }) {
  return (
    <section className="chi-field-guide" aria-labelledby={id}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            <span className="kicker">Chicago field guide</span>
            <h2 id={id}>Seasonal city details in readable text</h2>
          </div>
        </div>
        <p>
          These records feed the Dispatch guide and the Atlas detail cards.
          Seasonal art is labeled, and every factual note carries its source.
        </p>
        {easterEggsBySeason().map((group) => (
          <div key={group.season}>
            <h3 className="chi-season">{seasonLabels[group.season]}</h3>
            <div className="public-food-lists">
              {group.records.map((egg) => (
                <details key={egg.id} className="chi-egg">
                  <summary>
                    <span className="chi-name">{egg.title}</span>
                    <span className="chi-note">
                      {egg.neighborhood} · {egg.category}
                    </span>
                  </summary>
                  <p className="chi-feature">{egg.detail}</p>
                  <p className="chi-touch">
                    <b>Atlas touch note.</b> {egg.touchNote}
                  </p>
                  <p className="chi-touch">
                    <b>Map anchor.</b> {egg.coordinateSource ?? "This record stays text-only because no honest local coordinate is available."}
                  </p>
                  <p className="chi-source">
                    <span className="chi-note">
                      {egg.sources.length > 1 ? "Sources" : "Source"}
                    </span>{" "}
                    {egg.sources.map((source) => (
                      <a key={source.url} href={source.url} rel="noreferrer">
                        {source.title}
                      </a>
                    ))}
                  </p>
                </details>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
