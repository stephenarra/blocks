# An evolving village

`/village` is this simulation on the **living village** profile: settlement
growth, landscape memory and emergent resident life are always on for players.
Headless harnesses may use `--ecosystem 0` / `logistics-only` as a regression
control arm. [A landscape changed by daily life](LANDSCAPE_EVOLUTION.md)
describes watering, irrigation, footfall and fallow-garden reads.

The village should develop a history a spectator can read in the landscape.
A carrier repeatedly walks past an empty patch to reach the store. A neighbor
helps with a load. Several people stand to gain from a closer store, so one
stakes it out and somebody brings timber. The new door changes where baskets
go. A household later arrives where there is a spare home and food to live on.
The same settlement can stop growing when the shore loses access to its food.

## Cliffside Harbor seed variation

Cliffside Harbor seed 42 is the authored baseline. Other seeds vary one visible
shortage: a far dock, dry beds, a far grove, or a crowded shelf. The first trade
answers that shortage. Far docks unlock nets/boathouse, dry beds unlock
baking/bakery, and a far grove unlocks carpentry/workshop; crowded shelves keep
housing/lodge pressure as the first civic response instead of forcing a trade.

## Phase one

| Pressure | Choices the simulation compares | What changes on screen |
| --- | --- | --- |
| Long recurring work journeys | Continue, get a handoff, build a closer store or improve a well-used route. Count observed trips and estimate the improvement against actual remaining options. | Carried baskets and traffic concentrate at a different door or along an improved path. |
| Reliable food, no spare homes | Continue ordinary work or organize a cottage with reachable work and food. | A stake and material trips give way to a cottage by the existing neighborhood. |
| A spare home and sustained accessible food | Admit an arriving resident or wait for conditions to improve. | A newcomer walks in, settles at a recognizable door and uses ordinary village services. After the walking cast is full, later households settle into shared lodging without adding another figure. |
| A growing village with spare labor and food | Raise a workshop, bakery or boathouse, or upgrade a cottage into shared lodging. | A new trade roof, oven or boat rack appears, and later work or harvests change. |
| Sustained food shortfall despite active local work | Use existing reachable capacity first, then consider a new garden. If access is the problem, repair access before adding production. | New beds change where residents work and where deliveries start. |
| An empty, underused building with a useful alternative | Keep the building if somebody depends on it. Otherwise consider taking it down if the recurring benefit justifies the labor. | Someone works at the old building and frees the ground. The neighborhood keeps its remaining service. |
| Two valid changes compete for the same space or goods | Honor valid work already underway, give more weight to recurring needs with several beneficiaries and re-evaluate after the first change. | One stake, one stock of timber and one job at a time at that spot. An unneeded proposal disappears. |
| A new boundary changes who can get where | People choose a remaining route. The player can remove the boundary to restore the old route. | Walls divide and frame places. People walk around them or pass through a gap. |

## Building growth and second civic tier

Housing pressure looks ahead by two beds (`VILLAGE_HOUSING_LOOKAHEAD = 2`):
new cottages and upgrades become eligible when `census + 2` reaches current
housing capacity, while still requiring adequate food. While spare capacity
remains, only one new cottage project can be selected; once `census` reaches
capacity, two separate non-upgrade cottage crews may be selected or pending at
once, still capped at two and competing deterministically. Upgrades remain on
`housing:upgrade` and one at a time.

Households beyond the walking cast still eat from stores, but now also bring
materials on a deterministic cadence scaled by offstage household count. They
credit one material to a store up to the current materials target (3 normally,
6 after carpentry/workshop unlocks) and record it in `ledger.produced`, without
adding walking residents or inventing food. Resident gathering in the live
ecosystem runtime follows the same raised target after carpentry.

Food-gap evidence measures required meals from the full census population, not
only the walking residents. A shortage therefore queues garden and food
projects while housing keeps its explicit food-adequacy gate.

After workshop/carpentry, bakery/baking and boathouse/nets all exist and
census reaches 20, a second civic tier unlocks: a unique mill (`milling` adds
garden food output on top of baking), smokehouse (`curing` adds fishing food
output while keeping nets' faster fishing), and kiln (`kilning` adds materials
output at groves and workshops). Shortage seeds still offer only their matching
first trade until it is built; second-tier offers appear only after the full
first tier and census threshold are met. Because enhanced harvest batches can
reach three units, live ecosystem walking residents carry harvest baskets up
to three units while the visible cast itself stays capped at twelve.

## Ownership and composition

The [village foundation](FOUNDATION.md) owns the fixed clock and
resident execution contract. This design adds policies that supply reasons
to use it.

