# Village contract

The live game is one local sandbox at `/village`: a 24×24 island rendered by [VillageSandbox.tsx](../../apps/web/src/village-engine/VillageSandbox.tsx) and the Three.js controller in [scene.ts](../../apps/web/src/village-engine/scene.ts). Shared village rooms and public village visits are **not** implemented; `/village/<roomId>` and retired routes (`glade`, `stories/bakery`, `stories/breakfast`) redirect to `/village`.

## Sandbox

- **Grid:** 24×24 (`GRID_SIZE` in `world.ts`). Terrain kinds: `water | bank | meadow | hill`.
- **Tools:** Build (place/erase block stacks, max height 4; water max 1), Land (paint meadow / right-click hill), Water (paint water), Trees (toggle trees on empty non-water cells).
- **Resolved plan:** `resolve.ts` derives buildings, gardens and paths from terrain + block heights. Building kinds include `cottage`, `bakery`, `inn`, `lighthouse`, `chapel`, `tower`, `windmill`, `market`, `bridge`, `dock`.
- **Simulation:** `WorldSim` in `@blocks/core` (`worldSim.ts`) uses a 12×8 territory grid over the island, two species factions, agents with beliefs/rumors/trust and `trace: AgentDecisionTrace`, seasons, buildings/ruins, worn roads, gossip, trade and raids. Keep outcomes in `packages/core/src/village/`; keep rendering/input/disposal in `apps/web/src/village-engine/`.
- **Hero Studio:** `/village?studio=<id>` for `cottage`, `rabbit`, `badger`, `fox`, `mouse`, `otter`. Capture query params: `dusk=1`, `state=complete|building|ruined|burning`, `anim=idle|walk|carry|chat|celebrate`, `prop=basket|lantern|timber|none`, `accessory=sunhat|spectacles|satchel|none`. Invalid values fall back to defaults. Authored GLBs and byte sizes live in [`apps/web/public/models/village/hero/manifest.json`](../../apps/web/public/models/village/hero/manifest.json), regenerated with `node scripts/village-asset-manifest.mjs`.

## Persistence schema (v1)

Browser persistence uses `localStorage` key `blocks.village.v1` via [storage.ts](../../apps/web/src/village-engine/storage.ts). The same JSON is used by the CLI files:

```json
{
  "v": 1,
  "seed": 1337,
  "heights": [["12,9", 1]],
  "terrainOverrides": [["9,10", "hill"]],
  "trees": ["7,9"]
}
```

`heights` are absolute block stack heights (baseline starter hamlet is not implied); `terrainOverrides` store only cells differing from the seeded terrain baseline. Do not bump `v` without updating `storage.ts`, its tests, and this contract.

## CLI and headless session

[`apps/web/src/village-engine/session.ts`](../../apps/web/src/village-engine/session.ts) is the DOM-free session over `world.ts` + `resolve.ts` + `storage.ts` + `WorldSim`. The CLI runs it with `tsx` via `tsconfig.village.json`:

```bash
npm run village -- inspect [--seed N] [--file state.json] [--json]
npm run village -- apply --file fixtures/village/actions-seed-42.json [--seed N] [--out state.json] [--json]
npm run village -- step --seconds N [--seed N] [--file state.json] [--json]
npm run village -- reset [--seed N] [--out state.json] [--json]
npm run village -- studio-list [--json]
```

Actions accepted by `apply` (JSON array): `paint_terrain`, `place`, `erase`, `toggle_tree`, `undo`, `redo`, `reset`, `set_cohort`, `set_species`, `step_sim`. `inspect()` returns seed, terrain counts, tree count, height stacks, resolved buildings/gardens/paths, and `inspectWorldSim(state)` (faction summaries, counts, buildings, agents with decision traces, stuck heuristic).

The live scene exposes `api.inspect()` (session/sim JSON + renderer draw calls/triangles/geometries/textures) and, in development only, `window.__villageInspect()`.

SerializedVillage v1 still stores world diffs only. When the CLI or MCP writes a state file, it also writes `${file}.sim.json` with sim seed, species, cohort, and elapsed seconds. Loading that pair recreates WorldSim and replays the elapsed time so inspect/step/apply can resume.

## Local MCP

Run the stdio JSON-RPC server with `node scripts/village-mcp.mjs` (registered in [`.cursor/mcp.json`](../../.cursor/mcp.json) as `blocks-village`). Tools: `village_inspect`, `village_apply`, `village_step`, `village_reset`, `studio_list`. The server keeps one in-memory session so step/apply/inspect share WorldSim progress, and it accepts MCP Content-Length framing or newline-delimited JSON.

**Retired / not the live game:** the Cloudflare worker's `inspect_village` and `apply_village_commands` belong to the archived 20×20 shared-room `VillageCommand` surface. They remain listed for discoverability but return clear errors pointing to local `/village`, `npm run village -- inspect`, and `scripts/village-mcp.mjs`; they do not read or mutate rooms. Studio construction MCP tools (`get_catalog`, `dispatch_commands`, etc.) are unaffected.

## Capture, doctor and verification

- `node scripts/village-capture.mjs` screenshots `/village?studio=cottage` (+ dusk/burning) to `.village-proof/` when localhost:3000 and Playwright are available; otherwise exits 0 with a skip message. Not part of `npm run check`.
- `npm run doctor` checks local `/village` (warn if web is down, fail if web is up and the page is not 200; skipped on `--prod`).
- `npm run village:loop` runs `check:village`, `village inspect --json`, and optional capture.
- `npm run check:village` is the fast targeted loop; `npm run check` is the full hermetic suite.
