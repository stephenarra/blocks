# Replayable Village — accepted design

> **Local Play on the founding island.** One person is in the light. The morning is their thought. The day is how you meet it. The evening writes one fact into their history, and that fact is tomorrow's thought. Shared rooms retain their previous rules.
>
> **Removed (2026-12-17):** The optional Festival hold, its result stamp, the New postcard reset, and the village souvenir-stamp collection were removed from the product. Served and waiting cottage status remains as a visible service read. Older Festival/stamp passages below are historical design notes, not shipped behavior.

## Purpose

Three people are enough to care about. One is in focus. The others are how you help them, or the person the evening leaves unsettled. A fourth person does not arrive. Someone steps into the light only when the focused person is housed and fed, or when a hidden place reveals them.

Each person remembers where they live, what last fed them, who helped, and which hidden places they have been shown. Their gift stays who they are. The rabbit keeps the hall and will not step into the water. The otter fishes and stays by the water. The hedgehog tends a garden and needs a door. History changes where they will use that gift.

The four facts of [glade.md](glade.md) still describe a placement. Reach is whether today's thought can be walked. Company is who meets on that walk. A discovery is a place the hall cannot see. Trace is the history written at evening.

## The day

1. **Morning.** `morningThought` reads the cast and the island and returns one thought. The sentence and the tile belong to the focused person.
2. **Day.** The player places, connects, and visits. Buildings open when placed. Visiting a hidden place, or laying a path beside it, reveals it. A revealed place can change the live thought before evening: the rabbit looks down the lane until the otter can reach the hall, and then looks toward the water.
3. **Evening.** `resolveEvening` settles only that thought. One fact is written. The day number advances. The next focus is the person that fact left without a home, or the same person if the thought is still open.

Bread and fish are two ways to feed the rabbit. A mill and a market the hall can reach write `rabbit-fed-bread`, and the hedgehog comes to the edge wanting a door. The willow pool, once revealed, and a path from that bank to the hall write `rabbit-fed-fish`, and the otter is the one who needs a door. A cottage on the hall's side of the brook houses the hedgehog. A cottage on the far side houses the otter. Where the door goes is the next morning.

## Architecture

Local Play keeps this state in `@blocks/core`, apart from the crowd simulation and the festival grade. Shared rooms do not read it.

| Module | Owns |
| --- | --- |
| `cast.ts` | The three people, their memory, and the serializable `CastState` |
| `discoveries.ts` | The willow pool on the far bank, and when a visit or a path reveals it |
| `day.ts` | The live thought, the evening fact, and who is in the light tomorrow |

`CastState` is saved with the founding-island week. Old saves open on the first morning. The scene shows the thought and asks the player to turn the page. It does not invent a second story model.

## Design constraints

1. **Placement is the strategic verb.** Cards are permission to put something on the ground. The choice is where, when, and what compromise to accept.
2. **No separate combat phase in local Play.** The Festival is a report on the layout, not a wave to survive. Crows, high water, and mist are properties of place and season, not units with hit points.
3. **No arbitrary bonuses.** No named pair synergies, hidden speed multipliers, or extra coins for a clean run. A result that cannot be pointed at on the island is not part of the game.
4. **No caption that replaces the picture.** A charter, report, or stamp may name a mark that is already visible, but the mark must exist on the island before the text explains it.
5. **One game on `/village`.** Play and Sandbox remain the two modes. New islands, seasons, and projects live inside that scene, not as new routes, maps, or separate games.
6. **Shared rooms keep legacy behavior during the transition.** Multiplayer/shared village rooms retain their existing rules until a separate approved change migrates them.

## First playable slice

Prove two mornings. The first is the rabbit's hunger, met by bread or by the willow pool. The second is the person that choice left without a door. A player who has turned the page can say who was in the light, which fact the evening wrote, and who speaks tomorrow.

Timber is not a gate. A bridge, a third cottage, and a second market open when they are placed. Exposure, festival grades, household biographies, and further islands stay later. The grade may still be computed; it is not the reason to play.

