# Blocks Vision — A Web-Native 3D Toybox & Party Engine

## North Star

**Blocks** is a **real-time, multiplayer 3D Toybox, Creative Studio, and Party Engine** that opens instantly from a link or QR code on any phone, tablet, laptop, or TV — with zero install.

Think **LEGO + Jackbox + Besiege + Ultimate Chicken Horse**:
- A **6-year-old on a phone** can snap together a sleek rocket ship or race car in 45 seconds and immediately launch it with real physics.
- **Friends in a living room** can scan a QR code on a TV, speed-build battle bots on their phones for 90 seconds, and watch them smash into each other in a live 3D arena.
- **Creators and artists** can sculpt expressive multi-scale dioramas, publish playable contraptions to a remixable gallery, or co-build live with friends and AI agents.

---

## What comes alive when you build?

A Studio creator makes something beautiful. A Village player makes a place where little creatures live. Friends in a party make something they can play together. **Each experience should be satisfying on its own.**

### Cozy Village

The village is a local watercolor sandbox rendered by `apps/web/src/village-engine/`. The player paints terrain, water and trees and stacks blocks to shape a small shoreline island; a deterministic settlement simulation responds with residents carrying goods, work, trades, projects, stores, seasons, fallow beds, irrigation and wandering critters. Each placement changes resident routes, work and the growing settlement, and the HUD shows census, trades, deliveries and shortage readouts without hiding the picture. `/village` is one sandbox scene, with `/village?studio=<id>` for close-up hero asset inspection. Changes follow [docs/village/WORKFLOW.md](village/WORKFLOW.md) and [docs/VILLAGE.md](VILLAGE.md).

The current slice is local-only: shared rooms and public village visits are not available yet. Persistence uses `localStorage`; the retired storybook Play/Sandbox implementation is archived in `docs/village/archive/legacy-storybook/`.

### Delivery order

