#!/usr/bin/env node
/**
 * Deterministic village long-run chunk benchmark and optional paired trial.
 *
 * Default: identical chunks, seeds, place, rules and lengths every run.
 * Effects are reported separately as decision, travel, work, delivered and
 * settlement counts so a change can be compared without hiding tradeoffs.
 *
 * `--paired` runs the same-seed/same-layout control against a real derived
 * bridge-damage edit through `runVillagePair` and prints separate subject
 * framing (unavailable headless), adaptation and matched early/late macro
 * metrics. There is no composite score; missing values are null with a reason.
 */
import {
  VILLAGE_BENCHMARK_PLACE,
  VILLAGE_BENCHMARK_RESIDENTS,
  benchmarkVillageChunks,
  deriveVillageLayout,
  runVillagePair,
} from "../dist/index.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const paired = args.includes("--paired");

function runPaired() {
  const environment = {
    revision: 0,
    layout: deriveVillageLayout(VILLAGE_BENCHMARK_PLACE),
    factors: {},
  };
  const damagedPlace = {
    terrain: VILLAGE_BENCHMARK_PLACE.terrain,
    structures: (VILLAGE_BENCHMARK_PLACE.structures ?? []).map((structure) =>
      structure.kind === "bridge" ? { ...structure, state: "damaged" } : structure
    ),
  };
  const damagedLayout = deriveVillageLayout(damagedPlace);
  const result = runVillagePair({
    seed: 42,
    environment,
    residents: VILLAGE_BENCHMARK_RESIDENTS,
    storeCargo: { food: 2, materials: 2 },
    durationSeconds: 60,
    sampleSeconds: 1,
    windows: {
      early: { startSeconds: 0, endSeconds: 20 },
      late: { startSeconds: 40, endSeconds: 60 },
    },
    commands: [
      {
        atSeconds: 10,
        branch: "treatment",
        label: "damage bridge via explicit environment delta",
        command: {
          type: "apply_environment",
          delta: {
            baseRevision: 0,
            revision: 1,
            causeId: null,
            commandId: "damage-bridge",
            layout: damagedLayout,
          },
        },
      },
    ],
  });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const adaptation = result.metrics.adaptation;
  const framing = result.metrics.subjectFraming;
  console.log(
    `\nPaired village trial · seed ${result.inputs.seed} · ${result.clock.durationSeconds}s · layout ${result.inputs.layoutFingerprint} · windows 0-20s / 40-60s\n`
  );
  console.log(
    `Subject framing: ${framing.status} (${framing.unavailableReason}); live HUD-hidden evidence required.`
  );
  const diff = adaptation.differences;
  console.log(
    `Adaptation (idle churn excluded): routeChanged T/C=${diff.routeChanged.treatment}/${diff.routeChanged.control} · routeInvalidated T/C=${diff.routeInvalidated.treatment}/${diff.routeInvalidated.control} · workCompleted T/C=${diff.workCompleted.treatment}/${diff.workCompleted.control} · cargoDelivered T/C=${diff.cargoDelivered.treatment}/${diff.cargoDelivered.control}`
  );
  for (const side of ["treatment", "control"]) {
    const journeys = adaptation[side];
    console.log(
      `  ${side} actual journeys: travelStarted=${journeys.travelStarted.value} travelArrived=${journeys.travelArrived.value} routeChanged=${journeys.routeChanged.value} routeInvalidated=${journeys.routeInvalidated.value} workCompleted=${journeys.workCompleted.value} cargoDelivered=${journeys.cargoDelivered.value}`
    );
  }
  console.log(
    `Work site shares: ${diff.workSiteShares.map((site) => `${site.siteId}: T=${site.treatment.value ?? "unavailable"} C=${site.control.value ?? "unavailable"}`).join(" · ") || "no work sites observed"}`
  );
  for (const windowName of ["early", "late"]) {
    const window = result.metrics.macro.windows[windowName];
    console.log(
      `Macro ${windowName} (${window.startSeconds}-${window.endSeconds}s): work T/C=${window.difference.workCompleted.treatment}/${window.difference.workCompleted.control} · deliveries T/C=${window.difference.deliveries.treatment}/${window.difference.deliveries.control} · stock T/C=${window.difference.stockStoredTotal.treatment}/${window.difference.stockStoredTotal.control} · available-path T/C=${window.treatment.availability.connected}/${window.control.availability.connected} · actual travel T/C=${window.treatment.actualJourneys.travelStarted.value}/${window.control.actualJourneys.travelStarted.value}`
    );
  }
  console.log("No composite score: family metrics stay separate.\n");
}

if (paired) {
  runPaired();
} else {
  const result = benchmarkVillageChunks();
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `\nVillage benchmark · ${result.chunks} × ${result.chunkSeconds}s chunks · seeds ${result.seeds.join(", ")} · ${result.totalWallMs}ms\n`
    );
    for (const seedResult of result.results) {
      console.log(
        `seed ${seedResult.seed} · ${seedResult.totalWallMs}ms · ${seedResult.fullTraceEvents} events · retained ${seedResult.retainedEvents} · signature ${seedResult.outcomeSignature}`
      );
      for (const chunk of seedResult.chunks) {
        const { decision, travel, work, delivered, settlement } = chunk.effects;
        console.log(
          `  chunk ${chunk.chunk + 1} ${chunk.startSeconds.toFixed(0)}-${chunk.endSeconds.toFixed(0)}s · ${chunk.wallMs}ms · ` +
            `decision ${decision.taskAssigned}/${decision.taskCanceled}/${decision.taskCompleted}/${decision.residentIdle} ` +
            `travel ${travel.started}/${travel.arrived} ` +
            `work ${work.started}/${work.completed} ` +
            `delivered ${delivered.deliveries} ${JSON.stringify(delivered.cargo)} ` +
            `settlement stored ${JSON.stringify(settlement.totals.stored)} produced ${JSON.stringify(settlement.ledger.produced)}`
        );
      }
    }
    console.log("");
  }
}
