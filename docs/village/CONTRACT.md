# Village contract

Ship bar and failure modes: [ANTI_GOALS.md](ANTI_GOALS.md). Verification tiers: [VERIFICATION_TIERS.md](VERIFICATION_TIERS.md).

The live game is one local 24×24 watercolor settlement at `/village`, rendered by [VillageHud.tsx](../../apps/web/src/village-engine/VillageHud.tsx) and the Three.js controller in [scene.ts](../../apps/web/src/village-engine/scene.ts). `VillageSandbox.tsx` only chooses between the village settlement and the optional Hero Studio route at `/village?studio=<id>`. Shared village rooms and public visits are **not** implemented; `/village/<roomId>` and retired routes (`glade`, `stories/bakery`, `stories/breakfast`) redirect to `/village`. The retired classic sandbox and its `SerializedVillage` v1 game save are not read or written by the live page.

## Sandbox

- **Grid:** 24×24 (`GRID_SIZE` in `world.ts`). Terrain kinds: `water | bank | meadow | hill | cliff`. `hill` is a small walkable rise; `cliff` is a steep rock shelf that can only be entered or left through a completed one-square stair link. Starter places are authored editable data seeded into the same grid.
- **Areas/layouts:** `cliffside-harbor` (default) and `harbor-bend` are complete authored starter places selected by `layout=` and recorded in the village save. `layouts.ts` is the single live area registry: each area owns id, label, description, isolated save slot, starter materializer and the backdrop/dressing (`waterPresentation`, `gulls`, `shoreSpray`, `cliffProfile`, `cliffFaces`, `waterfalls`, `surfZones`) copied onto a new place. On new game or legacy load completion, terrain, heights, trees, stairs and explicit placements for bridges, cottages (`home:x,z`), gardens (`garden:x,z`), stores (`store:x,z`) and docks (`fishing:x,z`) are materialized once with stored approach/facing. After materialization, compilation, editing and presentation read only the edited place; there is no live map registry or island layout. Core receives no area id or environment facts.
- **HUD:** `VillageHud.tsx` renders the field-journal HUD: top-left **Almanac** (layout name, villagers, hauling, deliveries, current project; opens the Village ledger popover on desktop or drawer on phone with census, walking, trades, deliveries, seed and layout), top-right **Time** (`m:ss` clock, Pause/1×/2×/4× toggles in the `Village sim speed` group, paused tag) plus **View** (**Focus camera: Overview** and **Hide HUD**; while hidden a tap/pointer reveals a Show HUD chip and `?hud=0` stays clean until real input), and the bottom two-tier dock. **Menu → Settings** exposes optional simulation-worker batching only (no layer toggles). Problems such as a closed crossing or seed shortage show only when true; an open crossing is not announced.
- **Tools:** **Look** is the default and never edits on tap. Category tabs are **Look · Homes · Paths · Land · Clear** with the active category's tray above the dock: Homes (Cottage, Garden, Store, Dock), Paths (Road, Wall, Crossing), Land (Meadow, Hill, Water) and Clear (demolish/clear; damages a crossing, then clears a damaged crossing for touch parity). Each category remembers its last item; the dock also carries Undo/Redo. The short hint line shows invalid/valid hover feedback, tool defaults or the Look camera hint with touch wording.
  - Cottage/Garden/Store/Road/Wall: click/tap valid cleared ground to place; mouse right-click a placed structure to demolish.
  - Dock: click/tap bank terrain adjacent to water with a walkable approach to build a dock; it uses the same validator as starter docks and compiles to the stable `fishing:x,z` site.
  - Crossing: click/tap water between two opposite walkable banks to place a bridge; right-click or Clear damages it; Shift+right-click or Clear on a damaged crossing demolishes it.
  - Meadow/Hill/Water: click/tap terrain to paint meadow, raise a walkable hill or paint water.
  - Clear: click/tap a placement to demolish it, damage/clear a crossing or lower a raised block.