- **Place and environment** validate a footprint, approach, terrain, route and
  placement identity. They compile explicit offers and estimate effects a
  valid change could have on access. The same checks apply to player previews,
  autonomous completions and replay. A road changes per-edge travel time. A
  wall changes passability through its occupied cells. An opening is a gap
  in the boundary. Any later shelter, enclosure or flood effect needs its own
  environmental rule and a measurable beneficiary.
- **Resources and work** account for gathering, transfer, reservations,
  consumption, delivery and changes to stock. Gathering fallen wood or taking
  regrowing branches from a reachable grove gives building a renewable supply
  with finite throughput. The gathering visit takes work and the wood has to
  arrive. Invalidated work releases claims. Salvage can be added when removal
  has a physical output destination and explicit balance.
- **Residents** observe outcomes, compare feasible actions given their needs
  and commitments, and act in the place they can reach. Today they can learn
  from their own repeated trips or benefit from a nearby service before they
  know much about the broader village. A shared proposal holds local evidence
  in the first pass. Any later gossip policy changes discovery or adoption and
  uses the same proposal and work rules.
- **Community projects** supply agreement before an ordinary work project can
  compete for labor. Capture who proposed it, who can benefit and what facts
  they observed. Two residents can support the same local change independently.
  Support expresses a benefit, while work and material commitment use the
  existing task and reservation system. Begin with a single active builder per
  site. A supported project can still wait for timber or labor. Expire stale
  evidence and recheck whether the change is still useful before starting it.
- **Population** checks spare usable cottage capacity and sustained accessible
  food on a slower cadence. Arrival is migration with a finite walking route
  from a reachable place, a stable identity and ordinary needs, work and rest.
  Count pending arrivals against capacity. Pausing admission during a shortage
  is the first recovery rule. A later birth, household or departure policy can
  use the same capacity, food and access facts.
- **The runtime** orders edits, fixed ticks and idempotent completion
  acknowledgements. Core emits an opaque change ID. Only the environment
  interprets it and applies a currently valid change. Retain completion
  identity and exact replay semantics across a save or an unrelated edit.
- **Presentation** reads proposal, work, cargo, route, placement and resident
  state. Use a small stake at a proposed footprint, developed markers and
  materials as work starts, and the new or cleared silhouette as the lasting
  result. A mark should recede when it stops explaining a current decision.

## Conflict and demolition

Start with disagreements over use. A builder can benefit from a shorter route
while a household still needs the store it would replace. A food shortage
can make an expansion wait for scarce work or materials. Model this with
competing feasible choices, reversible pledges, shared claims and protection
for current users. The inspector should name the blocker and what would
clear it. In the view, goods still flow to the contested store, or a stake
waits until someone has timber to bring.

Retirement starts with an explicit, surplus structure that people can walk to
and remove safely. Require a revised access check, a viable replacement
service, and an empty, unreserved inventory. Protect active workers, housing,
critical routes and player-directed placement during its initial use. Hold an
20-second idle window before an eligible removal, so that building and dismantling cannot
alternate in response to one quiet tick. Demolition is a paid work action and
releases a footprint exactly once. Damage, hostile groups, trespass and
coercion are later policy choices.

## Evidence and balancing

Test multiple initial layouts with unchanged seeds. First measure untouched
ordinary operation in both, then pair one real edit with a control at the same
tick. A local store placement can test whether a proposed store becomes
unnecessary. A paved cell on a busy approach can test changed travel time.
An added cottage tests access and food gating separately from new construction.
Placing and later removing a wall tests rerouting and recovery. Use small
synthetic layouts for regression reproducers and full maps for live review.

Record the earliest observable cause, proposer, other beneficiary, actor
carrying material, first work, change accepted by the place and subsequent
journeys. Record admission and arrival separately. Compare per-resident travel
and waiting, deliveries per village and per person, service concentration,
repeated partnerships, occupied homes, persistent project outcomes and
material balance in matched windows. Activity volume is diagnostic. A
spectator's ability to explain the change and what they want to try next is a
separate result measured from unlabeled 1× clips using the foundation protocol.

```bash
npm run --silent village:ecosystem -- --layout all --seed 42 --seconds 180
npm run --silent village:trace -- --ecosystem --layout harbor-bend --seed 42 --from 1000 --to 2500
node scripts/village-ecosystem-proof.mjs --layout cliffside-harbor --seed 42 \
  --project project:road:14,14 --seconds 60 --video
```

