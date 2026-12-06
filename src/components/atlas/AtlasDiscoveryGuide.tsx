import { discoveriesForSeason, type AtlasDiscovery } from "@/content/atlas-discoveries";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ChicagoSeason } from "@/content/atlas-seasons";

/**
 * The keyboard-reachable seasonal field guide. Selecting a row moves the Atlas
 * camera to the same discovery the visitor would tap in the 3D scene.
 */
export default function AtlasDiscoveryGuide({ season, open, triggerRef, onClose, onSelect }: {
  season: ChicagoSeason;
  open: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSelect: (discovery: AtlasDiscovery) => void;
}) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const discoveries = useMemo(() => discoveriesForSeason(season), [season]);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? discoveries.filter((discovery) => [discovery.title, discovery.teaser, discovery.neighborhood].join(" ").toLowerCase().includes(needle))
      : discoveries;
  }, [discoveries, query]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    return () => triggerRef.current?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <div className="riverfront-discovery-guide" role="dialog" aria-modal="false" aria-label="Seasonal Chicago discoveries" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
      <div className="riverfront-discovery-guide-head">
        <h2>Field guide</h2>
        <button type="button" onClick={onClose} aria-label="Close field guide">×</button>
      </div>
      <input ref={searchRef} type="search" value={query} placeholder="Search Chicago discoveries" aria-label="Search Chicago discoveries" onChange={(event) => setQuery(event.currentTarget.value)} />
      <ul>
        {matches.map((discovery) => (
          <li key={discovery.id}>
            <button type="button" onClick={() => onSelect(discovery)}>
              <span className="riverfront-guide-title">{discovery.title}</span>
              <span className="riverfront-guide-teaser">{discovery.teaser}</span>
              <span className="riverfront-guide-location">{discovery.neighborhood}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
