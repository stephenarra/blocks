# Image-to-3D Beatrix Potter Hero Assets

Drop any Image-to-3D `.glb` generated from these Nano Banana inputs (via Tripo3D, Meshy, Rodin, or Hunyuan3D) into:

```text
apps/web/public/models/village/hero/<slot>.glb
```

Supported slots:
- `cottage.glb`
- `fisher.glb`
- `duck.glb`
- `rabbit.glb`
- `bridge.glb`
- `boulder.glb`

Then add the slot name to `apps/web/public/models/village/hero/manifest.json`, e.g.:

```json
{
  "available": ["cottage", "fisher", "duck", "rabbit"]
}
```

`VillageModelKit.tsx` (`useHeroGLB`) will automatically center X/Z, ground the bottom to `y = 0`, scale to the exact scene height, apply the unified `createTexturedWatercolorMaterial` (cold-press paper grain + sunlit/dusk glaze + sepia rim graze), and attach delicate sepia ink silhouette hulls.
