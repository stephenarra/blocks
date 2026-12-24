import * as THREE from "three";
import {
  getPolishSocketsForStage,
  type PolishSocketStage,
} from "./buildingRegistry";
import {
  observeRuntimeWorldBeats,
  observeVillageSiteEvolution,
  type VillageSiteEvolutionInput,
} from "./runtime";

export type TradeBoatPhase = "away" | "arriving" | "docked" | "departing";

export interface TradeBoatDockOffset {
  readonly x: number;
  readonly z: number;
  readonly visible: boolean;
}

export type DisposableGroup = THREE.Group & {
  dispose(): void;
};

export interface TradeBoatHandle {
  readonly group: THREE.Group;
  update(phase: TradeBoatPhase, progress: number): void;
  dispose(): void;
}

const MIN_WEAR_BRIGHTNESS = 0.82;
const TRADE_BOAT_FAR_Z = 14;
const TRADE_BOAT_DOCK_Z = 0;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function disposeGroupResources(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      if (child.geometry) geometries.add(child.geometry);
      if (Array.isArray(child.material)) {
        for (const mat of child.material) materials.add(mat);
      } else if (child.material) {
        materials.add(child.material);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

/**
 * Softly mutes building brightness from `1.0` (wear `0`) down to `0.82`
 * (wear `1`), clamped and NaN-safe.
 */
export function getWearTintMultiplier(wear: number): number {
  const safeWear = clampUnit(wear);
  return 1 - safeWear * (1 - MIN_WEAR_BRIGHTNESS);
}

/**
 * Deterministic dock approach/departure curve along Z for the periodic
 * trade boat.
 */
export function getTradeBoatDockOffset(
  phase: TradeBoatPhase,
  progress: number
): TradeBoatDockOffset {
  const t = clampUnit(progress);
  switch (phase) {
    case "away":
      return { x: 0, z: TRADE_BOAT_FAR_Z, visible: false };
    case "arriving": {
      const eased = easeInOutCubic(t);
      return {
        x: 0,
        z: TRADE_BOAT_FAR_Z * (1 - eased) + TRADE_BOAT_DOCK_Z * eased,
        visible: true,
      };
    }
    case "docked":
      return { x: 0, z: TRADE_BOAT_DOCK_Z, visible: true };
    case "departing": {
      const eased = easeInOutCubic(t);
      return {
        x: 0,
        z: TRADE_BOAT_DOCK_Z * (1 - eased) + TRADE_BOAT_FAR_Z * eased,
        visible: true,
      };
    }
  }
}

/**
 * Convenience projection combining runtime site evolution observation with
 * the derived wear brightness multiplier.
 */
export function observeSiteEvolutionVisual(site?: VillageSiteEvolutionInput) {
  const evolution = observeVillageSiteEvolution(site);
  return {
    ...evolution,
    wearTintMultiplier: getWearTintMultiplier(evolution.wear),
  };
}

/**
 * Convenience projection combining runtime world beats observation with the
 * derived trade boat dock offset.
 */
export function observeWorldBeatsVisual(simSeconds: number) {
  const beats = observeRuntimeWorldBeats(simSeconds);
  const { phase, cycleElapsedSeconds, dockDurationSeconds, intervalSeconds } =
    beats.tradeBoat;
  const progress =
    phase === "docked"
      ? dockDurationSeconds > 0
        ? Math.min(1, Math.max(0, cycleElapsedSeconds / dockDurationSeconds))
        : 0
      : Math.min(
          1,
          Math.max(
            0,
            (cycleElapsedSeconds - dockDurationSeconds) /
              Math.max(1, intervalSeconds - dockDurationSeconds)
          )
        );
  return {
    ...beats,
    tradeBoatOffset: getTradeBoatDockOffset(phase, progress),
  };
}

function addSocketMesh(
  group: THREE.Group,
  socketId: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: readonly [number, number, number],
  rotation?: readonly [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `polish-${socketId}`;
  mesh.position.set(position[0], position[1], position[2]);
  if (rotation) {
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

/**
 * Builds lightweight low-poly watercolor-friendly meshes for cumulative
 * polish stages (`settled`, `established`, `thriving`) with `dispose()` support.
 */
export function createPolishSocketProps(
  stage: PolishSocketStage
): DisposableGroup {
  const group = new THREE.Group() as DisposableGroup;
  group.name = `polish-sockets-${stage}`;
  const activeSockets = new Set(getPolishSocketsForStage(stage));

  if (activeSockets.has("doorstep-planter")) {
    const planterMat = new THREE.MeshStandardMaterial({
      color: 0xb67b5b,
      roughness: 0.9,
      metalness: 0.0,
    });
    addSocketMesh(
      group,
      "doorstep-planter",
      new THREE.BoxGeometry(0.32, 0.16, 0.2),
      planterMat,
      [0.42, 0.08, 0.62]
    );
  }

  if (activeSockets.has("cobble-threshold")) {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xb9b1a3,
      roughness: 0.95,
      metalness: 0.0,
    });
    addSocketMesh(
      group,
      "cobble-threshold",
      new THREE.BoxGeometry(0.56, 0.04, 0.3),
      stoneMat,
      [0, 0.02, 0.64]
    );
  }

  if (activeSockets.has("window-box")) {
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x6f9460,
      roughness: 0.88,
      metalness: 0.0,
    });
    addSocketMesh(
      group,
      "window-box",
      new THREE.BoxGeometry(0.42, 0.12, 0.14),
      foliageMat,
      [-0.36, 0.56, 0.56]
    );
  }

  if (activeSockets.has("hanging-lantern")) {
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xe6b85c,
      emissive: 0x8a5a1e,
      emissiveIntensity: 0.35,
      roughness: 0.55,
      metalness: 0.1,
    });
    addSocketMesh(
      group,
      "hanging-lantern",
      new THREE.OctahedronGeometry(0.085, 0),
      lanternMat,
      [0.46, 0.78, 0.64]
    );
  }

  if (activeSockets.has("ridge-finial")) {
    const finialMat = new THREE.MeshStandardMaterial({
      color: 0xc29e63,
      roughness: 0.65,
      metalness: 0.2,
    });
    addSocketMesh(
      group,
      "ridge-finial",
      new THREE.ConeGeometry(0.08, 0.24, 5),
      finialMat,
      [0, 1.52, 0]
    );
  }

  if (activeSockets.has("festive-pennant")) {
    const pennantMat = new THREE.MeshStandardMaterial({
      color: 0xc96b59,
      roughness: 0.82,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    addSocketMesh(
      group,
      "festive-pennant",
      new THREE.ConeGeometry(0.07, 0.28, 3),
      pennantMat,
      [0.14, 1.62, 0],
      [0, 0, -Math.PI / 2]
    );
  }

  let disposed = false;
  group.dispose = () => {
    if (disposed) return;
    disposed = true;
    disposeGroupResources(group);
    group.clear();
  };

  return group;
}

/**
 * Creates a simple low-poly trade boat (wooden hull + mast/sail + cargo crate)
 * that can be positioned via `update(phase, progress)` and cleanly disposed.
 */
export function createTradeBoatGroup(): TradeBoatHandle {
  const group = new THREE.Group();
  group.name = "trade-boat";

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x7c5338,
    roughness: 0.88,
    metalness: 0.0,
  });
  const mastMat = new THREE.MeshStandardMaterial({
    color: 0x5c3d28,
    roughness: 0.9,
    metalness: 0.0,
  });
  const sailMat = new THREE.MeshStandardMaterial({
    color: 0xf1e8d6,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0xb38754,
    roughness: 0.88,
    metalness: 0.0,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.28, 1.8), hullMat);
  hull.name = "trade-boat-hull";
  hull.position.set(0, 0.14, 0);
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, 1.25, 6),
    mastMat
  );
  mast.name = "trade-boat-mast";
  mast.position.set(0, 0.78, -0.08);
  mast.castShadow = true;
  group.add(mast);

  const sail = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.82), sailMat);
  sail.name = "trade-boat-sail";
  sail.position.set(0, 0.86, 0.02);
  sail.rotation.y = Math.PI / 8;
  sail.castShadow = true;
  group.add(sail);

  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.32), crateMat);
  crate.name = "trade-boat-crate";
  crate.position.set(0.12, 0.4, 0.45);
  crate.castShadow = true;
  crate.receiveShadow = true;
  group.add(crate);

  let disposed = false;

  return {
    group,
    update(phase: TradeBoatPhase, progress: number) {
      const offset = getTradeBoatDockOffset(phase, progress);
      group.position.set(offset.x, group.position.y, offset.z);
      group.visible = offset.visible;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeGroupResources(group);
      group.clear();
    },
  };
}
