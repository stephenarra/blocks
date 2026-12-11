import * as THREE from "three";
import { getFinishForHex, getMaterialDefinition, type MaterialId } from "@blocks/core";
import { getSurfaceTexture } from "./parts/surfaceTextures";

export const PART_EMISSIVE_INTENSITY = 1.9;

const EMISSIVE_CACHE_KEY = "part-emissive-instance-tint";

/**
 * Instanced and batched meshes store a white emissive and tint it from the
 * per-instance color. `vColor` already includes that color (and vertex colors).
 */
export const tintEmissiveByInstanceColor: THREE.MeshStandardMaterial["onBeforeCompile"] =
  (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
#if defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	totalEmissiveRadiance *= vColor.rgb;
#endif`
    );
  };

export const partEmissiveProgramKey: THREE.MeshStandardMaterial["customProgramCacheKey"] =
  () => EMISSIVE_CACHE_KEY;

export interface PartSurfaceParams {
  materialId?: string;
  /** Swatch used to pick a matte/glossy finish texture. */
  hex?: string;
  /** Instanced/batched meshes tint emissive from instance color. */
  instanced?: boolean;
}

export interface PartSurfaceProps {
  roughness: number;
  metalness: number;
  transparent: boolean;
  opacity: number;
  emissive: string;
  emissiveIntensity: number;
  vertexColors: true;
  map?: THREE.Texture;
  onBeforeCompile?: THREE.MeshStandardMaterial["onBeforeCompile"];
  customProgramCacheKey?: THREE.MeshStandardMaterial["customProgramCacheKey"];
}

const organicFinish = (materialId: MaterialId): boolean =>
  materialId === "matte" || materialId === "glossy";

export const getPartMaterialProps = ({
  materialId,
  hex,
  instanced = false,
}: PartSurfaceParams = {}): PartSurfaceProps => {
  const def = getMaterialDefinition(materialId);
  const emissive = def.id === "emissive";
  const map =
    organicFinish(def.id) && hex
      ? getSurfaceTexture(getFinishForHex(hex)) ?? undefined
      : undefined;

  return {
    roughness: def.roughness,
    metalness: def.metalness,
    transparent: def.transparent,
    opacity: def.opacity,
    emissive: emissive ? "#ffffff" : "#000000",
    emissiveIntensity: emissive ? PART_EMISSIVE_INTENSITY : 0,
    vertexColors: true,
    ...(map ? { map } : {}),
    ...(emissive && instanced
      ? {
          onBeforeCompile: tintEmissiveByInstanceColor,
          customProgramCacheKey: partEmissiveProgramKey,
        }
      : {}),
  };
};

export const createPartMaterial = (
  params: PartSurfaceParams = {}
): THREE.MeshStandardMaterial => {
  const props = getPartMaterialProps(params);
  const material = new THREE.MeshStandardMaterial({
    roughness: props.roughness,
    metalness: props.metalness,
    transparent: props.transparent,
    opacity: props.opacity,
    emissive: props.emissive,
    emissiveIntensity: props.emissiveIntensity,
    vertexColors: props.vertexColors,
    ...(props.map ? { map: props.map } : {}),
  });
  if (props.onBeforeCompile) material.onBeforeCompile = props.onBeforeCompile;
  if (props.customProgramCacheKey) {
    material.customProgramCacheKey = props.customProgramCacheKey;
  }
  return material;
};
