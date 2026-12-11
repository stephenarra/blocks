import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  VILLAGE_CARDINAL_BITS,
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  parseTileKey,
  tileKey,
  type DerivedVillageFeatures,
  type GridCoord,
  type VillageCard,
  type VillageWorld,
} from "@blocks/core";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import { getSurfaceTexture } from "@/components/editor/parts/surfaceTextures";

const NO_RAYCAST = () => null;

const GRASS_MEADOW = "#7ca362";
const GRASS_HILL = "#88ad69";
const EARTH = "#a89882";
const SAND = "#dcc9a3";
const FOAM = "#f4fbff";

const BASE_BOTTOM = -0.25;
const SHORE_DIRS = [
  { bit: VILLAGE_CARDINAL_BITS.N, dx: 0, dz: -1, rotY: 0 },
  { bit: VILLAGE_CARDINAL_BITS.E, dx: 1, dz: 0, rotY: Math.PI / 2 },
  { bit: VILLAGE_CARDINAL_BITS.S, dx: 0, dz: 1, rotY: 0 },
  { bit: VILLAGE_CARDINAL_BITS.W, dx: -1, dz: 0, rotY: Math.PI / 2 },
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
  colorId?: string;
}

const dummy = new THREE.Object3D();
const euler = new THREE.Euler();
const tempColor = new THREE.Color();

function useFinishMaterial(
  color: string,
  finish: "grain" | "stone" | null,
  roughness: number,
  extras?: {
    transparent?: boolean;
    opacity?: number;
    depthWrite?: boolean;
    emissive?: string;
  }
) {
  const map = useMemo(
    () => (finish ? getSurfaceTexture(finish) : null),
    [finish]
  );
  const material = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color,
      map: map ?? undefined,
      roughness,
      metalness: 0,
      transparent: extras?.transparent ?? false,
      opacity: extras?.opacity ?? 1,
      depthWrite: extras?.depthWrite ?? true,
      emissive: extras?.emissive ?? "#000000",
      emissiveIntensity: extras?.emissive ? 0.2 : 0,
      polygonOffset: extras?.transparent ?? false,
      polygonOffsetFactor: extras?.transparent ? -2 : 0,
      polygonOffsetUnits: extras?.transparent ? -2 : 0,
    });
  }, [
    color,
    extras?.depthWrite,
    extras?.emissive,
    extras?.opacity,
    extras?.transparent,
    map,
    roughness,
  ]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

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
      raycast={raycast}
      renderOrder={renderOrder}
    />
  );
}

