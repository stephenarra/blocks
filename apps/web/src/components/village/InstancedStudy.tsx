import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import { importedPaint, surfaceFinish, type PigmentProfile } from "./importedPaint";
import type { StudyLODSet } from "./TexturedStudyMesh";

const ignore = () => null;
const LEVELS = ["near", "far", "tiny"] as const;
type Level = (typeof LEVELS)[number];
const HIDDEN = 255;

export interface StudyInstance {
  key: string;
  /** World matrix of the asset root (position, yaw and every scale). */
  matrix: T.Matrix4;
  /** World height in metres, used for screen-space LOD selection. */
  height: number;
}

interface LevelPart {
  mesh: T.InstancedMesh;
  hull: T.InstancedMesh | null;
  /** Source mesh transform relative to the asset root. */
  local: T.Matrix4;
}

interface Built {
  parts: Record<Level, LevelPart[]>;
  groups: Record<Level, T.Group>;
  dispose: () => void;
}

function build(
  lods: StudyLODSet,
  profile: PigmentProfile,
  dusk: boolean,
  inkMaterial: T.Material,
  capacity: number
): Built {
  const parts: Record<Level, LevelPart[]> = { near: [], far: [], tiny: [] };
  const groups = {} as Record<Level, T.Group>;
  const paints: ReturnType<typeof importedPaint>[] = [];
  const disposables: T.InstancedMesh[] = [];
  // One shared surface finish per asset. Per-instance variation is a colour
  // multiplier on the instance, so every copy shares one material and one draw.
  const finish = surfaceFinish(profile, `shared:${profile}`);

  for (const level of LEVELS) {
    const group = new T.Group();
    group.name = `study-${profile}-${level}`;
    groups[level] = group;
    const source = lods[level];
    if (!source) continue;
    const distant = level !== "near";
    const paint = importedPaint(dusk, undefined, distant, finish);
    paints.push(paint);
    source.updateMatrixWorld(true);
    source.traverse((obj) => {
      if (!(obj instanceof T.Mesh)) return;
      const orig = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!orig) return;
      const material = paint.wrap(orig, obj);
      const mesh = new T.InstancedMesh(obj.geometry, material, capacity);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor = new T.InstancedBufferAttribute(
        new Float32Array(capacity * 3).fill(1),
        3
      );
      mesh.instanceColor.setUsage(T.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = !distant;
      mesh.receiveShadow = true;
      mesh.raycast = ignore;
      group.add(mesh);
      disposables.push(mesh);
      let hull: T.InstancedMesh | null = null;
      if (!distant) {
        // Keep a separate instance buffer: sharing one InstancedBufferAttribute
        // between two InstancedMeshes renders the hull at the identity transform
        // on ANGLE Metal, stacking opaque sepia ink at the world origin.
        hull = new T.InstancedMesh(obj.geometry, inkMaterial, capacity);
        hull.instanceMatrix.setUsage(T.DynamicDrawUsage);
        hull.count = 0;
        hull.frustumCulled = false;
        hull.raycast = ignore;
        group.add(hull);
        disposables.push(hull);
      }
      parts[level].push({ mesh, hull, local: obj.matrixWorld.clone() });
    });
  }

  return {
    parts,
    groups,
    dispose() {
      paints.forEach((p) => p.dispose());
      // Geometry belongs to the cached model. Only free the instance buffers.
      disposables.forEach((m) => m.dispose());
    },
  };
}

const scratchMatrix = new T.Matrix4();
const scratchColor = new T.Color();
const frustum = new T.Frustum();
const viewProjection = new T.Matrix4();
const sphere = new T.Sphere();

/**
 * Draws every copy of one reconstructed asset (rocks, stumps, props) with one
 * InstancedMesh per LOD level and mesh. The cost is a few draw calls per asset
 * type instead of several per copy. Each copy picks its own LOD from projected
 * height, is frustum culled individually, and carries a seeded colour variation.
 */
