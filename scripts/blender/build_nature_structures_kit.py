"""
Sculpted Beatrix Potter Lake District Trees & Footbridge Kit Generator (Blender 5.x).

Replicates the Nano Banana Sheet 2 (`beatrix_potter_countryside_sheet`):
  - footbridge.glb    : Arched Lake District dry-stone footbridge with individual voussoirs,
                        staggered limestone courses, rounded coping stones & mossy crevices
  - willow_trunk.glb  : Gnarled, root-flared twisting willow trunk & sweeping boughs
  - willow_crown.glb  : Cascading golden-sage weeping willow frond curtains (for wind sway)
  - blossom_trunk.glb : Slender curved apple tree trunk & spreading twigs
  - blossom_crown.glb : Airy spring apple blossom clouds (5-petal creamy-white/blush blooms + sage leaves)

Exports vertex-colored .glb meshes (COLOR_0) ready for Blocks' `watercolor3D.ts`
and renders a studio preview PNG (`nature_structures_preview.png`).

Run headlessly:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/build_nature_structures_kit.py
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix, noise

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "nature_structures_preview.png")

os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c):
    return tuple(
        v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c
    )


def lerp_col(a, b, t):
    t = max(0.0, min(1.0, t))
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def make_vertex_color_material(name="mat_watercolor_kit"):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if bsdf:
        vcol = nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.94
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    return mat


def paint_mesh_vertex_colors(mesh, color_fn, smooth=True):
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            co = mesh.vertices[v_idx].co
            nrm = mesh.vertices[v_idx].normal if smooth else poly.normal
            srgb = color_fn(co, nrm)
            lin = srgb_to_linear(tuple(max(0.0, min(1.0, c)) for c in srgb))
            color_attr.data[loop_idx].color = (*lin, 1.0)
    mesh.materials.append(make_vertex_color_material())


def catmull_rom_chain(pts, subdivs=3):
    """Smoothly subdivides a 3D polyline into a graceful curved spline."""
    vecs = [Vector(p) for p in pts]
    if len(vecs) < 3:
        return vecs
    out = []
    n = len(vecs)
    for i in range(n - 1):
        p0 = vecs[max(0, i - 1)]
        p1 = vecs[i]
        p2 = vecs[i + 1]
        p3 = vecs[min(n - 1, i + 2)]
        steps = subdivs if i < n - 2 else subdivs + 1
        for k in range(steps):
            t = k / subdivs
            t2 = t * t
            t3 = t2 * t
            pt = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pt)
    return out


def make_tapered_tube(name, points, radii, sides=8, bark_jitter=0.0, smooth_subdiv=3):
    """Creates a smooth organic tapered branch/trunk mesh along 3D points (Blender Z-up)."""
    if smooth_subdiv > 1 and len(points) >= 3:
        smooth_pts = catmull_rom_chain(points, smooth_subdiv)
        r0, r1 = radii[0], radii[-1]
        n_s = len(smooth_pts)
        smooth_radii = [
            r0 + (r1 - r0) * (idx / max(1, n_s - 1)) ** 0.85
            for idx in range(n_s)
        ]
        points = smooth_pts
        radii = smooth_radii
    bm = bmesh.new()
    rings = []
    n_pts = len(points)
    prev_up = Vector((0, 0, 1))

    for i, (pt, rad) in enumerate(zip(points, radii)):
        p = Vector(pt)
        if i == 0:
            tangent = (Vector(points[1]) - p).normalized()
        elif i == n_pts - 1:
            tangent = (p - Vector(points[i - 1])).normalized()
        else:
            tangent = (Vector(points[i + 1]) - Vector(points[i - 1])).normalized()

        if abs(tangent.dot(prev_up)) > 0.96:
            ref = Vector((1, 0, 0))
        else:
            ref = prev_up
        side_x = tangent.cross(ref).normalized()
        side_y = side_x.cross(tangent).normalized()

        ring = []
        for s in range(sides):
            ang = (s / sides) * math.tau
            flute = 1.0 + bark_jitter * math.sin(ang * 3.0 + i * 0.7) * (1.0 - i / max(1, n_pts - 1) * 0.6)
            offset = (side_x * math.cos(ang) + side_y * math.sin(ang)) * (rad * flute)
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(n_pts - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    # Cap ends
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bm.normal_update()

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def join_and_export(objs, glb_name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = glb_name.replace(".glb", "")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    out_path = os.path.join(OUT_DIR, glb_name)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_attributes=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported {out_path} ({len(joined.data.polygons)} tris)")
    return joined


def make_beveled_stone(name, size_xyz, seed, base_col, moss=False):
    """Creates a hand-hewn Lake District dry-stone block with subtle organic irregularities."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.14, segments=2, affect="EDGES")
    sx, sy, sz = size_xyz
    off = Vector((seed * 2.3, seed * 4.1, seed * 1.7))
    for v in bm.verts:
        p = v.co
        j = noise.noise(p * 2.8 + off) * 0.08
        v.co = Vector((p.x * sx * (1 + j), p.y * sy * (1 + j), p.z * sz * (1 + j)))
    bm.normal_update()

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    moss_col = (0.64, 0.72, 0.42)
    shade_col = lerp_col(base_col, (0.44, 0.43, 0.42), 0.45)

    def col_fn(co, nrm):
        ndl = nrm.dot(sun_dir)
        c = lerp_col(shade_col, base_col, max(0.0, min(1.0, ndl * 0.65 + 0.55)))
        if moss and nrm.z > 0.55:
            c = lerp_col(c, moss_col, 0.72)
        return c

    paint_mesh_vertex_colors(mesh, col_fn, smooth=True)
    return obj


