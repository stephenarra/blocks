import {
  PENTIMENTO_MAX_STAINS,
  type PentimentoStain,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageWorld,
} from "./schema";

/**
 * Pentimento (The Paper Remembers).
 *
 * A removed, demolished or undone building leaves a faint muted watercolor
 * ghost-stain on the paper underneath. The reading is pure and deterministic:
 * the same demolition history always produces the same capped stain record.
 */

/** Muted watercolor pigment washes for each building kind. */
export const PENTIMENTO_PIGMENT_HEX: Record<VillageBuildingKind, string> = {
  town_center: "#9c6b57",
  cottage: "#9a8a74",
  market: "#a9845a",
  mill: "#8b8a7c",
  tower: "#7d8994",
};

/**
 * The founding glade opens with one faint ghost-stain on the riverbank: the
 * old river-shed lost to the Washing, leaving Rook's far bank in sepia ink.
 * It is seeded on Day 1 so Pentimento is part of the opening picture rather
 * than waiting for the player's first demolition.
 */
export const FOUNDING_RIVER_SHED_CELL = { gx: 8, gz: 10 } as const;
export const FOUNDING_RIVER_SHED_KIND: VillageBuildingKind = "cottage";

export interface PentimentoStainInput {
  x: number;
  z: number;
  kind: VillageBuildingKind;
}

/** The single Day-1 river-shed stain seeded on the local Play founding glade. */
export function createFoundingPentimentoStains(): PentimentoStain[] {
  return addPentimentoStain([], {
    x: FOUNDING_RIVER_SHED_CELL.gx,
    z: FOUNDING_RIVER_SHED_CELL.gz,
    kind: FOUNDING_RIVER_SHED_KIND,
  });
}

/** True for the seeded river-shed ghost at the founding glade's riverbank. */
export const isFoundingRiverShedStain = (
  stain: Pick<PentimentoStain, "x" | "z" | "kind">
): boolean =>
  stain.x === FOUNDING_RIVER_SHED_CELL.gx &&
  stain.z === FOUNDING_RIVER_SHED_CELL.gz &&
  stain.kind === FOUNDING_RIVER_SHED_KIND;

export const pentimentoPigmentHex = (kind: VillageBuildingKind): string =>
  PENTIMENTO_PIGMENT_HEX[kind];

export const pentimentoStainsOf = (
  world: VillageWorld
): readonly PentimentoStain[] => world.pentimentoStains ?? [];

/** Monotonic creation tick derived from the existing stain record. */
export const nextPentimentoTick = (
  stains: readonly PentimentoStain[]
): number =>
  stains.reduce((highest, stain) => Math.max(highest, stain.createdTick), 0) +
  1;

const cellKey = (x: number, z: number): string => `${x},${z}`;

/**
 * Records one ghost-stain, replacing any previous stain on the same cell so
 * the paper remembers the latest lost shape there, and evicts the oldest
 * entries once the cap is reached.
 */
export function addPentimentoStain(
  stains: readonly PentimentoStain[],
  input: PentimentoStainInput
): PentimentoStain[] {
  const existingIndex = stains.findIndex(
    (stain) => stain.x === input.x && stain.z === input.z
  );
  if (existingIndex >= 0 && stains[existingIndex]!.kind === input.kind) {
    return stains as PentimentoStain[];
  }
  const createdTick = nextPentimentoTick(stains);
  const stain: PentimentoStain = {
    id: `pentimento_${input.x}_${input.z}_${createdTick}`,
    x: input.x,
    z: input.z,
    kind: input.kind,
    pigmentHex: pentimentoPigmentHex(input.kind),
    createdTick,
  };
  const withoutExisting =
    existingIndex >= 0
      ? stains.filter((_, index) => index !== existingIndex)
      : stains.slice();
  const next = [...withoutExisting, stain];
  return next.length > PENTIMENTO_MAX_STAINS
    ? next.slice(next.length - PENTIMENTO_MAX_STAINS)
    : next;
}

/** Placing a new building over a stain covers it; the fresh wall hides old paper. */
export function clearPentimentoStainsAt(
  stains: readonly PentimentoStain[],
  x: number,
  z: number
): PentimentoStain[] {
  return stains.filter((stain) => stain.x !== x || stain.z !== z);
}

/**
 * Reconciles any building lost between `before` and `after` (for example when
 * an undo removes a fresh placement) into the restored world's stain record.
 * Buildings still standing on a cell clear the ghost beneath them.
 */
export function recordRemovedBuildingsAsPentimento(
  before: VillageWorld,
  after: VillageWorld
): VillageWorld {
  const occupiedAfter = new Set(
    Object.values(after.buildings).map((building) =>
      cellKey(building.gx, building.gz)
    )
  );
  const previousStains = after.pentimentoStains ?? [];
  let stains = previousStains.filter(
    (stain) => !occupiedAfter.has(cellKey(stain.x, stain.z))
  );
  let changed = stains.length !== previousStains.length;

  const removed = Object.values(before.buildings)
    .filter(
      (building) =>
        !Object.hasOwn(after.buildings, building.id) &&
        !occupiedAfter.has(cellKey(building.gx, building.gz))
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const building of removed) {
    const nextStains = addPentimentoStain(stains, {
      x: building.gx,
      z: building.gz,
      kind: building.kind,
    });
    if (nextStains !== stains) {
      stains = nextStains;
      changed = true;
    }
  }

  if (!changed) return after;
  const next: VillageWorld = { ...after };
  if (stains.length > 0) {
    next.pentimentoStains = stains;
  } else {
    delete next.pentimentoStains;
  }
  return next;
}

/** Buildings present in `before` that no longer stand in `after` at their cell. */
export const removedBuildingsBetween = (
  before: VillageWorld,
  after: VillageWorld
): VillageBuilding[] => {
  const occupiedAfter = new Set(
    Object.values(after.buildings).map((building) =>
      cellKey(building.gx, building.gz)
    )
  );
  return Object.values(before.buildings).filter(
    (building) =>
      !Object.hasOwn(after.buildings, building.id) &&
      !occupiedAfter.has(cellKey(building.gx, building.gz))
  );
};
