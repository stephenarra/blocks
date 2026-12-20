# Unified Vision — `/village`

Canonical first-principles design and art-direction contract for `/village`. Where older docs drift on cast, retired systems, or the rendering recipe, this file wins. The feel contract stays [storybook.md](storybook.md); placement rules stay [glade.md](glade.md); story beats stay [STORY.md](STORY.md); process stays [WORKFLOW.md](WORKFLOW.md) and [village-craft](../../.agents/skills/village-craft/SKILL.md).

## The Thesis

> **A living watercolor diorama where every brushstroke shapes a real household's life, the village grows back in response, and the painting itself remembers.**

Every change to `/village` must make that sentence more literally true on the island, at phone size (`390 × 844`), with the words covered.

## Three Pillars, One Game

| Pillar | What it means | What the player sees |
| --- | --- | --- |
| **Storybook Soul** | Beatrix Potter × Redwall. The medium *is* the mechanic: pigment, paper, ink, and mist carry state. | A placement arrives as a **wet-to-dry wash** and settles into volume; undo lifts the wash. **Pentimento stains** keep faint ghosts of removed buildings on the paper (capped, oldest-evicted). **Unpainted Strangers** stand as sepia-ink silhouettes until connection blooms them into full watercolor (`uInkOnly`) — Rook blooms on the bridge stroke. **Pale Fog** creeps over isolated, exposed ground while hearth, bridge, and lantern hubs hold color. **High Water** pools pigment and bleeds dampness across low banks and unguarded crossings while dry rises and sheltered lees stay crisp. Page turns, story plates, and the living score carry the turning of the day. |
| **Household-First Causality** | Inspired by *Hearth & Levy*: every villager has a home, a hearth, a trade, and a memory. Scarcity is **time, distance, and shelter** — never a spreadsheet of currencies. | The **four spatial facts** — `Reach`, `Company`, `Exposure`, `Trace` — are the entire vocabulary. No bonuses, no pair IDs, no health bars. Layout reads as **Safety vs. Becoming**. One person is in the light each morning; the evening writes one real fact and turns the page. **Macro ↔ micro presence**: the portrait rail, follow-cam, and diegetic gestures show the same simulation the island already draws. |
| **Emergent Toybox Delight** | Inspired by *Little City*: the player should feel the village is alive even when they are only watching. | **Zero-friction placement**: space and ecology are the constraint; buildings and bridges open the moment they are placed. **Autonomous villagers** stake sepia-ink blueprints, haul physical timber/driftwood from world stores, and bloom cottages and gardens with a quiet Housewarming `Watch / Not now` note. **Desire paths** wear into open meadow from real foot traffic. **Enclosed nooks sprout urban fabric** — hedges, benches, laundry lines swaying in gust fronts. **Discoverable diegetic Life Scenes** (`brook_picnic`, `market_morning`, `lantern_walk`, `housewarming`) surface in the world, not in a rules panel. |

**Unifying constraint:** no second simulation, no dialogue trees, no rules panel, no caption that explains a result the picture does not show. A caption may only name a mark that is already on the island.

## The 5-Layer 3D Watercolor Pipeline

Every mesh, material, and effect is built through these five layers in order. A layer never breaks the one above it.

| # | Layer | Contract | Where it lives |
| --- | --- | --- | --- |
| 1 | **Geometry & Silhouette** | Meshes come from the drawing: the master island key art, the material palette, or sheets derived from them. Author in Blender, one painted GLB per admitted hero, ≤ 1.2 MiB each, strong top-down silhouette and contact shadow. A `Paint` kit is a fallback with an expiry, never finished art. | `apps/web/public/models/village/hero/`, [art-pipeline.md](art-pipeline.md), [illustration.md](illustration.md), `scripts/blender/` |
| 2 | **Warm/Cool Pigment & Pooling + Anti-Swim Paper Grain** | Warm pigment blooms outward from connected life; cool sepia wash sits on untouched paper. Wet edges pool darker; dry surfaces stay crisp. Paper grain is locked to screen space in `StorybookPostStack` so the sheet never swims under camera motion. | `watercolor3D.ts`, `storybookShader.ts`, `PaintedVillage.tsx`, `StorybookPostStack.tsx` |
| 3 | **Selective Sepia Ink Outlines** | Ink is sparse and intentional: unpainted frontier, wild-growth trees and props outside the painted canvas, silhouettes, and page vignettes. Never a full wireframe. Unpainted ink blooms into watercolor when anchors expand. | `paintedCanvasInk.ts`, `PaintedCanvasMask3D.tsx`, `StorybookSceneVignettes.tsx` |
| 4 | **Watercolor-as-Gameplay Shaders** | Simulation state drives shared shader uniforms — never popups. `uInkOnly` (Unpainted Strangers), `uHighlightFrontier` (held card frontier rim), painted-canvas anchors, pentimento ground washes, Pale Fog mist and lantern pools, High Water damp tint and pooling bleed, cast pigment wash. Reduced motion snaps to the composed endpoint. | `pigmentReactivity.ts`, `pigmentVisual.ts`, `PaleFog3D.tsx`, `PentimentoStains3D.tsx`, `CastPigmentWash3D.tsx`, `PaintedCanvasMask3D.tsx` |
| 5 | **Split-Framerate Motion & Sweeping Gust Fronts** | Camera, input, placement, and simulation stay 60 fps. Hand-drawn character and environmental motion steps **on twos at 12 fps** (`onTwos` / `handDrawnMotion.ts`) for a painted-animation feel. Sweeping **gust fronts** (`villageWind.ts` + `villageSignals.ts`) travel across the glade and bend grass, trees, laundry lines, and smoke in one coherent wave. Never allocate per frame; freeze under reduced motion. | `handDrawnMotion.ts`, `villageWind.ts`, `villageSignals.ts`, `critterAnimator.ts`, `critterGlbRig.ts` |

