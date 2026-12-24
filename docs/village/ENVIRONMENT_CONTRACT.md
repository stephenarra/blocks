# Village environment, placement, and completion contract

Design contract for the live `/village` village environment. The ownership
rules below are what the runtime enforces today; implementation must keep this
contract and reuse the one walkability/resolution path. The contract builds on
[`FOUNDATION.md`](FOUNDATION.md) and is intentionally
small: explicit place data, one shared place resolver, one simulation
environment boundary, and one completion path. It is not a plugin system and
does not add weather, tide, or other live factors by default.

“Environment” here means the editable physical place and any explicit live
factors that affect village rules. `VillagePlaceBackdrop` in
`villageEnvironment.ts` stores presentation dressing copied onto the place at
materialization; those facts are not simulation input and must not be
consulted by the village compiler.

## 1. Why the bridge looks and orients differently today

This section records the retired dual-authority diagnosis that the live place
resolver replaced. Live bridges now come from explicit placements with stored
endpoints, variant and status.

The difference between re-adding a bridge at its old cell and placing a bridge
over fresh water was produced by five separate sources of truth:

| Source | Retired mechanism | Visible result |
| --- | --- | --- |
| Hidden, cell-keyed style | Retired design: `mapRegistry.ts` mapped `world.preset` to authored facts and `resolve.ts` inferred rope cells. Live places materialize explicit typed placements once; style comes from each bridge placement variant. | A bridge at an authored cell is a rope bridge; the same bridge placed on any fresh water cell is a stone/generic bridge. Style comes from the cell's starter history, not from what was placed. |
| Two bridge render paths | `buildings.ts` skipped bridge buildings with `rope: true`; `cliffsideFeatures.ts` built those from authored `from`/`to` metadata. Non-rope bridges went through `buildings.ts` `buildBridge`. | Re-adding at the original cell redrew the authored rope asset. Fresh placement used the generic bridge builder. |
| Orientation from an unrelated heuristic | `resolve.ts` pass 5 oriented every building toward the nearest water or path cell. `buildings.ts` then set `rotationY = Math.PI / 2 - building.facing`. `buildBridge` spanned along local Z. | For a bridge over a channel, the nearest water was often along the channel, not the walkable pair across it. The generic span could be rotated parallel to the water instead of across it. The rope path instead used authored `from`/`to` (or guessed an axis in `cliffsideFeatures.ts`). |
| Separate graph endpoints | The village compiler used `VillageBridgeRecord.from`/`to` when present, or core's `chooseBridgeEndpointCells` neighbor/opposite-pair heuristic. Rendering used authored environment metadata or `building.facing`. | The graph edge and the drawn span could disagree. Core work/repair could use one pair while the mesh pointed along another. |
| Primary election and retained record | `runtime.ts` persisted `primaryBridgeCell`; `place.ts` elected that cell first, then a record, then `choosePrimaryBridgeCell(plan)` by distance to store/garden/docks. `world.place` auto-reopened an existing stopped record. Only the elected cell was compiled into the village graph. | Re-adding at the original cell restored the old identity and village edge. Fresh water had no record and, in the running runtime, the locked primary cell remained the old cell, so the new bridge could be visual-only: no graph edge and no repair site. Even an unlimited compile only chose one crossing by a distance heuristic. |

Two further duplications kept that mismatch alive:

- Open/damaged state existed in the bridge record, the water-cell height stack,
  the compiled layout, `replace_graph`'s optional `bridgeStates`, the core
  edge's `passable` flag, and `replace_graph`'s “preserve a repaired crossing”
  exception. `runtime.ts` `projectSimulationToPlace` polled passable
  edges after stepping and called `world.realizeBridgeOpen`; `repair_bridge`
  was a second, instantaneous repair path in core.
