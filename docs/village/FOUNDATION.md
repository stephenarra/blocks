# Village simulation foundation

The village simulation should make ordinary village life worth watching at 1×
and let a player change its course through edits they can understand. Look for
both readable actions by particular residents and durable changes in where the
village works, what it moves, and what it builds.

`/village` is this simulation. The editable-environment, explicit-placement,
and completion-feedback contract for the live village path is in
[ENVIRONMENT_CONTRACT.md](ENVIRONMENT_CONTRACT.md).

## First principles

Start with what the player can do and see. They change a place and watch
recognizable inhabitants pursue purposes of their own. The scene should give
them enough evidence to form a prediction, and the outcome should sometimes
surprise them in a way they can explain afterward.

Keep only the rules needed to produce that experience:

- **Space creates choices.** Something needs a location when distance, access,
  visibility or competition for room changes what can happen. Require the trip
  when it supplies that consequence. Show the nearest genuine response while
  the longer consequences unfold.
- **State gives visible actions consequences.** Model a quantity or individual
  object when owning, moving, spending or losing it changes an outcome a player
  can see. A basket can be the visual expression of a load. A shared cart earns
  an identity if the choice to fetch, use or leave it changes later work.
- **Residents need reasons.** The smallest useful motivation is something that
  changes a repeated decision and can be inferred from the result. A work pause
  can come from satisfied demand, personal need or a blocked opportunity. A
  home trip is warranted if it expresses a real use of that place. Compare it
  with other valid responses before making it a universal routine.
- **The player needs a dependable edit.** Intent and effect should be legible
  at the time of placement. Separate prebuilt pieces, commissioned work and
  autonomous construction as hypotheses about what players enjoy controlling.
  Keep the physical rules consistent across any modes we retain.
- **A settlement changes through repeated local consequences.** Look for work
  moving to a different shore, use concentrating along a route, or a project
  becoming worthwhile. A rule that adds activity without changing a visible
  choice or the evolving place needs further evidence before it earns a layer.

The fixed step, grid, graph, shared stores, hunger, housing, and current
catalog are implementation choices. Keep them where they help the experience
and the code. Reuse the existing replay tools to compare alternatives with the
same initial conditions. For each new rule, write down the simplest plausible
alternative, the visible difference we expect, and the result that would make
us remove it. Ship a small readable loop before committing to a larger model.

## Ownership

| Layer | Owns |
| --- | --- |
| Editable place | Structure identity, terrain, authored sites, and ordered edit commands. |
| Gameplay layout | Traversable connections, work locations, and stable IDs derived from place data. |
| Simulation | Needs, task choices, travel, exclusive claims, cargo, work progress, and consequential changes. |
| Runtime | Fixed clock, command ordering, persistence and replay, and projection of simulation changes back to the editable world. |
| Observation | Read-only snapshots and causal events suitable for live inspection and experiments. |
| Presentation | Camera, sound, poses, interpolation, and props that communicate authoritative state. |

An edit should reach the simulation through one runtime command path. A route
and its rendered crossing must agree. An autonomous repair must survive an
unrelated map edit and reload. Reserve goods before a competing task can claim
them and transfer them once. Count completion and delivery separately.

## Time and space

A resident can react immediately to information available where they are. A
physical action requires arrival, and a delivery requires another journey.
Work near an obstruction can show the player that an edit mattered while the
settlement takes longer to adapt. Tune the distances between recurring work
and delivery sites, local availability of work, ability to batch trips, and
parallel activity before changing walking speed.

Use one deterministic simulation clock. Step travel and active work on that
clock. Reconsider decisions on a deterministic cadence or when relevant inputs
change. Render interpolated movement. A scheduled wakeup can skip redundant
evaluation and still require the same journey and completion conditions.
Headless runs can execute faster than wall time while simulating the same
sequence.

## Core extension contracts

