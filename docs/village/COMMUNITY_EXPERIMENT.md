# Village community experiment

A repeatable headless comparison for the live `/village` village simulation.
It uses the same seed, authored layout, fixed 0.02 s clock and starter resident
cohort to compare one central store with two local stores, then applies one
mid-run bridge damage to both branches and records early/late matched windows.

No simulation rule, handoff policy, rumor, word-of-mouth state or renderer
feature is added by this experiment. Place changes use the existing authoritative
runtime/place resolver; stepping, traces and causal events use the existing core
village harness. Results keep metric families separate and compute no
composite score.

## Command

```bash
npm run village:community -- --seed 42 --layout all
npm run village:community -- --seed 42 --layout all --json
npm run village:community -- --seed 42 --layout harbor-bend --duration 120 --mid-run 60 --out .village-proof/village-community.json
```

Options: `--seed N` (default 42), `--layout cliffside-harbor|harbor-bend|all`
(default `all`), `--duration N` (default 120 s), `--mid-run N` (default 60 s),
`--sample N` (reporting metadata, default 0.5 s), `--events` (include the full
collected trace in JSON), `--out PATH`, `--json`, `--help`.

The default run takes a few seconds, runs both authored layouts and prints a
compact summary. Headless Node runs do not read or write browser storage. The
run never commits changes.

## What the experiment does

1. **Shared starter context.** Builds the authored layout once per layout with
   `createVillageRuntime`, records the starter cohort/home allocation from its
   observation, and selects the primary crossing by the largest observed
   store-to-produce detour when that bridge edge is closed (Cliffside Harbor
   `bridge:10,15`, Harbor Bend `bridge:10,12`).
2. **Central-store branch.** Keeps the authored place untouched. Initial stock
   is the runtime default `{ food: 2, materials: 2 }` in its single store.
3. **Two-local-store branch.** Applies public-equivalent place edits through the
   same runtime:
   - clear the authored central store building with repeated right-click clear
     edits (`eraseAt` / public Build-tool clear) until its block stack is gone;
   - discover valid local `Store` cells deterministically (validated by
     `previewStructure`, avoiding resident home and work-site approach nodes) and
     commit them with `placeStructure("store", cell)`; the two stores minimize
     summed route edges from home and produce nodes to the nearest store;
   - split the same total initial stock evenly across the two local stores
     (`{ food: 1, materials: 1 }` each) via the existing `initialStores` option.
4. **Mid-run public-equivalent edit.** At the midpoint, both branches receive one
   recorded `apply_environment` delta from a real `damageBridgeAt` edit on the
   primary crossing: route edges close, a normal repair site remains, and the
   authoritative layout/revision advances. No direct sim mutation or hidden
   event is used.
5. **Matched windows.** Records early `[0, mid)` and late `[mid, duration)` with
   identical simulation-time boundaries for both branches and both layouts, on
   one 0.02 s fixed clock and the same cohort. The full trace is collected via
   `createVillageHarness`.

### Store-resolution observation (reported, not changed)

Clearing the authored store tower reveals existing resolver behavior on Harbor
Bend: the base resolver promotes a cottage at `(12,5)` as the next base store
site (`store:12,5`, labelled `promoted-base`), so that branch has one typed
placement (`store:11,13`) plus one promoted-base local store. On Cliffside
Harbor clearing the tower leaves no base store, so both local stores are typed
placements (`store:4,13`, `store:9,16`). The report labels store provenance
explicitly; no store policy was changed for this comparison.

## Metrics and evidence semantics

All metric values use the existing finite-number-or-`null` contract: a finite
value including `0` was observed; `null` always carries an `unavailableReason`.
Shares with a zero denominator are `null`, never `0`. Idle/hunger trace churn is
excluded from activity totals and counted separately.

| Family | What is recorded |
| --- | --- |
| Resident time | Per-tick integration of all residents' `activity`: total walking, total waiting, combined walking+waiting, working, resting, plus helper walking/waiting (`task.kind === "handoff"`) and producer awaiting-handoff waiting (`work.phase === "awaiting_handoff"`). Helpers are included in both total and subset fields. |
| Handoffs | Offered/started/completed/canceled counts, unique producers, unique helpers, unique producer-helper pairs, producer partner sequences and partner changes, plus handoff offer/completion concentration by site. |
| Work | `work_started`, `work_completed`, bridge repairs, project completions, and work-completed concentration by site/kind with shares. |
| Delivery | `cargo_delivered` count, delivered cargo, and delivery concentration by site/kind with shares. |
| Stock/ledger | Window-end store/total stock and window ledger deltas (`produced`, `delivered`, `withdrawn`, `consumed`, `lost`). |
| Availability | Layout passable/total edges and produce reachability at the window end, separate from actual observed journeys. |
| Response timing | Mid-run edit context; first observed resident scene-state change (activity/task/travel signature), first route-invalidated/changed event, first task/action event, first delivery event, and first delivery per store from run start. Missing first events are `null` with a reason, not zero. |
| Smaller fixture audit | Separate fixed fixture check described below. |