| Beat | Question to create through the layout |
| --- | --- |
| Open | With 15 starting coins (and the one-time welcome basket on its way), buy a mill and market together, or spread into cottages and a crossing? |
| First sale | Is the market garden clear and the mill reachable in time for a shopper, and can the merchant carry the sale coin home? |
| First coins | Do you see the welcome gardener basket return to the hall within opening seconds, then the merchant carry a sale pouch over the real lane to the hall? |
| Second slot | Which two cottages can reach this stall, and where could a second market serve a third? |
| Dry service | Can another mill or stall route serve every cottage without a bridge in the flour trip? |
| Festival | Is at least one cottage served, and is this the village you want to stamp before continuing or replaying? |

These are pacing goals. There is no required build order and no forced run length. A first-time player should see the welcome basket within the opening seconds, be able to place a market and mill, see a first completed sale and its merchant coin reach the town hall, and understand the path to the Festival in roughly 3–6 minutes; a replay should take roughly 2–4 minutes. Treat these as hypotheses, not measured outcomes.

- **Where:** local **Play** on the existing founding island. Sandbox is unchanged. Shared rooms keep legacy behavior. No new route, map, or island is added.
- **Length:** continuous daylight, untimed, with no mornings, Rest action, or staged night. The player builds, previews, watches residents, pauses, and freely revises placements at any time. Pause stops walks and all income.
- **Opening purse:** 15 coins. A visible gardener brings a one-time **welcome basket** to the town hall within the opening seconds; on arrival it pays **+1 coin once**. Building costs stay as established in [glade.md](glade.md): mill five, market four, cottage or bridge three, and path, tree, or flower bed one. All cards available in Play are available from the start. The welcome basket does not recur on reload; a fresh replay starts with it unused again.
- **Income.** A gardener brings one coin per basket. Merchants bring two coins per pouch. The hall credits each arrival with a chime and a visible receipt. A sale, a queued pouch and a refund are distinct events.
- **Market service:** a market needs its **kitchen garden** plus a **reachable mill** for flour and bread service. Each stall has **two timely cottage slots**. The flour trip consumes part of the market's warm window, so a **longer flour trip leaves less time for shoppers**. Extra stalls add slots. An orange ring marks a cottage that can arrive in time but has no slot. Tap the waiting count to find it and inspect the route. Without a mill, connected stalls can still complete produce sales and queue coins, but those sales do not count as bread service. The sale-coin queue and merchant are part of this visible-income rule; physical customer queues at the stall remain a later visual improvement.
- **Scoring:** deterministic scored service read from the village at the Festival bell: working gardens, reachable timely flour deliveries, timely cottage slots, and dry supply routes. Sales queue coins during play; the grade does not depend on lifetime coins, pending coins, or idle time.
- **Festival and stamp:** the Festival is **optional once at least one cottage is served**. Bronze requires at least **one served** cottage; silver requires at least **two cottages** and a **strict majority** of all cottages served; gold requires at least **four cottages** with **every cottage dry-served**. A personal-best stamp is kept on this island across replays. Every threshold is visible in the village and reported without replacing it.
- **Count every cottage.** A door cut off from the market stays in the denominator. Multiple markets can serve the same cottage only once for scoring. The hall receives income but is not a cottage.
- **Save and resume.** Keep the world, purse, placement state, stamp, the one-time welcome-basket flag, trade milestone, unfinished sites and pending income together in browser storage. Pending sale coins are saved. On reload, in-progress merchant and gardener trips restart from their origin; they do not resume mid-lane, credit early, or pay twice, and offline time earns nothing. The stamp is a personal record. No server verification or leaderboard is implied. Sandbox edits never enter a scored run.
- **After the Festival:** the player may **continue the same village unscored** or **replay** from the fresh opening state, with the welcome basket unused and no pending coins. Continuing stays unscored and does not improve the scored stamp; replay keeps the personal-best stamp.
- **No local dusk combat:** local Play does not run a dusk wave, combat-style defense, or a separate fight phase. The old dusk/combat path is not extended; shared rooms retain legacy behavior.
- **Free revisions:** undoing and redoing a placement at any time restores or charges its build cost through a separate refund/charge path: immediate, not carried by a merchant or gardener, and never erasing coins already earned or pending from sales or hall trips. The visible preview and service state update immediately.

