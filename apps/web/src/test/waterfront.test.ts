import {
  createStarterVillage,
  deriveVillageFeatures,
  getTileAt,
  gridToWorldXZ,
} from "@blocks/core";
import * as T from "three";
import { expect, it } from "vitest";
import { fishingRig } from "@/components/village/fishingRig";
import { bridgeShade, meadowSurface } from "@/components/village/paintedMeadow";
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
