"""
Deterministic portrait pigment refinement for the Rabbit villager hero.

The baseline `sources/rabbit-base.glb` is the approved A100 1024 mesh. This pass keeps
its geometry, UV layout, skin weights, skeleton, bearings, actions, materials
and texture dimensions untouched, and repaints only the 1024 px pigment atlas
using bind-space millimetres and a fixed deterministic wash. The art source is
docs/art-direction/portraits/rabbit.webp (tawny fur, warm cream muzzle/bib,
dusty rose inner ears, washed slate-blue waistcoat, ivory shirt, umber
trousers, dark little nose) together with the village material palette.

The baked image-to-3D seams, speckle and directional grey patches are replaced
with flat watercolor pigment, gentle pooled strokes and selective accents. No
continuous ambient occlusion or sun is baked into the texture; the runtime
light bands still own illumination. Facial features (walnut eyes and glint,
nose, whiskers, bib, waistcoat buttons) are drawn in bind space by
apps/web/src/components/village/critters/critterFace.ts so they stay crisp at
portrait scale.

Run from the repository root with Blender 5.3+:

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
    -P scripts/blender/refine_rabbit_portrait.py

Optional positional arguments after `--`: [source.glb] [destination.glb].
The default destination is apps/web/public/models/village/rabbit_villager_hero.glb.
The existing GLB is re-packed with glTF-Transform + Meshopt/WebP so the binary
layout stays byte-stable apart from the new pigment image.
"""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
# Preserve the original atlas as the pigment classifier. Never feed a
# repainted runtime export back into the next refinement.
DEFAULT_SOURCE = ROOT / "scripts" / "blender" / "sources" / "rabbit-base.glb"
DEFAULT_DEST = ROOT / "apps" / "web" / "public" / "models" / "village" / "rabbit_villager_hero.glb"

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
SOURCE = Path(args[0]).resolve() if len(args) > 0 else DEFAULT_SOURCE
DEST = Path(args[1]).resolve() if len(args) > 1 else DEFAULT_DEST
if not SOURCE.exists():
    raise FileNotFoundError(f"Baseline rabbit GLB not found: {SOURCE}")

ATLAS_SIZE = 1024
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(SOURCE))
mesh_obj = bpy.data.objects["Critter_Mesh"]
mesh = mesh_obj.data
image = bpy.data.images["Image_0"]
width, height = image.size
if (width, height) != (ATLAS_SIZE, ATLAS_SIZE):
    raise ValueError(f"Expected a {ATLAS_SIZE}px rabbit atlas, found {width}x{height}")

original = np.array(image.pixels[:], dtype=np.float32).reshape(height, width, 4)[..., :3]
co = np.array([vertex.co[:] for vertex in mesh.vertices], dtype=np.float32)
# glTF bind space in millimetres: X right, Y up, Z forward.
bind_mm = np.stack([co[:, 0] * 1000.0, co[:, 2] * 1000.0, -co[:, 1] * 1000.0], axis=1)
uvs = np.array([loop.uv[:] for loop in mesh.uv_layers[0].data], dtype=np.float32)

# Rasterize every UV triangle into bind-space positions and face normals.
pos_map = np.full((ATLAS_SIZE, ATLAS_SIZE, 3), np.nan, dtype=np.float32)
norm_map = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float32)
covered = np.zeros((ATLAS_SIZE, ATLAS_SIZE), dtype=bool)

for polygon in mesh.polygons:
    loop_indices = polygon.loop_indices
    vertex_ids = [mesh.loops[li].vertex_index for li in loop_indices]
    tri_uv = [uvs[li] for li in loop_indices]
    tri_pos = [bind_mm[vi] for vi in vertex_ids]
    xs = np.array([u[0] * ATLAS_SIZE for u in tri_uv], dtype=np.float32)
    ys = np.array([u[1] * ATLAS_SIZE for u in tri_uv], dtype=np.float32)
    min_x = max(0, int(np.floor(xs.min())))
    max_x = min(ATLAS_SIZE - 1, int(np.ceil(xs.max())))
    min_y = max(0, int(np.floor(ys.min())))
    max_y = min(ATLAS_SIZE - 1, int(np.ceil(ys.max())))
    if max_x < min_x or max_y < min_y:
        continue
    x0, x1, x2 = xs
    y0, y1, y2 = ys
    den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    if abs(den) < 1e-9:
        continue
    grid_x, grid_y = np.meshgrid(
        np.arange(min_x, max_x + 1) + 0.5,
        np.arange(min_y, max_y + 1) + 0.5,
    )
    a = ((y1 - y2) * (grid_x - x2) + (x2 - x1) * (grid_y - y2)) / den
    b = ((y2 - y0) * (grid_x - x2) + (x0 - x2) * (grid_y - y2)) / den
    c = 1.0 - a - b
    inside = (a >= -0.02) & (b >= -0.02) & (c >= -0.02)
    if not inside.any():
        continue
    positions = (
        a[..., None] * tri_pos[0]
        + b[..., None] * tri_pos[1]
        + c[..., None] * tri_pos[2]
    )
    face_normal = np.cross(tri_pos[1] - tri_pos[0], tri_pos[2] - tri_pos[0])
    normal_len = np.linalg.norm(face_normal)
    face_normal = face_normal / normal_len if normal_len > 1e-9 else face_normal
    window = covered[min_y : max_y + 1, min_x : max_x + 1]
    fresh = inside & ~window
    window[fresh] = True
    pos_map[min_y : max_y + 1, min_x : max_x + 1][fresh] = positions[fresh]
    norm_map[min_y : max_y + 1, min_x : max_x + 1][fresh] = face_normal

