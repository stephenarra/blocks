# Plan: Decision legibility & spectator engagement

Status: **M1–M4 shipped** on `main` (Dec 2025). **M5a–b shipped:** presentation fidelity audit + `legibility-bridge-route` playtest and `--goal legibility` suite. Remaining **M5** items are friction/pacing tune and human HUD-hidden review (backlog below).

Improve **why** village residents do what they do (developers, CLI, MCP, playtests) and **how** that reads on screen (HUD-hidden spectators).

This plan implements the scoped half of the broader “easier to reason about / more engaging to watch” brainstorm: unify idle traces and scoring, legibility playtest goals, and HUD activity headline. Items **not** in M1–M4 remain tracked under [M5 — Backlog](#m5--backlog-spectator--presentation).

## Problem

1. **Split idle brain:** `idleTasks.ts` merges utility-scored life proposals with logistics proposals that use fixed ranks (`LOGISTICS_PROJECT_SCORE = 3`, `LOGISTICS_PRODUCE_SCORE = 2`). Hard to predict winners without reading both `emergence.ts` duty math and arena ranks.
2. **Incomplete traces:** `resident.lastDecisionTrace` is set for many utility wins but not consistently for logistics winners, carried-cargo assignment, or hunger-driven eat routing. `VillageDecisionTrace` is advertisement-centric (`chosenAdvertisementId`, candidate `actionKind` from ads).
3. **Macro comprehension:** Baseline playtest goals (`playtest.ts`) certify settlement outcomes, not **legibility** (traces after edits, desire-path concentration, reaction beats).
4. **Spectator gap:** Presentation already maps observation to visuals (`VISUAL_READ_CONTRACT.md`); HUD status can summarize task + trace without new simulation rules.

## Non-goals

- Rewriting settlement/census/trade policy (`settlement.ts`, `population.ts`).
- 2D tile influence grids (stay graph + hop fields in `fields.ts`).
- Replacing the task FSM for in-flight work; only **reassignment** and **idle/hunger routing** traces unify.
- Breaking `logistics-only` (`--ecosystem 0`) without explicit harness note; prefer trace-only changes there first.

## Architecture (three named layers)

| Layer | Owns | This plan |
| --- | --- | --- |
| **Kernel** | Cargo, claims, travel, work progress, graph | No behavior change except trace emission hooks |
| **Opportunity** | Rules → ads, project demand, duty bonuses | M2: logistics scores align with duty bonuses |
| **Policy** | Census, trades, population gates | Document only; untouched |

## M1 — Universal decision traces

**Goal:** Every resident **reconsideration** that assigns a new task or idle reason leaves a bounded `lastDecisionTrace` (and observation copy) when `utilityAi` **or** a new `recordDecisionTraces: true` on `living` profile / emergence flags (default **on** for `living`, **off** for `logistics-only` to preserve bytes unless tests opt in).

### Trace shape

Extend `VillageDecisionTrace` (backward compatible for JSON consumers):

```ts
readonly chosenProposalId: string | null; // e.g. logistics:project:site-1, life:hearth:warm
readonly chosenCapabilityId: VillageCapabilityId | null;
readonly chosenReasonCode: string | null;
// chosenAdvertisementId remains for life/utility paths; null for pure logistics
```

Extend `VillageDecisionCandidateTrace` with optional fields (omit when N/A):

```ts
readonly proposalId?: string;
readonly capabilityId?: VillageCapabilityId;
readonly reasonCode?: string;
readonly dutyBonus?: number;
```

Add pure helper `buildArenaDecisionTrace(...)` in `decisions.ts` (or `idleTrace.ts`) used by:

- `runUnifiedIdleArena` / `runLogisticsArena` — all proposals before `pickBestVillageTaskProposal`
- `runCarriedCargoAssignment` — deliver vs project vs idle fallback
- Hunger reconsider path in `simulation.ts` / `residentTick.ts` that calls `findBestStore` + `startEatTask` — trace with reason `hungry`

**Files:** `types.ts`, `decisions.ts`, `idleTasks.ts`, `simulation.ts`, `simulation.ts` observe clone, tests in `__tests__/idleTasksKernel.test.ts`, `emergenceKernel.test.ts`.

### Acceptance

- After `assignIdleResidentTask` with living profile, winning resident has `lastDecisionTrace.chosenProposalId` matching arena winner.
- `observeVillageSim` round-trips new fields.
- `logistics-only` with default flags: no new trace fields on residents (unchanged observation shape) OR traces present only when `recordDecisionTraces` enabled in test.

**Verify:** `npm run check:village`

## M2 — Continuous logistics scores

**Goal:** Remove magic integers 3/2; logistics proposals use **continuous** scores comparable to utility totals.

### Scoring (deterministic)

Reuse duty helpers from `emergence.ts` (export small pure functions if needed):

- **Project:** `LOGISTICS_PROJECT_BASE (2) + villageLogisticsProjectDutyBonus() + routeAffinity`.
- **Produce:** `LOGISTICS_PRODUCE_BASE (1) + villageLogisticsProduceDutyBonus(state, site) + routeAffinity`.
- **Route affinity:** `1 / (1 + routeCost)` (`logisticsRouteScore`). Bases preserve old `3` / `2` competitiveness while traces expose duty components.
- **Idle fallback:** keep score `0.01` but include in trace as candidate.

Personal-life utility filter (drop produce/project when life ad wins intent) **unchanged**.

Tune so paired harness / existing village tests pass; document any intentional score drift in test names.

**Files:** `idleTasks.ts`, `emergence.ts` (export duty scoring), `__tests__/idleTasksKernel.test.ts`, `emergenceKernel.test.ts`.

### Acceptance

- No `LOGISTICS_PROJECT_SCORE` / `LOGISTICS_PRODUCE_SCORE` constants.
- Unified arena integration tests: project still wins when store critically low + duty high; life can still win at hearth when warmth drive high.

**Verify:** `npm run check:village`, `npm run village -- inspect --seed 42 --json`

## M3 — Legibility playtest goals

**Goal:** Headless goals that certify **comprehension signals**, not only macro stock.

Add to `apps/web/src/village-engine/playtest.ts` (require `emergent: true` / living):

| Goal id | Spectator sentence | Evidence |
| --- | --- | --- |
| `legibility-notice-edit` | Someone notices a place change | After stepped run with `apply_environment` or default bridge repair opening: ≥1 resident with `reaction.kind === 'notice_edit'` in end inspection OR event in window |
| `legibility-decision-trace` | Residents explain recent choices | ≥1 resident `lastDecisionTrace.chosenProposalId` non-null at end when emergent |
| `legibility-desire-path` | Foot traffic wears a path | `landHistory` max wear level ≥ 2 on any land edge after N seconds cliffside seed 42 (ecosystem on) |

Register in goal catalog; add tests in `apps/web/src/village-engine/__tests__/playtest.test.ts`.

Optional CLI doc line in `scripts/village-playtest.ts` help.

**Verify:** `npm run village -- playtest --goal legibility-decision-trace` (or full suite), `npm run check:village`

## M4 — Presentation & HUD narrator

**Goal:** No new sim rules; improve reads.

1. **`villageHudModel.ts` / `VillageHud.tsx`:** Derive short status line from resident focus or settlement rollup: verb phrases from `activity` + `task.kind` + `lastDecisionTrace.chosenReasonCode` (e.g. “Warming at hearth”, “Working garden”, “Delivering food”). Keep 250 ms cadence; no per-frame alloc.
2. **Reactions:** Audit `graph_replaced` → `proposeVillageReaction(notice_edit)` in `emergence.ts` / `simulation.ts`; add test if eligible residents miss trigger after environment delta.
3. **`visualContract.ts`:** Add row `decisionTrace` → optional HUD/debug read (status only), 0 draws.

**Verify:** `npm run check:village`, optional `npm run village -- screenshot`

## Implementation order

1. M1 (traces) — unlocks debugging for M2 tuning  
2. M2 (scores) — depends on M1 trace components  
3. M3 (playtest) — can parallel M4 after M1 lands  
4. M4 (HUD/reactions audit) — after M1 observation fields stable  

## Docs

- [x] `packages/core/src/village/sim/README.md` idle arena section for traces + logistics scoring.
- [x] `docs/village/NEXT.md` — decision legibility listed as shipped; M5 backlog here.
- [x] `docs/village/SIMULATOR.md` — kernel / opportunity / policy paragraph under Simulation.
- [x] CLI help for legibility goals in `scripts/village-cli.ts` playtest usage.

## Shipped summary (M1–M4)

| Milestone | Outcome |
| --- | --- |
| M1 | `lastDecisionTrace` on unified/logistics arenas, carried cargo, hunger→eat; `recordDecisionTraces` on living profile |
| M2 | Continuous logistics scores (duty + route); removed `LOGISTICS_PROJECT_SCORE` / `LOGISTICS_PRODUCE_SCORE` |
| M3 | `legibility-decision-trace`, `legibility-desire-path`, `legibility-notice-edit` playtest goals + `inspect().legibility` |
| M4 | HUD `activityHeadline` / “Now” line, `decisionTrace` visual-contract row; `notice_edit` covered by existing reaction tests |

Default `playtest --goal all` remains the **five baseline** macro goals only. Legibility goals are opt-in regression for comprehension signals.

## M5 — Backlog (spectator + presentation)

Partially shipped (presentation audit + legibility playtests). Remaining items came from the same brainstorm as M1–M4 but stay optional until a spectator pass.

### Easier to reason about

| Item | Notes |
| --- | --- |
| Logistics as **only** advertisements | M2 hybrid arena still builds logistics proposals beside utility life ads; full “one ad pipeline” refactor not done |
| **In-flight** reconsideration traces | Plan non-goal: only idle reassignment, cargo routing, and hunger paths emit traces today |
| **Thin default observation** | Prefer milestone + decision events over idle churn for spectators; harness keeps full history |
| **Extra legibility playtest goals** | **Shipped:** `legibility-bridge-route` (damage primary crossing, reopen, route-cost traces) |
| CLI playtest help | **Shipped:** `village-cli` playtest usage lists baseline + legibility goal ids |

### More engaging to watch

| Item | Notes |
| --- | --- |
| **Presentation fidelity audit** | **Shipped (M5a):** `presentationFidelity.ts` + scene HUD headlines read projected `taskKind`/cargo/occupancy/reaction/trace; view watering drops fuzzy string inference |
| **Drive-adjacent motion** | Warmth/cold → visible hearth clustering; reaction timing already in sim |
| **Friction for visibility** | Capacity, handoffs, commitments readable on screen; avoid tuning duty so high that motion looks optimal/ant-like |
| **Stigmergy / project reads** | Worn paths vs actual post-edit routes; demand/supporter markers vs observed blocked journeys |
| **Spectator pacing** | Diurnal rhythm and reaction beats (`reactionDurationSeconds`) — engagement tuning, not new rules |
| **HUD-hidden comprehension proof** | Human phone/desktop review per [NEXT.md](NEXT.md) debt; automation does not certify watchability |

### Suggested order (when picking up M5)

1. Presentation fidelity audit (highest leverage for `hud=0`).
2. One or two **narrow** legibility playtest goals tied to bridge/route edits.
3. Friction / pacing tune on default Cliffside seed 42 with HUD-hidden screenshots.

## Verification (full)

```bash
npm run check:village
npm run check
npm run village -- inspect --seed 42 --json
npm run village -- playtest --seed 42
npm run village -- playtest --seed 42 --goal legibility
npm run village -- playtest --seed 42 --goal legibility-decision-trace
```