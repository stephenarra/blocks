import {
  createVillageTensionState,
  DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS,
  DEFAULT_TRADE_BOAT_INTERVAL_SECONDS,
  triggerVillageTension,
} from "@blocks/core";
import { describe, expect, it } from "vitest";

import { getPolishSocketsForStage } from "../buildingRegistry";
import {
  createRuntimeAlmanacBuffer,
  getPolishStageForAge,
  observeRuntimeWorldBeats,
  observeVillageSiteEvolution,
  POLISH_STAGE_THRESHOLDS_SECONDS,
  recordRuntimeAlmanacEntry,
} from "../runtime";

describe("runtime Phase A evolution helpers", () => {
  it("derives polish socket stage from activeAgeSeconds thresholds", () => {
    expect(getPolishStageForAge(0)).toBe("settled");
    expect(getPolishStageForAge(POLISH_STAGE_THRESHOLDS_SECONDS.settled)).toBe(
      "settled"
    );
    expect(
      getPolishStageForAge(POLISH_STAGE_THRESHOLDS_SECONDS.established - 0.1)
    ).toBe("settled");
    expect(
      getPolishStageForAge(POLISH_STAGE_THRESHOLDS_SECONDS.established)
    ).toBe("established");
    expect(
      getPolishStageForAge(POLISH_STAGE_THRESHOLDS_SECONDS.thriving - 0.1)
    ).toBe("established");
    expect(getPolishStageForAge(POLISH_STAGE_THRESHOLDS_SECONDS.thriving)).toBe(
      "thriving"
    );
    expect(getPolishStageForAge(900)).toBe("thriving");
  });

  it("forwards wear/playerTouched defaults and matching polish sockets", () => {
    const empty = observeVillageSiteEvolution();
    expect(empty).toEqual({
      activeAgeSeconds: 0,
      polishStage: "settled",
      polishSockets: getPolishSocketsForStage("settled"),
      wear: 0,
      playerTouched: false,
    });

    const thriving = observeVillageSiteEvolution({
      activeAgeSeconds: 400,
      wear: 0.35,
      playerTouched: true,
    });
    expect(thriving).toEqual({
      activeAgeSeconds: 400,
      polishStage: "thriving",
      polishSockets: getPolishSocketsForStage("thriving"),
      wear: 0.35,
      playerTouched: true,
    });
  });

  it("caps Almanac entries via the runtime ring buffer helpers", () => {
    let buffer = createRuntimeAlmanacBuffer(3);
    for (let i = 1; i <= 5; i += 1) {
      buffer = recordRuntimeAlmanacEntry(buffer, {
        tick: i * 10,
        kind: "completion",
        targetId: `site-${i}`,
        summary: `Event ${i}`,
      });
    }
    expect(buffer.maxEntries).toBe(3);
    expect(buffer.entries).toHaveLength(3);
    expect(buffer.entries.map((e) => e.targetId)).toEqual([
      "site-3",
      "site-4",
      "site-5",
    ]);
  });

  it("projects deterministic trade boat dock/transit states and safe tension defaults", () => {
    const away = observeRuntimeWorldBeats(10);
    expect(away.tradeBoat.phase).toBe("away");
    expect(away.tradeBoat.docked).toBe(false);
    expect(away.tension).toEqual(createVillageTensionState());

    const dockStart =
      DEFAULT_TRADE_BOAT_INTERVAL_SECONDS -
      DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS;
    const docked = observeRuntimeWorldBeats(dockStart + 5);
    expect(docked.tradeBoat.phase).toBe("docked");
    expect(docked.tradeBoat.docked).toBe(true);
    expect(docked.tradeBoat.secondsUntilNextArrival).toBe(0);
    expect(docked.tradeBoat.secondsUntilDeparture).toBe(
      DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS - 5
    );
    expect(observeRuntimeWorldBeats(dockStart + 5)).toEqual(docked);

    const activeTension = triggerVillageTension(
      createVillageTensionState(),
      "log_jam",
      10,
      { maxDurationSeconds: 20, cooldownSeconds: 30 }
    );
    expect(observeRuntimeWorldBeats(20, activeTension).tension.active?.kind).toBe(
      "log_jam"
    );
    expect(observeRuntimeWorldBeats(30, activeTension).tension.active).toBeNull();
  });
});
