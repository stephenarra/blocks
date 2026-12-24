# Track 2 Plan — Hero Woodland Critter Craft Loop (`/village?studio=rabbit`)

> **Archived.** Shipped delegate brief; live Studio assets are in `studio.ts` and [HERO_CRAFT.md](../../HERO_CRAFT.md).

> **Audience**: An orchestrating AI agent. **You** own the character design, proportions, watercolor palette, animation feel, and visual critique. Delegate implementation passes to `opencode/opencode-go/deepseek-v4.1-flash` as your implementation runner (see **Orchestration Protocol** below).
>
> **Reference Implementation**: Follow the exact craft bar, shared kit, and studio iteration process established in [HERO_CRAFT.md](../../docs/village/HERO_CRAFT.md) and [heroCottage.ts](../../apps/web/src/village-engine/heroCottage.ts).

---

## Orchestration Protocol (`opencode/opencode-go/deepseek-v4.1-flash`)

1. Call `orchestrator_capabilities` once at the start of your thread before your first `delegate_task`.
2. Delegate implementation tasks using:
   - `target: { providerInstanceId: "opencode", model: "opencode-go/deepseek-v4.1-flash" }`
   - `mode: "async"`
   - Never poll running delegates; end your turn and let completion wake you.
3. **You are the Art Director**: write concrete geometric proportions, color hexes, joint hierarchies, and animation curves in every brief. After each pass, open `/village?studio=rabbit`, take a close-up screenshot, critique it side-by-side against the Beatrix Potter coastal village reference, and loop (v1 -> v2 -> v3) until it genuinely looks hand-drawn and storybook-ready.

---

## Visual North Star (Beatrix Potter Storybook Critter — NOT Blocky!)

Model the first Hero Critter (**Rabbit Villager**, inspired by the rabbits carrying carrot baskets in the master illustration):
- **Proportions**: Soft, organic, pear-shaped storybook silhouette (~`0.56` units tall in world scale, viewed up close in Studio):
  - Tapered rounded head with soft cheeks, twitchy pink-ochre nose, dark ink bead eyes, and **two long expressive sculpted ears** (with warm cream inner ear wash, one ear slightly cocked/bent).
  - Rounded torso dressed in a **tailored linen tunic / waistcoat** (muted slate-blue or sage-green), **cream apron or tied neckerchief**, and soft cuffed sleeves — zero boxy rectangles!
  - Fluffy cotton-puff tail peeking out the back.
  - Softly rounded legs & small leather boots / paws.
- **Material & Linework**:
  - Use `createWashMaterial` from [paint.ts](../../apps/web/src/village-engine/paint.ts) with warm sunlit multiply tints (warm oatmeal-taupe fur `#d8c6ae`, cream belly/cheeks `#f5ecdc`, dusty slate-blue waistcoat `#7f96a8`, warm terracotta-ochre scarf `#c97854`, woven wicker `#c7a26c`).
  - Apply subtle `wobbleGeometry` and crisp dip-pen `createInkEdges` (`#2a1f18`) along clothing hems, ears, hat/collar, and held props so the character reads like ink-and-watercolor illustration, not smooth plastic CG.

---

## Articulated Rig & Held Props (`heroCritter.ts`)

Create `apps/web/src/village-engine/heroCritter.ts` exporting:
```ts
export type CritterAnimState = "idle" | "walk" | "carry" | "chat" | "celebrate";
export type CritterPropKind = "none" | "basket" | "lantern" | "timber";

export interface HeroCritterInstance {
  group: THREE.Group;
  setAnim(state: CritterAnimState): void;
  setProp(prop: CritterPropKind): void;
  update(elapsed: number, dt: number, duskFactor: number): void;
  dispose(): void;
}
export function createHeroCritter(
  species: "rabbit" | "badger" | "hedgehog" | "otter",
  seed?: number,
  options?: { kit?: VillageMaterialKit; includeBase?: boolean },
): HeroCritterInstance;
```

### Joint Hierarchy (clean pivot points for expressive animation)
- `root` -> `hips` (vertical bounce & sway)
  - `torso` (breathing scale + forward lean when walking)
    - `headPivot` -> `head` (nod, look-around) -> `leftEarPivot`, `rightEarPivot` (independent ear twitch & bounce!)
    - `leftShoulderPivot` -> `leftArm` -> `leftHandAnchor`
    - `rightShoulderPivot` -> `rightArm` -> `rightHandAnchor`
    - `coatTail` / `apron` (subtle secondary sway)
    - `tail` (subtle wiggle)
  - `leftHipPivot` -> `leftLeg`
  - `rightHipPivot` -> `rightLeg`

### Held Props (mounted on `rightHandAnchor` / two-handed `carryAnchor`)
- **`basket`**: Woven wicker basket brimming with 3–4 tiny orange carrots & leafy sage greens (matching the reference illustration!).
- **`lantern`**: Warm brass-and-iron handheld lantern with glowing honey glass (brightens at dusk).
- **`timber`**: Two small bound oak planks carried over the shoulder.

### Animation Set (Zero per-frame allocations)
- **`idle`**: Gentle breathing torso rise, occasional asymmetric ear twitch, subtle head look-around.
- **`walk`**: Bouncy storybook stride (hips bob at `2×` stride frequency, opposite arm/leg swing, slight torso lean, ears bounce with a slight phase lag!).
- **`carry`**: Both arms curved forward holding the wicker basket (or right arm holding the lantern up) with steadier torso and purposeful stride.
- **`chat`**: Warm conversational head-nods, expressive arm gesture, happy ear perk.
- **`celebrate`**: Joyful little hop with both arms raised and ears perked.

---

## Studio Inspection Loop & Scaling

1. **Register in Hero Studio** ([studio.ts](../../apps/web/src/village-engine/studio.ts) & [VillageSandbox.tsx](../../apps/web/src/village-engine/VillageSandbox.tsx)):
   - Add `"rabbit"` to `STUDIO_ASSETS` with close-up camera framing (`cameraPos: [1.35, 0.92, 1.55]`, `target: [0, 0.34, 0]`).
   - Add a Studio animation/prop switcher when inspecting a critter (`Idle | Walk | Carry | Chat` + `Basket | Lantern | None`).
2. **Visual Iteration Loop (v1 -> v2 -> v3)**:
   - Inspect `/village?studio=rabbit` via browser preview screenshots.
   - Critique silhouette, ear/snout charm, clothing folds, basket detail, ink weight, and value key against the reference image.
   - Iterate with `opencode/opencode-go/deepseek-v4.1-flash` until the Rabbit Villager looks straight out of the illustration.
3. **Scale & Wire into `/village`**:
   - Once the Rabbit passes visual review, generalize species head/ear/tail/outfit presets for **Badger**, **Hedgehog**, and **Otter** using the same rig and shared `VillageMaterialKit`.
   - Wire live critter rigs (`critters.ts` / `scene.ts`, with observation projection in `view.ts`) to mount `createHeroCritter` so live village critters carry baskets, lanterns, and timber with full animations.

---

## Verification
- `npx oxlint apps/web/src/village-engine/` — 0 warnings, 0 errors
- `npx vitest run apps/web/src/village-engine/__tests__/` — all tests passing
- `npm --workspace=web run typecheck` — 0 errors
- Visual verification in `/village?studio=rabbit` across `Idle`, `Walk`, `Carry` (with basket), and `Dusk` (with lantern).
