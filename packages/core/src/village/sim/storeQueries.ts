/**
 * Store cargo availability after existing eat / site-input commitments.
 */

import { cargoGet, normalizeCargo } from "./cargo";
import type { Cargo, VillageSimState, VillageStoreState } from "./types";

const EPSILON = 1e-9;

function roundTime(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function villageCommittedQuantity(
  state: VillageSimState,
  storeId: string,
  item: string
): number {
  let total = 0;
  for (const commitment of state.commitments) {
    if (commitment.storeId === storeId && commitment.item === item) {
      total += commitment.quantity;
    }
  }
  return roundTime(total);
}

export function villageStoreAvailableQuantity(
  state: VillageSimState,
  store: VillageStoreState,
  item: string
): number {
  return Math.max(
    0,
    roundTime(
      cargoGet(store.cargo, item) -
        villageCommittedQuantity(state, store.siteId, item)
    )
  );
}

export function villageStoreAvailableCovers(
  state: VillageSimState,
  store: VillageStoreState,
  required: Cargo
): boolean {
  for (const [item, quantity] of Object.entries(normalizeCargo(required))) {
    if (quantity <= 0) continue;
    if (villageStoreAvailableQuantity(state, store, item) + EPSILON < quantity) {
      return false;
    }
  }
  return true;
}