# Blocks Core Primitives & Modular Architecture

This document defines the foundational abstractions that allow **Blocks** to grow from a collaborative voxel editor into a **mobile-first 3D toybox, physics sandbox, and multiplayer party engine** — while staying modular enough for new tools, parts, game modes, and third-party integrations to plug in cleanly.

> **Golden Rule**: All domain schemas, commands, registries, and invariants live in [`packages/core`](../packages/core) (zero-UI, runtime-agnostic). `apps/web` renders and simulates them; `apps/ws-server` synchronizes and orchestrates rooms.

---

## 1. `Part` — Backwards-Compatible Evolution of `Cube`

Pure 1×1×1 cubes remain the universal snapping grid, but a placed block can be any **shaped** or **functional** part.

### Schema Evolution (`packages/core/src/schema.ts`)
Existing `CubeSchema` fields (`position`, `color`, `layer`, `material`) stay intact. New fields are **optional with safe defaults**, so every persisted Postgres `Model.data` Yjs snapshot remains 100% compatible:

```ts
export type PartCategory = "shape" | "functional" | "decor";

export const QuarterTurnSchema = z.tuple([
  z.number().int().min(0).max(3), // rx (90° steps)
  z.number().int().min(0).max(3), // ry (90° steps)
  z.number().int().min(0).max(3), // rz (90° steps)
]);

export const PartSchema = CubeSchema.extend({
  /** Defaults to "cube" when omitted */
  kind: z.string().optional(),
  /** Discrete 90° grid rotation [rx, ry, rz]; defaults to [0, 0, 0] */
  rotation: QuarterTurnSchema.optional(),
  /** Part-specific config (e.g. thruster force, wheel speed, trigger channel) */
  props: z.record(z.string(), z.unknown()).optional(),
});
```

### Pluggable `PartRegistry`
Instead of hardcoding geometry or physics switches across the codebase, every part type registers a single `PartDefinition`:

```ts
export interface PartDefinition {
  kind: string;                      // e.g. "cube", "wedge", "wheel", "thruster"
  label: string;
  category: PartCategory;
  /** Grid footprint in cells (default [1, 1, 1]) */
  footprint?: [number, number, number];
  /** Physics defaults used by Simulation */
  physics: {
    mass: number;
    friction: number;
    restitution: number;
    collider: "box" | "convex_hull" | "cylinder" | "sphere";
  };
  /** Optional default props for functional parts */
  defaultProps?: Record<string, unknown>;
  /** Cost in budget-limited party games (default 1) */
  budgetCost?: number;
}
```

- **Renderer (`apps/web`)** maps `kind` → instanced geometry (so 5,000 wedges still draw in 1 `InstancedMesh` per `(kind, material)` pair).
- **Simulation (`apps/web` / headless)** maps `kind` → collider + optional `PartBehavior` hook.
- **Starter Shaped Parts (M1)**: `cube`, `wedge`, `corner_wedge`, `cylinder`, `arch`, `dome`, `plate`, `stairs`.
- **Starter Functional Parts (M2)**: `wheel`, `thruster`, `bumper`, `explosive`, `seat`, `booster_pad`, `goal_flag`, `spawn_pad`.

---

## 2. `Assembly` — Unifying Stamps, Vehicles & World Props

An `Assembly` is a named group of `Part`s living in its own local grid, placed in the world with a free transform and a physics mode.

```ts
export const AssemblySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Local-grid parts (reuses PartSchema!) */
  parts: z.record(z.string(), PartSchema),
  /** World transform */
  transform: z.object({
    position: PositionSchema,
    quaternion: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    scale: z.number().positive().optional(),
  }),
  physicsMode: z.enum(["static", "dynamic", "kinematic"]),
  /** Optional owner (player/user id in multiplayer arenas) */
  ownerId: z.string().optional(),
  tags: z.array(z.string()).optional(),
});
```

One primitive powers three distinct features:
1. **Kitbash Stamps (M1)**: A stamp in the tray is an `Assembly` template that can either be baked into the main grid (`stamp_assembly`) or dropped as an independent `Assembly`.
2. **Vehicles & Contraptions (M2)**: Everything a user builds in a workshop becomes a single `dynamic` compound rigid body when they hit **Play**.
3. **Party Arena Spawns (M3)**: When 6 players finish building on their phones, each player's private workshop is exported as an `Assembly` and spawned at a spawn pad in the shared Arena.

---

## 3. `Simulation` — Ephemeral Physics & Behavior Runtime

Switching from **Edit → Play** never mutates the saved Yjs document. Instead, `Simulation` boots a fresh, deterministic physics world (using **Rapier WASM**) directly from `SceneState`:

```text
SceneState (Yjs / @blocks/core)
       │
       ▼  onEnterPlayMode()
┌──────────────────────────────────────────────┐
│ Simulation World (Rapier WASM — ephemeral)   │
│  • Static terrain from main grid / ground    │
│  • Dynamic compound bodies per Assembly      │
│  • PartBehavior registry (tick / collision)  │
│  • Input router (touch joystick / WASD)      │
└──────────────────────────────────────────────┘
       │
       ▼  onExitPlayMode()
  Disposed cleanly — Edit state untouched!
```

