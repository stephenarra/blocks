import {
  buildAssemblyTopology,
  coordKey,
  findWheelSuspensionHost,
  rotateVectorByQuarterTurn,
  unrotateVectorByQuarterTurn,
  type Part,
  type Position,
  type QuarterTurn,
} from "@blocks/core";

export type ConnectedAppearanceProfile = "vehicle" | "architecture";

export interface ConnectedAppearanceOptions {
  /** Defaults to vehicle so Shipyard and Lite keep their existing joins. */
  profile?: ConnectedAppearanceProfile;
  /** Draw-time overhang piers. Ignored unless profile is architecture. */
  showPiers?: boolean;
}

export type ConnectedAppearance =
  | { kind: "bumper_mount" }
  | { kind: "shield_mount"; mounted: boolean; joinLeft: boolean; joinRight: boolean }
  | {
      kind: "armor_plate";
      t0: number;
      t1: number;
    }
  | { kind: "wheel_hub"; toward: Position }
  | {
      kind: "wing_panel";
      index: number;
      length: number;
      reversed: boolean;
      joinFront: boolean;
      joinBack: boolean;
      horizontalRotation?: Part["rotation"];
    }
  | {
      kind: "block";
      appearanceKey: string;
      topExposed: boolean;
      cornerTrim: boolean;
      pier: boolean;
    }
  | {
      kind: "arch_run";
      appearanceKey: string;
      index: number;
      length: number;
      joinStart: boolean;
      joinEnd: boolean;
    };

function sameTurn(a?: QuarterTurn, b?: QuarterTurn) {
  const [ax, ay, az] = a ?? [0, 0, 0];
  const [bx, by, bz] = b ?? [0, 0, 0];
  return ax % 4 === bx % 4 && ay % 4 === by % 4 && az % 4 === bz % 4;
}

function isHorizontalWing(part?: Part): boolean {
  return part?.kind === "wing" &&
    Math.abs(rotateVectorByQuarterTurn([0, 1, 0], part.rotation)[1]) === 1;
}

/** Kinds that read as walls, floors, and openings in the architecture profile. */
const ARCHITECTURE_KINDS = new Set(["cube", "plate", "wedge", "stairs", "arch"]);

type LocalAxis = "px" | "nx" | "py" | "ny" | "pz" | "nz";

const LOCAL_AXIS_BIT: Record<LocalAxis, number> = {
  px: 1,
  nx: 2,
  py: 4,
  ny: 8,
  pz: 16,
  nz: 32,
};

