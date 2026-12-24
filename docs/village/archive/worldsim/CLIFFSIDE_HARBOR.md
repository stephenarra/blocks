# Cliffside Harbor — execution plan for `/village`

> **Status:** Implemented and reviewed. Physical phone performance remains unverified.
> **Reference:** `docs/art-direction/master-island-key-art.jpg` and the attached coastal terrace/harbor illustration (cliffside village on layered rock shelves, windmills, rope bridges, waterfall, fishing docks, crane, sailboats, critters carrying baskets and timber).
> **Scope:** `packages/core/src/village/` (deterministic outcomes) and `apps/web/src/village-engine/` (rendering, animation, input, audio, disposal).

## 1. Starting point and gaps at planning time

At the start of this work, the sandbox had a single generated storybook island: a 24×24 terrain/height grid with starter hamlet, deterministic `WorldSim` territory simulation, Hero Studio assets, watercolor post-process, and a set of visual layers. Compared with the coastal-harbor reference and the requested experience, these gaps remain:

1. **Hero Studio animation workshop & expressive critter motion**
   - Studio exposes only five discrete animation buttons and prop/accessory toggles. There is no workshop for blended locomotion, speed, contact, weight, gaze, gesture, or prop-lift review.
   - Critter motion layers small secondary sway on top of skeletal clips, but contact/foot planting, weight transfer, gaze, and prop lifts are not explicit, inspectable controls or tested pure contracts.
2. **Living garden story & real resource changes**
   - Critters wander and carry generic loads. There is no deterministic garden choreography (rabbit harvest tug → stumble → inspect basket → badger approach/acknowledge/handoff → carry across bridge → deliver), no watering/planting cycle, and no visible resource consequence.
3. **Authored coastal preset**
   - Every game starts on the generated 24×24 island. There is no opt-in authored Cliffside Harbor baseline, no terraced coastal cliffs, rock faces, surf, waterfall, stairs, or navigable rope bridges, and no editable preset persistence path that preserves existing `SerializedVillage` v1 saves.
4. **Working harbor**
   - Docks are static silhouettes. No fishing boat trips, crane lifts, scaffold construction, mill output, or cargo handoffs update deterministic core state or animate in the live scene.
5. **Personality social gestures, shared tasks, rest, trade & reactions**
   - Personalities already shape wandering and HUD summaries, but there is no deterministic social-beat system producing visible gestures, shared tasks, rest, trade, and reactions tied to personalities and trust.
6. **Illustrated watercolor polish, selective ink, atmosphere, sound, camera & mobile performance**
   - Post-processing washes and inks globally; there is no selective-ink/atmospheric polish pass, ambient harbor sound, camera reset/focus affordances for phone/desktop, or measured budget/browser proof for the new layers.

## 2. Milestones & acceptance

### Milestone 1 — Hero Studio animation workshop & expressive motion
- Pure workshop math (`critterWorkshop.ts`) for blend, weight, gaze, contact, prop-lift and gesture curves with deterministic tests.
- `figurineCritter.ts` applies blended locomotion, foot/hand contact alignment, weight lean/dip, additive gaze on the head bone, automatic + controlled prop-lift arcs, and gesture overlays across all Hero Studio species.
- Hero Studio exposes an **Animation Workshop** for critters (play/pause, speed, weight, gaze X/Y, prop lift, gesture selector) while keeping existing capture params and asset ids compatible.
- Acceptance: all species mount and update cleanly across every animation/prop/gesture/workshop combination in tests; Studio controls drive the live instance with zero per-frame allocations.

### Milestone 2 — Living garden & real resource changes
- Deterministic core garden state (`cliffsideHarbor.ts`) with plots (moisture, growth, carrots, planted), basket carrier/location, and a repeating choreography: watering → planting → growing → rabbit harvest tug → stumble → inspect basket → badger approach → acknowledge → handoff → carry across bridge → deliver.
- Core transitions change real garden/resource state (moisture, growth, harvest yield, basket contents, spill, handoff, delivered food credited to faction stores when not starved).
- Live `scene.ts` mounts persistent rabbit + badger story actors on an actual garden cell and routes the badger across a real navigable bridge path when one exists, with expressive gesture poses and carried basket props.
- Acceptance: headless simulation test proves deterministic resource changes; renderer test proves actors stay on walkable cells/bridge, animate, and dispose cleanly; HUD-off watch proof shows the story.

