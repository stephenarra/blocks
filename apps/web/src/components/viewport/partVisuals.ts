import * as THREE from "three";
import {
  LITE_PART_SPECS,
  type Part,
} from "@blocks/core";
import { getPartMaterialProps } from "@/components/editor/partMaterial";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import { getPartGeometry as getEditorPartGeometry } from "@/components/editor/parts/geometries";
import { getPartGeometry as getWorkshopPartGeometry } from "./partGeometries";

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
  map?: THREE.Texture;
  onBeforeCompile?: THREE.MeshStandardMaterial["onBeforeCompile"];
  customProgramCacheKey?: THREE.MeshStandardMaterial["customProgramCacheKey"];
}

const jitterScratch = new THREE.Color();

const partJitterSeed = (part: Part): string => {
  const withId = part as Part & { id?: string };
  if (withId.id) return withId.id;
  return `${part.kind}:${part.position[0]},${part.position[1]},${part.position[2]}`;
};

/**
 * Resolves the Three.js geometry for a part kind.
 * Cube, wedge, and plate always use the shared beveled editor meshes so
 * Workshop and Shipyard match Studio. Other workshop parts keep molded toys.
 */
export function resolvePartGeometry(
  kind: string,
  style: VisualStyle = "studio"
): THREE.BufferGeometry {
  if (kind === "cube" || kind === "wedge" || kind === "plate" || style !== "workshop") {
    return getEditorPartGeometry(kind);
  }
  return getWorkshopPartGeometry(kind);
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
  const surface = getPartMaterialProps({
    materialId: part.material,
    hex: part.color,
    instanced: false,
  });
  const jittered = applyPartColorJitter(part.color, partJitterSeed(part), jitterScratch);
  const jitteredHex = `#${jittered.getHexString()}`;

  const transparent = ghost
    ? (transparentOverride ?? true)
    : transparentOverride !== undefined
      ? transparentOverride
      : opacityOverride !== undefined && opacityOverride < 1
        ? true
        : surface.transparent;

  const opacity = ghost
    ? (opacityOverride ?? 0.45)
    : opacityOverride !== undefined
      ? opacityOverride
      : surface.opacity;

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
    emissive = jitteredHex;
    emissiveIntensity = emissiveIntensityOverride ?? surface.emissiveIntensity;
  } else if (style === "workshop" && part.kind === "cockpit") {
    emissive = "#0284C7";
    emissiveIntensity = emissiveIntensityOverride ?? 0.12;
  } else if (emissiveIntensityOverride !== undefined) {
    emissiveIntensity = emissiveIntensityOverride;
  }

  return {
    color: usesWheelPalette ? "#FFFFFF" : jitteredHex,
    roughness: surface.roughness,
    metalness: surface.metalness,
    vertexColors,
    transparent,
    opacity,
    depthWrite,
    emissive,
    emissiveIntensity,
    ...(surface.map && !ghost ? { map: surface.map } : {}),
  };
}
