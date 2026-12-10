import { allHighlights, type HighlightCategory } from "@/content/atlas-highlights";

/**
 * The Dispatch place list. The same records the Atlas marks live here as text,
 * so no seasonal fact, restaurant address or public list position exists only
 * behind the world view, and the reading view keeps working without WebGL.
 */

const CATEGORIES: readonly { id: HighlightCategory; label: string; blurb: string }[] = [
  { id: "restaurant", label: "Restaurants", blurb: "Public list records, quoted as lists and never as recommendations." },
  { id: "seasonal", label: "Seasonal Chicago", blurb: "Sourced seasonal records, with the cadence kept honest." },
  { id: "public-space", label: "Public spaces", blurb: "Recorded public space boundaries." },
  { id: "architecture", label: "Architecture", blurb: "City footprint outlines of the Atlas skyline." },
];

export default function HighlightPlaces() {
  return (
    <section className="highlight-places" aria-labelledby="highlight-places-title">
      <div className="wrap">
        <div className="sec-head">
          <div>
            <span className="kicker">Chicago, marked</span>
            <h2 id="highlight-places-title">Places on the Atlas</h2>
          </div>
          <span className="concept-title">{allHighlights.length} records</span>
        </div>
        <p>The same records the Atlas marks on the city, in full. Addresses come from each operator's own page; marks in the world view are anchored at the US Census Geocoder's approximate street-address location, which is not an entrance.</p>
        {CATEGORIES.map((category) => {
          const records = allHighlights.filter((highlight) => highlight.category === category.id);
          if (!records.length) return null;
          return (
            <div key={category.id} className="highlight-places-group">
              <h3>{category.label}</h3>
              <p className="highlight-places-blurb">{category.blurb}</p>
              <ul className="highlight-places-list">
                {records.map((highlight) => (
                  <li key={highlight.id}>
                    <h4>{highlight.name}</h4>
                    <p className="highlight-places-meta">{highlight.neighborhood} · {highlight.cadence}</p>
                    <p className="highlight-places-lead">{highlight.lead}</p>
                    <p>{highlight.detail}</p>
                    {highlight.listing ? <p className="highlight-places-listing">{highlight.listing}</p> : null}
                    {highlight.access ? <p className="highlight-places-access">{highlight.access}</p> : null}
                    {highlight.notice ? <p className="highlight-places-notice">{highlight.notice}</p> : null}
                    <p className="highlight-places-sources">
                      {highlight.sources.map((url, index) => (
                        <a key={url} href={url} target="_blank" rel="noreferrer">Source {index + 1}</a>
                      ))}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

