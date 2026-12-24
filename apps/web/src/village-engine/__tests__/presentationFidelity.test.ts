import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  activityHeadlineFromResidents,
  mapResidentViewToActivityInput,
} from "../presentationFidelity";
import {
  activityHeadlineFromActivityInputs,
  villageResidentActivityLabel,
} from "../villageHudModel";
import type { VillageDecisionTrace } from "@blocks/core";

import type { VillageResidentView } from "../sceneTypes";

function trace(reason: string, residentId = "r1"): VillageDecisionTrace {
  return {
    residentId,
    tick: 1,
    atSeconds: 1,
    chosenAdvertisementId: null,
    chosenReasonCode: reason,
    candidates: [],
  };
}

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../.."
);

function readEngineFile(file: string): string {
  return fs.readFileSync(
    path.join(REPO_ROOT, "apps/web/src/village-engine", file),
    "utf8"
  );
}

function residentView(
  partial: Partial<VillageResidentView> & Pick<VillageResidentView, "id" | "activity">
): VillageResidentView {
  return {
    name: partial.name ?? "Test",
    species: partial.species ?? "rabbit",
    x: 0,
    z: 0,
    yaw: 0,
    directionX: 0,
    directionZ: 0,
    moving: partial.moving ?? false,
    occupancy: partial.occupancy ?? {
      purpose: "rest",
      nodeId: "home",
      present: true,
      isHome: true,
    },
    cargo: partial.cargo ?? "none",
    cargoLabel: partial.cargoLabel ?? "none",
    cargoAmount: partial.cargoAmount ?? 0,
    workSiteId: null,
    workAction: null,
    workProgress: null,
    gesture: "none",
    onBridge: false,
    waiting: false,
    ...partial,
  };
}

describe("presentation fidelity (M5a)", () => {
  it("maps projected resident views with task, trace, reaction and occupancy", () => {
    const input = mapResidentViewToActivityInput(
      residentView({
        id: "r1",
        activity: "waiting",
        taskKind: "deliver",
        taskPhase: "to_store",
        cargoLabel: "food",
        cargoAmount: 1,
        occupancy: {
          purpose: "service",
          nodeId: "store-node",
          present: true,
          isHome: false,
        },
        lastDecisionTrace: trace("warm", "r1"),
        reaction: {
          kind: "notice_edit",
          remainingSeconds: 0.5,
          targetNodeId: null,
          counterpartyId: null,
          causeEventId: null,
        },
      })
    );
    expect(input).toMatchObject({
      activity: "waiting",
      taskKind: "deliver",
      taskPhase: "to_store",
      chosenReasonCode: "warm",
      cargoLabel: "food",
      cargoAmount: 1,
      occupancyPurpose: "service",
      reactionKind: "notice_edit",
    });
    expect(villageResidentActivityLabel(input)).toBe("Delivering goods");
  });

  it("prefers authoritative task kinds over life-trace reason codes", () => {
    expect(
      villageResidentActivityLabel({
        activity: "transit",
        taskKind: "deliver",
        chosenReasonCode: "warm",
        cargoLabel: "food",
        cargoAmount: 1,
        moving: true,
      })
    ).toBe("Delivering goods");
    expect(
      villageResidentActivityLabel({
        activity: "working",
        taskKind: "work",
        taskPhase: "to_water",
        workAction: "water",
        chosenReasonCode: "rest",
      })
    ).toBe("Fetching water");
  });

  it("builds settlement headlines from view residents without core side maps", () => {
    const headline = activityHeadlineFromResidents([
      residentView({
        id: "r1",
        activity: "resting",
        taskKind: "idle",
        lastDecisionTrace: trace("rest", "r1"),
      }),
      residentView({
        id: "r2",
        activity: "transit",
        taskKind: "deliver",
        moving: true,
        cargoLabel: "timber",
        cargoAmount: 2,
      }),
    ]);
    expect(headline).toBe("Delivering goods");
    expect(
      activityHeadlineFromActivityInputs([
        mapResidentViewToActivityInput(
          residentView({
            id: "r3",
            activity: "working",
            taskKind: "work",
            workAction: "garden",
          })
        ),
      ])
    ).toBe("Working");
  });

  it("keeps scene headlines on presentationFidelity helpers", () => {
    const sceneSource = readEngineFile("scene.ts");
    expect(sceneSource).toMatch(/activityHeadlineFromResidents/);
    expect(sceneSource).not.toMatch(/taskKind:\s*null/);
    expect(sceneSource).not.toMatch(/traceById/);
  });

  it("does not infer watering trips from fuzzy string matches in view projection", () => {
    const viewSource = readEngineFile("view.ts");
    expect(viewSource).not.toMatch(/\bisWaterWord\b/);
    expect(viewSource).toMatch(/rawTaskPhase === "to_water"/);
    expect(viewSource).toMatch(/gestureForResidentReaction/);
    expect(viewSource).toMatch(/resident\.occupancy/);
    expect(viewSource).toMatch(/resident\.reaction/);
  });
});