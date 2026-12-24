# Divergent settlement evolution

## Player promise

“After the bridge went out, the farms lost customers. People took up fishing. I planted trees on the other bank and a timber village grew there.” A spectator should recognize the work, change and recovery with the panel closed.

## Implementation sequence

1. Observe each bank independently. At initial load and after edits, count usable meadow, standing trees and accessible shore on the actual 24×24 island. Respect the garden route, working dock and mill. Resolve opportunities from local land and working infrastructure, with diminishing returns. Keep calculations independent of decorative scenery. Feed the same observations into headless and rendered games.
2. Let residents learn a livelihood. In core, compare farming, fishing and forestry using opportunity, species preference and experience. Require sustained evidence to switch. Let good sites attract apprentices and disrupted sites fall back to another trade. Retain bounded knowledge through recovery within the session. Never reroll outcomes per frame.
3. Connect work to survival. Productive work must affect real food or materials, capacity and autonomous construction. Grow beyond the old nine-per-bank ceiling only where supply and housing support it. A loss of work should slow growth, then prompt gradual departures after a grace period. Allow recovery. Protect four founders per bank. Preserve the single-simulation contract and deterministic replay. Avoid one universal end population or a fixed species ranking.
4. Show the difference. Attach working yards to real buildings on each bank. Give farms planted rows and harvest baskets, fisheries a drying rack and nets, foresters stacked logs and a sawbench. Reveal investment gradually. Show specialists carrying appropriate goods during ordinary work, keeping scripted garden, harbor and social interactions intact. Reuse rigs and batch geometry. No new gauges or screens.
5. Prove it. Hold the seed and species constant, change one opportunity, then undo it. Compare steady and disrupted populations, livelihood, output and recovery at 30, 120, 300 and 600 seconds. Repeat with swapped species and multiple seeds. Check time-step sensitivity, reset, disposal, blocked workplaces and Classic. Capture HUD-hidden views at phone and desktop sizes. Run check:village and check. Document any weak signals or remaining limitations.

## Shared implementation contract

All types below exported from @blocks/core through village/index.ts. The core runner owns the definitions. No old save migration. WorldSimState.evolution is optional and activated only by supplying a real Harbor landscape.

- SettlementTrade = "farming" | "fishing" | "forestry"
- SettlementOpportunity = { farming: number; fishing: number; forestry: number } with each score in [0,1]. SettlementLandscape = { west: SettlementOpportunity; east: SettlementOpportunity }.
- setSettlementLandscape(sim: WorldSimState, landscape: SettlementLandscape): void is an explicit simulation input: the first call initializes opportunities/trades from that landscape, later calls preserve learning on edits.
- sim.evolution?.west and .east each expose trade: SettlementTrade, maturity: number (0–1), opportunity: SettlementOpportunity, capacity: number (effective sustainable residents). Additional state belongs to core. Every consumer tolerates missing evolution.
- Web settlementLandscape.ts exports resolveSettlementLandscape(state: VillageWorldState, plan: VillagePlan): SettlementLandscape. Parent calls setter in scene and session, wires inspection, and owns the watch experiment.
- Web settlementYards.ts exports createSettlementYards() returning { group, sync(state, plan, sim, simTileByCell), dispose() } matching livelihoods layer conventions. Parent owns scene attachment. Character work uses life.ts only and helper modules.

## Acceptance

A healthy Harbor should usually sustain at least 16 total inhabitants at five minutes. A long disruption should make at least one bank visibly change work or population in the paired trial. Healthy and constrained settlements should differ at five minutes across multiple seeds. Recovery should be gradual. No UI labels required to identify a bank's specialty. Preserve the existing bridge narrative. Multiplayer remains outside this pass.

## Integrated results

Ran the matched trial on simulation seeds 1–5 and 42. The authored Harbor terrain is identical across these seeds. The intervention runs change actual cells after 60 seconds. Each trial uses 0.5-second simulation steps.

| Trial | West at five minutes | East at five minutes | Total at five minutes | Total at ten minutes |
| --- | --- | --- | ---: | ---: |
| Control | Fishing | Farming | 20–22 | 22 |
| Founders exchanged | Farming | Fishing | 22 | 22 |
| 24 east-bank trees added | Fishing | Forestry | 24 | 22–24 |
| Main dock removed | Farming | Farming | 18–19 | 19 |
| Dock restored after five minutes | Farming | Farming | 18–19 | 22 |

Repair restored fishing in the west on all six seeds. The dock represents fleet access for both banks, so a shore on its own supports a smaller fishing opportunity. Mastery and retained experience are shared within a bank. The simulation credits production over time according to the workers available and the trade’s viability. Individual visual trips illustrate that work and do not trigger an extra payment. All places use the same simulation rules; maps do not inject landscape or site state.

Orbit and zoom between the two banks to inspect the primary yards. The live inspector exposes yard locations under `settlementYards` and specialist activities under `specialists`. The WebGL views use the live scene and its autonomous building placement, which can change available sites compared with the headless map.

Mastery and retained experience remain shared within a bank. A later idea for personal skill, apprenticeship, household history and knowledge passed between generations is recorded in [Lineage, apprenticeship and inherited knowledge](LINEAGE_AND_APPRENTICESHIP.md).
