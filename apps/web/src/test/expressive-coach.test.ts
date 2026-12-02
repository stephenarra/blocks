import { describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";
import {
  buildContraptionFromPrompt,
  CREATURE_PART_KINDS,
  createDefaultPart,
  DEFAULT_LAYER_ID,
  MECHANICAL_PART_KINDS,
} from "@blocks/core";
import { getPartGeometry } from "@/components/editor/parts/geometries";
import { getPartBehavior } from "@/simulation/behaviors";
import { ProvingGroundSimulation } from "@/simulation/provingGroundSim";
import { EMPTY_PLAYER_INPUT, type SimulationPartContext } from "@/simulation/types";
import contraptionApiHandler from "@/pages/api/coach/contraption";

const makeMockContext = (
  kind: string,
  nearbyImpulses: Array<[number, number, number]>
): SimulationPartContext => ({
  part: {
    id: "p_test",
    localPosition: [0, 0, 0],
    ...createDefaultPart({
      position: [0, 0, 0],
      color: "#E2E8F0",
      layer: DEFAULT_LAYER_ID,
      kind,
    }),
  },
  bodyId: "b_self",
  getTranslation: () => [0, 0, 0],
  getRotation: () => [0, 0, 0, 1],
  getLinvel: () => [0, 0, 0],
  setLinvel: vi.fn(),
  applyImpulse: vi.fn(),
  applyTorqueImpulse: vi.fn(),
  isSignaled: () => true,
  isToggled: () => true,
  getInputSignals: () => ({ active: 1, total: 1, byPort: {} }),
  emitSignal: vi.fn(),
  spawnLiveBody: vi.fn(),
  queryNearbyBodies: () => [
    {
      id: "b_rival",
      position: [0.6, 0.2, -0.5],
      physicsMode: "dynamic",
      applyImpulse: (imp) => nearbyImpulses.push(imp),
    },
  ],
});

describe("Web Expressive Geometries, Mechanical Behaviors, Sim Telemetry & Coach API", () => {
  it("builds valid Three.js BufferGeometries for all 11 expressive & mechanical parts", () => {
    for (const kind of [...CREATURE_PART_KINDS, ...MECHANICAL_PART_KINDS]) {
      const geo = getPartGeometry(kind);
      const pos = geo.getAttribute("position");
      const norm = geo.getAttribute("normal");
      expect(pos.count).toBeGreaterThan(0);
      expect(norm.count).toBeGreaterThan(0);
    }
  });

  it("executes sawblade, flipper_arm, and drill_cone Rapier PartBehavior impulses", () => {
    const sawImpulses: Array<[number, number, number]> = [];
    getPartBehavior("sawblade").onTick?.(
      0.016,
      EMPTY_PLAYER_INPUT,
      makeMockContext("sawblade", sawImpulses)
    );
    expect(sawImpulses.length).toBe(1);
    expect(Math.hypot(...sawImpulses[0]!)).toBeGreaterThan(10);

    const flipImpulses: Array<[number, number, number]> = [];
    getPartBehavior("flipper_arm").onTick?.(
      0.016,
      EMPTY_PLAYER_INPUT,
      makeMockContext("flipper_arm", flipImpulses)
    );
    expect(flipImpulses.length).toBe(1);
    expect(flipImpulses[0]![1]).toBeGreaterThan(12);

    const drillImpulses: Array<[number, number, number]> = [];
    getPartBehavior("drill_cone").onTick?.(
      0.016,
      EMPTY_PLAYER_INPUT,
      makeMockContext("drill_cone", drillImpulses)
    );
    expect(drillImpulses.length).toBe(1);
    expect(Math.hypot(...drillImpulses[0]!)).toBeGreaterThan(8);
  });

  it("captures lightweight failure telemetry in ProvingGroundSimulation for a Shark Car", async () => {
    const shark = buildContraptionFromPrompt(
      "shark car with a spinning saw on the front and giant blue boosters"
    );
    const sim = await ProvingGroundSimulation.create("canyon_jump", shark.parts);
    try {
      for (let i = 0; i < 45; i++) {
        sim.step(1 / 60, { boost: true, steer: 0, pitch: 0 });
      }
      const snap = sim.getSnapshot();
      expect(snap.telemetry).toBeDefined();
      const telemetry = snap.telemetry!;
      expect(typeof telemetry.peakPitchTorque).toBe("number");
      expect(typeof telemetry.peakRollTorque).toBe("number");
      expect(typeof telemetry.comThrustMisalignmentY).toBe("number");
      expect(typeof telemetry.peakWindDrag).toBe("number");
      expect(telemetry.maxForwardDistance).toBeGreaterThan(0);
    } finally {
      sim.dispose();
    }
  });

  it("serves prompt-to-contraption commands via /api/coach/contraption", () => {
    let statusCode = 0;
    let payload: unknown = null;
    const res = {
      setHeader: vi.fn(),
      status: (code: number) => {
        statusCode = code;
        return {
          json: (data: unknown) => {
            payload = data;
            return res;
          },
        };
      },
    } as unknown as NextApiResponse;

    contraptionApiHandler(
      {
        method: "POST",
        body: {
          prompt:
            "shark car with a spinning saw on the front and giant blue boosters",
        },
        query: {},
      } as unknown as NextApiRequest,
      res
    );

    expect(statusCode).toBe(200);
    const body = payload as {
      title: string;
      commands: unknown[];
      diagnostics: { readiness: string };
    };
    expect(body.title).toContain("Shark");
    expect(body.commands.length).toBeGreaterThan(8);
    expect(body.diagnostics.readiness).toBe("ready");
  });
});
