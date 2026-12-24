"use client";

import { useState } from "react";
import type { VillageAlmanacEntry } from "@blocks/core";

export const VILLAGE_ALMANAC_PANEL_MAX_VISIBLE = 50;

export interface VillageAlmanacPanelProps {
  readonly entries: readonly VillageAlmanacEntry[];
  readonly defaultOpen?: boolean;
  readonly onUpgradeSelectedSite?: () => void;
  readonly selectedSiteLabel?: string;
  readonly className?: string;
}

const cardStyle = {
  boxSizing: "border-box" as const,
  backgroundColor: "var(--lc-card, rgba(250, 245, 234, 0.88))",
  backgroundImage:
    "radial-gradient(ellipse at 12% 10%, var(--lc-wash-warm, rgba(235, 206, 152, 0.22)), transparent 60%), radial-gradient(ellipse at 88% 90%, var(--lc-wash-sage, rgba(182, 204, 172, 0.16)), transparent 60%)",
  border: "1px solid var(--lc-ink-soft, rgba(70, 53, 41, 0.36))",
  borderRadius: "16px 13px 17px 14px / 14px 17px 13px 16px",
  boxShadow:
    "0 2px 10px var(--lc-shadow, rgba(84, 62, 40, 0.16)), inset 0 1px 0 rgba(255, 252, 244, 0.65)",
  color: "var(--lc-ink, #463529)",
  fontFamily:
    'var(--lc-ui-font, ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif)',
  fontSize: "12px",
  lineHeight: 1.35,
  maxWidth: "300px",
  backdropFilter: "blur(10px) saturate(1.06)",
  WebkitBackdropFilter: "blur(10px) saturate(1.06)",
  overflow: "hidden" as const,
};

const headerButtonStyle = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "8px 12px",
  background: "transparent",
  border: "none",
  color: "inherit",
  fontFamily:
    'var(--lc-serif, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif)',
  fontSize: "13px",
  fontWeight: 700,
  cursor: "pointer",
  textAlign: "left" as const,
};

export function VillageAlmanacPanel({
  entries,
  defaultOpen = false,
  onUpgradeSelectedSite,
  selectedSiteLabel,
  className,
}: VillageAlmanacPanelProps) {
  const [open, setOpen] = useState(defaultOpen);

  const visibleEntries = entries
    .slice(-VILLAGE_ALMANAC_PANEL_MAX_VISIBLE)
    .reverse();

  return (
    <section
      aria-label="Living Almanac"
      className={className}
      style={cardStyle}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        style={headerButtonStyle}
      >
        <span>Living Almanac</span>
        <span
          aria-hidden="true"
          style={{
            fontFamily:
              'var(--lc-ui-font, ui-rounded, "SF Pro Rounded", system-ui, sans-serif)',
            fontSize: "11px",
            fontWeight: 600,
            opacity: 0.72,
          }}
        >
          {entries.length} {open ? "▾" : "▸"}
        </span>
      </button>

      {open && (
        <div
          style={{
            borderTop: "1px solid var(--lc-soft, rgba(94, 71, 50, 0.14))",
            padding: "8px 12px 10px",
          }}
        >
          {onUpgradeSelectedSite && (
            <button
              type="button"
              onClick={onUpgradeSelectedSite}
              style={{
                width: "100%",
                marginBottom: "8px",
                padding: "6px 10px",
                borderRadius: "10px",
                border: "1px solid var(--lc-ink-soft, rgba(70, 53, 41, 0.36))",
                backgroundColor: "var(--lc-pick, #f0c96e)",
                color: "var(--lc-ink, #463529)",
                fontWeight: 700,
                fontSize: "11px",
                cursor: "pointer",
              }}
            >
              {selectedSiteLabel
                ? `Upgrade ${selectedSiteLabel}`
                : "Upgrade selected site"}
            </button>
          )}

          {visibleEntries.length === 0 ? (
            <p
              style={{
                margin: 0,
                fontSize: "11px",
                fontStyle: "italic",
                opacity: 0.75,
              }}
            >
              No chronicle entries yet.
            </p>
          ) : (
            <ol
              style={{
                listStyle: "none",
                margin: 0,
                padding: 0,
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                maxHeight: "220px",
                overflowY: "auto",
              }}
            >
              {visibleEntries.map((entry, idx) => (
                <li
                  key={`${entry.tick}-${entry.kind}-${entry.targetId ?? "none"}-${idx}`}
                  style={{
                    padding: "4px 6px",
                    borderRadius: "8px",
                    backgroundColor: "var(--lc-soft, rgba(94, 71, 50, 0.08))",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "6px",
                      fontSize: "10px",
                      opacity: 0.72,
                    }}
                  >
                    <span>{entry.kind}</span>
                    <span>Tick {entry.tick}</span>
                  </div>
                  <div style={{ fontSize: "11px", marginTop: "2px" }}>
                    {entry.summary}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
