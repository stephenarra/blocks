# Safety and becoming

Art and interaction direction for [the living storybook](storybook.md). This is the theme of the opening volume. Keep the existing game title. [Workflow](WORKFLOW.md) governs changes. [Day rules](replay-and-maps.md) and the running core decide outcomes. This document sets production targets, not a list of features already shipped.

**A small kindness should change the drawing.** The opening is *The Washing*: a creeping pale mist washed the color and memory out of the old towns, leaving damp, silent paper. On the first river bend that still holds its paint, the **Bramwell Hares** (Oren, Clara, Finch, and Pip) establish the dry bank, the **Otters** (Milo and Wren) work the river and read a faint Day-1 pentimento stain of a vanished river-shed, and **Rook** (the lone Fox) stands across the brook as an unpainted stranger — a sepia-ink silhouette in the mist. Every placement is a vote between **Safety** (walls and sheltered clusters holding crisp pigment against the Pale Fog) and **Becoming** (bridges, lanterns, and open lanes where Hares and Otters cross paths and bloom the watercolor sheet outward). A bridge across the brook blooms Rook into watercolor on the player's stroke. The same color returns in a bookmark beside a useful tool. This is how a reader recognizes their part in the picture.

## Who stands in the light?

In local Storybook Play, an introduction is the tutorial for one decision. The reader can build ahead, undo a lane, or find the pool first. Never summon someone because a building needs staffing. Keep simulated trips, waiting, stock and receipts running. Show their effects in the goods and the hall purse. Keep the full working population in Sandbox and shared play.

| Person and prop | Decision the reader learns | Evidence before the page turns |
| --- | --- | --- |
| The Bramwells (Oren, Clara, Finch, Pip) at the homestead | Establish the dry bank with a hearth, market, and watermill, or paint a bridge across the brook. A garden basket earns one coin. A market pouch earns two on arrival. Neither receipt feeds the hall by itself. | Clara lifts the hall lantern toward the lane; Oren studies his map by the bank. The river-shed pentimento stays visible on the bank until a building covers it. |
| Milo and Wren on the river | Connect the dry bank to the water with a dock, lane, or sheltered doorstep so Hares and Otters naturally cross paths and bloom warm pigment into the paper. | Otters work the river immediately, but Hares cannot cross until a bridge spans the brook. Walls and shelter keep pigment crisp against the Pale Fog. |
| Rook across the brook | Paint a bridge across the brook. Explore the misty far shore and welcome the lone fox when the reader is ready. | He is already visible on Day 1 in sepia ink. His ink silhouette blooms into indigo watercolor immediately when a bridge spans the brook — never waiting for a market sale. Keep the current request until it resolves. |

Keep a single saved cast. A person's identity owns their memories, relationships and place in the story. Internal save ids (`rabbit`, `hedgehog`, `otter`, `badger`) remain stable through `characterRegistry.ts` (`rabbit -> finch`, `hedgehog -> milo`, `otter -> rook`, `badger -> oren`), while the locked 7-character cast is the **Bramwell Hares** (Oren, Clara, Finch, Pip), **Otters** (Milo, Wren), and **Rook** (Fox) — built on **3 hero base rigs** (Hare, Otter, Fox) with clothing, scale, ear posture, and pigment coat variations. All 14 promoted Chapter 1 hero GLBs — the 8 cast characters (`oren.glb`, `clara.glb`, `finch.glb`, `pip.glb`, `harlan.glb`, `milo.glb`, `wren.glb`, `rook.glb`) plus the 6 river structures/props (`watermill.glb` for the mill slot, `river-dock.glb`, `river-lantern.glb`, `hearth-bench.glb`, `river-raft.glb`, `rook-staff.glb`) — are integrated as the live baseline. `critterKit.ts` and `millKit.ts` remain fallbacks when a hero GLB is unavailable; do not break model loading or save compatibility.

## The first minute and the last page

Minute 1 starts *in media res*: Gideon and Mina at the hall, one faint Day-1 pentimento stain on the riverbank (the old river-shed Gideon tore down out of fear), and Corbin standing across the brook as an Unpainted Stranger — a sepia-ink silhouette in the mist who blooms into watercolor as soon as the player paints a bridge across the brook.

