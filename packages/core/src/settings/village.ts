import { z } from "zod";
import { createSettingsDefinition } from "./definition";

export const VILLAGE_SETTINGS_ID = "village";
export const VILLAGE_SETTINGS_VERSION = 3;
export const VILLAGE_SETTINGS_STORAGE_KEY = "blocks:settings:village";

export const VILLAGE_CAMERA_PACES = ["gentle", "brisk"] as const;
export type VillageCameraPace = (typeof VILLAGE_CAMERA_PACES)[number];

export const VillageSettingsSchema = z
  .object({
    soundEnabled: z.boolean(),
    cameraPace: z.enum(VILLAGE_CAMERA_PACES),
    /** Off-main-thread village sim stepping when a worker is available. */
    simWorker: z.boolean(),
  })
  .strict();
export type VillageSettings = z.infer<typeof VillageSettingsSchema>;

export const VILLAGE_SETTINGS_DEFAULTS: VillageSettings = {
  soundEnabled: true,
  cameraPace: "gentle",
  simWorker: true,
};

const migrateVillageSettingsV0 = (raw: unknown): unknown => {
  const legacy =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    artStyle: legacy.painted === false ? "classic" : "storybook",
    soundEnabled:
      typeof legacy.muted === "boolean" ? !legacy.muted : true,
    cameraPace: legacy.cameraPace === "brisk" ? "brisk" : "gentle",
  };
};

const migrateVillageSettingsV1 = (raw: unknown): unknown => {
  const legacy =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    soundEnabled:
      typeof legacy.soundEnabled === "boolean" ? legacy.soundEnabled : true,
    cameraPace: legacy.cameraPace === "brisk" ? "brisk" : "gentle",
  };
};

const migrateVillageSettingsV2 = (raw: unknown): unknown => {
  const legacy =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    soundEnabled:
      typeof legacy.soundEnabled === "boolean" ? legacy.soundEnabled : true,
    cameraPace: legacy.cameraPace === "brisk" ? "brisk" : "gentle",
    simWorker:
      typeof legacy.simWorker === "boolean" ? legacy.simWorker : true,
  };
};

export const villageSettingsDefinition = createSettingsDefinition<VillageSettings>({
  id: VILLAGE_SETTINGS_ID,
  version: VILLAGE_SETTINGS_VERSION,
  storageKey: VILLAGE_SETTINGS_STORAGE_KEY,
  schema: VillageSettingsSchema,
  defaults: VILLAGE_SETTINGS_DEFAULTS,
  migrations: [
    {
      from: 0,
      to: 1,
      migrate: migrateVillageSettingsV0,
    },
    {
      from: 1,
      to: 2,
      migrate: migrateVillageSettingsV1,
    },
    {
      from: 2,
      to: 3,
      migrate: migrateVillageSettingsV2,
    },
  ],
});
