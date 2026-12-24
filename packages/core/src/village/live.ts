/**
 * Named live `/village` core surface.
 *
 * New live features and external tools/importers should use this surface or
 * the `villageLive` namespace from `@blocks/core`. The `./index` barrel
 * mirrors this surface only; the retired WorldSim/storybook modules have been
 * removed from core.
 *
 * Core stays zero-UI and runtime-agnostic. Coordinates and spatial layout
 * belong to the web presentation/realization adapters, not to these modules,
 * and those adapters observe/realize simulation rather than mutating it.
 */

export * from "./sim";
