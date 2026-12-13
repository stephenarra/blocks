# Village art pipeline proposal · The porch and the bend

See [A village that remembers](living-village.md) for the proposed movement, interaction and environmental storytelling rules.

The first milestone is a pair of in-game frames of one editable place. In daylight, a visitor could pull off muddy boots on the bench under the eaves. At dusk, someone across the brook could find that same porch by following the lane. The cottage must survive a full orbit. Keep the meadow season for this test. Borrow the quiet expanses and cool shadows of the winter references.

This narrows the [First Crossing direction](../VILLAGE.md) to a production experiment in the regular painted village. Use solid, freely viewable 3D for buildings, characters and plants in the foreground. Retire the earlier suggestion to trial directional character sprites for this pass.

## Draw the two frames before making a kit

Use one saved Meadow fixture, one cottage and a real bend in the path near water. Record seed, placement, camera position, target, field of view, viewport, pixel ratio, time and wind phase. Keep a baseline of the current renderer. Draw over those captures at the same scale. Reject a drawing if it relies on moving a doorway, bank or tree between shots.

**Near, daylight.** Look across the porch from a front corner. See the wall return, the underside of the eave, a patch of light between two posts and one side of the step. Offset the porch ridge from the main ridge. Let one beam carry the roof, one brace meet the post and a single seat tuck behind it. Hang a lantern from the beam. Fit a resident through the opening and onto the seat. Leave the large roof plane and most plaster quiet. Try it with the lantern off.

**Wide, dusk.** Start with a dark near bank or fence. Carry a pale lane from the gate to the bend beside a darker stretch of water. Keep a gap between the roof and distant trees. Let the warmest small shape be the occupied porch. Put a wash on the step and a broken glint on water only where the light can reach it. Distant houses lose their joinery before they lose their roof shapes. Keep the route readable behind the actual phone controls.

## Decide where each mark belongs

| Question | Authoring rule | Porch example |
| --- | --- | --- |
| Does it change the outline, cast a shadow or reveal a gap as we orbit? | Model the volume and its contact. Spend subdivisions on visible curves. | Rolled eave, recessed window, stepped sill, thick post, space below bench |
| Does it describe how two things meet? | Draw a tapered, local accent, darkest at the contact and broken toward the light. | Brace joint, underside of sill, two or three stone joints near the step |
| Does it follow the material? | Paint in surface coordinates with UVs aligned to construction. Reuse a small library of stroke samples. | Long grain along a beam, end grain across its cut, short strokes down the roof slope |
| Does it belong to the hour or viewpoint? | Let lighting and visibility control it. Reserve continuous strong lines for important silhouettes. | Cool porch recess, amber pool on boards, softer far fence |
| Can it disappear at play size? | Fade fine marks with distance. Keep broad value shapes intact. | Lose nail heads and wood grain before the doorway and path |

Review the unpainted model, then three grayscale values, then ink, then color. If the porch reads as a flat badge in the first pass, fix depth and overlap. If every patch of plaster competes with the door, remove marks. Paper texture is optional at the final pass.

## Make the approved cottage repeatable

Start with one editable Blender model. Keep the source, paint layers, export settings, dimensions and paired captures under one revision. Generated concept work or reconstructed meshes can enter as studies. Judge every source by the same views. Extract reusable parts only after the first cottage works.

| Boundary | Responsibility | Change that should stay local |
| --- | --- | --- |
| Existing village state in core | Building identity, kind, position, rotation, floors and legal routes | Moving a building changes its transform and connections |
| Web visual catalog | Resolve a stable visual variant from existing identity and a versioned set of choices. Keep facing independent. | A second cottage reuses the same footprint and entrance convention |
| Authored model | Ground origin, agreed forward axis, footprint, named locators for threshold, lamp and seat, material roles for timber, plaster, stone, roof and lit glass | Swap the porch or repaint the beams without editing gameplay |
| Web scene assembly | Transform locators with the model, align to terrain, connect the doorstep to a valid path and leave picking on the existing footprint | A gate follows the path. A bench stays on the porch |
| Shared rendering | Surface color and ink, ambient light, local light receivers, distance and optional paper finish | Daylight and dusk use the same model and UVs |

