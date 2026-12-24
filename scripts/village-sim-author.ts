#!/usr/bin/env tsx
/**
 * Deterministic authoring briefs for the live village `/village` simulation.
 *
 * Usage:
 *   npm run village:sim-author -- <environment|technology|rule|social> <kebab-id> [--json]
 *
 * Briefs are proposals unless a field explicitly says "shipped". Every file in
 * `files` is checked against this repository, so only real village modules,
 * runtime/presentation adapters, docs and tests are cited.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KINDS = ["environment", "technology", "rule", "social"] as const;
type Kind = (typeof KINDS)[number];

const CORE_VILLAGE_FILES = [
  "packages/core/src/village/sim/simulation.ts",
  "packages/core/src/village/sim/rules.ts",
  "packages/core/src/village/sim/types.ts",
  "packages/core/src/village/sim/settlement.ts",
];

const RUNTIME_FILES = [
  "apps/web/src/village-engine/runtime.ts",
  "apps/web/src/village-engine/place.ts",
  "apps/web/src/village-engine/save.ts",
  "apps/web/src/village-engine/sceneTypes.ts",
];

const PRESENTATION_FILES = [
  "apps/web/src/village-engine/scene.ts",
  "apps/web/src/village-engine/scenePlan.ts",
  "apps/web/src/village-engine/VillageHud.tsx",
  "apps/web/src/village-engine/buildings.ts",
  "apps/web/src/village-engine/seasonVisuals.ts",
  "apps/web/src/village-engine/visualContract.ts",
];

const DOCS = [
  "docs/village/SINGLE_SIMULATION.md",
  "docs/village/FOUNDATION.md",
  "docs/village/ECOSYSTEM.md",
  "docs/village/ENVIRONMENT_CONTRACT.md",
  "docs/village/COMMUNITY_EXPERIMENT.md",
  "docs/village/SIMULATION_AUTHORING.md",
];

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface BigFiveBrief {
  cause: string;
  response: string;
  consequence: string;
  recovery: string;
}

interface AuthoringBrief {
  kind: Kind;
  id: string;
  steps: string[];
  beats: BigFiveBrief;
  files: string[];
  checks: string[];
}

interface CuratedBrief {
  steps: string[];
  beats: BigFiveBrief;
  files: string[];
}

const PROOF_COMMANDS =
  "npm run village -- inspect --seed 42 --json, npm run village:trace -- --seed 42 --from 0 --to 200, and npm run village:ecosystem -- --seed 42 --seconds 180";

function fail(message: string): never {
  console.error(`village-sim-author: ${message}`);
  console.error(
    "Usage: npm run village:sim-author -- <environment|technology|rule|social> <kebab-id> [--json]"
  );
  process.exit(1);
}

function parseArgs(argv: string[]): {
  kind: Kind;
  id: string;
  json: boolean;
} {
  let json = false;
  const positionals: string[] = [];

  for (const token of argv) {
    if (token === "--json") {
      if (json) fail("duplicate --json flag");
      json = true;
      continue;
    }
    if (token.startsWith("--")) {
      fail(`unknown flag ${token}`);
    }
    positionals.push(token);
  }

  if (positionals.length !== 2) {
    fail(`expected 2 positional arguments, received ${positionals.length}`);
  }

  const [rawKind, id] = positionals as [string, string];
  if (!(KINDS as readonly string[]).includes(rawKind)) {
    fail(`invalid kind "${rawKind}" (expected ${KINDS.join("|")})`);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    fail(`invalid id "${id}" (expected kebab-case like "early-winter")`);
  }

  return { kind: rawKind as Kind, id, json };
}

function existingFiles(candidates: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const relative of candidates) {
    if (seen.has(relative)) continue;
    seen.add(relative);
    const absolute = path.join(REPO_ROOT, relative);
    try {
      if (fs.statSync(absolute).isFile()) result.push(relative);
    } catch {
      // Keep generated briefs honest: only cite files that exist in this repo.
    }
  }
  return result;
}

function villageCheck(kind: Kind, detail: string): string {
  return `Proof commands (${kind}): ${PROOF_COMMANDS}. ${detail} Run npm run village:sim-author:test and npm run check:village before presenting the proposal as shipped.`;
}

function counterfactualCheck(kind: Kind, detail: string): string {
  return `Counterfactual test plan (${kind}): replay seed 42 with a fixed village clock and a control/experiment pair on the same Starter place. ${detail} Assert the first differing village observation/trace field is deterministic, changes the intended resident response, and recovers after the trigger ends.`;
}

function shippedGuard(kind: string, baseline: string): string {
  return `Shipped-behavior guard (${kind}): label the feature as a proposal, not shipped behavior; keep the shipped village baseline (${baseline}) unchanged by default and update tests/docs only after the paired counterfactual passes.`;
}

const CURATED: Record<`${Kind}:${string}`, CuratedBrief> = {
  "environment:drought": {
    steps: [
      "Proposal (not shipped behavior) for environment drought: add deterministic drought pressure inside the village core simulation under `packages/core/src/village/sim/`, not in the renderer or a React timer. Drive it from the seeded tick clock and expose it through `VillageObservation` so `observeVillageSim` and `npm run village -- inspect` can explain the cause.",
      "Decision: express drought through existing village field/water state (dry banks, diminished crop/forage yields, stressed wells) and a small explicit pressure value with an end condition, rather than a hidden parallel score. Keep the core rule in `simulation.ts`/`rules.ts` and the documented contract in `docs/village/ENVIRONMENT_CONTRACT.md`.",
      "Visible read (proposed): dry ochre washes on affected banks and thinner meadow greens through existing pooled seasonal materials in `seasonVisuals.ts`/`buildings.ts`/`scene.ts`; update `visualContract.ts` and `docs/village/VISUAL_READ_CONTRACT.md` before adding draws. Avoid per-tile meshes or per-frame allocations.",
      "Player intervention (proposed): the readable counter-move is placing a Garden, Store, or Crossing with the village tools or clearing the inlet so water and deliveries flow. Wire any new place edit through `place.ts`/`runtime.ts` commands; document why existing tools are insufficient before adding a new command.",
      "Recovery (proposed): when the deterministic drought window ends or the player restores water/garden access, yields and resident stocks recover through normal village rules and the dry washes fade. Verify same-seed deterministic recovery and inspect output.",
    ],
    beats: {
      cause:
        "Shipped village simulation has no dedicated drought state; proposed visible cause is a deterministic seeded window that dries fields/banks and lowers yields, exposed in `VillageObservation` and inspect output.",
      response:
        "Proposed resident response: village residents adapt work and carrying priorities around reduced yields while the player can restore access via village placement/water edits. Existing tools remain the baseline; a new command needs explicit contract tests.",
      consequence:
        "Proposed consequence: food/goods stocks and settlement growth slow during the drought, carrying routes become more valuable, and the drought reads visibly through pooled seasonal washes and existing settlement props rather than new meshes.",
      recovery:
        "Proposed recovery: after rain/end tick or restored water access, yields, stocks and settlement activity return toward the control run while dry washes fade; deterministic paired runs must show convergence.",
    },
    files: [
      "packages/core/src/village/sim/simulation.ts",
      "packages/core/src/village/sim/rules.ts",
      "packages/core/src/village/sim/fields.ts",
      "packages/core/src/village/sim/types.ts",
      "packages/core/src/village/sim/__tests__/simulation.test.ts",
      "apps/web/src/village-engine/runtime.ts",
      "apps/web/src/village-engine/place.ts",
      "apps/web/src/village-engine/view.ts",
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/seasonVisuals.ts",
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/visualContract.ts",
      "apps/web/src/village-engine/__tests__/runtime.test.ts",
      "apps/web/src/village-engine/__tests__/environment.test.ts",
      "docs/village/ENVIRONMENT_CONTRACT.md",
      "docs/village/ECOSYSTEM.md",
      "docs/village/VISUAL_READ_CONTRACT.md",
    ],
  },
  "technology:waterwheel": {
    steps: [
      "Proposal (not shipped behavior) for technology waterwheel: connect a village watermill/waterwheel improvement to resident work and project completion in `packages/core/src/village/sim/`, rather than adding a renderer-only prop.",
      "Decision: implement the deterministic state machine (gate/water level, wheel momentum, yield/power effect) as pure core data/functions in `packages/core/src/village/sim/` and expose it through `VillageObservation`; keep Three.js transforms, foam pools and disposal in `scene.ts`/shared craft modules.",
      "Player intervention: let the player place or repair the water structure with village tools/Crossing edits, routed through `place.ts` and `runtime.ts` commands so edits replay deterministically. Avoid bypassing agent work or credits in presentation code.",
      "Visible read (proposed): animate the wheel and pooled foam/water response from observed core state, show the effect in village status/work labels, and register any new visual signal in `visualContract.ts` before adding geometry. Keep per-frame allocations at zero and reuse shared materials/instances.",
      "Recovery and tradeoff: when the structure is idle, damaged or opened, the wheel coasts down and water returns to equilibrium without stale meshes. Compare control/experiment seeds for work time, yield and recovery; document the tradeoff between fast milling and maintenance/space cost.",
    ],
    beats: {
      cause:
        "Shipped village simulation has resident work and project placements but no dedicated waterwheel mechanic; proposed cause is a placeable/repairable water structure whose core state responds to water flow and resident work.",
      response:
        "Proposed response: residents staff or supply the mill through normal village work/carrying rules while the player can place, repair or open the crossing/inlet. Tradeoff: more productive milling competes with other work and space.",
      consequence:
        "Proposed consequence: deterministic changes in work time, goods/food output and settlement growth visible through `VillageObservation`, village status and pooled water/wheel motion. Tradeoff: stronger output can dominate other trades without clear upkeep/limits.",
      recovery:
        "Proposed recovery: after damage, closure or neglect the wheel coasts to rest, water level returns to tide equilibrium and any yield boost stops; visual pools clear and paired control/experiment runs converge.",
    },
    files: [
      "packages/core/src/village/sim/simulation.ts",
      "packages/core/src/village/sim/rules.ts",
      "packages/core/src/village/sim/place.ts",
      "packages/core/src/village/sim/types.ts",
      "packages/core/src/village/sim/__tests__/simulation.test.ts",
      "apps/web/src/village-engine/runtime.ts",
      "apps/web/src/village-engine/place.ts",
      "apps/web/src/village-engine/placements.ts",
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/visualContract.ts",
      "apps/web/src/village-engine/__tests__/structures.test.ts",
      "apps/web/src/village-engine/__tests__/runtime.test.ts",
      "docs/village/FOUNDATION.md",
      "docs/village/ECOSYSTEM.md",
      "docs/village/SIMULATION_AUTHORING.md",
    ],
  },
  "rule:rationing": {
    steps: [
      "Proposal (not shipped behavior) for rule rationing: add an explicit optional village rule for stock shortages in `packages/core/src/village/sim/rules.ts`/`simulation.ts`, rather than silently changing default upkeep or consumption.",
      "Decision: trigger on a deterministic per-capita stock threshold and record the rule state on the observation so inspect, CLI/MCP and the HUD can read it. Keep all stocks/commands in core; the runtime only applies commands and surfaces observations.",
      "Tradeoff: rationing softens starvation but slows growth, settlement upgrades and trade; choose whether it is a scenario action, starter option or explicit place policy. Any persistent state must be serialized through `save.ts` and replayed deterministically, with migration/versioning notes.",
      "Visible read and player response (proposed): expose shortage/ration state through `VillageObservation`, `VillageHud.tsx` status and existing pooled settlement/prop reads; the player can place a Garden/Store, repair deliveries or restore a Crossing. Register any new visual signal in `visualContract.ts`.",
      "Recovery: when stocks cross a mirrored recovery threshold, rationing relaxes and normal consumption, growth and trade resume. Write paired same-seed control/experiment tests showing both the short-term relief and the delayed recovery/missed growth tradeoff.",
    ],
    beats: {
      cause:
        "Shipped village simulation has no rationing policy; proposed visible cause is a deterministic per-capita stock shortage that activates an opt-in ration rule, exposed in `VillageObservation` and inspect/Cli/MCP output.",
      response:
        "Proposed response: residents stretch/ration staple consumption while continuing village work and deliveries; the player can restore supply via Garden, Store or Crossing placement. Tradeoff: security against slower growth and reduced trade.",
      consequence:
        "Proposed consequence: fewer resident losses but slower settlement growth and fewer deliveries/goods; measurable in deterministic observation fields, status text and existing visual layers without renderer-side rules.",
      recovery:
        "Proposed recovery: once stocks recover past a hysteresis threshold, rationing stops and normal village behavior resumes with no stale status or overlay state; same-seed replay must reproduce the timeline.",
    },
    files: [
      "packages/core/src/village/sim/rules.ts",
      "packages/core/src/village/sim/simulation.ts",
      "packages/core/src/village/sim/settlement.ts",
      "packages/core/src/village/sim/types.ts",
      "packages/core/src/village/sim/harness.ts",
      "packages/core/src/village/sim/__tests__/simulation.test.ts",
      "apps/web/src/village-engine/runtime.ts",
      "apps/web/src/village-engine/save.ts",
      "apps/web/src/village-engine/session.ts",
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/VillageHud.tsx",
      "apps/web/src/village-engine/visualContract.ts",
      "apps/web/src/village-engine/__tests__/runtime.test.ts",
      "apps/web/src/village-engine/__tests__/save.test.ts",
      "scripts/village-cli.ts",
      "scripts/village-mcp.ts",
      "docs/village/FOUNDATION.md",
      "docs/village/SIMULATION_AUTHORING.md",
    ],
  },
  "social:reciprocity": {
    steps: [
      "Proposal (not shipped behavior) for social reciprocity: add a bounded reciprocal-return rule in `packages/core/src/village/sim/rules.ts`/`community.ts`/`simulation.ts` for positive exchange between residents, with a deterministic trigger, cap and decay.",
      "Decision: either add small per-resident remembered obligations (bounded and cloned deterministically) or express reciprocity through existing village memory/graph/relationship fields. Record the choice in `VillageObservation`/trace reasons so exchange is glass-box and deterministic.",
      "Decision and tradeoff: preserve existing village interaction rules and failure states; keep obligations bounded and decaying so conflict or neglect can still matter, and avoid hidden renderer state. New behavior must be opt-in or explicitly signed off if it changes defaults.",
      "Visible read (proposed): show returning/gifting through existing carried loads, resident motion and pooled props in `scene.ts`/shared critters, not new per-frame meshes. Any new signal must be registered in `visualContract.ts` and documented in `docs/village/COMMUNITY_EXPERIMENT.md`.",
      "Player intervention and recovery: players support exchange through village placements/Crossings and deliveries; reciprocity obligations decay or are displaced by neglect so residents return to baseline behavior. Verify same-seed deterministic replay and recovery after conflict.",
    ],
    beats: {
      cause:
        "Shipped village community simulation tracks resident relationships and exchanges but has no dedicated reciprocity mechanic; proposed visible cause is a positive exchange that creates a bounded, readable obligation.",
      response:
        "Proposed response: a resident returns a complementary load or gesture during later work when opportunities align, visible through existing carrying/prop behavior and trace reasons; player placements support the conditions.",
      consequence:
        "Proposed consequence: repeated cooperation strengthens community ties and delivery/settlement resilience, while bounded memory keeps conflict and neglect meaningful. Tradeoff: stronger cooperation can reduce conflict pressure if uncapped.",
      recovery:
        "Proposed recovery: obligations expire after bounded time/conflicts and residents return to the baseline relationship state; paired control/experiment runs show obligations forming, resolving and decaying deterministically.",
    },
    files: [
      "packages/core/src/village/sim/community.ts",
      "packages/core/src/village/sim/simulation.ts",
      "packages/core/src/village/sim/reactions.ts",
      "packages/core/src/village/sim/memory.ts",
      "packages/core/src/village/sim/types.ts",
      "packages/core/src/village/sim/__tests__/community.test.ts",
      "apps/web/src/village-engine/runtime.ts",
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/view.ts",
      "apps/web/src/village-engine/VillageHud.tsx",
      "apps/web/src/village-engine/visualContract.ts",
      "apps/web/src/village-engine/__tests__/communityExperiment.test.ts",
      "apps/web/src/village-engine/__tests__/view.test.ts",
      "docs/village/COMMUNITY_EXPERIMENT.md",
      "docs/village/ECOSYSTEM.md",
      "docs/village/SIMULATION_AUTHORING.md",
    ],
  },
};

interface KindTemplate {
  shippedBaseline: string;
  baselineFiles: string[];
  focus: string;
  steps: (id: string) => string[];
  beats: (id: string) => BigFiveBrief;
}

const KIND_TEMPLATES: Record<Kind, KindTemplate> = {
  environment: {
    shippedBaseline:
      "documented village water/terrain fields and patterns, pooled seasonal washes, and deterministic Seed 42 Starter place behavior",
    baselineFiles: [
      ...CORE_VILLAGE_FILES,
      "packages/core/src/village/sim/fields.ts",
      "packages/core/src/village/sim/__tests__/simulation.test.ts",
      ...RUNTIME_FILES,
      ...PRESENTATION_FILES,
      ...DOCS,
    ],
    focus: "field/water/weather state and pooled ground-overlay reads",
    steps: (id) => [
      `Proposal (not shipped behavior) for environment "${id}": add a deterministic environment pressure inside the village core simulation under packages/core/src/village/sim/, driven by the seeded tick and an explicit trigger/end condition, and expose it through VillageObservation.`,
      `Decision and tradeoff for "${id}": reuse existing village field/water/terrain state and observation fields where readable; only add new types in village/types.ts if the cause cannot be expressed through place and resident state. Document the contract in docs/village/ENVIRONMENT_CONTRACT.md.`,
      `Visible read (proposed) for "${id}": drive existing pooled seasonal/ground materials in seasonVisuals.ts/buildings.ts/scene.ts and register any new signal in visualContract.ts before adding draws; keep zero per-frame allocations and no per-tile meshes.`,
      `Player intervention (proposed) for "${id}": name a concrete counter-move using existing village tools/Crossing edits routed through place.ts/runtime.ts commands. Add a new command only if existing edits cannot express the response, and document migration/serialization impact.`,
      `Recovery for "${id}": define a deterministic end or recovery condition so state and visuals return to baseline without stale overlays or saved side effects; verify same-seed control/experiment recovery and inspect output.`,
    ],
    beats: (id) => ({
      cause: `Shipped village simulation has no dedicated "${id}" environment feature; proposed cause is a deterministic seeded pressure affecting village fields/water/resident conditions and reported by VillageObservation.`,
      response: `Proposed response for "${id}": residents adapt village work/carrying through normal core rules while the player can counter with existing place/water/Crossing edits. Tradeoff: clear causes need bounded deterministic effects that do not override resident autonomy.`,
      consequence: `Proposed consequence for "${id}": measurable shifts in yields, routes, stocks, settlement growth and pooled seasonal/ground visuals, with no hidden renderer decisions or per-frame allocations. Tradeoff: strong pressure is legible but must not make recovery impossible.`,
      recovery: `Proposed recovery for "${id}": after the deterministic trigger ends or the player intervenes, core state relaxes toward control values and pooled visuals clear; replaying seed 42 reproduces the same recovery.`,
    }),
  },
  technology: {
    shippedBaseline:
      "documented village placements, resident work/carrying rules, deterministic runtime commands and shared craft rendering",
    baselineFiles: [
      ...CORE_VILLAGE_FILES,
      "packages/core/src/village/sim/place.ts",
      "packages/core/src/village/sim/__tests__/simulation.test.ts",
      ...RUNTIME_FILES,
      "apps/web/src/village-engine/placements.ts",
      ...PRESENTATION_FILES,
      ...DOCS,
    ],
    focus: "core work/placement rules and pooled world-structure reads",
    steps: (id) => [
      `Proposal (not shipped behavior) for technology "${id}": connect the technique or machine to village core work/placement rules under packages/core/src/village/sim/ rather than a renderer-only prop.`,
      `Decision and tradeoff for "${id}": keep rule math and state transitions pure in core and expose observations; rendering, input and disposal stay in scene.ts/shared craft modules. Decide whether the player triggers it via existing placements or an explicit command, and document replay/serialization impact.`,
      `Core integration (proposed) for "${id}": extend village simulation/rules/place with bounded deterministic behavior and observation fields, and update the matching core tests. Avoid bypassing resident work or crediting resources from presentation.`,
      `Visible read (proposed) for "${id}": animate drawn structures from observed core state using shared materials/instances, pooled foam/water/light effects and zero per-frame allocations; register any new visual signal in visualContract.ts.`,
      `Recovery and tradeoff for "${id}": define idle/damaged/repaired states that return machinery to rest and clear transient pools; compare control/experiment runs for output, time and maintenance tradeoffs.`,
    ],
    beats: (id) => ({
      cause: `Shipped village simulation has no dedicated "${id}" technology; proposed cause is a deterministic core state triggered by resident work/place state or a village edit and exposed through VillageObservation.`,
      response: `Proposed response for "${id}": residents use/supply the technology through normal work/carrying rules while the player places, repairs or toggles it through village commands. Tradeoff: explicit controls are readable but must respect place ownership and determinism.`,
      consequence: `Proposed consequence for "${id}": measurable changes in work time, goods/food output, settlement growth and pooled visual motion, bounded by shared material/draw budgets. Tradeoff: strong bonuses can dominate other trades without upkeep.`,
      recovery: `Proposed recovery for "${id}": when idle, closed or damaged the technology settles to rest and visuals clear without stale resources; deterministic paired runs confirm recovery.`,
    }),
  },
  rule: {
    shippedBaseline:
      "default village resident work, carrying, settlement growth, community exchange and deterministic place commands",
    baselineFiles: [
      ...CORE_VILLAGE_FILES,
      "packages/core/src/village/sim/community.ts",
      "packages/core/src/village/sim/memory.ts",
      "packages/core/src/village/sim/__tests__/simulation.test.ts",
      ...RUNTIME_FILES,
      ...PRESENTATION_FILES,
      ...DOCS,
    ],
    focus: "core simulation rules and observation/status reads",
    steps: (id) => [
      `Proposal (not shipped behavior) for rule "${id}": add an explicit, testable village simulation rule with a clear trigger, resident response, consequence and relaxed state, implemented in packages/core/src/village/sim/.`,
      `Decision and tradeoff for "${id}": make the rule opt-in through a documented scenario/preset/action unless explicitly signed off as a default change. Keep state serializable through save.ts and deterministic on replay; document versioning impact.`,
      `Visible read (proposed) for "${id}": surface state through VillageObservation, CLI/MCP inspect, VillageHud.tsx status and existing pooled settlement/resident visuals; register any new signal in visualContract.ts and document in VISUAL_READ_CONTRACT.md.`,
      `Player intervention (proposed) for "${id}": name a concrete existing village placement/edit counter-move routed through place.ts/runtime.ts commands, and state the tradeoff. Add a new command only with explicit contract and storage updates.`,
      `Recovery and verification for "${id}": define the inverse condition that relaxes the rule, clears transient status and restores baseline behavior. Verify with same-seed control/experiment runs and inspect fields, not hidden presentation state.`,
    ],
    beats: (id) => ({
      cause: `Shipped village simulation has no dedicated "${id}" rule; proposed cause is a deterministic trigger from inspectable village place/simulation state and exposure through VillageObservation.`,
      response: `Proposed response for "${id}": core applies the opt-in rule consistently in village rules/simulation while residents continue normal work and the player can respond with existing village tools. Tradeoff: explicit rules are legible but can crowd out emergent behavior.`,
      consequence: `Proposed consequence for "${id}": measurable shifts in stocks, deliveries, settlement growth, resident conditions or work allocation readable through inspect/status and existing pooled visuals. Tradeoff: strong effects must stay bounded across seeds.`,
      recovery: `Proposed recovery for "${id}": when the condition resolves or the player intervenes the rule relaxes deterministically and cues clear; same-seed replay confirms recovery without stale saved state.`,
    }),
  },
  social: {
    shippedBaseline:
      "documented village resident work, carrying, community exchange observations and deterministic place/runtime replays",
    baselineFiles: [
      ...CORE_VILLAGE_FILES,
      "packages/core/src/village/sim/community.ts",
      "packages/core/src/village/sim/reactions.ts",
      "packages/core/src/village/sim/memory.ts",
      "packages/core/src/village/sim/__tests__/community.test.ts",
      ...RUNTIME_FILES,
      ...PRESENTATION_FILES,
      ...DOCS,
    ],
    focus: "core community/social rules and existing critter/prop reads",
    steps: (id) => [
      `Proposal (not shipped behavior) for social "${id}": add a bounded social behavior to village core community/simulation rules with a deterministic trigger, resident response and decay/relaxation.`,
      `Decision and tradeoff for "${id}": decide whether new per-resident memory is needed or existing village graph/memory/community fields suffice; keep new state capped, deterministic, serialized and inspectable. Preserve existing conflict/neglect failure states.`,
      `Visible read (proposed) for "${id}": show the behavior through existing carried loads, resident movement and pooled props in scene.ts/shared critters, and through observation/status/trace reasons. Register any new signal in visualContract.ts.`,
      `Player intervention (proposed) for "${id}": use village tools and edits (Garden/Store/Crossing/deliveries) to create conditions; add a new command only if existing controls cannot express the counterfactual.`,
      `Recovery and verification for "${id}": define how the behavior decays/returns to baseline after conflict or neglect, and verify same-seed deterministic control/experiment runs and inspect output.`,
    ],
    beats: (id) => ({
      cause: `Shipped village community simulation has no dedicated "${id}" social rule; proposed cause is a deterministic interaction trigger readable in VillageObservation and trace reasons.`,
      response: `Proposed response for "${id}": core residents adjust bounded cooperation/exchange behavior while the player uses existing village tools to support conditions. Tradeoff: detailed memory is legible but expands state; reusing existing fields avoids churn.`,
      consequence: `Proposed consequence for "${id}": measurable changes in community ties, deliveries, settlement resilience or work behavior via observation and existing critter reads. Tradeoff: stronger social effects can erase conflict or create feedback if uncapped.`,
      recovery: `Proposed recovery for "${id}": obligations/effects decay or are displaced by neglect and conflict, returning to baseline without stale props or status; paired runs verify deterministic recovery.`,
    }),
  },
};

function buildBrief(kind: Kind, id: string): AuthoringBrief {
  const curated = CURATED[`${kind}:${id}`];
  const template = KIND_TEMPLATES[kind];
  const base = curated ?? {
    steps: template.steps(id),
    beats: template.beats(id),
    files: template.baselineFiles,
  };

  const files = existingFiles(base.files);
  if (files.length === 0) {
    fail("internal error: no grounded repository files available for this brief");
  }

  const checks = [
    villageCheck(kind, `Follow one resident in the live village with the HUD hidden (press H) and connect the visible ${template.focus} to the resident response.`),
    counterfactualCheck(
      kind,
      `Control keeps the shipped baseline (${template.shippedBaseline}); experiment enables the proposed "${id}" change at a documented tick. Assert first differing observation/trace fields, resident response and recovery.`
    ),
    shippedGuard(id, template.shippedBaseline),
    `Run npm run check:village (and npm run check for full typecheck, lint and unit tests) after implementing; keep the brief deterministic for generic ids and ensure every cited file still exists.`,
  ];

  return {
    kind,
    id,
    steps: base.steps,
    beats: base.beats,
    files,
    checks,
  };
}

function formatText(brief: AuthoringBrief): string {
  const lines: string[] = [];
  lines.push(`${brief.kind}/${brief.id} — authoring brief (proposal, not shipped behavior)`);
  lines.push("");
  lines.push("Steps:");
  brief.steps.forEach((step, index) => {
    lines.push(`${index + 1}. ${step}`);
  });
  lines.push("");
  lines.push("Beats:");
  lines.push(`  cause: ${brief.beats.cause}`);
  lines.push(`  response: ${brief.beats.response}`);
  lines.push(`  consequence: ${brief.beats.consequence}`);
  lines.push(`  recovery: ${brief.beats.recovery}`);
  lines.push("");
  lines.push("Files:");
  for (const file of brief.files) {
    lines.push(`  - ${file}`);
  }
  lines.push("");
  lines.push("Checks:");
  for (const check of brief.checks) {
    lines.push(`  - ${check}`);
  }
  return lines.join("\n");
}

function main(): void {
  const { kind, id, json } = parseArgs(process.argv.slice(2));
  const brief = buildBrief(kind, id);
  if (json) {
    console.log(JSON.stringify(brief, null, 2));
  } else {
    console.log(formatText(brief));
  }
}

main();
