import { createRegistry } from "@blocks/core";

export type EnvironmentPresetId =
  | "diorama"
  | "harbor"
  | "studio"
  | "toybox"
  | "night";

export interface EnvironmentPreset {
  id: EnvironmentPresetId;
  label: string;
  background: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  keyPosition: [number, number, number];
  rimColor: string;
  rimIntensity: number;
  gridCellColor: string;
  gridSectionColor: string;
  padBorderColor: string;
  padFillColor: string;
  /** Matte world disc under the build grid. */
  groundColor: string;
  /** Translucent sea disc, used when `hasWater` is set. */
  waterColor?: string;
  hasWater?: boolean;
}

/** Cool rim light shared by every preset so shadows stay on the same side. */
export const ENVIRONMENT_RIM_POSITION: [number, number, number] = [-22, 18, -24];

export interface EnvironmentLightRig {
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  keyPosition: [number, number, number];
  rimColor: string;
  rimIntensity: number;
  rimPosition: [number, number, number];
}

export const BUILTIN_ENVIRONMENTS: readonly EnvironmentPreset[] = [
  {
    id: "diorama",
    label: "Diorama",
    background: "#F8EBD4",
    fogColor: "#F6E2C2",
    fogNear: 46,
    fogFar: 128,
    hemiSky: "#FFF6E0",
    hemiGround: "#6D78C4",
    hemiIntensity: 1.12,
    keyColor: "#FFD27A",
    keyIntensity: 2.45,
    keyPosition: [22, 34, 14],
    rimColor: "#8EA2E6",
    rimIntensity: 0.72,
    gridCellColor: "#E4D2B4",
    gridSectionColor: "#C4A882",
    padBorderColor: "#D97706",
    padFillColor: "#EAD7B8",
    groundColor: "#E7D3B0",
  },
  {
    id: "harbor",
    label: "Harbor",
    background: "#D7EEF8",
    fogColor: "#D4E7F0",
    fogNear: 50,
    fogFar: 140,
    hemiSky: "#E7F4FB",
    hemiGround: "#6E8CA8",
    hemiIntensity: 1.05,
    keyColor: "#FFC978",
    keyIntensity: 2.3,
    keyPosition: [28, 38, 12],
    rimColor: "#7EB4D6",
    rimIntensity: 0.62,
    gridCellColor: "#C5D0D6",
    gridSectionColor: "#8AA0AE",
    padBorderColor: "#0F766E",
    padFillColor: "#D6D1C7",
    groundColor: "#C9C3B4",
    waterColor: "#1E93A8",
    hasWater: true,
  },
  {
    id: "studio",
    label: "Studio",
    background: "#F6F3EE",
    fogColor: "#F6F3EE",
    fogNear: 55,
    fogFar: 135,
    hemiSky: "#FFF8F0",
    hemiGround: "#9BB0D0",
    hemiIntensity: 1.12,
    keyColor: "#FFE7C2",
    keyIntensity: 2.2,
    keyPosition: [26, 42, 22],
    rimColor: "#93C5FD",
    rimIntensity: 0.62,
    gridCellColor: "#CBD5E1",
    gridSectionColor: "#94A3B8",
    padBorderColor: "#3B82F6",
    padFillColor: "#E2E8F0",
    groundColor: "#E6E1D8",
  },
  {
    id: "toybox",
    label: "Toybox",
    background: "#E0F2FE",
    fogColor: "#E0F2FE",
    fogNear: 55,
    fogFar: 140,
    hemiSky: "#FFF6D8",
    hemiGround: "#7EB0D8",
    hemiIntensity: 1.2,
    keyColor: "#FFE4A8",
    keyIntensity: 2.35,
    keyPosition: [28, 44, 18],
    rimColor: "#7DD3FC",
    rimIntensity: 0.68,
    gridCellColor: "#93C5FD",
    gridSectionColor: "#38BDF8",
    padBorderColor: "#F97316",
    padFillColor: "#BAE6FD",
    groundColor: "#D7E7C8",
  },
  {
    id: "night",
    label: "Neon Night",
    background: "#0F172A",
    fogColor: "#0F172A",
    fogNear: 50,
    fogFar: 130,
    hemiSky: "#6366F1",
    hemiGround: "#1A1038",
    hemiIntensity: 0.72,
    keyColor: "#F6D7A8",
    keyIntensity: 1.55,
    keyPosition: [24, 38, 20],
    rimColor: "#EC4899",
    rimIntensity: 0.85,
    gridCellColor: "#1E293B",
    gridSectionColor: "#334155",
    padBorderColor: "#38BDF8",
    padFillColor: "#1E293B",
    groundColor: "#141A2E",
  },
];

export const DEFAULT_ENVIRONMENT_ID: EnvironmentPresetId = "diorama";

export const environmentRegistry = createRegistry<EnvironmentPreset>(
  BUILTIN_ENVIRONMENTS,
  (env) => env.id,
  DEFAULT_ENVIRONMENT_ID
);

export const getEnvironmentPreset = (id?: string): EnvironmentPreset =>
  environmentRegistry.get(id);

/** Warm key + cool fill/rim taken from a preset, shared by editor and viewports. */
export const getEnvironmentLightRig = (id?: string): EnvironmentLightRig => {
  const env = getEnvironmentPreset(id);
  return {
    hemiSky: env.hemiSky,
    hemiGround: env.hemiGround,
    hemiIntensity: env.hemiIntensity,
    keyColor: env.keyColor,
    keyIntensity: env.keyIntensity,
    keyPosition: env.keyPosition,
    rimColor: env.rimColor,
    rimIntensity: env.rimIntensity,
    rimPosition: ENVIRONMENT_RIM_POSITION,
  };
};

const PRESET_IDS = new Set<string>(BUILTIN_ENVIRONMENTS.map((env) => env.id));

export const isEnvironmentPresetId = (
  value: string
): value is EnvironmentPresetId => PRESET_IDS.has(value);

export const ENVIRONMENT_LIST = BUILTIN_ENVIRONMENTS;