Each comparison is `treatment (two-local) - control (central)` per matched
window. Families are never combined into one score. Headless framing/viewer
comprehension remains explicitly unavailable; use the HUD-hidden recipe below.

## Seed 42 result (120 s, mid-run edit at 60 s)

Stores: Cliffside Harbor central `store:13,14` vs local `store:4,13` and
`store:9,16`; Harbor Bend central `store:14,9` vs local `store:11,13` (typed)
and `store:12,5` (promoted-base).

| Layout / window | Branch | Walk s | Wait s | Helper walk / wait s | Work | Delivered | Handoff offers / completed | Partner changes | Top work site share | Top handoff offer site share |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Cliffside early | central | 314.50 | 11.44 | 7.44 / 2.00 | 37 | 31 | 4 / 4 | 0 | fishing:17,14 24.3% | fishing:16,17 25.0% |
| Cliffside early | two-local | 249.58 | 35.86 | 23.90 / 5.98 | 43 | 38 | 12 / 12 | 4 | garden:8,16 25.6% | garden:6,16 33.3% |
| Cliffside late | central | 365.92 | 0.00 | 0.00 / 0.00 | 31 | 25 | 1 / 0 | 0 | fishing:17,14 32.3% | garden:6,16 100% (1 offer) |
| Cliffside late | two-local | 228.86 | 12.52 | 10.52 / 1.00 | 27 | 24 | 3 / 2 | 0 | garden:8,16 25.9% | fishing:16,17 33.3% |
| Harbor Bend early | central | 326.48 | 27.48 | 22.48 / 2.50 | 25 | 14 | 7 / 5 | 1 | fishing:18,13 24.0% | fishing:18,13 28.6% |
| Harbor Bend early | two-local | 312.90 | 30.94 | 24.82 / 3.06 | 28 | 20 | 8 / 6 | 3 | garden:7,6 25.0% | fishing:18,13 37.5% |
| Harbor Bend late | central | 386.84 | 12.52 | 10.52 / 1.00 | 21 | 16 | 3 / 2 | 0 | fishing:18,13 33.3% | fishing:18,13 66.7% |
| Harbor Bend late | two-local | 386.40 | 15.00 | 14.00 / 0.50 | 23 | 14 | 0 / 1 | 0 | fishing:15,18 30.4% | none observed (`null`, `no_handoff_offers_observed`) |

Key separate observations from this run (no composite success claim):

- **Cliffside Harbor local stores reduce walking and shift concentration.** Late
  walking is lower by 137.06 s and late walking+waiting combined lower by
  124.54 s, but waiting is higher by 12.52 s and handoffs are more frequent
  early (12 vs 4 offers, all completed) with 4 partner changes vs 0. Work
  concentration is spread across all three garden beds in the late window
  (`garden:8,16` 25.9%); handoff offers concentrate at garden sites early and
  fishing sites late.
- **Harbor Bend two-local is mostly neutral on walking in this comparison.** Late
  walking changes by -0.44 s and walking+waiting by +2.04 s; early delivered
  food is higher (20 vs 14) and early work +3 events. The promoted-base north
  store (`store:12,5`) receives no delivery over the full run (`null` with
  reason), while the typed local store receives 11 s first delivery; its initial
  1 food is consumed and it ends empty. Handoff offers rise from 7 to 8 early
  (partner changes 1→3) and fall from 3 to 0 in the late window.
- **Mid-run bridge damage response.** On Cliffside Harbor two-local, a resident
  route is invalidated immediately at 60 s (`route_invalidated`, then a
  `task_assigned` at +0.02 s); central has no route event in the window, its
  first resident state change is +0.02 s and first task/action event is +0.54 s
  (`travel_arrived`). On Harbor Bend both branches show immediate
  `route_invalidated` at 60 s and a `task_assigned` at +0.02 s, consistent with
  its legal southern land detour. These are observed event timings, not proof of
  viewer legibility.
