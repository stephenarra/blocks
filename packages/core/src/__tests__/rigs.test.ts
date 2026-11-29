import { describe, expect, it } from "vitest";
import {
  buildRigTree,
  evaluateRigPose,
  getRigDefinition,
  hasRigDefinition,
  PATROL_BOT_RIG,
  RigDefinitionSchema,
  rigRegistry,
} from "../index";

describe("@blocks/core rig primitives", () => {
  it("validates and registers the built-in Patrol Bot rig hierarchy", () => {
    const parsed = RigDefinitionSchema.parse(PATROL_BOT_RIG);
    expect(parsed.id).toBe("patrol_bot");
    expect(hasRigDefinition("patrol_bot")).toBe(true);
    expect(hasRigDefinition("cube")).toBe(false);
    expect(getRigDefinition("patrol_bot")?.nodes.length).toBeGreaterThanOrEqual(8);

    const tree = buildRigTree(parsed);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.node.id).toBe("chassis");
    const childIds = tree[0]!.children.map((c) => c.node.id);
    expect(childIds).toContain("head");
    expect(childIds).toContain("left_leg");
    expect(childIds).toContain("right_leg");
    expect(childIds).toContain("left_arm");
    expect(childIds).toContain("right_arm");

    const headNode = tree[0]!.children.find((c) => c.node.id === "head");
    const headChildIds = headNode?.children.map((c) => c.node.id) ?? [];
    expect(headChildIds).toContain("visor");
    expect(headChildIds).toContain("antenna_mast");
  });

  it("evaluates procedural joint motions deterministically and scales stride with speed", () => {
    const idlePose = evaluateRigPose(PATROL_BOT_RIG, {
      timeSec: 0.11,
      speed: 0,
    });
    const walkPose = evaluateRigPose(PATROL_BOT_RIG, {
      timeSec: 0.11,
      speed: 4.5,
    });

    // Left and right legs swing in opposite phase and increase amplitude with speed
    expect(Math.abs(walkPose.left_leg!.rotation[0])).toBeGreaterThan(
      Math.abs(idlePose.left_leg!.rotation[0]) * 5
    );
    expect(walkPose.left_leg!.rotation[0]).toBeCloseTo(
      -walkPose.right_leg!.rotation[0],
      5
    );

    // Arms swing in counter-phase to their corresponding leg
    expect(Math.sign(walkPose.left_arm!.rotation[0])).toBe(
      -Math.sign(walkPose.left_leg!.rotation[0])
    );

    // Antenna spins continuously and faster when moving
    const spinAt1sIdle = evaluateRigPose(PATROL_BOT_RIG, {
      timeSec: 1,
      speed: 0,
    });
    const spinAt1sWalk = evaluateRigPose(PATROL_BOT_RIG, {
      timeSec: 1,
      speed: 4.5,
    });
    expect(spinAt1sWalk.antenna_mast!.rotation[1]).toBeGreaterThan(
      spinAt1sIdle.antenna_mast!.rotation[1]
    );
  });

  it("supports registering and unregistering custom rigs via rigRegistry", () => {
    const dispose = rigRegistry.register({
      id: "custom_windmill",
      label: "Windmill",
      referenceSpeed: 1,
      faceVelocity: false,
      nodes: [
        {
          id: "rotor",
          parentId: null,
          pivot: [0, 1, 0],
          partKind: "cube",
          scale: [1, 0.2, 0.2],
          motion: { type: "spin", axis: "z", rate: Math.PI },
        },
      ],
    });

    expect(hasRigDefinition("custom_windmill")).toBe(true);
    const pose = evaluateRigPose(getRigDefinition("custom_windmill")!, {
      timeSec: 0.5,
      speed: 0,
    });
    expect(pose.rotor!.rotation[2]).toBeCloseTo(Math.PI / 2, 5);

    dispose();
    expect(hasRigDefinition("custom_windmill")).toBe(false);
  });
});
