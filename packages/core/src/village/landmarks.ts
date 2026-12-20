import {
  collectVillageReachablePathKeys,
  deriveVillageClearingSites,
  findVillageAnchorBuilding,
  floodVillageHomeLandComponent,
  getVillageSiteConnection,
  hasAdjacentVillageWater,
  summarizeVillageClearings,
  villageHash01,
  VILLAGE_CARDINAL_STEPS,
  type VillageClearing,
} from "./exploration";
import { eachStoredTile } from "./pathfinding";
import {
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageWorld,
} from "./schema";

export const VILLAGE_LANDMARK_KINDS = ["hollow_oak", "old_apiary"] as const;

export type VillageLandmarkKind = (typeof VILLAGE_LANDMARK_KINDS)[number];

export interface VillageLandmarkSpec {
  kind: VillageLandmarkKind;
  label: string;
  subtitle: string;
  effectLabel: string;
  bonusDawnCoins: number;
}

export const VILLAGE_LANDMARK_SPECS: Record<
  VillageLandmarkKind,
  VillageLandmarkSpec
> = {
  hollow_oak: {
    kind: "hollow_oak",
    label: "Hollow Oak",
    subtitle: "Old hare-door tree · Connect by path or bridge",
    effectLabel: "+2 Dawn Coins",
    bonusDawnCoins: 2,
  },
  old_apiary: {
    kind: "old_apiary",
    label: "Meadow Apiary",
    subtitle: "Straw skeps & clover · Connect by path or bridge",
    effectLabel: "+1 Dawn Coin",
    bonusDawnCoins: 1,
  },
};

export interface VillageLandmark {
  id: string;
  kind: VillageLandmarkKind;
  gx: number;
  gz: number;
  elevation: 0 | 1 | 2 | 3;
  connected: boolean;
  label: string;
  subtitle: string;
  effectLabel: string;
  bonusDawnCoins: number;
}

export type VillageRestorationStage = 0 | 1 | 2 | 3;

export interface VillageLandmarkMilestone {
  id: string;
  stage: 1 | 2 | 3;
  label: string;
  description: string;
  rewardLabel: string;
  rewardDawnCoins: number;
  reached: boolean;
}

export interface VillageLandmarkProgress extends VillageLandmark {
  pathLinks: number;
  bridgeNearby: boolean;
  stage: VillageRestorationStage;
  milestones: VillageLandmarkMilestone[];
  nextMilestone: VillageLandmarkMilestone | null;
  restorationBonusDawnCoins: number;
}

export interface VillageLandmarkSummary {
  landmarks: VillageLandmarkProgress[];
  awakenedCount: number;
  /** Total exploration, restoration, and clearing Dawn coins. */
  bonusDawnCoins: number;
  landmarkBaseDawnCoins: number;
  restorationBonusDawnCoins: number;
  clearingBonusDawnCoins: number;
  tendedCount: number;
  restoredCount: number;
  milestonesReached: number;
  milestonesTotal: number;
  discoveredClearingCount: number;
  totalClearingCount: number;
  clearings: VillageClearing[];
}

interface CandidateTile {
  gx: number;
  gz: number;
  elevation: 0 | 1 | 2 | 3;
  acrossWater: boolean;
  distFromAnchor: number;
  nearWater: boolean;
  tieBreak: number;
}

/**
 * Derives 1–2 deterministic connectable storybook landmarks from the island's
 * terrain and seed. Positions depend only on island geography + anchor so
 * landmarks never teleport as the player builds.
 */