def build_footbridge():
    """
    Arched Lake District dry-stone footbridge matching Sheet 2:
    Span along X from -1.35 to +1.35, deck height arching smoothly over the brook,
    individual curved arch voussoirs, staggered fieldstone spandrels, mossy tufts,
    and rounded coping stones.
    """
    objs = []
    rng = random.Random(901)
    stone_pal = [
        (0.89, 0.84, 0.73),  # warm cream limestone
        (0.83, 0.76, 0.63),  # honey ochre stone
        (0.76, 0.71, 0.61),  # weathered taupe
        (0.70, 0.68, 0.64),  # cool Lake District slate
        (0.85, 0.79, 0.67),  # sandstone buff
    ]

    span_half = 1.32
    bridge_w = 0.86
    arch_r = 0.86

    def deck_z(x):
        t = min(1.0, abs(x) / span_half)
        return 0.06 + 0.44 * (1.0 - t * t) ** 1.2

    def arch_z(x):
        if abs(x) >= arch_r:
            return -0.14
        return -0.14 + math.sqrt(max(0.0, arch_r * arch_r - x * x)) * 0.54

    # 1. Warm cobblestone roadbed + dark shadowed arch barrel vault underneath
    bm = bmesh.new()
    segs = 22
    top_l, top_r, bot_l, bot_r = [], [], [], []
    for i in range(segs + 1):
        u = i / segs
        x = (u * 2.0 - 1.0) * span_half
        zt = deck_z(x)
        zb = min(zt - 0.12, arch_z(x))
        hw = bridge_w * 0.44
        top_l.append(bm.verts.new((x, -hw, zt)))
        top_r.append(bm.verts.new((x, hw, zt)))
        bot_l.append(bm.verts.new((x, -hw, zb)))
        bot_r.append(bm.verts.new((x, hw, zb)))

    for i in range(segs):
        bm.faces.new((top_l[i], top_l[i + 1], top_r[i + 1], top_r[i]))  # roadbed
        bm.faces.new((bot_r[i], bot_r[i + 1], bot_l[i + 1], bot_l[i]))  # soffit
        bm.faces.new((top_l[i], bot_l[i], bot_l[i + 1], top_l[i + 1]))  # front spandrel
        bm.faces.new((top_r[i + 1], bot_r[i + 1], bot_r[i], top_r[i]))  # back spandrel
    bm.normal_update()
    core_mesh = bpy.data.meshes.new("BridgeCore")
    bm.to_mesh(core_mesh)
    bm.free()
    core_obj = bpy.data.objects.new("BridgeCore", core_mesh)
    bpy.context.collection.objects.link(core_obj)

    def core_col(co, nrm):
        if nrm.z < -0.25:
            return (0.34, 0.32, 0.30)  # deep shaded stone arch underside
        if nrm.z > 0.5:
            # Sunlit cobblestone deck with subtle warm path dust
            w = noise.noise(co * 6.0) * 0.06
            return (0.86 + w, 0.80 + w, 0.68 + w)
        return (0.64, 0.59, 0.52)  # mortar backing behind spandrel stones

    paint_mesh_vertex_colors(core_mesh, core_col, smooth=False)
    objs.append(core_obj)

    # 2. Individual curved arch voussoir stones on front & back faces
    voussoirs = 15
    for side in (-1, 1):
        y_face = side * (bridge_w * 0.46)
        for i in range(voussoirs):
            t = (i + 0.5) / voussoirs
            ang = math.pi * (1.0 - t)
            x = math.cos(ang) * arch_r
            z = -0.14 + math.sin(ang) * (arch_r * 0.54) + 0.055
            col = stone_pal[(i + (0 if side > 0 else 2)) % len(stone_pal)]
            is_key = i == voussoirs // 2
            st = make_beveled_stone(
                f"Voussoir_{side}_{i}",
                (0.14 if is_key else 0.125, 0.14, 0.16 if is_key else 0.13),
                seed=100 + i * 7 + (0 if side > 0 else 50),
                base_col=col,
                moss=(i in (3, 11)),
            )
            st.location = (x, y_face, z)
            st.rotation_euler = Euler((0.0, -(ang - math.pi * 0.5) * 0.65, 0.0))
            objs.append(st)

    # 3. Staggered dry-stone parapet courses & rounded coping stones along both sides
    for side in (-1, 1):
        y_wall = side * (bridge_w * 0.44)
        for row in range(2):
            count = 13 if row == 0 else 12
            for i in range(count):
                u = (i + 0.5 + (row * 0.25 - 0.125)) / count
                x = (u * 2.0 - 1.0) * (span_half - 0.06)
                z_base = deck_z(x) + 0.05 + row * 0.125
                col = stone_pal[rng.randint(0, len(stone_pal) - 1)]
                w = (span_half * 2.0 / count) * (1.03 + rng.uniform(-0.03, 0.03))
                st = make_beveled_stone(
                    f"Parapet_{side}_{row}_{i}",
                    (w, 0.17, 0.135),
                    seed=300 + row * 100 + i * 13 + (0 if side > 0 else 700),
                    base_col=col,
                    moss=(row == 1 and i in (2, 6, 9)),
                )
                slope = (deck_z(x + 0.05) - deck_z(x - 0.05)) / 0.1
                st.location = (x, y_wall, z_base)
                st.rotation_euler = Euler((0.0, -math.atan(slope), rng.uniform(-0.03, 0.03)))
                objs.append(st)

        # Rounded limestone coping cap stones crowning the parapet
        cope_count = 11
        for i in range(cope_count):
            u = (i + 0.5) / cope_count
            x = (u * 2.0 - 1.0) * (span_half - 0.05)
            z_top = deck_z(x) + 0.305
            col = stone_pal[i % 2]
            st = make_beveled_stone(
                f"Coping_{side}_{i}",
                ((span_half * 2.0 / cope_count) * 0.96, 0.20, 0.075),
                seed=800 + i * 11 + (0 if side > 0 else 200),
                base_col=col,
                moss=(i in (3, 7)),
            )
            slope = (deck_z(x + 0.05) - deck_z(x - 0.05)) / 0.1
            st.location = (x, y_wall, z_top)
            st.rotation_euler = Euler((0.0, -math.atan(slope), 0.0))
            objs.append(st)

        # Stout end abutment piers
        for end in (-1, 1):
            px = end * (span_half - 0.03)
            pz = deck_z(px) + 0.14
            pier = make_beveled_stone(
                f"Pier_{side}_{end}",
                (0.24, 0.24, 0.34),
                seed=950 + side * 10 + end,
                base_col=stone_pal[0],
                moss=True,
            )
            pier.location = (px, y_wall, pz)
            objs.append(pier)

    return join_and_export(objs, "footbridge.glb")


