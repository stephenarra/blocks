import type * as THREE from "three";
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  BLOCK_SIZE,
  clampPosition,
  DEFAULT_GRID_SIZE,
  generatePartId,
  getNextLayerId,
  snapPosition,
} from "@blocks/core";

export const SIZE = DEFAULT_GRID_SIZE;
export { BLOCK_SIZE };

// snap x, y, z to grid
export const snap = (pos: THREE.Vector3): THREE.Vector3 => {
  const [x, y, z] = snapPosition([pos.x, pos.y, pos.z], SIZE);
  return pos.clone().set(x, y, z);
};

export const inBounds = (pos: THREE.Vector3): THREE.Vector3 => {
  const [x, y, z] = clampPosition([pos.x, pos.y, pos.z], SIZE);
  pos.set(x, y, z);
  return pos;
};

export const generateId = generatePartId;

export const getNextId = (prefix: string, existing: string[]) =>
  getNextLayerId(existing, prefix);

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type { ClassValue };
