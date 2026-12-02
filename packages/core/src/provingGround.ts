import { coordKey } from "./math";
import {
  buildAssemblyTopology,
  canPartHostAttachments,
  getWheelWellCandidates,
  wheelMountScore,
} from "./sockets";
import type { MaterialId } from "./materials";
import {
  createPartTuningPreset,
  DEFAULT_ROTATION,
  mirrorQuarterTurnX,
  rotateVectorByQuarterTurn,
  type PartTuningOverride,
  type QuarterTurn,
} from "./parts";
import {
  DEFAULT_LAYER_ID,
  type Part,
  type Position,
} from "./schema";

/**
 * Studio Lite — 3D Contraption Proving Ground
 *
 * A deliberately minimal, mobile-first 3D interaction grammar:
 *  - 6 functional parts with unmistakable 3D physical roles
 *  - Full-3D magnetic socket snapping (no rotation menus, no wires)
 *  - Live 3D Center-of-Mass & balance feedback
 *  - Short 10–15s physics trials where 3D geometry IS the strategy
 */

export const LITE_PART_KINDS = [
  "cockpit",
  "cube",
  "wedge",
  "wheel",
  "wing",
  "pontoon",
  "thruster",
  "bumper",
] as const;

export type LitePartKind = (typeof LITE_PART_KINDS)[number];

export interface LitePartSpec {
  kind: LitePartKind;
  label: string;
  shortHint: string;
  color: string;
  material: MaterialId;
  mass: number;
  friction: number;
  restitution: number;
  /** Cannot be placed directly from the dock or deleted */
  isCore?: boolean;
  /** Max count per build (undefined = unlimited within build budget) */
  maxCount?: number;
}

interface LitePartTuningEntry {
  shortHint: string;
  maxCount?: number;
  override?: PartTuningOverride;
}

const LITE_PART_TUNING_ENTRIES: Record<LitePartKind, LitePartTuningEntry> = {
  cockpit: {
    shortHint: "Precious pilot core — keep it safe!",
    maxCount: 1,
    override: {
      label: "Core",
      physics: { mass: 2.2, friction: 0.55, restitution: 0.15 },
    },
  },
  cube: {
    shortHint: "Light 3D chassis block — build cages, towers, axles",
    override: {
      label: "Frame",
      physics: { mass: 0.85, friction: 0.5 },
      ship: { defaultColor: "#E2E8F0", defaultMaterial: "matte" },
    },
  },
  wedge: {
    shortHint: "Heavy sloped plow — lowers CG & deflects hits",
    override: {
      label: "Armor",
      physics: { mass: 2.1, friction: 0.4, restitution: 0.12 },
      ship: { defaultColor: "#475569", defaultMaterial: "metallic" },
    },
  },
  wheel: {
    shortHint: "Powered grip wheel — wide base stops tipping",
    override: {
      ship: { defaultColor: "#1E293B", defaultMaterial: "matte" },
    },
  },
  wing: {
    shortHint: "Aero foil — generates 3D lift & lets you bank/glide",
    override: {
      physics: { mass: 0.55, friction: 0.35, restitution: 0.12 },
      ship: { defaultColor: "#38BDF8" },
    },
  },
  pontoon: {
    shortHint: "Buoyant pontoon — floats in water & stabilizes hulls",
    override: {
      physics: { friction: 0.28 },
      ship: { defaultColor: "#FACC15", defaultMaterial: "glossy" },
    },
  },
  thruster: {
    shortHint: "3D rocket — pushes opposite the nozzle (back=go, bottom=lift)",
    override: {
      physics: { mass: 0.9, friction: 0.45, restitution: 0.15 },
      ship: { defaultColor: "#F97316", defaultMaterial: "glossy" },
    },
  },
  bumper: {
    shortHint: "Bouncy shock pad — cushions drops & impacts",
    override: {
      physics: { mass: 0.7, friction: 0.35, restitution: 0.88 },
      ship: { defaultColor: "#EC4899", defaultMaterial: "glossy" },
    },
  },
};

export const WORKSHOP_TRIALS_PART_TUNING = createPartTuningPreset(
  Object.fromEntries(
    LITE_PART_KINDS.flatMap((kind) => {
      const override = LITE_PART_TUNING_ENTRIES[kind].override;
      return override ? [[kind, override]] : [];
    })
  )
);

const buildLitePartSpec = (kind: LitePartKind): LitePartSpec => {
  const def = WORKSHOP_TRIALS_PART_TUNING.get(kind);
  const entry = LITE_PART_TUNING_ENTRIES[kind];
  return {
    kind,
    label: def.label,
    shortHint: entry.shortHint,
    color: def.ship?.defaultColor ?? "#E2E8F0",
    material: def.ship?.defaultMaterial ?? "matte",
    mass: def.physics.mass,
    friction: def.physics.friction,
    restitution: def.physics.restitution,
    ...(def.ship?.isCore ? { isCore: true } : {}),
    ...(entry.maxCount !== undefined ? { maxCount: entry.maxCount } : {}),
  };
};

