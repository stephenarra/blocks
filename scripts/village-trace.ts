import { parseArgs } from "node:util";

import {
  VILLAGE_FIXED_STEP_SECONDS,
  type VillageEvent,
} from "../packages/core/src/village/sim/types";
import { isVillageLayoutId } from "../apps/web/src/village-engine/layouts";
import { createVillageRuntime } from "../apps/web/src/village-engine/runtime";
import { withVillageEventCollector } from "../packages/core/src/village/sim/simulation";

const { values } = parseArgs({
  options: {
    layout: { type: "string", default: "cliffside-harbor" },
    seed: { type: "string", default: "42" },
    from: { type: "string", default: "0" },
    to: { type: "string", default: "1500" },
    actor: { type: "string" },
    ecosystem: { type: "string", default: "1" },
    landscape: { type: "boolean" },
  },
});

const { layout, actor } = values;
const seed = Number(values.seed);
const fromTick = Number(values.from);
const toTick = Number(values.to);
const ecosystemFlag = values.ecosystem ?? "1";
if (ecosystemFlag !== "0" && ecosystemFlag !== "1") {
  throw new Error("Expected --ecosystem 0 or 1.");
}
const ecosystem = ecosystemFlag === "1" || values.landscape === true;
if (
  !isVillageLayoutId(layout) ||
  ![values.seed, values.from, values.to].every((value) =>
    /^\d+$/.test(value)
  ) ||
  ![seed, fromTick, toTick].every(Number.isSafeInteger) ||
  fromTick > toTick
) {
  throw new Error(
    "Expected a village layout, a nonnegative integer seed, and an ordered tick window."
  );
}

const events: VillageEvent[] = [];
const runtime = withVillageEventCollector(
  (event) => {
    if (
      event.tick >= fromTick &&
      event.tick <= toTick &&
      (actor === undefined || event.actorId === actor)
    ) {
      events.push(event);
    }
  },
  () => {
    const village = createVillageRuntime({
      seed,
      layout,
      ecosystem,
      landscape: values.landscape,
    });
    if (toTick > 0) village.advance(toTick * VILLAGE_FIXED_STEP_SECONDS);
    return village;
  }
);
const view = runtime.getObservation();
if (
  actor !== undefined &&
  !view.residents.some((resident) => resident.id === actor)
) {
  throw new Error(
    `Unknown actor "${actor}". Available IDs: ${view.residents
      .map((resident) => resident.id)
      .join(", ")}`
  );
}

console.log(
  JSON.stringify(
    {
      layout,
      seed,
      ecosystem,
      landscape: values.landscape ?? false,
      fromTick,
      toTick,
      actor: actor ?? null,
      events,
      finalResidents: view.residents.filter(
        (resident) => actor === undefined || resident.id === actor
      ),
    },
    null,
    2
  )
);