Treat the environment and residents as separate domain owners on one clock.
The environment validates terrain, footprints, access and place changes. The
resident simulation consumes a spatial description and owns needs, inventories,
claims, movement and work. The runtime orders commands and persists accepted
changes. Rendering reads the same identities and positions as the simulation.

| Contract | Rule for extensions |
| --- | --- |
| Place and access | Use a stable place ID, a footprint, and interaction points. A walkable approach can have a separate occupied work position. When routes differ in movement cost, evaluate travel time. |
| Resource and inventory | A good has a source and a physical holder. A claim grants access without transferring goods. Transfer, consumption, production and loss have explicit causes. |
| Action | Actor, target, prerequisites, duration and consequence are inspectable. If the purpose or inputs disappear, release claims and reconsider. Work and handoffs require arrival. |
| Motivation and knowledge | Needs and commitments rank feasible actions. Knowledge limits which opportunities residents consider. Changing how information is shared should leave execution rules intact. |
| Project | A proposed change uses the environment's placement rules, real material and work. Completion returns an environment command, and a blocked site accounts for material already delivered. |

These contracts guide the implementation sequence below. They do not require
an abstract component framework. Introduce a typed rule when a second concrete
use reveals shared semantics, and keep spatial and economic invariants in the
domain that enforces them.

1. **Explicit placement.** Start with Cottage, Garden, Store and Crossing.
   A placement preview and the committed edit share validation. Occupied ground
   must be cleared first. Adjacent edits preserve a structure's identity.
2. **Ordinary life.** Trace a whole journey from gathering to handoff and back
   to work or rest. Give work, transit, resting and waiting distinct meanings.
   Waiting at an entrance needs a real service or claim. An invalid delivery
   ends when its load disappears. Test untouched runs in both layouts.
3. **Useful projects.** Use repair to establish the project lifecycle. Compare
   environments that give residents a recurring reason to build a new crossing
   with environments where the same investment offers little benefit. Track
   where materials travel, who does the work, and how later routes change.
4. **Composition.** Use a road experiment to test route cost without adding a
   resident task type. Test familiarity through actual encounters and visible
   choices about where to spend a break before considering more social state.

For each phase, keep a short replay with the seed, layout, tick window,
subject, decision reason and outcome. Use HUD-hidden clips at 1× to check
whether viewers can explain the action and its cause. Record when viewers elect
to keep watching or intervene and what they hope to see next. Compare sustained
changes over matched early and late windows. Keep these observations separate
from activity counts and frame timing.

### Fast debugging loop

Start a fresh headless run of the same runtime used by the live village. Use
the seed, layout, actor ID and tick range from the report. For example:

```bash
npm run --silent village:trace -- --layout harbor-bend --seed 42 --from 880 --to 1100 --actor resident-gale
```

The command emits JSON with matching events and the final scene-facing resident
state. Omit `--actor` to see competing claims and related world events.
Widen the interval if a cause ID points to an event outside the capture. At
the current 50 Hz, multiply simulated seconds by 50 to locate a tick window.

Hand off the command, first divergent event, and expected visible result.
Check the smallest relevant domain test first. Open a live capture when the
question depends on a pose, occlusion, camera or input. Run the full checks on
the integrated change.

## Resident agency

See [An evolving village](ECOSYSTEM.md) for the
community-project, infrastructure and population contracts.

A resident has agency when the same need can lead to different feasible choices
as the world changes. The first milestone is a resident encountering a recurring
problem, trying an immediate response, and changing their routine or contributing
to a lasting improvement if the problem persists.

Keep the decision boundary small:

| Layer | Responsibility |
| --- | --- |
| World facts | Report reachable locations, stock, access, active commitments and valid project opportunities. |
| Resident observation | Expose evidence the resident can use. Start with their own journeys, outcomes and failed attempts. Keep any shared knowledge explicit. |
| Decision | Compare a few feasible actions against the same purpose. Account for travel, waiting, materials and existing commitments. Return an intent and its reason. |
| Execution | Validate intent against current world facts. Claim what is needed, move, transfer goods or do work, then commit the result. Release claims when prerequisites fail. |
| Presentation | Show the real participants, object, destination, progress and consequence. Read the intent and result without selecting either. |

