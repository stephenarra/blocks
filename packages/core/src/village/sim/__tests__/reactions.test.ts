import { describe, expect, it } from "vitest";
import {
  proposeVillageReaction,
  villageReactionInterruptsTask,
  tickVillageReaction,
  type VillageReactionTrigger,
} from "../reactions";
import {
  DEFAULT_VILLAGE_PACING_CONFIG,
  type VillageDrives,
  type VillageReactionState,
} from "../types";

const BASE_DRIVES: VillageDrives = {
  hunger: 0.2,
  energy: 0.2,
  warmth: 0.2,
  social: 0.2,
  curiosity: 0.2,
  safety: 0.2,
};

function drives(overrides?: Partial<VillageDrives>): VillageDrives {
  return { ...BASE_DRIVES, ...overrides };
}

function trigger(
  overrides: Partial<VillageReactionTrigger> = {}
): VillageReactionTrigger {
  return {
    kind: "graph_replaced",
    residentId: "resident:a",
    nodeId: "node:start",
    targetNodeId: null,
    counterpartyId: null,
    causeEventId: "evt:1",
    drives: drives(),
    idle: true,
    ...overrides,
  };
}

const DEFAULT_DURATION = DEFAULT_VILLAGE_PACING_CONFIG.reactionDurationSeconds;