### Milestone 3 — Opt-in editable 24×24 Cliffside Harbor preset
- Authored pure preset module (`cliffsidePreset.ts`) with a 24×24 editable baseline: dramatic coastal terraces (`cliff` shelves), harbor cove, cliff/surf/waterfall/one-square-stairs/rope-bridge metadata, authored buildings, gardens, trees and at least one water-cell rope bridge (height 1) that pathfinding crosses.
- `world.ts`/`storage.ts`/`session.ts`/`scene.ts` support an opt-in preset while keeping `SerializedVillage` v1 backward compatible (optional `preset` field; old saves load unchanged; edits/undo/redo persist).
- New-game UI offers an opt-in Cliffside Harbor island start; all Build/Land/Water/Trees tools remain editable on top of it.
- New `cliffsideFeatures.ts` renderer layer draws rock cliffs, animated surf, waterfall, completed one-square stairs and navigable rope bridges, batched and disposable. Residents can only climb cliff shelves via completed stair squares; player-staked stair blueprints spend materials and are built over time (staged by `stairConstructionLayer.ts`).
- Acceptance: fixtures + tests prove preset determinism, editability, save round-trip including legacy saves, nav across rope bridge, and layer disposal.

### Milestone 4 — Working harbor
- Deterministic core harbor state stepped from `WorldSim`: fishing boats/trips/catches, crane lift cycles, scaffold stage/progress, mill runs, handoffs, and real (gated) resource credits + inspect output.
- New `harborLayer.ts` visual layer renders bobbing/sailing fishing boats, rotating/hoisting crane with swaying load, growing scaffold, rotating mill/windmill sails, and handoff cargo driven by core phase/state.
- Acceptance: core tests prove deterministic cycles/outcomes; renderer test proves boats/crane/scaffold/mill animate and dispose; live preset shows working docks.

### Milestone 5 — Personality social gestures, shared tasks, rest, trade & reactions
- Deterministic core social beats derived from seed/elapsed/trust/personalities: greeting gestures, shared task, rest, trade, and reactions (gratitude vs wary), with real bounded energy/trade effects and counters.
- Renderer maps social beats onto live critters with gesture poses (wave, bow, offer, accept, rest, cheer, wary), pausing/facing partners, and prop handoff cues.
- Acceptance: core tests prove personality/trust influence + deterministic outcomes; renderer tests prove gestures apply without breaking pathing; watch proof documents differences.

### Milestone 6 — Illustrated watercolor polish, selective ink, atmosphere, sound, camera & mobile performance
- Selective-ink watercolor pass (ink weighted by pencilled architecture, distance/fog and dusk; warm/cool sepia washes), atmospheric polish (cliffside spray/cloud shadow/gulls integrated with existing atmosphere), procedural harbor/garden audio cues, camera reset/focus + mobile-friendly viewport/pixel-ratio tuning, and measured perf/budget validation.
- Acceptance: `npm run check:village`, `npm run check`, headless CLI fixture, HUD-off watch proof, Studio/critter captures, live desktop + phone verification, and recorded performance cost.

## 3. Determinism & architecture rules

- All simulation outcomes (garden, harbor, social state/choreography beats, resource credits, counts) live in `packages/core/src/village/cliffsideHarbor.ts` and are stepped from `stepWorldSim`; `packages/core` remains zero-UI and runtime-agnostic.
- Renderer layers (`cliffsideFeatures.ts`, `harborLayer.ts`, `life.ts`, `figurineCritter.ts`, `studio.ts`) only interpret core state; they expose idempotent `dispose()` and avoid per-frame allocations.
- Existing saves (`blocks.village.v1`, `SerializedVillage` v1) remain valid; preset support is additive/optional and opt-in.
- Use separate phase runners with shared integration review. Preserve unrelated work.
- Only the coastal preset passes `cliffsideHarbor: true` to `createWorldSim`. Ordinary and legacy simulations must have no harbor rewards or synthetic inspection state.

## 4. Status

All six phases have an initial implementation. Checkboxes track final acceptance. Fourteen focused workplace tests cover suspension, independent boat routes, dock and storehouse removal, blocked deliveries, recovery and classic isolation. The garden cycle and dock transfer have HUD-free proof. The corrected social close-ups show the level plank and supported trade props.