def build_weeping_willow():
    """
    Graceful Beatrix Potter Weeping Willow matching Sheet 2:
    - willow_trunk.glb: Gnarled, root-flared twisting trunk + sweeping boughs
    - willow_crown.glb: Lush golden-sage cascading frond ribbons (sways cleanly in wind)
    """
    rng = random.Random(1207)
    bark_objs = []
    crown_objs = []

    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    bark_lit = (0.64, 0.52, 0.39)
    bark_mid = (0.48, 0.37, 0.27)
    bark_shade = (0.35, 0.27, 0.21)
    moss_base = (0.56, 0.65, 0.36)

    def bark_color(co, nrm):
        ndl = nrm.dot(sun_dir)
        c = lerp_col(bark_shade, bark_lit, max(0.0, min(1.0, ndl * 0.65 + 0.52)))
        furrow = noise.noise(Vector((co.x * 11, co.y * 11, co.z * 3.5))) * 0.08
        c = (c[0] + furrow, c[1] + furrow * 0.85, c[2] + furrow * 0.7)
        if co.z < 0.32 and nrm.z > 0.2:
            c = lerp_col(c, moss_base, (1.0 - co.z / 0.32) * 0.55)
        return c

    # Gnarled sinuous main trunk (Z-up)
    trunk_pts = [
        (0.0, 0.0, -0.06),
        (0.05, 0.02, 0.42),
        (-0.04, -0.03, 0.92),
        (0.06, 0.02, 1.38),
        (0.02, 0.04, 1.72),
    ]
    trunk_r = [0.24, 0.165, 0.135, 0.115, 0.085]
    trunk = make_tapered_tube("WillowTrunk", trunk_pts, trunk_r, sides=12, bark_jitter=0.14)
    paint_mesh_vertex_colors(trunk.data, bark_color, smooth=True)
    bark_objs.append(trunk)

    # Flared spreading surface roots gripping the riverbank
    for i in range(6):
        a = (i / 6.0) * math.tau + rng.uniform(-0.2, 0.2)
        reach = 0.44 + rng.uniform(0.0, 0.16)
        r_pts = [
            (math.cos(a) * 0.10, math.sin(a) * 0.10, 0.26),
            (math.cos(a) * reach * 0.55, math.sin(a) * reach * 0.55, 0.10),
            (math.cos(a) * reach, math.sin(a) * reach, -0.03),
        ]
        rt = make_tapered_tube(f"WillowRoot_{i}", r_pts, [0.075, 0.048, 0.018], sides=7, bark_jitter=0.08)
        paint_mesh_vertex_colors(rt.data, bark_color, smooth=True)
        bark_objs.append(rt)

    # 8 sinuous overarching boughs
    bough_tips = []
    for i in range(8):
        a = (i / 8.0) * math.tau + rng.uniform(-0.22, 0.22)
        reach = 1.25 + rng.uniform(0.0, 0.48)
        peak = 2.25 + rng.uniform(0.0, 0.42)
        dx, dy = math.cos(a), math.sin(a)
        pts = [
            (0.02, 0.02, 1.48),
            (dx * reach * 0.38, dy * reach * 0.38, peak * 0.86),
            (dx * reach * 0.78, dy * reach * 0.78, peak),
            (dx * reach * 1.08, dy * reach * 1.08, peak - 0.32),
        ]
        br = make_tapered_tube(f"WillowBough_{i}", pts, [0.075, 0.052, 0.034, 0.016], sides=8, bark_jitter=0.08)
        paint_mesh_vertex_colors(br.data, bark_color, smooth=True)
        bark_objs.append(br)
        bough_tips.append((a, reach, peak))

    # Lush cascading golden-sage watercolor willow canopy:
    # Rounded feathery upper foliage clusters + slender tapered leaf-tuft tendrils
    willow_lit = (0.81, 0.85, 0.55)   # sunlit golden-sage willow
    willow_mid = (0.64, 0.73, 0.44)   # soft English willow green
    willow_deep = (0.44, 0.55, 0.34)  # shaded interior sage

    bm_crown = bmesh.new()

    def add_leaf_tuft(cx, cy, cz, yaw, length, width, droop):
        dx, dy = math.cos(yaw), math.sin(yaw)
        px, py = -dy, dx
        v0 = bm_crown.verts.new((cx, cy, cz))
        v1 = bm_crown.verts.new((cx + dx * length * 0.45 + px * width, cy + dy * length * 0.45 + py * width, cz - droop * 0.38))
        v2 = bm_crown.verts.new((cx + dx * length, cy + dy * length, cz - droop))
        v3 = bm_crown.verts.new((cx + dx * length * 0.45 - px * width, cy + dy * length * 0.45 - py * width, cz - droop * 0.38))
        bm_crown.faces.new((v0, v1, v2, v3))

    for b_idx, (a, reach, peak) in enumerate(bough_tips):
        # 1. Soft domed upper willow foliage sprays veiling the arching boughs
        for u in range(18):
            ua = a + rng.uniform(-0.55, 0.55)
            ur = rng.uniform(0.18, reach * 0.92)
            ux = math.cos(ua) * ur
            uy = math.sin(ua) * ur
            uz = peak + 0.12 + (1.0 - ur / max(0.5, reach)) * 0.36 + rng.uniform(-0.14, 0.18)
            for lf in range(5):
                la = ua + rng.uniform(-1.1, 1.1)
                add_leaf_tuft(ux, uy, uz, la, rng.uniform(0.24, 0.36), rng.uniform(0.048, 0.072), rng.uniform(0.12, 0.28))

        # 2. Delicate cascading weeping tendrils made of layered narrow willow leaf tufts
        for f in range(16):
            fa = a + rng.uniform(-0.52, 0.52)
            frac = 0.35 + rng.uniform(0.0, 0.78)
            r_xy = reach * frac
            sx = math.cos(fa) * r_xy
            sy = math.sin(fa) * r_xy
            arch = math.sin(min(1.0, frac) * math.pi * 0.85)
            sz = peak + 0.10 + arch * 0.24 + rng.uniform(-0.12, 0.12)
            drop = 0.72 + frac * 1.05 + rng.uniform(0.0, 0.48)
            out_x, out_y = math.cos(fa), math.sin(fa)
            leaves_along = 10
            prev = None
            for k in range(leaves_along):
                t = k / max(1, leaves_along - 1)
                curve_out = math.sin(t * math.pi * 0.75) * 0.15 * frac
                cx = sx + out_x * curve_out + rng.uniform(-0.03, 0.03)
                cy = sy + out_y * curve_out + rng.uniform(-0.03, 0.03)
                cz = sz - drop * t
                taper = 1.0 - t * 0.38
                # Tapered twigs share the wind transform of their leaves.
                w = .007 * taper
                pair = [bm_crown.verts.new((cx+i*w,cy+i*w*.5,cz)) for i in (-1,1)]
                if prev:
                    bm_crown.faces.new((*prev,pair[1],pair[0]))
                prev = pair
                add_leaf_tuft(
                    cx,
                    cy,
                    cz,
                    fa + (-1)**k * rng.uniform(.7, 1.55),
                    0.115 * taper,
                    0.024 * taper,
                    0.19 * taper,
                )

    bm_crown.normal_update()
    crown_mesh = bpy.data.meshes.new("WillowCrown")
    bm_crown.to_mesh(crown_mesh)
    bm_crown.free()
    crown_obj = bpy.data.objects.new("WillowCrown", crown_mesh)
    bpy.context.collection.objects.link(crown_obj)

    def willow_leaf_col(co, nrm):
        h_norm = max(0.0, min(1.0, (co.z - 0.6) / 2.2))
        rad = math.hypot(co.x, co.y)
        outer = max(0.0, min(1.0, rad / 1.45))
        n_var = noise.noise(co * 2.4) * 0.14
        t_lit = max(0.0, min(1.0, h_norm * 0.58 + outer * 0.42 + n_var))
        if t_lit < 0.45:
            return lerp_col(willow_deep, willow_mid, t_lit / 0.45)
        return lerp_col(willow_mid, willow_lit, (t_lit - 0.45) / 0.55)

    paint_mesh_vertex_colors(crown_mesh, willow_leaf_col, smooth=True)
    crown_objs.append(crown_obj)

    t_out = join_and_export(bark_objs, "willow_trunk.glb")
    c_out = join_and_export(crown_objs, "willow_crown.glb")
    return t_out, c_out


