import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  VILLAGE_CARDINAL_BITS,
  VILLAGE_PATH_BITS,
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  tileKey,
  type DerivedVillageFeatures,
  type VillageBridgeFeature,
  type VillageGateFeature,
  type VillageLanternFeature,
  type VillageTimeOfDay,
  type VillageWorld,
} from "@blocks/core";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import { getSurfaceTexture } from "@/components/editor/parts/surfaceTextures";

const NO_RAYCAST = () => null;

const COBBLE = "#d5c9b6";
const LIMESTONE = "#cfc5b4";
const KEYSTONE = "#e4d2ae";
const IRON = "#3b3936";
const BULB = "#ffbe5c";
const BULB_EMISSIVE = "#ff9d3c";

const PAD_RADIUS = 0.28;
const PLAZA_RADIUS = 0.42;
const PAD_HEIGHT = 0.06;
const BAR_WIDTH = 0.34;
const BAR_THICK = 0.05;
const PAD_SINK = 0.004;
const PATH_TOP = PAD_HEIGHT - PAD_SINK;

const WALL_HEIGHT = 0.56;
const WALL_THICK = 0.26;
const POST_SIZE = 0.34;
const POST_HEIGHT = 0.64;
const COPING_RADIUS = 0.12;
const CELL_HALF = 0.5;
const POST_HALF = POST_SIZE / 2;

const CARDINALS = [
  { bit: VILLAGE_CARDINAL_BITS.N, dx: 0, dz: -1 },
  { bit: VILLAGE_CARDINAL_BITS.E, dx: 1, dz: 0 },
  { bit: VILLAGE_CARDINAL_BITS.S, dx: 0, dz: 1 },
  { bit: VILLAGE_CARDINAL_BITS.W, dx: -1, dz: 0 },
] as const;

const PATH_LINKS = [
  ...CARDINALS.map((dir) => ({ ...dir, diagonal: false })),
  { bit: VILLAGE_PATH_BITS.NE, dx: 1, dz: -1, diagonal: true },
  { bit: VILLAGE_PATH_BITS.SE, dx: 1, dz: 1, diagonal: true },
  { bit: VILLAGE_PATH_BITS.SW, dx: -1, dz: 1, diagonal: true },
  { bit: VILLAGE_PATH_BITS.NW, dx: -1, dz: -1, diagonal: true },
] as const;

interface SolidItem {
  px: number;
  py: number;
  pz: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
  hex: string;
  colorId?: string;
}

interface ArchSegment {
  x: number;
  y: number;
  length: number;
  angle: number;
  upX: number;
  upY: number;
}

const dummy = new THREE.Object3D();
const euler = new THREE.Euler();
const tempColor = new THREE.Color();
const barYAxis = new THREE.Vector3();
const barXAxis = new THREE.Vector3();
const barZAxis = new THREE.Vector3();
const barBasis = new THREE.Matrix4();
const barQuat = new THREE.Quaternion();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

const pathCenterY = (elevation: 0 | 1 | 2 | 3): number =>
  elevationToWorldY(elevation) + PATH_TOP - BAR_THICK / 2;

const cardinalDegree = (mask: number): number =>
  (mask & VILLAGE_CARDINAL_BITS.N ? 1 : 0) +
  (mask & VILLAGE_CARDINAL_BITS.E ? 1 : 0) +
  (mask & VILLAGE_CARDINAL_BITS.S ? 1 : 0) +
  (mask & VILLAGE_CARDINAL_BITS.W ? 1 : 0);

const ownsFullLink = (
  gx: number,
  gz: number,
  nx: number,
  nz: number
): boolean => gx < nx || (gx === nx && gz < nz);

const archSegments = (
  span: number,
  endY: number,
  rise: number,
  segments: number,
  overlap = 1.18
): ArchSegment[] => {
  const point = (t: number) => ({
    x: (t - 0.5) * span,
    y: endY + Math.sin(t * Math.PI) * rise,
  });
  const out: ArchSegment[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a = point(i / segments);
    const b = point((i + 1) / segments);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    out.push({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      length: chord * overlap,
      angle,
      upX: -Math.sin(angle),
      upY: Math.cos(angle),
    });
  }
  return out;
};

