# Building identity — silhouette-first harbor craft

Status: **approved direction** (Dec 2025). Implements the “recognizable at village zoom” goal from [VISUAL_READ_CONTRACT.md](VISUAL_READ_CONTRACT.md) and the Kasbah massing pipeline in [PLAN_PROCEDURAL_CRAFT.md](PLAN_PROCEDURAL_CRAFT.md).

**Reference sheet:** [building-identity-inspiration.jpg](reference/building-identity-inspiration.jpg) — isometric watercolor village kit (civic landmarks, trades, stilt waterfront, open forges, specialized roofs). Use it for **silhouette and roof grammar**, not literal mesh copy; live village stays grid-placed, batched, and sim-backed.

Read first: [HERO_CRAFT.md](HERO_CRAFT.md), [AUTHORING.md](AUTHORING.md), [PLAN_BUILDING_EVOLUTION.md](PLAN_BUILDING_EVOLUTION.md).

## North star

**At overview camera on the 24×24 cliffside harbor, a player can name every placed structure in under one second without HUD labels** — then, on approach, see trade-specific detail and sim-driven life (smoke, wheel turn, warm windows).

**Beauty bar (from inspiration + willow references):**

- Warm stone and timber, terracotta/slate roofs, luminous faces, ink contact lines.
- **Strong negative space:** open bays, stilts, arches, slipways — not solid boxes.
- **One hero landmark per kind** visible in grayscale silhouette.
- **Skyline rhythm:** cottages low, trades medium, chapel/inn/lighthouse/windmill/tower tall.

## Design grammar (shared rules)

### 1. Three read distances (mandatory per kind)

| Distance | Player question | Implementation |
| --- | --- | --- |
| **Far** | What is it? | Recipe massing + roof type + one **landmark** mesh on the root group (never socket-only). |
| **Mid** | What happens here? | Trade cue: wheel, vent, oven chimney, slip beam, nets, crane, steeple — always on **complete** + `tiers.roof`. |
| **Near** | Who lives here? | Registry `identityAttachment` props, charm dressing, living paint. |

Palette and props **must not** be the only difference between kinds.

### 2. Roof vocabulary (small closed set)

| Id | Use | Live modules |
| --- | --- | --- |
| `gable` | Housing, chapel, bakery (with landmark) | `mountGableRoof` / `makeGableRoof` (harbor trim in assembly) |
| `shed` | Workshop, boathouse, fisher slip | `appendTradeShedRoof` |
| `flat-cap` | Smokehouse, some docks | Low slab + vent / cap |
| `conical` | Windmill, kiln dome | `createSketchRoof` / custom beehive |
| `tower-ring` | Mill, lighthouse, tower | Cylinder + hat / lantern room |
| `hipped` | (future) lodge saltbox, market hall | New primitive when a kind adopts it |

Roof craft attaches only where the underlying mesh uses the matching primitive and orientation.

### 3. Height bands (world meters, relative to cottage eave ~0.66)

| Band | Ridge / top target | Kinds |
| --- | --- | --- |
| **Low** | 0.55–0.75 | smokehouse, kiln base, dock sheds |
| **Domestic** | 0.75–1.05 | cottage, bakery, workshop (eave line) |
| **Tall domestic** | 1.05–1.35 | lodge/longhouse, boathouse ridge beam |
| **Civic** | 1.35–1.75 | inn, chapel steeple base |
| **Landmark** | 1.75–2.40+ | windmill sails, lighthouse, tower, mill wheel axis |

`proceduralSilhouette.test.ts` and `authoringMatrix.test.ts` should assert **min height** and **aspect ratio** per kind against cottage baseline.

### 4. Landmark contract

Each kind declares in its recipe (or registry comment):

- `landmarkNodeName` — stable `THREE.Group.name` for tests and screenshots.
- `landmarkRead` — one phrase (“offset waterwheel”, “striped awning + oven stack”).
- `alwaysOn` — boolean; if true, landmark is not gated on identity attachments.

### 5. Inspiration → live inventory

