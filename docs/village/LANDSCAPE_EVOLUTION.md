# A landscape changed by daily life

Follow one basket, one bucket, and the feet that carry them. Each says
something about the relationship between work and terrain. The bucket is a
recurring cost a resident can solve. The footfalls make the busiest route
visible before the village spends anything on it. When the work moves, a
formerly busy patch of ground can become quiet again.

## Three observable loops

| What a viewer sees | What must be true in the simulation | What changes later |
| --- | --- | --- |
| A resident walks to water, fills a pail, and returns to a garden. | A working garden needs water, a usable source is reachable, and the same resident completes the trip. | Repeated watering journeys credit a feasible project that would save time. More than one resident must have a reason to support the project. |
| Someone digs a shallow channel and water reaches the beds. | The environment validates the real inlet, channel cells, grade and garden. Work and any materials use the normal project path. The place applies the completed change and tells core whether water can flow. | This garden can produce without bucket trips. Cut the feed and the channel dries. A gardener can resume fetching water if an alternative source remains reachable. |
| A trail appears under repeated footsteps, or older beds grow shaggy. | Only completed walking legs contribute to wear. Only gardens that have been tended can go fallow after inactivity. | A persistently useful worn route can earn a road. When trips shift, the old trail softens. Work can restore an untended garden without replacing its footprint. |

On ground that cannot take a short channel, the useful investment can be a new
garden close to water. Residents weigh the full journey when choosing where
to work. A new site wins attention if it saves real time, and the old site
can rest if people stop using it. A channel can also stay unbuilt because
manual watering is already cheap or the settlement has more urgent work.

## Ownership

- **Core:** Garden work owns collecting and using the carried water for the
  current task. A load entails a person, a source and a route. It ends at the
  garden, on cancellation, or when the altered situation makes the old task
  obsolete. Project evidence records completed actions and realistic savings.
  A completed walking leg or tended batch is also a landscape history input.
- **Environment:** Terrain, occupancy, actual water and legal gradients
  determine what can be built and whether a completed channel carries water.
  World snapshots and replay preserve the channel footprint. Compiler previews,
  actual project completion and player interference share validation. A shallow
  channel can leave existing walking access in place.
- **Presentation:** Show a filled pail during an actual return leg, an earth
  cut at actual construction progress, a wet ribbon only where the channel
  can carry water, and untended beds where core reports them. Wear follows
  real path edges and should recede as an improved surface replaces it.
  Use the existing watercolor palette, a clear at-a-distance silhouette,
  and a few distinctive work accents. Layer disposal is part of the scene
  contract.

The phase space should remain small. Terrain selects the feasible options;
the usual project planner, action execution, fixed clock, and inventory
rules handle the consequences. Visual speed stays believable. If the first
cycle is too slow to follow, inspect which trip, waiting phase, or competing
commitment is responsible before changing the clock.

## Test the landscape at game speed

Use an isolated `landscape=1` timeline inside the ecosystem profile. Watering
changes decisions from the start, and existing ecosystem saves replay those
decisions. Keeping the timelines separate preserves the old progression.
`/village` enables the ecosystem layer by default; `landscape=1` adds the
irrigation/land-history timeline.

```text
/village?landscape=1&layout=cliffside-harbor&seed=42&hud=0
```

```bash
npm run --silent village:ecosystem -- --layout all --seed 42 --seconds 300 --landscape
npm run --silent village:trace -- --layout cliffside-harbor --seed 42 --from 0 --to 2000 --landscape
```

For a causal intervention, keep landscape evolution enabled on both branches
and fill the actual inlet at a chosen time using
`--landscape --fill-inlet --cell <x,z> --at <seconds>`. The report records
watering trips, completed work, deliveries, and the landscape state at the
start and end. Compare trips for the same garden before and after a completion.
Opening a new garden should move work on the map. A photographed channel is
evidence of a change to the place, and a subsequent shift in journeys is
evidence of its use. Check both.

In the seed-42 Cliffside run, the first dirt trail was visible in the
one-second sample at 3s and the first two channels completed by 25s.
Cliffside needed no manual watering in the second half of the five-minute
run. Harbor Bend still needed some manual watering after completing a
channel. Filling Cliffside's west inlet at 28s brought manual watering
back to the affected garden. In a separate paired run, adding a garden
at `11,16` at 25s changed which older garden went fallow. The treatment's
first fallow observation was at 45s, and that garden was tended again
before the 150s run ended.

For a live clip, use the ecosystem proof runner with `--landscape` and the
actual project ID from the headless trace. Film the cause, work, flowing
channel, and later trips at 1×. Capture walking and garden appearance before
and after the change. Ask viewers what went away when the channel arrived.
Keep observer comprehension separate from event counts and visibility checks.

## Art to refine after the first proof

A compact pail with a readable filled silhouette, one low scoop or shovel
pose, and the animation from dipping a pail to carrying it will make the
cause easier to recognize. Distinguish dry earth, a wet cut, and fallow soil
using shared palette tones that remain readable from the default camera.
