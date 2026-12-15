import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import {
  TOWER_BASE_RANGE,
  VILLAGE_CARDINAL_BITS,
  elevationToWorldY,
  evaluatePlacementSynergies,
  getDormantLandmarksNear,
  getLandmarkSummary,
  getTileAt,
  gridToWorldXZ,
  parseTileKey,
  tileKey,
  worldXZToGrid,
  type DerivedVillageFeatures,
  type GridCoord,
  type VillageBuildingKind,
  type VillageCard,
  type VillageWorld,
} from "@blocks/core";
import {
  applyStorybookWatercolor,
  getVillageTexture,
} from "@/components/village/storybookShader";
import {
  buildVillageField,
  type VillageField,
} from "@/components/village/villageField";
import { sampleVillageWind } from "@/components/village/villageWind";

const NO_RAYCAST = () => null;

/** 100×100 keeps sculpt rebuilds interactive while the mesh stays smooth. */
const TERRAIN_SEGMENTS = 100;

const MEADOW_A = new THREE.Color("#8fb86e");
const MEADOW_B = new THREE.Color("#a4c97d");
const HIGH_A = new THREE.Color("#bcd084");
const HIGH_B = new THREE.Color("#c9d890");
const SLOPE_A = new THREE.Color("#cdbda2");
const SLOPE_B = new THREE.Color("#b5a48a");
const SAND = new THREE.Color("#ece0c6");
const PEBBLE = new THREE.Color("#9e937e");
const PATH_WARM = new THREE.Color("#f0e4cc");
const MOSS_DEEP = new THREE.Color("#4e875e");
const MOSS_LUSH = new THREE.Color("#6fa878");
const BUTTERCUP = "#f2cf66";
const FORGET_ME_NOT = "#8fb8d6";
const CREAM_DAISY = "#f7f1e1";

const CLIFF_EXTENT = 10.05;
const CLIFF_CORNER = 0.72;
const CLIFF_PER_EDGE = 18;
const CLIFF_RINGS = 8;
const CLIFF_INSET = [0, 0.06, 0.16, 0.42, 0.55, 1.05, 1.22, 2.05] as const;
const CLIFF_DROP = [0, 0.12, 0.18, 0.38, 0.46, 0.68, 0.76, 1] as const;
const CLIFF_SHELF = [0.02, 0.14, 0, 0.16, 0.02, 0.12, 0, -0.08] as const;
const CLIFF_HEX = [
  "#e3d5ba",
  "#d2b48a",
  "#c4a36e",
  "#8d6b4a",
  "#ddd2bc",
  "#7d7268",
  "#6e6258",
  "#5a5148",
] as const;

const QUAY_HEX = ["#d7c7ad", "#c4b49a", "#b8a890", "#9c8c77", "#a89880"];
const ROCK_HEX = ["#d6c29d", "#c4b496", "#8a7d68", "#7d8a72", "#b7a48c"];

const SHORE_DIRS = [
  { bit: VILLAGE_CARDINAL_BITS.N, dx: 0, dz: -1 },
  { bit: VILLAGE_CARDINAL_BITS.E, dx: 1, dz: 0 },
  { bit: VILLAGE_CARDINAL_BITS.S, dx: 0, dz: 1 },
  { bit: VILLAGE_CARDINAL_BITS.W, dx: -1, dz: 0 },
] as const;

const SHORE_CORNERS = [
  { bits: VILLAGE_CARDINAL_BITS.N | VILLAGE_CARDINAL_BITS.E, dx: 1, dz: -1 },
  { bits: VILLAGE_CARDINAL_BITS.S | VILLAGE_CARDINAL_BITS.E, dx: 1, dz: 1 },
  { bits: VILLAGE_CARDINAL_BITS.S | VILLAGE_CARDINAL_BITS.W, dx: -1, dz: 1 },
  { bits: VILLAGE_CARDINAL_BITS.N | VILLAGE_CARDINAL_BITS.W, dx: -1, dz: -1 },
] as const;

interface SolidItem {
  px: number;
  py: number;
  pz: number;
  sx: number;
  sy: number;
  sz: number;
  ry: number;
  hex: string;
}

const dummy = new THREE.Object3D();
const euler = new THREE.Euler();
const tempColor = new THREE.Color();
const scratchA = new THREE.Color();
const scratchB = new THREE.Color();
const flowerWind = { dx: 0, dz: 0, strength: 0, gust: 0 };

function SolidInstances({
  geometry,
  material,
  items,
  castShadow = true,
  receiveShadow = true,
  raycast,
  renderOrder,
  name,
}: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  items: readonly SolidItem[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  raycast?: typeof NO_RAYCAST;
  renderOrder?: number;
  name?: string;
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
      euler.set(0, item.ry, 0);
      dummy.quaternion.setFromEuler(euler);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, tempColor.set(item.hex));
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
      raycast={raycast}
      renderOrder={renderOrder}
    />
  );
}

type HoverTone = "idle" | "valid" | "muted";

const HOVER_TONE: Record<
  HoverTone,
  {
    color: string;
    emissive: string;
    opacity: number;
    ring: string;
    ringOpacity: number;
    intensity: number;
    intensityAmp: number;
  }
> = {
  idle: {
    color: "#fff6df",
    emissive: "#ffe6ad",
    opacity: 0.9,
    ring: "#fff4d8",
    ringOpacity: 0.18,
    intensity: 0.62,
    intensityAmp: 0.28,
  },
  valid: {
    color: "#fff3c4",
    emissive: "#ffc15a",
    opacity: 0.96,
    ring: "#ffe39c",
    ringOpacity: 0.34,
    intensity: 0.88,
    intensityAmp: 0.24,
  },
  muted: {
    color: "#d9d4cc",
    emissive: "#a39e96",
    opacity: 0.32,
    ring: "#d0cbc3",
    ringOpacity: 0.08,
    intensity: 0.08,
    intensityAmp: 0.04,
  },
};

function surfaceY(
  field: VillageField,
  world: VillageWorld,
  gx: number,
  gz: number,
  wx: number,
  wz: number
): number {
  const ground = field.sampleHeight(wx, wz);
  if (getTileAt(world, gx, gz).terrain === "water") {
    return Math.max(ground, 0.04);
  }
  return ground;
}

function HoverRing({
  world,
  field,
  hoveredCell,
  tone,
}: {
  world: VillageWorld;
  field: VillageField;
  hoveredCell: GridCoord;
  tone: HoverTone;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const toneRef = useRef(tone);
  toneRef.current = tone;
  const look = HOVER_TONE[tone];
  const [wx, wz] = gridToWorldXZ(
    hoveredCell.gx,
    hoveredCell.gz,
    world.width,
    world.height
  );
  const y =
    surfaceY(field, world, hoveredCell.gx, hoveredCell.gz, wx, wz) + 0.03;

  useFrame(({ clock }) => {
    const group = groupRef.current;
    const material = matRef.current;
    if (!group || !material) return;
    const spec = HOVER_TONE[toneRef.current];
    const wave = Math.sin(clock.elapsedTime * 2.3);
    const scale = 1 + wave * 0.03;
    group.scale.setScalar(scale);
    material.emissiveIntensity = spec.intensity + wave * spec.intensityAmp;
  });

  return (
    <group ref={groupRef} position={[wx, y, wz]} name="village-hover">
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST} renderOrder={4}>
        <torusGeometry args={[0.45, 0.012, 10, 48]} />
        <meshStandardMaterial
          ref={matRef}
          color={look.color}
          emissive={look.emissive}
          emissiveIntensity={look.intensity}
          roughness={0.32}
          metalness={0}
          transparent
          opacity={look.opacity}
          depthWrite={false}
        />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.006, 0]}
        raycast={NO_RAYCAST}
        renderOrder={4}
      >
        <ringGeometry args={[0.3, 0.46, 40]} />
        <meshBasicMaterial
          color={look.ring}
          transparent
          opacity={look.ringOpacity}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

