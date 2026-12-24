/**
 * Shared spatial allocation for village work positions.
 *
 * Work sites (garden plots, fishing docks, storehouses) are anchored to a
 * walkable graph node chosen from their local candidate cells. Resolving each
 * site independently can collapse several sites onto one shared cell (for
 * example a cliff-backed garden terrace with a single unshadowed stand).
 *
 * This pure allocator assigns each site a distinct primary candidate whenever
 * one exists in its own reachable candidate list. It has no map, preset, or
 * coordinate rules: callers supply ordered candidate cells from the editable
 * place, and the allocator only prevents duplicate primary claims. When every
 * candidate is already claimed (for example a truly one-cell approach), the
 * first candidate is retained rather than dropping the site or inventing an
 * unreachable position.
 */

import { cellKey, type GridCell } from "./placements";

export interface VillageWorkPositionClaim {
  readonly siteId: string;
  /** Ordered walkable candidate cells for this site (preferred first). */
  readonly candidates: readonly GridCell[];
}

export interface VillageWorkPositionAllocation {
  readonly siteId: string;
  /**
   * Ordered candidates with the allocated primary first. Cells are clones so
   * callers can safely materialize them into layout input records.
   */
  readonly cells: readonly GridCell[];
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function cloneCell(cell: GridCell): GridCell {
  return { x: cell.x, z: cell.z };
}

function uniqueCells(cells: readonly GridCell[]): GridCell[] {
  const seen = new Set<string>();
  const unique: GridCell[] = [];
  for (const cell of cells) {
    const key = cellKey(cell);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cloneCell(cell));
  }
  return unique;
}

/**
 * Allocate distinct primary work-position cells across claims.
 *
 * Claims are processed in stable site-id order so the result is independent of
 * placement/input order. Only primary cells are exclusive; fallback candidates
 * remain available so every site retains its complete ordered approach list.
 */
export function allocateVillageWorkPositions(
  claims: readonly VillageWorkPositionClaim[]
): VillageWorkPositionAllocation[] {
  const ordered = [...claims].sort((left, right) =>
    compareText(left.siteId, right.siteId)
  );
  const claimed = new Set<string>();
  const allocations: VillageWorkPositionAllocation[] = [];

  for (const claim of ordered) {
    const candidates = uniqueCells(claim.candidates);
    if (candidates.length === 0) {
      allocations.push({ siteId: claim.siteId, cells: [] });
      continue;
    }
    const primary =
      candidates.find((cell) => !claimed.has(cellKey(cell))) ?? candidates[0]!;
    claimed.add(cellKey(primary));
    allocations.push({
      siteId: claim.siteId,
      cells: [
        cloneCell(primary),
        ...candidates.filter((cell) => cellKey(cell) !== cellKey(primary)),
      ],
    });
  }

  return allocations;
}
