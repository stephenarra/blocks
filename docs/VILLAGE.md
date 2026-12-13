# Village · The first crossing

See [A village that remembers](village/living-village.md) for the proposed movement, interaction and environmental storytelling rules.

**Meadow prototype** · Art, play and production review · December 2026

## Play the first scene

Open [The First Crossing](http://localhost:3000/village/stories/first-crossing) on the local web app, or choose **Islands → The First Crossing** in Village. Tap or drag across the brook at any of three landings. The **Build bridge** button chooses the middle one. Select **Story view** to follow the delivery. Drag outside the crossing to orbit. Pinch or scroll to zoom. Escape returns to Build view. Undo and redo use the usual keyboard shortcuts.

![The running scene in Story view](village/game-close.webp)

These are browser captures. See the [wide view](village/game-overview.webp), [lantern at dusk](village/game-dusk.webp) and [24-second silent playthrough](village/crossing-playthrough.webm). The game includes sound.

This is a solo scene with one authored encounter. It uses a copy of Meadow, real path commands and a graph check through the selected landing. Removing the crossing resets the encounter, and moving the span restarts it along the new lane. Changes stay in this page. Normal Play and Sandbox also check for broken routes after edits. The new art and encounter have not been rolled out to shared villages.

The [renderer](../apps/web/src/components/village/crossing/stage.ts) uses articulated meshes, merged geometry with vertex colors, selective outlines and a painted distant backdrop. The cast and cottage still have smoother surfaces than the illustrated studies below. Comparing directional character drawings, painting UVs, testing freeform player-built scenes and profiling physical phones remain open.

**Desktop measurement.** In headless Chrome on an Apple M1 Max at 1280 × 800, the first button press initially cost a frame of 166.7 ms. Creating the audio context took about 150 ms. The scene now prepares it at startup, with sound gated on interaction. In the [repeat trace](village/desktop-frames.json), frame intervals at the 95th percentile were 16.7 ms during the crossing and during 20 remove, undo and lighting cycles. The longest intervals were 33.3 ms and 16.8 ms respectively. This sample starts after scene setup. It measures animation callbacks and excludes load time. The [browser tests](../apps/web/playwright/first-crossing.spec.ts) exercise mouse input and an emulated touch viewport.

## Original direction

> I draw a path across the brook. A rabbit who had been waiting on the far bank meets a mouse halfway, turns back, and lowers her lantern so he can see the last step.

That small act of kindness is the first scene worth building to completion. The player made it possible. The next time they move the bridge, the meeting has to move too.

![Concept study of a rabbit lowering a lantern for a mouse on a stone arch bridge, with a cottage under a willow beyond](village/first-crossing.png)

*The first crossing, an AI-generated concept for a future in-game view. Keep the turn of the shoulders, the gap between the faces, the light on the parcel and the sweep of the arch. For dusk, cool the ground and deepen the water so the lamp has more work to do.*

## What the references ask of us

The five original images describe two ways of seeing one place. The riverside panorama invites us to trace a journey. The gate scene lets us care about the travelers. The strongest link between them is a small light carried along a pale path.

| Original frame | What the artist chose | How to test it in Meadow |
| --- | --- | --- |
| River village at night | The pale road and dark water bend together. A few broken gold strokes repeat the windows. The front parapet puts us on another bridge. | Trace one uninterrupted route from door to destination at thumbnail size. A reflection must belong to a light that exists. |
| Rabbit, hedgehog and mouse at the gate | Three different outlines, sizes, costumes and loads. The lantern falls between them. The gate opens toward a round lit window. | Hide faces and color. Can we tell who's helping, who's carrying something, and where they're going? |
| Daylight porch | The eave bows under weight. Grain follows the beam. Stones gather by the steps and disappear into a nearly blank field. | Spend marks at the threshold. Leave a stretch of path completely bare. Check the house from the back too. |
| Moonlit woodland arch | Two dark trunks frame a pale opening. The arch repeats the shape of the canopy. A tiny object sits on the near ledge. | Compose a near edge, a clear crossing and a soft far bank. Turn the camera a quarter turn and check that the subjects remain distinct. |
| Procession to the tree home | Tiny animals stay distinct through spacing, ear shapes and parcels. Roots curl around the door. Tracks tell us someone came before. | Stagger departures. Let a worn verge or a growing doorstep garden show repeated visits. Make the home look sized for its owner. |

Snow does important compositional work in four images. It hides clutter, joins separate surfaces and catches warm light. In Meadow, give pale paths, soft grass and blue shadows those jobs. Prove the look in daylight with the lamps off before using dusk to sell it.

## What the experiments taught us

This review uses the five references, the earlier 7:35 PM village capture, the Blender kit preview, current source and a headless simulation replay. A fresh device capture of the latest sky and path changes is still needed. Prior check runs established code health. They could not establish visual quality or confirm that flashing had stopped.

| We tried | Keep | Change next |
| --- | --- | --- |
| More Blender props, tileable watercolor materials, grain, rim shading and full-screen ink | Authored models that can turn in space, reusable material slots | Design the silhouette and draw the important marks into the asset. A depth edge cannot choose the fold of a sleeve or the shaded side of a lintel. |
| Stronger contrast, then a lighter treatment after lost detail, black sky and flashing | Day and dusk as separate lighting studies | Match the large light and dark shapes first. Add each effect back individually while watching moving footage. Retain a stable rendering path with effects off. |
| Cobble pads, then painted lanes, an ocean, then a floating island | Continuous ground, a floating edge at a distance, a field for water and banks | Treat the island as the frame for editing. At walking height use banks, overhanging trees and distant washes to keep the edge out of the story. |
| Larger villagers, carts, hearts, springs, wind and sound | Shared wind, real trips, tactile feedback | Give a resident a recognizable body and an intention. Reduce constant bobbing, repeated rewards and simultaneous motion. |
| Play cards, timed waves, diagnostics and Sandbox | Two existing ways to play and the same editable world | Start the art trial in quiet Sandbox. Keep Play working. Decide on the opening mode after observing first-time players. |

### Three concrete constraints

1. **The current camera cannot tell the close story.** At the default 35° field of view, about 16.4 units from the target, a centered 0.42-unit villager projects to roughly 31 CSS pixels on an 844-pixel-tall viewport. Its head spans about 9 pixels. Even at the current 6.5-unit minimum distance the whole figure is about 78 pixels tall. These are projection estimates at the starting inclination, before occlusion. The [current figure](../apps/web/src/components/village/VillageLife.tsx) has a capsule coat, spherical head, brim and two rigid legs. It can signal traffic. Ears, gesture and staging need their own design.
2. **The world can contradict an edit.** In Sandbox on Meadow seed 42, advance 0.05 seconds, erase the path at (8, 11), then advance 200 times at 0.05 seconds. Bridge count drops from one to zero and both eastern destinations disconnect. Three of six walkers still pass within 0.12 world units of the missing center. Two start together and reach it together. [Sandbox movement](../packages/core/src/village/economy.ts) advances an existing route until arrival. Turn this replay into a regression test before polishing the greeting.
3. **Small files can still mean expensive scenes.** The current cottage GLB contains 2,980 triangles across 53 mesh nodes and the market contains 2,448 across 46. The [loader](../apps/web/src/components/village/VillageModelKit.tsx) clones the hierarchy and marks every mesh as a shadow caster. Measure draw calls across the actual passes before spending time reducing polygons.

## One world at two distances

![Direction study of a floating meadow, with the path crossing a brook between willow cottages and a market](village/meadow-overview.png)

*AI-generated build view study. Keep the open ground, clustered buildings and single legible crossing. The two studies disagree on the cottage's side relative to the travelers, the scale of the arch and the light. Resolve those in one 3D layout before making finished assets. The mill also needs an actual path if it is meant to be connected.*

**Build view.** Give a new player a visible need and one useful gesture. The path ends on two opposite banks. A mouse waits beside a parcel. Dragging the existing path tool over water previews a pale arch and its two landings. Release to connect. The route remains easy to edit from above. Keep the player's camera still throughout the gesture.

**Story view.** Allow a continuous zoom through the current limit. Try framing a nearby resident at 20–30% of screen height. A deliberate focus gesture can ease down to a bank, with an immediate way back to the prior framing. Never force a cut on placement, on idle, or when a collaborator edits. Start with two authored camera positions in the test fixture. Only build automatic framing if those views earn it.

**Between them.** Keep the same actors, positions, props and lighting. At a distance, read the red coat, ears, blue parcel carrier and pale route. Up close, resolve the paw on the handle, stitching, and glances. Fade fine marks as they get too small. Test portrait by framing the route lengthwise and keeping the active crossing above the controls. If a roof blocks the action, try another side or stay high. Respect reduced motion.

## How to make the drawing survive rotation

Keep the editable 3D world. Try **painted 3D characters and scenery with a small number of deliberately drawn lines** first. The camera, route changes, shadows, physical contact and co-op all benefit from real depth. Evaluate one alternative cheaply before committing the entire asset library.

1. **Draw the cast together.** Make a front, profile, back and three-quarter sheet of one rabbit and one mouse beside the same door, cart, railing and lantern. Draw them in silhouette at actual play size. The rabbit gets a bent ear, long hind feet and a coat that widens at the hem. The mouse has a round ear pair, pointed nose, low center of gravity and a tail that trails the turn. Keep clothing color available for gameplay. Species and gait must read in grayscale.
2. **Block the forms in Blender.** Start with one uneven arch, one cottage and a willow. Bow the ridge, thicken the eaves, make the doorstep wide enough to sit on. Rotate the pieces together in flat light with all textures off. Use the current generator for placement, pivots and repeatable export. Sculpt the forms that determine the silhouette. Define anchors for the door, landing, paw, parcel and lamp.
3. **Draw over a real capture.** Work at the phone framing. Mark only the lines that earn their place. Put permanent strokes in painted UVs or vertex colors, including wood grain following the cut, the ear interior, coat seams and dark accents under an overhang. Use a few curves for outlines that change the silhouette. Let the sunward side of a contour break. Leave broad washes nearly blank. Test the same marks while turning slowly to catch shimmer.
4. **Light the relationship.** Start with a warm paper white, sage grass, slate water, cool violet shadow, russet and indigo cloth. Save the richest amber for the lamp and its nearby receivers. At dusk, light the sleeve, parcel and stone below the lantern together. Try a cheap localized patch and a handful of broken strokes on the water. Check that the lamp still reads with bloom disabled. Let atmospheric depth reduce contrast in distant trees.
5. **Compare one rival treatment.** Put an eight-direction hand-drawn rabbit on the same walk as the rigged model. Compare pause frames, a slow orbit, looking down, turning on the bridge, hand contact, atlas memory and time to author one more action. If the drawing wins but the turn snaps, try keeping only facial marks as directional art on the 3D head. Decide before making the mouse rig or a wardrobe.

Use generated images to explore composition and palettes. Lock a character sheet, proportions and stroke samples under one art direction before producing variants. Keep source meshes, UV paint, exported GLBs and the two real camera captures together for each approved asset. An illustration may propose a better shape. The running game decides if it works.

## Make building the cause of the story

Use a test copy of the existing Meadow preset with the path removed at (8, 11). Keep the saved starter and current Play rules intact. No extra terrain tool, quest panel or cutscene is needed.

| Beat | What the player sees and hears | What must be true |
| --- | --- | --- |
| Wait | The mouse adjusts a parcel. A rabbit looks across the brook. A leaf drifts under the gap. | They have a reason to reach the other bank. If another route already exists, use it. |
| Draw | A faint proposed span meets the lane at both ends. A single soft stone sound lands with the keystone. | Preview and commit agree. Rejects and canceled touches stay silent. One stroke undoes in one step. |
| Cross | A planted foot takes weight. The rabbit turns first, then the ear follows. The lantern swings and settles by the mouse. Give the gesture a moment of stillness. | Trigger only when real routes bring them together. A lone walker can cross normally. Other residents leave space. |
| Arrive | The parcel changes hands at the threshold. A window warms. On later visits a basket by the door fills. | Tie the response to a real arrival. Show it once. Never award Play resources for a decorative event. |
| Revise | Erase or move the crossing. The next walker turns toward the new route or waits on shore. | Invalidate stale routes. Resolve a mid-span deletion to a valid bank, even on undo or remote edit. No walking on water or duplicate deliveries. |

The parcel errand and coordinated encounter are proposed additions. Sandbox currently picks strolls and retargets on arrival. Start with an authored pair in the fixture, then derive the behavior from reachable destinations, proximity and available space. If nobody meets, the village should still look intentional. Leave room for a gust to lift the willow, stir a coat hem and finally disturb a reflection. Let the brook be audible in the gaps. Provide mute and reduced-motion behavior.

### Reuse the rules that already make places

- A path through a wall already makes a gate. Extend that idea to a latch lifting as a resident approaches. A door near a path gets a worn connecting apron. A new bend in the stream shifts the moist verge and the course of a floating leaf. It should take fewer actions to make a richer place.
- Keep topology, route validity, timing that affects play and any persistent progression in [core](../packages/core/src/village/). Use the existing commands and Yjs codec. Keep poses, light, sound and camera local. Derive appearance from stable identities. Persist a resident identity only if the design promises the same neighbor after a reload. A trip sequence number is insufficient for that promise.
- Give the bridge mesh and feet one deck profile. Today [the mesh](../apps/web/src/components/village/VillagePathsAndWalls.tsx) rises by 0.16 above deck Y at center and [the walker](../apps/web/src/components/village/VillageLife.tsx) uses 0.14. Sample the same profile along the travel axis and plant feet by distance traveled. Keep the simulation in charge of position.
- Reuse [shore distance and flow](../apps/web/src/components/village/villageField.ts) for the leaf, bank color and reeds. Use the [wind field](../apps/web/src/components/village/villageWind.ts) with different response times. Keep river mouths clipped to the actual shore. Defer waterfalls until the mouth survives edit and rotation tests.
- Reserve critical warnings and exact counts for Play or inspection. In Sandbox let the absence of footsteps, a waiting animal or a shut gate communicate a broken route. Preserve an accessible text equivalent. Test the same world with Play's cards and alerts before sharing the treatment across modes.

## Production order and decisions

Finish each row with evidence that can change the next decision. Keep the seed, camera transforms, viewport, time, input sequence, build and device with every capture. Change one visual variable per comparison.

| Order | Deliverable | Decision before expanding |
| --- | --- | --- |
| 1. Establish the baseline | Save Meadow seed 42 in day and dusk, portrait and landscape. Capture load, idle, slow orbit, zoom, edit, undo and mode switch. Record the missing-bridge replay as a failing core test. | Resolve any black frames, flashing or stale paths first. Keep a known-good capture and measurements. |
| 2. Find the composition | One untextured layout, two animal silhouettes, one playable connection. Capture both distances with and without controls. Draw over these frames. | Can a new player spot the gap and connect it? Can they tell who's waiting for whom? If either fails, change staging and scale. |
| 3. Prove the art | Finish only the rabbit, arch, one stretch of bank and one doorway. Compare the two character treatments, with and without post-processing, at normal speed. | Pick the treatment that holds up on a phone in motion. Check that it still reads in flat daylight and on a cheaper device. |
| 4. Prove the moment | Add the mouse, lantern, arrival and sound. Record one uninterrupted 20–30 second clip of an actual edit and consequence. Repeat with the bridge elsewhere, with no bridge and with a second player. | The observed event follows the edit, survives interruption and remains clear with audio muted. No scripted camera move is required to understand it. |
| 5. Prove repeatability | Try a different seed, a crowded crossing, a player-built crooked lane, a gate and a second cottage. Play one full day and dusk cycle. | Keep only rules that make these uncropped, unplanned views better. Then expand the cast, carts, gardens and buildings. |

**Review with people who haven't seen the concept.** Show the wide frame for five seconds, hide it, and ask what they noticed first and where they would go. Give them the live scene without explaining the bridge. Watch the first gesture. After the crossing ask what changed, why, and which character they remember. In a second session, see whether they invent another connection or stop to watch. Record confusion and spontaneous remarks verbatim. If they describe only the graphics, strengthen the consequence.

## Performance is part of the art direction

These are **proposed targets**, with device baselines still to be measured. Start with a midrange Android phone, an older supported iPhone and a laptop. Record the actual hardware, browser, viewport and render scale. Run a cold load, then three warm one-minute replays per device, plus five minutes of sustained play for heat and drift.

| Measure | First target | What to investigate first |
| --- | --- | --- |
| Frame intervals during orbit, build and busy crossings | 95th percentile near 33 ms or better on phones and 17 ms on laptop. Flag every frame over 100 ms. | Compare post off/on, capped pixel ratio, shadow size and number of visible model instances. |
| Touch to first visible preview | 95th percentile under 100 ms. No delayed double response. | Separate input, command, terrain rebuild and GPU upload. Keep previews cheap while dragging. |
| First usable scene | Under 4 seconds on a named, repeatable mobile network profile. Measure cold and cached separately. | Log bytes, decode and shader compilation. Keep fallback and final silhouettes aligned. |
| Stability | No black flashes, lost context, missed input or steadily growing resource counts over 20 edit/undo and day/dusk cycles. | Track frame captures, live textures, geometries, programs, memory where available and disposal on scene changes. |

Record draw calls and triangles **across all passes**, CPU frame time, GPU time when supported, React commits and simulation cost. The [scene](../apps/web/src/components/village/VillageScene.tsx) allows device pixel ratio 2, the [environment](../apps/web/src/components/village/VillageEnvironment.tsx) uses a 2048² shadow map, and the [composer](../apps/web/src/components/village/StorybookPostStack.tsx) adds bloom, depth ink, tone mapping and vignette. These are candidates to measure. The simulation also rebuilds the path graph each step. Cache by topology only if the trace justifies it, with edit and undo tests.

If submission cost dominates, merge static parts by material, instance repeated pieces and preserve separate moving pivots. If fill cost dominates, lower render scale, shadow resolution and bloom first. Preserve silhouettes, foot contact, path contrast and lantern response at every quality level. If a global ink pass contributes little in a blind comparison, remove it.

## What waits

Leave new biomes, extra brushes, larger maps, rewards and a general-purpose storytelling system for later. The [biome presets](../apps/web/src/components/village/villageBiome.ts) are currently data with no renderer consumer. Once Meadow works, extract the palette, shadow, vegetation and water choices that actually changed. Test winter by repainting the same crossing with the same cast and camera.

The first milestone ends with **two real game frames, one uninterrupted playable crossing, a repeatable edit test and a device trace**. Compare those against the references together. If the best frame is beautiful only when the player stops building, the milestone is still open.
