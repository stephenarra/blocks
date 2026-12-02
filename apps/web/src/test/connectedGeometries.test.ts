import { expect, it } from "vitest";
import { rotateVectorByQuarterTurn, type Part, type Position, type QuarterTurn } from "@blocks/core";
import { resolveConnectedAppearance } from "@/components/editor/parts/connectedAppearance";
import { getConnectedGeometries } from "@/components/editor/parts/connectedGeometries";
import { getPartGeometry } from "@/components/editor/parts/geometries";
import { getLitePartGeometry } from "@/components/lite/litePartGeometries";

function part(kind: string, position: Position, rotation: QuarterTurn = [0, 0, 0]): Part {
  return { kind, position, rotation, color: "#fff", layer: "layer_1", material: "matte" };
}

it("gives adjacent wing panels matching seams and restores single wings after a break", () => {
  const core = part("cockpit", [0, 0, 0]);
  const root = part("wing", [1, 0, 0]);
  const tip = part("wing", [2, 0, 0]);
  const shapes = getConnectedGeometries({ core, root, tip }, getPartGeometry);

  const seam = (id: string, x: number) => {
    const points = shapes.get(id)!.getAttribute("position");
    const edge = new Set<string>();
    for (let i = 0; i < points.count; i++) {
      if (points.getX(i) === x) edge.add(`${points.getY(i)},${points.getZ(i)}`);
    }
    return edge;
  };

  expect(seam("root", 0.5).size).toBe(4);
  expect(seam("root", 0.5)).toEqual(seam("tip", -0.5));
  expect(getConnectedGeometries({ core, root }, getPartGeometry).size).toBe(0);
  expect(getConnectedGeometries({
    root,
    tip: part("wing", [2, 0, 0], [0, 0, 1]),
  }, getPartGeometry).size).toBe(0);
});

it("extends the foot of a rotated bumper only when it faces a neighboring part", () => {
  const bumper = part("bumper", [1, 0, 0], [0, 0, 3]);
  const host = part("cube", [0, 0, 0]);
  const shapes = getConnectedGeometries({ host, bumper }, getLitePartGeometry);

  expect(shapes.get("bumper")?.boundingBox?.min.y).toBeLessThan(-0.5);
  expect(getConnectedGeometries({
    bumper,
    host: part("cube", [2, 0, 0]),
  }, getLitePartGeometry).has("bumper")).toBe(false);
});

it("closes the seam across two rows with different snap rotations", () => {
  const front = part("wing", [1, 0, 0]);
  const frontTip = part("wing", [2, 0, 0]);
  const rear = part("wing", [1, 0, 1], [0, 1, 0]);
  const rearTip = part("wing", [2, 0, 1], [0, 3, 0]);
  const shapes = getConnectedGeometries({ front, frontTip, rear, rearTip }, getPartGeometry);

  expect(shapes.size).toBe(4);
  const seam = (id: string, rotation: QuarterTurn, z: number) => {
    const points = shapes.get(id)!.getAttribute("position");
    const edge = new Set<string>();
    for (let i = 0; i < points.count; i++) {
      const [x, y, worldZ] = rotateVectorByQuarterTurn(
        [points.getX(i), points.getY(i), points.getZ(i)], rotation
      );
      if (Math.abs(worldZ - z) < 1e-6) {
        edge.add(`${Math.round(x * 100)},${Math.round(y * 100)}`);
      }
    }
    return edge;
  };

  for (const [frontId, rearId, rotation] of [
    ["front", "rear", rear.rotation],
    ["frontTip", "rearTip", rearTip.rotation],
  ] as const) {
    const frontEdge = seam(frontId, front.rotation, 0.5);
    expect(frontEdge.size).toBe(4);
    expect(seam(rearId, rotation, -0.5)).toEqual(frontEdge);
  }
});

