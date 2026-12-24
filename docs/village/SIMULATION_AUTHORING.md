# Author a simulation people can follow

Start with a sentence a spectator could say with the HUD hidden. “The stream dried up, so the otters took the long path to the well. Now the path is worn smooth.” A single legible choice beats a dozen unrelated effects.

The live `/village` simulation is the village core in [`packages/core/src/village/sim/`](../../packages/core/src/village/sim/) driven by [`runtime.ts`](../../apps/web/src/village-engine/runtime.ts). All causes, resident responses and consequences belong there; presentation only reads the resulting observation. See [FOUNDATION.md](FOUNDATION.md) and [ECOSYSTEM.md](ECOSYSTEM.md) for the design contracts.

## 1. Choose the smallest change

Run one brief from the repository root. Add `--json` for structured output. These are design prompts. Implement and verify the feature before reporting it as playable.

| Request | Brief | First place to look | Question to answer |
| --- | --- | --- | --- |
| Environmental pressure | `npm run village:sim-author -- environment drought` | Village fields/water state in `fields.ts`/`rules.ts`, observation and runtime place deltas | Who feels it first, which route changes, and where does relief arrive? |
| Technology | `npm run village:sim-author -- technology waterwheel` | Village projects, settlement/trades and smart-object rules in `rules.ts`/`settlement.ts`/`smartObjects.ts` | Who discovers it, who copies it, and what does adoption cost? |
| Rule | `npm run village:sim-author -- rule rationing` | Resident decisions, claims, store commitments and cargo transfer in `simulation.ts`/`cargo.ts` | Which familiar choice changes, who is exempt, and what ends the rule? |
| Social dynamic | `npm run village:sim-author -- social reciprocity` | Resident reactions/encounters in `reactions.ts`, `community.ts` and `memory.ts` | Who witnessed the favor, who reciprocates, and how does trust recover? |

For mixed requests, choose the initial cause and link the other effects to it. Winter pigment alone belongs in the style workflow; winter changing food availability belongs here too. Check existing rules before introducing new state.

## 2. Specify the scene before implementing it

Write four beats in the change description or feature test. Give each one a subject, location, trigger, visible change and ending condition. Include one alternative response and one intervention a player can try. This example is a proposal.

| Beat | Drought example | Evidence |
| --- | --- | --- |
| Cause | The waterline recedes around one well. Pale mud appears before residents respond. | Nearby water falls while a distant source stays usable. |
| Response | A carrier turns toward a second well. A tired neighbor waits in shade. | Trace the same residents' targets and motives. Respect what they can perceive. |
| Consequence | Foot traffic draws a curved path. Fewer deliveries reach the original square. | Compare route wear and deliveries against a paired control. |
| Recovery | Water returns, the queue disperses, and the worn path remains. | Observe relief or player intervention, retained history and cleared temporary effects. |

Read the scene at village zoom first. Use silhouette, position, direction, timing and carried objects before adding color. Reserve the strongest motion for the immediate decision. Leave quiet intervals so the next change is noticeable. At 4×, preserve enough of the consequence to catch a missed cause. In dense scenes, combine repeated cues by place and keep unrelated landmarks readable.

## 3. Make the simulation own the outcome

