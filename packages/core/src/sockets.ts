import { z } from "zod";
import { coordKey, FACE_DIRECTIONS } from "./math";
import { resolveSolid } from "./proportion";
import {
  DEFAULT_ROTATION,
  getPartDefinition,
  mirrorQuarterTurnX,
  rotateVectorByQuarterTurn,
  type PartPort,
  type QuarterTurn,
  type ShipPartKind,
} from "./parts";
import {
  DEFAULT_LAYER_ID,
  DEFAULT_LAYER_NAME,
  PartSchema,
  PositionSchema,
  QuaternionSchema,
  SCENE_SCHEMA_VERSION,
  WORLD_PRESETS,
  type Assembly,
  type Part,
  type Position,
  type SceneState,
} from "./schema";

export interface WorldPort {
  partId: string;
  port: PartPort;
  worldNormal: [number, number, number];
  /** Face center: solid center + outward normal × half-extent. */
  surface: Position;
  /**
   * Center of a same-extent twin sitting flush on this face.
   * Unit bricks still land at `center + normal`.
   */
  targetPos: Position;
}

export interface OpenSocket {
  /** World grid coordinate where the candidate part would be placed */
  position: Position;
  /** ID of the existing part owning the mated port */
  hostPartId: string;
  /** Outward normal from the host part toward `position` */
  hostNormal: [number, number, number];
  /** Auto-oriented QuarterTurn so the candidate part mates cleanly */
  autoRotation: QuarterTurn;
  /** True when the socket sits on the primary y = 0 ship deck */
  isDeck: boolean;
}

export type PlacementStatus = "valid" | "warning" | "invalid";

export interface SocketPlacementResult {
  position: Position;
  rotation: QuarterTurn;
  status: PlacementStatus;
  warnings: string[];
  mirrorPosition?: Position;
  mirrorRotation?: QuarterTurn;
}

export interface ShipWarning {
  code:
    | "no_core"
    | "no_thrust"
    | "detached_parts"
    | "exhaust_blocked"
    | "muzzle_blocked"
    | "off_center_thrust";
  message: string;
  partIds?: string[];
}

export interface ShipDiagnostics {
  hasCore: boolean;
  coreId: string | null;
  partCount: number;
  attachedIds: string[];
  detachedIds: string[];
  blockedExhaustIds: string[];
  blockedMuzzleIds: string[];
  totalMass: number;
  /** Net forward (-Z) thrust from attached unobstructed thrusters + core */
  totalThrust: number;
  /** Steering authority from core, gyros, and wings */
  totalTurnTorque: number;
  /** Number of unobstructed forward-facing blasters */
  totalFirepower: number;
  totalHp: number;
  budgetUsed: number;
  centerOfMass: Position;
  /**
   * Signed yaw torque imbalance caused by off-center forward thrusters.
   * Negative = pulls left (-X), Positive = pulls right (+X), ~0 = balanced.
   */
  thrustImbalance: number;
  warnings: ShipWarning[];
  readiness: "ready" | "warning" | "invalid";
}

const FALLBACK_STRUCTURAL_PORTS: readonly PartPort[] = [
  { id: "front", normal: [0, 0, -1], kind: "structural", accepts: ["structural", "mount"] },
  { id: "back", normal: [0, 0, 1], kind: "structural", accepts: ["structural", "mount"] },
  { id: "right", normal: [1, 0, 0], kind: "structural", accepts: ["structural", "mount"] },
  { id: "left", normal: [-1, 0, 0], kind: "structural", accepts: ["structural", "mount"] },
  { id: "top", normal: [0, 1, 0], kind: "structural", accepts: ["structural", "mount"] },
  { id: "bottom", normal: [0, -1, 0], kind: "structural", accepts: ["structural", "mount"] },
];

export const getPartPorts = (kind: string): readonly PartPort[] => {
  const def = getPartDefinition(kind);
  return def.ports ?? FALLBACK_STRUCTURAL_PORTS;
};

export const canPortsMate = (a: PartPort, b: PartPort): boolean =>
  Boolean(a.accepts?.includes(b.kind) && b.accepts?.includes(a.kind));

const halfExtentAlongNormal = (
  halfExtents: readonly [number, number, number],
  normal: readonly [number, number, number]
): number =>
  Math.abs(normal[0]) * halfExtents[0] +
  Math.abs(normal[1]) * halfExtents[1] +
  Math.abs(normal[2]) * halfExtents[2];

const MATE_EPS = 1e-4;

const pointsNear = (
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): boolean =>
  Math.abs(a[0] - b[0]) <= MATE_EPS &&
  Math.abs(a[1] - b[1]) <= MATE_EPS &&
  Math.abs(a[2] - b[2]) <= MATE_EPS;

