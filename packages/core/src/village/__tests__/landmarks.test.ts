import { describe, expect, it } from "vitest";
import {
  applyVillageCommand,
  createFoundingVillage,
  createStarterVillage,
  deriveVillageLandmarks,
  getDawnCoinBreakdown,
  getDormantLandmarksNear,
  getLandmarkSummary,
  tileKey,
  VILLAGE_PRESETS,
} from "../index";

describe("village connectable landmarks", () => {
  it("derives 1–2 deterministic land landmarks on every preset", () => {
    for (const preset of VILLAGE_PRESETS) {
      const world = createStarterVillage(preset, 42);
      const first = deriveVillageLandmarks(world);
      const second = deriveVillageLandmarks(world);
      expect(first).toEqual(second);
      expect(first.length).toBeGreaterThanOrEqual(1);
      expect(first.length).toBeLessThanOrEqual(2);
      for (const landmark of first) {
        const tile = world.tiles[tileKey(landmark.gx, landmark.gz)];
        expect(tile).toBeDefined();
        expect(tile?.terrain).not.toBe("water");
      }
    }
  });

  it("keeps landmark positions stable when placing buildings or paths elsewhere", () => {
    const base = createStarterVillage("meadow_island", 42);
    const before = deriveVillageLandmarks(base);
    expect(before.length).toBeGreaterThanOrEqual(1);

    const updated = applyVillageCommand(base, {
      type: "draw_path",
      cells: [
        { gx: 9, gz: 10 },
        { gx: 10, gz: 10 },
      ],
    });
    const after = deriveVillageLandmarks(updated);
    expect(after.map((l) => `${l.kind}:${l.gx},${l.gz}`)).toEqual(
      before.map((l) => `${l.kind}:${l.gx},${l.gz}`)
    );
  });

  it("awakens a landmark when connected by path/bridge and pays Dawn coins", () => {
    let world = createFoundingVillage(42);
    const initial = deriveVillageLandmarks(world);
    const dormant = initial.find((l) => !l.connected) ?? initial[0]!;
    expect(dormant).toBeDefined();

    const beforeDawn = getDawnCoinBreakdown(world, 0);
    const anchor =
      world.buildings["town_center"] ?? Object.values(world.buildings)[0]!;

    // Draw a direct path/bridge corridor from anchor to the landmark
    const cells: { gx: number; gz: number }[] = [];
    let cx = anchor.gx;
    let cz = anchor.gz;
    while (cx !== dormant.gx) {
      cx += cx < dormant.gx ? 1 : -1;
      cells.push({ gx: cx, gz: cz });
    }
    while (cz !== dormant.gz) {
      cz += cz < dormant.gz ? 1 : -1;
      cells.push({ gx: cx, gz: cz });
    }
    world = applyVillageCommand(world, { type: "draw_path", cells });

    const afterSummary = getLandmarkSummary(world);
    const target = afterSummary.landmarks.find((l) => l.id === dormant.id);
    expect(target?.connected).toBe(true);
    expect(afterSummary.awakenedCount).toBeGreaterThanOrEqual(1);
    expect(afterSummary.bonusDawnCoins).toBeGreaterThanOrEqual(
      dormant.bonusDawnCoins
    );

    const afterDawn = getDawnCoinBreakdown(world, 0);
    expect(afterDawn.landmarkCoins).toBe(afterSummary.bonusDawnCoins);
    expect(afterDawn.total).toBeGreaterThanOrEqual(beforeDawn.total);
  });

  it("reports dormant landmarks near a candidate placement cell", () => {
    const world = createStarterVillage("meadow_island", 42);
    const dormant = deriveVillageLandmarks(world).find((l) => !l.connected);
    if (!dormant) return;
    const nearby = getDormantLandmarksNear(
      world,
      Math.max(0, dormant.gx - 1),
      dormant.gz,
      1
    );
    expect(nearby.some((l) => l.id === dormant.id)).toBe(true);
  });
});
