# Recognition and role mix backlog

Tracked ideas from [discovery](DISCOVERY.md) and [Little City discovery round 1](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/discovery/round-1.md). Not scheduled work — **prioritize in discovery rounds** and promote to [NEXT.md](NEXT.md) or sim-author when evidence supports it.

## Role budgets

**Problem:** Without caps or street ranking, commerce and “inn” energy can dominate every route; housing reads as an afterthought.

**Direction (sim / emergence):**

- Rank edges or sites by traffic, centrality, or “main route” facts ([`fields.ts`](../../packages/core/src/village/sim/fields.ts), settlement readouts).
- Gate store/inn opportunistic roles to arrival corridors, harbour fronts, or ranked streets — not every lane.
- Keep homes and gardens valid on side paths; show plain dwelling activity there.

**Proof:** Discovery screenshots + census/HUD trade mix over 180s; optional new playtest goal when stable.

## Recognition (place reads as itself)

| Trope | Player expectation | Layers to touch |
| --- | --- | --- |
| Harbour yard | Hoist, cargo, dockers when deliveries land | presentation + sim cargo moments |
| Chapel environs | Churchyard vs farm paddock | placement attachments, garden/fallow rules |
| Mill / water | Wheel motion tied to production | sim tech + `buildings` motion |
| Orchard / garden grid | Fruit trees, baskets — not generic trees | building registry / garden sites |
| Village green | Open grass faced by multiple homes — social focal | emergence + dressing |
| Civic vs cottage skyline | Chapel/windmill/tower tiers | already in [AUTHORING.md](AUTHORING.md); enforce in review |

## Visible work

**Problem:** Settlement can look busy while **work types** (milling, hauling, repair, project build) are hard to name.

**Direction:**

- Tie visual beats to inspect events already in trace/visual contract (delivery, project phase, crossing repair).
- Prefer one strong read per site over many weak props.

## Earned spectacle (later)

Market day, seasonal feast, or crossing opening as short **spectator beats** — only if triggered by real sim state (not timer cosmetics). Track under ecosystem/emergence; avoid [ANTI_GOALS](ANTI_GOALS.md) “activity without consequence.”

## From round 1 (2026-12-23)

Evidence: [discovery/round-1.md](discovery/round-1.md), [discovery/round-1/evidence.json](discovery/round-1/evidence.json).

- **Leftover ground:** Cliffside’s north-west lighthouse plateau and Harbor Bend’s south-west meadow read as empty fields in every default view (R1-2).
- **Landmark hierarchy:** four similar tall conical towers compete on Cliffside; differentiate windmill/lighthouse/tower/chapel silhouettes and drop duplicates (R1-3).
- **Recognition gaps:** chapel has no churchyard read; the mill wheel beside the waterfall is hard to see at gameplay zoom. Add churchyard cues and a readable wheel/splash (R1-6).
- **Harbor yard:** docks and boats read, but cargo stacks tied to ledger deliveries would strengthen the quay story.
- **Growth density:** watch the 90 s roof cluster; roofs begin to overlap shoulders and hide path frontage. Check 180 s and another seed before role-budget changes (R1-7).
- **Damaged crossing read:** shipped in round 1 — damaged spans now show a collapsed gap, broken mid-span ropes and red-orange closure slats (`cliffsideFeatures.ts`, covered by `cliffsideFeatures.test.ts`), so a closed crossing reads broken without opening the HUD. See [round-1](discovery/round-1.md) before/after crops.
- **Non-recognition faults still open:** phone framing wastes height on dark sky/sea (R1-4); HUD “Villagers” shows census (30) while 12 rigs exist and inspect home occupancy undercounts starter residents (R1-5).