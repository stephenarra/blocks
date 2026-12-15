"""
Local Apple Silicon (M1/M2/M3/M4) Image-to-3D Runner using Tencent Hunyuan3D-2mini ($0, unlimited).

Produces crisp 2025 DiT sculpted meshes locally on Apple Silicon without CUDA,
ready for 360° Front+Rear Beatrix Potter watercolor projection + Blender Armature rigging.

Usage:
  ~/tools/Hunyuan3D-2/.venv/bin/python scripts/image-to-3d/run_hunyuan3d_local.py \
    scripts/image-to-3d/critters/badger_apose.jpg \
    scripts/image-to-3d/critters/badger_hunyuan.glb
"""

import os
import sys
import types
import numpy as np
import torch
from PIL import Image
from scipy import ndimage

HY_DIR = os.path.expanduser("~/tools/Hunyuan3D-2")
sys.path.insert(0, HY_DIR)
for _unused in ("pymeshlab", "rembg"):
    if _unused not in sys.modules:
        sys.modules[_unused] = types.ModuleType(_unused)
sys.modules["pymeshlab"].MeshSet = object
sys.modules["pymeshlab"].Mesh = object

from hy3dgen.shapegen.pipelines import Hunyuan3DDiTFlowMatchingPipeline  # noqa: E402


def remove_white_bg(img: Image.Image, threshold: int = 240) -> Image.Image:
    rgb = np.array(img.convert("RGB"))
    is_white = (
        (rgb[:, :, 0] >= threshold)
        & (rgb[:, :, 1] >= threshold)
        & (rgb[:, :, 2] >= threshold)
    )
    labeled, _ = ndimage.label(is_white)
    border_labels = set(
        np.concatenate([labeled[0, :], labeled[-1, :], labeled[:, 0], labeled[:, -1]])
    )
    border_labels.discard(0)
    bg_mask = np.isin(labeled, list(border_labels))
    alpha = (~bg_mask).astype(np.float32) * 255.0
    alpha = np.clip(ndimage.gaussian_filter(alpha, sigma=0.5), 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, alpha]), mode="RGBA")


def main():
    if len(sys.argv) < 3:
        print("Usage: run_hunyuan3d_local.py <input_image> <output_glb> [steps]")
        sys.exit(1)

    in_path = sys.argv[1]
    out_path = sys.argv[2]
    steps = int(sys.argv[3]) if len(sys.argv) > 3 else 25

    torch.set_num_threads(8)
    # macOS 14 Metal rejects strided MPS linear (`arrayViewWithShape:strides:`),
    # which Hunyuan's attention hits immediately. CPU is the stable path here.
    device = "cpu"
    print(f"[Hunyuan3D-2mini] Device: {device} | Input: {in_path} | Steps: {steps}", flush=True)

    rgba = remove_white_bg(Image.open(in_path))

    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        "tencent/Hunyuan3D-2mini",
        subfolder="hunyuan3d-dit-v2-mini",
        use_safetensors=True,
        device=device,
        dtype=torch.float32,
    )

    mesh = pipe(
        image=rgba,
        num_inference_steps=steps,
        octree_resolution=256,
        num_chunks=8000,
        generator=torch.manual_seed(42),
        output_type="trimesh",
    )[0]

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    mesh.export(out_path)
    print(
        f"[Hunyuan3D-2mini] Saved {out_path} "
        f"({len(mesh.vertices)} verts, {len(mesh.faces)} faces, "
        f"{os.path.getsize(out_path) / 1024:.1f} KB)"
    )


if __name__ == "__main__":
    main()
