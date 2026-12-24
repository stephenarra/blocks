# Willow Bend sketchbook

See [HERO_CRAFT.md](../village/HERO_CRAFT.md) and [VILLAGE.md](../VILLAGE.md) for the current watercolor renderer, controls and Hero Studio. Historical production notes are archived in [legacy-storybook/](../village/archive/legacy-storybook/art-pipeline.md).

[Island composition](master-island-key-art.jpg) · [Pigments and brushwork](material-palette-bible.jpg) · [Village guide](../VILLAGE.md)

These ten concept sheets were generated from the two paintings above. They describe the same place at different scales. A mesh enters the game only when it was drawn from this sketchbook. The hall and the material atlas are the pattern; a cottage with a bound straw ridge, an open market, and a willow shaped around the lane are the same job. The game may shift a porch so the path still meets the door. That shift does not replace the brush. Repaint the mesh from these sheets when the drawing and the route disagree.

## Shipped pipeline pilot

The [cottage](../../apps/web/public/models/village/hero/cottage.glb) and [brook willow](../../apps/web/public/models/village/hero/brook-willow.glb) carry flat source pigment, selective painted contacts and grouped normals so the shared four-band wash owns continuous light. Their geometry, dimensions, anchors, UVs and material bindings stay unchanged. See the [pipeline pilot](../village/archive/legacy-storybook/art-pipeline.md#illustration-first-pipeline-pilot) for measured results and the editable [brook willow](../../scripts/blender/brook-willow.blend) ([builder](../../scripts/blender/build_brook_willow.py)).

Applying that pass to the hall, bridge, market, briar or other meshes is a proposal; those assets were not rebuilt in this pilot.

## The bell hall

![Hall, three curved eaves, open cupola, porch and roof studies](sheets/town-hall.png)

The clusters of straw turn down the slope, while the limewash leaves the wall mostly bare. The game moves the porch to the right to meet the path. The visitor stands beneath the lantern.

| Procedural fallback | Authored hall |
| --- | --- |
| ![Old frontage](../village/reference/before-hall.jpg) | ![Frontage in Play](../village/reference/willow-hall.jpg) |
| ![Old hall at dusk](../village/reference/before-lamplight.jpg) | ![Lamplit entrance](../village/reference/willow-lamplight.jpg) |

[Rear and gable](../village/reference/willow-rear.jpg) · [Founding island](../village/reference/willow-founding.jpg) · [Editable Blender model](../../scripts/blender/bell-hall.blend) · [Runtime GLB](../../apps/web/public/models/village/hero/hall.glb)

## Building along the lane

| Cottage | Market |
| --- | --- |
| ![Cottage roof, porch and windows](sheets/cottage.png) | ![Open market and produce](sheets/market.png) |
| Set the ridge well below the hall bell. Keep the porch deep enough for the bench. | Leave a clear view of the vendor through the posts. Let the faded awning carry the colour. |
| ![Cottage in Play](../village/reference/porch-game-day.png) | ![Market in Play](../village/reference/market-game-day.png) |

[Willow from behind the hall](../village/reference/willow-rear.jpg) · [Both banks from above](../village/reference/willow-plan.png)

## The crossing

| Bridge | Willow |
| --- | --- |
| ![Limestone arch and abutments](sheets/bridge.png) | ![Willow roots, branching skeleton and leaf masses](sheets/willow.png) |
| Sink the end stones into the bank. Leave the darkest wash for the arch opening. | Separate the heavy leaning fork from the swaying tips. Frame the bell through a gap in the leaves. |

## Residents and daily work

| Residents | Domestic props |
| --- | --- |
| ![Rabbit, badger, hedgehog and otter](sheets/residents.png) | ![Garden and household objects](sheets/props.png) |
| Preserve ear shapes, posture and carried loads at play size. | Pair each prop with a place or action. Keep the grips and wheel pivots free. |

## From the bank to the clouds

| Botanicals | Island geology |
| --- | --- |
| ![Meadow flowers, reeds and ferns](sheets/botanicals.png) | ![Limestone, turf lip, roots and waterfall](sheets/geology.png) |
| Cluster damp plants by the brook and keep the worn centre of a lane clear. | Carry the turf over the stone in broken clumps. Let the lightest strokes follow the water. |

## Pigment atlas

![Thatch, limewash, oak and limestone](sheets/materials.png)

The four quadrants are used directly in the hall. The builder insets UVs from each quadrant boundary. The ink on the straw, timber and stones lives in this image. The diamond panes, roof bindings and broken contact lines have their own tapered geometry so they can fade independently.
