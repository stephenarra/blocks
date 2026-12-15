"""Build the Lake District dry-stone arch bridge with Blender 5.3.
Game axes are (x along span, y up, z across width), matching crossing/brook.ts.
Parent BrookBridge3D seats this on deckY with scale [1.35/halfSpan, 0.8, 0.79].
"""
from math import cos, sin, pi, sqrt, atan2
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "apps/web/public/models/village/hero/bridge.glb"
ATLAS = ROOT / "docs/art-direction/sheets/materials.png"

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = Random(719)
rand = rng.uniform

image = bpy.data.images.load(str(ATLAS))
tiles = {"straw": (0, 1), "lime": (1, 1), "oak": (0, 0), "rock": (1, 0)}

materials = []
for name in ("BridgeWash", "DrawnInk"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    tree = mat.node_tree
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tree.links.new(tex.outputs[0], tree.nodes["Principled BSDF"].inputs[0])
    materials.append(mat)

# Shared brook profile (identical to crossing/brook.ts)
HALF_SPAN = 1.55
RIVER_Y = -0.32
PATH_Z = 0.48 / 0.79          # 0.6076 — walker corridor half-width
WALL_INNER = PATH_Z + 0.048   # 0.6556
WALL_OUTER = WALL_INNER + 0.138
ARCH_RX = 1.06
ARCH_RY = 0.885
ARCH_CY = -0.58


def deck_y(x):
    if abs(x) >= HALF_SPAN:
        return 0.0
    return 0.55 * cos((pi * x) / (2.0 * HALF_SPAN))


def arch_y(x):
    t = x / ARCH_RX
    if abs(t) >= 0.995:
        return RIVER_Y - 0.16
    return ARCH_CY + ARCH_RY * sqrt(max(0.0, 1.0 - t * t))


def wing_flare(x):
    """Gentle outward flare at the bank ends so the bridge opens into the lane."""
    ax = abs(x)
    if ax <= 1.18:
        return 0.0
    t = min(1.0, (ax - 1.18) / 0.44)
    return 0.095 * t * t


def parapet_height(x):
    """Humpback parapet height above deck(x), tapering smoothly into low wing walls."""
    ax = abs(x)
    if ax >= HALF_SPAN + 0.06:
        return 0.04
    t = ax / (HALF_SPAN + 0.06)
    return 0.34 * (1.0 - 0.72 * (t ** 2.1))


parts = []
parts_data = []
white = (1.0, 1.0, 1.0)
ink = (0.31, 0.22, 0.18)
iron = (0.33, 0.29, 0.27)
moss_tones = [
    (0.49, 0.59, 0.30),
    (0.57, 0.66, 0.35),
    (0.41, 0.51, 0.26),
    (0.62, 0.70, 0.40),
]


def xyz(p):
    return (p[0], -p[2], p[1])


def face(points, tile="rock", color=white, uv=None, role=0):
    a, b = tiles[tile]
    if uv is None:
        uv = [(0, 0), (1, 0), (1, 1), (0, 1)][:len(points)]
    coords = [(0.5 * a + 0.018 + 0.464 * u, 0.5 * b + 0.018 + 0.464 * v) for u, v in uv]
    parts_data.append(([xyz(p) for p in points], coords, color, role))


def finish(name):
    vertices, faces = [], []
    for points, *_ in parts_data:
        faces.append(tuple(range(len(vertices), len(vertices) + len(points))))
        vertices.extend(points)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    for m in materials:
        mesh.materials.append(m)
    uv = mesh.uv_layers.new()
    pigment = mesh.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="CORNER")
    for poly, (_, coords, tint, role) in zip(mesh.polygons, parts_data):
        poly.material_index = role
        for k, xy in zip(poly.loop_indices, coords):
            uv.data[k].uv = xy
            pigment.data[k].color_srgb = (*tint, 1.0)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    parts.append(obj)
    parts_data.clear()


def anchor(name, p):
    obj = bpy.data.objects.new(name, None)
    scene.collection.objects.link(obj)
    obj.location = xyz(p)
    obj.empty_display_size = 0.06


def nib(a, b, normal, width=0.0055, tint=ink):
    p, q, n = Vector(a), Vector(b), Vector(normal)
    d = q - p
    if d.length < 1e-4:
        return
    mid = p.lerp(q, 0.38)
    side = n.cross(d)
    if side.length < 1e-5:
        return
    side = side.normalized() * width
    face([p, mid - side, q, mid + side * 0.58], "lime", tint, role=1)


