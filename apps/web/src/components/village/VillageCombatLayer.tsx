import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MutableRefObject,
} from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  BRIDGE_MAX_HP,
  GATE_MAX_HP,
  WALL_MAX_HP,
  elevationToWorldY,
  getBuildingAt,
  getBuildingCombatLimits,
  getTileAt,
  gridToWorldXZ,
  parseTileKey,
  type VillageBolt,
  type VillageBreachEvent,
  type VillageBuilding,
  type VillageRaider,
  type VillageSimState,
  type VillageThreatBuoy,
  type VillageWorld,
} from "@blocks/core";
import { villageBuildingRoofPeak } from "@/components/village/VillageBuildings";

const ignoreRaycast: THREE.Object3D["raycast"] = () => undefined;

const PIP_SLOTS = 4;

const beamDir = new THREE.Vector3();
const beamUp = new THREE.Vector3(0, 1, 0);
const beamQuat = new THREE.Quaternion();

const CROW_SPOTS: Array<[number, number, number]> = [
  [0, 0.02, 0.05],
  [-0.11, 0.07, -0.04],
  [0.1, 0.05, -0.05],
];

const THORN_SPOTS: Array<{
  position: [number, number, number];
  rotation: [number, number, number];
}> = [
  { position: [0, 0.1, 0], rotation: [0, 0, 0] },
  { position: [0.09, 0.04, 0.02], rotation: [0, 0, -1.05] },
  { position: [-0.08, 0.05, 0.03], rotation: [0, 0, 0.95] },
  { position: [0.02, 0.05, 0.09], rotation: [1, 0, 0] },
  { position: [-0.02, 0.04, -0.09], rotation: [-0.95, 0.2, 0] },
  { position: [0.07, 0.02, -0.06], rotation: [0.4, 0, -0.8] },
];

const smoothstep = (value: number): number => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

const phaseOf = (id: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) / 4294967296) * Math.PI * 2;
};

/** Soft shore-arrow tints, one per pastoral threat. Missing kind reads as mist. */
const LANDING_TINT = {
  mist: "#6c859e",
  bramble: "#6b7f52",
  crows: "#6b5575",
  surge: "#4e7ea6",
} as const;

/** Flat chevron in the XY plane. Laid onto the water, +Y becomes the shore heading. */
const createChevronGeometry = (): THREE.ShapeGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.46);
  shape.lineTo(0.32, -0.02);
  shape.lineTo(0.18, -0.12);
  shape.lineTo(0, 0.14);
  shape.lineTo(-0.18, -0.12);
  shape.lineTo(-0.32, -0.02);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
};

/** Unit XZ from the landing cell out to sea. Grid steps match world steps. */
const offshoreDir = (buoy: VillageThreatBuoy): [number, number] => {
  const x = buoy.gx - buoy.landGx;
  const z = buoy.gz - buoy.landGz;
  const length = Math.hypot(x, z);
  if (length < 1e-4) return [0, -1];
  return [x / length, z / length];
};

interface CombatKit {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  ripple: THREE.RingGeometry;
  hull: THREE.BoxGeometry;
  raftHull: THREE.BoxGeometry;
  catHull: THREE.BoxGeometry;
  prow: THREE.ConeGeometry;
  mast: THREE.CylinderGeometry;
  yardarm: THREE.CylinderGeometry;
  sail: THREE.BoxGeometry;
  boatLantern: THREE.SphereGeometry;
  landingRing: THREE.RingGeometry;
  wisp: THREE.SphereGeometry;
  thorn: THREE.ConeGeometry;
  briar: THREE.SphereGeometry;
  crowBody: THREE.SphereGeometry;
  crowWing: THREE.BoxGeometry;
  crowBeak: THREE.ConeGeometry;
  vanePost: THREE.CylinderGeometry;
  crest: THREE.SphereGeometry;
  sparkle: THREE.SphereGeometry;
  beam: THREE.CylinderGeometry;
  glow: THREE.SphereGeometry;
  shockwave: THREE.RingGeometry;
  pip: THREE.SphereGeometry;
  shadow: THREE.CircleGeometry;
  bolt: THREE.SphereGeometry;
  trail: THREE.SphereGeometry;
  bar: THREE.BoxGeometry;
  wood: THREE.MeshStandardMaterial;
  hullMat: THREE.MeshStandardMaterial;
  crowHullMat: THREE.MeshStandardMaterial;
  surgeHullMat: THREE.MeshStandardMaterial;
  sailMat: THREE.MeshStandardMaterial;
  mistSailMat: THREE.MeshStandardMaterial;
  crowPennantMat: THREE.MeshStandardMaterial;
  boatLight: THREE.MeshStandardMaterial;
  mistRing: THREE.MeshBasicMaterial;
  mistWisp: THREE.MeshBasicMaterial;
  mistWispSoft: THREE.MeshBasicMaterial;
  moss: THREE.MeshStandardMaterial;
  sepia: THREE.MeshStandardMaterial;
  ink: THREE.MeshStandardMaterial;
  surgeRing: THREE.MeshBasicMaterial;
  surgeCream: THREE.MeshBasicMaterial;
  surgeCrest: THREE.MeshBasicMaterial;
  brambleRing: THREE.MeshBasicMaterial;
  crowRing: THREE.MeshBasicMaterial;
  shadowMat: THREE.MeshBasicMaterial;
  boltMat: THREE.MeshStandardMaterial;
  trailMat: THREE.MeshStandardMaterial;
  lanternSpark: THREE.MeshStandardMaterial;
  chimeMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  pipLive: THREE.MeshStandardMaterial;
  pipDark: THREE.MeshStandardMaterial;
  barTrack: THREE.MeshBasicMaterial;
  barFill: THREE.MeshBasicMaterial;
  barBreach: THREE.MeshBasicMaterial;
  chevron: THREE.ShapeGeometry;
  hitSphere: THREE.SphereGeometry;
  hitMat: THREE.MeshBasicMaterial;
  landingMist: THREE.MeshBasicMaterial;
  landingBramble: THREE.MeshBasicMaterial;
  landingCrows: THREE.MeshBasicMaterial;
  landingSurge: THREE.MeshBasicMaterial;
}

