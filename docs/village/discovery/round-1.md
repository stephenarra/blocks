# Discovery round 1 — First watchable pass: Cliffside Harbor & Harbor Bend

Date: 2026-12-23. Branch: `main` (working tree). Evidence: `docs/village/discovery/round-1/` (summary in [`evidence.json`](round-1/evidence.json)).

## Overall impression

The watercolor identity reads strongly: warm roof varieties, ink contours, paper grain, sea ribbons, the waterfall focal, fenced gardens and hazed cliff shelves all hold together as one hand-made place. The 0 → 90 s Cliffside run changes the island from a quiet hamlet into a working harbour settlement with visible roads, a channeled garden, smoking bakeries/kilns, haulers and desire trails — the promise of a living settlement is visibly kept. The weaker reads are around **silence and reuse**: a damaged crossing still looks like a complete bridge, four similar tall conical towers compete as landmarks, and two large flat fields (Cliffside’s north-west shelf and Harbor Bend’s south-west meadow) read as leftover ground. On phones the opening frame wastes a lot of screen on dark sky and empty sea.

## Scenarios reviewed

| Layout / save | Seed | Seconds stepped | Notes |
| --- | --- | --- | --- |
| `cliffside-harbor` | 42 | 0 | default + phone (390×844) |
| `cliffside-harbor` | 42 | 90 | stepped replay save from `settlement-fed` playtest |
| `cliffside-harbor` | 42 | 8 | hand-edited: `damage_bridge(10,15)` + `place_structure(garden 8,15)` + step 8 s |
| `harbor-bend` | 42 | 0 | default + phone (390×844) |

Commands run:

```bash
npm run village -- inspect --seed 42 --json
npm run village -- inspect --seed 42 --layout harbor-bend --json
npm run village -- screenshot --seed 42 --layout cliffside-harbor --out docs/village/discovery/round-1 --prefix cliffside-harbor- --json
npm run village -- screenshot --seed 42 --layout cliffside-harbor --width 390 --height 844 --out docs/village/discovery/round-1 --prefix cliffside-harbor-phone- --json
npm run village -- screenshot --seed 42 --layout harbor-bend --out docs/village/discovery/round-1 --prefix harbor-bend- --json
npm run village -- screenshot --seed 42 --layout harbor-bend --width 390 --height 844 --out docs/village/discovery/round-1 --prefix harbor-bend-phone- --json
npm run village -- playtest --goal all --json
npm run village -- playtest --goal legibility --json
npm run village -- apply --file docs/village/discovery/round-1/round-1-actions.json --seed 42 --layout cliffside-harbor --out save-edited.json --json
npm run village -- screenshot --file save-edited.json --out docs/village/discovery/round-1 --prefix cliffside-harbor-edited- --json
```

Playtest evidence: **baseline 5/5 pass** (79 deliveries over 90 s; trails max level 3; census 8 → 30) and **legibility 4/4 pass**. Full results are in [`evidence.json`](round-1/evidence.json).

## Findings by lens

### Leftover space

- **Cliffside north-west plateau** (behind the red-white lighthouse, roughly cells 3–7 × 4–8) is a large bare grey-brown shelf with no grass, path, prop or activity. It is the largest dead patch in the default view. See [`cliffside-harbor-northwest-plateau-crop.png`](round-1/cliffside-harbor-northwest-plateau-crop.png).
- **Harbor Bend south-west meadow** (west/south of the rope bridge) is a wide empty lawn with wildflowers and two willows only; by contrast Cliffside’s west bank holds the fenced garden and a cottage. See [`harbor-bend-southwest-meadow-crop.png`](round-1/harbor-bend-southwest-meadow-crop.png).
- Cliffside garden corner, channel in the 90 s run, and bank edges show good deliberate ground use; they prove what the empty fields could become.

### Edges and thresholds