export const LITE_PART_SPECS: Record<LitePartKind, LitePartSpec> = {
  cockpit: buildLitePartSpec("cockpit"),
  cube: buildLitePartSpec("cube"),
  wedge: buildLitePartSpec("wedge"),
  wheel: buildLitePartSpec("wheel"),
  wing: buildLitePartSpec("wing"),
  pontoon: buildLitePartSpec("pontoon"),
  thruster: buildLitePartSpec("thruster"),
  bumper: buildLitePartSpec("bumper"),
};

export const LITE_PLACEABLE_PARTS: readonly LitePartKind[] = [
  "cube",
  "wedge",
  "wheel",
  "wing",
  "pontoon",
  "thruster",
  "bumper",
];

export const LITE_MAX_PARTS = 28;

/** Shared thruster force constants (Newtons) used by both diagnostics and Rapier sim */
export const THRUSTER_BASE_FORCE = 45;
export const THRUSTER_BOOST_FORCE = 68;

export interface TrialUpdraftZone {
  center: Position;
  radius: number;
  height: number;
  lift: number;
}

export interface TrialHoop {
  id: string;
  position: Position;
  radius: number;
}

export interface TrialEnvironment {
  /** Vertical gravity acceleration in m/s² (negative = downward, e.g. -9.8 Earth, -4.5 Moon, -16 Heavy) */
  gravity: number;
  /** 3D wind velocity vector in m/s (e.g. [9, 0, 0] = strong crosswind blowing +X) */
  wind: Position;
  /** Atmospheric air density multiplier (0.1 = Vacuum/Mars, 1.0 = Earth, 2.6 = Thick/Parachute) */
  airDensity: number;
  /** Arena surface friction (0.12 = Ice, 0.65 = Standard, 0.95 = High-Grip) */
  surfaceFriction: number;
  /** Optional water plane elevation Y (null/undefined = dry course) */
  waterLevel?: number | null;
  /** Optional water current velocity [vx, 0, vz] when waterLevel is active */
  waterCurrent?: Position;
  /** Optional vertical thermal updraft columns */
  updrafts?: readonly TrialUpdraftZone[];
}

export const GRAVITY_PRESETS = [
  { id: "moon", label: "Moon 0.4g", value: -4.5 },
  { id: "earth", label: "Earth 1g", value: -10.5 },
  { id: "heavy", label: "Heavy 1.5g", value: -16.0 },
] as const;

export const WIND_PRESETS = [
  { id: "calm", label: "Calm", value: [0, 0, 0] as Position },
  { id: "breeze", label: "Crosswind", value: [8.5, 0, 0] as Position },
  { id: "gale", label: "Gale +X", value: [16, 0, 0] as Position },
  { id: "headwind", label: "Headwind", value: [0, 0, 12] as Position },
] as const;

export const AIR_PRESETS = [
  { id: "thin", label: "Thin Air", value: 0.15 },
  { id: "normal", label: "Normal Air", value: 1.0 },
  { id: "thick", label: "Thick Air", value: 2.8 },
] as const;

export const GRIP_PRESETS = [
  { id: "ice", label: "Icy Deck", value: 0.1 },
  { id: "normal", label: "Standard", value: 0.65 },
  { id: "sticky", label: "High Grip", value: 0.98 },
] as const;

export interface LiteBuildBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export const LITE_BUILD_BOUNDS: LiteBuildBounds = {
  minX: -3,
  maxX: 3,
  minY: 0,
  maxY: 4,
  minZ: -3,
  maxZ: 3,
};

export interface LiteSocket {
  id: string;
  position: Position;
  hostPartId: string;
  normal: readonly [number, number, number];
  autoRotation: QuarterTurn;
  mirrorPosition?: Position;
  mirrorRotation?: QuarterTurn;
}

const CARDINAL_NORMALS: readonly (readonly [number, number, number])[] = [
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, -1],
  [0, 0, 1],
  [1, 0, 0],
  [-1, 0, 0],
];

const isWithinBounds = (pos: Position, bounds: LiteBuildBounds): boolean =>
  pos[0] >= bounds.minX &&
  pos[0] <= bounds.maxX &&
  pos[1] >= bounds.minY &&
  pos[1] <= bounds.maxY &&
  pos[2] >= bounds.minZ &&
  pos[2] <= bounds.maxZ;

/**
 * Compute an intuitive 3D orientation when snapping `kind` onto a host face
 * whose outward normal is `normal`.
 *
 * - `thruster`: local +Z exhaust nozzle points ALONG `normal`, so thrust pushes
 *   INTO the contraption (-normal). Back face -> forward thrust; bottom -> lift.
 * - `wedge`: local +X is the slope lip. It points along `normal`
 *   (front = plow, side = fender, top = roof).
 * - `wheel`: keeps axle along X so all wheels roll forward (-Z). Hubs
 *   reach the host; the wheel does not yaw to face it. Face sockets are
 *   the side and the underside. Wheel wells (out and down, including
 *   corners) are added beside those.
 */