describe("proposeVillageReaction", () => {
  it("maps each trigger kind to the expected reaction beat", () => {
    const notice = proposeVillageReaction(
      trigger({
        kind: "graph_replaced",
        targetNodeId: "node:edited",
        causeEventId: "evt:graph",
      })
    );
    expect(notice).toEqual({
      kind: "notice_edit",
      targetNodeId: "node:edited",
      counterpartyId: null,
      remainingSeconds: DEFAULT_DURATION,
      causeEventId: "evt:graph",
    });

    const chat = proposeVillageReaction(
      trigger({
        kind: "memory_shared",
        counterpartyId: "resident:b",
        causeEventId: "evt:gossip",
      })
    );
    expect(chat).toEqual({
      kind: "chat_share",
      targetNodeId: null,
      counterpartyId: "resident:b",
      remainingSeconds: DEFAULT_DURATION,
      causeEventId: "evt:gossip",
    });

    const celebrate = proposeVillageReaction(
      trigger({
        kind: "project_completed",
        targetNodeId: "node:harbor",
        causeEventId: "evt:project",
      })
    );
    expect(celebrate).toEqual({
      kind: "celebrate",
      targetNodeId: "node:harbor",
      counterpartyId: null,
      remainingSeconds: DEFAULT_DURATION,
      causeEventId: "evt:project",
    });

    const shiver = proposeVillageReaction(
      trigger({
        kind: "drive_tick",
        drives: drives({ warmth: 0.85 }),
        causeEventId: "evt:cold",
      })
    );
    expect(shiver).toEqual({
      kind: "shiver",
      targetNodeId: null,
      counterpartyId: null,
      remainingSeconds: DEFAULT_DURATION,
      causeEventId: "evt:cold",
    });

    const stretch = proposeVillageReaction(
      trigger({
        kind: "drive_tick",
        drives: drives({ energy: 0.85 }),
        idle: true,
        causeEventId: "evt:tired",
      })
    );
    expect(stretch).toEqual({
      kind: "stretch_rest",
      targetNodeId: null,
      counterpartyId: null,
      remainingSeconds: DEFAULT_DURATION,
      causeEventId: "evt:tired",
    });
  });

  it("uses an explicit positive finite duration and falls back otherwise", () => {
    const configured = proposeVillageReaction(trigger(), 1.5);
    expect(configured?.remainingSeconds).toBe(1.5);

    for (const invalid of [0, -1, Number.NaN, Infinity, -Infinity]) {
      const fallback = proposeVillageReaction(trigger(), invalid);
      expect(fallback?.remainingSeconds).toBe(DEFAULT_DURATION);
    }
  });

  it("prefers shiver over stretch_rest when warmth and energy are both high", () => {
    const reaction = proposeVillageReaction(
      trigger({
        kind: "drive_tick",
        drives: drives({ warmth: 0.9, energy: 0.95 }),
        idle: true,
      })
    );
    expect(reaction?.kind).toBe("shiver");

    const atThresholds = proposeVillageReaction(
      trigger({
        kind: "drive_tick",
        drives: drives({ warmth: 0.7, energy: 0.7 }),
        idle: true,
      })
    );
    expect(atThresholds?.kind).toBe("shiver");
  });

  it("proposes no drive-tick reaction when drives are below threshold or rest is not idle", () => {
    expect(
      proposeVillageReaction(trigger({ kind: "drive_tick" }))
    ).toBeNull();
    expect(
      proposeVillageReaction(
        trigger({
          kind: "drive_tick",
          drives: drives({ energy: 0.9 }),
          idle: false,
        })
      )
    ).toBeNull();
    expect(
      proposeVillageReaction(
        trigger({
          kind: "drive_tick",
          drives: drives({ warmth: 0.69, energy: 0.69 }),
          idle: true,
        })
      )
    ).toBeNull();
  });

  it("rejects empty or whitespace-only resident identities", () => {
    expect(
      proposeVillageReaction(trigger({ residentId: "" }))
    ).toBeNull();
    expect(
      proposeVillageReaction(trigger({ residentId: "   " }))
    ).toBeNull();
  });

  it("is deterministic and does not mutate inputs", () => {
    const input = trigger({
      kind: "memory_shared",
      counterpartyId: "resident:b",
      drives: Object.freeze(drives({ warmth: 0.9 })),
    });
    const snapshot = JSON.stringify(input);

    const first = proposeVillageReaction(input);
    const second = proposeVillageReaction(input);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe("tickVillageReaction", () => {
  const active: VillageReactionState = {
    kind: "notice_edit",
    targetNodeId: "node:edited",
    counterpartyId: null,
    remainingSeconds: 0.8,
    causeEventId: "evt:1",
  };

  it("decrements remaining time without mutating the input", () => {
    const snapshot = { ...active };
    const next = tickVillageReaction(active, 0.3);
    expect(next).toEqual({ ...active, remainingSeconds: 0.5 });
    expect(active).toEqual(snapshot);
    expect(next).not.toBe(active);
  });

  it("expires at zero and never goes negative", () => {
    expect(tickVillageReaction(active, 0.8)).toBeNull();
    expect(tickVillageReaction(active, 2)).toBeNull();
    expect(tickVillageReaction({ ...active, remainingSeconds: 0 }, 0)).toBeNull();
    expect(
      tickVillageReaction(
        { ...active, remainingSeconds: DEFAULT_DURATION },
        DEFAULT_DURATION
      )
    ).toBeNull();
  });

  it("returns null for missing reactions and is repeatable", () => {
    expect(tickVillageReaction(null, 0.1)).toBeNull();
    expect(tickVillageReaction(undefined, 0.1)).toBeNull();

    const first = tickVillageReaction(active, 0.25);
    const second = tickVillageReaction(active, 0.25);
    expect(first).toEqual(second);
    expect(active.remainingSeconds).toBe(0.8);
  });
});

describe("villageReactionInterruptsTask", () => {
  const state = (kind: VillageReactionState["kind"]): VillageReactionState => ({
    kind,
    targetNodeId: null,
    counterpartyId: null,
    remainingSeconds: DEFAULT_DURATION,
    causeEventId: null,
  });

  it("interrupts only for notice_edit and chat_share", () => {
    expect(villageReactionInterruptsTask(state("notice_edit"))).toBe(true);
    expect(villageReactionInterruptsTask(state("chat_share"))).toBe(true);
    expect(villageReactionInterruptsTask(state("shiver"))).toBe(false);
    expect(villageReactionInterruptsTask(state("stretch_rest"))).toBe(false);
    expect(villageReactionInterruptsTask(state("celebrate"))).toBe(false);
  });

  it("does not interrupt without an active reaction", () => {
    expect(villageReactionInterruptsTask(null)).toBe(false);
    expect(villageReactionInterruptsTask(undefined)).toBe(false);
  });
});