- Shoreline foam arcs and bank-to-water transitions read cleanly; garden fences and cliff-foot paths are legible.
- The cliff top edge at the north-west shelf jumps from grass to flat bare grey with little transition, making the shelf feel pasted on. Cliff walls otherwise read as layered strata.

### Active frontage

- Cliffside’s main route from the rope bridge to the store, docks and garden has walkers, haulers, window glow and lamps; the 90 s run has 5 working and 5 walking residents observed at snapshot, with 5 hauling at times.
- Harbor Bend’s east cluster has frontage along the path and harbour; the west-bank cottages sit back from the bridge route with no visible path side activity at 0 s (residents start resting, so this needs a stepped Harbor Bend check in round 2).

### Desire lines

- `legibility-desire-path` passes (max trail wear 3, peak 4). In the 90 s capture, worn ochre bands connect bridge → homes → garden → quay and read clearly against grass.
- Even the 8 s edited capture already shows a fresh warm path from the new garden toward the bridge, which makes edits feel consequential.

### Hierarchy

- Route hierarchy is good: one clear bridge-to-village–to-quay spine, side paths to gardens/cliffs.
- **Landmark hierarchy is diluted.** Cliffside carries four similar tall stone/conical towers (north-west lighthouse, central stone tower, east cliff stone tower, plus the windmill with small sails) and a chapel spire; Harbor Bend repeats two similar stone towers alongside a windmill. At overview zoom the towers read as interchangeable “tower” shapes; the windmill sails are a small cue. See [`harbor-bend-towers-crop.png`](round-1/harbor-bend-towers-crop.png).
- The harbor storehouse/kiln 90 s cluster packs roofs tightly; it reads as a dense old-town block, but several adjacent roofs overlap visually and begin to hide path frontage.

### Landmarks and vistas

- The waterfall plus pool is the strongest focal in both layouts; overview framing reads the whole island clearly.
- Cliffside reads convincingly as a **cliffside harbor** (lighthouse on the west shelf, waterfall gorge, waterfall-side quay, docks on the south-east cove).
- Harbor Bend reads as a river-bend village, but the “bend” is mostly the river’s curve; the bay/quay silhouette is not yet distinct from Cliffside’s cove at overview zoom.

### Topography

- Terraces, stair cuts and cliff shelves make real vertical routes; the rope bridge as the only crossing gives the settlement a legible choke point (confirmed by `legibility-bridge-route` passing after a damaged crossing reopens).
- Topography currently changes routes more than it changes *scenes*: several stair cuts and cliff faces repeat the same grey block language.

### Back-of-house

- 90 s Cliffside shows real back-of-house activity: smoking bakery/kiln/smokehouse chimneys, channel-fed garden beds, boathouse and workshop by the quay, docks with sail wedges and a mending/working layering. This is the best “place” evidence in the round.
- At 0 s, back-of-house reads are thin outside the west garden; the quay looks mostly empty until projects complete.

### Green network

- Grass mottling, tufts, wildflowers, willows and garden beds give good softness against the grey cliffs; trees frame the left bank and cliff tops.
- Harbor Bend’s south-west field has the least tree/grove density, reinforcing its empty read. Season variation (winter/high water) was not captured this round — see Deferred.

### Recognition

- **Chapel environs** still read as generic grass and cliff; there is no churchyard signal (low wall, yews, path, headstones or garden edge) around the chapel spire. Matches [RECOGNITION_BACKLOG.md](../RECOGNITION_BACKLOG.md) “Chapel environs”.
- **Mill / water**: residents work the mill (`mill` site), but the watermill beside the waterfall does not read as a wheel-driven mill at gameplay zoom; the wheel is hidden/indistinct against the red roof and cliff. See [`cliffside-harbor-mill-waterfall-crop.png`](round-1/cliffside-harbor-mill-waterfall-crop.png).
- **Harbor yard**: docks, boats and quay store read; adding visible cargo stacks tied to the cargo ledger would strengthen “harbour yard” recognition.