export const getLiteAutoRotation = (
  kind: LitePartKind,
  normal: readonly [number, number, number]
): QuarterTurn => {
  const [nx, ny, nz] = normal;

  if (kind === "thruster") {
    if (nz === 1) return [0, 0, 0]; // exhaust +Z -> thrust forward (-Z)
    if (nz === -1) return [0, 2, 0]; // exhaust -Z -> retro brake (+Z)
    if (nx === 1) return [0, 1, 0]; // exhaust +X -> thrust -X
    if (nx === -1) return [0, 3, 0]; // exhaust -X -> thrust +X
    if (ny === -1) return [1, 0, 0]; // exhaust -Y -> upward lift (+Y)
    if (ny === 1) return [3, 0, 0]; // exhaust +Y -> downforce (-Y)
    return DEFAULT_ROTATION;
  }

  if (kind === "wedge") {
    if (nx === 1) return [0, 0, 0]; // right fender, lip +X
    if (nx === -1) return [0, 2, 0]; // left fender, lip -X
    if (nz === 1) return [0, 3, 0]; // rear slope
    if (nz === -1) return [0, 1, 0]; // front plow, lip -Z
    if (ny === 1) return [0, 0, 1]; // roof, lip +Y
    if (ny === -1) return [0, 0, 3]; // belly skid, lip -Y
    return DEFAULT_ROTATION;
  }

  if (kind === "bumper") {
    // Bumper pad faces local +Y; rotate so the shock pad always points outward along `normal`
    if (ny === 1) return [0, 0, 0]; // top pad
    if (ny === -1) return [2, 0, 0]; // bottom landing pad
    if (nz === -1) return [3, 0, 0]; // front ramming bumper
    if (nz === 1) return [1, 0, 0]; // rear bumper
    if (nx === 1) return [0, 0, 3]; // right fender bumper
    if (nx === -1) return [0, 0, 1]; // left fender bumper
    return DEFAULT_ROTATION;
  }

  return DEFAULT_ROTATION;
};

/**
 * Enforces physical attachment grammar so functional parts only snap onto
 * orientations that make mechanical sense (e.g. wheels/floats on sides/bottom,
 * wings extending out left/right, armor as plows/skirts/roofs).
 */
const isValidLiteMountNormal = (
  kind: LitePartKind,
  normal: readonly [number, number, number]
): boolean => {
  const [nx, ny] = normal;
  if (kind === "wheel") {
    // Flush mounts only. Diagonal wells are emitted separately.
    return ny === -1 || nx !== 0;
  }
  if (kind === "wing") {
    return nx !== 0;
  }
  if (kind === "pontoon") {
    return ny === -1 || nx !== 0;
  }
  if (kind === "wedge") {
    return ny !== -1;
  }
  return true;
};

/**
 * Returns the world-space thrust direction vector for a thruster part.
 * Local thruster exhaust is +Z, so thrust pushes along local -Z.
 */
export const getThrusterForceDirection = (
  rotation: QuarterTurn
): [number, number, number] => rotateVectorByQuarterTurn([0, 0, -1], rotation);

/**
 * Generate all open 3D magnetic sockets around the current contraption.
 */
