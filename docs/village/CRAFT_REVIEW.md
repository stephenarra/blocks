# Village craft review rubric

Use before merging building, season, terrain, or postprocess work. Scores are 1–5; **any line below 4 means redo** before calling the work done. Art-director pass optional on large craft milestones ([DISCOVERY.md](DISCOVERY.md)).

Little City uses the same bar on drawn domains ([swarm master plan §3](https://github.com/yaoderek/littlecity.io/blob/main/docs/superpowers/plans/2026-11-19-little-city-swarm-master.md)); this version matches Blocks watercolor kit and skyline tiers in [AUTHORING.md](AUTHORING.md).

## Rubric

| Criterion | 5 | 3 | 1 |
| --- | --- | --- | --- |
| **Silhouette** | Kind obvious from all four orbit quarters at default zoom | Readable but muddled next to neighbors | Blob or confusable with another kind |
| **Scale** | Height tier matches registry; sits on grid; stacks flush | Minor gap or z-fight at one join | Wrong skyline tier or floats |
| **Line** | Ink edges where a pen would fall; merged batches seam-free | Busy or noisy fine detail | Missing ink or harsh CAD edges |
| **Colour** | Palette/season only; reads day, dusk, fog | One context weak | Off-palette or unreadable in fog/dusk |
| **Hand** | Seeded wobble; not extruded-default | Slightly mechanical | Perfect primitives, no craft |
| **Family** | Matches kit, textures, neighbor buildings | Close but “different artist” | Breaks watercolor contract |

## Proof required

1. HUD-hidden screenshots: `npm run village -- screenshot` — **gameplay** and **overview**; open files.
2. Phone **390×844** and desktop **1280×800** when silhouette or line weight changed.
3. Optional close-up: `/village?studio=<id>` or `node scripts/village-capture.mjs` — never substitute for live proof.
4. Registry/tests: `buildingRegistry.test.ts`, asset budget, `check:village`.

## Orbit stability

**Symptom:** lines, washes, or edges shimmer while orbiting; worse on phone and at 2× DPR.

**Method (from [Little City steady-ink](https://github.com/yaoderek/littlecity.io/blob/main/docs/swarm/steady-ink.md)):**

1. Orbit slowly at gameplay and close zoom on a dense starter place.
2. Watch merged static batches, coplanar paths and treads, thin window bars, and post stack on water.
3. If flicker appears, prefer geometry pride (small vertical offsets at coplanar joins) and stable batching before hiding with more blur.

**Automated check:** `npm run village:perf` includes an **orbit** scenario — use full tier ([VERIFICATION_TIERS.md](VERIFICATION_TIERS.md)) and inspect `scenario.perf` for long frames; visual baseline compares still captures, not sub-pixel motion. A dedicated frame-diff harness is optional future work; manual orbit review remains required for craft merges.

## Do not fake in mesh

- Grounding shade, cast shade, and dusk grading come from shared render/atmosphere — see [HERO_CRAFT.md](HERO_CRAFT.md). No dark base bands or shadow quads in building geometry unless the visual contract documents an exception.