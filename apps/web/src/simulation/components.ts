import {
  coordKey,
  FACE_DIRECTIONS,
  type Part,
  type Position,
} from "@blocks/core";
import type { SimulatedPart } from "./types";

export interface ConnectedPartGroup {
  id: string;
  centroid: Position;
  parts: SimulatedPart[];
}

/**
 * Partitions visible grid parts into 6-neighbor connected components so each
 * separate sculpture/contraption becomes its own independent rigid body in Play Mode.
 */
export const partitionConnectedComponents = (
  parts: ReadonlyArray<Part & { id: string }>
): ConnectedPartGroup[] => {
  const byCoord = new Map<string, Array<Part & { id: string }>>();
  for (const part of parts) {
    const key = coordKey(part.position);
    const list = byCoord.get(key);
    if (list) {
      list.push(part);
    } else {
      byCoord.set(key, [part]);
    }
  }

  const visited = new Set<string>();
  const groups: ConnectedPartGroup[] = [];
  let seq = 0;

  for (const seed of parts) {
    if (visited.has(seed.id)) continue;

    const queue: Array<Part & { id: string }> = [seed];
    visited.add(seed.id);
    const members: Array<Part & { id: string }> = [];

    while (queue.length > 0) {
      const current = queue.shift()!;
      members.push(current);

      for (const [dx, dy, dz] of FACE_DIRECTIONS) {
        const nextKey = coordKey([
          current.position[0] + dx,
          current.position[1] + dy,
          current.position[2] + dz,
        ]);
        const neighbors = byCoord.get(nextKey);
        if (!neighbors) continue;
        for (const neighbor of neighbors) {
          if (!visited.has(neighbor.id)) {
            visited.add(neighbor.id);
            queue.push(neighbor);
          }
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
