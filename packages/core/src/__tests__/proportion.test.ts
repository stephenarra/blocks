import { describe, expect, it } from "vitest";
import { getPartDefinition } from "../parts";
import {
  areSolidsFaceAdjacent,
  getOccupancyCells,
  getProportionPreset,
  PROPORTION_PRESETS,
  PROPORTION_QUANTUM,
  quantumKey,
  resolveSolid,
  rotateScale,
  snapCenterForAxis,
  snapPositionForScale,
  snapStepForExtent,
  solidsOverlap,
  type SolidInput,
} from "../proportion";

const solid = (
  kind: string,
  position: [number, number, number],
  extras?: {
    scale?: [number, number, number];
    rotation?: [number, number, number];
  }
): SolidInput => ({
  kind,
  position,
  rotation: extras?.rotation ?? [0, 0, 0],
  ...(extras?.scale ? { scale: extras.scale } : {}),
});

const cellSet = (part: SolidInput) => new Set(getOccupancyCells(part));

const sharesCell = (a: SolidInput, b: SolidInput) => {
  const left = cellSet(a);
  for (const key of getOccupancyCells(b)) {
    if (left.has(key)) return true;
  }
  return false;
};

describe("proportion presets", () => {
  it("lists the eight proportion presets", () => {
    expect(PROPORTION_QUANTUM).toBe(0.25);
    expect(PROPORTION_PRESETS.map((preset) => preset.id)).toEqual([
      "brick",
      "plate",
      "slab",
      "panel",
      "post",
      "beam",
      "arch",
      "slope",
    ]);
    expect(getProportionPreset("brick")).toMatchObject({
      kind: "cube",
      occupancy: "solid",
    });
    expect(getProportionPreset("brick")?.scale).toBeUndefined();
    expect(getProportionPreset("plate")).toMatchObject({
      kind: "plate",
      scale: [1, 0.25, 1],
      occupancy: "solid",
    });
    expect(getProportionPreset("slab")).toMatchObject({
      kind: "plate",
      scale: [1, 0.5, 1],
      occupancy: "solid",
    });
    expect(getProportionPreset("panel")).toMatchObject({
      kind: "cube",
      scale: [0.25, 1, 1],
      occupancy: "solid",
    });
    expect(getProportionPreset("post")).toMatchObject({
      kind: "cylinder",
      scale: [0.25, 1, 0.25],
      occupancy: "solid",
    });
    expect(getProportionPreset("beam")).toMatchObject({
      kind: "cube",
      scale: [1, 0.25, 0.25],
      occupancy: "solid",
    });
    expect(getProportionPreset("arch")).toMatchObject({
      kind: "arch",
      occupancy: "shell",
    });
    expect(getProportionPreset("arch")?.scale).toBeUndefined();
    expect(getProportionPreset("slope")).toMatchObject({
      kind: "wedge",
      occupancy: "solid",
    });
    expect(getProportionPreset("missing")).toBeUndefined();
  });

  it("marks arches as shells and treats other parts as solid by default", () => {
    expect(getPartDefinition("arch").occupancy).toBe("shell");
    expect(getPartDefinition("cube").occupancy ?? "solid").toBe("solid");
    expect(getPartDefinition("plate").occupancy ?? "solid").toBe("solid");
  });
});

describe("rotateScale", () => {
  const scale: [number, number, number] = [1, 0.25, 0.5];

  it("permutes extents for quarter turns on X, Y, and Z", () => {
    expect(rotateScale(scale)).toEqual([1, 0.25, 0.5]);
    expect(rotateScale(scale, [0, 0, 0])).toEqual([1, 0.25, 0.5]);

    expect(rotateScale(scale, [1, 0, 0])).toEqual([1, 0.5, 0.25]);
    expect(rotateScale(scale, [2, 0, 0])).toEqual([1, 0.25, 0.5]);
    expect(rotateScale(scale, [3, 0, 0])).toEqual([1, 0.5, 0.25]);

    expect(rotateScale(scale, [0, 1, 0])).toEqual([0.5, 0.25, 1]);
    expect(rotateScale(scale, [0, 2, 0])).toEqual([1, 0.25, 0.5]);
    expect(rotateScale(scale, [0, 3, 0])).toEqual([0.5, 0.25, 1]);

    expect(rotateScale(scale, [0, 0, 1])).toEqual([0.25, 1, 0.5]);
    expect(rotateScale(scale, [0, 0, 2])).toEqual([1, 0.25, 0.5]);
    expect(rotateScale(scale, [0, 0, 3])).toEqual([0.25, 1, 0.5]);
  });

  it("composes X and Y turns in XYZ Euler order", () => {
    expect(rotateScale(scale, [1, 1, 0])).toEqual([0.5, 1, 0.25]);
  });
});