function tileSurfaceY(world: VillageWorld, cell: GridCoord): number {
  const tile = getTileAt(world, cell.gx, cell.gz);
  if (tile.terrain === "water") return 0.05;
  return elevationToWorldY(tile.elevation);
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

function HoverRing({
  world,
  hoveredCell,
  tone,
}: {
  world: VillageWorld;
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
  const y = tileSurfaceY(world, hoveredCell) + 0.03;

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

const LAND_PAD = "#ffe39c";
const WATER_PAD = "#84e6de";

function PlacementHighlights({
  world,
  validCardCells,
  selectedCard,
}: {
  world: VillageWorld;
  validCardCells: Set<string>;
  selectedCard?: VillageCard | null;
}) {
  const geometry = useMemo(() => new THREE.BoxGeometry(0.86, 0.03, 0.86), []);
  const material = useMemo(() => {
    const pad = new THREE.MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.33,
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

  useFrame(({ clock }) => {
    const wave = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 1.8);
    material.opacity = 0.24 + wave * 0.18;
  });

  const items = useMemo(() => {
    const pads: SolidItem[] = [];
    const waterKind =
      selectedCard?.kind === "stone_bridge" ||
      selectedCard?.kind === "terrace_hill";
    for (const key of validCardCells) {
      const cell = parseTileKey(key);
      if (!cell) continue;
      const tile = getTileAt(world, cell.gx, cell.gz);
      const [wx, wz] = gridToWorldXZ(cell.gx, cell.gz, world.width, world.height);
      const onWater = tile.terrain === "water";
      const seafoam = onWater && waterKind;
      pads.push({
        px: wx,
        py: onWater ? 0.075 : elevationToWorldY(tile.elevation) + 0.025,
        pz: wz,
        sx: 1,
        sy: 1,
        sz: 1,
        ry: 0,
        hex: seafoam ? WATER_PAD : LAND_PAD,
      });
    }
    return pads;
  }, [selectedCard?.kind, validCardCells, world]);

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

export interface VillageTerrainProps {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  hoveredCell: GridCoord | null;
  validCardCells?: Set<string>;
  selectedCard?: VillageCard | null;
}

/**
 * Meadow caps on solid earth columns, with a sandy shore and a soft hover ring.
 * Instanced so the whole 20×20 island stays one draw per surface.
 */
export function VillageTerrain({
  world,
  features,
  hoveredCell,
  validCardCells,
  selectedCard,
}: VillageTerrainProps) {
  const grassGeometry = useMemo(
    () => new THREE.BoxGeometry(1.03, 0.22, 1.03),
    []
  );
  const unitGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  useEffect(() => {
    return () => {
      grassGeometry.dispose();
      unitGeometry.dispose();
    };
  }, [grassGeometry, unitGeometry]);

  const grassMaterial = useFinishMaterial("#ffffff", "grain", 0.96);
  const earthMaterial = useFinishMaterial("#ffffff", "stone", 0.93);
  const sandMaterial = useFinishMaterial("#ffffff", "stone", 0.88);
  const foamMaterial = useFinishMaterial("#ffffff", null, 0.35, {
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    emissive: "#f7fbff",
  });

  useFrame(({ clock }) => {
    const wave = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 1.6);
    foamMaterial.opacity = 0.28 + wave * 0.24;
    foamMaterial.emissiveIntensity = 0.12 + wave * 0.2;
  });

  const { grass, earth, sand, foam } = useMemo(() => {
    const grassItems: SolidItem[] = [];
    const earthItems: SolidItem[] = [];
    const sandItems: SolidItem[] = [];
    const foamItems: SolidItem[] = [];

    for (let gz = 0; gz < world.height; gz += 1) {
      for (let gx = 0; gx < world.width; gx += 1) {
        const tile = getTileAt(world, gx, gz);
        if (tile.terrain === "water") continue;
        const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
        const top = elevationToWorldY(tile.elevation);
        const baseTop = top - 0.14;
        const baseHeight = Math.max(0.05, baseTop - BASE_BOTTOM);
        const key = `${gx},${gz}`;
        grassItems.push({
          px: wx,
          py: top - 0.11,
          pz: wz,
          sx: 1,
          sy: 1,
          sz: 1,
          ry: 0,
          hex: tile.terrain === "hill" ? GRASS_HILL : GRASS_MEADOW,
          colorId: `grass:${key}`,
        });
        earthItems.push({
          px: wx,
          py: BASE_BOTTOM + baseHeight / 2,
          pz: wz,
          sx: 1.01,
          sy: baseHeight,
          sz: 1.01,
          ry: 0,
          hex: EARTH,
          colorId: `earth:${key}`,
        });
      }
    }

    for (const shore of features.shorelines) {
      const tile = getTileAt(world, shore.gx, shore.gz);
      if (tile.terrain === "water") continue;
      const [wx, wz] = gridToWorldXZ(
        shore.gx,
        shore.gz,
        world.width,
        world.height
      );
      const top = elevationToWorldY(tile.elevation);
      const skirtTop = top <= 0.5 ? top - 0.02 : 0.2;
      const skirtHeight = Math.max(0.08, skirtTop - -0.02);
      const skirtY = -0.02 + skirtHeight / 2;
      const lipHeight = 0.07;

      for (const dir of SHORE_DIRS) {
        if ((shore.waterMask & dir.bit) === 0) continue;
        const id = `sand:${shore.gx},${shore.gz}:${dir.bit}`;
        sandItems.push({
          px: wx + dir.dx * 0.46,
          py: skirtY,
          pz: wz + dir.dz * 0.46,
          sx: 1.06,
          sy: skirtHeight,
          sz: 0.2,
          ry: dir.rotY,
          hex: SAND,
          colorId: id,
        });
        sandItems.push({
          px: wx + dir.dx * 0.4,
          py: top - 0.02,
          pz: wz + dir.dz * 0.4,
          sx: 1.05,
          sy: lipHeight,
          sz: 0.28,
          ry: dir.rotY,
          hex: SAND,
          colorId: `${id}:lip`,
        });
        foamItems.push({
          px: wx + dir.dx * 0.66,
          py: 0.055,
          pz: wz + dir.dz * 0.66,
          sx: 1.14,
          sy: 0.028,
          sz: 0.22,
          ry: dir.rotY,
          hex: FOAM,
        });
      }

      for (const corner of SHORE_CORNERS) {
        if ((shore.waterMask & corner.bits) !== corner.bits) continue;
        sandItems.push({
          px: wx + corner.dx * 0.46,
          py: skirtY,
          pz: wz + corner.dz * 0.46,
          sx: 0.24,
          sy: skirtHeight,
          sz: 0.24,
          ry: 0,
          hex: SAND,
          colorId: `sand:${shore.gx},${shore.gz}:c${corner.bits}`,
        });
        foamItems.push({
          px: wx + corner.dx * 0.64,
          py: 0.055,
          pz: wz + corner.dz * 0.64,
          sx: 0.26,
          sy: 0.028,
          sz: 0.26,
          ry: 0,
          hex: FOAM,
        });
      }
    }

    return {
      grass: grassItems,
      earth: earthItems,
      sand: sandItems,
      foam: foamItems,
    };
  }, [features.shorelines, world]);

  return (
    <group name="village-terrain">
      <SolidInstances
        name="village-earth"
        geometry={unitGeometry}
        material={earthMaterial}
        items={earth}
      />
      <SolidInstances
        name="village-grass"
        geometry={grassGeometry}
        material={grassMaterial}
        items={grass}
      />
      <SolidInstances
        name="village-sand"
        geometry={unitGeometry}
        material={sandMaterial}
        items={sand}
      />
      <SolidInstances
        name="village-foam"
        geometry={unitGeometry}
        material={foamMaterial}
        items={foam}
        castShadow={false}
        receiveShadow={false}
        raycast={NO_RAYCAST}
        renderOrder={2}
      />
      {validCardCells && validCardCells.size > 0 ? (
        <PlacementHighlights
          world={world}
          validCardCells={validCardCells}
          selectedCard={selectedCard}
        />
      ) : null}
      {hoveredCell ? (
        <HoverRing
          world={world}
          hoveredCell={hoveredCell}
          tone={
            validCardCells && validCardCells.size > 0
              ? validCardCells.has(tileKey(hoveredCell.gx, hoveredCell.gz))
                ? "valid"
                : "muted"
              : "idle"
          }
        />
      ) : null}
    </group>
  );
}