export const InstancedStudy = memo(function InstancedStudy({
  lods,
  profile,
  dusk,
  inkMaterial,
  instances,
  tintRange = 0.1,
}: {
  lods: StudyLODSet;
  profile: PigmentProfile;
  dusk: boolean;
  inkMaterial: T.Material;
  instances: StudyInstance[];
  /** Per-channel brightness variation across copies. */
  tintRange?: number;
}) {
  const built = useMemo(
    () => build(lods, profile, dusk, inkMaterial, Math.max(1, instances.length)),
    [lods, profile, dusk, inkMaterial, instances.length]
  );
  useEffect(() => () => built.dispose(), [built]);

  const levelOf = useRef<Uint8Array>(new Uint8Array(0));
  const dirty = useRef(true);
  const tints = useMemo(
    () =>
      instances.map((inst) => {
        const own = surfaceFinish(profile, inst.key).tint;
        const base = surfaceFinish(profile, `shared:${profile}`).tint;
        const ratio = (a: number, b: number) =>
          T.MathUtils.clamp(a / Math.max(b, 0.001), 1 - tintRange, 1 + tintRange);
        return new T.Color(
          ratio(own.r, base.r),
          ratio(own.g, base.g),
          ratio(own.b, base.b)
        );
      }),
    [instances, profile, tintRange]
  );

  useEffect(() => {
    levelOf.current = new Uint8Array(instances.length).fill(HIDDEN);
    dirty.current = true;
  }, [instances, built]);

  useFrame(({ camera, size }) => {
    const levels = levelOf.current;
    if (levels.length !== instances.length) return;
    viewProjection.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    frustum.setFromProjectionMatrix(viewProjection);
    const focal = size.height * camera.projectionMatrix.elements[5]!;
    let changed = dirty.current;
    for (let i = 0; i < instances.length; i++) {
      const inst = instances[i]!;
      const e = inst.matrix.elements;
      sphere.center.set(e[12]!, e[13]! + inst.height * 0.5, e[14]!);
      sphere.radius = inst.height * 0.75;
      let next = HIDDEN;
      if (frustum.intersectsSphere(sphere)) {
        const dx = camera.position.x - e[12]!;
        const dy = camera.position.y - e[13]!;
        const dz = camera.position.z - e[14]!;
        const dist = Math.max(0.25, Math.hypot(dx, dy, dz));
        const pixels = (inst.height * focal) / dist;
        const cur = levels[i]!;
        // Same hysteresis bands as TexturedStudyLOD so levels never flicker.
        if (cur === 0 || cur === HIDDEN) {
          next = pixels < 26 ? 2 : pixels < 56 ? 1 : 0;
          if (cur === 0 && pixels >= 56) next = 0;
        } else if (cur === 1) {
          next = pixels > 72 ? 0 : pixels < 26 ? 2 : 1;
        } else {
          next = pixels > 72 ? 0 : pixels > 36 ? 1 : 2;
        }
        // A missing level falls back to the nearest available one.
        if (next === 2 && built.parts.tiny.length === 0) next = 1;
        if (next === 1 && built.parts.far.length === 0) next = 0;
      }
      if (next !== levels[i]) {
        levels[i] = next;
        changed = true;
      }
    }
    if (!changed) return;
    dirty.current = false;

    LEVELS.forEach((level, levelIndex) => {
      const group = built.parts[level];
      let slot = 0;
      for (let i = 0; i < instances.length; i++) {
        if (levels[i] !== levelIndex) continue;
        for (const part of group) {
          scratchMatrix.multiplyMatrices(instances[i]!.matrix, part.local);
          part.mesh.setMatrixAt(slot, scratchMatrix);
          if (part.hull) part.hull.setMatrixAt(slot, scratchMatrix);
          scratchColor.copy(tints[i]!);
          part.mesh.setColorAt(slot, scratchColor);
        }
        slot++;
      }
      for (const part of group) {
        part.mesh.count = slot;
        if (part.hull) part.hull.count = slot;
        part.mesh.instanceMatrix.needsUpdate = true;
        if (part.hull) part.hull.instanceMatrix.needsUpdate = true;
        part.mesh.instanceColor!.needsUpdate = true;
      }
    });
  });

  return (
    <group name={`study-${profile}`}>
      {LEVELS.map((level) => (
        <primitive key={level} object={built.groups[level]} />
      ))}
    </group>
  );
});
