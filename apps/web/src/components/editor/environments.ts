import { createRegistry } from "@blocks/core";

export type EnvironmentPresetId = "studio" | "toybox" | "night";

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
}

export const BUILTIN_ENVIRONMENTS: readonly EnvironmentPreset[] = [
  {
    id: "studio",
    label: "Studio",
    background: "#F4F6FA",
    fogColor: "#F4F6FA",
    fogNear: 55,
    fogFar: 135,
    hemiSky: "#FFFFFF",
    hemiGround: "#CBD5E1",
    hemiIntensity: 1.15,
    keyColor: "#FFFDF7",
    keyIntensity: 2.1,
    keyPosition: [26, 42, 22],
    rimColor: "#BFDBFE",
    rimIntensity: 0.55,
    gridCellColor: "#CBD5E1",
    gridSectionColor: "#94A3B8",
    padBorderColor: "#3B82F6",
    padFillColor: "#E2E8F0",
  },
  {
    id: "toybox",
    label: "Toybox",
    background: "#E0F2FE",
    fogColor: "#E0F2FE",
    fogNear: 55,
    fogFar: 140,
    hemiSky: "#FEF9C3",
    hemiGround: "#86EFAC",
    hemiIntensity: 1.25,
    keyColor: "#FFFBEB",
    keyIntensity: 2.3,
    keyPosition: [28, 44, 18],
    rimColor: "#7DD3FC",
    rimIntensity: 0.65,
    gridCellColor: "#93C5FD",
    gridSectionColor: "#38BDF8",
    padBorderColor: "#F97316",
    padFillColor: "#BAE6FD",
  },
  {
    id: "night",
    label: "Neon Night",
    background: "#0F172A",
    fogColor: "#0F172A",
    fogNear: 50,
    fogFar: 130,
    hemiSky: "#6366F1",
    hemiGround: "#020617",
    hemiIntensity: 0.75,
    keyColor: "#E0E7FF",
    keyIntensity: 1.4,
    keyPosition: [24, 38, 20],
    rimColor: "#EC4899",
    rimIntensity: 0.9,
    gridCellColor: "#1E293B",
    gridSectionColor: "#334155",
    padBorderColor: "#38BDF8",
    padFillColor: "#1E293B",
  },
];

export const DEFAULT_ENVIRONMENT_ID: EnvironmentPresetId = "studio";

export const environmentRegistry = createRegistry<EnvironmentPreset>(
  BUILTIN_ENVIRONMENTS,
  (env) => env.id,
  DEFAULT_ENVIRONMENT_ID
);

export const getEnvironmentPreset = (id?: string): EnvironmentPreset =>
  environmentRegistry.get(id);

export const ENVIRONMENT_LIST = BUILTIN_ENVIRONMENTS;
