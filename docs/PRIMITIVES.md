# Blocks Core Primitives & Modular Architecture

This document defines the canonical, zero-legacy abstractions in **Blocks** (`SceneState` schema `version: 3`, `YJS_ROOT_MAP = "scene"`). Every feature, experience profile, physics behavior, wire/logic graph, game mode, and third-party integration plugs into typed registries rather than hardcoding into a single editor.

> **Golden Rule**: All domain schemas, commands, spatial math, capability profiles, and registries live in [`packages/core`](../packages/core) (zero-UI, runtime-agnostic). `apps/web` composes headless behaviors into thin UI shells and simulates them; `apps/ws-server` synchronizes and orchestrates rooms.

---

## 0. `Registry<T>` — Universal Extensibility Primitive

Every catalog in Blocks uses `createRegistry<T>(initialItems, getKey, defaultKey)` from `packages/core/src/registry.ts`:
- `get(id?)`, `has(id)`, `list(predicate?)`, `keys()`, and `register(item)` (returns an unregister disposer).
- Used by: `partRegistry`, `behaviorRegistry`, `capabilityRegistry`, `experienceProfileRegistry`, `materialRegistry`, `stampRegistry`, `rigRegistry`, `environmentRegistry`, `partBehaviorRegistry`, and `gameModeRegistry`.

### Canonical Vocabulary (Unity-Inspired, Zero-Overlap)
- **`Part` & `Assembly`**: 3D form, material, ports, and hierarchy (`GameObject` / `Prefab`).
- **`Behavior`** (`packages/core/src/behaviors.ts`): Attachable runtime mechanic on any `Part` or `Assembly` (`patrol`, `spinner`, `thruster`, `wheel`, `bumper`, `turret`, `path_follow`, `health`, `sensor`, `switch`, `logic_gate`, `clock`, `delay`, `piston`, `spawner`).
- **`Rig`** (`packages/core/src/rigs.ts`): Procedural visual joint animation (`spin`, `swing`, `bob`, `tilt`).
- **`Capability`** (`packages/core/src/experiences.ts`): Workspace tools, camera rigs, and engine systems enabled by an experience (`face_snap`, `socket_snap`, `wire_connect`, `rapier_physics`, `environment_forces`, `yjs_cobuild`, `two_channel_arena`).
- **`Experience`** (`packages/core/src/modes/experiences.ts`): A declarative `ExperienceProfile` (`lite`, `shipyard`, `gauntlet`, `defense`, `party`, `scrapyard_rumble`, `toybox`, `studio`, `engineering`) grouped by `family` (`design`, `strategy`, `learning`) and `variant`. `dockPolicy(profile)` projects the shared dock. Capability catalogs and part allow-lists are planned, not implemented.

---

## 0.5. The 4-Layer Composable Architecture (`packages/core/src/modes/experiences.ts`, `behaviors.ts`)

Inspired by `@ui-sdk/core` and Unity's component model, Blocks cleanly separates **what the world is**, **how it executes**, **what stage/rules wrap it**, and **what UI shell controls it**:

1. **Layer 1 — Scene & Physics Primitives (`@blocks/core`)**: `Part`, `Assembly`, `Wire`, `Behavior` (`thruster`, `wheel`, `wing`, `float`, `bumper`, `spinner`, `fan`, `patrol`, `turret`, `logic_gate`, ...), and `EnvironmentField` (gravity, 3D wind/updraft zones, water buoyancy plane, surface grip).
2. **Layer 2 — Execution Flow (`ExecutionMode`: `"edit" | "test" | "live"`)**:
   - **`edit`**: Frozen blueprint sculpting.
   - **`test`**: Ephemeral snapshot physics run with 1-tap reset back to blueprint.
   - **`live`**: Continuous simulation *while* placing, erasing, or tweaking parts directly in the live world.
3. **Layer 3 — Stage (Optional)**: World course/arena, launchpad, moving hazards, goals, camera presets (`Focus Pad` ↔ `Scout Course`), and multiplayer rules (`GameMode`).
4. **Layer 4 — Shell (`ShellMode`: `"studio" | "workshop" | "spectator"`)**: The UI chrome around the canvas — full Studio dock (no artificial Lite/Studio toggle), constrained Workshop dock driven by a Stage's part budget, or Play-only/Broadcast HUD.

Each of the 9 experiences is a declarative `ExperienceProfile` in `experienceProfileRegistry` (`packages/core/src/modes/experiences.ts`). Ids and routes stay stable. `family` and `variant` group them into three shells over the same scene primitives:

| Family | Variant | Profile ids | Routes |
| :--- | :--- | :--- | :--- |
| `design` | `studio` | `studio`, `toybox` | `/dashboard` |
| `strategy` | `trials` | `lite` | `/workshop` |
| `strategy` | `ship` | `shipyard` | `/workshop?mode=shipyard` |
| `strategy` | `arena` | `party`, `defense`, `scrapyard_rumble` | `/games`, `/defense`, `/games` |
| `learning` | `circuits` | `engineering` | `/dashboard` |
| `learning` | `mechanics` | `gauntlet` | `/gauntlet` |

```ts
export type ExperienceFamily = "design" | "strategy" | "learning";

export type ExperienceVariant =
  | "studio"
  | "trials"
  | "ship"
  | "arena"
  | "circuits"
  | "mechanics";

export type DockPieceSet = "shapes" | "trial" | "ship" | "circuit" | "mechanic";

export interface DockPolicy {
  swatches: boolean;
  proportion: boolean;
  pieceSet: DockPieceSet;
  gestures: readonly ["place", "pull", "erase"];
  reveal: {
    layers: boolean;
    materials: boolean;
    wires: boolean;
    inspector: boolean;
    symmetry: boolean;
  };
}

export interface ExperienceProfile {
  id: ExperienceLevel;
  family: ExperienceFamily;
  variant: ExperienceVariant;
  label: string;
  summary: string;
  route: string;
  shell: ShellMode;                     // "studio" | "workshop" | "spectator"
  snapMode: SnapMode;                   // "face" | "socket" | "grid"
  visualStyle: VisualStyle;             // "studio" | "workshop" | "space"
  defaultExecutionMode: ExecutionMode;  // "edit" | "test" | "live"
  workspaceMode: WorkspaceMode;         // "sculpt" | "lab"
  defaultBounds: WorldBounds;
  allowSubGrid: boolean;
  allowLayers: boolean;
  allowWires: boolean;
  multiplayer: MultiplayerChannelMode;  // "none" | "yjs_cobuild" | "two_channel_arena"
}
```

**Implemented.** `getExperienceProfile`, `listExperienceProfiles`, `getExperiencesByFamily(family)`, and pure `dockPolicy(profile)` read this registry. `dockPolicy` never branches on profile id. It derives the dock from `family`, `variant`, `allowSubGrid`, `allowLayers`, and `allowWires`:

- `swatches` and `reveal.materials` are on for `family: "design"` only.
- `proportion` mirrors `allowSubGrid`. `reveal.layers` mirrors `allowLayers`. `reveal.wires` mirrors `allowWires`.
- `pieceSet` follows `variant`: `studio` → `shapes`, `trials` and `arena` → `trial`, `ship` → `ship`, `circuits` → `circuit`, `mechanics` → `mechanic`. Arena reuses the Trials piece set.
- `gestures` are always `place`, `pull`, and `erase`.
- `reveal.inspector` is on for Design and Learning. Strategy workshops keep diagnostics outside the dock.
- `reveal.symmetry` is on for Design and Strategy. Learning does not surface a symmetry control.
- `sceneFromParts(parts, options)` builds a canonical v3 `SceneState` from a flat part map so a workshop build can open in Studio without dropping parts.

**Planned, not implemented.** These names appear in earlier design notes and are not fields or functions in `@blocks/core` yet: `allowedPartKinds`, `allowedBehaviors`, `detailScales`, `maxParts`, `allowStretch`, `capabilities` / `CapabilityId`, `projectSceneForProfile`, and `mergeProjectedPartsBack`. Shells must not assume they exist. A down-and-back projection that preserves `¼×` trim, custom layers, and `wires` is the intended job of those two projection helpers once they land.

- **Composable Object `Behavior`s (`packages/core/src/behaviors.ts`)**: Any `Part` or `Assembly` can declare `behaviors?: BehaviorInstance[]` (`{ type, enabled?, config? }`). Built-in functional parts declare `defaultBehaviors` in `partRegistry`, while players and AI agents can attach `patrol`, `spinner`, `turret`, etc. to any custom-built shape or `Assembly`.
- **Agent-Friendly Iteration**: To build a new experience, declare an `ExperienceProfile` (or pick an existing one) with a `family` and `variant`. The shared dock comes from `dockPolicy`. Attach `Behaviors` to `Parts`/`Assemblies`, and only write the thin HUD or stage rules that `DockPolicy` does not already cover.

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

## 2. `WorldBounds`, `Wire` & `SceneState` (`version: 3`)

