# Village workflow

Village lives on `/village` as one local sandbox scene rendered by [VillageSandbox.tsx](../../apps/web/src/village-engine/VillageSandbox.tsx) and the Three.js controller in [scene.ts](../../apps/web/src/village-engine/scene.ts).

Before editing:

1. Read [VILLAGE.md](../VILLAGE.md) for the current controls, tools, simulation and storage contract.
2. Read [HERO_CRAFT.md](HERO_CRAFT.md) before touching buildings, props, critters or `/village?studio=<id>`.
3. Read the relevant plan in [PLAN_WORLD_POLISH.md](PLAN_WORLD_POLISH.md) or [PLAN_HERO_CHARACTER.md](PLAN_HERO_CHARACTER.md) when working in those areas.
4. Check [NEXT.md](NEXT.md) for current status and known debt.

## Boundaries

- `/village` is one local sandbox. Shared rooms and public village visits are not implemented; `/village/<roomId>` redirects to `/village`.
- `apps/web/src/village-engine/` owns the renderer, tools, camera, life and local storage. `packages/core/src/village/` owns deterministic simulation and rules (`worldSim.ts`, `personalities.ts`, etc.).
- Keep simulation outcomes in core and rendering/input/disposal in `village-engine`.
- The retired `apps/web/src/components/village/` renderer and storybook docs are archived under [archive/legacy-storybook](archive/legacy-storybook/). Do not recreate them.
- Never ship per-frame allocations in render/update loops; every scene subsystem must expose and call `dispose()`.
- Persistence uses `localStorage` key `blocks.village.v1` through [storage.ts](../../apps/web/src/village-engine/storage.ts).

## Verification

Run `npm run check:village` for the targeted village loop:

```bash
npm run check:village
```

It builds `@blocks/core`, runs core village tests, typechecks the web app, and runs the `village-engine` tests plus village asset budget tests. Run the full `npm run check` before finishing.