- [x] Milestone 1 — Animation workshop & expressive motion
- [x] Milestone 2 — Living garden story & resource changes
- [x] Milestone 3 — Opt-in Cliffside Harbor preset
- [x] Milestone 4 — Working harbor
- [x] Milestone 5 — Social gestures & shared tasks
- [x] Milestone 6 — Watercolor polish, sound, camera, mobile perf

## 5. Verification & proof

- `npm run check:village`
- `npm run check`
- `npm run village -- inspect --seed 42 --json`
- Preset fixture: `npm run village -- apply --seed 42 --file fixtures/village/cliffside-harbor-seed-42.json --json`
- Watch proof (HUD hidden): `npm run village:watch -- all 42` plus captured screenshots/written report.
- Live `/village` at desktop (1280×800) and phone (390×844), plus `/village?studio=rabbit` / other species with workshop controls.
- Honest remaining gaps recorded at the end of implementation.

## First live review — December 20, 2026

Selected New Game → Cliffside Harbor in isolated Chromium contexts at 1280×800 and 390×844. Local captures in `.village-proof/coast-{1280,390}.png` and `.village-proof/coast-clean-{1280,390}.png` establish the pre-polish baseline. Software WebGL was used. These stills establish framing only.

- The desktop view loses the skyline in the paper wash. Windmills appear detached, the cliff faces read as rectangular columns, and oversized white rings dominate the channel. Preserve roof and cliff silhouettes, break up rock profiles and confine foam to moving water and shore contact.
- The phone opens on the lighthouse with the garden and harbor outside the frame. Reserve space for the HUD and add accessible focus controls for the garden, docks and overview. At work distance a viewer should identify which resident holds the basket.
- Recheck the authored bridges against the terrain and the residents' actual foot positions. The front crossing appears abruptly cut off along the bank. Verify the complete route at normal speed before accepting navigation.
- The workshop is mounted and preset activation is covered across reset and restore. Keep milestones open until the physical interactions are readable in motion and the revised scene has been reviewed at both sizes.

## Social encounter review

Run `npm run village:watch -- socialEncounter 42`. The trust intervention at 8 seconds first changes the west-3 and west-5 trade response at 15 seconds from gratitude to delight. Their simulation branches first differ in decisions at 20.5 seconds and structures at 23.5 seconds. This is a reproducible headless comparison.

In development, inspect `window.__villageInspect()` on the coastal preset. Compare `socialPerformance` (actual staged actors, distance, gestures, exchange and recovery history) with the simulated encounter. The renderer may substitute a closer eligible pair when the simulated residents are separated. Check for visible contact before accepting a shared lift. Use `gardenPerformance` to match the displayed basket position and actor poses to the garden beat. Removing the delivery bridge suspends production and removes the performance until the route is restored.

## Working harbor review

The first dock captures show the fishing boats, quay crane and scaffold. The two short piers still read as disconnected platforms. A second art pass should connect the work areas with decking, moorings and a sheltered packing area while keeping the cove open. Preserve clear views of the fisher, cargo carrier and recipient. The scaffold uses the delivery tower.

Use `harborPerformance` in the development inspection snapshot to compare worker poses and visible work sites against simulation state. Harbor animation now uses simulation time for pause and speed changes. The live scene and headless session now resolve workplace availability from the edited terrain and building plan. Removing a site freezes its work without banking missed production. Restoring it resumes the saved phase. A broken cargo route stops handoff rewards while unrelated sites keep working.

## Second live review

The revised overview preserves the upper skyline. Garden and Docks focus now expose the work areas on a 390×844 viewport. In the garden capture the watering can and beds are distinguishable. The refined docks have continuous timber decking, tied boats, a crane and a sheltered packing station. Review the transfer in motion for unsupported cargo and paw alignment. The crate currently interpolates from boat to dock worker using a local offset.

The software WebGL baseline measured 1.94 fps at 1280×800 and 4.23 fps at 390×844 with a 1.5× backing scale. These measurements establish a local comparison for adaptive quality. They do not estimate physical phone performance. Audio cue tests cover mixing and mute behavior. Listening review and full-cycle motion review remain open.

## Adaptive rendering review

The full watercolor pass stays enabled at high and balanced quality. The low tier halves internal resolution, disables directional shadows and uses a shorter contour shader. Postcard capture temporarily restores high quality.

