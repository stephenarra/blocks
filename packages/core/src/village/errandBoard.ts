import {
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type VillageBuildingKind,
  type VillageWorld,
} from "./schema";

export const ERRAND_CAST_IDS = [
  "oren",
  "clara",
  "finch",
  "pip",
  "milo",
  "wren",
  "rook",
] as const;
type CharacterId = (typeof ERRAND_CAST_IDS)[number];
export type ErrandCharacterId = CharacterId;

export const LOAD_KINDS = [
  "timber",
  "driftwood",
  "flour",
  "bread",
  "ladder",
  "hod",
  "plank",
  "lantern",
] as const;
export type LoadKind = (typeof LOAD_KINDS)[number];

export const WORLD_STORE_KINDS = [
  "timber_pile",
  "driftwood_stack",
  "flour_sacks",
  "bread_basket",
  "builder_tools",
] as const;
export type WorldStoreKind = (typeof WORLD_STORE_KINDS)[number];

export interface WorldStore {
  id: string;
  kind: WorldStoreKind;
  gx: number;
  gz: number;
  capacity: number;
  items: LoadKind[];
}

export const BLUEPRINT_KINDS = [
  "cottage",
  "garden",
  "dock",
  "bench",
] as const;
export type BlueprintKind = (typeof BLUEPRINT_KINDS)[number];

export interface BlueprintSite {
  id: string;
  gx: number;
  gz: number;
  kind: BlueprintKind;
  proposer: CharacterId;
  timberNeeded: number;
  timberDelivered: number;
  progress: number;
  stakedAt: number;
  completed: boolean;
}

export type ErrandKind =
  | "forage_timber"
  | "forage_driftwood"
  | "build_reaction"
  | "autonomous_build"
  | "mend";

export type ErrandPhase = "fetching" | "hauling" | "working" | "returning";

export interface ErrandAssignment {
  id: string;
  characterId: CharacterId;
  kind: ErrandKind;
  phase: ErrandPhase;
  load: LoadKind | null;
  fromGx: number;
  fromGz: number;
  toGx: number;
  toGz: number;
  sourceStoreId: string | null;
  targetStoreId: string | null;
  blueprintId: string | null;
  reactionId: string | null;
  mendId: string | null;
  phaseElapsed: number;
  phaseDuration: number;
}

export interface BuildReactionSite {
  id: string;
  gx: number;
  gz: number;
  kind: VillageBuildingKind;
  pendingTools: LoadKind[];
  completedTools: LoadKind[];
}

export interface MendSite {
  id: string;
  gx: number;
  gz: number;
  assigned: boolean;
}

export interface ErrandBoardSnapshot {
  elapsed: number;
  stores: WorldStore[];
  blueprints: BlueprintSite[];
  assignments: Partial<Record<CharacterId, ErrandAssignment>>;
  buildReactions: BuildReactionSite[];
  mendSites: MendSite[];
  completedBlueprints: BlueprintSite[];
}

export interface ErrandStepOptions {
  allowAutonomousBuild?: boolean;
}

export interface ErrandBoard {
  sync(world: VillageWorld): void;
  step(dt: number, world: VillageWorld, options?: ErrandStepOptions): void;
  notifyPlayerPlacement(
    gx: number,
    gz: number,
    kind: VillageBuildingKind
  ): void;
  notifyFogDampened(gx: number, gz: number): void;
  cancelBlueprintAt(gx: number, gz: number): boolean;
  drainCompletedBlueprints(): BlueprintSite[];
  getSnapshot(): ErrandBoardSnapshot;
}

export const AUTONOMOUS_BUILD_COOLDOWN_SECONDS = 80;

// Autonomous cottage builds are rationed: one per two player-placed buildings.
const AUTONOMOUS_COTTAGE_BASE_PROBABILITY = 0.08;

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const FORAGE_HAUL_SECONDS = 3.0;
const BUILD_REACTION_HAUL_SECONDS = 2.0;
const BUILD_REACTION_WORK_SECONDS = 2.5;
const BUILD_REACTION_RETURN_SECONDS = 1.5;
const AUTONOMOUS_HAUL_SECONDS = 2.5;
const AUTONOMOUS_WORK_SECONDS = 4.0;
const MEND_HAUL_SECONDS = 2.0;
const MEND_WORK_SECONDS = 2.5;