const wash = (color: string, opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

const createCombatKit = (): CombatKit => {
  const ripple = new THREE.RingGeometry(0.16, 0.36, 40);
  const hull = new THREE.BoxGeometry(0.2, 0.07, 0.5);
  const raftHull = new THREE.BoxGeometry(0.36, 0.06, 0.44);
  const catHull = new THREE.BoxGeometry(0.085, 0.055, 0.56);
  const prow = new THREE.ConeGeometry(0.1, 0.16, 4);
  const mast = new THREE.CylinderGeometry(0.012, 0.014, 0.28, 6);
  const yardarm = new THREE.CylinderGeometry(0.01, 0.012, 0.28, 6);
  const sail = new THREE.BoxGeometry(0.016, 0.2, 0.16);
  const boatLantern = new THREE.SphereGeometry(0.035, 10, 8);
  const landingRing = new THREE.RingGeometry(0.24, 0.34, 28);
  const wisp = new THREE.SphereGeometry(0.08, 12, 10);
  const thorn = new THREE.ConeGeometry(0.032, 0.13, 5);
  const briar = new THREE.SphereGeometry(0.09, 10, 8);
  const crowBody = new THREE.SphereGeometry(0.042, 10, 8);
  const crowWing = new THREE.BoxGeometry(0.09, 0.012, 0.038);
  const crowBeak = new THREE.ConeGeometry(0.018, 0.05, 4);
  const vanePost = new THREE.CylinderGeometry(0.014, 0.02, 0.36, 6);
  const crest = new THREE.SphereGeometry(0.11, 12, 8);
  const sparkle = new THREE.SphereGeometry(0.026, 8, 8);
  const beam = new THREE.CylinderGeometry(0.016, 0.028, 1, 6);
  const glow = new THREE.SphereGeometry(0.09, 12, 10);
  const shockwave = new THREE.RingGeometry(0.28, 0.4, 48);
  const pip = new THREE.SphereGeometry(0.018, 8, 8);
  const shadow = new THREE.CircleGeometry(0.1, 16);
  const bolt = new THREE.SphereGeometry(0.05, 12, 10);
  const trail = new THREE.SphereGeometry(0.03, 10, 8);
  const bar = new THREE.BoxGeometry(1, 1, 1);
  const chevron = createChevronGeometry();
  const hitSphere = new THREE.SphereGeometry(0.52, 12, 8);

  const wood = new THREE.MeshStandardMaterial({
    color: "#8a6a45",
    roughness: 0.86,
    metalness: 0,
  });
  const hullMat = new THREE.MeshStandardMaterial({
    color: "#e4d3b4",
    roughness: 0.78,
    metalness: 0,
  });
  const crowHullMat = new THREE.MeshStandardMaterial({
    color: "#433a38",
    roughness: 0.86,
    metalness: 0,
  });
  const surgeHullMat = new THREE.MeshStandardMaterial({
    color: "#4d7f9e",
    roughness: 0.74,
    metalness: 0,
  });
  const sailMat = new THREE.MeshStandardMaterial({
    color: "#f7f1e4",
    roughness: 0.94,
    metalness: 0,
  });
  const mistSailMat = new THREE.MeshStandardMaterial({
    color: "#cbd4f0",
    roughness: 0.92,
    metalness: 0,
  });
  const crowPennantMat = new THREE.MeshStandardMaterial({
    color: "#5c4564",
    roughness: 0.9,
    metalness: 0,
  });
  const boatLight = new THREE.MeshStandardMaterial({
    color: "#ffe7a3",
    emissive: "#ffb347",
    emissiveIntensity: 1.6,
    roughness: 0.28,
    toneMapped: false,
  });
  const mistRing = wash("#8ea0e6", 0.42);
  const mistWisp = wash("#6d78c8", 0.5);
  const mistWispSoft = wash("#d5dcf8", 0.46);
  const moss = new THREE.MeshStandardMaterial({
    color: "#6e7a45",
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  });
  const sepia = new THREE.MeshStandardMaterial({
    color: "#8d6240",
    roughness: 0.82,
    metalness: 0,
    flatShading: true,
  });
  const ink = new THREE.MeshStandardMaterial({
    color: "#2a2622",
    roughness: 0.8,
    metalness: 0,
    flatShading: true,
  });
  const surgeRing = wash("#3d8eb5", 0.48);
  const surgeCream = wash("#f7f1e6", 0.72);
  const surgeCrest = wash("#d7eef8", 0.78);
  const brambleRing = wash("#c4a574", 0.55);
  const crowRing = wash("#4a4038", 0.34);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: "#3a342c",
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: "#ffe49e",
    emissive: "#ffb347",
    emissiveIntensity: 2.6,
    roughness: 0.18,
    toneMapped: false,
  });
  const trailMat = new THREE.MeshStandardMaterial({
    color: "#fff1c9",
    emissive: "#ffd978",
    emissiveIntensity: 1.8,
    roughness: 0.2,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    toneMapped: false,
  });
  const lanternSpark = new THREE.MeshStandardMaterial({
    color: "#fff6d4",
    emissive: "#ffd978",
    emissiveIntensity: 2.2,
    roughness: 0.2,
    toneMapped: false,
  });
  const chimeMat = wash("#ffd978", 0.42);
  const glowMat = wash("#fff1c9", 0.38);
  const pipLive = new THREE.MeshStandardMaterial({
    color: "#e07a4a",
    emissive: "#c45b32",
    emissiveIntensity: 0.8,
    roughness: 0.4,
    toneMapped: false,
  });
  const pipDark = new THREE.MeshStandardMaterial({
    color: "#6d5344",
    roughness: 0.86,
    metalness: 0,
  });
  const barTrack = new THREE.MeshBasicMaterial({
    color: "#2a2420",
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    toneMapped: false,
  });
  const barFill = new THREE.MeshBasicMaterial({
    color: "#f0a05a",
    toneMapped: false,
  });
  const barBreach = new THREE.MeshBasicMaterial({
    color: "#c45b4a",
    toneMapped: false,
  });
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  const landingMist = wash(LANDING_TINT.mist, 0.52);
  const landingBramble = wash(LANDING_TINT.bramble, 0.52);
  const landingCrows = wash(LANDING_TINT.crows, 0.52);
  const landingSurge = wash(LANDING_TINT.surge, 0.52);

  const geometries = [
    ripple,
    hull,
    raftHull,
    catHull,
    prow,
    mast,
    yardarm,
    sail,
    boatLantern,
    landingRing,
    wisp,
    thorn,
    briar,
    crowBody,
    crowWing,
    crowBeak,
    vanePost,
    crest,
    sparkle,
    beam,
    glow,
    shockwave,
    pip,
    shadow,
    bolt,
    trail,
    bar,
    chevron,
    hitSphere,
  ];
  const materials = [
    wood,
    hullMat,
    crowHullMat,
    surgeHullMat,
    sailMat,
    mistSailMat,
    crowPennantMat,
    boatLight,
    mistRing,
    mistWisp,
    mistWispSoft,
    moss,
    sepia,
    ink,
    surgeRing,
    surgeCream,
    surgeCrest,
    brambleRing,
    crowRing,
    shadowMat,
    boltMat,
    trailMat,
    lanternSpark,
    chimeMat,
    glowMat,
    pipLive,
    pipDark,
    barTrack,
    barFill,
    barBreach,
    hitMat,
    landingMist,
    landingBramble,
    landingCrows,
    landingSurge,
  ];

  return {
    geometries,
    materials,
    ripple,
    hull,
    raftHull,
    catHull,
    prow,
    mast,
    yardarm,
    sail,
    boatLantern,
    landingRing,
    wisp,
    thorn,
    briar,
    crowBody,
    crowWing,
    crowBeak,
    vanePost,
    crest,
    sparkle,
    beam,
    glow,
    shockwave,
    pip,
    shadow,
    bolt,
    trail,
    bar,
    wood,
    hullMat,
    crowHullMat,
    surgeHullMat,
    sailMat,
    mistSailMat,
    crowPennantMat,
    boatLight,
    mistRing,
    mistWisp,
    mistWispSoft,
    moss,
    sepia,
    ink,
    surgeRing,
    surgeCream,
    surgeCrest,
    brambleRing,
    crowRing,
    shadowMat,
    boltMat,
    trailMat,
    lanternSpark,
    chimeMat,
    glowMat,
    pipLive,
    pipDark,
    barTrack,
    barFill,
    barBreach,
    chevron,
    hitSphere,
    hitMat,
    landingMist,
    landingBramble,
    landingCrows,
    landingSurge,
  };
};

