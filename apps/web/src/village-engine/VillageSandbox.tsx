"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  COHORT_PRESETS,
  createWorldSim,
  type AgentInventionKnowledge,
  type ChronicleEntryKind,
  type CohortPresetId,
  type InventionKind,
  type WorldSimAgent,
  type WorldSimSeason,
  type WorldSimShockKind,
} from "@blocks/core";

import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
} from "./heroCritter";
import {
  mountVillageScene,
  type SimSpeed,
  type VillageSceneApi,
  type VillageSceneStatus,
  type VillageTool,
} from "./scene";
import type { BuildingLifecycleState } from "./stateParts";
import {
  DEFAULT_STUDIO_ASSET_ID,
  mountHeroStudio,
  STUDIO_ASSET_LIST,
  STUDIO_ASSETS,
  type HeroStudioApi,
  type StudioAssetId,
} from "./studio";
import {
  DEFAULT_STUDIO_QUERY_PARAMS,
  parseStudioParams,
  type StudioQueryParams,
} from "./studioParams";
import {
  classifyOutgroupTrust,
  outgroupTrustStanceColor,
  type TrustLensStance,
} from "./territoryOverlay";

function readStudioParamsFromLocation(): StudioQueryParams {
  if (typeof window === "undefined") return DEFAULT_STUDIO_QUERY_PARAMS;
  return parseStudioParams(window.location.search);
}

const TOOLS: ReadonlyArray<{ id: VillageTool; label: string; hint: string }> = [
  { id: "build", label: "Build", hint: "Click to build · Right-click to clear · Drag to orbit" },
  { id: "land", label: "Land", hint: "Click to paint meadow · Right-click for hill · Drag to orbit" },
  { id: "water", label: "Water", hint: "Click to paint water · Drag to orbit" },
  { id: "trees", label: "Trees", hint: "Click to plant or clear trees · Drag to orbit" },
];

const SIM_SPEED_OPTIONS: ReadonlyArray<{
  speed: SimSpeed;
  label: string;
  hint: string;
}> = [
  { speed: 0, label: "Pause", hint: "Pause territorial expansion" },
  { speed: 1, label: "1×", hint: "Normal territorial pace" },
  { speed: 2, label: "2×", hint: "Fast territorial expansion" },
  { speed: 4, label: "4×", hint: "Brisk territorial expansion" },
];

const SEASON_LABELS: Record<WorldSimSeason, string> = {
  bloom: "Bloom",
  high_water: "High Water",
  winter: "Winter",
};

const SEASON_DOT_COLORS: Record<WorldSimSeason, string> = {
  bloom: "#8aa85a",
  high_water: "#5c8c9c",
  winter: "#8aa4c8",
};

const INVENTION_ORDER: readonly InventionKind[] = [
  "handcart",
  "lantern_post",
  "wayfinding",
  "sluice_craft",
];

const INVENTION_LABELS: Record<InventionKind, string> = {
  handcart: "Handcart",
  lantern_post: "Lantern",
  wayfinding: "Wayfinding",
  sluice_craft: "Sluice Craft",
};

const INVENTION_SOURCE_STYLES: Record<
  AgentInventionKnowledge["source"],
  React.CSSProperties
> = {
  invented: {
    background: "rgba(185, 114, 76, 0.18)",
    color: "#8a4f2c",
  },
  board: {
    background: "rgba(107, 160, 143, 0.18)",
    color: "#3e6f63",
  },
  gossip: {
    background: "rgba(122, 96, 64, 0.14)",
    color: "#6b5740",
  },
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderChronicleHeadline(
  headline: string,
  roster: ReadonlyArray<{ id: string; name: string }>,
  onSelectAgent: (agentId: string) => void
): React.ReactNode {
  const named = roster.filter((entry) => entry.name.trim().length > 0);
  if (named.length === 0) return headline;

  const sorted = [...named].sort((a, b) => b.name.length - a.name.length);
  const byName = new Map<string, string>();
  for (const entry of sorted) {
    if (!byName.has(entry.name)) byName.set(entry.name, entry.id);
  }
  const pattern = new RegExp(
    `\\b(${sorted.map((entry) => escapeRegExp(entry.name)).join("|")})\\b`,
    "g"
  );

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(headline)) !== null) {
    if (match.index > lastIndex) {
      parts.push(headline.slice(lastIndex, match.index));
    }
    const matchedName = match[0];
    const agentId = byName.get(matchedName);
    if (agentId) {
      parts.push(
        <button
          key={`${agentId}-${match.index}`}
          type="button"
          onClick={() => onSelectAgent(agentId)}
          style={{
            display: "inline",
            padding: 0,
            margin: 0,
            border: "none",
            background: "transparent",
            color: "#6b4722",
            font: "inherit",
            fontWeight: 600,
            textDecoration: "underline",
            textDecorationColor: "rgba(107, 71, 34, 0.45)",
            textUnderlineOffset: "2px",
            cursor: "pointer",
          }}
          title={`Select and focus ${matchedName}`}
        >
          {matchedName}
        </button>
      );
    } else {
      parts.push(matchedName);
    }
    lastIndex = match.index + matchedName.length;
  }
  if (lastIndex < headline.length) {
    parts.push(headline.slice(lastIndex));
  }
  return parts;
}

const CHRONICLE_KIND_STYLES: Record<
  ChronicleEntryKind,
  { label: string; background: string; color: string }
> = {
  invention: {
    label: "Invention",
    background: "rgba(224, 168, 60, 0.2)",
    color: "#7c5518",
  },
  adoption: {
    label: "Adoption",
    background: "rgba(107, 160, 143, 0.18)",
    color: "#3e6f63",
  },
  institution: {
    label: "Institution",
    background: "rgba(122, 96, 64, 0.16)",
    color: "#5b4630",
  },
  cooperation: {
    label: "Cooperation",
    background: "rgba(92, 140, 156, 0.18)",
    color: "#3d6270",
  },
  shock: {
    label: "Shock",
    background: "rgba(181, 83, 60, 0.16)",
    color: "#8d3f2c",
  },
};

const WHAT_IF_SHOCKS: ReadonlyArray<{
  shock: WorldSimShockKind;
  label: string;
  hint: string;
}> = [
  {
    shock: "early_winter",
    label: "Early Winter",
    hint: "Cold mist presses inward and energy dips",
  },
  {
    shock: "flash_flood",
    label: "Flash Flood",
    hint: "Water spills across the seam",
  },
  {
    shock: "seam_bounty",
    label: "Seam Bounty",
    hint: "Food, timber, and stone bloom on neutral ground",
  },
];

const hudPillStyle = (
  active: boolean,
  dusk: boolean
): React.CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  minHeight: 36,
  padding: "0 12px",
  borderRadius: 999,
  border: active
    ? "1px solid rgba(181, 118, 31, 0.55)"
    : dusk
      ? "1px solid rgba(244, 238, 226, 0.16)"
      : "1px solid rgba(122, 96, 64, 0.22)",
  background: active
    ? "linear-gradient(180deg, #b9724c, #98593a)"
    : dusk
      ? "rgba(45, 50, 70, 0.56)"
      : "rgba(248, 241, 224, 0.82)",
  color: active
    ? "#fbf4e4"
    : dusk
      ? "rgba(244, 238, 226, 0.9)"
      : "rgba(91, 70, 48, 0.9)",
  fontFamily:
    "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
  fontSize: 13,
  letterSpacing: "0.015em",
  cursor: "pointer",
  boxShadow: active
    ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
    : "0 2px 10px rgba(84, 62, 38, 0.12)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  userSelect: "none",
  touchAction: "manipulation",
  transition:
    "background 160ms ease, color 160ms ease, border-color 160ms ease",
});