## The structure

| Loop | Scale | What changes | What is fixed |
| --- | --- | --- | --- |
| **Continuous daylight** | Untimed; advances while unpaused | Placements, sales queued at markets, visible merchant and gardener trips, hall trips only below 5 after the welcome basket, visible waiting, optional Festival | Four facts; placement rules; building costs |
| **Optional Festival** | Once at least one cottage is served | Scored grade and personal-best stamp | Served and dry-service facts; every cottage counted |
| **Continue or replay** | After the Festival | Keep the same village unscored, or reset to fresh opening state | Cards, rules, founding island; personal-best stamp |
| **Almanac** | Ongoing seasons and years (pending) | Seasonal pressures, new households, commissions, festivals | The island; land and building rules |
| **Island family** | Across maps (pending) | Which compromise the geography rewards | The same cards, rules, and simulations |

**Continuous daylight** is the replayable active play. The **Festival** is an optional checkpoint for a stamp. Continuing afterward is the unscored village; the **Almanac** later adds memory to that continued village. A fresh replay uses the same island with the village, purse, pending queues, and welcome basket returned to their opening state while keeping the personal best.

## Continuous daylight and the Festival

- Local Play runs in continuous daylight. There is no morning clock, Rest action, or fifth-morning payout. Simulation advances while unpaused; pause stops walks and all income, including active time for gardener trips, merchant carries, and coin arrivals.
- The player builds, previews, watches residents, and rearranges freely at any time. Undo and redo change only the placement cost; refunds are separate ledger adjustments, and coins already earned or pending are preserved.
- After the welcome basket, the gardener only sets out below five coins. A trip takes about 24 active seconds when a cottage has bread service or a merchant has already paid the hall. Otherwise it takes about eight. This gives a disconnected village a way back into trade. Each market sends one merchant at a time. If a road breaks, the pouch waits until the route reopens.
- A **Village Charter** (playtest idea) can name two or three observable world states, not a list of steps.
- The Festival may be held once at least one cottage is served. Waiting longer never raises a grade by itself; the village at the bell is the result. There is no forced Festival.
- The Festival grade is the deterministic scored service from working market gardens, reachable timely flour deliveries, timely cottage slots, and dry supply routes. Bronze is at least one served cottage; silver is at least two cottages and a strict majority of all cottages served; gold is at least four cottages and every cottage dry-served.
- A **personal-best stamp** records the best grade on that island across replays.
- After the Festival the player chooses one of two paths: **continue unscored** (same village, no better stamp) or **replay** (fresh opening state on the same founding island, keeping the personal best).

### Village Charters (playtest idea)

A charter is selected from the current world, island profile, season, and seed. It does not invent a new rule. Each line names something the island can already show.

Vocabulary:

- A home on the lane, its path connected, flowers at the door.
- A market beside the green, a mill turning, flour reaching the market.
- A bridge across the brook, a landmark awakened or restored, a clearing discovered.
- At the Festival: the village in full swing, with the service facts that determine the grade.

The charter is not a forecast panel. Its lines correspond to marks already drawn in the scene: a ribbon along a working walk, a ribbon stopped at a cut, a resident waiting at a bank or full stall, a damp deck, crows over open ground, stones at the market bank.

### Service report (design target)

The service report names visible facts from the built layout, and the Festival scores the resulting service:

| Source | What it measures | Tension it creates |
| --- | --- | --- |
| Actual sales | Each sale queues a pouch worth two coins. Credit it on arrival at the hall. | A shorter lane gets spendable coins to the player sooner. |
| Garden baskets | One coin per trip. After the welcome, send help below five coins. | Bread service or a first payout slows garden trips from about eight to 24 active seconds. |
| Market garden and mill | Working garden cells yield produce; a reachable mill turns produce into flour and enables bread service; the flour trip shrinks the shopper window | Building over beds closes service; a longer flour trip leaves less time for shoppers |
| Stall slots and visible waiting | Two timely cottage slots per stall. An orange ring marks overflow | Tap the waiting count to visit each affected cottage |
| Served and dry-service facts | Each cottage's timely walk to a stall; dry service means the mill's flour route crosses no bridge | Bronze starts with one door; gold needs at least four cottages all dry-served |
| Exposure | Visible marks for open-sky mill, damp low deck, and low-gap mist | Later-phase pressures add recurring costs; the mark is shown before any report names it |

