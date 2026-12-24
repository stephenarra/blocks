# Village simulation API contract

Pure, deterministic core simulation for the live `/village` settlement. It is
re-exported from `packages/core/src/village/live.ts` and `index.ts` as the one
live core surface; the web runtime (`apps/web/src/village-engine/runtime.ts`) drives it from the edited place.

## Inputs

- `VillageEnvironmentSnapshot`: explicit arbitrary environment input
  `{ revision, layout, factors }`. Node IDs are opaque strings; edges and sites
  only need to pass `normalizeVillageLayout` and typed-rule validation. There
  is no preset, asset id, grid, or coordinate policy in the reducer. `factors`
  is the closed `VillageEnvironmentFactors` type (empty by default).
- `VillageEnvironmentDelta`: one boundary update
  `{ baseRevision, revision, causeId, commandId?, layout?, factorChanges?, appliedCompletionIds? }`.
  `layout` is a full canonical replacement on structural change. Same
  revision/fingerprint is an idempotent no-op apart from consuming matching
  `appliedCompletionIds`; a stale `baseRevision`/revision is rejected before it
  can alter state. `graphVersion` and causal events change only when the
  accepted layout/factors actually change. The delta layout is authoritative;
  there is no repaired-crossing preservation exception.
- `VillageCompletion`: deterministic pending typed effect
  `{ id: "completion:<eventId>", kind: "open_edge" | "bridge_open", siteId, edgeId, causeEventId, tick, elapsedSeconds }`.
  Core enqueues one when project work completes (`open_edge` for a `project`
  rule; `bridge_open` for the legacy `repair_edge` adapter). It stays in
  `state.pendingCompletions` / `observeVillageSim(state).pendingCompletions`
  until the runtime persists the authoritative place change and applies an
  environment delta listing the completion id in `appliedCompletionIds`.
- Project opportunity rules are environment-provided sites:
  `{ type: "project", workSeconds, inputs, completion: { kind: "open_edge", edgeId } }`.
  Validation requires positive work, cargo-normalized material inputs, at
  least one existing access node (`site.nodeIds`, sorted/deduplicated), a
  known completion edge, and one completion owner per edge. A project has no
  map, asset, cell or site-kind policy; access, material, work and typed
  completion are its complete contract. `createProjectRule({ edgeId, ... })`
  constructs one. `repair_edge` remains a validated legacy adapter: edge
  endpoints are its access nodes and its completion kind is `bridge_open`.
- Place adapter `VillagePlaceInput` / `deriveVillageLayout(place)` remains
  available for building a caller-owned snapshot. It produces string node IDs
  (`cell:x,z`) and typed site definitions:
  `garden`, `fishing`/`dock` → `produce`; `storehouse`/`store` → `store`;
  `bridge` (with explicit `endpoints`) → graph edge `edge:<bridgeId>` +
  `repair_edge` site. The place adapter never guesses bridge endpoints;
  `VillagePlaceStructure.endpoints` is required for a bridge.

## Capabilities and profiles

The kernel (graph, cargo, claims, fixed step, environment deltas) is fixed.
Optional subsystems are named capabilities registered in
`capabilities.ts` and resolved by profile:

| Capability | Role |
| --- | --- |
| `logistics` | Produce, deliver, stores, cargo and bridge/project work |
| `settlement` | Population growth, census, trades and civic projects |
| `landscape` | Irrigation, desire-path wear and fallow beds |
| `community` | Shared settlement projects and community evidence |
| `residentLife` | Utility-AI scoring over advertisements, skills, local memory and micro-reactions |

Profiles:

- `living` — the only `/village` product profile: every capability enabled.
- `logistics-only` — headless regression control arm: `logistics` only
  (`populationGrowth: false`, `landscape: false`, no emergence flags). It is
  not exposed on the live page.

`createVillageSimState({ simProfile })` fills the matching capability defaults
unless explicit `populationGrowth`, `landscape` or `emergence` options override
them. `resolveVillageSimProfileId` maps legacy option fields to a profile id,
and `villageCapabilitiesFromState` infers enabled capabilities from persisted
state for observation and tests. `villageCapabilitiesForProfile`,
`villageCreateOptionsForProfile` and `isVillageCapabilityEnabled` are the
shared registry helpers.

