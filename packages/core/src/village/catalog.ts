import { createRegistry } from "../registry";
import type { VillageBuildingKind, VillageColorId } from "./schema";

/**
 * Declarative building stats for the village simulation.
 * Pathfinding, deliveries, and later cargo and combat read this registry
 * instead of scattering kind literals and magic numbers.
 */

export type VillageBuildingRole = "home" | "hub" | "support" | "defense";

export interface VillageBuildingSpec {
  kind: VillageBuildingKind;
  label: string;
  role: VillageBuildingRole;
  defaultColor: VillageColorId;
  baseVillagerCap: number;
  pineBonusVillagers: number;
  generatesDemand: boolean;
  speedAuraRadius: number;
  speedAuraMultiplier: number;
  maxHp: number;
  ammoCap: number;
  dawnFortBonus: number;
  upgradeCost: number;
}

const BUILDING_SPECS = {
  town_center: {
    kind: "town_center",
    label: "Town Hall",
    role: "home",
    defaultColor: "terracotta",
    baseVillagerCap: 2,
    pineBonusVillagers: 1,
    generatesDemand: false,
    speedAuraRadius: 0,
    speedAuraMultiplier: 1,
    maxHp: 10,
    ammoCap: 0,
    dawnFortBonus: 0,
    upgradeCost: 6,
  },
  cottage: {
    kind: "cottage",
    label: "Cottage",
    role: "home",
    defaultColor: "terracotta",
    baseVillagerCap: 2,
    pineBonusVillagers: 1,
    generatesDemand: false,
    speedAuraRadius: 0,
    speedAuraMultiplier: 1,
    maxHp: 3,
    ammoCap: 0,
    dawnFortBonus: 0,
    upgradeCost: 4,
  },
  market: {
    kind: "market",
    label: "Market",
    role: "hub",
    defaultColor: "ochre",
    baseVillagerCap: 0,
    pineBonusVillagers: 0,
    generatesDemand: true,
    speedAuraRadius: 0,
    speedAuraMultiplier: 1,
    maxHp: 4,
    ammoCap: 0,
    dawnFortBonus: 0,
    upgradeCost: 5,
  },
  mill: {
    kind: "mill",
    label: "Windmill",
    role: "support",
    defaultColor: "sage",
    baseVillagerCap: 0,
    pineBonusVillagers: 0,
    generatesDemand: true,
    speedAuraRadius: 2,
    speedAuraMultiplier: 1.35,
    maxHp: 3,
    ammoCap: 0,
    dawnFortBonus: 0,
    upgradeCost: 5,
  },
  tower: {
    kind: "tower",
    label: "Watchtower",
    role: "defense",
    defaultColor: "harbor",
    baseVillagerCap: 0,
    pineBonusVillagers: 0,
    generatesDemand: false,
    speedAuraRadius: 0,
    speedAuraMultiplier: 1,
    maxHp: 5,
    ammoCap: 3,
    dawnFortBonus: 2,
    upgradeCost: 6,
  },
} satisfies Record<VillageBuildingKind, VillageBuildingSpec>;

export const villageBuildingRegistry = createRegistry<VillageBuildingSpec>(
  Object.values(BUILDING_SPECS),
  (spec) => spec.kind,
  "cottage"
);

export const getBuildingSpec = (
  kind: VillageBuildingKind
): VillageBuildingSpec => villageBuildingRegistry.get(kind);

/** Markets and mills accept deliveries. Homes and towers do not. */
export const isDestinationBuildingKind = (kind: VillageBuildingKind): boolean =>
  getBuildingSpec(kind).generatesDemand;