- `place.ts` read `resolveVillageEnvironment(state)` for work anchors
  as well as rope cells. The village save stored `primaryBridgeCell` and an
  edit log, while the plan and hidden preset facts were expected to regenerate
  the rest. The authoring truth was therefore split between the edited place
  and starter lookup tables.

These were not mesh defects. They were caused by inferring identity, endpoints,
orientation, and open state in several layers.

## 2. Target ownership

| Layer | Owns | Must not own |
| --- | --- | --- |
| Content and starter data | Placement definitions (for example rope/stone bridge definitions and visual asset keys), typed rule defaults, and starter place data. | Live eligibility, work outcomes, or runtime branching by preset id. |
| Editable environment (authority) | Terrain/water kinds, elevations, block heights, trees, stairs, explicit placements, placement status, and a monotonic revision. Persisted as a snapshot. | Simulation tasks, claims, routes, or presentation-only choices. |
| Shared place resolution | One pure resolution from the editable environment to validated placements, bridge geometry (`endpoints`, `yaw`, `visualAssetId`), site anchors, and the canonical `VillageLayout`. | A second source of orientation, style, passability, or placements. |
| Simulation (`packages/core/.../sim`) | Residents, tasks, commitments, cargo, work, deterministic clock, topology reconciliation, events, and pending completion effects. Consumes an environment snapshot/delta of layout and typed rules only. | Preset ids, asset ids, grid coordinates, starter data, DOM/Three.js, or place mutation. |
| Runtime / headless host | Owns the fixed-step boundary, turns edits into environment deltas, drains completions, applies them to the editable environment idempotently, and persists/replays. | Deciding eligibility, work results, or silently repairing edges. |
| Observation and presentation | Reads the shared resolved placements and core observations; draws each bridge from its resolved asset, span, and yaw. | Recomputing orientation, choosing rope versus stone, or changing open state. |

A starter preset is used only when creating a new game. It materializes
explicit terrain and placements into the editable environment. After that,
compilation, editing, rendering, and save/reload never call
`resolveVillageEnvironment(state)` or inspect `world.preset`.

## 3. Editable environment and placement contract

### 3.1 Authoritative place state

Extend the editable place with explicit placement instances and a revision
(for example `VillagePlace`, or an extension of the existing world
state shared with the active land/water work). Bridge decks may still be
materialized in height data for rendering, but they are derived from open
placements, not evidence that a bridge exists.

```ts
interface GridCell {
  x: number;
  z: number;
}

interface BridgePlacement {
  id: string;                              // durable, unique placement identity
  kind: "bridge";
  cells: readonly GridCell[];              // deck cells; one cell in the current engine
  endpoints: readonly [GridCell, GridCell]; // required, explicit bank cells
  variant: "rope" | "stone";               // selects a placement definition
  status: "open" | "damaged";
}
```

- `endpoints` are stored when the player or starter creates the bridge. They
  are never guessed at compile or render time.
- Style is stored as a placement property (or resolved through its placement
  definition). It is never looked up by cell coordinates.
- Demolition removes the placement; undo restores it. There is no retained
  “demolished primary” cell that controls later edits.
- `revision` increments on each committed environment edit or applied
  completion. The saved environment is the snapshot at that revision.

Other structures (gardens, docks, stores, homes) remain pure outputs of the
current place's terrain, resolved buildings, and explicit authored placements.
Any authored placement or approach that the village needs must be
materialized in the place at new-game creation. `workAnchors` from the map
preset, and hidden authored rope-cell lists, are not compiler inputs.

A bridge exists because a placement exists, not because a water cell has
height. Generic block stacking and terrain painting must not create, open,
damage, or delete a bridge placement. The editor invokes explicit placement
actions: create, damage, demolish, and undo/redo. If village shares the
land/water resolver being restored by the other runner, it must use that one
walkability result rather than introduce another passability table.

### 3.2 Placement definitions and shared resolution

A placement definition is content data for a concrete kind/variant. For the
bridge slice it selects the visual asset/builder and default repair rule
fields; core never sees the variant or asset key:

```ts
interface BridgeDefinition {
  variant: "rope" | "stone";
  visualAssetId: string;       // web presentation key, not a core input
  defaultWorkSeconds: number;
  defaultInputs: Cargo;
}
```

One pure web-side resolver, `resolveVillageEnvironment(place)`, produces the
shared result consumed by both the compiler and presentation:

```ts
interface ResolvedBridgePlacement {
  placementId: string;
  cells: readonly GridCell[];
  endpointCells: readonly [GridCell, GridCell]; // canonical order
  endpointNodeIds: readonly [string, string];
  edgeId: string;                               // edge:<placementId>
  variant: "rope" | "stone";
  visualAssetId: string;
  yaw: number;                                  // from canonical endpoints
  span: number;
  status: "open" | "damaged";
  repairSite?: VillageSiteDefinition;         // bridge edge at this node pair
}

interface ResolvedVillageEnvironment {
  revision: number;
  fingerprint: string;                          // canonical layout + factors
  placements: readonly ResolvedPlacement[];
  bridges: readonly ResolvedBridgePlacement[];
  layout: VillageLayout;                      // opaque node IDs + typed sites
  factors: VillageEnvironmentFactors;
  errors: readonly PlacementError[];            // invalid placements, never silent drops
}
```

Resolution rules:

1. Validate both endpoints as distinct walkable cells connected by the span
   (opposite walkable neighbors for a one-cell bridge), using the shared
   land/water/building-footprint walkability result. Reject before commit and
   report a placement error; do not substitute another pair.
2. Canonicalize endpoint order by stable node/placement identity. Build the
   graph edge and repair site from those node IDs. Use a stable site/edge
   identity derived from the placement ID, not from a cell string.
