# Village art pipeline · The editable island

Use the [watercolor production guide](illustration.md) for stage outputs, independent GLB checks and matched scene reviews.

The [master island illustration](../art-direction/master-island-key-art.jpg) is the source of meshes. The [material palette](../art-direction/material-palette-bible.jpg) and the [sheets](../art-direction/README.md) are the same hand. A mesh is in the diorama when it was authored from those drawings. The bell hall is the pattern: Blender, the four-quadrant atlas, one GLB. A TypeScript cottage, market, mill, tree, or prop built with `Paint` is a placeholder with an expiry. It stays so the scene still has a shape when the file is missing, and new work does not extend it. A generated study stays a study until it is rebuilt in that same hand and reviewed beside the painting. Judge each admitted change in the [core game](../VILLAGE.md), first at play size and then close enough to see how the pieces meet. A mesh review starts only after [the village workflow](WORKFLOW.md) has made this picture the subject of the change. Agents follow the same gate in [village-craft](../../.agents/skills/village-craft/SKILL.md).

| Target | Current Willow Bend |
| --- | --- |
| ![Illustrated island](../art-direction/master-island-key-art.jpg) | ![Willow Bend in Play](../reference/willow-play.jpg) |

## Locked cast and clean production pipeline

The saga cast is locked in [STORY.md](STORY.md) to seven woodland characters, chosen for strong silhouette and scale contrast (a towering Bear and Lion beside a tiny Mouse) and lived-in wear:

| Character | Species | Role | Signature wash / mark |
| --- | --- | --- | --- |
| **Gideon** | Bear | Weary hearth-father & former boatbuilder | Madder-tinged wool cardigan, darned elbows, tarnished brass compass |
| **Mina** | Mouse | Sharp-eyed niece & keeper of small things | Patched madder-red (`#913d28`) pinafore, oversized knit scarf, thimble |
| **Bramble** | Sheep | Stubborn weaver & matriarch | Patched ochre (`#bd8949`) apron, tangled cream wool, knitting needles |
| **Corbin** | Wolf | Outsider watchman | Rain-faded indigo (`#517783`) greatcoat missing a button, notched ear |
| **Rocco** | Raccoon | Clever tinker & scavenger | Crooked cloth cap, oil-smudged pocket vest, mismatched brass buttons |
| **Alden** | Lion | Weathered, once-proud harbor captain | Frayed umber (`#73513a`) captain's coat, scarred mane, rope harness |
| **Tamsin** | Squirrel | Restless messenger & tall-tale teller | Windblown russet tail, patched green vest, twig-tied map-satchel |

The approved concept references are archived in [`docs/art-direction/`](../art-direction/):

- Living scene & cast scale contrast: [`cast-bridge-dusk-concept.jpg`](../art-direction/cast-bridge-dusk-concept.jpg)
- Character craft & wear study: [`cast-depth-study-sheet.jpg`](../art-direction/cast-depth-study-sheet.jpg)
- Painted-outward saga horizon: [`saga-painted-horizon-concept.jpg`](../art-direction/saga-painted-horizon-concept.jpg)

These sheets and the [material palette](../art-direction/material-palette-bible.jpg) are the hand for every cast mesh. All 14 Chapter 1 hero GLBs are promoted and integrated as the live `/village` baseline — 8 cast characters (`oren.glb`, `clara.glb`, `finch.glb`, `pip.glb`, `harlan.glb`, `milo.glb`, `wren.glb`, `rook.glb`) and 6 river structures/props (`watermill.glb` for the mill slot, `river-dock.glb`, `river-lantern.glb`, `hearth-bench.glb`, `river-raft.glb`, `rook-staff.glb`). Internal legacy `PersonId` tokens remain stable through `characterRegistry.ts`, and `critterKit.ts` / `millKit.ts` remain fallbacks. The clean production pipeline is:

1. **Slim `hero/cottage.glb` in place under 1.2 MiB.** Reduce the existing `apps/web/public/models/village/hero/cottage.glb` (currently ~4.07 MiB) in place without losing silhouette or door-leaf fidelity, keep its authored `_PATINA` roles and anchors, and remove its exception from [`villageAssetBudget.test.ts`](../../apps/web/src/test/villageAssetBudget.test.ts). Verify the real phone load/frame budget before calling it done.
2. **Author each new character in Blender from the archived concept sheets.** Build painted watercolor atlases, shared rig conventions and named anchors matching the existing hero contract; export one reviewed GLB per admitted character. Never drop raw AI-generated meshes into `hero/`: Meshy, Tripo, TRELLIS or image-model output is only a reference/study, not a finished character.
3. **Keep `studies/` strictly for review-pending studies.** Generated or in-progress meshes live under `apps/web/public/models/village/studies/` (or the local study book) until they are rebuilt in this hand and admitted into [`apps/web/public/models/village/hero/manifest.json`](../../apps/web/public/models/village/hero/manifest.json). A study is never loaded by the live hero slots.