The SwiftShader desktop daylight median fell from 516.6 to 200.1 ms and the phone-sized median from 233.3 to 116.7 ms. The averages expose unresolved stalls. At phone size, daylight throughput fell from 4.23 to 3.8 fps, and the 4× run contained a 10.9-second frame. Desktop dusk included a 12.7-second frame. Repeat these scenarios in isolation and on physical hardware before treating the performance target as met. The captures do not establish the cause of the stalls.

## Dock transfer review — December 21, 2026

Reviewed the HUD-free Docks sequence in `.village-proof/phase4-docks-{before,during,after}.png` alongside `phase4-refine-inspect.json`. The dory approaches, both workers hold the light ochre box at the open deck edge, then the boat leaves. The shared frame reports a moored boat and each paw approximately 0.109 world units from the box center, on opposite sides. No browser errors were recorded. Eight harbor renderer and choreography tests passed. This supersedes the earlier fixed-offset transfer. The stills establish the shared pose but cannot rule out clipping between frames.

## Garden cycle review — December 21, 2026

Run `node scripts/village-garden-proof.mjs --out .village-proof/garden-proof` with the development server running. The desktop trace recorded 646 samples and 11 HUD-free captures across the 30.5-second simulation cycle at 1×. Software WebGL and capture overhead stretched the run to 234.74 wall seconds. No browser console errors were recorded.

The handoff shows a filled basket between the rabbit and badger. The crossing keeps the carrier on the plank lane, and the empty basket is visible on the garden side of the storehouse doorstep. The badger returns it during watering. The delivery crowd remains visually busy. The follow-up terrain change reserves the three beds from seasonal flowers.

## Frame timing and sound review

The live simulation advances in 20 ms ticks. Garden and dock animation consume each pair of ticks using its actual pose, with a final single tick for odd frame counts. Catch-up is capped at two simulated seconds per frame. Visible stalls longer than 2.5 seconds are discarded, and hidden tabs and pause do not accumulate work. The live desktop and phone-sized runs recorded zero simulation steps during pause and while hidden. Slow software rendering still loses time under heavy load, particularly at 4×.

Run `node scripts/village-audio-proof.mjs` to render the 17 isolated cues and a muted control in an offline stereo graph. All cues produced nonzero samples, panned to the expected side and stayed below clipping. The muted control was silent. The scaffold sound uses the delivery tower location. This test does not evaluate perceived loudness of simultaneous cues.

## Workshop acceptance — December 21, 2026

The dedicated crate exercise supersedes the timber slider demonstration. The rabbit and badger captures show a grounded slatted crate, bent pickup, weighted carry, turn, lowering and empty-handed departure. Both paused captures held steady. Switching species retained the paused timeline position. Twelve focused tests cover the exercise, prop and stage. The stage uses the midpoint of both hand bones for contact, so the reported distance measures the combined grip and cannot establish individual finger contact.

## Continuous play and infill

Automatic construction and decorative beds must keep the delivery lane and working quay open. Players can still deliberately block and restore them. The original live run lost the garden after harvest. After protecting the lane, the HUD-free 1× repeat recorded all 11 beats, 276 samples with no missing garden actor state, five boat trips and five handoffs across 60 simulated seconds. The second delivery was in progress at the final sample. The run took 159.46 wall seconds in software WebGL. The trace is in `.village-proof/fixed-minute.json`.

## Social contact acceptance — December 21, 2026

The first shared lift intersected a badger’s muzzle. The revised staging chooses nearby walkable positions at comparable heights and targets both paws on each actor. The corrected lift close-up in `.village-proof/phase5-social-proof-fixed/render-shared-lift.png` shows one nearly level plank below both faces. The trade close-up shows the lantern and basket supported by their handles. The corrected renders use a controlled Chromium scene. The earlier live village inspection covers partner identity, facing, progression and recovery.

The arm solver positions wrists without individual finger curl. When no local paired stance is available, residents use the earlier direct approach. The transfer changes ownership at the midpoint without simulating finger collisions.

## Final coastline and integration review — December 21, 2026

The desktop, portrait and low orbit captures in `.village-proof/phase6-review-{high-1280,high-390,orbit-low}.png` show continuous water around the shoreline. The distant rocks fade into paper in portrait view and can appear detached from the water. Use Garden and Docks to judge poses and handoffs. Compared with the illustration, the cliff faces are more angular, the buildings more widely spaced and the figures smaller.