export const getLiteSockets = (
  parts: Record<string, Part>,
  candidateKind: LitePartKind,
  mirrorX: boolean,
  bounds: LiteBuildBounds = LITE_BUILD_BOUNDS
): LiteSocket[] => {
  const topology = buildAssemblyTopology(parts);
  const socketsByCoord = new Map<string, LiteSocket>();
  let maxPartY = -Infinity;
  for (const part of Object.values(parts)) {
    if (part.position[1] > maxPartY) maxPartY = part.position[1];
  }
  const canLiftContraption = maxPartY < bounds.maxY;
  // A wheel well hangs one cell below the chassis. On a ground-level body that
  // cell is under the build floor; wheels may use it when the contraption has
  // headroom to lift, and snapping normalizes the build back onto `minY`.
  const allowsCell = (pos: Position): boolean => {
    if (isWithinBounds(pos, bounds)) return true;
    return (
      candidateKind === "wheel" &&
      canLiftContraption &&
      pos[1] === bounds.minY - 1 &&
      pos[0] >= bounds.minX &&
      pos[0] <= bounds.maxX &&
      pos[2] >= bounds.minZ &&
      pos[2] <= bounds.maxZ
    );
  };

  for (const [hostId, hostPart] of Object.entries(parts)) {
    // Don't allow building out of the exhaust end of a thruster or spinning wheel treads
    if (!canPartHostAttachments(hostPart.kind)) {
      continue;
    }

    for (const normal of CARDINAL_NORMALS) {
      if (!isValidLiteMountNormal(candidateKind, normal)) continue;
      const targetPos: Position = [
        hostPart.position[0] + normal[0],
        hostPart.position[1] + normal[1],
        hostPart.position[2] + normal[2],
      ];

      if (!allowsCell(targetPos)) continue;
      const key = coordKey(targetPos);
      if (topology.partAt(targetPos) !== undefined) continue;
      const existingFace = socketsByCoord.get(key);
      if (existingFace) {
        if (candidateKind !== "wheel") continue;
        const prevHost = parts[existingFace.hostPartId];
        const prevScore = prevHost ? wheelMountScore(prevHost.position, targetPos) : null;
        const nextScore = wheelMountScore(hostPart.position, targetPos);
        if (prevScore === null || nextScore === null || nextScore <= prevScore) continue;
      }

      const autoRotation = getLiteAutoRotation(candidateKind, normal);
      const mirrored = mirrorX ? topology.openMirrorPosition(targetPos) : undefined;
      const mirrorPosition = mirrored && allowsCell(mirrored) ? mirrored : undefined;
      let mirrorRotation: QuarterTurn | undefined;
      if (mirrorPosition) {
        const mirroredNormal: [number, number, number] = [-normal[0], normal[1], normal[2]];
        mirrorRotation =
          candidateKind === "thruster" || candidateKind === "wedge" || candidateKind === "bumper"
            ? getLiteAutoRotation(candidateKind, mirroredNormal)
            : mirrorQuarterTurnX(autoRotation);
      }

      socketsByCoord.set(key, {
        id: key,
        position: targetPos,
        hostPartId: hostId,
        normal,
        autoRotation,
        mirrorPosition,
        mirrorRotation,
      });
    }
  }

  if (candidateKind === "wheel") {
    for (const well of getWheelWellCandidates(parts, topology, allowsCell)) {
      const wellKey = coordKey(well.position);
      const existing = socketsByCoord.get(wellKey);
      if (existing) {
        const prevHost = parts[existing.hostPartId];
        const prevScore = prevHost ? wheelMountScore(prevHost.position, well.position) : null;
        if (prevScore === null || well.score <= prevScore) continue;
      }
      const mirrored = mirrorX ? topology.openMirrorPosition(well.position) : undefined;
      const mirrorPosition = mirrored && allowsCell(mirrored) ? mirrored : undefined;
      socketsByCoord.set(wellKey, {
        id: wellKey,
        position: well.position,
        hostPartId: well.hostPartId,
        normal: well.normal,
        autoRotation: DEFAULT_ROTATION,
        mirrorPosition,
        mirrorRotation: mirrorPosition ? DEFAULT_ROTATION : undefined,
      });
    }
  }

  return Array.from(socketsByCoord.values());
};

/**
 * Shifts all parts upward when any part sits below `floorY` (e.g. after
 * snapping a wheel into a ground-level under-body well), keeping coordinates
 * within `[floorY..maxY]`.
 */
export const normalizePartsToFloor = (
  parts: Record<string, Part>,
  floorY = LITE_BUILD_BOUNDS.minY
): Record<string, Part> => {
  let lowest = Infinity;
  for (const part of Object.values(parts)) {
    if (part.position[1] < lowest) lowest = part.position[1];
  }
  if (!Number.isFinite(lowest) || lowest >= floorY) return parts;
  const shiftY = floorY - lowest;
  return Object.fromEntries(
    Object.entries(parts).map(([id, part]) => [
      id,
      {
        ...part,
        position: [part.position[0], part.position[1] + shiftY, part.position[2]] as Position,
      },
    ])
  );
};

/**
 * Remove a part and prune any parts that become disconnected from the Core.
 */
export const removeLitePartAndPrune = (
  parts: Record<string, Part>,
  partId: string
): Record<string, Part> => {
  const target = parts[partId];
  if (!target || target.kind === "cockpit") return parts;

  const remaining: Record<string, Part> = {};
  for (const [id, part] of Object.entries(parts)) {
    if (id !== partId) remaining[id] = part;
  }

  const coreEntry = Object.entries(remaining).find(([, part]) => part.kind === "cockpit");
  if (!coreEntry) return remaining;

  const attached = buildAssemblyTopology(remaining).connectedTo(coreEntry[0], "faces");
  return Object.fromEntries(Array.from(attached, (id) => [id, remaining[id]!]));
};

export interface ContraptionDiagnostics {
  partCount: number;
  totalMass: number;
  centerOfMass: Position;
  minY: number;
  maxY: number;
  widthX: number;
  lengthZ: number;
  heightY: number;
  /** Projected 3D silhouette areas (in grid cells) for real wind & aero drag */
  areaX: number;
  areaY: number;
  areaZ: number;
  wheelCount: number;
  thrusterCount: number;
  forwardThrustCount: number;
  liftThrustCount: number;
  /** Lift Thrust-to-Weight Ratio against current gravity (>1.0 can hover/climb!) */
  liftTwr: number;
  armorCount: number;
  bumperCount: number;
  /** 0..1 stability rating based on wheelbase vs CG height */
  stability: number;
  tip: string;
}

