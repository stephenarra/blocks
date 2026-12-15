import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import {
  attachImportedInk,
  importedPaint,
  surfaceFinish,
  type PigmentProfile,
} from "./importedPaint";

const ignore = () => null;

export interface StudyLODSet {
  near: T.Group | null;
  far: T.Group | null;
  tiny: T.Group | null;
}

function buildTexturedInstance(
  source: T.Group,
  dusk: boolean,
  distant: boolean,
  finish: ReturnType<typeof surfaceFinish>,
  inkMaterial?: T.Material
): { root: T.Group; dispose: () => void } {
  const root = source.clone(true);
  const paint = importedPaint(dusk, undefined, distant, finish);

  // Collect meshes before adding ink hulls so traverse() never recurses
  const meshes: T.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof T.Mesh) meshes.push(obj);
  });

  for (const mesh of meshes) {
    mesh.castShadow = !distant;
    mesh.receiveShadow = true;
    mesh.raycast = ignore;
    const orig = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (orig) {
      const wrapped = paint.wrap(orig, mesh);
      if (orig.side === T.DoubleSide) {
        wrapped.side = T.DoubleSide;
      }
      mesh.material = wrapped;
    }
    if (inkMaterial && !distant) {
      attachImportedInk(mesh, inkMaterial);
    }
  }

  return {
    root,
    dispose() {
      paint.dispose();
    },
  };
}

/**
 * Renders a Meshopt+WebP TRELLIS.2 study asset through the shared textured
 * watercolor shader (`importedPaint`) with automatic screen-space LOD switching
 * (`near` -> `far` -> `tiny`) and seeded per-instance surface wear (`surfaceFinish`).
 */
export const TexturedStudyLOD = memo(function TexturedStudyLOD({
  lods,
  profile,
  instanceId,
  dusk,
  inkMaterial,
  referenceHeight = 1,
  scale = 1,
  position,
  rotationY = 0,
}: {
  lods: StudyLODSet;
  profile: PigmentProfile;
  instanceId: string;
  dusk: boolean;
  inkMaterial: T.Material;
  /** Approximate world height (used for screen-space LOD switching). */
  referenceHeight?: number;
  scale?: number | [number, number, number];
  position?: [number, number, number];
  rotationY?: number;
}) {
  const groupRef = useRef<T.Group>(null);
  const activeLevelRef = useRef<"near" | "far" | "tiny">("near");
  const worldPos = useMemo(() => new T.Vector3(), []);

  const instances = useMemo(() => {
    const finish = surfaceFinish(profile, instanceId);
    return {
      near: lods.near
        ? buildTexturedInstance(lods.near, dusk, false, finish, inkMaterial)
        : null,
      far: lods.far
        ? buildTexturedInstance(lods.far, dusk, true, finish)
        : null,
      tiny: lods.tiny
        ? buildTexturedInstance(lods.tiny, dusk, true, finish)
        : null,
    };
  }, [lods.near, lods.far, lods.tiny, profile, instanceId, dusk, inkMaterial]);

  useEffect(() => {
    if (instances.near) instances.near.root.visible = true;
    if (instances.far) instances.far.root.visible = false;
    if (instances.tiny) instances.tiny.root.visible = false;
    return () => {
      instances.near?.dispose();
      instances.far?.dispose();
      instances.tiny?.dispose();
    };
  }, [instances]);

  useFrame(({ camera, size }) => {
    const group = groupRef.current;
    if (!group || !instances.near) return;
    group.getWorldPosition(worldPos);
    const dist = Math.max(0.25, camera.position.distanceTo(worldPos));
    const pixels =
      (referenceHeight * size.height * camera.projectionMatrix.elements[5]) /
      dist;

    // Hysteresis thresholds so LODs never flicker during slow camera orbits
    const cur = activeLevelRef.current;
    let next: "near" | "far" | "tiny" = cur;
    if (cur === "near") {
      if (pixels < 26 && instances.tiny) next = "tiny";
      else if (pixels < 56 && instances.far) next = "far";
    } else if (cur === "far") {
      if (pixels > 72) next = "near";
      else if (pixels < 26 && instances.tiny) next = "tiny";
    } else {
      if (pixels > 72) next = "near";
      else if (pixels > 36 && instances.far) next = "far";
    }

    if (next !== cur) {
      activeLevelRef.current = next;
    }
    const chosen =
      (next === "tiny" && instances.tiny)
        ? "tiny"
        : (next === "far" && instances.far)
          ? "far"
          : "near";
    instances.near.root.visible = chosen === "near";
    if (instances.far) instances.far.root.visible = chosen === "far";
    if (instances.tiny) instances.tiny.root.visible = chosen === "tiny";
  });

  if (!instances.near) return null;

  return (
    <group
      name={`study-${profile}`}
      ref={groupRef}
      position={position}
      rotation={[0, rotationY, 0]}
      scale={scale}
    >
      <primitive object={instances.near.root} />
      {instances.far ? <primitive object={instances.far.root} /> : null}
      {instances.tiny ? <primitive object={instances.tiny.root} /> : null}
    </group>
  );
});
