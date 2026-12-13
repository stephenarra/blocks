import {
  BrickWall,
  Castle,
  Eraser,
  Flower2,
  Hammer,
  House,
  Mountain,
  Route,
  Sprout,
  Store,
  Trees,
  Waves,
  Wind,
  type LucideIcon,
} from "lucide-react";
import type { VillageBuildingKind, VillageCardKind, VillagePresetId } from "@blocks/core";
import { cn } from "@/lib/utils";
import type {
  VillageConnectionStatus,
  VillageSimSpeed,
  VillageTerraBrush,
  VillageTool,
} from "@/components/village/villageSyncHelpers";

export const GLASS =
  "border border-white/70 bg-[rgba(255,248,238,0.78)] text-[#3c342c] shadow-[0_10px_28px_rgba(72,52,32,0.12)] backdrop-blur-xl";

export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#c65d42]";

const ROOM_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export const TOOLS: {
  id: VillageTool;
  label: string;
  hint: string;
  icon: LucideIcon;
}[] = [
  {
    id: "path",
    label: "Path",
    hint: "Drag to draw · Slide back to undo · Cross water for a bridge",
    icon: Route,
  },
  {
    id: "build",
    label: "Build",
    hint: "Tap to place · Drag up for floors · Tap to recolor",
    icon: Hammer,
  },
  {
    id: "wall",
    label: "Wall",
    hint: "Drag a wall · Cross it with a path to open a gate",
    icon: BrickWall,
  },
  {
    id: "terra",
    label: "Terra",
    hint: "Drag to paint meadow, hill, water, trees, or flowers",
    icon: Mountain,
  },
  {
    id: "erase",
    label: "Erase",
    hint: "Drag to clear paths, walls, trees, and buildings",
    icon: Eraser,
  },
];

export const ISLANDS: { preset: VillagePresetId; label: string }[] = [
  { preset: "willow_bend", label: "Willow Bend" },
  { preset: "meadow_island", label: "Meadow Island" },
  { preset: "twin_rivers", label: "Twin Rivers" },
  { preset: "harbor_cove", label: "Harbor Cove" },
  { preset: "hilltop_keep", label: "Hilltop Keep" },
];

export const BUILD_KINDS: {
  kind: VillageBuildingKind;
  label: string;
  icon: LucideIcon;
}[] = [
  { kind: "cottage", label: "Cottage", icon: House },
  { kind: "market", label: "Market", icon: Store },
  { kind: "mill", label: "Mill", icon: Wind },
  { kind: "tower", label: "Tower", icon: Castle },
];

export const TERRA_BRUSHES: {
  brush: VillageTerraBrush;
  label: string;
  icon: LucideIcon;
}[] = [
  { brush: "meadow", label: "Meadow", icon: Sprout },
  { brush: "hill", label: "Hill", icon: Mountain },
  { brush: "water", label: "Water", icon: Waves },
  { brush: "trees", label: "Trees", icon: Trees },
  { brush: "flowers", label: "Flowers", icon: Flower2 },
];

export const CARD_ICONS: Record<VillageCardKind, LucideIcon> = {
  cobble_road: Route,
  stone_bridge: Waves,
  cottage: House,
  market: Store,
  windmill: Wind,
  stone_wall: BrickWall,
  watchtower: Castle,
  pine_grove: Trees,
  terrace_hill: Mountain,
};

export const CONNECTION_BADGE: Record<
  VillageConnectionStatus,
  { dot: string; pulse: boolean; label: (peerCount: number) => string }
> = {
  connected: {
    dot: "bg-emerald-500",
    pulse: false,
    label: (peerCount) => `Live · ${peerCount}`,
  },
  "local-tabs": {
    dot: "bg-teal-500",
    pulse: false,
    label: (peerCount) => `Tabs · ${peerCount}`,
  },
  connecting: {
    dot: "bg-amber-500",
    pulse: true,
    label: () => "Syncing…",
  },
  local: {
    dot: "bg-[#b7aa9c]",
    pulse: false,
    label: () => "Local",
  },
};

export const SPEEDS: { speed: VillageSimSpeed; label: string }[] = [
  { speed: 0, label: "Pause" },
  { speed: 1, label: "1×" },
  { speed: 2, label: "2×" },
];

export const createRoomId = (): string => {
  let suffix = "";
  const push = (index: number) => {
    suffix += ROOM_ALPHABET[index % ROOM_ALPHABET.length] ?? "a";
  };
  try {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) push(byte);
  } catch {
    for (let index = 0; index < 6; index += 1) {
      push(Math.floor(Math.random() * ROOM_ALPHABET.length));
    }
  }
  return `village-${suffix}`;
};

export const segmentClass = (active: boolean) =>
  cn(
    "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors",
    FOCUS,
    active
      ? "bg-white text-[#3c342c] shadow-[0_1px_2px_rgba(72,52,32,0.16)]"
      : "text-[#6f6458] hover:bg-white/55"
  );
