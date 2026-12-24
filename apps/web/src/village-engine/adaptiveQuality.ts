/**
 * Pure, zero-Three adaptive quality controller for the live `/village` scene.
 *
 * Frame intervals are sampled from the render loop. Sustained slow frames step
 * the renderer down through a small set of tiers; recovery requires a much
 * longer stretch of healthy frames so a transient hitch never bounces quality
 * up and down. A failed upgrade probe imposes an exponential backoff before
 * that tier is tried again. The hot path performs no allocations: `sample`
 * returns `null` unless the tier actually changes.
 */

export type VillageQualityTierId = "high" | "balanced" | "low";
export type VillagePostprocessQuality = "full" | "cheap";

export interface VillageQualityTier {
  readonly id: VillageQualityTierId;
  /** Multiplier applied to the viewport's base device pixel ratio. */
  readonly resolutionScale: number;
  /** Sun shadow map edge in pixels; 0 disables the shadow pass. */
  readonly shadowSize: number;
  /** Full multi-tap watercolor pass or cheap contour/color fallback. */
  readonly postprocess: VillagePostprocessQuality;
}

/**
 * Ordered from highest to lowest fidelity. Fast hardware stays on `high`;
 * slow hardware settles on `low` with a cheap watercolor composite, reduced
 * internal resolution, and no shadow-map pass.
 */
export const VILLAGE_QUALITY_TIERS: readonly VillageQualityTier[] = [
  {
    id: "high",
    resolutionScale: 1,
    shadowSize: 2048,
    postprocess: "full",
  },
  {
    id: "balanced",
    resolutionScale: 0.75,
    shadowSize: 1024,
    postprocess: "full",
  },
  {
    id: "low",
    resolutionScale: 0.5,
    shadowSize: 0,
    postprocess: "cheap",
  },
] as const;

export const VILLAGE_QUALITY_TIER_COUNT = VILLAGE_QUALITY_TIERS.length;

export function getVillageQualityTier(id: VillageQualityTierId): VillageQualityTier {
  const found = VILLAGE_QUALITY_TIERS.find((tier) => tier.id === id);
  return found ?? VILLAGE_QUALITY_TIERS[0]!;
}

/** Effective internal pixel ratio for a viewport base ratio and quality tier. */
export function resolveTierPixelRatio(
  basePixelRatio: number,
  tier: VillageQualityTier
): number {
  const base =
    Number.isFinite(basePixelRatio) && basePixelRatio > 0 ? basePixelRatio : 1;
  return Math.max(0.25, base * tier.resolutionScale);
}

export interface VillageAdaptiveQualityOptions {
  /** Frame interval at or below this is counted as healthy (default 20 ms). */
  fastFrameMs?: number;
  /** Frame interval at or above this is counted as slow (default 34 ms). */
  slowFrameMs?: number;
  /** Startup/compile grace period before samples are classified (default 500 ms). */
  warmupMs?: number;
  /** Accumulated slow frame time before dropping one tier (default 650 ms). */
  degradeAfterMs?: number;
  /** Minimum slow samples before dropping a tier (default 2). */
  minSlowSamples?: number;
  /** Accumulated healthy frame time before raising one tier (default 4000 ms). */
  upgradeAfterMs?: number;
  /** Minimum healthy samples before raising a tier (default 12). */
  minFastSamples?: number;
  /** A degrade this soon after an upgrade counts as a failed probe (default 3000 ms). */
  probeWindowMs?: number;
  /** Initial upgrade backoff after a failed probe (default 10000 ms). */
  backoffMs?: number;
  /** Upper bound for exponential upgrade backoff (default 60000 ms). */
  maxBackoffMs?: number;
  /** Frame intervals above this are treated as tab-switch stalls (default 2500 ms). */
  stallFrameMs?: number;
  /** Starting tier (default "high"). */
  initialTier?: VillageQualityTierId;
}

export interface VillageAdaptiveQualityChange {
  readonly previous: VillageQualityTier;
  readonly current: VillageQualityTier;
  readonly reason: "degrade" | "upgrade";
}

export interface VillageAdaptiveQualitySnapshot {
  readonly tier: VillageQualityTierId;
  readonly tierIndex: number;
  readonly accumulatedMs: number;
  readonly probeFailures: number;
  readonly upgradeBlockedUntil: number;
}

export interface VillageAdaptiveQuality {
  readonly tier: VillageQualityTier;
  /**
   * Feed one measured frame interval in milliseconds. Returns a change record
   * only when the quality tier changes; otherwise returns `null`.
   */
  sample(frameMs: number): VillageAdaptiveQualityChange | null;
  snapshot(): VillageAdaptiveQualitySnapshot;
  reset(): void;
}