export const analyzeContraption = (
  parts: Record<string, Part>,
  env?: Partial<TrialEnvironment>
): ContraptionDiagnostics => {
  const gravityMag = Math.abs(env?.gravity ?? -10.5);
  const list = Object.values(parts);
  if (list.length === 0) {
    return {
      partCount: 0,
      totalMass: 0,
      centerOfMass: [0, 0, 0],
      minY: 0,
      maxY: 0,
      widthX: 1,
      lengthZ: 1,
      heightY: 1,
      areaX: 1,
      areaY: 1,
      areaZ: 1,
      wheelCount: 0,
      thrusterCount: 0,
      forwardThrustCount: 0,
      liftThrustCount: 0,
      liftTwr: 0,
      armorCount: 0,
      bumperCount: 0,
      stability: 1,
      tip: "Add parts around the Core",
    };
  }

  let totalMass = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  let wheelCount = 0;
  let thrusterCount = 0;
  let forwardThrustCount = 0;
  let liftThrustCount = 0;
  let armorCount = 0;
  let bumperCount = 0;

  // Projected 3D silhouettes (unique cell projections onto YZ, XZ, XY planes)
  const projX = new Set<string>();
  const projY = new Set<string>();
  const projZ = new Set<string>();

  for (const part of list) {
    const spec =
      LITE_PART_SPECS[part.kind as LitePartKind] ?? LITE_PART_SPECS.cube;
    const m = spec.mass;
    totalMass += m;
    cx += part.position[0] * m;
    cy += part.position[1] * m;
    cz += part.position[2] * m;

    const [px, py, pz] = part.position;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
    if (pz < minZ) minZ = pz;
    if (pz > maxZ) maxZ = pz;

    projX.add(`${py},${pz}`);
    projY.add(`${px},${pz}`);
    projZ.add(`${px},${py}`);

    if (part.kind === "wheel") wheelCount++;
    if (part.kind === "wedge") armorCount++;
    if (part.kind === "bumper") bumperCount++;
    if (part.kind === "thruster") {
      thrusterCount++;
      const dir = getThrusterForceDirection(part.rotation);
      if (dir[2] < -0.5) forwardThrustCount++;
      if (dir[1] > 0.5) liftThrustCount++;
    }
  }

  const centerOfMass: Position = [
    Number((cx / totalMass).toFixed(2)),
    Number((cy / totalMass).toFixed(2)),
    Number((cz / totalMass).toFixed(2)),
  ];

  const widthX = maxX - minX + 1;
  const heightY = maxY - minY + 1;
  const lengthZ = maxZ - minZ + 1;
  const cgAboveBase = Math.max(0.25, centerOfMass[1] - minY + 0.5);
  const footprint = Math.min(widthX, lengthZ);
  const stability = Math.max(
    0,
    Math.min(1, footprint / (cgAboveBase * 1.4))
  );

  const weightN = Math.max(0.1, totalMass * gravityMag);
  const liftTwr = Number(
    ((liftThrustCount * THRUSTER_BASE_FORCE) / weightN).toFixed(2)
  );

  let tip = "Balanced & ready — hit GO!";
  if (Math.abs(centerOfMass[0]) > 0.45) {
    tip = "Lopsided weight — balance left & right";
  } else if (liftThrustCount > 0 && liftTwr >= 1.05) {
    tip = `Hover-capable! Lift ${liftTwr}× weight`;
  } else if (stability < 0.55) {
    tip = "Top-heavy — widen the base or add low Armor";
  } else if (wheelCount === 0 && thrusterCount === 0 && bumperCount === 0) {
    tip = "Static block — add Wheels, Thrusters, or Bumpers";
  }

  return {
    partCount: list.length,
    totalMass: Number(totalMass.toFixed(1)),
    centerOfMass,
    minY,
    maxY,
    widthX,
    lengthZ,
    heightY,
    areaX: Math.max(1, projX.size),
    areaY: Math.max(1, projY.size),
    areaZ: Math.max(1, projZ.size),
    wheelCount,
    thrusterCount,
    forwardThrustCount,
    liftThrustCount,
    liftTwr,
    armorCount,
    bumperCount,
    stability: Number(stability.toFixed(2)),
    tip,
  };
};

// ── 3D Physics Stages ───────────────────────────────────────────────────────

export type ProvingTrialId =
  | "battle_bots"
  | "sky_hoops"
  | "harbor_crossing"
  | "windmill_gauntlet"
  | "orbital_pad"
  | "canyon_jump"
  | "wrecking_ball"
  | "egg_drop"
  | "boulder_push";

export interface ProvingTrialDefinition {
  id: ProvingTrialId;
  name: string;
  tagline: string;
  goalText: string;
  hintText: string;
  durationSec: number;
  /** World spawn position for the bottom of the contraption */
  spawnPosition: Position;
  /** Default camera position in Build Mode (Focus Pad) */
  buildCameraPos: Position;
  /** Wide overview camera position for Scout Course mode */
  scoutCameraPos?: Position;
  /** Target lookAt point for Scout Course mode */
  scoutTargetPos?: Position;
  /** Optional 3D sky hoops/waypoints to fly through */
  hoops?: readonly TrialHoop[];
  /** Default environmental conditions for this course */
  environment: TrialEnvironment;
  /** Default starter blueprint */
  starterParts: () => Record<string, Part>;
}