const HUD_POPOVER_STYLE: React.CSSProperties = {
  position: "absolute",
  top: "calc(100% + 8px)",
  left: 0,
  borderRadius: 14,
  border: "1px solid rgba(122, 96, 64, 0.3)",
  background: "rgba(248, 241, 224, 0.97)",
  color: "#5b4630",
  fontFamily:
    "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
  boxShadow: "0 10px 28px rgba(84, 62, 38, 0.2)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  zIndex: 12,
};

const speciesDisplayName = (species: string): string =>
  species.length > 0
    ? `${species.charAt(0).toUpperCase()}${species.slice(1)}`
    : species;

const STUDIO_STATES: ReadonlyArray<{
  id: BuildingLifecycleState;
  label: string;
}> = [
  { id: "complete", label: "Complete" },
  { id: "building", label: "Building" },
  { id: "ruined", label: "Ruined" },
  { id: "burning", label: "Burning" },
];

const STUDIO_ANIMS: ReadonlyArray<{
  id: CritterAnimState;
  label: string;
}> = [
  { id: "idle", label: "Idle" },
  { id: "walk", label: "Walk" },
  { id: "carry", label: "Carry" },
  { id: "chat", label: "Chat" },
  { id: "celebrate", label: "Celebrate" },
];

const STUDIO_PROPS: ReadonlyArray<{
  id: CritterPropKind;
  label: string;
}> = [
  { id: "basket", label: "Basket" },
  { id: "lantern", label: "Lantern" },
  { id: "timber", label: "Timber" },
  { id: "none", label: "None" },
];

const STUDIO_ACCESSORIES: ReadonlyArray<{
  id: CritterAccessoryKind;
  label: string;
}> = [
  { id: "sunhat", label: "Sunhat" },
  { id: "spectacles", label: "Spectacles" },
  { id: "satchel", label: "Satchel" },
  { id: "none", label: "None" },
];

const COHORT_PRESET_LIST = Object.values(COHORT_PRESETS);
const DEFAULT_COHORT_PRESET = COHORT_PRESETS.balanced_storybook;

const PAPER_GRAIN_URI = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='paper-grain'><feTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#paper-grain)' opacity='0.62'/></svg>"
)}")`;

const PARCHMENT_BUTTON: React.CSSProperties = {
  minWidth: 44,
  minHeight: 44,
  padding: "0 16px",
  borderRadius: 999,
  border: "1px solid rgba(122, 96, 64, 0.28)",
  background: "rgba(248, 241, 224, 0.86)",
  color: "#5b4630",
  fontFamily:
    "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
  fontSize: 15,
  letterSpacing: "0.015em",
  cursor: "pointer",
  boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  transition: "background 160ms ease, transform 160ms ease, opacity 160ms ease",
  userSelect: "none",
};

const buttonStyle = (disabled = false): React.CSSProperties => ({
  ...PARCHMENT_BUTTON,
  opacity: disabled ? 0.45 : 1,
  cursor: disabled ? "default" : "pointer",
});

const iconButtonStyle = (disabled = false): React.CSSProperties => ({
  ...buttonStyle(disabled),
  minWidth: 44,
  width: 44,
  padding: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
});

type IconProps = {
  size?: number;
};

const svgIconProps = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  focusable: "false" as const,
  style: { display: "block", flexShrink: 0 },
});

function VillagerIcon({ size = 16 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <circle cx="12" cy="7.5" r="3.2" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </svg>
  );
}

