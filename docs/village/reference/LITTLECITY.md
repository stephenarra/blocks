# Little City — reference notes

External project: [yaoderek/littlecity.io](https://github.com/yaoderek/littlecity.io) — block toy town, rule catalogue, hand-drawn shader pipeline.

Blocks Village is a **settlement simulation** on a fixed place (24×24), not a block Auto resolver. We adopted **process and quality** patterns, not their core mechanics.

## What we imported (in-repo)

| Little City idea | Blocks home |
| --- | --- |
| Anti-goals | [ANTI_GOALS.md](../ANTI_GOALS.md) |
| Gate vs full tests | [VERIFICATION_TIERS.md](../VERIFICATION_TIERS.md), `npm run check:village:full` |
| Discovery rounds + lenses | [DISCOVERY.md](../DISCOVERY.md), [discovery/round-template.md](../discovery/round-template.md) |
| Craft rubric + orbit review | [CRAFT_REVIEW.md](../CRAFT_REVIEW.md) |
| Player promise ↔ tests | [PLAYER_PROMISES.md](../PLAYER_PROMISES.md) |
| Catalogue drift queue | [requests/README.md](../requests/README.md) |
| Role budget / recognition ideas | [RECOGNITION_BACKLOG.md](../RECOGNITION_BACKLOG.md) |

## Worth reading there

- [Design spec](https://github.com/yaoderek/littlecity.io/blob/main/docs/superpowers/specs/2026-11-19-little-city-design.md) — goals, derived vs saved, glossary
- [Swarm master plan](https://github.com/yaoderek/littlecity.io/blob/main/docs/superpowers/plans/2026-11-19-little-city-swarm-master.md) — domain owners, gates
- [CONTRACTS.md](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/CONTRACTS.md) — glob discovery, frozen APIs
- [ART.md](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/ART.md) — generator vs renderer split
- [steady-ink.md](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/steady-ink.md) — camera flicker methodology
- [test-diet.md](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/test-diet.md) — CI tiering under parallel agents
- [discovery/round-1.md](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/discovery/round-1.md) — example round output

## Deliberately not ported

- Block Auto kinds, 48×48 grid, two-stage ShapePlan/DressingPlan resolve
- Pure toy (no economy); glob-only rule registry instead of `BUILDING_DEFINITIONS`
- First-visit auto “grow a town” (product decision; see [RECOGNITION_BACKLOG.md](../RECOGNITION_BACKLOG.md) for spectacle ideas)