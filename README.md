# Blocks

Real-time collaborative 3D voxel/block editor built as a TypeScript monorepo.

## Architecture

- **`packages/core` (`@blocks/core`)**: Zero-UI voxel domain primitives — Zod schemas, spatial index, grid math, serializable scene commands, and Yjs document codec.
- **`packages/database` (`database`)**: Prisma schema and PostgreSQL client.
- **`apps/web`**: Next.js + React Three Fiber 3D editor & viewer, Valtio/Yjs real-time store, tRPC API, NextAuth (Google).
- **`apps/ws-server`**: Express + WebSocket Yjs sync server with Redis session caching and PostgreSQL persistence.

## Prerequisites

- Node.js >= 20 (tested on Node 22)
- Docker (for local PostgreSQL and Redis)

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment**

   ```bash
   cp .env.example .env
   ```

   Fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` if testing OAuth sign-in locally.

3. **Start Postgres and Redis**

   ```bash
   docker compose up -d
   ```

4. **Generate Prisma client & push schema**

   ```bash
   npx turbo run db:push
   ```

5. **Run dev servers**

   ```bash
   npm run dev
   ```

   - Web app: `http://localhost:3000`
   - WebSocket server: `ws://localhost:4444`

## Scripts

| Command | Description |
| --- | --- |
| `npm run check` | Run `typecheck`, `lint`, and `test:unit` across all workspaces |
| `npm run typecheck` | Run TypeScript type checking |
| `npm run lint` | Run ESLint across all workspaces |
| `npm run test:unit` | Run hermetic unit tests (no DB/Redis required) |
| `npm run test:e2e` | Run Playwright E2E tests |
| `npm run build` | Build all packages and apps |
| `npm run format` | Format with Prettier |
