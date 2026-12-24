# Village discovery rounds

Periodic structured reviews to find what the settlement is missing — empty ground, wrong role mix, weak recognition, dull spectating — without guessing in isolation. Process adapted from [Little City discovery §21](https://github.com/yaoderek/littlecity.io/blob/main/docs/superpowers/specs/2026-11-19-little-city-design.md).

## When to run

- After a large craft or emergence push.
- Before declaring a milestone “watchable” in [NEXT.md](NEXT.md).
- When playtests pass but the village still feels samey or hollow.

## Round steps

1. **Pick scenarios.** At minimum: default seed `42` on `cliffside-harbor`, `harbor-bend`, and one hand-edited save (bridge damage, new dock, or garden expansion). Optionally step 90–180 s before captures.
2. **Capture evidence.**
   ```bash
   npm run village -- screenshot --seed 42 --layout cliffside-harbor --json
   npm run village -- screenshot --seed 42 --layout harbor-bend --json
   npm run village -- playtest --goal all --json
   npm run village -- playtest --goal legibility --json
   ```
   Copy PNGs and a short inspect/playtest summary into `docs/village/discovery/round-N/` (create per round).
3. **Review through lenses** (below). For each lens, note faults and one-line proposals.
4. **Curate.** Score proposals: **delight × how often players see it ÷ cost**. Drop duplicates; check [RECOGNITION_BACKLOG.md](RECOGNITION_BACKLOG.md) and [NEXT.md](NEXT.md).
5. **Implement** top items in sim, layout, or presentation per [SIMULATOR.md](SIMULATOR.md) ownership.
6. **Refute.** New rules must not fail [ANTI_GOALS.md](ANTI_GOALS.md); add or extend playtests when the promise is player-visible.
7. **Log.** Copy [discovery/round-template.md](discovery/round-template.md) to `discovery/round-N.md` with before/after links.

## Review lenses

Use these headings in every round (from Little City, translated for settlement sim):

| Lens | Question |
| --- | --- |
| **Leftover space** | Is outdoor ground doing something (yard, trail, fallow, garden edge) or reading as dead? |
| **Edges and thresholds** | Do shores, paths, walls, and building feet show clear transitions? |
| **Active frontage** | Do paths past homes/stores show work, cargo, or faces — not blank backs? |
| **Desire lines** | Do worn trails match where residents actually walk ([legibility-desire-path](PLAYER_PROMISES.md))? |
| **Hierarchy** | Is there a readable main route vs side paths; civic vs domestic scale? |
| **Landmarks and vistas** | Chapel, mill, lighthouse, crossing — legible from overview? |
| **Topography** | Cliffs, stairs, harbour bend — does terrain change routes and scenes? |
| **Back-of-house** | Woodpiles, gardens, repair sites behind pretty fronts? |
| **Green network** | Trees, meadows, season reads — not flat wallpaper? |
| **Recognition** | Does this combo read as the thing we name (mill, harbour, churchyard)? |
| **Life** | Deliveries, projects, reactions, critters — worth watching at 1×? |
| **Faults** | Glitches, HUD lies, orbit shimmer, role spam ([ANTI_GOALS.md](ANTI_GOALS.md))? |

## Outputs

- `docs/village/discovery/round-N.md` — narrative + ranked proposals.
- `docs/village/discovery/round-N/*.png` — optional screenshot copies.
- New or updated rows in [RECOGNITION_BACKLOG.md](RECOGNITION_BACKLOG.md).
- New playtest goals only when a promise should stay true in CI ([PLAYER_PROMISES.md](PLAYER_PROMISES.md)).

Reference: [Little City round 1 example](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/discovery/round-1.md).