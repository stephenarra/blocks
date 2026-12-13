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
│   ├── tsconfig/             # Shared TypeScript configs
│   └── eslint-config-custom/ # Shared ESLint config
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

## Village Engine (`@blocks/core/village` & `apps/web/src/components/village/`)

The playable watercolor village lives alongside the voxel editor:
- **Core domain (`packages/core/src/village/`)**: Zero-UI simulation & rules (`schema.ts`, `catalog.ts`, `rules.ts`, `economy.ts`, `visits.ts`, `combat.ts`, `cards.ts`, `synergies.ts`, `pathfinding.ts`, `gardens.ts`). Play mode uses a pre-placed `town_center` (game over only when its HP reaches 0), landscape-dictated approach coves, auto-woven cobble roads, and cozy Dawn auto-repair for ruined buildings/bridges.
- **3D Watercolor Renderer (`apps/web/src/components/village/`)**:
  - **Art direction (non-negotiable)**: True 360° 3D **Beatrix Potter × Redwall** storybook watercolor craft using `Paint` (`crossing/paint.ts`) vertex-colored geometries + sepia inverted-hull ink outlines (`watercolor3D.ts`). **Never use 2.5D rotating standees or flat wallpapered boxes.**
  - **Woodland Critters (`critters/`)**: Clothed woodland villagers (Rabbit, Badger, Hedgehog, Otter) with deterministic procedural traits (`critterTraits.ts`), cached 4-species × 3-outfit geometry kit (`critterKit.ts`), articulated rigs (`critterRig.ts`), and 3-layer procedural animation (`critterAnimator.ts`). Wild meadow animals in `LivingNature3D.tsx` remain unclothed for scale contrast.
  - **Cached Kit Pattern**: Build procedural `Paint` geometries once per scene inside kit builders (`storybook3DKit.ts`, `critters/critterKit.ts`, `treeKit.ts`, `riverBridge.ts`, `townHallKit.ts`) and expose `dispose()`. Never allocate `new Paint()` per villager or per frame.
  - Before editing 3D village kits or critters, read `.agents/skills/village-craft/SKILL.md`.

## Verification Commands

Always run the hermetic check suite before finishing a change (requires no Docker, Postgres, or Redis):

```bash
npm run check          # Typecheck + lint + test:unit across all workspaces (env flags baked in)
npm run check:village  # Fast targeted loop: @blocks/core build + village core tests + web typecheck + village web tests
```

Individual commands:

```bash
npm run typecheck    # TypeScript check across all workspaces
npm run lint         # ESLint across all workspaces
npm run test:unit    # Hermetic Vitest unit tests (core, web frontend/server, ws-server)
npm run build        # Full production build (requires .env or SKIP_ENV_VALIDATION=1 for web)
npm run test:e2e     # Playwright e2e tests (requires Postgres and running web/ws servers)
npm run test:smoke   # Playwright sync & save smoke test (apps/web/playwright/sync-save.spec.ts)
npm run doctor       # One-command stack diagnostic (local by default; pass -- --prod [--model <id>])
```

- **Local tooling notes**:
  - Node `>=22.12.0` (`.nvmrc` pins `22.24.0`). `npm run check` and `npm run test:unit` automatically set `SKIP_ENV_VALIDATION=1` and `NODE_OPTIONS=--experimental-require-module` for shells that still default to older Node 22.x.
  - After changing exports in `packages/core`, run `npm --workspace=@blocks/core run build` before running `web` typecheck or Vitest directly (`turbo` handles this automatically).
  - `rg` (ripgrep) may not be installed; use `grep -rn` scoped to `apps/web/src packages/core/src` (avoid scanning `.next/` or `node_modules/`).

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
