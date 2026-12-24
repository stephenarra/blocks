# Village verification tiers

Two speeds: a **gate** on every change, and a **full** pass before release or after large agent runs. Pattern borrowed from [Little City test diet](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/test-diet.md); commands are Blocks-specific.

## Gate (default)

Use on every village touch and in agent loops.

```bash
npm run check:village
```

Runs: `@blocks/core` build, village core unit tests, web typecheck, `village-engine` + asset/author tests, sim-author script test, screenshot CLI tests, playtest unit tests.

Add for visual or live craft changes (same turn, before done):

```bash
npm run village -- screenshot --json    # dev server + Playwright; open PNGs
npm run village -- playtest --json      # baseline five goals
```

Optional fast headless smoke:

```bash
npm run village -- inspect --seed 42 --json
```

## Full (release / overnight)

Heavier headless and live checks. Requires no extra env flag today — run the script:

```bash
npm run check:village:full
```

This runs the gate, then:

- `npm run village -- playtest --goal all --json` — baseline settlement goals
- `npm run village -- playtest --goal legibility --json` — decision-trace / desire-path / notice-edit / bridge-route goals
- `npm run village:community -- --seed 42 --layout all --json`
- `npm run village:ecosystem -- --seed 42 --seconds 180`

When the dev server and Playwright are available, add manually:

```bash
npm run village:perf -- --channel chrome --gpu --frames 150 --out .village-proof/perf-latest.json
npm run village:visual-proof
```

Use `--allow-skip` on perf only when explicitly opting out of a missing browser stack — never to accept new budget violations or missing baselines ([WORKFLOW.md](WORKFLOW.md)).

## When to use which

| Situation | Tier |
| --- | --- |
| Single-file sim or registry fix | Gate |
| New building, season, or postprocess | Gate + screenshot + open PNGs (phone + desktop if craft changed) |
| Discovery round merge | Full + screenshots into `docs/village/discovery/` |
| Multi-agent overnight swarm | Full + update [requests/](requests/README.md) and [NEXT.md](NEXT.md) status |

## Agent checklist (“done”)

1. `npm run check:village` green.
2. If drawing or layout changed: viewed HUD-hidden screenshots from two angles (and phone size when craft changed).
3. If sim or HUD copy changed: [PLAYER_PROMISES.md](PLAYER_PROMISES.md) still true or [requests/](requests/README.md) filed.
4. If contracts blocked you: `docs/village/requests/<topic>.md` with what you need and local workaround.