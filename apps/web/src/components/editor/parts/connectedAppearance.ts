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

type ConnectedAppearance =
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

export function resolveConnectedAppearance(parts: Readonly<Record<string, Part>>) {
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