export const getWorldPortsForPart = (
  partId: string,
  part: Pick<Part, "kind" | "position" | "rotation" | "scale">
): WorldPort[] => {
  const ports = getPartPorts(part.kind);
  const solid = resolveSolid(part);
  return ports.map((port) => {
    const worldNormal = rotateVectorByQuarterTurn(port.normal, part.rotation);
    const half = halfExtentAlongNormal(solid.halfExtents, worldNormal);
    const surface: Position = [
      solid.center[0] + worldNormal[0] * half,
      solid.center[1] + worldNormal[1] * half,
      solid.center[2] + worldNormal[2] * half,
    ];
    return {
      partId,
      port,
      worldNormal,
      surface,
      targetPos: [
        surface[0] + worldNormal[0] * half,
        surface[1] + worldNormal[1] * half,
        surface[2] + worldNormal[2] * half,
      ],
    };
  });
};

const CANDIDATE_ROTATIONS: readonly QuarterTurn[] = [
  [0, 0, 0],
  [0, 1, 0],
  [0, 2, 0],
  [0, 3, 0],
  [0, 0, 2],
  [1, 0, 0],
  [3, 0, 0],
  [0, 0, 1],
  [0, 0, 3],
];

const normalsOpposite = (
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): boolean => a[0] === -b[0] && a[1] === -b[1] && a[2] === -b[2];

const STRUCTURAL_PORT_KINDS = new Set<PartPort["kind"]>(["structural", "mount", "axle", "pin"]);

const portsFlushMate = (a: WorldPort, b: WorldPort): boolean =>
  STRUCTURAL_PORT_KINDS.has(a.port.kind) &&
  STRUCTURAL_PORT_KINDS.has(b.port.kind) &&
  normalsOpposite(a.worldNormal, b.worldNormal) &&
  canPortsMate(a.port, b.port) &&
  pointsNear(a.surface, b.surface);

export type AssemblyAttachment = "ports" | "faces";

type TopologyPart = Pick<Part, "kind" | "position" | "rotation" | "scale">;

export interface AssemblyMate {
  partId: string;
  portId: string;
  neighborId: string;
  neighborPortId: string;
}

