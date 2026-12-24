import { describe, expect, it } from "vitest";
import {
  DEFAULT_TENSION_COOLDOWN_SECONDS,
  DEFAULT_TENSION_MAX_DURATION_SECONDS,
  DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS,
  DEFAULT_TRADE_BOAT_INTERVAL_SECONDS,
  advanceVillageTensionState,
  canTriggerVillageTension,
  createVillageTensionState,
  getTradeBoatState,
  triggerVillageTension,
} from "../tensions";

describe("village gentle tensions", () => {
  it("triggers deterministically, auto-clears at max duration, and enforces cooldown", () => {
    const initial = createVillageTensionState();
    expect(canTriggerVillageTension(initial, 0)).toBe(true);

    const started = triggerVillageTension(initial, "log_jam", 10);
    expect(started.active?.kind).toBe("log_jam");
    expect(started.active?.startedAtSeconds).toBe(10);
    expect(started.active?.endsAtSeconds).toBe(
      10 + DEFAULT_TENSION_MAX_DURATION_SECONDS
    );

    // Cannot overlap another tension while active
    expect(canTriggerVillageTension(started, 20)).toBe(false);
    const ignored = triggerVillageTension(started, "dry_spell", 20);
    expect(ignored).toBe(started);

    // Still active just before end
    const mid = advanceVillageTensionState(
      started,
      10 + DEFAULT_TENSION_MAX_DURATION_SECONDS - 0.1
    );
    expect(mid.cleared).toBeNull();
    expect(mid.state.active?.kind).toBe("log_jam");

    // Auto-clears at bounded max duration
    const endTime = 10 + DEFAULT_TENSION_MAX_DURATION_SECONDS;
    const ended = advanceVillageTensionState(started, endTime);
    expect(ended.cleared).toBe("log_jam");
    expect(ended.state.active).toBeNull();

    // Respects cooldown before another tension can trigger
    const cooldownEnd = endTime + DEFAULT_TENSION_COOLDOWN_SECONDS;
    expect(canTriggerVillageTension(ended.state, cooldownEnd - 0.1)).toBe(
      false
    );
    expect(canTriggerVillageTension(ended.state, cooldownEnd)).toBe(true);

    const second = triggerVillageTension(ended.state, "dry_spell", cooldownEnd);
    expect(second.active?.kind).toBe("dry_spell");
    expect(second.active?.startedAtSeconds).toBe(cooldownEnd);
  });

  it("supports custom bounded duration and cooldown", () => {
    const s0 = createVillageTensionState();
    const s1 = triggerVillageTension(s0, "dry_spell", 5, {
      maxDurationSeconds: 12,
      cooldownSeconds: 8,
    });
    expect(s1.active?.endsAtSeconds).toBe(17);

    const cleared = advanceVillageTensionState(s1, 17);
    expect(cleared.cleared).toBe("dry_spell");
    expect(canTriggerVillageTension(cleared.state, 24.9)).toBe(false);
    expect(canTriggerVillageTension(cleared.state, 25)).toBe(true);
  });
});

describe("getTradeBoatState", () => {
  it("is deterministic across the arrival and unload cycle", () => {
    const arrival =
      DEFAULT_TRADE_BOAT_INTERVAL_SECONDS -
      DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS;

    const start = getTradeBoatState(0);
    expect(start.phase).toBe("away");
    expect(start.docked).toBe(false);
    expect(start.cycleIndex).toBe(0);
    expect(start.secondsUntilNextArrival).toBe(arrival);

    const docked = getTradeBoatState(arrival);
    expect(docked.phase).toBe("docked");
    expect(docked.docked).toBe(true);
    expect(docked.secondsUntilNextArrival).toBe(0);
    expect(docked.secondsUntilDeparture).toBe(
      DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS
    );

    const nextCycle = getTradeBoatState(DEFAULT_TRADE_BOAT_INTERVAL_SECONDS);
    expect(nextCycle.phase).toBe("away");
    expect(nextCycle.cycleIndex).toBe(1);
    expect(nextCycle.secondsUntilNextArrival).toBe(arrival);
  });

  it("accepts custom interval and dock duration", () => {
    const away = getTradeBoatState(10, 50, 10);
    expect(away.docked).toBe(false);
    expect(away.secondsUntilNextArrival).toBe(30);

    const docked = getTradeBoatState(45, 50, 10);
    expect(docked.docked).toBe(true);
    expect(docked.secondsUntilDeparture).toBe(5);
  });
});