- **Layout compilation:** `place.ts` / `environment.ts` validate explicit placements and compile the canonical village graph, bridge geometry, work sites and opportunity sites from the edited place. Sites come from placements: bridge placements compile bridges/repair sites (rope versus stone from the placement variant), dock placements compile `fishing:x,z`, garden placements compile bounded garden work plots, and cottage/store placements compile homes/stores. `resolve.ts`, `placeLayout.ts`, `workSiteLayout.ts`, `nav.ts` and `cliffStairs.ts` derive buildings, cliffs, stairs, work cells and routes. The compiled layout is authoritative; no hidden preset facts, authored garden/rope cell lists, work anchors or shore-seed lookups are consulted after materialization. High water remains a visual season treatment only unless a later explicit live factor is added.
- **Simulation:** `packages/core/src/village/sim/` is the one live core surface. It owns deterministic needs, decisions, task claims, cargo, stores, work sites, projects, settlement/census, trades, environment factors, land history, emergence and causal events. Import it through `@blocks/core` (`live.ts`, `index.ts` or `villageLive`). Core is zero-UI and coordinate-free.
- **Runtime:** `apps/web/src/village-engine/runtime.ts` owns the editable place, compiled layout, explicit environment snapshots/deltas, the fixed 0.02 s clock, idempotent completion acknowledgement and deterministic replay. It is the only command path from edits into core. `session.ts` and `scene.ts` both use it; presentation reads observation and never steps core, credits cargo or decides eligibility.
- **Hero Studio:** Optional close-up harness at `/village?studio=<id>` for `cottage`, `rabbit`, `badger`, `fox`, `mouse`, `otter`; plain `/village` stays Studio-free. Capture query params: `dusk=1`, `state=complete|building|ruined|burning`, `anim=idle|walk|carry|chat|celebrate|harvest`, `prop=basket|lantern|timber|none`, `accessory=sunhat|spectacles|satchel|none`. Invalid values fall back to defaults. Authored GLBs and byte sizes live in [`apps/web/public/models/village/hero/manifest.json`](../../apps/web/public/models/village/hero/manifest.json), regenerated with `node scripts/village-asset-manifest.mjs`.

## URL query flags

Live `/village` query parsing is in `query.ts`. Settlement growth, landscape memory and emergent life are always on ([LIVING_VILLAGE.md](LIVING_VILLAGE.md)).

| Flag | Meaning |
| --- | --- |
| `seed=<int>` | Deterministic seed. Default `42` (invalid values fall back). |
| `layout=cliffside-harbor\|harbor-bend` | Starter layout. Default `cliffside-harbor`. |
| `hud=0` / `hideHud=1` / `hudHidden=1` | Start with the HUD hidden for clean captures; a real pointer/tap reveals the Show HUD chip and `H` toggles it. |
| `studio=<id>` | Mount Hero Studio instead of the village scene. |

Legacy `ecosystem`, `landscape` and `emergent` URL parameters are **ignored** on `/village`. Headless CLI/MCP accept `--ecosystem 0` to run the `logistics-only` harness profile (`livingVillageProfile.ts`); that arm is not exposed in the live HUD.

## Persistence schema (village save)

Browser persistence uses `localStorage` through [save.ts](../../apps/web/src/village-engine/save.ts). The CLI and MCP load and save the same JSON. Each layout has one canonical key (`blocks.village.v2`; Harbor Bend uses `blocks.village.v2.harbor-bend`). Deprecated layer-specific sibling keys (`blocks.village.v2.ecosystem`, `.landscape`, `.emergent`, and combinations) are consulted on load for migration only; new writes go to the canonical key. `storage.ts` still provides the `SerializedVillage` v1 place snapshot helpers used inside `place`.

```json
{
  "v": 3,
  "seed": 42,
  "layout": "cliffside-harbor",
  "tick": 0,
  "pendingSeconds": 0,
  "edits": [],
  "sim": { "...": "full VillageSimState JSON from serializeVillageSimState" },
  "place": {
    "v": 1,
    "seed": 42,
    "preset": "cliffside-harbor",
    "heights": [],
    "terrainOverrides": [],
    "trees": [],
    "stairs": []
  },
  "ecosystem": true,
  "landscape": true,
  "emergent": true
}
```