- Work in `packages/core/src/village/sim/` (`simulation.ts`, `rules.ts`, `fields.ts`, `community.ts`, `settlement.ts`, `landHistory.ts`, `emergence.ts`, `smartObjects.ts`, `memory.ts`, `utility.ts`, `reactions.ts`, `cargo.ts`) and, when the change touches place validation or completion semantics, `apps/web/src/village-engine/runtime.ts` / `environment.ts`. Use seeded inputs, bounded memory, explicit caps and end conditions. Keep display time, browser APIs and Three.js outside core. Record why a choice changed in observation events with deterministic IDs and causal `causeId` links. Expose useful evidence through `observeVillageSim` (`packages/core/src/village/sim/simulation.ts`).
- Edits from the player reach core only through the runtime: compile the edited place, dispatch an explicit `apply_environment` delta, step on the fixed 0.02 s clock, and acknowledge typed pending completions idempotently in a later delta. Never add a renderer-side timer, duplicate production pass or direct state mutation.
- Test trigger boundaries, no-op, competing needs, resource conservation where applicable, disappearance of the target and recovery. Check reset and replay. If an action affects saved sessions, teach the village v2 save/replay path and sidecar-free replay how to reproduce it.
- Connect the result to the [visual contract](VISUAL_READ_CONTRACT.md) and the live renderer. Choose one primary cue and one close detail. Reuse lifecycle parts, props, roads and washes. Avoid giving residents knowledge of hidden events through the animation. Remove temporary cues on cancellation, recovery, reset and disposal.

## 4. Compare two runs

Build core after changing exports. Use the village proof surfaces:

```bash
npm run village -- inspect --seed 42 --layout cliffside-harbor --json
npm run village:trace -- --seed 42 --from 0 --to 200
npm run village:ecosystem -- --seed 42 --seconds 180
npm run village:community -- --seed 42 --layout all --json
```

- `inspect` is the current headless snapshot: census, walking residents, homes, sites, stores, cargo ledger, deliveries, placements, pending opportunities/projects and graph summary. Use `--ecosystem 0|1`, `--landscape 0|1` and `--emergent 0|1` to isolate layers.
- `village:trace` shows causal events and final resident/site state for one tick window, with `--actor` and `--landscape`/`--ecosystem` options. At the 50 Hz fixed step, multiply simulation seconds by 50 to locate a tick window.
- `village:ecosystem` runs a paired same-seed/same-layout control and treatment on the same fixed clock. Add `--place <kind> --cell <x,z> --at <seconds>` to apply one real validated placement edit in the treatment branch, `--landscape` to keep the land-history layer enabled on both branches, and `--fill-inlet --cell <x,z>` for an irrigation intervention. Repeat with another seed or layout.
- `village:community` compares a central store with two local stores across layouts with a mid-run bridge edit, keeping metric families separate and never combining them into a composite score.

Paired experiments must use the same seed, layout, active layers, fixed clock and initial place. The treatment differs only through a recorded edit/action schedule applied through the runtime. A setup that seeds knowledge or opens a site isolates the downstream effect; test natural discovery and adaptation separately. Test a no-op control and at least one specific, expected response. Check the intended resident or location before attributing a later divergence to the feature.

Reports keep event families separate: subject framing, emergent adaptation (actual route changes/canceled tasks/travel/work/deliveries), and matched early/late macro differences. An available alternate route is not proof residents used it; an unobserved event is zero, while missing evidence is `null` with a reason. Idle/hunger churn is excluded from activity totals and counted separately. Do not infer success from elapsed time or animation.

## 5. Reuse the foundation for work, sites and physical props

Keep new simulations small by reusing the village foundation.

