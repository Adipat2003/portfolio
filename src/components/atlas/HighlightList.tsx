import type { AtlasHighlight, HighlightCategory } from "@/content/atlas-highlights";

/**
 * The accessible place list and category filters, inside the Map tools
 * disclosure. Every mark in the world view is reachable from here by keyboard,
 * and the list carries the same records as the Dispatch place list.
 */

const CATEGORIES: readonly { id: HighlightCategory; label: string }[] = [
  { id: "restaurant", label: "Restaurants" },
  { id: "seasonal", label: "Seasonal" },
  { id: "public-space", label: "Public spaces" },
  { id: "architecture", label: "Architecture" },
];

export default function HighlightList({
  highlights,
  selected,
  categories,
  onCategoriesChange,
  onSelect,
}: {
  highlights: readonly AtlasHighlight[];
  selected: string | null;
  categories: readonly HighlightCategory[];
  onCategoriesChange: (categories: HighlightCategory[]) => void;
  onSelect: (highlight: AtlasHighlight, trigger: HTMLElement) => void;
}) {
  const shown = highlights.filter((highlight) => categories.includes(highlight.category));
  const toggle = (category: HighlightCategory) => {
    onCategoriesChange(categories.includes(category)
      ? categories.filter((entry) => entry !== category)
      : [...categories, category]);
  };
  return (
    <div className="highlight-tools">
      <div className="highlight-filters" role="group" aria-label="Highlight categories">
        {CATEGORIES.map((category) => (
          <label key={category.id} className="highlight-filter">
            <input type="checkbox" checked={categories.includes(category.id)}
              onChange={() => toggle(category.id)} />
            <span>{category.label}</span>
          </label>
        ))}
      </div>
      <p className="highlight-count">{shown.length} of {highlights.length} places on the map</p>
      <ul className="highlight-list">
        {shown.map((highlight) => (
          <li key={highlight.id}>
            <button type="button" aria-pressed={selected === highlight.id}
              data-highlight-button={highlight.id}
              onClick={(event) => onSelect(highlight, event.currentTarget)}>
              <span className="highlight-list-name">{highlight.name}</span>
              <span className="highlight-list-meta">
                {CATEGORIES.find((category) => category.id === highlight.category)?.label}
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

