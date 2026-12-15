import { actingPose } from "../components/village/critters/critterActing";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { attachImportedInk, importedPaint, surfaceFinish } from "../components/village/importedPaint";
import * as T from "three";
import { describe, expect, it, vi } from "vitest";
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
import { createCritterFromGLB } from "../components/village/critters/critterGlbRig";
import { treeWidth } from "../components/village/paintedMeadow";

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

describe("Imported watercolor rigs", () => {
  it("shares pigment and bone transforms without taking ownership of source assets", () => {
    const geometry = new T.BoxGeometry();
    const map = new T.Texture();
    const material = new T.MeshStandardMaterial({ map });
    const mesh = new T.SkinnedMesh(geometry, material);
    const bone = new T.Bone();
    mesh.add(bone);
    mesh.bind(new T.Skeleton([bone]));
    const ink = new T.MeshBasicMaterial();
    const hull = attachImportedInk(mesh, ink);
    expect(hull).toBeInstanceOf(T.SkinnedMesh);
    expect((hull as T.SkinnedMesh).skeleton).toBe(mesh.skeleton);
    expect(hull.geometry).toBe(geometry);
    const paint = importedPaint(true);
    const shader = paint.wrap(material, mesh);
    expect(shader).toBeInstanceOf(T.ShaderMaterial);
    expect(paint.wrap(material, mesh)).toBe(shader);
    let disposed = 0;
    shader.addEventListener("dispose", () => disposed++);
    paint.dispose();
    expect(disposed).toBe(1);
    expect(material.map).toBe(map);
    mesh.skeleton.dispose();
    geometry.dispose();
    material.dispose();
    map.dispose();
    ink.dispose();
  });

  it("keeps surface age and stains stable when rain changes", () => {
    const dry = surfaceFinish("bark","willow-17");
    const wet = surfaceFinish("bark","willow-17",true);
    expect(dry.tint.equals(wet.tint)).toBe(true);
    expect(dry.grain.clone().setZ(1).equals(wet.grain)).toBe(true);
    expect(surfaceFinish("bark","willow-18").grain.x).not.toBe(dry.grain.x);
  });

  it.each([
    ["rabbit", "courier", "basket-grip-left", "basket-grip-right"],
    ["hedgehog", "carter", "barrow-grip-left", "barrow-grip-right"],
    ["badger", "warden", "", "staff-grip"],
    ["badger", "watchtower", "", "staff-grip"],
    ["otter", "fisher", "rod-grip-upper", "rod-grip-lower"],
  ] as const)("keeps the painted %s %s in contact through motion and pause", async (species, role, left, right) => {
    const name = species === "rabbit" ? "rabbit_villager" : species;
    const file = readFileSync(new URL(`../../public/models/village/${name}_hero.glb`, import.meta.url));
    // Decode the shipping skeleton and skin in Node without a browser image decoder.
    vi.stubGlobal("self", globalThis);
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1 }));
    const asset = await new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(Uint8Array.from(file).buffer, "")
      .finally(() => vi.unstubAllGlobals());
    const kit = buildCritterGeometryKit();
    const material = new T.MeshBasicMaterial();
    const rig = createCritterFromGLB({
      glb: asset.scene, animations: asset.animations, kit, species,
      role, traitSeed: 3, personality: "curious", dusk: false,
      material, inkMaterial: material,
    });
    const { root } = rig;
    root.scale.setScalar(0.52);
    root.rotation.y = 1.3;
    root.position.set(4, 1, -3);
    const mesh = root.getObjectByName("Critter_Mesh") as T.SkinnedMesh;
    const point = (name: string) =>
      root.worldToLocal(root.getObjectByName(name)!.getWorldPosition(new T.Vector3()));
    let distance = 0;
    const pose = (time: number, dt = 0) => {
      const moving = role !== "fisher" && role !== "watchtower" && time > 0.5 && time < 4.65;
      if (moving) distance += dt * 0.64;
      rig.pose({ time, distance, moving, slope: 0, dusk: role === "watchtower",
        activity: role === "fisher" ? "fish" : moving ? "walk" : "idle", loaded: true });
      root.updateMatrixWorld(true);
    };
    try {
      const vertex = new T.Vector3();
      const tips: number[] = [];
      const weights = mesh.geometry.getAttribute("skinWeight");
      const joints = mesh.geometry.getAttribute("skinIndex");
      const footBones = mesh.skeleton.bones.map(b => b.name.startsWith("Foot_"));
      const soles = Array.from({ length: joints.count }, (_, i) => i)
        .filter(i => footBones[joints.getX(i)]);
      const hands = ([["Left", left], ["Right", right]] as const)
        .filter(([, marker]) => marker)
        .map(([side, marker]) => {
          const forearm = mesh.skeleton.bones.findIndex(b => b.name === "Forearm_" + side[0]);
          const indices: number[] = [];
          for (let i = 0; i < weights.count; i++) {
            for (let j = 0; j < 4; j++) {
              if (joints.getComponent(i, j) === forearm && weights.getComponent(i, j) > 0.9)
                indices.push(i);
            }
          }
          return { side, marker, indices };
        });
      for (let i = 0; i <= 180; i++) {
        pose(i / 30, 1 / 30);
        if (role === "fisher") tips.push(point("rod-tip").y);
        if (i % 6 === 0 && role !== "fisher") {
          let floor = Infinity;
          for (const index of soles) {
            mesh.getVertexPosition(index, vertex);
            floor = Math.min(floor, root.worldToLocal(mesh.localToWorld(vertex)).y);
          }
          expect(floor).toBeGreaterThan(-0.008);
          expect(floor).toBeLessThan(species === "rabbit" ? 0.032 : 0.008);
        }
        for (const { side, marker, indices } of hands) {
          const handle = point(marker);
          expect(point("Grip" + side).distanceTo(handle)).toBeLessThan(0.008);
          if (i % 15 !== 0) continue;
          // A socket can pass while the visible paw hangs at the side.
          let contacts = 0;
          for (const index of indices) {
            mesh.getVertexPosition(index, vertex);
            root.worldToLocal(mesh.localToWorld(vertex));
            if (vertex.distanceTo(handle) < 0.032) contacts++;
          }
          expect(contacts).toBeGreaterThan(5);
        }
      }
      if (role === "fisher") {
        expect(tips[90]!).toBeLessThan(tips[0]!);
        expect(tips[124]!).toBeGreaterThan(tips[0]! + 0.2);
      }
      const head = point("Head");
      const elbow = point("Forearm_L");
      for (let i = 0; i < 10; i++) pose(6);
      expect(point("Head").distanceTo(head)).toBeLessThan(1e-6);
      expect(point("Forearm_L").distanceTo(elbow)).toBeLessThan(1e-6);
    } finally {
      rig.dispose();
      kit.dispose();
      material.dispose();
    }
  });

  it("re-binds AnimationMixer safely when pose() runs after StrictMode dispose()", () => {
    const template = new T.Group();
    const geometry = new T.BoxGeometry(0.4, 0.8, 0.4);
    const mat = new T.MeshStandardMaterial({ color: "#8a7060" });
    const mesh = new T.Mesh(geometry, mat);
    mesh.name = "Body";
    template.add(mesh);

    const idleClip = new T.AnimationClip("Idle", 1, [
      new T.VectorKeyframeTrack("Body.position", [0, 1], [0, 0, 0, 0, 0.05, 0]),
    ]);
    const walkClip = new T.AnimationClip("Walk", 1, [
      new T.VectorKeyframeTrack("Body.position", [0, 1], [0, 0, 0, 0, 0.12, 0]),
    ]);
    const ink = new T.MeshBasicMaterial();

    const kit = buildCritterGeometryKit();
    const rig = createCritterFromGLB({
      glb: template,
      animations: [idleClip, walkClip],
      kit,
      species: "badger",
      role: "courier",
      traitSeed: 11,
      personality: "brisk",
      dusk: false,
      material: mat,
      inkMaterial: ink,
    });

    try {
      // Simulate React 18 StrictMode running cleanup then continuing to tick the same instance
      rig.dispose();
      expect(() => {
        rig.pose({
          time: 0.2,
          distance: 0,
          moving: false,
          slope: 0,
          dusk: false,
          activity: "idle",
        });
        rig.pose({
          time: 0.4,
          distance: 0.15,
          moving: true,
          slope: 0,
          dusk: false,
          activity: "carry",
        });
      }).not.toThrow();
    } finally {
      rig.dispose();
      kit.dispose();
      geometry.dispose();
      mat.dispose();
      ink.dispose();
    }
  });

  it("grows a mature weeping willow beside the founding Town Hall", () => {
    const world = createFoundingVillage(42);
    expect(treeWidth(world, 6, 6)).toBeGreaterThan(3);
  });
});

