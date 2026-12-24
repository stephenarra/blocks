import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  createHeroCritter,
  type CritterAccessoryKind,
  type CritterAnimState,
  type CritterPropKind,
  type CritterSpecies,
} from "../critters/heroCritter";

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

function expectFiniteTransforms(root: THREE.Object3D): void {
  root.traverse((obj) => {
    expect(Number.isFinite(obj.position.x)).toBe(true);
    expect(Number.isFinite(obj.position.y)).toBe(true);
    expect(Number.isFinite(obj.position.z)).toBe(true);
    expect(Number.isFinite(obj.rotation.x)).toBe(true);
    expect(Number.isFinite(obj.rotation.y)).toBe(true);
    expect(Number.isFinite(obj.rotation.z)).toBe(true);
    expect(Number.isFinite(obj.quaternion.x)).toBe(true);
    expect(Number.isFinite(obj.quaternion.y)).toBe(true);
    expect(Number.isFinite(obj.quaternion.z)).toBe(true);
    expect(Number.isFinite(obj.quaternion.w)).toBe(true);
    expect(Number.isFinite(obj.scale.x)).toBe(true);
    expect(Number.isFinite(obj.scale.y)).toBe(true);
    expect(Number.isFinite(obj.scale.z)).toBe(true);
  });
}

function countMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh === true) count += 1;
  });
  return count;
}

function findLanternGlassMaterial(
  root: THREE.Object3D,
): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse((obj) => {
    if (found) return;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh !== true) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials) {
      if (
        material instanceof THREE.MeshStandardMaterial &&
        material.emissive.getHex() === 0xffbe5c
      ) {
        found = material;
        return;
      }
    }
  });
  return found;
}

describe("createHeroCritter", () => {
  it.each(SPECIES)(
    "builds a valid %s group with finite bounds and non-empty meshes",
    (species) => {
      const critter = createHeroCritter(species, 42, { includeBase: true });
      const { group } = critter;

      expect(group).toBeInstanceOf(THREE.Group);
      expect(group.children.length).toBeGreaterThan(0);
      expect(countMeshes(group)).toBeGreaterThan(20);
      expect(group.getObjectByName("carryAnchor")).toBeDefined();
      expect(group.getObjectByName("headPivot")).toBeDefined();
      expect(group.getObjectByName("leftEarPivot")).toBeDefined();
      expect(group.getObjectByName("rightEarPivot")).toBeDefined();

      group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(group);
      expect(Number.isFinite(box.min.x)).toBe(true);
      expect(Number.isFinite(box.min.y)).toBe(true);
      expect(Number.isFinite(box.min.z)).toBe(true);
      expect(Number.isFinite(box.max.x)).toBe(true);
      expect(Number.isFinite(box.max.y)).toBe(true);
      expect(Number.isFinite(box.max.z)).toBe(true);
      expect(box.isEmpty()).toBe(false);

      const size = box.getSize(new THREE.Vector3());
      expect(size.y).toBeGreaterThan(0.45);
      expect(size.y).toBeLessThan(0.76);
      expect(size.x).toBeGreaterThan(0.1);
      expect(size.z).toBeGreaterThan(0.1);

      expectFiniteTransforms(group);
      critter.dispose();
    },
  );

  it.each(SPECIES)(
    "updates %s cleanly across every animation and prop",
    (species) => {
      const critter = createHeroCritter(species, 7, {
        includeBase: false,
        initialAnim: "idle",
        initialProp: "basket",
      });

      const basket = critter.group.getObjectByName("prop-basket");
      const lantern = critter.group.getObjectByName("prop-lantern");
      const timber = critter.group.getObjectByName("prop-timber");
      expect(basket).toBeDefined();
      expect(lantern).toBeDefined();
      expect(timber).toBeDefined();

      for (const anim of ANIMS) {
        critter.setAnim(anim);
        for (const prop of PROPS) {
          critter.setProp(prop);
          expect(basket?.visible).toBe(prop === "basket");
          expect(lantern?.visible).toBe(prop === "lantern");
          expect(timber?.visible).toBe(prop === "timber");

          for (let step = 0; step < 6; step += 1) {
            critter.update(step * 0.37, 0.016, 0);
            expectFiniteTransforms(critter.group);
          }
        }
      }

      critter.dispose();
    },
  );

  it.each(SPECIES)(
    "toggles all four accessories cleanly on %s",
    (species) => {
      const critter = createHeroCritter(species, 7, {
        includeBase: false,
        initialAnim: "idle",
        initialProp: "basket",
      });

      const sunhat = critter.group.getObjectByName("accessory-sunhat");
      const spectacles = critter.group.getObjectByName("accessory-spectacles");
      const satchel = critter.group.getObjectByName("accessory-satchel");
      expect(sunhat).toBeDefined();
      expect(spectacles).toBeDefined();
      expect(satchel).toBeDefined();

      for (const accessory of ACCESSORIES) {
        critter.setAccessory(accessory);
        expect(sunhat?.visible).toBe(accessory === "sunhat");
        expect(spectacles?.visible).toBe(accessory === "spectacles");
        expect(satchel?.visible).toBe(accessory === "satchel");
        critter.update(0.4, 0.016, 0.5);
        expectFiniteTransforms(critter.group);
      }

      critter.dispose();
    },
  );

  it("defaults seed 42 to the sunhat accessory", () => {
    const critter = createHeroCritter("rabbit", 42, { includeBase: false });
    expect(
      critter.group.getObjectByName("accessory-sunhat")?.visible,
    ).toBe(true);
    expect(
      critter.group.getObjectByName("accessory-spectacles")?.visible,
    ).toBe(false);
    expect(critter.group.getObjectByName("accessory-satchel")?.visible).toBe(
      false,
    );
    critter.dispose();
  });

  it.each(SPECIES)(
    "brightens %s lantern honey-glass emissive with dusk",
    (species) => {
      const critter = createHeroCritter(species, 3, {
        includeBase: false,
        initialAnim: "idle",
        initialProp: "lantern",
      });
      const glass = findLanternGlassMaterial(critter.group);
      expect(glass).not.toBeNull();

      critter.update(0, 0.016, 0);
      const dayIntensity = glass!.emissiveIntensity;
      expect(Number.isFinite(dayIntensity)).toBe(true);

      critter.update(0, 0.016, 1);
      const duskIntensity = glass!.emissiveIntensity;
      expect(Number.isFinite(duskIntensity)).toBe(true);
      expect(duskIntensity).toBeGreaterThan(dayIntensity + 0.5);

      critter.update(0, 0.016, 0.5);
      expectFiniteTransforms(critter.group);

      critter.dispose();
    },
  );

  it.each(SPECIES)("disposes %s resources cleanly", (species) => {
    const critter = createHeroCritter(species, 11, { includeBase: true });
    expect(() => {
      critter.dispose();
      critter.dispose();
    }).not.toThrow();
    expect(critter.group.children.length).toBe(0);
  });
});