### Pluggable `PartBehavior` Interface
New functional parts never require editing the physics loop:

```ts
export interface PartBehavior {
  kind: string;
  onAttach?: (ctx: SimulationPartContext) => void;
  onTick?: (dt: number, input: PlayerInputState, ctx: SimulationPartContext) => void;
  onCollision?: (impulse: number, otherBodyId: string, ctx: SimulationPartContext) => void;
}
```

- `wheel` applies torque/steering from `input.moveX / moveY`.
- `thruster` applies local forward impulse when `input.actionPrimary` is held + emits particle cue.
- `bumper` applies radial bounce impulse on collision.
- `explosive` detonates above an impulse threshold (or on `input.actionSecondary`), applying radial force and detaching nearby parts.

---

## 4. `Session` & `GameMode` — Multiplayer Party Orchestration

Collaborative editing already runs on `ModelRoom` (`apps/ws-server/src/model-room.ts`) using Cloudflare SQLite Durable Objects. To support Jackbox-style party games and *Ultimate Chicken Horse* without reinventing networking, we layer a lightweight **Session State Machine** alongside Yjs:

### Room Topology
- **Short Room Codes**: 4-letter codes (`ABCD`) mapped to a `PartyRoom` Durable Object (with QR join URL `/play/ABCD`).
- **Roles**:
  - `host` (optional TV/laptop big screen — spectator camera, scoreboard, audio).
  - `player` (phone/desktop — private build workshop during `build`, virtual controller during `play`).
- **Private → Shared Pipeline**:
  - During `build`, each player edits their own isolated `ModelRoom` (or sub-doc) with a part budget and countdown timer.
  - On `build → play`, the `PartyRoom` collects each player's `Assembly` snapshot and injects them into the shared Arena room.

### Pluggable `GameModeDefinition`
Adding a new party game requires zero custom WebSocket plumbing:

```ts
export type SessionPhase = "lobby" | "build" | "play" | "vote" | "results";

export interface GameModeDefinition {
  id: string;                        // e.g. "build_and_battle", "obstacle_course", "sculpt_off"
  name: string;
  description: string;
  minPlayers: number;
  maxPlayers: number;
  buildDurationSec: number;
  playDurationSec: number;
  /** Optional part whitelist & budget during build phase */
  allowedPartKinds?: string[];
  partBudget?: number;
  /** Arena template Assembly/Scene loaded for the play phase */
  arenaTemplateId: string;
  /** Whether players build privately (Jackbox) or in a shared level (Ultimate Chicken Horse) */
  buildScope: "private_per_player" | "shared_arena";
  /** Win/scoring rule evaluated from Simulation events or player votes */
  scoringMode: "last_standing" | "reach_goal" | "distance" | "player_vote";
}
```

---

## 5. Modularity & Integration Surfaces

To ensure Blocks can grow into an open ecosystem where others (and AI agents) can build integrations:

| Extension Point | Location | What Anyone Can Plug In |
| :--- | :--- | :--- |
| **Commands** | `packages/core/src/schema.ts` + `commands.ts` | Atomic, Zod-validated scene mutations — shared by UI tools, AI agents, MCP servers, and scripts. |
| **Part Registry** | `packages/core/src/parts.ts` | New shaped or functional blocks (geometry, physics, budget cost). |
| **Tool Registry** | `apps/web/src/components/editor/tools/registry.ts` | New editor interactions (tap, drag, extrude, sketch, AI brush) with unified desktop + touch hooks. |
| **Stamp / Asset Packs** | JSON `Assembly[]` bundles | Theme packs (Space, Castle, Vehicles, Animals) and community remixes. |
| **Behavior Registry** | `apps/web/src/simulation/behaviors/` | New physics/gameplay behaviors for functional parts. |
| **GameMode Registry** | `packages/core/src/game-modes.ts` | New multiplayer party games & rulesets. |
| **External Agents & Interop** | `apps/ws-server` (MCP `#9`) & `@blocks/core` (`#5`) | Live AI/MCP co-builders inside any room; glTF/GLB, `.vox`, and JSON import/export; playable `<iframe>` embeds. |

---

## Backwards-Compatibility Invariants

1. **Never break persisted `Model.data`**: All new fields on `Cube`/`Part` (`kind`, `rotation`, `props`) and `SceneState` (`assemblies`, `meta`) must be optional with deterministic defaults.
2. **Keep `packages/core` zero-UI**: No React, Three.js, Rapier, DOM, Next.js, or Prisma imports inside `packages/core`.
3. **Simulation is ephemeral**: Play mode reads `SceneState` and runs in memory; stopping Play mode restores the exact pre-play state.
4. **Commands are the single write path**: Every mutation — touch tap, desktop click, stamp drop, AI generation, or MCP call — executes via `applyCommand` / `applyCommandToYDoc`.