- **First store response from run start.** Cliffside central first delivery is
  at 9 s; local stores first receive deliveries at 5.52 s and 10 s. Harbor Bend
  central first delivery is 13.52 s; local typed store 11 s; promoted-base store
  no observed delivery (`null`). A missing first delivery is not zero.
- Store end stock: Cliffside central `{food:42, materials:1}` vs local
  `store:4,13 {food:9}`, `store:9,16 {food:35}`; Harbor Bend central
  `{food:18}` vs local `store:11,13 {food:22}`, `store:12,5 {}`.

### Smaller fixture cost audit

`runVillageCommunitySmallerFixtureAudit` runs a tiny coordinate-free fixture
(one producer at `site`, an adjacent helper at `h1`, an unused farther helper,
five store edges, 0.1 s edge travel, 0.2 s handoff, target 1 food, 3.4 s run)
using the existing core harness. The handoff threshold compares producer resume
delay only: solo = 2 × 5 × 0.1 = 1.0 s, shared = 1 × 0.1 + 0.2 = 0.3 s, so the
handoff is selected. Measured over the fixture:

- solo: walking 1.00 s, waiting 0.00 s, combined 1.00 s;
- shared: walking 1.18 s, waiting 0.48 s, combined 1.66 s (helper walking 1.18 s,
  helper waiting 0.20 s, producer awaiting handoff 0.28 s);
- difference: +0.66 s total resident walking+waiting for shared, even though the
  producer resumes earlier. Both scenarios deliver 1 food.

This is a concrete cost-accounting limitation exposed by the fixture (the policy
optimizes producer resume, not total resident walking/waiting including helper
return/delivery). It is reported with evidence only; **no policy was changed**.

## HUD-hidden playtest recipe

Use a fresh isolated save slot per branch so `localStorage` edits do not leak
between runs. Keys: `blocks.village.v2` (Cliffside Harbor) and
`blocks.village.v2.harbor-bend` (Harbor Bend).

1. Start the dev server with `npm run dev` and open the layout at 1×:
   - Cliffside Harbor: `http://localhost:3000/village?seed=42&layout=cliffside-harbor`
   - Harbor Bend: `http://localhost:3000/village?seed=42&layout=harbor-bend`
2. **Central control capture:** leave the authored place untouched. Hide the
   HUD with the on-screen HUD toggle/H key (or reload with `&hud=0` if no edits
   are needed). Record 120 s at 1×, clipping the ordinary work before 60 s and
   the post-damage late window.
3. **Two-local setup (public-equivalent edits, paused at start):**
   - Clear the authored store tower: select **Crossing** (or any non-Land/Water
     tool) and right-click the tower cell twice while its hover label offers
     `Right-click to clear`. Towers are at `(13,14)` Cliffside Harbor and
     `(14,9)` Harbor Bend.
   - Select the **Store** tool and left-click the local cells:
     - Cliffside Harbor: `(9,16)` then `(4,13)`; both become typed local stores.
     - Harbor Bend: clear the tower; the existing resolver promotes the cottage
       at `(12,5)` as a base store site, then left-click the **Store** tool at
       `(11,13)` for the second local store.
   - Pause at the start while doing setup, then resume 1× and hide the HUD (H
     or `&hud=0` after edits persist). Confirm the resulting store sites match
     the headless report if using dev inspection; do not put labels or HUD in
     the captured clip.
4. **Mid-run public-equivalent edit at 60 s:** right-click the primary crossing
   cell to damage it — `(10,15)` on Cliffside Harbor, `(10,12)` on Harbor Bend.
   Use `window.__villageInspect().simTime` only as a timing aid; the edit is
   the same normal Build-tool crossing damage the headless delta records. Keep
   the clip running through repair/reroute to 120 s.
5. Repeat at phone size (390×844) and desktop for framing. Watch for: helper
   residents walking to garden/fishing sites and waiting through transfer,
   producers waiting at the work site, where deliveries and handoffs cluster,
   local store stock, and the visible route/repair response to the crossing
   damage. Do not count labels, a HUD, or animation alone as comprehension.
6. **Unlabeled viewer protocol** (`village-unlabeled-clip-v1`): show the
   HUD-hidden 1× clip to at least two viewers who have not seen this brief or
   report. Ask verbatim: “What changed?”, “Who did something different, and
   why?”, “What happened as a result?”, “What would you try next?” Record
   answers verbatim. Count a viewer as able to explain only if they name cause,
   responding resident/action and consequence in order. Fewer than two viewers,
   missing answers or an unmeasured run is `unavailable`, never success.
   Automated headless output certifies geometry/events only, not readability,
   recognition, phone frame pacing or viewer comprehension.
