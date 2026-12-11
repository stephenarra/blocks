import { describe, expect, it } from "vitest";
import {
  computeFlushFaceCenter,
  computeGroundPlacementCenter,
  computePullSteps,
  extentAlongNormal,
  projectRayOntoAxis,
  stepPositionAlongNormal,
} from "@/components/editor/sculptMath";

describe("sculptMath (Push/Pull Face Extrude)", () => {
  it("projects a 3D pointer ray accurately onto the grabbed face normal", () => {
    // Camera at (0, 0, 10) pointing through (0, 3, 0) onto Y-axis anchor (0, 0, 0)
    const t = projectRayOntoAxis(
      [0, 0, 0],
      [0, 1, 0],
      { x: 0, y: 0, z: 10 },
      { x: 0, y: 3, z: -10 }
    );
    expect(t).not.toBeNull();
    expect(t!).toBeCloseTo(3, 5);
  });

  it("returns null when the viewing ray is nearly parallel to the face normal", () => {
    const t = projectRayOntoAxis(
      [0, 0, 0],
      [0, 1, 0],
      { x: 0, y: 12, z: 0 },
      { x: 0, y: -1, z: 0.01 }
    );
    expect(t).toBeNull();
  });

  it("converts pull deltas into clamped discrete steps for both 1x and 1/2x scales", () => {
    expect(computePullSteps(4.2, 1.0, 1)).toBe(3);
    expect(computePullSteps(0.0, 2.1, 1)).toBe(-2);
    expect(computePullSteps(2.0, 0.5, 0.5)).toBe(3);
    // Horizon spikes are safely clamped
    expect(computePullSteps(999, 0, 1)).toBe(24);
    expect(computePullSteps(-999, 0, 1)).toBe(-12);
  });

  it("steps positions cleanly along positive and negative face normals", () => {
    expect(stepPositionAlongNormal([2, 1, 0], [0, 1, 0], 3, 1)).toEqual([
      2, 4, 0,
    ]);
    expect(stepPositionAlongNormal([2, 1, 0], [1, 0, 0], -1, 0.5)).toEqual([
      1.5, 1, 0,
    ]);
  });

  it("steps push/pull by the grabbed part's extent along the face normal", () => {
    expect(extentAlongNormal([1, 1, 1], [0, 1, 0])).toBe(1);
    expect(extentAlongNormal([1, 0.25, 1], [0, 1, 0])).toBe(0.25);
    expect(extentAlongNormal([0.25, 1, 1], [1, 0, 0])).toBe(0.25);
    expect(extentAlongNormal([0.25, 1, 1], [0, -1, 0])).toBe(1);
    expect(extentAlongNormal([1, 0.25, 0.25], [0, 0, -1])).toBe(0.25);

    const plate: [number, number, number] = [1, 0.25, 1];
    const anchor = computeGroundPlacementCenter([0, 0, 0], 0, plate);
    const step = extentAlongNormal(plate, [0, 1, 0]);
    const next = stepPositionAlongNormal(anchor, [0, 1, 0], 1, step);
    expect(next[1] - plate[1] / 2).toBeCloseTo(anchor[1] + plate[1] / 2, 6);
  });
});

const PRESETS = {
  brick: [1, 1, 1],
  plate: [1, 0.25, 1],
  slab: [1, 0.5, 1],
  panel: [0.25, 1, 1],
  post: [0.25, 1, 0.25],
  beam: [1, 0.25, 0.25],
} as const satisfies Record<string, [number, number, number]>;

const half = (size: readonly [number, number, number]) =>
  [size[0] / 2, size[1] / 2, size[2] / 2] as [number, number, number];

const faceGap = (
  aCenter: readonly [number, number, number],
  aSize: readonly [number, number, number],
  bCenter: readonly [number, number, number],
  bSize: readonly [number, number, number],
  axis: 0 | 1 | 2,
  sign: 1 | -1
) => {
  const aFace =
    aCenter[axis] + sign * (aSize[axis] / 2);
  const bFace =
    bCenter[axis] - sign * (bSize[axis] / 2);
  return bFace - aFace;
};

const interiorsOverlap = (
  aCenter: readonly [number, number, number],
  aSize: readonly [number, number, number],
  bCenter: readonly [number, number, number],
  bSize: readonly [number, number, number]
) => {
  for (let axis = 0; axis < 3; axis += 1) {
    const a0 = aCenter[axis]! - aSize[axis]! / 2;
    const a1 = aCenter[axis]! + aSize[axis]! / 2;
    const b0 = bCenter[axis]! - bSize[axis]! / 2;
    const b1 = bCenter[axis]! + bSize[axis]! / 2;
    if (!(a0 < b1 - 1e-6 && b0 < a1 - 1e-6)) return false;
  }
  return true;
};