Use one decision path with a bounded set of typed intents. A new motivation
changes which actions are worth considering. It uses the same movement,
resource and placement rules. A new place adds an affordance or opportunity
that existing decisions can consider. A new presentation cue reads the
observation. Add a new execution primitive when the outcome has genuinely new
world semantics.

### First agency experiment

1. Compare solo delivery with a feasible handoff during ordinary food work.
   Both residents must have a reason to participate. Count the time to meet,
   transfer and finish the trip. Release both claims if the meeting becomes
   infeasible. A closer store or unavailable partner should change the choice.
2. Track recurring delivery burden using actual outcomes. Start with one bounded
   observation per meaningful trip or failed attempt and expire stale evidence.
   Report who observed the burden and what changed their next decision.
3. Test a small nearby storage project as a durable response to persistent
   burden. Compare feasible sites and reuse placement, cargo, work and
   completion. If a handoff already solves the problem, or a store is already
   near enough, the project should stay unstarted.
4. Run two untouched layouts and an intervention that removes the burden.
   Check whether residents switch routines, whether the completed project
   reduces later hauling, and whether the village stops investing once the
   problem is solved. Record resource balance and replay through reload.

Keep the first experiment with the existing resident cohort. Compare stages
before adding more motives or ways to share knowledge. Review one continuous
HUD-hidden clip from each layout at 1×. Look for a visible change in who works
together, where goods move and what the village does afterward.

## Authoring a change

1. Name the player-visible cause, the resident decision it changes, the
   consequence, and how the village recovers or adapts.
2. Express it with existing site, need, route, cargo, commitment, or work rules
   when those suffice. Add a typed primitive only when its behavior is distinct.
3. Run a same-seed control and treatment on the same fixed clock and initial
   place. Record the edit, decision, departure, arrival, work, delivery, and
   later settlement effect as separate timestamps. Report missing events
   explicitly. Compare routes, site activity, and store stock over matched
   windows, including what happened while the player did nothing.
4. Capture representative HUD-hidden gameplay at 1×, including ordinary
   periods. Ask viewers what changed, why, and what happened next. Track the
   share who can explain the chain. Visibility, identity continuity, and
   activity counts are diagnostic evidence.
5. Check invariants appropriate to the change, including reachable work,
   exclusive claims, cargo conservation, and replay agreement through edits
   and reload. Use exact time assertions for explicit mechanics contracts.

## Paired evidence contract (no composite score)

Every paired run compares the same seed and initial layout on one fixed clock:
the control branch is untouched; the treatment branch differs only through its
recorded edit/command schedule. Reports keep these metric families separate
and never combine them into one score:

1. **Subject framing at 1× with the HUD hidden.** Track one actual resident
   through captures and report subject visibility (clear, occluded, off-camera,
   hidden, unknown, missing), identity continuity across the action chain,
   action framing for the tracked action captures, and consequence framing for
   the visible state changes. Automated projection/raycast checks certify
   geometry only; they do not certify readability, recognition or
   comprehension.
2. **Emergent adaptation from actual events.** Report actual
   `route_invalidated`, `route_changed`, `task_canceled`, travel, work and
   delivery events plus route-length observations and work-site/delivery-site
   shares. Keep **available path** separate from **actual journeys**: graph
   connectivity or a legal alternate route (for example Harbor Bend's southern
   land crossing after its rope bridge is damaged) is reported separately from
   observed `travel_started`/`travel_arrived`/`route_changed` events and
   completed work/deliveries. An available detour is not proof that residents
   took it; a detour or recovery is reported only when it appears in observed
   events or samples. An unobserved event is zero when traces were collected,
   and missing evidence is explicitly unavailable. Never infer success from
   elapsed time or animation.