const LAND_RING = "#f5c96b";
const WATER_RING = "#7cd4cc";
/** Radius of the local placement preview at street level. */
const PLACEMENT_REACH = 2.4;

function PlacementHighlights({
  world,
  field,
  validCardCells,
  selectedCard,
  hoveredCell,
}: {
  world: VillageWorld;
  field: VillageField;
  validCardCells: Set<string>;
  selectedCard?: VillageCard | null;
  hoveredCell: GridCoord | null;
}) {
  // A steep camera exposes the full choice of sites even without a pointer.
  const [overview, setOverview] = useState(false);
  useFrame(({ camera }) => {
    const steep = camera.matrixWorld.elements[9] > 0.89;
    if (steep !== overview) setOverview(steep);
  });
  const geometry = useMemo(() => {
    const ring = new THREE.RingGeometry(0.32, 0.42, 24);
    ring.rotateX(-Math.PI / 2);
    return ring;
  }, []);
  const material = useMemo(() => {
    const pad = new THREE.MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      toneMapped: false,
    });
    pad.polygonOffset = true;
    pad.polygonOffsetFactor = -2;
    pad.polygonOffsetUnits = -2;
    return pad;
  }, []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  const localCell = overview ? null : hoveredCell;
  const items = useMemo(() => {
    if (!overview && !localCell) return [];
    const pads: SolidItem[] = [];
    const waterKind =
      selectedCard?.kind === "stone_bridge" ||
      selectedCard?.kind === "terrace_hill";
    for (const key of validCardCells) {
      const cell = parseTileKey(key);
      if (!cell) continue;
      if (
        localCell &&
        Math.hypot(cell.gx - localCell.gx, cell.gz - localCell.gz) > PLACEMENT_REACH
      ) continue;
      const scale = overview ? 0.43 : 1;
      const tile = getTileAt(world, cell.gx, cell.gz);
      const [wx, wz] = gridToWorldXZ(
        cell.gx,
        cell.gz,
        world.width,
        world.height
      );
      const onWater = tile.terrain === "water";
      const seafoam = onWater && waterKind;
      const ground = surfaceY(field, world, cell.gx, cell.gz, wx, wz);
      pads.push({
        px: wx,
        py: ground + (onWater ? 0.035 : 0.025),
        pz: wz,
        sx: scale,
        sy: 1,
        sz: scale,
        ry: 0,
        hex: seafoam ? WATER_RING : overview ? "#493820" : LAND_RING,
      });
    }
    return pads;
  }, [field, overview, localCell, selectedCard?.kind, validCardCells, world]);

  if (items.length === 0) return null;

  return (
    <SolidInstances
      name="village-card-pads"
      geometry={geometry}
      material={material}
      items={items}
      castShadow={false}
      receiveShadow={false}
      raycast={NO_RAYCAST}
      renderOrder={3}
    />
  );
}

/** Organic floating-island perimeter matching VillageEnvironment's water basin rim. */
function islandRim(wx: number, wz: number): number {
  const n =
    Math.sin(wx * 0.72 + wz * 0.55) * 0.045 +
    Math.sin(wz * 1.15 - wx * 0.62) * 0.03;
  return Math.hypot(wx / 7.65, wz / 7.65) + n;
}

function buildTerrainGeometry(
  field: VillageField,
  world: VillageWorld
): THREE.BufferGeometry {
  const segments = TERRAIN_SEGMENTS;
  const verts = segments + 1;
  const size = field.worldSize;
  const half = size / 2;
  const positions = new Float32Array(verts * verts * 3);
  const colors = new Float32Array(verts * verts * 3);
  const uvs = new Float32Array(verts * verts * 2);
  const insideMask = new Uint8Array(verts * verts);
  const originX = (world.width - 1) / 2;
  const originZ = (world.height - 1) / 2;

  for (let iz = 0; iz < verts; iz += 1) {
    const wz = -half + (iz / segments) * size;
    for (let ix = 0; ix < verts; ix += 1) {
      const wx = -half + (ix / segments) * size;
      const sculpted = field.sampleHeight(wx, wz);
      const nestle = pathNestle(world, wx, wz, originX, originZ);
      const y =
        nestle.weight > 0
          ? sculpted + (nestle.flatY - sculpted) * nestle.weight
          : sculpted;
      const waterDist = field.sampleWaterDistance(wx, wz);
      const index = iz * verts + ix;
      insideMask[index] = waterDist > -0.22 || islandRim(wx, wz) <= 1.0 ? 1 : 0;
      positions[index * 3] = wx;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = wz;
      uvs[index * 2] = wx / size + 0.5;
      uvs[index * 2 + 1] = wz / size + 0.5;
    }
  }

  const cell = size / segments;
  for (let iz = 0; iz < verts; iz += 1) {
    const wz = -half + (iz / segments) * size;
    for (let ix = 0; ix < verts; ix += 1) {
      const wx = -half + (ix / segments) * size;
      const index = iz * verts + ix;
      const y = positions[index * 3 + 1] ?? 0;
      const slope = Math.hypot(
        (heightAt(positions, verts, ix + 1, iz) -
          heightAt(positions, verts, ix - 1, iz)) /
          (2 * cell),
        (heightAt(positions, verts, ix, iz + 1) -
          heightAt(positions, verts, ix, iz - 1)) /
          (2 * cell)
      );
      const waterDist = field.sampleWaterDistance(wx, wz);
      const blotch = blotchNoise(wx, wz, world.seed);
      const nestle = pathNestle(world, wx, wz, originX, originZ);
      paintVertex(colors, index, y, slope, waterDist, blotch, nestle.weight);
    }
  }

  const indexList: number[] = [];
  for (let iz = 0; iz < segments; iz += 1) {
    for (let ix = 0; ix < segments; ix += 1) {
      const a = iz * verts + ix;
      const b = a + 1;
      const c = a + verts;
      const d = c + 1;
      if (insideMask[a] && insideMask[c] && insideMask[b]) {
        indexList.push(a, c, b);
      }
      if (insideMask[b] && insideMask[c] && insideMask[d]) {
        indexList.push(b, c, d);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.name = "village-sculpted-terrain";
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indexList), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

function heightAt(
  positions: Float32Array,
  verts: number,
  ix: number,
  iz: number
): number {
  const cx = ix < 0 ? 0 : ix >= verts ? verts - 1 : ix;
  const cz = iz < 0 ? 0 : iz >= verts ? verts - 1 : iz;
  return positions[(cz * verts + cx) * 3 + 1] ?? 0;
}

function pointToSegmentDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq)) : 0;
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

const PATH_NEIGHBORS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [1, 1],
  [-1, 1],
];

function pathNestle(
  world: VillageWorld,
  wx: number,
  wz: number,
  originX: number,
  originZ: number
): { weight: number; flatY: number } {
  const fx = wx + originX;
  const fz = wz + originZ;
  const cx = Math.round(fx);
  const cz = Math.round(fz);
  let weight = 0;
  let flatY = 0;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const gx = cx + dx;
      const gz = cz + dz;
      if (gx < 0 || gz < 0 || gx >= world.width || gz >= world.height) continue;
      const tile = getTileAt(world, gx, gz);
      if (!tile.hasPath || tile.terrain === "water") continue;
      const dist = Math.hypot(fx - gx, fz - gz);
      const nodeInf = 1 - smooth01((dist - 0.22) / 0.22);
      if (nodeInf > weight) {
        weight = nodeInf;
        flatY = elevationToWorldY(tile.elevation) - 0.006;
      }
      for (let n = 0; n < PATH_NEIGHBORS.length; n += 1) {
        const pair = PATH_NEIGHBORS[n];
        if (!pair) continue;
        const nx = gx + pair[0];
        const nz = gz + pair[1];
        if (nx < 0 || nz < 0 || nx >= world.width || nz >= world.height) continue;
        const far = getTileAt(world, nx, nz);
        if (!far.hasPath || far.terrain === "water") continue;
        const segDist = pointToSegmentDist(fx, fz, gx, gz, nx, nz);
        const segInf = 1 - smooth01((segDist - 0.19) / 0.21);
        if (segInf > weight) {
          weight = segInf;
          flatY =
            (elevationToWorldY(tile.elevation) + elevationToWorldY(far.elevation)) * 0.5 -
            0.006;
        }
      }
    }
  }
  return { weight, flatY };
}

