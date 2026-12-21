export * from "./schema";
export * from "./rules";
export * from "./pentimento";
export {
  createVillageSimState,
  inspectVillageDiagnostics,
  stepVillageSim,
} from "./simulation";
export type { VillageDiagnostics, VillageSimState } from "./simulation";
export * from "./yjs";
export * from "./ai";
export * from "./cards";
export * from "./catalog";
export * from "./fishing";
export * from "./pathfinding";
export * from "./placementRead";
export * from "./economy";
export * from "./combat";
export * from "./production";
export {
  CRITTER_FAVORITE_GOODS,
  describeCritterDuty,
  describeCritterRole,
  getBuildingCritters,
  goodLabel,
  resolveAgentIdentity,
  resolveCastIdentity,
  resolveCritterIdentity,
} from "./critterIdentity";
export type {
  BuildingCritterView,
  CritterIdentity,
} from "./critterIdentity";

export * from "./places";
export * from "./visits";
export * from "./gardens";
export * from "./ecosystem";
export * from "./landmarks";
export * from "./cast";
export * from "./discoveries";
export * from "./day";
export * from "./timber";
export * from "./storyBeats";
export * from "./proceduralIdentity";
export {
  AMBITION_KINDS,
  COHORT_PRESETS,
  VILLAGER_SPECIES,
  VILLAGE_DISTRICTS,
  compareCityOutcomes,
  createSeededRng,
  generateVillagerCohort,
  simulatePersonalityCity,
} from "./personalities";
export type {
  AmbitionKind,
  CityComparison,
  CitySimulationResult,
  CityStructureCounts,
  CohortPreset,
  CohortPresetId,
  PopulationTrend,
  PopulationTrendKind,
  ProceduralVillager,
  SpeciesGroup,
  TemperamentVector,
  VillageDistrict,
  VillagerSpecies,
} from "./personalities";
export * from "./pigmentRules";
export * from "./characterRegistry";
export * from "./paleFog";
export * from "./storybookJournal";
export * from "./characterIntents";
export * from "./bookRun";
export * from "./adjacencyEvolution";
export * from "./chapterActs";
export * from "./paintedCanvas";
export * from "./foraging";
export * from "./simBench";
export * from "./livingFabric";
export * from "./errandBoard";
export * from "./lifeScenes";
export * from "./highWater";
export * from "./machinery";
export * from "./territory";
export * from "./affordances";
export * from "./worldSim";
export * from "./inspectWorldSim";