### Life

- Verdict: **worth watching at 1×**. Strong beats: 0 → 90 s growth (8 → 30 census, 14 → 31 placements, 0 → 79 deliveries), new trade buildings (bakery, boathouse, kiln, workshop), smoke, path wear, garden channeling, resident work labels in inspect.
- Residents are tiny at 1280×800 gameplay/overview; cargo is hard to read on a character at default zoom. Inspect/HUD carry the hauling story well, the frame itself less so.
- Harbor Bend 0 s has all 8 residents resting; first-time impulse may be to watch Cliffside instead unless the player steps time.

### Faults

- **Damaged crossing read (fixed this round, R1-1).** Pre-fix, the hand-edited damage-only capture left the rope bridge at `bridge:10,15` visually identical to the open capture; the rope-bridge renderer ignored `bridge.status`, so the only signals were the HUD/inspect “Crossing closed” row and an unrelated hearth flame. Compare pre-fix [`cliffside-harbor-bridge-open-crop.png`](round-1/cliffside-harbor-bridge-open-crop.png) and [`cliffside-harbor-bridge-damaged-crop.png`](round-1/cliffside-harbor-bridge-damaged-crop.png). After the fix, a damaged span drops its three centre boards, tips the neighboring boards, breaks the mid-span hand/guard ropes and hangs red-orange closure slats on both approaches — legible at overview zoom: [`cliffside-harbor-bridge-damaged-fixed-crop.png`](round-1/cliffside-harbor-bridge-damaged-fixed-crop.png), [`cliffside-harbor-edited-gameplay.png`](round-1/cliffside-harbor-edited-gameplay.png). This closes the “Contradictory reads” anti-goal gap for the most consequential edit a player can make.
- **HUD “Villagers” vs drawn cast:** at 90 s census population is 30 while only 12 resident rigs exist (visible cast cap 12). The HUD labels census population as “Villagers”; a spectator who counts people sees a different number. Inspect/playtest evidence is honest (`census.population` vs `census.residents`), but the HUD copy merges them.
- **Home occupancy undercounts residents in inspect:** at 0 s only 3 of 8 residents map to an inspected `homes` site (five starter `homeNodeId`s are fallback walkable nodes, not home sites); at 90 s it is 8 occupants for 12 residents across 13 home sites (capacity 33). The `homes-occupied` playtest still passes, so this gap can hide.
- Phone framing (390×844): the island occupies roughly the middle third vertically; a dark grey sky/vignette slab fills the top ~20% and empty sea the bottom third. See [`cliffside-harbor-phone-gameplay.png`](round-1/cliffside-harbor-phone-gameplay.png) and [`harbor-bend-phone-gameplay.png`](round-1/harbor-bend-phone-gameplay.png).
- No obvious still-frame z-fighting, broken seams or missing geometry appeared in the desktop/phone captures; orbit shimmer was not tested this round.

## Top proposals (delight × frequency ÷ cost)