it("resolves mirrored rows before generating geometry and restores an exposed edge after removal", () => {
  const core = part("cockpit", [0, 0, 0]);
  const left = part("wing", [-1, 0, 0], [0, 0, 2]);
  const leftTip = part("wing", [-2, 0, 0], [0, 0, 2]);
  const leftRear = part("wing", [-1, 0, 1], [0, 3, 0]);
  const right = part("wing", [1, 0, 0]);
  const rightTip = part("wing", [2, 0, 0]);
  const rightRear = part("wing", [1, 0, 1], [0, 1, 0]);
  const parts = { core, left, leftTip, leftRear, right, rightTip, rightRear };
  const appearance = resolveConnectedAppearance(parts);

  expect(appearance.get("left")).toMatchObject({ kind: "wing_panel", reversed: true, joinBack: true });
  expect(appearance.get("right")).toMatchObject({ kind: "wing_panel", reversed: false, joinBack: true });
  expect(appearance.get("leftRear")).toMatchObject({ kind: "wing_panel", joinFront: true });
  expect(appearance.get("rightRear")).toMatchObject({ kind: "wing_panel", joinFront: true });

  const after = resolveConnectedAppearance({ core, left, leftTip, leftRear, right, rightTip });
  expect(after.get("right")).toMatchObject({ joinBack: false });
  expect(after.get("left")).toEqual(appearance.get("left"));
});

it("joins same-facing armor into one slope and a wide plow into one plate", () => {
  const root = part("wedge", [0, 0, 0], [0, 2, 0]);
  const tip = part("wedge", [-1, 0, 0], [0, 2, 0]);
  const shapes = getConnectedGeometries({ root, tip }, getPartGeometry);
  const edge = (id: string, x: number) => {
    const points = shapes.get(id)!.getAttribute("position");
    const seam = new Set<string>();
    for (let i = 0; i < points.count; i++) {
      if (Math.abs(points.getX(i) - x) < 1e-4) {
        seam.add(`${points.getY(i).toFixed(4)},${points.getZ(i).toFixed(4)}`);
      }
    }
    return seam;
  };
  expect(edge("root", 0.5).size).toBeGreaterThan(0);
  expect(edge("root", 0.5)).toEqual(edge("tip", -0.5));
  expect(getConnectedGeometries({ root }, getPartGeometry).size).toBe(0);

  const plow = resolveConnectedAppearance({
    left: part("wedge", [-1, 1, -2], [0, 1, 0]),
    center: part("wedge", [0, 1, -2], [0, 1, 0]),
    right: part("wedge", [1, 1, -2], [0, 1, 0]),
    sideways: part("wedge", [0, 1, -1], [0, 0, 0]),
  });
  expect(plow.get("left")).toEqual({ kind: "armor_plate", t0: 0, t1: 1 });
  expect(plow.get("center")).toEqual({ kind: "armor_plate", t0: 0, t1: 1 });
  expect(plow.get("right")).toEqual({ kind: "armor_plate", t0: 0, t1: 1 });
  expect(plow.has("sideways")).toBe(false);
});

it("grows a hub from a wheel toward the chassis it hangs on", () => {
  const frame = part("cube", [0, 1, -1]);
  const wheel = part("wheel", [-1, 1, -1]);
  const shapes = getConnectedGeometries({ frame, wheel }, getPartGeometry);
  shapes.get("wheel")!.computeBoundingBox();
  expect(shapes.get("wheel")!.boundingBox!.max.x).toBeGreaterThan(0.5);
  expect(resolveConnectedAppearance({
    frame: part("cube", [0, 1, -1]),
    wheel: part("wheel", [-1, 0, -1]),
  }).get("wheel")).toEqual({ kind: "wheel_hub", toward: [1, 1, 0] });
  expect(getConnectedGeometries({
    wheel,
    far: part("cube", [3, 1, -1]),
  }, getPartGeometry).has("wheel")).toBe(false);
});

it("closes the side seam when two shields share a facing", () => {
  const left = part("shield", [0, 0, -1]);
  const right = part("shield", [1, 0, -1]);
  const shapes = getConnectedGeometries({ left, right }, getPartGeometry);
  shapes.get("left")!.computeBoundingBox();
  shapes.get("right")!.computeBoundingBox();
  expect(shapes.get("left")!.boundingBox!.max.x).toBe(0.5);
  expect(shapes.get("right")!.boundingBox!.min.x).toBe(-0.5);
});