### Admit a raw character sculpt

Use the headless Blender 5.3 admission script to take any raw Image-to-3D or hand-sculpted character GLB (facing `+Z` in glTF) and prepare a review-pending study or hero GLB that matches the `CritterRig`, matte material, `Idle`/`Walk`/`Work` clip, WebP export and 1.2 MiB budget conventions of [`build_gideon_bear.py`](../../scripts/blender/build_gideon_bear.py). It joins and welds every mesh in the file into one `Critter_Mesh`, centers on X/Z, grounds at `y = 0`, scales to `--height`, collapse-decimates to `--target-tris`, enforces a matte watercolor finish while preserving the painted albedo texture, binds the 22-bone `CritterRig` with automatic weights (nearest-bone fallback for unweighted vertices) and prints an `ADMIT_SUMMARY` JSON record with final triangles, bounds and byte size. The input is the body only. The scarf, apron, coat, satchel, and compass stay in their own files with named anchors, because a prop in this GLB is welded into the skin. Raw output stays a study until reviewed beside the concept sheets. Bent sleeves, ears, and tails stay in the anatomy pass below, which comes before those three clips are treated as a performance.

Run it with:

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/blender/admit_character_sculpt.py -- --input path/to/raw_sculpt.glb --output apps/web/public/models/village/studies/character_study.glb --height 0.96 --target-tris 9000 --render-preview /tmp/character-review
```

On macOS use `/Applications/Blender.app/Contents/MacOS/Blender` in place of `blender`. Cast heights: `0.96` for Gideon, `0.98` for Alden, `0.78` for Corbin/Bramble, `0.62` for Rocco, `0.60` for Tamsin, `0.48` for Mina. `--target-tris` defaults to `9000`; `--render-preview` is optional and writes 640×640 EEVEE `front.png`, `three-quarter.png` and `back.png` on a warm cotton-paper background. `build_gideon_bear.py` remains the rig and clip reference; its temporary `gideon_bear_study.glb` study was removed.

#### Batch-admit the seven-character cast in one command

Place the raw turnaround-derived sculpts in `scripts/blender/raw-sculpts/` named `<id>.glb` (`gideon.glb`, `mina.glb`, `bramble.glb`, `corbin.glb`, `rocco.glb`, `alden.glb`, `tamsin.glb`). The turnaround prompts, archived Hearth Family sheets and full cast status table live in [`docs/art-direction/turnarounds/PROMPTS.md`](../art-direction/turnarounds/PROMPTS.md).

From the repository root, process, preview and validate every available sculpt in one pass:

```sh
node scripts/blender/batch_admit_cast.mjs
```

The runner auto-detects Blender via `BLENDER_BIN`, `blender` on `PATH`, or `/Applications/Blender.app/Contents/MacOS/Blender` (macOS). It uses each character's locked height and `9000` triangle target, invokes `admit_character_sculpt.py` per sculpt, parses its `ADMIT_SUMMARY` JSON, checks the 1.2 MiB budget, writes the review-pending study to `apps/web/public/models/village/studies/<id>_study.glb` and 640×640 previews to `/tmp/village-cast-previews/<id>/`, then prints a summary table. It exits cleanly with a helpful message when `scripts/blender/raw-sculpts/` has no sculpts yet.

| Option | Default | Purpose |
| --- | --- | --- |
| `--input-dir <dir>` | `scripts/blender/raw-sculpts` | Raw sculpt folder containing `<id>.glb`. |
| `--output-dir <dir>` | `apps/web/public/models/village/studies` | Study GLB output folder. |
| `--preview-dir <dir>` | `/tmp/village-cast-previews` | Preview root; each character gets `<preview-dir>/<id>/`. |
| `--only <comma-list>` | all seven | Limit the run to manifest ids, e.g. `--only corbin,alden`. |
| `--target-tris <n>` | per-character `9000` | Override the triangle budget for this run. |
| `--dry-run` | off | Print the full plan and file paths without invoking Blender; works before sculpts exist. |

Preview the seven-character plan at any time (no sculpts or Blender run required):

```sh
node scripts/blender/batch_admit_cast.mjs --dry-run
```

## Anatomy and motion review

Review the hardest action first. Watch the [four-character rehearsal](../reference/villager-motion.webp) once at speed, then inspect contact from the side and at play size. This workflow borrows the separate anatomy, contact and performance reviews from [Code to Video](https://github.com/petergpt/cpp-3d-styles/blob/main/skills/code-to-video-cpp/references/filmmaking.md).

1. **Anatomy.** Keep the approved reference and the raw generation. Measure the front and side silhouettes after yaw and grounding. In [village_anatomy.py](../../scripts/blender/village_anatomy.py), character landmarks use millimetres at 760 mm tall, along right, back and up. Set shoulder, elbow and palm first, then knee, ankle and neck. Inspect bent sleeves against clothing, quills and tails. A regenerated mesh can invalidate an old profile.
2. **Contact.** List named anchors in [batch.json](../../scripts/image-to-3d/batch.json). Static positions are fractions of target height. Use `SURFACES` for material contacts such as rims, handles and axles. Use `FREE` for deliberately empty locations such as a customer's stance. Check `contactsBlender` in all three levels of `finish.json`. A socket alone cannot prove the wheel turns or the stock clears the awning.
3. **Performance.** Run the [local review](../../scripts/image-to-3d/README.md#finish-and-compare-locally). Each rigged candidate gets a six-second `motion.webp` using its packed near model and the game shaders. The [scenario list](../../scripts/blender/capture-runtime-critters.ts) covers the rabbit carrying a basket, hedgehog pushing a barrow, badger planting a staff and otter reacting to a bite. Check anticipation, contact and recovery, especially the transition to rest. `contacts.json` records peak marker separation in character-local metres and the time in seconds. Missing required grips or error over 0.008 m fail the stage.
4. **Integration.** Run `npm run village:motion` to compare the four installed heroes together under `scripts/image-to-3d/out/runtime-critters/`. Run `npm run check:village` and `npm run check`. The tests sample deformed paws and soles on the installed GLBs. Verify the actual village camera, terrain, dusk lighting and phone performance before approval. Keep studies with scale, silhouette or interaction problems out of the live slots.

For a revision, record the earliest failing time, view, contact and model hash. Change one cause, replay the entire action, and revisit the frames on both sides of the change. Preserve existing approval history. A new packed build needs its own review.

### Resting posture

Inspect the empty-handed courier in each character’s `<species>-rest.png` at four points in the idle cycle. Check for a soft elbow bend, paws beside the hips and clearance around sleeves, bags and aprons. At 0.76 m character height the rehearsal checks that elbows drop at least 5 cm and paws drop at least 10 cm from the shoulder. Elbows must stay within 5 cm laterally and paws within 7.5 cm, slightly forward. Check the free arm again with a staff and watch the transition back from walking. Keep occupied hands on their grips.

### Directing a performance

Before animating a new role, write one sentence about what the character notices and what changes afterward. Give the viewer a quiet pose, a cue, a response and time to see the result. Keep linked actions on the same clock. Use the float’s nine-second cycle for a bite and exchange progress for a handoff. Reserve seeded variation for independent gestures.

| Rehearsal | What to look for |
| --- | --- |
| Rabbit courier | One ear catches a sound. The head turns twice, then dips toward the basket. |
| Hedgehog carter | The chin dips toward the load before the shoulders lean in. The gaze lifts back to the path. |
| Badger warden | The chin leads the shoulders. Hold the first bank in view before checking the other. |
| Otter fisher | React to the first nibble at 3 s, brace on the second at 3.52 s, then follow the line after the 4.12 s lift. |

Author the timing in [critterActing.ts](../../apps/web/src/components/village/critters/critterActing.ts). Use the shared angles in both rigs before hand placement. Add a timing assertion in [critters.test.ts](../../apps/web/src/test/critters.test.ts) and a packed rehearsal for each new character. Watch it muted at play size. Can another viewer identify what drew the character’s attention? Record the first unclear beat and whether the pose reads in silhouette.

Each rehearsal writes `acting.json`. The peak is the largest local head rotation in radians from the first sample, with its time in seconds. A missing head, non-finite rotation or peak below 0.1 radians fails these four performances. This catches frozen heads. A moving clip can still pass while looking in the wrong direction, so review the footage before approval.

### Facial acting

Watch the [close-up rehearsal](../reference/villager-faces.webp) alongside the full-body performance. The same game material and pose drive both views. Each packed character needs its own measurements in [critterFace.ts](../../apps/web/src/components/village/critters/critterFace.ts).

1. Inspect the packed near mesh in its bind pose from the front and side. Record the eye centres, radii, local fur colour and nose centre in millimetres (+Y up, +Z forward). Check both sides before using a mirrored fit. Remeasure after changing the source, scale or orientation.
2. Give the eyes a target. Let them lead the head into a look, avoid blinking during a decisive cue and let the lids reopen more slowly than they close. Check the glints disappear under the lids. Keep nose deformation local to the muzzle.
3. Run the local review. The motion stage produces `faces.webp` and records maximum closure, gaze displacement in eye radii and requested nose lift in mm in `acting.json`. Rehearsals require peaks over 0.9, 0.1 and 0.8 respectively. The renderer also holds the first pose fixed and toggles the lids. At least 30 pixels on each side of the 420 px portrait must change by more than ten red-channel levels within the eye band (`blinkPixels`).
4. Scrub through a blink, a glance and a sniff. Check for a second painted pupil, floating highlights, a visible patch edge, or movement on the back of the head. Inspect the face in profile and at village scale. The pixel check detects a missing effect but cannot judge its placement or expression.

## Bell hall trial

The [ten-sheet sketchbook](../art-direction/README.md) puts the hall alongside the other assets. Review the [previous hall](../reference/before-hall.jpg), [new frontage](../reference/willow-hall.jpg), [rear](../reference/willow-rear.jpg) and [dusk](../reference/willow-lamplight.jpg) in the founding game. The roof spans three upper casements. The porch is offset to reach the existing visitor stop at local coordinates (0.425, 0.162, 0.85).

The [Blender builder](../../scripts/blender/build_hall.py) uses the [four-quadrant atlas](../art-direction/sheets/materials.png) and bakes contact shadows into vertex colours. The [editable file](../../scripts/blender/bell-hall.blend) keeps the assemblies separate with the atlas packed. The [export](../../apps/web/public/models/village/hero/hall.glb) joins them into one mesh with three material primitives. The base wash uses 6,350 triangles, the glass 180 and the drawn ink 1,226. That totals 7,756 triangles and 993,412 bytes on disk. The ink fades with pixel coverage. There is no extra inverted hull on this model.

Rebuild from the root with Blender 5.3. Omit the last two arguments to export only the GLB. The builder regenerates the model from source, so save manual Blender changes in a separate file first.

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/blender/build_hall.py -- "$PWD/scripts/blender/bell-hall.blend"
node_modules/.bin/tsx scripts/blender/capture-island.ts /tmp/hall-before --hall-only --baseline
node_modules/.bin/tsx scripts/blender/capture-island.ts /tmp/hall-after --hall-only
```

