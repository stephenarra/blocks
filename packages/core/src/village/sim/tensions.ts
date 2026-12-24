/**
 * Deterministic gentle tensions and trade boat schedule helpers.
 * Pure, immutable, zero-UI core module (no Math.random, no wall-clock timers).
 */

export type VillageTensionKind = "log_jam" | "dry_spell";

export const DEFAULT_TENSION_MAX_DURATION_SECONDS = 45;
export const DEFAULT_TENSION_COOLDOWN_SECONDS = 60;

export const DEFAULT_TRADE_BOAT_INTERVAL_SECONDS = 120;
export const DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS = 25;

export interface VillageTensionConfig {
  readonly maxDurationSeconds: number;
  readonly cooldownSeconds: number;
}

export interface ActiveVillageTension {
  readonly kind: VillageTensionKind;
  readonly startedAtSeconds: number;
  readonly endsAtSeconds: number;
  readonly cooldownSeconds: number;
}

export interface VillageTensionState {
  readonly active: ActiveVillageTension | null;
  readonly cooldownUntilSeconds: number;
}

export interface VillageTensionAdvanceResult {
  readonly state: VillageTensionState;
  readonly cleared: VillageTensionKind | null;
}

export type TradeBoatPhase = "away" | "docked";

export interface TradeBoatState {
  readonly phase: TradeBoatPhase;
  readonly docked: boolean;
  readonly cycleIndex: number;
  readonly cycleElapsedSeconds: number;
  readonly intervalSeconds: number;
  readonly dockDurationSeconds: number;
  readonly secondsUntilNextArrival: number;
  readonly secondsUntilDeparture: number;
}

export function createVillageTensionState(): VillageTensionState {
  return {
    active: null,
    cooldownUntilSeconds: 0,
  };
}

export function canTriggerVillageTension(
  state: VillageTensionState,
  simSeconds: number
): boolean {
  const t = Math.max(0, Number.isFinite(simSeconds) ? simSeconds : 0);
  if (state.active !== null) {
    return false;
  }
  return t >= state.cooldownUntilSeconds;
}

export function triggerVillageTension(
  state: VillageTensionState,
  kind: VillageTensionKind,
  simSeconds: number,
  config: Partial<VillageTensionConfig> = {}
): VillageTensionState {
  const t = Math.max(0, Number.isFinite(simSeconds) ? simSeconds : 0);
  if (!canTriggerVillageTension(state, t)) {
    return state;
  }

  const maxDurationSeconds = Math.max(
    1,
    Number.isFinite(config.maxDurationSeconds)
      ? (config.maxDurationSeconds as number)
      : DEFAULT_TENSION_MAX_DURATION_SECONDS
  );
  const cooldownSeconds = Math.max(
    0,
    Number.isFinite(config.cooldownSeconds)
      ? (config.cooldownSeconds as number)
      : DEFAULT_TENSION_COOLDOWN_SECONDS
  );

  return {
    active: {
      kind,
      startedAtSeconds: t,
      endsAtSeconds: t + maxDurationSeconds,
      cooldownSeconds,
    },
    cooldownUntilSeconds: t + maxDurationSeconds + cooldownSeconds,
  };
}

/**
 * Advances tension state to `simSeconds`. Auto-clears any active tension whose
 * bounded duration has elapsed so gentle tensions can never deadlock.
 */
export function advanceVillageTensionState(
  state: VillageTensionState,
  simSeconds: number
): VillageTensionAdvanceResult {
  const t = Math.max(0, Number.isFinite(simSeconds) ? simSeconds : 0);
  if (state.active === null) {
    return { state, cleared: null };
  }
  if (t >= state.active.endsAtSeconds) {
    return {
      state: {
        active: null,
        cooldownUntilSeconds: Math.max(
          state.cooldownUntilSeconds,
          state.active.endsAtSeconds + state.active.cooldownSeconds
        ),
      },
      cleared: state.active.kind,
    };
  }
  return { state, cleared: null };
}

/**
 * Deterministic periodic trade boat arrival/unload schedule.
 * For each cycle of `intervalSeconds`, the boat is docked during
 * `[intervalSeconds - dockDurationSeconds, intervalSeconds)`.
 */
export function getTradeBoatState(
  simSeconds: number,
  intervalSeconds = DEFAULT_TRADE_BOAT_INTERVAL_SECONDS,
  dockDurationSeconds = DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS
): TradeBoatState {
  const t = Math.max(0, Number.isFinite(simSeconds) ? simSeconds : 0);
  const safeInterval = Math.max(
    1,
    Number.isFinite(intervalSeconds)
      ? intervalSeconds
      : DEFAULT_TRADE_BOAT_INTERVAL_SECONDS
  );
  const safeDockDuration = Math.min(
    safeInterval,
    Math.max(
      0,
      Number.isFinite(dockDurationSeconds)
        ? dockDurationSeconds
        : DEFAULT_TRADE_BOAT_DOCK_DURATION_SECONDS
    )
  );

  const cycleIndex = Math.floor(t / safeInterval);
  const cycleElapsedSeconds = t - cycleIndex * safeInterval;
  const arrivalOffset = safeInterval - safeDockDuration;
  const docked = safeDockDuration > 0 && cycleElapsedSeconds >= arrivalOffset;

  return {
    phase: docked ? "docked" : "away",
    docked,
    cycleIndex,
    cycleElapsedSeconds,
    intervalSeconds: safeInterval,
    dockDurationSeconds: safeDockDuration,
    secondsUntilNextArrival: docked ? 0 : arrivalOffset - cycleElapsedSeconds,
    secondsUntilDeparture: docked ? safeInterval - cycleElapsedSeconds : 0,
  };
}
