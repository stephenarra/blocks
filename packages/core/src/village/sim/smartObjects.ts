/**
 * Pure, data-driven village Smart Objects.
 *
 * Sites advertise actions and emit influence fields without presentation or
 * engine branches. Existing sites derive baseline advertisements from their
 * typed `rule` when no explicit list is authored; the Hearth and Berry Grove
 * helpers are authored fixtures that exercise the same contract.
 */

import { normalizeCargo } from "./cargo";
import {
  createHomeRule,
  createProduceRule,
} from "./rules";
import {
  VILLAGE_DEFAULT_INITIAL_HUNGER,
  VILLAGE_FOOD_ITEM,
  type Cargo,
  type VillageAdvertisement,
  type VillageDriveId,
  type VillageDrives,
  type VillageSiteDefinition,
  type VillageSiteFieldEmission,
} from "./types";

const DEFAULT_STORE_ACTION_SECONDS = 0.5;
const DEFAULT_REST_SECONDS = 1;
const DEFAULT_HEARTH_ACTION_SECONDS = 1;
const DEFAULT_SKILL_XP = 1;
export const DEFAULT_HEARTH_FIELD_EMISSIONS: readonly VillageSiteFieldEmission[] =
  Object.freeze([
    Object.freeze({ channel: "warmth", strength: 1.0, radius: 4 }),
    Object.freeze({ channel: "safety", strength: 0.7, radius: 4 }),
  ]);

export const DEFAULT_BERRY_GROVE_MAX_STOCK = 4;
export const DEFAULT_BERRY_GROVE_REGROWTH_SECONDS = 25;

export const DEFAULT_VILLAGE_DRIVES: VillageDrives = Object.freeze({
  hunger: VILLAGE_DEFAULT_INITIAL_HUNGER,
  energy: 0.2,
  warmth: 0.2,
  social: 0.2,
  curiosity: 0.3,
  safety: 0.1,
});

function normalizedDriveEffects(
  effects: Partial<Record<VillageDriveId, number>>
): Partial<Record<VillageDriveId, number>> {
  return { ...effects };
}

function normalizedCargo(cargo: Cargo | undefined): Cargo | undefined {
  return cargo === undefined ? undefined : normalizeCargo(cargo);
}

function autoAdvertisement(
  site: VillageSiteDefinition,
  suffix: string,
  actionKind: VillageAdvertisement["actionKind"],
  options: {
    readonly driveEffects: Partial<Record<VillageDriveId, number>>;
    readonly durationSeconds: number;
    readonly maxConcurrentUsers: number;
    readonly skillId?: string;
    readonly skillXp?: number;
    readonly inputs?: Cargo;
    readonly outputs?: Cargo;
  }
): VillageAdvertisement {
  const inputs = normalizedCargo(options.inputs);
  const outputs = normalizedCargo(options.outputs);
  return {
    id: `${site.id}:${suffix}`,
    siteId: site.id,
    nodeIds: [...site.nodeIds],
    actionKind,
    driveEffects: normalizedDriveEffects(options.driveEffects),
    ...(options.skillId !== undefined
      ? {
          skillId: options.skillId,
          skillXp: options.skillXp ?? DEFAULT_SKILL_XP,
        }
      : {}),
    durationSeconds: options.durationSeconds,
    ...(inputs !== undefined ? { inputs } : {}),
    ...(outputs !== undefined ? { outputs } : {}),
    maxConcurrentUsers: options.maxConcurrentUsers,
  };
}

/**
 * Explicit advertisements win when authored. Otherwise a deterministic
 * baseline is derived from the rule shape so every existing site remains
 * immediately usable by the utility AI.
 */
export function extractSiteAdvertisements(
  site: VillageSiteDefinition
): readonly VillageAdvertisement[] {
  if (site.advertisements !== undefined) return site.advertisements;
  const rule = site.rule;
  switch (rule.type) {
    case "produce":
      return [
        autoAdvertisement(site, "work", "work", {
          driveEffects: { hunger: -0.4, curiosity: -0.1 },
          durationSeconds: rule.workSeconds,
          maxConcurrentUsers: 1,
          skillId: site.kind,
          inputs: rule.inputs,
          outputs: rule.outputs,
        }),
      ];
    case "store":
      return [
        autoAdvertisement(site, "eat", "eat", {
          driveEffects: { hunger: -0.85 },
          durationSeconds: DEFAULT_STORE_ACTION_SECONDS,
          maxConcurrentUsers: 2,
        }),
        autoAdvertisement(site, "deliver", "deliver", {
          driveEffects: { hunger: -0.2, safety: -0.2 },
          durationSeconds: DEFAULT_STORE_ACTION_SECONDS,
          maxConcurrentUsers: 1,
        }),
      ];
    case "home":
      return [
        autoAdvertisement(site, "rest", "rest", {
          driveEffects: { energy: -0.85, safety: -0.2 },
          durationSeconds: DEFAULT_REST_SECONDS,
          maxConcurrentUsers: 2,
        }),
      ];
    case "project":
    case "repair_edge":
      return [
        autoAdvertisement(site, "project", "project", {
          driveEffects: { safety: -0.5, curiosity: -0.15 },
          durationSeconds: rule.workSeconds,
          maxConcurrentUsers: 1,
          skillId: "building",
          inputs: rule.inputs,
        }),
      ];
  }
}

export function extractAllAdvertisements(
  sites: readonly VillageSiteDefinition[]
): readonly VillageAdvertisement[] {
  return sites.flatMap((site) => extractSiteAdvertisements(site));
}

export type HearthTier = 1 | 2 | 3;