covered_y, covered_x = np.where(covered)
P = pos_map[covered_y, covered_x]
N = norm_map[covered_y, covered_x]
C = original[covered_y, covered_x]
gx, gy, gz = P[:, 0], P[:, 1], P[:, 2]
nx, ny, nz = N[:, 0], N[:, 1], N[:, 2]
r, g, b = C[:, 0], C[:, 1], C[:, 2]
mx = np.abs(gx)


def col(hex_value):
    hex_value = hex_value.lstrip("#")
    return np.array(
        [int(hex_value[i : i + 2], 16) / 255.0 for i in (0, 2, 4)],
        dtype=np.float32,
    )


# Flat watercolor palette adapted from the rabbit portrait and palette bible.
FUR_D, FUR_M, FUR_L, FUR_HI = col("#382519"), col("#684a32"), col("#805c40"), col("#977450")
CREAM_D, CREAM_M, CREAM_L = col("#a98a5c"), col("#d4b27d"), col("#ebd0a1")
BIB_D, BIB_M, BIB_L = col("#b09063"), col("#d6b886"), col("#edd29f")
PINK_D, PINK_M, PINK_L = col("#765246"), col("#9b7161"), col("#b78f7d")
SHIRT_D, SHIRT_M, SHIRT_L = col("#9d9483"), col("#bfb5a3"), col("#d5cdbc")
BLUE_D, BLUE_M, BLUE_L = col("#1e2833"), col("#2b3947"), col("#3c4d5e")
TROU_D, TROU_M, TROU_L = col("#241a14"), col("#34261e"), col("#48362a")
NOSE_D = col("#2c1a13")


def hash3(ix, iy, iz, seed):
    n = (
        ix.astype(np.int64) * 374761393
        + iy.astype(np.int64) * 668265263
        + iz.astype(np.int64) * 1274126177
        + int(seed) * 1442695041
    ) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n & 0xFFFFFF).astype(np.float32) / 16777215.0


def value_noise(points, scale, seed):
    x = points[:, 0] * scale
    y = points[:, 1] * scale
    z = points[:, 2] * scale
    ix = np.floor(x).astype(np.int64)
    iy = np.floor(y).astype(np.int64)
    iz = np.floor(z).astype(np.int64)
    fx = (x - ix).astype(np.float32)
    fy = (y - iy).astype(np.float32)
    fz = (z - iz).astype(np.float32)
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    uz = fz * fz * (3.0 - 2.0 * fz)

    def lattice(dx, dy, dz):
        return hash3(ix + dx, iy + dy, iz + dz, seed)

    c00 = lattice(0, 0, 0) * (1.0 - ux) + lattice(1, 0, 0) * ux
    c10 = lattice(0, 1, 0) * (1.0 - ux) + lattice(1, 1, 0) * ux
    c01 = lattice(0, 0, 1) * (1.0 - ux) + lattice(1, 0, 1) * ux
    c11 = lattice(0, 1, 1) * (1.0 - ux) + lattice(1, 1, 1) * ux
    c0 = c00 * (1.0 - uy) + c10 * uy
    c1 = c01 * (1.0 - uy) + c11 * uy
    return c0 * (1.0 - uz) + c1 * uz


def fbm(points, scale, seed, octaves=3):
    total = np.zeros(len(points), dtype=np.float32)
    amplitude = 1.0
    weight = 0.0
    frequency = scale
    for octave in range(octaves):
        total += value_noise(points, frequency, seed + octave * 17) * amplitude
        weight += amplitude
        amplitude *= 0.5
        frequency *= 2.03
    return total / weight


