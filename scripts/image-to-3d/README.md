# Village image-to-3D review

Use the [island art direction](../../docs/village/art-pipeline.md) for every asset. Start from one isolated illustration, compare the reconstruction with the existing kit in the same watercolor renderer, then decide which parts to keep. Use the whole island for approval and the porch for close construction details. A generated mesh is a candidate for a shape or a painted surface. It has no knowledge of our paths, animation pivots or wear history.

## Five comparisons

| Subject | Look for | Keep under game control |
| --- | --- | --- |
| Badger | Legible eyes, cloth folds and believable paws from behind as well as in front | Walk and work clips, grip points, role props |
| Willow trunk | Knotted bark and branching roots grounded at the bank | Separate swaying crown, clearance above the path |
| Rock | A broken silhouette, quiet pale planes and moss in damp cracks | Bank contact, neighbouring pebbles, variation across repeated instances |
| Market | Weight in the roof, uneven posts, patched hem, clear recess behind the counter | Stock, lamp, standing spots and customer access |
| Handcart | Mortises, worn handles and readable spokes | Separate wheel pivot, cargo, hand contact and ground clearance |

The current carter uses a wheelbarrow. A two-wheel cart study would need a different rig. A fused reconstruction can still be useful as a guide for rebuilding the bed. Keep a kit whenever its shape reads as well at play distance. Never replace an interactive part with a fixed painted detail.

## Generate from the repository root

