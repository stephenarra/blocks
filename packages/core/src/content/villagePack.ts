import { z } from "zod";
import { createRegistry } from "../registry";
import {
  parseTileKey,
  VillageWorldSchema,
  type VillageWorld,
} from "../village/schema";
import {
  CONTENT_PACK_SCHEMA_VERSION,
  ContentPackIdSchema,
  type ContentPack,
  type ContentPackDomain,
  type ContentPackValidationIssue,
} from "./schema";

export const VILLAGE_CONTENT_DOMAIN_ID = "village";

export const VillageSettlementEntrySchema = z
  .object({
    id: ContentPackIdSchema,
    label: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(400).optional(),
    world: VillageWorldSchema,
  })
  .strict();
export type VillageSettlementEntry = z.infer<
  typeof VillageSettlementEntrySchema
>;

export const VillageContentDataSchema = z
  .object({
    settlements: z.array(VillageSettlementEntrySchema).min(1).max(64),
  })
  .strict();
export type VillageContentData = z.infer<typeof VillageContentDataSchema>;

const builtinWorld: VillageWorld = {
  version: 1,
  width: 20,
  height: 20,
  seed: 7,
  timeOfDay: "day",
  mode: "sandbox",
  tiles: {
    "9,9": {
      terrain: "meadow",
      elevation: 0,
      hasPath: false,
      hasWall: false,
      foliage: "none",
    },
  },
  buildings: {
    town_center: {
      id: "town_center",
      gx: 9,
      gz: 9,
      kind: "town_center",
      color: "terracotta",
      floors: 1,
      roofStyle: "gable",
      rotation: 0,
    },
  },
};

export const VILLAGE_BUILTIN_SETTLEMENT: VillageSettlementEntry = {
  id: "starter_meadow",
  label: "Starter Meadow",
  description: "The quiet founding meadow that every settlement starts from.",
  world: builtinWorld,
};

export const VILLAGE_BUILTIN_SETTLEMENT_IDS = new Set([
  VILLAGE_BUILTIN_SETTLEMENT.id,
]);

export const villageSettlementRegistry = createRegistry<VillageSettlementEntry>(
  [VILLAGE_BUILTIN_SETTLEMENT],
  (entry) => entry.id,
  VILLAGE_BUILTIN_SETTLEMENT.id
);

const validateSettlement = (
  entry: VillageSettlementEntry,
  index: number
): ContentPackValidationIssue[] => {
  const issues: ContentPackValidationIssue[] = [];
  const basePath = `data.settlements.${index}`;

  if (VILLAGE_BUILTIN_SETTLEMENT_IDS.has(entry.id)) {
    issues.push({
      code: "domain_invalid",
      message: `Settlement "${entry.id}" conflicts with a built-in settlement`,
      path: `${basePath}.id`,
    });
  }

  const { world } = entry;
  for (const key of Object.keys(world.tiles)) {
    const coord = parseTileKey(key);
    if (!coord) {
      issues.push({
        code: "domain_invalid",
        message: `Tile key "${key}" is not a valid village coordinate`,
        path: `${basePath}.world.tiles.${key}`,
      });
      continue;
    }
    if (coord.gx >= world.width || coord.gz >= world.height) {
      issues.push({
        code: "domain_invalid",
        message: `Tile "${key}" falls outside the ${world.width}×${world.height} settlement`,
        path: `${basePath}.world.tiles.${key}`,
      });
    }
  }

  const occupied = new Map<string, string>();
  for (const [key, building] of Object.entries(world.buildings)) {
    if (building.id !== key) {
      issues.push({
        code: "domain_invalid",
        message: `Building key "${key}" must match its id "${building.id}"`,
        path: `${basePath}.world.buildings.${key}.id`,
      });
    }
    if (building.gx >= world.width || building.gz >= world.height) {
      issues.push({
        code: "domain_invalid",
        message: `Building "${building.id}" falls outside the ${world.width}×${world.height} settlement`,
        path: `${basePath}.world.buildings.${key}`,
      });
    }
    const cell = `${building.gx},${building.gz}`;
    const existing = occupied.get(cell);
    if (existing) {
      issues.push({
        code: "domain_invalid",
        message: `Buildings "${existing}" and "${building.id}" share cell ${cell}`,
        path: `${basePath}.world.buildings.${key}`,
      });
    } else {
      occupied.set(cell, building.id);
    }
  }

  return issues;
};

