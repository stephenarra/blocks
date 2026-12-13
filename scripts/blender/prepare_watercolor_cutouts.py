"""
Prepares crisp transparent PNG watercolor cutouts from Nano Banana illustrations
using border-connected flood-fill alpha keying (so interior white highlights like
the duck's collar, rabbit's cottontail & fisherman's silver hair stay 100% opaque!).

Outputs to apps/web/public/textures/village/paint/:
  - fisher_cutout.png
  - duck_cutout.png    (trimmed gently at the waterline so he floats naturally on the brook)
  - rabbit_cutout.png

Run via Blender's bundled Python (zero external dependencies):
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/prepare_watercolor_cutouts.py
"""

import os
from collections import deque
import bpy
import numpy as np

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "textures", "village", "paint")
os.makedirs(OUT_DIR, exist_ok=True)

BRAIN_DIR = "/Users/stephenarra/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/6dbc9332-0f5e-4462-aecc-171ea0d40f1c"
FISHER_SRC = os.path.join(BRAIN_DIR, "beatrix_potter_fisherman_1797121212120.jpg")
WILDLIFE_SRC = os.path.join(BRAIN_DIR, "beatrix_potter_duck_and_rabbit_1797121212811.jpg")


def flood_fill_white_alpha(rgba, white_thresh=0.91, sat_thresh=0.07):
    """
    Flood-fills from image borders across near-white, low-saturation pixels to produce
    a clean alpha mask while keeping interior white highlights 100% opaque.
    """
    h, w, _ = rgba.shape
    r, g, b = rgba[:, :, 0], rgba[:, :, 1], rgba[:, :, 2]
    maxc = np.maximum(np.maximum(r, g), b)
    minc = np.minimum(np.minimum(r, g), b)
    is_bg_candidate = (minc > white_thresh) & ((maxc - minc) < sat_thresh)

    visited = np.zeros((h, w), dtype=bool)
    q = deque()

    # Seed from all 4 edges
    for x in range(w):
        for y in (0, h - 1):
            if is_bg_candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg_candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(visited, 0.0, 1.0).astype(np.float32)

    # Soft 1-pixel anti-alias + slight defringe on pixels touching transparent background
    bg_neighbor = np.zeros((h, w), dtype=bool)
    bg_neighbor[1:, :] |= visited[:-1, :]
    bg_neighbor[:-1, :] |= visited[1:, :]
    bg_neighbor[:, 1:] |= visited[:, :-1]
    bg_neighbor[:, :-1] |= visited[:, 1:]

    fringe = (~visited) & bg_neighbor & (minc > 0.78)
    alpha[fringe] = np.clip((0.95 - minc[fringe]) / 0.22, 0.15, 0.92)

    out = rgba.copy()
    out[:, :, 3] = alpha
    return out


def tight_crop_and_save(rgba, out_name, pad=10, trim_bottom_frac=0.0):
    alpha = rgba[:, :, 3]
    ys = np.where((alpha > 0.15).any(axis=1))[0]
    xs = np.where((alpha > 0.15).any(axis=0))[0]
    h, w = rgba.shape[:2]

    y0 = max(0, int(ys[0]) - pad)
    y1 = min(h, int(ys[-1]) + pad + 1)
    x0 = max(0, int(xs[0]) - pad)
    x1 = min(w, int(xs[-1]) + pad + 1)

    if trim_bottom_frac > 0.0:
        # Blender image Y=0 is bottom! Trim lower feet gently so duck sits naturally in water
        crop_h = y1 - y0
        y0 = min(y1 - 8, y0 + int(crop_h * trim_bottom_frac))

    cropped = rgba[y0:y1, x0:x1, :]
    ch, cw = cropped.shape[:2]
    out_img = bpy.data.images.new(out_name, width=cw, height=ch, alpha=True)
    out_img.pixels[:] = cropped.ravel()
    out_path = os.path.join(OUT_DIR, out_name)
    out_img.filepath_raw = out_path
    out_img.file_format = "PNG"
    out_img.save()
    print(f"Saved {out_path} ({cw}x{ch})")


def main():
    # 1. Fisherman cutout
    f_img = bpy.data.images.load(FISHER_SRC)
    fw, fh = f_img.size[0], f_img.size[1]
    f_px = np.array(f_img.pixels[:], dtype=np.float32).reshape((fh, fw, 4))
    f_keyed = flood_fill_white_alpha(f_px, white_thresh=0.91, sat_thresh=0.08)
    tight_crop_and_save(f_keyed, "fisher_cutout.png", pad=12)

    # 2. Mallard Duck (left half) & Meadow Rabbit (right half)
    w_img = bpy.data.images.load(WILDLIFE_SRC)
    ww, wh = w_img.size[0], w_img.size[1]
    w_px = np.array(w_img.pixels[:], dtype=np.float32).reshape((wh, ww, 4))
    half = ww // 2

    duck_keyed = flood_fill_white_alpha(w_px[:, :half, :], white_thresh=0.91, sat_thresh=0.08)
    # Trim bottom ~19% (webbed feet) so the mallard floats buoyantly in the brook!
    tight_crop_and_save(duck_keyed, "duck_cutout.png", pad=10, trim_bottom_frac=0.19)

    rabbit_keyed = flood_fill_white_alpha(w_px[:, half:, :], white_thresh=0.91, sat_thresh=0.08)
    tight_crop_and_save(rabbit_keyed, "rabbit_cutout.png", pad=10)


if __name__ == "__main__":
    main()