def stone_block(c000, c100, c110, c010, c001, c101, c111, c011, tile="rock", color=white, uv_scale=0.85):
    """Emit a 6-faced hand-dressed stone block with world-proportioned rock UVs."""
    quads = [
        ([c001, c101, c111, c011], True),   # +Z front
        ([c100, c000, c010, c110], True),   # -Z back
        ([c010, c011, c111, c110], False),  # +Y top
        ([c000, c100, c101, c001], False),  # -Y bottom
        ([c101, c100, c110, c111], True),   # +X right
        ([c000, c001, c011, c010], True),   # -X left
    ]
    ox = rand(0.05, 0.45)
    oy = rand(0.05, 0.45)
    for pts, _ in quads:
        v0, v1, v2, v3 = [Vector(p) for p in pts]
        w = min(0.45, (v1 - v0).length * uv_scale)
        h = min(0.45, (v3 - v0).length * uv_scale)
        uv = [(ox, oy), (ox + w, oy), (ox + w, oy + h), (ox, oy + h)]
        face(pts, tile, color, uv, role=0)


def box(center, size, tile="rock", color=white, jitter=0.0, role=0):
    cx, cy, cz = center
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    corners = []
    for dz in (-1, 1):
        for dy in (-1, 1):
            for dx in (-1, 1):
                jx = rand(-jitter, jitter) if jitter else 0.0
                jy = rand(-jitter, jitter) if jitter else 0.0
                jz = rand(-jitter, jitter) if jitter else 0.0
                corners.append((cx + dx * hx + jx, cy + dy * hy + jy, cz + dz * hz + jz))
    c000, c100, c010, c110, c001, c101, c011, c111 = corners
    if role == 0:
        stone_block(c000, c100, c110, c010, c001, c101, c111, c011, tile=tile, color=color)
    else:
        for pts in (
            [c001, c101, c111, c011],
            [c100, c000, c010, c110],
            [c010, c011, c111, c110],
            [c000, c100, c101, c001],
            [c101, c100, c110, c111],
            [c000, c001, c011, c010],
        ):
            face(pts, tile, color, role=role)


def rod(a, b, radius, color=iron, end=None, n=5, tile="lime", role=0):
    p, q = Vector(a), Vector(b)
    d = (q - p).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    ring = [u * cos(2 * pi * i / n) + v * sin(2 * pi * i / n) for i in range(n)]
    r = radius if end is None else end
    for i, j in zip(ring, ring[1:] + ring[:1]):
        face([p + i * radius, p + j * radius, q + j * r, q + i * r], tile, color, role=role)
        if r > 0.008:
            face([q, q + i * r, q + j * r], tile, color, role=role)


def moss_tuft(pos, scale=0.05, count=5, droop=0.0):
    cx, cy, cz = pos
    for _ in range(count):
        tint = rng.choice(moss_tones)
        a = rand(0, 2 * pi)
        r = scale * rand(0.45, 1.0)
        h = scale * rand(0.32, 0.72)
        ox = cx + cos(a) * r * 0.45
        oz = cz + sin(a) * r * 0.45
        oy = cy + rand(-0.008, 0.015) - droop * rand(0.0, 0.6)
        dx = cos(a) * r * 0.6
        dz = sin(a) * r * 0.6
        # Crossed organic cushion leaves
        face(
            [(ox - dx, oy, oz - dz), (ox + dx, oy, oz + dz),
             (ox + dx * 0.4, oy + h, oz + dz * 0.4), (ox - dx * 0.4, oy + h, oz - dz * 0.4)],
            "lime", tint, role=0
        )
        face(
            [(ox - dz, oy, oz + dx), (ox + dz, oy, oz - dx),
             (ox + dz * 0.35, oy + h * 0.9, oz - dx * 0.35), (ox - dz * 0.35, oy + h * 0.9, oz + dx * 0.35)],
            "lime", tint, role=0
        )