A market plants two kitchen beds on its right when the meadow and approach are clear. The preview marks those two cells. Building over them closes the garden. A flower bed on a cottage doorstep keeps its resident home.

A market works when its kitchen garden is clear and flour reaches it from a reachable mill. Each stall provides two timely cottage slots. A cottage is served when its walk reaches a timely slot while that stall's flour supply is working. The flour journey takes time out of the market's warm shopping window, so a longer flour trip leaves less time for shoppers. The shopper has ten walk-seconds minus the flour trip, with a minimum of two seconds. Assign cottages to maximize the number served, then prefer dry supply and shorter walks. A second stall adds two slots. Without a mill, stalls can still sell produce; each completed produce sale queues a two-coin pouch at the market for the merchant, but does not count as bread service. Waiting longer in real time never improves the result. The Festival grade reads the served and dry-service state at the bell, not lifetime coin totals or pending deliveries.

| Stamp | Required layout |
| --- | --- |
| No stamp | No cottage served |
| Bronze | At least one cottage served |
| Silver | At least two cottages and a strict majority of all cottages served |
| Gold | At least four cottages and every cottage dry-served |

The highest qualifying stamp wins. **Dry-served** means the cottage is served by a timely stall whose mill has a bridge-free supply route. A cottage may cross the brook to collect bread. A second mill on the near bank can supply the same stall. High water is a future live pressure.

### Shared site tension

The Willow Bend preset demonstrates the intended optimization.

- Beside the mill yard: short flour walk leaves more of the warm window for shoppers, no nearby household arrivals, bare market bank.
- On the cottage green: households arrive and stack bank stones, but the flour walk crosses the shared bridge and is longer, leaving less time for shoppers and inheriting the bridge's exposure.

That is throughput against company against a dry crossing. The other cards should produce the same kind of choice rather than a dominant placement.

## What a want is

Wants are a closed set read from the island. They are not biographies and not a quest log.

| Want | When it is open | Met when |
| --- | --- | --- |
| Bread | The hall, before it has been served. After that, any cottage the stall has not served | A garden market with a reachable mill can complete that door's timely walk |
| Cross | Bread at the hall is met, and no cottage is waiting for bread | A bridge joins the hall's bank to the meadow the resident is facing |

A stopped cross want stands on the near bank, at the gap. Stones appear only where a bread walk has arrived. The hall is a home for this want. It stays out of the cottage count used by any later grade.

## Goods

- **Produce** and **flour** move between the garden, the mill, and the market.
- **Bread** is the loaf a served door comes home with.
- **Coins** are the one purse. The resident who completed the sale carries them to the hall. The purse changes when that walk arrives.

A second global balance is not part of this loop. Trees, flower beds, and paths are places, not construction materials. Local Play does not wait on a hauler.

## The Almanac (later phase, pending)

After the Festival, the player may continue the same village **unscored**. The current layout can resume in the same browser. Later, remember individual residents and the history of each year. Once money is abundant, land, routes and competing uses of space should still be scarce.

- **Time advances by choice.** A player may turn the page to the next season or year when they want new conditions. It remains untimed.
- **Seasons rotate pressure, not rules.** Each season changes which exposure is active and which marks are drawn on the island. A hidden rule change is not allowed.
- **New households arrive.** A spare connected door can invite a new resident with one visible disposition. More households create more people to serve and more hands in different places.
- **Commissions come from the state.** Unserved doors, open-sky mills, undiscovered places, and arriving households generate the next piece of work. The cast, day, and discovery hooks are the starting point.
- **There is no fail state in the Almanac.** The village always continues. Bad layout choices produce visible shortage, lost yield, or a stopped walk until the player rearranges.
- **Persistent history:** households, their dispositions, and the village's history persist with the continued Almanac village in this later phase.