| Moment | What the player sees and does | What the world owes them |
| --- | --- | --- |
| Cover | Open on a painted title leaf. Choose Play or Sandbox. | Play meets the hall household and the stranger in the mist. Sandbox goes straight to making. Carry the same paper, pen and wash into the menus. |
| Read | One hall lantern, one faint river-shed stain, one sepia-ink stranger across the brook, one short passage. Tap anywhere or activate the action. | A living landscape in the real picture. Keep deliveries paused, the pose clock running and the first tap out of the placement code. |
| Take in the island | Pull out from the same doorstep to the same riverbank. Notice the lane, the brook, the old stain and the ink silhouette across the water. | Restore the hand and only the neighbors already present. The reader should be able to track Gideon, Mina and Corbin throughout the move. |
| Choose | Consider a nearby market and mill, or paint a bridge across the brook. | Mark only missing, affordable tools. A bookmark suggests a possibility. No forced sequence. Keep the crossing and the water route discoverable. |
| Try a place | Look at the footprint, walk and surrounding space. Confirm, try elsewhere or undo. | The market needs room to garden as well as access. A good lane can use up a future doorstep. Show the cost on the card and the spatial consequence in the world. |
| Paint | One stroke wets the footprint, carries color through the form and leaves a darker broken edge. A bridge stroke blooms Corbin from ink to watercolor at once. | Full scale from the outset. The placement works immediately. No floor puddle under a finished prop. Preserve adjacent strokes on rapid input. |
| Watch | A neighbor acts. A route becomes possible. A real delivery arrives. | Distinguish anticipation, arrival and evening. Credit only on arrival. The coin sound belongs to the carrier. A failed route leaves someone waiting. |
| Turn | Choose to end a resolved day. | Keep one fact and the day's Safety vs. Becoming stance. Carry a detail from yesterday into the next opening line. An unresolved evening stays on this page. A discovery can change the current thought without advancing the day. |
| Return | Reopen the saved village or linger after everyone has a place. | Reconstruct who lives where and who helped. Keep quiet play available. Never imply someone suffered while the book was closed. |

Bread brings Bramble to the near green. A bridge across the brook blooms Corbin from sepia ink across the water, and the willow pool opens a far-bank home. Where a cottage goes matters: a sheltered doorstep keeps Bramble's ochre crisp and away from the Pale Fog, while an open crossing carries Corbin's color into the mist. Walls and sheltered clusters hold the glade safe; bridges, lanterns and open lanes push the painted edge outward. Keep those two orders of events distinct, including a Corbin who helps Bramble. Write the closing passage from the actual people present. The same seed can yield different memories. See [returning](returning.md) for later experiments. No daily streak, added currency, season pass or separate quest system in this volume.

## The printer's desk

Use [the sheet palette](../../apps/web/src/components/village/villagePalette.module.css) and [ink drawings](../../apps/web/src/components/village/VillageInkIcons.tsx) for the interface. Scope everything to the village. The three existing type voices each have a job.

| Role | Face and size in CSS pixels | Treatment |
| --- | --- | --- |
| Cover inscription | Village Script (Caveat), 32–58 | Leave a quiet reserve for the title above the picture. |
| Chapter title | Village Script, 34–46 | Sentence case, regular, close leading. A short concrete image such as “The river remembers”. |
| Story | Georgia, Palatino, serif, 18–22 at 1.42–1.52 | Two or three short sentences. At most about 36 characters per line on a phone. Prefer an observed action and a sound to an explanation. |
| Day and marginalia | Village Hand (Kalam), 14–17 | Sparing pen marks. Use a single short rule or seed motif. Never a paragraph in script. |
| Main action | Village Hand, 19–22 | Madder, one drawn underline or arrow. Keep a visible keyboard focus state without a permanent control outline. |
| Hand and island | Serif 14–17 for guidance, Kalam 14–17 for the request, costs and short card names | Tabular costs, clear silhouettes, touch areas at least 44px. Allow hand scrolling. Avoid tiny subtitle text carrying essential rules. |

Paper #fff6e5, dark walnut #402b20, secondary umber #73513a, madder #913d28, moss #49634d, water #517783, ochre #bd8949. Treat these as display colors. Use [the palette](../art-direction/material-palette-bible.jpg) for pigment. No double grading. Madder denotes an invitation, ochre a resource, blue a route, moss a viable place. Pair every signal with shape or text. Reserve the strongest contrast for the eyes, held object and action. Keep the margins quiet. One paper grain at a believable scale, restrained pooling at overlaps, no nested ornamental frames.

## One sheet from the title to the doorstep

