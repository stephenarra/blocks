# A village you can read from the island

Implementation plan · December 2026

A spectator should be able to say “They grew more than they could carry. When I took the bridge away the baskets piled up, the village ran short, and somebody found another way. When I rebuilt it the market filled again.”

## Baseline and scope

Cliffside Harbor is the first playable case. In unattended half-second sessions on seeds 1–5 and 42, eight founders grew to 15–17 by 30 seconds and all six runs returned to eight by 300 seconds. On seed 42 disabling garden transport even left one extra resident at five minutes. Preserve local saves, existing controls, the watercolor style and deterministic replay. Multiplayer, new species and a fifty-resident target await evidence on device.

## 1. Make livelihoods sustainable

- Trace actual income, upkeep, immigration, construction and emigration at 30, 60, 120, 300 and 600 seconds. Separate household food from building materials. Charge once per transaction, preserve a buffer before inviting a newcomer and avoid spending the same supplies on construction and growth.
- Give cottages a distinctive residential role. Keep the founding group viable, make homes worth building, and keep growth bounded by land and productive capacity. Avoid deadlock when the first productive structure is a depot. Test depleted, well supplied and land-constrained cases.
- Tie recurring income to real completed work. Make arrival slower than a single windfall and give residents time to recover from scarcity before departing. Target a healthy median of at least 16 at five minutes across baseline seeds, above the floor at ten minutes. Investigate runaway density and oscillation. Never script a population curve.
- Core owns outcomes. Preserve clone semantics, fixed-step determinism and existing non-Harbor scenarios. Use existing westFood, eastFood, agents and harbor.garden.suspended for presentation and measurements.

## 2. Make a broken crossing tell a story

- Use the actual garden route including approaches as the trigger in session and scene. Distinguish a missing workplace from a severed route. Stop normal delivery immediately. Show a waiting carrier and backed-up produce on the farm side. No walking across open water.
- After a sustained interruption provide a slower local fallback or alternate route with a real cost. Retain useful learned behavior or a physical trace after recovery. On reconnection resume the normal trip, clearing the backlog gradually without retroactive production or duplicate credits.
- Compare identical seeds with an intact crossing, interruption at 60 seconds, and restoration at 180 seconds. Sample to ten minutes. Expect lower throughput during isolation, measurable pressure on reserves or residents, resumed delivery after repair and a viable settlement. Check repeated removal, pause, reset and rebuilding either approach.

## 3. Let the scene explain itself

- At island scale favor a populated opening composition, clusters of occupied homes and visible flows of goods. At neighborhood scale expose stock through stacks of physical supplies and vacant versus inhabited buildings. At character scale show arrivals, waiting and departures through movement and carried belongings. Avoid new labels, floating icons and per-frame geometry allocation.
- Keep tools and camera discoverable. Place numerical telemetry behind an explicit debug affordance, retaining developer inspection. Test 390×844 and desktop. Check dusk, occlusion, reset, reduced motion where supported, resource disposal and costs at peak population.
- Capture before, disruption, adaptation and recovery with HUD hidden. Ask an unfamiliar viewer to identify the source, destination, interruption, attempted solution and result before revealing diagnostics. Record ambiguous beats as defects.

## 4. Verification and future additions

Run village:watch paired trials, check:village and check. Compare baseline and new results with the same seeds, time steps and presets. Separately verify live edits because synthetic suspension alone cannot validate geometry. Document actual outcomes and gaps below the plan.

Future additions must identify a need, eligible resident, reachable location, input, visible work, product, failure mode and recovery. A handcart should change load, route choice and deliveries. A species preference should change observable routines under the same conditions. Start a second case only after the bridge story reads. Later test limited interventions per season in local matched worlds before designing network play.

## Reading the scene during integration

Harbor opens with the garden workers in frame. Use Overview to look for occupied cottage lanterns and supplies beside buildings on the two banks. The piles represent faction food reserves on a nonlinear scale. A sack is a visual cue, not a unit of food. Cottage dressing estimates occupancy from the roster and available homes on each bank. It does not establish a permanent address or change housing capacity. Residents carry a bundle on arrival and head for a reachable shore on departure. The Village panel retains the population count for comparison.

For a developer check, inspect `window.__villageInspect().livelihoods` in development. Compare occupied and vacant homes, stockpile locations and visible goods before and after editing a building. Changing only the amount of food should leave the static rebuild count unchanged.

## Bridge verification · seed 42

The headless bridge trial at 20 ms per step removed the crossing just after 60 seconds. At 90 seconds the east bank had 2.72 food left versus 10.43 with an intact bridge. By 180 seconds the farm had 12 carrots waiting and had made one local sale. Restoring the crossing then reduced the pile to 10 by 210 seconds and zero by 600. Leaving it broken kept the pile at 12. At ten minutes the intact, repaired and severed runs had credited 29.72, 20.67 and 11.01 food respectively. All three sustained 18 residents. This demonstrates a short-term supply shock, slower distribution and recovery. It does not demonstrate a lasting demographic advantage from the crossing.

The live renderer was checked with a saved missing bridge and the HUD hidden. The garden workers remained beside the plots and the stand appeared once the fallback activated. The full remove-and-undo sequence was exercised in the headless session. A first-time viewer comprehension test is still outstanding.

## Population verification

Final unattended Harbor sessions on seeds 1–5 and 42, using 0.5-second steps, started with eight residents. The observed population ranges were 8–11 after 30 seconds, 10–15 after one minute and 17–18 after two minutes. Every session had 18 residents at both five and ten minutes, with no emigration. The previous five-minute result was eight on every seed.

The current Harbor limit is nine per bank. Cottages provide housing, depots support work, and controlled land bounds expansion. Households consume food, while territorial upkeep and construction consume materials. New residents require sustained surplus. Food shortages allow 25 seconds for recovery before emigration. All worlds use this single simulation ruleset; place/map presets do not select simulation modes.

The next balance question is how different player choices can sustain different settlement sizes within the same performance budget. Test whether disconnected workplaces and constrained land produce recognizable differences across seeds before raising the ceiling. Avoid counting a shared population plateau as evidence of adaptation.
