/**
 * One-square cliff stair layout helpers.
 *
 * Layout owns coordinates and validity: a stair flight occupies one dry,
 * empty lowland cell beside exactly one cliff face. World state stores the
 * blueprint/completed square and facing; navigation turns completed stairs
 * into a traversal edge to that adjacent cliff cell.
 */

import {
  CLIFF_FACING_DIRECTIONS,
  CLIFF_FACINGS,
  type CliffFacing,
} from "./cliffsidePreset";
import {
  coordKey,
  type VillageWorldState,
} from "./world";

export interface StairSite {
  x: number;
  z: number;
  key: string;
  facing: CliffFacing;
}

export interface StairTarget {
  x: number;
  z: number;
  cell: { kind: string; elevation: number };
}

/** Stair treads occupy the cliff-facing half of the stair square. */
export const STAIR_FLIGHT_RUN = 0.5;
export const STAIR_LANDING_RUN = 0.5;

export interface StairFlightGeometry {
  x: number;
  z: number;
  facing: CliffFacing;
  dx: number;
  dz: number;
  lowY: number;
  highY: number;
  rise: number;
  steps: number;
  stepDepth: number;
}

export function stairStepCountForRise(rise: number): number {
  return Math.max(6, Math.min(12, Math.round(5 + Math.abs(rise) * 3)));
}

interface StairPlanLike {
  buildings: ReadonlyArray<{ x: number; z: number }>;
  gardens: ReadonlyArray<{ x: number; z: number }>;
}

function inBounds(world: VillageWorldState, x: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(z) &&
    x >= 0 &&
    z >= 0 &&
    x < world.size &&
    z < world.size
  );
}

export function cliffTargetCell(
  world: VillageWorldState,
  x: number,
  z: number,
  facing: CliffFacing
): StairTarget | null {
  const delta = CLIFF_FACING_DIRECTIONS[facing];
  const tx = x + delta.dx;
  const tz = z + delta.dz;
  if (!inBounds(world, tx, tz)) return null;
  const cell = world.terrain[tz]?.[tx];
  if (!cell) return null;
  return { x: tx, z: tz, cell };
}

/**
 * Returns the single facing direction for a valid stair square, or null when
 * the cell is not an empty lowland cell beside exactly one cliff face.
 */
export function resolveStairSite(
  world: VillageWorldState,
  plan: StairPlanLike,
  x: number,
  z: number
): StairSite | null {
  if (!inBounds(world, x, z)) return null;
  const cell = world.terrain[z]?.[x];
  if (!cell || (cell.kind !== "meadow" && cell.kind !== "bank")) return null;
  const key = coordKey(x, z);
  if ((world.heights.get(key) ?? 0) !== 0) return null;
  if (world.trees.has(key)) return null;
  if (
    plan.buildings.some(
      (building) => building.x === x && building.z === z
    ) ||
    plan.gardens.some((garden) => garden.x === x && garden.z === z)
  ) {
    return null;
  }
  const cliffFacings: CliffFacing[] = [];
  for (const facing of CLIFF_FACINGS) {
    const target = cliffTargetCell(world, x, z, facing);
    if (target?.cell.kind === "cliff") cliffFacings.push(facing);
  }
  if (cliffFacings.length !== 1) return null;
  return { x, z, key, facing: cliffFacings[0]! };
}

/** Geometry shared by completed stairs, staging visuals and walk height. */
export function resolveStairFlight(
  world: VillageWorldState,
  site: { x: number; z: number; facing: CliffFacing },
  sampleHeight: (gx: number, gz: number) => number
): StairFlightGeometry | null {
  const target = cliffTargetCell(world, site.x, site.z, site.facing);
  if (!target || target.cell.kind !== "cliff") return null;
  const lowY = sampleHeight(site.x, site.z);
  const highY = sampleHeight(target.x, target.z);
  if (!Number.isFinite(lowY) || !Number.isFinite(highY)) return null;
  const delta = CLIFF_FACING_DIRECTIONS[site.facing];
  const rise = Math.max(0, highY - lowY);
  const steps = stairStepCountForRise(rise);
  return {
    x: site.x,
    z: site.z,
    facing: site.facing,
    dx: delta.dx,
    dz: delta.dz,
    lowY,
    highY,
    rise,
    steps,
    stepDepth: (STAIR_FLIGHT_RUN / steps) * 1.06,
  };
}

/**
 * Walk-surface height overrides for gentle feet on cliffs and stair treads.
 * Returns null for ordinary terrain where the sculpted heightfield applies.
 * Cliff shelves use their cell-center plateau height so characters do not
 * sink into the decorative rock strata at shelf edges; stair squares stand on
 * a flat landing at the cell center and climb the front half in real treads.
 */
export function resolveCliffWalkHeight(
  world: VillageWorldState,
  sampleHeight: (gx: number, gz: number) => number,
  gx: number,
  gz: number
): number | null {
  const ix = Math.round(gx);
  const iz = Math.round(gz);
  if (!inBounds(world, ix, iz)) return null;
  const cell = world.terrain[iz]?.[ix];
  if (!cell) return null;
  const stair = world.stairs?.get(coordKey(ix, iz));
  if (stair && stair.complete) {
    const rig = resolveStairFlight(
      world,
      { x: ix, z: iz, facing: stair.facing },
      sampleHeight
    );
    if (rig) {
      const s =
        (gx - ix) * rig.dx + (gz - iz) * rig.dz;
      if (s <= 0) return rig.lowY;
      const tread = Math.min(
        rig.steps - 1,
        Math.floor((Math.min(s, STAIR_FLIGHT_RUN) / STAIR_FLIGHT_RUN) * rig.steps)
      );
      return rig.lowY + rig.rise * ((tread + 1) / rig.steps);
    }
  }
  if (cell.kind === "cliff") {
    return sampleHeight(ix, iz);
  }
  return null;
}

/** Completed stair square -> adjacent cliff target for pathfinding. */
export function resolveStairTraversal(
  world: VillageWorldState,
  x: number,
  z: number
): { from: { x: number; z: number }; to: { x: number; z: number }; facing: CliffFacing } | null {
  const key = coordKey(x, z);
  const stair = world.stairs?.get(key);
  if (!stair || !stair.complete) return null;
  const cell = world.terrain[z]?.[x];
  if (!cell || cell.kind === "water" || cell.kind === "cliff") return null;
  const target = cliffTargetCell(world, x, z, stair.facing);
  if (!target || target.cell.kind !== "cliff") return null;
  return {
    from: { x, z },
    to: { x: target.x, z: target.z },
    facing: stair.facing,
  };
}