const useCombatKit = (): CombatKit => {
  const kit = useMemo(createCombatKit, []);
  useEffect(() => {
    const { geometries, materials } = kit;
    return () => {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    };
  }, [kit]);
  return kit;
};

interface DamagedStructure {
  key: string;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  z: number;
}

const collectDamagedStructures = (
  world: VillageWorld,
  wallHp: Record<string, number>,
  buildingHp: Record<string, number>,
  bridgeHp: Record<string, number>
): DamagedStructure[] => {
  const rows: DamagedStructure[] = [];
  for (const [key, hp] of Object.entries(wallHp)) {
    if (!Number.isFinite(hp)) continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    const tile = getTileAt(world, coord.gx, coord.gz);
    const maxHp = tile.hasPath ? GATE_MAX_HP : WALL_MAX_HP;
    if (hp >= maxHp) continue;
    const [x, z] = gridToWorldXZ(coord.gx, coord.gz, world.width, world.height);
    rows.push({
      key: `wall:${key}`,
      hp,
      maxHp,
      x,
      y: elevationToWorldY(tile.elevation) + 0.65,
      z,
    });
  }
  for (const [key, hp] of Object.entries(bridgeHp ?? {})) {
    if (!Number.isFinite(hp) || hp >= BRIDGE_MAX_HP) continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    const [x, z] = gridToWorldXZ(coord.gx, coord.gz, world.width, world.height);
    rows.push({
      key: `bridge:${key}`,
      hp,
      maxHp: BRIDGE_MAX_HP,
      x,
      y: elevationToWorldY(1) + 0.55,
      z,
    });
  }
  for (const building of Object.values(world.buildings)) {
    const maxHp = getBuildingCombatLimits(building).maxHp;
    const hp = buildingHp?.[building.id];
    if (hp === undefined || !Number.isFinite(hp) || hp >= maxHp) continue;
    const tile = getTileAt(world, building.gx, building.gz);
    const [x, z] = gridToWorldXZ(
      building.gx,
      building.gz,
      world.width,
      world.height
    );
    rows.push({
      key: `bldg:${building.id}`,
      hp,
      maxHp,
      x,
      y: elevationToWorldY(tile.elevation) + villageBuildingRoofPeak(building) + 0.25,
      z,
    });
  }
  rows.sort((a, b) => a.key.localeCompare(b.key));
  return rows;
};

const placeBoat = (
  boat: THREE.Group,
  buoy: VillageThreatBuoy,
  anchorX: number,
  anchorZ: number,
  time: number,
  phase: number
) => {
  const [ox, oz] = offshoreDir(buoy);
  // Park visibly offshore during Day (boatProgress === 0), then sail inward at Dusk.
  const progress = smoothstep(Math.max(0, buoy.boatProgress));
  const distance = 2.35 + (0.25 - 2.35) * progress;
  boat.visible = true;
  boat.position.set(
    anchorX + ox * distance,
    0.09 + Math.sin(time * 1.7 + phase) * 0.022,
    anchorZ + oz * distance
  );
  boat.rotation.y = Math.atan2(-ox, -oz);
  boat.rotation.z = Math.sin(time * 1.35 + phase) * 0.048;
};

const placeRaider = (
  raider: VillageRaider,
  root: THREE.Group,
  body: THREE.Group,
  pips: Array<THREE.Mesh | null>,
  live: THREE.Material,
  dark: THREE.Material
) => {
  root.visible = true;
  root.position.set(raider.worldX, raider.worldY, raider.worldZ);
  root.rotation.y = raider.heading;
  body.position.y = Math.abs(Math.sin(raider.bobPhase)) * 0.06;
  const wounded = raider.hp < raider.maxHp;
  const count = Math.max(1, Math.min(PIP_SLOTS, raider.maxHp));
  for (let index = 0; index < PIP_SLOTS; index += 1) {
    const pip = pips[index];
    if (!pip) continue;
    const shown = wounded && index < count;
    pip.visible = shown;
    if (!shown) continue;
    pip.material = index < raider.hp ? live : dark;
    pip.position.x = (index - (count - 1) / 2) * 0.055;
  }
};

const ringMaterial = (
  kit: CombatKit,
  kind: VillageRaider["threatKind"]
): THREE.Material => {
  if (kind === "bramble") return kit.brambleRing;
  if (kind === "crows") return kit.crowRing;
  if (kind === "surge") return kit.surgeRing;
  return kit.mistRing;
};

const landingMaterial = (
  kit: CombatKit,
  kind: VillageThreatBuoy["threatKind"]
): THREE.Material => {
  if (kind === "bramble") return kit.landingBramble;
  if (kind === "crows") return kit.landingCrows;
  if (kind === "surge") return kit.landingSurge;
  return kit.landingMist;
};

/** Invisible pick target. Cursor resets if the buoy unmounts while hovered. */
function BuoyHitTarget({
  buoy,
  onSelect,
  geometry,
  material,
}: {
  buoy: VillageThreatBuoy;
  onSelect: (buoy: VillageThreatBuoy) => void;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}) {
  const hovering = useRef(false);
  useEffect(() => {
    return () => {
      if (!hovering.current || typeof document === "undefined") return;
      hovering.current = false;
      document.body.style.cursor = "";
    };
  }, []);

  return (
    <mesh
      name="threat-buoy-hit"
      geometry={geometry}
      material={material}
      position={[0, 0.28, 0]}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        hovering.current = true;
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        hovering.current = false;
        document.body.style.cursor = "";
      }}
      onPointerDown={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
      }}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        onSelect(buoy);
      }}
    />
  );
}