function paintVertex(
  colors: Float32Array,
  index: number,
  y: number,
  slope: number,
  waterDist: number,
  blotch: number,
  pathWeight: number
): void {
  const highT =
    smooth01((y - 0.48) / 0.72) * (1 - smooth01((slope - 0.55) / 0.6));
  const slopeT =
    smooth01((slope - 0.42) / 0.63) * smooth01((waterDist - 0.2) / 0.65);
  const shoreT = 1 - smooth01((waterDist + 0.2) / 0.98);
  const wetT = 1 - smooth01((waterDist + 0.42) / 0.54);

  scratchA.copy(MEADOW_A).lerp(MEADOW_B, blotch);
  scratchB.copy(HIGH_A).lerp(HIGH_B, blotch);
  scratchA.lerp(scratchB, highT);
  scratchB.copy(SLOPE_A).lerp(SLOPE_B, blotch * 0.65 + 0.18);
  scratchA.lerp(scratchB, slopeT);
  scratchB.copy(SAND).lerp(PEBBLE, wetT);
  scratchA.lerp(scratchB, shoreT);
  if (waterDist > 0 && waterDist < 2.2) {
    const moisture = 1 - smooth01((waterDist - 0.08) / 2.12);
    const mossAmt = moisture * 0.48 * (1 - shoreT * 0.72);
    scratchB.copy(MOSS_DEEP).lerp(MOSS_LUSH, blotch);
    scratchA.lerp(scratchB, mossAmt);
  }
  if (pathWeight > 0) scratchA.lerp(PATH_WARM, pathWeight * 0.88);

  const offset = index * 3;
  colors[offset] = scratchA.r;
  colors[offset + 1] = scratchA.g;
  colors[offset + 2] = scratchA.b;
}

function buildBanks(
  field: VillageField,
  world: VillageWorld,
  shorelines: DerivedVillageFeatures["shorelines"]
): { quays: SolidItem[]; rocks: SolidItem[] } {
  const quays: SolidItem[] = [];
  const rocks: SolidItem[] = [];

  for (let s = 0; s < shorelines.length; s += 1) {
    const shore = shorelines[s];
    if (!shore) continue;
    const tile = getTileAt(world, shore.gx, shore.gz);
    if (tile.terrain === "water") continue;
    const [wx, wz] = gridToWorldXZ(
      shore.gx,
      shore.gz,
      world.width,
      world.height
    );
    const built = tile.hasPath || tile.hasWall;
    if (built) {
      pushQuay(
        quays,
        field,
        shore.gx,
        shore.gz,
        shore.waterMask,
        wx,
        wz,
        tile.elevation
      );
      continue;
    }
    pushRocks(rocks, field, shore.gx, shore.gz, shore.waterMask, wx, wz);
  }

  return { quays, rocks };
}

function pushQuay(
  quays: SolidItem[],
  field: VillageField,
  gx: number,
  gz: number,
  waterMask: number,
  wx: number,
  wz: number,
  elevation: 0 | 1 | 2 | 3
): void {
  const top = elevationToWorldY(elevation);
  for (let d = 0; d < SHORE_DIRS.length; d += 1) {
    const dir = SHORE_DIRS[d];
    if (!dir || (waterMask & dir.bit) === 0) continue;
    const alongX = -dir.dz;
    const alongZ = dir.dx;
    const bankY = field.sampleHeight(wx + dir.dx * 0.62, wz + dir.dz * 0.62);
    const crown = top + 0.02;
    const toe = Math.min(bankY + 0.02, crown - 0.14);
    const span = Math.max(0.16, crown - toe);
    const courseCount = span > 0.7 ? 3 : 2;
    const segments = 3;
    for (let c = 0; c < courseCount; c += 1) {
      const sy = (span / courseCount) * 1.08;
      const courseTop = crown - (span / courseCount) * c;
      const py = courseTop - sy / 2;
      const outward = 0.16 + c * (courseCount === 2 ? 0.18 : 0.14);
      for (let i = 0; i < segments; i += 1) {
        const t = (i + 0.5) / segments;
        const along = (t - 0.5) * 0.96;
        const bow = Math.sin(t * Math.PI) * (0.04 + c * 0.012);
        const jitter = hash01(gx * 19 + gz * 131 + dir.bit * 17 + c * 5 + i);
        const px =
          wx + dir.dx * (outward + bow) + alongX * along + (jitter - 0.5) * 0.03;
        const pz =
          wz + dir.dz * (outward + bow) + alongZ * along + (jitter - 0.5) * 0.02;
        const long = (0.96 / segments) * (1.06 + (jitter - 0.5) * 0.08);
        const thick = 0.2 + c * 0.025;
        const northSouth = dir.dz !== 0;
        quays.push({
          px,
          py: py + (jitter - 0.5) * 0.02,
          pz,
          sx: northSouth ? long : thick,
          sy,
          sz: northSouth ? thick : long,
          ry: (jitter - 0.5) * 0.1,
          hex: QUAY_HEX[(c + i + ((jitter * 3) | 0)) % QUAY_HEX.length] ?? "#b8a890",
        });
      }
    }
  }

  for (let c = 0; c < SHORE_CORNERS.length; c += 1) {
    const corner = SHORE_CORNERS[c];
    if (!corner || (waterMask & corner.bits) !== corner.bits) continue;
    const bankY = field.sampleHeight(wx + corner.dx * 0.48, wz + corner.dz * 0.48);
    const crown = top + 0.02;
    const toe = Math.min(bankY, crown - 0.16);
    const sy = Math.max(0.2, crown - toe);
    const jitter = hash01(gx * 53 + gz * 97 + corner.bits);
    quays.push({
      px: wx + corner.dx * 0.4,
      py: toe + sy / 2,
      pz: wz + corner.dz * 0.4,
      sx: 0.3 + jitter * 0.04,
      sy,
      sz: 0.3 + (1 - jitter) * 0.04,
      ry: (jitter - 0.5) * 0.2,
      hex: QUAY_HEX[c % QUAY_HEX.length] ?? "#b8a890",
    });
  }
}

function pushRocks(
  rocks: SolidItem[],
  field: VillageField,
  gx: number,
  gz: number,
  waterMask: number,
  wx: number,
  wz: number
): void {
  for (let d = 0; d < SHORE_DIRS.length; d += 1) {
    const dir = SHORE_DIRS[d];
    if (!dir || (waterMask & dir.bit) === 0) continue;
    const alongX = -dir.dz;
    const alongZ = dir.dx;
    let placed = 0;
    for (let k = 0; k < 4 && placed < 2; k += 1) {
      const h = hash01(gx * 89 + gz * 257 + dir.bit * 13 + k * 31);
      const h2 = hash01(gx * 17 + gz * 61 + dir.bit * 7 + k * 43 + 9);
      const along = k === 3 ? 0 : (h - 0.5) * 0.86;
      const outward = k === 3 ? 0.46 : 0.3 + h2 * 0.38;
      const px = wx + dir.dx * outward + alongX * along;
      const pz = wz + dir.dz * outward + alongZ * along;
      const dist = field.sampleWaterDistance(px, pz);
      if (k < 3 && (dist < -0.32 || dist > 0.58)) continue;
      placed += 1;
      const diameter = 0.14 + h * 0.16;
      const sy = diameter * (0.55 + h2 * 0.2);
      rocks.push({
        px,
        py: field.sampleHeight(px, pz) - sy * 0.22,
        pz,
        sx: diameter * (1.05 + h2 * 0.25),
        sy,
        sz: diameter * (0.9 + h * 0.2),
        ry: h * Math.PI,
        hex: ROCK_HEX[(k + d + ((h * 5) | 0)) % ROCK_HEX.length] ?? "#8a7d68",
      });
    }
  }
}