describe("resolveSolid", () => {
  it("keeps bricks centered on their unit cube", () => {
    expect(resolveSolid(solid("cube", [1, 2, 3]))).toEqual({
      center: [1, 2, 3],
      size: [1, 1, 1],
      halfExtents: [0.5, 0.5, 0.5],
      occupancy: "solid",
      isLegacyPlate: false,
    });
  });

  it("keeps explicit plates centered, including half-height slabs", () => {
    expect(resolveSolid(solid("plate", [0, 0, 0], { scale: [1, 0.25, 1] }))).toEqual({
      center: [0, 0, 0],
      size: [1, 0.25, 1],
      halfExtents: [0.5, 0.125, 0.5],
      occupancy: "solid",
      isLegacyPlate: false,
    });
    expect(resolveSolid(solid("plate", [0, 0, 0], { scale: [1, 0.5, 1] })).center).toEqual([
      0, 0, 0,
    ]);
  });

  it("shifts legacy unit plates onto the baked mesh and Rapier offset", () => {
    expect(resolveSolid(solid("plate", [0, 0, 0]))).toEqual({
      center: [0, -0.25, 0],
      size: [1, 0.5, 1],
      halfExtents: [0.5, 0.25, 0.5],
      occupancy: "solid",
      isLegacyPlate: true,
    });
    expect(resolveSolid(solid("plate", [2, 1, -1], { rotation: [0, 0, 1] }))).toMatchObject({
      center: [2.25, 1, -1],
      size: [0.5, 1, 1],
      isLegacyPlate: true,
    });
    expect(resolveSolid(solid("plate", [0, 0, 0], { rotation: [2, 0, 0] })).center).toEqual([
      0, 0.25, 0,
    ]);
  });

  it("resolves panels, posts, and arches in world space", () => {
    expect(resolveSolid(solid("cube", [0, 0, 0], { scale: [0.25, 1, 1] }))).toMatchObject({
      center: [0, 0, 0],
      size: [0.25, 1, 1],
      occupancy: "solid",
      isLegacyPlate: false,
    });
    expect(
      resolveSolid(solid("cube", [0, 0, 0], { scale: [0.25, 1, 1], rotation: [0, 0, 1] })).size
    ).toEqual([1, 0.25, 1]);
    expect(
      resolveSolid(solid("cylinder", [0, 0, 0], { scale: [0.25, 1, 0.25], rotation: [1, 0, 0] }))
        .size
    ).toEqual([0.25, 0.25, 1]);
    expect(resolveSolid(solid("arch", [4, 0, 1]))).toEqual({
      center: [4, 0, 1],
      size: [1, 1, 1],
      halfExtents: [0.5, 0.5, 0.5],
      occupancy: "shell",
      isLegacyPlate: false,
    });
  });
});

describe("getOccupancyCells", () => {
  const brick = solid("cube", [0, 0, 0]);
  const stackedPlates = [-0.375, -0.125, 0.125, 0.375].map((y) =>
    solid("plate", [0, y, 0], { scale: [1, 0.25, 1] })
  );

  it("gives a unit brick 64 quanta", () => {
    expect(getOccupancyCells(brick)).toHaveLength(64);
    expect(cellSet(brick).has(quantumKey(-2, -2, -2))).toBe(true);
    expect(cellSet(brick).has(quantumKey(1, 1, 1))).toBe(true);
    expect(cellSet(brick).has(quantumKey(2, 0, 0))).toBe(false);
  });

  it("stacks four plates inside one brick without overlap", () => {
    const union = new Set<string>();
    for (let i = 0; i < stackedPlates.length; i++) {
      const plate = stackedPlates[i]!;
      expect(getOccupancyCells(plate)).toHaveLength(16);
      expect(sharesCell(brick, plate)).toBe(true);
      expect(solidsOverlap(brick, plate)).toBe(true);
      for (let j = i + 1; j < stackedPlates.length; j++) {
        const other = stackedPlates[j]!;
        expect(sharesCell(plate, other)).toBe(false);
        expect(solidsOverlap(plate, other)).toBe(false);
      }
      for (const key of getOccupancyCells(plate)) union.add(key);
    }
    expect(union).toEqual(cellSet(brick));
  });

  it("overlaps a legacy unit plate with the brick that contains it", () => {
    const legacy = solid("plate", [0, 0, 0]);
    expect(getOccupancyCells(legacy)).toHaveLength(32);
    expect(sharesCell(brick, legacy)).toBe(true);
    expect(solidsOverlap(brick, legacy)).toBe(true);
  });

  it("keeps a lattice-aligned panel and the neighboring post disjoint", () => {
    const panel = solid("cube", [-0.375, 0, 0], { scale: [0.25, 1, 1] });
    const post = solid("cylinder", [-0.125, 0, 0], { scale: [0.25, 1, 0.25] });
    expect(sharesCell(panel, post)).toBe(false);
    expect(solidsOverlap(panel, post)).toBe(false);
    expect(areSolidsFaceAdjacent(resolveSolid(panel), resolveSolid(post))).toBe(true);
  });

  it("leaves the arch doorway open and the jambs solid", () => {
    const arch = solid("arch", [0, 0, 0]);
    const cells = cellSet(arch);
    expect(cells.size).toBe(56);
    for (const qz of [-2, -1, 0, 1]) {
      expect(cells.has(quantumKey(-1, -2, qz))).toBe(false);
      expect(cells.has(quantumKey(0, -2, qz))).toBe(false);
      expect(cells.has(quantumKey(-2, -2, qz))).toBe(true);
      expect(cells.has(quantumKey(1, -2, qz))).toBe(true);
    }
    expect(cells.has(quantumKey(0, -1, 0))).toBe(true);

    const inDoorway = solid("cube", [0.125, -0.375, 0.125], {
      scale: [0.25, 0.25, 0.25],
    });
    const inJamb = solid("cube", [-0.375, -0.375, 0.125], {
      scale: [0.25, 0.25, 0.25],
    });
    expect(cells.has(quantumKey(0, -2, 0))).toBe(false);
    expect(sharesCell(arch, inDoorway)).toBe(false);
    expect(solidsOverlap(arch, inDoorway)).toBe(false);
    expect(sharesCell(arch, inJamb)).toBe(true);
    expect(solidsOverlap(arch, inJamb)).toBe(true);
  });

  it("rotates the doorway with the arch", () => {
    const arch = solid("arch", [0, 0, 0], { rotation: [0, 1, 0] });
    const cells = cellSet(arch);
    expect(cells.has(quantumKey(0, -2, 0))).toBe(false);
    expect(cells.has(quantumKey(0, -2, 1))).toBe(true);
  });

  it("does not share cells across a shared face", () => {
    const left = solid("cube", [0, 0, 0]);
    const right = solid("cube", [1, 0, 0]);
    expect(sharesCell(left, right)).toBe(false);
    expect(solidsOverlap(left, right)).toBe(false);
  });
});

