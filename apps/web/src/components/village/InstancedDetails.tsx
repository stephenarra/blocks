import { memo, useEffect, useMemo } from "react";
import * as T from "three";
import type { DetailKit } from "./detailKit";
import type { PlacedDetail } from "./detailPlacement";
import { StaticInstances } from "./StaticInstances";
import { mergeStaticPlacements, type StaticPlacement } from "./mergeStaticGeometry";

const UP = new T.Vector3(0, 1, 0);
const ignore = () => null;

function itemMatrix(item: PlacedDetail): T.Matrix4 {
  return new T.Matrix4().compose(
    new T.Vector3(item.x, item.y - 0.012, item.z),
    new T.Quaternion().setFromAxisAngle(UP, item.rotY),
    new T.Vector3(item.scale, item.scale, item.scale)
  );
}

/**
 * Draws every placed environmental detail with merged static geometry — one
 * wash mesh for shadow-casting props, one for botanicals/ground items, one
 * sepia ink-hull mesh, plus instanced contact shadows and dusk lantern halos.
 */
export const InstancedDetails = memo(function InstancedDetails({
  details,
  kit,
  material,
  inkMaterial,
  shadowGeo,
  shadowMat,
  lanternHaloGeo,
  lanternHaloMat,
  dusk,
}: {
  details: PlacedDetail[];
  kit: DetailKit;
  material: T.Material;
  inkMaterial: T.Material;
  shadowGeo: T.BufferGeometry;
  shadowMat: T.Material;
  lanternHaloGeo: T.BufferGeometry;
  lanternHaloMat: T.Material;
  dusk: boolean;
}) {
  const built = useMemo(() => {
    const casting: StaticPlacement[] = [];
    const soft: StaticPlacement[] = [];
    const inked: StaticPlacement[] = [];
    const shadows: T.Matrix4[] = [];
    const halos: T.Matrix4[] = [];
    const shadowLocal = new T.Matrix4();
    const haloLocal = new T.Matrix4().makeTranslation(0.145, 0.49, 0);
    for (const item of details) {
      const matrix = itemMatrix(item);
      const placement = { geometry: kit[item.kind], matrix };
      if (item.shadowRadius) {
        casting.push(placement);
        shadowLocal.compose(
          new T.Vector3(0, 0.024, 0.02),
          new T.Quaternion(),
          new T.Vector3(item.shadowRadius, 1, item.shadowRadius * 0.88)
        );
        shadows.push(new T.Matrix4().multiplyMatrices(matrix, shadowLocal));
      } else {
        soft.push(placement);
      }
      if (item.inked) inked.push(placement);
      if (item.kind === "gardenLantern" && dusk) {
        halos.push(new T.Matrix4().multiplyMatrices(matrix, haloLocal));
      }
    }
    return {
      casting: mergeStaticPlacements(casting),
      soft: mergeStaticPlacements(soft),
      ink: mergeStaticPlacements(inked),
      shadows,
      halos,
    };
  }, [details, kit, dusk]);

  useEffect(
    () => () => {
      built.casting?.dispose();
      built.soft?.dispose();
      built.ink?.dispose();
    },
    [built]
  );

  return (
    <group name="village-details">
      {built.casting ? (
        <mesh
          geometry={built.casting}
          material={material}
          castShadow
          receiveShadow
          raycast={ignore}
        />
      ) : null}
      {built.soft ? (
        <mesh
          geometry={built.soft}
          material={material}
          receiveShadow
          raycast={ignore}
        />
      ) : null}
      {built.ink ? (
        <mesh geometry={built.ink} material={inkMaterial} raycast={ignore} />
      ) : null}
      <StaticInstances
        geometry={shadowGeo}
        material={shadowMat}
        matrices={built.shadows}
      />
      <StaticInstances
        geometry={lanternHaloGeo}
        material={lanternHaloMat}
        matrices={built.halos}
      />
    </group>
  );
});
