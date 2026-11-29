# Blocks Vision — A Web-Native 3D Toybox & Party Engine

## North Star

**Blocks** is not just a desktop voxel editor. It is a **real-time, multiplayer 3D Toybox & Party Engine** that opens instantly from a link or QR code on any phone, tablet, laptop, or TV — with zero install.

Think **LEGO + Jackbox + Besiege + Ultimate Chicken Horse**:
- A **6-year-old on a phone** can snap together a goofy rocket ship in 60 seconds and immediately launch it.
- **Friends in a living room** can scan a QR code on a TV, build battle bots on their phones for 90 seconds, and watch them smash into each other in a live 3D physics arena.
- **Creators and artists** can sculpt expressive dioramas, drop playable contraptions into a remixable gallery, or co-build live with friends and AI agents.

---

## Core UX Philosophy: "Magnetic Toys, Not CAD"

Most 3D editors feel tedious because they force users to place one cube at a time while wrestling with a 3D camera. Every UX decision in Blocks should optimize for **joy, speed, and touch-first ergonomics**:

### 1. Mobile-First & Zero-Camera-Fight
- **Touch grammar**:
  - `1-finger tap` → place part / stamp onto hit face.
  - `1-finger hold + drag` → drag-to-extrude a face or pull out a box/wall in one gesture.
  - `2-finger drag / pinch` → orbit, pan, and zoom smoothly.
- **Turntable Mode (default on phones)**: Lock the horizon and let a single thumb spin the model on a subtle bottom turntable ring so kids never flip the camera upside-down.
- **6-Face View Cube + Reset**: Always-visible chunky cube to snap to Front, Side, Top, or Isometric in one tap.

### 2. Kill Cube-by-Cube Tedium
- **Shaped Parts on the same grid**: Slopes, wedges, arches, cylinders, domes, stairs, and half-plates snap to the exact same grid as cubes — a sleek spaceship or cozy house takes 15 taps instead of 500 cubes.
- **Kitbash Stamp Tray**: Pre-built, charming assemblies (eyes, wheels, wings, trees, windows, hats, thrusters) that magnetically snap to any surface with one tap.
- **One-Tap Symmetry**: Mirror X/Z enabled by default for characters, vehicles, and rockets.
- **Future Accelerators**: 2D finger-sketch → inflated 3D chunky mesh, and voice/prompt → drop-in stamp.

### 3. Tactile Toybox Juice
- **Curated Toybox Palettes** (Pastel, Neon, Retro, Nature, Primary) up front; full color picker tucked behind an "Advanced" toggle.
- **Procedural WebAudio Foley**: Soft wooden/plastic *clicks* on place, pitch-rising *pops* on drag-extrude, *whoosh* on undo, physics *crunch/shatter* on erase.
- **Micro-Animations**: Subtle spring pop-in when parts appear, squash-and-stretch on stamps, and soft ambient-occlusion toy shading so *everything* looks good without manual lighting setup.

### 4. Progressive Disclosure (Kid Mode ↔ Studio Mode)
- **Toybox Mode (default on mobile & first visit)**: Big chunky bottom dock (Build, Stamps, Paint, Erase, Undo, **Play**). Zero clutter.
- **Studio Mode (opt-in / desktop)**: Unlocks Layers, Materials, Symmetry axes, fine tools, and export/import — all running on the exact same core engine.

---

## Expanding Beyond Plain Voxels

Voxels are the **universal snapping grid**, not the only shape. Like LEGO Technic, Blocks layers richer primitives on top of the grid:

1. **Shaped Parts**: `cube`, `wedge`, `corner_wedge`, `cylinder`, `arch`, `dome`, `plate`, `stairs`, `cone` (with 90° snap rotations).
2. **Functional Toy Parts**: `wheel`, `thruster`, `bumper`, `hinge`, `spring`, `explosive`, `seat`, `cannon`, `booster_pad`, `hazard_spike`, `spawn_pad`, `goal_flag`.
3. **Assemblies (Prefabs & Contraptions)**: Any group of parts becomes a reusable stamp *or* a rigid physics body when you hit **Play**.

---

## Wild Directions & Modes

All of these are **thin modes** built on the same 4 core primitives (`Part`, `Assembly`, `Simulation`, `Session` — see [PRIMITIVES.md](./PRIMITIVES.md)):

### 1. Jackbox-Style 3D Party Games ("Phone = Workshop, TV = Arena")
A host opens a room on a laptop/TV and displays a 4-letter code (`ABCD`) + QR code. Players join on phones, build privately for 60–90 seconds, and then every creation spawns together into the live 3D arena:
- **Build & Battle (BattleBots)**: Build a bot with wheels, bumpers, spikes, and thrusters; drive with a phone thumbstick (or autonomous AI) to knock rivals off a shrinking island.
- **Will It Fly?**: Fixed part budget (e.g., 20 parts) to build a rocket or glider; launch everyone at once across a canyon.
- **Bridge Panic**: Build a bridge across a chasm, then survive waves of increasingly heavy rolling boulders and trucks.
- **Sculpt-Off / Gartic 3D**: *"Build a 'spicy penguin' in 60 seconds"* → vote on favorites → auto-saved party gallery.

### 2. *Ultimate Chicken Horse* in 3D ("Build the Course")
A shared 3D obstacle course between a Start pad and Goal flag:
- **Build Phase**: Everyone picks 1–2 parts from a shared party box (trampolines, icy ramps, moving platforms, spinning hazards, cannons) and places them *simultaneously* in the 3D world.
- **Race Phase**: Everyone switches into block characters and races to the flag. Too easy = no points; impossible = no points.

### 3. Playable Gallery & Remix Culture
Every published creation in the gallery has **Play** and **Remix** buttons:
- Open someone's catapult → hit **Play** → fire it at a castle wall.
- Open someone's vehicle → drive it around a test track.
- Grab any community creation as a **Stamp** to drop into your own scene.

### 4. Living Collaborative Worlds & AI Co-Builders
- Persistent shared islands/towns where friends claim plots and drop interactive toys.
- AI co-builders and external MCP clients (`#3`, `#9`) that speak the exact same `@blocks/core` `Command` language as human players.

---

## Phased Roadmap

| Milestone | Focus | Standalone Value |
| :--- | :--- | :--- |
| **M1: Tactile Mobile-First Builder & Shaped Parts** | `Part` primitive + registry, touch/turntable UX, drag-to-extrude, kitbash stamps, audio/animation juice. | The most fun, effortless 3D builder on a phone or desktop. |
| **M2: Play Mode, Assemblies & Toy Physics** | `Assembly` primitive, ephemeral Rapier `Simulation`, functional toy parts (`wheel`, `thruster`, `bumper`, `explosive`, `seat`), Playable Gallery. | Anything you build can immediately drive, fly, bounce, or explode. |
| **M3: Party Engine & First Multiplayer Game** | `Session` / `GameMode` state machine on Cloudflare DO, 4-letter room codes + QR join, Phone Workshop → Shared Arena (*Build & Battle*). | Pull out your phone with friends and play a 3D physics party game in 10 seconds. |
| **Beyond (M4+)** | *Ultimate Chicken Horse* 3D mode, AI Co-Builder (`#3`), MCP Server (`#9`), 3D Interop (`#5`), chunked worlds (`#7`), community part/game-mode SDK. | An open, extensible 3D creative & game platform. |