The baseline option filters the hall out of the manifest for that capture session. Both runs use the normal game, the same camera positions, walking route and ground decoration. The imported model retains its local origin and carries Lamp, Threshold and Flue anchors. If loading fails the game keeps the cached procedural hall. The mature willow beside the hall reaches away from the entrance. Check the rear view for gaps between the reconstructed trunk, branching limbs and moving fronds.

## Capture the same game

Run from the repository root with the local web app and Chrome available. Pass an output directory to keep the previous set. Set `VILLAGE_URL` to use a different local port.

```sh
node_modules/.bin/tsx scripts/blender/capture-island.ts /tmp/village-review
```

The [capture script](../../scripts/blender/capture-island.ts) opens a clean session, captures the founding game by day and at dusk, reloads, loads Willow Bend, enters Play, pauses and rings Dusk after the daylight views. It waits for the staged tree and rock detail levels and the painted meadow and rim foliage. The cottage must also be present on Willow Bend. The 1280 × 720 canvas captures use pixel ratio 1. Wind, animation and the exact pause tick can vary.

| Review | Evidence | What should read first |
| --- | --- | --- |
| Fresh run | [Founding island](../reference/willow-founding.jpg) | Bell, lane end and buildable ground. Preserve the open land needed for Play. |
| Home camera | [Before](../reference/before-play.jpg) · [After](../reference/willow-play.jpg) · [Dusk](../reference/willow-dusk.jpg) | A pale lane over the brook, then the waterfall. The windows should outshine the cliffs at dusk. |
| Matched framing | [Before](../reference/before-island.jpg) · [After](../reference/willow-island.jpg) | Compare the turf, cliff depth and water using the same eye at (0, 20, 45), target (0, −1, 0) and 16° vertical field of view. |
| Cliff | [Waterfall and turf close-up](../reference/willow-cliff.jpg) · [Geology study](../art-direction/sheets/geology.png) | Check the ragged grass line, roots, warm limestone shelves and cool taper below. |
| Bank | [Bridge](../reference/willow-bridge.jpg) | Stone meets the lane at both ends. Check moving feet separately in the live game. |
| Plan | [Wide](../reference/willow-plan.png) · [Sites](../reference/willow-plan-sites.png) · [Portrait](../reference/willow-plan-phone.png) · [Phone sites](../reference/willow-plan-phone-sites.png) | Fit both banks between controls. Check the Cottage card stays selected through Recenter. Keep site marks local at street level. |
| Portrait | [390 × 844 with controls](../reference/willow-phone.png) | Check the bridge, both destinations and taps near the HUD. This desktop viewport gives no phone timing data. |

