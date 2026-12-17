import type { AtlasDiscovery } from "@/content/atlas-discoveries";
import { useEffect, useRef } from "react";

/** The seasonal detail card. Selection is reversible and focus returns on close. */
export default function AtlasDiscoveryPanel({ discovery, onClose }: { discovery: AtlasDiscovery | null; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (discovery) closeRef.current?.focus();
  }, [discovery]);
  if (!discovery) return null;
  return (
    <div className="riverfront-discovery-panel" role="status" aria-live="polite">
      <p className="riverfront-discovery-season">{discovery.season} note</p>
      <h2>{discovery.title}</h2>
      <p className="riverfront-discovery-teaser">{discovery.teaser}</p>
      <p className="riverfront-discovery-body">{discovery.body}</p>
      <p className="riverfront-discovery-location">{discovery.neighborhood}</p>
      <ul className="riverfront-discovery-sources">
        {discovery.sources.map((source) => (
          <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a></li>
        ))}
      </ul>
      <button ref={closeRef} type="button" className="riverfront-discovery-close" onClick={onClose}>Close discovery</button>
    </div>
  );
}
