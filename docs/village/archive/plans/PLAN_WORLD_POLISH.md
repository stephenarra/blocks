# Track 1 Plan — World Polish: Stable Dressing, Flowing Water, Building Scale & Critter Pathing

> **Archived.** Shipped delegate brief; see [README.md](README.md). Height targets remain cited from `scripts/village-author.ts`.

> **Audience**: An orchestrating AI agent. **You** own the design, architecture, taste, code review, and visual/automated validation. Delegate implementation tasks to `opencode/opencode-go/deepseek-v4.1-flash` as your implementation runner (see **Orchestration Protocol** below).

---

## Orchestration Protocol (`opencode/opencode-go/deepseek-v4.1-flash`)

1. Call `orchestrator_capabilities` once at the start of your thread before your first `delegate_task`.
2. Delegate focused, file-scoped implementation tasks using:
   - `target: { providerInstanceId: "opencode", model: "opencode-go/deepseek-v4.1-flash" }`
   - `mode: "async"`
   - Do **not** poll running delegates; end your turn and let completion wake you.
3. **Articulate taste & exact contracts clearly** in every task prompt: list the exact files to read first, exact function/type signatures, visual/numeric targets, and verification commands (`oxlint`, `vitest`, `typecheck`). The runner is a fast implementer, not the art director.
4. **Review every output**: inspect diffs/summaries, run visual checks in `/village` when appropriate, and fix tiny polish items yourself or dispatch a targeted follow-up pass.

---

## Scope & Goals

Fix four playtest issues in `apps/web/src/village-engine/`:

### 1. Stable Environment Dressing (No Island-Wide Reshuffling)
- **Problem**: Editing a single water or tree tile reshuffles wild trees, boulders, reeds, and bushes across the whole island because their placement uses a shared sequential PRNG.
- **File**: [buildings.ts](../../apps/web/src/village-engine/buildings.ts)
- **Design**:
  - Replace all sequential RNG calls in wild tree / boulder / reed / bush placement with a deterministic **per-cell spatial hash** `hashCell(x, z, world.seed, salt)` (e.g. FNV-1a / Murmur-style integer hash returning `0..1`).
  - Every wild prop's presence, species, scale, rotation, and jitter must depend **only** on `(x, z, world.seed)` and its immediate neighbor check (e.g. `isCoastal(x, z)`).
- **Acceptance**: Painting water or toggling a tree on tile `(x, z)` changes **only** `(x, z)` and its immediate shoreline neighbors; all other trees, rocks, and bushes stay in their exact positions and poses.

### 2. Clearer Water Edges + Flowing Brook Current
- **Problem**: Water squares vs. land squares are slightly ambiguous at the boundary, and the water only pulses with a tide rather than flowing.
- **Files**: [buildings.ts](../../apps/web/src/village-engine/buildings.ts), [paint.ts](../../apps/web/src/village-engine/paint.ts)
- **Design**:
  - **Crisp organic shoreline**: Carve a more distinct sunken brook bed (`y ≈ -0.26` for water cells) with a clear **wet-sand/pebble bank lip** where land meets water, keeping the organic curved look (not blocky voxels) while making water vs. land immediately readable.
  - **Foam along the shoreline**: Keep soft cream watercolor foam hugging water-to-land transitions.
  - **Flowing water**: Add an animated downstream flow direction along the brook (scrolling layered watercolor current streaks + subtle foam ripples moving continuously with `elapsed`, layered on top of the existing gentle tidal rise/fall).
- **Acceptance**: Players can tell at a glance which tiles are water vs. land; water visibly flows downstream while gently breathing with the tide.

### 3. True Architectural Height Hierarchy
- **Problem**: Tall landmark buildings (`lighthouse`, `tower`, `windmill`) don't read dramatically taller than cottages, especially next to the 2-story Hero Cottage (`inn`).
- **File**: [buildings.ts](../../apps/web/src/village-engine/buildings.ts)
- **Design**:
  - Enforce a clear vertical scale hierarchy (in world units, `TILE_SIZE = 1.0`):
    - `cottage` / `bakery` / `market`: **1.05 – 1.25** units tall (1 – 1.5 story)
    - `inn` (`createHeroCottage`): **~1.45** units tall (2 story)
    - `chapel` / `windmill`: **1.95 – 2.25** units tall
    - `tower`: **2.55 – 2.85** units tall (scaling taller when stacked to height 3–4)
    - `lighthouse`: **2.85 – 3.20** units tall (unmistakable coastal beacon rising well above all rooftops)
- **Acceptance**: Placing a `lighthouse` or `tower` next to cottages and an `inn` creates an unmistakable storybook skyline silhouette.

### 4. Smooth Critter Pathing & Interactions (Zero Spinning)
- **Problem**: Woodland critters sometimes spin in circles when crossing paths or meeting at a doorway because keep-right avoidance nudges fight waypoint arrival.
- **File**: [scene.ts](../../apps/web/src/village-engine/scene.ts) critter presentation (with pure projection helpers in `view.ts` / `critters.ts`).
- **Design**:
  - Add a **velocity dead-zone** for yaw rotation: never update facing angle when horizontal speed `< 0.08` (prevents jitter/spinning in place).
  - Add **waypoint arrival hysteresis** so a critter that gets nudged slightly outside the arrival radius doesn't loop back around.
  - Replace continuous lateral oscillation nudges with a **clean yield/step-aside state**: when two walking critters approach head-on within `0.65` units, the lower-ID critter yields briefly (`0.6–0.9s`, stepping slightly right) while the higher-ID critter passes, followed by a `2.5s` pair cooldown so they never deadlock or orbit.
  - Refine **chat / arrival**: when pausing to chat, smoothly turn to face each other (clamped angular velocity) and perform a gentle head-bob/nod before resuming.
- **Acceptance**: Watch `/village` for 60 seconds with 7+ critters — zero spinning in circles, smooth passing on bridges and lanes, natural pauses at doorways and chats.

---

## Suggested Delegation Waves

- **Wave 1 (Parallel)**:
  - Delegate A: Stable per-cell environment dressing + building height hierarchy (`buildings.ts`).
  - Delegate B: Critter yield/step-aside pathing & yaw dead-zone (critter presentation in `scene.ts`/`critters.ts` + unit test coverage in `__tests__/critterMicro.test.ts` / `__tests__/view.test.ts`).
- **Wave 2**:
  - Delegate C: Crisp sunken brook shoreline + animated flowing watercolor current (`buildings.ts`, `paint.ts`).
- **Verification**:
  - `npx oxlint apps/web/src/village-engine/` — 0 warnings, 0 errors
  - `npx vitest run apps/web/src/village-engine/__tests__/` — all tests passing
  - `npm --workspace=web run typecheck` — 0 errors
  - Visual check in `/village`: edit water/trees (confirm stability), stack a lighthouse (confirm height), observe flowing brook and critter movement.