The seed 42 fixture applied successfully. The final village suite passed 897 tests and the full check passed all 14 tasks with six tests skipped. The offline audio proof passed again. The software rendering measurements above leave physical phone frame pacing open.

## Performance stabilization review — December 21, 2026

### Root causes found

- Every live `FigurineCritter` owned a `THREE.PointLight`. Spawning, hiding or swapping critters, harbor workers or garden actors changed the scene's point-light count, which is a shader program cache parameter in Three.js. Every lit watercolor material recompiled for each light-count variant; the hardware baseline climbed from 36 to 257 programs and produced 3.7–4.5 second stalls during harbor entry, garden focus, docks focus and 4×.
- `coastBackdrop` disposed and recreated its six materials whenever the terrain signature changed (painting water/land), forcing shader recompiles on edits.
- No precompile step hid first-use program compilation; shadow maps re-rendered every caster every frame; distant wear overlays and tiny fishing-line props still drew in overview; 33 brook-current streak meshes drew separately; and 4× catch-up re-posed garden/harbor actors for every 40 ms job chunk on the same rendered frame.
- The permanent `village:perf` helper only covered the classic island idle/orbit/dusk/4× cases and read renderer stats without program counts, long-frame detail, separate scene/post/garden timings or visual regression baselines.

### Changes

- **Stable fixed lantern light pool** (`lanternLights.ts`): live critters register glow sources; the scene owns four always-visible warm point lights whose intensity is zero when unused and which follow the nearest/strongest visible lantern carriers. Hero Studio keeps its optional local `PointLight` (`includeLanternLight` defaults true; live rigs pass false). Point-light count is constant across presets, focus, dusk, worker visibility and 4×.
- **Off-frame precompile** (`scene.ts`): `renderer.compileAsync(scene, camera)` is requested after world sync, preset reset and new skinned critter material signatures; frames skip presentation while parallel shader compilation is pending instead of stalling inside draw.
- **Material reuse**: `coastBackdrop` keeps its six materials and rebuilds only geometry on terrain resync.
- **Shadow refresh cadence**: `renderer.shadowMap.autoUpdate = false`; the shadow map refreshes immediately on edits/quality changes and every 4 frames for moving casters (boats, critters, crane) instead of redrawing every caster every frame. `renderer.info` now also exposes `programs`.
- **Pose-work coalescing**: garden choreography advances on every 20 ms job chunk (unchanged deterministic simulation/choreography), but skinned actor poses apply once on the final chunk of a rendered frame; harbor transforms/damping/worker visibility stay per-chunk while worker rig poses coalesce. At normal 4× 60 fps cadence the accumulated pose dt equals the old chunk sum.
- **Batching / distance detail**: brook current streaks draw as one `InstancedMesh` instead of 33 meshes; building wear overlays hide beyond 14 world units (overview only; close garden/docks keep them); harbor fishing line/bobber/fish-on-line hide beyond 14 units while boats, catch cargo and workers stay visible.
- **Phase timing & harness**: `postprocess.ts` reports separate `scene` and `post` phases into the perf recorder; the scene records `garden` phase timing. `npm run village:perf` covers island, harbor overview, orbit, garden focus, docks focus, overview, dusk and 4× (default 150 frames), reporting long frames (>250 ms), stalls (>2500 ms), stall-frame lists, program counts before/after, renderer calls/triangles/geometry/textures, scene/post/garden/harbor/life timings, and HUD-free deterministic seed-42 paused captures. It is strict by default: missing server/browser/image dependencies, missing or empty captures/baselines, page errors and budget violations fail; baseline creation is explicit via `--create-visual-baseline` and refresh via `--update-visual-baseline` (default strict mode never writes), `--no-visual` skips only the image comparison, and budgets load from `scripts/village-perf.budgets.json` (`--budget-file` / `VILLAGE_PERF_BUDGET_FILE`). Hardware Chrome example: `npm run village:perf -- --channel chrome --gpu --frames 150 --out .village-proof/perf-repeat.json`.

### Hardware comparison (hardware Chrome M1 Max, localhost:3000, 1280×800)

Baseline `.village-proof/review-metal.jsonl` vs repeat `.village-proof/review-metal-after.jsonl` (150 frames per scenario; p50 steady frame time 16.7 ms everywhere before and after):

