"use client";

import type { CSSProperties } from "react";
import type { SeasonName } from "@/content/map-theme";

const labels: Record<SeasonName, string> = {
  winter: "Winter",
  spring: "Spring",
  summer: "Summer",
  fall: "Fall",
};

/**
 * The Atlas season picker. The current season still comes from content on the
 * server, so this control only carries a manual override, never a fetch.
 */
export default function SeasonControls({ value, onChange, style }: { value: SeasonName | null; onChange: (season: SeasonName) => void; style?: CSSProperties }) {
  return (
    <div className="rail-season-controls" role="group" aria-label="Atlas season" style={style}>
      {(Object.keys(labels) as SeasonName[]).map((name) => {
        const selected = value === name;
        return (
          <button
            key={name}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(name)}
            style={{
              minHeight: 44,
              minWidth: 0,
              padding: "8px 6px",
              font: "600 12px/1.2 var(--sans)",
              color: selected ? "#101a20" : "var(--rail-soft)",
              background: selected ? "#efcb87" : "#14242eea",
              border: selected ? "2px solid #101a20" : "1px solid #67859575",
              borderRadius: 10,
            }}
          >
            {labels[name]}
          </button>
        );
      })}
    </div>
  );
}