Idle task selection goes through `idleTasks.ts`: `assignIdleResidentTask` takes a
`VillageIdleTaskKernel` implemented by the simulation module (graph helpers stay
private). Carried cargo is routed first (carried project, then delivery or
idle). When `residentLife` is off, logistics proposals run in the scored
logistics arena (`runLogisticsArena`: project, produce, idle fallback). When
utility AI is on, `runUnifiedIdleArena` merges logistics proposals with scored
resident-life proposals (advertisements, explore) in one arena so they compete
on continuous scores (logistics duty bonuses from `emergence.ts` plus route
affinity; utility totals from `utility.ts`). When the utility intent is a
personal life action (rest, warm, socialize, eat, explore), non-project
logistics proposals are filtered out while project proposals remain. The winning
proposal executes through the kernel (or `executeUtilitySelection` for life
intents). `recordDecisionTraces` (default on when `utilityAi` is on) fills
`lastDecisionTrace`: utility winners keep full candidate breakdowns; logistics
and hunger→eat paths use `idleTrace.ts` arena traces. `decisions.ts` supplies
capability gates, `VillageTaskProposal` and `pickBestVillageTaskProposal`.

- `workCandidates.ts` owns reachable work/store candidate search for idle
  assignment and hunger routing: `findBestStore`, `findProjectCandidate`,
  `findProductionCandidate`, `findCarriedProjectCandidate`,
  `chooseWaterSourceForSite`, `villageOutputIsNeeded` and the duty probes.
  `villageSiteWorkerId` is the cross-reference for current site staffing; it
  derives the staffed worker from the resident's `work` task, matching the
  authoritative staffing rule below.
- `storeQueries.ts` owns store availability:
  `villageStoreAvailableQuantity` / `villageStoreAvailableCovers` subtract
  existing eat and site-input commitments before stock is offered.
- `opportunitySite.ts` owns shared opportunity/project site helpers
  (`isOpportunitySite`, `opportunityInputs`, `opportunityWorkProblem`,
  completion and pending-completion checks) used by candidate search and the
  stepper.
- `residentTravel.ts` owns edge leg timing, route equality checks and
  `beginVillageResidentTravel` (used by `simulation.ts` `travelTo` with event
  hooks for useful-journey observation).

Harness entry points may pass `simProfile: 'logistics-only'`; CLI
`--ecosystem 0` selects the same profile.

Each fixed step is orchestrated by `stepKernel.ts` (`advanceVillageSimTick`), which
calls capability-gated hooks in stable order. `simulation.ts` supplies the hook
implementations; unit tests can substitute lightweight recording hooks.

```mermaid
flowchart TB
  subgraph main["Web runtime (main thread)"]
    RT[runtime.advance]
    DRAIN[drainCompletions + place edits]
    OBS[observeVillageSim → scene]
  end
  subgraph worker["Optional sim worker"]
    STEP[stepVillageSim batch]
  end
  RT -->|"≤4 fixed steps / frame"| STEP
  RT --> DRAIN
  STEP -->|state snapshot| DRAIN
  DRAIN --> OBS
```

Optional off-main-thread stepping is enabled with
village settings `simWorker` (default on; Menu → Settings) in `apps/web`; completions and environment
deltas stay on the main thread. The worker implementation is
`apps/web/src/village-engine/workers/villageSim.worker.ts`, with its typed
request/response contract in
`apps/web/src/village-engine/sim/workerProtocol.ts`; it only calls
`@blocks/core` (`stepVillageSim`, `applyVillageSimCommand`, `observeVillageSim`).

## State and functions

```ts
createVillageSimState({
  simProfile?, environment?, layout?, place?, residents?, storeCargo?,
  initialStores?, config?, seed?
}): VillageSimState

applyVillageSimCommand(state, command): VillageSimState
applyVillageSimCommands(state, commands): VillageSimState
applyVillageEnvironment(state, delta): VillageSimState // also command apply_environment
stepVillageSim(state, dt = 0.02): VillageSimState
observeVillageSim(state): VillageObservation // alias: inspectVillageSim
cloneVillageSimState(state): VillageSimState
findVillageRoute(graph, fromNodeId, toNodeId): VillageRoute | null
villageReachableNodes(graph, fromNodeId): string[]

createVillageHarness(options): VillageHarness // explicit full trace + effects collection
summarizeVillageEffects(state, events): VillageEffectSummary
benchmarkVillageChunks(options?): VillageBenchmarkResult
```

- `createVillageSimState` takes an explicit `environment` snapshot (revision
  preserved; edge open/damaged status comes only from accepted delta layouts,
  so repair completion stays pending until acknowledged). `layout`/`place` are
  fixture conveniences that wrap the same explicit snapshot path at revision
  `0` with empty factors; they are not a second authority. Every path uses
  pending completions and waits for an environment delta to change edge state.