The matched, cliff and bank views render a second camera over the live scene. Asset detail selection follows the gameplay camera. Use real zoom and orbit to test detail transitions. Record a physical phone profile, placement, undo, an occupied crossing and a complete day–dusk cycle before approval.

## Production order

1. **Composition.** Keep the hall and willow distinct in the founding game. Use the populated Willow Bend preset for bridge and market comparisons. Never add a building to a saved world just to match the illustration.
2. **Material and light.** Keep ivory paper, straw, olive and slate blue in broad shapes. Reserve violet for recesses. Ink the silhouette and strongest contacts. Fade interior seams as they shrink. Check in grayscale before adding another texture.
3. **Ground and cliff.** Compare the [previous island](../reference/before-terrain.jpg) with [the current home camera](../reference/willow-play.jpg). Keep the centre quiet for placement. Pool olive and ochre at the bank and carry the grass wash over the lip. Use the terrain triangles to seat the grass, leave the waterfall mouth clear and check that the bands of limestone meet around the island. The ground shader and the turf share the meadow texture. The cliff has its own painted map and continuous mesh. Check the lower slate wash again at dusk.
4. **Architecture.** Keep the two-storey hall legible beside the willow. Use the softer bound ridge on cottages and keep the open market legible by its striped canvas. Check sightlines across the counter. Test a loaded walker on the arch in both directions.
5. **Organic studies.** Compare trunk, root, limestone and prop variants against the same bank. Use reconstruction for irregular solids. Keep crowns, water, moving parts and contacts under game control.
6. **Approval.** Compare a single instance and a dense layout. Check four rotations, dusk, the rear, the phone HUD and real device costs. Record the decision against the source hash in [decisions.json](../../scripts/image-to-3d/decisions.json).

