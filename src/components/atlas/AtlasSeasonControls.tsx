import { riverSeasonThemes, type ChicagoSeason } from "@/content/atlas-seasons";
import type { RiverSeason } from "@/lib/atlas-river-preview";

export const atlasSeasonOrder: readonly ChicagoSeason[] = ["spring", "summer", "autumn", "winter"];

/**
 * The four seasonal worlds as first-class map controls. The current Chicago season
 * remains reachable through the Auto action, so a manual choice is never a dead end.
 */
export default function AtlasSeasonControls({ value, onChange }: { value: RiverSeason; onChange: (season: RiverSeason) => void }) {
  return (
    <div className="riverfront-season-controls" role="group" aria-label="Atlas season">
      {atlasSeasonOrder.map((season) => {
        const active = value === season;
        return (
          <button key={season} type="button" className="riverfront-season" data-season={season} aria-pressed={active} onClick={() => onChange(season)}>
            <span className="riverfront-season-star" aria-hidden="true" />
            <span className="riverfront-season-name">{season}</span>
            <span className="riverfront-season-theme">{riverSeasonThemes[season].label}</span>
          </button>
        );
      })}
      <button type="button" className="riverfront-season-auto" aria-pressed={value === "auto"} onClick={() => onChange("auto")}>
        Current
      </button>
    </div>
  );
}