export interface HearthTierConfig {
  readonly kind: string;
  readonly maxConcurrentUsers: number;
  readonly fieldEmissions: readonly VillageSiteFieldEmission[];
  readonly warmDriveEffects: Partial<Record<VillageDriveId, number>>;
  readonly socializeDriveEffects: Partial<Record<VillageDriveId, number>>;
}

export const HEARTH_TIER_CONFIG: Record<HearthTier, HearthTierConfig> =
  Object.freeze({
    1: Object.freeze({
      kind: "hearth",
      maxConcurrentUsers: 4,
      fieldEmissions: DEFAULT_HEARTH_FIELD_EMISSIONS,
      warmDriveEffects: Object.freeze({
        warmth: -0.85,
        social: -0.45,
        energy: -0.2,
      }),
      socializeDriveEffects: Object.freeze({
        social: -0.75,
        warmth: -0.4,
      }),
    }),
    2: Object.freeze({
      kind: "firepit",
      maxConcurrentUsers: 6,
      fieldEmissions: Object.freeze([
        Object.freeze({ channel: "warmth", strength: 1.25, radius: 5 }),
        Object.freeze({ channel: "safety", strength: 0.85, radius: 5 }),
      ]),
      warmDriveEffects: Object.freeze({
        warmth: -0.9,
        social: -0.55,
        energy: -0.25,
      }),
      socializeDriveEffects: Object.freeze({
        social: -0.85,
        warmth: -0.5,
      }),
    }),
    3: Object.freeze({
      kind: "gathering_hall",
      maxConcurrentUsers: 8,
      fieldEmissions: Object.freeze([
        Object.freeze({ channel: "warmth", strength: 1.4, radius: 6 }),
        Object.freeze({ channel: "safety", strength: 1.0, radius: 6 }),
      ]),
      warmDriveEffects: Object.freeze({
        warmth: -0.95,
        social: -0.65,
        energy: -0.35,
      }),
      socializeDriveEffects: Object.freeze({
        social: -0.95,
        warmth: -0.6,
        energy: -0.25,
      }),
    }),
  });

export interface CreateHearthSiteOptions {
  readonly id: string;
  readonly nodeIds: readonly string[];
  readonly label?: string;
  readonly tier?: HearthTier;
}

/**
 * Hearth Smart Object: a warmth/social anchor that emits warmth and safety
 * fields and advertises warming and socializing across upgrade tiers.
 */
export function createHearthSiteDefinition(
  options: CreateHearthSiteOptions
): VillageSiteDefinition {
  const tier: HearthTier = options.tier ?? 1;
  const config = HEARTH_TIER_CONFIG[tier];
  const siteId = options.id;
  const nodeIds = [...options.nodeIds];
  const advertisements: readonly VillageAdvertisement[] = [
    {
      id: `${siteId}:warm`,
      siteId,
      nodeIds: [...nodeIds],
      actionKind: "warm",
      driveEffects: { ...config.warmDriveEffects },
      durationSeconds: DEFAULT_HEARTH_ACTION_SECONDS,
      maxConcurrentUsers: config.maxConcurrentUsers,
    },
    {
      id: `${siteId}:socialize`,
      siteId,
      nodeIds: [...nodeIds],
      actionKind: "socialize",
      driveEffects: { ...config.socializeDriveEffects },
      durationSeconds: DEFAULT_HEARTH_ACTION_SECONDS,
      maxConcurrentUsers: config.maxConcurrentUsers,
    },
  ];
  return {
    id: siteId,
    kind: config.kind,
    nodeIds,
    rule: createHomeRule(1),
    ...(options.label !== undefined ? { label: options.label } : {}),
    advertisements,
    fieldEmissions: config.fieldEmissions,
  };
}

export interface CreateBerryGroveSiteOptions {
  readonly id: string;
  readonly nodeIds: readonly string[];
  readonly label?: string;
  readonly maxStock?: number;
  readonly regrowthSeconds?: number;
}

/**
 * Berry Grove Smart Object: a forageable produce site with renewable stock
 * that advertises foraging work under the `foraging` skill.
 */
export function createBerryGroveSiteDefinition(
  options: CreateBerryGroveSiteOptions
): VillageSiteDefinition {
  const maxStock = options.maxStock ?? DEFAULT_BERRY_GROVE_MAX_STOCK;
  const regrowthSeconds =
    options.regrowthSeconds ?? DEFAULT_BERRY_GROVE_REGROWTH_SECONDS;
  if (!Number.isFinite(maxStock) || maxStock <= 0) {
    throw new Error("village berry grove maxStock must be positive");
  }
  if (!Number.isFinite(regrowthSeconds) || regrowthSeconds <= 0) {
    throw new Error("village berry grove regrowthSeconds must be positive");
  }
  const siteId = options.id;
  const nodeIds = [...options.nodeIds];
  const rule = createProduceRule({
    outputs: { [VILLAGE_FOOD_ITEM]: 1 },
  });
  return {
    id: siteId,
    kind: "berry_grove",
    nodeIds,
    rule,
    ...(options.label !== undefined ? { label: options.label } : {}),
    advertisements: [
      {
        id: `${siteId}:work`,
        siteId,
        nodeIds: [...nodeIds],
        actionKind: "work",
        driveEffects: { hunger: -0.5, curiosity: -0.15 },
        skillId: "foraging",
        skillXp: DEFAULT_SKILL_XP,
        durationSeconds: rule.workSeconds,
        inputs: rule.inputs,
        outputs: rule.outputs,
        maxConcurrentUsers: 1,
      },
    ],
    regrowth: { maxStock, regrowthSeconds },
  };
}

export function createDefaultDrives(initialHunger?: number): VillageDrives {
  return Object.freeze({
    ...DEFAULT_VILLAGE_DRIVES,
    hunger: initialHunger ?? VILLAGE_DEFAULT_INITIAL_HUNGER,
  });
}