On first opening, the reader chooses Play, meets Gideon and Mina at the hall and sees Corbin's ink silhouette across the brook. Place a market beside the lane. The useful card loses its ribbon, the roof dries into view, and the reader can look for the next pair of hands. A market alone does not guarantee a meal. Paint a bridge across the brook and Corbin blooms into watercolor immediately; the pale fog still presses at the unpainted edge. Walls and sheltered clusters hold crisp pigment against it, while bridges and open lanes carry color outward.

- **Paper belongs to the whole page.** Let the cover image, a cut-scene and the far meadow all run dry before they reach the type. Vary the width and direction of that transition. In menus, keep the center of the reading area clear. A loose stroke can hold a line of writing. A single round dab can lift a small control out of the trees. Avoid stacks of framed scraps, permanent bevels and shadows under every label.
- **The same pen draws objects and actions.** Give small symbols one distinct contour, a transparent dab and a gap where the nib lifted. Test at 16 pixels. Give the tap area at least 44 pixels, an accessible name and visible keyboard focus. Keep the written action readable before the artwork or fonts arrive. Preserve contrast in shade and in reduced motion.
- **Use the person as the signal.** A loaded walk protects the goods. A stalled carrier settles the weight, glances along the missing route, then looks back to the door. Stock belongs on the counter. People waiting need ground to stand on. Show only goods, people and capacity supported by the simulation. Reserve exact counts for inspection. Keep deliberate selection and placement feedback distinct from passive status.
- **Let the nib lift with distance.** On the first pullback from the hall, keep the river-shed pentimento, Mina's madder scarf and Corbin's sepia-ink silhouette separate. Follow the fine umber line around the window and willow leaves in [the palette sheet](../art-direction/material-palette-bible.jpg). Carry a little more ink under a sleeve and let light interrupt the top edge. As the actor shrinks, taper the stroke until the washes carry the shape. Keep the darkest marks for the eyes. Check the waiting faces, paws and loads against both the palest bank and the deepest tree shade.

## What bends, what stays put

Draw the pressure that made an edge. The middle of a tread wears down under feet. Old oak bows over a span and seats firmly on its posts. A sill sheds water past a softened lip. Mortar leaves unequal gaps around hand-cut stones. Leaves turn along a vein and overlap in loose groups. Use a few clear changes of direction that survive the play camera. Avoid a uniform bevel or independent random offsets at every vertex.

The lane turns before a junction and widens where people meet. Keep the line through each doorway, the landing of a bridge and the route across a tile dependable. Keep model anchors, working hinges, contact surfaces, pathfinding and picking in their original spaces. Check both detail levels for daylight through joints, hovering goods or steps that sink into a bank.

Review the same minute three ways. At phone size cover the writing and identify the waiting neighbor and what they carry. Up close inspect joints, fingers, eye direction and the wear on the threshold. Pull back until the village fits in a thumbprint and check that the lane leads somewhere and the edges fade into the page. Repeat after undo and at dusk in Sandbox.

## Where the painting ends

On the first pullback from the hall, let the eye follow the brook past the old river-shed stain and out onto paper. Hold the deepest green under the grove. Leave one bank long and pale, then let bare paper reach in between two clusters on the other side. A few stray marks can finish a sweep. Keep the open space beside the lane clear enough to try a market and see how much garden room remains.

Check the planning view at the size of a postage stamp. The long sweep of the water and the uneven weight of the two banks should survive when individual blades of grass disappear. If the outline still reads as a coin, change the large areas of color before adding finer brushwork.

Imagine the illustrator put down the brush halfway across the meadow. The lane is drawn with conviction. Where it reaches the outer grass, the ink skips, the color thins, and a few isolated marks carry the eye onto bare paper. The brook leaves the picture in two or three pale broken strokes. There is no underside, hanging rock, waterfall into sky, or dark ring around the board.

The camera can move. The paper edge belongs to the **landscape** and follows the actual perimeter, including ground reclaimed by the player. A different treatment belongs to the **portrait** where paper protects the text at any aspect ratio. Keep these independent. A screen vignette cannot hide a slab in an oblique view. Uniform blur would also soften a distant roof the player needs to recognize.

- Keep the active lane, doorsteps, internal banks, faces and the center of each playable tile legible. Let background color and minor texture go first. Thin ink before the wash vanishes. Dusk paper takes the same ambient tint as the surrounding page.
- A placement preview, path endpoint or occupied edge plot remains readable. Indicate a valid destination with the existing local placement marks. Keep the old land and water rules. “Island” in the save format and map generator denotes a bounded play area.
- Compare the same seed at normal phone zoom, planning zoom, low orbit and dusk. Turn through a quarter circle. The edge must stay attached to the meadow. Inspect an outer plot before placing, after placing and after undo. No swimming grain, floating prop, square crop, black band or false suggestion of another traversable bank.
- The master drawing remains the palette and architectural reference. Its suspended rock base is retired from the landscape direction.