const BUILDER_PRIORITY: readonly CharacterId[] = [
  "clara",
  "finch",
  "oren",
  "pip",
  "wren",
  "milo",
  "rook",
];

const MENDER_PRIORITY: readonly CharacterId[] = [
  "rook",
  "pip",
  "wren",
  "clara",
  "finch",
  "oren",
  "milo",
];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashNumbers(...values: number[]): number {
  let h = 2166136261 >>> 0;
  for (const v of values) {
    h ^= Math.floor(v) >>> 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function isMeadowTileOpen(world: VillageWorld, gx: number, gz: number): boolean {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) return false;
  const tile = getTileAt(world, gx, gz);
  if (tile.terrain !== "meadow") return false;
  if (tile.hasPath || tile.hasWall) return false;
  if (getBuildingAt(world, gx, gz)) return false;
  return true;
}

function touchesWater(world: VillageWorld, gx: number, gz: number): boolean {
  return CARDINAL_OFFSETS.some(({ dx, dz }) => {
    const nx = gx + dx;
    const nz = gz + dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) return false;
    return getTileAt(world, nx, nz).terrain === "water";
  });
}

function touchesPathOrBuilding(
  world: VillageWorld,
  gx: number,
  gz: number
): boolean {
  return CARDINAL_OFFSETS.some(({ dx, dz }) => {
    const nx = gx + dx;
    const nz = gz + dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) return false;
    const neighbor = getTileAt(world, nx, nz);
    if (neighbor.hasPath) return true;
    return Boolean(getBuildingAt(world, nx, nz));
  });
}

function countStoreLoad(
  stores: readonly WorldStore[],
  kinds: readonly LoadKind[]
): number {
  let total = 0;
  for (const store of stores) {
    for (const item of store.items) {
      if (kinds.includes(item)) total += 1;
    }
  }
  return total;
}

function findTownCenter(world: VillageWorld): { gx: number; gz: number } | null {
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const hall = buildings.find((b) => b.kind === "town_center");
  if (!hall) return null;
  return { gx: hall.gx, gz: hall.gz };
}

function findFirstRiverbank(
  world: VillageWorld,
  anchor: { gx: number; gz: number }
): { gx: number; gz: number } | null {
  const candidates: Array<{ gx: number; gz: number; dist: number }> = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain === "water") continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (!touchesWater(world, coord.gx, coord.gz)) continue;
    const dx = coord.gx - anchor.gx;
    const dz = coord.gz - anchor.gz;
    candidates.push({ gx: coord.gx, gz: coord.gz, dist: dx * dx + dz * dz });
  }
  if (candidates.length === 0) return null;
  candidates.sort(
    (a, b) => a.dist - b.dist || a.gz - b.gz || a.gx - b.gx
  );
  const best = candidates[0]!;
  return { gx: best.gx, gz: best.gz };
}

function findNearestTreeTile(
  world: VillageWorld,
  anchor: { gx: number; gz: number }
): { gx: number; gz: number } | null {
  const candidates: Array<{ gx: number; gz: number; dist: number }> = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain === "water") continue;
    if (tile.foliage !== "trees") continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    const dx = coord.gx - anchor.gx;
    const dz = coord.gz - anchor.gz;
    candidates.push({ gx: coord.gx, gz: coord.gz, dist: dx * dx + dz * dz });
  }
  if (candidates.length === 0) return null;
  candidates.sort(
    (a, b) => a.dist - b.dist || a.gz - b.gz || a.gx - b.gx
  );
  const best = candidates[0]!;
  return { gx: best.gx, gz: best.gz };
}

