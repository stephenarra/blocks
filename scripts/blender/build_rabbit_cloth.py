"""Madder gingham cloth for the cast rabbit at the hall door.

The sheet is a single authored grid with two shape-key states: `Folded` (base)
held in Rabbit's left paw while the other paw checks the fold, and `Open`
spread between both paws as a sagging square with a loose, wavy hem.

Coordinates are the game's character-local metres (right, up, forward) before
export; `to_blender` converts them to Blender's right/back/up axes. The glTF
carries a small procedural gingham wash texture, UVs and named grip anchors so
the rig can place both paws on real cloth corners.

Run: Blender -b --factory-startup -P scripts/blender/build_rabbit_cloth.py
"""
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "apps/web/public/models/village/hero/rabbit-cloth.glb"
BLEND = ROOT / "scripts/blender/rabbit-cloth.blend"
TEX_SIZE = 512
U, V = 33, 25

# Physical cloth extents mirror the exported open anchors.
OPEN_TOP_X = 0.205
OPEN_BOTTOM_X = 0.218
FOLD_LEFT_X = -0.105
FOLD_WIDTH = 0.145
FOLD_TOP_Y = 0.070
FOLD_CREASE_Y = 0.036


def to_blender(x, y, z):
    """Game right/up/forward -> Blender right/back/up (glTF export flips Y/Z)."""
    return (x, -z, y)


def open_point(u, v):
    # Top edge is pinched at both paws with a clear catenary sag.
    top_y = -0.040 * math.sin(math.pi * u) ** 1.15
    # Loose hem: a deep hanging curve with uneven waves and one corner longer.
    hem_wave = (
        0.0120 * math.sin(u * math.tau * 2.0 + 0.6)
        + 0.0080 * math.sin(u * math.tau * 3.0 - 1.1)
        + 0.0045 * math.sin(u * math.tau * 5.0 + 2.2)
    )
    bottom_y = (
        -0.202
        - 0.048 * math.sin(math.pi * u) ** 0.85
        + hem_wave
        - 0.010 * u
    )
    # Slight outward flare toward the hem and driven waves across the width.
    x = (2.0 * u - 1.0) * (
        OPEN_TOP_X
        + (OPEN_BOTTOM_X - OPEN_TOP_X) * v
        + 0.005 * math.sin(math.pi * v)
    )
    if v > 0.0:
        x += 0.008 * math.sin(u * math.tau * 1.5 + 0.3) * v * v
    y = top_y * (1.0 - v) + bottom_y * v
    # Drape: broad vertical folds deepen toward the free hem and the belly
    # bows gently toward the viewer. Both pinched corners stay at z = 0.
    belly = 0.026 * math.sin(math.pi * u) * math.sin(math.pi * min(1.0, v * 1.05))
    folds = (
        0.024 * math.sin(u * math.tau * 3.2 + 0.4) * (v ** 0.9)
        + 0.011 * math.sin(u * math.tau * 5.3 - 1.0 + 2.0 * v) * (v ** 1.4)
    )
    z = belly + folds + 0.0045 * math.sin(math.pi * u) * (1.0 - v)
    if v > 0.86:
        t = (v - 0.86) / 0.14
        z += 0.015 * t * t * math.sin(u * math.tau * 4.0 + 0.8) + 0.004 * t * t
    # Exact grip corners.
    if v == 0.0 and (u == 0.0 or u == 1.0):
        z = 0.0
    return (x, y, z)