## Locked Cast

Three species, seven characters, strong silhouette contrast, zero redundancy. Internal legacy `PersonId` tokens stay compatible through `characterRegistry.ts` (`rabbit → finch`, `hedgehog → milo`, `otter → rook`, `badger → oren`); saves never break.

| Household | Character | Role & silhouette mark |
| --- | --- | --- |
| **The Bramwell Hares** | **Oren** | Elder; notched ear, heavy wool shawl, old valley map. Watchful keeper of memory. |
| | **Clara** | Parent; patched apron, rolled sleeves. Builder and protector of hearth and walls. |
| | **Finch** | Teen; tall, lanky, bright madder scarf (`#913d28`). First to look across the river and push for the bridge. |
| | **Pip** | Young child; oversized hat, one lopped ear. First to trust Rook. |
| **The River Otters** | **Milo** | Older otter; waxed ochre vest (`#bd8949`). Works the raft and reads pentimento under the water. |
| | **Wren** | Younger otter; bright neckerchief. Quick diver and racer along the bank. |
| **The Unpainted Stranger** | **Rook** | Solitary fox; tattered indigo cloak (`#517783`), crooked brass lantern hook. Mist-touched sepia-ink silhouette across the brook; blooms into full watercolor when a bridge spans the water. |

## Convergence Rules

1. **One game.** Local Play and Sandbox live inside `VillageExperience` on the founding island. No new routes, second islands, maps, cameras, or simulations while the opening page still fails.
2. **Placement is the only strategic verb.** Cards, if present, are free permission to place. No build prices, refunds, purses, or payouts gating Local Play; shared rooms keep legacy rules until migrated.
3. **The picture carries the sentence.** A change that needs a caption, toast, forecast, or panel to be understood is unfinished. Prove it at `390 × 844` with the words covered: who is this page about, what are they waiting for, what did the last stroke change and make harder?
4. **Effects combine through shared people and ground**, never through bonuses or pair IDs. Every placement has a help and a cost inside `Reach`, `Company`, `Exposure`, `Trace`.
5. **Admit art one mesh at a time.** Improve existing heroes before adding a new mesh. Any new hero follows [village-craft](../../.agents/skills/village-craft/SKILL.md); generated output is a study until rebuilt in the hand and reviewed.
6. **Mobile and accessibility are part of the art.** 44px targets, reduced-motion endpoints, 1.2 MiB hero budget, pooled instanced geometry with clean `dispose()`, no per-frame allocations.

## Retired — Do Not Revive

- **Legacy coin/card/combat in Local Play.** No dusk combat, no card costs, no welcome purse, refund, or payout gates; coins are not a placement price. Shared-room legacy purse is frozen transition behavior only, not a model to extend.
- **Procedural `Paint` kits as permanent art.** They are placeholders with an expiry, kept only so missing GLBs do not leave holes. Do not extend them to finish the look.
- **Pair bonuses and scoring shortcuts** (`waterside_peace`, `crossroads_stall`, plaza coin), Festival button, result stamp, postcard reset, souvenir collection.
- **Removed prototype routes** (breakfast, bakery, glade) — no recreations as routes or modules.
- **Older cast names as active canon** — archived concept sheets and legacy copy bridge through `characterRegistry.ts`; the seven locked characters above are the only active cast. Future archetypes remain later roster, not active.

## Conflict & *Redwall* / Nations Pivot (Open Design Direction)

Do not shy away from conflict if avoiding it flattens game flow or strategic stakes.

- **Current baseline:** Non-graphic territorial tension driven by opposite-side species expansion, resource scarcity, fog-erasure of uncolored drawings, and **emergent** complementarity from each species' inherent strengths and weaknesses (never hardcoded pair bonuses).
- **Likely pivot if sharper conflict is needed:** Lean into the *Redwall* / *Robin Hood* cliffside-defense direction — stone watchtowers, Hares with longbows, Badger masons/gate-keepers, and holding rope bridges — keeping it storybook-legible rather than graphic. If full physical combat ever becomes central and clashes with the woodland character models, pivot to **Age of Empires–style watercolor nations** on the same underlying territory engine.

## Definition of Done

Cover the words at `390 × 844` and `1100 × 690`. A stranger names who is waiting, what they tried, what the last stroke changed and made harder, and why this person is here today. Capture repeatable **Two Takes** (during the gesture, then settled), then run `npm run check:village` and `npm run check` before finishing.