- `place` is the authoritative editable place snapshot (terrain, heights, trees, stairs, explicit placements for bridges/structures, copied backdrop/dressing, optional shortage metadata, revision and applied completion ids, serialized through the `SerializedVillage` v1 helper codec). Legacy saves without structure placements are completed once on load from the current edited terrain/heights and valid area starter cells; saves with placements are authoritative. High water stays visual unless a later factor is explicitly added.
- **v3 saves** (`v: 3`) require a `sim` sidecar: full `@blocks/core` village simulation state (`parseVillageSimState` / `serializeVillageSimState`) alongside the place snapshot. Live reload applies the place, then restores `sim` when its `environmentLayoutFingerprint` still matches the compiled place. **v2 saves** (`v: 2`, no `sim`) remain readable; reload restores place and clock only and reinitializes simulation from defaults (headless tests may replay `edits` instead). `edits` remains the ordered fixed-clock timeline (`place`, `erase`, `placeBridge`, `placeStructure`, `damageBridge`, `demolishBridge`, `demolishStructure`, `paint`, `undo`, `redo`). Persist diffs terrain against a cached starter baseline and validates the place snapshot by shape; it does not rematerialize the starter on every save. Reload resets undo/redo history; the restored place and `sim` (when present) are authoritative.
- Legacy saves with no structure placements and no `suppressedStructureIds` are completed once from still-valid starter cells. A materialized place that demolished every structure keeps those deletions through `suppressedStructureIds` and does not refill starter gardens, homes, docks or the store.
- `ecosystem`, `landscape` and `emergent` record the saved sim profile. Live saves use the living profile (all `true`). Older saves with mixed flags still load; migration consolidates into the canonical key.
- Older v1 saves are not read, migrated or written. Do not bump `v` without updating `save.ts`, its tests and this contract.

## CLI and headless session

[`apps/web/src/village-engine/session.ts`](../../apps/web/src/village-engine/session.ts) is the DOM-free session over the shared village runtime. It is used by the CLI, local MCP server, tests and inspection. CLI commands run through `scripts/village-cli.ts` with `tsx`:

```bash
npm run village -- inspect [--seed N] [--layout cliffside-harbor|harbor-bend] [--ecosystem 0|1] [--file save.json] [--json]
npm run village -- apply --file fixtures/village/actions-seed-42.json [--seed N] [--out save.json] [--json]
npm run village -- step --seconds N [--seed N] [--file save.json] [--json]
npm run village -- reset [--seed N] [--out save.json] [--json]
npm run village -- studio-list [--json]
npm run village -- screenshot [--views gameplay,overview] [--seed N] [--layout cliffside-harbor|harbor-bend] [--ecosystem 0|1] [--file save.json] [--base-url url] [--out dir] [--width N] [--height N] [--json]
npm run village -- playtest [--goal ID|all|baseline|legibility] [--seconds N] [--seed N] [--layout cliffside-harbor|harbor-bend] [--ecosystem 0|1] [--file save.json] [--out dir] [--json]
```

Defaults: seed `42`, layout `cliffside-harbor`, **living** profile (growth, landscape memory and emergent life on). `--ecosystem 0` selects the `logistics-only` harness arm. `--file` / `--out` read and write the village v2 save JSON. `apply` accepts a JSON array of village actions:

| Action | Shape |
| --- | --- |
| `place_structure` | `{ "type": "place_structure", "kind": "<StructurePlacementKind>", "x": number, "z": number }` — kinds: `cottage`, `garden`, `store`, `dock`, `road`, `wall`, `workshop`, `bakery`, `boathouse`, `mill`, `smokehouse`, `kiln`. |
| `place_bridge` | `{ "type": "place_bridge", "x": number, "z": number }` |
| `demolish` | `{ "type": "demolish", "x": number, "z": number }` |
| `damage_bridge` | `{ "type": "damage_bridge", "x": number, "z": number }` |
| `paint_terrain` | `{ "type": "paint_terrain", "x": number, "z": number, "kind": "meadow\|hill\|water" }` |
| `undo` / `redo` | `{ "type": "undo" }` / `{ "type": "redo" }` |
| `step` | `{ "type": "step", "seconds": number }` |

`inspect()` returns deterministically structured JSON: `seed`, `layout`, layer flags, `timeSeconds`, `tick`, `census` (`population`, `residents`, `walking`, `waiting`, `working`, `resting`), `residents` (id, name, species, activity, position, home/task, cargo, work site/action, waiting), `homes` (capacity/occupants), `sites`, `stores` (cargo/committed/available), `cargo` ledger and totals, `deliveries`, `placements`, pending `opportunities` and `projects`, `graph` summary/bridges and `lastEventId`. v3 saves persist place + `sim` + edits under the village storage key; v2 saves without `sim` are legacy.

The live scene exposes `api.inspect()` with the same village observation plus renderer, resident, visibility and layout fields, and in development only sets `window.__villageInspect()`.

## Local MCP