function positiveOption(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

export function createVillageAdaptiveQuality(
  options: VillageAdaptiveQualityOptions = {}
): VillageAdaptiveQuality {
  const fastFrameMs = positiveOption(options.fastFrameMs, 20);
  const slowFrameMs = Math.max(
    positiveOption(options.slowFrameMs, 34),
    fastFrameMs + 0.001
  );
  const warmupMs = Math.max(0, options.warmupMs ?? 500);
  const degradeAfterMs = positiveOption(options.degradeAfterMs, 650);
  const minSlowSamples = Math.max(
    1,
    Math.floor(positiveOption(options.minSlowSamples, 2))
  );
  const upgradeAfterMs = positiveOption(options.upgradeAfterMs, 4000);
  const minFastSamples = Math.max(
    1,
    Math.floor(positiveOption(options.minFastSamples, 12))
  );
  const probeWindowMs = positiveOption(options.probeWindowMs, 3000);
  const backoffMs = positiveOption(options.backoffMs, 10000);
  const maxBackoffMs = Math.max(
    backoffMs,
    positiveOption(options.maxBackoffMs, 60000)
  );
  const stallFrameMs = positiveOption(options.stallFrameMs, 2500);
  const initialTier = getVillageQualityTier(options.initialTier ?? "high");
  const initialIndex = Math.max(
    0,
    VILLAGE_QUALITY_TIERS.findIndex((tier) => tier.id === initialTier.id)
  );

  let tierIndex = initialIndex;
  let clockMs = 0;
  let warmupRemainingMs = warmupMs;
  let slowAccumMs = 0;
  let slowSamples = 0;
  let fastAccumMs = 0;
  let fastSamples = 0;
  let lastUpgradeClock = -1;
  let probeFailures = 0;
  let upgradeBlockedUntil = 0;

  const clearWindow = (): void => {
    slowAccumMs = 0;
    slowSamples = 0;
    fastAccumMs = 0;
    fastSamples = 0;
  };

  return {
    get tier(): VillageQualityTier {
      return VILLAGE_QUALITY_TIERS[tierIndex]!;
    },

    sample(frameMs: number): VillageAdaptiveQualityChange | null {
      if (!Number.isFinite(frameMs) || frameMs <= 0) return null;
      if (frameMs > stallFrameMs) {
        clearWindow();
        return null;
      }

      clockMs += frameMs;

      if (warmupRemainingMs > 0) {
        warmupRemainingMs = Math.max(0, warmupRemainingMs - frameMs);
        return null;
      }

      // A probe survived long enough to be considered accepted; relax the
      // backoff penalty gradually so genuinely improved hardware can recover.
      if (lastUpgradeClock >= 0 && clockMs - lastUpgradeClock > probeWindowMs) {
        lastUpgradeClock = -1;
        probeFailures = Math.max(0, probeFailures - 1);
      }

      if (frameMs <= fastFrameMs) {
        fastAccumMs = Math.min(fastAccumMs + frameMs, upgradeAfterMs);
        fastSamples = Math.min(fastSamples + 1, minFastSamples);
        slowAccumMs = 0;
        slowSamples = 0;
      } else if (frameMs >= slowFrameMs) {
        slowAccumMs = Math.min(slowAccumMs + frameMs, degradeAfterMs);
        slowSamples = Math.min(slowSamples + 1, minSlowSamples);
        fastAccumMs = 0;
        fastSamples = 0;
      }
      // Intervals between fastFrameMs and slowFrameMs sit in the hysteresis
      // deadband: they neither build toward an upgrade nor a downgrade.

      const canDegrade = tierIndex < VILLAGE_QUALITY_TIERS.length - 1;
      if (
        canDegrade &&
        slowAccumMs >= degradeAfterMs &&
        slowSamples >= minSlowSamples
      ) {
        const previous = VILLAGE_QUALITY_TIERS[tierIndex]!;
        if (
          lastUpgradeClock >= 0 &&
          clockMs - lastUpgradeClock <= probeWindowMs
        ) {
          probeFailures += 1;
          const backoff = Math.min(
            maxBackoffMs,
            backoffMs * 2 ** Math.min(probeFailures - 1, 16)
          );
          upgradeBlockedUntil = clockMs + backoff;
          lastUpgradeClock = -1;
        }
        tierIndex += 1;
        clearWindow();
        return {
          previous,
          current: VILLAGE_QUALITY_TIERS[tierIndex]!,
          reason: "degrade",
        };
      }

      if (tierIndex > 0) {
        if (clockMs < upgradeBlockedUntil) {
          // Do not bank healthy time while an upgrade probe is backing off.
          fastAccumMs = 0;
          fastSamples = 0;
          return null;
        }
        if (
          fastAccumMs >= upgradeAfterMs &&
          fastSamples >= minFastSamples
        ) {
          const previous = VILLAGE_QUALITY_TIERS[tierIndex]!;
          tierIndex -= 1;
          lastUpgradeClock = clockMs;
          clearWindow();
          return {
            previous,
            current: VILLAGE_QUALITY_TIERS[tierIndex]!,
            reason: "upgrade",
          };
        }
      }

      return null;
    },

    snapshot(): VillageAdaptiveQualitySnapshot {
      return {
        tier: VILLAGE_QUALITY_TIERS[tierIndex]!.id,
        tierIndex,
        accumulatedMs: clockMs,
        probeFailures,
        upgradeBlockedUntil,
      };
    },

    reset(): void {
      tierIndex = initialIndex;
      clockMs = 0;
      warmupRemainingMs = warmupMs;
      lastUpgradeClock = -1;
      probeFailures = 0;
      upgradeBlockedUntil = 0;
      clearWindow();
    },
  };
}
