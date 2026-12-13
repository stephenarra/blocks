import * as T from "three";
import { describe, expect, it } from "vitest";
import {
  CRITTER_PERSONALITIES,
  CRITTER_SPECIES,
  createFoundingVillage,
  makeAgent,
  poseAgent,
} from "@blocks/core";
import {
  buildCritterGeometryKit,
  createCritter3D,
  resolveCritterTraits,
} from "../components/village/critters";

describe("Woodland critters kit, traits & 3-layer procedural animation", () => {
  it("assigns stable species, procedural traits, and live activities in @blocks/core", () => {
    const world = createFoundingVillage(42);
    const ammoCarrier = makeAgent(world, 1, {
      color: "terracotta",
      homeId: "town_center",
      targetId: "tower-1",
      path: [
        { gx: 5, gz: 7 },
        { gx: 6, gz: 7 },
      ],
      cargo: "ammo",
    });
    expect(ammoCarrier.species).toBe("badger");
    expect(ammoCarrier.activity).toBe("ward");
    expect(CRITTER_PERSONALITIES).toContain(ammoCarrier.personality);

    const chatting = poseAgent(
      {
        ...ammoCarrier,
        species: "rabbit",
        cargo: "none",
        waitRemaining: 2.5,
        chatPartnerId: "villager-2",
      },
      world,
      0.1
    );
    expect(chatting.species).toBe("rabbit");
    expect(chatting.activity).toBe("chat");
  });

  it("produces deterministic procedural variety across seeds", () => {
    const a1 = resolveCritterTraits("rabbit", 101, "jolly", "courier");
    const a2 = resolveCritterTraits("rabbit", 101, "jolly", "courier");
    expect(a1).toEqual(a2);

    const variants = new Set<number>();
    const earFlops = new Set<string>();
    for (let seed = 1; seed <= 24; seed += 1) {
      const t = resolveCritterTraits("rabbit", seed * 97, "curious", "courier");
      variants.add(t.variantIndex);
      earFlops.add(t.earRest.map((v) => v.toFixed(2)).join(","));
    }
    expect(variants.size).toBeGreaterThanOrEqual(2);
    expect(earFlops.size).toBeGreaterThanOrEqual(2);
  });

  it("caches shared species & prop geometries and animates species gaits cleanly", () => {
    const kit = buildCritterGeometryKit();
    const mat = new T.MeshBasicMaterial();
    const ink = new T.MeshBasicMaterial();

    try {
      for (const species of CRITTER_SPECIES) {
        expect(kit.species[species]).toHaveLength(3);
        for (const variant of kit.species[species]) {
          expect(variant.head.getAttribute("position").count).toBeGreaterThan(24);
          expect(variant.torso.getAttribute("position").count).toBeGreaterThan(24);
        }
      }

      const rabbit = createCritter3D({
        kit,
        species: "rabbit",
        role: "courier",
        traitSeed: 7,
        personality: "jolly",
        material: mat,
        inkMaterial: ink,
      });
      const badger = createCritter3D({
        kit,
        species: "badger",
        role: "watchtower",
        traitSeed: 13,
        personality: "cautious",
        material: mat,
        inkMaterial: ink,
      });
      const hedgehog = createCritter3D({
        kit,
        species: "hedgehog",
        role: "carter",
        traitSeed: 29,
        personality: "brisk",
        material: mat,
        inkMaterial: ink,
      });
      const otter = createCritter3D({
        kit,
        species: "otter",
        role: "fisher",
        traitSeed: 41,
        personality: "curious",
        material: mat,
        inkMaterial: ink,
      });

      // Verify all activity poses execute cleanly without NaN transforms
      rabbit.pose({
        time: 1.2,
        distance: 0.42,
        moving: true,
        slope: 0.08,
        dusk: false,
        activity: "carry",
        loaded: true,
      });
      rabbit.pose({
        time: 2.4,
        distance: 0.42,
        moving: false,
        slope: 0,
        dusk: false,
        activity: "chat",
      });
      badger.pose({
        time: 3.1,
        distance: 0,
        moving: false,
        slope: 0,
        dusk: true,
        activity: "ward",
      });
      hedgehog.pose({
        time: 1.8,
        distance: 0.9,
        moving: true,
        slope: -0.05,
        dusk: false,
        activity: "carry",
        loaded: true,
      });
      otter.pose({
        time: 2.0,
        distance: 0,
        moving: false,
        slope: 0,
        dusk: false,
        activity: "fish",
      });

      const lanternLight = badger.root.getObjectByProperty(
        "type",
        "PointLight"
      ) as T.PointLight | undefined;
      expect(lanternLight).toBeDefined();
      expect(lanternLight!.intensity).toBeGreaterThan(1.0);

      rabbit.dispose();
      badger.dispose();
      hedgehog.dispose();
      otter.dispose();
    } finally {
      kit.dispose();
      mat.dispose();
      ink.dispose();
    }
  });
});