## Asset inventory

| Subject | Source and processing | Runtime and next decision |
| --- | --- | --- |
| Island, turf, brook and waterfall | Procedural meshes, painted maps and shaders | Live. Check custom shores and the shape of the cliff from behind. |
| Town hall | Blender, painted atlas and separate ink | Live with procedural fallback. Check the silhouette beside the willow at phone size. |
| Arch, tower and mill | TypeScript `Paint` kits | Placeholders. Replace each from its sheet. Do not extend the kit. |
| Cottage | Blender source, atlas, close and distant meshes | Live at 1.09 MiB (slimmed from the ~4.07 MiB Blender export by `scripts/blender/slim-cottage.ts` under the 1.2 MiB budget). Keep the threshold, bench, flue and light attached during roof work, and verify vertex pigment after any re-slim. |
| Brook willow | Blender source, low-contrast bark pigment and grouped bough normals | Live through `useVillageModel("brookWillow")` with the shared tree wash. Keep `Pollard`/`WillowSprays` names, bounds and the green-dominance leaf mask. |
| Rock | TRELLIS pilot, packed near, far and tiny, comparison sheets | Staged in Play with fallbacks. Inspect repeated moss and silhouettes. Approval pending. Unused willow study LODs stay removed until the willow is rebuilt from its sheet. |
| Market | TypeScript `Paint` timber frame and canvas | Placeholder. Replace it from the market sheet. Keep the sightline above the counter and the two visitor positions clear. |
| Badger, reconstructed market and handcart | Same three levels and sheets | Badger A100 1024 approved as the live hero baseline alongside the current rig; market and handcart remain studies. |
| Rabbit, hedgehog and otter | Input images and [batch definitions](../../scripts/image-to-3d/batch.json) | A100 1024 approved with anchored sockets, skeletal clips and promoted hero GLBs. Procedural rigs remain as fallback. |
| Locked seven-character saga cast (Gideon, Mina, Bramble, Corbin, Rocco, Alden, Tamsin) | Archived concept sheets in [`docs/art-direction/`](../art-direction/) (`cast-bridge-dusk-concept.jpg`, `cast-depth-study-sheet.jpg`, `saga-painted-horizon-concept.jpg`) | Pending Blender authoring with painted watercolor atlases and shared rig conventions. The live Phase 1/2 critter rigs remain the interim runtime bridge; studies stay under `studies/` until admitted into `hero/manifest.json`. |
| Stump, rock B, watering can, carrot basket and terracotta pots | A100 1024 finished at game scale | Approved baseline studies; runtime copies are saved under [scripts/image-to-3d/baselines](../../scripts/image-to-3d/baselines) for future comparisons and placement work. |

See the [generation and review workflow](../../scripts/image-to-3d/README.md). Check the dry run before using compute units. A different tier or generator revision can invalidate a cached job. A generated mesh can stay in play while its replacement is drawn, and that stay is not admission for the next building. The replacement has to be authored from the key art and the sheets, then reviewed beside them. Until that file loads, the existing asset remains the fallback.

## Construction notes from the porch trial

Use the following close studies to review individual details after the whole island reads clearly. Movement that already runs is recorded in [living-village.md](living-village.md). That file is not a backlog.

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

## Review and expansion

1. Compare baseline, drawing and live model at identical framing. At thumbnail size trace the route and find the entry. At phone size check that the bench fits a resident, the lantern hangs from something and the step meets the path.
2. Orbit slowly, inspect the back, rotate the building four times and move it to a second legal site. Check for floating trim, flickering strokes, blocked taps, path gaps and changes in identity. Compare day and dusk with the paper effect disabled.
3. Record load size, draw calls and frame times on the same phone against the baseline. Automate checks for anchors, bounds, placement and repeatable captures. Keep visual approval with a person.
4. Build a second cottage with a different roof and entry using the same timber, window, stone, light and connection rules. If it needs a new shader or special case in the scene, revisit the boundary. Then test a riverside workshop. Defer the rest of the village until these comparisons hold up.

