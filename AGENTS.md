# AGENTS.md

Guidance for AI coding agents working in **Blocks** — a real-time collaborative 3D toybox, block editor, and multiplayer party sandbox.

## Product Vision & Design Contracts
Before designing new UX, parts, physics, or multiplayer features, read:
- [`docs/VISION.md`](docs/VISION.md) — North Star (mobile-first, kid-friendly 3D toybox & party engine), UX grammar, and phased roadmap (M1–M3).
- [`docs/PRIMITIVES.md`](docs/PRIMITIVES.md) — Modular primitive contracts (`Part`, `Assembly`, `Simulation`, `Session`/`GameMode`) and extension points.

## Repository Map

```text
blocks/
├── docs/                     # Product vision (VISION.md) and core primitive contracts (PRIMITIVES.md)
├── packages/
│   ├── core/                 # @blocks/core — zero-UI voxel domain primitives, commands, spatial index, Yjs codec
│   ├── database/             # database — Prisma schema & client (Postgres)
│   └── tsconfig/             # Shared TypeScript configs
├── apps/
│   ├── web/                  # Next.js 13 (Pages Router), React Three Fiber, Valtio+Yjs store, tRPC, NextAuth
│   └── ws-server/            # Cloudflare Worker + SQLite Durable Objects (ModelRoom) Yjs sync server
```

