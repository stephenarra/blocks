import type { EnvironmentField, SceneState } from "@blocks/core";

/**
 * Unified play-mode runner contract implemented by simulation engines
 * (`ProvingGroundSimulation`, `GauntletSimulation`, `ShipFlightEngine`, and future modes).
 */
export interface PlayRunner<TSnapshot, TInput = void> {
  readonly snapshot: TSnapshot;
  step(dt: number, input?: TInput): TSnapshot;
  dispose(): void;
}

export type ScenarioStatus = "idle" | "running" | "won" | "failed" | "draw";

/**
 * Declarative contract for pluggable play-mode scenarios (trials, duels, flight runs, etc.).
 * Future prototypes and modes can implement `ScenarioDefinition` to boot a `PlayRunner`
 * without duplicating simulation lifecycle plumbing.
 */
export interface ScenarioDefinition<
  TSetup = SceneState,
  TSnapshot = unknown,
  TInput = void,
> {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly durationSec?: number;
  readonly environment?: EnvironmentField;
  createRunner(
    setup: TSetup
  ): Promise<PlayRunner<TSnapshot, TInput>> | PlayRunner<TSnapshot, TInput>;
}