The Almanac is for keeping and growing a village. It is not the high-score mode. Mastery and comparison belong to fresh Festival runs, where the purse and ground reset.

### Seasonal pressure profiles (later phase, pending)

| Season | Pressure | What the player sees | What it changes |
| --- | --- | --- | --- |
| Spring | The brook runs high | Damp deck or soft-bank mark on low crossings | One shared crossing is less reliable; alternate routes rise in value |
| Summer | Long warm window and festival traffic | Ribbons and served doors multiply | Company and short walks pay; spreading thin hurts |
| Autumn | Crows over open mills | Crows circle every yard without shade | Trees or the hall's lee compete with ground for paths and yards |
| Winter | Mist gathers in low gaps | Mist mark at gaps and low walks | Walls, gates, and hall shelter matter more; far bare walks cost more |

The order and first season can vary by island and seed. The same season must not always follow the same season on every island.

### Household dispositions (later phase, pending)

A household's identity is derived from existing seed and critter identity data. Each household gets **one** visible disposition that changes what a good placement is for them.

- **Baker:** prefers a door near the market.
- **Homebody:** stays home if flowers are at the door, so is not available to carry.
- **Fisher:** needs a waterside cottage and a clear bank seat.
- **Carter:** tolerates the long road; others do not.
- **Gardener:** begins a kitchen garden beside the market when the ground and route are clear.
- **Elder:** values the hall's lee and a short walk.

Two dispositions are included in the pending phase after the first slice. A disposition changes which of the four facts matters for that person. It does not grant a combat stat or a hidden percentage. New households arrive because a visible condition is met, not because a wave counter reached a number.

### Seeded variation

The world already carries a seed that determines landmarks and clearings. A fresh seed can also vary:

- Which clearings and landmarks appear.
- Which households arrive first.
- The opening season and the order of seasonal pressures.
- Which commissions are eligible first.

The island terrain and its named geography must stay recognisable. A new seed changes the puzzle on familiar ground, not the identity of the island. In the first slice, a new seed varies landmark and clearing positions while keeping the lane, terrain, cards, costs, opening 15-coin purse, and one-time welcome basket fixed; the full seasonal and disposition variation arrives with the pending Almanac phase.

## Maps with the same mechanics (later phase, pending)

An island is terrain, starting state, and a pressure profile. It does not get a private rule. New map content is pending; **geography variation uses the existing presets before any new content is authored**. No new route or map is added by the first slice.

### Fixed across all maps

- The seven local build cards and their placement rules.
- The four facts and their marks.
- Visible income and resources: the one-time welcome basket, repeat below-5 gardener trips, per-market queued sale coins, visible merchant lane trips to the hall, and distinct produce, flour, bread, and coins.
- Pathfinding, deliveries, production, kitchen gardens, doorways, wear, fishing, and festivals.
- Market garden and reachable mill service, two timely cottage slots per stall, longer flour trips shrinking the shopper window, visible waiting, and extra stalls.
- `placementRead` evaluations for market, mill, wall, and bridge.
- Village Charter, service report, and mastery logic.

### Variable by map

| Variable | What it changes |
| --- | --- |
| Terrain and brook shape | Which sites can serve, shade, cross, or shelter |
| Number and kind of crossings | A shared bridge versus two decks that split company |
| Good-site competition | Where the lee, mill yard, cottage green, rise, and soft bank sit |
| Starting purse and kit | Whether the first temptation is housing, market, bridge, or shade |
| Season order and profile | Which exposure arrives first and which needs combine |
| Household mix | Which dispositions and needs enter the village |
| Landmarks and clearings | Which distant rewards compete with town roads |
| Mastery goals | What "excellent" means on this island |

### Map-construction checklist

A map is not ready for admission until it passes all of these:

