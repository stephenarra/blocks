import { parseArgs } from "node:util";

import { createVillageRuntime } from "../apps/web/src/village-engine/runtime";
import {
  VILLAGE_LAYOUT_IDS,
  isVillageLayoutId,
  type VillageLayoutId,
} from "../apps/web/src/village-engine/layouts";
import {
  isStructurePlacementKind,
  type StructurePlacementKind,
} from "../apps/web/src/village-engine/placements";
import {
  summarizeVillageActivityMetrics,
  summarizeVillageSiteShares,
} from "../packages/core/src/village/sim/harness";
import { withVillageEventCollector } from "../packages/core/src/village/sim/simulation";
import {
  VILLAGE_FIXED_STEP_SECONDS,
  type VillageEvent,
  type VillageObservation,
} from "../packages/core/src/village/sim/types";

type Edit =
  | { type: "place"; kind: StructurePlacementKind; x: number; z: number }
  | { type: "fill-inlet"; x: number; z: number };

const { values } = parseArgs({
  options: {
    layout: { type: "string", default: "all" },
    seed: { type: "string", default: "42" },
    seconds: { type: "string", default: "180" },
    at: { type: "string" },
    place: { type: "string" },
    "fill-inlet": { type: "boolean", default: false },
    cell: { type: "string" },
    landscape: { type: "boolean", default: false },
  },
});

function readWholeNumber(value: string | undefined, label: string): number {
  const number = Number(value);
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error(`Expected a positive whole number for --${label}`);
  }
  return number;
}

const seed = readWholeNumber(values.seed, "seed");
const seconds = readWholeNumber(values.seconds, "seconds");
const split = values.at === undefined ? Math.floor(seconds / 2) : readWholeNumber(values.at, "at");
if (split <= 0 || split >= seconds) throw new Error("The window boundary must be inside the run");

function readEdit(kind: string | undefined, cell: string | undefined, fillInlet: boolean): Edit | undefined {
  if (kind === undefined && cell === undefined && !fillInlet) return undefined;
  const coordinates = cell?.match(/^(\d+),(\d+)$/);
  if (fillInlet) {
    if (!coordinates || kind !== undefined) throw new Error("Use --fill-inlet with --cell x,z");
    return { type: "fill-inlet", x: Number(coordinates[1]), z: Number(coordinates[2]) };
  }
  if (!isStructurePlacementKind(kind) || !coordinates) {
    throw new Error("Supply a structure kind and grid cell, for example --place cottage --cell 6,10");
  }
  return { type: "place", kind, x: Number(coordinates[1]), z: Number(coordinates[2]) };
}

const edit = readEdit(values.place, values.cell, values["fill-inlet"]);
const layouts: VillageLayoutId[] = [];
if (values.layout === "all") {
  layouts.push(...VILLAGE_LAYOUT_IDS);
} else if (isVillageLayoutId(values.layout)) {
  layouts.push(values.layout);
} else {
  throw new Error(
    `Expected --layout all, ${VILLAGE_LAYOUT_IDS.join(" or ")}`
  );
}

