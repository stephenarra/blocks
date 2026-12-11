import { applyCommand } from "../commands";
import type { TrialEnvironment } from "../environment";
import { coordKey } from "../math";
import { getPartDefinition } from "../parts";
import {
  analyzeContraption,
  type ContraptionDiagnostics,
} from "./provingGround";
import {
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  type Command,
  type Part,
  type Position,
} from "../schema";
import {
  analyzeShipDiagnostics,
  type ShipDiagnostics,
} from "../sockets";

/**
 * Lightweight failure & flight telemetry captured by `Simulation` during a trial run.
 */
export interface TrialFailureTelemetry {
  firstDetachedPartId: string | null;
  firstDetachedPartKind: string | null;
  /** Peak pitch angular velocity / torque proxy (rad/s or Nm) */
  peakPitchTorque: number;
  /** +1 = nose pitching up / backflipping, -1 = nose diving, 0 = level */
  dominantPitchDir: -1 | 0 | 1;
  /** Peak roll angular velocity / torque proxy */
  peakRollTorque: number;
  /** +1 = rolling right, -1 = rolling left, 0 = level */
  dominantRollDir: -1 | 0 | 1;
  /** Average active thruster Y minus CoM Y (> 0 pushes nose down; < 0 pitches nose up) */
  comThrustMisalignmentY: number;
  /** Average active thruster X minus CoM X (causes yaw pull) */
  comThrustMisalignmentX: number;
  /** Peak aerodynamic / crosswind drag force experienced (N) */
  peakWindDrag: number;
  peakImpactG: number;
  maxForwardDistance: number;
  maxLateralDrift: number;
  outcome: "running" | "won" | "failed";
  outcomeReason: string | null;
}

export interface PhysicsCoachPatch {
  id: string;
  title: string;
  reason: string;
  highlightPartIds: string[];
  commands: Command[];
}

export interface PhysicsCoachReport {
  headline: string;
  summary: string;
  offendingPartIds: string[];
  patches: PhysicsCoachPatch[];
  shipDiagnostics: ShipDiagnostics;
  contraptionDiagnostics: ContraptionDiagnostics;
}

export interface AnalyzePhysicsCoachOptions {
  telemetry?: Partial<TrialFailureTelemetry> | null;
  environment?: TrialEnvironment;
  layer?: string;
}

const isThrusterKind = (kind: string) =>
  kind === "thruster" || kind === "booster_xl";

/**
 * Pure closed-loop Physics Coach engine.
 * Combines live `Simulation` failure telemetry with `analyzeShipDiagnostics()` and
 * `analyzeContraption()` to generate 2–3 concrete, clickable `@blocks/core` `Command` patches.
 */