Run the stdio JSON-RPC server with `node scripts/village-mcp.mjs` (registered in [`.cursor/mcp.json`](../../.cursor/mcp.json) as `blocks-village`). Tools: `village_inspect`, `village_apply`, `village_step`, `village_reset`, `village_playtest`, `village_screenshot`, `studio_list`. The server keeps one in-memory village session so inspect/apply/step/reset share progress, accepts the same seed/layout/layer/file options, and speaks MCP Content-Length framing or newline-delimited JSON. `village_apply` takes the same action arrays as the CLI. `village_screenshot` serializes the current MCP session into the live `/village` page, captures HUD-hidden PNGs (default views `gameplay` and `overview`), returns MCP `image` content (base64 PNG) plus paths/metadata, and fails when the dev server or Playwright is unavailable.

**Retired / not the live game:** the Cloudflare worker's `inspect_village` and `apply_village_commands` belong to the archived 20×20 shared-room `VillageCommand` surface. They remain listed for discoverability but return clear errors pointing to local `/village`, `npm run village -- inspect`, and `scripts/village-mcp.mjs`; they do not read or mutate rooms. Studio construction MCP tools (`get_catalog`, `dispatch_commands`, etc.) are unaffected.

## Experiments and proof scripts

- `npm run village:trace -- --layout cliffside-harbor --seed 42 --from 0 --to 200 [--actor id] [--ecosystem 0|1] [--landscape]` — prints events and final resident/site state for a tick window. Ecosystem defaults on.
- `npm run village:ecosystem -- --layout all --seed 42 --seconds 180 [--at N --place kind --cell x,z] [--landscape]` — paired control/treatment village report (prints JSON).
- `npm run village:community -- --seed 42 --layout all [--json]` — central-store versus local-store community comparison.
- `npm run village:proof`, `npm run village:environment-proof`, `node scripts/village-ecosystem-proof.mjs`, `npm run village:visual-proof` — strict live browser proofs; require a dev server and Playwright.
- `npm run village:sim-author -- <environment|technology|rule|social> <id> [--json]` — deterministic brief for simulation changes.
- `npm run village:author -- building|style|critter|prop|layer <id>` — deterministic building/style plan.
- `npm run village:proof-test` — proof-library unit tests.

## Capture, doctor and verification

- `npm run village -- playtest` (`scripts/village-playtest.ts`, goals in [`playtest.ts`](../../apps/web/src/village-engine/playtest.ts)) steps the headless session on the shared 0.02 s clock, evaluates **community-level** inspect goals (settlement food flow, home occupancy/census, community activity, crossing access, ecosystem projects), writes one replay JSON per goal under `.village-proof/playtests/` by default (embedded v2 save, ticks, evidence, pass/fail), and exits non-zero when a evaluated goal fails. Default window is **90 simulation seconds** on seed 42 / `cliffside-harbor` / ecosystem on (measured ~26 s wall clock on a dev machine). `ecosystem-projects` requires census growth or newly selected community projects, and skips with a clear reason when `ecosystem=0`. Opt-in **legibility** goals (`--goal legibility` or individual `legibility-*` ids) certify decision traces, desire-path wear, notice-edit reactions, and bridge damage/reopen route comparisons — see [PLAN_DECISION_LEGIBILITY.md](PLAN_DECISION_LEGIBILITY.md). Reload a replay with `npm run village -- playtest --replay <file> --json`. Hermetic coverage: `apps/web/src/village-engine/__tests__/playtest.test.ts` and `npm run village:playtest:test`.
- `npm run village -- screenshot` (`scripts/village-screenshot.ts`) writes HUD-hidden live `/village` PNGs to `.village-proof/live-screenshots/` by default (views `gameplay` and `overview`; `--json` prints absolute paths and inspect metadata). `--file save.json` resumes that village v2 save in the live page. Requires a running dev server and Playwright; exits non-zero when prerequisites are missing. Not part of `npm run check` browser capture, but parsing/MCP assembly is covered by `npm run village:screenshot:test`.
- `node scripts/village-capture.mjs` screenshots `/village?studio=cottage` (+ dusk/burning) to `.village-proof/` when localhost:3000 and Playwright are available; otherwise exits 0 with a skip message. Optional Hero Studio close-up only.
- `npm run doctor` checks local `/village` (warn if web is down, fail if web is up and the page is not 200; skipped on `--prod`).
- `npm run village:loop` runs `check:village`, `village inspect --json`, and optional capture.
- `npm run check:village` is the fast targeted loop; `npm run check` is the full hermetic suite.