describe("Storybook acting beats", () => {
  const sample = (species: (typeof CRITTER_SPECIES)[number], time: number) => {
    const role = ({ rabbit: "courier", hedgehog: "carter", otter: "fisher", badger: "warden" } as const)[species];
    const traits = resolveCritterTraits(species, 41, "curious", role);
    return actingPose(
      { time, distance: 0, moving: false, activity: "idle", loaded: true, dusk: false, slope: 0 },
      role, { ...traits, phaseOffset: 0 }
    );
  };

  it("lets the ear lead the rabbit's double take and the shoulders follow", () => {
    expect(sample("rabbit", 1).ear).toBe(1);
    expect(sample("rabbit", 1).yaw).toBe(0);
    expect(sample("rabbit", 1.35).turn).toBeLessThan(sample("rabbit", 1.7).turn);
    expect(sample("rabbit", 2.3).yaw).toBeLessThan(0.01);
    expect(sample("rabbit", 2.6).yaw).toBeGreaterThan(0.2);
    expect(sample("rabbit", 4).pitch).toBeGreaterThan(0.15);
  });

  it("holds the lookout's gaze, shifts banks and checks the barrow before leaning", () => {
    expect(sample("badger", 1.6).yaw).toEqual(sample("badger", 2.4).yaw);
    expect(sample("badger", 4).yaw).toBeLessThan(0);
    expect(sample("hedgehog", 1.35).pitch).toBeGreaterThan(0);
    expect(sample("hedgehog", 1.35).lean).toBe(0);
    expect(sample("hedgehog", 2).lean).toBeGreaterThan(0);
    expect(sample("hedgehog", 3.5).pitch).toBeLessThan(0);
  });

  it("braces after the first bite and follows the raised line before settling", () => {
    expect(sample("otter", 3.16).lean).toBe(0);
    expect(sample("otter", 3.52).lean).toBeGreaterThan(0);
    expect(sample("otter", 4.9).yaw).toBeGreaterThan(0.15);
    expect(sample("otter", 8.99)).toEqual(sample("otter", 0));
    expect(sample("otter", 12.52)).toEqual(sample("otter", 3.52));
  });
});
