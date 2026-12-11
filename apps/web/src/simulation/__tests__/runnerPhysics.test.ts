import { describe, expect, it } from "vitest";
import type { Position } from "@blocks/core";
import { createRunnerPhysics, type RunnerTerrainPart } from "../runnerPhysics";

const part = (
  id: string,
  kind: string,
  position: Position,
  rotation?: RunnerTerrainPart["rotation"]
): RunnerTerrainPart => ({
  id,
  kind,
  position,
  rotation: rotation ?? [0, 0, 0],
});

const floor = (x0: number, x1: number, z0: number, z1: number, y = 0) => {
  const parts: RunnerTerrainPart[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      parts.push(part(`floor-${x}-${z}`, "cube", [x, y, z]));
    }
  }
  return parts;
};

const drive = async (
  parts: RunnerTerrainPart[],
  frames: number,
  velocity: Position,
  jump = false,
  spawn: Position = [0, 0.52, 2]
) => {
  const runner = await createRunnerPhysics(spawn);
  runner.setParts(parts);
  let pose = runner.step(1 / 60, 0, 0, false);
  for (let i = 0; i < 20; i++) pose = runner.step(1 / 60, 0, 0, false);
  let peak = pose.position[1];
  for (let i = 0; i < frames; i++) {
    pose = runner.step(1 / 60, velocity[0], velocity[2], jump && i < 4);
    peak = Math.max(peak, pose.position[1]);
  }
  runner.dispose();
  return { pose, peak };
};

describe("runner character controller", () => {
  it("stands on a floor and is blocked by a full-height wall", async () => {
    const { pose } = await drive(
      [
        ...floor(-1, 1, -2, 3),
        part("wall-a", "cube", [0, 1, -1]),
        part("wall-b", "cube", [0, 2, -1]),
      ],
      90,
      [0, 0, -7.5]
    );

    expect(pose.grounded).toBe(true);
    expect(pose.position[1]).toBeGreaterThan(0.4);
    expect(pose.position[1]).toBeLessThan(0.8);
    expect(pose.position[2]).toBeGreaterThan(-0.4);
  });

  it("climbs a ramp instead of treating it as a wall", async () => {
    const { pose } = await drive(
      [
        ...floor(-1, 1, 0, 3),
        part("ramp", "wedge", [0, 1, -1], [0, 3, 0]),
        ...floor(-1, 1, -8, -2, 1),
      ],
      80,
      [0, 0, -7.5]
    );

    expect(pose.position[1]).toBeGreaterThan(1.2);
    expect(pose.position[2]).toBeLessThan(-1.5);
  });

  it("auto-steps onto a half-height plate", async () => {
    const plates = [-1, -2, -3, -4, -5, -6].map((z) => part(`step-${z}`, "plate", [0, 1, z]));
    const { pose } = await drive([...floor(-1, 1, 0, 3), ...plates], 45, [0, 0, -7.5]);

    expect(pose.position[1]).toBeGreaterThan(0.85);
    expect(pose.position[1]).toBeLessThan(1.25);
    expect(pose.position[2]).toBeLessThan(-0.6);
  });

  it("keeps a narrow ledge underfoot and falls off its side", async () => {
    const along = await drive(
      floor(0, 0, -4, 4),
      30,
      [0, 0, -7.5],
      false,
      [0, 0.52, 3]
    );
    expect(along.pose.grounded).toBe(true);
    expect(along.pose.position[1]).toBeGreaterThan(0.4);
    expect(along.pose.position[1]).toBeLessThan(0.7);
    expect(along.pose.position[2]).toBeLessThan(1);

    const off = await drive(
      floor(0, 0, -1, 4),
      50,
      [7.5, 0, 0],
      false,
      [0, 0.52, 2]
    );
    expect(off.pose.position[1]).toBeLessThan(0);
    expect(off.pose.position[0]).toBeGreaterThan(0.8);
  });

  it("climbs the two half-steps of a stair block", async () => {
    const { pose } = await drive(
      [
        ...floor(-1, 1, 0, 3),
        part("stairs", "stairs", [0, 1, -1], [0, 3, 0]),
        ...floor(-1, 1, -6, -2, 1),
      ],
      80,
      [0, 0, -7.5]
    );

    expect(pose.position[1]).toBeGreaterThan(1.2);
    expect(pose.position[2]).toBeLessThan(-1.5);
  });

  it("jumps and lands back on the floor", async () => {
    const { pose, peak } = await drive(floor(-2, 2, -1, 4), 70, [0, 0, 0], true);

    expect(peak).toBeGreaterThan(1.4);
    expect(pose.grounded).toBe(true);
    expect(pose.position[1]).toBeGreaterThan(0.4);
    expect(pose.position[1]).toBeLessThan(0.7);
  });
});