## First porch trial

[Spring concept sheet](../reference/porch-study.png) · [Front](../reference/porch-front.png) · [Rear](../reference/porch-back.png) · [Build angle](../reference/porch-build.png)

The three renders show the exported mesh reimported into Blender under neutral light. They isolate form and UV placement. See the matched game captures below for ink and lighting. Interaction and phone performance still need review. The painted village uses this one design for all cottage rotations during the trial. Removing the cottage entry from the hero manifest restores the procedural hearth after reload.

Rebuild from the repository root with Blender 5.3. The second script checks the exported file and replaces the three review renders.

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/blender/build_porch.py -P scripts/blender/preview_porch.py
```

The [model source](../../scripts/blender/build_porch.py) uses right, up and forward coordinates. The footprint origin is at ground level. Keep the named PorchCottage node to preserve this scale. The [material sheet](../art-direction/sheets/materials.png) contains straw and plaster above oak and fieldstone. UVs stay inset from the quadrant boundaries. Vertex colors tint these washes and carry selective painted contacts: the darker thatch cut lip, fieldstone joint rims, moss, ivy and scuffed door slats. The illustration-first pilot removed the builder's continuous ambient-occlusion bake and directional light ramps; the runtime four-band lit sphere and the role-tagged `_PATINA` weather own continuous shading. Roof, cloth and round forms use grouped smooth-angle normals with crisp cut edges while flat timber, brick and rubble stone keep their face normals. Thatch softens the long straw strokes and keeps the cut lip darker. LitGlass warms at dusk. Lamp places a warm wash on the nearby wall and timbers. Flue positions the smoke. Threshold and Seat place the contact shadows.

### Matched game captures

[Daylight](../reference/porch-game-day.png) · [Dusk](../reference/porch-game-dusk.png)

With the web app running on localhost port 3000 and Chrome installed, run `npx tsx scripts/blender/capture-porch.ts` from the repo root. The [review script](../../scripts/blender/capture-porch.ts) uses a fresh browser context, a cloned camera relative to the model, and the in-game dusk button. It saves the WebGL canvas without the HUD. The framing is fixed for comparison. Animation and passing villagers can vary.

Inspect the willow silhouette above the eaves and how the path joins the steps before expanding the kit. Check normal gameplay framing and a physical phone separately.

### Doorsteps shared by two buildings

Compare the [market by day](../reference/market-game-day.png) and [at dusk](../reference/market-game-dusk.png) with the porch. Use `npx tsx scripts/blender/capture-porch.ts --market` to select Willow Bend and capture the procedural market. Both captures use the same local camera angle.

[Doorsteps](../../apps/web/src/components/village/doorsteps.ts) describes each building in local X/Z units. Place the first stones just past the threshold, keep the lane between the beds clear, and aim the light pools slightly outward from the windows. The model and details share one transform. Flower placement depends on building identity. The terrain receives light in a vertex attribute and all approach stones and flowers share one mesh. These decorations do not create walkable routes. On narrow banks, check the edge of each bed as the water test samples the plant or stone center only.

Keep personal details in the source asset. The bench blanket, gathered curtains and shop awning describe different occupants. Reuse the material response, construction methods and placement rules across the village. Check a new layout in both lighting states before adding another. The market still needs the masonry and material work of the cottage. The shared layout alone cannot supply that craftsmanship.

### Procedural cottage finishes

[Compare the three Harbor Cove cottages](../reference/cottage-variants.png). Run `npx tsx scripts/blender/capture-porch.ts --variants` with the local app running. The capture checks that all three houses share the Wash mesh geometry and texture while each has its own stain pattern.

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

## Review the thatched cottage in play

The rolled eaves, straw ridge and crossed bindings follow the roof curves in `build_porch.py`. Rebuild with Blender after changing their profiles. Each cottage shares the geometry and the hall’s material atlas. Its building ID controls the colour, moss and discolouration in roof UV space. Keep those coordinates aligned when altering the eaves.

## Cottage rendering budget

The shared GLB carries two meshes in the same local coordinates. The village uses projected width in CSS pixels. Below 146 px it switches to the simplified mesh. At 180 px it restores the close mesh. The gap prevents rapid switching during camera movement. The distant material keeps the resident's palette and omits fine procedural marks. Only the close lantern varies with simulation time. Lasting wear comes from the building ID, so moving a cottage or pausing the simulation preserves its history.

The close model uses 54,404 triangles plus a matching outline pass. The distant model uses 8,859 triangles with no outline pass. The shared download is 4.07 MiB (4,263,920 bytes). For N distant houses the renderer still submits 3N house meshes, plus separate scene elements such as contact shadows and smoke. Profile frame time and memory on target phones before increasing village density. If draw calls dominate, batch distant cottages with per-instance dye and wear attributes.

## Illustration-first pipeline pilot

The pilot shipped for two reference assets, the porch cottage and the brook willow. It changes source pigment and normals without moving silhouettes, dimensions, gameplay anchors, UVs, the pigment atlas or material bindings.

### Shipped behavior

- **Cottage.** `scripts/blender/build_porch.py` no longer runs the 64-direction, 0.46-unit BVH ambient-occlusion bake. It keeps selective contact pigment (thatch cut lip, fieldstone joint rims, moss, ivy, leaf/rose shading and door scuffs), the stone tread wear deformation and every `_PATINA` role. Roofs, cloth, the plaster loft and round pots use grouped smooth normals (55° sharp cuts on roofs/loft, 65° on cones/cylinders/torus); flat timber, bricks, glass panes and rubble stone keep their face normals. The regenerated `apps/web/public/models/village/hero/cottage.glb` still has `Thatch`, `Wash` and `LitGlass` materials, `PorchCottage`/`PorchDistance`, and unchanged Flue, Lamp, Seat, Threshold, WindowFront and WindowBack translations.
- **Brook willow.** `scripts/blender/build_brook_willow.py` regenerates `scripts/blender/brook-willow.blend` and `apps/web/public/models/village/hero/brook-willow.glb` (`Pollard` and `WillowSprays`, no embedded materials). The limb palette is low-contrast bark hue variation; plumes and leaves use a base leaf wash with attachment darkening, local wash variation and a lifted midrib instead of a root-to-tip light ramp. Pollard tubes smooth with 65° sharp caps. Each of the ten bough tips is one normal group (outward/upward from the crown centre), and its sheets and leaves have winding aligned to that normal while keeping the existing triangle diagonals.
- **Measured flattening.** Reading exported vertex colour as sRGB luma: cottage `Wash` median rose from .405 to .621 and its 10th percentile from .189 to .369; `Thatch` median rose from .637 to .929. Brook willow `Pollard` narrowed from .262–.690 to .318–.386, and `WillowSprays` from .387–.813 to .504–.692. The remaining brightness range comes from named locations and local pigments rather than a baked light or continuous AO layer.
- **Optional mask evaluation.** Existing channels checked were `COLOR_0.rgb` pigment, `_PATINA` float roles (0–9) on the cottage, atlas UV0, and `COLOR_0.a`. The shared textured material reads `color.rgb`, `_PATINA`, UV and local position; it does not read vertex alpha. The willow has no UV or material and is evaluated in local position; `createWatercolorMaterial` already derives its foliage mask from green dominance (`g > b` and `g > 0.85 r`) for `TREE_WASH`. After the pass, 6,366/6,366 `WillowSprays` vertices pass that leaf test and 0/1,610 `Pollard` vertices pass it. No optional mask was added to vertex alpha or extra attributes because no shared shader consumes one; adding a consumer is a proposal.
- **Verified bounds and counts.** Both rebuilt GLBs match their pre-pilot backups in triangle count, world bounds and anchors/nodes. Cottage totals 54,404 close + 8,859 distant triangles in 4,263,920 bytes; brook willow totals 1,600 + 5,612 triangles in 300,356 bytes (293 KiB). Regenerating split normals changes vertex counts (for example `WillowSprays` 5,965 → 6,366; `Pollard` 876 → 1,610) and grows the willow GLB by 36,324 bytes without changing its triangles or silhouette. The cottage builder still exports only the GLB, matching the existing porch convention; the willow builder saves its `.blend` and GLB.
- **Review.** Compared backed-up and new assets with the real game materials at 390 × 844 Play and Sandbox in day and dusk, and in isolated unlit/day/dusk studio renders including play-size views. The day/dusk studio captures use `pilot-cottage-1` wear, the shared `willow-wash.webp` tree wash, and the same camera positions before and after. Ran `npm run check:village` and `npm run check`.

### Proposals not shipped

- Extending the same bake-free pigment and normal-group pass to the hall, bridge, market, briar, critters and other existing meshes. Those assets were not rebuilt in this pilot.
- Adding an explicit shader consumer for an optional contact/wear mask (vertex alpha, extra UV or `_PATINA` fractional data). Until then, do not store unused masks.
- Physical phone capture, thermal/frame-time profile and a real-device load test. The pilot captures use headless desktop Chrome/SwiftShader and include live wind/critter motion in the game shots.

## Carry the cottage style across the village

Use the [daylight porch](../reference/porch-game-day.png) for local construction details. Review new work beside it at the same apparent size. In a small frame the eye should find a silhouette and a destination. At arm's length it should find evidence of construction and use. Reserve the brightest warm accent for the activity. Leave quiet plaster, grass and sky around it.

| Next piece | Carry over | Give it its own story | Review in motion |
| --- | --- | --- | --- |
| Kitchen garden and market | Damped oak ends, varied timber, small repairs, restrained flower colours | Dark soil under the watering can, a tomato crop and a stocked crate | Watch one full cycle with another customer approaching. Check the path from behind the trellis. |
| Market building | Keep the rafters below the sagging cloth. Keep the awning a clear landmark. | Stitch a repaired scallop, bleach the top fold and polish the counter at the handoff | Check faces and hands stay visible under the awning at noon and dusk. |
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

Follow the same plot through [watering](../reference/garden-watering.png), [ripening](../reference/garden-ripe.png), [carrying the basket](../reference/garden-basket.png) and [restocking the stall](../reference/garden-stocked.png). These are Willow Bend review camera captures. The ripe bed uses 5,424 triangles across three meshes. The near ink pass reuses the frame and adds 2,786 triangles. The gardener, stall and props are separate. The [geometry test](../../apps/web/src/test/gardenKit.test.ts) checks the navigation footprint and allows up to 6,000 triangles before ink and 9,000 with ink. These counts do not measure frame time on a phone.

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

The [integrated day and dusk sheet](../reference/market-street.png) shows the stall, mill and stonework. The stall uses 6,752 triangles. The mill body uses 6,996 and its moving sails use 1,552. A post uses 300, a half span 236 and a gate 928. These are single-pass counts. The ink hull submits the same triangles again. A straight wall cell with a post and two spans therefore submits 1,544 triangles across six draws. Quarter turns vary the visible post faces without adding more meshes.

The [building tests](../../apps/web/src/test/villageBuildings.test.ts) check the swept rotor, stall clearance and gate passage. Keep the threshold below 0.06 and the central 0.4 units clear up to 0.74 in gate-local space. The old hanging lantern entered that volume. The raised latch now sits beside it.

### Brook wash

The [waterfront view](../reference/river-street.png) and [fishing close-up](../reference/river-float.png) use the live meadow shader. The depth colour follows the same bank coverage as the grass. Broken lines at the water's edge stay fixed in world space. Only the paper glints and current follow the simulation clock.

Each bridge stamps an oriented pool of shade into a normalized byte per terrain vertex on layout changes. The darkest stamp wins where pools overlap. The shader interpolates this weight without another texture lookup. The 193 by 193 grid uses 37,249 bytes for this attribute. Check both orientations and the empty layout in the [waterfront tests](../../apps/web/src/test/waterfront.test.ts).

### Comparing a painted kit with image-to-3D

Use the [five-subject review](../../scripts/image-to-3d/README.md) for both scenery and characters. Judge the Badger, willow trunk, river rock, market and handcart against the same porch and bend. Save the raw study, both detail levels and the comparison sheet together. Record which parts improve the view at play distance and which need rebuilding for motion, contact or seeded wear. A successful trial can contribute a single part, such as the trunk beneath a procedural crown. Keep simulation rules and anchors independent of the mesh source.

#### First comparison results

The L4 pilot used seed 42, 512 geometry and 1024 source textures. Each row compares the existing asset with the reconstruction under the review shaders. Counts exclude the ink pass. Hash prefixes identify local job folders. All five retain study status. The rock and willow trunk have since been staged in the game.

| Subject | Job | Near / far triangles | Decision |
| --- | --- | ---: | --- |
| Badger | `653b88a6` | 13,995 / 3,497 | Keep the current painted Badger. The study has a good profile, but the darker cloak loses the subtle folds and the eyes recede into the mask. Inspect the paws during a full work cycle. |
| Willow | `d0a3d0de` | 9,498 / 1,998 | Trial the knotted base and flared roots. Blend into procedural boughs below the visible saw cuts. Check the crown in wind and the footprint on a sloping bank. |
| Rock | `e5316703` | 2,394 / 498 | First choice for a focal rock. Keep its broken planes and clustered moss. Scatter smaller stones separately and check the color next to the cool brook. |
| Market | `7b6ec286` | 8,391 / 2,198 | Keep the working stall. Borrow the uneven ridge and worn plaster. Reconstruction repeats the awning at the back and fills the counter recess. |
| Handcart | `c8b26e0a` | 3,498 / 898 | Reuse the board treatment and spoke shapes. Split the wheels from the bed, align the grips and test the loaded turning radius before replacing the wheelbarrow. |

The five lossless near masters total 12.56 MB. The runtime derivatives, with unused PBR maps removed, WebP pigment and Meshopt geometry, total 3.03 MB near, 0.89 MB far and 0.40 MB tiny. The worst sampled mean RGB difference against those masters is 1.46 out of 255. File size still does not measure GPU memory or phone frame time.

`scripts/image-to-3d/out/index.html` is the local study book. Those five 512 pilot studies remain unapproved (the A100 1024 Badger is a separate approved baseline). Its catalog flags missing grips on the pilot Badger, a missing crown on the willow, a 30% deeper rock, a market without merchant, customer, counter, lamp or stock sockets, and a handcart 62% wider than the wheelbarrow. Review an individual replacement at the same camera distance and instance count as the original before expanding its use. A moving gameplay review and physical phone profile are still required.
