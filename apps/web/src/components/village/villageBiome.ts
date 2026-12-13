/**
 * Extensible Biome & Season Theme contract for the Village diorama.
 *
 * Meadow is the active default; Winter Snow and Autumn Harvest presets live
 * alongside it as pure data so future seasons/landscapes plug into the same
 * shader, environment, and terrain pipeline without duplicating geometry.
 */

export type VillageBiomeId = "meadow" | "winter_snow" | "autumn_harvest";

export type VillageWorldFrame = "floating_diorama" | "coastal_island";

export interface VillageBiomeLighting {
  daySun: string;
  daySunIntensity: number;
  daySky: string;
  dayGround: string;
  dayBackground: string;
  dayFog: string;
  dayHills: string;
  duskSun: string;
  duskSky: string;
  duskGround: string;
  duskBackground: string;
  duskFog: string;
  duskHills: string;
}

export interface VillageBiomeWater {
  dayShallow: string;
  dayDeep: string;
  duskShallow: string;
  duskDeep: string;
  foamDay: string;
  foamDusk: string;
}

export interface VillageBiomeTerrain {
  meadowA: string;
  meadowB: string;
  moistBank: string;
  highlandA: string;
  highlandB: string;
  cliffRockTop: string;
  cliffRockBottom: string;
  /** 0 = bare roofs/meadow, 1 = snow-draped upward normals & eaves. */
  snowCapAmount: number;
}

export interface VillageBiomeParticles {
  dayMote: string;
  duskMote: string;
  cloudTint: string;
}

export interface VillageBiomeTheme {
  id: VillageBiomeId;
  label: string;
  worldFrame: VillageWorldFrame;
  lighting: VillageBiomeLighting;
  water: VillageBiomeWater;
  terrain: VillageBiomeTerrain;
  particles: VillageBiomeParticles;
}

export const VILLAGE_BIOMES: Record<VillageBiomeId, VillageBiomeTheme> = {
  meadow: {
    id: "meadow",
    label: "Sunlit Meadow",
    worldFrame: "floating_diorama",
    lighting: {
      daySun: "#ffe7bd",
      daySunIntensity: 2.1,
      daySky: "#c9dcf0",
      dayGround: "#8fa36d",
      dayBackground: "#ece6d6",
      dayFog: "#efe8d8",
      dayHills: "#9cb3b5",
      duskSun: "#a8c7f0",
      duskSky: "#5878b0",
      duskGround: "#394b68",
      duskBackground: "#2b3e60",
      duskFog: "#2d4166",
      duskHills: "#293b59",
    },
    water: {
      dayShallow: "#6ca8b0",
      dayDeep: "#4f889c",
      duskShallow: "#294360",
      duskDeep: "#1a2f4a",
      foamDay: "#f2efe4",
      foamDusk: "#8aa1b0",
    },
    terrain: {
      meadowA: "#82a868",
      meadowB: "#95b570",
      moistBank: "#5d8c52",
      highlandA: "#aeb472",
      highlandB: "#b8bf7c",
      cliffRockTop: "#a4947e",
      cliffRockBottom: "#6f6458",
      snowCapAmount: 0,
    },
    particles: {
      dayMote: "#e6d18c",
      duskMote: "#f7c46a",
      cloudTint: "#f7f1e3",
    },
  },
  winter_snow: {
    id: "winter_snow",
    label: "Winter Hearth",
    worldFrame: "floating_diorama",
    lighting: {
      daySun: "#fff0d9",
      daySunIntensity: 1.75,
      daySky: "#bcd2eb",
      dayGround: "#899eb8",
      dayBackground: "#dde4ec",
      dayFog: "#dfe5ed",
      dayHills: "#8ea2ba",
      duskSun: "#8eb2e6",
      duskSky: "#39527d",
      duskGround: "#273652",
      duskBackground: "#1e2e4a",
      duskFog: "#223454",
      duskHills: "#1b2a44",
    },
    water: {
      dayShallow: "#5b859c",
      dayDeep: "#395d75",
      duskShallow: "#223854",
      duskDeep: "#142338",
      foamDay: "#f4f7fa",
      foamDusk: "#9ab0c7",
    },
    terrain: {
      meadowA: "#e6ecf2",
      meadowB: "#d6e0eb",
      moistBank: "#b7c8d9",
      highlandA: "#eef3f7",
      highlandB: "#dce6f0",
      cliffRockTop: "#7d8896",
      cliffRockBottom: "#4e5866",
      snowCapAmount: 0.92,
    },
    particles: {
      dayMote: "#f7fafc",
      duskMote: "#e8f0f7",
      cloudTint: "#e8eef5",
    },
  },
  autumn_harvest: {
    id: "autumn_harvest",
    label: "Golden Harvest",
    worldFrame: "floating_diorama",
    lighting: {
      daySun: "#ffd59c",
      daySunIntensity: 2.05,
      daySky: "#d6d9e8",
      dayGround: "#a3835a",
      dayBackground: "#eee2cf",
      dayFog: "#efe1cb",
      dayHills: "#a89d9b",
      duskSun: "#b0b8e6",
      duskSky: "#586094",
      duskGround: "#3f3852",
      duskBackground: "#2c2e4d",
      duskFog: "#313354",
      duskHills: "#282a45",
    },
    water: {
      dayShallow: "#6b989c",
      dayDeep: "#4a7280",
      duskShallow: "#2b3d59",
      duskDeep: "#1b2840",
      foamDay: "#f5ecdc",
      foamDusk: "#9e98a8",
    },
    terrain: {
      meadowA: "#a89b56",
      meadowB: "#bd9c59",
      moistBank: "#7d8a50",
      highlandA: "#c79458",
      highlandB: "#cf834e",
      cliffRockTop: "#9e856d",
      cliffRockBottom: "#665548",
      snowCapAmount: 0,
    },
    particles: {
      dayMote: "#e09b4e",
      duskMote: "#f7bd63",
      cloudTint: "#f7ead7",
    },
  },
};

export const DEFAULT_VILLAGE_BIOME: VillageBiomeTheme = VILLAGE_BIOMES.meadow;
