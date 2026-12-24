/**
 * Deterministic village simulation surface.
 *
 * Zero-UI, runtime-agnostic core module — the single live village simulation
 * surface, exported through `packages/core/src/village/live.ts` and
 * `packages/core/src/village/index.ts`.
 */

export * from "./types";
export * from "./adaptability";
export * from "./almanac";
export * from "./districts";
export * from "./tensions";
export * from "./wear";
export * from "./mist";
export * from "./capabilities";
export * from "./decisions";
export * from "./idleTasks";
export * from "./stepKernel";
export * from "./residentTick";
export * from "./cargo";
export * from "./rules";
export * from "./landHistory";
export * from "./community";
export {
  normalizeVillageLayout,
  cloneVillageLayout,
  villageCellNodeId,
  findVillageRoute,
  findVillageEdge,
  villageEdgeCost,
  villageRouteCost,
  villageReachableNodes,
  compareVillageIds,
} from "./graph";
export { deriveVillageLayout } from "./place";
export * from "./smartObjects";
export * from "./fields";
export * from "./memory";
export * from "./utility";
export * from "./reactions";
export * from "./emergence";
export * from "./emergenceProofs";
export * from "./settlement";
export {
  createVillageSimState,
  cloneVillageSimState,
  applyVillageSimCommand,
  applyVillageSimCommands,
  applyVillageEnvironment,
  stepVillageSim,
  observeVillageSim,
  inspectVillageSim,
  villageSimEnvironmentLayoutFingerprint,
} from "./simulation";
export { parseVillageSimState, serializeVillageSimState } from "./persistence";
export * from "./harness";