Use the project Node installation with dependencies installed, Python 3.10+ for the driver and a signed-in `google-colab-cli` environment. Set `COLAB` to the CLI executable if it is outside PATH and `~/tools/colab-cli/bin`. Set `HF_TOKEN_FILE` to a private read-token file, or supply `HF_TOKEN` through the environment or root `.env.local`. The token needs access to [DINOv3](https://huggingface.co/facebook/dinov3-vitl16-pretrain-lvd1689m).

```bash
scripts/colab/run_batch.sh --batch pilot --dry-run
python3 -B scripts/colab/test_batch.py
scripts/colab/run_batch.sh --only badger
# After inspecting the first result, reuse the cached Badger and generate the rest.
scripts/colab/run_batch.sh --batch pilot
```

### Kick off the A100 batch

Use this single entry point for the 1024-quality `a100` batch. It can be run from any directory, refuses to start while another Colab session is active, and makes exactly one allocation attempt. It never retries or polls on its own; if Colab returns HTTP 503, wait before running it again.

```bash
scripts/colab/run_a100.sh            # one A100 attempt: scripts/image-to-3d/batch.json batches.a100
scripts/colab/run_a100.sh --dry-run  # print cached/generate per asset, request no GPU
scripts/colab/run_a100.sh --only rabbit stump
scripts/colab/run_a100.sh --batch a100_pending
```

The default `a100` batch is `rabbit`, `hedgehog`, `otter`, `badger`, `stump`, `rock_b`, `watering_can`, `carrot_basket` and `terracotta_pots`. `a100_pending` holds assets whose clean input illustrations are not ready yet. Wild duck and wild rabbit were dropped from the pipeline: woodland critters are the primary characters, so unclothed wildlife stays procedural. The legacy root `duck.png` and `rabbit.png` files are not referenced by `batch.json`. The script requires a signed-in `colab` CLI (set `COLAB` if needed), Node with `sharp`, and `HF_TOKEN` / `HF_TOKEN_FILE` / `HF_TOKEN=` in root `.env.local` with DINOv3 access. If no token is found in a terminal, the script prompts for it with hidden input and saves it to the owner-only, gitignored `.env.local`. A 503 allocation failure allocates no GPU and spends no units; a successful allocation consumes units during setup and inference. Rerun the same command after an interruption to skip validated cache entries. After a hard kill or timeout, check `colab sessions` and stop only the matching `village-*` session.

The default batch is `animals`. Select individual rows with `--only willow rock`. Add a unique lowercase name, relative image path, raw face target, three decreasing LOD triangle targets, rig flag, pigment profile, required anchors and optional destination in [batch.json](batch.json). Add the name to the desired batch. Use a plain background and a front A-pose for walking characters. Leave props and movable pieces out of the image. The driver checks image decoding. Check isolation and composition by eye.

Dry runs need no credentials. Real runs check DINOv3 weight access before requesting a session. `--tier 1024` tries A100, then H100. `--tier 512` tries L4, then G4. `COLAB_GPU` pins one card and must agree with the tier. A100 and H100 use 1024 geometry and a 2048 texture. L4 uses 512 and a 1024 texture. Compare like tiers. Each run consumes Colab units during setup and inference. No paid API fallback runs automatically. A refused accelerator can fall through to the next card. A timeout or a failed job stops there.

Each validated download lands immediately in `scripts/image-to-3d/out/<name>/<hash>/raw.glb` alongside `raw.json`. Rerun the same command after interruption. The key is the image bytes, seed, tier, raw face target, `generate_village.py`, and the pinned TRELLIS source. Installer changes do not invalidate a finished mesh. Compiled CUDA wheels are cached separately under `scripts/image-to-3d/out/.wheels/<gpu>/` and restored on the next session. One inference process loads the weights once and serves the rest of the batch. An invalid or truncated file is regenerated. The driver stops its own session on normal exit and exceptions, and appends the elapsed time to `out/runs.jsonl`. After a hard kill, allocation timeout or disconnect, check `colab sessions` and stop only the matching session with `colab stop -s <name>`.

## Finish and compare locally

Use Blender 5.3 and Chrome. To rebuild the complete 512 pilot from validated downloads, run the following from the repository root. This command never starts Colab. The GPU setting selects the cache tier.

```bash
COLAB_GPU=L4 scripts/colab/run_batch.sh --batch pilot --review-only
```

For a single study, pass the directory printed by the driver, excluding the final `raw.glb`. Set `BLENDER` or `CHROME_CHANNEL` to override local defaults.

```bash
scripts/image-to-3d/review.sh "scripts/image-to-3d/out/badger/<hash>"
```

Replace `<hash>` with the actual directory name. The five pilot subjects have built-in baselines. For another subject supply a textured or vertex-painted baseline GLB as the second argument. Set `yaw` in the manifest to rotate both the raw comparison and Blender exports. Use `YAW=180` for a one-off correction. Use `singleSurface` only for a single solid like the rock. It discards disconnected pieces. Check the result before approving orientation.

Finish, pack, render and character motion are separate caches. A shader edit reruns the sheets. A packer edit does not call Blender. A Blender edit does not start a GPU.

The [Blender pass](../blender/finish_village_asset.py) joins static pieces, grounds the mesh and builds near, far and tiny masters. The near pass retains the painted UVs and materials. Far and tiny rebuild the silhouette and project unlit source color onto a smaller atlas. Inspect narrow gaps, spoke holes and fabric edges for bridging or stray color. Rigged rows use measured bind-pose landmarks. Static rows use surface contacts and explicit interaction locations. See the [anatomy and motion review](../../docs/village/art-pipeline.md#anatomy-and-motion-review). Rows may set `targetHeight` in metres; otherwise rigged critters normalize to `0.76` and props to `1.0`. Inspect the Idle, Walk and Work clips and the candidate’s motion study. Compare `motion.webp`, the [facial close-up](../../docs/village/art-pipeline.md#facial-acting) in `faces.webp`, `acting.json` and `contacts.json` against the [acting beats](../../docs/village/art-pipeline.md#directing-a-performance). A broken bind requires repair. The legacy TripoSR bake repaints the mesh and is unsuitable here. `finish.json` records yaw, Blender version, target height, triangle budgets, actual counts, clips, anchors and file sizes.

The [packer](../blender/pack-village.ts) writes `near.runtime.glb`, `far.runtime.glb` and `tiny.runtime.glb`. It drops metallic, roughness, normal, occlusion and emissive maps, encodes the pigment as WebP, and compresses geometry with Meshopt. Masters stay lossless. The five pilot near files fell from 12.56 MB to 3.03 MB. Far fell from 2.66 MB to 0.89 MB. Tiny fell from 0.89 MB to 0.40 MB. The worst sampled mean RGB error against the matching master was 1.46 out of 255.

The [review renderer](../blender/render-review.ts) uses the same textured watercolor and skinned ink shaders as a live GLB critter. `review.png` shows the baseline, the raw mesh and the three runtime levels. Columns cover eight orbit angles plus dusk. Rigged rows sample walking and working. The camera frames the game-scale baseline (or the near runtime when no baseline exists); baseline and runtime rows render at their authored world size, while only the raw row is fit to the reference height for silhouette comparison. That keeps footprint drift against the baseline visible. `porch.png` places the near finish beside the cottage in daylight, dusk and wet weather, with three seeded wear variants across the row. These sheets still cannot verify a doorway clearance or a phone frame time.

## Promotion is a separate decision

A full `--review-only` batch writes `scripts/image-to-3d/out/catalog.json` and `out/index.html`. Approval requires a matching decision whose `status` is `approved` and whose `build` equals the current pack stamp, plus every required anchor and a footprint within 15% of the baseline in width and depth. Missing grips, a repeated awning, or a cart that is 62% too wide stay studies. Record the job hash, chosen parts, yaw, LOD counts, packed bytes and the decision in [decisions.json](decisions.json). An approved asset becomes the baseline for future reviews: promote its `near.runtime.glb` to `gamePath` for live hero slots, or copy it into `scripts/image-to-3d/baselines/<name>.glb` for library studies, and point the row's `baseline` at that path.

Check day and dusk beside the cottage, a full orbit, repeated placements and a real interaction. On the same phone and route compare first load, steady frame times, draw calls, triangles including ink, and memory. Keep the procedural fallback until the candidate earns its cost.

Nothing here publishes assets. `gamePath` is a proposed destination. Wildlife uses the textured hero path and also needs its slot enabled in `hero/manifest.json`. Verify a live consumer exists. The pilot environment rows have no destination. Rebuild named sockets, separate animated parts and connect seeded wear before integrating them. Live GLB critters and the review sheets share `importedPaint`. Procedural villagers still use the vertex-color kit.

## What the Colab machine actually installs

`scripts/colab/bootstrap.sh` then `finish_setup.sh` set up the session:

- Miniconda and a `trellis2` env with PyTorch 2.6 / CUDA 12.4, from TRELLIS.2's `setup.sh --new-env --basic`.
- `xformers` instead of building `flash-attn` from source. Attention is selected with `ATTN_BACKEND=xformers`.
- A CUDA 12.4 `nvcc` plus `cuda-cudart-dev` headers in that env. `CUDA_HOME` is the env prefix, where those headers live.
- NVIDIA include directories from the pip CUDA packages on `CPATH`, because PyTorch's headers include `cusparse.h` from there.
- `libcudart.so` pointed at the pip CUDA 12.4 library. The conda name `libcudart.so.12.4.127` does not exist, and the link fails without this.
- `nvdiffrast`, `cumesh`, `o-voxel`, and `flexgemm`. GLB export skips the environment-light preview extension.
- Transformers 4.57.3 and public BiRefNet weights for background removal. TRELLIS defaults to separately gated RMBG-2.0. The read token is scoped to the DINOv3 download.

Do not pass `--flash-attn` to `setup.sh` on this runtime.
