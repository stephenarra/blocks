"""
Local Apple Silicon (M1/M2/M3/M4) Image-to-3D Runner using TripoSR ($0, unlimited).

Usage:
  PYTORCH_ENABLE_MPS_FALLBACK=1 ~/tools/TripoSR/.venv/bin/python \
    scripts/image-to-3d/run_triposr_local.py \
    scripts/image-to-3d/critters/badger_apose.jpg \
    scripts/image-to-3d/critters/badger_triposr.glb
"""

import os
import sys
import types
import numpy as np
import torch
import mcubes
from PIL import Image
from scipy import ndimage

# Add cloned TripoSR repo to path
TRIPOSR_DIR = os.path.expanduser("~/tools/TripoSR")
sys.path.insert(0, TRIPOSR_DIR)

# Provide a lightweight PyMCubes shim for `torchmcubes` (avoids C++/CUDA build on macOS)
torchmcubes_shim = types.ModuleType("torchmcubes")


def _marching_cubes(vol, thresh):
    if isinstance(vol, torch.Tensor):
        vol_np = vol.detach().cpu().numpy()
    else:
        vol_np = np.asarray(vol)
    verts, faces = mcubes.marching_cubes(vol_np, float(thresh))
    return (
        torch.from_numpy(verts.astype(np.float32)),
        torch.from_numpy(faces.astype(np.int64)),
    )


torchmcubes_shim.marching_cubes = _marching_cubes
sys.modules["torchmcubes"] = torchmcubes_shim
sys.modules["rembg"] = types.ModuleType("rembg")

from tsr.system import TSR  # noqa: E402
from tsr.utils import resize_foreground  # noqa: E402


def remove_white_bg(img: Image.Image, threshold: int = 242) -> Image.Image:
    """Clean border flood-fill white background removal (preserves white fur inside character!)."""
    rgb = np.array(img.convert("RGB"))
    # Candidate background pixels: very bright and near-neutral white
    is_white = (
        (rgb[:, :, 0] >= threshold)
        & (rgb[:, :, 1] >= threshold)
        & (rgb[:, :, 2] >= threshold)
    )
    # Connected-component label of white pixels; only remove components touching image border!
    labeled, _ = ndimage.label(is_white)
    border_labels = set(
        np.concatenate([
            labeled[0, :],
            labeled[-1, :],
            labeled[:, 0],
            labeled[:, -1],
        ])
    )
    border_labels.discard(0)
    bg_mask = np.isin(labeled, list(border_labels))
    # Dilate 1px into anti-aliased fringe and soften alpha
    fg_mask = ~bg_mask
    alpha = (fg_mask.astype(np.float32) * 255.0)
    alpha = ndimage.gaussian_filter(alpha, sigma=0.6)
    alpha = np.clip(alpha, 0, 255).astype(np.uint8)
    rgba = np.dstack([rgb, alpha])
    return Image.fromarray(rgba, mode="RGBA")


def main():
    if len(sys.argv) < 3:
        print("Usage: run_triposr_local.py <input_image> <output_glb> [mc_resolution]")
        sys.exit(1)

    in_path = sys.argv[1]
    out_path = sys.argv[2]
    mc_res = int(sys.argv[3]) if len(sys.argv) > 3 else 256

    device = "cpu"
    torch.set_num_threads(8)
    print(f"[TripoSR] Device: {device} | Input: {in_path} | MC res: {mc_res}")

    raw = Image.open(in_path)
    rgba = remove_white_bg(raw)
    centered = resize_foreground(rgba, ratio=0.85)
    # Composite onto TripoSR's expected neutral 0.5 grey background
    arr = np.array(centered).astype(np.float32) / 255.0
    arr = arr[:, :, :3] * arr[:, :, 3:4] + (1.0 - arr[:, :, 3:4]) * 0.5
    inp = Image.fromarray((arr * 255.0).astype(np.uint8))

    model = TSR.from_pretrained(
        "stabilityai/TripoSR",
        config_name="config.yaml",
        weight_name="model.ckpt",
    )
    model.renderer.set_chunk_size(8192)
    model.to(device)

    with torch.no_grad():
        scene_codes = model([inp], device=device)
        meshes = model.extract_mesh(
            scene_codes,
            has_vertex_color=True,
            resolution=mc_res,
        )

    mesh = meshes[0]
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    mesh.export(out_path)
    print(
        f"[TripoSR] Saved {out_path} "
        f"({len(mesh.vertices)} verts, {len(mesh.faces)} faces, "
        f"{os.path.getsize(out_path) / 1024:.1f} KB)"
    )


if __name__ == "__main__":
    main()
