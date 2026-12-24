# A moving watercolor · production guide

Follow [A place at the table](design.md) for visual continuity and [The rabbit at the door](characters.md) for modelling and acting studies.
Use this guide for new work on the Storybook branch of Play and Sandbox. How that scene should feel — one person, a stroke, a page turn — is [storybook.md](storybook.md). The [art pipeline](art-pipeline.md) records individual trials. The [workflow](WORKFLOW.md) defines the scene and the playable moment to review.

![Village palette and architecture](../art-direction/master-island-key-art.jpg)

Use the roofs, lanes, trees and pigment in this painting. Replace its suspended base with the [unfinished meadow edge](design.md#where-the-painting-ends).

**First read** — see the door, the walker and the lane as one small story. **Second read** — follow the pale brook past the willow. **Close up** — discover the binding on the straw, small stones under water and individual bent twigs. If every flower gets the contrast of the front door, the first read disappears.

## Shared reference for independent work

Start with the [painting above](../art-direction/master-island-key-art.jpg), the [palette](../art-direction/material-palette-bible.jpg) and the applicable [sheet](../art-direction/README.md). Attach that same reference on every pass. The checklist in [village-craft](../../.agents/skills/village-craft/SKILL.md) is the list, including what to leave out. Do not start a new concept set for the pass. Use the hall as the reference for scale, ink and plaster, the cottage for warm straw against cool shade, and the willow sheet for foliage. Sample the same material in light and shade separately. Screen colors include lighting, paper and display conversion. Copying a screenshot color straight into vertex pigment applies those effects twice.

Use the founding island in Play at 390 × 844, default camera, daylight. Record the game version, seed, placement cell and orientation, camera, viewport, pixel ratio, hour and renderer. Keep the same saved inputs for each comparison. Capture the starting hall, then place a cottage by the lane and watch a delivery. Look for space between the two roofs, a continuous walk to the threshold and visible feet. Review dusk separately in Sandbox. Include a quarter turn and a close view. Match camera and layout before comparing color. Wind and walkers can move between frames.

Each contributor takes the **last accepted inputs** for other stages. Save candidate outputs separately. Change one stage per comparison, then review the combined scene. Keep the baseline and candidate with their settings, asset revision and any known exceptions. A capture from a shared checkout with multiple changing inputs shows the combined result only.

## What each stage delivers

| Stage and owner | Input → output | Review in isolation |
| --- | --- | --- |
| Composition and staging · Play | Playable placement + key art → two frames showing the approach and arrival, with focal shape, open space and overlap marked | At phone size cover the UI. Can you point to the next door and the route? Keep the existing camera fixed for downstream reviews. |
| Volume · Blender builder | Approved sheet + footprint → solid editable forms, real openings, grounded pivots, named anchors and any distance mesh | Render a dark silhouette on cream from home and quarter turn. Check negative space, roof thickness, branches, clearances and foot contact. A gap that opens on orbit belongs in geometry. |
| Pigment and drawing · Blender and atlas | Volume + palette → unlit local color, grouped normals, UV directions and selective internal strokes | Review flat color and grayscale without scene light. Use three broad values as a drawing exercise. Keep the darkest small accents at contacts. Remove baked sun, ambient occlusion gradients and repeated outlines. Retain the same broad values in the distant mesh. |
| Export and binding · GLB + VillageModelKit | Approved source → named mesh primitives, materials, attributes, anchors and bounds in game units | Run the independent check below. Compare bounds, anchor translations, triangles, vertices and bytes against the baseline. Verify the actual hero loads in game. A fallback can hide a missing binding. |
| Light and surface · watercolor3D | Accepted GLB + shared textures → coherent warm light and cool transparent-looking shade, stable strokes and amber windows | Hold the model fixed. Compare unlit, daylight and dusk before post. A roof plane or bough should turn as one shape. Check for doubled tint, clipped plaster and a visible cut straw lip. |
| Landscape · paintedMeadow and BrookWater | Same field, routes, water flow and bridge positions → quiet grass, pale continuous lane, submerged pebble groups, broken moving glints | Check with buildings held fixed. Marks stay on the ground while orbiting. Glints travel downstream. Preserve a cool channel through light sand and readable shade under crossings. |
| Motion and placement · PaintedVillage | Bound meshes + simulation → a new placement that arrives as a wash and settles, grounded actors, legible gestures, rooted tree and moving tips | Watch the stroke settle, then play at normal speed and pause at contact. A model scaling up from a point fails this stage. Keep the planted foot, trunk base, door and brush marks registered. Check both sides of a moving silhouette. |
| Final illustration · StorybookPostStack | Scene color, depth and half-resolution form mask → pooled peripheral detail, broken warm pencil edges and sparse paper highlights | Compare the same frame with and without post. Preserve faces, paths, roof edges and windows. Paper must never cut a white band across a building or stream. Check motion for crawling ink and sparkling flowers. |
| Integration · Play and Sandbox | Accepted stage outputs → matched phone captures, orbit, test results and performance notes | Compare the first read to the key art again. Record device, frame time and added passes when measured. Desktop software rendering verifies appearance only. |

These are review outputs. Silhouette, unlit and pre-post plates are manual studio views unless the relevant asset has a capture tool. The game does not expose a general set of diagnostic modes.

## How the pieces meet

- **Color and data.** Use the atlas as color, normalized vertex RGB as linear pigment, and treat masks as data. Keep display conversion at the renderer boundary. The meadow canvas stores lane coverage in red, grouped shade in green and nib marks in blue. A new channel needs an exporter, reader and test in the same change.
- **Architecture.** Keep the [atlas](../art-direction/sheets/materials.png) orientation. The hall shader recognizes the upper-left straw quadrant. Preserve HallWash, HallInk and LitGlass. Both PorchCottage and PorchDistance need Thatch, Wash, LitGlass and the separate `_PATINA` wear attribute. Threshold, lamp, window and flue positions drive real interactions and effects.
- **Willow.** [Study the hanging sprays](../art-direction/sheets/willow.png). Keep Pollard and WillowSprays as separate meshes with no embedded material. The shared tree wash classifies a leaf when `g > b && g > .85 * r`. Group normals by bough. Let gaps expose a few tapered twigs. Keep fine leaves at the edges of broader masses. A change to this classification must update both the shader and checker.
- **Edges.** Draw enduring seams and contact strokes on the asset. Let the final pass find changing silhouettes. Tag the solid focal forms with `markStoryForm` after their children exist. Exclude incidental smoke and contact shadows with `storyMaskIgnore`. Keep spray tips and peripheral flowers loose. The mask protects selected forms, while path and water protection also depend on color. Recheck both after a palette change.
- **Cost.** Reuse materials and geometry, rebuild layout masks on edits, and dispose resources when replaced. The form mask already costs a half-resolution scene render. Measure on a phone before accepting another pass. Keep the same camera, quality and motion for timing comparisons.

## Independent checks

From the repository root, run the checker without Blender, a web server or the simulation. It reads the selected GLB without modifying it and prints one JSON record per asset.

```sh
node_modules/.bin/tsx scripts/blender/check-illustration.ts
node_modules/.bin/tsx scripts/blender/check-illustration.ts brook-willow /tmp/candidate.glb
```

The [checker](../../scripts/blender/check-illustration.ts) covers hall, cottage and brook-willow. It checks required scene nodes, material names, finite attributes, indexed triangles, willow ground and lane clearance, and leaf classification. Compare the reported anchor positions and bounds yourself. Passing does not establish visual quality, brush direction, correct normals or animation.

Run the focused tests independently, then the repository checks after integration.

```sh
(cd apps/web && SKIP_ENV_VALIDATION=1 ../../node_modules/.bin/vitest run src/test/villageKits.test.ts src/test/villageBuildings.test.ts src/test/brookWater.test.ts src/test/storybookPost.test.ts)
npm run check:village
npm run check
```

## Find the earliest failing view

| Symptom | First place to look |
| --- | --- |
| Crown looks like an umbrella in silhouette | Break up the contour and openings in Blender. Preserve trunk position. |
| Unlit crown reads well, daylight looks faceted | Inspect grouped normals and leaf classification, then the light ramp. |
| Plaster loses ink only after post | Inspect form membership and wash radius at phone scale. |
| Flower edges shine at dusk | Compare pre-post alpha edges and lit material first, then inspect highlight protection in post. |
| Ground resembles sand and the route disappears | Restore grass versus lane value separation in the meadow wash before grading. |
| A mark slides during orbit | Check UVs and local or world coordinates before changing its opacity. |

For each handoff record **what changed, what stayed fixed, which view failed before, evidence after, measured cost and remaining uncertainty**. Promote the result to the next baseline only after the full scene still reads at play size.

## Worked example · opening the willow crown

The [eight-angle silhouette review](../reference/willow-silhouette-review.png) shows the original crown above and the rebuilt crown below. The continuous cap was already visible in silhouette, so the change belongs in the [Blender builder](../../scripts/blender/build_brook_willow.py). It keeps the rooted trunk and main forks, adds tapered twigs and separates the hanging sprays. The material, animation pivot and post stack stayed fixed.

[Compare the founding Play view at 390 × 844](../reference/willow-phone-review.png). The hall roof, lane and walkers remain visible. The clock and delivery animation differ between captures. These frames show the starting hall, before placing a cottage. The sky gaps read clearly, though a few upper tips still look spiky and the central fork is more exposed than in the painting. Preserve those gaps if adding fuller drooping washes.

The export grew from 7,212 to 8,588 triangles and from 300,356 to 417,832 bytes. The lowest spray sits 1.187 units above the local origin. The checker classified all 7,587 spray vertices as leaves and all 3,802 trunk and twig vertices as bark. Physical phone frame time remains unmeasured.