function ChevronIcon({ size = 14, open = false }: IconProps & { open?: boolean }) {
  return (
    <svg
      {...svgIconProps(size)}
      style={{
        display: "block",
        flexShrink: 0,
        transition: "transform 180ms ease",
        transform: open ? "rotate(180deg)" : "none",
      }}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function UndoIcon({ size = 18 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10a5 5 0 0 1 0 10h-3" />
    </svg>
  );
}

function RedoIcon({ size = 18 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H10a5 5 0 0 0 0 10h3" />
    </svg>
  );
}

function NewGameIcon({ size = 18 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M11 3.5l1.7 4.4 4.4 1.7-4.4 1.7L11 15.7l-1.7-4.4-4.4-1.7 4.4-1.7z" />
      <path d="M18.5 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
    </svg>
  );
}

function SunIcon({ size = 18 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" />
    </svg>
  );
}

function MoonIcon({ size = 18 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.8 6.8 0 0 0 10.5 10.5z" />
    </svg>
  );
}

function SoundOnIcon({ size = 18 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M4 9.5h3L11 5.5v13l-4-4H4z" />
      <path d="M14.5 9a4.2 4.2 0 0 1 0 6" />
      <path d="M17 6.5a7.8 7.8 0 0 1 0 11" />
    </svg>
  );
}

function SoundOffIcon({ size = 18 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M4 9.5h3L11 5.5v13l-4-4H4z" />
      <path d="m15 9 5 6M20 9l-5 6" />
    </svg>
  );
}

function PauseIcon({ size = 16 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M9 5v14M15 5v14" />
    </svg>
  );
}

function BuildIcon({ size = 16 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5.5 10v9.5h13V10" />
      <path d="M10 19.5v-5h4v5" />
    </svg>
  );
}

function LandIcon({ size = 16 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M3 18.5 8.5 8l4.2 6.4L15 10l6 8.5z" />
    </svg>
  );
}

function WaterIcon({ size = 16 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M12 3.5s-6 7-6 10.8a6 6 0 0 0 12 0C18 10.5 12 3.5 12 3.5z" />
    </svg>
  );
}

function TreesIcon({ size = 16 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M12 3 7.2 10h2.9L6 16h12l-4.1-6h2.9z" />
      <path d="M12 16v5" />
    </svg>
  );
}

function TrustLensIcon({ size = 16 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M3.5 12s3.2-5.5 8.5-5.5S20.5 12 20.5 12s-3.2 5.5-8.5 5.5S3.5 12 3.5 12z" />
      <circle cx="12" cy="12" r="2.6" />
    </svg>
  );
}

function LockIcon({ size = 11 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </svg>
  );
}

function ChronicleIcon({ size = 15 }: IconProps) {
  return (
    <svg {...svgIconProps(size)}>
      <path d="M5 4.5h11.5a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2z" />
      <path d="M5 17.5a2 2 0 0 1 2-2h11.5" />
      <path d="M8.5 8h6M8.5 11h4.5" />
    </svg>
  );
}

const TOOL_ICONS: Record<VillageTool, React.ComponentType<IconProps>> = {
  build: BuildIcon,
  land: LandIcon,
  water: WaterIcon,
  trees: TreesIcon,
};

const TRUST_STANCE_LABELS: Record<TrustLensStance, string> = {
  guarded: "Guarded",
  cautious: "Cautious",
  cooperative: "Cooperative",
};

const INTENT_LABELS: Record<WorldSimAgent["intent"], string> = {
  explore: "Exploring",
  harvest: "Harvesting",
  return_home: "Returning home",
  claim: "Claiming ground",
  socialize: "Socializing",
  rest: "Resting",
};

function CritterInspector({
  agent,
  onClose,
}: {
  agent: WorldSimAgent;
  onClose: () => void;
}) {
  const stance = classifyOutgroupTrust(agent.outgroupTrust);
  const trust = Math.max(-1, Math.min(1, agent.outgroupTrust));
  const trustColor = outgroupTrustStanceColor(stance);
  const beliefCount = Object.keys(agent.beliefs).length;
  const recentRumors = [...agent.rumors]
    .sort((a, b) => b.tick - a.tick)
    .slice(0, 3);
  const friction = [
    { label: "Stale info", value: agent.friction.staleInfoTrips },
    { label: "Long hauls", value: agent.friction.longHaulTrips },
    { label: "Solo blocks", value: agent.friction.soloBlocks },
  ];
  const trustLeft = trust >= 0 ? 50 : 50 + trust * 50;
  const trustWidth = Math.abs(trust) * 50;
  const inventions = INVENTION_ORDER.map((kind) => {
    const knowledge = agent.inventions?.[kind];
    return knowledge ? { kind, knowledge } : null;
  }).filter(
    (
      entry
    ): entry is { kind: InventionKind; knowledge: AgentInventionKnowledge } =>
      entry !== null
  );

  return (
    <aside
      role="region"
      aria-label={`Critter inspector: ${agent.name}`}
      style={{
        position: "absolute",
        right: 16,
        bottom: 16,
        zIndex: 10,
        width: 304,
        maxWidth: "calc(100vw - 32px)",
        padding: "12px 14px",
        borderRadius: 16,
        border: "1px solid rgba(122, 96, 64, 0.3)",
        background: "rgba(248, 241, 224, 0.94)",
        color: "#5b4630",
        fontFamily:
          "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
        fontSize: 13,
        lineHeight: 1.45,
        letterSpacing: "0.015em",
        boxShadow: "0 10px 28px rgba(84, 62, 38, 0.2)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        pointerEvents: "auto",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2 }}>
            {agent.name}
          </div>
          <div
            style={{
              marginTop: 2,
              fontSize: 11,
              letterSpacing: "0.07em",
              textTransform: "uppercase",
              opacity: 0.62,
            }}
          >
            {speciesDisplayName(agent.species)} ·{" "}
            {agent.faction === "west" ? "West" : "East"} faction
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close critter inspector"
          title="Close"
          style={{
            flexShrink: 0,
            width: 32,
            height: 32,
            borderRadius: 999,
            border: "1px solid rgba(122, 96, 64, 0.28)",
            background: "rgba(255, 251, 240, 0.7)",
            color: "#5b4630",
            fontSize: 18,
            lineHeight: 1,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            touchAction: "manipulation",
          }}
        >
          ×
        </button>
      </div>

      <div
        style={{
          padding: "8px 10px",
          borderRadius: 10,
          background: "rgba(255, 251, 240, 0.55)",
          border: "1px solid rgba(122, 96, 64, 0.14)",
        }}
      >
        <div
          style={{
            fontSize: 10,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            opacity: 0.55,
          }}
        >
          What &amp; Why
        </div>
        <div
          style={{
            marginTop: 3,
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontWeight: 600 }}>
            {INTENT_LABELS[agent.intent] ?? agent.intent}
          </span>
          <span style={{ fontSize: 11.5, opacity: 0.55 }}>
            {agent.intent}
          </span>
        </div>
        <div style={{ marginTop: 2, fontSize: 12.5, lineHeight: 1.4 }}>
          {agent.trace.reason}
        </div>
      </div>

      <div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: 8,
          }}
        >
          <span style={{ fontSize: 11, opacity: 0.65 }}>
            Out-group trust
          </span>
          <span style={{ fontSize: 12, fontWeight: 600, color: trustColor }}>
            {TRUST_STANCE_LABELS[stance]} {trust >= 0 ? "+" : ""}
            {trust.toFixed(2)}
          </span>
        </div>
        <div
          aria-hidden
          style={{
            position: "relative",
            height: 7,
            marginTop: 5,
            borderRadius: 999,
            background: "rgba(122, 96, 64, 0.16)",
          }}
        >
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: -2,
              width: 1,
              height: 11,
              background: "rgba(91, 70, 48, 0.34)",
            }}
          />
          <div
            style={{
              position: "absolute",
              top: 0,
              height: 7,
              borderRadius: 999,
              left: `${trustLeft}%`,
              width: `${trustWidth}%`,
              background: trustColor,
            }}
          />
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: 6,
        }}
      >
        {friction.map((item) => (
          <div
            key={item.label}
            style={{
              padding: "5px 6px",
              borderRadius: 8,
              background: "rgba(122, 96, 64, 0.08)",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.1 }}>
              {item.value}
            </div>
            <div style={{ fontSize: 10, opacity: 0.62, lineHeight: 1.2 }}>
              {item.label}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 12, opacity: 0.72 }}>
          Known beliefs{" "}
          <strong style={{ fontWeight: 600, opacity: 1 }}>
            {beliefCount}
          </strong>
        </span>
        <span
          style={{
            marginLeft: "auto",
            padding: "1px 8px",
            borderRadius: 999,
            border: "1px solid rgba(181, 118, 31, 0.34)",
            background: "rgba(224, 168, 60, 0.18)",
            color: "#7c5518",
            fontSize: 10.5,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
          }}
        >
          Secrets {agent.trace.secretCount}
        </span>
      </div>

      <div>
        <div
          style={{
            fontSize: 10,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            opacity: 0.55,
          }}
        >
          Inventions
        </div>
        {inventions.length === 0 ? (
          <div style={{ marginTop: 3, fontSize: 12, opacity: 0.58 }}>
            No inventions known yet
          </div>
        ) : (
          <div
            style={{
              marginTop: 5,
              display: "flex",
              flexWrap: "wrap",
              gap: 5,
            }}
          >
            {inventions.map(({ kind, knowledge }) => (
              <span
                key={kind}
                title={`${INVENTION_LABELS[kind]} — ${knowledge.source} since tick ${knowledge.discoveredAtTick}${
                  knowledge.visibility === "secret" ? " · kept secret" : ""
                }`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 7px 2px 8px",
                  borderRadius: 999,
                  border: "1px solid rgba(122, 96, 64, 0.24)",
                  background: "rgba(255, 251, 240, 0.72)",
                  fontSize: 11.5,
                  lineHeight: 1.35,
                }}
              >
                <span>{INVENTION_LABELS[kind]}</span>
                <span
                  style={{
                    padding: "0 5px",
                    borderRadius: 999,
                    fontSize: 9,
                    letterSpacing: "0.05em",
                    textTransform: "uppercase",
                    ...INVENTION_SOURCE_STYLES[knowledge.source],
                  }}
                >
                  {knowledge.source}
                </span>
                {knowledge.visibility === "secret" && (
                  <span
                    aria-label="Secret invention"
                    title="Kept secret by this critter"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      color: "#8d3f2c",
                    }}
                  >
                    <LockIcon size={11} />
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      <div>
        <div
          style={{
            fontSize: 10,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            opacity: 0.55,
          }}
        >
          Recent rumors
        </div>
        {recentRumors.length === 0 ? (
          <div style={{ marginTop: 3, fontSize: 12, opacity: 0.58 }}>
            No rumors heard yet
          </div>
        ) : (
          <ul
            style={{
              listStyle: "none",
              margin: "5px 0 0",
              padding: 0,
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {recentRumors.map((rumor) => {
              const negative =
                rumor.kind === "raid" || rumor.kind === "hoard";
              return (
                <li
                  key={rumor.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    minWidth: 0,
                    fontSize: 11.5,
                  }}
                >
                  <span
                    style={{
                      flexShrink: 0,
                      padding: "1px 6px",
                      borderRadius: 999,
                      background: negative
                        ? "rgba(181, 83, 60, 0.16)"
                        : "rgba(107, 160, 143, 0.16)",
                      color: negative ? "#8d3f2c" : "#426f64",
                      fontSize: 10,
                      letterSpacing: "0.04em",
                      textTransform: "uppercase",
                    }}
                  >
                    {rumor.kind}
                  </span>
                  <span
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      opacity: 0.76,
                    }}
                  >
                    ({rumor.x}, {rumor.y}) ·{" "}
                    {rumor.faction === "west" ? "West" : "East"} ·{" "}
                    {Math.round(rumor.strength * 100)}%
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

export default function VillageSandbox() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const apiRef = useRef<VillageSceneApi | null>(null);
  const studioContainerRef = useRef<HTMLDivElement | null>(null);
  const studioApiRef = useRef<HeroStudioApi | null>(null);
  const [studioParams] = useState<StudioQueryParams>(() =>
    readStudioParamsFromLocation()
  );
  const [studioAsset, setStudioAsset] = useState<StudioAssetId | null>(
    studioParams.studio
  );
  const studioMountAssetRef = useRef<StudioAssetId>(
    studioAsset ?? DEFAULT_STUDIO_ASSET_ID
  );
  const isHeroStudio = studioAsset !== null;
  const [studioDusk, setStudioDusk] = useState(studioParams.dusk);
  const [studioState, setStudioState] = useState<BuildingLifecycleState>(
    studioParams.state
  );
  const [studioAnim, setStudioAnim] = useState<CritterAnimState>(
    studioParams.anim
  );
  const [studioProp, setStudioProp] = useState<CritterPropKind>(
    studioParams.prop
  );
  const [studioAccessory, setStudioAccessory] =
    useState<CritterAccessoryKind>(studioParams.accessory);
  const [compactHud, setCompactHud] = useState(false);
  const [status, setStatus] = useState<VillageSceneStatus>(() => {
    const initialSim = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    return {
      canUndo: false,
      canRedo: false,
      buildingCount: 0,
      dusk: false,
      tool: "build",
      hoverLabel: null,
      isMuted: false,
      personalityPreset: DEFAULT_COHORT_PRESET.id,
      personalityLabel: DEFAULT_COHORT_PRESET.label,
      personalityWhisper: "",
      simSpeed: 1,
      selectedAgent: null,
      trustLensEnabled: false,
      territory: {
        westSpecies: initialSim.westSpecies,
        eastSpecies: initialSim.eastSpecies,
        westTiles: initialSim.westTileCount,
        eastTiles: initialSim.eastTileCount,
        population: initialSim.agents.length,
        buildings: initialSim.westBuildings + initialSim.eastBuildings,
        ruinsCount: initialSim.ruinsCount,
        tradeExchanges: initialSim.tradeExchanges,
        raidCount: initialSim.raidCount,
        tension: initialSim.tension,
        phase: initialSim.phase,
        winner: initialSim.winner,
        erasedCount: initialSim.erasedCount,
        gossipExchanges: initialSim.gossipExchanges,
        wornRoadCount: initialSim.wornRoadCount,
        topWhisper: initialSim.topWhisper,
        complementarity: initialSim.complementarity,
        season: initialSim.season,
        noticeBoards: 0,
        townHalls: 0,
        markets: 0,
        walls: 0,
        gates: 0,
        boardPostsCount: initialSim.boardPostsCount,
        boardReadsCount: initialSim.boardReadsCount,
        activeProposals: initialSim.proposals.filter(
          (proposal) => !proposal.completed
        ).length,
        chronicle: (initialSim.chronicle ?? []).map((entry) => ({
          ...entry,
        })),
        inventionsDiscoveredCount: initialSim.inventionsDiscoveredCount ?? 0,
        roster: initialSim.agents.map((agent) => ({
          id: agent.id,
          name: agent.name,
        })),
      },
    };
  });

  const [statsOpen, setStatsOpen] = useState(false);
  const [newGameOpen, setNewGameOpen] = useState(false);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const [whatIfOpen, setWhatIfOpen] = useState(false);

  const handleStatus = useCallback((next: VillageSceneStatus) => {
    setStatus(next);
  }, []);

  const startNewGame = (presetId: CohortPresetId): void => {
    apiRef.current?.setPersonalityPreset(presetId);
    apiRef.current?.reset();
    setNewGameOpen(false);
  };

  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const syncCompactHud = (): void => {
      setCompactHud(media.matches);
    };
    syncCompactHud();
    media.addEventListener("change", syncCompactHud);
    return () => media.removeEventListener("change", syncCompactHud);
  }, []);

  useEffect(() => {
    if (isHeroStudio) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const api = mountVillageScene(canvas, handleStatus);
    apiRef.current = api;
    return () => {
      apiRef.current = null;
      api.dispose();
    };
  }, [handleStatus, isHeroStudio]);

  useEffect(() => {
    if (!isHeroStudio) return;
    const container = studioContainerRef.current;
    if (!container) return;
    const studio = mountHeroStudio(container, studioMountAssetRef.current);
    studio.setDusk(studioParams.dusk);
    studio.setState(studioParams.state);
    studio.setAnim(studioParams.anim);
    studio.setProp(studioParams.prop);
    studio.setAccessory(studioParams.accessory);
    studioApiRef.current = studio;
    return () => {
      studioApiRef.current = null;
      studio.dispose();
    };
  }, [isHeroStudio, studioParams]);

  const dusk = isHeroStudio ? studioDusk : status.dusk;
  const toggleHeroStudioDusk = (): void => {
    const next = !studioDusk;
    setStudioDusk(next);
    studioApiRef.current?.setDusk(next);
  };
  const selectStudioAsset = (id: StudioAssetId): void => {
    studioMountAssetRef.current = id;
    setStudioAsset(id);
    studioApiRef.current?.setAsset(id);
  };
  const selectStudioState = (next: BuildingLifecycleState): void => {
    setStudioState(next);
    studioApiRef.current?.setState(next);
  };
  const selectStudioAnim = (next: CritterAnimState): void => {
    setStudioAnim(next);
    studioApiRef.current?.setAnim(next);
  };
  const selectStudioProp = (next: CritterPropKind): void => {
    setStudioProp(next);
    studioApiRef.current?.setProp(next);
  };
  const selectStudioAccessory = (next: CritterAccessoryKind): void => {
    setStudioAccessory(next);
    studioApiRef.current?.setAccessory(next);
  };
  const activeStudioAssetId = studioAsset ?? DEFAULT_STUDIO_ASSET_ID;
  const activeStudioAsset = STUDIO_ASSETS[activeStudioAssetId];
  const studioLabel = activeStudioAsset.label;
  const isStudioCritter =
    isHeroStudio && activeStudioAsset.kind === "critter";
  const seasonLabel = SEASON_LABELS[status.territory.season];
  const westName = speciesDisplayName(status.territory.westSpecies);
  const eastName = speciesDisplayName(status.territory.eastSpecies);
  const territoryBalance = `${westName} ${status.territory.westTiles} · ${eastName} ${status.territory.eastTiles}`;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        background: isHeroStudio
          ? studioDusk
            ? "#2c2732"
            : "#f4ecdc"
          : status.dusk
            ? "#2c2732"
            : "#f6eedb",
        transition: "background 600ms ease",
      }}
    >
      {isHeroStudio ? (
        <div
          ref={studioContainerRef}
          aria-label={`${studioLabel} Studio`}
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 0,
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          aria-label="Village building sandbox"
          style={{
            display: "block",
            width: "100%",
            height: "100%",
            touchAction: "none",
            outline: "none",
            cursor: "crosshair",
          }}
        />
      )}

      {/* Cold-press cotton paper grain over the whole viewport */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 5,
          pointerEvents: "none",
          backgroundImage: PAPER_GRAIN_URI,
          backgroundSize: "240px 240px",
          mixBlendMode: "multiply",
          opacity: dusk ? 0.09 : 0.16,
          transition: "opacity 600ms ease",
        }}
      />

      {/* Soft paper-edge vignette */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 6,
          pointerEvents: "none",
          background: dusk
            ? "radial-gradient(ellipse at center, rgba(0, 0, 0, 0) 50%, rgba(14, 11, 20, 0.46) 100%)"
            : "radial-gradient(ellipse at center, rgba(246, 238, 219, 0) 52%, rgba(112, 84, 52, 0.2) 100%)",
          mixBlendMode: "multiply",
          transition: "background 600ms ease",
        }}
      />

      {/* Top-left: history (or studio title + Day/Dusk toggle) */}
      {isHeroStudio ? (
        <div
          style={{
            position: "absolute",
            top: 16,
            left: 16,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            zIndex: 10,
            maxWidth: "calc(100vw - 32px)",
          }}
        >
          <div
            style={{
              ...PARCHMENT_BUTTON,
              cursor: "default",
              display: "flex",
              alignItems: "center",
            }}
          >
            {studioLabel} Studio
          </div>
          {STUDIO_ASSET_LIST.length > 1 && (
            <div
              role="group"
              aria-label="Studio assets"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 2,
                padding: 4,
                borderRadius: 18,
                border: "1px solid rgba(122, 96, 64, 0.24)",
                background: "rgba(248, 241, 224, 0.86)",
                boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
                maxWidth: "100%",
              }}
            >
              {STUDIO_ASSET_LIST.map((asset) => {
                const active = studioAsset === asset.id;
                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => selectStudioAsset(asset.id)}
                    aria-pressed={active}
                    aria-label={asset.label}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      padding: "0 14px",
                      borderRadius: 999,
                      border: "none",
                      background: active
                        ? "linear-gradient(180deg, #b9724c, #98593a)"
                        : "transparent",
                      color: active ? "#fbf4e4" : "#5b4630",
                      fontFamily:
                        "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                      fontSize: 14,
                      letterSpacing: "0.02em",
                      cursor: "pointer",
                      boxShadow: active
                        ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                        : "none",
                      transition:
                        "background 160ms ease, color 160ms ease, box-shadow 160ms ease",
                      userSelect: "none",
                      touchAction: "manipulation",
                    }}
                  >
                    {asset.label}
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            style={buttonStyle()}
            onClick={toggleHeroStudioDusk}
            aria-pressed={studioDusk}
            aria-label={studioDusk ? "Switch to day" : "Switch to dusk"}
          >
            {studioDusk ? "Day" : "Dusk"}
          </button>
          {isStudioCritter ? (
            <>
              <div
                role="group"
                aria-label="Critter animation"
                style={{
                  display: "flex",
                  gap: 2,
                  padding: 4,
                  borderRadius: 999,
                  border: "1px solid rgba(122, 96, 64, 0.24)",
                  background: "rgba(248, 241, 224, 0.86)",
                  boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
                  backdropFilter: "blur(6px)",
                  WebkitBackdropFilter: "blur(6px)",
                }}
              >
                {STUDIO_ANIMS.map((option) => {
                  const active = studioAnim === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => selectStudioAnim(option.id)}
                      aria-pressed={active}
                      aria-label={option.label}
                      style={{
                        minWidth: 44,
                        minHeight: 44,
                        padding: "0 11px",
                        borderRadius: 999,
                        border: "none",
                        background: active
                          ? "linear-gradient(180deg, #b9724c, #98593a)"
                          : "transparent",
                        color: active ? "#fbf4e4" : "#5b4630",
                        fontFamily:
                          "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                        fontSize: 13,
                        letterSpacing: "0.015em",
                        cursor: "pointer",
                        boxShadow: active
                          ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                          : "none",
                        transition:
                          "background 160ms ease, color 160ms ease, box-shadow 160ms ease",
                        userSelect: "none",
                        touchAction: "manipulation",
                      }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <div
                role="group"
                aria-label="Critter prop"
                style={{
                  display: "flex",
                  gap: 2,
                  padding: 4,
                  borderRadius: 999,
                  border: "1px solid rgba(122, 96, 64, 0.24)",
                  background: "rgba(248, 241, 224, 0.86)",
                  boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
                  backdropFilter: "blur(6px)",
                  WebkitBackdropFilter: "blur(6px)",
                }}
              >
                {STUDIO_PROPS.map((option) => {
                  const active = studioProp === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => selectStudioProp(option.id)}
                      aria-pressed={active}
                      aria-label={option.label}
                      style={{
                        minWidth: 44,
                        minHeight: 44,
                        padding: "0 11px",
                        borderRadius: 999,
                        border: "none",
                        background: active
                          ? "linear-gradient(180deg, #b9724c, #98593a)"
                          : "transparent",
                        color: active ? "#fbf4e4" : "#5b4630",
                        fontFamily:
                          "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                        fontSize: 13,
                        letterSpacing: "0.015em",
                        cursor: "pointer",
                        boxShadow: active
                          ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                          : "none",
                        transition:
                          "background 160ms ease, color 160ms ease, box-shadow 160ms ease",
                        userSelect: "none",
                        touchAction: "manipulation",
                      }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <div
                role="group"
                aria-label="Critter accessory"
                style={{
                  display: "flex",
                  gap: 2,
                  padding: 4,
                  borderRadius: 999,
                  border: "1px solid rgba(122, 96, 64, 0.24)",
                  background: "rgba(248, 241, 224, 0.86)",
                  boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
                  backdropFilter: "blur(6px)",
                  WebkitBackdropFilter: "blur(6px)",
                }}
              >
                {STUDIO_ACCESSORIES.map((option) => {
                  const active = studioAccessory === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => selectStudioAccessory(option.id)}
                      aria-pressed={active}
                      aria-label={option.label}
                      style={{
                        minWidth: 44,
                        minHeight: 44,
                        padding: "0 10px",
                        borderRadius: 999,
                        border: "none",
                        background: active
                          ? "linear-gradient(180deg, #b9724c, #98593a)"
                          : "transparent",
                        color: active ? "#fbf4e4" : "#5b4630",
                        fontFamily:
                          "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                        fontSize: 13,
                        letterSpacing: "0.015em",
                        cursor: "pointer",
                        boxShadow: active
                          ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                          : "none",
                        transition:
                          "background 160ms ease, color 160ms ease, box-shadow 160ms ease",
                        userSelect: "none",
                        touchAction: "manipulation",
                      }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div
              role="group"
              aria-label="Building state"
              style={{
                display: "flex",
                gap: 2,
                padding: 4,
                borderRadius: 999,
                border: "1px solid rgba(122, 96, 64, 0.24)",
                background: "rgba(248, 241, 224, 0.86)",
                boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
              }}
            >
              {STUDIO_STATES.map((option) => {
                const active = studioState === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => selectStudioState(option.id)}
                    aria-pressed={active}
                    aria-label={option.label}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      padding: "0 11px",
                      borderRadius: 999,
                      border: "none",
                      background: active
                        ? "linear-gradient(180deg, #b9724c, #98593a)"
                        : "transparent",
                      color: active ? "#fbf4e4" : "#5b4630",
                      fontFamily:
                        "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                      fontSize: 13,
                      letterSpacing: "0.015em",
                      cursor: "pointer",
                      boxShadow: active
                        ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                        : "none",
                      transition:
                        "background 160ms ease, color 160ms ease, box-shadow 160ms ease",
                      userSelect: "none",
                      touchAction: "manipulation",
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            position: "absolute",
            top: 16,
            left: 16,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 8,
            zIndex: 10,
            maxWidth: "calc(100vw - 32px)",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
            }}
          >
            <div
              role="group"
              aria-label="Territory speed"
              style={{
                display: "flex",
                gap: 2,
                padding: 3,
                borderRadius: 999,
                border: "1px solid rgba(122, 96, 64, 0.24)",
                background: "rgba(248, 241, 224, 0.86)",
                boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
              }}
            >
              {SIM_SPEED_OPTIONS.map((option) => {
                const active = status.simSpeed === option.speed;
                return (
                  <button
                    key={option.speed}
                    type="button"
                    onClick={() => apiRef.current?.setSimSpeed(option.speed)}
                    aria-pressed={active}
                    aria-label={option.label}
                    title={option.hint}
                    style={{
                      minWidth: 40,
                      minHeight: 36,
                      padding: "0 10px",
                      borderRadius: 999,
                      border: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: active
                        ? "linear-gradient(180deg, #b9724c, #98593a)"
                        : "transparent",
                      color: active ? "#fbf4e4" : "#5b4630",
                      fontFamily:
                        "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                      fontSize: 13,
                      letterSpacing: "0.02em",
                      cursor: "pointer",
                      boxShadow: active
                        ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                        : "none",
                      transition:
                        "background 160ms ease, color 160ms ease, box-shadow 160ms ease",
                      userSelect: "none",
                      touchAction: "manipulation",
                    }}
                  >
                    {option.speed === 0 ? (
                      <PauseIcon size={16} />
                    ) : (
                      option.label
                    )}
                  </button>
                );
              })}
            </div>
            <div
              role="status"
              aria-label={`Season: ${seasonLabel}`}
              title="Current season"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                minHeight: 36,
                padding: "0 12px",
                borderRadius: 999,
                border: status.dusk
                  ? "1px solid rgba(244, 238, 226, 0.16)"
                  : "1px solid rgba(122, 96, 64, 0.18)",
                background: status.dusk
                  ? "rgba(45, 50, 70, 0.52)"
                  : "rgba(248, 241, 224, 0.72)",
                color: status.dusk
                  ? "rgba(244, 238, 226, 0.78)"
                  : "rgba(91, 70, 48, 0.78)",
                fontFamily:
                  "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                fontSize: 12.5,
                letterSpacing: "0.03em",
                whiteSpace: "nowrap",
                userSelect: "none",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
                transition: "background 400ms ease, color 400ms ease",
              }}
            >
              <span
                aria-hidden
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  background: SEASON_DOT_COLORS[status.territory.season],
                  opacity: status.dusk ? 0.7 : 0.9,
                }}
              />
              {seasonLabel}
            </div>
            <button
              type="button"
              onClick={() =>
                apiRef.current?.setTrustLensEnabled(!status.trustLensEnabled)
              }
              aria-pressed={status.trustLensEnabled}
              aria-label="Trust Lens"
              title="Highlight institutions and critter trust stances"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                minHeight: 36,
                padding: "0 12px",
                borderRadius: 999,
                border: status.trustLensEnabled
                  ? "1px solid rgba(181, 118, 31, 0.55)"
                  : status.dusk
                    ? "1px solid rgba(244, 238, 226, 0.16)"
                    : "1px solid rgba(122, 96, 64, 0.22)",
                background: status.trustLensEnabled
                  ? "linear-gradient(180deg, #b9724c, #98593a)"
                  : status.dusk
                    ? "rgba(45, 50, 70, 0.56)"
                    : "rgba(248, 241, 224, 0.82)",
                color: status.trustLensEnabled
                  ? "#fbf4e4"
                  : status.dusk
                    ? "rgba(244, 238, 226, 0.9)"
                    : "rgba(91, 70, 48, 0.9)",
                fontFamily:
                  "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                fontSize: 13,
                letterSpacing: "0.015em",
                cursor: "pointer",
                boxShadow: status.trustLensEnabled
                  ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                  : "0 2px 10px rgba(84, 62, 38, 0.12)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
                userSelect: "none",
                touchAction: "manipulation",
                transition:
                  "background 160ms ease, color 160ms ease, border-color 160ms ease",
              }}
            >
              <TrustLensIcon size={15} />
              <span>Trust Lens</span>
            </button>
            <div style={{ position: "relative", display: "inline-flex" }}>
              <button
                type="button"
                onClick={() => setWhatIfOpen((open) => !open)}
                aria-expanded={whatIfOpen}
                aria-haspopup="menu"
                aria-label="What-If shocks"
                title="Poke the island with a shock"
                style={{
                  ...hudPillStyle(false, status.dusk),
                  ...(whatIfOpen
                    ? {
                        background: status.dusk
                          ? "rgba(45, 50, 70, 0.78)"
                          : "rgba(238, 226, 202, 0.96)",
                      }
                    : null),
                }}
              >
                <span>What-If</span>
                <span aria-hidden style={{ opacity: 0.55, marginLeft: -1 }}>
                  <ChevronIcon size={13} open={whatIfOpen} />
                </span>
              </button>
              {whatIfOpen && (
                <div
                  role="menu"
                  aria-label="What-If shocks"
                  style={{
                    ...HUD_POPOVER_STYLE,
                    width: 228,
                    maxWidth: "calc(100vw - 32px)",
                    padding: 8,
                    display: "flex",
                    flexDirection: "column",
                    gap: 3,
                  }}
                >
                  <div
                    style={{
                      padding: "4px 8px 6px",
                      fontSize: 11,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      opacity: 0.6,
                    }}
                  >
                    What-If shocks
                  </div>
                  {WHAT_IF_SHOCKS.map((option) => (
                    <button
                      key={option.shock}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        apiRef.current?.triggerShock(option.shock);
                        setWhatIfOpen(false);
                      }}
                      aria-label={`Trigger shock: ${option.label}`}
                      title={option.hint}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-start",
                        gap: 1,
                        width: "100%",
                        minHeight: 40,
                        padding: "6px 10px",
                        borderRadius: 9,
                        border: "1px solid transparent",
                        background: "transparent",
                        color: "#5b4630",
                        fontFamily: "inherit",
                        fontSize: 13.5,
                        letterSpacing: "0.015em",
                        textAlign: "left",
                        cursor: "pointer",
                        userSelect: "none",
                        touchAction: "manipulation",
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{option.label}</span>
                      <span style={{ fontSize: 11, opacity: 0.62 }}>
                        {option.hint}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
            }}
          >
          <div
            style={{
              position: "relative",
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            <button
              type="button"
              onClick={() => setStatsOpen((open) => !open)}
              aria-expanded={statsOpen}
              aria-controls="village-stats-card"
              aria-label={`Population ${status.territory.population}. ${
                statsOpen ? "Hide" : "Show"
              } village details.`}
              title="Village details"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                minHeight: 36,
                padding: "0 11px",
                borderRadius: 999,
                border: status.dusk
                  ? "1px solid rgba(244, 238, 226, 0.16)"
                  : "1px solid rgba(122, 96, 64, 0.22)",
                background: status.dusk
                  ? "rgba(45, 50, 70, 0.56)"
                  : "rgba(248, 241, 224, 0.82)",
                color: status.dusk
                  ? "rgba(244, 238, 226, 0.9)"
                  : "rgba(91, 70, 48, 0.9)",
                fontFamily:
                  "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                fontSize: 13,
                letterSpacing: "0.015em",
                cursor: "pointer",
                boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
                userSelect: "none",
                touchAction: "manipulation",
                transition: "background 400ms ease, color 400ms ease",
              }}
            >
              <VillagerIcon size={16} />
              <span>Pop {status.territory.population}</span>
              <span aria-hidden style={{ opacity: 0.55, marginLeft: -1 }}>
                <ChevronIcon size={13} open={statsOpen} />
              </span>
            </button>
            {statsOpen && (
              <div
                id="village-stats-card"
                role="region"
                aria-label="Village details"
                style={{
                  position: "absolute",
                  top: "calc(100% + 8px)",
                  left: 0,
                  minWidth: 220,
                  maxWidth: "calc(100vw - 32px)",
                  padding: "10px 14px",
                  borderRadius: 14,
                  border: "1px solid rgba(122, 96, 64, 0.3)",
                  background: "rgba(248, 241, 224, 0.96)",
                  color: "#5b4630",
                  fontFamily:
                    "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                  fontSize: 13,
                  lineHeight: 1.5,
                  letterSpacing: "0.015em",
                  boxShadow: "0 10px 28px rgba(84, 62, 38, 0.2)",
                  backdropFilter: "blur(8px)",
                  WebkitBackdropFilter: "blur(8px)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                  zIndex: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Buildings</span>
                  <span>{status.buildingCount}</span>
                </div>
                {status.territory.ruinsCount > 0 && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 16,
                    }}
                  >
                    <span style={{ opacity: 0.68 }}>Ruins</span>
                    <span>{status.territory.ruinsCount}</span>
                  </div>
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Territory</span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: "#5c9c97",
                      }}
                    />
                    {westName} {status.territory.westTiles} / {eastName}{" "}
                    {status.territory.eastTiles}
                    <span
                      aria-hidden
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: "#c98a45",
                      }}
                    />
                  </span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Trades &amp; Raids</span>
                  <span style={{ whiteSpace: "nowrap" }}>
                    Trades {status.territory.tradeExchanges} · Raids{" "}
                    {status.territory.raidCount}
                  </span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Tension</span>
                  <span>
                    {Math.round(status.territory.tension * 100)}%
                  </span>
                </div>
                <div
                  aria-hidden
                  style={{
                    height: 1,
                    margin: "2px 0",
                    background: "rgba(122, 96, 64, 0.16)",
                  }}
                />
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Notice Boards</span>
                  <span>{status.territory.noticeBoards}</span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Town Halls</span>
                  <span>{status.territory.townHalls}</span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Markets</span>
                  <span>{status.territory.markets}</span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Board Posts</span>
                  <span style={{ whiteSpace: "nowrap" }}>
                    {status.territory.boardPostsCount} posted ·{" "}
                    {status.territory.boardReadsCount} read
                  </span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Active proposals</span>
                  <span>{status.territory.activeProposals}</span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                  }}
                >
                  <span style={{ opacity: 0.68 }}>Inventions</span>
                  <span>{status.territory.inventionsDiscoveredCount}</span>
                </div>
              </div>
            )}
          </div>
          <div
            style={{
              position: "relative",
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            <button
              type="button"
              onClick={() => setChronicleOpen((open) => !open)}
              aria-expanded={chronicleOpen}
              aria-controls="village-chronicle-card"
              aria-label={`Island Chronicle, ${
                status.territory.chronicle.length
              } ${status.territory.chronicle.length === 1 ? "entry" : "entries"}`}
              title="Island Chronicle"
              style={{
                ...hudPillStyle(false, status.dusk),
                ...(chronicleOpen
                  ? {
                      background: status.dusk
                        ? "rgba(45, 50, 70, 0.78)"
                        : "rgba(238, 226, 202, 0.96)",
                    }
                  : null),
              }}
            >
              <ChronicleIcon size={15} />
              <span>Chronicle</span>
              {status.territory.chronicle.length > 0 && (
                <span
                  style={{
                    padding: "1px 6px",
                    borderRadius: 999,
                    background: status.dusk
                      ? "rgba(244, 238, 226, 0.14)"
                      : "rgba(122, 96, 64, 0.12)",
                    fontSize: 10.5,
                  }}
                >
                  {status.territory.chronicle.length}
                </span>
              )}
              <span aria-hidden style={{ opacity: 0.55, marginLeft: -1 }}>
                <ChevronIcon size={13} open={chronicleOpen} />
              </span>
            </button>
            {chronicleOpen && (
              <div
                id="village-chronicle-card"
                role="region"
                aria-label="Island Chronicle"
                style={{
                  ...HUD_POPOVER_STYLE,
                  width: 332,
                  maxWidth: "calc(100vw - 32px)",
                  maxHeight: 340,
                  overflowY: "auto",
                  padding: "10px 14px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: 12,
                  }}
                >
                  <span
                    style={{
                      fontSize: 11,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      opacity: 0.6,
                    }}
                  >
                    Island Chronicle
                  </span>
                  <span style={{ fontSize: 11, opacity: 0.6 }}>
                    {status.territory.inventionsDiscoveredCount}{" "}
                    {status.territory.inventionsDiscoveredCount === 1
                      ? "invention"
                      : "inventions"}
                  </span>
                </div>
                {status.territory.chronicle.length === 0 ? (
                  <div style={{ fontSize: 12.5, opacity: 0.62, lineHeight: 1.45 }}>
                    No milestones yet — watch critters invent, adopt ideas, and
                    weather what-if shocks.
                  </div>
                ) : (
                  <ol
                    style={{
                      listStyle: "none",
                      margin: 0,
                      padding: 0,
                      display: "flex",
                      flexDirection: "column",
                      gap: 7,
                    }}
                  >
                    {status.territory.chronicle.map((entry, index) => {
                      const kindStyle = CHRONICLE_KIND_STYLES[entry.kind];
                      return (
                        <li
                          key={entry.id}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 3,
                            paddingBottom: 7,
                            borderBottom:
                              index === status.territory.chronicle.length - 1
                                ? "none"
                                : "1px solid rgba(122, 96, 64, 0.12)",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              fontSize: 10,
                              letterSpacing: "0.05em",
                              textTransform: "uppercase",
                              opacity: 0.72,
                            }}
                          >
                            <span
                              style={{
                                padding: "1px 6px",
                                borderRadius: 999,
                                background: kindStyle.background,
                                color: kindStyle.color,
                              }}
                            >
                              {kindStyle.label}
                            </span>
                            <span>
                              {SEASON_LABELS[entry.season]} · Tick {entry.tick}
                            </span>
                          </div>
                          <div style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                            {renderChronicleHeadline(
                              entry.headline,
                              status.territory.roster,
                              (agentId) =>
                                apiRef.current?.selectAgent(agentId, true)
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {/* Top-right: history, new game, atmosphere + sound */}
      {!isHeroStudio && (
      <div
        style={{
          position: "absolute",
          top: compactHud ? 160 : 16,
          right: 16,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: 8,
          zIndex: 10,
          maxWidth: "calc(100vw - 32px)",
        }}
      >
        <button
          type="button"
          style={iconButtonStyle(!status.canUndo)}
          disabled={!status.canUndo}
          onClick={() => apiRef.current?.undo()}
          aria-label="Undo"
          title={status.canUndo ? "Undo" : "Nothing to undo"}
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          style={iconButtonStyle(!status.canRedo)}
          disabled={!status.canRedo}
          onClick={() => apiRef.current?.redo()}
          aria-label="Redo"
          title={status.canRedo ? "Redo" : "Nothing to redo"}
        >
          <RedoIcon />
        </button>
        <div style={{ position: "relative", display: "inline-flex" }}>
          <button
            type="button"
            style={{
              ...iconButtonStyle(),
              ...(newGameOpen
                ? { background: "rgba(238, 226, 202, 0.96)" }
                : null),
            }}
            onClick={() => setNewGameOpen((open) => !open)}
            aria-pressed={newGameOpen}
            aria-expanded={newGameOpen}
            aria-haspopup="true"
            aria-label="New game"
            title="New game"
          >
            <NewGameIcon />
          </button>
          {newGameOpen && (
            <div
              role="menu"
              aria-label="New game"
              style={{
                position: "absolute",
                top: "calc(100% + 8px)",
                right: 0,
                width: 224,
                maxWidth: "calc(100vw - 32px)",
                padding: 8,
                borderRadius: 14,
                border: "1px solid rgba(122, 96, 64, 0.3)",
                background: "rgba(248, 241, 224, 0.97)",
                color: "#5b4630",
                fontFamily:
                  "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                boxShadow: "0 10px 28px rgba(84, 62, 38, 0.2)",
                backdropFilter: "blur(8px)",
                WebkitBackdropFilter: "blur(8px)",
                display: "flex",
                flexDirection: "column",
                gap: 3,
                zIndex: 12,
              }}
            >
              <div
                style={{
                  padding: "4px 8px 6px",
                  fontSize: 11,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  opacity: 0.6,
                }}
              >
                New game
              </div>
              {COHORT_PRESET_LIST.map((preset) => {
                const active = status.personalityPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="menuitem"
                    onClick={() => startNewGame(preset.id)}
                    aria-label={`New game: ${preset.label}`}
                    title={preset.description}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      width: "100%",
                      minHeight: 36,
                      padding: "6px 10px",
                      borderRadius: 9,
                      border: active
                        ? "1px solid rgba(185, 114, 76, 0.45)"
                        : "1px solid transparent",
                      background: active
                        ? "rgba(185, 114, 76, 0.12)"
                        : "transparent",
                      color: "#5b4630",
                      fontFamily: "inherit",
                      fontSize: 14,
                      letterSpacing: "0.015em",
                      textAlign: "left",
                      cursor: "pointer",
                      userSelect: "none",
                      touchAction: "manipulation",
                    }}
                  >
                    <span>{preset.label}</span>
                    {active && (
                      <span
                        style={{
                          fontSize: 10.5,
                          letterSpacing: "0.06em",
                          textTransform: "uppercase",
                          opacity: 0.55,
                        }}
                      >
                        Current
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button
          type="button"
          style={iconButtonStyle()}
          onClick={() => apiRef.current?.setDusk(!status.dusk)}
          aria-pressed={status.dusk}
          aria-label={status.dusk ? "Switch to day" : "Switch to dusk"}
          title={status.dusk ? "Switch to day" : "Switch to dusk"}
        >
          {status.dusk ? <SunIcon /> : <MoonIcon />}
        </button>
        <button
          type="button"
          style={iconButtonStyle()}
          onClick={() => apiRef.current?.toggleMute()}
          aria-pressed={status.isMuted}
          aria-label={status.isMuted ? "Unmute sound" : "Mute sound"}
          title={status.isMuted ? "Unmute sound" : "Mute sound"}
        >
          {status.isMuted ? <SoundOffIcon /> : <SoundOnIcon />}
        </button>
      </div>
      )}

      {/* Glass-box critter inspector for the selected WorldSimAgent */}
      {!isHeroStudio && status.selectedAgent && (
        <CritterInspector
          agent={status.selectedAgent}
          onClose={() => apiRef.current?.selectAgent(null)}
        />
      )}

      {/* Bottom-center: hover whisper + quiet tool bar */}
      {!isHeroStudio && (
      <div
        style={{
          position: "absolute",
          bottom: 16,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 10,
          maxWidth: "calc(100vw - 32px)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 8,
          pointerEvents: "none",
        }}
      >
        {status.hoverLabel !== null && (
          <div
            style={{
              padding: "5px 14px",
              borderRadius: 999,
              border: "1px solid rgba(122, 96, 64, 0.16)",
              background: status.dusk
                ? "rgba(45, 50, 70, 0.52)"
                : "rgba(248, 241, 224, 0.7)",
              color: status.dusk
                ? "rgba(244, 238, 226, 0.84)"
                : "rgba(91, 70, 48, 0.82)",
              fontFamily:
                "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
              fontSize: 12.5,
              letterSpacing: "0.03em",
              whiteSpace: "nowrap",
              textAlign: "center",
              pointerEvents: "none",
              backdropFilter: "blur(4px)",
              WebkitBackdropFilter: "blur(4px)",
              transition: "background 400ms ease, color 400ms ease",
            }}
          >
            {status.hoverLabel}
          </div>
        )}

        <div
          role="toolbar"
          aria-label="Village tools"
          style={{
            display: "flex",
            gap: 2,
            padding: 4,
            borderRadius: 999,
            border: "1px solid rgba(122, 96, 64, 0.24)",
            background: status.dusk
              ? "rgba(45, 50, 70, 0.62)"
              : "rgba(248, 241, 224, 0.86)",
            boxShadow: "0 2px 10px rgba(84, 62, 38, 0.14)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            pointerEvents: "auto",
            transition: "background 400ms ease",
          }}
        >
          {TOOLS.map((option) => {
            const active = status.tool === option.id;
            const Icon = TOOL_ICONS[option.id];
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => apiRef.current?.setTool(option.id)}
                aria-pressed={active}
                aria-label={option.label}
                title={option.label}
                style={{
                  minWidth: 62,
                  minHeight: 44,
                  padding: "0 10px",
                  borderRadius: 999,
                  border: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  background: active
                    ? "linear-gradient(180deg, #b9724c, #98593a)"
                    : "transparent",
                  color: active
                    ? "#fbf4e4"
                    : status.dusk
                      ? "rgba(244, 238, 226, 0.8)"
                      : "rgba(91, 70, 48, 0.82)",
                  fontFamily:
                    "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
                  fontSize: 13.5,
                  letterSpacing: "0.02em",
                  cursor: "pointer",
                  boxShadow: active
                    ? "0 2px 8px rgba(90, 54, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
                    : "none",
                  transition:
                    "background 160ms ease, color 160ms ease, box-shadow 160ms ease",
                  userSelect: "none",
                  touchAction: "manipulation",
                }}
              >
                <Icon size={16} />
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>

        <div
          style={{
            fontFamily:
              "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
            fontSize: 11.5,
            letterSpacing: "0.02em",
            color: status.dusk
              ? "rgba(244, 238, 226, 0.62)"
              : "rgba(91, 70, 48, 0.62)",
            whiteSpace: "nowrap",
            textAlign: "center",
            pointerEvents: "none",
          }}
        >
          {TOOLS.find((option) => option.id === status.tool)?.hint ?? ""}
        </div>
      </div>
      )}
    </div>
  );
}
