import { describe, expect, it } from "vitest";
import {
  applyVillageCommand,
  createFoundingVillage,
  createStarterVillage,
  deriveVillageClearings,
  deriveVillageLandmarkProgress,
  getDawnCoinBreakdown,
  getLandmarkSummary,
  getVillageFestival,
  getVillageSeason,
  tileKey,
  VILLAGE_CLEARING_KINDS,
  VILLAGE_FESTIVALS,
  VILLAGE_PRESETS,
  VILLAGE_SEASONS,
  VillageWorldSchema,
  type GridCoord,
  type VillageWorld,
} from "../index";

const anchorOf = (world: VillageWorld): GridCoord => {
  const anchor =
    world.buildings["town_center"] ??
    Object.values(world.buildings).find((building) => building.kind === "town_center") ??
    Object.values(world.buildings)[0]!;
  return { gx: anchor.gx, gz: anchor.gz };
};

const corridorFromAnchor = (
  world: VillageWorld,
  target: GridCoord
): GridCoord[] => {
  const anchor = anchorOf(world);
  const cells: GridCoord[] = [];
  let cx = anchor.gx;
  let cz = anchor.gz;
  while (cx !== target.gx) {
    cx += cx < target.gx ? 1 : -1;
    cells.push({ gx: cx, gz: cz });
  }
  while (cz !== target.gz) {
    cz += cz < target.gz ? 1 : -1;
    cells.push({ gx: cx, gz: cz });
  }
  return cells;
};

const drawCells = (world: VillageWorld, cells: GridCoord[]): VillageWorld =>
  applyVillageCommand(world, { type: "draw_path", cells });

describe("village discoverable clearings", () => {
  it("derives 1–2 deterministic land clearings on every preset without overlapping landmarks or buildings", () => {
    for (const preset of VILLAGE_PRESETS) {
      const world = createStarterVillage(preset, 42);
      const first = deriveVillageClearings(world);
      const second = deriveVillageClearings(world);
      expect(first).toEqual(second);
      expect(first.length).toBeGreaterThanOrEqual(1);
      expect(first.length).toBeLessThanOrEqual(2);

      const landmarks = deriveVillageLandmarkProgress(world);
      const landmarkIds = new Set(landmarks.map((l) => `${l.gx},${l.gz}`));
      const buildingCells = new Set(
        Object.values(world.buildings).map((b) => `${b.gx},${b.gz}`)
      );
      for (const clearing of first) {
        expect(VILLAGE_CLEARING_KINDS).toContain(clearing.kind);
        const tile = world.tiles[tileKey(clearing.gx, clearing.gz)];
        expect(tile).toBeDefined();
        expect(tile?.terrain).not.toBe("water");
        expect(landmarkIds.has(`${clearing.gx},${clearing.gz}`)).toBe(false);
        expect(buildingCells.has(`${clearing.gx},${clearing.gz}`)).toBe(false);
      }
    }
  });

  it("keeps clearing positions stable when paths are drawn elsewhere", () => {
    const base = createStarterVillage("meadow_island", 42);
    const before = deriveVillageClearings(base);
    const anchor = anchorOf(base);
    const nearby = { gx: anchor.gx + 1, gz: anchor.gz };
    const updated = drawCells(base, [nearby]);
    const after = deriveVillageClearings(updated);
    expect(after.map((c) => `${c.kind}:${c.gx},${c.gz}`)).toEqual(
      before.map((c) => `${c.kind}:${c.gx},${c.gz}`)
    );
  });

  it("discovers a clearing when connected by path/bridge and adds its Dawn coin bonus", () => {
    let world = createFoundingVillage(42);
    const clearings = deriveVillageClearings(world);
    const dormant = clearings.find((clearing) => !clearing.discovered);
    expect(dormant).toBeDefined();
    const before = getLandmarkSummary(world);
    expect(before.discoveredClearingCount).toBe(
      clearings.filter((clearing) => clearing.discovered).length
    );

    world = drawCells(world, corridorFromAnchor(world, dormant!));
    const after = getLandmarkSummary(world);
    const target = after.clearings.find((clearing) => clearing.id === dormant!.id);
    expect(target?.discovered).toBe(true);
    expect(after.discoveredClearingCount).toBeGreaterThanOrEqual(
      before.discoveredClearingCount + 1
    );
    expect(after.clearingBonusDawnCoins).toBeGreaterThanOrEqual(
      dormant!.bonusDawnCoins
    );
    expect(after.bonusDawnCoins).toBe(
      after.landmarkBaseDawnCoins +
        after.restorationBonusDawnCoins +
        after.clearingBonusDawnCoins
    );

    const dawn = getDawnCoinBreakdown(world, 0);
    expect(dawn.landmarkCoins).toBe(after.bonusDawnCoins);
    expect(dawn.awakenedLandmarkCount).toBe(after.awakenedCount);

    const cells = corridorFromAnchor(world, dormant!);
    const disconnected = applyVillageCommand(world, {
      type: "draw_path",
      cells,
      erase: true,
    });
    const lost = getLandmarkSummary(disconnected);
    expect(lost.clearings.find((site) => site.id === dormant!.id)?.discovered).toBe(false);
    expect(lost.clearingBonusDawnCoins).toBeLessThan(after.clearingBonusDawnCoins);
    const repaired = drawCells(disconnected, cells);
    expect(getDawnCoinBreakdown(repaired, 0).landmarkCoins).toBe(dawn.landmarkCoins);
  });
});