Keep visual metadata in the web app. No changes to saved worlds for the experiment. Validate scale against the footprint and resident, since a taller chimney should never shrink the door. A missing asset uses the existing procedural fallback at the same placement. A missing optional locator suppresses its decoration. Flag missing required locators during export.

### Where to start in this repository

- [Building3D](../../apps/web/src/components/village/PaintedVillage.tsx) selects hearth or gable by rotation parity. Isolate that choice first and test four turns of one identity. Keep the existing selection and placement behavior.
- [The procedural kit](../../apps/web/src/components/village/storybook3DKit.ts) builds the hearth roof with 14 × 20 raised patches. Replace the repeated bands in the trial with one continuous roof volume and designed eave detail. Keep the old kit available for comparison.
- [The loader](../../apps/web/src/components/village/VillageModelKit.tsx) fits imported groups by total height. Add an authored-scale path for the trial and keep named nodes. Read material roles before replacing materials. [The current shader](../../apps/web/src/components/village/watercolor3D.ts) infers glow from color. Test an explicit lit-glass role so honey-colored oak stays dark at dusk.
- [VillageScene](../../apps/web/src/components/village/VillageScene.tsx) separates the painted branch from VillageEnvironment. Test in the painted branch. The separate crossing stage can share the finished asset later. Avoid introducing another renderer.

## Review and expansion

1. Compare baseline, drawing and live model at identical framing. At thumbnail size trace the route and find the entry. At phone size check that the bench fits a resident, the lantern hangs from something and the step meets the path.
2. Orbit slowly, inspect the back, rotate the building four times and move it to a second legal site. Check for floating trim, flickering strokes, blocked taps, path gaps and changes in identity. Compare day and dusk with the paper effect disabled.
3. Record load size, draw calls and frame times on the same phone against the baseline. Automate checks for anchors, bounds, placement and repeatable captures. Keep visual approval with a person.
4. Build a second cottage with a different roof and entry using the same timber, window, stone, light and connection rules. If it needs a new shader or special case in the scene, revisit the boundary. Then test a riverside workshop. Defer the rest of the village until these comparisons hold up.

## First porch trial

[Spring concept sheet](porch-study.png) · [Front](porch-front.png) · [Rear](porch-back.png) · [Build angle](porch-build.png)

The three renders show the exported mesh reimported into Blender under neutral light. They isolate form and UV placement. See the matched game captures below for ink and lighting. Interaction and phone performance still need review. The painted village uses this one design for all cottage rotations during the trial. Removing the cottage entry from the hero manifest restores the procedural hearth after reload.