function blotchNoise(wx: number, wz: number, seed: number): number {
  const broad = valueNoise(wx * 0.85, wz * 0.85, seed + 3);
  const speckle = valueNoise(wx * 2.4 + 1.7, wz * 2.2, seed + 11);
  return broad * 0.72 + speckle * 0.28;
}

function valueNoise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = smooth01(x - x0);
  const tz = smooth01(z - z0);
  const v00 = hash2(x0, z0, seed);
  const v10 = hash2(x0 + 1, z0, seed);
  const v01 = hash2(x0, z0 + 1, seed);
  const v11 = hash2(x0 + 1, z0 + 1, seed);
  return v00 + (v10 - v00) * tx + (v01 - v00) * tz + (v00 - v10 - v01 + v11) * tx * tz;
}

function hash2(ix: number, iz: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) ^
    Math.imul(iz, 668265263) ^
    Math.imul(seed | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

function hash01(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function smooth01(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

function cliffColumn(index: number, field?: VillageField): [number, number] {
  const around = CLIFF_PER_EDGE * 4;
  const wrapped = ((index % around) + around) % around;
  const angle = (wrapped / around) * Math.PI * 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Find the exact outer edge of the organic floating island along this ray
  let radius = 7.45;
  if (field) {
    let best = 0;
    for (let r = 9.4; r >= 5.5; r -= 0.25) {
      const wx = cos * r;
      const wz = sin * r;
      if (field.sampleWaterDistance(wx, wz) > -0.2 || islandRim(wx, wz) <= 0.99) {
        best = r;
        break;
      }
    }
    if (best > 0) radius = best;
  }
  return [cos * radius, sin * radius];
}

function orientOutward(positions: Float32Array, indices: number[]): Uint32Array {
  const out = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i += 3) {
    let i0 = indices[i] ?? 0;
    let i1 = indices[i + 1] ?? 0;
    let i2 = indices[i + 2] ?? 0;
    const a = i0 * 3;
    const b = i1 * 3;
    const c = i2 * 3;
    const abx = (positions[b] ?? 0) - (positions[a] ?? 0);
    const aby = (positions[b + 1] ?? 0) - (positions[a + 1] ?? 0);
    const abz = (positions[b + 2] ?? 0) - (positions[a + 2] ?? 0);
    const acx = (positions[c] ?? 0) - (positions[a] ?? 0);
    const acy = (positions[c + 1] ?? 0) - (positions[a + 1] ?? 0);
    const acz = (positions[c + 2] ?? 0) - (positions[a + 2] ?? 0);
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const cx = ((positions[a] ?? 0) + (positions[b] ?? 0) + (positions[c] ?? 0)) / 3;
    const cy =
      ((positions[a + 1] ?? 0) + (positions[b + 1] ?? 0) + (positions[c + 1] ?? 0)) / 3;
    const cz =
      ((positions[a + 2] ?? 0) + (positions[b + 2] ?? 0) + (positions[c + 2] ?? 0)) / 3;
    const cap = cy < -2.15 && Math.hypot(cx, cz) < 6.4;
    const flip = cap ? ny > 0 : cx * nx + cz * nz < 0;
    if (flip) {
      const swap = i1;
      i1 = i2;
      i2 = swap;
    }
    out[i] = i0;
    out[i + 1] = i1;
    out[i + 2] = i2;
  }
  return out;
}

function buildCliffUnderside(field: VillageField, seed: number): THREE.BufferGeometry {
  const around = CLIFF_PER_EDGE * 4;
  const cols = around + 1;
  const rimPts: [number, number][] = [];
  const lip = new Float32Array(cols);
  for (let c = 0; c < cols; c += 1) {
    const [x, z] = cliffColumn(c, field);
    rimPts.push([x, z]);
    lip[c] = field.sampleHeight(x, z) - 0.04;
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring < CLIFF_RINGS; ring += 1) {
    const inset = CLIFF_INSET[ring] ?? 0;
    const drop = CLIFF_DROP[ring] ?? 1;
    const shelf = CLIFF_SHELF[ring] ?? 0;
    scratchA.set(CLIFF_HEX[ring] ?? "#8a6848");
    for (let c = 0; c < cols; c += 1) {
      const pt = rimPts[c] ?? [0, 0];
      const bx = pt[0];
      const bz = pt[1];
      const wobble = valueNoise(bx * 0.47 + ring * 0.2, bz * 0.47, seed + ring * 17);
      const bulge = (wobble - 0.42) * (0.14 + ring * 0.03);
      const len = Math.hypot(bx, bz) || 1;
      const px = bx + (bx / len) * (bulge + shelf - inset);
      const pz = bz + (bz / len) * (bulge + shelf - inset);
      const lipY = lip[c] ?? 0;
      positions.push(px, lipY + (-2.35 - lipY) * drop, pz);
      const jitter = (valueNoise(px * 1.3, pz * 1.3, seed + 9) - 0.5) * 0.06;
      scratchB.copy(scratchA).offsetHSL(jitter * 0.02, 0, jitter);
      colors.push(scratchB.r, scratchB.g, scratchB.b);
      uvs.push(c / around, ring / (CLIFF_RINGS - 1));
    }
  }

  for (let ring = 0; ring < CLIFF_RINGS - 1; ring += 1) {
    for (let c = 0; c < around; c += 1) {
      const a = ring * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const center = positions.length / 3;
  positions.push(0, -2.42, 0);
  scratchA.set("#4e463f");
  colors.push(scratchA.r, scratchA.g, scratchA.b);
  uvs.push(0.5, 1);
  const last = (CLIFF_RINGS - 1) * cols;
  for (let c = 0; c < around; c += 1) {
    indices.push(center, last + c + 1, last + c);
  }

  const positionArray = new Float32Array(positions);
  const geometry = new THREE.BufferGeometry();
  geometry.name = "village-cliff";
  geometry.setAttribute("position", new THREE.BufferAttribute(positionArray, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(orientOutward(positionArray, indices), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

type MouthEdge = "n" | "e" | "s" | "w";

interface MouthRun {
  edge: MouthEdge;
  start: number;
  end: number;
}

interface MistPuff {
  x: number;
  y: number;
  z: number;
  phase: number;
  scale: number;
}

interface EdgeFallData {
  geometry: THREE.BufferGeometry | null;
  mistGeometry: THREE.BufferGeometry | null;
  puffs: MistPuff[];
}

const FALL_COLS = 6;
const FALL_ROWS = 18;

const RIBBON_VERTEX = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  p.y += sin(uv.y * 16.0 - uTime * 3.4 + uv.x * 6.0) * 0.02 * uv.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const RIBBON_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
void main() {
  float travel = vUv.y * 6.5 - uTime * 0.9;
  float stripe = abs(fract(travel + sin(vUv.x * 9.0 + vUv.y * 2.0) * 0.08) - 0.5);
  float thread = 1.0 - smoothstep(0.08, 0.22, stripe);
  float body = 1.0 - smoothstep(0.0, 0.38, stripe);
  float edge = 1.0 - smoothstep(0.28, 0.5, abs(vUv.x - 0.5));
  float head = smoothstep(0.0, 0.06, vUv.y);
  float tail = 1.0 - smoothstep(0.78, 1.0, vUv.y) * 0.55;
  vec3 pale = vec3(0.9, 0.96, 0.95);
  vec3 ink = vec3(0.58, 0.78, 0.8);
  vec3 color = mix(ink, pale, thread * 0.85 + body * 0.25);
  float alpha = (0.16 + thread * 0.36 + body * 0.1) * edge * head * tail;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(color, alpha);
}
`;

const MIST_VERTEX = /* glsl */ `
attribute float aPhase;
attribute float aScale;
uniform float uTime;
varying float vAlpha;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  float cycle = fract(uTime * 0.18 + aPhase);
  float swell = 0.4 + cycle * 1.15;
  vAlpha = sin(cycle * 3.14159) * 0.55;
  vec3 transformed = position * aScale * swell;
  transformed.y += cycle * 1.65;
  vec4 world = instanceMatrix * vec4(transformed, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const MIST_FRAGMENT = /* glsl */ `
varying float vAlpha;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 viewDir = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - abs(dot(normalize(vNormalW), viewDir)), 1.2);
  float alpha = fres * vAlpha;
  if (alpha < 0.015) discard;
  gl_FragColor = vec4(0.97, 0.98, 0.96, alpha);
}
`;

function collectMouths(world: VillageWorld): MouthRun[] {
  const runs: MouthRun[] = [];
  const specs: {
    edge: MouthEdge;
    count: number;
    gx: (i: number) => number;
    gz: (i: number) => number;
  }[] = [
    { edge: "n", count: world.width, gx: (i) => i, gz: () => 0 },
    { edge: "s", count: world.width, gx: (i) => i, gz: () => world.height - 1 },
    { edge: "w", count: world.height, gx: () => 0, gz: (i) => i },
    { edge: "e", count: world.height, gx: () => world.width - 1, gz: (i) => i },
  ];
  for (let s = 0; s < specs.length; s += 1) {
    const spec = specs[s];
    if (!spec) continue;
    let start = -1;
    for (let i = 0; i <= spec.count; i += 1) {
      const wet =
        i < spec.count && getTileAt(world, spec.gx(i), spec.gz(i)).terrain === "water";
      if (wet && start < 0) start = i;
      if (!wet && start >= 0) {
        runs.push({ edge: spec.edge, start, end: i - 1 });
        start = -1;
      }
    }
  }
  return runs;
}

function buildEdgeWaterfalls(world: VillageWorld): EdgeFallData {
  const runs = collectMouths(world);
  if (runs.length === 0) return { geometry: null, mistGeometry: null, puffs: [] };
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const puffs: MistPuff[] = [];
  for (let r = 0; r < runs.length; r += 1) {
    const run = runs[r];
    if (!run) continue;
    const mid = (run.start + run.end) / 2;
    let gx = 0;
    let gz = 0;
    let ox = 0;
    let oz = 0;
    let ax = 0;
    let az = 0;
    if (run.edge === "n") {
      gx = mid;
      gz = 0;
      oz = -1;
      ax = 1;
    } else if (run.edge === "s") {
      gx = mid;
      gz = world.height - 1;
      oz = 1;
      ax = 1;
    } else if (run.edge === "w") {
      gx = 0;
      gz = mid;
      ox = -1;
      az = 1;
    } else {
      gx = world.width - 1;
      gz = mid;
      ox = 1;
      az = 1;
    }
    const [mx, mz] = gridToWorldXZ(gx, gz, world.width, world.height);
    const span = run.end - run.start + 1;
    const width = Math.max(0.7, span * 0.9);
    const lipX = mx + ox * 0.18;
    const lipZ = mz + oz * 0.18;
    const base = positions.length / 3;
    const stride = FALL_COLS + 1;
    for (let row = 0; row <= FALL_ROWS; row += 1) {
      const v = row / FALL_ROWS;
      const fall = v * v * (3 - 2 * v);
      const y = 0.04 + (-3.4 - 0.04) * fall;
      const out = v * 1.35 + Math.sin(v * Math.PI) * 0.16;
      const taper = 1 - v * 0.22;
      for (let col = 0; col <= FALL_COLS; col += 1) {
        const u = col / FALL_COLS;
        const side = (u - 0.5) * width * taper;
        positions.push(lipX + ax * side + ox * out, y, lipZ + az * side + oz * out);
        uvs.push(u, v);
      }
    }
    for (let row = 0; row < FALL_ROWS; row += 1) {
      for (let col = 0; col < FALL_COLS; col += 1) {
        const a = base + row * stride + col;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const puffCount = width > 1.35 ? 3 : 2;
    for (let p = 0; p < puffCount; p += 1) {
      const u = p / (puffCount - 1);
      const side = (u - 0.5) * width * 0.62;
      const h = hash01(r * 97 + p * 13 + world.seed);
      puffs.push({
        x: lipX + ax * side + ox * 1.08,
        y: -3.22,
        z: lipZ + az * side + oz * 1.08,
        phase: h,
        scale: 0.32 + width * 0.1 + h * 0.12,
      });
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.name = "village-waterfalls";
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const mistGeometry = new THREE.SphereGeometry(0.42, 10, 8);
  mistGeometry.name = "village-waterfall-mist";
  const phases = new Float32Array(puffs.length);
  const scales = new Float32Array(puffs.length);
  for (let i = 0; i < puffs.length; i += 1) {
    phases[i] = puffs[i]?.phase ?? 0;
    scales[i] = puffs[i]?.scale ?? 1;
  }
  mistGeometry.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases, 1));
  mistGeometry.setAttribute("aScale", new THREE.InstancedBufferAttribute(scales, 1));
  return { geometry, mistGeometry, puffs };
}

function createRibbonMaterial(time: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "village-waterfall",
    uniforms: { uTime: time },
    vertexShader: RIBBON_VERTEX,
    fragmentShader: RIBBON_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
}

function createMistMaterial(time: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "village-mist",
    uniforms: { uTime: time },
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    toneMapped: true,
  });
}

function EdgeWaterfalls({ world }: { world: VillageWorld }) {
  const data = useMemo(() => buildEdgeWaterfalls(world), [world]);
  const clock = useRef({ value: 0 });
  const ribbonMat = useMemo(() => createRibbonMaterial(clock.current), []);
  const mistMat = useMemo(() => createMistMaterial(clock.current), []);
  const mistRef = useRef<THREE.InstancedMesh>(null);

  useFrame((_, delta) => {
    clock.current.value += delta;
  });

  useLayoutEffect(() => {
    const mesh = mistRef.current;
    if (!mesh) return;
    for (let i = 0; i < data.puffs.length; i += 1) {
      const puff = data.puffs[i];
      if (!puff) continue;
      dummy.position.set(puff.x, puff.y, puff.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [data.puffs]);

  useEffect(
    () => () => {
      data.geometry?.dispose();
      data.mistGeometry?.dispose();
    },
    [data],
  );
  useEffect(
    () => () => {
      ribbonMat.dispose();
      mistMat.dispose();
    },
    [mistMat, ribbonMat],
  );

  return (
    <>
      {data.geometry ? (
        <mesh
          name="village-waterfalls"
          geometry={data.geometry}
          material={ribbonMat}
          raycast={NO_RAYCAST}
          frustumCulled={false}
          renderOrder={2}
        />
      ) : null}
      {data.mistGeometry && data.puffs.length > 0 ? (
        <instancedMesh
          ref={mistRef}
          name="village-waterfall-mist"
          args={[data.mistGeometry, mistMat, data.puffs.length]}
          raycast={NO_RAYCAST}
          frustumCulled={false}
          renderOrder={2}
        />
      ) : null}
    </>
  );
}

interface FlowerInstance {
  px: number;
  py: number;
  pz: number;
  scale: number;
  yaw: number;
  phase: number;
  hex: string;
}

const MAX_FLOWERS = 120;

function flowerHex(seed: number, moist: boolean): string {
  if (moist) {
    if (seed < 0.42) return FORGET_ME_NOT;
    if (seed < 0.74) return CREAM_DAISY;
    return BUTTERCUP;
  }
  if (seed < 0.52) return BUTTERCUP;
  if (seed < 0.78) return CREAM_DAISY;
  return FORGET_ME_NOT;
}

function createBlossomGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const push = (x: number, y: number, z: number) => {
    positions.push(x, y, z);
    normals.push(0, 1, 0);
    return positions.length / 3 - 1;
  };
  const center = push(0, 0.02, 0);
  const petalR = 0.05;
  for (let p = 0; p < 5; p += 1) {
    const a0 = (p / 5) * Math.PI * 2;
    const a1 = ((p + 1) / 5) * Math.PI * 2;
    const mid = (a0 + a1) / 2;
    const tip = push(Math.cos(mid) * petalR * 1.35, 0.012, Math.sin(mid) * petalR * 1.35);
    const left = push(Math.cos(a0) * petalR * 0.42, 0.02, Math.sin(a0) * petalR * 0.42);
    const right = push(Math.cos(a1) * petalR * 0.42, 0.02, Math.sin(a1) * petalR * 0.42);
    indices.push(center, left, tip, center, tip, right);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = "village-blossom";
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function buildWildflowers(field: VillageField, world: VillageWorld): FlowerInstance[] {
  const flowers: FlowerInstance[] = [];
  const anchors: { x: number; z: number }[] = [];
  const occupied = new Set<string>();
  for (const building of Object.values(world.buildings)) {
    occupied.add(tileKey(building.gx, building.gz));
    const [x, z] = gridToWorldXZ(building.gx, building.gz, world.width, world.height);
    anchors.push({ x, z });
  }
  const nearBuilding = (x: number, z: number) => {
    for (let i = 0; i < anchors.length; i += 1) {
      const anchor = anchors[i];
      if (!anchor) continue;
      if (Math.hypot(x - anchor.x, z - anchor.z) < 0.82) return true;
    }
    return false;
  };

  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (flowers.length >= MAX_FLOWERS) return flowers;
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water" || tile.hasPath || tile.hasWall) continue;
      if (occupied.has(tileKey(gx, gz))) continue;
      const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
      if (nearBuilding(wx, wz)) continue;
      const dist = field.sampleWaterDistance(wx, wz);
      const moist = dist > 0.22 && dist < 2.2;
      const sunny = (tile.elevation >= 2 || tile.terrain === "hill") && dist > 0.7;
      if (!moist && !sunny) continue;
      const gate = hash01(gx * 97 + gz * 193 + world.seed * 13);
      if (gate > (moist ? 0.48 : 0.16)) continue;
      const h0 = field.sampleHeight(wx, wz);
      const slope =
        Math.hypot(
          field.sampleHeight(wx + 0.45, wz) - h0,
          field.sampleHeight(wx, wz + 0.45) - h0,
        ) / 0.45;
      if (slope > 0.9) continue;
      const cluster = 3 + ((hash01(gx * 17 + gz * 29 + 4) * 3) | 0);
      for (let k = 0; k < cluster; k += 1) {
        if (flowers.length >= MAX_FLOWERS) break;
        const h = hash01(gx * 131 + gz * 17 + k * 53 + world.seed);
        const h2 = hash01(gx * 11 + gz * 71 + k * 19 + 8);
        const ang = h * Math.PI * 2;
        const rad = 0.06 + h2 * (moist ? 0.38 : 0.28);
        const px = wx + Math.cos(ang) * rad;
        const pz = wz + Math.sin(ang) * rad;
        const cell = worldXZToGrid(px, pz, world.width, world.height);
        if (!cell) continue;
        const under = getTileAt(world, cell.gx, cell.gz);
        if (under.terrain === "water" || under.hasPath || under.hasWall) continue;
        if (occupied.has(tileKey(cell.gx, cell.gz))) continue;
        if (field.sampleWaterDistance(px, pz) < 0.18) continue;
        if (nearBuilding(px, pz)) continue;
        flowers.push({
          px,
          py: field.sampleHeight(px, pz) + 0.02,
          pz,
          scale: 0.72 + h2 * 0.7,
          yaw: ang,
          phase: h * Math.PI * 2,
          hex: flowerHex(h, moist),
        });
      }
    }
  }
  return flowers;
}

function WildflowerClusters({ field, world }: { field: VillageField; world: VillageWorld }) {
  const flowers = useMemo(() => buildWildflowers(field, world), [field, world]);
  const geometry = useMemo(() => createBlossomGeometry(), []);
  const material = useMemo(() => {
    const pad = applyStorybookWatercolor(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        roughness: 0.78,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
      {
        inkRimStrength: 0.16,
        pigmentPooling: 0.22,
        warmCoolShift: 0.18,
        grainStrength: 0.2,
        cacheKey: "village-wildflower-wc",
      },
    );
    pad.polygonOffset = true;
    pad.polygonOffsetFactor = -1;
    pad.polygonOffsetUnits = -1;
    return pad;
  }, []);
  const ref = useRef<THREE.InstancedMesh>(null);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < flowers.length; i += 1) {
      const flower = flowers[i];
      if (!flower) continue;
      mesh.setColorAt(i, tempColor.set(flower.hex));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [flowers]);

  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const time = clock.elapsedTime;
    for (let i = 0; i < flowers.length; i += 1) {
      const flower = flowers[i];
      if (!flower) continue;
      sampleVillageWind(time, flower.px, flower.pz, flowerWind);
      const lean = 0.16 * flowerWind.strength;
      dummy.position.set(
        flower.px + flowerWind.dx * 0.025,
        flower.py,
        flower.pz + flowerWind.dz * 0.025,
      );
      dummy.scale.setScalar(flower.scale);
      euler.set(
        flowerWind.dz * lean,
        flower.yaw + Math.sin(time * 1.15 + flower.phase) * 0.08,
        -flowerWind.dx * lean,
        "YXZ",
      );
      dummy.quaternion.setFromEuler(euler);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  if (flowers.length === 0) return null;

  return (
    <instancedMesh
      ref={ref}
      name="village-wildflowers"
      args={[geometry, material, flowers.length]}
      raycast={NO_RAYCAST}
      castShadow={false}
      receiveShadow
    />
  );
}

export interface VillageTerrainProps {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  hoveredCell: GridCoord | null;
  validCardCells?: Set<string>;
  selectedCard?: VillageCard | null;
  /** Prebuilt field. When omitted, the terrain builds and disposes its own. */
  field?: VillageField;
}

/**
 * Sculpted meadow on a floating earth slab: continuous height, stone quays,
 * river rocks, edge waterfalls, and moist-bank wildflowers.
 */
export function VillageTerrain({
  world,
  features,
  hoveredCell,
  validCardCells,
  selectedCard,
  field: fieldProp,
}: VillageTerrainProps) {
  const field = useMemo(
    () => fieldProp ?? buildVillageField(world, features),
    [features, fieldProp, world]
  );
  useEffect(() => {
    if (fieldProp) return;
    return () => field.dispose();
  }, [field, fieldProp]);

  const terrainGeometry = useMemo(
    () => buildTerrainGeometry(field, world),
    [field, world]
  );
  const cliffGeometry = useMemo(
    () => buildCliffUnderside(field, world.seed),
    [field, world.seed]
  );
  const terrainMaterial = useMemo(() => {
    return applyStorybookWatercolor(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        vertexColors: true,
        roughness: 0.94,
        metalness: 0,
      }),
      {
        inkRimStrength: 0.14,
        pigmentPooling: 0.18,
        warmCoolShift: 0.22,
        grainStrength: 0.14,
        cacheKey: "village-terrain-wc",
      }
    );
  }, []);
  const quayGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const rockGeometry = useMemo(() => new THREE.SphereGeometry(0.5, 10, 8), []);
  const quayMaterial = useMemo(() => {
    return applyStorybookWatercolor(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        roughness: 0.92,
        metalness: 0,
      }),
      {
        inkRimStrength: 0.22,
        pigmentPooling: 0.2,
        warmCoolShift: 0.2,
        grainStrength: 0.14,
        cacheKey: "village-quay-wc",
      }
    );
  }, []);
  const rockMaterial = useMemo(() => {
    return applyStorybookWatercolor(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        roughness: 0.88,
        metalness: 0,
      }),
      {
        inkRimStrength: 0.2,
        pigmentPooling: 0.18,
        warmCoolShift: 0.18,
        grainStrength: 0.14,
        cacheKey: "village-rock-wc",
      }
    );
  }, []);
  const cliffMaterial = useMemo(() => {
    return applyStorybookWatercolor(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        vertexColors: true,
        roughness: 0.92,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
      {
        inkRimStrength: 0.24,
        pigmentPooling: 0.24,
        warmCoolShift: 0.2,
        grainStrength: 0.16,
        cacheKey: "village-cliff-wc",
      }
    );
  }, []);

  useEffect(() => () => terrainGeometry.dispose(), [terrainGeometry]);
  useEffect(() => () => cliffGeometry.dispose(), [cliffGeometry]);
  useEffect(
    () => () => {
      terrainMaterial.dispose();
      quayGeometry.dispose();
      rockGeometry.dispose();
      quayMaterial.dispose();
      rockMaterial.dispose();
      cliffMaterial.dispose();
    },
    [
      cliffMaterial,
      quayGeometry,
      quayMaterial,
      rockGeometry,
      rockMaterial,
      terrainMaterial,
    ]
  );

  const { quays, rocks } = useMemo(
    () => buildBanks(field, world, features.shorelines),
    [features.shorelines, field, world]
  );

  return (
    <group name="village-terrain">
      <mesh
        name="village-terrain"
        geometry={terrainGeometry}
        material={terrainMaterial}
        castShadow
        receiveShadow
      />
      <mesh
        name="village-cliff"
        geometry={cliffGeometry}
        material={cliffMaterial}
        castShadow
        receiveShadow
        raycast={NO_RAYCAST}
      />
      <WildflowerClusters field={field} world={world} />
      <SolidInstances
        name="village-quay"
        geometry={quayGeometry}
        material={quayMaterial}
        items={quays}
      />
      <SolidInstances
        name="village-rocks"
        geometry={rockGeometry}
        material={rockMaterial}
        items={rocks}
        raycast={NO_RAYCAST}
      />
    <TerrainGuides world={world} field={field} hoveredCell={hoveredCell} validCardCells={validCardCells} selectedCard={selectedCard}/>
    </group>
  );
}
const PARCHMENT: CSSProperties = {
  pointerEvents: "none",
  userSelect: "none",
  minWidth: 168,
  maxWidth: 248,
  padding: "9px 11px 10px",
  borderRadius: 16,
  background:
    "linear-gradient(180deg, rgba(255,249,238,0.97) 0%, rgba(244,226,196,0.95) 100%)",
  border: "1px solid rgba(122, 86, 52, 0.32)",
  boxShadow:
    "0 12px 28px rgba(72, 48, 24, 0.16), inset 0 1px 0 rgba(255,255,255,0.75)",
  color: "#4a3424",
  fontFamily: "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, serif",
  transform: "rotate(-1.25deg)",
};

const SYNERGY_BADGE: CSSProperties = {
  display: "block",
  marginTop: 4,
  padding: "4px 8px",
  borderRadius: 999,
  background: "rgba(232, 184, 96, 0.34)",
  fontSize: 12,
  lineHeight: 1.35,
};

const LANDMARK_BADGE: CSSProperties = {
  display: "block",
  marginTop: 4,
  padding: "4px 8px",
  borderRadius: 999,
  background: "rgba(182, 212, 134, 0.42)",
  border: "1px solid rgba(92, 126, 62, 0.35)",
  color: "#334b25",
  fontSize: 12,
  lineHeight: 1.35,
};

function buildingKindForCard(
  card: VillageCard | null | undefined
): VillageBuildingKind | null {
  if (!card) return null;
  switch (card.kind) {
    case "cottage":
      return "cottage";
    case "market":
      return "market";
    case "windmill":
      return "mill";
    case "watchtower":
      return "tower";
    case "cobble_road":
    case "stone_bridge":
    case "stone_wall":
    case "pine_grove":
    case "terrace_hill":
      return null;
    default: {
      const unreachable: never = card.kind;
      return unreachable;
    }
  }
}

function SynergyRing({ position }: { position: [number, number, number] }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const group = ref.current;
    if (!group) return;
    const wave = 1 + Math.sin(clock.elapsedTime * 2.2) * 0.045;
    group.scale.set(wave, 1, wave);
  });
  return (
    <group ref={ref} position={position} name="village-synergy-ring">
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST} renderOrder={5}>
        <ringGeometry args={[0.36, 0.5, 48]} />
        <meshBasicMaterial
          color="#f0c56b"
          transparent
          opacity={0.9}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.008, 0]}
        raycast={NO_RAYCAST}
        renderOrder={5}
      >
        <ringGeometry args={[0.2, 0.66, 48]} />
        <meshBasicMaterial
          color="#ffe7b0"
          transparent
          opacity={0.28}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function SynergyThread({
  x0,
  y0,
  z0,
  x1,
  y1,
  z1,
  color = "#e8b56a",
}: {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  color?: string;
}) {
  const beadRef = useRef<THREE.Mesh>(null);
  const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const { curve, arcGeometry, inkGeometry } = useMemo(() => {
    const start = new THREE.Vector3(x1, y1 + 0.04, z1);
    const end = new THREE.Vector3(x0, y0 + 0.04, z0);
    const horiz = Math.hypot(x1 - x0, z1 - z0);
    const lift = Math.max(0.32, Math.min(0.88, horiz * 0.36));
    const mid = new THREE.Vector3(
      (x0 + x1) / 2,
      Math.max(y0, y1) + lift,
      (z0 + z1) / 2
    );
    const bezier = new THREE.QuadraticBezierCurve3(start, mid, end);
    return {
      curve: bezier,
      arcGeometry: new THREE.TubeGeometry(bezier, 18, 0.022, 6, false),
      inkGeometry: new THREE.TubeGeometry(bezier, 18, 0.032, 6, false),
    };
  }, [x0, x1, y0, y1, z0, z1]);

  useEffect(() => {
    return () => {
      arcGeometry.dispose();
      inkGeometry.dispose();
    };
  }, [arcGeometry, inkGeometry]);

  useFrame(({ clock }) => {
    const bead = beadRef.current;
    if (!bead) return;
    const t = (clock.elapsedTime * 0.72) % 1;
    curve.getPoint(t, bead.position);
  });

  if (length < 0.08) return null;
  return (
    <group name="village-synergy-thread" raycast={NO_RAYCAST}>
      <mesh geometry={inkGeometry} raycast={NO_RAYCAST} renderOrder={4}>
        <meshBasicMaterial
          color="#50372f"
          transparent
          opacity={0.38}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh geometry={arcGeometry} raycast={NO_RAYCAST} renderOrder={5}>
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.92}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={beadRef} raycast={NO_RAYCAST} renderOrder={6}>
        <sphereGeometry args={[0.046, 8, 8]} />
        <meshBasicMaterial
          color="#fff4cc"
          transparent
          opacity={0.95}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function TowerRangeRing({
  x,
  y,
  z,
  range,
  boosted,
}: {
  x: number;
  y: number;
  z: number;
  range: number;
  boosted: boolean;
}) {
  const ringRef = useRef<THREE.Group>(null);
  const strokeColor = boosted ? "#eab656" : "#c79e63";
  const fillColor = boosted ? "#ffe8a6" : "#f2dfc0";

  useFrame(({ clock }) => {
    const node = ringRef.current;
    if (!node) return;
    const pulse = 1 + Math.sin(clock.elapsedTime * 1.9) * 0.008;
    node.scale.set(pulse, 1, pulse);
  });

  return (
    <group ref={ringRef} position={[x, y + 0.04, z]} name="village-tower-range-preview">
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST} renderOrder={3}>
        <circleGeometry args={[range, 64]} />
        <meshBasicMaterial
          color={fillColor}
          transparent
          opacity={boosted ? 0.14 : 0.09}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST} renderOrder={4}>
        <ringGeometry args={[Math.max(0.2, range - 0.11), range, 64]} />
        <meshBasicMaterial
          color={strokeColor}
          transparent
          opacity={boosted ? 0.78 : 0.56}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function SynergyGuides({
  world,
  field,
  hoveredCell,
  kind,
  isBridge = false,
}: {
  world: VillageWorld;
  field: VillageField;
  hoveredCell: GridCoord;
  kind: VillageBuildingKind | null;
  isBridge?: boolean;
}) {
  const report = useMemo(
    () =>
      kind
        ? evaluatePlacementSynergies(world, kind, hoveredCell.gx, hoveredCell.gz)
        : null,
    [hoveredCell.gx, hoveredCell.gz, kind, world]
  );
  const landmarkSummary = useMemo(() => getLandmarkSummary(world), [world]);
  const nearbyLandmarks = useMemo(
    () =>
      getDormantLandmarksNear(
        world,
        hoveredCell.gx,
        hoveredCell.gz,
        isBridge ? 2 : 1
      ),
    [hoveredCell.gx, hoveredCell.gz, isBridge, world]
  );
  const marks = useMemo(() => {
    const seen = new Set<string>();
    const list: { gx: number; gz: number; wx: number; wz: number; y: number }[] = [];
    for (const entry of report?.bonuses ?? []) {
      for (const coord of entry.sourceCoords) {
        const key = tileKey(coord.gx, coord.gz);
        if (seen.has(key)) continue;
        seen.add(key);
        const [wx, wz] = gridToWorldXZ(
          coord.gx,
          coord.gz,
          world.width,
          world.height
        );
        list.push({
          gx: coord.gx,
          gz: coord.gz,
          wx,
          wz,
          y: surfaceY(field, world, coord.gx, coord.gz, wx, wz) + 0.05,
        });
      }
    }
    return list;
  }, [field, report, world]);
  const landmarkMarks = useMemo(
    () =>
      nearbyLandmarks.map((landmark) => {
        const [wx, wz] = gridToWorldXZ(
          landmark.gx,
          landmark.gz,
          world.width,
          world.height
        );
        return {
          landmark,
          wx,
          wz,
          y: surfaceY(field, world, landmark.gx, landmark.gz, wx, wz) + 0.05,
        };
      }),
    [field, nearbyLandmarks, world]
  );
  const [hoverX, hoverZ] = gridToWorldXZ(
    hoveredCell.gx,
    hoveredCell.gz,
    world.width,
    world.height
  );
  const hoverY = surfaceY(field, world, hoveredCell.gx, hoveredCell.gz, hoverX, hoverZ) + 0.05;
  const towerRange =
    kind === "tower"
      ? TOWER_BASE_RANGE +
        (report?.totalBonusRange ?? 0) +
        landmarkSummary.bonusTowerRange
      : null;

  if (!kind && landmarkMarks.length === 0) return null;

  return (
    <group name="village-synergy-guides">
      {towerRange !== null ? (
        <TowerRangeRing
          x={hoverX}
          y={hoverY}
          z={hoverZ}
          range={towerRange}
          boosted={
            (report?.totalBonusRange ?? 0) > 0 ||
            landmarkSummary.bonusTowerRange > 0
          }
        />
      ) : null}
      {marks.map((mark) => (
        <SynergyRing key={tileKey(mark.gx, mark.gz)} position={[mark.wx, mark.y, mark.wz]} />
      ))}
      {marks.map((mark) =>
        mark.gx === hoveredCell.gx && mark.gz === hoveredCell.gz ? null : (
          <SynergyThread
            key={`thread-${tileKey(mark.gx, mark.gz)}`}
            x0={hoverX}
            y0={hoverY}
            z0={hoverZ}
            x1={mark.wx}
            y1={mark.y}
            z1={mark.wz}
          />
        )
      )}
      {landmarkMarks.map((entry) => (
        <group key={`lm-${entry.landmark.id}`}>
          <SynergyRing position={[entry.wx, entry.y, entry.wz]} />
          <SynergyThread
            x0={hoverX}
            y0={hoverY}
            z0={hoverZ}
            x1={entry.wx}
            y1={entry.y}
            z1={entry.wz}
            color="#9bc46a"
          />
        </group>
      ))}
      <Html
        position={[hoverX, hoverY + 1.02, hoverZ]}
        center
        distanceFactor={11}
        pointerEvents="none"
        zIndexRange={[20, 0]}
        style={{ pointerEvents: "none" }}
      >
        <div style={PARCHMENT} data-village-synergy-pill="">
          <div
            style={{
              fontSize: 10,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
              color: "#8a6848",
            }}
          >
            {kind === "tower" && towerRange !== null
              ? `Watch Range · ${towerRange.toFixed(1)}`
              : "On this ground"}
          </div>
          {(report?.bonuses.length ?? 0) === 0 && landmarkMarks.length === 0 ? (
            <div style={{ marginTop: 4, fontSize: 12.5, fontStyle: "italic", lineHeight: 1.35 }}>
              A quiet plot. Trees, water, a crossing, or a rise will lend a charm.
            </div>
          ) : (
            <>
              {(report?.bonuses ?? []).map((entry) => (
                <span key={entry.id} style={SYNERGY_BADGE}>
                  {entry.label}
                  {" · "}
                  {entry.effectLabel}
                </span>
              ))}
              {landmarkMarks.map((entry) => (
                <span key={entry.landmark.id} style={LANDMARK_BADGE}>
                  Wakes {entry.landmark.label}
                  {" · "}
                  {entry.landmark.effectLabel}
                </span>
              ))}
            </>
          )}
        </div>
      </Html>
    </group>
  );
}

export function TerrainGuides({
  world,
  field,
  validCardCells,
  selectedCard,
  hoveredCell,
}: Omit<VillageTerrainProps, "features" | "field"> & { field: VillageField }) {
  const buildingKind = buildingKindForCard(selectedCard);
  const isBridge = selectedCard?.kind === "stone_bridge";
  const isValidHover =
    hoveredCell !== null &&
    (validCardCells?.has(tileKey(hoveredCell.gx, hoveredCell.gz)) ?? false);
  const showSynergy =
    hoveredCell &&
    isValidHover &&
    (buildingKind !== null || isBridge || selectedCard?.kind === "cobble_road");
  const tone =
    hoveredCell == null
      ? null
      : validCardCells && validCardCells.size > 0
        ? validCardCells.has(tileKey(hoveredCell.gx, hoveredCell.gz))
          ? "valid"
          : "muted"
        : "idle";

  return (
    <>
      {validCardCells && validCardCells.size > 0 ? (
        <PlacementHighlights
          world={world}
          field={field}
          validCardCells={validCardCells}
          selectedCard={selectedCard}
          hoveredCell={hoveredCell}
        />
      ) : null}
      {hoveredCell && tone ? (
        <HoverRing
          world={world}
          field={field}
          hoveredCell={hoveredCell}
          tone={tone}
        />
      ) : null}
      {showSynergy ? (
        <SynergyGuides
          world={world}
          field={field}
          hoveredCell={hoveredCell}
          kind={buildingKind}
          isBridge={isBridge}
        />
      ) : null}
    </>
  );
}
