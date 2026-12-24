/**
 * One cargo model for carried loads, shared stores, commitments and ledgers.
 *
 * Cargo is a sparse map of commodity ID to a non-negative quantity. Every
 * helper is pure and deterministic; zero entries are dropped so equivalent
 * cargo always serializes the same way.
 */

import type { Cargo } from "./types";

export const EMPTY_CARGO: Cargo = Object.freeze({});

const QUANTITY_SCALE = 1_000_000;
const EPSILON = 1e-9;

function cleanQuantity(value: number): number {
  if (!Number.isFinite(value) || value <= EPSILON) return 0;
  // Keep arithmetic stable without constraining callers to integers.
  const scaled = Math.round(value * QUANTITY_SCALE) / QUANTITY_SCALE;
  return scaled <= 0 ? 0 : scaled;
}

export function normalizeCargo(
  cargo: Readonly<Record<string, number>> | undefined | null
): Cargo {
  if (!cargo || cargo === EMPTY_CARGO) return EMPTY_CARGO;
  let count = 0;
  let singleKey = "";
  let singleValue = 0;
  let prevKey = "";
  let alreadyNormalized = Object.isFrozen(cargo);
  for (const key in cargo) {
    if (!Object.prototype.hasOwnProperty.call(cargo, key)) continue;
    const raw = cargo[key] as number;
    const clean = cleanQuantity(raw);
    if (key.length === 0 || clean <= 0) {
      alreadyNormalized = false;
      continue;
    }
    if (alreadyNormalized) {
      if (clean !== raw || (count > 0 && key <= prevKey)) {
        alreadyNormalized = false;
      }
    }
    prevKey = key;
    if (count === 0) {
      singleKey = key;
      singleValue = clean;
    }
    count += 1;
  }
  if (count === 0) return EMPTY_CARGO;
  if (alreadyNormalized) return cargo;
  if (count === 1) {
    return Object.freeze({ [singleKey]: singleValue });
  }
  const keys: string[] = [];
  for (const key in cargo) {
    if (!Object.prototype.hasOwnProperty.call(cargo, key)) continue;
    if (key.length > 0 && cleanQuantity(cargo[key] as number) > 0) {
      keys.push(key);
    }
  }
  keys.sort();
  const result: Record<string, number> = {};
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    result[key] = cleanQuantity(cargo[key] as number);
  }
  return Object.freeze(result);
}

export function cargoGet(cargo: Cargo | Readonly<Record<string, number>>, item: string): number {
  const value = cargo[item];
  return Number.isFinite(value) && (value as number) > 0 ? (value as number) : 0;
}

export function cargoTotal(cargo: Cargo | Readonly<Record<string, number>>): number {
  let total = 0;
  for (const key in cargo) {
    if (!Object.prototype.hasOwnProperty.call(cargo, key)) continue;
    const quantity = cargo[key] as number;
    if (Number.isFinite(quantity) && quantity > 0) total += quantity;
  }
  return cleanQuantity(total);
}

export function cargoIsEmpty(cargo: Cargo | Readonly<Record<string, number>>): boolean {
  if (cargo === EMPTY_CARGO) return true;
  for (const key in cargo) {
    if (!Object.prototype.hasOwnProperty.call(cargo, key)) continue;
    const quantity = cargo[key] as number;
    if (Number.isFinite(quantity) && quantity > 0) return false;
  }
  return true;
}

export function cargoAdd(left: Cargo, right: Cargo): Cargo {
  const result: Record<string, number> = {};
  for (const [item, quantity] of Object.entries(left)) {
    const next = cleanQuantity(quantity);
    if (next > 0) result[item] = next;
  }
  for (const [item, quantity] of Object.entries(right)) {
    const next = cleanQuantity((result[item] ?? 0) + cleanQuantity(quantity));
    if (next > 0) result[item] = next;
  }
  return normalizeCargo(result);
}

/** True when `have` covers every positive quantity in `required`. */
export function cargoCovers(required: Cargo, have: Cargo): boolean {
  for (const [item, quantity] of Object.entries(required)) {
    const need = cleanQuantity(quantity);
    if (need <= 0) continue;
    if (cargoGet(have, item) + EPSILON < need) return false;
  }
  return true;
}

/**
 * Subtracts `delta` from `base`. Callers must ensure coverage; uncovered
 * quantities are clamped at zero so malformed data can never create negative
 * cargo, while `cargoCovers` remains the explicit precondition elsewhere.
 */
export function cargoSubtract(base: Cargo, delta: Cargo): Cargo {
  const result: Record<string, number> = {};
  for (const [item, quantity] of Object.entries(base)) {
    const next = cleanQuantity(
      cleanQuantity(quantity) - cleanQuantity(cargoGet(delta, item))
    );
    if (next > 0) result[item] = next;
  }
  return normalizeCargo(result);
}

export function cargoEquals(left: Cargo, right: Cargo): boolean {
  const leftKeys = Object.keys(left).filter((item) => cargoGet(left, item) > 0).sort();
  const rightKeys = Object.keys(right).filter((item) => cargoGet(right, item) > 0).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  for (let index = 0; index < leftKeys.length; index += 1) {
    const key = leftKeys[index]!;
    if (key !== rightKeys[index]) return false;
    if (Math.abs(cargoGet(left, key) - cargoGet(right, key)) > EPSILON) return false;
  }
  return true;
}
