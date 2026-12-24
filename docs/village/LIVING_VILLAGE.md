# Living village (single simulation)

> Not the retired WorldSim plan in [archive/worldsim/LIVING_VILLAGE.md](archive/worldsim/LIVING_VILLAGE.md).

`/village` runs one simulation profile. There are no player-facing layer
toggles or URL flags for settlement growth, landscape memory or emergent
resident life.

## What is always on

| Capability | Former flag | Role |
| --- | --- | --- |
| Settlement growth | `ecosystem` | Housing, census, trades, civic projects, material economy |
| Landscape memory | `landscape` | Irrigation, desire-path wear, fallow beds, footfall evidence |
| Resident life | `emergent` | Utility AI drives, skills, local memory, micro-reactions, smart-object advertisements |

Headless harnesses may still use `simProfile: 'logistics-only'` (formerly
`ecosystem=0`) as a regression control arm. That mode is not exposed on the
live page.

## Persistence

One save slot per layout (`blocks.village.v2` plus layout suffix). Older
layer-specific sibling keys are read once for migration, then writes go to the
canonical key.

## Harness URL parameters

| Parameter | Purpose |
| --- | --- |
| `seed` | Deterministic seed (default 42) |
| `layout` | Starter place (`cliffside-harbor` default, `harbor-bend`) |
| `hud=0` / `hideHud=1` | Hide HUD for watching or capture |
| `studio=<id>` | Optional Hero Studio harness |

Legacy `ecosystem`, `landscape` and `emergent` query parameters are ignored on
`/village`.

## Design targets (spectator experience)

See [FOUNDATION.md](FOUNDATION.md) and [ECOSYSTEM.md](ECOSYSTEM.md). The living
profile should make growth and friction readable without opening inspect:

- Repeated work or blocked access should accumulate visible evidence and
  stakes, not only `store_satisfied` rest at home.
- Player obstruction should trigger access-restoration pressure before
  residents default to idle at home.
- The HUD ledger describes settlement state (census, trades, deliveries), not
  internal layer names.

**Obstruction response** (core): idle residents with cut-off duty targets stay at
their current node instead of walking home; unreachable produce/store targets
accelerate project demand via `observeUnreachableDutyTargets`. If an edit seals
a resident's cell on every side by removing the bordering walkable cells (for
example four cottages around them), topology reconciliation relocates them to
the nearest serviced node from the previous graph instead of leaving them
trapped. Closed crossings between cells that still exist remain route cuts and
waiting. Pre-existing saves with a sealed resident replay their edit log once
on load to heal.

**Growth-aware idle** (core): `villageSettlementLaborPressure` keeps
`no_reachable_work` ahead of `store_satisfied` rest while census, materials or
selected civic work still need labor. In the unified idle arena, logistics
proposals compete with resident-life proposals on one score, so a personal life
action (rest, warm, socialize, eat, explore) filters out non-project logistics
work while project proposals stay eligible. When growth pressure remains
(housing lookahead, the materials target or a selected unfinished project),
`ensureIdleRest` does not send a `store_satisfied` resident home; the resident
stays available for settlement work instead.

**Legibility** (HUD): the stats ledger and header use
`villageHudBuildingTowardLabel` for a single “building toward” line derived
from active projects, gathering/census housing pressure, blocked routes and
closed crossings, and waiting or working sites. The view projects census and
housing pressure from the existing core population/home sites without adding
simulation rules.