export const analyzePhysicsCoach = (
  parts: Readonly<Record<string, Part>>,
  options: AnalyzePhysicsCoachOptions = {}
): PhysicsCoachReport => {
  const layer = options.layer ?? DEFAULT_LAYER_ID;
  const telemetry = options.telemetry ?? null;
  const shipDiag = analyzeShipDiagnostics(parts, "faces");
  const contraptionDiag = analyzeContraption(parts, options.environment);

  const entries = Object.entries(parts);
  const occupied = new Set(entries.map(([, p]) => coordKey(p.position)));

  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  let minZ = 0;
  let maxZ = 0;
  let initialized = false;

  for (const [, p] of entries) {
    if (!initialized) {
      minX = maxX = p.position[0];
      minY = maxY = p.position[1];
      minZ = maxZ = p.position[2];
      initialized = true;
    } else {
      if (p.position[0] < minX) minX = p.position[0];
      if (p.position[0] > maxX) maxX = p.position[0];
      if (p.position[1] < minY) minY = p.position[1];
      if (p.position[1] > maxY) maxY = p.position[1];
      if (p.position[2] < minZ) minZ = p.position[2];
      if (p.position[2] > maxZ) maxZ = p.position[2];
    }
  }

  const thrusters = entries.filter(([, p]) => isThrusterKind(p.kind));
  const wheels = entries.filter(([, p]) => p.kind === "wheel");
  const offendingSet = new Set<string>();
  const patches: PhysicsCoachPatch[] = [];
  const usedPatchIds = new Set<string>();

  const addPatch = (patch: PhysicsCoachPatch) => {
    if (usedPatchIds.has(patch.id) || patch.commands.length === 0) return;
    usedPatchIds.add(patch.id);
    for (const pid of patch.highlightPartIds) offendingSet.add(pid);
    patches.push(patch);
  };

  // 1. Blocked thruster exhaust -> move or clear obstructing part
  if (shipDiag.blockedExhaustIds.length > 0) {
    const blockedId = shipDiag.blockedExhaustIds[0]!;
    const thruster = parts[blockedId];
    if (thruster) {
      const behindPos: Position = [
        thruster.position[0],
        thruster.position[1],
        thruster.position[2] + 1,
      ];
      const blockerEntry = entries.find(
        ([, p]) => coordKey(p.position) === coordKey(behindPos)
      );
      if (blockerEntry && blockerEntry[0] !== shipDiag.coreId) {
        addPatch({
          id: "clear_blocked_exhaust",
          title: "Clear blocked exhaust",
          reason: "A block behind your booster is choking its thrust.",
          highlightPartIds: [blockedId, blockerEntry[0]],
          commands: [{ type: "remove_parts", ids: [blockerEntry[0]] }],
        });
      }
    }
  }

  // 2. High rear booster / pitch torque / CoM-vs-thrust vertical misalignment -> Lower rear booster
  const highThrusters = thrusters.filter(
    ([, p]) => p.position[1] > shipDiag.centerOfMass[1] + 0.25
  );
  const hasPitchIssue =
    Math.abs(telemetry?.comThrustMisalignmentY ?? 0) > 0.25 ||
    (telemetry?.peakPitchTorque ?? 0) > 2.2 ||
    highThrusters.length > 0;

  if (hasPitchIssue && thrusters.length > 0) {
    const targets = highThrusters.length > 0 ? highThrusters : thrusters;
    const cmds: Command[] = [];
    const targetIds: string[] = [];
    for (const [id, p] of targets) {
      const lowered: Position = [p.position[0], p.position[1] - 1, p.position[2]];
      if (lowered[1] >= minY && !occupied.has(coordKey(lowered))) {
        cmds.push({
          type: "update_parts",
          ids: [id],
          patch: { position: lowered },
        });
        targetIds.push(id);
      }
    }
    if (cmds.length > 0) {
      addPatch({
        id: "lower_rear_booster",
        title: "Lower rear booster",
        reason:
          "Aligns thrust closer to your Center of Mass to stop pitching & flipping.",
        highlightPartIds: targetIds,
        commands: cmds,
      });
    }
  }

  // 3. Nose-up / backflipping or rear-heavy CoM -> Add nose weight
  const rearHeavy =
    shipDiag.centerOfMass[2] > 0.15 ||
    telemetry?.dominantPitchDir === 1 ||
    (telemetry?.peakPitchTorque ?? 0) > 1.8;

  if (rearHeavy || patches.length < 2) {
    const nosePos: Position = [0, minY, minZ - 1];
    const fallbackNose: Position = [0, Math.max(minY, Math.round(shipDiag.centerOfMass[1])), minZ - 1];
    const targetNose = !occupied.has(coordKey(nosePos))
      ? nosePos
      : !occupied.has(coordKey(fallbackNose))
        ? fallbackNose
        : null;

    if (targetNose) {
      const highlight = thrusters.length > 0 ? thrusters.map(([id]) => id) : shipDiag.coreId ? [shipDiag.coreId] : [];
      addPatch({
        id: "add_nose_weight",
        title: "Add nose weight",
        reason:
          "Adds heavy sloped armor at the front to anchor the nose and lower CoM.",
        highlightPartIds: highlight,
        commands: [
          {
            type: "add_parts",
            positions: [targetNose],
            kind: "wedge",
            color: "#475569",
            material: "metallic",
            rotation: [0, 1, 0],
            layer,
          },
        ],
      });
    }
  }

  // 4. Roll torque / narrow wheelbase / low stability -> Widen wheelbase
  const spanX = maxX - minX + 1;
  const narrowBase =
    spanX <= 2 ||
    contraptionDiag.stability < 0.7 ||
    (telemetry?.peakRollTorque ?? 0) > 1.5 ||
    (telemetry?.peakWindDrag ?? 0) > 12;

  if (narrowBase) {
    const wheelY = wheels.length > 0 ? wheels[0]![1].position[1] : minY;
    const outX = Math.max(Math.abs(minX), Math.abs(maxX), 1) + 1;
    const wheelZ = wheels.length > 0 ? wheels[0]![1].position[2] : 0;
    const candidates: Position[] = [
      [-outX, wheelY, wheelZ],
      [outX, wheelY, wheelZ],
    ].filter((pos) => !occupied.has(coordKey(pos as Position))) as Position[];

    if (candidates.length > 0) {
      addPatch({
        id: "widen_wheelbase",
        title: "Widen wheelbase",
        reason:
          "Extends outer wheels to widen your stance and resist roll & crosswind tipping.",
        highlightPartIds: wheels.map(([id]) => id),
        commands: [
          {
            type: "add_parts",
            positions: candidates,
            kind: "wheel",
            color: "#1E293B",
            material: "matte",
            rotation: [0, 0, 0],
            layer,
          },
        ],
      });
    }
  }

  // 5. Off-center thrust imbalance -> Mirror the off-center thruster
  if (Math.abs(shipDiag.thrustImbalance) > 0.65 && thrusters.length > 0) {
    const offCenter = thrusters.find(
      ([, p]) =>
        p.position[0] !== 0 &&
        !occupied.has(coordKey([-p.position[0], p.position[1], p.position[2]]))
    );
    if (offCenter) {
      const [offId, p] = offCenter;
      addPatch({
        id: "balance_thrust",
        title: "Balance off-center thrust",
        reason:
          "Mirrors your off-center booster so your contraption drives straight.",
        highlightPartIds: [offId],
        commands: [
          {
            type: "add_parts",
            positions: [[-p.position[0], p.position[1], p.position[2]]],
            kind: p.kind,
            color: p.color,
            material: p.material,
            rotation: [p.rotation[0], p.rotation[1], p.rotation[2]],
            layer,
          },
        ],
      });
    }
  }

  // 6. First detached part during impact -> Reinforce with bumper/shield
  if (telemetry?.firstDetachedPartId && parts[telemetry.firstDetachedPartId]) {
    const broken = parts[telemetry.firstDetachedPartId]!;
    const guardPos: Position = [
      broken.position[0],
      broken.position[1],
      broken.position[2] - 1,
    ];
    if (!occupied.has(coordKey(guardPos))) {
      addPatch({
        id: "reinforce_impact_zone",
        title: `Protect ${getPartDefinition(broken.kind).label.toLowerCase()}`,
        reason: `Your ${getPartDefinition(broken.kind).label} broke off first — add a shock bumper in front of it.`,
        highlightPartIds: [telemetry.firstDetachedPartId],
        commands: [
          {
            type: "add_parts",
            positions: [guardPos],
            kind: "bumper",
            color: "#EC4899",
            material: "glossy",
            rotation: [0, 0, 0],
            layer,
          },
        ],
      });
    }
  }

  // 7. No forward thrust -> Add rear booster
  if (thrusters.length === 0) {
    const backPos: Position = [0, minY, maxZ + 1];
    if (!occupied.has(coordKey(backPos))) {
      addPatch({
        id: "add_rear_booster",
        title: "Add rear booster",
        reason: "Adds forward rocket propulsion for ramps and heavy pushes.",
        highlightPartIds: shipDiag.coreId ? [shipDiag.coreId] : [],
        commands: [
          {
            type: "add_parts",
            positions: [backPos],
            kind: "thruster",
            color: "#F97316",
            material: "glossy",
            rotation: [0, 0, 0],
            layer,
          },
        ],
      });
    }
  }

  const finalPatches = patches.slice(0, 3);

  // Build crisp, kid-friendly headline + summary
  let headline = "Ready to roll!";
  let summary = contraptionDiag.tip;

  if (telemetry?.firstDetachedPartKind) {
    const label = getPartDefinition(telemetry.firstDetachedPartKind).label;
    headline = `${label} snapped off on impact`;
    summary = `Peak impact hit ${telemetry.peakImpactG?.toFixed(1) ?? "?"}G. Reinforce the front or lower your speed on landing.`;
  } else if (shipDiag.blockedExhaustIds.length > 0) {
    headline = "Booster exhaust is blocked";
    summary = "Clear the block behind your thruster so full thrust can escape.";
  } else if (Math.abs(telemetry?.comThrustMisalignmentY ?? 0) > 0.25 || (telemetry?.peakPitchTorque ?? 0) > 2.2) {
    headline =
      telemetry?.dominantPitchDir === 1
        ? "Nose pitched up too hard"
        : "Contraption pitched off balance";
    summary =
      "Your thrust line is offset from your Center of Mass. Lower the booster or add nose weight.";
  } else if ((telemetry?.peakWindDrag ?? 0) > 12 || (telemetry?.peakRollTorque ?? 0) > 1.5) {
    headline = "Sideways roll & wind push";
    summary = "A wider wheelbase and lower Center of Mass will keep you planted.";
  } else if (telemetry?.outcome === "failed") {
    headline = telemetry.outcomeReason ?? "Trial missed — quick fixes ready";
    summary =
      finalPatches.length > 0
        ? "Pick a 1-tap fix below and re-test right away."
        : contraptionDiag.tip;
  }

  return {
    headline,
    summary,
    offendingPartIds: Array.from(offendingSet),
    patches: finalPatches,
    shipDiagnostics: shipDiag,
    contraptionDiagnostics: contraptionDiag,
  };
};

/**
 * Applies a `PhysicsCoachPatch`'s `Command[]` to a `Record<string, Part>`
 * using `@blocks/core`'s canonical `applyCommand`.
 */
export const applyCoachPatchToParts = (
  parts: Readonly<Record<string, Part>>,
  patch: Pick<PhysicsCoachPatch, "commands">,
  layer = DEFAULT_LAYER_ID
): Record<string, Part> => {
  const scene = createDefaultSceneState();
  scene.parts = {};
  for (const [id, part] of Object.entries(parts)) {
    scene.parts[id] = {
      ...part,
      layer: part.layer || layer,
      position: [...part.position],
      rotation: [...part.rotation],
      ...(part.scale ? { scale: [...part.scale] } : {}),
      ...(part.props ? { props: { ...part.props } } : {}),
    };
  }
  if (!scene.layers[layer]) {
    scene.layers[layer] = { name: "Layer 1", visible: true };
    scene.layerOrder.push(layer);
  }
  for (const command of patch.commands) {
    applyCommand(scene, command);
  }
  return scene.parts;
};