### Dependency Boundaries
- `packages/core` MUST remain **zero-UI and runtime-agnostic** (no React, Three.js, DOM, Next.js, or Prisma imports).
- `apps/web` imports `@blocks/core` and `database`; `apps/ws-server` runs on Cloudflare Workers (importing `@blocks/core` and syncing snapshots to `apps/web`'s `/api/internal/models/[id]/snapshot` endpoint).
- Never duplicate Yjs document structure, voxel math, or layer invariants in apps — put them in `packages/core`.

## Core Primitives (`@blocks/core`)

All scene data and mutations flow through `packages/core`:

- **Schemas, Registries & Materials (`src/schema.ts`, `src/registry.ts`, `src/parts.ts`, `src/stamps.ts`, `src/materials.ts`)**: `Position` (`[x, y, z]`), `Quaternion`, `Bounds3`, `SymmetryAxes`, `MaterialId` (`matte`, `glossy`, `emissive`, `glass`, `metallic`), `Part` (`position`, `color`, `layer`, `kind`, `material`, `rotation`, `props?`), `Assembly` (`id`, `name`, `parts`, `transform`, `physicsMode`), `Layer`, `SceneState` (`version: 2`, `parts`, `assemblies`, `layers`, `layerOrder`), `ToolMode`, and `Command` (Zod-validated discriminated union). All extensible catalogs use `createRegistry<T>()`.
- **Commands (`src/commands.ts`, `src/yjs.ts`)**: `applyCommand(state, command, options)` mutates a plain `SceneState`, and `applyCommandToYDoc(ydoc, command, options)` executes any `Command` atomically inside a single `ydoc.transact(...)` (used directly by `apps/web`'s store — no `valtio-yjs`).
  - Supported commands: `add_parts`, `remove_parts`, `update_parts`, `fill_box`, `fill_sphere`, `erase_box`, `paint_box`, `flood_fill`, `extrude_face`, `stamp_parts`, `add_assembly`, `update_assembly`, `remove_assembly`, `add_layer`, `update_layer`, `remove_layer`, `reorder_layers`, `reset_scene`.
  - **Invariants enforced by `applyCommand`**:
    1. Parts cannot be added to a missing or hidden layer.
    2. Duplicate parts at the same `(position, layer)` are ignored.
    3. The last remaining layer cannot be removed.
    4. Removing a layer deletes all parts in that layer.
- **Spatial Index (`src/spatial.ts`)**: `buildSpatialIndex`, `hasPartAtLayer`, `getPartIdsInBounds`, `getVisibleParts`, `getOrderedLayers`.
- **Grid Math (`src/math.ts`)**: `coordKey`, `snapPosition`, `clampPosition`, `getAdjacentPosition`, `getBoundingBoxFromPoints`, `getPositionsFromBounds`.
- **Yjs Codec (`src/yjs.ts`)**: `createEmptyYDoc`, `createEmptyEncodedDocument`, `encodeYDoc`, `decodeYDoc`, `readSceneStateFromYDoc`, `decodeSceneState`, `encodeSceneState`.
  - Persisted models in Postgres (`Model.data`) are base64-encoded Yjs updates whose root map is `YJS_ROOT_MAP` (`"scene"`, schema `version: 2`).

## Village (`/village`)

`/village` is one local 24×24 watercolor settlement simulation. Shared village rooms and public village visits are not available (`/village/<roomId>` redirects to `/village`). The retired Play/Sandbox storybook docs are archived in [`docs/village/archive/legacy-storybook/`](docs/village/archive/legacy-storybook/); retired classic simulation design notes are in [`docs/village/archive/worldsim/`](docs/village/archive/worldsim/). Do not recreate `apps/web/src/components/village/`.

Read [`docs/village/README.md`](docs/village/README.md) (index), [`docs/village/SINGLE_SIMULATION.md`](docs/village/SINGLE_SIMULATION.md), [`docs/village/CONTRACT.md`](docs/village/CONTRACT.md), [`docs/village/WORKFLOW.md`](docs/village/WORKFLOW.md), [`docs/village/SIMULATOR.md`](docs/village/SIMULATOR.md), [`docs/VILLAGE.md`](docs/VILLAGE.md) and [`.agents/skills/village-craft/SKILL.md`](.agents/skills/village-craft/SKILL.md) before editing.

- **Core domain (`packages/core/src/village/sim/`)**: zero-UI deterministic village simulation — needs, claims, cargo, work, projects, settlement/census, environment factors, land history and emergence. It is the one live core surface, exported through [`packages/core/src/village/live.ts`](packages/core/src/village/live.ts), [`packages/core/src/village/index.ts`](packages/core/src/village/index.ts) and the `villageLive` namespace. Places, maps and layout never mutate simulation state; layout and coordinates live in web adapters. See [`packages/core/src/village/AGENTS.md`](packages/core/src/village/AGENTS.md) and [`packages/core/src/village/sim/README.md`](packages/core/src/village/sim/README.md).
- **Runtime (`apps/web/src/village-engine/runtime.ts`)**: the only command path from place edits into core. Owns the editable place, village layout compilation, explicit environment snapshots/deltas, fixed 0.02 s stepping, completion acknowledgement and village save replay. The live scene (`scene.ts`) and headless session (`session.ts`) share it; presentation reads observation and never advances production, credits cargo or decides eligibility.
- **Renderer and UI (`apps/web/src/village-engine/`)**: `VillageHud.tsx` is the live React HUD/shell; `VillageSandbox.tsx` only routes `/village?studio=<id>` to Hero Studio and plain `/village` to the village scene. The single area registry lives in `layouts.ts`; complete starter places materialize once from `starterPlacements.ts`, `cliffsidePreset.ts`, `harborBendPreset.ts` and `shoreSeed.ts`; `place.ts`, `environment.ts`, `resolve.ts` and `world.ts` compile/observe the edited place. The HUD Homes tray includes the Dock tool. High water stays visual unless a later live factor is added. Watercolor craft lives in `buildings.ts`, `buildingRegistry.ts`, `parts.ts`, `kit.ts`, `textures.ts`, `sketchGeometry.ts`, `batch.ts`, `critterContract.ts`, `critters.ts`, `figurineCritter.ts`, `glbCritter.ts`, `fabric.ts`, `fabricRenderer.ts`, `coastBackdrop.ts`, `cliffsideFeatures.ts`, `atmosphere.ts`, `postprocess.ts`, `paint.ts`, `seasonVisuals.ts`, `visualContract.ts`. Hero Studio lives at `/village?studio=<id>` with capture params (`dusk`, `state`, `anim`, `prop`, `accessory`); `VillageSandbox.tsx` detects `?studio=` with `studioQuery.ts` and lazily imports Studio modules/UI only for Studio URLs, keeping plain `/village` Studio-free. Dev builds expose `window.__villageInspect()` from the village scene.
- **Persistence** is the local v2 village save (`localStorage` key `blocks.village.v2`, plus layout suffix for Harbor Bend; legacy layer sibling keys migrate on load) via `save.ts`; `storage.ts` keeps `SerializedVillage` v1 place snapshot helpers for that save. CLI/MCP read and write the same village v2 save JSON. Plain `/village` opens the living village profile (growth, landscape memory and emergent life on) with seed 42 and layout `cliffside-harbor`. Live URL flags: `hud=0`, `seed=`, `layout=`, `studio=`. Headless `--ecosystem 0` selects `logistics-only`.
- **Agent surfaces**: `npm run village -- inspect|apply|step|reset|studio-list|playtest|screenshot` (headless CLI; `playtest` evaluates community inspect goals and writes replay JSON to `.village-proof/playtests/`; `screenshot` requires dev server + Playwright and writes HUD-hidden live `/village` PNGs to `.village-proof/live-screenshots/`), local stdio MCP `node scripts/village-mcp.mjs` (registered in `.cursor/mcp.json` as `blocks-village`, including `village_playtest` and `village_screenshot` with inline PNG content), village trace/ecosystem/community experiments (`scripts/village-*`), optional studio captures via `node scripts/village-capture.mjs` → `.village-proof/`, and fixtures under `fixtures/village/`.
- **Craft and authoring**: building/style requests follow [`docs/village/AUTHORING.md`](docs/village/AUTHORING.md), `npm run village:author -- building church` or `style winter`, and the village-craft skill. `buildingRegistry.ts` holds the single `BUILDING_DEFINITIONS` record consumed by `resolve.ts` and the live scene; live construction comes from `liveBuilder` + `composeBuilding()`, with Hero Studio optional. Simulation and effect requests follow [`docs/village/SIMULATION_AUTHORING.md`](docs/village/SIMULATION_AUTHORING.md) and `npm run village:sim-author -- <environment|technology|rule|social> <id>` in village core/runtime. Shared watercolor craft and hero assets follow [`docs/village/HERO_CRAFT.md`](docs/village/HERO_CRAFT.md) and [`docs/village/VISUAL_READ_CONTRACT.md`](docs/village/VISUAL_READ_CONTRACT.md); authored GLBs live under `apps/web/public/models/village/hero/` with sizes in `manifest.json` (`node scripts/village-asset-manifest.mjs`).
- Keep simulation outcomes in core; keep place/layout/runtime/observation plumbing, rendering, input and disposal in `village-engine`. Every scene layer must expose and call `dispose()`.

## Verification Commands

Always run the hermetic check suite before finishing a change (requires no Docker, Postgres, or Redis):

```bash
npm run check          # Typecheck + lint + test:unit across all workspaces (env flags baked in)
npm run check:village       # Gate: @blocks/core build + village core tests + web typecheck + village web tests
npm run check:village:full  # Gate + baseline/legibility playtests + community + ecosystem (release / discovery)
```

Individual commands:

```bash
npm run typecheck      # TypeScript check across all workspaces (tsgo)
npm run lint           # Oxlint across all workspaces (.oxlintrc.json)
npm run test:unit      # Hermetic Vitest unit tests (core, web frontend/server, ws-server)
npm run build          # Full production build (requires .env or SKIP_ENV_VALIDATION=1 for web)
npm run test:e2e       # Playwright e2e tests (requires Postgres and running web/ws servers)
npm run test:smoke     # Playwright sync & save smoke test (apps/web/playwright/sync-save.spec.ts)
npm run doctor         # One-command stack diagnostic (local by default; pass -- --prod [--model <id>])
npm run village -- inspect --seed 42 --json  # Headless village CLI (inspect/apply/step/reset/studio-list)
npm run village -- step --seconds 10 --seed 42 --json
npm run village:trace -- --seed 42 --from 0 --to 200
npm run village:ecosystem -- --seed 42 --seconds 180
npm run village:loop   # check:village + village inspect --json + optional studio capture
node scripts/village-mcp.mjs  # Local stdio village MCP server (also registered in .cursor/mcp.json)
node scripts/village-capture.mjs  # Optional Hero Studio screenshots → .village-proof/ (skips if server/Playwright unavailable)
node scripts/village-asset-manifest.mjs  # Regenerate hero GLB manifest.json
```

- **Local tooling notes**:
  - Node `>=22.12.0` (`.nvmrc` pins `22.24.0`). `npm run check` and `npm run test:unit` automatically set `SKIP_ENV_VALIDATION=1` and `NODE_OPTIONS=--experimental-require-module` for shells that still default to older Node 22.x.
  - After changing exports in `packages/core`, run `npm --workspace=@blocks/core run build` before running `web` typecheck or Vitest directly (`turbo` handles this automatically).

## Debugging & Diagnosis Playbook

- **Full-stack health & sync check**:
  ```bash
  npm run doctor                              # Check local web + ws-server + live 2-client Yjs sync
  npm run doctor -- --prod                    # Check Vercel prod + Cloudflare Worker + live 2-client sync
  npm run doctor -- --prod --model <modelId>  # Compare Postgres vs Durable Object state for one model
  ```
- **Diagnostic HTTP endpoints**:
  - `GET /api/health` (`apps/web`): verifies Postgres connectivity (`SELECT 1`), active DB env source/host, `NEXT_PUBLIC_WS_SERVER` host, and `SYNC_API_SECRET` presence.
  - `GET /<roomId>/status` (`apps/ws-server`): returns `{ roomId, connectedSockets, dirty, hasData, byteLength, lastFlushStatus, lastFlushAt }` from the `ModelRoom` Durable Object.
  - `POST /<roomId>/flush` (`apps/ws-server`): forces an immediate snapshot flush from the `ModelRoom` Durable Object to Postgres.
- **Inspecting Vercel & Cloudflare logs**:
  - Build logs: `npx vercel inspect <deployment-url-or-id> --logs`
  - Runtime logs: `npx vercel logs --deployment block-art.vercel.app --since 30m`
  - Env vars: `npx vercel env ls` (note: Neon Vercel integration exposes `DB_DATABASE_URL` / `DB_DATABASE_URL_UNPOOLED`, which take precedence over `DATABASE_URL`).
  - Worker live tail: `cd apps/ws-server && npx wrangler tail --format pretty`
  - Worker deploy: `cd apps/ws-server && npx wrangler deploy`
- **Known gotchas**:
  - `ModelRoom` uses Cloudflare's WebSocket Hibernation API — any state that must survive between edits, `alarm()`, and `webSocketClose()` (such as `room_id` and `dirty`) must live in DO SQLite (`room_meta`), never solely in memory.
  - `y-websocket` logs a harmless `[Violation] Permissions policy violation: unload is not allowed in this document.` in Chrome, and an open WebSocket shows `101` / `(pending)` in DevTools Network tab.

## Conventions & Extension Points

- **UI Components (`ui-sdk`)**:
  - Before using `ui-sdk`, follow the `ui-sdk` skill if it's installed, and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.
- **Adding a new editor tool**:
  - Register a `ToolDefinition` in `apps/web/src/components/editor/tools/registry.ts` (and add its mode to `TOOL_MODES` in `packages/core/src/schema.ts`). `PointerControls`, `FloatingDock` / `BuilderDock`, and `KeyboardEvents` pick it up automatically.
- **Adding a new modeling operation (for UI, AI generation, or procedural tools)**:
  1. Add the command variant to `CommandSchema` in `packages/core/src/schema.ts`.
  2. Implement it in `applyCommand` in `packages/core/src/commands.ts`.
  3. Add unit tests in `packages/core/src/__tests__/core.test.ts`.
  4. Call `store.actions.dispatch(command)` from `apps/web` (or apply directly to a `SceneState` + `encodeSceneState` server-side).
- **Adding an exporter / importer (glTF, OBJ, VOX, JSON)**:
  - Build it on `decodeSceneState` / `encodeSceneState` in `packages/core` (or a new `packages/*` package depending on `@blocks/core`).
- **Authorization**:
  - Every mutating tRPC procedure in `apps/web/src/server/api/routers/model.ts` must verify `model.authorId === ctx.session.user.id`.
  - Internal snapshot sync in `apps/web/src/pages/api/internal/models/[id]/snapshot.ts` requires `Authorization: Bearer <SYNC_API_SECRET>`.
- **Database migrations**:
  - Create migrations locally with `npm --workspace=database run db:migrate:dev -- --name <name>`.
  - Production deploys on Vercel automatically run `prisma migrate deploy` during `database:build` (via `packages/database/scripts/migrate-deploy.mjs --vercel-only`), and CI verifies `npx turbo run db:migrate:deploy`.
- **TypeScript**: Strict mode is enabled across all workspaces. Do not add `.jsx` or untyped `.js` source files.
