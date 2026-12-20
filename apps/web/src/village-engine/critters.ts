/**
 * Live village critter rigs.
 *
 * Mounts the sculpted Beatrix Potter Hero Critter for every species and
 * adapts its animation/prop API to the lightweight `CritterRig` contract
 * used by `life.ts`.
 */

import type * as THREE from "three";

import { createFigurineCritter } from "./figurineCritter";
import type { CritterAnimState, CritterPropKind } from "./heroCritter";

export type CritterSpecies =
  | "rabbit"
  | "badger"
  | "hedgehog"
  | "otter"
  | "fox"
  | "mouse";

export type CritterLoad = "none" | "bread" | "timber" | "lantern";

export interface CritterRig {
  group: THREE.Group;
  species: CritterSpecies;
  setLoad(load: CritterLoad): void;
  setPose(
    walkPhase: number,
    hop: number,
    moving: boolean,
    dusk: boolean,
    dt?: number,
    chatting?: boolean,
    moveSpeed?: number,
  ): void;
  dispose(): void;
}

const LOAD_TO_PROP: Record<CritterLoad, CritterPropKind> = {
  none: "none",
  bread: "basket",
  lantern: "lantern",
  timber: "timber",
};

const SPECIES_GLB: Record<CritterSpecies, string> = {
  rabbit: "/models/village/hero/rabbit-mixamo.glb",
  badger: "/models/village/hero/badger-mixamo.glb",
  otter: "/models/village/hero/otter-mixamo.glb",
  fox: "/models/village/hero/fox-mixamo.glb",
  mouse: "/models/village/hero/mouse-mixamo.glb",
  // Temporarily use Fox until the slimmer-jacket Hedgehog is run in the next Colab batch.
  hedgehog: "/models/village/hero/fox-mixamo.glb",
};

const SPECIES_SCALE: Record<CritterSpecies, number> = {
  rabbit: 0.58,
  badger: 0.62,
  otter: 0.57,
  fox: 0.61,
  mouse: 0.48,
  hedgehog: 0.55,
};

export function createCritterRig(
  species: CritterSpecies,
  _seed: number,
): CritterRig {
  const hero = createFigurineCritter(SPECIES_GLB[species], {
    includeBase: false,
    initialAnim: "idle",
    initialProp: "none",
    useSkeletalClips: true,
  });
  const scale = SPECIES_SCALE[species];
  hero.group.scale.setScalar(scale);
  let currentLoad: CritterLoad = "none";

  const setLoad = (load: CritterLoad): void => {
    currentLoad = load;
    hero.setProp(LOAD_TO_PROP[load]);
  };

  const setPose = (
    walkPhase: number,
    hop: number,
    moving: boolean,
    dusk: boolean,
    dt = 1 / 60,
    chatting = false,
    moveSpeed = 0,
  ): void => {
    let anim: CritterAnimState;
    if (hop > 0.25) {
      anim = "celebrate";
    } else if (moving) {
      // Always play the skeletal walk cycle while translating so critters
      // carrying bread/timber/lanterns never slide stiff-legged.
      anim = "walk";
    } else if (chatting) {
      anim = "chat";
    } else if (currentLoad !== "none") {
      anim = "carry";
    } else {
      anim = "idle";
    }
    hero.setAnim(anim);
    // Match walk cadence to ground travel speed and species stride length.
    const speedScale =
      anim === "walk" && moveSpeed > 0
        ? Math.max(0.75, Math.min(1.85, (moveSpeed / 0.52) * (0.58 / scale)))
        : 1;
    hero.update(walkPhase * 0.35, dt * speedScale, dusk ? 1 : 0);
  };

  return {
    group: hero.group,
    species,
    setLoad,
    setPose,
    dispose: () => {
      hero.dispose();
    },
  };
}
