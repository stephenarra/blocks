# AGENTS.md

Guidance for AI coding agents working in **Blocks** — a real-time collaborative 3D voxel/block editor.

## Repository Map

```text
blocks/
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

- **Schemas & Materials (`src/schema.ts`, `src/materials.ts`)**: `Position` (`[x, y, z]`), `Bounds3`, `SymmetryAxes`, `MaterialId` (`matte`, `glossy`, `emissive`, `glass`, `metallic`), `Cube` (`Block`), `Layer`, `SceneState`, `ToolMode`, and `Command` (Zod-validated discriminated union).
- **Commands (`src/commands.ts`, `src/yjs.ts`)**: `applyCommand(state, command, options)` mutates a plain `SceneState`, and `applyCommandToYDoc(ydoc, command, options)` executes any `Command` atomically inside a single `ydoc.transact(...)` (used directly by `apps/web`'s store — no `valtio-yjs`).
  - Supported commands: `add_cubes`, `remove_cubes`, `update_cubes`, `fill_box`, `fill_sphere`, `erase_box`, `paint_box`, `flood_fill`, `extrude_face`, `add_layer`, `update_layer`, `remove_layer`, `reorder_layers`, `reset_scene`.
  - **Invariants enforced by `applyCommand`**:
    1. Cubes cannot be added to a missing or hidden layer.
    2. Duplicate cubes at the same `(position, layer)` are ignored.
    3. The last remaining layer cannot be removed.
    4. Removing a layer deletes all cubes in that layer.
- **Spatial Index (`src/spatial.ts`)**: `buildSpatialIndex`, `hasCubeAtLayer`, `getCubeIdsInBounds`, `getVisibleCubes`, `getOrderedLayers`.
- **Grid Math (`src/math.ts`)**: `coordKey`, `snapPosition`, `clampPosition`, `getAdjacentPosition`, `getBoundingBoxFromPoints`, `getPositionsFromBounds`.
- **Yjs Codec (`src/yjs.ts`)**: `createEmptyYDoc`, `createEmptyEncodedDocument`, `encodeYDoc`, `decodeYDoc`, `readSceneStateFromYDoc`, `decodeSceneState`, `encodeSceneState`.
  - Persisted models in Postgres (`Model.data`) are base64-encoded Yjs updates whose root map is `YJS_ROOT_MAP` (`"cubes"`).

## Verification Commands

Always run the hermetic check suite before finishing a change (requires no Docker, Postgres, or Redis):

```bash
npm run check        # Runs typecheck + lint + test:unit across all workspaces via Turborepo
```

Individual commands:

```bash
npm run typecheck    # TypeScript check across all workspaces
npm run lint         # ESLint across all workspaces
npm run test:unit    # Hermetic Vitest unit tests (core, web frontend/server, ws-server)
npm run build        # Full production build (requires .env or SKIP_ENV_VALIDATION=1 for web)
npm run test:e2e     # Playwright e2e tests (requires Postgres, Redis, and running web/ws servers)
```

## Conventions & Extension Points

- **Adding a new editor tool**:
  - Register a `ToolDefinition` in `apps/web/src/components/editor/tools/registry.ts` (and add its mode to `TOOL_MODES` in `packages/core/src/schema.ts`). `PointerControls`, `CanvasControls`, and `KeyboardEvents` pick it up automatically.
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