- `apply_environment` accepts `{ type: "apply_environment", delta }`.
  Pending completions remain pending across unrelated updates until
  acknowledged by id. There are no legacy graph-replacement or immediate
  repair commands.

- `stepVillageSim` uses a **fixed 0.02 s simulation timestep**:
  `VILLAGE_FIXED_STEP_SECONDS`. Passing another dt throws `RangeError`.
  `tick` increments by one and `elapsedSeconds = tick * 0.02`. It is a pure
  reducer: the input state is never mutated.
- Core retains only the newest `VILLAGE_EVENT_HISTORY_LIMIT` events in
  `state.events` (and `observeVillageSim(state).events`), so each fixed step
  copies a small bounded window instead of unbounded history. Event IDs remain
  deterministic and monotonic (`evt:<tick>:<withinTickSeq>`), and a `causeId`
  may reference a causal parent that has left retention. Use
  `createVillageHarness`/`VillageHarness` to opt in to full trace
  collection, `observe()` with all events, and causal chain inspection.
- Graph objects are immutable while topology is unchanged and shared across
  fixed steps. Adjacency, edge lookup, and deterministic BFS route/reachability
  caches are keyed by graph identity and refresh automatically when a command
  replaces the graph.
- Idle and hunger decisions are reconsidered immediately when any relevant
  event changes state, or at a deterministic
  `VILLAGE_IDLE_RECONSIDER_SECONDS` cadence otherwise. Physical walking and
  active work still step on every fixed tick.
- The harness separates `decision`, `travel`, `work`, `delivered`, and
  `settlement` effects and includes `benchmarkVillageChunks` for identical
  long-run chunk runs with seeds and the same rules. After building core,
  `node packages/core/scripts/village-bench.mjs` prints the default
  `6 × 20s` chunks for seeds `42, 7, 1337` (or `--json` for structured data).
