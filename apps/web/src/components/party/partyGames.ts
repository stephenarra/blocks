import {
  Blocks,
  Hammer,
  Magnet,
  Shield,
  Swords,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  CONTRAPTION_ARENA_MODE_ID,
  experienceProfileRegistry,
  getExperienceProfile,
  LIVE_SANDBOX_MODE_ID,
  PARTY_GAMES,
  SCRAPYARD_RUMBLE_MODE_ID,
  TOWER_DEFENSE_MODE_ID,
  type ExperienceLevel,
  type ExperienceProfile,
  type GameModeDefinition,
} from "@blocks/core";

interface PartyGameStyle {
  icon: LucideIcon;
  /** Tailwind classes for the icon tile */
  tile: string;
}

const STYLES: Record<string, PartyGameStyle> = {
  [SCRAPYARD_RUMBLE_MODE_ID]: {
    icon: Magnet,
    tile: "bg-cyan-500/20 text-cyan-300",
  },
  [LIVE_SANDBOX_MODE_ID]: {
    icon: Blocks,
    tile: "bg-teal-500/20 text-teal-300",
  },
  [CONTRAPTION_ARENA_MODE_ID]: {
    icon: Swords,
    tile: "bg-amber-500/20 text-amber-300",
  },
  architect_vs_runner: { icon: Hammer, tile: "bg-sky-500/20 text-sky-300" },
  coop_bridge: { icon: Users, tile: "bg-emerald-500/20 text-emerald-300" },
  [TOWER_DEFENSE_MODE_ID]: {
    icon: Shield,
    tile: "bg-purple-500/20 text-purple-300",
  },
};

const FALLBACK: PartyGameStyle = {
  icon: Users,
  tile: "bg-slate-500/20 text-slate-300",
};

export const getPartyGameStyle = (id: string): PartyGameStyle =>
  STYLES[id] ?? FALLBACK;

export const partyGameList: readonly GameModeDefinition[] = PARTY_GAMES;

export const formatPlayers = (mode: GameModeDefinition): string =>
  mode.minPlayers === mode.maxPlayers
    ? `${mode.maxPlayers} players`
    : `${mode.minPlayers}–${mode.maxPlayers} players`;

export interface SoloGameEntry {
  id: ExperienceLevel;
  href: string;
  name: string;
  tagline: string;
  profile: ExperienceProfile;
}

/**
 * Solo playable experiences derived directly from `@blocks/core`'s
 * `experienceProfileRegistry` so routes, labels, and summaries stay single-sourced.
 */
export const SOLO_GAMES: readonly SoloGameEntry[] = experienceProfileRegistry
  .list()
  .filter((profile) => profile.multiplayer === "none")
  .map((profile) => ({
    id: profile.id,
    href: profile.route,
    name: profile.label,
    tagline: profile.summary,
    profile,
  }));

export const PARTY_EXPERIENCE_PROFILE: ExperienceProfile =
  getExperienceProfile("party");

/** localStorage key remembering the last party so it can be rejoined in one tap. */
export const LAST_PARTY_KEY = "blocks:lastParty";
