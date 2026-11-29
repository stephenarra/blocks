# Blocks Core Primitives & Modular Architecture

This document defines the canonical, zero-legacy abstractions in **Blocks** (`SceneState` schema `version: 2`, `YJS_ROOT_MAP = "scene"`). Every feature, editor profile, physics behavior, game mode, and third-party integration plugs into typed registries rather than hardcoding into the editor.

> **Golden Rule**: All domain schemas, commands, spatial math, and registries live in [`packages/core`](../packages/core) (zero-UI, runtime-agnostic). `apps/web` renders and simulates them; `apps/ws-server` synchronizes and orchestrates rooms.

---

## 0. `Registry<T>` — Universal Extensibility Primitive

Every catalog in Blocks uses `createRegistry<T>(initialItems, getKey, defaultKey)` from `packages/core/src/registry.ts`:
- `get(id?)`, `has(id)`, `list(predicate?)`, `keys()`, and `register(item)` (returns an unregister disposer).
- Used by: `partRegistry`, `materialRegistry`, `stampRegistry`, `environmentRegistry`, `partBehaviorRegistry`, and upcoming `gameModeRegistry` & `chassisRegistry`.

---

## 1. `Part` — Multi-Scale Shaped & Functional Grid Primitive

```ts
export const PartSchema = z.object({
  position: PositionSchema,             // Center in world grid units (supports 1, 0.5, 0.25 increments)
  color: z.string(),
  layer: z.string(),
  kind: z.string(),                     // Registered in partRegistry ("cube", "wedge", "wheel", ...)
  material: MaterialIdSchema,           // "matte" | "glossy" | "emissive" | "glass" | "metallic"
  rotation: QuarterTurnSchema,          // [rx, ry, rz] in 90° steps (0..3)
  scale: Scale3Schema.optional(),       // Uniform [0.5,0.5,0.5] / [0.25,0.25,0.25] or stretched [sx,sy,sz]; defaults to [1,1,1]
  props: z.record(z.string(), z.unknown()).optional(),
});
```

- **Multi-Scale Granularity**: Parts at `1×`, `½×`, and `¼×` (or stretched `[sx, sy, sz]`) live in the exact same `SceneState.parts` map, render through the exact same `(kind, material)` instanced meshes (via `dummy.scale`), and synthesize scaled Rapier colliders automatically.
- **Magnetic Auto-Orient**: Pure helper `getAutoRotationForNormal(kind, faceNormal)` aligns directional parts (wedges, domes, cylinders, wheels, thrusters) outward along the hovered surface normal automatically.
- **Symmetry**: Supports Mirror X, Mirror Z, and **4× Radial Symmetry** around `(0, y, 0)`.

---

## 2. `WorldBounds` & `SceneState` (`version: 2`)

```ts
export const SceneStateSchema = z.object({
  version: z.literal(2),
  bounds: Bounds3Schema.nullable(),     // Workshop [-8..8], Diorama [-24..24], or null (Infinite)
  parts: z.record(z.string(), PartSchema),
  assemblies: z.record(z.string(), AssemblySchema),
  layers: z.record(z.string(), LayerSchema),
  layerOrder: z.array(z.string()),
});
```

- Coordinates are centered around `(0, 0, 0)` with the ground plane at `y = -0.5`.
- When `bounds === null`, the canvas is unbounded horizontally (`y >= 0`) and spatial chunks allocate on demand.

---

## 3. `Assembly` — Unifying Stamps, Vehicles & World Props

```ts
export const AssemblySchema = z.object({
  id: z.string(),
  name: z.string(),
  parts: z.record(z.string(), PartSchema),
  transform: z.object({
    position: PositionSchema,
    quaternion: QuaternionSchema,
    scale: z.number().positive(),
  }),
  physicsMode: z.enum(["static", "dynamic", "kinematic"]),
  ownerId: z.string().optional(),
  tags: z.array(z.string()).optional(),
});
```

Powers three concepts with one primitive:
1. **Reusable Symbols & Starter Bases** (`stamp_parts` or `add_assembly`, with a path for user-defined Symbols).
2. **Vehicles & Contraptions** in Play Mode (each `Assembly` becomes a compound rigid body).
3. **Multiplayer Arena Spawns** (private workshops export as `Assembly` snapshots into a shared Arena).

