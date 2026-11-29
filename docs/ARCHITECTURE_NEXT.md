# Blocks Next — Hybrid Parametric Builder, Autonomous Objects & Engineering Sandbox

This document captures the architectural pivot from a pure voxel block editor toward a **tactile 3D engineering, physics, and strategy toybox** — supporting marble mazes, electric circuits, autonomous patrolling entities, and attack/defend contraptions on top of `@blocks/core`.

---

## 1. Why Move Beyond Pure 1×1×1 Voxels?

Unit-cube grids are intuitive for pixel art, but create two major friction points for engineering and play:
1. **Building tedium:** Creating a ramp, wall, arena, or rolling marble requires placing dozens of identical cubes instead of sizing a single shape.
2. **Physics & motion limits:** Rolling balls, curved marble chutes, spinning turrets, and patrolling characters need non-blocky geometry, real continuous/scaled colliders, and surface/socket snapping.

### The Hybrid Primitive Model
Instead of abandoning snapping, the grid becomes an **optional alignment assist** rather than a cage:
- **Parametric Scaled Parts (`Part.scale: [sx, sy, sz]`):** Every shape (`cube`, `sphere`, `capsule`, `cylinder`, `wedge`, `chute`, `plate`, `dome`, `arch`, `stairs`) can be sized freely or in crisp increments (`0.5×`, `1×`, `2×`, `4×`, etc.) with matching Rapier colliders.
- **Magnetic Surface & Socket Snapping (`PartPort`):** Functional parts expose typed ports (`structural`, `mount`, `exhaust`, `muzzle`, and future `axle`, `track`, `signal_in`, `signal_out`) so wheels snap to axles, chutes chain smoothly end-to-end, and wires snap to terminals.
- **Static vs. Dynamic Clarity:** Track/arena parts (`chute`, `bumper`, `turret`) and anchored structures stay fixed in Play Mode while loose assemblies, `sphere` marbles, vehicles, and `patrol_bot` agents simulate dynamically.

---

## 2. Effortless 3D Camera & Direct Manipulation

Camera navigation and building must never fight over the same gesture:

| Input | Action | Notes |
| :--- | :--- | :--- |
| **Arrow Keys** (or **WASD** in Play / Nav) | Smooth floor-plane camera glide | Moves camera + orbit target together parallel to the horizon; hold `Shift` for 2.5× speed. |
| **Space + Left-Drag** or **Middle-Drag** | Floor-plane Pan | Always available regardless of active tool mode. |
| **Right-Drag** | Pan (Sculpt) / Orbit (Brush & Box) | Consistent, horizon-locked panning (`screenSpacePanning = false`) so the camera glides over the ground instead of drifting into the sky. |
| **Scroll / Pinch** | Smooth zoom (`minDistance: 2`) | Lets you get close for fine detail work without hitting a wall. |
| **Double-Click / `F`** | Smooth Focus | Glides the orbit pivot onto the clicked/hovered part. |
| **3D Move & Scale Handles** | Direct manipulation on selection | Clicking a part or group shows on-canvas X/Y/Z move arrows (and quick X/Y/Z scale controls) so you nudge, position, and resize without deleting and rebuilding. |

---

## 3. One Unifying System: Shapes + Joints + Signals + Behavior Chips

Marble mazes, simple electric circuits, physics experiments, and attack/defend strategy games all share **four composable primitives**:

1. **Shapes & Tracks (`partRegistry`)**
   - Non-blocky building blocks (`sphere`, `capsule`, `chute`, `wedge`, `cylinder`, `bumper`) with tuned friction and restitution.
2. **Mechanical Joints (Next)**
   - Physics constraints between assemblies: `hinge`, `motor`, `spring`, `piston` — enabling flippers, elevators, windmills, and wheeled bots.
3. **Signal Wires (Next)**
   - Declarative directed edges (`sourcePartId.out → targetPartId.in`) carrying boolean/analog signals:
     - **Inputs:** `button`, `pressure_plate`, `proximity_sensor`, `timer`
     - **Logic:** `and_gate`, `or_gate`, `not_gate`, `toggle`
     - **Outputs:** `led`, `thruster`, `motor`, `piston`, `blaster`, `spawner`
4. **Autonomous Behavior Chips (`partBehaviorRegistry` & `Assembly.behaviors`)**
   - Pluggable AI/autonomy ticks that run inside the ephemeral Play Mode simulation:
     - **`patrol_bot`:** Moves autonomously along a patrol path, turns cleanly on intervals or obstacle bumps, and stays upright.
     - **`turret`:** Scans continuously and delivers kinetic defence pulses / shots toward nearby dynamic bodies.
     - **`bumper`:** High-restitution pinball/arena bumper that kicks nearby dynamic bodies away on contact.
     - **`thruster`:** Fires directional thrust along its local forward axis (`-Z`).
     - *(Planned)* Team tags (`blue` / `red`), `chase`, `guard`, `flee`, and `spawner` chips for full attack/defend strategy rounds.

---

## 4. User-Designed Stamps & Prefabs

Stamps are no longer just hardcoded arrays in `packages/core/src/stamps.ts`.
- **Save Selection as Stamp:** Any selection of parts (preserving shapes, scales, rotations, colors, and materials) can be saved with one click into the user's custom Stamp library (persisted locally and registered into `stampRegistry`).
- **Next Step:** Persist custom Prefabs as full `Assembly` templates in Postgres so they carry internal joints, wires, and behavior chips across sessions and multiplayer rooms.

---

## 5. Phased Implementation Plan

- **Phase 1 (Implemented Now — Vertical Slice):**
  - Smooth Arrow-key camera glide, `Space + Drag` pan, ground-plane panning, closer `minDistance`.
  - New non-blocky & autonomous parts (`sphere`, `capsule`, `chute`, `bumper`, `patrol_bot`, `turret`) with 3D geometries + colliders.
  - Live autonomous Play Mode behaviors (`patrol_bot`, `turret`, `bumper`, `thruster`) + static anchoring for tracks/bumpers/turrets so marble mazes & arenas work out of the box.
  - 1-click **Marble Maze** and **Patrol Arena** starter stamps.
  - Direct on-canvas **3D Move Gizmo** on selection (respecting part scale) + **"Save as Stamp"** in the contextual selection bar.
- **Phase 2 (Drag-to-Size & Sockets):**
  - 2-step drag-to-size primitive creation (footprint → height) and visual magnetic socket snapping (`PartPort`).
  - Interactive 3D scale/rotate handles right on the canvas.
- **Phase 3 (Wires, Joints & Strategy Mode):**
  - Signal wire tool (`pressure_plate`, `switch`, `and/or/not` gates, `piston`, `motor`) + team-tagged autonomous bots (`blue` defenders vs `red` attackers).