The default report compares the ecosystem bundle with the previous village
rules. Add `--place <kind> --cell <x,z> --at <seconds>` to keep the ecosystem
enabled on both branches and apply one validated placement in the treatment.
Walking and waiting figures are estimates from one-second samples. The trace
and placement history carry the exact fixed-step timestamps.
The browser proof records ordinary activity and checks for an actual
environment-applied project while running live with the HUD hidden. It needs a
running dev server. Its captures and event report support the viewer protocol.
On macOS with Chrome installed, `--channel chrome --gpu` uses hardware
rendering for the capture. To watch directly, open
`/village?layout=cliffside-harbor&seed=42&hud=0`. Add `emergent=1` to watch the same growing settlement
with smart-object utility choices; `emergent=1` enables the ecosystem layer
unless `ecosystem=0` is set. Change `layout` to `harbor-bend` to see a
different starting network.

For a one-edit comparison of overlapping store service, use
`--layout harbor-bend --seed 42 --seconds 150 --at 12 --place store --cell 11,13`.
Inspect both the store's first delivered load and any later retirement.
A newly built store that goes straight into retirement is evidence to examine
the build and removal thresholds together.

In the 180-second comparison, seeds 7 and 42 produced the same project order
within each authored layout. Cliffside added cottages, while Harbor Bend added
a garden and store. The layout and the store intervention change what
residents do. Seed changes alone did not change their choices in these runs.

Keep spatial time intact: reduce needless travel through layout, local
services, coordination and infrastructure. Coalesce evidence on a slower
deliberation cadence. Physics of getting somewhere, collecting a load and
building something continue to use the existing fixed step. Population and
construction caps bound the work of the simulation. Visible patterns can
still vary because layout, stock and schedules affect who benefits and when.

## Implementation order

1. Generalize the project effect and implement bounded resident evidence,
   proposal, support and revalidation.
2. Compile homes, renewable material sites and meaningful placement changes
   from real terrain and structures. Prove end-to-end work and completion.
3. Give roads a real time benefit across route choice, movement and the
   observer. Make walls explicit editable spatial boundaries.
4. Add grounded admission, ordinary life for the new resident and the visible
   project cues. Compare layouts with the ecosystem layer kept matched on both
   branches.
5. Record real traces and live footage. Tune against the observed changes and
   run the hermetic village and repository suites before expanding policy.

## Build a new behavior

Write one spectator sentence and one counterfactual before starting. For
example, “The cottages gained a shortcut to the south store, so the old path
emptied.” An agent can then change a small point in the system and reproduce
the result with one command.

| What changes | Where to start | Fast acceptance check |
| --- | --- | --- |
| A structure, ground surface or obstacle | Shared place definitions and the resolver, with the same preview and commit for residents and editor | Validate one placement and one refusal, then compare the compiled site/graph and rendered identity. |
| A new reason to work or organize | Resident evidence or the community policy, using the current action/project kinds | Show the action in a burdened case and its absence when the useful alternative already exists. |
| A new physical operation | The owning core action or environment command | Show prerequisites, shared claims, interruption, resource balance, and one successful replay. |
| A new visual cue | Village observation/view and the scene consumer | Inspect the exact actor, place, stage and a cleared cue after cancellation. Capture one sequence at 1×. |

Start from the smallest targeted test. Use the paired runtime report to find
the first divergent actor, site and tick before reviewing the broader run.
Use the trace CLI for that short tick window. For a cross-layer handoff give an
agent the event or state shape, one fixture, the expected visible result and
the files it owns. New layouts supply geometry and places. Their names, art and
starter history do not participate in resident rules.

## Art and animation follow-up

These are presentation needs for existing game events. Use the same rig,
materials and palette across the two Village layouts.

| Beat | At village zoom | Close detail and animation |
| --- | --- | --- |
| Proposal and support | A single low survey stake or bright cloth tied beside the actual site | Hammer the stake, unroll a plan or point toward the intended approach. Use a reply or inspection gesture only for a resident who is present and taking that action. |
| Gathering and construction | Readable branch bundle, staged timber and a scaffold silhouette | Reach and gather, lift into a two-handed carry, lower the load, then hammer or tamp. Tie material parts to real delivery and scaffold parts to construction progress. |
| New cottage, garden or store | A roof, a row of beds or a distinct wide store door | A first lit window, worked soil, or crates near the source of real deliveries. |
| New resident | Distinct clothing and a travel bundle that can be stowed | Walk in, pause at the new door, set down the bundle. Greeting or a waved reply needs an actual participant. |
| Demolition | Change from work stakes to a cleared footprint | Pry boards, remove roof and frame in readable steps. Show recovered boards leaving only if salvage exists in the ledger. |
| Road and wall | A continuous warm surface or small stone boundary with clearly open gaps | Tamped edges, irregular stone caps and softer color where the road meets grass. The same resolved geometry drives movement and visible footprint. |

Prioritize the survey stake, timber set-down, work progress and newcomer bundle.
Those make decisions and transitions readable before adding extra idle loops.
