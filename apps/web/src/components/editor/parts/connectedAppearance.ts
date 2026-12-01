import { buildAssemblyTopology, coordKey, rotateVectorByQuarterTurn, type Part, type Position } from "@blocks/core";

type ConnectedAppearance =
  | { kind: "bumper_mount" | "shield_mount" }
  | {
      kind: "wing_panel";
      index: number;
      length: number;
      reversed: boolean;
      joinFront: boolean;
      joinBack: boolean;
      horizontalRotation?: Part["rotation"];
    };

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
    if (part.kind === "bumper" || part.kind === "shield") {
      const bumper = part.kind === "bumper";
      const mount = rotateVectorByQuarterTurn(bumper ? [0, -1, 0] : [0, 0, 1], part.rotation);
      const host = neighbor(id, mount)?.part;
      if (host && host.kind !== part.kind) {
        result.set(id, { kind: part.kind === "bumper" ? "bumper_mount" : "shield_mount" });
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
  return result;
}
