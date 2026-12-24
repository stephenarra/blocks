# Autonomous Society, Emergent Institutions & Bird's-Eye Legibility

> **Status**: Design Spec (Phases 1–3)  
> **Scope**: `packages/core/src/village/` (pure deterministic simulation) and `apps/web/src/village-engine/` (Three.js bird's-eye visuals & HUD inspector)

---

## 1. Core Thesis

Right now, `WorldSim` in `packages/core/src/village/worldSim.ts` has bounded local tile beliefs, proximity gossip, EMA reward learning, and species complementarity—but **global state still leaks** into agent behavior (global faction treasuries, omniscient dropoff/shelter lookups, unconditional gossip, and opaque intent selection).

This design pushes the simulation into a **true bottom-up multi-agent society** built around three interlocking ideas:

1. **Cooperation is earned, not default.** The two species have complementary strengths and *could* thrive together, but personal biases, incomplete local knowledge, secrets, and fast-spreading fear rumors naturally pull them apart.
2. **Institutions & technology evolve organically from felt friction.** Instead of an abstract tech tree, agents track concrete *pain points* (wasted trips from stale word-of-mouth, exhausting long hauls, failed solo builds). When enough agents feel the same friction, they invent physical solutions—a **Notice Board**, a **Central Depot**, a **Town Hall**, or a **Crossroads Market**.
3. **Every individual is glass-box inspectable, and social state is legible from a bird's-eye view.** You can read tension vs. cooperation directly in the watercolor landscape (the seam between territories, detours, mixed huddles) and click any critter to see *their* exact mental map, motivations, biases, and secrets.

---

## 2. Eliminating Global State Leaks

| Current Leak in `worldSim.ts` | Autonomous Replacement |
| --- | --- |
| `findNearestDropoff` & `findNearestClearTile` scan `state.tiles` directly | Agents only navigate to depots/shelters present in their own `beliefs` (seeded with their home tile at spawn). |
| `mergeBeliefs` shares all beliefs unconditionally | Gossip filters by `visibility` (`public` / `trusted` / `secret`), `temperament.generosity`, and `outgroupTrust`. |
| `upkeepAndGrowthPass` spends global `westMaterials`/`eastMaterials` to spawn buildings | Buildings & community structures are proposed and funded by agents depositing at local sites/halls. |
| `tension` is purely a global derived number | Each agent maintains a personal `outgroupTrust` (`-1..1`) updated by direct encounters and heard rumors; global `tension` is an aggregate readout. |
| `decideNext` only outputs `intent` + `targetX/Y` | `decideNext` records a structured `DecisionTrace` explaining *why* that choice beat alternatives. |

---

## 3. Agent Cognition, Secrets & Friction

### 3.1 Belief Provenance & Secrecy
Extend `AgentTileBelief` with:
- `source: "seen" | "gossip" | "board"` — how the agent learned about this tile.
- `visibility: "public" | "trusted" | "secret"` — whether the agent will share it.
  - Guarded agents (`temperament.generosity < -0.2`) mark high-value resource tiles (`learnedValue > 0.65`) as `"secret"`.
  - Moderate agents mark them `"trusted"` (shared only with same-faction or high-trust neighbors).
  - Generous agents (`temperament.generosity > 0.2`) mark them `"public"` (shared freely and eligible to be posted on a Notice Board).

### 3.2 Social Rumors & `outgroupTrust`
Add a bounded `rumors: AgentRumor[]` (max 8) and `outgroupTrust: number` (`-1..1`) to `WorldSimAgent`:
- `AgentRumor`: `{ id, kind: "raid" | "trade" | "hoard" | "crisis" | "project", x, y, faction, tick, strength, source }`
- **Asymmetric spread (negativity bias)**: `"raid"` and `"hoard"` rumors have higher gossip priority and slower decay than `"trade"` stories—so one bad incident can sour a village's stance, while trust takes repeated positive contact (or a shared crisis) to rebuild.
- **Behavioral impact of `outgroupTrust`**:
  - `< -0.25`: Detours around out-group agents, refuses trade, spreads fear rumors, favors defensive/isolated behavior.
  - `-0.25 .. 0.35`: Cautious; will trade if complementary need is high.
  - `> 0.35`: Shares `"public"` beliefs across species, joins mixed-species gatherings, backs shared seam projects.

### 3.3 Organic Friction Counters (The Engine of Innovation)
Each agent tracks rolling friction signals (`AgentFriction`):
- `staleInfoTrips: number` — incremented when an agent arrives at a believed resource tile and finds it depleted (`resourceAmount < 0.08`) or changed.
- `longHaulTrips: number` — incremented when an agent travels > 5 tiles carrying resources before finding a dropoff.
- `soloBlocks: number` — incremented when an agent wants to build/trade/cross water or survive `high_water`/`winter` but lacks a complementary resource or partner.

### 3.4 Glass-Box `DecisionTrace`
Every time `decideNext` runs, it writes `agent.trace`:
```ts
export interface AgentDecisionTrace {
  tick: number;
  intent: WorldSimIntent;
  reason: string;              // e.g. "Heading to (7,3) for berries — read on Notice Board"
  motiveScores: {
    survival: number;
    harvest: number;
    social: number;
    institution: number;
  };
  targetTileIndex: number | null;
  secretCount: number;
}
```

---

## 4. Organic Evolution of Institutions & Technology

Rather than unlocking tech via a menu, **institutions emerge when local agents' friction crosses a threshold** and they pool resources to build a physical structure on a tile:

| Emergent Structure | Triggering Friction | Physical Affordance |
| --- | --- | --- |
| **Notice Board** (`"notice_board"`) | Agents accumulate `staleInfoTrips >= 3` | Stores up to 12 `BoardPost`s (tile beliefs + rumor/need notices). Any agent passing within radius 1.8 **posts** fresh public beliefs and **reads** newer posts—solving the inefficiency of synchronous word-of-mouth. |
| **Central Depot** (`"depot"`) | Agents accumulate `longHaulTrips >= 3` | Local resource buffer + rest warmth; agents remember its location and post it to Notice Boards. |
| **Town Hall** (`"town_hall"`) | Agents accumulate `soloBlocks >= 3` + high `sociability` | Holds active community `ProjectProposal`s (e.g., *Crossroads Market*, *Flood Sluice*, *Border Bridge*). Agents vote with their temperament/trust and contribute carried materials. |
| **Crossroads Market** (`"market"`) | Proposed at a Town Hall or on the **seam** when local `outgroupTrust > 0.25` | Neutral mixed-species trade hub. Boosts complementarity payoff, accelerates trust recovery, and visually blends the two watercolor territories. |

---

## 5. Bird's-Eye Visual Language & Lenses

### 5.1 World-Level Tells (Default View — Zero HUD Clutter)
- **The Seam**: High bias keeps a pale paper gap between territories; emerging cooperation spawns a Notice Board or Crossroads Market right on the seam with connecting worn roads and blended pigment washes.
- **Spatial Body Language**: Low-trust critters visibly steer around out-group neighbors; high-trust critters cluster at Notice Boards and Markets.
- **Institution Silhouettes**: Distinct watercolor landmarks for Notice Board (wooden post with pinned paper slips), Town Hall (warm lantern-lit gable), and Crossroads Market (striped awning).

### 5.2 Toggleable Cartographer Lenses
1. **Agent Mind Lens** *(click any critter)*:
   - Softly washes out tiles outside the selected critter's `beliefs` into pale paper.
   - Draws a subtle dashed ink path to their current `(targetX, targetY)`.
   - Opens a compact **Critter Inspector** card in `VillageSandbox.tsx`: Name, species, temperament summary, current intent + `trace.reason`, `outgroupTrust` meter, friction bars, active secrets, and recent rumors.
2. **Gossip & Trust Lens** *(HUD toggle)*:
   - Lightweight ink arcs in `territoryOverlay.ts` showing recent exchanges: warm gold (cross-species trade/cooperation), sepia (in-group gossip / board post), crimson (raid/fear rumor).

---

## 6. Phased Implementation Plan

### Phase 1: Core Epistemic Autonomy, Trust, Secrets & DecisionTrace
- **Files**: `packages/core/src/village/worldSim.ts`, `packages/core/src/village/__tests__/worldSim.test.ts`
- **Deliverables**:
  - Add `source` & `visibility` to `AgentTileBelief`, plus `outgroupTrust`, `rumors`, `friction`, and `trace` to `WorldSimAgent`.
  - Remove omniscient tile scanning in `findNearestDropoff` / `findNearestClearTile` (use agent's own beliefs with home fallback).
  - Update `mergeBeliefs` to respect secrets, trust, and rumor propagation (with negativity bias).
  - Track `staleInfoTrips`, `longHaulTrips`, and `soloBlocks`.
  - Add unit tests proving: secrets are withheld by guarded agents, raid rumors lower `outgroupTrust`, and `trace` is always populated.

### Phase 2: Emergent Notice Boards & Community Institutions
- **Files**: `packages/core/src/village/worldSim.ts`, `packages/core/src/village/simBench.ts`, `packages/core/src/village/__tests__/worldSim.test.ts`
- **Deliverables**:
  - Add `"notice_board"`, `"town_hall"`, and `"market"` building types and `WorldSimState.boards` / `WorldSimState.proposals`.
  - Implement friction-triggered organic placement of Notice Boards and Town Halls.
  - Implement agent read/post interaction with nearby Notice Boards and Town Hall project contributions.
  - Add deterministic tests + `simBench` metrics comparing gossip-only vs. notice-board efficiency and cross-species cooperation rates.

### Phase 3: Bird's-Eye Lenses & Clickable Agent Inspector
- **Files**: `apps/web/src/village-engine/scene.ts`, `apps/web/src/village-engine/territoryOverlay.ts`, `apps/web/src/village-engine/VillageSandbox.tsx`
- **Deliverables**:
  - Raycast / click-to-select a critter in `scene.ts` and expose `selectedAgentId` + full agent snapshot to `VillageSandbox.tsx`.
  - Render **Agent Mind Lens** (highlighting known tiles, dimming unknown tiles) and **Gossip & Trust Lens** toggle in `territoryOverlay.ts`.
  - Build the compact **Critter Inspector** panel in `VillageSandbox.tsx` showing intent, `trace.reason`, `outgroupTrust`, secrets, rumors, and friction counters.

---

## 7. Verification
Every phase must pass:
```bash
npm run check:village
```


---

## 8. Phase 4: Ideas-as-Memes, Emergent Inventions & The Island Chronicle

### 8.1 Emergent Inventions (Friction + Context → Discovery)
Instead of a global tech tree, individual agents can have a deterministic **"Eureka"** discovery when their local friction + environment align:

| `InventionKind` | Organic Trigger | Local Affordance (Only for Agents Who Know It) |
| --- | --- | --- |
| `"handcart"` | `longHaulTrips >= 2` while carrying timber/stone on a worn road | +50% carry threshold & extra road speed bonus |
| `"lantern_post"` | Chilled in fog or `winter` with `soloBlocks >= 1` | Halves fog energy drain & clears fog slightly faster around the agent |
| `"wayfinding"` | `staleInfoTrips >= 2` near a Notice Board or worn road | +35% perception radius & slower belief staleness |
| `"sluice_craft"` | `soloBlocks >= 1` during `high_water` with timber/stone | Resistant to `high_water` slowdown & +50% contribution to Town Hall bridge/sluice proposals |

### 8.2 Ideas as Memes (Personal Knowledge, Secrets & Cultural Resistance)
- Each `WorldSimAgent` holds `inventions: Partial<Record<InventionKind, AgentInventionKnowledge>>` where `AgentInventionKnowledge = { kind, discoveredAtTick, source: "invented" | "gossip" | "board", visibility: "public" | "trusted" | "secret", inventorId }`.
- **Secrecy**: Guarded inventors (`temperament.generosity < -0.2`) mark their invention `"secret"`—they keep the competitive edge to themselves.
- **Transmission**: `"public"` inventions spread via gossip and can be pinned as blueprints on **Notice Boards**; `"trusted"` inventions spread within the faction or to high-trust neighbors.
- **Cultural Resistance**: An agent only adopts an invention from an out-group agent if `outgroupTrust > 0.15` (or during a `winter`/`high_water` survival crunch when energy < 0.4).
- **Lost Tech**: Because knowledge lives strictly on agents and Notice Boards, if all bearers emigrate/starve and no board holds the blueprint, the island forgets it until rediscovered.

### 8.3 Island Chronicle & "What-If" Shocks
- Add `chronicle: ChronicleEntry[]` (max 24 entries) to `WorldSimState` recording emergent milestones (`invention`, `adoption`, `institution`, `cooperation`, `shock`) with tick, season, and storybook headline.
- Add a `WorldSimAction` variant `{ type: "trigger_shock"; shock: "early_winter" | "flash_flood" | "seam_bounty" }` so the player can poke the island and watch how each species innovates and adapts.

### 8.4 Phase 4A (Core) & Phase 4B (UI)
- **Phase 4A**: Implement `InventionKind`, `AgentInventionKnowledge`, `ChronicleEntry`, meme transmission/cultural resistance, `trigger_shock` action, and unit tests in `packages/core/src/village/worldSim.ts` & `worldSim.test.ts`.
- **Phase 4B**: Surface `inventions` in the **Critter Inspector**, add a collapsible **Island Chronicle** feed, and add a compact **What-If Shocks** menu in `apps/web/src/village-engine/VillageSandbox.tsx` & `scene.ts`.


---

## 9. Phase 5: Affordance Registry + Walls & Gates

### 9.1 Declarative Affordance Registry (`packages/core/src/village/affordances.ts`)
Move structure and invention capabilities out of scattered conditionals into a pure, data-driven registry:
- `STRUCTURE_AFFORDANCES`: per-building `blocksOutgroup`, `isDropoff`, `warmthRadius`, `infoHub`, `tradeBonus`.
- `INVENTION_DEFINITIONS`: per-invention `label`, `carryMultiplier`, `roadSpeedBonus`, `fogDrainMultiplier`, `perceptionMultiplier`, `projectContributionMultiplier`.

### 9.2 Physicalized Bias & Reconciliation (`"wall"` & `"gate"`)
- Add `"wall"` and `"gate"` to `ActiveWorldSimBuildingKind`.
- **Wall emergence**: When a faction's average `outgroupTrust < -0.25` (or raid rumors are active) and materials are available, agents raise `"wall"` tiles along their border/seam. Because `STRUCTURE_AFFORDANCES.wall.blocksOutgroup === true`, out-group agents cannot traverse enemy wall tiles and must detour.
- **Gate reconciliation**: When local `outgroupTrust > 0.2`, an agent near an owned `"wall"` converts it into a `"gate"` (`blocksOutgroup: false`) and logs a `"cooperation"` chronicle entry.
- **Bird's-Eye Visibility**: Expose `walls` and `gates` counts in `scene.ts` status and render distinct seam markers for `"wall"` (rust/charcoal bar) and `"gate"` (warm gold arch/ring) in `territoryOverlay.ts`.