- **A workplace draws from the village population.** Give residents a reason to choose the job, a reachable destination and a reason to leave. Use the same resident ID for travel, work and return to ordinary life. An animation may time a grip or release; only core can transfer goods.
- **Separate staffing, task selection and movement.** The resident chooses a workplace, then the site chooses an eligible task. Advance physical progress only while staffed. Store progress on the site and practice on the resident; an unstaffed site never banks missed time. A replacement can finish a half-built project without inheriting the previous worker's experience.
- **Prove that a job needs people.** Compare the same seed with and without reachable labor. Check site `workerId`/`workerIds`, progress, deliveries and pending opportunities in inspect, interrupt access through a real place edit, then restore it. Verify no resident appears twice, no delivery is paid twice and a replacement can take over without inheriting another body's pose.
- **Core outcomes stay modular and coordinate-free.** Site rules are data (`produce`, `store`, `project`, `repair_edge`) registered on environment sites; residents, claims, cargo, commitments and work all flow through `simulation.ts` / `rules.ts` / `community.ts` / `cargo.ts`. Core never stores map ids, coordinates or asset ids.
- **Layout adapters own coordinates and spatial eligibility.** Grid cells, anchors, bridge geometry, routes, channels and approaches live in `environment.ts`, `place.ts`, `placements.ts`, `resolve.ts`, `placeLayout.ts`, `workSiteLayout.ts` and `nav.ts`. The runtime compiles one explicit environment snapshot/delta from the edited place and feeds it into core through `apply_environment`; the delta layout is authoritative and recorded for deterministic replay. Never mutate core from layout.
- **Work cancellation never banks missed production.** A suspended or unreachable site freezes phase and work counters; a severed route cancels tasks and releases commitments through the shared path. On restore, progress resumes from the saved phase without retroactive credit. Missing sites release physical cargo to the explicit `lost` ledger; changed or removed sites cancel tasks cleanly.
- **Project completion is a typed pending effect.** Resident project work enqueues a completion (`open_edge` / `bridge_open`) with a deterministic ID. The runtime applies the place change once and acknowledges it in a later environment delta; pending completions survive unrelated edits until acknowledged. A delivered repair must close the revised route and clear the backlog gradually after acknowledgement.
- **Crossings and detours are real.** A damaged or demolished crossing changes the compiled graph and route availability immediately. A route can reroute through another open edge (for example Harbor Bend's southern land detour) or cancel and observe the blocked route. Compare route-invalidated events, task changes, deliveries and store stock across matched windows; do not claim residents took a detour unless observed events show it.
- **Test the interruption and the recovery, not just the happy path.** Edit the actual route/workplace in a session, step through the interruption, remove or suspend one end of an in-flight interaction, verify counters/resources do not advance retroactively, then repair and verify the saved phase resumes. Cover both named layouts and a no-growth control where appropriate.

Reference commands for a broken-crossing or ecosystem intervention:

```bash
npm run village -- inspect --seed 42 --layout cliffside-harbor --json
npm run village:trace -- --seed 42 --from 0 --to 2000 --ecosystem
npm run village:ecosystem -- --layout cliffside-harbor --seed 42 --seconds 180 --at 60 --place store --cell 9,16
node scripts/village-ecosystem-proof.mjs --layout cliffside-harbor --seed 42 --project project:road:14,14 --seconds 60 --video
```

`village:ecosystem` reports the first divergent actor, site and tick; inspect that window with `village:trace` before widening the run. Unit coverage belongs beside the owning module in `packages/core/src/village/sim/__tests__/` and the runtime/layout tests in `apps/web/src/village-engine/__tests__/`.

## 6. Watch the result

Review the actual village at phone and desktop sizes with the HUD hidden, at 1× and 4×, including dusk and a busy settlement. Record a seed, layout, layer flags, inputs, viewing location and before/during/after times. Without invoking a metric, describe who changed course, why, what trace was left and whether the player could affect it. If the answer needs a debug label, revise the cue. Verify the same trigger does not always force every resident into one response.

Use the HUD-hidden viewer protocol (`village-unlabeled-clip-v1`) for comprehension: show the unlabeled clip to at least two viewers who have not seen the brief; ask only “What changed?”, “Who did something different, and why?”, “What happened as a result?” and “What would you try next?”. Count a viewer as able to explain only if they name cause, responding resident/action and consequence in order. Automated visibility/event evidence does not certify readability, recognition or comprehension.

Run `npm run check:village` and `npm run check`. Use `npm run village:perf` for renderer cost changes. Report tested seeds/layouts, paired evidence, live visual review, performance impact and any missing coverage separately. A passing headless report cannot certify visual legibility.

For a village trial, distinguish construction progress from seeing a builder handle timber. Follow one identified resident from departure to arrival. Verify who earned the catch or delivery before attributing it to that resident. Compare activity and repetition alongside durable outcomes and frame cost; preserve intentional rest, seasonal pauses and completed work. Never increase action frequency solely to improve a metric.
