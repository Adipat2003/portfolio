import { useState } from "react";
import type { AtlasHighlight, HighlightCategory } from "@/content/atlas-highlights";

/**
 * The accessible place list and category filters, inside the Map tools
 * disclosure. Every mark in the world view is reachable from here by keyboard,
 * and the list carries the same records as the Dispatch place list.
 */

const GUIDES: readonly { id: string; label: string; categories: readonly HighlightCategory[] }[] = [
  { id: "landmarks", label: "Landmarks", categories: ["architecture"] },
  { id: "restaurants", label: "Restaurants", categories: ["restaurant"] },
  { id: "things-to-do", label: "Things to do", categories: ["public-space", "seasonal"] },
];

export default function HighlightList({
  highlights,
  selected,
  onSelect,
  onPreview,
}: {
  highlights: readonly AtlasHighlight[];
  selected: string | null;
  onSelect: (highlight: AtlasHighlight, trigger: HTMLElement) => void;
  onPreview?: (id: string | null) => void;
}) {
  const [guide, setGuide] = useState(GUIDES[0].id);
  const activeGuide = GUIDES.find((entry) => entry.id === guide) ?? GUIDES[0];
  const shown = highlights.filter((highlight) => activeGuide.categories.includes(highlight.category));
  return (
    <div className="highlight-tools">
      <p className="highlight-step">Browse places by type</p>
      <div className="highlight-guides" role="group" aria-label="Chicago discovery guides">
        {GUIDES.map((entry) => (
          <button key={entry.id} type="button" aria-pressed={guide === entry.id}
            onClick={() => setGuide(entry.id)}>
            {entry.label}
          </button>
        ))}
      </div>
      <p className="highlight-count">{shown.length} places in this category</p>
      <ul className="highlight-list">
        {shown.map((highlight) => (
          <li key={highlight.id}>
            <button type="button" aria-pressed={selected === highlight.id}
              data-highlight-button={highlight.id}
              onPointerEnter={() => onPreview?.(highlight.id)}
              onPointerLeave={() => onPreview?.(null)}
              onFocus={() => onPreview?.(highlight.id)}
              onBlur={() => onPreview?.(null)}
              onClick={(event) => onSelect(highlight, event.currentTarget)}>
              <span className="highlight-list-name">{highlight.name}</span>
              <span className="highlight-list-meta">
                {activeGuide.label}
                {highlight.neighborhood ? ` · ${highlight.neighborhood}` : ""}
              </span>
              <span className="highlight-list-lead">{highlight.lead}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