| Inspiration (sheet) | Live `BuildingKind` | Status | Far landmark (target) |
| --- | --- | --- | --- |
| Small cottage | `cottage` (+ lodge/longhouse tiers) | Shared half-timber house (`halfTimberHouse.ts`) | Hero gable + chimney; tier adds jettied upper storey / longhouse width |
| Town hall / clock | `inn` | Shared half-timber house (`halfTimberHouse.ts`) | Jettied upper + **clock/bell volume** |
| Church + yard | `chapel` | Hand builder | **Steeple** + bell gable |
| Wizard tower / telescope | `tower` | Hand + `HARBOR_TOWER_RECIPE` partial | Round shaft + **cone hat** |
| Waterfront tavern / stilts | `boathouse`, `dock` | Civic recipe / dock tool | **Pilings + shed roof + ridge beam** |
| Windmill | `windmill` | Hand builder | **Sails cross** (dynamic) |
| Watermill | `mill` | Civic recipe | **Oversize side wheel** + tower |
| Shipyard frame | `workshop` | Civic recipe | **Open bay + flank lumber rack** |
| Fisher hut + nets | `boathouse` | Civic recipe | Nets as mid-read attachment |
| Blacksmith forge | `workshop` | Civic recipe | Open front + dark chimney mass |
| Bakery oven + awning | `bakery` | Recipe + `appendBakeryTradeSilhouette` | **Oven chimney + stripes** |
| Pottery kiln | `kiln` | Civic recipe | **Beehive + side stack** |
| Smoke / vent | `smokehouse` | Civic recipe | **Tall crooked vent** |
| Market row | `market` | Hand builder | Stall canopy / **horizontal fascia** |
| Lighthouse | `lighthouse` | Hand builder | **Lantern top** + taper |
| Bridge | `bridge` | Compiled crossing | Arch / rope span (not settlement box) |

**Future sim-gated kinds** (sheet only — do not add until core offers trade): granary stilts, greenhouse glass wing, apiary hives, mine headframe, weaver open shed. Scaffold with `village:author` when ecosystem needs them.

## Per-kind silhouette brief

### Housing — `cottage` (`halfTimberHouse.ts`)

- **Footprint:** hero-scale stone ground floor (~1.08×0.88); lodge adds the jettied half-timber upper storey; longhouse widens/deepens the massing and adds a second chimney.
- **Roof:** Hero sagging gable with bargeboards, rafter tails, ridge caps and gable-end plaster/timber framing.
- **Landmark:** Stone chimney on complete; lodge dormer silhouette; longhouse **width** + second chimney.
- **Inspiration:** Sheet cottage + tall merchant house → longhouse **height/width**, lodge **jetty**.

### `inn`

- **Target:** Town hall read — widest eave, upper jetty, **clock or bell cage** breaking skyline.
- **Migrate:** Shared `halfTimberHouse.ts` supplies the same jettied hero massing as `cottage`, plus the always-on `inn-clock-tower` / `inn-bell-cage`.
- **Proof:** Height > cottage + recognizable double-storey jetty in overview screenshot.

### `chapel`

- **Target:** Church sheet — stone nave + **thin steeple** + (optional) yard stones as dressing only.
- **Share:** Hill placement; bell visible above neighbors ([AUTHORING.md](AUTHORING.md) church vs chapel note).

### `workshop`

- **Target:** Blacksmith / shipyard — **negative space** open bay, shed roof on tie beams, **lumber rack** on flank.
- **Landmarks:** `workshop-lumber-rack`, `trade-shed-roof` (shipped).

### `boathouse`

- **Target:** Fisher stilt + tavern pier — pilings, low shed, **`boathouse-ridge-beam`** over water Z.
- **Mid:** Oars, net rack (attachments).

### `mill`

- **Target:** Watermill — squat tower + **`mill-waterwheel`** (large radius, offset).

### `smokehouse`

- **Target:** Low elongated body + **`smokehouse-vent-stack`** (height contrast).

### `kiln`

- **Target:** Pottery beehive + **`kiln-stack`**.

### `bakery`

- **Target:** Sheet bakery — **`appendBakeryTradeSilhouette`** (awning stripes + oven chimney); gable optional secondary.

### `windmill` / `lighthouse` / `tower`

- **Target:** Sheet windmill / wizard tower / gate — **landmark band**; sails or lantern room must clear cottage ridge by ≥0.5 m.
- **Debt:** Archive [PLAN_WORLD_POLISH.md](archive/plans/PLAN_WORLD_POLISH.md) height pass — fold into this plan.

### `market` / `bridge` / `dock`

- **Market:** Horizontal canopy or L-shaped stalls — not a cottage mesh.
- **Bridge / dock:** Span geometry is the silhouette; keep out of settlement “box” vocabulary.

## Architecture (where work lives)

```text
buildingRegistry.ts     kind, attachments, placement, upgrade, liveBuilder
proceduralRecipe.ts     HARBOR_*_RECIPE massing boxes + validation
proceduralCompose.ts    cottage / housing core
proceduralCivicCompose.ts trades + landmarks
gableRoofAssembly.ts  gable roof + harbor trim (one transform)
proceduralRoofCraft.ts  trade shed roofs
proceduralBakeryDressing.ts  shared bakery silhouette
proceduralCharm.ts      within-kind jitter only
buildings.ts            thin dispatch; shrink hand builders over time
parts.ts / stateParts.ts sockets, lifecycle
```