const makePart = (
  kind: LitePartKind,
  position: Position,
  rotation: QuarterTurn = DEFAULT_ROTATION
): Part => {
  const spec = LITE_PART_SPECS[kind];
  return {
    kind,
    position,
    rotation,
    color: spec.color,
    material: spec.material,
    layer: DEFAULT_LAYER_ID,
  };
};

export const createBlankCoreParts = (): Record<string, Part> => ({
  core: makePart("cockpit", [0, 0, 0]),
});

export const createSpaceflightStarterParts = (): Record<string, Part> => ({
  core: makePart("cockpit", [0, 0, 0]),
  nose: makePart("wedge", [0, 0, -1], [0, 1, 0]),
  tail: makePart("cube", [0, 0, 1]),
  wingLeft: makePart("wing", [-1, 0, 0], [0, 0, 2]),
  wingRight: makePart("wing", [1, 0, 0]),
  engine: makePart("thruster", [0, 0, 2]),
});

export const createTrialStarterParts = (
  trialId: ProvingTrialId
): Record<string, Part> => {
  switch (trialId) {
    case "battle_bots":
      // Fast ramming BattleBot with front wedge plow, outward side bumpers, 4 wheels & rear thruster
      return {
        core: makePart("cockpit", [0, 1, 0]),
        f_front: makePart("cube", [0, 1, -1]),
        plow_c: makePart("wedge", [0, 1, -2], [0, 1, 0]),
        bmp_l: makePart("bumper", [-1, 1, 0], [0, 0, 1]),
        bmp_r: makePart("bumper", [1, 1, 0], [0, 0, 3]),
        f_back: makePart("cube", [0, 1, 1]),
        w_fl: makePart("wheel", [-1, 0, -1]),
        w_fr: makePart("wheel", [1, 0, -1]),
        w_bl: makePart("wheel", [-1, 0, 1]),
        w_br: makePart("wheel", [1, 0, 1]),
        t_back: makePart("thruster", [0, 1, 2], [0, 0, 0]),
      };

    case "sky_hoops":
      // Sleek starter glider with wings, tail fin & rear thruster — tune wings/balance to bank through 3D hoops!
      return {
        core: makePart("cockpit", [0, 1, 0]),
        nose: makePart("wedge", [0, 1, -1], [0, 1, 0]),
        tail: makePart("cube", [0, 1, 1]),
        wing_l1: makePart("wing", [-1, 1, 0]),
        wing_l2: makePart("wing", [-2, 1, 0]),
        wing_r1: makePart("wing", [1, 1, 0]),
        wing_r2: makePart("wing", [2, 1, 0]),
        thruster_back: makePart("thruster", [0, 1, 2], [0, 0, 0]),
        wheel_f: makePart("wheel", [0, 0, -1]),
        wheel_b: makePart("wheel", [0, 0, 1]),
      };

    case "harbor_crossing":
      // Amphibious catamaran starter with twin floats, rear thruster & front wheels to climb the island ramp!
      return {
        core: makePart("cockpit", [0, 1, 0]),
        deck_l: makePart("cube", [-1, 1, 0]),
        deck_r: makePart("cube", [1, 1, 0]),
        float_fl: makePart("pontoon", [-1, 0, -1]),
        float_fr: makePart("pontoon", [1, 0, -1]),
        float_bl: makePart("pontoon", [-1, 0, 1]),
        float_br: makePart("pontoon", [1, 0, 1]),
        thruster_c: makePart("thruster", [0, 1, 1], [0, 0, 0]),
      };

    case "windmill_gauntlet":
      // Armored runner with low wide wheelbase & wedge plow to dodge/shove past spinning windmills
      return {
        core: makePart("cockpit", [0, 1, 0]),
        f_front: makePart("cube", [0, 1, -1]),
        plow_c: makePart("wedge", [0, 1, -2], [0, 1, 0]),
        f_back: makePart("cube", [0, 1, 1]),
        w_fl: makePart("wheel", [-1, 0, -1]),
        w_fr: makePart("wheel", [1, 0, -1]),
        w_bl: makePart("wheel", [-1, 0, 1]),
        w_br: makePart("wheel", [1, 0, 1]),
        t_back: makePart("thruster", [0, 1, 2], [0, 0, 0]),
      };

    case "orbital_pad":
      // Balanced 3D lunar lander with symmetric bottom lift thrusters & bumper landing pads
      return {
        core: makePart("cockpit", [0, 2, 0]),
        strut_l: makePart("cube", [-1, 2, 0]),
        strut_r: makePart("cube", [1, 2, 0]),
        lift_l: makePart("thruster", [-1, 1, 0], [1, 0, 0]),
        lift_r: makePart("thruster", [1, 1, 0], [1, 0, 0]),
        leg_l: makePart("bumper", [-2, 1, 0], [2, 0, 0]),
        leg_r: makePart("bumper", [2, 1, 0], [2, 0, 0]),
      };

    case "canyon_jump":
      // Simple starter buggy with 4 wheels + 1 frame — needs thrusters or balance to clear the gap!
      return {
        core: makePart("cockpit", [0, 1, 0]),
        f_front: makePart("cube", [0, 1, -1]),
        f_back: makePart("cube", [0, 1, 1]),
        w_fl: makePart("wheel", [-1, 0, -1]),
        w_fr: makePart("wheel", [1, 0, -1]),
        w_bl: makePart("wheel", [-1, 0, 1]),
        w_br: makePart("wheel", [1, 0, 1]),
        t_back: makePart("thruster", [0, 1, 2], [0, 0, 0]),
      };

    case "wrecking_ball":
      // Bare core on a narrow base — immediately shows why you need a wide armored brace!
      return {
        core: makePart("cockpit", [0, 1, 0]),
        base_c: makePart("cube", [0, 0, 0]),
        armor_l: makePart("wedge", [-1, 0, 0], [0, 2, 0]),
        armor_r: makePart("wedge", [1, 0, 0], [0, 0, 0]),
      };

    case "egg_drop":
      // Core with 4 corner bumpers underneath — ready to drop 12m, tweakable with more cage or lift thrusters!
      return {
        core: makePart("cockpit", [0, 1, 0]),
        frame_l: makePart("cube", [-1, 1, 0]),
        frame_r: makePart("cube", [1, 1, 0]),
        bmp_l: makePart("bumper", [-1, 0, 0]),
        bmp_r: makePart("bumper", [1, 0, 0]),
      };

    case "boulder_push":
      // Compact pusher with front wedge plow & rear thruster
      return {
        core: makePart("cockpit", [0, 1, 0]),
        f_front: makePart("cube", [0, 1, -1]),
        plow_c: makePart("wedge", [0, 1, -2], [0, 1, 0]),
        plow_l: makePart("wedge", [-1, 1, -2], [0, 1, 0]),
        plow_r: makePart("wedge", [1, 1, -2], [0, 1, 0]),
        w_fl: makePart("wheel", [-1, 0, -1]),
        w_fr: makePart("wheel", [1, 0, -1]),
        w_bl: makePart("wheel", [-1, 0, 1]),
        w_br: makePart("wheel", [1, 0, 1]),
        f_back: makePart("cube", [0, 1, 1]),
        t_back: makePart("thruster", [0, 1, 2], [0, 0, 0]),
      };
  }
};