const WORLD_HORIZONTAL: readonly Position[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function localAxis(vector: readonly [number, number, number]): LocalAxis {
  const [x, y, z] = vector;
  if (x > 0.5) return "px";
  if (x < -0.5) return "nx";
  if (y > 0.5) return "py";
  if (y < -0.5) return "ny";
  if (z > 0.5) return "pz";
  return "nz";
}

function localFacing(direction: readonly [number, number, number], rotation: Part["rotation"]): LocalAxis {
  const [x, y, z] = unrotateVectorByQuarterTurn(direction, rotation);
  return localAxis([x, y, z]);
}

/**
 * Architecture joins are draw-time only. The parts map is the pre-cull scene:
 * hidden-layer filtering belongs to the renderer, not this classification.
 */
function resolveArchitectureAppearance(
  parts: Readonly<Record<string, Part>>,
  showPiers: boolean
) {
  const result = new Map<string, ConnectedAppearance>();
  const entries = Object.entries(parts);
  const topology = buildAssemblyTopology(parts);

  function neighbor(id: string, direction: Position, distance = 1) {
    const neighborId = topology.neighbor(id, direction, distance);
    if (neighborId === undefined) return undefined;
    const part = parts[neighborId];
    return part ? { id: neighborId, part } : undefined;
  }

  function structuralAt(id: string, direction: Position, distance = 1) {
    const next = neighbor(id, direction, distance);
    return Boolean(next && ARCHITECTURE_KINDS.has(next.part.kind));
  }

  const archClaimed = new Set<string>();
  for (const [id, part] of entries) {
    if (part.kind !== "arch" || archClaimed.has(id)) continue;
    const span = rotateVectorByQuarterTurn([1, 0, 0], part.rotation);
    const matches = (candidate?: Part) =>
      candidate?.kind === "arch" && sameTurn(candidate.rotation, part.rotation);
    if (matches(neighbor(id, span, -1)?.part)) continue;

    const run = [[id, part] as const];
    let next = neighbor(id, span);
    while (next && matches(next.part)) {
      run.push([next.id, next.part]);
      next = neighbor(id, span, run.length);
    }
    if (run.length < 2) continue;

    run.forEach(([archId], index) => {
      archClaimed.add(archId);
      const joinStart = index > 0;
      const joinEnd = index < run.length - 1;
      result.set(archId, {
        kind: "arch_run",
        appearanceKey: `arch:${index}:${run.length}:${joinStart ? 1 : 0}:${joinEnd ? 1 : 0}`,
        index,
        length: run.length,
        joinStart,
        joinEnd,
      });
    });
  }

  for (const [id, part] of entries) {
    if (!ARCHITECTURE_KINDS.has(part.kind) || archClaimed.has(id)) continue;

    const exposed = {
      px: !structuralAt(id, [1, 0, 0]),
      nx: !structuralAt(id, [-1, 0, 0]),
      pz: !structuralAt(id, [0, 0, 1]),
      nz: !structuralAt(id, [0, 0, -1]),
    };
    const topExposed = !structuralAt(id, [0, 1, 0]);
    const supportedBelow = structuralAt(id, [0, -1, 0]);
    const cornerTrim = (exposed.px && exposed.pz)
      || (exposed.px && exposed.nz)
      || (exposed.nx && exposed.pz)
      || (exposed.nx && exposed.nz);
    const hasHorizontalNeighbor = WORLD_HORIZONTAL.some((direction) => structuralAt(id, direction));
    const pier = showPiers && part.position[1] > 0 && !supportedBelow && hasHorizontalNeighbor;
    if (!topExposed && !cornerTrim && !pier) continue;

    const up = localFacing([0, 1, 0], part.rotation);
    let mask = 0;
    if (exposed.px) mask |= LOCAL_AXIS_BIT[localFacing([1, 0, 0], part.rotation)];
    if (exposed.nx) mask |= LOCAL_AXIS_BIT[localFacing([-1, 0, 0], part.rotation)];
    if (exposed.pz) mask |= LOCAL_AXIS_BIT[localFacing([0, 0, 1], part.rotation)];
    if (exposed.nz) mask |= LOCAL_AXIS_BIT[localFacing([0, 0, -1], part.rotation)];
    result.set(id, {
      kind: "block",
      appearanceKey: `b:${up}:${mask.toString(16).padStart(2, "0")}:${topExposed ? 1 : 0}${pier ? 1 : 0}`,
      topExposed,
      cornerTrim,
      pier,
    });
  }

  return result;
}

export function resolveConnectedAppearance(
  parts: Readonly<Record<string, Part>>,
  options?: ConnectedAppearanceOptions
) {
  if (options?.profile === "architecture") {
    return resolveArchitectureAppearance(parts, options.showPiers === true);
  }
  const result = new Map<string, ConnectedAppearance>();
  const entries = Object.entries(parts);
  const topology = buildAssemblyTopology(parts);

  function neighbor(id: string, direction: Position, distance = 1) {
    const neighborId = topology.neighbor(id, direction, distance);
    if (neighborId === undefined) return undefined;
    const part = parts[neighborId];
    return part ? { id: neighborId, part } : undefined;
  }

  for (const [id, part] of entries) {
    if (part.kind === "bumper") {
      const mount = rotateVectorByQuarterTurn([0, -1, 0], part.rotation);
      const host = neighbor(id, mount)?.part;
      if (host && host.kind !== "bumper") result.set(id, { kind: "bumper_mount" });
    }

    if (part.kind === "shield") {
      const mount = rotateVectorByQuarterTurn([0, 0, 1], part.rotation);
      const left = rotateVectorByQuarterTurn([-1, 0, 0], part.rotation);
      const right = rotateVectorByQuarterTurn([1, 0, 0], part.rotation);
      const host = neighbor(id, mount)?.part;
      const matching = (direction: Position) => {
        const other = neighbor(id, direction)?.part;
        return Boolean(other && other.kind === "shield" && sameTurn(other.rotation, part.rotation));
      };
      const mounted = Boolean(host && host.kind !== "shield");
      const joinLeft = matching(left);
      const joinRight = matching(right);
      if (mounted || joinLeft || joinRight) {
        result.set(id, { kind: "shield_mount", mounted, joinLeft, joinRight });
      }
    }

    if (part.kind === "wheel") {
      const hostId = findWheelSuspensionHost(parts, id);
      const host = hostId ? parts[hostId] : undefined;
      if (host) {
        const toward = unrotateVectorByQuarterTurn(
          [
            host.position[0] - part.position[0],
            host.position[1] - part.position[1],
            host.position[2] - part.position[2],
          ],
          part.rotation
        );
        result.set(id, { kind: "wheel_hub", toward });
      }
    }

    if (part.kind !== "wing" || result.has(id)) continue;
    const horizontal = isHorizontalWing(part);
    const span: Position = horizontal ? [1, 0, 0] : rotateVectorByQuarterTurn([1, 0, 0], part.rotation);
    const chord: Position = horizontal ? [0, 0, 1] : rotateVectorByQuarterTurn([0, 0, 1], part.rotation);
    const isMatchingWing = (candidate?: Part) => horizontal
      ? isHorizontalWing(candidate)
      : candidate?.kind === "wing" &&
        coordKey(rotateVectorByQuarterTurn([1, 0, 0], candidate.rotation)) === coordKey(span) &&
        coordKey(rotateVectorByQuarterTurn([0, 0, 1], candidate.rotation)) === coordKey(chord);

    const previous = neighbor(id, span, -1)?.part;
    if (isMatchingWing(previous)) continue;
    const run = [[id, part] as const];
    let next = neighbor(id, span);
    while (next && isMatchingWing(next.part)) {
      run.push([next.id, next.part]);
      next = neighbor(id, span, run.length);
    }
    const joinFront = horizontal && run.some(([panelId]) => isHorizontalWing(neighbor(panelId, chord, -1)?.part));
    const joinBack = horizontal && run.some(([panelId]) => isHorizontalWing(neighbor(panelId, chord)?.part));
    if (run.length < 2 && !joinFront && !joinBack) continue;
    const reversed = !previous && Boolean(next && next.part.kind !== "wing");
    run.forEach(([wingId, panel], index) => result.set(
      wingId,
      { kind: "wing_panel", index, length: run.length, reversed, joinFront, joinBack, horizontalRotation: horizontal ? panel.rotation : undefined }
    ));
  }

  const armorVisited = new Set<string>();
  for (const [id, part] of entries) {
    if (part.kind !== "wedge" || armorVisited.has(id)) continue;
    const slope = rotateVectorByQuarterTurn([1, 0, 0], part.rotation);
    const span = rotateVectorByQuarterTurn([0, 0, 1], part.rotation);
    const up = rotateVectorByQuarterTurn([0, 1, 0], part.rotation);
    const slopeKey = coordKey(slope);
    const upKey = coordKey(up);
    const matches = (candidate?: Part) => candidate?.kind === "wedge" &&
      coordKey(rotateVectorByQuarterTurn([1, 0, 0], candidate.rotation)) === slopeKey &&
      coordKey(rotateVectorByQuarterTurn([0, 1, 0], candidate.rotation)) === upKey;

    const group: Array<[string, Part]> = [];
    const queue = [id];
    armorVisited.add(id);
    while (queue.length > 0) {
      const current = queue.pop()!;
      const currentPart = parts[current];
      if (!currentPart) continue;
      group.push([current, currentPart]);
      for (const direction of [slope, span, [-slope[0], -slope[1], -slope[2]] as Position, [-span[0], -span[1], -span[2]] as Position]) {
        const next = neighbor(current, direction);
        if (!next || armorVisited.has(next.id) || !matches(next.part)) continue;
        armorVisited.add(next.id);
        queue.push(next.id);
      }
    }
    if (group.length < 2) continue;

    const along = (plate: Part) =>
      plate.position[0] * slope[0] + plate.position[1] * slope[1] + plate.position[2] * slope[2];
    let near = Infinity;
    let far = -Infinity;
    for (const [, plate] of group) {
      const s = along(plate);
      if (s < near) near = s;
      if (s > far) far = s;
    }
    const spanLength = far - near + 1;
    for (const [plateId, plate] of group) {
      const s = along(plate);
      result.set(plateId, {
        kind: "armor_plate",
        t0: (s - near) / spanLength,
        t1: (s - near + 1) / spanLength,
      });
    }
  }
  return result;
}