function run(
  layout: VillageLayoutId,
  simProfile: "living" | "logistics-only",
  intervention?: Edit
) {
  const events: VillageEvent[] = [];
  return withVillageEventCollector(
    (event) => events.push(event),
    () => {
      const runtime = createVillageRuntime({ seed, layout, simProfile });
      const layoutAtStart = runtime.getEnvironment().layout;
      function snapshot() {
        const view = runtime.getObservation();
        const core = view.core as VillageObservation;
        return {
          tick: core.tick,
          time: view.timeSeconds,
          residents: core.residents.length,
          walking: core.residents.filter((resident) => resident.activity === "transit").length,
          waiting: core.residents.filter((resident) => resident.activity === "waiting").length,
          homes: core.sites.filter((site) => site.rule.type === "home").map((site) => ({
            id: site.id,
            occupants: core.residents.filter((resident) =>
              site.nodeIds.includes(resident.homeNodeId)
            ).length,
          })),
          stores: core.stores.map((store) => ({ id: store.siteId, cargo: store.cargo })),
          ledger: core.ledger,
          cargo: { stored: core.totals.stored, carried: core.totals.carried },
          landHistory: core.landHistory,
          environmentRevision: core.environmentRevision,
          placements: runtime.getWorldState().placements?.map(({ id, kind }) => ({ id, kind })) ?? [],
          appliedCompletionIds: runtime.getWorldState().appliedCompletionIds ?? [],
        };
      }
      const initial = snapshot();
      const samples = [initial];
      let command = null;
      for (let time = 0; time < seconds; time += 1) {
        if (time === split && intervention) {
          const { x, z } = intervention;
          const cell = { x, z };
          const changed = intervention.type === "place"
            ? runtime.placeStructure(intervention.kind, cell)
            : runtime.getWorld().getTerrain(x, z)?.kind === "water" &&
              runtime.paintTerrainAt(x, z, "meadow");
          if (!changed) {
            throw new Error(`Rejected treatment on ${layout} at ${time}s: ${JSON.stringify(intervention)}`);
          }
          command = { time, intervention };
          samples[time] = snapshot();
        }
        runtime.advance(1);
        samples.push(snapshot());
      }

      function summarize(from: number, to: number) {
        const options = { startSim: from, endSim: to, includeEnd: to === seconds };
        const activity = summarizeVillageActivityMetrics(events, options);
        const interval = samples.slice(from, to);
        const residentSeconds = interval.reduce((total, sample) => total + sample.residents, 0);
        const deliveries = activity.cargoDelivered.value ?? 0;
        const intervalEvents = events.filter((event) =>
          event.time >= from && (event.time < to || (to === seconds && event.time === to))
        );
        return {
          from,
          to,
          residentsAtStart: samples[from]!.residents,
          residentsAtEnd: samples[to]!.residents,
          sampledResidentSeconds: residentSeconds,
          sampledWalkingResidentSeconds: interval.reduce((total, sample) => total + sample.walking, 0),
          sampledWaitingResidentSeconds: interval.reduce((total, sample) => total + sample.waiting, 0),
          deliveries,
          deliveriesPerResidentMinute: residentSeconds === 0 ? null : (deliveries * 60) / residentSeconds,
          unavailableReason: residentSeconds === 0 ? "no_resident_minutes_observed" : null,
          completedWork: activity.workCompleted.value,
          completedHandoffs: activity.handoffsCompleted.value,
          routeChanges: activity.routeChanged.value,
          waterCollectionTrips: intervalEvents.filter((event) => event.kind === "water_collected").length,
          manualWateringVisits: intervalEvents.filter((event) => event.kind === "garden_watered").length,
          workDistribution: summarizeVillageSiteShares(events, runtime.getEnvironment().layout, options),
          deliveryDistribution: summarizeVillageSiteShares(events, runtime.getEnvironment().layout, {
            ...options,
            metric: "delivery",
          }),
        };
      }

      const byId = new Map(events.map((event) => [event.id, event]));
      const milestones = events.filter((event) =>
        event.kind.startsWith("project_") ||
        event.kind === "water_collected" ||
        event.kind === "garden_watered" ||
        event.kind.startsWith("population_") ||
        event.kind.startsWith("resident_join") ||
        event.kind.startsWith("resident_admi") ||
        event.kind.startsWith("resident_migr")
      );
      const causalEvents = new Map<string, VillageEvent>();
      for (const milestone of milestones) {
        let cause = milestone.causeId;
        while (cause && !causalEvents.has(cause)) {
          const event = byId.get(cause);
          if (!event) break;
          causalEvents.set(cause, event);
          cause = event.causeId;
        }
      }
      const firstFallowBySite = new Map<string, number>();
      for (const sample of samples) {
        for (const siteId of sample.landHistory?.fallowSiteIds ?? []) {
          if (!firstFallowBySite.has(siteId)) firstFallowBySite.set(siteId, sample.time);
        }
      }
      return {
        simProfile,
        command,
        initial,
        initialSiteIds: layoutAtStart.sites.map((site) => site.id),
        windows: [summarize(0, split), summarize(split, seconds)],
        milestones,
        causalEvents: [...causalEvents.values()],
        firstFallowObservations: [...firstFallowBySite].map(([siteId, time]) => ({ siteId, time })),
        firstWornPathSeconds: samples.find(
          (sample) => sample.landHistory?.trails.some((trail) => trail.wear >= 3)
        )?.time ?? null,
        final: samples[seconds],
      };
    }
  );
}

const comparisons = layouts.map((layout) => ({
  layout,
  control: run(layout, "logistics-only", edit),
  treatment: run(layout, "living", edit),
}));
console.log(JSON.stringify({
  seed,
  durationSeconds: seconds,
  clockSeconds: VILLAGE_FIXED_STEP_SECONDS,
  sampleSeconds: 1,
  comparison: edit
    ? "one validated mid-run place edit"
    : "living village vs logistics-only control",
  comparisons,
}, null, 2));