export const deriveVillageLandmarks = (
  world: VillageWorld
): VillageLandmark[] => {
  const anchor = findVillageAnchorBuilding(world);
  const anchorCoord: GridCoord = anchor
    ? { gx: anchor.gx, gz: anchor.gz }
    : { gx: Math.floor(world.width / 2), gz: Math.floor(world.height / 2) };

  const homeLand = floodVillageHomeLandComponent(world, anchorCoord);
  const candidates: CandidateTile[] = [];

  eachStoredTile(world, (coord, tile) => {
    if (tile.terrain === "water") return;
    if (
      coord.gx < 2 ||
      coord.gx > world.width - 3 ||
      coord.gz < 2 ||
      coord.gz > world.height - 3
    ) {
      return;
    }
    const dist =
      Math.abs(coord.gx - anchorCoord.gx) + Math.abs(coord.gz - anchorCoord.gz);
    if (dist < 4) return;
    // Avoid immediate cliff-edge water-surrounded single-tile rocks
    let landNeighbors = 0;
    for (const step of VILLAGE_CARDINAL_STEPS) {
      const nx = coord.gx + step.dx;
      const nz = coord.gz + step.dz;
      if (
        isInVillageBounds(nx, nz, world.width, world.height) &&
        Object.hasOwn(world.tiles, tileKey(nx, nz)) &&
        getTileAt(world, nx, nz).terrain !== "water"
      ) {
        landNeighbors += 1;
      }
    }
    if (landNeighbors < 2) return;

    candidates.push({
      gx: coord.gx,
      gz: coord.gz,
      elevation: tile.elevation,
      acrossWater: homeLand.size > 0 && !homeLand.has(tileKey(coord.gx, coord.gz)),
      distFromAnchor: dist,
      nearWater: hasAdjacentVillageWater(world, coord.gx, coord.gz),
      tieBreak: villageHash01(world.seed, coord.gx, coord.gz, 17),
    });
  });

  if (candidates.length === 0) return [];

  // Slot 1: Strongly prefers across the brook (rewards building a bridge!)
  const slot1Scored = [...candidates].sort((a, b) => {
    const score = (c: CandidateTile) =>
      (c.acrossWater ? 10 : 0) +
      (c.distFromAnchor >= 5 && c.distFromAnchor <= 9 ? 2.5 : 0) +
      (c.nearWater ? 0.6 : 0) +
      c.tieBreak;
    return score(b) - score(a) || a.gx - b.gx || a.gz - b.gz;
  });
  const first = slot1Scored[0]!;

  // Slot 2: Opposite flank / upland, well separated from Slot 1 and anchor
  const slot2Candidates = candidates.filter(
    (c) => Math.abs(c.gx - first.gx) + Math.abs(c.gz - first.gz) >= 5
  );
  const slot2Scored = [...slot2Candidates].sort((a, b) => {
    const score = (c: CandidateTile) =>
      (c.elevation >= 2 ? 3.2 : 0) +
      (c.acrossWater !== first.acrossWater ? 2.4 : 0) +
      (c.distFromAnchor >= 4 && c.distFromAnchor <= 8 ? 1.8 : 0) +
      villageHash01(world.seed, c.gx, c.gz, 43);
    return score(b) - score(a) || a.gx - b.gx || a.gz - b.gz;
  });
  const second = slot2Scored[0] ?? null;

  const picked = second ? [first, second] : [first];
  const reachablePaths = collectVillageReachablePathKeys(world, anchor);

  // Pick deterministic distinct landmark kinds based on terrain.
  const firstKind: VillageLandmarkKind = first.acrossWater
    ? "hollow_oak"
    : "old_apiary";
  const secondKind: VillageLandmarkKind =
    firstKind === "hollow_oak" ? "old_apiary" : "hollow_oak";

  const kinds: VillageLandmarkKind[] = [firstKind, secondKind];
  const landmarks: VillageLandmark[] = [];

  for (let i = 0; i < picked.length; i += 1) {
    const slot = picked[i]!;
    // If a building already occupies this exact tile, yield cleanly rather than overlapping.
    if (getBuildingAt(world, slot.gx, slot.gz)) continue;
    const kind = kinds[i] ?? "old_apiary";
    const spec = VILLAGE_LANDMARK_SPECS[kind];
    const connected = getVillageSiteConnection(
      world,
      slot.gx,
      slot.gz,
      anchor,
      reachablePaths
    ).connected;
    landmarks.push({
      id: `landmark_${kind}_${slot.gx}_${slot.gz}`,
      kind,
      gx: slot.gx,
      gz: slot.gz,
      elevation: slot.elevation,
      connected,
      label: spec.label,
      subtitle: spec.subtitle,
      effectLabel: spec.effectLabel,
      bonusDawnCoins: spec.bonusDawnCoins,
    });
  }

  return landmarks;
};

const buildLandmarkMilestones = (
  landmark: VillageLandmark,
  stage: VillageRestorationStage
): VillageLandmarkMilestone[] => [
  {
    id: "reach",
    stage: 1,
    label: `Find the ${landmark.label}`,
    description:
      "Connect a path or bridge from the Town Hall to the landmark clearing.",
    rewardLabel: landmark.effectLabel,
    rewardDawnCoins: 0,
    reached: stage >= 1,
  },
  {
    id: "tend",
    stage: 2,
    label: "Tend the wayside",
    description:
      "Ring the clearing with a second path or bridge link, or bring a reachable bridge nearby.",
    rewardLabel: "+1 Dawn coin",
    rewardDawnCoins: 1,
    reached: stage >= 2,
  },
  {
    id: "restore",
    stage: 3,
    label: `Restore the ${landmark.label}`,
    description:
      "Complete a winding trail of three connected path/bridge links, or pair a nearby bridge with two links.",
    rewardLabel: "+2 Dawn coins",
    rewardDawnCoins: 2,
    reached: stage >= 3,
  },
];

/**
 * Adds staged restoration milestones to each landmark. Milestones are derived
 * from the current reachable path/bridge network, so saves need no new state.
 */