const placeBox = (
  parts: THREE.BufferGeometry[],
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  rotZ = 0
) => {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  if (rotZ !== 0) geometry.rotateZ(rotZ);
  geometry.translate(x, y, z);
  parts.push(geometry);
};

const mergeParts = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const merged = parts.length > 0 ? mergeGeometries(parts, false) : null;
  for (const part of parts) {
    if (part !== merged) part.dispose();
  }
  return merged ?? new THREE.BoxGeometry(0.4, 0.2, 0.4);
};

const bridgeProfile = (deckY: number) => {
  const deckT = 0.1;
  const endTop = deckY + PATH_TOP;
  const centerTop = deckY + 0.14;
  const endLine = endTop - deckT / 2;
  const centerLine = centerTop - deckT / 2;
  return {
    deckT,
    deckW: 0.74,
    span: 1.28,
    endLine,
    centerLine,
    rise: centerLine - endLine,
    keystoneY: centerLine - 0.02,
  };
};

const createBridgeGeometry = (deckY: number): THREE.BufferGeometry => {
  const profile = bridgeProfile(deckY);
  const parts: THREE.BufferGeometry[] = [];
  const segments = archSegments(profile.span, profile.endLine, profile.rise, 8);
  const parapetLift = profile.deckT / 2 + 0.08;
  const railZ = profile.deckW / 2 - 0.04;

  for (const seg of segments) {
    placeBox(
      parts,
      seg.length,
      profile.deckT,
      profile.deckW,
      seg.x,
      seg.y,
      0,
      seg.angle
    );
    for (const side of [-1, 1]) {
      placeBox(
        parts,
        seg.length,
        0.16,
        0.08,
        seg.x + seg.upX * parapetLift,
        seg.y + seg.upY * parapetLift,
        side * railZ,
        seg.angle
      );
    }
  }

  const pierTop = profile.endLine + 0.05;
  const pierHeight = pierTop - -0.25;
  const pierY = -0.25 + pierHeight / 2;
  const pierX = profile.span / 2 - 0.2;
  for (const side of [-1, 1]) {
    placeBox(parts, 0.4, pierHeight, 0.96, side * pierX, pierY, 0);
    placeBox(parts, 0.54, 0.14, 1.12, side * pierX, -0.25 + 0.07, 0);
  }

  return mergeParts(parts);
};

const createGateGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  const pillarH = 1.04;
  placeBox(parts, 0.34, pillarH, 0.46, 0.5, pillarH / 2, 0);
  placeBox(parts, 0.34, pillarH, 0.46, -0.5, pillarH / 2, 0);

  const thickness = 0.26;
  const endLine = 0.58;
  const centerLine = 0.75 + thickness / 2;
  const segments = archSegments(0.92, endLine, centerLine - endLine, 7, 1.24);
  for (const seg of segments) {
    placeBox(parts, seg.length, thickness, 0.42, seg.x, seg.y, 0, seg.angle);
  }

  const slope = (x0: number, y0: number, x1: number, y1: number) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const length = Math.hypot(dx, dy) * 1.18;
    const angle = Math.atan2(dy, dx);
    placeBox(parts, length, 0.22, 0.54, (x0 + x1) / 2, (y0 + y1) / 2, 0, angle);
  };
  slope(-0.7, 1.02, 0, 1.14);
  slope(0.7, 1.02, 0, 1.14);
  placeBox(parts, 0.22, 0.16, 0.56, 0, 1.12, 0);
  // Lintel mass above the opening so the arch, piers, and cap read as one stone.
  placeBox(parts, 0.78, 0.22, 0.4, 0, 0.98, 0);
  return mergeParts(parts);
};

const translatePart = (
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number
) => {
  geometry.translate(x, y, z);
  return geometry;
};

const createStandingLanternGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    translatePart(
      new THREE.CylinderGeometry(0.07, 0.085, 0.045, 10),
      0,
      0.022,
      0
    )
  );
  parts.push(
    translatePart(new THREE.CylinderGeometry(0.02, 0.026, 0.7, 8), 0, 0.39, 0)
  );
  const cage = 0.055;
  const cageBottom = 0.74;
  const cageTop = 0.92;
  const cageH = cageTop - cageBottom;
  for (const x of [-cage, cage]) {
    for (const z of [-cage, cage]) {
      parts.push(
        translatePart(
          new THREE.CylinderGeometry(0.008, 0.008, cageH, 5),
          x,
          (cageBottom + cageTop) / 2,
          z
        )
      );
    }
  }
  parts.push(
    translatePart(
      new THREE.CylinderGeometry(0.072, 0.072, 0.016, 10),
      0,
      cageBottom,
      0
    )
  );
  parts.push(
    translatePart(
      new THREE.CylinderGeometry(0.064, 0.064, 0.016, 10),
      0,
      cageTop,
      0
    )
  );
  parts.push(
    translatePart(
      new THREE.CylinderGeometry(0.012, 0.07, 0.07, 10),
      0,
      cageTop + 0.03,
      0
    )
  );
  parts.push(
    translatePart(new THREE.SphereGeometry(0.018, 8, 6), 0, cageTop + 0.078, 0)
  );
  return mergeParts(parts);
};

const createHangingLanternGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    translatePart(
      new THREE.CylinderGeometry(0.008, 0.008, 0.14, 5),
      0,
      -0.07,
      0
    )
  );
  const cage = 0.05;
  const top = -0.14;
  const bottom = -0.32;
  const mid = (top + bottom) / 2;
  const height = bottom - top;
  for (const x of [-cage, cage]) {
    for (const z of [-cage, cage]) {
      parts.push(
        translatePart(
          new THREE.CylinderGeometry(0.007, 0.007, Math.abs(height), 5),
          x,
          mid,
          z
        )
      );
    }
  }
  parts.push(
    translatePart(new THREE.CylinderGeometry(0.062, 0.062, 0.014, 8), 0, top, 0)
  );
  parts.push(
    translatePart(
      new THREE.CylinderGeometry(0.055, 0.055, 0.014, 8),
      0,
      bottom,
      0
    )
  );
  parts.push(
    translatePart(new THREE.SphereGeometry(0.016, 8, 6), 0, bottom - 0.02, 0)
  );
  return mergeParts(parts);
};

const STANDING_BULB_Y = 0.83;
const HANGING_BULB_Y = -0.23;
const GATE_HOOK_LIFT = 0.78;

const barQuaternion = (
  dx: number,
  dy: number,
  dz: number
): [number, number, number, number] => {
  barYAxis.set(dx, dy, dz);
  const length = barYAxis.length();
  if (length < 1e-6) return [0, 0, 0, 1];
  barYAxis.divideScalar(length);
  barZAxis.copy(WORLD_UP).addScaledVector(barYAxis, -WORLD_UP.dot(barYAxis));
  if (barZAxis.lengthSq() < 1e-8) barZAxis.set(0, 0, 1);
  else barZAxis.normalize();
  barXAxis.crossVectors(barYAxis, barZAxis).normalize();
  barBasis.makeBasis(barXAxis, barYAxis, barZAxis);
  barQuat.setFromRotationMatrix(barBasis);
  return [barQuat.x, barQuat.y, barQuat.z, barQuat.w];
};

function useFinishMaterial(
  color: string,
  finish: "stone" | null,
  roughness: number,
  metalness = 0.02
) {
  const map = useMemo(
    () => (finish ? getSurfaceTexture(finish) : null),
    [finish]
  );
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color,
        map: map ?? undefined,
        roughness,
        metalness,
      }),
    [color, map, metalness, roughness]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

