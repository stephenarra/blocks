# What brings someone back?

**A village is a book of things the player made possible.** The next page should only make sense because of the last place they painted. Success means someone can retell their particular opening, then point to the lane or bank where it happened.

## The first minute

1. Read. Rabbit waits with a checked cloth. One tap leaves the illustration and gives the player the island. No delivery should finish behind an opaque page.
2. Choose. The lane offers bread through the market and mill. The brook offers a second solution through discovery and access. Signal useful tools lightly. Leave the destination and tradeoff to the player.
3. Paint. A test stroke should let the player judge reach before spending. A committed stroke wets the ground, fills the form and dries into a usable place. Keep undo available. The simulation owns the placement immediately.
4. Watch. On the island, an ear, a walk, an arrival or a change of load tells the player what worked. Coin feedback waits for arrival. Reveal a new opportunity without claiming a meal has already happened.
5. Remember. Evening writes the actual fact. Bread leads to Hedgehog with a seedling. Fish leads to Otter on the far bank. The next page acknowledges the previous kindness in the first sentence.

## Production boundaries

| Owner | Input and output | Failure to test |
| --- | --- | --- |
| Core cast and day | Saved people plus actual world connectivity produce thought, live answer and evening fact | A preview or cosmetic event cannot feed anyone. Try a disconnected market and undo. |
| Story plate | Local mode, book visibility, thought and fact determine reading, turn and dismissal | An unchanged thought must not reopen every render. A discovery can change the subject within a day without advancing its number. |
| Illustrated page | Story leaf selects text by thought and history. The island camera frames the same animated cast rig in a paper margin. Text, day and action remain live HTML. The pose clock advances while deliveries pause. | Check 390 × 844, landscape, keyboard, reduced motion and slow image loading. Art must read without HUD. Watch the ears and paws across dismissal. Keep the subject in view throughout the move. |
| Island | Existing scene consumes simulation and cast. Keep 3D silhouettes and props recognizable from the painting. | Dismiss once, see the same individual in the same colors. No camera input through the paper. |
| Placement | Transient, local rendering state consumes committed changes. No save schema for wetness. | No reveal on load, no orphan on undo, no restart of adjacent strokes. |
| Economy | Treasury and pending deliveries are authoritative | Leave and reload in transit. Pay once on arrival. Never use page art to award a coin. |

The [portrait studies](../art-direction/portraits/) are references for the models and their acting. Keep the blue waistcoat and bent ear, the hedgehog’s moss collar and seedling, and the otter’s rolled sleeves and wicker creel recognizable at both scales. Improve the shared character whenever the page falls short. The first minute should let someone follow Rabbit from the empty cloth to the lane as the page opens onto the island.

## Shader techniques to test

The [drying edge study](https://github.com/gokayfem/glsl-studies/blob/main/print/lib/07_watercolor_pigment_gathering_at_a_drying_edge.glsl) separates pigment accumulation from wet surface sheen. The [backrun study](https://github.com/gokayfem/glsl-studies/blob/main/print/lib/08_watercolor_backrun_bloom.glsl) suggests pushing pigment out of a paler interior. Treat these as visual references. Try one distorted stroke boundary sampled in local coordinates, a narrow darker pigment band inside it and a pale broken reserve behind. Stop evaluating when dry. Only try a second backrun on a broad roof where the extra detail can be seen. Compare screenshots at onset, half fill and dry, then measure on a physical phone before adding another render pass.

## Progression experiments, in order

These are proposals to test after the current slice. Day numbers below refer to real return visits, independent of page numbers.

- **First session.** Can a new player make bread without coaching, explain what their placement changed, and find a second possible route? Observe where the first mistaken tap lands and whether undo leads to another attempt.
- **Next visit.** Resume the same island at the unfinished gesture. Ask what they remember before prompting. If they remember a task but no neighbor, improve the response and continuity first.
- **Weeks two to four.** Test an illustrated Almanac made from resolved facts. One entry could show who shared a meal, the place and the player's own lane. Reuse saved facts only where available. A full timeline would require versioned records and duplicate-safe writes at evening. Measure voluntary revisits and whether anyone chooses a different route on replay.
- **Later visits.** Pilot a shared seed with a friend. Compare two illustrated outcomes and walks without a speed ranking. Test one authored seasonal variation on an existing crossing. Reuse the same rules, include a permanent way back and measure authoring cost before promising a schedule.
- **Economy and business.** Follow the first short purse, time to recover and stranded routes. No payment to relieve a hungry character. If there is demand, test a clearly priced optional illustrated volume or cosmetic binding with adult purchasers. Never sell a better outcome. No purchases, outreach, social services or analytics ship in this pass.

A repeat visit is evidence only when the player had a reason to return. Compare cohorts by opening route and successful first evening, distinguish returning from simply leaving a tab open, and record confusion alongside completion. Start with observed playtests. Do not commit to a retention target, timed event calendar or content pipeline on the strength of one anecdote.