def build_blossom_tree():
    """
    Airy Spring Apple Blossom Tree matching Sheet 2:
    - blossom_trunk.glb: Slender leaning warm-taupe trunk & spreading twigs
    - blossom_crown.glb: Clouds of 5-petal creamy-white & blush blossoms + sage leaves
    """
    rng = random.Random(2053)
    wood_objs = []

    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    bark_lit = (0.62, 0.51, 0.39)
    bark_shade = (0.39, 0.31, 0.24)

    def bark_col(co, nrm):
        ndl = nrm.dot(sun_dir)
        return lerp_col(bark_shade, bark_lit, max(0.0, min(1.0, ndl * 0.65 + 0.52)))

    trunk = make_tapered_tube(
        "AppleTrunk",
        [(0.0, 0.0, -0.04), (0.04, -0.02, 0.34), (-0.02, 0.02, 0.68)],
        [0.095, 0.068, 0.052],
        sides=10,
        bark_jitter=0.09,
    )
    paint_mesh_vertex_colors(trunk.data, bark_col, smooth=True)
    wood_objs.append(trunk)

    # Spreading slender branches & blossom anchor points
    spray_centers = [(0.0, 0.0, 1.24, 9)]
    for i in range(6):
        a = (i / 6.0) * math.tau + rng.uniform(-0.28, 0.28)
        reach = 0.58 + rng.uniform(0.0, 0.26)
        tip_z = 1.06 + rng.uniform(0.0, 0.32)
        dx, dy = math.cos(a), math.sin(a)
        b_pts = [
            (0.0, 0.0, 0.60),
            (dx * reach * 0.52, dy * reach * 0.52, 0.88 + rng.uniform(0.0, 0.08)),
            (dx * reach, dy * reach, tip_z),
        ]
        br = make_tapered_tube(f"AppleBranch_{i}", b_pts, [0.036, 0.022, 0.010], sides=6)
        paint_mesh_vertex_colors(br.data, bark_col, smooth=True)
        wood_objs.append(br)
        spray_centers.append((dx * reach * 0.55, dy * reach * 0.55, 0.94, 6))
        spray_centers.append((dx * reach, dy * reach, tip_z, 10))

        for side in (-1, 1):
            a2 = a + side * rng.uniform(0.42, 0.65)
            tlen = reach * rng.uniform(0.38, 0.54)
            mx, my, mz = b_pts[1]
            tx, ty, tz = mx + math.cos(a2) * tlen, my + math.sin(a2) * tlen, mz + rng.uniform(0.16, 0.32)
            twig = make_tapered_tube(f"AppleTwig_{i}_{side}", [(mx, my, mz), (tx, ty, tz)], [0.015, 0.006], sides=5)
            paint_mesh_vertex_colors(twig.data, bark_col, smooth=True)
            wood_objs.append(twig)
            spray_centers.append((tx, ty, tz, 8))

    # Build 5-petaled creamy-white & soft-blush apple blossoms + tiny tapered sage leaves
    bm_blossom = bmesh.new()
    face_colors = []

    col_white = (0.99, 0.97, 0.94)
    col_blush = (0.97, 0.87, 0.86)
    col_gold = (0.94, 0.82, 0.46)
    col_leaf_a = (0.58, 0.69, 0.40)
    col_leaf_b = (0.69, 0.78, 0.48)

    for cx, cy, cz, count in spray_centers:
        # 4 delicate tapered sage leaves per spray
        for l in range(4):
            la = rng.uniform(0, math.tau)
            lx = cx + math.cos(la) * 0.04
            ly = cy + math.sin(la) * 0.04
            lz = cz - 0.02 + rng.uniform(-0.04, 0.04)
            dx, dy = math.cos(la), math.sin(la)
            px, py = -dy, dx
            v0 = bm_blossom.verts.new((lx, ly, lz))
            v1 = bm_blossom.verts.new((lx + dx * 0.07 + px * 0.028, ly + dy * 0.07 + py * 0.028, lz + 0.02))
            v2 = bm_blossom.verts.new((lx + dx * 0.14, ly + dy * 0.14, lz + 0.015))
            v3 = bm_blossom.verts.new((lx + dx * 0.07 - px * 0.028, ly + dy * 0.07 - py * 0.028, lz + 0.02))
            f = bm_blossom.faces.new((v0, v1, v2, v3))
            face_colors.append((f, col_leaf_a if l % 2 == 0 else col_leaf_b))

        # Clustered 5-petal apple blossoms
        for k in range(count):
            ba = rng.uniform(0, math.tau)
            br = rng.uniform(0.02, 0.25)
            bx = cx + math.cos(ba) * br
            by = cy + math.sin(ba) * br
            bz = cz + rng.uniform(-0.08, 0.12)
            rot = Euler((rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6), rng.uniform(0, math.tau))).to_matrix()
            petal_col = col_blush if k % 3 == 0 else col_white
            p_len = rng.uniform(0.048, 0.068)
            p_wid = p_len * 0.42
            center_v = bm_blossom.verts.new((bx, by, bz))

            for p_idx in range(5):
                pa = (p_idx / 5.0) * math.tau
                d_vec = rot @ Vector((math.cos(pa), math.sin(pa), 0.12))
                s_vec = rot @ Vector((-math.sin(pa), math.cos(pa), 0.0))
                v_a = bm_blossom.verts.new(Vector((bx, by, bz)) + d_vec * (p_len * 0.55) - s_vec * p_wid)
                v_tip = bm_blossom.verts.new(Vector((bx, by, bz)) + d_vec * p_len)
                v_b = bm_blossom.verts.new(Vector((bx, by, bz)) + d_vec * (p_len * 0.55) + s_vec * p_wid)
                f = bm_blossom.faces.new((center_v, v_a, v_tip, v_b))
                face_colors.append((f, petal_col))

            # Tiny golden-ochre stamen center
            g0 = bm_blossom.verts.new(Vector((bx, by, bz)) + rot @ Vector((0.014, 0, 0.012)))
            g1 = bm_blossom.verts.new(Vector((bx, by, bz)) + rot @ Vector((-0.008, 0.013, 0.012)))
            g2 = bm_blossom.verts.new(Vector((bx, by, bz)) + rot @ Vector((-0.008, -0.013, 0.012)))
            fg = bm_blossom.faces.new((g0, g1, g2))
            face_colors.append((fg, col_gold))

    bm_blossom.normal_update()
    bm_blossom.faces.ensure_lookup_table()
    # Map face index -> color before converting to mesh
    idx_to_col = {}
    for f, col in face_colors:
        idx_to_col[f.index] = col

    crown_mesh = bpy.data.meshes.new("BlossomCrown")
    bm_blossom.to_mesh(crown_mesh)
    bm_blossom.free()
    crown_obj = bpy.data.objects.new("BlossomCrown", crown_mesh)
    bpy.context.collection.objects.link(crown_obj)

    color_attr = crown_mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in crown_mesh.polygons:
        poly.use_smooth = True
        col = idx_to_col.get(poly.index, col_white)
        lin = srgb_to_linear(col)
        for loop_idx in poly.loop_indices:
            color_attr.data[loop_idx].color = (*lin, 1.0)
    crown_mesh.materials.append(make_vertex_color_material())

    t_out = join_and_export(wood_objs, "blossom_trunk.glb")
    c_out = join_and_export([crown_obj], "blossom_crown.glb")
    return t_out, c_out