3. **Durable macro differences in matched windows.** Compare early and late
   windows with identical simulation-time boundaries in both branches: where
   work and deliveries happened (site counts/shares), store stock and ledger
   deltas, and the raw treatment/control differences in those windows. Treat
   stock samples nearest each boundary as sampled evidence with explicit
   tolerance; if a sample is missing, report null with a reason instead of
   zero. This captures recovery or persistent shifts without declaring either
   a success.

**Idle trace churn is excluded.** Repeated `resident_idle` and
`resident_hungry` notices are counted only in an `excludedIdleEvents` field
and never inflate activity, adaptation or macro metrics. Decision, travel,
work and delivery counts stay separate.

**Comparability inputs.** Reports record the seed, stable layout fingerprint
and fixture path, fixed 0.02 s clock, playback duration, sample cadence, window
boundaries, and ordered commands (real public UI map edits, reloads, and any
explicit scenario actions). Two runs are comparable only when those inputs
match. On live proofs the harness derives layout-dependent cells (store,
crossing, unrelated edit cell) from live inspection rather than hardcoding one
layout; a second layout is proven only after its layout contract/fixture is
available and an actual paired capture succeeds.

**Missing vs zero.** A finite number (including `0`) means the metric was
observed. `null` always carries an `unavailableReason`. Shares with a zero
denominator are `null`, not `0`. Keep this distinction in JSON and text output;
never fill missing data with zero or drop failed captures.

**Human comprehension requires viewers.** Automated evidence cannot replace
viewers. Use this short unlabeled clip protocol (`village-unlabeled-clip-v1`):

- Record at least two viewers who have not seen the edit brief, HUD or report.
  Use 1× HUD-hidden gameplay clips with no captions, annotations, cursor
  highlights, teleporting or fast-forward. Keep ordinary work before the edit,
  the real edit/first response, and the consequence or recovery in the clip.
- Ask only: “What changed?”, “Who did something different, and why?”, “What
  happened as a result?”, and “What would you try next?”
- Record answers verbatim. Count a viewer as able to explain the chain only if
  they name the cause, responding resident/action and consequence in order.
  Report the share who can explain the chain separately from automated
  visibility. Fewer than two viewers, missing answers or an unmeasured run is
  unavailable, never success.

**Longer session, reload and frame pacing are separate checks.** Keep the
short live paired proof for cause → action → consequence framing; assess a
longer session and reload separately for deterministic state parity, continued
ordinary activity and storage isolation. Assess desktop and phone frame pacing
on real devices/browser profiles separately (the existing renderer perf harness
reports CPU/GPU frame evidence); neither headless runs nor desktop captures
establish phone pacing. Report unavailable environments explicitly instead of
skipping silently.

Reference commands:

```bash
npm run village:proof-test
npm --workspace=@blocks/core run test:unit -- src/village/sim/__tests__/harness.test.ts
npm run village:proof -- --seed 42 --out .village-proof/village-loop
npm run village:proof -- --seed 42 --layout harbor-bend \
  --fixture fixtures/village/harbor-bend-seed-42.json \
  --unrelated-cell 13,13 --out .village-proof/village-loop-harbor-bend
npm run village:community -- --seed 42 --layout all --json
```

The community experiment compares the central store with two local stores on
the same seed/layout/cohort, records matched early/late windows around a
mid-run public-equivalent bridge edit, and reports walking/waiting (including
helpers), handoffs, work/delivery concentration and response timing separately
with no composite score. See
[COMMUNITY_EXPERIMENT.md](COMMUNITY_EXPERIMENT.md) for the
output semantics, smaller-fixture cost audit and HUD-hidden playtest recipe.

