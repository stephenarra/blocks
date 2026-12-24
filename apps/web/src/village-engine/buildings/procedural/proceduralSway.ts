/**
 * Lightweight procedural motion hooks (shared tick path with laundry).
 */

import * as THREE from "three";

export interface ProceduralSwayPiece {
  object: THREE.Object3D;
  phase: number;
  speed: number;
  amp: number;
  baseRotX: number;
  baseRotZ: number;
}

export function createSwayPiece(
  parent: THREE.Object3D,
  name: string,
  position: readonly [number, number, number],
  phase: number,
  speed: number,
  amp: number
): ProceduralSwayPiece {
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.userData.dynamic = true;
  pivot.position.set(position[0], position[1], position[2]);
  parent.add(pivot);
  return {
    object: pivot,
    phase,
    speed,
    amp,
    baseRotX: 0,
    baseRotZ: 0,
  };
}

export function tickProceduralSway(
  pieces: readonly ProceduralSwayPiece[],
  elapsed: number,
  visible: boolean
): void {
  for (const piece of pieces) {
    piece.object.visible = visible;
    if (!visible) continue;
    const phase = elapsed * piece.speed + piece.phase;
    piece.object.rotation.x =
      piece.baseRotX + Math.sin(phase) * piece.amp * 0.55;
    piece.object.rotation.z =
      piece.baseRotZ + Math.sin(phase * 1.37 + piece.phase) * piece.amp;
  }
}