export const villageContentDomain: ContentPackDomain<VillageContentData> = {
  id: VILLAGE_CONTENT_DOMAIN_ID,
  dataSchema: VillageContentDataSchema,
  validate: (data) => {
    const issues: ContentPackValidationIssue[] = [];
    const seen = new Set<string>();
    data.settlements.forEach((entry, index) => {
      if (seen.has(entry.id)) {
        issues.push({
          code: "domain_invalid",
          message: `Duplicate settlement id "${entry.id}"`,
          path: `data.settlements.${index}.id`,
        });
      }
      seen.add(entry.id);
      issues.push(...validateSettlement(entry, index));
    });
    return issues;
  },
  install: (data, context) => {
    const scoped = context.scope(villageSettlementRegistry);
    for (const settlement of data.settlements) {
      scoped.register(settlement);
    }
  },
};

const harvestBendWorld: VillageWorld = {
  version: 1,
  width: 20,
  height: 20,
  seed: 417,
  timeOfDay: "day",
  mode: "flow",
  tiles: {
    "8,9": {
      terrain: "meadow",
      elevation: 0,
      hasPath: true,
      hasWall: false,
      foliage: "none",
    },
    "9,8": {
      terrain: "meadow",
      elevation: 0,
      hasPath: false,
      hasWall: false,
      foliage: "none",
    },
    "9,9": {
      terrain: "meadow",
      elevation: 0,
      hasPath: true,
      hasWall: false,
      foliage: "none",
    },
    "9,10": {
      terrain: "meadow",
      elevation: 1,
      hasPath: false,
      hasWall: false,
      foliage: "flowers",
    },
    "10,9": {
      terrain: "meadow",
      elevation: 0,
      hasPath: false,
      hasWall: false,
      foliage: "none",
    },
    "10,10": {
      terrain: "meadow",
      elevation: 1,
      hasPath: false,
      hasWall: false,
      foliage: "trees",
    },
  },
  buildings: {
    town_center: {
      id: "town_center",
      gx: 8,
      gz: 9,
      kind: "town_center",
      color: "terracotta",
      floors: 2,
      roofStyle: "gable",
      rotation: 0,
    },
    market_square: {
      id: "market_square",
      gx: 9,
      gz: 8,
      kind: "market",
      color: "ochre",
      floors: 1,
      roofStyle: "hip",
      rotation: 2,
    },
    lane_cottage: {
      id: "lane_cottage",
      gx: 10,
      gz: 9,
      kind: "cottage",
      color: "sage",
      floors: 1,
      roofStyle: "gable",
      rotation: 1,
    },
  },
};

export const VILLAGE_EXAMPLE_PACK: ContentPack<VillageContentData> = {
  manifest: {
    schemaVersion: CONTENT_PACK_SCHEMA_VERSION,
    id: "village-meadow-tales",
    name: "Meadow Tales",
    version: "1.0.0",
    domain: VILLAGE_CONTENT_DOMAIN_ID,
    description:
      "A small authored settlement pack example with a town hall, lane cottage and market square.",
    author: "Blocks Studio",
    tags: ["village", "example", "settlement"],
  },
  data: {
    settlements: [
      {
        id: "harvest_bend",
        label: "Harvest Bend",
        description:
          "A market lane wrapped around a bend in the brook, ready for a quiet storybook run.",
        world: harvestBendWorld,
      },
    ],
  },
};