def stone_tint(y):
    """Warm cream-limestone above, damp mossy-slate near the waterline."""
    if y < -0.08:
        t = min(1.0, (-0.08 - y) / 0.34)
        base = (0.76 - 0.16 * t, 0.72 - 0.14 * t, 0.66 - 0.10 * t)
    else:
        base = (0.94, 0.87, 0.76)
    v = rand(-0.07, 0.06)
    warm = rand(-0.025, 0.03)
    return (
        max(0.38, min(1.0, base[0] + v + warm)),
        max(0.36, min(0.98, base[1] + v)),
        max(0.34, min(0.92, base[2] + v - warm * 0.6)),
    )


# 1. Arch barrel vault & underside soffit (deep cool wash under the bridge)
SEGS_ARCH = 18
HALF_W_SOFFIT = WALL_OUTER - 0.02
for i in range(SEGS_ARCH):
    t0 = i / SEGS_ARCH
    t1 = (i + 1) / SEGS_ARCH
    a0 = pi * (1.0 - 0.04) * (1.0 - t0) + pi * 0.02
    a1 = pi * (1.0 - 0.04) * (1.0 - t1) + pi * 0.02
    x0, y0 = ARCH_RX * cos(a0), ARCH_CY + ARCH_RY * sin(a0)
    x1, y1 = ARCH_RX * cos(a1), ARCH_CY + ARCH_RY * sin(a1)
    # Cool shaded stone soffit
    cool = (0.64, 0.61, 0.63) if min(y0, y1) > -0.15 else (0.54, 0.53, 0.56)
    face(
        [(x0, y0, -HALF_W_SOFFIT), (x1, y1, -HALF_W_SOFFIT),
         (x1, y1, HALF_W_SOFFIT), (x0, y0, HALF_W_SOFFIT)],
        "rock", cool,
        uv=[(t0 * 0.8, 0.1), (t1 * 0.8, 0.1), (t1 * 0.8, 0.9), (t0 * 0.8, 0.9)],
        role=0,
    )
    # Recessed transverse soffit ink rib every 2 courses
    if i % 2 == 0:
        nx, ny = -cos(a0), -sin(a0)
        nib((x0, y0 - 0.004, -HALF_W_SOFFIT + 0.04), (x0, y0 - 0.004, HALF_W_SOFFIT - 0.04), (nx, ny, 0), 0.0045, (0.34, 0.27, 0.25))
finish("Arch soffit")


