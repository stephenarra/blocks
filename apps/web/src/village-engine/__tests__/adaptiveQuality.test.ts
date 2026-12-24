import { describe, expect, it } from "vitest";

import {
  VILLAGE_QUALITY_TIERS,
  createVillageAdaptiveQuality,
  getVillageQualityTier,
  resolveTierPixelRatio,
  type VillageAdaptiveQuality,
  type VillageAdaptiveQualityChange,
} from "../adaptiveQuality";

const collect = (
  quality: VillageAdaptiveQuality,
  frameMs: number,
  count: number
): VillageAdaptiveQualityChange[] => {
  const changes: VillageAdaptiveQualityChange[] = [];
  for (let i = 0; i < count; i += 1) {
    const change = quality.sample(frameMs);
    if (change) changes.push(change);
  }
  return changes;
};

/** Feeds frames until the first tier transition (or maxFrames elapses). */
const untilChange = (
  quality: VillageAdaptiveQuality,
  frameMs: number,
  maxFrames: number
): VillageAdaptiveQualityChange[] => {
  for (let i = 0; i < maxFrames; i += 1) {
    const change = quality.sample(frameMs);
    if (change) return [change];
  }
  return [];
};

describe("village quality tiers", () => {
  it("orders tiers from full quality down to cheap fallback", () => {
    expect(VILLAGE_QUALITY_TIERS.map((tier) => tier.id)).toEqual([
      "high",
      "balanced",
      "low",
    ]);
    const high = getVillageQualityTier("high");
    const balanced = getVillageQualityTier("balanced");
    const low = getVillageQualityTier("low");

    expect(high).toMatchObject({
      resolutionScale: 1,
      shadowSize: 2048,
      postprocess: "full",
    });
    expect(balanced.resolutionScale).toBeLessThan(high.resolutionScale);
    expect(balanced.shadowSize).toBeLessThan(high.shadowSize);
    expect(balanced.shadowSize).toBeGreaterThan(0);
    expect(balanced.postprocess).toBe("full");
    expect(low.resolutionScale).toBeLessThan(balanced.resolutionScale);
    expect(low.shadowSize).toBe(0);
    expect(low.postprocess).toBe("cheap");
    expect(getVillageQualityTier("missing" as never).id).toBe("high");
  });

  it("scales the base pixel ratio per tier with a safe floor", () => {
    const high = getVillageQualityTier("high");
    const balanced = getVillageQualityTier("balanced");
    const low = getVillageQualityTier("low");
    expect(resolveTierPixelRatio(1, high)).toBe(1);
    expect(resolveTierPixelRatio(1, balanced)).toBe(0.75);
    expect(resolveTierPixelRatio(1, low)).toBe(0.5);
    // Phone default base is capped at 1.5x by resolveVillagePixelRatio.
    expect(resolveTierPixelRatio(1.5, low)).toBe(0.75);
    expect(resolveTierPixelRatio(Number.NaN, high)).toBe(1);
    expect(resolveTierPixelRatio(-3, low)).toBe(0.5);
  });
});

