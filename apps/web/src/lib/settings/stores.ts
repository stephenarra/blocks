import {
  createSettingsStore,
  villageSettingsDefinition,
  type SettingsStorage,
  type SettingsStore,
  type VillageSettings,
} from "./core";

export interface SettingsStoreOverrides {
  storage?: SettingsStorage | null;
  storageKey?: string;
}

export const createVillageSettingsStore = (
  options: SettingsStoreOverrides = {}
): SettingsStore<VillageSettings> =>
  createSettingsStore(villageSettingsDefinition, options);

let defaultVillageStore: SettingsStore<VillageSettings> | null = null;

export const getVillageSettingsStore = (): SettingsStore<VillageSettings> => {
  defaultVillageStore ??= createVillageSettingsStore();
  return defaultVillageStore;
};
