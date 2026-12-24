# A village that remembers

This file is a record. The game is Play and Sandbox on [/village](http://localhost:3000/village). The layout rule is [glade.md](glade.md). How a change is allowed to happen is [WORKFLOW.md](WORKFLOW.md). Nothing in this file is a backlog.

## What the trials taught

Breakfast by the Brook and The Bakery Choice were separate routes. They redirect to `/village`. Playing them felt like clicking through a fixed story. A crew assignment, a blessing, a letter, and a woodland spirit were ways to explain a result the picture did not show. Those ideas stay retired.

Two findings are still useful on the current page:

- A placement has to change what you can point at. In the bakery trial, the question was whether the player could see the flour, the gathering, and one thing the storm changed because of where the building stood.
- A courier's name was generated from the trip. Eight different names left one cottage in a short Play run, so a player who followed someone home could not recognize them later. Identity has to survive the walk if the resident is meant to be a neighbor.

The sections below describe behavior that already runs in Play. Edit it only by the workflow, on that page. Do not add a wish, a blessing, a letter, a crew, or another workplace because a paragraph here mentions one.

## Play the first trip

Open the editable village, choose **Islands → Willow Bend**, then select **Play**. Follow a courier in a russet coat from the cottage steps to the striped market awning. Watch the basket change hands and the courier walk home empty-handed. The founding island starts with Town Hall and a short lane. For a cottage-to-market trip, build a cottage and connect a market. Sandbox walks remain recreational.

![A courier hands a basket of fruit to the vendor in Willow Bend](../reference/market-handoff.png)

This close-up comes from a review camera aimed at the live exchange. It uses the in-game models and animation.

## Behavior already in Play

| System | Current behaviour | Limits |
| --- | --- | --- |
| [Navigation](../../packages/core/src/village/pathfinding.ts) | The web store reuses the path graph for an unchanged world snapshot. Each graph caches local approaches by building and lane entry. Edits replace the snapshot. | Callers editing a world in place must rebuild the graph. Sparse legacy maps with no building ground retain lane service. |
| [Physical layout](../../packages/core/src/village/places.ts) | One `BuildingPlaceDefinition` per kind holds scale, art yaw, footprint and entrance; doors also declare hinge, leaf and recess placement. Card and build-tool commands choose an explicit facing rotation toward the nearest lane, the auto road leaves from that frontage cell, and the path graph tries the front door first. The web test compares the cottage threshold and door kit against the hero GLB locator. Segment and clearance checks live in [visits.ts](../../packages/core/src/village/visits.ts). | The bounds approximate the art. The clearance describes a pedestrian, not a cart. Mill bounds are coarse. Only the hero cottage has a door leaf contract so far. |
| [Doors](../../packages/core/src/village/simulation.ts) | Each home's hinged door is a spring in the simulation: it swings open while a resident is near the threshold and closes after they leave. It pauses with the sim and resets with it. | Only the hero cottage mesh has an animated leaf. Other building kinds keep their authored facade. |
| [Trip](../../packages/core/src/village/economy.ts) | Depart, take the lane, approach, exchange for 1.15 seconds, leave, retrace the lane and climb home. One visitor uses the stall. Others wait along the final road segment. The existing delivery event scores once at the end of the exchange. New chats require a clear sight line. | No general crowd solver. When a route closes or an endpoint moves, the simulation can retire the courier and redispatch outstanding demand. An interrupted exchange earns nothing. |
| [Acting](../../apps/web/src/components/village/critters/critterAnimator.ts) | Clothed woodland critters lean in and pass the basket halfway through the exchange. Painted walkers use the simulated position directly. | The vendor stays at the stall. The house has no simulated interior. |
| [Environmental history](../../apps/web/src/components/village/cottageWear.ts) | Each completed coin delivery polishes the home tread up to 24 deliveries, independent of point bonuses. Each wall samples nearby water at placement or terrain change. Damp follows the bank when the building turns. | Wear is local to the simulation run. It resets with the simulation and is neither saved nor synchronized. The water effect represents exposure, not accumulated rainfall. |

The [trip tests](../../packages/core/src/village/__tests__/visits.test.ts) cover rotation, scale, clearance, exclusive access, interruption, payment and return. The [doorstep tests](../../apps/web/src/test/doorsteps.test.ts) check water exposure. When changing the porch, compare its Blender locators to the route points and verify all four rotations.

**Local timing sample.** On Willow Bend and Harbor Cove in Play mode, run 1,250 simulation steps of 0.05 seconds, discard the first 50 timings and compare the 95th percentile with a reused graph and a newly built graph. The December 2026 Node run measured 0.12–0.18 ms with reuse and 0.33–0.35 ms rebuilding each tick. Scores and household counts matched. Peak populations were five and four agents. These numbers exclude rendering and phone hardware.

## The kitchen garden

In **Willow Bend**, look to the right of the striped market. In **Harbor Cove** the garden turns with the market. Two adjoining meadow cells on the market's local right must be free of paths, walls, trees and buildings. The [planner](../../packages/core/src/village/gardens.ts) also checks that the gardener can walk to the stall. Competing sites claim cells in stable market ID order.

The gardener plants, waters and waits for the crop to grow. Water darkens the soil, which dries as the plants mature. At harvest the gardener takes the basket, waits for the vendor, then walks the checked route. The vendor receives the basket and the market's crate fills. The gardener returns to plant again. This takes about 21 seconds of simulation time in Willow Bend before any waiting. The garden runs in both modes. In Play, the same stall serves cottage couriers one visitor at a time.

A completed garden handoff increases local stock once. It adds no coins, consumes no demand pins and does not polish a cottage step. Soil, growth and stock live in the running simulation. Removing a site or changing its route resets that plot. Ordinary camera motion, pausing and unrelated edits preserve it. There is no saved farm inventory.

The [garden tests](../../packages/core/src/village/__tests__/gardens.test.ts) cover both islands, steady movement, shared stall access, pause, edit recovery and payment isolation. Run `node_modules/.bin/tsx scripts/blender/capture-garden.ts` against the local village app for a review of the live cycle. The review camera is independent of the player's view. See [the cross-village art plan](art-pipeline.md#carry-the-cottage-style-across-the-village) for priorities and review criteria.

## When you touch a place that already exists

Verify the behavior on Play and Sandbox in the [editable village](../VILLAGE.md). This note is not a request to add a place.

## Author a place once

Store simple local coordinates and rules with the building definition in `@blocks/core`. Reuse the shared `buildingPose` transform. Renderers, garden placement and navigation must agree on origin, scale, quarter turns, the extra artistic yaw and floor growth. Keep meshes, bone targets, shader code and Three.js in the web app. Generate or validate Blender locators against the same data at export. A simplified model must leave access unchanged.

A building that is already in Play keeps this record. Omit fields that have no effect. A new building is a workflow decision, not a blank row in this table.

| Record | Cottage example |
| --- | --- |
| Shape and clearance | Local X/Z wall rectangle, separate porch posts and bench, soft flower beds, walkable tread with height. Ignore roof overhangs above head height. Test the broadest carried load. |
| Approach and destination | Lane → clear waiting spot → foot of steps → threshold. In the current cottage the step approach starts at local X/Z (0.425, 1.02) and Threshold is at (0.425, 0.85). Check both against the actual body radius. |
| Activity | Stable ID, approach, facing, support height, reach target, allowed roles, capacity, duration and exit. Seat has one place and requires a clear stand-up position. Lamp is a light source until an actual tending action exists. |
| What can change | Which event matters, who owns it, how it changes appearance, what happens after a move, deletion or undo, and which details can disappear at distance. |
| Visual hierarchy | A recognisable silhouette, one focal detail and quiet areas. Put depth and contact in geometry, surface age in local paint, small movement in animation. Preserve the route, carried item and partner's pose at play size. |

## Make the last metre reliable

1. **Plan on the existing lane graph.** Build a spatial index of simple footprints when the layout changes. Expand blockers by the travel radius for a walker or cart. Check the entire segment between nodes, including diagonal turns, against nearby blockers. A gate needs a continuous opening wide enough for the traveller. Test water against the actual crossing.
2. **Connect the destination.** Link only entries with a clear approach to the correct side of the building. A rear lane may need a walk around the house. Validate turns and any lateral spacing with the same clearance checks. Render the resulting position directly. If a player leaves no access, show where the route stops and let them fix it.
3. **Use a short activity sequence.** Approach → wait clear of traffic → reserve → face → perform → release → leave. Reserve the market handoff for one visitor. Face the vendor, put the basket on the counter, then let the vendor take it. Confirm delivery once in the simulation. Animation follows that event even when the camera is elsewhere. Keep existing economy timing until a gameplay change is deliberate.
4. **Handle interruptions.** On an edit, invalidate affected routes and reservations. If the current spot is safe, stay there and replan. If support disappears, use the last valid reachable bank or approach. Release both sides of an interrupted chat. Preserve cargo before a completed handoff and prevent a second reward afterward. Apply the same rules to undo and remote changes.
5. **Greetings stay rare.** A greeting needs a clear sight line, compatible activities, and room to pass. A nod fits a narrow bridge. A longer conversation needs a wide verge. Ordinary walking is the rest of the trip. This is a constraint on a gesture that already exists, not a request to add one.

## Let evidence follow events

| Cause | Visible result | Lifetime and cost |
| --- | --- | --- |
| Individual taste and repairs | Door dye, mended wool, replaced shingles | Derive from building ID and independent feature seeds. Reordering assets must preserve existing homes. |
| A shaded wall near the brook | A damp band and moss on the water-facing stones | Sample along the wall after placement or a bank edit. Recompute exposure on a move. Keep old repairs with the house. |
| Completed visits | Polish along the tread, then a brighter worn centre | Count successful threshold crossings once. Map a capped count to a few wear stages. Keep wear with the step. |
| Repeated journeys over soil | A faint shortcut or a muddy verge | Keep a decaying aggregate on the ground. Reuse traffic data only after checking its units and lifetime. A moved house leaves its old trail behind. |
| A gardener tends a bed | Watering can tips, soil darkens, flowers open later | Record the last completed watering day if growth matters. Derive growth from village time. A visitor watching from far away sees the same result later. |
| Lantern flame or wind | Light trembles, linen stirs | Derive from simulation time and a stable phase. Freeze on pause. Drop small motion at distance. Respect reduced motion. |

Wear that already exists stays one cause at a time. This note does not add a cause. Record only durable facts that a player should find on return. Define ownership and reset semantics before adding saved state. For shared history, use one authoritative simulation event with a stable trip and stop ID, a bounded aggregate, versioned defaults and replay tests. Never increment history from rendering, individual clients observing a trip, or frame count. Keep decorative effects outside the economic rules.

## Scale and review

- Cache route connectivity and building transforms by layout revision. Query nearby obstacles and neighbours. Replace per-walker array searches and all-pairs conversations with an ID lookup and local buckets as population rises. Keep routing and delivery results independent of camera distance.
- Share meshes, atlases and shader programs. Use the [cottage budget](art-pipeline.md#cottage-rendering-budget) as a measured starting point. Distant houses still add draw calls. Profile before batching them. Avoid a new light, texture, physics body or animation loop for each decorative mark.
- Test one cottage, Harbor Cove and a dense layout with the same camera route. Record device, viewport, village seed, visible homes, active agents, load size, draw calls, triangles, memory, simulation time and frame-time percentiles. Exercise zoom, dusk, a busy handoff and a path edit. Separate first load from steady play. An emulated phone viewport checks framing only.

**Expanded acceptance replay.** Run the basket trip from all four house rotations and a larger house. Include a blocked rear entrance, a narrow gate, two visitors, a conversation across a wall and a removed crossing. Assert swept clearance, one visitor per spot, no through-wall chat, no duplicate payment and no abandoned reservation. Repeat with the camera away, at different frame rates and after save/reload. Compare the same porch before and after repeated visits. Review a short side-on clip for feet on the steps, hands meeting the basket and a readable pause.

**Reuse test.** The garden uses the same local route search, path sampling, vendor position and exchange duration as the cottage delivery. Another workplace would have to reuse those contracts. This note does not add one.

## A fisher beside the crossing

Trace the cast from the [bank](../reference/river-street.png) to the [float](../reference/river-float.png). Run `node_modules/.bin/tsx scripts/blender/capture-waterfront.ts` against the local village app to repeat the Willow Bend views. The camera waits for the float's expanding ripple.

The painted meadow has two different heights at the river. The field describes the submerged bed. The visible water and curved grassy edge come from the displaced meadow triangles. Use [surfaceY](../../apps/web/src/components/village/waterfront.ts) for seats, rocks, reeds and floats. Sample when the layout changes. The field remains useful for terrain away from the channel.

- Reserve a dry seat with a clear cast into open water. Aim local +Z at the channel. Keep the rod fixed to the hands, rotate it around the grip and stretch the line from its transformed tip to the float. Place the ripple at water level even while the float is in the air.
- The nine-second fishing gesture follows simulation time. Two tugs lead to a lift and a settling ripple. This is ambient activity with no fish inventory, income or persistent catch.
- A fisher is a character of a waterside cottage, not scenery that appears on any bank. The cottage owns the bank seat and the fisher's identity; removing the cottage removes the fisher.
- Duck routes offset waypoints around floats and test intermediate points against the painted surface. A discontinuous channel uses its longest usable run. A layout with too little continuous water can have fewer ducks.
- Compare the [waterfront tests](../../apps/web/src/test/waterfront.test.ts) on both starter islands. They check seat and float heights against raycasts, route clearance, pause and recovery.