describe("landmark restoration milestones", () => {
  it("progresses restoration stages through paths and bridges and pays milestone coins", () => {
    let world = createFoundingVillage(42);
    const initial = deriveVillageLandmarkProgress(world);
    expect(initial.length).toBeGreaterThanOrEqual(1);
    for (const landmark of initial) {
      expect(landmark.stage).toBe(landmark.connected ? landmark.stage : 0);
      expect(landmark.milestones).toHaveLength(3);
      expect(landmark.milestones.every((m) => typeof m.reached === "boolean")).toBe(
        true
      );
    }

    const target =
      initial.find((landmark) => !landmark.connected) ?? initial[0]!;
    expect(target.stage).toBe(target.connected ? target.stage : 0);

    world = drawCells(world, corridorFromAnchor(world, target));
    const reached = deriveVillageLandmarkProgress(world).find(
      (landmark) => landmark.id === target.id
    )!;
    expect(reached.connected).toBe(true);
    expect(reached.stage).toBeGreaterThanOrEqual(1);
    expect(reached.milestones[0]!.reached).toBe(true);
    expect(reached.nextMilestone?.id).not.toBe("reach");

    // Ring the clearing with connected path/bridge links to finish restoration.
    const buildingCells = new Set(
      Object.values(world.buildings).map((b) => `${b.gx},${b.gz}`)
    );
    const cross: GridCoord[] = [
      { gx: target.gx, gz: target.gz },
      { gx: target.gx + 1, gz: target.gz },
      { gx: target.gx - 1, gz: target.gz },
      { gx: target.gx, gz: target.gz + 1 },
      { gx: target.gx, gz: target.gz - 1 },
    ].filter(
      (cell) =>
        cell.gx >= 0 &&
        cell.gx < world.width &&
        cell.gz >= 0 &&
        cell.gz < world.height &&
        !buildingCells.has(`${cell.gx},${cell.gz}`)
    );
    world = drawCells(world, cross);
    const restored = deriveVillageLandmarkProgress(world).find(
      (landmark) => landmark.id === target.id
    )!;
    expect(restored.stage).toBe(3);
    expect(restored.milestones.every((milestone) => milestone.reached)).toBe(true);
    expect(restored.nextMilestone).toBeNull();
    expect(restored.restorationBonusDawnCoins).toBe(3);

    const summary = getLandmarkSummary(world);
    expect(summary.restorationBonusDawnCoins).toBeGreaterThanOrEqual(3);
    expect(summary.restoredCount).toBeGreaterThanOrEqual(1);
    expect(summary.milestonesReached).toBeGreaterThanOrEqual(3);
    expect(summary.milestonesTotal).toBe(summary.landmarks.length * 3);
  });

  it("works on sandbox worlds without changing saved world data", () => {
    const world = createStarterVillage("willow_bend", 42);
    const snapshot = JSON.stringify(world);
    const summary = getLandmarkSummary(world);
    const clearings = deriveVillageClearings(world);
    expect(summary.landmarks).toHaveLength(summary.landmarks.length);
    expect(summary.clearings).toHaveLength(clearings.length);
    expect(JSON.stringify(world)).toBe(snapshot);

    const parsed = VillageWorldSchema.parse(JSON.parse(snapshot));
    expect(JSON.stringify(parsed)).toBe(snapshot);
    expect(getLandmarkSummary(parsed)).toEqual(summary);
  });
});

describe("seasonal festival dressing", () => {
  it("cycles the four seasonal festivals deterministically and safely", () => {
    expect(VILLAGE_SEASONS).toEqual(["spring", "summer", "autumn", "winter"]);
    expect(getVillageSeason(0)).toBe("spring");
    expect(getVillageSeason(1)).toBe("summer");
    expect(getVillageSeason(2)).toBe("autumn");
    expect(getVillageSeason(3)).toBe("winter");
    expect(getVillageSeason(4)).toBe("spring");
    expect(getVillageSeason(-3)).toBe("spring");
    expect(getVillageSeason(Number.NaN)).toBe("spring");
    expect(getVillageSeason(Number.POSITIVE_INFINITY)).toBe("spring");

    const festivals = VILLAGE_SEASONS.map((season) =>
      getVillageFestival(VILLAGE_SEASONS.indexOf(season))
    );
    expect(new Set(festivals.map((festival) => festival.id)).size).toBe(4);
    expect(new Set(festivals.map((festival) => festival.label)).size).toBe(4);
    for (const festival of festivals) {
      const spec = VILLAGE_FESTIVALS[festival.season];
      expect(festival.id).toBe(spec.id);
      expect(festival.label).toBe(spec.label);
      expect(festival.subtitle.length).toBeGreaterThan(0);
      expect(festival.accentHex).toMatch(/^#[0-9a-f]{6}$/i);
    }
    const later = getVillageFestival(5);
    expect(later.season).toBe("summer");
    expect(later.id).toBe("lantern_fair");
    expect(later.day).toBe(6);
    expect(later.year).toBe(2);
    expect(getVillageFestival(5)).toEqual(later);
  });
});