def fold_point(u, v):
    # Folded along the vertical midline: the right half lies behind the left
    # half and joins it at the softened right-hand crease. The back layer hangs
    # a little longer and sits left so its loose hem peeks out behind the fold.
    front = u <= 0.5
    t = 2.0 * u if front else 2.0 * (1.0 - u)
    edge = 1.0 - t ** 2
    layer_z = (0.010 if front else -0.006) * edge
    top_y = FOLD_TOP_Y - (FOLD_TOP_Y - FOLD_CREASE_Y) * t - 0.004 * math.sin(math.pi * t)
    hem_wave = (
        0.0085 * math.sin(t * math.tau * 2.0 + 1.0)
        + 0.0038 * math.sin(t * math.tau * 3.1 - 0.4)
    )
    if front:
        bottom_y = -0.076 - 0.014 * math.sin(math.pi * t) + hem_wave - 0.004 * t
    else:
        bottom_y = -0.098 - 0.020 * math.sin(math.pi * t) + hem_wave - 0.008 * t
    width = FOLD_WIDTH + 0.026 * v + 0.007 * math.sin(math.pi * v)
    x = FOLD_LEFT_X + width * t - (0.010 * edge if not front else 0.0)
    y = top_y * (1.0 - v) + bottom_y * v
    pleats = (
        0.019 * math.sin(t * math.tau * 1.5 + 0.5) * v
        + 0.013 * math.sin(math.pi * v) * (0.4 + 0.6 * t)
        + 0.009 * math.sin(math.pi * t) * math.sin(math.pi * v)
    )
    z = 0.014 + layer_z + pleats
    return (x, y, z)


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def pigment_texture():
    """Flat watercolor madder gingham checks with hem binding and running stitch."""
    n = TEX_SIZE
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u = xx / (n - 1)
    # Blender image rows start at the bottom; cloth v runs top -> bottom.
    v = 1.0 - yy / (n - 1)

    def rgb(hexcode):
        return np.array(
            [int(hexcode[i : i + 2], 16) / 255.0 for i in (1, 3, 5)],
            dtype=np.float32,
        )

    cream = rgb("#f0dfc4")
    cream_shade = rgb("#e2c9a7")
    madder = rgb("#8f2c21")
    madder_deep = rgb("#6d1f18")
    thread = rgb("#5f2119")

    # Gentle wobble keeps the weave hand-painted rather than a digital grid.
    uw = u + 0.0022 * np.sin(v * 19.0 + 0.4) + 0.0012 * np.sin(v * 43.0 + u * 9.0)
    vw = v + 0.0022 * np.sin(u * 15.0 + 1.1) + 0.0012 * np.sin(u * 37.0 + v * 7.0)
    cells_x, cells_y = 8.0, 4.8
    sx = 0.5 + 0.5 * np.clip(1.85 * np.sin(uw * cells_x * math.tau), -1.0, 1.0)
    sy = 0.5 + 0.5 * np.clip(1.85 * np.sin(vw * cells_y * math.tau), -1.0, 1.0)
    # Gingham dye: single bands strong madder, crossings deep madder, cream gaps.
    dye = 1.0 - (1.0 - 0.90 * sx) * (1.0 - 0.90 * sy)

    wash = (
        0.5
        + 0.22 * np.sin(u * 17.0 + v * 11.0 + 0.3)
        + 0.15 * np.sin(v * 25.0 - u * 19.0 + 1.7)
        + 0.09 * np.sin((u + v) * 39.0 + 0.7)
        + 0.06 * np.sin((u - v) * 53.0)
    )
    wash = np.clip(wash, 0.0, 1.0)
    base = cream * (0.94 + 0.10 * wash[..., None]) + (cream_shade - cream) * (
        0.18 * (1.0 - wash)[..., None]
    )
    red = madder * (0.88 + 0.18 * wash[..., None]) + (
        madder_deep - madder
    ) * (0.48 * (1.0 - wash)[..., None])
    col = base * (1.0 - dye[..., None]) + red * dye[..., None]

    # Barely-there watercolor pooling at the check crossings (no baked light).
    edge = np.clip(
        np.abs(np.sin(uw * cells_x * math.tau)) * 4.0,
        0.0,
        1.0,
    )
    col *= (1.0 - 0.045 * (1.0 - edge)[..., None] * np.clip(dye, 0.0, 1.0)[..., None])

    # Physical cloth coordinates for the hem binding and dashed stitch line.
    px = u * 0.42
    py = v * 0.24
    edge_x = np.minimum(px, 0.42 - px)
    edge_y = np.minimum(py, 0.24 - py)
    edge_dist = np.minimum(edge_x, edge_y)
    # A narrow madder hem binding right at the cut edge.
    binding = 1.0 - smoothstep(0.0035, 0.0055, edge_dist)
    col = col * (1.0 - 0.34 * binding[..., None]) + madder_deep * (
        0.22 * binding[..., None]
    )
    # Running stitch inset from the hem: short madder dashes around all sides.
    stitch_line = 1.0 - smoothstep(
        0.0011, 0.0019, np.abs(edge_dist - 0.0165)
    )
    on_bottom_top = edge_y <= edge_x
    along = np.where(on_bottom_top, px, py)
    dash_period = 0.0135
    dash = (np.mod(along + dash_period * 0.5, dash_period) / dash_period) < 0.46
    stitch = stitch_line * dash.astype(np.float32)
    col = col * (1.0 - 0.78 * stitch[..., None]) + thread * (0.78 * stitch[..., None])

    # Paper tooth grain, very restrained; the runtime adds the common paper.
    grain = np.sin(xx * 1.73 + yy * 2.11) * np.sin(yy * 1.37 - xx * 0.91)
    col *= (1.0 + 0.018 * grain[..., None])
    rgba = np.ones((n, n, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(col, 0.0, 1.0)
    return rgba


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    collection = bpy.context.collection

    uv_index = np.zeros((V, U, 2), dtype=np.float32)
    folded = np.zeros((V, U, 3), dtype=np.float32)
    opened = np.zeros((V, U, 3), dtype=np.float32)
    for j in range(V):
        v = j / (V - 1)
        for i in range(U):
            u = i / (U - 1)
            folded[j, i] = fold_point(u, v)
            opened[j, i] = open_point(u, v)
            uv_index[j, i] = (u, 1.0 - v)

    verts_bl = [to_blender(*folded[j, i]) for j in range(V) for i in range(U)]
    faces = []
    for j in range(V - 1):
        for i in range(U - 1):
            a = j * U + i
            b = (j + 1) * U + i
            c = j * U + (i + 1)
            d = (j + 1) * U + (i + 1)
            # Winding gives +Z front normals in the open state.
            faces.append((a, b, c))
            faces.append((c, b, d))

    mesh = bpy.data.meshes.new("RabbitClothMesh")
    mesh.from_pydata(verts_bl, [], faces)
    mesh.update()

    uv_layer = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            vertex = mesh.loops[loop_idx].vertex_index
            j, i = divmod(vertex, U)
            uv_layer.data[loop_idx].uv = (float(uv_index[j, i, 0]), float(uv_index[j, i, 1]))
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()

    # Authored gingham texture packed inside the GLB.
    rgba = pigment_texture()
    image = bpy.data.images.new("ClothGingham", width=TEX_SIZE, height=TEX_SIZE, alpha=False)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(rgba.reshape(-1))
    image.pack()

    mat = bpy.data.materials.new("ClothGingham")
    mat.use_nodes = True
    nodes = mat.node_tree
    bsdf = nodes.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.94
    bsdf.inputs["Specular IOR Level"].default_value = 0.08
    tex = nodes.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.select = True
    nodes.nodes.active = tex
    nodes.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    mesh.materials.append(mat)

    obj = bpy.data.objects.new("Cloth", mesh)
    collection.objects.link(obj)

    # Shape keys: folded base, open drape as the single relative morph target.
    obj.shape_key_add(name="Basis")
    open_key = obj.shape_key_add(name="Open")
    for j in range(V):
        for i in range(U):
            idx = j * U + i
            open_key.data[idx].co = Vector(to_blender(*opened[j, i]))
    open_key.value = 0.0
    obj.active_shape_key_index = 0

    root = bpy.data.objects.new("RabbitCloth", None)
    collection.objects.link(root)
    obj.parent = root

    # Grip/check contact markers in character-local cloth coordinates.
    anchors = {
        "GripFoldLeft": (-0.105, 0.070, 0.014),
        "GripFoldCheck": (FOLD_LEFT_X + FOLD_WIDTH, FOLD_CREASE_Y, 0.014),
        "GripOpenLeft": (-OPEN_TOP_X, 0.0, 0.0),
        "GripOpenRight": (OPEN_TOP_X, 0.0, 0.0),
    }
    for name, position in anchors.items():
        marker = bpy.data.objects.new(name, None)
        marker.empty_display_type = "PLAIN_AXES"
        marker.empty_display_size = 0.018
        marker.parent = root
        marker.location = Vector(to_blender(*position))
        collection.objects.link(marker)

    assert len(mesh.vertices) == U * V
    triangles = sum(len(p.vertices) - 2 for p in mesh.polygons)
    print(f"RabbitCloth vertices={len(mesh.vertices)} triangles={triangles}")

    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), compress=True)

    bpy.ops.object.select_all(action="DESELECT")

    def select_tree(o):
        o.select_set(True)
        for child in o.children:
            select_tree(child)

    select_tree(root)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_morph=True,
        export_morph_normal=True,
        export_morph_tangent=False,
        export_animations=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
    )
    print("Exported", OUT, OUT.stat().st_size, "bytes")


build()