/**
 * Watercolor chevron on the water just off the landing cell.
 * It glides toward shore so Day reads where the threat will come ashore.
 */
function ShoreLandingArrow({
  buoy,
  world,
  simStateRef,
  kit,
}: {
  buoy: VillageThreatBuoy;
  world: VillageWorld;
  simStateRef: MutableRefObject<VillageSimState>;
  kit: CombatKit;
}) {
  const group = useRef<THREE.Group>(null);
  const [buoyX, buoyZ] = gridToWorldXZ(
    buoy.gx,
    buoy.gz,
    world.width,
    world.height
  );
  const [landX, landZ] = gridToWorldXZ(
    buoy.landGx,
    buoy.landGz,
    world.width,
    world.height
  );
  const dx = landX - buoyX;
  const dz = landZ - buoyZ;
  const length = Math.hypot(dx, dz);
  const dirX = length < 1e-4 ? 0 : dx / length;
  const dirZ = length < 1e-4 ? -1 : dz / length;
  // Sit on the water side of the shoreline, a short step off the landing cell.
  const inset = length < 1e-4 ? 0 : Math.min(0.74, Math.max(0.22, length * 0.62));
  const baseX = landX - dirX * inset;
  const baseZ = landZ - dirZ * inset;
  const yaw = Math.atan2(dirX, dirZ);
  const phase = phaseOf(buoy.id);
  const kind = buoy.threatKind ?? "mist";

  const beachRing = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const node = group.current;
    if (!node) return;
    const latest =
      simStateRef.current.combat.buoys.find((entry) => entry.id === buoy.id) ??
      buoy;
    const material = landingMaterial(kit, latest.threatKind ?? "mist");
    for (const child of node.children) {
      if (child instanceof THREE.Mesh) child.material = material;
    }
    const time = clock.elapsedTime;
    const glide = (0.5 + 0.5 * Math.sin(time * 1.35 + phase)) * 0.18;
    const bob = Math.sin(time * 1.9 + phase) * 0.028;
    node.position.set(baseX + dirX * glide, 0.18 + bob, baseZ + dirZ * glide);
    const pulse = 0.94 + Math.sin(time * 2.2 + phase) * 0.06;
    node.scale.set(pulse, 1, pulse);
    if (beachRing.current) {
      beachRing.current.material = material;
      const ringPulse = 0.92 + Math.sin(time * 2.1 + phase + 0.8) * 0.09;
      beachRing.current.scale.setScalar(ringPulse);
    }
  });

  return (
    <group raycast={ignoreRaycast}>
      <group
        ref={group}
        position={[baseX, 0.18, baseZ]}
        rotation={[0, yaw, 0]}
        raycast={ignoreRaycast}
      >
        <mesh
          geometry={kit.chevron}
          material={landingMaterial(kit, kind)}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={3}
          raycast={ignoreRaycast}
        />
        <mesh
          geometry={kit.chevron}
          material={landingMaterial(kit, kind)}
          position={[0, 0.01, -0.22]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={0.74}
          renderOrder={2}
          raycast={ignoreRaycast}
        />
        <mesh
          geometry={kit.chevron}
          material={landingMaterial(kit, kind)}
          position={[0, 0.015, -0.42]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={0.52}
          renderOrder={2}
          raycast={ignoreRaycast}
        />
      </group>
      <mesh
        ref={beachRing}
        geometry={kit.landingRing}
        material={landingMaterial(kit, kind)}
        position={[landX - dirX * 0.18, 0.19, landZ - dirZ * 0.18]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
        raycast={ignoreRaycast}
      />
    </group>
  );
}

const flapFlock = (flock: THREE.Group, time: number, orbit: boolean) => {
  flock.rotation.y = orbit ? time * 1.15 : Math.sin(time * 0.8) * 0.22;
  flock.children.forEach((bird, birdIndex) => {
    const flap = Math.sin(time * 8.5 + birdIndex * 0.8) * 0.7;
    const left = bird.children[2];
    const right = bird.children[3];
    if (left) left.rotation.z = flap;
    if (right) right.rotation.z = -flap;
  });
};

function CrowTrio({ kit }: { kit: CombatKit }) {
  return (
    <>
      {CROW_SPOTS.map((spot, index) => (
        <group key={index} position={spot}>
          <mesh
            geometry={kit.crowBody}
            material={kit.ink}
            scale={[1, 0.7, 1.28]}
            castShadow
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crowBeak}
            material={kit.sepia}
            position={[0, -0.004, 0.05]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={0.7}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crowWing}
            material={kit.ink}
            position={[-0.06, 0.012, 0]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crowWing}
            material={kit.ink}
            position={[0.06, 0.012, 0]}
            raycast={ignoreRaycast}
          />
        </group>
      ))}
    </>
  );
}

function ThornCluster({ kit }: { kit: CombatKit }) {
  return (
    <>
      <mesh
        geometry={kit.briar}
        material={kit.moss}
        castShadow
        raycast={ignoreRaycast}
      />
      {THORN_SPOTS.map((thorn, index) => (
        <mesh
          key={index}
          geometry={kit.thorn}
          material={index % 2 === 0 ? kit.sepia : kit.moss}
          position={thorn.position}
          rotation={thorn.rotation}
          raycast={ignoreRaycast}
        />
      ))}
    </>
  );
}

const placeBolt = (
  bolt: VillageBolt,
  root: THREE.Group,
  trail: THREE.Mesh,
  beam: THREE.Mesh,
  chime: THREE.Mesh
) => {
  const progress = Math.min(1, Math.max(0, bolt.progress));
  const arc = Math.sin(progress * Math.PI) * 0.22;
  root.position.set(
    bolt.fromX + (bolt.toX - bolt.fromX) * progress,
    bolt.fromY + (bolt.toY - bolt.fromY) * progress + arc,
    bolt.fromZ + (bolt.toZ - bolt.fromZ) * progress
  );
  const dx = bolt.toX - bolt.fromX;
  const dy = bolt.toY - bolt.fromY;
  const dz = bolt.toZ - bolt.fromZ;
  const length = Math.hypot(dx, dy, dz) || 1;
  beamDir.set(dx / length, dy / length, dz / length);
  beamQuat.setFromUnitVectors(beamUp, beamDir);
  beam.quaternion.copy(beamQuat);
  beam.position.set(-beamDir.x * 0.16, -beamDir.y * 0.16, -beamDir.z * 0.16);
  beam.scale.set(1, 0.36, 1);
  trail.position.set(-beamDir.x * 0.22, -beamDir.y * 0.22, -beamDir.z * 0.22);
  chime.scale.setScalar(0.45 + progress * 1.35);
};

function ThreatBuoy({
  buoy,
  world,
  simStateRef,
  kit,
  onSelectThreatBuoy,
}: {
  buoy: VillageThreatBuoy;
  world: VillageWorld;
  simStateRef: MutableRefObject<VillageSimState>;
  kit: CombatKit;
  onSelectThreatBuoy?: (buoy: VillageThreatBuoy) => void;
}) {
  const selectable =
    onSelectThreatBuoy !== undefined &&
    world.mode === "flow" &&
    world.timeOfDay === "day";
  const root = useRef<THREE.Group>(null);
  const mist = useRef<THREE.Group>(null);
  const bramble = useRef<THREE.Group>(null);
  const crows = useRef<THREE.Group>(null);
  const flock = useRef<THREE.Group>(null);
  const surge = useRef<THREE.Group>(null);
  const boat = useRef<THREE.Group>(null);
  const boatMist = useRef<THREE.Group>(null);
  const boatBramble = useRef<THREE.Group>(null);
  const boatCrows = useRef<THREE.Group>(null);
  const boatCrowFlock = useRef<THREE.Group>(null);
  const boatSurge = useRef<THREE.Group>(null);
  const posed = useRef(false);
  const [anchorX, anchorZ] = gridToWorldXZ(
    buoy.gx,
    buoy.gz,
    world.width,
    world.height
  );
  const phase = phaseOf(buoy.id);
  const kind = buoy.threatKind ?? "mist";

  const sync = (time: number) => {
    const latest =
      simStateRef.current.combat.buoys.find((entry) => entry.id === buoy.id) ??
      buoy;
    const liveKind = latest.threatKind ?? "mist";
    const bob = Math.sin(time * 2.15 + phase) * 0.03;
    if (root.current) root.current.position.set(anchorX, 0.06 + bob, anchorZ);
    if (mist.current) {
      mist.current.visible = liveKind === "mist";
      if (liveKind === "mist") {
        const pulse = 0.86 + Math.sin(time * 2.4 + phase) * 0.16;
        mist.current.scale.setScalar(pulse);
        mist.current.rotation.y = time * 0.35 + phase;
      }
    }
    if (bramble.current) {
      bramble.current.visible = liveKind === "bramble";
      if (liveKind === "bramble")
        bramble.current.rotation.y = time * 0.45 + phase;
    }
    if (crows.current) crows.current.visible = liveKind === "crows";
    if (liveKind === "crows" && flock.current)
      flapFlock(flock.current, time + phase, true);
    if (surge.current) {
      surge.current.visible = liveKind === "surge";
      if (liveKind === "surge") {
        const pulse = 0.9 + Math.sin(time * 2.5 + phase) * 0.12;
        surge.current.scale.setScalar(pulse);
        surge.current.rotation.y = -time * 0.4;
      }
    }
    if (boat.current)
      placeBoat(boat.current, latest, anchorX, anchorZ, time, phase);
    if (boatMist.current) boatMist.current.visible = liveKind === "mist";
    if (boatBramble.current) boatBramble.current.visible = liveKind === "bramble";
    if (boatCrows.current) boatCrows.current.visible = liveKind === "crows";
    if (liveKind === "crows" && boatCrowFlock.current) {
      flapFlock(boatCrowFlock.current, time + phase + 1.1, true);
    }
    if (boatSurge.current) boatSurge.current.visible = liveKind === "surge";
  };

  useLayoutEffect(() => {
    if (posed.current) return;
    posed.current = true;
    sync(0);
  });

  useFrame(({ clock }) => {
    sync(clock.elapsedTime);
  });

  return (
    <group>
      <group ref={root}>
        {selectable && onSelectThreatBuoy ? (
          <BuoyHitTarget
            buoy={buoy}
            onSelect={onSelectThreatBuoy}
            geometry={kit.hitSphere}
            material={kit.hitMat}
          />
        ) : null}
        <group ref={mist} visible={kind === "mist"}>
          <mesh
            geometry={kit.ripple}
            material={kit.mistRing}
            rotation={[-Math.PI / 2, 0, 0]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.ripple}
            material={kit.mistWispSoft}
            position={[0, 0.02, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={0.68}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.wisp}
            material={kit.mistWisp}
            position={[0.05, 0.16, 0.02]}
            scale={[1.2, 0.62, 0.9]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.wisp}
            material={kit.mistWispSoft}
            position={[-0.07, 0.24, -0.02]}
            scale={[0.85, 0.5, 0.75]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.wisp}
            material={kit.mistWisp}
            position={[0.01, 0.34, 0.04]}
            scale={[0.5, 0.36, 0.48]}
            raycast={ignoreRaycast}
          />
        </group>
        <group
          ref={bramble}
          visible={kind === "bramble"}
          position={[0, 0.08, 0]}
        >
          <ThornCluster kit={kit} />
        </group>
        <group ref={crows} visible={kind === "crows"}>
          <mesh
            geometry={kit.vanePost}
            material={kit.wood}
            position={[0, 0.18, 0]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crowBeak}
            material={kit.sepia}
            position={[0.1, 0.36, 0]}
            rotation={[0, 0, -Math.PI / 2]}
            raycast={ignoreRaycast}
          />
          <group ref={flock} position={[0, 0.5, 0]}>
            <CrowTrio kit={kit} />
          </group>
        </group>
        <group ref={surge} visible={kind === "surge"}>
          <mesh
            geometry={kit.ripple}
            material={kit.surgeRing}
            rotation={[-Math.PI / 2, 0, 0]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.ripple}
            material={kit.surgeCream}
            position={[0, 0.02, 0]}
            rotation={[-Math.PI / 2, 0.4, 0]}
            scale={0.62}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crest}
            material={kit.surgeCrest}
            position={[0.04, 0.07, 0]}
            scale={[1.2, 0.28, 0.55]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crest}
            material={kit.surgeCream}
            position={[-0.06, 0.05, 0.04]}
            scale={[0.7, 0.2, 0.38]}
            raycast={ignoreRaycast}
          />
        </group>
      </group>
      <group ref={boat}>
        {/* Mist: Lantern Skiff — pale hull, tall mist-indigo sail, warm prow lantern */}
        <group ref={boatMist} visible={kind === "mist"}>
          <mesh
            geometry={kit.hull}
            material={kit.hullMat}
            position={[0, 0.04, 0]}
            castShadow
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.prow}
            material={kit.hullMat}
            position={[0, 0.045, 0.28]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[1, 1, 0.7]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.mast}
            material={kit.wood}
            position={[0, 0.2, -0.02]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.sail}
            material={kit.mistSailMat}
            position={[0.01, 0.26, -0.02]}
            rotation={[0, 0.18, 0.14]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.wisp}
            material={kit.mistWispSoft}
            position={[0, 0.12, -0.26]}
            scale={[1.1, 0.55, 1.3]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.boatLantern}
            material={kit.boatLight}
            position={[0, 0.1, 0.31]}
            raycast={ignoreRaycast}
          />
        </group>

        {/* Bramble: Thorny Briar Raft — low, wide timber raft bristling with thorns */}
        <group ref={boatBramble} visible={kind === "bramble"}>
          <mesh
            geometry={kit.raftHull}
            material={kit.sepia}
            position={[0, 0.035, 0]}
            castShadow
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.thorn}
            material={kit.sepia}
            position={[0, 0.055, 0.24]}
            rotation={[Math.PI / 2.2, 0, 0]}
            scale={1.15}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.thorn}
            material={kit.moss}
            position={[-0.12, 0.055, 0.2]}
            rotation={[Math.PI / 2.4, 0, 0.35]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.thorn}
            material={kit.moss}
            position={[0.12, 0.055, 0.2]}
            rotation={[Math.PI / 2.4, 0, -0.35]}
            raycast={ignoreRaycast}
          />
          <group position={[0, 0.13, -0.02]} scale={1.18}>
            <ThornCluster kit={kit} />
          </group>
        </group>

        {/* Crows: Crow-Perch Barque — dark charcoal hull, yardarm, pennant, circling crows */}
        <group ref={boatCrows} visible={kind === "crows"}>
          <mesh
            geometry={kit.hull}
            material={kit.crowHullMat}
            position={[0, 0.04, 0]}
            castShadow
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.prow}
            material={kit.crowHullMat}
            position={[0, 0.05, 0.29]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[0.9, 1.15, 0.7]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.vanePost}
            material={kit.crowHullMat}
            position={[0, 0.22, -0.03]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.yardarm}
            material={kit.wood}
            position={[0, 0.33, -0.03]}
            rotation={[0, 0, Math.PI / 2]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.sail}
            material={kit.crowPennantMat}
            position={[0, 0.26, -0.08]}
            rotation={[0.15, 0.1, 0]}
            scale={[0.7, 0.55, 0.85]}
            raycast={ignoreRaycast}
          />
          <group ref={boatCrowFlock} position={[0, 0.48, -0.02]} scale={0.9}>
            <CrowTrio kit={kit} />
          </group>
        </group>

        {/* Surge: Foaming Wave-Skimmer — twin cerulean pontoons with seafoam crests */}
        <group ref={boatSurge} visible={kind === "surge"}>
          <mesh
            geometry={kit.catHull}
            material={kit.surgeHullMat}
            position={[-0.12, 0.035, 0]}
            castShadow
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.catHull}
            material={kit.surgeHullMat}
            position={[0.12, 0.035, 0]}
            castShadow
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crest}
            material={kit.surgeCrest}
            position={[0, 0.075, 0.08]}
            scale={[1.45, 0.35, 1.05]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crest}
            material={kit.surgeCream}
            position={[0, 0.09, -0.06]}
            scale={[1.05, 0.28, 0.85]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.ripple}
            material={kit.surgeRing}
            position={[0, 0.01, -0.18]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={0.85}
            raycast={ignoreRaycast}
          />
        </group>
      </group>
    </group>
  );
}