def render_preview(bridge, w_trunk, w_crown, b_trunk, b_crown):
    """Renders willow, blossom tree, and dry-stone footbridge side-by-side on cream paper."""
    w_trunk.location = (-2.1, 0.2, 0.0)
    w_crown.location = (-2.1, 0.2, 0.0)
    b_trunk.location = (0.3, 0.6, 0.0)
    b_crown.location = (0.3, 0.6, 0.0)
    bridge.location = (1.65, -0.4, 0.0)
    bridge.rotation_euler = Euler((0.0, 0.0, -0.35))

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.filepath = PREVIEW_PATH
    scene.view_settings.view_transform = "Standard"

    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (*srgb_to_linear((0.97, 0.95, 0.90)), 1.0)
        bg.inputs["Strength"].default_value = 0.85

    key_data = bpy.data.lights.new("SunKey", type="SUN")
    key_data.energy = 2.4
    key_data.color = (1.0, 0.96, 0.88)
    key_obj = bpy.data.objects.new("SunKey", key_data)
    bpy.context.collection.objects.link(key_obj)
    key_obj.rotation_euler = Euler((0.72, 0.2, 0.58))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 45
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, -8.8, 2.55)
    direction = Vector((0.0, 0.0, 1.15)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)
    print(f"Rendered preview to {PREVIEW_PATH}")


def main():
    clear_scene()
    bridge = build_footbridge()
    w_trunk, w_crown = build_weeping_willow()
    b_trunk, b_crown = build_blossom_tree()
    render_preview(bridge, w_trunk, w_crown, b_trunk, b_crown)


if __name__ == "__main__":
    main()
