import type * as THREE from "three";
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  BLOCK_SIZE,
  clampPosition,
  DEFAULT_GRID_SIZE,
  DEFAULT_WORLD_BOUNDS,
  generatePartId,
  getNextLayerId,
  snapPosition,
  type WorldBounds,
} from "@blocks/core";

export const SIZE = DEFAULT_GRID_SIZE;
export { BLOCK_SIZE, type ClassValue };

// snap x, y, z to grid within active WorldBounds (supports 1x, 0.5x, 0.25x detail steps)
export const snap = (
  pos: THREE.Vector3,
  bounds: WorldBounds = DEFAULT_WORLD_BOUNDS,
  step = 1
): THREE.Vector3 => {
  const [x, y, z] = snapPosition([pos.x, pos.y, pos.z], bounds, step);
  return pos.clone().set(x, y, z);
};

export const inBounds = (
  pos: THREE.Vector3,
  bounds: WorldBounds = DEFAULT_WORLD_BOUNDS
): THREE.Vector3 => {
  const [x, y, z] = clampPosition([pos.x, pos.y, pos.z], bounds);
  pos.set(x, y, z);
  return pos;
};

export const generateId = generatePartId;

export const getNextId = (prefix: string, existing: string[]) =>
  getNextLayerId(existing, prefix);

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
