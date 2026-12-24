import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_STUDIO_ASSET_ID,
  STUDIO_ASSET_LIST,
  STUDIO_ASSET_IDS,
  STUDIO_ASSETS,
} from "../studio/studio";
import { CRITTER_GESTURES } from "../critters/critterWorkshop";
import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
} from "../critters/heroCritter";

function expectFinite(node: THREE.Object3D): void {
  expect(Number.isFinite(node.position.x)).toBe(true);
  expect(Number.isFinite(node.position.y)).toBe(true);
  expect(Number.isFinite(node.position.z)).toBe(true);
  expect(Number.isFinite(node.scale.x)).toBe(true);
  expect(Number.isFinite(node.scale.y)).toBe(true);
  expect(Number.isFinite(node.scale.z)).toBe(true);
}

describe("Hero Studio workshop assets", () => {
  it("keeps the existing asset ids and defaults compatible", () => {
    expect(STUDIO_ASSET_IDS).toEqual([
      "cottage",
      "workshop",
      "boathouse",
      "mill",
      "smokehouse",
      "kiln",
      "bakery",
      "tower",
      "gatehouse",
      "greenhouse",
      "observatory",
      "townHall",
      "weaver",
      "well",
      "inn",
      "chapel",
      "windmill",
      "lighthouse",
      "market",
      "rabbit",
      "badger",
      "fox",
      "mouse",
      "otter",
    ]);
    expect(DEFAULT_STUDIO_ASSET_ID).toBe("cottage");
    expect(STUDIO_ASSET_LIST.map((asset) => asset.id)).toEqual([
      ...STUDIO_ASSET_IDS,
    ]);
    const buildingEntries = STUDIO_ASSET_LIST.filter(
      (asset) => asset.kind === "building"
    );
    expect(buildingEntries.every((asset) => asset.variation)).toBe(true);
    expect(
      buildingEntries
        .filter((asset) => asset.housingTiers)
        .map((asset) => asset.id)
    ).toEqual(["cottage"]);
    expect(
      buildingEntries
        .filter((asset) => asset.tradeTiers)
        .map((asset) => asset.id)
    ).toEqual([
      "workshop",
      "boathouse",
      "mill",
      "smokehouse",
      "kiln",
      "bakery",
      "tower",
      "gatehouse",
      "greenhouse",
      "observatory",
      "townHall",
      "weaver",
      "well",
      "chapel",
      "windmill",
      "market",
    ]);
  });

  it("exposes workshop and gesture controls on every critter species asset", () => {
    const critterIds = STUDIO_ASSET_LIST.filter(
      (asset) => asset.kind === "critter"
    ).map((asset) => asset.id);
    expect(critterIds).toEqual(["rabbit", "badger", "fox", "mouse", "otter"]);

    const anims: CritterAnimState[] = [
      "idle",
      "walk",
      "carry",
      "chat",
      "celebrate",
      "harvest",
    ];
    const props: CritterPropKind[] = ["none", "basket", "lantern", "timber"];
    const accessories: CritterAccessoryKind[] = [
      "none",
      "sunhat",
      "spectacles",
      "satchel",
    ];

    for (const id of critterIds) {
      const definition = STUDIO_ASSETS[id];
      expect(definition.kind).toBe("critter");
      const instance = definition.create(42, "complete");
      expect(instance.setWorkshop).toBeTypeOf("function");
      expect(instance.getWorkshop).toBeTypeOf("function");
      expect(instance.setGesture).toBeTypeOf("function");
      expect(instance.getGesture).toBeTypeOf("function");

      instance.setWorkshop?.({
        playing: false,
        speed: 9,
        weight: 2,
        gazeX: 2,
        gazeY: -2,
        propLift: 2,
        contact: false,
      });
      expect(instance.getWorkshop?.()).toEqual({
        playing: false,
        speed: 2,
        weight: 1,
        gazeX: 1,
        gazeY: -1,
        propLift: 1,
        contact: false,
      });

      instance.setGesture?.("stumble", 0.4);
      expect(instance.getGesture?.()).toBe("stumble");

      for (const anim of anims) {
        instance.setAnim?.(anim);
        for (const prop of props) {
          instance.setProp?.(prop);
          for (const gesture of CRITTER_GESTURES) {
            instance.setGesture?.(gesture, 0.5);
            instance.setWorkshop?.({
              playing: true,
              speed: 1.2,
              weight: 0.7,
              gazeX: 0.4,
              gazeY: -0.3,
              propLift: 0.6,
              contact: true,
            });
            expect(() => instance.update(0.3, 0.016, 0.4)).not.toThrow();
            expectFinite(instance.group);
          }
        }
      }
      for (const accessory of accessories) {
        instance.setAccessory?.(accessory);
        instance.update(0.5, 0.016, 0.2);
        expectFinite(instance.group);
      }
      instance.dispose();
    }
  });


  it("runs the replayable crate exercise consistently on every critter species", () => {
    const critterIds = STUDIO_ASSET_LIST.filter(
      (asset) => asset.kind === "critter"
    ).map((asset) => asset.id);
    for (const id of critterIds) {
      const instance = STUDIO_ASSETS[id].create(42, "complete");
      expect(instance.setCrateExercise).toBeTypeOf("function");
      expect(instance.getCrateExerciseState).toBeTypeOf("function");
      expect(instance.setCrateExerciseListener).toBeTypeOf("function");
      instance.setWorkshop?.({ playing: false, speed: 1, contact: true });
      const seen: string[] = [];
      instance.setCrateExerciseListener?.((status) => {
        if (status.active) seen.push(status.phase);
      });
      instance.setCrateExercise?.({ active: true, time: 2.8 });
      const grip = instance.getCrateExerciseState?.();
      expect(grip?.active).toBe(true);
      expect(grip?.phase).toBe("grip");
      expect(grip?.crateGrounded).toBe(true);
      expect(grip?.handContact).toBe(true);
      expect(grip?.actorPropVisible).toBe(false);

      instance.setCrateExercise?.({ active: true, time: 5 });
      const carry = instance.getCrateExerciseState?.();
      expect(carry?.phase).toBe("carry");
      expect(carry?.weightTransfer).toBe(1);
      expect(carry?.crateGrounded).toBe(false);

      instance.setCrateExercise?.({ active: true, replay: true });
      expect(instance.getCrateExerciseState?.().time).toBe(0);

      instance.setCrateExercise?.({ active: true, time: 10.5 });
      const settled = instance.getCrateExerciseState?.();
      expect(settled?.phase).toBe("settled");
      expect(settled?.crateGrounded).toBe(true);
      expect(settled?.emptyHanded).toBe(true);
      expect(settled?.separation).toBeGreaterThan(0.35);

      instance.update?.(0.3, 0.016, 0.2);
      expectFinite(instance.group);
      instance.setCrateExercise?.({ active: false });
      expect(instance.getCrateExerciseState?.().active).toBe(false);
      expect(seen.length).toBeGreaterThan(0);
      instance.dispose();
    }
  });
});