describe("flush placement centers", () => {
  it("rests every preset flush on the ground plane", () => {
    const ground = -0.5;
    const expected: Record<string, [number, number, number]> = {
      brick: [0, 0, 0],
      plate: [0, -0.375, 0],
      slab: [0, -0.25, 0],
      panel: [0.125, 0, 0],
      post: [0.125, 0, 0.125],
      beam: [0, -0.375, 0.125],
    };
    for (const [name, size] of Object.entries(PRESETS)) {
      const center = computeGroundPlacementCenter([0, -0.5, 0], 0, size);
      expect(center, name).toEqual(expected[name]);
      expect(center[1] - size[1] / 2, name).toBeCloseTo(ground, 6);
    }
  });

  it("lifts the same presets onto an elevated workplane", () => {
    const center = computeGroundPlacementCenter([0.2, 0, -0.4], 2, PRESETS.plate);
    expect(center[0]).toBe(0);
    expect(center[2]).toBe(0);
    expect(center[1]).toBeCloseTo(1.625, 6);
    expect(center[1] - PRESETS.plate[1] / 2).toBeCloseTo(1.5, 6);
    expect(computeGroundPlacementCenter([0, 0, 0], 4, PRESETS.brick)[1]).toBe(4);
    expect(computeGroundPlacementCenter([0, 0, 0], 4, PRESETS.slab)[1]).toBeCloseTo(
      3.75,
      6
    );
  });

  it("stacks every preset on every other preset with zero gap and zero overlap", () => {
    for (const [hostName, hostSize] of Object.entries(PRESETS)) {
      const host = computeGroundPlacementCenter([0, -0.5, 0], 0, hostSize);
      const hostSolid = { center: host, halfExtents: half(hostSize) };
      for (const [guestName, guestSize] of Object.entries(PRESETS)) {
        const label = `${guestName} on ${hostName}`;
        const hitPoint: [number, number, number] = [
          host[0],
          host[1] + hostSize[1] / 2,
          host[2],
        ];
        const guest = computeFlushFaceCenter(
          hostSolid,
          [0, 1, 0],
          guestSize,
          hitPoint
        );
        expect(faceGap(host, hostSize, guest, guestSize, 1, 1), label).toBeCloseTo(
          0,
          6
        );
        expect(
          interiorsOverlap(host, hostSize, guest, guestSize),
          label
        ).toBe(false);
      }
    }
  });

  it("places thin parts flush against side faces", () => {
    const brick = computeGroundPlacementCenter([0, 0, 0], 0, PRESETS.brick);
    const brickSolid = { center: brick, halfExtents: half(PRESETS.brick) };
    const panel = computeFlushFaceCenter(
      brickSolid,
      [1, 0, 0],
      PRESETS.panel,
      [brick[0] + 0.5, brick[1], brick[2]]
    );
    expect(panel).toEqual([0.625, 0, 0]);
    expect(faceGap(brick, PRESETS.brick, panel, PRESETS.panel, 0, 1)).toBeCloseTo(
      0,
      6
    );
    expect(interiorsOverlap(brick, PRESETS.brick, panel, PRESETS.panel)).toBe(
      false
    );

    const panelSolid = { center: panel, halfExtents: half(PRESETS.panel) };
    const post = computeFlushFaceCenter(
      panelSolid,
      [1, 0, 0],
      PRESETS.post,
      [panel[0] + PRESETS.panel[0] / 2, panel[1], panel[2]]
    );
    expect(faceGap(panel, PRESETS.panel, post, PRESETS.post, 0, 1)).toBeCloseTo(
      0,
      6
    );
    expect(interiorsOverlap(panel, PRESETS.panel, post, PRESETS.post)).toBe(
      false
    );

    const beam = computeFlushFaceCenter(
      brickSolid,
      [0, 0, -1],
      PRESETS.beam,
      [brick[0], brick[1], brick[2] - 0.5]
    );
    expect(faceGap(brick, PRESETS.brick, beam, PRESETS.beam, 2, -1)).toBeCloseTo(
      0,
      6
    );
    expect(interiorsOverlap(brick, PRESETS.brick, beam, PRESETS.beam)).toBe(
      false
    );
  });

  it("keeps the contact axis exact when the pointer is off-center on the face", () => {
    const brick = { center: [2, 0, -1] as [number, number, number], halfExtents: half(PRESETS.brick) };
    const plate = computeFlushFaceCenter(
      brick,
      [0, 1, 0],
      PRESETS.plate,
      [2.4, 9, -0.8]
    );
    expect(plate).toEqual([2, 0.625, -1]);
    expect(plate[1] - PRESETS.plate[1] / 2).toBeCloseTo(0.5, 6);
  });
});