3. Compute `yaw` once from the canonical endpoint direction
   (`atan2(dx, dz)` for the renderer's local +Z span convention). The graph
   edge and the mesh both consume this resolved placement. `resolve.ts`'s
   nearest-water/path facing and authored `ropeBridges` metadata are not used
   for bridges.
4. Include every valid bridge placement in the graph. A damaged bridge stays
   represented by a closed edge and repair site; an open one is passable.
   Multiple bridges are ordinary. Invalid endpoints leave the placement
   visible as an error in the resolved place but cannot create a graph edge.
5. Starters such as Cliffside Harbor and Harbor Bend create explicit
   placements from their authored bridge specs; any starter creating a bridge,
   including the classic starter hamlet, does the same. A fresh bridge
   placement uses the same resolver and the same definition table as a re-added
   one.

The editor preview calls the same resolver for the candidate endpoints/style,
so the committed placement, the graph, and the rendered geometry match.

## 4. Environment snapshots and deltas to simulation

Core receives one explicit environment input, whether it was built from a
place or supplied by a headless/arbitrary caller:

```ts
interface VillageEnvironmentSnapshot {
  revision: number;
  layout: VillageLayout;              // graph of opaque node IDs + typed sites
  factors: VillageEnvironmentFactors; // closed type; empty until a factor is added
}

interface VillageEnvironmentDelta {
  baseRevision: number;
  revision: number;
  causeId: string | null;               // edit command or completion id
  commandId?: string;
  layout?: VillageLayout;             // full canonical replacement on structural change
  factorChanges?: Partial<VillageEnvironmentFactors>; // only on value change
  appliedCompletionIds?: readonly string[];
}

interface VillageCompletion {
  id: string;                           // deterministic completion:<eventId>
  kind: "bridge_open";
  siteId: string;
  edgeId: string;
  causeEventId: string;
  tick: number;
  elapsedSeconds: number;
}
```

`createVillageSimState` initializes from a snapshot. A new core command,
`apply_environment`, accepts one delta at a step boundary. It replaces
`replace_graph` (and its `bridgeStates` field) and `repair_bridge` in the
village path. A structural delta carries the full canonical layout rather
than edge patches, so the resolver remains the only author of topology and
sites. A delta with the same revision/fingerprint is a no-op; a stale
`baseRevision` is rejected before it can alter state.

Core reconciliation is unchanged in spirit but loses the special cases:

- Preserve resident positions, progress, claims, and commitments only when
  the site identity, typed rule, and endpoint node IDs are unchanged.
- Cancel/release tasks and claims invalidated by the new snapshot. Cargo that
  disappears with a removed store is recorded in `lost`; it is never silently
  recreated.
- Open/damaged status is authoritative from the environment layout. Delete
  the “preserve a repaired crossing when `bridgeStates` is absent” exception:
  a place completion will update the authoritative environment instead.
- `graphVersion` and causal events change only when the accepted environment
  actually changes topology/sites/factors.

### Environment evolution boundary

No live environment factor is added in the bridge slice:
`VillageEnvironmentFactors` starts empty and no environment stepper runs.
Place edits and completion application are the only revision sources.

If a later paired experiment needs a live factor (for example a named water
level), add that one typed field plus a pure fixed-step function on the same
0.02 s clock. Live factor values then have one owner: that deterministic
environment state/reducer on the runtime side (persisted with the save), not
editable place terrain and not presentation. The shared resolver combines
place terrain with factor values into the snapshot/delta; no other layer
mutates either input. The runtime steps the environment at a tick boundary,
produces a delta only when a value changed, and applies it before the next
simulation step. A factor that changes walkability also produces a newly
resolved layout in the same delta. Do not add a generic factor registry, a
plugin hook, or unused season/tide/weather state. The renderer never advances
environment state, and core never reads renderer or legacy season/tide state
implicitly.

## 5. Completion feedback without a cycle

Completion is an outcome reported by the simulation and applied once to the
editable environment; it is not a second instruction that re-enters core.

1. Core finishes repair work, emits `work_completed` and `bridge_repaired`, and
   enqueues one `VillageCompletion` (keyed by the deterministic event ID) in
   its pending-completion list. `observeVillageSim` exposes pending completions.
2. At the next step boundary, the runtime drains pending completions and maps
   the stable repair `edgeId` to the resolved placement it previously sent.
   It calls one idempotent place operation that marks the placement `open` and
   materializes any derived deck height. The place records the applied
   completion ID and bumps `revision` with `causeId = completion.id`.
3. If that changed the place, the runtime resolves the new environment and
   sends one delta whose `appliedCompletionIds` contains the completion ID.
   Core removes that effect from pending work. Because the same snapshot
   already has the edge open, reconciliation cannot emit another repair or
   completion. If the environment was already open, the ad hoc acknowledgement
   still consumes the completion once; no additional state change is needed.
4. If a crash or reload occurs between core completion and place application,
   deterministic replay produces the same completion ID. The place's applied
   IDs make application idempotent; no second work credit, cargo deduction, or
   repair event occurs.

At a tick boundary, the order is fixed: drain completions emitted by the
previous step, then apply queued player edits, then resolve/dispatch any
resulting environment delta, then step. Thus a player edit recorded after a
completion wins in that order, and no edge is scanned or polled in between.

Delete the polling path (`projectSimulationToPlace`, scanning for newly
passable edges and calling `world.realizeBridgeOpen`) and the implicit bridge
transitions in generic place/erase/terrain operations. Completion application
is the only simulation-to-place write for a bridge repair.

## 6. Arbitrary graph and site inputs

Core takes `VillageEnvironmentSnapshot` directly. Node IDs are opaque
strings; edges and sites only have to pass `normalizeVillageLayout`
references and typed-rule validation. A caller can build a snapshot from
`deriveVillageLayout(place)` or supply an arbitrary graph/site layout with
no grid, terrain, preset, asset id, or `cell:x,z` naming. The place compiler is
an optional adapter, not a prerequisite for the simulation.

A headless fixture with non-grid node IDs, multiple stores/producers, a bridge
edge, and explicit rules must run the same resident, commitment, repair, and
completion paths. The web editor stays grid-based; arbitrary graphs are a core
and harness capability, not a new UI mode or a layout-kind flag.

## 7. Resident decision information policy seam

Decision code currently queries global `state` directly (`findBestStore`,
`selectWorkSite`, output-need checks, and similar helpers), which makes
shared settlement knowledge implicit. Introduce one pure information view and
a closed policy id:

```ts
type VillageInformationPolicyId = "shared" | "local";

interface VillageDecisionInformation {
  resident: { id: string; nodeId: string; homeNodeId: string; carried: Cargo; hunger: number; capacity: number };
  graph: VillageGraph;                 // open edges visible under the policy
  route(from: string, to: string): VillageRoute | null;
  sites: readonly KnownSite[];           // definitions/status visible under the policy
  stores: readonly KnownStore[];         // only policy-visible availability
  targetStock: Cargo;
  policyId: VillageInformationPolicyId;
}
```

Resident choice helpers receive only this information, never `VillageSimState`
or a policy callback that can inspect hidden state. The policy is resolved by
id from a closed table, stored on simulation state/config, included in
observation and replay comparability inputs, and applied on the deterministic
cadence/wakeup already used by the stepper.

- `shared` is the explicit extraction of today's settlement-wide information
  (all reachable sites, store availability, and worker state). It is the
  initial default so the seam can be cut over with a parity test.
- `local` is the policy for a paired local-versus-shared experiment.
  It may only use facts at the resident's current position and explicitly
  remembered/observed facts added by that experiment; it must not read remote
  store stock, commitments, or hidden worker state. Its visibility radius and
  memory rules are defined with the first experiment that needs them, not
  pre-built now. Missing information is represented as unknown/unavailable,
  never as an apparently observed zero.

## 8. Content, actor, and technology boundaries

- **Content** supplies placement definitions, rule defaults, labels, and
  starter data. It compiles into placements and typed rules. It does not choose
  work, mutate cargo, or branch the core engine by preset, variant, or asset.
- **Actors** are residents with needs, tasks, travel, cargo, commitments, and
  work. Only an actor completing work emits repair/production outcomes and
  completion effects. A content definition or environment edit never completes
  work on an actor's behalf.
- **Technology** is an explicit adopted capability or modifier. It is not
  built in by default. If added by a proven experiment, it enters as recorded
  simulation state/action and changes typed rule parameters, capacity, or
  available actions without asset/preset branches in core. A bridge visual variant is
  content; a cart is only a higher `capacity` unless a separate experiment
  gives it physical identity, and a repair technique is a rule modifier, not a
  hidden renderer flag.

## 9. Causal harness and live gates

Extend the existing `VillageHarness` rather than adding a parallel
event system:

- Record accepted/rejected environment deltas (base/next revision,
  fingerprint, cause, changed bridge/site identities), completion emit/apply/
  acknowledgement, and the information policy id. Extend paired-run
  comparability inputs with the initial snapshot and policy.
- Keep environment/completion effects separate from resident decision, travel,
  work, delivery, and stock metrics. Preserve missing-versus-zero reporting and
  the rule that available paths are separate from observed journeys.
- Add a headless host test that runs the real resolve → delta → step →
  completion → apply → delta loop with no renderer. It must prove exact event
  chains, one completion application, replay/reload idempotence, and no cycle.
- Add a paired bridge scenario: same seed, initial environment, and clock;
  treatment damages one bridge by a recorded edit. Assert the observed chain
  (environment change, route invalidation/rerouting, canceled work, repair
  assignment/travel/work, one completion, applied snapshot, restored travel),
  and compare work/delivery/store windows separately from available paths.
- Add arbitrary-layout and shared-policy parity tests. Local-policy tests are
  added only with the local visibility experiment and must show which facts
  were available.

The `/village` default now uses this village path. Keep these gates as the
regression bar for any edit/completion/runtime change:

1. **Visual gate:** HUD hidden at 1× on phone and desktop. A bridge placed over
   fresh water with the same definition and endpoints as a re-added bridge at
   its old cell draws the same asset family, span, and orientation; the span
   lands on both walkable banks. Damage/repair removes and restores that same
   bridge read. Automated yaw/asset assertions certify geometry only; a live
   visual check is still required.
2. **Editor gate:** Bridge preview/commit uses explicit endpoints and chosen
   style; invalid endpoints are rejected with a reason; undo/redo restores the
   same placement; multiple bridges work; no primary election or hidden
   authored cell changes the result.
3. **Save gate:** New saves persist the authoritative place, placements,
   revision, and applied completion IDs. Reload/replay reproduces the exact
   resolved layout and applies a pending completion once. Older v1 saves are
   not read or migrated; the runtime has no fallback to primary-election or
   starter rope facts.

These gates and the hermetic checks (`npm run check:village`, `npm run check`,
plus the targeted village unit/harness tests) must stay green.

## 10. Implementation boundaries and removed dual authorities

The bridge implementation established the contract without expanding to all
site types or any live factors:

1. **Shared placement resolution (web):** explicit `BridgePlacement` shape,
   bridge definition table, validator, and `resolveVillageEnvironment` bridge
   output with yaw/asset/node IDs. Pure tests cover same-cell re-add versus
   fresh-water placement, invalid endpoints, canonical orientation, and starter
   materialization.
2. **Editable authority and editor:** materialize bridge placements in starter
   data; commit/inspect/damage/demolish/undo through village runtime actions;
   persist placements and revision. Bridge creation/open/damage inference is
   removed from generic place/terrain paths and primary election is gone.
3. **Shared compile and render:** resolve all bridge placements and repair
   sites; bridge rendering uses placement-driven asset and yaw; the village
   compiler does not read preset environment/work-anchor facts.
4. **Environment boundary and completion:** core uses
   snapshot/delta/`apply_environment` and pending completions; the runtime
   compiles once per revision, dispatches at step boundaries, drains and
   applies completions idempotently, and acknowledges them with the next delta.
5. **Seams and evidence:** shared information policy, arbitrary-layout fixture,
   harness trace fields, and headless completion loop tests.

Explicit deletions (no shim that keeps both authorities alive):

- `resolveVillageEnvironment(state)` calls from `place.ts`; authored
  `ropeBridges`/`ropeBridgeCellKeys`/`findRopeBridgeAt` use for bridge
  compile and rendering; village compiler `workAnchors` dependency. (Live
  code now uses the single area registry in `layouts.ts` and stored place
  backdrop; `mapRegistry.ts` is deleted.)
- `choosePrimaryBridgeCell`, `resolveElectedBridgeCell`, record-based bridge
  election, `primaryBridgeCell` in compile results/saves/runtime/scene
  projection, and `registerCompiledPrimaryBridge`.
- `ResolvedBuilding.rope` / `PathCell.rope` bridge inference from cell keys;
  bridge use of pass-5 nearest-water/path facing; `cliffsideFeatures.ts`
  authored rope-bridge selection and axis guessing.
- Core `replace_graph` `bridgeStates`, the repair-preservation exception,
  `repair_bridge`, and optional bridge endpoint guessing in the place compiler;
  `VillagePlaceStructure.endpoints` is required for a bridge.
- Runtime `knownBridges`/`refreshKnownBridges`, `syncCompiled` bridge-state
  extraction, `projectSimulationToPlace`, and implicit bridge transitions in
  `world.place`/`erase`/bridge-realization paths.
- Old v1 save `primaryBridgeCell` as a live authority, and old
  tests/assertions that make primary election or raw cell rope flags part of
  the contract.
