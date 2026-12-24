import {
  VILLAGE_FIXED_STEP_SECONDS,
  applyVillageSimCommand,
  deriveVillageLayout,
  observeVillageSim,
  stepVillageSim,
  type Cargo,
  type VillageConfig,
  type VillageEnvironmentDelta,
  type VillageEnvironmentSnapshot,
  type VillageLayout,
  type VillageObservation,
  type VillagePlaceInput,
  type VillagePlaceStructure,
  type VillageSimState,
} from "..";

export const VILLAGE_TEST_TERRAIN: VillagePlaceInput["terrain"] = [
  ["meadow", "meadow", "water", "meadow", "meadow"],
  ["meadow", "bank", "water", "bank", "meadow"],
  ["meadow", "meadow", "water", "meadow", "meadow"],
];

export interface TestPlaceOptions {
  damaged?: boolean;
  bridge?: boolean;
  fishing?: boolean;
  gardenWorkSeconds?: number;
  bridgeWorkSeconds?: number;
}

export function makePlace(
  options: TestPlaceOptions = {}
): VillagePlaceInput {
  const structures: VillagePlaceStructure[] = [
    { id: "store", kind: "storehouse", x: 0, z: 1 },
    {
      id: "garden",
      kind: "garden",
      x: 4,
      z: 1,
      workSeconds: options.gardenWorkSeconds ?? 0.3,
    },
  ];
  if (options.fishing) {
    structures.push({
      id: "fishing",
      kind: "fishing",
      x: 1,
      z: 2,
      workSeconds: 0.3,
    });
  }
  if (options.bridge !== false) {
    structures.push({
      id: "garden-bridge",
      kind: "bridge",
      x: 2,
      z: 1,
      endpoints: [
        { x: 1, z: 1 },
        { x: 3, z: 1 },
      ],
      state: options.damaged ? "damaged" : "open",
      workSeconds: options.bridgeWorkSeconds ?? 0.4,
      inputs: { materials: 1 },
    });
  }
  return { terrain: VILLAGE_TEST_TERRAIN, structures };
}

export function environmentSnapshotForPlace(
  place: VillagePlaceInput,
  revision = 0
): VillageEnvironmentSnapshot {
  return {
    revision,
    layout: deriveVillageLayout(place),
    factors: {},
  };
}

export function environmentSnapshotForLayout(
  layout: VillageLayout,
  revision = 0
): VillageEnvironmentSnapshot {
  return { revision, layout, factors: {} };
}

export function environmentDeltaForLayout(
  state: VillageSimState,
  layout: VillageLayout,
  options: {
    commandId?: string;
    causeId?: string | null;
    appliedCompletionIds?: readonly string[];
  } = {}
): VillageEnvironmentDelta {
  return {
    baseRevision: state.environmentRevision,
    revision: state.environmentRevision + 1,
    causeId: options.causeId ?? null,
    ...(options.commandId !== undefined ? { commandId: options.commandId } : {}),
    layout,
    ...(options.appliedCompletionIds
      ? { appliedCompletionIds: options.appliedCompletionIds }
      : {}),
  };
}

export function applyEnvironmentLayout(
  state: VillageSimState,
  layout: VillageLayout,
  options: {
    commandId?: string;
    causeId?: string | null;
    appliedCompletionIds?: readonly string[];
  } = {}
): VillageSimState {
  return applyVillageSimCommand(state, {
    type: "apply_environment",
    delta: environmentDeltaForLayout(state, layout, options),
  });
}

export function baseConfig(
  overrides: Partial<VillageConfig> = {}
): Partial<VillageConfig> {
  return {
    edgeTravelSeconds: 0.1,
    hungerPerSecond: 0,
    targetStock: { food: 2 },
    ...overrides,
  };
}

export function runSteps(
  state: VillageSimState,
  steps: number
): VillageSimState {
  let current = state;
  for (let index = 0; index < steps; index += 1) {
    current = stepVillageSim(current);
  }
  return current;
}

export function secondsToSteps(seconds: number): number {
  return Math.round(seconds / VILLAGE_FIXED_STEP_SECONDS);
}

export function cargoKey(cargo: Cargo): string {
  return Object.entries(cargo)
    .filter(([, quantity]) => quantity > 0)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([item, quantity]) => `${item}=${quantity}`)
    .join(";");
}

export function assertCausalEvents(observation: VillageObservation): void {
  const seen = new Set<string>();
  for (const event of observation.events) {
    if (seen.has(event.id)) {
      throw new Error(`duplicate event id ${event.id}`);
    }
    if (event.causeId !== null && !seen.has(event.causeId)) {
      throw new Error(
        `event ${event.id} (${event.kind}) references future/missing cause ${event.causeId}`
      );
    }
    seen.add(event.id);
  }
}

export function findEventChain(
  observation: VillageObservation,
  eventId: string
): string[] {
  const byId = new Map(observation.events.map((event) => [event.id, event]));
  const chain: string[] = [];
  let cursor: string | null = eventId;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const event = byId.get(cursor);
    if (!event) break;
    chain.push(event.kind);
    cursor = event.causeId;
  }
  return chain;
}

export function checkCargoConservation(
  observation: VillageObservation
): void {
  const items = new Set<string>();
  const collect = (cargo: Cargo) => {
    for (const [item, quantity] of Object.entries(cargo)) {
      if (quantity > 0) items.add(item);
      if (!Number.isFinite(quantity) || quantity < 0) {
        throw new Error(`invalid cargo quantity ${item}=${quantity}`);
      }
    }
  };
  collect(observation.ledger.initialStored);
  collect(observation.ledger.produced);
  collect(observation.ledger.delivered);
  collect(observation.ledger.withdrawn);
  collect(observation.ledger.consumed);
  collect(observation.ledger.lost);
  collect(observation.totals.stored);
  collect(observation.totals.carried);
  collect(observation.totals.committed);
  collect(observation.totals.available);
  for (const item of items) {
    const left =
      (observation.ledger.initialStored[item] ?? 0) +
      (observation.ledger.produced[item] ?? 0);
    const right =
      (observation.totals.stored[item] ?? 0) +
      (observation.totals.carried[item] ?? 0) +
      (observation.ledger.consumed[item] ?? 0) +
      (observation.ledger.lost[item] ?? 0);
    if (Math.abs(left - right) > 1e-6) {
      throw new Error(
        `cargo not conserved for ${item}: ${left} != ${right} (${JSON.stringify(
          observation.ledger
        )})`
      );
    }
  }
  for (const store of observation.stores) {
    for (const [item, available] of Object.entries(store.available)) {
      const committed = store.committed[item] ?? 0;
      const cargo = store.cargo[item] ?? 0;
      if (available < -1e-9 || committed < -1e-9 || committed > cargo + 1e-9) {
        throw new Error(
          `store ${store.siteId} commitment overflow for ${item}: cargo=${cargo} committed=${committed} available=${available}`
        );
      }
    }
    for (const item of Object.keys(store.committed)) {
      if ((store.committed[item] ?? 0) > (store.cargo[item] ?? 0) + 1e-9) {
        throw new Error(`store ${store.siteId} overcommitted ${item}`);
      }
    }
  }
}

export function assertLedgerInvariant(state: VillageSimState): void {
  checkCargoConservation(observeVillageSim(state));
}