| Rank | Id | Proposal | Layer (sim / layout / presentation) |
| --- | --- | --- | --- |
| 1 | R1-1 | **Make damage/repair legible on the crossing itself.** Have the rope-bridge builder read `bridge.status` (sag/tilt span, missing or askew planks, dropped rail, red cloth marker) so a closed crossing looks closed at overview zoom; keep HUD “Crossing closed” in sync. Cheap trust win on a high-consequence edit. **Shipped this round.** | presentation (`cliffsideFeatures.ts` / bridge marker) |
| 2 | R1-2 | **Put the two leftover fields to work.** Give Cliffside’s NW shelf a purposeful read (beacon yard, rock/scree with a lookout path, or small sheep/wood yard) and Harbor Bend’s SW meadow a garden/orchard edge, grove or home frontage; keep at least one large open green as contrast. | layout + presentation |
| 3 | R1-3 | **Cut landmark repetition and set hierarchy.** Differentiate the tall silhouettes by role (bigger windmill sails, striped lighthouse + lamp/beam, banner/tower cap, crocketed chapel spire); remove or demote the duplicate stone tower so each layout has one unmistakable landmark and one secondary one. | layout + presentation |
| 4 | R1-4 | **Fix the phone opening frame.** Fit the default gameplay camera to portrait so the island fills more height, reduce the dark sky slab, and bias framing upward away from empty sea; verify at 390×844 with HUD hidden and visible. | presentation (`cameraFocus` / atmosphere) |
| 5 | R1-5 | **Make census vs cast honest in the HUD.** Label census as “Census” or “Villagers (census)” and show “Seen”/residents or “Walking” nearby; align starter resident `homeNodeId`s with actual home sites (or expose unhoused explicitly) so home occupancy adds up. | sim data + HUD copy |
| 6 | R1-6 | **Give the chapel a churchyard read and the mill a working wheel.** Add low wall/yew/path cues around the chapel and make the mill wheel/water splash visible beside the fall; tie both to existing landmark/site cells, no new sim rules. | layout + presentation |
| 7 | R1-7 | **Watch growth density past 90 s.** The 90 s roof cluster already overlaps shoulders and hides frontage; run 180 s + a second seed before adding role budgets (e.g. cap opportunistic homes near the main path, leave a green gap). | sim (emergence) + layout; monitor first |

## Shipped this round

- **R1-1 — damaged crossing read.** `cliffsideFeatures.ts` now keys the rope-bridge sync on `bridge.status` and renders a damaged span with collapsed/tipped centre boards, missing mid-span hand and guard ropes, and red-orange closure slats on both approaches. Open spans are unchanged. Covered by the new test in `cliffsideFeatures.test.ts` (`rebuilds a rope bridge when its crossing is damaged so the closed span reads as broken`).
- Discovery evidence set and this report; round-1 evidence rows added to [RECOGNITION_BACKLOG.md](../RECOGNITION_BACKLOG.md).

## Deferred

- Round 2: Harbor Bend stepped 90 s and 180 s; a second seed; a bridge-repair completion capture (before/during/after repair).
- Season passes (winter / high water) — not captured.
- Orbit-flicker/perf scenario (`npm run village:perf`) and HUD-visible phone review.
- Role-mix measurement over longer runs before changing budgets.

## Before / after

- Before (0 s, desktop): [`cliffside-harbor-gameplay.png`](round-1/cliffside-harbor-gameplay.png), [`cliffside-harbor-overview.png`](round-1/cliffside-harbor-overview.png)
- After (90 s, desktop): [`cliffside-harbor-90s-gameplay.png`](round-1/cliffside-harbor-90s-gameplay.png), [`cliffside-harbor-90s-overview.png`](round-1/cliffside-harbor-90s-overview.png), detail [`cliffside-harbor-90s-village-crop.png`](round-1/cliffside-harbor-90s-village-crop.png)
- Harbor Bend (0 s): [`harbor-bend-gameplay.png`](round-1/harbor-bend-gameplay.png), [`harbor-bend-overview.png`](round-1/harbor-bend-overview.png)
- Hand-edited bridge damage + new garden (8 s): [`cliffside-harbor-edited-gameplay.png`](round-1/cliffside-harbor-edited-gameplay.png), [`cliffside-harbor-edited-overview.png`](round-1/cliffside-harbor-edited-overview.png) (recaptured after R1-1)
- Bridge read before/after: open [`cliffside-harbor-bridge-open-crop.png`](round-1/cliffside-harbor-bridge-open-crop.png) → pre-fix damaged [`cliffside-harbor-bridge-damaged-crop.png`](round-1/cliffside-harbor-bridge-damaged-crop.png) → fixed damaged [`cliffside-harbor-bridge-damaged-fixed-crop.png`](round-1/cliffside-harbor-bridge-damaged-fixed-crop.png)
