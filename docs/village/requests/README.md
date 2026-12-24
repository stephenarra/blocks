# Village requests queue

When implementation is blocked by a frozen contract, or **player-facing copy does not match behavior**, add a short markdown file here: `<topic>.md`.

Pattern from [Little City `docs/swarm/requests/`](https://github.com/yaoderek/littlecity.io/tree/main/docs/swarm/requests):

- What you tried to do
- What blocked you (file/API/invariant)
- What change would unblock it (signature or rule)
- Local workaround, if any
- Link to [PLAYER_PROMISES.md](../PLAYER_PROMISES.md) row if it is a copy/behavior drift

Agents: do **not** edit frozen layers without owner agreement ([WORKFLOW.md](../WORKFLOW.md)); file here and note the request in your handoff.

## Catalogue ↔ code drift

When [VILLAGE.md](../../VILLAGE.md), the HUD, or [VISUAL_READ_CONTRACT.md](../VISUAL_READ_CONTRACT.md) says X but inspect/playtest shows Y:

1. Fix the code if the doc is right.
2. Fix the doc if the code is intentionally newer.
3. If both are wrong, fix code and add a playtest row in [PLAYER_PROMISES.md](../PLAYER_PROMISES.md).

Keep open drifts listed in this folder until resolved; close by deleting the request file in the same PR that fixes it.

## Active requests

*(None yet — add files as `topic.md`.)*