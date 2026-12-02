import type * as THREE from "three";
import {
  getMaterialDefinition,
  LITE_PART_SPECS,
  type Part,
} from "@blocks/core";
import { getPartGeometry as getEditorPartGeometry } from "@/components/editor/parts/geometries";
import { getPartGeometry as getWorkshopPartGeometry } from "./partGeometries";
import { getWorkshopPartFinish } from "@/components/workshop/partFinish";

export type VisualStyle = "studio" | "workshop" | "space";

export interface PartMaterialOptions {
  geometry?: THREE.BufferGeometry;
  ghost?: boolean;
  highlighted?: boolean;
  opacity?: number;
  transparent?: boolean;
  emissiveOverride?: string;
  emissiveIntensity?: number;
}

export interface PartMaterialProps {
  color: string;
  roughness: number;
  metalness: number;
  vertexColors: boolean;
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  emissive: string;
  emissiveIntensity: number;
}

/**
 * Resolves the Three.js geometry for a part kind under the given visual style.
 * `"workshop"` uses the tactile rounded-toy geometries; `"studio"` and `"space"`
 * use the canonical editor/shipyard geometries.
 */
export function resolvePartGeometry(
  kind: string,
  style: VisualStyle = "studio"
): THREE.BufferGeometry {
  return style === "workshop"
    ? getWorkshopPartGeometry(kind)
    : getEditorPartGeometry(kind);
}

/**
 * Resolves standardized `meshStandardMaterial` props for a `Part` across all
 * viewports (`studio`, `workshop`, `space`), unifying finish, vertex colors,
 * ghost/transparency, and highlight/emissive overrides.
 */
export function resolvePartMaterialProps(
  part: Part,
  style: VisualStyle = "studio",
  options: PartMaterialOptions = {}
): PartMaterialProps {
  const {
    geometry,
    ghost = false,
    highlighted = false,
    opacity: opacityOverride,
    transparent: transparentOverride,
    emissiveOverride,
    emissiveIntensity: emissiveIntensityOverride,
  } = options;

  const shape = geometry ?? resolvePartGeometry(part.kind, style);
  const hasVertexColors = shape.hasAttribute("color");
  const matDef = getMaterialDefinition(part.material);
  const finish =
    style === "studio"
      ? { roughness: matDef.roughness, metalness: matDef.metalness }
      : getWorkshopPartFinish(part.material);

  const transparent = ghost
    ? (transparentOverride ?? true)
    : transparentOverride !== undefined
      ? transparentOverride
      : opacityOverride !== undefined && opacityOverride < 1
        ? true
        : matDef.transparent;

  const opacity = ghost
    ? (opacityOverride ?? 0.45)
    : opacityOverride !== undefined
      ? opacityOverride
      : matDef.opacity;

  const depthWrite = !ghost && !transparent;
  const vertexColors = hasVertexColors && !ghost && !transparent;

  const usesWheelPalette =
    !ghost &&
    !transparent &&
    part.kind === "wheel" &&
    part.color === LITE_PART_SPECS.wheel.color &&
    (style === "workshop" || hasVertexColors);

  const isEmissiveMaterial = part.material === "emissive";

  let emissive = "#000000";
  let emissiveIntensity = 0;

  if (emissiveOverride !== undefined) {
    emissive = emissiveOverride;
    emissiveIntensity = emissiveIntensityOverride ?? 0.5;
  } else if (highlighted) {
    emissive = "#F59E0B";
    emissiveIntensity = emissiveIntensityOverride ?? 0.65;
  } else if (isEmissiveMaterial) {
    emissive = part.color;
    emissiveIntensity =
      emissiveIntensityOverride ??
      (style === "studio" ? matDef.emissiveIntensity : 0.45);
  } else if (style === "workshop" && part.kind === "cockpit") {
    emissive = "#0284C7";
    emissiveIntensity = emissiveIntensityOverride ?? 0.12;
  } else if (emissiveIntensityOverride !== undefined) {
    emissiveIntensity = emissiveIntensityOverride;
  }

  return {
    color: usesWheelPalette ? "#FFFFFF" : part.color,
    roughness: finish.roughness,
    metalness: finish.metalness,
    vertexColors,
    transparent,
    opacity,
    depthWrite,
    emissive,
    emissiveIntensity,
  };
}