/**
 * Pure, seeded autonomous build planner.
 *
 * Proposes a new `BlueprintSite` when:
 * - No active (non-completed) blueprint exists,
 * - Cooldown (~80s) has elapsed,
 * - At least 1 timber or driftwood is available in `stores`,
 * - A valid open meadow tile exists (touching water for a dock, or touching a
 *   path/building for a cottage/garden/bench).
 */
export function evaluateAutonomousBuildProposal(
  world: VillageWorld,
  stores: readonly WorldStore[],
  existingBlueprints: readonly BlueprintSite[],
  nowSeconds: number,
  seedOffset = 0
): BlueprintSite | null {
  if (existingBlueprints.some((bp) => !bp.completed)) {
    return null;
  }

  const lastStaked = existingBlueprints.reduce(
    (max, bp) => Math.max(max, bp.stakedAt),
    0
  );
  const elapsedSinceLast =
    existingBlueprints.length > 0 ? nowSeconds - lastStaked : nowSeconds;
  if (elapsedSinceLast < AUTONOMOUS_BUILD_COOLDOWN_SECONDS) {
    return null;
  }

  const timberCount = countStoreLoad(stores, ["timber"]);
  const driftwoodCount = countStoreLoad(stores, ["driftwood"]);
  const totalWood = timberCount + driftwoodCount;
  if (totalWood < 1) {
    return null;
  }

  const occupiedByBlueprint = new Set(
    existingBlueprints.map((bp) => tileKey(bp.gx, bp.gz))
  );

  const landCandidates: Array<{ gx: number; gz: number }> = [];
  const dockCandidates: Array<{ gx: number; gz: number }> = [];

  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (!isMeadowTileOpen(world, gx, gz)) continue;
      if (occupiedByBlueprint.has(tileKey(gx, gz))) continue;

      if (touchesWater(world, gx, gz)) {
        dockCandidates.push({ gx, gz });
      }
      if (touchesPathOrBuilding(world, gx, gz)) {
        landCandidates.push({ gx, gz });
      }
    }
  }

  const rng = mulberry32(
    hashNumbers(
      world.seed,
      Math.floor(nowSeconds * 10),
      existingBlueprints.length,
      totalWood,
      seedOffset
    )
  );

  // Prefer dock when driftwood is present and a waterfront meadow tile exists.
  const canDock = dockCandidates.length > 0 && driftwoodCount > 0;
  const canLand = landCandidates.length > 0;

  if (!canDock && !canLand) {
    return null;
  }

  let kind: BlueprintKind;
  let proposer: CharacterId;
  let spot: { gx: number; gz: number };
  let timberNeeded: number;

  if (canDock && (!canLand || rng() < 0.35)) {
    kind = "dock";
    proposer = "milo";
    spot = dockCandidates[Math.floor(rng() * dockCandidates.length)]!;
    timberNeeded = 1;
  } else {
    // Bias toward small infill; cottages are rare and need timber for two.
    const wantCottage =
      totalWood >= 2 && rng() < AUTONOMOUS_COTTAGE_BASE_PROBABILITY;
    if (wantCottage) {
      kind = "cottage";
    } else {
      kind = rng() < 0.5 ? "garden" : "bench";
    }
    proposer = kind === "garden" ? "clara" : kind === "bench" ? "finch" : "oren";
    spot = landCandidates[Math.floor(rng() * landCandidates.length)]!;
    timberNeeded = kind === "cottage" ? Math.min(2, totalWood) : 1;
  }

  return {
    id: `bp:${kind}:${spot.gx},${spot.gz}:${Math.floor(nowSeconds * 10)}`,
    gx: spot.gx,
    gz: spot.gz,
    kind,
    proposer,
    timberNeeded,
    timberDelivered: 0,
    progress: 0,
    stakedAt: nowSeconds,
    completed: false,
  };
}