Rebuild from the repository root with Blender 5.3. The second script checks the exported file and replaces the three review renders.

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/blender/build_porch.py -P scripts/blender/preview_porch.py
```

The [model source](../../scripts/blender/build_porch.py) uses right, up and forward coordinates. The footprint origin is at ground level. Keep the named PorchCottage node to preserve this scale. The [material sheet](../../scripts/blender/porch-atlas.png) contains straw and plaster above oak and fieldstone. UVs stay inset from the quadrant boundaries. Vertex colors tint these washes. The builder bakes short-range ambient occlusion into vertex colors. Thatch softens the long straw strokes and keeps the cut lip darker. LitGlass warms at dusk. Lamp places a warm wash on the nearby wall and timbers. Flue positions the smoke. Threshold and Seat place the contact shadows.

### Matched game captures

[Daylight](porch-game-day.png) · [Dusk](porch-game-dusk.png)

With the web app running on localhost port 3000 and Chrome installed, run `npx tsx scripts/blender/capture-porch.ts` from the repo root. The [review script](../../scripts/blender/capture-porch.ts) uses a fresh browser context, a cloned camera relative to the model, and the in-game dusk button. It saves the WebGL canvas without the HUD. The framing is fixed for comparison. Animation and passing villagers can vary.

Inspect the willow silhouette above the eaves and how the path joins the steps before expanding the kit. Check normal gameplay framing and a physical phone separately.

### Doorsteps shared by two buildings

Compare the [market by day](market-game-day.png) and [at dusk](market-game-dusk.png) with the porch. Use `npx tsx scripts/blender/capture-porch.ts --market` to select Willow Bend and capture the procedural market. Both captures use the same local camera angle.

[Doorsteps](../../apps/web/src/components/village/doorsteps.ts) describes each building in local X/Z units. Place the first stones just past the threshold, keep the lane between the beds clear, and aim the light pools slightly outward from the windows. The model and details share one transform. Flower placement depends on building identity. The terrain receives light in a vertex attribute and all approach stones and flowers share one mesh. These decorations do not create walkable routes. On narrow banks, check the edge of each bed as the water test samples the plant or stone center only.

Keep personal details in the source asset. The bench blanket, gathered curtains and shop awning describe different occupants. Reuse the material response, construction methods and placement rules across the village. Check a new layout in both lighting states before adding another. The market still needs the masonry and material work of the cottage. The shared layout alone cannot supply that craftsmanship.

### Procedural cottage finishes

[Compare the three Harbor Cove cottages](cottage-variants.png). Run `npx tsx scripts/blender/capture-porch.ts --variants` with the local app running. The capture checks that all three houses share the Wash mesh geometry and texture while each has its own stain pattern.

[The finish generator](../../apps/web/src/components/village/cottageWear.ts) samples the stable building ID separately for each choice. Keep existing feature keys when adding options. A change in rotation, position, season or camera should never move a repair. Reusing an ID repeats its finish. Age is an art direction parameter held constant over time.

The Blender exporter writes a point attribute called `_PATINA`. Three loads it as `_patina`. Keep each triangle under one tag. Untagged meshes still render with the ordinary watercolor material.

| Value | Surface | Treatment |
| --- | --- | --- |
| 0 | Other | Retain the authored wash |
| 1 | Plaster | Damp foot, variable hairline fissures, shadow below the eave |
| 2 | Door | Coordinated paint, scuffs near the step |
| 3 | Curtains | Dyed linen, preserve woven trim |
| 4 | Blanket | Plain or checked wool with intact, mended or torn hem |
| 5 | Brick | Firing color by course and soot near the chimney cap |
| 6 | Standing oak | Long checks, damp around the post foot |
| 7 | Rails and boards | Grain along the rail and patches of sun bleaching |
| 8 | Treads and landing | Scoured traffic line, moss at the edges |
| 9 | Footings and piers | Mottled stone and moss |

The throw uses the inset plaster quadrant of the atlas. The hanging hem ends at glTF V = .07. Its notch uses a fragment cutout, so the simulation and collision shape stay unchanged. The cracks use the porch model's own window and wall coordinates. Give a differently proportioned building its own placement rules. The roof, wall layout, porch and masonry geometry are shared across these homes.

## Review the shingled cottage in play

In the painted village, select **Story view** to visit the inspected cottage or the first cottage in the village. Orbit and zoom work while the simulation continues. Escape or **Return to village** restores the previous camera. The ink and distance wash run only in this view.

Run `node_modules/.bin/tsx scripts/blender/capture-story.ts` against the local web app for [day](story-day.png), [portrait](story-portrait.png) and [dusk](story-dusk.png). These frames use the player controls and live simulation. Villagers and wind can move between captures.

The cedar shakes, ridge caps and recessed fascia follow the same roof curves in `build_porch.py`. Rebuild with Blender after changing their profiles. The exported material retains the name Thatch for compatibility. Each cottage shares the chipped geometry. Its building ID controls the colour, moss and discolouration in roof UV space. Keep those coordinates aligned when altering the eaves.

## Cottage rendering budget

The shared GLB carries two meshes in the same local coordinates. The village uses projected width in CSS pixels. Below 146 px it switches to the simplified mesh. At 180 px it restores the close mesh. The gap prevents rapid switching during camera movement. The distant material keeps the resident's palette and omits fine procedural marks. Only the close lantern varies with simulation time. Lasting wear comes from the building ID, so moving a cottage or pausing the simulation preserves its history.

The story capture reports visible mesh counts and triangle submissions for the house alone. The current close model uses 68,256 triangles plus a matching outline pass. The distant model uses 12,961 triangles with no outline pass. The shared download is 4.65 MiB. For N distant houses the renderer still submits 3N house meshes, plus separate scene elements such as contact shadows and smoke. Profile frame time and memory on target phones before increasing village density. If draw calls dominate, batch distant cottages with per-instance dye and wear attributes.

## Carry the cottage style across the village

The shared visual reference is the [daylight porch](story-day.png). Review new work beside it at the same apparent size. In a small frame the eye should find a silhouette and a destination. At arm's length it should find evidence of construction and use. Reserve the brightest warm accent for the activity. Leave quiet plaster, grass and sky around it.

| Next piece | Carry over | Give it its own story | Review in motion |
| --- | --- | --- | --- |
| Kitchen garden and market | Damped oak ends, varied timber, small repairs, restrained flower colours | Dark soil under the watering can, a tomato crop and a stocked crate | Watch one full cycle with another customer approaching. Check the path from behind the trellis. |
| Market building | Settle the tile courses over the eave. Keep the awning a clear landmark. | Stitch a repaired scallop, bleach the top fold and polish the counter at the handoff | Check faces and hands stay visible under the awning at noon and dusk. |
| Walls, bridge and gates | Broken stone corners, bonded courses, moss in damp joints | Worn gate latch, darker splash line and a pale strip where feet pass | Follow a loaded traveller through the opening. Check feet against the deck from both banks. |
| Mill and tower | Tapered timbers, brick variation and a quiet roof wash | Flour below the mill hatch and a mended sail. Leave the tower's gameplay signals easy to see. | Orbit while sails move. Check clearance and distant readability. |
| People, animals and plants | Small ranges of coordinated pigment and selective seams | Garden dirt on cuffs, a worn basket handle, bent stems near a well-used path | Watch a task from the side. Keep feet planted and gestures timed to contact. |

### Rules for adding a piece

1. Draw its footprint, approach, focal gesture and one sign of repeated use together. Give moving props a pivot at the grip or hinge. Verify clearance with the same transform used for drawing.
2. Model the edge that changes the silhouette. Bake seams and repeated accents into shared geometry. Split out only the parts that move, grow or need an independent wash. The bed has a fixed frame, soil and crop.
3. Share material behaviour. The cottage, bed and stall use the same oak function. Orient the grain in each object's local frame. Keep window, door and roof marks on their own surfaces. Seed independent choices by owner ID and feature. Turning the camera, changing the hour or adding an unrelated detail must preserve those choices.
4. Choose the lifetime of each change. Stable appearance belongs to the asset ID. Bank exposure follows the site. Wet soil and basket ownership follow simulation time. Durable multiplayer history needs a separate save and replay contract.
5. Capture a close orbit, an ordinary play view and a phone-sized view. Check dry and wet surfaces, then the dusk values. Record per-piece triangles and visible meshes including outlines. Check one piece and a dense layout before raising the budget. Use shared geometry and fade fine grain first. Check silhouette and activity readability again after simplification.

### Kitchen garden baseline

Follow the same plot through [watering](garden-watering.png), [ripening](garden-ripe.png), [carrying the basket](garden-basket.png) and [restocking the stall](garden-stocked.png). These are Willow Bend review camera captures. The ripe bed uses 5,424 triangles across three meshes. The near ink pass reuses the frame and adds 2,786 triangles. The gardener, stall and props are separate. The [geometry test](../../apps/web/src/test/gardenKit.test.ts) checks the navigation footprint and allows up to 6,000 triangles before ink and 9,000 with ink. These counts do not measure frame time on a phone.

## Working on several places together

Choose one scene to judge the group. For the market street, follow the basket from the bed to the vendor and then look back from the gate. A patch on the awning, worn stone underfoot and a repaired sail should suggest who keeps this place going. If all three draw the eye equally from the path, quiet the two farther away.

| Owner | May change | Handoff |
| --- | --- | --- |
| Market | `marketKit.ts` | One painted mesh and the existing lamp point. Keep both faces and the basket visible. |
| Masonry | `wallKit.ts` | Post, half span and gate. Test paired spans rotated through 180 degrees and the open path. |
| Mill | `millKit.ts` | Body and independently spinning sails. Use the shared millHub pivot. Keep the rotor clear of the door lintel. |
| Integrator | Kit registry, shared building parts, material programs, simulation, combined tests and captures | Own final imports and disposal. Check the three pieces together and resolve competing details. |

Give each contributor the porch reference, the current builder, a single file to own, its local origin, the interaction to protect, a cost ceiling and one visible change to aim for. Keep the old builder connected until the replacement is usable. Use the shared checkout when the baseline contains uncommitted art. A contributor should report geometry counts and any unverified view. If a task stalls, keep its old builder and continue reviewing the other pieces.

Reuse `buildingParts.ts` and `crossing/paint.ts` directly. Avoid importing the registry from a builder. When several pieces need the same treatment, the integrator extracts it after comparing both uses. Use the same principle for simulation changes. One person owns movement and reservations while other contributors supply the geometry and its contact locations.

### Compare two passes

Run these commands from the repository root with local Chrome installed. Repeat the first command with a different output path after integration.

```sh
node_modules/.bin/tsx scripts/blender/capture-kit.ts /tmp/village-before.png
(cd apps/web && ../../node_modules/.bin/vitest run src/test/villageBuildings.test.ts)
```

The contact sheet uses the real kit and ink and pigment shaders. Each column holds its camera settings across revisions. Daylight and dusk show opposite sides and different sail angles. It isolates the assets from terrain, people and post-processing. Follow with a live garden capture to judge the handoff. For the next group, pair corresponding roles across the bridge, the riverbank and the fisher. Keep all three on the same water height and check where feet, rope and shoreline meet.

### Market street baseline

The [integrated day and dusk sheet](market-street.png) shows the stall, mill and stonework. The stall uses 8,428 triangles. The mill body uses 6,996 and its moving sails use 1,552. A post uses 300, a half span 236 and a gate 928. These are single-pass counts. The ink hull submits the same triangles again. A straight wall cell with a post and two spans therefore submits 1,544 triangles across six draws. Quarter turns vary the visible post faces without adding more meshes.

The [building tests](../../apps/web/src/test/villageBuildings.test.ts) check the swept rotor, stall clearance and gate passage. Keep the threshold below 0.06 and the central 0.4 units clear up to 0.74 in gate-local space. The old hanging lantern entered that volume. The raised latch now sits beside it.

### Brook wash

The [waterfront view](river-street.png) and [fishing close-up](river-float.png) use the live meadow shader. The depth colour follows the same bank coverage as the grass. Broken lines at the water's edge stay fixed in world space. Only the paper glints and current follow the simulation clock.

Each bridge stamps an oriented pool of shade into a normalized byte per terrain vertex on layout changes. The darkest stamp wins where pools overlap. The shader interpolates this weight without another texture lookup. The 193 by 193 grid uses 37,249 bytes for this attribute. Check both orientations and the empty layout in the [waterfront tests](../../apps/web/src/test/waterfront.test.ts).