## A single performance at two scales

The locked saga cast is **3 species / 7 characters**: the **Bramwell Hares** (**Oren**, **Clara**, **Finch**, **Pip**), the **Otters** (**Milo**, **Wren**), and **Rook** (the lone **Fox**). Their costume, pigment, and mist-trait studies live in [STORY.md](STORY.md), [art-pipeline.md](art-pipeline.md), and the [turnarounds](../art-direction/turnarounds/). Because all 7 characters share **3 hero base rigs** (Hare, Otter, Fox), family members are differentiated by scale, ear posture, coat wash, and signature clothing. All 14 Chapter 1 hero GLBs — 8 cast characters including Harlan, plus 6 river structures/props — are promoted and integrated as the live baseline, while internal `PersonId` saves keep their stable legacy mapping through `characterRegistry.ts` and `critterKit.ts` remains the fallback.

- **The Bramwell Hares (Oren, Clara, Finch, Pip).** Tall, expressive ears and lanky limbs that read clearly from above. Oren (notched ear, wool shawl, valley map), Clara (patched apron, steady builder), Finch (tall, alert ears, madder scarf), Pip (oversized hat, one lopped ear). Color-fast when together; warm pigment bleeds outward where they gather.
- **The Otters (Milo, Wren).** Low, sinuous bodies and long tails working the river immediately. Milo (waxed ochre vest, raft & pentimento reader) and Wren (playful, quick, bright neckerchief).
- **Rook (the Fox) across the brook.** Lean, angular silhouette in a tattered indigo greatcoat with a crooked brass lantern hook. On Day 1 he is a raw sepia-ink silhouette in the mist; a bridge across the brook blooms his watercolor immediately.
- **Neighbors.** In local Storybook Play, reserve every clothed silhouette for a person the reader has met, except Corbin's deliberate Day-1 ink stranger across the brook. Keep Sandbox traffic legible at lower contrast. A partner looks before receiving. One item has one owner. Never materialize a second basket. Leave room for the giver to see the reply.

For modelling, follow [illustration](illustration.md) and [character acting](characters.md). Keep rigs, clips, grip spaces and masks compatible. Retain GLB source or a deterministic Blender rebuild and record pigment changes. Reject a replacement that loses the blink, paws or distant silhouette. Improve one real hero at a time. Keep the ink broken at the light side. Group shadows into cool translucent masses. Use detail at overlaps and leave broad areas to rest. Avoid adding general blur, permanent full-screen effects or extra rendering passes for local problems.

## Tempo and sound

A held pose lets the reader find the face. Ear, gaze, weight, paw, pause, release. Separate beats instead of moving every joint together. Target roughly 650ms for the pullback, 600–900ms for wet paint to settle, and one short paper turn per changed page. The clock for an economic transfer remains authoritative. Reduced motion goes to the composed endpoint, with only a brief dissolve if needed. Keep sound optional. The dry paper turn, soft brush contact and single arriving coin belong to separate events. Silence between them lets a distant brook or footfall matter. Never play a reward on a preview, camera move or save load.

## Build and review

Core owns facts, paths, costs, deliveries and the Safety vs. Becoming stance reading. Story plate owns the reading state. The leaf formats the current thought and previous fact. The camera owns framing. The rig owns attention and contact. The HUD reads structured needs. Materials consume transient stroke state. Save only durable facts. Keep the same boundaries for the next chapter. Extend the shared assets and rules before introducing another layer.

Review the **opening, first placement, bridge bloom, response and next morning** in sequence at 390 × 844 and 1100 × 690. Also test a short landscape screen, keyboard, reduced motion, slow assets, unaffordable hand, blocked lane, undo, reload, both meal routes, Sandbox and shared isolation. Compare two moments of the gesture and the settled island. Capture the same asset under neutral light and game light before approving a model. Check actual phone performance before claiming a mobile budget. Run both repository checks.

Ask without leading: Who was waiting? What did you try? What changed? Why is this person here today? If the answer is a number or the name of a button, repair the preceding picture. Keep one reference capture and a note about what still fails with each substantial art pass.