1. At least two legal sites for one building give opposite benefits that a stranger can point to.
2. One shared or vulnerable link affects several walks at once.
3. One distant reward competes with town density.
4. At least one obvious placement is wrong for a visible seasonal reason.
5. No single card or opening move dominates every seed.
6. Every season pressure shown on the map uses marks from [glade.md](glade.md), not a new vocabulary.

### Map families under consideration (pending)

The first geography work varies existing presets rather than adding new islands. Names below remain examples, not admitted specifications.

- **Willow Bend:** the existing split between mill yard and cottage green, with one shared bridge.
- **Harbor Cove:** tidal bank, soft shoreline, fisher and otter life; high-water seasons reward higher ground and a second approach.
- **Twin Crossings:** two decks split who meets; each deck is exposed, so sharing and resilience compete.
- **High Ridge:** a high mill with a long carry and no lee; open ground competes with shelter and company.
- **Long Lane:** a distant landmark competes with a compact market cluster for the opening purse.
- **Willow Weep:** scarce dry ground, soft banks, and kitchen-garden pressure; flowers, beds, paths, and bridges compete for the same few tiles.

## Mastery, records, and reasons to replay

- **Festival grade:** bronze, silver, or gold for the scored Festival state. Bronze requires at least one served cottage; silver requires at least two cottages and a strict majority of all cottages served; gold requires at least four cottages all dry-served. Every condition is derivable from visible facts.
- **Personal-best stamp:** each island keeps its best grade across replays. A replay resets the village, purse, pending income, and welcome basket to the opening state but keeps the stamp.
- **Mastery goals:** optional extra conditions such as every occupied door served, every landmark restored, every clearing found, or no exposure mark triggered. They extend replay without adding a fail state.
- **Replay:** reset the same founding island to its fresh opening state and try again for a better stamp. A replay may reuse the seed or draw a new one for landmark and clearing positions; lane, terrain, cards, costs, the 15-coin purse, and the one-time welcome basket stay fixed.
- **Continue unscored:** keep the same village and pending coins or trips after the Festival without improving the stamp. Persistent households and history arrive with the pending Almanac phase.
- **Weekly challenge:** deferred. No shared weekly seed, leaderboard, or Island of the Week is part of this direction yet.

Progression is horizontal: new cards, household dispositions, island pressure profiles, landmarks, and stamps. It is not a permanent multiplier that makes older islands trivial.

## Later phases (pending)

A growing village should create new decisions. Test a third cottage competing for two timely slots on a lane that comfortably serves two. Does someone now wait visibly? Can the player point to a shorter flour route, a second stall, or a garden that would help? A waiting resident should be visible where the walk stalls. The Festival grade must not reward leaving the tab open or pausing to exploit time; the hall's below-5 gardener trips are only visible recovery, not a scoring shortcut.

At the Festival, ring the bell and let the existing residents walk their real routes. A busy green, a waiting household, and an empty stall should explain the result. Let the player skip the gathering. Use the same outcome at every playback speed.

For the first lasting trace, let successful visits leave stones beside the market. When high water arrives, that bank can stay open. Give the player visible warning before a pressure changes. Test a temporary closure before adding a second pressure. Crows should take a visible portion of exposed flour, mist should slow exposed walks, and summer should bring more customers. Keep every loss reversible.

Build and validate in this order.

1. **Living festival:** the Festival becomes a visible ongoing gathering and activity, beyond a scored end state.
2. **Exposure pressures in order:** high water and stone trace first, then crows over open mills.
3. **Mandatory visible tradeoffs:** every placement card has an observable help and cost before it is admitted.
4. **Two household dispositions:** the first disposition set enters as a later phase after the slice.
5. **Geography variation:** use existing presets before authoring any new map content.
6. **Persistent Almanac households and history:** continuing villages retain residents, dispositions, and history.
7. **Weekly challenge:** deferred until personal-best replay is proven.

## Guardrails

