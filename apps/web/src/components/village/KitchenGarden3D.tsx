import { useMemo, useEffect, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import {
  gardenerPose,
  hashCritterSeed,
  type KitchenGarden,
  type VillageSimState,
} from "@blocks/core";
import { createCritter3D, type CritterGeometryKit } from "./critters";
import type { CritterBatch } from "./critters/critterBatch";
import { createWatercolorMaterial } from "./watercolor3D";
import { cottageWear } from "./cottageWear";
import type { VillageField } from "./villageField";
import type { Storybook3DKit } from "./storybook3DKit";

const ignore = () => null;

export function KitchenGarden3D({
  plot,
  kit,
  critterKit,
  field,
  material,
  ink,
  batch,
  dusk,
  simStateRef,
}: {
  plot: KitchenGarden;
  kit: Storybook3DKit;
  critterKit: CritterGeometryKit;
  field: VillageField;
  material: T.ShaderMaterial;
  ink: T.ShaderMaterial;
  batch?: CritterBatch;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const crop = useRef<T.Mesh>(null);
  const outline = useRef<T.Mesh>(null);
  const gardener = useMemo(() => {
    const seed = hashCritterSeed(101, 7, plot.marketId, "garden");
    const species = seed % 3 === 0 ? "rabbit" : "hedgehog";
    return createCritter3D({
      kit: critterKit,
      species,
      role: "gardener",
      traitSeed: seed,
      personality: seed % 2 === 0 ? "jolly" : "curious",
      material,
      inkMaterial: ink,
      batch,
    });
  }, [critterKit, plot.marketId, material, ink, batch]);
  const finish = useMemo(() => {
    const wear = cottageWear(plot.marketId);
    const leaves = createWatercolorMaterial({ dusk, crop: true }).material;
    const soil = createWatercolorMaterial({ dusk }).material;
    const frame = createWatercolorMaterial({
      dusk,
      oak: { phase: wear.phase, age: wear.age, surface: "garden" },
    }).material;
    frame.uniforms.uTint!.value.setRGB(
      1 - 0.19 * wear.age,
      0.97 - 0.12 * wear.age,
      0.88 + 0.12 * wear.roof
    );
    return { leaves, soil, frame, dry: 0.85 + 0.15 * wear.soil };
  }, [dusk, plot.marketId]);
  useEffect(
    () => () => {
      finish.soil.dispose();
      finish.leaves.dispose();
      finish.frame.dispose();
    },
    [finish]
  );
  useEffect(() => () => gardener.dispose(), [gardener]);
  useFrame(({ camera, size }) => {
    const sim = simStateRef.current;
    const state = sim.gardens[plot.marketId];
    if (!crop.current || !outline.current) return;
    if (!state || state.identity !== plot.identity) {
      gardener.root.visible = false;
      gardener.sync();
      crop.current.visible = false;
      return;
    }
    const { phase, progress: t } = state;
    const pose = gardenerPose(plot, state);
    const root = gardener.root;
    root.visible = true;
    root.position.set(pose.x, field.sampleHeight(pose.x, pose.z), pose.z);
    root.rotation.y = pose.yaw;
    gardener.pose({
      time: sim.elapsed,
      distance: pose.distance,
      moving: pose.moving,
      slope: 0,
      dusk,
      activity: "garden",
      exchange: pose.exchange,
      loaded: pose.loaded,
      garden: state,
    });
    const growth =
      phase === "grow"
        ? 0.08 + 0.92 * T.MathUtils.smoothstep(t, 0, 1)
        : phase === "harvest"
        ? 1 - T.MathUtils.smoothstep(t, 0.32, 0.7)
        : phase === "water"
        ? 0.08 * t
        : 0;
    finish.leaves.uniforms.uRipeness!.value = phase === "harvest" ? 1 : growth;
    crop.current.visible = growth > 0.015;
    crop.current.scale.set(0.72 + 0.28 * growth, growth, 0.72 + 0.28 * growth);
    const wet =
      phase === "water"
        ? T.MathUtils.smoothstep(t, 0.12, 0.78)
        : phase === "grow"
        ? 1 - t
        : 0;
    finish.soil.uniforms.uTint!.value.setScalar(finish.dry * (1 - 0.48 * wet));
    const pixels =
      (0.64 * size.height * camera.projectionMatrix.elements[5]) /
      Math.max(
        0.1,
        camera.position.distanceTo(outline.current.parent!.position)
      );
    outline.current.visible = pixels > (outline.current.visible ? 115 : 140);
  });
  return (
    <>
      <group
        name={"kitchen-garden:" + plot.marketId}
        position={[plot.x, field.sampleHeight(plot.x, plot.z) - 0.02, plot.z]}
        rotation={[0, plot.yaw, 0]}
      >
        <mesh geometry={kit.garden} material={finish.frame} raycast={ignore} />
        <mesh
          ref={outline}
          geometry={kit.garden}
          material={ink}
          raycast={ignore}
        />
        <mesh
          name="garden-soil"
          position-y={0.16}
          geometry={kit.gardenSoil}
          material={finish.soil}
          raycast={ignore}
        />
        <mesh
          ref={crop}
          name="garden-crop"
          position-y={0.16}
          geometry={kit.gardenCrop}
          material={finish.leaves}
          raycast={ignore}
        />
      </group>
      <primitive object={gardener.root} scale={0.52} />
    </>
  );
}
