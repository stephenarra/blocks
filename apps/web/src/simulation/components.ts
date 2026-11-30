import { type Part, type Position } from "@blocks/core";
import type { SimulatedPart } from "./types";

export interface ConnectedPartGroup {
  id: string;
  centroid: Position;
  parts: SimulatedPart[];
}

/**
 * Independent mobile toy parts (marbles, patrol bots) should never be welded
 * into a floor, ramp, or contraption just because they start resting on top of it.
 */
const ALWAYS_DETACHED_KINDS = new Set(["sphere", "patrol_bot"]);

const getHalfExtents = (part: Pick<Part, "scale">): [number, number, number] => [
  (part.scale?.[0] ?? 1) * 0.5,
  (part.scale?.[1] ?? 1) * 0.5,
  (part.scale?.[2] ?? 1) * 0.5,
];

/**
 * Returns true if two scaled grid parts touch face-to-face or overlap in 3D space.
 * Rejects pure edge/corner diagonal contact so diagonal neighbors stay separate.
 */
const partsTouchOrOverlap = (a: Part, b: Part): boolean => {
  const ha = getHalfExtents(a);
  const hb = getHalfExtents(b);
  const eps = 0.06;

  const dx = Math.abs(a.position[0] - b.position[0]);
  const dy = Math.abs(a.position[1] - b.position[1]);
  const dz = Math.abs(a.position[2] - b.position[2]);

  const sumX = ha[0] + hb[0];
  const sumY = ha[1] + hb[1];
  const sumZ = ha[2] + hb[2];

  if (dx > sumX + eps || dy > sumY + eps || dz > sumZ + eps) {
    return false;
  }

  // Require real face overlap on at least 2 axes (not just a 1D edge or 0D corner touch)
  const overlapX = dx < sumX - eps;
  const overlapY = dy < sumY - eps;
  const overlapZ = dz < sumZ - eps;
  const overlapCount =
    (overlapX ? 1 : 0) + (overlapY ? 1 : 0) + (overlapZ ? 1 : 0);

  return overlapCount >= 2;
};

/**
 * Partitions visible grid parts into physically touching connected components (respecting
 * multi-scale part extents) so vehicles, circuits, and contraptions stay welded together
 * while independent rolling spheres and patrol bots stay free to move.
 */
export const partitionConnectedComponents = (
  parts: ReadonlyArray<Part & { id: string }>
): ConnectedPartGroup[] => {
  const visited = new Set<string>();
  const groups: ConnectedPartGroup[] = [];
  let seq = 0;

  // Separate always-detached dynamic toys so they never fuse to tracks/ramps
  const attachable: Array<Part & { id: string }> = [];
  for (const part of parts) {
    if (ALWAYS_DETACHED_KINDS.has(part.kind)) {
      seq += 1;
      groups.push({
        id: `grid_body_${seq}`,
        centroid: [...part.position],
        parts: [
          {
            ...part,
            localPosition: [0, 0, 0],
          },
        ],
      });
      visited.add(part.id);
    } else {
      attachable.push(part);
    }
  }

  for (const seed of attachable) {
    if (visited.has(seed.id)) continue;

    const queue: Array<Part & { id: string }> = [seed];
    visited.add(seed.id);
    const members: Array<Part & { id: string }> = [];

    while (queue.length > 0) {
      const current = queue.shift()!;
      members.push(current);

      for (const candidate of attachable) {
        if (visited.has(candidate.id)) continue;
        if (partsTouchOrOverlap(current, candidate)) {
          visited.add(candidate.id);
          queue.push(candidate);
        }
      }
    }

    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    for (const m of members) {
      sumX += m.position[0];
      sumY += m.position[1];
      sumZ += m.position[2];
    }
    const count = members.length;
    const centroid: Position = [sumX / count, sumY / count, sumZ / count];

    const simulatedParts: SimulatedPart[] = members.map((m) => ({
      ...m,
      localPosition: [
        m.position[0] - centroid[0],
        m.position[1] - centroid[1],
        m.position[2] - centroid[2],
      ],
    }));

    seq += 1;
    groups.push({
      id: `grid_body_${seq}`,
      centroid,
      parts: simulatedParts,
    });
  }

  return groups;
};