| scenario | programs baseline → after | long frames >1 s baseline → after | max frame baseline → after | draw calls baseline → after | end tier baseline → after |
| --- | ---: | ---: | ---: | ---: | --- |
| island | 36 → 53 | 0 → 0 | 233 → 17 ms | 553 → 510 | high → high |
| harbor | 90 → 59 | 2 → 0 | 3916 → 17 ms | 1306 → 703 | high → high |
| Garden actors | 120 → 59 | 1 → 0 | 3850 → 50 ms | 754 → 385 | high → high |
| Docks | 136 → 60 | 1 → 0 | 3767 → 17 ms | 1024 → 952 | high → high |
| Overview | 157 → 60 | 0 → 0 | 67 → 83 ms | 1722 → 1269 | balanced → high |
| Dusk | 159 → 59 | 0 → 0 | 83 → 100 ms | 2067 → 970 | balanced → high |
| 4× | 257 → 60 | 4 → 0 | 4483 → 117 ms | 1622 → 1471 | low → high |

The repeat used `.village-proof/review-metal-after.mjs` (same matrix and 150-frame sampling as the baseline with Next.js HMR websockets blocked so concurrent workspace edits cannot remount the page) and wrote `.village-proof/review-metal-after.jsonl`. Draw-call counts include shadow-cadence frame variance and the current uncommitted resident/livelihood layers; programs stay around 53–60 across every scenario instead of climbing 36→257 as critters/lights appear, and steady p50 stayed 16.7 ms throughout. The permanent harness repeat (`.village-proof/perf-repeat.json`) records 60 fps steady cadence with zero long frames (>250 ms) and zero stalls across island/harbor/garden/docks/overview/dusk/4×, separate scene/post/garden phase timings (garden p95 ≤ 0.3 ms, scene p50 ~2.8–5.7 ms on M1 Max), stable 59–60 program counts, and deterministic visual captures matching within downscaled blurred pixel thresholds (mean diff 0.3–1.7 of 255, changed fraction ≤ 4.5%). The post-process quad's JavaScript submit time is ~0 ms; its GPU fragment cost runs asynchronously and is not measured by the CPU phase clock. The visual baseline lives in `.village-proof/perf-visual/baseline/` and compares 80×50 downscaled captures; it was refreshed after the Cliffside Harbor start focus changed to the workers.

### Peak draw-call headroom — December 21, 2026

Committed peak-budget runs in `.village-proof/foundation-peak-{1,2}.json` recorded `speed_4x` peaks of 1519 and 1505 draw calls (779443 / 782649 triangles). After batching:

- `.village-proof/foundation-headroom-1.json`: `speed_4x` peak 1411 calls / 782177 triangles.
- `.village-proof/foundation-headroom-2.json`: `speed_4x` peak 1371 calls / 767359 triangles.

Both strict hardware runs keep zero long frames or stalls, pass every budget (1600 calls / 850000 triangles, 250 ms long-frame threshold unchanged) and match all six visual baselines. Peak sampling remains enabled, and program budgets now also require peak program stats instead of falling back to the last frame.

What changed: catch boxes condense their base/posts/rims/grips and fish props into shared-material batches (named slats and fish parent groups remain for craft tests), and crane loads merge into material/shadow-flag batches. Garden bed rails merge per plot, leaf blades and side leaves pool into two dynamic `InstancedMesh` draws, and the basket shell merges by material. Live critter carried props merge per material and no longer cast shadows. Blueprint stakes, posts and beams use three non-casting `InstancedMesh` draws instead of twelve separate casters. Remaining large sources are the per-building static batches (~350 draws), territory/resource overlays (~110), high-water washes (~50), harbor dock/awning mixed shadow-flag variants (~31 main / 13 shadow), and individual resident rigs/goods.

### Cross-building static building batch — December 21, 2026

Committed runs `.village-proof/foundation-building-batch-1.json` and `.village-proof/foundation-building-batch-2.json` record `speed_4x` peaks of 1060 and 1057 draw calls (779649 / 782713 triangles), down from 1411 and 1371 calls in `foundation-headroom-{1,2}.json`. Both strict hardware runs keep zero long frames or stalls, pass every budget (1600 calls / 850000 triangles, 250 ms threshold unchanged) and match all six visual baselines (mean diff 1.0–3.1).

