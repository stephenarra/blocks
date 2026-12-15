import {
  createFoundingVillage,
  createStarterVillage,
  deriveVillageFeatures,
  getTileAt,
  gridToWorldXZ,
} from "@blocks/core";
import * as T from "three";
import { expect, it } from "vitest";
import { fishingRig } from "@/components/village/fishingRig";
import { bridgeShade, collectRimWaterfalls, floatingIslandUnderside, meadowInk, meadowSurface } from "@/components/village/paintedMeadow";
import { buildVillageField } from "@/components/village/villageField";
import {
  castDistance,
  duckTrack,
  fisherScale,
  fishingSpots,
  surfaceY,
} from "@/components/village/waterfront";

it.each(["willow_bend", "harbor_cove"] as const)(
  "grounds fishing spots and keeps ducks clear on %s",
  (preset) => {
    const world = createStarterVillage(preset);
    const features = deriveVillageFeatures(world);
    const field = buildVillageField(world, features);
    const surface = meadowSurface(world, field, features.bridges);
    const spots = fishingSpots(world, features, surface);
    expect(spots).toHaveLength(2);
    expect(fishingSpots(world, features, surface)).toEqual(spots);
    const mesh = new T.Mesh(surface, new T.MeshBasicMaterial());
    const hits = spots.map((s) => {
      const x = s.x + Math.sin(s.rotY) * castDistance,
        z = s.z + Math.cos(s.rotY) * castDistance;
      for (const [wx, wz, y] of [
        [s.x, s.z, s.seatY],
        [x, z, s.waterY],
      ] as const) {
        const ray = new T.Raycaster(
          new T.Vector3(wx, 3, wz),
          new T.Vector3(0, -1, 0)
        );
        expect(ray.intersectObject(mesh)[0]!.point.y).toBeCloseTo(y, 5);
      }
      expect(s.seatY).toBeGreaterThan(0.2);
      expect(s.waterY).toBeCloseTo(-0.035);
      return { x, z };
    });
    const cells = [];
    for (let gz = 0; gz < world.height; gz++)
      for (let gx = 0; gx < world.width; gx++) {
        const tile = getTileAt(world, gx, gz);
        if (tile.terrain !== "water" || tile.hasPath) continue;
        const [x, z] = gridToWorldXZ(gx, gz, world.width, world.height);
        if (
          Math.hypot(x, z) < 7.2 &&
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(
            ([i, j]) => getTileAt(world, gx + i!, gz + j!).terrain !== "water"
          )
        )
          cells.push({ x, z });
      }
    const track = duckTrack(cells, spots, surface);
    expect(track.length).toBeGreaterThanOrEqual(4);
    track.slice(1).forEach(([x, z], i) => {
      const [a, b] = track[i]!;
      for (let j = 0; j <= 24; j++) {
        const u = a + ((x - a) * j) / 24,
          v = b + ((z - b) * j) / 24;
        expect(surfaceY(surface, u, v)).toBeLessThan(-0.025);
        for (const f of hits)
          expect(Math.hypot(u - f.x, v - f.z)).toBeGreaterThan(0.24);
      }
    });
    field.dispose();
    surface.dispose();
    mesh.material.dispose();
  }
);
it("holds its pose when paused and returns the float to the brook after a tug", () => {
  const root = new T.Group(),
    head = new T.Object3D(),
    material = new T.MeshBasicMaterial();
  const rig = fishingRig(root, material, 0.31);
  const float = root.getObjectByName("brook-float")!;
  const ripple = root.getObjectByName("float-ripple")!;
  rig.update(3.2, head);
  expect(ripple.visible).toBe(true);
  const pose = float.position.clone();
  rig.update(3.2, head);
  expect(float.position).toEqual(pose);
  rig.update(4.12, head);
  expect(float.position.y * fisherScale).toBeGreaterThan(-0.25);
  rig.update(6.5, head);
  expect(float.position.y * fisherScale).toBeCloseTo(-0.31, 2);
  expect(ripple.visible).toBe(false);
  rig.dispose();
  material.dispose();
});

