/**
 * Live village critter rigs.
 *
 * Mounts the sculpted Beatrix Potter Hero Critter for every species and
 * adapts its animation/prop API to the lightweight `CritterRig` contract
 * used by the live village scene and shared critter layers.
 */

import type * as THREE from "three";

import { createFigurineCritter } from "./figurineCritter";
import type {
  CritterGesture,
  CritterWorkshopControls,
} from "./critterWorkshop";
import type { CritterAnimState, CritterPropKind } from "./critterContract";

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
    harvesting?: boolean,
  ): void;
  /** Optional animation-workshop override for live critters. */
  setWorkshop(controls: Partial<CritterWorkshopControls>): void;
  getWorkshop(): Readonly<CritterWorkshopControls>;
  setGesture(gesture: CritterGesture, progress?: number): void;
  getGesture(): CritterGesture;
  dispose(): void;
}

const LOAD_TO_PROP: Record<CritterLoad, CritterPropKind> = {
  none: "none",
  bread: "basket",
  lantern: "lantern",
  timber: "timber",
};

const LOAD_WEIGHT: Record<CritterLoad, number> = {
  none: 0.15,
  bread: 0.45,
  lantern: 0.25,
  timber: 0.75,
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
    // Village critters carry a baked soft contact-shadow disc; skip expensive
    // high-poly GLB shadow-map casting for these tiny background characters.
    modelCastShadow: false,
    // The watercolor post-process already inks critter silhouettes from depth
    // and luminance gradients; skipping the inverted-hull duplicate halves
    // skinned triangle load. Procedural carried props are plenty at this scale
    // and avoid multi-thousand-triangle GLB props per villager.
    includeInkOutline: false,
    useGlbProps: false,
    // Live village critters are tiny on screen, and 4× immigration keeps
    // adding resident rigs. ~30% of the hero triangle budget keeps the
    // silhouette and Mixamo deformation (under 4k triangles per villager)
    // while bounding the late-population triangle growth.
    simplifyRatio: 0.3,
    // Fixed scene-level lantern pool; per-critter PointLights change shader
    // light counts whenever workers/critters appear or hide.
    includeLanternLight: false,
  });
  const scale = SPECIES_SCALE[species];
  hero.group.scale.setScalar(scale);
  let currentLoad: CritterLoad = "none";
  let explicitWorkshop = false;
  hero.setWorkshop?.({
    weight: LOAD_WEIGHT.none,
    contact: true,
    playing: true,
    speed: 1,
    gazeX: 0,
    gazeY: 0,
    propLift: 0,
  });

  const setLoad = (load: CritterLoad): void => {
    currentLoad = load;
    hero.setProp(LOAD_TO_PROP[load]);
    if (!explicitWorkshop) {
      hero.setWorkshop?.({ weight: LOAD_WEIGHT[load] });
    }
  };

  const setPose = (
    walkPhase: number,
    hop: number,
    moving: boolean,
    dusk: boolean,
    dt = 1 / 60,
    chatting = false,
    moveSpeed = 0,
    harvesting = false,
  ): void => {
    let anim: CritterAnimState;
    if (hop > 0.25) {
      anim = "celebrate";
    } else if (moving) {
      // Always play the skeletal walk cycle while translating so critters
      // carrying bread/timber/lanterns never slide stiff-legged.
      anim = "walk";
    } else if (harvesting) {
      anim = "harvest";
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
    setWorkshop(controls) {
      explicitWorkshop = true;
      hero.setWorkshop?.(controls);
    },
    getWorkshop() {
      return (
        hero.getWorkshop?.() ?? {
          playing: true,
          speed: 1,
          weight: LOAD_WEIGHT[currentLoad],
          gazeX: 0,
          gazeY: 0,
          propLift: 0,
          contact: true,
        }
      );
    },
    setGesture(gesture, progress) {
      hero.setGesture?.(gesture, progress);
    },
    getGesture() {
      return hero.getGesture?.() ?? "none";
    },
    dispose: () => {
      hero.dispose();
    },
  };
}
