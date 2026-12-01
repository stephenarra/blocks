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
