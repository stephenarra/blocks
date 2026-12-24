# Village anti-goals

These are failure modes: the village can pass tests and still feel wrong. Use this list in design review, discovery rounds, and before calling craft or sim work “done.”

Inspired by [Little City’s anti-goals](https://github.com/yaoderek/littlecity.io/blob/main/docs/superpowers/specs/2026-11-19-little-city-design.md); adapted for Blocks’ settlement sim and six-layer boundaries ([SIMULATOR.md](SIMULATOR.md)).

## Trust and determinism

- **Reload roulette.** The same save, seed and edit timeline must not change settlement outcomes, routes, or recognizable building identities after reload or headless replay.
- **Hidden sim advances.** The renderer, HUD, or a tool must never step core, credit cargo, complete work, or invent recovery ([WORKFLOW.md](WORKFLOW.md) presentation boundary).
- **Contradictory reads.** Census, deliveries, crossing state, or shortage signals in inspect/HUD must not disagree with what the scene shows (see [VISUAL_READ_CONTRACT.md](VISUAL_READ_CONTRACT.md)).

## Player edits

- **Illegible intent.** A placement, terrain paint, or demolish should have a predictable effect at click time; surprises belong in emergent sim, not in “why did my bridge vanish?”
- **Silent undo of player structure.** Compilation or rules may derive visuals and routes, but must not remove or rewrite explicit placements without a clear player action in the same undo step.
- **Layout lies.** A starter area description or Almanac line that promises a shore, crossing, or work site the compiled place cannot deliver ([MAP_AUTHORING.md](MAP_AUTHORING.md) layout honesty).

## Watching the settlement

- **Every street is Main Street.** Commerce and inn-like activity concentrated on every path reads as noise, not a village. Prefer believable role mix ([RECOGNITION_BACKLOG.md](RECOGNITION_BACKLOG.md)).
- **Generic fill beats recognition.** A garden by a chapel should not read as an anonymous paddock when the player expects a churchyard, orchard, or harbour yard.
- **Activity without consequence.** Motion that does not connect to cargo, projects, deliveries, or visible state change wastes attention ([FOUNDATION.md](FOUNDATION.md)).

## Craft and performance

- **Plastic or extruded-default buildings.** Silhouettes must read watercolor and family-consistent at default zoom ([CRAFT_REVIEW.md](CRAFT_REVIEW.md)).
- **Orbit shimmer.** Spinning the camera must not make ink, edges, or washed surfaces flicker or “crawl” on phone or desktop ([CRAFT_REVIEW.md](CRAFT_REVIEW.md#orbit-stability)).
- **Frame stalls on ordinary play.** Long frames during default gameplay, orbit, or 4× sim speed fail the perf contract ([WORKFLOW.md](WORKFLOW.md) `village:perf`).

## Agents and docs

- **Studio-only as “shipped.”** A Hero Studio capture is not live integration; live proof requires HUD-hidden screenshots and headless goals ([AUTHORING.md](AUTHORING.md)).
- **Copy without proof.** Player-facing sentences in [VILLAGE.md](../VILLAGE.md) or the HUD need a matching inspect/playtest row in [PLAYER_PROMISES.md](PLAYER_PROMISES.md), or an entry in [requests/](requests/README.md) documenting the gap.