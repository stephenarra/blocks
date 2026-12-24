# Ideas from the previous village simulation

This inventory covers the live WorldSim village that precedes the opt-in
shoreline simulation. Use it to recover design ideas and find their code.
An idea's presence here describes the previous implementation, with no
commitment to preserve its formulas, timing, choreography, or state shape.
The earlier Play/Sandbox storybook is separately archived under
[legacy-storybook](archive/legacy-storybook/).

## What the village simulated

| Area | Mechanisms and ideas | Implementation |
| --- | --- | --- |
| Residents | Species, temperament, ambition, cohorts, energy and rest; exploring, harvesting, returning home, claiming and socializing. Personal decision traces explain choices. | [WorldSim](../../packages/core/src/village/worldSim.ts), [personalities](../../packages/core/src/village/personalities.ts) |
| Perception and memory | Bounded mental maps of resources, territory and obstructions; remembered beliefs can age, and newly perceived changes can invalidate plans. | [WorldSim](../../packages/core/src/village/worldSim.ts) |
| Information and trust | Nearby gossip exchanges remembered information; rumors can be witnessed or heard; notice boards offer an institution-mediated channel. Outgroup trust influences outreach, sharing, trade and invention adoption. | [WorldSim](../../packages/core/src/village/worldSim.ts), [social encounters](../../packages/core/src/village/cliffsideSocial.ts) |
| Territory and conflict | West/east factions claim and reinforce tiles; border tension, theft/raids, walls and gates change the cost of interaction. Player influence affects local conditions. | [WorldSim](../../packages/core/src/village/worldSim.ts), [territory definitions](../../packages/core/src/village/territory.ts) |
| Goods and subsistence | Gather local resources, carry and deposit food or materials, eat through settlement upkeep, trade or share, and reinvest surplus. Roads wear through use. | [WorldSim](../../packages/core/src/village/worldSim.ts) |
| Environmental pressure | Seasons, flooding/high water and low visibility change movement, access or resource opportunity; fires leave burning structures, ruins and scorch. The mill links tides to machinery and work availability. | [WorldSim](../../packages/core/src/village/worldSim.ts), [high water](../../packages/core/src/village/highWater.ts), [machinery](../../packages/core/src/village/machinery.ts) |
| Work selection and learning | Resident crews choose reachable workplaces, travel, and work when capacity and demand allow. Eligibility, availability, preferences and practice influence choices; experience comes from completed tasks. Suspended capabilities skip progress without catch-up. | [resident work](../../packages/core/src/village/residentWork.ts), [practice](../../packages/core/src/village/workExperience.ts), [capabilities](../../packages/core/src/village/workCapability.ts) |
| Garden logistics | Plots, basket loading and crossing, unloading and deliveries; severance can build a farm-side backlog and stimulate fallback work. | [garden](../../packages/core/src/village/cliffsideGarden.ts) |
| Harbor logistics | Dory and sailboat fishing, dock handoffs, quay crane lifts, scaffolding and mill runs. Dependencies can shut down only part of the work chain. | [harbor work](../../packages/core/src/village/cliffsideHarborWork.ts), [harbor adapter](../../packages/core/src/village/cliffsideHarbor.ts) |
| Social activity | Greetings, gestures, shared tasks, rest, trade and reactions. Core contacts and visible choreography have different responsibilities, and a gesture alone does not imply exchange. | [social encounters](../../packages/core/src/village/cliffsideSocial.ts), [simulation architecture](SIMULATOR.md) |
| Settlement evolution | Local opportunities favor different livelihoods. Food, material conditions, housing pressure and capacity influence growth, migration and departure. Buildings and institutions can emerge through local pressures and contributions. | [settlement evolution](../../packages/core/src/village/settlementEvolution.ts), [design notes](DIVERGENT_SETTLEMENTS.md), [WorldSim](../../packages/core/src/village/worldSim.ts) |
| Construction and repair | Dock and stair projects reserve materials, commit labor and progress over time. A notice-board repair fixture demonstrates organizer, household pledges, a scripted stall and rally. Treat that sequence as a visual reference for alternative causal rules. | [construction projects](../../packages/core/src/village/constructionProject.ts), [dock](../../packages/core/src/village/dockConstruction.ts), [stairs](../../packages/core/src/village/stairConstruction.ts), [repair](../../packages/core/src/village/communityRepair.ts) |
| Technology and equipment | Inventions can emerge from recurring friction and spread between residents. Handcart knowledge changes hauling capacity and movement. The physical axe explores crafting, pickup, exclusive use, release, durability and breakage. | [affordances](../../packages/core/src/village/affordances.ts), [equipment](../../packages/core/src/village/equipment.ts), [WorldSim](../../packages/core/src/village/worldSim.ts) |
| Observation and experiments | Inspection, resident decision explanations, event traces, timed actions and replay, headless seeded comparisons, and browser visual evidence with identity and occlusion checks. | [inspection](../../packages/core/src/village/inspectWorldSim.ts), [trace](../../packages/core/src/village/trace.ts), [watch scenarios](../../packages/core/src/village/watchScenarios.ts), [visual evidence contract](VISUAL_READ_CONTRACT.md) |

## A composable experiment in what residents know

Share the place, clock, needs, goods, tasks, and physical movement rules. Change
the information available to the resident's decision at a fixed step. Keep
knowledge separate from truth: a report that a bridge is open cannot make it
passable or credit a delivery. A candidate information interface needs only to
explain what a resident knows, where they learned it, and how fresh it is.
Define provenance in the observation trace so a choice can be traced back to
perception, a message, or a shared update.

| Composition | Information path | What to look for |
| --- | --- | --- |
| Local perception | Residents discover changes through their own journeys. | Who discovers a closure first, where repeated attempts happen, and when work shifts. |
| Local perception plus gossip | Nearby encounters can share bounded reports with age and source. | Whether news travels along routes residents already use, reaches groups at different times, and changes routes before direct discovery. |
| Local perception plus a shared board | Residents post or read a report at an accessible site. | Whether a visible gathering point reduces repeated attempts, and what happens to residents cut off from it. |
| Shared knowledge | All eligible residents receive the same report on a deterministic clock. | Whether faster coordination improves village-level response and which visible differences between residents disappear. |

Start with local-only versus shared knowledge as bookends. Then try gossip
with the same perception range, travel times, work costs, and map edits.
Compare no-edit and changed-map runs per seed and layout. Record time to first
discovery, time until reports reach each group, decisions attributable to
reports, and attempted trips using stale information. Compare actual routes,
site work and deliveries in matched early and late windows. Human viewers can
compare unlabeled HUD-hidden clips and explain who reacted, what changed, and
what happened afterward. Report visibility and comprehension separately.

The same experiment structure can be used for work selection, allocation of
scarce goods, or invention spread. Compose through a narrow input already
used by the resident loop. Add wider interfaces when a second concrete
experiment shows that the existing seam cannot express the difference.
See the [village foundation contract](../../FOUNDATION.md).