```ts
export const WireSchema = z.object({
  id: z.string(),
  fromPartId: z.string(),
  toPartId: z.string(),
  fromPort: z.string().optional(),      // e.g. "out", "q"
  toPort: z.string().optional(),        // e.g. "in_a", "in"
  kind: z.enum(["signal", "power", "mechanical"]).optional(),
  label: z.string().optional(),         // e.g. "CLK", "VCC"
  color: z.string().optional(),
});

export const SceneStateSchema = z.object({
  version: z.literal(3),
  workspaceMode: z.enum(["sculpt", "lab"]).optional(),
  environmentId: z.string().optional(),
  heroCamera: CameraBookmarkSchema.nullable().optional(),
  bounds: WorldBoundsSchema,            // Workshop [-8..8], Diorama [-24..24], or null (Infinite)
  parts: z.record(z.string(), PartSchema),
  assemblies: z.record(z.string(), AssemblySchema),
  wires: z.record(z.string(), WireSchema).optional(),
  layers: z.record(z.string(), LayerSchema),
  layerOrder: z.array(z.string()),
});
```

- Coordinates are centered around `(0, 0, 0)` with the ground plane at `y = -0.5`.
- When `bounds === null`, the canvas is unbounded horizontally (`y >= 0`) and spatial chunks allocate on demand.
- **Typed Sockets (`packages/core/src/sockets.ts`)**: `PartPort` (`normal`, `kind`, `accepts`), `OpenSocket`, and `analyzeShipDiagnostics` provide deterministic magnetic port mating, connectivity/stability checks, and blocked-exhaust/imbalance diagnostics across Lite, Shipyard, Engineering Lab, and Party modes.
- **Assembly topology** (`buildAssemblyTopology` in `packages/core/src/sockets.ts`) derives two relationships for unit-grid socket builds. Grid adjacency supports rendering decisions such as joining coplanar wings. Compatible opposing structural, mount, axle, or pin ports define structural mates, which Shipyard diagnostics traverse to find the parts attached to the core. Shipyard and Lite renderers consume the adjacency query. In `apps/web`, appearance rules resolve per-part shapes from topology before the geometry builders create or retrieve a mesh. The topology is recreated from the current parts after edits or detachment.
- **Snap policy**: Lite and Shipyard use the same topology queries for occupied cells and mirror targets. Lite selects exposed faces using its mount and auto-rotation rules. Shipyard selects compatible typed ports and adds exhaust and muzzle clearance feedback. Rocket Run accepts the current parts and an attachment policy. It uses that policy at launch and after impact so the runner preserves the builder’s connections.
- **Wires & Netlists (`packages/core/src/codecs/netlist.ts`)**: `wires` connect `Part` ports across `"signal"`, `"power"`, and `"mechanical"` domains, enabling kids' logic/engineering labs and programmable multiplayer contraptions in the exact same Yjs document.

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
- **Detachment events** use the shared `PartDetachedEvent` contract for part ID, world pose at release, and cause. Shipyard emits the events in batches after damage. Lite exposes the events since launch so effects can catch up across render ticks. Moving debris remains simulation state.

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
  - `gameModeRegistry` (`createRegistry<GameModeDefinition>()`): Pluggable game modes define roles, optional `buildDurationSec` workshop phase, round duration, build budget, spawn/goal coordinates, and `createInitialScene()`. Built-in games (`PARTY_GAMES`): `contraption_arena` (Build & Battle: 60s socket workshop → shared multiplayer arena), `architect_vs_runner` (Sabotage), `coop_bridge` (Guide the Runner), and `tower_defense` (`engine: "defense"`, runs on the DefenseRoom DO under the same room code). A **party** is one room code whose members persist while the active game changes via `set_mode`; new and emptied parties sit in `party_hub` (`engine: "hub"`, the game picker — not a game, so excluded from `PARTY_GAMES`).
  - Runner courses use anchored, collidable parts. Versus drops are dynamic assemblies with server-timed vertical motion. Guide actions remove only authored gate parts, and landing markers use the cursor relay.
  - Authoritative permission/budget validator (`validateWorldCommandForSession`) shared by server and client.
- **Two-Channel `GameRoom` Durable Object (`apps/ws-server/src/game-room.ts`, routed at `/play/<CODE>`)**:
  - **Channel 1 (World Commands & Assemblies, 0.5–5 Hz)**: Role- & budget-validated `@blocks/core` `Command`s and `submit_assembly` contraption submissions applied to in-memory `SceneState` (`scene.assemblies[playerId]`) and broadcast as `world_delta` with monotonic `seq`.
  - **Channel 2 (Ephemeral Action, 12–20 Hz)**: Pure in-memory WebSocket relay for character/ship `entity_pose`, Architect 3D `cursor_pose` ("God-Hand"), and arena `fire_bolt` projectiles — **0 SQLite writes, 0 Postgres queries, `<1ms` server relay**.
  - **Hibernation-Safe**: Zero `setInterval` loops; uses a single DO `alarm(phaseEndsAt)` for workshop/countdown/round timers and cancels alarms when the last player leaves ($0 idle cost).