function DuskRaider({
  raider,
  simStateRef,
  kit,
}: {
  raider: VillageRaider;
  simStateRef: MutableRefObject<VillageSimState>;
  kit: CombatKit;
}) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const mist = useRef<THREE.Group>(null);
  const bramble = useRef<THREE.Group>(null);
  const flock = useRef<THREE.Group>(null);
  const crows = useRef<THREE.Group>(null);
  const surge = useRef<THREE.Group>(null);
  const pips = useRef<Array<THREE.Mesh | null>>([]);
  const pipRow = useRef<THREE.Group>(null);
  const posed = useRef(false);
  const phase = phaseOf(raider.id);
  const kind = raider.threatKind ?? "mist";

  const sync = (time: number) => {
    const rootNode = root.current;
    const bodyNode = body.current;
    if (!rootNode || !bodyNode) return;
    const latest = simStateRef.current.combat.raiders.find(
      (entry) => entry.id === raider.id
    );
    if (!latest) {
      rootNode.visible = false;
      return;
    }
    rootNode.visible = true;
    const liveKind = latest.threatKind ?? "mist";
    placeRaider(
      latest,
      rootNode,
      bodyNode,
      pips.current,
      kit.pipLive,
      kit.pipDark
    );
    if (ring.current) ring.current.material = ringMaterial(kit, liveKind);
    if (mist.current) mist.current.visible = liveKind === "mist";
    if (bramble.current) bramble.current.visible = liveKind === "bramble";
    if (crows.current) crows.current.visible = liveKind === "crows";
    if (surge.current) surge.current.visible = liveKind === "surge";
    if (pipRow.current) {
      pipRow.current.position.y =
        liveKind === "crows" ? 1.08 : liveKind === "surge" ? 0.32 : 0.48;
    }
    if (liveKind === "mist" && mist.current) {
      mist.current.rotation.y = time * 0.45 + phase;
      mist.current.position.y = Math.sin(time * 1.6 + phase) * 0.05;
    }
    if (liveKind === "bramble" && bramble.current) {
      bramble.current.rotation.x = time * 1.15 + phase;
      bramble.current.rotation.z = time * 0.85;
    }
    if (liveKind === "crows" && flock.current)
      flapFlock(flock.current, time + phase, false);
    if (liveKind === "surge" && surge.current) {
      surge.current.position.y = Math.sin(time * 2.6 + phase) * 0.02;
      surge.current.rotation.z = Math.sin(time * 1.8 + phase) * 0.08;
    }
  };

  useLayoutEffect(() => {
    if (posed.current) return;
    posed.current = true;
    sync(0);
  });

  useFrame(({ clock }) => {
    sync(clock.elapsedTime);
    const mark = ring.current;
    if (!mark) return;
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.4 + phase);
    mark.scale.setScalar(0.88 + pulse * 0.28);
  });

  const wounded = raider.hp < raider.maxHp;
  const pipCount = Math.max(1, Math.min(PIP_SLOTS, raider.maxHp));

  return (
    <group ref={root}>
      <mesh
        geometry={kit.shadow}
        material={kit.shadowMat}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, 0]}
        raycast={ignoreRaycast}
      />
      <mesh
        ref={ring}
        geometry={kit.ripple}
        material={ringMaterial(kit, kind)}
        position={[0, 0.035, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={0.72}
        raycast={ignoreRaycast}
      />
      <group ref={body}>
        <group ref={mist} visible={kind === "mist"}>
          <mesh
            geometry={kit.wisp}
            material={kit.mistWisp}
            position={[0, 0.2, 0]}
            scale={[1.15, 0.7, 1]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.wisp}
            material={kit.mistWispSoft}
            position={[0.04, 0.32, 0.02]}
            scale={[0.8, 0.5, 0.7]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.wisp}
            material={kit.mistWisp}
            position={[-0.03, 0.4, -0.01]}
            scale={[0.45, 0.32, 0.42]}
            raycast={ignoreRaycast}
          />
        </group>
        <group
          ref={bramble}
          visible={kind === "bramble"}
          position={[0, 0.16, 0]}
        >
          <ThornCluster kit={kit} />
        </group>
        <group ref={crows} visible={kind === "crows"} position={[0, 0.65, 0]}>
          <group ref={flock}>
            <CrowTrio kit={kit} />
          </group>
        </group>
        <group ref={surge} visible={kind === "surge"} position={[0, 0.06, 0]}>
          <mesh
            geometry={kit.crest}
            material={kit.surgeCrest}
            scale={[1.45, 0.32, 0.7]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.crest}
            material={kit.surgeCream}
            position={[-0.06, 0.02, 0.05]}
            scale={[0.8, 0.22, 0.42]}
            raycast={ignoreRaycast}
          />
          <mesh
            geometry={kit.ripple}
            material={kit.surgeRing}
            position={[0, -0.02, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={0.7}
            raycast={ignoreRaycast}
          />
        </group>
      </group>
      <group ref={pipRow} position={[0, 0.48, 0]}>
        {Array.from({ length: PIP_SLOTS }, (_, index) => {
          const shown = wounded && index < pipCount;
          return (
            <mesh
              key={index}
              ref={(node) => {
                pips.current[index] = node;
              }}
              geometry={kit.pip}
              material={index < raider.hp ? kit.pipLive : kit.pipDark}
              position={[(index - (pipCount - 1) / 2) * 0.055, 0, 0]}
              visible={shown}
              raycast={ignoreRaycast}
            />
          );
        })}
      </group>
    </group>
  );
}

function LanternBolt({
  bolt,
  simStateRef,
  kit,
}: {
  bolt: VillageBolt;
  simStateRef: MutableRefObject<VillageSimState>;
  kit: CombatKit;
}) {
  const root = useRef<THREE.Group>(null);
  const trail = useRef<THREE.Mesh>(null);
  const beam = useRef<THREE.Mesh>(null);
  const chime = useRef<THREE.Mesh>(null);
  const posed = useRef(false);

  const sync = () => {
    const rootNode = root.current;
    const trailNode = trail.current;
    const beamNode = beam.current;
    const chimeNode = chime.current;
    if (!rootNode || !trailNode || !beamNode || !chimeNode) return;
    const latest =
      simStateRef.current.combat.bolts.find((entry) => entry.id === bolt.id) ??
      bolt;
    placeBolt(latest, rootNode, trailNode, beamNode, chimeNode);
  };

  useLayoutEffect(() => {
    if (posed.current) return;
    posed.current = true;
    sync();
  });

  useFrame(() => {
    sync();
  });

  return (
    <group ref={root}>
      <mesh
        ref={beam}
        geometry={kit.beam}
        material={kit.boltMat}
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.glow}
        material={kit.glowMat}
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.bolt}
        material={kit.boltMat}
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.sparkle}
        material={kit.lanternSpark}
        position={[0.07, 0.045, 0.02]}
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.sparkle}
        material={kit.lanternSpark}
        position={[-0.05, 0.03, -0.04]}
        scale={0.7}
        raycast={ignoreRaycast}
      />
      <mesh
        ref={chime}
        geometry={kit.ripple}
        material={kit.chimeMat}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={ignoreRaycast}
      />
      <mesh
        ref={trail}
        geometry={kit.trail}
        material={kit.trailMat}
        raycast={ignoreRaycast}
      />
    </group>
  );
}