- **Income comes from visible events.** Start with 15 coins. A gardener pays one on arrival and a merchant pays two. Pausing stops both. Trade slows the recovery trips. Undo and sales of buildings are separate from income.
- **No disconnect exploit.** Reloading restores the last saved village, purse, pending income, welcome-basket flag, placement state, and stamp together. Pending coins are saved; in-progress merchant and gardener trips restart from their origin on reload. Paused or offline time earns nothing, and already-arrived coins never double-credit.
- **Buildings open immediately.** Local Play does not reserve a tree or wait for a hauler. A placed mill, market, cottage, or bridge works at once.
- **No hidden penalties.** Marks are visible before the Festival. A report may name an existing mark; it may not reveal one.
- **No dominant layout.** At least two genuinely different arrangements should be able to earn the top result — at least four cottages, all dry-served — for different reasons.
- **No new routes or maps.** Local Play stays on the founding island and shared rooms keep legacy behavior. Do not add a story route, separate game, island, or map for this slice.
- **No new verbs disguised as seasons.** Seasons change the weight of reach, company, exposure, and trace. They do not add combat, timers, energy, or bonus tables.
- **No card left without a job.** Local Play ships only the non-combat cards: cottage, market, windmill, bridge, path, trees, and flower bed. Defense-era cards, forecast, heart, run-over, and preparation UI stay out of local Play and the Sandbox build tools; shared rooms retain their legacy path. Unused exports must not remain reachable from `packages/core/src/village/index.ts`.
- **Keep phone legibility first.** Check at phone width. A mark, waiting cottage, or Festival threshold that cannot be read at phone width is not ready. This design does not add a panel to solve a picture that does not show the rule.

## Decisions (resolved)

1. **Day length and income.** Continuous daylight with the delivery and recovery rules above. No forced end.
2. **Exposure effects:** later phases. High water and stone trace come before crows. The first slice uses visible marks and actual sales without a local dusk combat phase. Exact reductions for later exposures are defined in those approved phases.
3. **Almanac:** one continued village on the same island, unscored, with persistent households and history in the later Almanac phase. It does not replace the island.
4. **Card roles:** local Play has no dusk combat; market and mill are available from the start. Any card without a visible non-combat role stays out of scored Play and out of the local build tools until its later phase.
5. **Festival and replay:** the Festival is optional once at least one cottage is served. After it, the player chooses continue unscored or replay; replay returns to the fresh opening state and keeps the personal best. The founding island stays the same map.
6. **Legacy UI and shared rooms:** local Play and the local build tools omit defense-era cards, forecast, heart, run-over, and preparation UI; unused core exports are not left reachable. Shared rooms retain legacy behavior during the transition.
7. **Household dispositions:** one visible disposition per household; two dispositions arrive in the pending phase, not the first slice.
8. **Weekly challenge:** deferred. Personal-best stamps are enough for now.
9. **Grades and service:** bronze is at least one served cottage; silver is at least two cottages and a strict majority of all cottages served; gold is at least four cottages all dry-served. Every cottage stays in the count; dry service means the stall's mill has a bridge-free flour route. See the stamp table above.
10. **Players who liked the old dusk wave:** shared rooms keep legacy behavior during the transition. Local Play replaces the wave with continuous daylight placement, visible event-based income, optional Festival, and no local dusk combat.
11. **Resources.** Coins are the only global balance. The resident who completed the sale carries them to the hall. Local Play buildings are not timber sites.

## Playtest targets

Observe first-time players on phones without coaching. Aim for a first placement in 15 seconds, the welcome basket returning and paying +1 within the opening seconds, a first completed sale within 60 seconds with its pouch visibly carried to the town hall, a visibly understood waiting or slot decision within 90 seconds, and a deliberate Festival-or-continue choice within 4 minutes. Treat these as hypotheses, not measured outcomes.

Track unaided placement (80%), explaining the tradeoff (75%), voluntary rearrangement (70%), earning a first sale coin at the town hall within a minute (70%), using pause and undo correctly (80%), holding the optional Festival and choosing continue or replay (50%), changing opening on replay (50% of replayers), and recalling a particular resident or incident (60%). Record replay separately from continuation.