# 2. Radial voussoirs & bold central keystone on both faces (matching bridge.png!)
VOUSSOIRS = 15  # odd so middle index is the proud central keystone
for side in (-1, 1):
    z_in = side * (WALL_OUTER - 0.15)
    z_out_base = side * (WALL_OUTER + 0.022)
    for i in range(VOUSSOIRS):
        is_key = (i == VOUSSOIRS // 2)
        t0 = i / VOUSSOIRS
        t1 = (i + 1) / VOUSSOIRS
        # Span angles from 166 deg to 14 deg
        a0 = pi * (0.93 - 0.86 * t0)
        a1 = pi * (0.93 - 0.86 * t1)
        am = 0.5 * (a0 + a1)
        thick = 0.195 if is_key else rand(0.135, 0.165)
        proud = 0.022 if is_key else rand(-0.006, 0.010)
        z_out = z_out_base + side * proud
        # Tapered keystone flares slightly wider at the top
        if is_key:
            a0 += 0.018
            a1 -= 0.018

        ix0, iy0 = ARCH_RX * cos(a0), ARCH_CY + ARCH_RY * sin(a0)
        ix1, iy1 = ARCH_RX * cos(a1), ARCH_CY + ARCH_RY * sin(a1)
        ox0 = (ARCH_RX + thick) * cos(a0)
        oy0 = min(deck_y(ox0) + 0.025, ARCH_CY + (ARCH_RY + thick) * sin(a0))
        ox1 = (ARCH_RX + thick) * cos(a1)
        oy1 = min(deck_y(ox1) + 0.025, ARCH_CY + (ARCH_RY + thick) * sin(a1))

        tint = (0.97, 0.90, 0.78) if is_key else stone_tint(0.5 * (iy0 + iy1))
        if side > 0:
            stone_block(
                (ix0, iy0, z_in), (ix1, iy1, z_in), (ox1, oy1, z_in), (ox0, oy0, z_in),
                (ix0, iy0, z_out), (ix1, iy1, z_out), (ox1, oy1, z_out), (ox0, oy0, z_out),
                tile="rock", color=tint, uv_scale=1.1,
            )
        else:
            stone_block(
                (ix0, iy0, z_out), (ix1, iy1, z_out), (ox1, oy1, z_out), (ox0, oy0, z_out),
                (ix0, iy0, z_in), (ix1, iy1, z_in), (ox1, oy1, z_in), (ox0, oy0, z_in),
                tile="rock", color=tint, uv_scale=1.1,
            )
        # Ink outline along each voussoir radial joint & arch intrados
        zn = z_out + side * 0.005
        nib((ix0, iy0, zn), (ox0, oy0, zn), (0, 0, side), 0.006 if is_key else 0.0045)
        nib((ix0, iy0, zn), (ix1, iy1, zn), (0, 0, side), 0.0065)
        if is_key:
            nib((ix1, iy1, zn), (ox1, oy1, zn), (0, 0, side), 0.006)
            nib((ox0, oy0, zn), (ox1, oy1, zn), (0, 0, side), 0.0055)
finish("Arch voussoirs and keystone")


# 3. Coursed spandrel masonry & solid abutments down to the riverbed
for side in (-1, 1):
    z_core_in = side * (WALL_INNER - 0.02)
    z_core_out = side * WALL_OUTER
    # Continuous shaded stone backing between arch and deck so there are never pinholes
    SP_STEPS = 20
    for i in range(SP_STEPS):
        x0 = -HALF_SPAN - 0.05 + (2 * (HALF_SPAN + 0.05)) * (i / SP_STEPS)
        x1 = -HALF_SPAN - 0.05 + (2 * (HALF_SPAN + 0.05)) * ((i + 1) / SP_STEPS)
        xm = 0.5 * (x0 + x1)
        f0, f1 = wing_flare(x0), wing_flare(x1)
        top0, top1 = deck_y(x0) + 0.01, deck_y(x1) + 0.01
        bot0 = max(RIVER_Y - 0.24, arch_y(x0)) if abs(x0) < ARCH_RX else RIVER_Y - 0.24
        bot1 = max(RIVER_Y - 0.24, arch_y(x1)) if abs(x1) < ARCH_RX else RIVER_Y - 0.24
        if top0 - bot0 < 0.03 and top1 - bot1 < 0.03:
            continue
        zo0 = side * (WALL_OUTER + f0)
        zo1 = side * (WALL_OUTER + f1)
        tint = stone_tint(0.5 * (bot0 + top0))
        if side > 0:
            face([(x0, bot0, zo0), (x1, bot1, zo1), (x1, top1, zo1), (x0, top0, zo0)], "rock", tint)
        else:
            face([(x1, bot1, zo1), (x0, bot0, zo0), (x0, top0, zo0), (x1, top1, zo1)], "rock", tint)

    # Individual proud fieldstones in irregular bonded courses on the spandrels & abutments
    for row in range(6):
        y_bot = RIVER_Y - 0.14 + row * 0.125
        y_top = y_bot + 0.118
        x = -HALF_SPAN - 0.02 + (0.09 if row % 2 else 0.0)
        while x < HALF_SPAN - 0.04:
            w = rand(0.16, 0.28)
            x2 = min(HALF_SPAN + 0.04, x + w)
            xm = 0.5 * (x + x2)
            dy = deck_y(xm)
            ay = arch_y(xm) + 0.11 if abs(xm) < ARCH_RX - 0.04 else RIVER_Y - 0.20
            if y_bot >= ay and y_top <= dy + 0.04:
                f_mid = wing_flare(xm)
                proud = rand(0.008, 0.026)
                zo = side * (WALL_OUTER + f_mid + proud)
                zi = side * (WALL_OUTER + f_mid - 0.07)
                tint = stone_tint(y_bot)
                j = 0.006
                if side > 0:
                    stone_block(
                        (x + 0.005, y_bot, zi), (x2 - 0.005, y_bot, zi),
                        (x2 - 0.005, y_top, zi), (x + 0.005, y_top, zi),
                        (x + 0.005 + rand(-j, j), y_bot + rand(-j, j), zo),
                        (x2 - 0.005 + rand(-j, j), y_bot + rand(-j, j), zo),
                        (x2 - 0.005 + rand(-j, j), y_top + rand(-j, j), zo),
                        (x + 0.005 + rand(-j, j), y_top + rand(-j, j), zo),
                        tile="rock", color=tint, uv_scale=1.0,
                    )
                else:
                    stone_block(
                        (x + 0.005 + rand(-j, j), y_bot + rand(-j, j), zo),
                        (x2 - 0.005 + rand(-j, j), y_bot + rand(-j, j), zo),
                        (x2 - 0.005 + rand(-j, j), y_top + rand(-j, j), zo),
                        (x + 0.005 + rand(-j, j), y_top + rand(-j, j), zo),
                        (x + 0.005, y_bot, zi), (x2 - 0.005, y_bot, zi),
                        (x2 - 0.005, y_top, zi), (x + 0.005, y_top, zi),
                        tile="rock", color=tint, uv_scale=1.0,
                    )
                # Selective mortar ink lines
                if rng.random() < 0.65:
                    zn = zo + side * 0.005
                    nib((x + 0.015, y_top, zn), (x2 - 0.015, y_top + rand(-0.004, 0.004), zn), (0, 0, side), 0.0042)
            x = x2
finish("Spandrel masonry")


# 4. Humpback dry-stone parapets + rounded coping stones (outside walker corridor |z| > 0.655)
PARA_SEGS = 14
for side in (-1, 1):
    for i in range(PARA_SEGS):
        t0 = i / PARA_SEGS
        t1 = (i + 1) / PARA_SEGS
        x0 = -HALF_SPAN - 0.04 + (2.0 * (HALF_SPAN + 0.04)) * t0
        x1 = -HALF_SPAN - 0.04 + (2.0 * (HALF_SPAN + 0.04)) * t1
        xm = 0.5 * (x0 + x1)
        f0, f1 = wing_flare(x0), wing_flare(x1)
        zi0 = side * (WALL_INNER + f0)
        zi1 = side * (WALL_INNER + f1)
        zo0 = side * (WALL_OUTER + f0)
        zo1 = side * (WALL_OUTER + f1)

        y0_bot = deck_y(x0) - 0.015
        y1_bot = deck_y(x1) - 0.015
        h0 = parapet_height(x0)
        h1 = parapet_height(x1)
        y0_mid = y0_bot + h0 * 0.66
        y1_mid = y1_bot + h1 * 0.66

        # Lower parapet body course
        tint = stone_tint(y0_mid)
        if side > 0:
            stone_block(
                (x0, y0_bot, zi0), (x1, y1_bot, zi1), (x1, y1_mid, zi1), (x0, y0_mid, zi0),
                (x0, y0_bot, zo0), (x1, y1_bot, zo1), (x1, y1_mid, zo1), (x0, y0_mid, zo0),
                tile="rock", color=tint, uv_scale=0.95,
            )
        else:
            stone_block(
                (x0, y0_bot, zo0), (x1, y1_bot, zo1), (x1, y1_mid, zo1), (x0, y0_mid, zo0),
                (x0, y0_bot, zi0), (x1, y1_bot, zi1), (x1, y1_mid, zi1), (x0, y0_mid, zi0),
                tile="rock", color=tint, uv_scale=0.95,
            )

        # Rounded overhanging coping stone on top (slightly proud on outer & inner edges, still clear of PATH_Z!)
        cap_in0 = side * (max(PATH_Z + 0.025, WALL_INNER + f0 - 0.012))
        cap_in1 = side * (max(PATH_Z + 0.025, WALL_INNER + f1 - 0.012))
        cap_out0 = side * (WALL_OUTER + f0 + 0.018)
        cap_out1 = side * (WALL_OUTER + f1 + 0.018)
        y0_cap = y0_bot + h0 + rand(-0.007, 0.008)
        y1_cap = y1_bot + h1 + rand(-0.007, 0.008)
        # Crown slight bevel at top
        cap_tint = (rand(0.92, 0.99), rand(0.86, 0.93), rand(0.75, 0.84))
        gap = 0.006
        if side > 0:
            stone_block(
                (x0 + gap, y0_mid - 0.005, cap_in0), (x1 - gap, y1_mid - 0.005, cap_in1),
                (x1 - gap, y1_cap, cap_in1 + 0.016), (x0 + gap, y0_cap, cap_in0 + 0.016),
                (x0 + gap, y0_mid - 0.005, cap_out0), (x1 - gap, y1_mid - 0.005, cap_out1),
                (x1 - gap, y1_cap, cap_out1 - 0.018), (x0 + gap, y0_cap, cap_out0 - 0.018),
                tile="rock", color=cap_tint, uv_scale=0.85,
            )
        else:
            stone_block(
                (x0 + gap, y0_mid - 0.005, cap_out0), (x1 - gap, y1_mid - 0.005, cap_out1),
                (x1 - gap, y1_cap, cap_out1 + 0.018), (x0 + gap, y0_cap, cap_out0 + 0.018),
                (x0 + gap, y0_mid - 0.005, cap_in0), (x1 - gap, y1_mid - 0.005, cap_in1),
                (x1 - gap, y1_cap, cap_in1 - 0.016), (x0 + gap, y0_cap, cap_in0 - 0.016),
                tile="rock", color=cap_tint, uv_scale=0.85,
            )

        # Coping ink edge along crest & vertical stone joint
        nib((x0 + gap, y0_cap + 0.005, cap_out0 - side * 0.014),
            (x1 - gap, y1_cap + 0.005, cap_out1 - side * 0.014), (0, 1, 0), 0.0058)
        nib((x0 + gap, y0_mid, cap_out0 + side * 0.005),
            (x1 - gap, y1_mid, cap_out1 + side * 0.005), (0, 0, side), 0.0048)
        if i > 0:
            nib((x0, y0_mid, cap_out0 + side * 0.004),
                (x0, y0_cap, cap_out0 - side * 0.012), (0, 0, side), 0.0045)
finish("Parapets and coping")


# 5. Cambered flagstone & sandy-earth walking deck (strictly <= deck_y(x) + 0.004 inside corridor!)
DECK_SEGS = 18
for i in range(DECK_SEGS):
    t0 = i / DECK_SEGS
    t1 = (i + 1) / DECK_SEGS
    x0 = -HALF_SPAN - 0.06 + (2.0 * (HALF_SPAN + 0.06)) * t0
    x1 = -HALF_SPAN - 0.06 + (2.0 * (HALF_SPAN + 0.06)) * t1
    y0 = deck_y(x0)
    y1 = deck_y(x1)
    f0, f1 = wing_flare(x0), wing_flare(x1)
    z0 = WALL_INNER + f0 + 0.01
    z1 = WALL_INNER + f1 + 0.01
    # Sandy earth roadbed base (pale cream-ochre matching the winding lane!)
    base_tint = (0.95, 0.89, 0.77)
    face(
        [(x0, y0 - 0.008, -z0), (x1, y1 - 0.008, -z1), (x1, y1 - 0.008, z1), (x0, y0 - 0.008, z0)],
        "lime", base_tint,
        uv=[(t0 * 0.85, 0.1), (t1 * 0.85, 0.1), (t1 * 0.85, 0.9), (t0 * 0.85, 0.9)],
        role=0,
    )
    # 3 across hand-laid worn flagstones sitting flush at deck_y(x)
    lanes = [(-0.56, -0.18), (-0.17, 0.17), (0.18, 0.56)]
    for li, (za, zb) in enumerate(lanes):
        if rng.random() < 0.16 and li != 1:
            continue  # leave occasional sandy-earth patches like bridge.png!
        jx0 = x0 + 0.008
        jx1 = x1 - 0.008
        jz0 = za + rand(-0.015, 0.015)
        jz1 = zb + rand(-0.015, 0.015)
        fy0 = deck_y(jx0) + 0.002
        fy1 = deck_y(jx1) + 0.002
        # Pale worn center stones, slightly warmer edge stones
        ftint = (rand(0.91, 0.98), rand(0.86, 0.93), rand(0.76, 0.85)) if li == 1 else (rand(0.84, 0.93), rand(0.78, 0.87), rand(0.68, 0.77))
        ox, oy = rand(0.05, 0.5), rand(0.05, 0.5)
        face(
            [(jx0, fy0, jz0), (jx1, fy1, jz0), (jx1, fy1, jz1), (jx0, fy0, jz1)],
            "rock", ftint,
            uv=[(ox, oy), (ox + 0.34, oy), (ox + 0.34, oy + 0.34), (ox, oy + 0.34)],
            role=0,
        )
        # Subtle ink seam along stone edge
        if rng.random() < 0.55:
            nib((jx0 + 0.01, fy0 + 0.0025, jz0), (jx1 - 0.01, fy1 + 0.0025, jz0), (0, 1, 0), 0.0038, (0.48, 0.39, 0.32))
finish("Flagstone deck")


# 6. Moss pockets & trailing ivy tucked into the arch keystone, coping joints & waterline
moss_spots = [
    # Keystone & arch haunches (both faces)
    (0.0, arch_y(0.0) + 0.19, WALL_OUTER + 0.025, 0.082, 8, 0.025),
    (-0.46, arch_y(-0.46) + 0.15, WALL_OUTER + 0.02, 0.072, 7, 0.03),
    (0.50, arch_y(0.50) + 0.15, WALL_OUTER + 0.02, 0.072, 7, 0.03),
    (0.0, arch_y(0.0) + 0.19, -(WALL_OUTER + 0.025), 0.082, 8, 0.025),
    (-0.52, arch_y(-0.52) + 0.15, -(WALL_OUTER + 0.02), 0.068, 7, 0.025),
    (0.44, arch_y(0.44) + 0.15, -(WALL_OUTER + 0.02), 0.068, 7, 0.025),
    # Coping crevices
    (-0.28, deck_y(-0.28) + parapet_height(-0.28) - 0.015, WALL_OUTER + 0.01, 0.062, 6, 0.02),
    (0.36, deck_y(0.36) + parapet_height(0.36) - 0.015, -(WALL_OUTER + 0.01), 0.062, 6, 0.02),
    (-0.92, deck_y(-0.92) + parapet_height(-0.92) - 0.015, WALL_OUTER + 0.01, 0.058, 5, 0.018),
    (0.90, deck_y(0.90) + parapet_height(0.90) - 0.015, -(WALL_OUTER + 0.01), 0.058, 5, 0.018),
    # Damp bank abutments
    (-1.24, -0.04, WALL_OUTER + 0.045, 0.085, 7, 0.012),
    (1.24, -0.04, -(WALL_OUTER + 0.045), 0.085, 7, 0.012),
]
for mx, my, mz, ms, mc, md in moss_spots:
    moss_tuft((mx, my, mz), ms, mc, md)
finish("Moss and ivy")


# 7. Keep the humpback parapet crest clean (bank lanterns are placed by detailPlacement.ts)
anchor("Lamp", (-1.30, deck_y(-1.30) + parapet_height(-1.30) + 0.19, 0.5 * (WALL_INNER + WALL_OUTER) + wing_flare(-1.30)))


# 8. Bake short-range ambient occlusion into vertex colors (identical to build_hall.py)
vertices, polys = [], []
for part in parts:
    mesh = part.data
    polys.extend([tuple(i + len(vertices) for i in f.vertices) for f in mesh.polygons])
    vertices.extend([v.co.copy() for v in mesh.vertices])
tree = BVHTree.FromPolygons(vertices, polys)
rays = [
    Vector((cos(i * 2.4) * sqrt(max(0.0, 1.0 - h * h)), sin(i * 2.4) * sqrt(max(0.0, 1.0 - h * h)), h))
    for i in range(20)
    for h in [(i + 0.5) / 10.0 - 1.0]
]
for part in parts:
    mesh = part.data
    pigment = mesh.color_attributes["Pigment"]
    for f in mesh.polygons:
        if f.material_index != 0:
            continue
        n = f.normal.copy()
        for idx in f.loop_indices:
            point = mesh.vertices[mesh.loops[idx].vertex_index].co + n * 0.004
            hits = 0.0
            for ray in rays:
                weight = ray.dot(n)
                if weight <= 0.0:
                    continue
                d = tree.ray_cast(point, ray, 0.22)[3]
                if d is not None:
                    hits += weight * (1.0 - d / 0.22)
            shade = min(0.42, hits * 0.078)
            r, g, b, _ = pigment.data[idx].color
            pigment.data[idx].color = (r * (1.0 - shade), g * (1.0 - shade), b * (1.0 - 0.72 * shade), 1.0)

# Optional editable .blend save
if "--" in sys.argv:
    image.pack()
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--") + 1])

for part in parts:
    part.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
bridge = bpy.context.object
bridge.name = "StoneBridge"
bridge.data.calc_loop_triangles()
tri_count = len(bridge.data.loop_triangles)
print("StoneBridge triangles:", tri_count)
assert tri_count < 9000, f"Bridge exceeded 9000 tris: {tri_count}"

bpy.ops.export_scene.gltf(
    filepath=str(OUTPUT),
    export_format="GLB",
    export_vertex_color="ACTIVE",
    export_image_format="JPEG",
    export_jpeg_quality=92,
)
print("Exported:", OUTPUT)