export function createErrandBoard(seed = 1): ErrandBoard {
  let elapsed = 0;
  let nextSeq = 1;
  let lastProposalAt = -AUTONOMOUS_BUILD_COOLDOWN_SECONDS;
  let playerBuildingPlacements = 0;
  let autonomousCottagesStaked = 0;

  const stores = new Map<string, WorldStore>();
  const blueprints = new Map<string, BlueprintSite>();
  const completedBlueprints: BlueprintSite[] = [];
  const assignments = new Map<CharacterId, ErrandAssignment>();
  const buildReactions = new Map<string, BuildReactionSite>();
  const mendSites = new Map<string, MendSite>();

  const makeId = (prefix: string): string => {
    const id = `${prefix}:${nextSeq}`;
    nextSeq += 1;
    return id;
  };

  const returnLoadToStore = (
    storeId: string | null,
    load: LoadKind | null
  ): void => {
    if (!storeId || !load) return;
    const store = stores.get(storeId);
    if (!store) return;
    if (store.items.length < store.capacity) {
      store.items.push(load);
    }
  };

  const abortAssignment = (characterId: CharacterId): void => {
    const assignment = assignments.get(characterId);
    if (!assignment) return;
    // Preserve store invariant: return carried load to its source store if it
    // still exists; otherwise let it vanish cleanly with the removed store.
    if (assignment.load && assignment.sourceStoreId) {
      returnLoadToStore(assignment.sourceStoreId, assignment.load);
    }
    assignments.delete(characterId);
  };

  const findStoreByKind = (kind: WorldStoreKind): WorldStore | undefined => {
    for (const store of stores.values()) {
      if (store.kind === kind) return store;
    }
    return undefined;
  };

  const takeLoadFromStores = (
    preferredKinds: readonly LoadKind[]
  ): { storeId: string; load: LoadKind; gx: number; gz: number } | null => {
    for (const wanted of preferredKinds) {
      for (const store of stores.values()) {
        const idx = store.items.indexOf(wanted);
        if (idx !== -1) {
          const [load] = store.items.splice(idx, 1);
          if (load) {
            return { storeId: store.id, load, gx: store.gx, gz: store.gz };
          }
        }
      }
    }
    return null;
  };

  const findIdleCharacter = (
    preferred: readonly CharacterId[]
  ): CharacterId | null => {
    for (const id of preferred) {
      if (!assignments.has(id)) return id;
    }
    return null;
  };

  const sync = (world: VillageWorld): void => {
    const desired = new Map<
      string,
      {
        kind: WorldStoreKind;
        gx: number;
        gz: number;
        capacity: number;
        initialItems?: LoadKind[];
      }
    >();

    const hall = findTownCenter(world);
    if (hall) {
      desired.set(`store:timber_pile:${hall.gx},${hall.gz}`, {
        kind: "timber_pile",
        gx: hall.gx,
        gz: hall.gz,
        capacity: 8,
      });
      desired.set(`store:builder_tools:${hall.gx},${hall.gz}`, {
        kind: "builder_tools",
        gx: hall.gx,
        gz: hall.gz,
        capacity: 4,
        initialItems: ["ladder", "hod"],
      });
    }

    const buildings = Object.values(world.buildings).sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    for (const b of buildings) {
      if (b.kind === "mill") {
        desired.set(`store:flour_sacks:${b.gx},${b.gz}`, {
          kind: "flour_sacks",
          gx: b.gx,
          gz: b.gz,
          capacity: 6,
        });
      } else if (b.kind === "market") {
        desired.set(`store:bread_basket:${b.gx},${b.gz}`, {
          kind: "bread_basket",
          gx: b.gx,
          gz: b.gz,
          capacity: 6,
        });
      }
    }

    const bankAnchor = hall ?? {
      gx: Math.floor(world.width / 2),
      gz: Math.floor(world.height / 2),
    };
    const riverbank = findFirstRiverbank(world, bankAnchor);
    if (riverbank) {
      desired.set(`store:driftwood_stack:${riverbank.gx},${riverbank.gz}`, {
        kind: "driftwood_stack",
        gx: riverbank.gx,
        gz: riverbank.gz,
        capacity: 6,
      });
    }

    // Remove dead stores.
    for (const id of Array.from(stores.keys())) {
      if (!desired.has(id)) {
        stores.delete(id);
      }
    }

    // Add newly discovered stores.
    for (const [id, spec] of desired.entries()) {
      if (!stores.has(id)) {
        stores.set(id, {
          id,
          kind: spec.kind,
          gx: spec.gx,
          gz: spec.gz,
          capacity: spec.capacity,
          items: spec.initialItems ? [...spec.initialItems] : [],
        });
      }
    }

    // Remove blueprints whose tiles are no longer open meadow.
    for (const [id, bp] of Array.from(blueprints.entries())) {
      if (!isMeadowTileOpen(world, bp.gx, bp.gz)) {
        blueprints.delete(id);
      }
    }

    // Remove build reactions whose target building was erased.
    for (const [id, reaction] of Array.from(buildReactions.entries())) {
      if (!getBuildingAt(world, reaction.gx, reaction.gz)) {
        buildReactions.delete(id);
      }
    }

    // Remove mend sites whose tile became water or out of bounds.
    for (const [id, site] of Array.from(mendSites.entries())) {
      if (
        !isInVillageBounds(site.gx, site.gz, world.width, world.height) ||
        getTileAt(world, site.gx, site.gz).terrain === "water"
      ) {
        mendSites.delete(id);
      }
    }

    // Abort assignments referencing dead stores, dead blueprints, dead reactions,
    // or dead tiles.
    for (const [charId, assignment] of Array.from(assignments.entries())) {
      const targetInvalid =
        !isInVillageBounds(
          assignment.toGx,
          assignment.toGz,
          world.width,
          world.height
        ) ||
        getTileAt(world, assignment.toGx, assignment.toGz).terrain === "water";

      const targetStoreDead =
        assignment.targetStoreId !== null &&
        !stores.has(assignment.targetStoreId);
      const blueprintDead =
        assignment.blueprintId !== null &&
        !blueprints.has(assignment.blueprintId);
      const reactionDead =
        assignment.reactionId !== null &&
        !buildReactions.has(assignment.reactionId);
      const mendDead =
        assignment.mendId !== null && !mendSites.has(assignment.mendId);

      if (
        targetInvalid ||
        targetStoreDead ||
        blueprintDead ||
        reactionDead ||
        mendDead
      ) {
        abortAssignment(charId);
      }
    }
  };

  const notifyPlayerPlacement = (
    gx: number,
    gz: number,
    kind: VillageBuildingKind
  ): void => {
    playerBuildingPlacements += 1;
    const id = `react:${gx},${gz}`;
    buildReactions.set(id, {
      id,
      gx,
      gz,
      kind,
      pendingTools: ["ladder", "hod"],
      completedTools: [],
    });
  };

  const notifyFogDampened = (gx: number, gz: number): void => {
    const id = `mend:${gx},${gz}`;
    if (!mendSites.has(id)) {
      mendSites.set(id, { id, gx, gz, assigned: false });
    }
  };

  const cancelBlueprintAt = (gx: number, gz: number): boolean => {
    let removed = false;
    for (const [id, bp] of Array.from(blueprints.entries())) {
      if (bp.gx === gx && bp.gz === gz) {
        blueprints.delete(id);
        removed = true;
        for (const [charId, assignment] of Array.from(assignments.entries())) {
          if (assignment.blueprintId === id) {
            abortAssignment(charId);
          }
        }
      }
    }
    return removed;
  };

  const advanceAssignments = (dt: number): void => {
    for (const [charId, assignment] of Array.from(assignments.entries())) {
      assignment.phaseElapsed += dt;

      // Continuous progress for autonomous build hammering.
      if (
        assignment.kind === "autonomous_build" &&
        assignment.phase === "working" &&
        assignment.blueprintId
      ) {
        const bp = blueprints.get(assignment.blueprintId);
        if (bp) {
          bp.progress = Math.min(
            1,
            assignment.phaseElapsed / assignment.phaseDuration
          );
        }
      }

      if (assignment.phaseElapsed < assignment.phaseDuration) {
        continue;
      }

      // Phase transition.
      if (
        assignment.kind === "forage_timber" ||
        assignment.kind === "forage_driftwood"
      ) {
        if (assignment.targetStoreId && assignment.load) {
          returnLoadToStore(assignment.targetStoreId, assignment.load);
        }
        assignments.delete(charId);
        continue;
      }

      if (assignment.kind === "build_reaction") {
        if (assignment.phase === "hauling") {
          assignment.phase = "working";
          assignment.phaseElapsed = 0;
          assignment.phaseDuration = BUILD_REACTION_WORK_SECONDS;
        } else if (assignment.phase === "working") {
          const reaction = assignment.reactionId
            ? buildReactions.get(assignment.reactionId)
            : undefined;
          if (reaction && assignment.load) {
            reaction.completedTools.push(assignment.load);
            if (
              reaction.pendingTools.length === 0 &&
              reaction.completedTools.length >= 2
            ) {
              buildReactions.delete(reaction.id);
            }
          }
          assignment.phase = "returning";
          assignment.phaseElapsed = 0;
          assignment.phaseDuration = BUILD_REACTION_RETURN_SECONDS;
          const prevToGx = assignment.toGx;
          const prevToGz = assignment.toGz;
          assignment.toGx = assignment.fromGx;
          assignment.toGz = assignment.fromGz;
          assignment.fromGx = prevToGx;
          assignment.fromGz = prevToGz;
        } else {
          // Returning complete: put tool back into builder_tools store.
          returnLoadToStore(assignment.sourceStoreId, assignment.load);
          assignments.delete(charId);
        }
        continue;
      }

      if (assignment.kind === "autonomous_build") {
        const bp = assignment.blueprintId
          ? blueprints.get(assignment.blueprintId)
          : undefined;
        if (!bp) {
          abortAssignment(charId);
          continue;
        }
        if (assignment.phase === "hauling") {
          bp.timberDelivered += 1;
          assignment.load = null;
          assignment.sourceStoreId = null;
          if (bp.timberDelivered >= bp.timberNeeded) {
            assignment.phase = "working";
            assignment.phaseElapsed = 0;
            assignment.phaseDuration = AUTONOMOUS_WORK_SECONDS;
          } else {
            // More timber needed: free villager so next haul can be dispatched.
            assignments.delete(charId);
          }
        } else if (assignment.phase === "working") {
          bp.progress = 1;
          bp.completed = true;
          completedBlueprints.push({ ...bp });
          blueprints.delete(bp.id);
          assignments.delete(charId);
        }
        continue;
      }

      if (assignment.kind === "mend") {
        if (assignment.phase === "hauling") {
          assignment.phase = "working";
          assignment.phaseElapsed = 0;
          assignment.phaseDuration = MEND_WORK_SECONDS;
        } else {
          if (assignment.mendId) {
            mendSites.delete(assignment.mendId);
          }
          assignments.delete(charId);
        }
      }
    }
  };

  const dispatchBuildReactions = (): void => {
    const toolStore = findStoreByKind("builder_tools");
    for (const reaction of buildReactions.values()) {
      while (reaction.pendingTools.length > 0) {
        const worker = findIdleCharacter(BUILDER_PRIORITY);
        if (!worker) return;
        const tool = reaction.pendingTools[0]!;
        let sourceStoreId: string | null = null;
        let fromGx = reaction.gx;
        let fromGz = reaction.gz;
        if (toolStore) {
          const idx = toolStore.items.indexOf(tool);
          if (idx !== -1) {
            toolStore.items.splice(idx, 1);
            sourceStoreId = toolStore.id;
            fromGx = toolStore.gx;
            fromGz = toolStore.gz;
          }
        }
        reaction.pendingTools.shift();
        assignments.set(worker, {
          id: makeId("errand"),
          characterId: worker,
          kind: "build_reaction",
          phase: "hauling",
          load: tool,
          fromGx,
          fromGz,
          toGx: reaction.gx,
          toGz: reaction.gz,
          sourceStoreId,
          targetStoreId: null,
          blueprintId: null,
          reactionId: reaction.id,
          mendId: null,
          phaseElapsed: 0,
          phaseDuration: BUILD_REACTION_HAUL_SECONDS,
        });
      }
    }
  };

  const dispatchMends = (world: VillageWorld): void => {
    const hall = findTownCenter(world);
    for (const site of mendSites.values()) {
      if (site.assigned) continue;
      const worker = findIdleCharacter(MENDER_PRIORITY);
      if (!worker) return;
      site.assigned = true;
      const load: LoadKind = worker === "rook" ? "lantern" : "plank";
      assignments.set(worker, {
        id: makeId("errand"),
        characterId: worker,
        kind: "mend",
        phase: "hauling",
        load,
        fromGx: hall?.gx ?? site.gx,
        fromGz: hall?.gz ?? site.gz,
        toGx: site.gx,
        toGz: site.gz,
        sourceStoreId: null,
        targetStoreId: null,
        blueprintId: null,
        reactionId: null,
        mendId: site.id,
        phaseElapsed: 0,
        phaseDuration: MEND_HAUL_SECONDS,
      });
    }
  };

  const dispatchAutonomousBuild = (
    world: VillageWorld,
    allowAutonomousBuild: boolean
  ): void => {
    if (
      allowAutonomousBuild &&
      blueprints.size === 0 &&
      elapsed - lastProposalAt >= AUTONOMOUS_BUILD_COOLDOWN_SECONDS
    ) {
      let proposal = evaluateAutonomousBuildProposal(
        world,
        Array.from(stores.values()),
        Array.from(blueprints.values()),
        elapsed,
        seed
      );
      const maxAutonomousCottages = Math.floor(playerBuildingPlacements / 2);
      for (
        let attempt = 1;
        attempt <= 8 &&
        proposal?.kind === "cottage" &&
        autonomousCottagesStaked >= maxAutonomousCottages;
        attempt += 1
      ) {
        proposal = evaluateAutonomousBuildProposal(
          world,
          Array.from(stores.values()),
          Array.from(blueprints.values()),
          elapsed,
          seed + attempt
        );
      }
      if (
        proposal &&
        proposal.kind === "cottage" &&
        autonomousCottagesStaked >= maxAutonomousCottages
      ) {
        proposal = null;
      }
      if (proposal) {
        blueprints.set(proposal.id, proposal);
        if (proposal.kind === "cottage") {
          autonomousCottagesStaked += 1;
        }
        lastProposalAt = elapsed;
      }
    }

    for (const bp of blueprints.values()) {
      if (bp.completed) continue;
      const alreadyAssigned = Array.from(assignments.values()).some(
        (a) => a.blueprintId === bp.id
      );
      if (alreadyAssigned) continue;

      const preferredWorkers: CharacterId[] = [
        bp.proposer,
        ...BUILDER_PRIORITY.filter((id) => id !== bp.proposer),
      ];
      const worker = findIdleCharacter(preferredWorkers);
      if (!worker) continue;

      if (bp.timberDelivered < bp.timberNeeded) {
        const preferredLoads: readonly LoadKind[] =
          bp.kind === "dock"
            ? ["driftwood", "timber"]
            : ["timber", "driftwood"];
        const taken = takeLoadFromStores(preferredLoads);
        if (!taken) continue;

        assignments.set(worker, {
          id: makeId("errand"),
          characterId: worker,
          kind: "autonomous_build",
          phase: "hauling",
          load: taken.load,
          fromGx: taken.gx,
          fromGz: taken.gz,
          toGx: bp.gx,
          toGz: bp.gz,
          sourceStoreId: taken.storeId,
          targetStoreId: null,
          blueprintId: bp.id,
          reactionId: null,
          mendId: null,
          phaseElapsed: 0,
          phaseDuration: AUTONOMOUS_HAUL_SECONDS,
        });
      } else if (bp.progress < 1) {
        assignments.set(worker, {
          id: makeId("errand"),
          characterId: worker,
          kind: "autonomous_build",
          phase: "working",
          load: null,
          fromGx: bp.gx,
          fromGz: bp.gz,
          toGx: bp.gx,
          toGz: bp.gz,
          sourceStoreId: null,
          targetStoreId: null,
          blueprintId: bp.id,
          reactionId: null,
          mendId: null,
          phaseElapsed: bp.progress * AUTONOMOUS_WORK_SECONDS,
          phaseDuration: AUTONOMOUS_WORK_SECONDS,
        });
      }
    }
  };

  const dispatchForage = (world: VillageWorld): void => {
    const timberStore = findStoreByKind("timber_pile");
    if (
      timberStore &&
      timberStore.items.length < timberStore.capacity &&
      !assignments.has("oren")
    ) {
      const tree = findNearestTreeTile(world, {
        gx: timberStore.gx,
        gz: timberStore.gz,
      });
      if (tree) {
        assignments.set("oren", {
          id: makeId("errand"),
          characterId: "oren",
          kind: "forage_timber",
          phase: "hauling",
          load: "timber",
          fromGx: tree.gx,
          fromGz: tree.gz,
          toGx: timberStore.gx,
          toGz: timberStore.gz,
          sourceStoreId: null,
          targetStoreId: timberStore.id,
          blueprintId: null,
          reactionId: null,
          mendId: null,
          phaseElapsed: 0,
          phaseDuration: FORAGE_HAUL_SECONDS,
        });
      }
    }

    const driftwoodStore = findStoreByKind("driftwood_stack");
    if (
      driftwoodStore &&
      driftwoodStore.items.length < driftwoodStore.capacity &&
      !assignments.has("milo")
    ) {
      assignments.set("milo", {
        id: makeId("errand"),
        characterId: "milo",
        kind: "forage_driftwood",
        phase: "hauling",
        load: "driftwood",
        fromGx: driftwoodStore.gx,
        fromGz: driftwoodStore.gz,
        toGx: driftwoodStore.gx,
        toGz: driftwoodStore.gz,
        sourceStoreId: null,
        targetStoreId: driftwoodStore.id,
        blueprintId: null,
        reactionId: null,
        mendId: null,
        phaseElapsed: 0,
        phaseDuration: FORAGE_HAUL_SECONDS,
      });
    }
  };

  const step = (
    dt: number,
    world: VillageWorld,
    options?: ErrandStepOptions
  ): void => {
    if (dt <= 0) return;
    elapsed += dt;
    sync(world);
    advanceAssignments(dt);
    dispatchBuildReactions();
    dispatchMends(world);
    dispatchAutonomousBuild(world, options?.allowAutonomousBuild !== false);
    dispatchForage(world);
  };

  const drainCompletedBlueprints = (): BlueprintSite[] => {
    const drained = completedBlueprints.splice(0, completedBlueprints.length);
    return drained.map((bp) => ({ ...bp }));
  };

  const getSnapshot = (): ErrandBoardSnapshot => {
    const assignmentsObj: Partial<Record<CharacterId, ErrandAssignment>> = {};
    for (const [charId, assignment] of assignments.entries()) {
      assignmentsObj[charId] = { ...assignment };
    }
    return {
      elapsed,
      stores: Array.from(stores.values()).map((s) => ({
        ...s,
        items: [...s.items],
      })),
      blueprints: Array.from(blueprints.values()).map((bp) => ({ ...bp })),
      assignments: assignmentsObj,
      buildReactions: Array.from(buildReactions.values()).map((r) => ({
        ...r,
        pendingTools: [...r.pendingTools],
        completedTools: [...r.completedTools],
      })),
      mendSites: Array.from(mendSites.values()).map((m) => ({ ...m })),
      completedBlueprints: completedBlueprints.map((bp) => ({ ...bp })),
    };
  };

  return {
    sync,
    step,
    notifyPlayerPlacement,
    notifyFogDampened,
    cancelBlueprintAt,
    drainCompletedBlueprints,
    getSnapshot,
  };
}