it("shades every crossing along its deck and clears the wash on removal", () => {
  const surface = new T.PlaneGeometry(10, 10, 100, 100).rotateX(-Math.PI / 2);
  const east = { gx: 2, gz: 2, deckY: 0.28, orientation: "ew" } as const;
  const north = { gx: 7, gz: 7, deckY: 0.28, orientation: "ns" } as const;
  const shade = bridgeShade(surface, [east, north]);
  for (const center of [25 * 101 + 25, 75 * 101 + 75])
    expect(shade.getX(center)).toBe(1);
  expect(shade.getX(25 * 101 + 30)).toBeGreaterThan(shade.getX(30 * 101 + 25));
  expect(shade.getX(75 * 101 + 80)).toBeLessThan(shade.getX(80 * 101 + 75));
  expect(bridgeShade(surface, []).array.every((v) => v === 0)).toBe(true);
  surface.dispose();
});

it.each(["founding", "willow_bend"] as const)(
  "keeps the waterfall on the painted brook and the limestone below the turf on %s",
  (preset) => {
    const world = preset === "founding" ? createFoundingVillage() : createStarterVillage(preset);
    const features = deriveVillageFeatures(world);
    const field = buildVillageField(world, features);
    const surface = meadowSurface(world, field, features.bridges);
    const rock = floatingIslandUnderside(world, field);
    try {
      const falls = collectRimWaterfalls(world);
      expect(falls).toHaveLength(1);
      const mouth = falls[0]!;
      expect(Math.hypot(mouth.outX, mouth.outZ)).toBeCloseTo(1);
      expect(surfaceY(surface, mouth.x, mouth.z)).toBeCloseTo(mouth.y, 2);
      rock.computeBoundingBox();
      expect(rock.boundingBox!.min.y).toBeLessThan(-4);
      expect(rock.boundingBox!.max.y).toBeLessThan(1.2);
      expect(rock.getAttribute("uv").count).toBe(rock.getAttribute("position").count);
    } finally {
      rock.dispose();
      surface.dispose();
      field.dispose();
    }
  }
);

it.each(["willow_bend", "harbor_cove"] as const)(
  "keeps the turf finite and the limestone continuous around %s",
  (preset) => {
    const world = createStarterVillage(preset);
    const features = deriveVillageFeatures(world);
    const field = buildVillageField(world, features);
    const surface = meadowSurface(world, field, features.bridges);
    const turf = meadowInk(world, field, surface);
    const rock = floatingIslandUnderside(world, field);
    const mesh = new T.Mesh(rock, new T.MeshBasicMaterial());
    try {
      for (const geometry of [rock, turf]) {
        for (const attribute of Object.values(geometry.attributes))
          expect(attribute.array.every(Number.isFinite)).toBe(true);
      }
      const uv = rock.getAttribute("uv");
      const index = rock.getIndex()!;
      let maxSpan = 0;
      for (let i = 0; i < index.count; i += 3) {
        const u = [0, 1, 2].map((j) => uv.getX(index.getX(i + j)));
        maxSpan = Math.max(maxSpan, Math.max(...u) - Math.min(...u));
      }
      expect(maxSpan).toBeLessThan(0.1);
      const outside = Math.hypot(world.width, world.height) / 2 + 1;
      for (let i = 0; i < 36; i++) {
        const a = (i + 0.5) * Math.PI / 18;
        const out = new T.Vector3(Math.cos(a), 0, Math.sin(a));
        const origin = out.clone().multiplyScalar(outside).setY(-1);
        const hit = new T.Raycaster(origin, out.negate()).intersectObject(mesh)[0];
        expect(hit?.distance).toBeLessThan(outside - 6);
      }
    } finally {
      mesh.material.dispose();
      turf.dispose();
      rock.dispose();
      surface.dispose();
      field.dispose();
    }
  }
);