/** Derived relationships for socket builds on the unit grid. */
export function buildAssemblyTopology(parts: Readonly<Record<string, TopologyPart>>) {
  const byPosition = new Map(Object.entries(parts).map(([id, part]) => [
    coordKey(part.position), id,
  ]));
  const portsById = new Map<string, readonly WorldPort[]>();
  const mateCache = new Map<string, readonly AssemblyMate[]>();

  function partAt(position: Position) {
    return byPosition.get(coordKey(position));
  }

  function neighbor(partId: string, direction: Position, distance = 1) {
    const position = Object.hasOwn(parts, partId) ? parts[partId]?.position : undefined;
    if (!position) return undefined;
    return partAt([
      position[0] + direction[0] * distance,
      position[1] + direction[1] * distance,
      position[2] + direction[2] * distance,
    ]);
  }

  function worldPorts(partId: string): readonly WorldPort[] {
    const cached = portsById.get(partId);
    if (cached) return cached;
    const part = Object.hasOwn(parts, partId) ? parts[partId] : undefined;
    if (!part) return [];
    const ports = getWorldPortsForPart(partId, part);
    portsById.set(partId, ports);
    return ports;
  }

  function mates(partId: string): readonly AssemblyMate[] {
    const cached = mateCache.get(partId);
    if (cached) return cached;
    const result: AssemblyMate[] = [];
    const seen = new Set<string>();
    const mine = worldPorts(partId);
    for (const otherId of Object.keys(parts)) {
      if (otherId === partId) continue;
      for (const wp of mine) {
        for (const np of worldPorts(otherId)) {
          if (!portsFlushMate(wp, np)) continue;
          const key = `${wp.port.id}:${otherId}:${np.port.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          result.push({
            partId,
            portId: wp.port.id,
            neighborId: otherId,
            neighborPortId: np.port.id,
          });
        }
      }
    }
    mateCache.set(partId, result);
    return result;
  }

  function connectedTo(partId: string, attachment: AssemblyAttachment = "ports") {
    const connected = new Set<string>();
    if (!Object.hasOwn(parts, partId)) return connected;
    connected.add(partId);
    for (const id of connected) {
      if (attachment === "ports") {
        for (const mate of mates(id)) connected.add(mate.neighborId);
      } else {
        for (const direction of FACE_DIRECTIONS) {
          const neighborId = neighbor(id, direction);
          if (neighborId !== undefined) connected.add(neighborId);
        }
      }
    }
    // Wheels hung in a diagonal well are held by a suspension strut rather than
    // a face-to-face mate. A wheel never hosts another part, so one pass suffices.
    for (const [id, part] of Object.entries(parts)) {
      if (part.kind !== "wheel" || connected.has(id)) continue;
      const hostId = findWheelSuspensionHost(parts, id);
      if (hostId && connected.has(hostId)) connected.add(id);
    }
    return connected;
  }

  function openMirrorPosition(position: Position): Position | undefined {
    if (position[0] === 0) return undefined;
    const mirrored: Position = [-position[0], position[1], position[2]];
    return partAt(mirrored) === undefined ? mirrored : undefined;
  }

  return { partAt, neighbor, mates, connectedTo, worldPorts, openMirrorPosition };
}

/**
 * Where a forward-rolling wheel may hang. Offset is wheel position minus
 * the chassis cell. The axle stays on X.
 *
 * - Beside `(±1, 0, 0)`: a straight hub into the side of the block.
 * - Under `(0, -1, 0)`: a vertical strut, wheel in the block's shadow.
 * - Well `(±1, -1, 0)` and corner `(±1, -1, ±1)`: one step out and one
 *   step down. This is the Boulder Shove stance — body up, wheels low and
 *   wide. The corner wells on a single raised block are those four wheel
 *   cells, so they can be placed without a side rail. A nearer rail wins
 *   the strut when one is added.
 *
 * Not mounts: above the body, straight ahead or behind (plow and thruster
 * lanes), or a same-height diagonal that neither supports the body nor
 * meets an axle.
 */
export const WHEEL_MOUNT_OFFSETS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, -1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, -1, -1],
  [1, -1, 1],
  [-1, -1, -1],
  [-1, -1, 1],
];

const WHEEL_MOUNT_KEYS = new Set(WHEEL_MOUNT_OFFSETS.map(([x, y, z]) => `${x},${y},${z}`));

/** Higher is a closer, more upright hang. `null` when the cells are not a wheel mount. */
export const wheelMountScore = (
  host: readonly [number, number, number],
  wheel: readonly [number, number, number]
): number | null => {
  const dx = wheel[0] - host[0];
  const dy = wheel[1] - host[1];
  const dz = wheel[2] - host[2];
  if (!WHEEL_MOUNT_KEYS.has(`${dx},${dy},${dz}`)) return null;
  const manhattan = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
  return (4 - manhattan) * 5 + -dy * 4;
};

/** True when a part can host structural or wheel-suspension attachments. */
export const canPartHostAttachments = (kind: string): boolean =>
  kind !== "wheel" && kind !== "thruster" && kind !== "booster_xl";

/**
 * Chassis cell a wheel at `position` would hang from. Face contact outranks a
 * diagonal well, and a host above the wheel outranks one beside it.
 */
export const findWheelSuspensionHostAt = (
  parts: Readonly<Record<string, Pick<Part, "kind" | "position">>>,
  position: Position,
  excludeId?: string
): string | undefined => {
  let bestId: string | undefined;
  let bestScore = -Infinity;
  for (const [id, part] of Object.entries(parts)) {
    if (id === excludeId || !canPartHostAttachments(part.kind)) continue;
    const score = wheelMountScore(part.position, position);
    if (score === null || score <= bestScore) continue;
    bestScore = score;
    bestId = id;
  }
  return bestId;
};

/**
 * Chassis cell an existing wheel is hung from. Face contact outranks a diagonal
 * well, and a host above the wheel outranks one beside it.
 */
export const findWheelSuspensionHost = (
  parts: Readonly<Record<string, Pick<Part, "kind" | "position">>>,
  wheelId: string
): string | undefined => {
  const wheel = parts[wheelId];
  if (!wheel || wheel.kind !== "wheel") return undefined;
  return findWheelSuspensionHostAt(parts, wheel.position, wheelId);
};

export interface WheelWellCandidate {
  position: Position;
  hostPartId: string;
  normal: [number, number, number];
  score: number;
}

/**
 * Computes open diagonal wheel-well cells around `parts`, deduplicated by cell
 * using `wheelMountScore` so the closest/most-upright chassis host wins.
 */
export const getWheelWellCandidates = (
  parts: Readonly<Record<string, Pick<Part, "kind" | "position">>>,
  topology: Pick<ReturnType<typeof buildAssemblyTopology>, "partAt">,
  allowsCell?: (pos: Position) => boolean
): WheelWellCandidate[] => {
  const byCoord = new Map<string, WheelWellCandidate>();

  for (const [hostId, host] of Object.entries(parts)) {
    if (!canPartHostAttachments(host.kind)) continue;
    for (const offset of WHEEL_MOUNT_OFFSETS) {
      const manhattan = Math.abs(offset[0]) + Math.abs(offset[1]) + Math.abs(offset[2]);
      if (manhattan <= 1) continue;
      const targetPos: Position = [
        host.position[0] + offset[0],
        host.position[1] + offset[1],
        host.position[2] + offset[2],
      ];
      if (allowsCell && !allowsCell(targetPos)) continue;
      if (topology.partAt(targetPos) !== undefined) continue;
      const score = wheelMountScore(host.position, targetPos);
      if (score === null) continue;
      const key = coordKey(targetPos);
      const existing = byCoord.get(key);
      if (existing && score <= existing.score) continue;
      const length = Math.hypot(offset[0], offset[1], offset[2]);
      byCoord.set(key, {
        position: targetPos,
        hostPartId: hostId,
        normal: [offset[0] / length, offset[1] / length, offset[2] / length],
        score,
      });
    }
  }

  return Array.from(byCoord.values());
};

const hasMatingPortAtRotation = (
  candidateKind: string,
  rotation: QuarterTurn,
  hostPort: PartPort,
  hostNormal: readonly [number, number, number]
): boolean => {
  const candidatePorts = getPartPorts(candidateKind);
  for (const cp of candidatePorts) {
    if (!canPortsMate(hostPort, cp)) continue;
    const wn = rotateVectorByQuarterTurn(cp.normal, rotation);
    if (normalsOpposite(wn, hostNormal)) {
      return true;
    }
  }
  return false;
};

/**
 * Computes the most intuitive auto-orientation QuarterTurn for attaching
 * `candidateKind` onto a host port with outward normal `hostNormal`.
 */
export const computeBestSocketRotation = (
  candidateKind: string,
  hostPort: PartPort,
  hostNormal: readonly [number, number, number],
  preferredRotation?: QuarterTurn | null
): QuarterTurn | null => {
  if (
    preferredRotation &&
    hasMatingPortAtRotation(candidateKind, preferredRotation, hostPort, hostNormal)
  ) {
    return [...preferredRotation];
  }

  // Wing special-case: keep swept trailing edge facing aft (+Z) on both left & right mounts
  if (candidateKind === "wing") {
    if (hostNormal[0] > 0) return [0, 0, 0];
    if (hostNormal[0] < 0) return [0, 0, 2];
  }

  // Wheels roll forward: keep the axle on X and let a hub port meet the host.
  if (candidateKind === "wheel") {
    const axle: QuarterTurn = [0, 0, 0];
    if (hasMatingPortAtRotation(candidateKind, axle, hostPort, hostNormal)) return axle;
  }

  // Shield and forward-mounted mechanical/creature faces are local -Z. Point outward.
  if (
    candidateKind === "shield" ||
    candidateKind === "sawblade" ||
    candidateKind === "flipper_arm" ||
    candidateKind === "drill_cone" ||
    candidateKind === "eye" ||
    candidateKind === "fang"
  ) {
    const facing: QuarterTurn | null =
      hostNormal[1] > 0 ? [1, 0, 0]
      : hostNormal[1] < 0 ? [3, 0, 0]
      : hostNormal[2] < 0 ? [0, 0, 0]
      : hostNormal[0] > 0 ? [0, 3, 0]
      : hostNormal[0] < 0 ? [0, 1, 0]
      : hostNormal[2] > 0 ? [0, 2, 0]
      : null;
    if (facing && hasMatingPortAtRotation(candidateKind, facing, hostPort, hostNormal)) {
      return facing;
    }
  }

  for (const rot of CANDIDATE_ROTATIONS) {
    if (hasMatingPortAtRotation(candidateKind, rot, hostPort, hostNormal)) {
      return [...rot];
    }
  }
  return null;
};

/**
 * Lists all open, valid snap sockets in the current scene for a given part kind.
 * Deduplicates by target cell coordinate, prioritizing main-deck horizontal mounts.
 */
export const getOpenSockets = (
  parts: Record<string, Pick<Part, "kind" | "position" | "rotation">>,
  candidateKind: string
): OpenSocket[] => {
  const topology = buildAssemblyTopology(parts);
  const byTarget = new Map<string, OpenSocket>();

  for (const partId of Object.keys(parts)) {
    for (const wp of topology.worldPorts(partId)) {
      if (!wp.port.accepts || wp.port.accepts.length === 0) continue;
      const key = coordKey(wp.targetPos);
      if (topology.partAt(wp.targetPos) !== undefined) continue;

      const autoRotation = computeBestSocketRotation(
        candidateKind,
        wp.port,
        wp.worldNormal
      );
      if (!autoRotation) continue;

      const isHorizontal = wp.worldNormal[1] === 0;
      const existing = byTarget.get(key);
      if (!existing || (isHorizontal && existing.hostNormal[1] !== 0)) {
        byTarget.set(key, {
          position: wp.targetPos,
          hostPartId: partId,
          hostNormal: wp.worldNormal,
          autoRotation,
          isDeck: wp.targetPos[1] === 0,
        });
      }
    }
  }

  // Diagonal wheel wells are not face ports. Offer them beside the port sockets,
  // and keep a face mount when both claim the same cell.
  if (candidateKind === "wheel") {
    for (const well of getWheelWellCandidates(parts, topology)) {
      const key = coordKey(well.position);
      const existing = byTarget.get(key);
      if (existing) {
        const prev = parts[existing.hostPartId];
        const prevScore = prev ? wheelMountScore(prev.position, well.position) : null;
        if (prevScore === null || well.score <= prevScore) continue;
      }
      byTarget.set(key, {
        position: well.position,
        hostPartId: well.hostPartId,
        hostNormal: well.normal,
        autoRotation: [0, 0, 0],
        isDeck: well.position[1] === 0,
      });
    }
  }

  return Array.from(byTarget.values());
};

/**
 * Evaluates placing `candidateKind` at `targetPos` (with optional Mirror X)
 * and returns instant green / amber / red feedback before the user clicks.
 */
export const evaluateSocketPlacement = (
  parts: Record<string, Part>,
  candidateKind: string,
  targetPos: Position,
  rotation: QuarterTurn,
  mirrorX = false
): SocketPlacementResult => {
  const topology = buildAssemblyTopology(parts);
  if (topology.partAt(targetPos) !== undefined) {
    return {
      position: targetPos,
      rotation,
      status: "invalid",
      warnings: ["Space is already occupied"],
    };
  }

  // Check if at least one adjacent part has a valid mating port
  let mated = false;
  const candidatePorts = getWorldPortsForPart("__preview__", {
    kind: candidateKind,
    position: targetPos,
    rotation,
  });

  for (const otherId of Object.keys(parts)) {
    for (const np of topology.worldPorts(otherId)) {
      for (const cp of candidatePorts) {
        if (portsFlushMate(cp, np)) {
          mated = true;
          break;
        }
      }
      if (mated) break;
    }
    if (mated) break;
  }

  if (!mated && candidateKind === "wheel") {
    mated = findWheelSuspensionHostAt(parts, targetPos) !== undefined;
  }

  if (!mated) {
    return {
      position: targetPos,
      rotation,
      status: "invalid",
      warnings: ["Must snap to an open structural port"],
    };
  }

  // Build hypothetical ship with the placed part (+ mirror twin if enabled)
  const nextParts: Record<string, Part> = {
    ...parts,
    __preview__: {
      position: targetPos,
      rotation,
      kind: candidateKind,
      color: "#FFFFFF",
      layer: DEFAULT_LAYER_ID,
      material: "matte",
    },
  };

  const mirrorPosition = mirrorX ? topology.openMirrorPosition(targetPos) : undefined;
  let mirrorRotation: QuarterTurn | undefined;
  if (mirrorPosition) {
    mirrorRotation = candidateKind === "wing"
      ? [rotation[0], rotation[1], (rotation[2] + 2) % 4] as QuarterTurn
      : mirrorQuarterTurnX(rotation);
    nextParts.__preview_mirror__ = {
      ...nextParts.__preview__!,
      position: mirrorPosition,
      rotation: mirrorRotation,
    };
  }

  const diag = analyzeShip(nextParts);
  const warnings: string[] = [];

  if (
    diag.blockedExhaustIds.includes("__preview__") ||
    diag.blockedExhaustIds.includes("__preview_mirror__")
  ) {
    warnings.push("Thruster exhaust is blocked!");
  } else if (diag.blockedExhaustIds.length > 0) {
    warnings.push("Blocks an existing thruster exhaust!");
  }

  if (
    diag.blockedMuzzleIds.includes("__preview__") ||
    diag.blockedMuzzleIds.includes("__preview_mirror__")
  ) {
    warnings.push("Blaster line of fire is blocked!");
  } else if (diag.blockedMuzzleIds.length > 0) {
    warnings.push("Blocks an existing blaster!");
  }

  if (Math.abs(diag.thrustImbalance) > 0.65) {
    warnings.push(
      diag.thrustImbalance > 0
        ? "Off-center thrust — ship will pull left"
        : "Off-center thrust — ship will pull right"
    );
  }

  return {
    position: targetPos,
    rotation,
    status: warnings.length > 0 ? "warning" : "valid",
    warnings,
    mirrorPosition,
    mirrorRotation,
  };
};

/**
 * Pure structural & flight diagnostics for a ship built from `@blocks/core` Parts.
 * Used both live in the Shipyard HUD and on every impact in Stage 2 Flight!
 */
export const analyzeShip = (
  parts: Readonly<Record<string, TopologyPart>>,
  attachment: AssemblyAttachment = "ports"
): ShipDiagnostics => {
  const entries = Object.entries(parts);
  const topology = buildAssemblyTopology(parts);
  const coreId = entries.find(([, part]) => getPartDefinition(part.kind).ship?.isCore)?.[0] ?? null;
  const attachedSet = coreId ? topology.connectedTo(coreId, attachment) : new Set<string>();

  const attachedIds: string[] = [];
  const detachedIds: string[] = [];
  for (const [id] of entries) {
    if (attachedSet.has(id)) {
      attachedIds.push(id);
    } else {
      detachedIds.push(id);
    }
  }

  // Clearance checks for exhausts & muzzles on attached parts
  const blockedExhaustSet = new Set<string>();
  const blockedMuzzleSet = new Set<string>();

  for (const id of attachedIds) {
    const ports = topology.worldPorts(id);
    for (const wp of ports) {
      if (wp.port.kind === "exhaust") {
        // Check 2 cells behind the nozzle for unobstructed thrust
        for (let step = 1; step <= 2; step++) {
          const checkPos: Position = [
            wp.targetPos[0] + wp.worldNormal[0] * (step - 1),
            wp.targetPos[1] + wp.worldNormal[1] * (step - 1),
            wp.targetPos[2] + wp.worldNormal[2] * (step - 1),
          ];
          if (topology.partAt(checkPos) !== undefined) {
            blockedExhaustSet.add(id);
            break;
          }
        }
      } else if (wp.port.kind === "muzzle") {
        // Check 8 cells in front of the muzzle so you don't shoot your own hull
        for (let step = 1; step <= 8; step++) {
          const checkPos: Position = [
            wp.targetPos[0] + wp.worldNormal[0] * (step - 1),
            wp.targetPos[1] + wp.worldNormal[1] * (step - 1),
            wp.targetPos[2] + wp.worldNormal[2] * (step - 1),
          ];
          if (topology.partAt(checkPos) !== undefined) {
            blockedMuzzleSet.add(id);
            break;
          }
        }
      }
    }
  }

  // Compute physical & combat stats across attached parts
  let totalMass = 0;
  let weightedX = 0;
  let weightedY = 0;
  let weightedZ = 0;
  let totalThrust = 0;
  let totalTurnTorque = 0;
  let totalFirepower = 0;
  let totalHp = 0;
  let budgetUsed = 0;

  const activeThrusters: Array<{ x: number; thrust: number }> = [];

  for (const id of attachedIds) {
    const part = parts[id];
    if (!part) continue;
    const def = getPartDefinition(part.kind);
    const mass = def.physics.mass;
    totalMass += mass;
    weightedX += part.position[0] * mass;
    weightedY += part.position[1] * mass;
    weightedZ += part.position[2] * mass;

    totalHp += def.ship?.hp ?? 1;
    totalTurnTorque += def.ship?.turnTorque ?? 0;
    budgetUsed += def.budgetCost ?? 1;

    if (def.ship?.thrust && !blockedExhaustSet.has(id)) {
      // Forward thrust direction is local -Z rotated into world space
      const thrustDir = rotateVectorByQuarterTurn([0, 0, -1], part.rotation);
      const forwardComponent = Math.max(0, -thrustDir[2]);
      const effectiveThrust = def.ship.thrust * forwardComponent;
      totalThrust += effectiveThrust;
      if (effectiveThrust > 0 && !def.ship.isCore) {
        activeThrusters.push({ x: part.position[0], thrust: effectiveThrust });
      }
    }

    if (def.ship?.firepower && !blockedMuzzleSet.has(id)) {
      totalFirepower += def.ship.firepower;
    }
  }

  const centerOfMass: Position =
    totalMass > 0
      ? [weightedX / totalMass, weightedY / totalMass, weightedZ / totalMass]
      : [0, 0, 0];

  // Torque around Y: a thruster at +X pushing toward -Z induces counter-clockwise (left) yaw
  let thrustImbalance = 0;
  for (const t of activeThrusters) {
    thrustImbalance += (t.x - centerOfMass[0]) * (t.thrust / 10);
  }

  const warnings: ShipWarning[] = [];
  if (!coreId) {
    warnings.push({
      code: "no_core",
      message: "Ship needs a Cockpit Core to fly",
    });
  }
  if (detachedIds.length > 0) {
    warnings.push({
      code: "detached_parts",
      message: `${detachedIds.length} part${detachedIds.length > 1 ? "s" : ""} disconnected from Cockpit`,
      partIds: detachedIds,
    });
  }
  if (blockedExhaustSet.size > 0) {
    warnings.push({
      code: "exhaust_blocked",
      message: "Thruster exhaust is blocked by hull",
      partIds: Array.from(blockedExhaustSet),
    });
  }
  if (blockedMuzzleSet.size > 0) {
    warnings.push({
      code: "muzzle_blocked",
      message: "Blaster line of fire is blocked",
      partIds: Array.from(blockedMuzzleSet),
    });
  }
  if (totalThrust <= 4) {
    warnings.push({
      code: "no_thrust",
      message: "Add a Thruster on the back for boost!",
    });
  }
  if (Math.abs(thrustImbalance) > 0.65) {
    warnings.push({
      code: "off_center_thrust",
      message:
        thrustImbalance > 0
          ? "Off-center thrust — ship pulls left"
          : "Off-center thrust — ship pulls right",
    });
  }

  const readiness: ShipDiagnostics["readiness"] = !coreId
    ? "invalid"
    : warnings.length > 0
      ? "warning"
      : "ready";

  return {
    hasCore: Boolean(coreId),
    coreId,
    partCount: entries.length,
    attachedIds,
    detachedIds,
    blockedExhaustIds: Array.from(blockedExhaustSet),
    blockedMuzzleIds: Array.from(blockedMuzzleSet),
    totalMass,
    totalThrust,
    totalTurnTorque,
    totalFirepower,
    totalHp,
    budgetUsed,
    centerOfMass,
    thrustImbalance,
    warnings,
    readiness,
  };
};

/** Alias for `analyzeShip` used by the Physics Coach & diagnostics pipeline. */
export const analyzeShipDiagnostics = analyzeShip;

// ── Live Salvage & Mid-Fight Socket Matching ──────────────────────────────────

export const SalvagePickupSchema = z.object({
  id: z.string().min(1),
  part: PartSchema,
  position: PositionSchema,
  quaternion: QuaternionSchema.default([0, 0, 0, 1]),
  velocity: PositionSchema.default([0, 0, 0]),
  sourceAssemblyId: z.string().nullable().default(null),
  ownerId: z.string().nullable().default(null),
  /** Epoch ms before which `ownerId` cannot re-absorb their own sheared part */
  ownerPickupCooldownUntil: z.number().finite().default(0),
  spawnedAt: z.number().finite(),
  cause: z
    .enum(["impact", "damage", "loss_of_support", "scrap_pile", "boss_shed"])
    .default("damage"),
});

export type SalvagePickup = z.infer<typeof SalvagePickupSchema>;

export interface SalvageSocketMatch {
  socket: OpenSocket;
  /** Composite ranking score (higher = preferred snap target) */
  score: number;
  /** True when neither the candidate nor any existing part has a blocked exhaust/muzzle */
  hasClearance: boolean;
}

const hasDirectionalClearance = (
  parts: Readonly<Record<string, TopologyPart>>,
  candidateKind: string,
  socket: OpenSocket
): boolean => {
  const nextParts: Record<string, TopologyPart> = {
    ...parts,
    __salvage_candidate__: {
      kind: candidateKind,
      position: socket.position,
      rotation: socket.autoRotation,
    },
  };
  const topology = buildAssemblyTopology(nextParts);

  for (const id of Object.keys(nextParts)) {
    for (const wp of topology.worldPorts(id)) {
      if (wp.port.kind === "exhaust") {
        for (let step = 1; step <= 2; step += 1) {
          const checkPos: Position = [
            wp.targetPos[0] + wp.worldNormal[0] * (step - 1),
            wp.targetPos[1] + wp.worldNormal[1] * (step - 1),
            wp.targetPos[2] + wp.worldNormal[2] * (step - 1),
          ];
          if (topology.partAt(checkPos) !== undefined) {
            return false;
          }
        }
      } else if (wp.port.kind === "muzzle") {
        for (let step = 1; step <= 8; step += 1) {
          const checkPos: Position = [
            wp.targetPos[0] + wp.worldNormal[0] * (step - 1),
            wp.targetPos[1] + wp.worldNormal[1] * (step - 1),
            wp.targetPos[2] + wp.worldNormal[2] * (step - 1),
          ];
          if (topology.partAt(checkPos) !== undefined) {
            return false;
          }
        }
      }
    }
  }

  return true;
};

/**
 * Selects the best compatible open socket on an `Assembly` (or flat `parts` map)
 * for magnetically snapping a loose salvage `part` approaching from `approachDir`
 * (in assembly-local space, pointing from the assembly toward the salvage pickup).
 *
 * Balances:
 *  1. Compatible `PartPort` mating (via `getOpenSockets`)
 *  2. Unobstructed exhaust & muzzle clearance
 *  3. Alignment with `approachDir` (so parts snap naturally onto the side facing the pickup)
 *  4. Structural cohesion (compact distance from core & deck preference)
 */
export const findBestSalvageSocket = (
  assembly: Pick<Assembly, "parts"> | Readonly<Record<string, TopologyPart>>,
  part: Pick<Part, "kind">,
  approachDir?: Position
): SalvageSocketMatch | null => {
  const parts: Record<string, TopologyPart> =
    "parts" in assembly &&
    assembly.parts &&
    typeof assembly.parts === "object" &&
    !("kind" in assembly.parts)
      ? (assembly.parts as Record<string, TopologyPart>)
      : (assembly as Record<string, TopologyPart>);

  const openSockets = getOpenSockets(parts, part.kind);
  if (openSockets.length === 0) return null;

  let dirX = 0;
  let dirY = 0;
  let dirZ = 0;
  let hasApproach = false;
  if (approachDir) {
    const len = Math.hypot(approachDir[0], approachDir[1], approachDir[2]);
    if (len > 1e-4) {
      dirX = approachDir[0] / len;
      dirY = approachDir[1] / len;
      dirZ = approachDir[2] / len;
      hasApproach = true;
    }
  }

  let best: SalvageSocketMatch | null = null;

  for (const socket of openSockets) {
    const hasClearance = hasDirectionalClearance(parts, part.kind, socket);
    let score = hasClearance ? 50 : 0;

    if (hasApproach) {
      const posLen = Math.hypot(
        socket.position[0],
        socket.position[1],
        socket.position[2]
      );
      const posDot =
        posLen > 1e-4
          ? (socket.position[0] * dirX +
              socket.position[1] * dirY +
              socket.position[2] * dirZ) /
            posLen
          : 0;
      const normalDot =
        socket.hostNormal[0] * dirX +
        socket.hostNormal[1] * dirY +
        socket.hostNormal[2] * dirZ;
      score += posDot * 22 + normalDot * 14;
    }

    if (socket.isDeck) {
      score += 4;
    }

    // Slight preference for tighter builds near core so assemblies stay cohesive
    const distFromOrigin = Math.hypot(
      socket.position[0],
      socket.position[1],
      socket.position[2]
    );
    score -= distFromOrigin * 1.5;

    if (!best || score > best.score) {
      best = { socket, score, hasClearance };
    }
  }

  return best;
};

// ── Starter Ship Blueprints ───────────────────────────────────────────────────

export type ShipBlueprintId = "core" | "dart" | "gunship";

export interface ShipBlueprintPart {
  kind: ShipPartKind;
  position: Position;
  rotation?: QuarterTurn;
  color?: string;
}

export interface ShipBlueprint {
  id: ShipBlueprintId;
  label: string;
  tagline: string;
  parts: readonly ShipBlueprintPart[];
}

export const SHIP_BLUEPRINTS: readonly ShipBlueprint[] = [
  {
    id: "core",
    label: "Core Only",
    tagline: "Blank cockpit — snap your own ship",
    parts: [{ kind: "cockpit", position: [0, 0, 0] }],
  },
  {
    id: "dart",
    label: "Star Dart",
    tagline: "Fast nimble twin-thruster scout",
    parts: [
      { kind: "cockpit", position: [0, 0, 0] },
      { kind: "blaster", position: [0, 0, -1] },
      { kind: "hull", position: [0, 0, 1] },
      { kind: "wing", position: [1, 0, 0], rotation: [0, 0, 0] },
      { kind: "wing", position: [-1, 0, 0], rotation: [0, 0, 2] },
      { kind: "thruster", position: [1, 0, 1] },
      { kind: "thruster", position: [-1, 0, 1] },
    ],
  },
  {
    id: "gunship",
    label: "Vanguard",
    tagline: "Shielded twin-blaster cruiser",
    parts: [
      { kind: "cockpit", position: [0, 0, 0] },
      { kind: "shield", position: [0, 0, -1] },
      { kind: "hull", position: [0, 0, 1] },
      { kind: "gyro", position: [0, 0, 2] },
      { kind: "hull", position: [1, 0, 0] },
      { kind: "hull", position: [-1, 0, 0] },
      { kind: "blaster", position: [1, 0, -1] },
      { kind: "blaster", position: [-1, 0, -1] },
      { kind: "wing", position: [2, 0, 0], rotation: [0, 0, 0] },
      { kind: "wing", position: [-2, 0, 0], rotation: [0, 0, 2] },
      { kind: "thruster", position: [1, 0, 1] },
      { kind: "thruster", position: [-1, 0, 1] },
      { kind: "thruster", position: [0, 0, 3] },
    ],
  },
];

export const createShipSceneFromBlueprint = (
  blueprintId: ShipBlueprintId = "core"
): SceneState => {
  const bp =
    SHIP_BLUEPRINTS.find((b) => b.id === blueprintId) ?? SHIP_BLUEPRINTS[0]!;
  const parts: Record<string, Part> = {};

  bp.parts.forEach((item, idx) => {
    const def = getPartDefinition(item.kind);
    parts[`ship_${idx + 1}`] = {
      position: [...item.position],
      rotation: item.rotation ? [...item.rotation] : [...DEFAULT_ROTATION],
      kind: item.kind,
      color: item.color ?? def.ship?.defaultColor ?? "#CBD5E1",
      layer: DEFAULT_LAYER_ID,
      material: def.ship?.defaultMaterial ?? "matte",
    };
  });

  return {
    version: SCENE_SCHEMA_VERSION,
    bounds: WORLD_PRESETS.workshop.bounds,
    parts,
    assemblies: {},
    layers: {
      [DEFAULT_LAYER_ID]: {
        name: DEFAULT_LAYER_NAME,
        visible: true,
      },
    },
    layerOrder: [DEFAULT_LAYER_ID],
  };
};
