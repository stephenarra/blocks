"""Build the open woodland market stall with Blender 5.3, matching docs/art-direction/sheets/market.png.
Game axes are (x right, y up, z forward toward customer).
"""
from math import cos, sin, pi, sqrt, exp
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "apps/web/public/models/village/hero/market.glb"
ATLAS = ROOT / "docs/art-direction/sheets/materials.png"

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = Random(617)
rand = rng.uniform

image = bpy.data.images.load(str(ATLAS))
tiles = {"straw": (0, 1), "lime": (1, 1), "oak": (0, 0), "rock": (1, 0)}

materials = []
for name in ("MarketWash", "LitGlass", "DrawnInk"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    tree = mat.node_tree
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tree.links.new(tex.outputs[0], tree.nodes["Principled BSDF"].inputs[0])
    materials.append(mat)

parts = []
parts_data = []
white = (1.0, 1.0, 1.0)
ink = (0.31, 0.22, 0.18)
oak_warm = (0.90, 0.78, 0.63)
oak_light = (0.96, 0.87, 0.74)
oak_dark = (0.70, 0.56, 0.43)
iron = (0.34, 0.30, 0.28)
rope = (0.82, 0.72, 0.55)
wicker_base = (0.86, 0.70, 0.48)
wicker_rim = (0.68, 0.50, 0.32)


def xyz(p):
    return (p[0], -p[2], p[1])


def face(points, tile="oak", color=white, uv=None, role=0):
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


def nib(a, b, normal, width=0.005, tint=ink):
    p, q, n = Vector(a), Vector(b), Vector(normal)
    d = q - p
    if d.length < 1e-4:
        return
    mid = p.lerp(q, 0.38)
    side = n.cross(d)
    if side.length < 1e-5:
        return
    side = side.normalized() * width
    face([p, mid - side, q, mid + side * 0.58], "lime", tint, role=2)


def box(center, size, tile="oak", color=white, role=0):
    c = Vector(center)
    h = Vector(size) * 0.5
    for i in range(3):
        j, k = (i + 1) % 3, (i + 2) % 3
        for sign in (-1, 1):
            pts, uv = [], []
            for u, v in ((0, 0), (1, 0), (1, 1), (0, 1)):
                p = c.copy()
                p[i] += sign * h[i]
                p[j] += (2 * u - 1) * h[j] * sign
                p[k] += (2 * v - 1) * h[k]
                pts.append(p)
                if tile == "oak":
                    s, t = (u, v) if h[k] >= h[j] else (v, u)
                    uv.append((0.25 + 0.18 * sin(19 * c.x + 11 * c.z) + 0.14 * s, t))
                elif tile == "rock":
                    uv.append((0.2 + 0.4 * u, 0.2 + 0.4 * v))
                else:
                    uv.append((u, v))
            face(pts, tile, color, uv, role)


def rod(a, b, radius, color=oak_warm, end=None, n=6, tile="oak", role=0):
    p, q = Vector(a), Vector(b)
    d = (q - p).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    ring = [u * cos(2 * pi * i / n) + v * sin(2 * pi * i / n) for i in range(n)]
    r = radius if end is None else end
    for idx, (i_vec, j_vec) in enumerate(zip(ring, ring[1:] + ring[:1])):
        u0, u1 = idx / n, (idx + 1) / n
        face(
            [p + i_vec * radius, p + j_vec * radius, q + j_vec * r, q + i_vec * r],
            tile, color,
            uv=[(u0 * 0.5 + 0.2, 0.0), (u1 * 0.5 + 0.2, 0.0), (u1 * 0.5 + 0.2, 1.0), (u0 * 0.5 + 0.2, 1.0)],
            role=role,
        )
        if r > 0.008:
            face([q, q + i_vec * r, q + j_vec * r], tile, color, role=role)


def oval(center, radii, color, tile="lime", segs=8, rings=4):
    cx, cy, cz = center
    rx, ry, rz = radii
    ring_pts = []
    for r_i in range(rings + 1):
        phi = -0.5 * pi + pi * (r_i / rings)
        cphi, sphi = cos(phi), sin(phi)
        row = []
        for s_i in range(segs):
            th = 2.0 * pi * (s_i / segs)
            row.append((cx + rx * cphi * cos(th), cy + ry * sphi, cz + rz * cphi * sin(th)))
        ring_pts.append(row)
    for r_i in range(rings):
        for s_i in range(segs):
            s_n = (s_i + 1) % segs
            p00 = ring_pts[r_i][s_i]
            p10 = ring_pts[r_i][s_n]
            p11 = ring_pts[r_i + 1][s_n]
            p01 = ring_pts[r_i + 1][s_i]
            if r_i == 0:
                face([p00, p11, p01], tile, color)
            elif r_i == rings - 1:
                face([p00, p10, p11], tile, color)
            else:
                face([p00, p10, p11, p01], tile, color)


# 1. Timber frame, limestone plinths, mortise-and-tenon pegs & diagonal braces
POST_X = 0.60
POST_Z = 0.56  # keeps total footprint well clear of customer/vendor stops
EAVE_Y = 0.94
RIDGE_Y = 1.32

for sx in (-1, 1):
    x = sx * POST_X
    # Side eaves beam & king post
    box((x, EAVE_Y, 0.0), (0.062, 0.064, POST_Z * 2.0 + 0.22), "oak", oak_warm)
    box((x, 1.12, 0.0), (0.056, 0.36, 0.056), "oak", oak_light)
    # Gable rafters
    for sz in (-1, 1):
        rod((x, EAVE_Y + 0.01, sz * (POST_Z + 0.06)), (x, RIDGE_Y - 0.02, 0.0), 0.026, oak_warm, 0.024, n=5)
    for sz in (-1, 1):
        z = sz * POST_Z
        # Limestone plinth footing
        box((x, 0.055, z), (0.125, 0.11, 0.125), "rock", (0.86, 0.81, 0.72))
        # Main vertical oak post (slightly organic taper at top)
        box((x, 0.50, z), (0.078, 0.90, 0.078), "oak", oak_warm)
        # Chamfered post finial cap above eave
        box((x, EAVE_Y + 0.055, z), (0.064, 0.042, 0.064), "oak", oak_light)
        # Protruding mortise-and-tenon wooden peg (from market.png joinery study!)
        box((x, EAVE_Y - 0.04, z + sz * 0.044), (0.022, 0.022, 0.026), "oak", oak_dark)
        # Diagonal oak knee braces (both along X and along Z)
        rod((x, 0.71, z), (x - sx * 0.20, EAVE_Y - 0.01, z), 0.023, oak_light, 0.020, n=5)
        rod((x, 0.72, z), (x, EAVE_Y - 0.01, z - sz * 0.19), 0.021, oak_light, 0.019, n=5)
        # Ink joinery strokes on post corners & brace joints
        nib((x + sx * 0.041, 0.12, z + sz * 0.041), (x + sx * 0.041, EAVE_Y + 0.02, z + sz * 0.041), (sx, 0, sz), 0.005)
        nib((x - sx * 0.02, 0.71, z + sz * 0.042), (x - sx * 0.20, EAVE_Y - 0.01, z + sz * 0.042), (0, 0, sz), 0.0045)

# Front/rear eave poles & central ridge pole with finial knobs
for sz in (-1, 1):
    z = sz * (POST_Z + 0.08)
    rod((-0.78, EAVE_Y - 0.01, z), (0.78, EAVE_Y - 0.01, z), 0.024, oak_warm, 0.024, n=6)
    box((0.0, EAVE_Y - 0.03, sz * POST_Z), (POST_X * 2.0 + 0.10, 0.055, 0.052), "oak", oak_warm)

rod((-0.80, RIDGE_Y, 0.0), (0.80, RIDGE_Y, 0.0), 0.030, oak_dark, 0.030, n=6)
for sx in (-1, 1):
    # Turned wooden ridge finial posts (distinctive silhouette from market.png!)
    box((sx * POST_X, RIDGE_Y + 0.055, 0.0), (0.068, 0.12, 0.068), "oak", oak_warm)
    box((sx * POST_X, RIDGE_Y + 0.125, 0.0), (0.048, 0.036, 0.048), "oak", oak_light)
finish("Timber frame")


# 2. Slatted vertical-plank counter (low enough for open sightline: top at y = 0.41!)
# Counter sits slightly back from front posts so customer stands right up to it.
COUNTER_Y = 0.39
COUNTER_Z_FRONT = 0.26
COUNTER_Z_BACK = -0.22
COUNTER_DEPTH = COUNTER_Z_FRONT - COUNTER_Z_BACK
COUNTER_Z_MID = 0.5 * (COUNTER_Z_FRONT + COUNTER_Z_BACK)

# Vertical tongue-and-groove plank skirting along front face (from market.png!)
NUM_PLANKS = 11
PLANK_W = 1.14 / NUM_PLANKS
for i in range(NUM_PLANKS):
    px = -0.57 + (i + 0.5) * PLANK_W
    ptint = (rand(0.84, 0.96), rand(0.73, 0.85), rand(0.58, 0.70))
    box((px, 0.195, COUNTER_Z_FRONT - 0.025), (PLANK_W - 0.006, 0.37, 0.032), "oak", ptint)
    if i > 0:
        nib((px - PLANK_W * 0.5, 0.02, COUNTER_Z_FRONT - 0.006),
            (px - PLANK_W * 0.5, 0.37, COUNTER_Z_FRONT - 0.006), (0, 0, 1), 0.004)

# Side counter panels
for sx in (-1, 1):
    box((sx * 0.56, 0.195, COUNTER_Z_MID), (0.034, 0.37, COUNTER_DEPTH - 0.04), "oak", oak_warm)

# Thick overhanging counter-top boards (3 parallel weathered oak planks)
for bi in range(3):
    bz = COUNTER_Z_BACK + 0.05 + bi * 0.175
    btint = (rand(0.88, 0.98), rand(0.79, 0.89), rand(0.64, 0.75))
    box((0.0, COUNTER_Y + 0.018, bz), (1.30, 0.038, 0.165), "oak", btint)
nib((-0.65, COUNTER_Y + 0.039, COUNTER_Z_FRONT + 0.035), (0.65, COUNTER_Y + 0.039, COUNTER_Z_FRONT + 0.035), (0, 1, 0), 0.005)

# Lower inner storage shelf & slatted wooden produce crate tucked beneath
box((0.0, 0.14, COUNTER_Z_MID - 0.04), (1.10, 0.026, 0.34), "oak", oak_dark)
# Slatted wooden crate peeking out on left side
cx, cy, cz = -0.34, 0.22, COUNTER_Z_MID - 0.04
for slat_y in (cy - 0.05, cy, cy + 0.05):
    box((cx, slat_y, cz + 0.11), (0.24, 0.032, 0.016), "oak", oak_light)
    box((cx, slat_y, cz - 0.11), (0.24, 0.032, 0.016), "oak", oak_light)
    box((cx - 0.115, slat_y, cz), (0.016, 0.032, 0.22), "oak", oak_light)
    box((cx + 0.115, slat_y, cz), (0.016, 0.032, 0.22), "oak", oak_light)
finish("Counter and crate")


# 3. Sagging striped linen awning + scalloped valance + stitched patch + rope lashings
AWNING_W = 1.56
STRIPES = 9
STRIPE_W = AWNING_W / STRIPES
STRIPE_COLORS = [
    (0.88, 0.56, 0.45),  # warm coral-terracotta from market.png
    (0.98, 0.95, 0.89),  # warm ivory cream
]
UNDER_COLORS = [
    (0.68, 0.41, 0.33),
    (0.85, 0.80, 0.73),
]


def awning_pt(x, t, side=1, lift=0.0):
    broad = max(0.0, 1.0 - (x / (AWNING_W * 0.52)) ** 2)
    along = (x + AWNING_W * 0.5) / STRIPE_W
    panel = sin(pi * (along - int(along)))
    belly = sin(pi * t)
    near_post = exp(-((abs(x) - POST_X) ** 2) / 0.016)
    y = (
        RIDGE_Y + 0.025
        - t * 0.38
        - belly * (0.072 * broad + 0.012 * panel)
        + 0.012 * near_post * t * t
        + lift
    )
    z = side * t * (POST_Z + 0.16)
    return (x, y, z)


T_STEPS = 7
for side in (-1, 1):
    for si in range(STRIPES):
        x0 = -AWNING_W * 0.5 + si * STRIPE_W
        x1 = x0 + STRIPE_W
        xm = 0.5 * (x0 + x1)
        top_c = STRIPE_COLORS[si % 2]
        bot_c = UNDER_COLORS[si % 2]
        for ti in range(T_STEPS):
            t0, t1 = ti / T_STEPS, (ti + 1) / T_STEPS
            # Subtle sun bleaching near ridge
            bleach = 0.04 * (1.0 - t0)
            tc = (min(1.0, top_c[0] + bleach), min(1.0, top_c[1] + bleach), min(1.0, top_c[2] + bleach))
            for xa, xb in ((x0, xm), (xm, x1)):
                p00 = awning_pt(xa, t0, side, 0.008)
                p10 = awning_pt(xb, t0, side, 0.008)
                p11 = awning_pt(xb, t1, side, 0.008)
                p01 = awning_pt(xa, t1, side, 0.008)
                uv = [(0.1 + 0.35 * t0, 0.15), (0.1 + 0.35 * t0, 0.85), (0.1 + 0.35 * t1, 0.85), (0.1 + 0.35 * t1, 0.15)]
                if side > 0:
                    face([p00, p01, p11, p10], "lime", tc, uv)
                else:
                    face([p00, p10, p11, p01], "lime", tc, uv)
                # Underside cloth (warm shaded)
                q00 = awning_pt(xa, t0, side, -0.004)
                q10 = awning_pt(xb, t0, side, -0.004)
                q11 = awning_pt(xb, t1, side, -0.004)
                q01 = awning_pt(xa, t1, side, -0.004)
                if side > 0:
                    face([q00, q10, q11, q01], "lime", bot_c, uv)
                else:
                    face([q00, q01, q11, q10], "lime", bot_c, uv)

        # Scalloped hanging valance tab per stripe (matching market.png!)
        e0 = awning_pt(x0, 1.0, side, 0.004)
        e1 = awning_pt(x1, 1.0, side, 0.004)
        em = awning_pt(xm, 1.0, side, 0.004)
        drop_edge = 0.055
        drop_mid = 0.108
        v0 = (e0[0], e0[1] - drop_edge, e0[2] + side * 0.006)
        vm = (em[0], em[1] - drop_mid, em[2] + side * 0.012)
        v1 = (e1[0], e1[1] - drop_edge, e1[2] + side * 0.006)
        if side > 0:
            face([e0, v0, vm, em], "lime", top_c)
            face([em, vm, v1, e1], "lime", top_c)
        else:
            face([e0, em, vm, v0], "lime", top_c)
            face([em, e1, v1, vm], "lime", top_c)
        # Ink scallop hem
        nib((v0[0], v0[1], v0[2] + side * 0.005), (vm[0], vm[1], vm[2] + side * 0.005), (0, 0, side), 0.005)
        nib((vm[0], vm[1], vm[2] + side * 0.005), (v1[0], v1[1], v1[2] + side * 0.005), (0, 0, side), 0.005)

        # Rope lashing loop tying canvas to eave pole at stripe seams
        if si > 0 and si < STRIPES:
            ep = awning_pt(x0, 0.90, side, -0.005)
            rod((x0, ep[1] + 0.015, ep[2] - side * 0.025), (x0, ep[1] - 0.025, ep[2] + side * 0.025), 0.009, rope, 0.009, n=4, tile="lime")

    # Stitched linen repair patch on front right awning (signature detail from market.png!)
    if side == 1:
        pa = awning_pt(0.24, 0.80, 1, 0.015)
        pb = awning_pt(0.41, 0.80, 1, 0.015)
        pc = awning_pt(0.41, 0.97, 1, 0.015)
        pd = awning_pt(0.24, 0.97, 1, 0.015)
        face([pa, pd, pc, pb], "lime", (0.95, 0.90, 0.79))
        # Tiny cross-stitch ink marks around patch border
        for k in range(3):
            u = (k + 0.5) / 3.0
            p_top = Vector(pa).lerp(Vector(pb), u) + Vector((0, 0.004, 0.004))
            p_bot = Vector(pd).lerp(Vector(pc), u) + Vector((0, 0.004, 0.004))
            nib(p_top + Vector((0, 0.012, -0.008)), p_top - Vector((0, 0.012, -0.008)), (0, 0.7, 0.7), 0.0035)
            nib(p_bot + Vector((0, 0.012, -0.008)), p_bot - Vector((0, 0.012, -0.008)), (0, 0.7, 0.7), 0.0035)
finish("Striped linen awning")


# 4. Four woven wicker baskets on the counter (Carrots, Leeks, Apples, Eggs — from market.png!)
def wicker_basket(cx, cy, cz, r_bot, r_top, height):
    segs = 10
    for i in range(segs):
        a0 = 2.0 * pi * i / segs
        a1 = 2.0 * pi * (i + 1) / segs
        p00 = (cx + r_bot * cos(a0), cy, cz + r_bot * sin(a0))
        p10 = (cx + r_bot * cos(a1), cy, cz + r_bot * sin(a1))
        p11 = (cx + r_top * cos(a1), cy + height, cz + r_top * sin(a1))
        p01 = (cx + r_top * cos(a0), cy + height, cz + r_top * sin(a0))
        tint = wicker_base if i % 2 == 0 else (0.79, 0.63, 0.42)
        face([p00, p10, p11, p01], "straw", tint)
        # Rim collar band
        rm0 = (cx + (r_top + 0.012) * cos(a0), cy + height, cz + (r_top + 0.012) * sin(a0))
        rm1 = (cx + (r_top + 0.012) * cos(a1), cy + height, cz + (r_top + 0.012) * sin(a1))
        rm2 = (cx + (r_top + 0.012) * cos(a1), cy + height - 0.022, cz + (r_top + 0.012) * sin(a1))
        rm3 = (cx + (r_top + 0.012) * cos(a0), cy + height - 0.022, cz + (r_top + 0.012) * sin(a0))
        face([rm3, rm2, rm1, rm0], "straw", wicker_rim)
        nib((rm0[0], rm0[1] + 0.004, rm0[2]), (rm1[0], rm1[1] + 0.004, rm1[2]), (0, 1, 0), 0.0038)
    # Dark interior fill disc
    for i in range(segs):
        a0 = 2.0 * pi * i / segs
        a1 = 2.0 * pi * (i + 1) / segs
        face(
            [(cx, cy + height * 0.72, cz),
             (cx + r_top * 0.92 * cos(a0), cy + height * 0.72, cz + r_top * 0.92 * sin(a0)),
             (cx + r_top * 0.92 * cos(a1), cy + height * 0.72, cz + r_top * 0.92 * sin(a1))],
            "straw", (0.58, 0.45, 0.30),
        )


BASKET_Y = COUNTER_Y + 0.036
BASKET_Z = COUNTER_Z_MID + 0.02

# Basket 1: Carrots (left)
wicker_basket(-0.42, BASKET_Y, BASKET_Z, 0.085, 0.115, 0.095)
for ci in range(5):
    cx = -0.46 + ci * 0.022
    rod((cx, BASKET_Y + 0.08, BASKET_Z + 0.05), (cx + 0.02, BASKET_Y + 0.11, BASKET_Z - 0.06), 0.016, (0.93, 0.45, 0.18), 0.006, n=5, tile="lime")
    # Feathery carrot greens
    for li in range(2):
        rod((cx + 0.02, BASKET_Y + 0.11, BASKET_Z - 0.05),
            (cx + rand(-0.04, 0.04), BASKET_Y + 0.165, BASKET_Z - 0.09 - li * 0.02),
            0.008, (0.43, 0.62, 0.28), 0.003, n=3, tile="lime")

# Basket 2: Leeks (center-left)
wicker_basket(-0.14, BASKET_Y, BASKET_Z, 0.085, 0.115, 0.095)
for li in range(5):
    lx = -0.19 + li * 0.024
    rod((lx, BASKET_Y + 0.07, BASKET_Z + 0.01), (lx + 0.01, BASKET_Y + 0.15, BASKET_Z - 0.01), 0.015, (0.94, 0.93, 0.84), 0.014, n=5, tile="lime")
    rod((lx + 0.01, BASKET_Y + 0.15, BASKET_Z - 0.01), (lx + rand(-0.025, 0.03), BASKET_Y + 0.21, BASKET_Z - 0.02), 0.015, (0.44, 0.61, 0.34), 0.006, n=4, tile="lime")

# Basket 3: Red & gold orchard apples (center-right)
wicker_basket(0.15, BASKET_Y, BASKET_Z, 0.088, 0.118, 0.098)
for ai in range(6):
    ang = ai * (2.0 * pi / 5.0)
    r = 0.055 if ai < 5 else 0.0
    ay = BASKET_Y + (0.098 if ai < 5 else 0.125)
    ac = (0.86, 0.32, 0.25) if ai % 2 == 0 else (0.92, 0.68, 0.28)
    oval((0.15 + r * cos(ang), ay, BASKET_Z + r * sin(ang)), (0.034, 0.031, 0.034), ac, segs=7, rings=3)

# Basket 4: Cream eggs nestled in straw (right)
wicker_basket(0.43, BASKET_Y, BASKET_Z, 0.082, 0.108, 0.088)
for ei in range(5):
    ang = ei * (2.0 * pi / 4.0)
    r = 0.044 if ei < 4 else 0.0
    ey = BASKET_Y + (0.086 if ei < 4 else 0.106)
    oval((0.43 + r * cos(ang), ey, BASKET_Z + r * sin(ang)), (0.022, 0.027, 0.022), (0.98, 0.93, 0.82), segs=6, rings=3)
finish("Produce baskets")


# 5. Hanging brass & amber-glass lantern (exact marketLamp anchor at [-0.74, 0.82, 0.66])
LX, LY, LZ = -0.74, 0.82, 0.66
rod((-0.60, EAVE_Y - 0.03, POST_Z + 0.02), (LX, LY + 0.09, LZ), 0.008, iron, 0.008, n=4, tile="lime")
rod((LX, LY + 0.09, LZ), (LX, LY + 0.045, LZ), 0.006, iron, 0.006, n=4, tile="lime")
# Lit glass core
box((LX, LY, LZ), (0.068, 0.084, 0.068), "lime", (1.0, 0.86, 0.56), role=1)
# Iron frame & pyramid cap
for dx in (-0.035, 0.035):
    for dz in (-0.035, 0.035):
        rod((LX + dx, LY - 0.044, LZ + dz), (LX + dx, LY + 0.044, LZ + dz), 0.005, iron, n=4, tile="lime")
apex = (LX, LY + 0.092, LZ)
c_pts = [
    (LX - 0.048, LY + 0.044, LZ - 0.048),
    (LX + 0.048, LY + 0.044, LZ - 0.048),
    (LX + 0.048, LY + 0.044, LZ + 0.048),
    (LX - 0.048, LY + 0.044, LZ + 0.048),
]
for k in range(4):
    face([c_pts[k], c_pts[(k + 1) % 4], apex], "lime", iron, role=0)
finish("Hanging lantern")

anchor("Lamp", (LX, LY, LZ))


# 6. Bake short-range ambient occlusion into vertex colors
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
            shade = min(0.38, hits * 0.072)
            r, g, b, _ = pigment.data[idx].color
            pigment.data[idx].color = (r * (1.0 - shade), g * (1.0 - shade), b * (1.0 - 0.72 * shade), 1.0)

if "--" in sys.argv:
    image.pack()
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--") + 1])

for part in parts:
    part.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
stall = bpy.context.object
stall.name = "MarketStall"
stall.data.calc_loop_triangles()
tri_count = len(stall.data.loop_triangles)
print("MarketStall triangles:", tri_count)
assert tri_count < 8500, f"Market exceeded 8500 tris: {tri_count}"

bpy.ops.export_scene.gltf(
    filepath=str(OUTPUT),
    export_format="GLB",
    export_vertex_color="ACTIVE",
    export_image_format="JPEG",
    export_jpeg_quality=92,
)
print("Exported:", OUTPUT)
