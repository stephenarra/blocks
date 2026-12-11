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
  getExperienceProfile,
  getExperiencesByFamily,
  LIVE_SANDBOX_MODE_ID,
  PARTY_GAMES,
  SCRAPYARD_RUMBLE_MODE_ID,
  TOWER_DEFENSE_MODE_ID,
  type ExperienceFamily,
  type ExperienceLevel,
  type ExperienceProfile,
  type ExperienceVariant,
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

export interface ExperienceVariantLink {
  variant: ExperienceVariant;
  title: string;
  description: string;
  href: string;
  profileId: ExperienceLevel;
}

export interface ExperienceFamilyGroup {
  family: ExperienceFamily;
  title: string;
  variants: readonly ExperienceVariantLink[];
}

const FAMILY_CATALOG: readonly {
  family: ExperienceFamily;
  title: string;
  variants: readonly ExperienceVariant[];
}[] = [
  { family: "design", title: "Design", variants: ["studio"] },
  {
    family: "strategy",
    title: "Strategy",
    variants: ["trials", "ship", "arena"],
  },
  {
    family: "learning",
    title: "Learning",
    variants: ["circuits", "mechanics"],
  },
];

const VARIANT_TITLE = {
  studio: "Studio",
  trials: "Trials",
  ship: "Ship",
  arena: "Arena",
  circuits: "Circuits",
  mechanics: "Mechanics",
} as const satisfies Record<ExperienceVariant, string>;

const CANONICAL_PROFILE_ID = {
  studio: "studio",
  trials: "lite",
  ship: "shipyard",
  // Party and Scrapyard share /games. Defense is the arena with its own route.
  arena: "defense",
  circuits: "engineering",
  mechanics: "gauntlet",
} as const satisfies Record<ExperienceVariant, ExperienceLevel>;

const variantLink = (
  family: ExperienceFamily,
  variant: ExperienceVariant
): ExperienceVariantLink | undefined => {
  const matches = getExperiencesByFamily(family).filter(
    (profile) => profile.variant === variant
  );
  const profile =
    matches.find((item) => item.id === CANONICAL_PROFILE_ID[variant]) ??
    matches[0];
  if (!profile) return undefined;
  return {
    variant,
    title: VARIANT_TITLE[variant],
    description: profile.summary,
    href: profile.route,
    profileId: profile.id,
  };
};

export const EXPERIENCE_FAMILY_GROUPS: readonly ExperienceFamilyGroup[] =
  FAMILY_CATALOG.map(({ family, title, variants }) => ({
    family,
    title,
    variants: variants.flatMap((variant) => {
      const link = variantLink(family, variant);
      return link ? [link] : [];
    }),
  }));

export const PARTY_EXPERIENCE_PROFILE: ExperienceProfile =
  getExperienceProfile("party");

/** localStorage key remembering the last party so it can be rejoined in one tap. */
export const LAST_PARTY_KEY = "blocks:lastParty";