- **Measured per-building static floor**: on the seeded Cliffside Harbor plan (20 buildings, 18 live meshes plus 2 rope bridges) the settled building bases previously emitted 282 merged-static meshes and 172 casters = 454 static draw passes, 4–24 meshes per building (mean ~16 material batches / ~25 passes including shadow). After the change the hidden per-building templates are replaced by four shared-material buckets with 64 static meshes and 53 casters = 117 passes (~6.5 passes per building amortized) plus 75 remaining dynamic per-building pieces (smoke puffs, laundry cloths, windmill sails, lighthouse beam).
- **How it works**: `mergeOwned` still bakes each building independently into a hidden reusable template. `mergeStaticRoots` (`batch.ts`, `keepSources` + cached prepared vertex arrays) bakes the settled templates into balanced `village-building-batch-{0..3}` groups, collapsing shared material + shadow-flag variants across buildings (including all ink meshes into one per bucket). Templates stay attached for names, dynamic children, disposal and lifecycle rebuilds; popping buildings and ruins stay local (pop-in still scales the isolated wrapper; ruin rubble overlays work), and construction omits roof/chimney tiers through `composition.tiers.roof` so roof hiding survives merging. Lifecycle changes swap only that building's template and re-bake only its one bucket.
- **Why four buckets**: a single global bucket gave 973 calls but a lifecycle/pop re-bake took ~20 ms and pushed the `speed_4x` p95 frame over budget during simulation placements. Four buckets keep re-bake work to roughly one quarter of the geometry; the extra ~95 bucket passes still leave ~540 calls of headroom below 1600.
- **Remaining hot spots**: `speed_4x` is now ~1057–1060 peak calls. Building bucket overhead is ~117 passes plus ~75 dynamic building props; the rest is territory/resource overlays (~110), high-water washes (~50), harbor dock/awning mixed shadow-flag variants (~31 main / 13 shadow), resident rigs/goods, and per-building lifecycle/wear overlays (scaffolding, rubble, scorch/moss). The live inn adapter remains a local per-building mesh outside the harbor preset. Next batching targets are the overlay/wash layers and reducing buckets or using incremental buffer updates to reclaim the ~95 bucket passes.

### Tradeoffs and remaining gaps

- **Catch-up pose dt**: on extreme visible stalls, coalesced rig animation is clamped to FigurineCritter's 0.1 s max visual step per frame (previously 20 chunks of 40 ms could advance 0.8 s of micro-animation). Simulation and choreography advance identically; at normal 4× 60 fps cadence the final pose dt equals the old sum. If slow 4× hardware slides visibly, the rig update API should accept split time chunks without re-solving IK.
- **Shadow cadence**: moving shadows (boats, critters, crane) refresh every 4 frames; at 60 fps the lag is ~67 ms, and longer on very slow frames. Static building/terrain shadows are unchanged. On low tier shadows remain disabled.
- **Lantern pool**: only the four strongest/nearest visible glow sources receive a real PointLight at once; distant dusk glows are omitted rather than varying shader light counts.
- **Distance detail**: building wear overlays and harbor line/bobber/fish detail hide at overview distance (>14 units). This saves draw calls without hiding work cues (workers, carried cargo, boats, crane, scaffold, garden actors), but close-up-only details are not visible from the far overview.
- **Draw-call floor**: the mesh layer now shares settled building static geometry across four cross-building buckets (~6.5 draw passes per building amortized, 117 total for the seeded harbor) while keeping per-building templates for pop-in, disposal, ruin visibility and lifecycle rebuilds; construction roof/chimney tiers are gated by `composition.tiers.roof`. Remaining draw-call sources are overlays, washes, harbor variants, resident rigs/goods, dynamic building props and the four bucket overhead (~95 extra passes versus one global batch). Harbor crane loads and transfer crate still keep individually named slat/fish meshes for craft tests.
- **Other residual one-off compilation**: first-ever blueprint/fire/lifecycle overlay material variants can still compile on first use; they are short (≤ ~0.1 s observed on M1 Max) and no longer recurring multi-second stalls.
- **Hardware scope**: measured on desktop Apple M1 Max hardware Chrome; physical phone frame pacing remains open. Dev-server runs must not overlap source edits, because Next.js hot reload remounts the scene and invalidates frame/program samples.