The live proof command is strict by default and requires a dev server and
Playwright; `--allow-skip` is only an explicit opt-out for an unavailable
environment. Second layout contract: Harbor Bend is selected with
`layout=harbor-bend` (`/village?layout=harbor-bend&seed=42`) and
fixture `fixtures/village/harbor-bend-seed-42.json`; its primary
rope bridge is at `(10,12)`, alternate land crossing at `(10,19)`, unrelated
edit cell at `(13,13)`, and save key `blocks.village.v2.harbor-bend`.
Keep its paired proof separate from the seed-42 Cliffside Harbor reference and
report any layout-contract or environment blocker exactly.

## Authored village layouts

The village ships two authored editable places through the same
place/compiler/runtime/scene. Layout identity is durable in
`VillageSaveV2.layout` (an absent `layout` means the default) and resolved by
`apps/web/src/village-engine/layouts.ts`. Core receives no layout id;
its graph, rules and outcomes are derived only from the edited place.

| Layout id | URL | Map preset | Isolated save key | Baseline fixture |
| --- | --- | --- | --- | --- |
| `cliffside-harbor` (default) | `/village?seed=42` | `cliffside-harbor` | `blocks.village.v2` | `fixtures/village/cliffside-harbor-seed-42.json` |
| `harbor-bend` | `/village?layout=harbor-bend&seed=42` | `harbor-bend` | `blocks.village.v2.harbor-bend` | `fixtures/village/harbor-bend-seed-42.json` |

Harbor Bend reuses the same coast, cliffs, waterfall and watercolor assets and
changes the authored place layout:

- **Alternate legal route:** `(10,19)` is meadow instead of water, joining
  `(9,19)` and `(11,19)` across the south as a land detour.
- **Moved crossing:** primary rope bridge at `(10,12)` (`bridge:10,12`),
  endpoints `(9,12)`/`(11,12)`, instead of `(10,15)`.
- **Moved work sites:** garden beds at `(7,6)`, `(8,6)`, `(9,6)`; storehouse
  tower and store site `store:14,9` at `(14,9)`; fishing docks at `(18,13)` and
  `(15,18)`.
- **Expected detour:** at seed 42 the open garden-to-store route from
  `cell:8,6` to `cell:14,9` uses 16 edges via `edge:bridge:10,12`. Damaging
  `(10,12)` closes that edge while the graph stays connected and the route
  grows to 31 edges through `cell:10,19`; produce sites do not report
  route-disconnected waiting, and work/deliveries continue until repair.
  Normal edits, undo/redo, reload/replay and the isolated save slot match the
  default layout's behavior.

## Equipment decision

Equipment is deferred. Use a presentation prop when it simply explains a
resident's current action. The action definition can specify a visible tool
and pose, and the renderer can show and stow the tool with the work phases.
There is no equipment transaction to persist in this case.

Give equipment a simulation identity when its location, scarcity, or reuse
creates a choice that viewers can see. A physical cart would require a way to
acquire it, a real material and labor cost if crafted, exclusive claim and
pickup, a capability while in use, and a location when dropped or returned.
Release the claim on cancellation and define what happens to cargo. Preserve
identity and ownership in saves and make the choice visible. A cart could
reduce repeated trips on long hauls while taking time and materials to obtain.
Start with that tradeoff if it earns a paired experiment. Defer wear and
maintenance until they create a visible consequence of their own.

## Implementation approaches

Keep the current typed reducer and graph while they remain small enough to
profile and understand. Bound the in-state event window and collect full
traces in the harness. Index adjacency when topology changes. Evaluate
discrete-event wakeups for idle work before considering a wholesale event
engine. SimPy documents the approach, and bitECS is an option if profiling
eventually shows dense per-resident data iteration dominates.

- [SimPy process and event concepts](https://simpy.readthedocs.io/en/stable/topical_guides/simpy_basics.html)
- [bitECS data and system model](https://bitecs.dev/docs/introduction)

For a catalog of previous mechanisms and candidate behavior experiments, see [ideas from the previous simulation](archive/worldsim/WORLDSIM_IDEAS.md).
