import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  createHeroCritter,
  type CritterAccessoryKind,
  type CritterAnimState,
  type CritterPropKind,
  type CritterSpecies,
} from "../critters/heroCritter";
import { CRITTER_GESTURES } from "../critters/critterWorkshop";

const SPECIES: CritterSpecies[] = ["rabbit", "badger", "hedgehog", "otter"];
const ANIMS: CritterAnimState[] = [
  "idle",
  "walk",
  "carry",
  "chat",
  "celebrate",
  "harvest",
];
const PROPS: CritterPropKind[] = ["none", "basket", "lantern", "timber"];
const ACCESSORIES: CritterAccessoryKind[] = [
  "none",
  "sunhat",
  "spectacles",
  "satchel",
];
const WORKSHOPS = [
  { playing: true, speed: 1, weight: 0.2, gazeX: 0, gazeY: 0, propLift: 0, contact: true },
  { playing: true, speed: 1.8, weight: 0.9, gazeX: 0.8, gazeY: -0.6, propLift: 0.8, contact: true },
  { playing: false, speed: 0.5, weight: 0.5, gazeX: -1, gazeY: 1, propLift: 1, contact: false },
] as const;

function expectFinite(node: THREE.Object3D): void {
  expect(Number.isFinite(node.position.x)).toBe(true);
  expect(Number.isFinite(node.position.y)).toBe(true);
  expect(Number.isFinite(node.position.z)).toBe(true);
  expect(Number.isFinite(node.rotation.x)).toBe(true);
  expect(Number.isFinite(node.rotation.y)).toBe(true);
  expect(Number.isFinite(node.rotation.z)).toBe(true);
  expect(Number.isFinite(node.scale.x)).toBe(true);
  expect(Number.isFinite(node.scale.y)).toBe(true);
  expect(Number.isFinite(node.scale.z)).toBe(true);
}

describe("heroCritter workshop & gestures", () => {
  it.each(SPECIES)(
    "updates %s across every animation, prop, gesture, accessory and workshop preset",
    (species) => {
      const critter = createHeroCritter(species, 42, {
        includeBase: false,
        initialAnim: "idle",
        initialProp: "none",
      });
      expect(critter.setWorkshop).toBeTypeOf("function");
      expect(critter.getWorkshop).toBeTypeOf("function");
      expect(critter.setGesture).toBeTypeOf("function");
      expect(critter.getGesture).toBeTypeOf("function");
      const headPivot = critter.group.getObjectByName("headPivot")!;
      const carryAnchor = critter.group.getObjectByName("carryAnchor")!;
      const rightHand = critter.group.getObjectByName("rightHandAnchor")!;

      let index = 0;
      for (const anim of ANIMS) {
        critter.setAnim(anim);
        for (const prop of PROPS) {
          critter.setProp(prop);
          for (const gesture of CRITTER_GESTURES) {
            critter.setGesture!(gesture, 0.5);
            critter.setWorkshop!(WORKSHOPS[index % WORKSHOPS.length]!);
            index += 1;
            expect(() => critter.update(0.4, 0.016, 0.3)).not.toThrow();
            expectFinite(headPivot);
            expectFinite(carryAnchor);
            expectFinite(rightHand);
            expectFinite(critter.group);
          }
        }
      }
      for (const accessory of ACCESSORIES) {
        critter.setAccessory(accessory);
        critter.setWorkshop!({ playing: true, speed: 1, weight: 0.4 });
        critter.update(0.8, 0.016, 0.5);
        expectFinite(critter.group);
      }
      critter.dispose();
    }
  );

  it("layers gaze, weight, prop lift and gestures onto the procedural rig", () => {
    const critter = createHeroCritter("rabbit", 7, {
      includeBase: false,
      initialAnim: "idle",
      initialProp: "basket",
    });
    const headPivot = critter.group.getObjectByName("headPivot")!;
    const torso = critter.group.getObjectByName("torso")!;
    const basket = critter.group.getObjectByName("prop-basket")!;

    critter.setWorkshop!({
      playing: false,
      gazeX: 0,
      gazeY: 0,
      weight: 0,
      propLift: 0,
    });
    critter.update(0, 0, 0);
    const neutralHeadY = headPivot.rotation.y;
    const neutralTorsoX = torso.rotation.x;
    const neutralBasketY = basket.position.y;

    critter.setWorkshop!({ gazeX: 1, gazeY: 0.5 });
    critter.update(0, 0, 0);
    expect(headPivot.rotation.y).toBeGreaterThan(neutralHeadY + 0.1);
    expect(headPivot.rotation.x).toBeGreaterThan(0);

    critter.setWorkshop!({ weight: 1, gazeX: 0, gazeY: 0 });
    critter.setAnim("walk");
    critter.update(0, 0, 0);
    expect(torso.rotation.x).toBeGreaterThan(neutralTorsoX);

    critter.setProp("timber");
    critter.setWorkshop!({ playing: true, speed: 1, weight: 0, propLift: 1 });
    critter.update(0.016, 0.016, 0);
    const timber = critter.group.getObjectByName("prop-timber")!;
    expectFinite(timber);
    critter.setProp("basket");
    critter.update(0.016, 0.016, 0);
    critter.setProp("basket");
    critter.setWorkshop!({ propLift: 1 });
    for (let i = 0; i < 30; i += 1) {
      critter.update(0.05 + i * 0.05, 0.05, 0);
    }
    expect(basket.position.y).toBeGreaterThan(neutralBasketY + 0.02);

    critter.setGesture!("cheer", 0.5);
    expect(critter.getGesture?.()).toBe("cheer");
    critter.update(1.8, 0.05, 0);
    expectFinite(basket);
    expect(critter.getWorkshop?.().weight).toBe(0);
    critter.dispose();
  });
});
