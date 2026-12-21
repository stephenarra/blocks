# Blocks

Real-time collaborative 3D voxel/block editor built as a TypeScript monorepo.

## Architecture

- **`packages/core` (`@blocks/core`)**: Zero-UI voxel domain primitives — Zod schemas, spatial index, grid math, serializable scene commands, and Yjs document codec.
- **`packages/database` (`database`)**: Prisma schema and PostgreSQL client.
- **`apps/web`**: Next.js + React Three Fiber 3D editor & viewer, Valtio/Yjs real-time store, tRPC API, NextAuth (Google), and internal snapshot sync API.
- **`apps/ws-server`**: Cloudflare Worker + SQLite-backed Durable Objects (`ModelRoom`) speaking the standard `y-websocket` protocol with WebSocket hibernation and debounced snapshot sync back to Postgres (no Redis required).

## Prerequisites

- Node.js >= 20 (tested on Node 22)
- Docker (for local PostgreSQL) or a free [Neon](https://neon.tech) database

## Local Development

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment**

   ```bash
   cp .env.example .env.local
   ```

   No Google OAuth credentials or `NEXTAUTH_URL` are needed locally — in development, **Login** signs in immediately via a local dev session.

3. **Start local Postgres & apply migrations**

   ```bash
   npm run db:up
   ```

   Starts an isolated `postgres:16-alpine` container on port `5439` (override with `BLOCKS_PG_PORT`) and runs Prisma migrations.

4. **Run dev servers**

   ```bash
   npm run dev
   ```

   - Web app: `http://localhost:3000` (or `PORT=3001 npm run dev` — both `web` and `ws-server` pick up `PORT` automatically)
   - Cloudflare Durable Objects WS server (`wrangler dev`): `ws://localhost:4444`

5. **Verify your local stack**

   ```bash
   npm run doctor
   ```

## Hosting ($0/mo Hobby Stack)

- **Database**: [Neon](https://neon.tech) free tier PostgreSQL (permanent, scales to zero).
- **Web (`apps/web`)**: [Vercel](https://vercel.com) Hobby tier. Set `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SYNC_API_SECRET`, and `NEXT_PUBLIC_WS_SERVER` (`wss://<your-worker>.workers.dev`).
- **Realtime Sync (`apps/ws-server`)**: [Cloudflare Workers](https://workers.cloudflare.com) Free tier with SQLite Durable Objects (`ModelRoom`):

  ```bash
  cd apps/ws-server
  npx wrangler secret put SYNC_API_SECRET   # same value as Vercel
  npx wrangler deploy
  ```

  Update `WEB_APP_URL` in `apps/ws-server/wrangler.toml` to your Vercel URL before deploying.

## Scripts

| Command | Description |
| --- | --- |
| `npm run check` | Run `typecheck`, `lint`, and `test:unit` across all workspaces |
| `npm run typecheck` | Run TypeScript type checking |
| `npm run lint` | Run ESLint across all workspaces |
| `npm run test:unit` | Run hermetic unit tests (no DB required) |
| `npm run test:e2e` | Run Playwright E2E tests |
| `npm run build` | Build all packages and apps (includes `wrangler deploy --dry-run`) |
| `npm run check:village` | Targeted village loop: core build + village core tests + web typecheck + village-engine/asset tests |
| `npm run village -- inspect --seed 42 --json` | Headless `/village` world + WorldSim inspection (`apply`, `step`, `reset`, `studio-list` also available) |
| `npm run village:loop` | `check:village` + village inspect + optional studio capture |
| `node scripts/village-mcp.mjs` | Local stdio MCP server for the `/village` sandbox (registered in `.cursor/mcp.json`) |
| `node scripts/village-capture.mjs` | Optional `/village?studio=<id>` screenshots to `.village-proof/` (skips when offline) |
| `npm run format` | Format with Prettier |