function SolidInstances({
  geometry,
  material,
  items,
  name,
  castShadow = true,
  receiveShadow = true,
}: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  items: readonly SolidItem[];
  name: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    mesh.count = items.length;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      dummy.position.set(item.px, item.py, item.pz);
      dummy.scale.set(item.sx, item.sy, item.sz);
      if (item.qw === undefined) {
        euler.set(item.rx, item.ry, item.rz);
        dummy.quaternion.setFromEuler(euler);
      } else {
        dummy.quaternion.set(item.qx ?? 0, item.qy ?? 0, item.qz ?? 0, item.qw);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (item.colorId) {
        mesh.setColorAt(
          i,
          applyPartColorJitter(item.hex, item.colorId, tempColor)
        );
      } else {
        mesh.setColorAt(i, tempColor.set(item.hex));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      ref={ref}
      name={name}
      args={[geometry, material, items.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
    />
  );
}

function StoneBridge({
  bridge,
  world,
  stone,
  trim,
}: {
  bridge: VillageBridgeFeature;
  world: VillageWorld;
  stone: THREE.Material;
  trim: THREE.Material;
}) {
  const geometry = useMemo(
    () => createBridgeGeometry(bridge.deckY),
    [bridge.deckY]
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  const [wx, wz] = gridToWorldXZ(
    bridge.gx,
    bridge.gz,
    world.width,
    world.height
  );
  const yaw = bridge.orientation === "ns" ? Math.PI / 2 : 0;
  const keystoneY = bridgeProfile(bridge.deckY).keystoneY;

  return (
    <group name="village-bridge" position={[wx, 0, wz]} rotation={[0, yaw, 0]}>
      <mesh geometry={geometry} material={stone} castShadow receiveShadow />
      <mesh
        position={[0, keystoneY, 0]}
        material={trim}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.15, 0.18, 0.86]} />
      </mesh>
    </group>
  );
}

function StoneGate({
  gate,
  world,
  geometry,
  stone,
}: {
  gate: VillageGateFeature;
  world: VillageWorld;
  geometry: THREE.BufferGeometry;
  stone: THREE.Material;
}) {
  const [wx, wz] = gridToWorldXZ(gate.gx, gate.gz, world.width, world.height);
  const yaw = gate.orientation === "ns" ? Math.PI / 2 : 0;
  const ground = elevationToWorldY(gate.elevation);
  return (
    <mesh
      name="village-gate"
      geometry={geometry}
      material={stone}
      position={[wx, ground, wz]}
      rotation={[0, yaw, 0]}
      castShadow
      receiveShadow
    />
  );
}

function lanternOffset(mask: number): [number, number] {
  const ns = (mask & (VILLAGE_CARDINAL_BITS.N | VILLAGE_CARDINAL_BITS.S)) !== 0;
  const ew = (mask & (VILLAGE_CARDINAL_BITS.E | VILLAGE_CARDINAL_BITS.W)) !== 0;
  if (ew && !ns) return [0, 0.38];
  if (ns && !ew) return [0.38, 0];
  return [0.3, 0.3];
}

function LanternField({
  world,
  features,
  timeOfDay,
  standingGeometry,
  hangingGeometry,
  iron,
  bulb,
}: {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  timeOfDay: VillageTimeOfDay;
  standingGeometry: THREE.BufferGeometry;
  hangingGeometry: THREE.BufferGeometry;
  iron: THREE.Material;
  bulb: THREE.MeshStandardMaterial;
}) {
  const timeRef = useRef(timeOfDay);
  timeRef.current = timeOfDay;

  useFrame((_, delta) => {
    const target = timeRef.current === "dusk" ? 2.2 : 0.22;
    bulb.emissiveIntensity = THREE.MathUtils.damp(
      bulb.emissiveIntensity,
      target,
      2.8,
      delta
    );
  });

  const gateByKey = useMemo(() => {
    const map = new Map<string, VillageGateFeature>();
    for (const gate of features.gates) map.set(tileKey(gate.gx, gate.gz), gate);
    return map;
  }, [features.gates]);

  return (
    <group name="village-lanterns">
      {features.lanterns.map((lantern) => (
        <Lantern
          key={`${lantern.source}:${lantern.gx},${lantern.gz}`}
          lantern={lantern}
          world={world}
          mask={features.pathMasks[tileKey(lantern.gx, lantern.gz)] ?? 0}
          gate={gateByKey.get(tileKey(lantern.gx, lantern.gz))}
          standingGeometry={standingGeometry}
          hangingGeometry={hangingGeometry}
          iron={iron}
          bulb={bulb}
        />
      ))}
    </group>
  );
}

function Lantern({
  lantern,
  world,
  mask,
  gate,
  standingGeometry,
  hangingGeometry,
  iron,
  bulb,
}: {
  lantern: VillageLanternFeature;
  world: VillageWorld;
  mask: number;
  gate: VillageGateFeature | undefined;
  standingGeometry: THREE.BufferGeometry;
  hangingGeometry: THREE.BufferGeometry;
  iron: THREE.Material;
  bulb: THREE.Material;
}) {
  const [wx, wz] = gridToWorldXZ(
    lantern.gx,
    lantern.gz,
    world.width,
    world.height
  );
  const hanging = lantern.source === "gate";
  const [ox, oz] = hanging ? [0, 0] : lanternOffset(mask);
  const ground = hanging
    ? elevationToWorldY(gate?.elevation ?? 1) + GATE_HOOK_LIFT
    : lantern.y;
  const yaw = hanging && gate?.orientation === "ns" ? Math.PI / 2 : 0;

  return (
    <group position={[wx + ox, ground, wz + oz]} rotation={[0, yaw, 0]}>
      <mesh
        geometry={hanging ? hangingGeometry : standingGeometry}
        material={iron}
        castShadow
        raycast={NO_RAYCAST}
      />
      <mesh
        position={[0, hanging ? HANGING_BULB_Y : STANDING_BULB_Y, 0]}
        material={bulb}
        raycast={NO_RAYCAST}
      >
        <sphereGeometry args={[hanging ? 0.042 : 0.046, 12, 10]} />
      </mesh>
    </group>
  );
}

export interface VillagePathsAndWallsProps {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  timeOfDay: VillageTimeOfDay;
}

/**
 * Cobbles, arched bridges, limestone walls, gatehouses, and dusk lanterns.
 * Connectors include diagonal links so paths bend instead of stair-stepping.
 */
export function VillagePathsAndWalls({
  world,
  features,
  timeOfDay,
}: VillagePathsAndWallsProps) {
  const padGeometry = useMemo(
    () => new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS, PAD_HEIGHT, 20),
    []
  );
  const barGeometry = useMemo(
    () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
    []
  );
  const unitGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const copingGeometry = useMemo(
    () => new THREE.CylinderGeometry(COPING_RADIUS, COPING_RADIUS, 1, 12),
    []
  );
  const postGeometry = useMemo(
    () => new THREE.BoxGeometry(POST_SIZE, POST_HEIGHT, POST_SIZE),
    []
  );
  const postCapGeometry = useMemo(
    () => new THREE.CylinderGeometry(0.21, 0.21, 0.08, 12),
    []
  );
  const gateGeometry = useMemo(() => createGateGeometry(), []);
  const standingGeometry = useMemo(() => createStandingLanternGeometry(), []);
  const hangingGeometry = useMemo(() => createHangingLanternGeometry(), []);

  useEffect(() => {
    return () => {
      padGeometry.dispose();
      barGeometry.dispose();
      unitGeometry.dispose();
      copingGeometry.dispose();
      postGeometry.dispose();
      postCapGeometry.dispose();
      gateGeometry.dispose();
      standingGeometry.dispose();
      hangingGeometry.dispose();
    };
  }, [
    barGeometry,
    copingGeometry,
    gateGeometry,
    hangingGeometry,
    padGeometry,
    postCapGeometry,
    postGeometry,
    standingGeometry,
    unitGeometry,
  ]);

  const cobble = useFinishMaterial("#ffffff", "stone", 0.8);
  const masonry = useFinishMaterial("#ffffff", "stone", 0.9);
  const limestone = useFinishMaterial(LIMESTONE, "stone", 0.9);
  const keystone = useFinishMaterial(KEYSTONE, "stone", 0.62);
  const iron = useFinishMaterial(IRON, null, 0.45, 0.72);
  const bulb = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color: BULB,
      emissive: BULB_EMISSIVE,
      emissiveIntensity: timeOfDay === "dusk" ? 2.2 : 0.22,
      roughness: 0.16,
      metalness: 0,
      transparent: true,
      opacity: 0.94,
    });
    // Intensity eases from this initial value; timeOfDay is read in the lantern field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => bulb.dispose(), [bulb]);

  const bridgeByKey = useMemo(() => {
    const map = new Map<string, VillageBridgeFeature>();
    for (const bridge of features.bridges)
      map.set(tileKey(bridge.gx, bridge.gz), bridge);
    return map;
  }, [features.bridges]);

  const { pads, bars, walls, copings, posts, postCaps } = useMemo(() => {
    const padItems: SolidItem[] = [];
    const barItems: SolidItem[] = [];
    const wallItems: SolidItem[] = [];
    const copingItems: SolidItem[] = [];
    const postItems: SolidItem[] = [];
    const postCapItems: SolidItem[] = [];

    const pushCoping = (
      x: number,
      y: number,
      z: number,
      length: number,
      along: "x" | "z",
      hex: string,
      colorId: string
    ) => {
      copingItems.push({
        px: x,
        py: y,
        pz: z,
        sx: 1,
        sy: length,
        sz: 1,
        rx: along === "z" ? Math.PI / 2 : 0,
        ry: 0,
        rz: along === "x" ? Math.PI / 2 : 0,
        hex,
        colorId,
      });
    };

    for (let gz = 0; gz < world.height; gz += 1) {
      for (let gx = 0; gx < world.width; gx += 1) {
        const tile = getTileAt(world, gx, gz);
        if (tile.terrain === "water" || !tile.hasPath) continue;
        const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
        const key = tileKey(gx, gz);
        const mask = features.pathMasks[key] ?? 0;
        const plaza = cardinalDegree(mask) >= 3;
        const radius = plaza ? PLAZA_RADIUS : PAD_RADIUS;
        const scale = radius / PAD_RADIUS;
        const ground = elevationToWorldY(tile.elevation);
        padItems.push({
          px: wx,
          py: ground + PAD_HEIGHT / 2 - PAD_SINK,
          pz: wz,
          sx: scale,
          sy: 1,
          sz: scale,
          rx: 0,
          ry: 0,
          rz: 0,
          hex: COBBLE,
          colorId: `path:${key}`,
        });

        for (const link of PATH_LINKS) {
          if ((mask & link.bit) === 0) continue;
          const nx = gx + link.dx;
          const nz = gz + link.dz;
          const far = getTileAt(world, nx, nz);
          const full = far.hasPath && far.terrain !== "water";
          if (full && !ownsFullLink(gx, gz, nx, nz)) continue;
          const reach = far.terrain === "water" ? 0.5 : full ? 1 : 0.72;
          const y0 = pathCenterY(tile.elevation);
          const bridge = bridgeByKey.get(tileKey(nx, nz));
          const y1 =
            far.terrain === "water"
              ? (bridge?.deckY ?? elevationToWorldY(1)) +
                PATH_TOP -
                BAR_THICK / 2
              : pathCenterY(far.elevation);
          const endX = wx + link.dx * reach;
          const endZ = wz + link.dz * reach;
          const endY = y0 + (y1 - y0) * reach;
          const dx = endX - wx;
          const dy = endY - y0;
          const dz = endZ - wz;
          const length = Math.hypot(dx, dy, dz);
          if (length < 0.04) continue;
          const [qx, qy, qz, qw] = barQuaternion(dx, dy, dz);
          barItems.push({
            px: (wx + endX) / 2,
            py: (y0 + endY) / 2,
            pz: (wz + endZ) / 2,
            sx: link.diagonal ? BAR_WIDTH * 0.92 : BAR_WIDTH,
            sy: length,
            sz: BAR_THICK,
            rx: 0,
            ry: 0,
            rz: 0,
            qx,
            qy,
            qz,
            qw,
            hex: COBBLE,
            colorId: `pathbar:${key}:${link.bit}`,
          });
        }
      }
    }

    for (let gz = 0; gz < world.height; gz += 1) {
      for (let gx = 0; gx < world.width; gx += 1) {
        const tile = getTileAt(world, gx, gz);
        if (tile.terrain === "water" || !tile.hasWall || tile.hasPath) continue;
        const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
        const key = tileKey(gx, gz);
        const mask = features.wallMasks[key] ?? 0;
        const north = (mask & VILLAGE_CARDINAL_BITS.N) !== 0;
        const east = (mask & VILLAGE_CARDINAL_BITS.E) !== 0;
        const south = (mask & VILLAGE_CARDINAL_BITS.S) !== 0;
        const west = (mask & VILLAGE_CARDINAL_BITS.W) !== 0;
        const straightNS = north && south && !east && !west;
        const straightEW = east && west && !north && !south;
        const ground = elevationToWorldY(tile.elevation);
        const wallY = ground + WALL_HEIGHT / 2;
        const copingY = ground + WALL_HEIGHT - 0.02;

        const pushRun = (
          along: "x" | "z",
          length: number,
          ox: number,
          oz: number,
          id: string
        ) => {
          wallItems.push({
            px: wx + ox,
            py: wallY,
            pz: wz + oz,
            sx: along === "x" ? length : WALL_THICK,
            sy: WALL_HEIGHT,
            sz: along === "z" ? length : WALL_THICK,
            rx: 0,
            ry: 0,
            rz: 0,
            hex: LIMESTONE,
            colorId: id,
          });
          pushCoping(
            wx + ox,
            copingY,
            wz + oz,
            length,
            along,
            LIMESTONE,
            `${id}:cap`
          );
        };

        if (straightNS) {
          pushRun("z", 1, 0, 0, `wall:${key}:ns`);
        } else if (straightEW) {
          pushRun("x", 1, 0, 0, `wall:${key}:ew`);
        } else {
          postItems.push({
            px: wx,
            py: ground + POST_HEIGHT / 2,
            pz: wz,
            sx: 1,
            sy: 1,
            sz: 1,
            rx: 0,
            ry: 0,
            rz: 0,
            hex: LIMESTONE,
            colorId: `post:${key}`,
          });
          postCapItems.push({
            px: wx,
            py: ground + POST_HEIGHT,
            pz: wz,
            sx: 1,
            sy: 1,
            sz: 1,
            rx: 0,
            ry: 0,
            rz: 0,
            hex: LIMESTONE,
            colorId: `postcap:${key}`,
          });
          const stubStart = POST_HALF - 0.02;
          const stubEnd = CELL_HALF;
          const stubLength = stubEnd - stubStart;
          const stubCenter = (stubStart + stubEnd) / 2;
          if (north) pushRun("z", stubLength, 0, -stubCenter, `wall:${key}:n`);
          if (south) pushRun("z", stubLength, 0, stubCenter, `wall:${key}:s`);
          if (east) pushRun("x", stubLength, stubCenter, 0, `wall:${key}:e`);
          if (west) pushRun("x", stubLength, -stubCenter, 0, `wall:${key}:w`);
        }
      }
    }

    return {
      pads: padItems,
      bars: barItems,
      walls: wallItems,
      copings: copingItems,
      posts: postItems,
      postCaps: postCapItems,
    };
  }, [bridgeByKey, features.pathMasks, features.wallMasks, world]);

  return (
    <group name="village-paths-walls">
      <SolidInstances
        name="village-path-bars"
        geometry={barGeometry}
        material={cobble}
        items={bars}
      />
      <SolidInstances
        name="village-path-pads"
        geometry={padGeometry}
        material={cobble}
        items={pads}
      />
      <SolidInstances
        name="village-walls"
        geometry={unitGeometry}
        material={masonry}
        items={walls}
      />
      <SolidInstances
        name="village-coping"
        geometry={copingGeometry}
        material={masonry}
        items={copings}
      />
      <SolidInstances
        name="village-posts"
        geometry={postGeometry}
        material={masonry}
        items={posts}
      />
      <SolidInstances
        name="village-post-caps"
        geometry={postCapGeometry}
        material={masonry}
        items={postCaps}
      />
      {features.bridges.map((bridge) => (
        <StoneBridge
          key={tileKey(bridge.gx, bridge.gz)}
          bridge={bridge}
          world={world}
          stone={limestone}
          trim={keystone}
        />
      ))}
      {features.gates.map((gate) => (
        <StoneGate
          key={tileKey(gate.gx, gate.gz)}
          gate={gate}
          world={world}
          geometry={gateGeometry}
          stone={limestone}
        />
      ))}
      <LanternField
        world={world}
        features={features}
        timeOfDay={timeOfDay}
        standingGeometry={standingGeometry}
        hangingGeometry={hangingGeometry}
        iron={iron}
        bulb={bulb}
      />
    </group>
  );
}