- **Point and explain:** after a placement, the player can point at what it opened and what it made worse, without a caption doing the explaining.
- **Sale cause and effect:** the player can explain why a sale did or did not complete, naming the market garden, mill route, bridge, or missing timely slot, and why a queued sale coin waits when the lane is disconnected.
- **Distinct resources:** the player can point to produce, flour, bread, and coins as different visible things and knows coins are the only global currency.
- **Waiting and extra stalls:** the player can point at a marked cottage and say whether the stall is full or the flour trip left too little time for shoppers, then add a stall or shorten the route.
- **Visible income and pause.** Can the player distinguish a one-coin basket from a two-coin pouch and explain why the gardener returns less often after trade starts?
- **Festival thresholds:** the player knows before holding the Festival that bronze needs one served cottage, silver needs two and a strict majority, and gold needs at least four cottages all dry-served.
- **Replay instinct:** after the grade, the player chooses continue unscored or replay and can say why.
- **Different opening on replay:** a replaying player changes the opening arrangement rather than repeating the same layout.
- **Fair stamp:** interrupting, pausing, or reloading does not change earned coins or the stamp, does not repeat the welcome basket, and does not let pending coins arrive twice.
- **No dusk combat expectation:** the player does not wait for a dusk fight in local Play and can describe continuous daylight with an optional Festival; shared-room players still have legacy behavior.

If players finish and stop, improve the tension between the four facts, the two-slot stalls, and the visible waiting before adding pending phases, institutions, more maps, or more cards.

## First minute

On opening local Play on the founding island, the player should within the first minute:

1. See the hall, short lane and brook at the normal phone camera, the opening 15-coin purse, and the visible welcome gardener basket return to the hall within opening seconds for +1 once. The old opening showed a wall and an unaffordable tower. Selecting a building opens the existing Plan view to compare both banks.
2. Have the market and mill available immediately and see their placement ribbons, kitchen-garden cells, and exposure marks before placing.
3. Place one, see the lane or garden it opens and the ground it occupies, then undo it to try the other bank. Undo keeps any coins already earned or pending; refunds are separate. A flour ribbon needs both buildings; a lone stall shows produce sales, not bread service.
4. Recognise the gardener’s one-coin delivery and a merchant’s two-coin delivery. Preview a third cottage, identify the marked tree, and watch the hauler open the cottage. Try placing a bridge without a supply route and reconnect it.
5. Have a visible next action toward a first served cottage and, once one is served, the optional Festival — without needing a rules panel or forecast popover.

## Balance observations from the founding island

These seed 42 runs start with the opening already built for 15 coins. They add the third cottage, second market and fourth cottage as soon as each becomes affordable. The times below are simulation seconds, excluding time spent planning and placing the opening.

| Opening | Welcome basket | First sale | First merchant payout at hall | Gold |
| --- | ---: | ---: | ---: | ---: |
| Mill first | 6.1 | 37.4 | 39.1 | 95.3 |
| Market first | 6.1 | 46.3 | 47.4 | 108.8 |

Before timber, eight of ten expansion coins came from garden baskets. With timber, merchants delivered six of the ten coins in both runs. Baskets supplied four, including the welcome basket. These are scripted openings on one seed. Check whether a disrupted village can still afford a path or a new pine.

Observe whether players find the same shortcut. Test a reason to cross the brook, a third household competing for two slots, and a longer flour trip that visibly leaves less time for shoppers before adding islands or more stamps.

## Relationship to current code and docs

- **In local Play** the existing simulation passes completed sales to `hallDeliveries.ts`. Merchants and the gardener use the same paths and movement as other villagers. The purse reads completed deliveries. The coin button locates the hall, and the stall inspector distinguishes money waiting from money on the road. Reloading restarts walks and preserves outstanding coins.
- **Festival service** uses the routes in `placementRead.ts`. A cottage can qualify for bread before its first sale. Bread is a service outcome, not a separate inventory balance.
- **Timber construction** uses the same local simulation, editable world and save. Pending sites survive reload and walks start again without charging a second time.
- **Unchanged transition rule:** shared rooms keep their legacy behavior; no new routes, maps, or extra global currency are added by this slice.

[WORKFLOW.md](WORKFLOW.md) and [glade.md](glade.md) remain the authority for how code changes happen, updated for this accepted first slice and the visible-income revision.