def smooth(e0, e1, value):
    t = np.clip((value - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def mix(a, b, amount):
    if amount.ndim == 1:
        amount = amount[..., None]
    return a * (1.0 - amount) + b * amount


def pick(dark, mid, light, amount):
    amount = np.asarray(amount, dtype=np.float32).reshape(-1, 1)
    return np.where(
        amount < 0.5,
        dark * (1.0 - 2.0 * amount) + mid * (2.0 * amount),
        mid * (2.0 - 2.0 * amount) + light * (2.0 * amount - 1.0),
    )


# Deterministic pigment washes.
n_lo = fbm(P, 0.030, 11, 3)
n_mid = fbm(P, 0.085, 23, 3)
n_hi = fbm(P, 0.24, 37, 2)
n_fur = fbm(P * np.array([1.0, 0.32, 1.0], dtype=np.float32), 0.18, 51, 3)
n_fur2 = fbm(P * np.array([1.0, 0.18, 1.0], dtype=np.float32), 0.42, 67, 2)
n_fine = fbm(P * np.array([0.85, 0.20, 0.85], dtype=np.float32), 1.0, 71, 2)

front = smooth(8.0, 38.0, gz)
ear = gy > 652.0
# Inner ear faces forward; the shell rim keeps its tawny fur wash.
ear_inner = smooth(0.22, 0.62, nz) * ear * smooth(655.0, 676.0, gy)

# The original unlit pigment establishes which texels belong to cloth, shirt
# and skin; the repaint replaces their smeared colour with clean flat washes.
blue_hint = (
    (b > r + 0.015) & (b > g - 0.015) & (gy > 300.0) & (gy < 505.0)
).astype(np.float32)
neutral_light = (
    (gy > 295.0)
    & (gy < 505.0)
    & (r > 0.52)
    & (g > 0.50)
    & (b > 0.48)
    & ((np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)) < 0.16)
).astype(np.float32)
warm_hint = (
    (gy > 295.0) & (gy < 505.0) & (r > g * 1.02) & (r > b * 1.10) & (r > 0.38)
).astype(np.float32)
hand = (gy > 290.0) & (gy < 410.0) & (mx > 150.0) & (warm_hint > 0.5)
feet = gy < 62.0
trousers = (gy >= 62.0) & (gy < 316.0) & ~hand

# Tawny fur with directional umber passes and warm flicks.
base = pick(
    FUR_D,
    FUR_M,
    FUR_L,
    np.clip(0.36 + 0.5 * n_fur + 0.2 * (n_mid - 0.5), 0.0, 1.0),
)
base = mix(base, FUR_D, np.clip((0.52 - n_fur2) * 2.2, 0.0, 1.0) * 0.34)
base = mix(base, FUR_HI, np.clip((n_fur2 - 0.56) * 2.2, 0.0, 1.0) * 0.42)
base = mix(base, FUR_D, np.clip((0.53 - n_fine) * 1.9, 0.0, 1.0) * 0.24)
base = mix(base, FUR_HI, np.clip((n_fine - 0.55) * 1.9, 0.0, 1.0) * 0.24)

# Dusty rose inner ears, tawny rim and darker base.
pink = pick(PINK_D, PINK_M, PINK_L, np.clip(0.45 + 0.45 * n_lo + 0.2 * n_mid, 0.0, 1.0))
pink = mix(
    pink,
    PINK_D,
    smooth(710.0, 650.0, gy) * 0.38 + np.clip((0.48 - n_fur2) * 1.6, 0.0, 1.0) * 0.25,
)
base = mix(base, pink, ear_inner * 0.82)
base = mix(
    base,
    FUR_D,
    np.clip(ear * smooth(0.05, 0.25, nz) * (1.0 - smooth(0.3, 0.7, nz)), 0.0, 1.0) * 0.28,
)

# Soft tan feet above the umber trouser cuffs.
foot_col = pick(CREAM_D, CREAM_M, CREAM_L, np.clip(0.45 + 0.5 * n_mid, 0.0, 1.0))
base = mix(base, foot_col, feet.astype(np.float32) * smooth(62.0, 46.0, gy) * 0.78)

# Warm cream muzzle, carried into the chin.
m1 = np.sqrt((mx / 63.0) ** 2 + ((gy - 530.0) / 40.0) ** 2)
m2 = np.sqrt((mx / 47.0) ** 2 + ((gy - 505.0) / 34.0) ** 2)
muzzle = np.maximum(smooth(1.06, 0.80, m1), smooth(1.05, 0.78, m2)) * front
muzzle = np.clip(muzzle + (n_mid - 0.5) * 0.10 * (muzzle * (1.0 - muzzle) * 4.0), 0.0, 1.0)
muzzle_col = pick(
    CREAM_D,
    CREAM_M,
    CREAM_L,
    np.clip(0.40 + 0.45 * n_mid + 0.16 * n_lo, 0.0, 1.0),
)
muzzle_col = mix(muzzle_col, CREAM_D, smooth(510.0, 555.0, gy) * 0.12 + smooth(50.0, 72.0, mx) * 0.18)
base = mix(base, muzzle_col, muzzle * 0.94)

# Soft umber eye sockets behind the crisp runtime eye pass.
for eye_x in (-36.5, 36.5):
    distance = ((gx - eye_x) / 17.0) ** 2 + ((gy - 591.0) / 20.0) ** 2
    socket = np.exp(-distance * 1.4) * front
    base = mix(base, FUR_D * 0.72, socket * 0.48)

# Dark little nose pigment.
nose_shape = np.sqrt((gx / 14.0) ** 2 + ((gy - 557.0) / 10.0) ** 2)
nose_mask = smooth(1.05, 0.72, nose_shape) * smooth(92.0, 108.0, gz)
base = mix(base, NOSE_D, nose_mask * 0.95)

# Washed slate-blue waistcoat with brushed passes and pooled edges.
waistcoat_col = pick(
    BLUE_D,
    BLUE_M,
    BLUE_L,
    np.clip(0.38 + 0.45 * n_lo + 0.24 * n_mid, 0.0, 1.0),
)
waistcoat_col = mix(waistcoat_col, BLUE_D, np.clip((n_fur - 0.54) * 1.8, 0.0, 1.0) * 0.38)
waistcoat_col = mix(waistcoat_col, BLUE_L, np.clip((n_fur2 - 0.62) * 1.6, 0.0, 1.0) * 0.22)
base = mix(base, waistcoat_col, smooth(0.35, 0.65, blue_hint))

# Ivory shirt on the sleeves and open collar, with soft brush folds.
shirt_mask = neutral_light * (1.0 - blue_hint) * ((gy > 295.0) & (gy < 505.0)).astype(np.float32)
shirt_mask = shirt_mask * (1.0 - (warm_hint > 0.5) * (mx > 145.0)) * (1.0 - feet.astype(np.float32))
shirt_col = pick(
    SHIRT_D,
    SHIRT_M,
    SHIRT_L,
    np.clip(0.42 + 0.5 * n_lo + 0.2 * n_mid, 0.0, 1.0),
)
fold = 0.5 + 0.5 * np.sin((gx * 0.075 + gy * 0.045) + 2.6 * n_lo)
shirt_col = mix(shirt_col, SHIRT_D, np.clip((fold - 0.52) * 1.3, 0.0, 1.0) * 0.42)
base = mix(base, shirt_col, smooth(0.35, 0.65, shirt_mask))

# Umber trousers with leg folds and a darker inner seam.
trouser_col = pick(
    TROU_D,
    TROU_M,
    TROU_L,
    np.clip(0.4 + 0.45 * n_lo + 0.22 * n_fur, 0.0, 1.0),
)
fold_t = 0.5 + 0.5 * np.sin(gx * 0.11 + 2.2 * n_lo)
trouser_col = mix(trouser_col, TROU_D, np.clip((fold_t - 0.52) * 1.1, 0.0, 1.0) * 0.45)
trouser_col = mix(trouser_col, TROU_D, smooth(26.0, 4.0, mx) * smooth(300.0, 180.0, gy) * 0.35)
base = mix(base, trouser_col, trousers.astype(np.float32))

# Warm cream bib nap over the chest, with a broken tufted hem.
bib_t = np.clip((gy - 438.0) / (520.0 - 438.0), 0.0, 1.0)
bib_width = 10.0 + 44.0 * bib_t
bib_tuft = 3.5 * np.sin(gx * 0.42 + gy * 0.05) + 2.0 * np.sin(gx * 0.95 + 1.7)
bib = (
    smooth(bib_width + 6.0 + bib_tuft, bib_width - 4.0 + bib_tuft, mx)
    * smooth(436.0, 452.0, gy)
    * smooth(532.0, 514.0, gy)
    * smooth(35.0, 55.0, gz)
)
bib = bib * (1.0 - hand.astype(np.float32))
bib_col = pick(
    BIB_D,
    BIB_M,
    BIB_L,
    np.clip(0.45 + 0.42 * n_mid + 0.15 * n_fur, 0.0, 1.0),
)
bib_col = mix(bib_col, BIB_D, np.clip((n_fur2 - 0.62) * 1.2, 0.0, 1.0) * 0.3)
base = mix(base, bib_col, bib * 0.94)

# Gentle watercolor granulation without baked light.
grain = (n_hi - 0.5) * 0.045
base = np.clip(
    base * (1.0 + grain[:, None]) + (n_lo[..., None] - 0.5) * 0.025,
    0.0,
    1.0,
)

atlas = np.ones((ATLAS_SIZE, ATLAS_SIZE, 4), dtype=np.float32)
atlas[..., :3] = original
atlas[covered_y, covered_x, :3] = base
# Dilate painted pigment into unused gutter texels to keep mip seams clean.
painted = covered.copy()
color_buffer = atlas[..., :3].copy()
for _ in range(10):
    if painted.all():
        break
    accumulated = np.zeros_like(color_buffer)
    count = np.zeros((ATLAS_SIZE, ATLAS_SIZE), dtype=np.float32)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
        source_mask = np.roll(painted, shift=(dy, dx), axis=(0, 1))
        source_color = np.roll(color_buffer, shift=(dy, dx), axis=(0, 1))
        accumulated += source_color * source_mask[..., None]
        count += source_mask
    fill = (~painted) & (count > 0)
    color_buffer[fill] = accumulated[fill] / count[fill][:, None]
    painted = painted | fill
atlas[..., :3] = color_buffer
atlas[..., 3] = 1.0

with tempfile.TemporaryDirectory(prefix="rabbit-portrait-") as workdir:
    work = Path(workdir)
    texture_path = work / "rabbit-portrait-atlas.webp"
    image_out = bpy.data.images.new("RabbitPortraitAtlas", width=ATLAS_SIZE, height=ATLAS_SIZE, alpha=False)
    image_out.colorspace_settings.name = "sRGB"
    image_out.pixels.foreach_set(atlas.ravel())
    image_out.filepath_raw = str(texture_path)
    image_out.file_format = "WEBP"
    image_out.save()

    pack_script = work / "pack.cjs"
    pack_script.write_text(
        """
const fs = require('fs');
const { pathToFileURL } = require('url');
const root = __ROOT__;
const { NodeIO } = require(root + '/node_modules/@gltf-transform/core');
const { ALL_EXTENSIONS } = require(root + '/node_modules/@gltf-transform/extensions');
(async () => {
  const { MeshoptEncoder, MeshoptDecoder } = await import(
    pathToFileURL(root + '/node_modules/meshoptimizer/index.js').href
  );
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });
  const doc = await io.readBinary(fs.readFileSync(__SOURCE__));
  const rootNode = doc.getRoot();
  const textures = rootNode.listTextures();
  if (textures.length !== 1) throw Error('Expected one rabbit pigment texture');
  for (const mat of rootNode.listMaterials()) {
    if (!mat.getBaseColorTexture()) throw Error('Missing rabbit pigment binding');
    mat
      .setMetallicRoughnessTexture(null)
      .setNormalTexture(null)
      .setOcclusionTexture(null)
      .setEmissiveTexture(null);
  }
  textures[0].setImage(new Uint8Array(fs.readFileSync(__TEXTURE__))).setMimeType('image/webp');
  const binary = await io.writeBinary(doc);
  fs.writeFileSync(__DEST__, binary);
  const check = (await io.readBinary(binary)).getRoot();
  const primitives = check.listMeshes().flatMap((m) => m.listPrimitives());
  console.log(JSON.stringify({
    bytes: binary.length,
    textureBytes: fs.statSync(__TEXTURE__).size,
    skins: check.listSkins().length,
    animations: check.listAnimations().map((a) => a.getName()),
    nodes: check.listNodes().map((n) => n.getName()),
    triangles: primitives.reduce((n, p) => n + p.getIndices().getCount() / 3, 0),
    vertices: primitives.reduce((n, p) => n + p.getAttribute('POSITION').getCount(), 0),
    attributes: primitives.flatMap((p) => p.listSemantics()),
  }));
})();
"""
        .replace("__ROOT__", json.dumps(str(ROOT)))
        .replace("__SOURCE__", json.dumps(str(SOURCE)))
        .replace("__TEXTURE__", json.dumps(str(texture_path)))
        .replace("__DEST__", json.dumps(str(DEST)))
    )
    subprocess.run(["node", str(pack_script)], check=True)

print(f"Refined rabbit portrait GLB: {DEST}")