export const PROVING_TRIALS: readonly ProvingTrialDefinition[] = [
  {
    id: "battle_bots",
    name: "BattleBots Arena",
    tagline: "Build a ramming BattleBot and shove the AI rival out of the 3D sumo ring!",
    goalText: "Knock the Rival Bot off the arena edge (WASD drive/steer, Space ram boost)",
    hintText: "Front Armor wedges scoop & flip rivals, side Bumpers deflect hits, wide Wheels boost grip!",
    durationSec: 28,
    spawnPosition: [0, 0.8, 6.0],
    buildCameraPos: [7.5, 5.8, 13.5],
    scoutCameraPos: [18, 15, 16],
    scoutTargetPos: [0, 1.0, 0],
    environment: {
      gravity: -11.5,
      wind: [0, 0, 0],
      airDensity: 1.0,
      surfaceFriction: 0.72,
    },
    starterParts: () => createTrialStarterParts("battle_bots"),
  },
  {
    id: "sky_hoops",
    name: "Sky Hoops",
    tagline: "Glide & bank a 3D aircraft through staggered sky rings & thermal updrafts",
    goalText: "Fly through all 3 Sky Hoops (use A/D to bank, W/S to pitch, Space to boost)",
    hintText: "Wings create real lift from airspeed — balance Wings + Thrusters and ride the cyan thermal!",
    durationSec: 22,
    spawnPosition: [0, 8.6, 12],
    buildCameraPos: [7.5, 13.5, 20.5],
    scoutCameraPos: [26, 22, 10],
    scoutTargetPos: [1, 9, -14],
    hoops: [
      { id: "hoop_1", position: [0, 9.5, -8], radius: 4.2 },
      { id: "hoop_2", position: [4.2, 11.2, -26], radius: 4.2 },
      { id: "hoop_3", position: [-1.8, 10.2, -44], radius: 4.4 },
    ],
    environment: {
      gravity: -9.5,
      wind: [1.2, 0, 0],
      airDensity: 1.25,
      surfaceFriction: 0.45,
      updrafts: [{ center: [2.5, 6, -17], radius: 4.8, height: 16, lift: 11 }],
    },
    starterParts: () => createTrialStarterParts("sky_hoops"),
  },
  {
    id: "harbor_crossing",
    name: "Harbor Crossing",
    tagline: "Cross a live water channel with cross-current & climb the island ramp",
    goalText: "Float across the harbor and reach the green island beacon (A/D steer, Space boost)",
    hintText: "Floats give buoyancy & wide outriggers stop capsizing; add Wheels to climb the island ramp!",
    durationSec: 22,
    spawnPosition: [0, 1.4, 12],
    buildCameraPos: [7.5, 6.2, 20.5],
    scoutCameraPos: [24, 18, 6],
    scoutTargetPos: [0, 1.5, -5],
    environment: {
      gravity: -10.5,
      wind: [1.0, 0, 0],
      airDensity: 1.0,
      surfaceFriction: 0.65,
      waterLevel: 0.0,
      waterCurrent: [1.2, 0, 0],
    },
    starterParts: () => createTrialStarterParts("harbor_crossing"),
  },
  {
    id: "windmill_gauntlet",
    name: "Windmill Gauntlet",
    tagline: "Weave past giant spinning 3D windmills & a crosswind ramp to the goal",
    goalText: "Pass both spinning windmills and reach the green finish pad (A/D steer, Space boost)",
    hintText: "Wide low Wheelbase + front Armor plow shrugs off windmill glances; steer around the blades!",
    durationSec: 20,
    spawnPosition: [0, 0.8, 14],
    buildCameraPos: [7.5, 5.8, 22.5],
    scoutCameraPos: [24, 17, 6],
    scoutTargetPos: [0, 2.5, -6],
    environment: {
      gravity: -10.8,
      wind: [2.8, 0, 0],
      airDensity: 1.0,
      surfaceFriction: 0.65,
    },
    starterParts: () => createTrialStarterParts("windmill_gauntlet"),
  },
  {
    id: "orbital_pad",
    name: "3D Rocket Pad",
    tagline: "Fly a balanced low-G lander through a sky gate onto an elevated floating pad",
    goalText: "Pass the sky gate and land softly on the elevated green pad (WASD tilt, Space thrust)",
    hintText: "Mount bottom Thrusters for lift, rear Thrusters for travel, and Bumpers as landing legs!",
    durationSec: 22,
    spawnPosition: [0, 0.8, 8],
    buildCameraPos: [7.5, 6.0, 16.5],
    scoutCameraPos: [24, 18, 8],
    scoutTargetPos: [3, 7, -8],
    hoops: [{ id: "gate_1", position: [3.5, 10.5, -6], radius: 3.6 }],
    environment: {
      gravity: -4.6,
      wind: [0, 0, 0],
      airDensity: 0.2,
      surfaceFriction: 0.75,
    },
    starterParts: () => createTrialStarterParts("orbital_pad"),
  },
  {
    id: "canyon_jump",
    name: "Canyon Jump",
    tagline: "Launch off the 3D ramp through a live crosswind",
    goalText: "Reach the green mesa across the gap",
    hintText: "Crosswind pushes tall builds sideways — stay low & add rear Thrusters!",
    durationSec: 12,
    spawnPosition: [0, 0.6, 8],
    buildCameraPos: [7.5, 5.5, 16.5],
    scoutCameraPos: [22, 15, 6],
    scoutTargetPos: [0, 1, -8],
    environment: {
      gravity: -10.5,
      wind: [8.5, 0, 0],
      airDensity: 1.0,
      surfaceFriction: 0.65,
    },
    starterParts: () => createTrialStarterParts("canyon_jump"),
  },
  {
    id: "wrecking_ball",
    name: "Wrecking Ball",
    tagline: "Hold an icy deck against a swinging steel pendulum",
    goalText: "Stay on the platform for 9 seconds",
    hintText: "Icy deck = low grip! Add heavy low Armor or top downforce Thrusters.",
    durationSec: 9,
    spawnPosition: [0, 0.6, 0],
    buildCameraPos: [7.5, 5.5, 8.5],
    environment: {
      gravity: -10.5,
      wind: [0, 0, 0],
      airDensity: 1.0,
      surfaceFriction: 0.25,
    },
    starterParts: () => createTrialStarterParts("wrecking_ball"),
  },
  {
    id: "egg_drop",
    name: "16m Drop Test",
    tagline: "Drop from 16m in thin air & protect the Core",
    goalText: "Keep Core off the ground & settle upright",
    hintText: "Thin air = fast fall! Add bottom retro-Thrusters or a wide Bumper cage (or switch to Thick Air to parachute!).",
    durationSec: 10,
    spawnPosition: [0, 16, 0],
    buildCameraPos: [7.5, 5.5, 8.5],
    environment: {
      gravity: -9.8,
      wind: [0, 0, 0],
      airDensity: 0.25,
      surfaceFriction: 0.7,
    },
    starterParts: () => createTrialStarterParts("egg_drop"),
  },
  {
    id: "boulder_push",
    name: "Boulder Shove",
    tagline: "Shove a heavy boulder off a high-gravity arena",
    goalText: "Push the boulder off the arena edge",
    hintText: "Heavy gravity boosts traction — build a wide Armor plow + rear Thrusters!",
    durationSec: 12,
    spawnPosition: [0, 0.6, 5.5],
    buildCameraPos: [7.5, 5.5, 8.5],
    environment: {
      gravity: -14.5,
      wind: [0, 0, 0],
      airDensity: 1.0,
      surfaceFriction: 0.75,
    },
    starterParts: () => createTrialStarterParts("boulder_push"),
  },
];

export const getProvingTrial = (
  id: ProvingTrialId
): ProvingTrialDefinition =>
  PROVING_TRIALS.find((t) => t.id === id) ?? PROVING_TRIALS[0]!;