describe("areSolidsFaceAdjacent", () => {
  it("detects face contact and rejects edges, gaps, and intersections", () => {
    const origin = resolveSolid(solid("cube", [0, 0, 0]));
    expect(areSolidsFaceAdjacent(origin, resolveSolid(solid("cube", [1, 0, 0])))).toBe(true);
    expect(areSolidsFaceAdjacent(origin, resolveSolid(solid("cube", [0, 1, 0])))).toBe(true);
    expect(areSolidsFaceAdjacent(origin, resolveSolid(solid("cube", [0, 0, -1])))).toBe(true);
    expect(areSolidsFaceAdjacent(origin, resolveSolid(solid("cube", [1, 1, 0])))).toBe(false);
    expect(areSolidsFaceAdjacent(origin, resolveSolid(solid("cube", [2, 0, 0])))).toBe(false);
    expect(areSolidsFaceAdjacent(origin, origin)).toBe(false);

    const lower = resolveSolid(solid("plate", [0, -0.375, 0], { scale: [1, 0.25, 1] }));
    const upper = resolveSolid(solid("plate", [0, -0.125, 0], { scale: [1, 0.25, 1] }));
    expect(areSolidsFaceAdjacent(lower, upper)).toBe(true);
  });
});

describe("snapPositionForScale", () => {
  it("rests brick, slab, and plate centers on the ground plane", () => {
    for (const cursorY of [-0.5, -0.4]) {
      const cursor: [number, number, number] = [0, cursorY, 0];
      expect(snapPositionForScale(cursor, [1, 1, 1])).toEqual([0, 0, 0]);
      expect(snapPositionForScale(cursor, [1, 0.5, 1])).toEqual([0, -0.25, 0]);
      expect(snapPositionForScale(cursor, [1, 0.25, 1])).toEqual([0, -0.375, 0]);
    }
  });

  it("snaps lattice extents flush inside unit cells and arbitrary extents by min face", () => {
    expect(snapStepForExtent(1)).toBe(1);
    expect(snapStepForExtent(0.5)).toBe(0.5);
    expect(snapStepForExtent(0.25)).toBe(0.25);
    expect(snapStepForExtent(1.2)).toBe(0.25);

    expect(snapCenterForAxis(0.2, 1)).toBe(0);
    expect(snapCenterForAxis(0.2, 1.2)).toBe(0.1);
    expect(snapCenterForAxis(0, 0.4)).toBe(-0.05);
    expect(snapPositionForScale([1.2, 0.2, -0.6], [1, 1, 1])).toEqual([1, 0, -1]);
    expect(snapPositionForScale([0.1, 0, 0.1], [0.25, 1, 1])).toEqual([0.125, 0, 0]);
    expect(snapPositionForScale([0.1, 0, 0.1], [0.25, 1, 0.25])).toEqual([
      0.125, 0, 0.125,
    ]);
  });
});
