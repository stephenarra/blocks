/**
 * Live critter contract shared by the live village, the garden layer and the
 * optional Hero Studio harness.
 *
 * This module intentionally contains types only: live critter modules import
 * these contracts instead of `heroCritter.ts`, keeping the procedural Studio
 * vignette/plinth builder out of the live import graph.
 */

import type * as THREE from "three";

import type { VillageMaterialKit } from "../kit";
import type { CritterGesture, CritterWorkshopControls } from "./critterWorkshop";

export type CritterSpecies = "rabbit" | "badger" | "hedgehog" | "otter";
export type CritterAnimState =
  | "idle"
  | "walk"
  | "carry"
  | "chat"
  | "celebrate"
  | "harvest";
export type CritterPropKind = "none" | "basket" | "lantern" | "timber";
export type CritterAccessoryKind =
  | "none"
  | "sunhat"
  | "spectacles"
  | "satchel";

export interface HeroCritterOptions {
  kit?: VillageMaterialKit;
  includeBase?: boolean;
  initialAnim?: CritterAnimState;
  initialProp?: CritterPropKind;
  initialAccessory?: CritterAccessoryKind;
}

export interface HeroCritterInstance {
  group: THREE.Group;
  setAnim(state: CritterAnimState): void;
  setProp(prop: CritterPropKind): void;
  setAccessory(accessory: CritterAccessoryKind): void;
  update(elapsed: number, dt: number, duskFactor: number): void;
  dispose(): void;
  /** Optional animation-workshop controls implemented by figurine critters. */
  setWorkshop?(controls: Partial<CritterWorkshopControls>): void;
  getWorkshop?(): Readonly<CritterWorkshopControls>;
  setGesture?(gesture: CritterGesture, progress?: number): void;
  getGesture?(): CritterGesture;
}
