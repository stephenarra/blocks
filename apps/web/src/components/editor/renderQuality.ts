export type QualityOverride = "full" | "low" | null;

export interface RenderQuality {
  /** True when the frame monitor is allowed to move the factor. */
  adaptive: boolean;
  factor: number;
  dpr: number;
  shadowSize: 1024 | 2048;
  /** ACES + bloom composer. Forced off for the low override and soft frames. */
  bloom: boolean;
  /** Contact AO budget. Forced off for the low override and softer frames. */
  contactAo: boolean;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * `full` and `low` are locked experiment overrides. Anything else, including
 * no query param, follows the live factor from PerformanceMonitor.
 * Factor 1 keeps the current cap of 2x. Lower factors ease pixel ratio down
 * to 70% of that cap, then drop the shadow map once the factor is under 0.6.
 */
export const resolveRenderQuality = (
  devicePixelRatio: number,
  override: QualityOverride,
  adaptiveFactor: number
): RenderQuality => {
  const factor =
    override === "low" ? 0 : override === "full" ? 1 : clamp01(adaptiveFactor);
  const maxDpr = Math.min(Math.max(devicePixelRatio || 1, 1), 2);
  const dpr = Math.round(maxDpr * (0.7 + 0.3 * factor) * 20) / 20;
  const postOk = override !== "low";
  return {
    adaptive: override === null,
    factor,
    dpr,
    shadowSize: factor < 0.6 ? 1024 : 2048,
    bloom: postOk && factor >= 0.6,
    contactAo: postOk && factor >= 0.75,
  };
};

export const qualityOverrideFromSearch = (
  search: string | null | undefined
): QualityOverride => {
  const value = new URLSearchParams(search ?? "").get("perfQuality");
  return value === "full" || value === "low" ? value : null;
};