> **Hierarchical Rigs & Procedural Animation (`packages/core/src/rigs.ts`)**: `RigDefinition`, `RigNode` (`parentId`, `pivot`, `offset`, `partKind`, `scale`, `motion`), `RigJointMotion` (`spin | swing | bob | tilt`), `rigRegistry`, `buildRigTree`, and `evaluateRigPose` provide a zero-UI, deterministic skeleton & procedural motion runtime — proven out on `PATROL_BOT_RIG` (`apps/web/src/components/editor/RiggedPart.tsx`) and ready for future `Layer` → Symbol/rig node promotion.

---

## 4. `Simulation` — Ephemeral Rapier WASM Runtime & `PartBehavior`

- Lives in `apps/web/src/simulation/`.
- Boots a fresh Rapier WASM `World` from an immutable `SceneState` snapshot on **Play**, and frees WASM memory on **Stop** without ever mutating Yjs.
- Functional parts register `PartBehavior` hooks (`onAttach`, `onTick`, `onCollision`) into `partBehaviorRegistry` — adding `wheel`, `thruster`, `bumper`, `explosive`, or `seat` requires zero edits to the physics loop.

---

## 5. Performance Architecture (Scale to 50k+ Parts)

1. **Incremental Yjs Delta Sync (`O(1)` per edit)**: Apply `YMapEvent` deltas directly to `SpatialIndex` and dirty-chunk sets instead of full-scene `toJSON()` rebuilds.
2. **16×16×16 Spatial Chunks (`chunkKey(cx, cy, cz)`)**: Per-chunk instanced buffers with tight Three.js bounding spheres (`frustumCulled={true}`) and interior opaque-cube culling.
3. **3D DDA Spatial Raycasting (`O(distance)`)**: Traverse the `SpatialIndex` directly instead of linear `O(N)` `InstancedMesh.raycast()` on hover.
4. **Telemetry & Benchmarks**: Built-in Perf HUD (`FPS`, draw calls, parts, chunks, sync ms) + repeatable 1k / 10k / 50k stress benchmarks.

---

## 6. `Session`, `GameMode` & Two-Channel `GameRoom` — Low-Latency Multiplayer (M3)

- **Shared Primitives (`packages/core/src/multiplayer.ts`)**:
  - 4-character `RoomCode` (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), `PlayerRole` (`architect | runner | player | spectator`), `SessionPhase` (`lobby | building | countdown | playing | round_end`), `EntityPose`, `CursorPose`, `BoltEvent`, `RoomState`, and strict Zod wire schemas (`ClientMessageSchema` / `ServerMessageSchema`).
  - `gameModeRegistry` (`createRegistry<GameModeDefinition>()`): Pluggable game modes define roles, optional `buildDurationSec` workshop phase, round duration, build budget, spawn/goal coordinates, and `createInitialScene()`. Built-in modes: `contraption_arena` (Build & Battle: 60s socket workshop → shared multiplayer arena), `architect_vs_runner` (Sabotage), and `coop_bridge` (Sky Bridge Co-op).
  - Authoritative permission/budget validator (`validateWorldCommandForSession`) shared by server and client.
- **Two-Channel `GameRoom` Durable Object (`apps/ws-server/src/game-room.ts`, routed at `/play/<CODE>`)**:
  - **Channel 1 (World Commands & Assemblies, 0.5–5 Hz)**: Role- & budget-validated `@blocks/core` `Command`s and `submit_assembly` contraption submissions applied to in-memory `SceneState` (`scene.assemblies[playerId]`) and broadcast as `world_delta` with monotonic `seq`.
  - **Channel 2 (Ephemeral Action, 12–20 Hz)**: Pure in-memory WebSocket relay for character/ship `entity_pose`, Architect 3D `cursor_pose` ("God-Hand"), and arena `fire_bolt` projectiles — **0 SQLite writes, 0 Postgres queries, `<1ms` server relay**.
  - **Hibernation-Safe**: Zero `setInterval` loops; uses a single DO `alarm(phaseEndsAt)` for workshop/countdown/round timers and cancels alarms when the last player leaves ($0 idle cost).