describe("village adaptive quality controller", () => {
  it("keeps high quality indefinitely on fast hardware", () => {
    const quality = createVillageAdaptiveQuality();
    const changes = collect(quality, 16.67, 2000);
    expect(changes).toEqual([]);
    expect(quality.tier.id).toBe("high");
    expect(quality.snapshot().tier).toBe("high");
  });

  it("degrades stepwise on sustained slow frames after warmup", () => {
    const quality = createVillageAdaptiveQuality();
    // Warmup swallows the initial shader-compile frames.
    expect(collect(quality, 80, 5)).toEqual([]);
    expect(quality.tier.id).toBe("high");

    const first = untilChange(quality, 100, 30);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      reason: "degrade",
      previous: { id: "high" },
      current: { id: "balanced" },
    });
    expect(quality.tier.id).toBe("balanced");

    const second = untilChange(quality, 100, 30);
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({
      reason: "degrade",
      previous: { id: "balanced" },
      current: { id: "low" },
    });
    expect(quality.tier.id).toBe("low");

    // Already at the lowest tier: slow frames stay put rather than underflowing.
    expect(collect(quality, 100, 100)).toEqual([]);
    expect(quality.tier.id).toBe("low");
  });

  it("uses a deadband and ignores isolated spikes and stalls", () => {
    const quality = createVillageAdaptiveQuality();

    // 25 ms frames sit between fast (20 ms) and slow (34 ms): no transition.
    expect(collect(quality, 25, 1000)).toEqual([]);
    expect(quality.tier.id).toBe("high");

    // A single slow frame does not trigger degradation.
    quality.sample(200);
    expect(collect(quality, 25, 50)).toEqual([]);
    expect(quality.tier.id).toBe("high");

    // A tab-switch / GC stall is ignored and clears partial accumulators.
    for (let i = 0; i < 10; i += 1) quality.sample(16);
    quality.sample(100);
    quality.sample(5000);
    quality.sample(100);
    expect(collect(quality, 16, 30)).toEqual([]);
    expect(quality.tier.id).toBe("high");

    // Malformed samples are ignored.
    expect(quality.sample(Number.NaN)).toBeNull();
    expect(quality.sample(Number.POSITIVE_INFINITY)).toBeNull();
    expect(quality.sample(-10)).toBeNull();
    expect(quality.sample(0)).toBeNull();
  });

  it("requires sustained healthy frames before upgrading one tier at a time", () => {
    const quality = createVillageAdaptiveQuality({
      initialTier: "low",
      warmupMs: 0,
      fastFrameMs: 20,
      slowFrameMs: 34,
      upgradeAfterMs: 1000,
      minFastSamples: 10,
      degradeAfterMs: 100,
      minSlowSamples: 2,
      probeWindowMs: 500,
      backoffMs: 2000,
      maxBackoffMs: 8000,
    });

    // Just under 1000 ms of healthy frames: still low.
    expect(collect(quality, 16, 61)).toEqual([]);
    expect(quality.tier.id).toBe("low");

    const first = collect(quality, 16, 10);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      reason: "upgrade",
      previous: { id: "low" },
      current: { id: "balanced" },
    });

    // Needs another full healthy window before trying high.
    expect(collect(quality, 16, 30)).toEqual([]);
    expect(quality.tier.id).toBe("balanced");
    const second = collect(quality, 16, 60);
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({
      reason: "upgrade",
      previous: { id: "balanced" },
      current: { id: "high" },
    });
    expect(quality.tier.id).toBe("high");
  });

  it("backs off exponentially after an upgrade probe fails, preventing oscillation", () => {
    const quality = createVillageAdaptiveQuality({
      initialTier: "balanced",
      warmupMs: 0,
      fastFrameMs: 20,
      slowFrameMs: 34,
      upgradeAfterMs: 500,
      minFastSamples: 2,
      degradeAfterMs: 100,
      minSlowSamples: 2,
      probeWindowMs: 500,
      backoffMs: 2000,
      maxBackoffMs: 8000,
    });

    // Upgrade into high on fast frames.
    const upgrades = untilChange(quality, 16, 100);
    expect(upgrades.map((c) => c.current.id)).toEqual(["high"]);

    // Immediately prove the tier too expensive: degrade back to balanced.
    const degrade = untilChange(quality, 60, 10);
    expect(degrade).toHaveLength(1);
    expect(degrade[0]).toMatchObject({
      reason: "degrade",
      previous: { id: "high" },
      current: { id: "balanced" },
    });
    const afterFailure = quality.snapshot();
    expect(afterFailure.probeFailures).toBe(1);
    expect(afterFailure.upgradeBlockedUntil).toBeGreaterThan(
      afterFailure.accumulatedMs
    );

    // Even while fast, the backed-off tier is not retried until the block ends
    // and a fresh healthy window has accumulated.
    expect(collect(quality, 16, 100)).toEqual([]);
    expect(quality.tier.id).toBe("balanced");
    const retried = untilChange(quality, 16, 500);
    expect(retried).toHaveLength(1);
    expect(retried[0]).toMatchObject({
      reason: "upgrade",
      current: { id: "high" },
    });

    // A second immediate failure doubles the backoff (2s -> 4s).
    const secondDegrade = untilChange(quality, 60, 10);
    expect(secondDegrade).toHaveLength(1);
    const secondFailure = quality.snapshot();
    expect(secondFailure.probeFailures).toBe(2);
    expect(
      secondFailure.upgradeBlockedUntil - secondFailure.accumulatedMs
    ).toBeGreaterThan(3500);
  });

  it("does not bank healthy time while an upgrade probe is blocked", () => {
    const quality = createVillageAdaptiveQuality({
      initialTier: "balanced",
      warmupMs: 0,
      upgradeAfterMs: 500,
      minFastSamples: 2,
      degradeAfterMs: 100,
      minSlowSamples: 2,
      probeWindowMs: 500,
      backoffMs: 2000,
      maxBackoffMs: 8000,
    });
    untilChange(quality, 16, 100); // balanced -> high
    const failed = untilChange(quality, 60, 10); // probe failure: high -> balanced
    expect(failed).toHaveLength(1);
    const before = quality.snapshot();
    // Fast frames during the backoff window must not trigger an upgrade.
    expect(collect(quality, 16, 100)).toEqual([]); // 1600 ms < 2000 ms block
    expect(quality.tier.id).toBe("balanced");
    expect(quality.snapshot().upgradeBlockedUntil).toBe(
      before.upgradeBlockedUntil
    );
    // After the block expires a fresh 500ms healthy window is still required.
    const change = untilChange(quality, 16, 400);
    expect(change).toHaveLength(1);
    expect(change[0]!.current.id).toBe("high");
    // One 16 ms frame may straddle the end of the backoff window.
    expect(quality.snapshot().accumulatedMs - before.accumulatedMs).toBeGreaterThanOrEqual(
      2000 + 500 - 20
    );
  });

  it("can be reset back to its initial tier", () => {
    const quality = createVillageAdaptiveQuality();
    collect(quality, 100, 40);
    expect(quality.tier.id).toBe("low");
    quality.reset();
    expect(quality.tier.id).toBe("high");
  });
});
