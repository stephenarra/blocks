# Village · The editable island

Open [/village](http://localhost:3000/village). Play starts with a town hall, a short lane and room to build. Sandbox lets you shape the same world freely. Orbit, pan and zoom in either mode. Residents, routes, lighting and building positions stay in the same scene.

Use **Plan** to look down on both banks with north at the top. Select a card to see valid building sites before tapping. You can still zoom and pan. **Recenter** returns to the opening view and keeps your card selected. [Desktop plan](village/willow-plan.png) · [Phone placement](village/willow-plan-phone-sites.png)

![The founding island in Play](village/willow-founding.jpg)

## Visual direction

Use the [master island](art-direction/master-island-key-art.jpg) for composition and the [material palette](art-direction/material-palette-bible.jpg) for brushwork and colour. The [art pipeline](village/art-pipeline.md) records the current comparisons, asset decisions and capture commands. See [A village that remembers](village/living-village.md) for movement and environmental storytelling.

In the founding layout, keep the bell tower clear of the willow, the lane easy to extend and the lowland approaches visible. On Willow Bend, follow the pale road between the cottages and market, then the brook from the bridge to the waterfall. Review the same landmarks with the phone controls present. Leave room for the player to change the composition.

## What a player can change

- A path through a wall already makes a gate. Extend that idea to a latch lifting as a resident approaches. A door near a path gets a worn connecting apron. A new bend in the stream shifts the moist verge and the course of a floating leaf. It should take fewer actions to make a richer place.
- Keep topology, route validity, timing that affects play and any persistent progression in [core](../packages/core/src/village/). Use the existing commands and Yjs codec. Keep poses, light, sound and camera local. Derive appearance from stable identities. Persist a resident identity only if the design promises the same neighbor after a reload. A trip sequence number is insufficient for that promise.
- The painted bridge and walkers share the [deck profile](../apps/web/src/components/village/crossing/brook.ts). Check the approach, the crest and the far bank after a rotation or repair.
- Use [shore distance and flow](../apps/web/src/components/village/villageField.ts) for the bank, current and reeds. Check the waterfall mouth after terrain edits.
- Keep exact counts and warnings accessible in Play. In Sandbox, a waiting animal or a closed gate can help explain a broken route.

## Performance is part of the art direction

These are **proposed targets**, with device baselines still to be measured. Start with a midrange Android phone, an older supported iPhone and a laptop. Record the actual hardware, browser, viewport and render scale. Run a cold load, then three warm one-minute replays per device, plus five minutes of sustained play for heat and drift.

| Measure | First target | What to investigate first |
| --- | --- | --- |
| Frame intervals during orbit, build and busy crossings | 95th percentile near 33 ms or better on phones and 17 ms on laptop. Flag every frame over 100 ms. | Compare post off/on, capped pixel ratio, shadow size and number of visible model instances. |
| Touch to first visible preview | 95th percentile under 100 ms. No delayed double response. | Separate input, command, terrain rebuild and GPU upload. Keep previews cheap while dragging. |
| First usable scene | Under 4 seconds on a named, repeatable mobile network profile. Measure cold and cached separately. | Log bytes, decode and shader compilation. Keep fallback and final silhouettes aligned. |
| Stability | No black flashes, lost context, missed input or steadily growing resource counts over 20 edit/undo and day/dusk cycles. | Track frame captures, live textures, geometries, programs, memory where available and disposal on scene changes. |

Record draw calls and triangles across all passes, CPU and GPU time where available, React commits and simulation cost. Measure the painted scene with terrain, critters and the HUD. Keep silhouette, path contrast and contact readable at every quality level.