export const deriveVillageLandmarkProgress = (
  world: VillageWorld
): VillageLandmarkProgress[] => {
  const landmarks = deriveVillageLandmarks(world);
  if (landmarks.length === 0) return [];
  const anchor = findVillageAnchorBuilding(world);
  const reachablePaths = collectVillageReachablePathKeys(world, anchor);

  return landmarks.map((landmark) => {
    const connection = getVillageSiteConnection(
      world,
      landmark.gx,
      landmark.gz,
      anchor,
      reachablePaths
    );
    let stage: VillageRestorationStage = 0;
    if (connection.connected) {
      stage = 1;
      if (connection.pathLinks >= 2 || connection.bridgeNearby) stage = 2;
      if (
        connection.pathLinks >= 3 ||
        (connection.bridgeNearby && connection.pathLinks >= 2)
      ) {
        stage = 3;
      }
    }
    const milestones = buildLandmarkMilestones(landmark, stage);
    const nextMilestone =
      milestones.find((milestone) => !milestone.reached) ?? null;
    const restorationBonusDawnCoins = milestones.reduce(
      (sum, milestone) =>
        milestone.reached ? sum + milestone.rewardDawnCoins : sum,
      0
    );
    return {
      ...landmark,
      connected: connection.connected,
      pathLinks: connection.pathLinks,
      bridgeNearby: connection.bridgeNearby,
      stage,
      milestones,
      nextMilestone,
      restorationBonusDawnCoins,
    };
  });
};

export const getLandmarkSummary = (
  world: VillageWorld
): VillageLandmarkSummary => {
  const landmarks = deriveVillageLandmarkProgress(world);
  const reserved = new Set<string>(
    landmarks.map((landmark) => tileKey(landmark.gx, landmark.gz))
  );
  const clearings = deriveVillageClearingSites(world, reserved);
  const clearingSummary = summarizeVillageClearings(clearings);

  let awakenedCount = 0;
  let landmarkBaseDawnCoins = 0;
  let restorationBonusDawnCoins = 0;
  let tendedCount = 0;
  let restoredCount = 0;
  let milestonesReached = 0;
  let milestonesTotal = 0;

  for (const landmark of landmarks) {
    milestonesTotal += landmark.milestones.length;
    milestonesReached += landmark.milestones.filter(
      (milestone) => milestone.reached
    ).length;
    if (!landmark.connected) continue;
    awakenedCount += 1;
    landmarkBaseDawnCoins += landmark.bonusDawnCoins;
    restorationBonusDawnCoins += landmark.restorationBonusDawnCoins;
    if (landmark.stage >= 2) tendedCount += 1;
    if (landmark.stage >= 3) restoredCount += 1;
  }

  return {
    landmarks,
    awakenedCount,
    bonusDawnCoins:
      landmarkBaseDawnCoins +
      restorationBonusDawnCoins +
      clearingSummary.bonusDawnCoins,
    landmarkBaseDawnCoins,
    restorationBonusDawnCoins,
    clearingBonusDawnCoins: clearingSummary.bonusDawnCoins,
    tendedCount,
    restoredCount,
    milestonesReached,
    milestonesTotal,
    discoveredClearingCount: clearingSummary.discoveredCount,
    totalClearingCount: clearingSummary.totalCount,
    clearings,
  };
};

/**
 * Derives 1–2 quiet clearings that never overlap derived landmarks. Clearings
 * become discovered when a path or bridge from the Town Hall reaches them.
 */
export const deriveVillageClearings = (
  world: VillageWorld
): VillageClearing[] => {
  const reserved = new Set<string>(
    deriveVillageLandmarks(world).map((landmark) =>
      tileKey(landmark.gx, landmark.gz)
    )
  );
  return deriveVillageClearingSites(world, reserved);
};

/**
 * Returns dormant landmarks that sit within `radius` (default 1, or 2 for bridges)
 * of a candidate placement cell, used by hover preview guides.
 */
export const getDormantLandmarksNear = (
  world: VillageWorld,
  gx: number,
  gz: number,
  radius = 1
): VillageLandmark[] => {
  const landmarks = deriveVillageLandmarks(world);
  return landmarks.filter((landmark) => {
    if (landmark.connected) return false;
    const dist = Math.abs(landmark.gx - gx) + Math.abs(landmark.gz - gz);
    return dist <= radius;
  });
};

/** Helper to look up whether a stored tile key hosts a landmark. */
export const getLandmarkAt = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageLandmark | null => {
  const coord = parseTileKey(tileKey(gx, gz));
  if (!coord) return null;
  return (
    deriveVillageLandmarks(world).find(
      (landmark) => landmark.gx === coord.gx && landmark.gz === coord.gz
    ) ?? null
  );
};

export * from "./exploration";