These are product goals. The [ownership rules](PRIMITIVES.md#experience-boundaries) explain where to implement them.

| Stage | Cozy Village | Studio & Party | Shared work |
| --- | --- | --- | --- |
| First playable loop | Paint terrain and place buildings while the settlement simulation responds | Build a block, share it as a postcard, or start a party game | Make tools and status understandable in each experience |
| Deepen play | Richer seasons, personalities and critter life | Simple block building and Jackbox-style party rounds | Extract repeated inspection needs and validate per-experience settings |
| Extend and share | Shared village rooms and visits (not yet available) | Shareable postcards and party rooms | Add explicit creation adapters and reuse region queries where useful |
| Community authorship | Settlement content | Shared scenes and party games | Versioned, validated data packs |

---

## Core Thesis: "Vector 3D in Motion"

Generative AI video and 3D models produce **raster** outputs — pixels you cannot reach into, edit, re-light, simulate, or remix. **Blocks** is **vector 3D**:
- In the construction editor, every object is a **semantic graph** of typed parts, sockets, materials, and assemblies (`@blocks/core`).
- Each construction edit is a **deterministic, serialized `Command`** — replayable as a full creation history / movie timeline, syncable in real time, and readable by both humans and AI agents.
- Every creation can **come alive** — dropped into physics, missions, animations, or multiplayer game modes without leaving the canvas.

## Core UX Innovation: "Touch the Clay, Spin the Wheel" (Not CAD)

3D editing is notoriously clunky — pure 1×1×1 voxels are too chunky, while traditional 3D CAD tools drown users in mode toggles and camera fights. Blocks moves complexity **out of menus and into surface-aware, tactile gestures**:

### 0. Surface-Aware Potter's Wheel Sculpting (Zero Mode Switching)
- **Drag Empty Sky or Floor** → Always smoothly **spins the Potter's Wheel** around your sculpture.
- **Tap a Floor or Block Face** → **Snaps a block** instantly with crisp face-rim & depth plumb-line targeting.
- **Press & Pull a Block Face** → **Live Push/Pull Extrude!** Pull outward along the face normal to grow a tower, wall, or wing with tactile *pop-pop-pop* steps; push inward to carve it back down — all inside one undoable gesture.
- **Right-Click a Block** → **Quick Carve** (instant erase without switching tools).
- **`Shift + Scroll` (or `Q`/`E`)** → **Morph Shape Under Cursor** (`cube → wedge → cylinder → dome → arch → stair`) without looking away from the model.
- **Explicit `2D Slice` & `Box` Modes** remain 1 tap away for rapid floor-ribbon sketching and volume fills.

### 1. Multi-Scale Granularity Without Tedium (`1×` / `½×` / `¼×` + Stretch)
- **1-Tap Detail Scale (`●` Chunky `1×` · `◐` Detail `½×` · `·` Micro `¼×`)**:
  - Block out a car chassis or rocket body in 6 taps at `1×`.
  - Flip to `½×` to snap headlights, spoilers, fins, windows, and bumpers right onto surfaces at 8× the detail — without rebuilding the body.
  - Flip to `¼×` for antennas, eyes, gauges, and fine trim.
- **Pull-to-Stretch (`scale: [sx, sy, sz]`)**:
  - Touch a face and pull to stretch a cylinder into a sleek `2×6×2` fuselage or a wedge into a `4×1×1` wing. A cool rocket takes 6 parts instead of 300 cubes.

### 2. Zero-Friction Mobile Gestures
- **Magnetic Auto-Orient**: Hovering a `wedge`, `dome`, `cylinder`, `wheel`, or `thruster` onto any surface automatically aligns it outward along the hit face normal — wheels face sideways, rocket fins flare outward, eyes face forward with zero manual rotating.
- **Mirror X/Z + 4× Radial Symmetry**: Visual translucent mirror planes + mirrored ghosts; place 1 rocket fin or wheel and all 4 snap into place around `(0, y, 0)` in one tap.
- **Direct Contextual Tap Ring**: Tapping an existing part surfaces a compact 4-action ring right around it (*Stretch*, *Rotate*, *Paint*, *Delete*) — no hunting through sidebars.
- **Starter Chassis ("Never Start From a Blank Void")**: Optional 1-tap starter bases (*Car Chassis*, *Rocket Core*, *Bot Frame*, *Blank Pad*) for instant riffing in kids' play and party rounds.
- **Zero-Camera-Fight Controls**: 1-finger tap/act, 2-finger orbit/pinch (with multi-touch safety), horizon-locked Turntable Mode + draggable thumb spin ring + 6-face View Cube.

### 3. Tactile Toybox Juice & Studio Craft
- **Centered Infinite Grid + Pluggable `WorldBounds`**: No cramped corner walls — an infinite fading studio floor with optional LEGO-baseplate boundaries (*Workshop 16×16*, *Diorama 48×48*, *Infinite*).
- **Studio Lighting & Environment Presets**: Instant *Studio*, *Toybox*, and *Neon Night* rigs with soft shadows and horizon fog so every material (`matte`, `glossy`, `glass`, `metallic`, `emissive`) looks great immediately.
- **Curated Palettes + Procedural WebAudio Foley + Spring Pop-In**: Zero-bloat synthesized toybox audio and snappy placement micro-animations.

---

## The Complexity Dial & Composable Experience SDK

Inspired by both **LDraw’s open ecosystem** (where one tiny scene format powers wildly different apps from LeoCAD to BrickLink Studio to LDCad) and **`@ui-sdk/core`** (headless primitives + composable behaviors projected into thin UI shells), Blocks is **not one monolithic CAD app** — it is a **combinatoric library of 3D primitives and behaviors** that humans and AI agents compose into distinct experiences:

```text
  Party Rush / Lite   ──▶   Toybox / Play    ──▶   Studio
  (1× grid, 6 parts,        (1×/½×, colors,       (1×/½×/¼×, stretch,
   budget, 15s trial)        free physics)          layers, materials)
```

- **Lossless Upward & Downward Projection**: Every construction profile on this dial reads and writes the exact same canonical `@blocks/core` `SceneState` (`version: 3`). Opening a detailed Studio sculpture in **Lite** or **Party Rush** preserves fine `¼×` trim and layers intact; opening a 15-second **Lite** contraption in **Studio** unlocks sculpting and materials with zero data loss.
- **Zero-Tedium Boundaries (What We Steal vs. Reject from CAD / LDraw)**:
  - **Steal**: Typed magnetic sockets (`sockets.ts`), 1-tap Stability / Balance X-Ray, Command-history build-along instructions, nested reusable `Assembly` symbols, and lossless `.ldr` / `.vox` / glTF interop.
  - **Reject**: 15,000-part catalogs, sub-millimeter coordinate dialogs, 4-pane orthographic CAD viewports, and manual PDF layout.
- **Combinatoric Experiences for Humans & Agents**: Blocks uses a strict, Unity-inspired vocabulary so humans and AI agents never mix up object mechanics with editor tools:
  - **`Part` & `Assembly`** — Form & structure (`cube`, `wing`, `wheel`, or a player-built Rocket / Tower / Mech).
  - **`Behavior`** — Attachable runtime mechanics on *any* `Part` or `Assembly` (`patrol`, `spinner`, `thruster`, `wheel`, `bumper`, `turret`, `path_follow`, `health`, `logic_gate`, `spawner`).
  - **`Rig`** — Procedural visual joint animation (`spin`, `swing`, `bob`, `tilt`).
  - **`Capability`** — Workspace tools & engine systems enabled by an experience across 5 categories: **Input** (`face_snap`, `socket_snap`, `push_pull_extrude`, `radial_symmetry`, `wire_connect`), **Simulation** (`rapier_physics`, `environment_forces`, `object_behaviors`, `signal_graph`, `stability_xray`), **Multiplayer** (`yjs_cobuild`, `two_channel_arena`, `role_permissions`, `budget_enforcer`), **Camera** (`potters_wheel_camera`, `follow_rig_camera`, `arena_broadcast_camera`), and **Agent** (`command_tools`, `scene_inspector`).
  - **`Experience`** — A declarative `ExperienceProfile` combining `Capabilities` + allowed `Parts`/`Behaviors` + thin UI/rules.

| Experience Profile | Audience & Context | Active Capabilities & Behaviors |
| :--- | :--- | :--- |
| **Workshop · Trials** (`/workshop`) | Instant 15s 3D physics trials on any device. | `1×` functional parts (`wheel`, `thruster`, `bumper`), `budget_enforcer`, `mirror_symmetry`, `rapier_physics`, `environment_forces` (Gravity/Wind/Drag/Grip), 1-click handoff to Studio. |
| **Shipyard** (`/workshop?mode=shipyard`) | Socket-snapping starship workshop & flight test. | `SHIP_PART_KINDS`, `socket_snap`, `mirror_symmetry`, `stability_xray`, `thruster`/`turret`/`health` behaviors. |
| **Tower Defense** (`/defense`) | Co-op 3D voxel tower defense. | `face_snap`, `turret`/`path_follow`/`health` behaviors, `two_channel_arena`, `budget_enforcer`. |
| **Party Rush** (`/play/[code]`) | 60–90s live multiplayer rounds on phones (Jackbox / BattleBots / Obstacle Course). | Starter chassis, `socket_snap`, Mirror & 4× Radial Symmetry, `two_channel_arena`, `role_permissions`, `budget_enforcer`. |
| **Toybox** | Kids & casual mobile building. | Full-bleed canvas, chunky bottom dock, `1×` & `½×` scale, Curated Palettes, 1-tap **Play** physics (`object_behaviors`). |
| **Studio** (`/m/[id]/edit`) | Simple block building on desktop/tablet. | Full-bleed canvas + collapsible inspector, `1×`/`½×`/`¼×` + Pull-to-Stretch, Layers, basic shapes, Custom Colors, `yjs_cobuild`, Export. |

---

## Core Product Wedges & Unified Loop

> **Design Rule — "Earn the Third Dimension"**:
> Every game mode or builder experience must either **genuinely benefit from 3D space** (center-of-mass tipping, 3D armor cages, vertical drops, crosswind sail area, overhangs, multi-axis thrust) OR simplify the interaction to a cleaner 2D/planar interface. Flat 2D games wrapped in a 3D camera (e.g., planar shooters or flat tower defense) add control friction without strategic payoff.
>
> **Workshop Trials (`/workshop`)** is our dedicated testbed for this principle:
> - **Spaceflight** in the course picker launches Rocket Run, which flies the current Trials build through the asteroid field using the same runner as Shipyard. Flight damage belongs to the run, and Tweak Build returns to the draft.
> - **Short, expressive 10–15s physics trials** instead of long endless arcade loops.
> - **Environmental design factors** (Gravity, 3D Wind, Atmospheric Drag, Surface Grip) that force real 3D design trade-offs (e.g., wide canopy = parachute in Thick Air, low compact silhouette = resists Crosswind, heavy low Armor = holds an Icy Deck).
> - **Future Multiplayer Direction (after core mechanics are locked)**: Competitive & **opposing-goal** shared-arena trials — e.g., two contraptions simultaneously trying to shove the same boulder off *opposite* edges, racing across a narrow crosswind ramp while colliding, or one player sculpting/triggering hazards while others design contraptions to survive them.

Rather than shipping disconnected modes, **Blocks** connects **Studio** (build & publish), **Playable 3D Postcards** (share, play, demolish, fly, remix), and **Games** (instant multiplayer party rooms) over one shared `@blocks/core` + Rapier + Durable Object engine:

```text
  Studio / Shipyard  ──▶  Playable 3D Postcard (/m/[id])  ──▶  1-Click Remix
          │                           │
          └──────▶  Games Hub (/games) & Party Rooms (/play/[code])  ◀──────┘
```

### The Four Signature Directions
1. **Jackbox for Contraptions — "Build & Battle" (Priority Wedge 1)**:
   - Open a room on a laptop/TV or share a 4-letter code; everyone gets 60 seconds in a magnetic-socket workshop to snap together a battle ship or contraption, then all custom `Assembly` builds spawn into one shared multiplayer physics/blaster arena.
2. **Playable 3D Postcards (Priority Wedge 2)**:
   - Every shared model URL (`/m/[id]`) is a zero-login, interactive micro-toy — not a passive turntable. Visitors can **Play** (live Rapier physics + click-to-blast impulses), **Test Fly** (if it's a ship contraption), **Copy Link**, or **Remix** (1-click fork into their own Studio copy).
3. **Live "God-Hand" Asymmetric Multiplayer (Dungeon Master / Architect vs. Runner)**:
   - In **Architect vs. Runner**, the Architect places anchored obstacles or drops falling cubes while the Runner navigates. In **Guide the Runner**, a teammate marks landings and opens gates across an authored course.
4. **Live AI Co-Builder & Saboteur (Vector 3D Agents)**:
   - Because every edit is a deterministic Zod `Command` over Yjs (`@blocks/core`), AI agents and external MCP clients can join a room with a visible 3D cursor — co-building functional contraptions, diagnosing blocked thrusters / center-of-mass, or playing the opposing Architect in solo party sessions.

### Additional Future Modes & Capabilities
- **Hierarchical Symbols & Living Rigs (VoxEdit-Inspired, Zero-Keyframe)**:
  - Unify reusable **Symbols**, articulated characters, and mechanical contraptions under parent-child `Assembly` trees with `pivot` / `joint` metadata — and leverage existing **Layers** as natural limb/sub-assembly groups (e.g., promoting a Layer or selection into a reusable Symbol or rigged bone).
  - Prioritize tactile, zero-timeline animation: **1-Click Joint Presets** (*Spin*, *Wave*, *Idle Bob*, *Walk Cycle*, *Look At Cursor*, *Wire-Driven Hinge*) and **Puppet Record** (drag/wiggle a joint for 3 seconds to loop).
  - Instant payoff: a rigged character can be played directly as your avatar in `/play/[code]` or embedded as a living Playable 3D Postcard.
- ***Ultimate Chicken Horse* in 3D ("Build the Course")**: Simultaneous hazard/platform placement + quick 3D character race to the goal flag.
- **History-as-a-Movie & AI Co-Director (Vector 3D Cinema)**: Persist the full serialized `Command` history so any creation can be scrubbed, animated, choreographed by AI agents, and exported as a playable 3D movie scene — editable at any frame.
- **Condition / Mission Sims & Sculpt-Off (Gartic 3D)**: 60s prompt sculpts and engineering mission puzzles.

---

## Phased Roadmap

| Milestone | Status | Focus & Deliverables |
| :--- | :--- | :--- |
| **M1: Tactile Mobile-First Builder & Shaped Parts** | **Core Complete** (`#12`, `#13`, `#14`) | `Part` primitive + `PartRegistry`, shaped instanced rendering, multi-touch safety, Turntable camera, Toybox dock, Kitbash Stamps, WebAudio foley, pop-in animations. |
| **M1.5: World Canvas, Granularity, UX & Performance** | **In Progress** (`#20`, `#21` done; `#22`–`#27` active) | Centered infinite grid + `WorldBounds`, Studio/Toybox/Night lighting, Multi-Scale (`1×`/`½×`/`¼×`) + Magnetic Auto-Orient + 4× Radial Symmetry, Pull-to-Stretch & Contextual Ring, Full-bleed floating HUD, Editor Profiles, Incremental Yjs delta sync + 16×16×16 spatial chunks + fast DDA raycasting + Perf HUD. |
| **M2: Play Mode, Assemblies & Toy Physics** | **In Progress** (`#15`, `#16` done; `#17` next) | `Assembly` primitive, ephemeral Rapier WASM `Simulation` runtime, Playable Gallery, Functional Toy Parts (`wheel`, `thruster`, `bumper`, `explosive`, `seat`) + mobile thumbstick / WASD play controller. |
| **M3: Party Engine & First Multiplayer Game** | **Planned** (`#18`, `#19`, `#4`) | `Session` & `GameMode` plugin engine on Cloudflare Durable Objects, 4-letter room codes + QR join, Phone Workshop → Shared Arena (*Build & Battle*), Rich 3D Presence. |
| **M4+: Open Ecosystem & Beyond** | **Backlog** (`#3`, `#5`, `#6`, `#9`, `#10`) | *Ultimate Chicken Horse* 3D mode, AI Co-Builder, MCP Server on Worker, glTF/OBJ/`.vox` interop, community part/stamp/game-mode SDK. |
