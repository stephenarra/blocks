# Village player promises

Player-facing claims (HUD, [VILLAGE.md](../VILLAGE.md), Almanac copy) should be **provable headlessly** or listed as a known gap in [requests/](requests/README.md). Little City keeps catalogue sentences honest with scenario tests ([guide requests](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/requests/guide.md)); we use playtest goals and inspect fields.

When you add or change copy, update this table or file a request.

## Settlement health (baseline playtest)

| Promise (spectator view) | Proof | Command |
| --- | --- | --- |
| Village feeds itself over ~90s | `settlement-fed` | `npm run village -- playtest --goal settlement-fed --json` |
| Homes fill with residents | `homes-occupied` | `--goal homes-occupied` |
| People walk and work, not idle forever | `community-active` | `--goal community-active` |
| Crossing can open for traffic | `crossings-open` | `--goal crossings-open` |
| Growth projects appear under living profile | `ecosystem-projects` | `--goal ecosystem-projects` |
| All five above | `all` / `baseline` | `--goal all` |

Replay envelopes: `.village-proof/playtests/`. Resume: `npm run village -- inspect --file <replay> --json`.

## Legibility (opt-in playtest suite)

| Promise | Goal id | Command |
| --- | --- | --- |
| Residents leave decision traces when reconsidering | `legibility-decision-trace` | `npm run village -- playtest --goal legibility --json` |
| Desire paths concentrate from foot traffic | `legibility-desire-path` | same |
| Edits trigger noticeable reactions | `legibility-notice-edit` | same |
| Bridge repair restores a comparable route | `legibility-bridge-route` | same (damages primary crossing at run start) |

See [PLAN_DECISION_LEGIBILITY.md](PLAN_DECISION_LEGIBILITY.md). Default `--goal all` is **baseline only**; full tier runs legibility too ([VERIFICATION_TIERS.md](VERIFICATION_TIERS.md)).

## HUD and contract (manual + inspect)

| Promise | Inspect / live check | Automated today |
| --- | --- | --- |
| Problems show only when true (e.g. closed crossing) | `bridgeOpen`, shortage fields | Partial via playtests |
| Dock needs bank beside water | placement validator | `world` / placement tests |
| Layout name matches starter place | `layout`, Almanac | `layouts.test` / query tests |
| Sim speed 1×/2×/4× / Pause | HUD + `session` step parity | `session.test.ts`, `runtime.test.ts` |
| Presentation matches sim census/deliveries | `visual-proof` milestones | `npm run village:visual-proof` (browser) |

## Adding a new promise

1. Add a playtest goal in [`playtest.ts`](../../apps/web/src/village-engine/playtest.ts) if the claim is macro and seed-stable.
2. Or add a unit test on inspect fields / placement validators.
3. Register the row here.
4. If copy ships before proof, add `docs/village/requests/<id>.md` explaining the gap and target test.