New kinds: **recipe + composer + registry row + silhouette test + authoring matrix row** in one change set.

## Milestones

### BI-1 — Silhouette enforcement (shipped)

| Task | Deliverable | Proof |
| --- | --- | --- |
| Roof craft alignment | `gableRoofAssembly.ts` shares roof + trim pivot | `gableRoofAssembly.test.ts` |
| Trade landmarks always on | Landmarks parented on root; not identity-gated | `proceduralSilhouette.test.ts` |
| Shed roofs anchored | Tie beams; eave Y at post tops | Studio workshop/boathouse |
| Bounds assertions | min height, max width/depth ratio per civic kind | Extended silhouette tests |

### BI-2 — Roof & massing library

| Task | Deliverable | Proof |
| --- | --- | --- |
| `RoofPrimitiveId` in recipe style | Typed roof per recipe | `proceduralRecipe.test.ts` |
| Housing tier massing | Lodge/longhouse **distinct aspect** in recipe deltas | `buildingRegistry.test.ts` tier meshes |
| No default civic gable core | Trades never call cottage core recipe | Code review + grep |

### BI-3 — Landmark skyline (shipped)

| Task | Deliverable | Proof |
| --- | --- | --- |
| Inn bell/clock volume | `inn-clock-tower` + `inn-bell-cage` on the shared `halfTimberHouse` builder | `buildingIdentitySkyline.test.ts` |
| Chapel steeple height | `chapel-steeple` on `buildChapel` | `buildingIdentitySkyline.test.ts` |
| Windmill / lighthouse / tower | `windmill-sails`, `lighthouse-lantern`, `tower-hat` | Height + landmark tests |
| Market fascia | `market-canopy` (wide > deep) | `buildingIdentitySkyline.test.ts` |

### BI-4 — Beauty & motion (ties to procedural M4)

| Task | Deliverable | Proof |
| --- | --- | --- |
| Ink → wash reveal | Lifecycle `building → complete` | [PLAN_PROCEDURAL_CRAFT.md](PLAN_PROCEDURAL_CRAFT.md) M4 |
| Dynamic trade reads | Wheel, smoke, sway | `userData.dynamic`; sim observation optional |
| Hero Studio coverage | Procedural kinds in studio dropdown | `studioProceduralBuilding.test.ts` |
| Reference grid | PNG matrix all kinds, day/dusk, overview | `.village-proof/` screenshot script |

### BI-5 — Authoring velocity

| Task | Deliverable | Proof |
| --- | --- | --- |
| `village:author` scaffold | Recipe file + registry stub | [PLAN_PROCEDURAL_CRAFT.md](PLAN_PROCEDURAL_CRAFT.md) M3 |
| VISUAL_READ_CONTRACT row | `structureKind` secondary flourishes updated | `visualContract.test.ts` |

### BI-6 — Expansion (sim-first)

Add sheet kinds only when `ECOSYSTEM.md` offers a trade. Each new kind ships **BI-1 proof pack** before merge.

## Verification protocol

1. **Hermetic:** `npm run check:village` (silhouette + authoring matrix + registry builders).
2. **Headless:** `npm run village -- inspect --seed 42 --json` (placements unchanged).
3. **Visual:** `npm run village -- screenshot` with `hud=0` — overview + one close-up per changed kind.
4. **Studio:** `/village?studio=<kind>&dusk=1` — compare to [building-identity-inspiration.jpg](reference/building-identity-inspiration.jpg) grayscale thumbnail.
5. **Perf:** `npm run village:perf` — no new draw-call regression.

## Explicit non-goals

- Cloning the sheet 1:1 (no graveyard sim requirement for chapel yard, etc.).
- GLB-first live LOD for every kind.
- Identity that only exists in Hero Studio.
- New kinds without ecosystem / placement rules in core.

## Doc links

| Asset | Path |
| --- | --- |
| Inspiration sheet | [reference/building-identity-inspiration.jpg](reference/building-identity-inspiration.jpg) |
| Willow silhouette review | [reference/willow-silhouette-review.png](reference/willow-silhouette-review.png) |
| Cottage variants | [reference/cottage-variants.png](reference/cottage-variants.png) |
| Procedural pipeline | [PLAN_PROCEDURAL_CRAFT.md](PLAN_PROCEDURAL_CRAFT.md) |