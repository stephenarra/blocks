import { z } from "zod";
import { createRegistry } from "./registry";

export const MATERIAL_IDS = [
  "matte",
  "glossy",
  "emissive",
  "glass",
  "metallic",
] as const;

export const MaterialIdSchema = z.enum(MATERIAL_IDS);
export type MaterialId = z.infer<typeof MaterialIdSchema>;

export const DEFAULT_MATERIAL_ID: MaterialId = "matte";

export interface MaterialDefinition {
  id: MaterialId;
  label: string;
  roughness: number;
  metalness: number;
  opacity: number;
  transparent: boolean;
  emissiveIntensity: number;
}

export const MATERIALS: Record<MaterialId, MaterialDefinition> = {
  matte: {
    id: "matte",
    label: "Matte",
    roughness: 0.85,
    metalness: 0.0,
    opacity: 1,
    transparent: false,
    emissiveIntensity: 0,
  },
  glossy: {
    id: "glossy",
    label: "Glossy",
    roughness: 0.15,
    metalness: 0.1,
    opacity: 1,
    transparent: false,
    emissiveIntensity: 0,
  },
  emissive: {
    id: "emissive",
    label: "Glow",
    roughness: 0.3,
    metalness: 0.0,
    opacity: 1,
    transparent: false,
    emissiveIntensity: 0.75,
  },
  glass: {
    id: "glass",
    label: "Glass",
    roughness: 0.08,
    metalness: 0.05,
    opacity: 0.45,
    transparent: true,
    emissiveIntensity: 0,
  },
  metallic: {
    id: "metallic",
    label: "Metal",
    roughness: 0.25,
    metalness: 0.85,
    opacity: 1,
    transparent: false,
    emissiveIntensity: 0,
  },
};

export const MATERIAL_LIST: readonly MaterialDefinition[] = MATERIAL_IDS.map(
  (id) => MATERIALS[id]
);

export const materialRegistry = createRegistry(
  MATERIAL_LIST,
  (mat) => mat.id,
  DEFAULT_MATERIAL_ID
);

export const getMaterialDefinition = (id?: string): MaterialDefinition =>
  materialRegistry.get(id);