function StructureBar({ bar, kit }: { bar: DamagedStructure; kit: CombatKit }) {
  const breached = bar.hp <= 0;
  const ratio =
    breached || bar.maxHp <= 0
      ? 0
      : Math.min(1, Math.max(0, bar.hp / bar.maxHp));
  const trackWidth = 0.5;
  const fillWidth = trackWidth * ratio;

  return (
    <group position={[bar.x, bar.y, bar.z]} raycast={ignoreRaycast}>
      <mesh
        geometry={kit.bar}
        material={breached ? kit.barBreach : kit.barTrack}
        scale={[trackWidth, 0.05, 0.046]}
        raycast={ignoreRaycast}
      />
      {fillWidth > 0 ? (
        <mesh
          geometry={kit.bar}
          material={kit.barFill}
          scale={[fillWidth, 0.064, 0.056]}
          position={[-(trackWidth - fillWidth) / 2, 0, 0]}
          raycast={ignoreRaycast}
        />
      ) : null}
    </group>
  );
}

const BREACH_POP_SEC = 2.8;
const BREACH_RISE = 0.82;

const paintPillBadge = (
  label: string,
  fill: string,
  ink: string,
  edge: string
): THREE.CanvasTexture | null => {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 560;
  canvas.height = 240;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const pad = 14;
  const x = pad;
  const y = pad;
  const width = canvas.width - pad * 2;
  const height = canvas.height - pad * 2;
  const radius = height / 2;
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 14;
  context.strokeStyle = edge;
  context.stroke();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "700 112px ui-sans-serif, system-ui, sans-serif";
  context.lineWidth = 10;
  context.strokeStyle = edge;
  context.strokeText(label, canvas.width / 2, canvas.height / 2 + 4);
  context.fillStyle = ink;
  context.fillText(label, canvas.width / 2, canvas.height / 2 + 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
};

const breachAge = (elapsed: number, at: number): number => {
  if (!Number.isFinite(elapsed) || !Number.isFinite(at)) return 0;
  return Math.min(1, Math.max(0, (elapsed - at) / BREACH_POP_SEC));
};

function BreachAlert({
  breach,
  world,
  simStateRef,
  texture,
  geometry,
}: {
  breach: VillageBreachEvent;
  world: VillageWorld;
  simStateRef: MutableRefObject<VillageSimState>;
  texture: THREE.Texture | null;
  geometry: THREE.BufferGeometry;
}) {
  const sprite = useRef<THREE.Sprite>(null);
  const ring = useRef<THREE.Mesh>(null);
  const [x, z] = gridToWorldXZ(breach.gx, breach.gz, world.width, world.height);
  const tile = getTileAt(world, breach.gx, breach.gz);
  const groundY = elevationToWorldY(tile.elevation) + 0.06;
  const building = getBuildingAt(world, breach.gx, breach.gz);
  const anchorY =
    groundY + (building ? villageBuildingRoofPeak(building) + 0.12 : 0.72);

  const place = useCallback(() => {
    const age = breachAge(simStateRef.current.elapsed, breach.at);
    const eased = age * age * (3 - 2 * age);
    const badge = sprite.current;
    if (badge) {
      badge.position.y = anchorY + eased * BREACH_RISE;
      const material = badge.material;
      if (material instanceof THREE.SpriteMaterial) material.opacity = 1 - age;
    }
    const wave = ring.current;
    if (wave) {
      const spread = 0.42 + eased * 2.15;
      wave.scale.setScalar(spread);
      const material = wave.material;
      if (material instanceof THREE.MeshBasicMaterial)
        material.opacity = (1 - age) * 0.78;
    }
  }, [anchorY, breach.at, simStateRef]);

  useLayoutEffect(() => {
    sprite.current?.center.set(0.5, 0);
    place();
  }, [place]);

  useFrame(() => {
    place();
  });

  return (
    <group position={[x, 0, z]} raycast={ignoreRaycast}>
      <mesh
        ref={ring}
        geometry={geometry}
        position={[0, groundY, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={ignoreRaycast}
      >
        <meshBasicMaterial
          color="#ff4d5a"
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      {texture ? (
        <sprite
          ref={sprite}
          position={[0, anchorY, 0]}
          scale={[1.15, 0.49, 1]}
          raycast={ignoreRaycast}
        >
          <spriteMaterial
            map={texture}
            transparent
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      ) : null}
    </group>
  );
}

function TowerAmmoBar({
  tower,
  world,
  ammo,
  cap,
  kit,
}: {
  tower: VillageBuilding;
  world: VillageWorld;
  ammo: number;
  cap: number;
  kit: CombatKit;
}) {
  const [wx, wz] = gridToWorldXZ(tower.gx, tower.gz, world.width, world.height);
  const tile = getTileAt(world, tower.gx, tower.gz);
  const wy = elevationToWorldY(tile.elevation) + 2.18 + (tower.floors - 1) * 0.14;
  const pipsRef = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (pipsRef.current) pipsRef.current.quaternion.copy(camera.quaternion);
  });
  const count = Math.max(1, Math.min(8, cap));
  return (
    <group ref={pipsRef} position={[wx, wy, wz]} raycast={ignoreRaycast}>
      {Array.from({ length: count }, (_, index) => (
        <mesh
          key={index}
          geometry={kit.pip}
          material={index < ammo ? kit.lanternSpark : kit.pipDark}
          position={[(index - (count - 1) / 2) * 0.068, 0, 0]}
          scale={1.15}
          raycast={ignoreRaycast}
        />
      ))}
    </group>
  );
}

export interface VillageCombatLayerProps {
  world: VillageWorld;
  simState: VillageSimState;
  simStateRef: MutableRefObject<VillageSimState>;
  onSelectThreatBuoy?: (buoy: VillageThreatBuoy) => void;
}

export function VillageCombatLayer({
  world,
  simState,
  simStateRef,
  onSelectThreatBuoy,
}: VillageCombatLayerProps) {
  const kit = useCombatKit();
  const breachTexture = useMemo(
    () => paintPillBadge("-1 ♥", "#e23b4a", "#fff1d4", "#8f1d2c"),
    []
  );
  useEffect(() => () => breachTexture?.dispose(), [breachTexture]);
  const damaged = useMemo(
    () =>
      collectDamagedStructures(
        world,
        simState.combat.wallHp,
        simState.combat.buildingHp,
        simState.combat.bridgeHp
      ),
    [
      simState.combat.wallHp,
      simState.combat.buildingHp,
      simState.combat.bridgeHp,
      world,
    ]
  );

  useFrame(({ clock }) => {
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.2);
    kit.mistRing.opacity = 0.28 + pulse * 0.24;
    kit.mistWisp.opacity = 0.38 + pulse * 0.2;
    kit.surgeRing.opacity = 0.32 + pulse * 0.22;
    kit.chimeMat.opacity = 0.28 + pulse * 0.28;
    kit.lanternSpark.emissiveIntensity = 1.5 + pulse * 1.5;
    const landing = 0.38 + pulse * 0.26;
    kit.landingMist.opacity = landing;
    kit.landingBramble.opacity = landing;
    kit.landingCrows.opacity = landing;
    kit.landingSurge.opacity = landing;
  });

  return (
    <group name="village-combat" raycast={ignoreRaycast}>
      {simState.combat.buoys.map((buoy) => (
        <ThreatBuoy
          key={buoy.id}
          buoy={buoy}
          world={world}
          simStateRef={simStateRef}
          kit={kit}
          onSelectThreatBuoy={onSelectThreatBuoy}
        />
      ))}
      {world.mode === "flow" && world.timeOfDay === "day"
        ? simState.combat.buoys.map((buoy) => (
            <ShoreLandingArrow
              key={`landing:${buoy.id}`}
              buoy={buoy}
              world={world}
              simStateRef={simStateRef}
              kit={kit}
            />
          ))
        : null}
      {simState.combat.raiders.map((raider) => (
        <DuskRaider
          key={raider.id}
          raider={raider}
          simStateRef={simStateRef}
          kit={kit}
        />
      ))}
      {simState.combat.bolts.map((bolt) => (
        <LanternBolt
          key={bolt.id}
          bolt={bolt}
          simStateRef={simStateRef}
          kit={kit}
        />
      ))}
      {(simState.combat.recentBreaches ?? []).map((breach) => (
        <BreachAlert
          key={breach.id}
          breach={breach}
          world={world}
          simStateRef={simStateRef}
          texture={breachTexture}
          geometry={kit.shockwave}
        />
      ))}
      {damaged.map((bar) => (
        <StructureBar key={bar.key} bar={bar} kit={kit} />
      ))}
      {Object.values(world.buildings)
        .filter((b) => b.kind === "tower")
        .map((tower) => {
          const cap = getBuildingCombatLimits(tower).ammoCap;
          const ammo = simState.combat.towerAmmo[tower.id] ?? 0;
          if (world.timeOfDay !== "dusk" && ammo >= cap) return null;
          return (
            <TowerAmmoBar
              key={`ammo:${tower.id}`}
              tower={tower}
              world={world}
              ammo={ammo}
              cap={cap}
              kit={kit}
            />
          );
        })}
    </group>
  );
}