- Paired experiments use `runVillagePair(options)` from the harness to run a
  same-seed/same-initial-environment control and treatment on one fixed clock.
  Treatment differences enter through the recorded ordered `commands` schedule
  (for example a real map edit's `apply_environment` delta). The result keeps
  subject framing (explicitly unavailable headless; live HUD-hidden evidence
  handles it), emergent adaptation events/site shares, available graph path
  separately from actual journeys, and matched early/late window macro counts/
  stock separate. `resident_idle`/`resident_hungry` trace churn is excluded
  into `excludedIdleEvents`. Metrics use finite numbers (including observed
  zero) or `null` plus `unavailableReason`; there is no composite score.
  Layout fingerprints and normalized commands make runs comparable.
  `benchmarkVillageChunks` remains the long-run chunk benchmark.
- Commands are applied **only at step boundaries** (between `stepVillageSim`
  calls); graph topology never changes inside a step.
  - `{ type: "apply_environment", delta }` applies one revisioned environment
    update at a step boundary. `layout` is the full canonical replacement on
    structural change. Missing stores lose physical cargo to the explicit
    `lost` ledger; changed/removed sites and severed routes cancel tasks and
    release commitments with causal events. The delta layout is authoritative;
    there is no repaired-crossing preservation exception and no immediate
    repair command. Resident project work emits `project_completed` (or
    `bridge_repaired` for the legacy repair adapter) and enqueues a typed
    pending completion; the environment must acknowledge it with an open layout
    and `appliedCompletionIds` in a later delta.
- Residents: `{ id, name?, homeNodeId?, nodeId?, capacity?, carried?, hunger? }`.
  `capacity` is total cargo units carried; a cart/upgrade is only a higher
  capacity value (no special flags or branches).
- Stores: `storeCargo` seeds the first store site; `initialStores` maps store
  site IDs to explicit cargo. Residents and bridge repair use the one `Cargo`
  shape (`Record<string, number>`, positive finite quantities).

## Simulation behavior (no scripted stalls/outcomes)

- Travel follows deterministic shortest-hop routes over open graph edges
  (`0.5 s` per edge by default, config `edgeTravelSeconds`). routing uses
  deterministic BFS with code-unit ID tie-breaks, so replays choose identical routes.
- Routes open/close only from graph edges. If a route is severed at a boundary,
  the resident's route is invalidated (or rerouted if an alternative exists);
  tasks/commitments are canceled cleanly. Next decisions emerge from reachable
  sites, store cargo, needs, and commitments.
- Work sites are driven by shared typed rules (`produce`, `store`,
  `project`, `repair_edge`), not site-kind branches:
  - `produce` sites advance progress only while a resident is working there,
    generate outputs into carried cargo up to capacity, and never bank missed
    time when unstaffed. A custom producer is only a site definition with a
    different `kind` label and the existing `produce` rule (see the test-only
    orchard fixture); no scheduler branch is added.
  - `store` sites hold shared cargo and reservations (commitments).
  - `project` (and the legacy `repair_edge` adapter) are environment-provided
    opportunities with explicit access nodes, material `inputs`, work and
    typed completion. Demand is observed from actual resident journeys only:
    a useful travel leg whose route is shortened by opening the completion edge
    (an actual detour) or a blocked useful store/produce journey that the edge
    would unlock (a failed useful journey). Each observation is attributed to
    at most one best opportunity and revalidated for incremental travel benefit
    against the current graph plus crossings already selected or awaiting
    completion acknowledgement, so near-equivalent crossings do not duplicate
    demand. Reaching `config.projectDemandThreshold` (default `2`) emits
    `project_selected` and commits the opportunity so residents may claim its
    inputs and work. The legacy `repair_edge` adapter stays pre-selected to
    preserve existing immediate repair/replay behavior; while it is pending,
    its closed edge participates in planned-demand revalidation, and unrelated
    project opportunities keep their demand, selection and progress. A
    low-benefit `project` opportunity with no observed detours or blocked
    useful journeys stays unselected and unstarted.
    Residents reserve store inputs with the shared claim (`commitment`),
    fulfill pickup, carry and work at a reachable access node; work consumes
    inputs once on completion and enqueues the typed pending completion. Claims
    and carried material are accounted on invalidation: unfilled claims release
    to the store, carried material returns by the normal delivery task, and the
    cargo ledger remains conserved. The edge opens only when an environment
    delta acknowledges the completion id once.
- Resident tasks are authoritative for site staffing: the current site worker
  is derived from the assigned resident's `work` task and observations expose
  `workerId` from that derivation. Commitments are reserved, fulfilled and
  released through centralized helpers; topology reconciliation cancels
  invalid tasks and releases only claims no active task references.
- Task prerequisites are validated generally (`taskPrerequisiteProblem`), not
  only at topology boundaries: a deliver task is invalid when its load
  disappears (for example a resident eats its last carried food while
  delivering), eat/work tasks require their store/claims/site/inputs, and an
  invalid task is canceled with a stable reason through `clearResidentTask`
  so every resident claim is released before the resident reconsiders.
- Residents eat from carried food or travel to a reachable store with free food
  (reserved as a commitment). They produce when some store stock is below
  `config.targetStock` (default `{ food: 4 }`), deliver carried cargo to the
  nearest reachable store, and prefer bridge repair when a broken bridge is
  reachable and inputs are acquirable. If no route/task/input exists they idle
  with an observable reason; no timer auto-completes work or repairs bridges.
- Idle residents have a grounded occupancy: they rest at their existing
  `homeNodeId` when it is reachable, using the normal edge-travel clock and
  travel events. If the home node is gone or cut off they stay at their
  current valid node as a deliberate fallback (never random wandering or
  map-specific cells). Idle residents do not queue at a store/site entrance:
  entrance occupancy only happens through an active service task/claim
  (`eat`, `deliver`, `work`, `handoff`) or travel toward it. A relevant event
  wakes a resting resident immediately so it can leave home for new work or
  service.
- A topology replacement that removes every walkable cell bordering a
  resident's component (new structures or terrain sealing the cell) relocates
  that resident to the nearest node in a component with a store or produce
  site, measured over the previous graph, updates their home node and emits
  `resident_relocated`. A closed edge or damaged crossing between cells that
  still exist remains an ordinary route cut (`route_lost`/waiting), never a
  relocation.
- **Coordination handoff (emergent, not scheduled).** When an input-free
  `produce` worker completes a batch with no room for another batch and the
  store still needs that output, it compares two feasible plans from its
  current node: deliver the load to the nearest reachable store and return to
  the site (solo resume time `2 * storeRouteEdges * edgeTravelSeconds`), or
  ask one idle, grounded, empty-handed partner with enough spare capacity to
  fetch the load at the work node (coordination cost
  `partnerRouteEdges * edgeTravelSeconds + handoffSeconds`). It chooses the
  nearest reachable partner only when the shared plan is strictly faster than
  the solo round trip; otherwise it delivers solo as before. The producer
  waits at the site with cargo (`work` phase `awaiting_handoff`), the partner
  travels to the explicit producer (`handoff` task) and spends
  `handoffSeconds` transferring at the node before the single atomic cargo
  transfer (`handoff_offered` -> `task_assigned` -> `travel_started` ->
  `travel_arrived` -> `handoff_started` -> `handoff_completed`). The producer
  resumes work on the same site immediately; the partner delivers the load to
  the store just like any other delivery. Either side may cancel before the
  transfer (route loss, hunger, site/store change or removal, partner loss):
  both tasks cancel via the same clear path, the cargo stays with its current
  holder, and the producer delivers solo or resumes work on the next decision.
  No partner, site, route or timing is scripted; partner selection follows
  current idle availability and reachability, so a closer store removes the
  advantage and a busy helper naturally shifts the next handoff to another
  available resident. Events carry both `actorId` and `counterpartyId`.
- Commitments (`state.commitments`, observation `commitments`) reserve store
  quantity without moving it: `available = store cargo - committed`. They are
  fulfilled on pickup into carried cargo and released on cancellation. Cargo
  ledger tracks `initialStored`, `produced`, `delivered`, `withdrawn`,
  `consumed`, `lost`; `initialStored` includes initial store stock plus initial
  carried cargo, so conservation is
  `initialStored + produced = stored + carried + consumed + lost`.

## Observation and causal events

`observeVillageSim` is JSON-serializable and never mutates state. It exposes:

- `seed`, `tick`, `elapsedSeconds`, `fixedStepSeconds`, `graphVersion`,
  `environmentRevision`, `environmentFactors`, `pendingCompletions`
- `graph: { nodes: string[], edges }`, `sites` (rules, progress, worker, edge
  `passable`), `projects` (access, inputs, typed completion, observed demand,
  threshold, `selected`, selection cause, progress, worker, passability),
  `stores` (cargo/committed/available), `commitments`, `residents`
  (node, carried, capacity, hunger, task, travel, `lastEventId`, plus the
  renderer contract below)
- `ledger`, `totals`, newest retained `events` (bounded), `lastEventId`

Each observed resident also carries an explicit occupancy/purpose contract for
presentation, so renderers do not need to regex-process idle reasons:

- `activity`: `"working"` (on a site's working phase), `"transit"` (any active
  travel, including rest trips), `"resting"` (idle and grounded), or `"waiting"`
  (at a real service/claim entrance for an active `eat`/`deliver`/`work` task).
- `occupancy: { purpose: "work" | "service" | "rest", nodeId, present, isHome }`:
  the deliberate node the resident occupies or is traveling toward, whether it
  is the existing `homeNodeId`, and whether the resident has arrived
  (`present: false` while in transit toward `nodeId`). Idle residents never
  occupy a service entrance without a task/claim; `activity: "resting"` with
  `occupancy.purpose: "rest"` and `present: true` is grounded rest at home or a
  deliberate fallback node.

Every event has a deterministic stable ID `evt:<tick>:<withinTickSeq>` and a
`causeId` pointing at the causal parent event. Because core retains a bounded
window, a `causeId` may identify an event outside `state.events`; explicit
harness collection (`VillageHarness.getEvents()` / `observe()`) preserves
the complete trace for causal chains. Chains look like:
`graph_replaced` → `route_invalidated` → `task_canceled` → `task_assigned` →
`commitment_reserved` → `travel_started` → `travel_arrived` →
`work_started` → `work_completed` → `project_completed`/`bridge_repaired` →
`task_completed` → next `task_assigned`. Project selection chains
`travel_started` (or blocked useful decision) → `project_demand` →
`project_selected` → `task_assigned` when the demand threshold is reached. Player commands set `actorId: "player"` and
`commandId` when supplied. `commitment:*` IDs are deterministic sequential.

## Constants

`VILLAGE_FIXED_STEP_SECONDS = 0.02`, `VILLAGE_EVENT_HISTORY_LIMIT = 64`,
`VILLAGE_IDLE_RECONSIDER_SECONDS = 0.5`,
`VILLAGE_FOOD_ITEM = "food"`, `VILLAGE_MATERIALS_ITEM = "materials"`,
`DEFAULT_VILLAGE_CONFIG` (includes `handoffSeconds = 0.5`),
`DEFAULT_GARDEN_RULE`, `DEFAULT_FISHING_RULE`,
`DEFAULT_STORE_RULE`, `createProduceRule`, `createStoreRule`,
`createProjectRule`, `createRepairEdgeRule`.
