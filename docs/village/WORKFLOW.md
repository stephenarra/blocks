# Village workflow

Village lives on `/village` as one local 24×24 sandbox scene rendered by [VillageSandbox.tsx](../../apps/web/src/village-engine/VillageSandbox.tsx) and the Three.js controller in [scene.ts](../../apps/web/src/village-engine/scene.ts).

Before editing:

1. Read [CONTRACT.md](CONTRACT.md) for the live sandbox, SerializedVillage v1 schema, Studio IDs, retired routes and CLI/MCP commands.
2. Read [VILLAGE.md](../VILLAGE.md) for the current controls, tools, simulation and storage contract.
3. Read [HERO_CRAFT.md](HERO_CRAFT.md) before touching buildings, props, critters or `/village?studio=<id>`.
4. Read the relevant plan in [PLAN_WORLD_POLISH.md](PLAN_WORLD_POLISH.md) or [PLAN_HERO_CHARACTER.md](PLAN_HERO_CHARACTER.md) when working in those areas.
5. Check [NEXT.md](NEXT.md) for current status and known debt. Agent notes live in [apps/web/src/village-engine/AGENTS.md](../../apps/web/src/village-engine/AGENTS.md) and [packages/core/src/village/AGENTS.md](../../packages/core/src/village/AGENTS.md).

## Boundaries

- `/village` is one local 24×24 sandbox. Shared rooms and public village visits are not implemented; `/village/<roomId>` redirects to `/village`. The Cloudflare worker's `inspect_village` / `apply_village_commands` are retired for the archived 20×20 shared-room `VillageCommand` surface and only return guidance; use the local CLI/MCP instead.
- `apps/web/src/village-engine/` owns the renderer, tools, camera, life, `session.ts` and local storage. `packages/core/src/village/` owns deterministic simulation and rules (`worldSim.ts`, `personalities.ts`, `inspectWorldSim.ts`, etc.).
- Keep simulation outcomes in core and rendering/input/disposal in `village-engine`.
- The retired `apps/web/src/components/village/` renderer and storybook docs are archived under [archive/legacy-storybook](archive/legacy-storybook/). Do not recreate them.
- Never ship per-frame allocations in render/update loops; every scene subsystem must expose and call `dispose()`. `scene.ts` exposes on-demand `inspect()` and dev-only `window.__villageInspect()`.
- Persistence uses `localStorage` key `blocks.village.v1` through [storage.ts](../../apps/web/src/village-engine/storage.ts); the CLI uses the same v1 JSON as files.

## Agent workflow

Headless proof without opening a browser:

```bash
npm run village -- inspect --seed 42 --json
npm run village -- apply --file fixtures/village/actions-seed-42.json --seed 42 --out .village-proof/state.json
npm run village -- step --seconds 10 --file .village-proof/state.json
npm run village -- studio-list
```

Local stdio MCP (`node scripts/village-mcp.mjs`, registered as `blocks-village` in `.cursor/mcp.json`) exposes `village_inspect`, `village_apply`, `village_step`, `village_reset`, `studio_list`. Hero Studio capture links accept `?studio=<id>&dusk=1&state=...&anim=...&prop=...&accessory=...`.

## Verification

Run `npm run check:village` for the targeted village loop:

```bash
npm run check:village
npm run check
```

`npm run check:village` builds `@blocks/core`, runs core village tests, typechecks the web app, and runs the `village-engine` tests plus village asset budget tests. `npm run village:loop` adds `village inspect --json` and optional studio capture (`node scripts/village-capture.mjs`, skips when dev server/Playwright is unavailable). For visual craft changes, screenshot `/village?studio=<id>` via `scripts/village-capture.mjs` or Playwright and inspect `/village` at phone size (390×844) and desktop; do not add golden PNG comparisons to hermetic unit tests.
