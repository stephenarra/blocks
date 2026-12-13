"""
Sculpted Beatrix Potter Seated Brook Fisherman Hero Asset Generator (Blender 5.x).

Replicates the Nano Banana Sheet 3 (`villagers_character_sheet_copper`):
  - fisher_hero.glb : Seated countryside fisherman in weathered wide-brimmed felt hat,
                      knotted neckerchief, sage-olive lapel jacket with elbow patches,
                      patched trousers, laced brown leather boots, sitting on a sculpted
                      mossy limestone boulder with a woven wicker creel beside him.

Aligned to `villagers3D.ts` local coordinates (Y-up in glTF, +Z forward, ~0.85m tall
before PaintedVillage's 0.52 scale) so the animated bamboo fishing rod & bobbing
float attach cleanly to his hands at (0.04, 0.37, 0.23).

Run headlessly:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/build_fisherman_kit.py
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Euler, noise

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "fisherman_preview.png")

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


def make_vertex_color_material(name="mat_watercolor_fisher"):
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
        bsdf.inputs["Roughness"].default_value = 0.92
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    return mat


def paint_obj(obj, base_col, shade_col=None, wash_amp=0.04, seed=1):
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = True
    if shade_col is None:
        shade_col = lerp_col(base_col, (0.28, 0.24, 0.22), 0.38)
    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    off = Vector((seed * 2.1, seed * 3.7, seed * 1.3))
    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            co = mesh.vertices[v_idx].co
            nrm = mesh.vertices[v_idx].normal
            ndl = nrm.dot(sun_dir)
            c = lerp_col(shade_col, base_col, max(0.0, min(1.0, ndl * 0.6 + 0.55)))
            w = noise.noise(co * 9.0 + off) * wash_amp
            lin = srgb_to_linear(tuple(max(0.0, min(1.0, ch + w)) for ch in c))
            color_attr.data[loop_idx].color = (*lin, 1.0)
    mesh.materials.append(make_vertex_color_material())


def add_ellipsoid(name, loc, scale, rot=(0, 0, 0), subdiv=3, warp_fn=None):
    """Creates a smooth organic ellipsoid in Blender Z-up space."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    sx, sy, sz = scale
    for v in bm.verts:
        p = v.co
        x, y, z = p.x * sx, p.y * sy, p.z * sz
        if warp_fn:
            x, y, z = warp_fn(x, y, z, p)
        v.co = Vector((x, y, z))
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = Euler(rot)
    bpy.context.collection.objects.link(obj)
    return obj


def catmull_rom(pts, subdivs=3):
    vecs = [Vector(p) for p in pts]
    if len(vecs) < 3:
        return vecs
    out = []
    n = len(vecs)
    for i in range(n - 1):
        p0, p1 = vecs[max(0, i - 1)], vecs[i]
        p2, p3 = vecs[i + 1], vecs[min(n - 1, i + 2)]
        steps = subdivs if i < n - 2 else subdivs + 1
        for k in range(steps):
            t = k / subdivs
            t2, t3 = t * t, t * t * t
            out.append(
                0.5 * (
                    2.0 * p1
                    + (-p0 + p2) * t
                    + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                    + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
                )
            )
    return out


def add_limb_tube(name, points, radii, sides=14):
    """Creates a smooth Catmull-Rom organic sleeve/trouser tube with soft rounded ends."""
    smooth_pts = catmull_rom(points, 3)
    r0, r1 = radii[0], radii[-1]
    n_pts = len(smooth_pts)
    smooth_radii = [r0 + (r1 - r0) * (i / max(1, n_pts - 1)) for i in range(n_pts)]
    bm = bmesh.new()
    rings = []
    for i, (p, rad) in enumerate(zip(smooth_pts, smooth_radii)):
        if i == 0:
            tan = (smooth_pts[1] - p).normalized()
        elif i == n_pts - 1:
            tan = (p - smooth_pts[i - 1]).normalized()
        else:
            tan = (smooth_pts[i + 1] - smooth_pts[i - 1]).normalized()
        ref = Vector((1, 0, 0)) if abs(tan.z) > 0.92 else Vector((0, 0, 1))
        sx = tan.cross(ref).normalized()
        sy = sx.cross(tan).normalized()
        # Gently round the very first and last rings so shoulders/cuffs never look sharply chopped
        cap_taper = 0.88 if (i == 0 or i == n_pts - 1) else 1.0
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.tau
            fold = 1.0 + 0.03 * math.sin(ang * 3.0 + i * 0.9)
            ring.append(bm.verts.new(p + (sx * math.cos(ang) + sy * math.sin(ang)) * (rad * fold * cap_taper)))
        rings.append(ring)

    for i in range(n_pts - 1):
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_mossy_seat_rock():
    """Sculpted Lake District mossy boulder seat matching Sheet 3."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    off = Vector((11.3, 7.1, 4.9))
    rx, ry, rz = 0.245, 0.215, 0.148
    for v in bm.verts:
        p = v.co
        n1 = noise.noise(p * 1.9 + off) * 0.13
        n2 = noise.noise(p * 4.2 + off) * 0.045
        strata = math.sin(p.z * 6.0 + n1 * 4.0) * 0.055
        d = 1.0 + n1 + n2 + strata
        x, y, z = p.x * rx * d, p.y * ry * d, p.z * rz * d
        if z < -rz * 0.3:
            z = -rz * 0.3 + (z + rz * 0.3) * 0.2
        if z > rz * 0.58:
            z = rz * 0.58 + (z - rz * 0.58) * 0.5
        v.co = Vector((x, y, z))
    bm.normal_update()
    mesh = bpy.data.meshes.new("SeatBoulder")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("SeatBoulder", mesh)
    obj.location = (0.0, 0.02, 0.125)
    bpy.context.collection.objects.link(obj)

    for poly in mesh.polygons:
        poly.use_smooth = True
    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            co = mesh.vertices[v_idx].co
            nrm = mesh.vertices[v_idx].normal
            ndl = nrm.dot(sun_dir)
            base = lerp_col((0.54, 0.55, 0.54), (0.87, 0.80, 0.67), max(0.0, min(1.0, ndl * 0.7 + 0.5)))
            if nrm.z > 0.58 and co.z > 0.04:
                m_n = noise.noise(co * 8.0 + off) * 0.5 + 0.5
                base = lerp_col(base, (0.61, 0.70, 0.41), max(0.0, min(1.0, (nrm.z - 0.58) * 2.8 + m_n * 0.45)) * 0.85)
            lin = srgb_to_linear(base)
            color_attr.data[loop_idx].color = (*lin, 1.0)
    mesh.materials.append(make_vertex_color_material())
    return obj


def build_wicker_creel():
    """Rounded woven Beatrix Potter wicker fishing creel beside the fisherman."""
    objs = []
    # Main tapered oval basket body
    body = add_ellipsoid(
        "CreelBody",
        (0.27, -0.05, 0.095),
        (0.105, 0.082, 0.095),
        (0.0, 0.0, -0.35),
        subdiv=3,
        warp_fn=lambda x, y, z, p: (
            x * (1.0 - max(0, p.z) * 0.14) * (1.0 + 0.025 * math.sin(p.z * 26.0)),
            y * (1.0 - max(0, p.z) * 0.14) * (1.0 + 0.025 * math.sin(p.z * 26.0)),
            max(-0.082, min(0.078, z)),
        ),
    )
    paint_obj(body, (0.80, 0.65, 0.43), (0.52, 0.39, 0.24), wash_amp=0.05, seed=11)
    objs.append(body)

    # Rounded woven lid + leather clasp strap
    lid = add_ellipsoid("CreelLid", (0.27, -0.05, 0.168), (0.098, 0.076, 0.024), (0.0, 0.0, -0.35), subdiv=3)
    paint_obj(lid, (0.85, 0.71, 0.48), (0.58, 0.44, 0.28), seed=12)
    objs.append(lid)

    strap = add_ellipsoid("CreelClasp", (0.245, -0.122, 0.145), (0.016, 0.014, 0.036), (0.15, 0.0, -0.35), subdiv=2)
    paint_obj(strap, (0.48, 0.33, 0.21), (0.31, 0.21, 0.13), seed=13)
    objs.append(strap)

    # Woven basket handle arch
    handle = add_limb_tube(
        "CreelHandle",
        [(0.22, -0.05, 0.172), (0.27, -0.05, 0.228), (0.32, -0.05, 0.172)],
        [0.010, 0.010, 0.010],
        sides=8,
    )
    paint_obj(handle, (0.64, 0.48, 0.31), (0.44, 0.32, 0.20), seed=14)
    objs.append(handle)
    return objs


def build_fisherman():
    """
    Note on coordinates:
    Blender uses Z-up, and glTF export converts Blender (X, Y, Z) -> Three.js (X, Z, -Y).
    So to face +Z in Three.js, the character faces -Y in Blender!
    """
    objs = []

    # 1. Sculpted mossy limestone boulder seat + wicker creel
    objs.append(build_mossy_seat_rock())
    objs.extend(build_wicker_creel())

    # 2. Seated sage-olive jacket torso + cream shirt + knotted neckerchief
    jacket = add_ellipsoid(
        "FisherJacket",
        (0.0, 0.0, 0.40),
        (0.155, 0.125, 0.175),
        (0.10, 0.0, 0.0),
        subdiv=4,
        warp_fn=lambda x, y, z, p: (
            x * (1.06 - max(0, p.z) * 0.18 + 0.035 * math.sin(p.z * 12.0)),
            y * (1.04 - max(0, p.z) * 0.14),
            z,
        ),
    )
    paint_obj(jacket, (0.54, 0.61, 0.41), (0.35, 0.41, 0.27), wash_amp=0.05, seed=21)
    objs.append(jacket)

    # Jacket coat-tail skirt draping softly onto the rock
    tail = add_ellipsoid("JacketTail", (0.0, 0.03, 0.255), (0.165, 0.135, 0.055), (0.08, 0.0, 0.0), subdiv=3)
    paint_obj(tail, (0.50, 0.57, 0.38), (0.33, 0.39, 0.25), seed=22)
    objs.append(tail)

    # Cream undershirt V-front + warm knotted neckerchief
    shirt = add_ellipsoid("CreamShirt", (0.0, -0.095, 0.455), (0.055, 0.045, 0.115), (0.12, 0.0, 0.0), subdiv=3)
    paint_obj(shirt, (0.95, 0.91, 0.82), (0.76, 0.71, 0.62), seed=23)
    objs.append(shirt)

    scarf = add_ellipsoid("Neckerchief", (0.0, -0.035, 0.555), (0.095, 0.095, 0.032), (0.15, 0.0, 0.0), subdiv=3)
    paint_obj(scarf, (0.86, 0.80, 0.65), (0.64, 0.57, 0.44), seed=24)
    objs.append(scarf)
    knot = add_ellipsoid("ScarfKnot", (0.0, -0.118, 0.515), (0.032, 0.024, 0.052), (0.12, 0.0, 0.0), subdiv=2)
    paint_obj(knot, (0.84, 0.77, 0.62), (0.62, 0.55, 0.42), seed=25)
    objs.append(knot)

    # 3. Sculpted continuous bent legs (thigh -> knee -> calf -> ankle cuff) + knee patches & boots
    for side in (-1, 1):
        leg = add_limb_tube(
            f"Leg_{side}",
            [
                (side * 0.075, -0.01, 0.275),
                (side * 0.084, -0.145, 0.268),
                (side * 0.086, -0.238, 0.235),
                (side * 0.086, -0.258, 0.150),
                (side * 0.086, -0.274, 0.072),
            ],
            [0.064, 0.056, 0.052, 0.046, 0.042],
            sides=14,
        )
        paint_obj(leg, (0.57, 0.51, 0.39), (0.38, 0.33, 0.25), wash_amp=0.05, seed=30 + side)
        objs.append(leg)

        # Warm chestnut trouser knee patch sitting flush on the bent knee
        patch = add_ellipsoid(f"KneePatch_{side}", (side * 0.086, -0.252, 0.228), (0.032, 0.018, 0.034), (0.45, 0.0, 0.0), subdiv=2)
        paint_obj(patch, (0.62, 0.46, 0.33), (0.43, 0.31, 0.22), seed=37 + side)
        objs.append(patch)

        # Sculpted rounded leather ankle boot
        boot = add_ellipsoid(
            f"Boot_{side}",
            (side * 0.088, -0.312, 0.044),
            (0.050, 0.092, 0.046),
            (0.0, 0.0, side * -0.08),
            subdiv=3,
            warp_fn=lambda x, y, z, p: (x, y, max(-0.042, z)),
        )
        paint_obj(boot, (0.47, 0.32, 0.22), (0.29, 0.19, 0.13), seed=40 + side)
        objs.append(boot)

    # 4. Sculpted bent arms with rounded shoulders reaching forward to hold the bamboo rod
    for side, pts, sd in [
        (1, [(0.115, -0.005, 0.505), (0.148, -0.095, 0.415), (0.072, -0.215, 0.372)], 51),
        (-1, [(-0.115, -0.005, 0.505), (-0.132, -0.095, 0.412), (-0.022, -0.205, 0.372)], 52),
    ]:
        sh = add_ellipsoid(f"Shoulder_{side}", (side * 0.115, -0.005, 0.502), (0.054, 0.054, 0.052), subdiv=3)
        paint_obj(sh, (0.52, 0.59, 0.39), (0.34, 0.40, 0.26), wash_amp=0.04, seed=sd)
        arm = add_limb_tube(f"Arm_{side}", pts, [0.050, 0.044, 0.036], sides=14)
        paint_obj(arm, (0.52, 0.59, 0.39), (0.34, 0.40, 0.26), wash_amp=0.05, seed=sd)
        objs.extend([sh, arm])

    # Warm clasped hands gripping the rod
    hand_r = add_ellipsoid("HandR", (0.055, -0.23, 0.372), (0.038, 0.036, 0.034), subdiv=3)
    hand_l = add_ellipsoid("HandL", (-0.005, -0.218, 0.372), (0.036, 0.034, 0.032), subdiv=3)
    paint_obj(hand_r, (0.94, 0.78, 0.65), (0.76, 0.58, 0.47), seed=53)
    paint_obj(hand_l, (0.94, 0.78, 0.65), (0.76, 0.58, 0.47), seed=54)
    objs.extend([hand_r, hand_l])

    # 5. Friendly storybook head (silver-grey side hair, rosy cheeks, warm nose & eyes)
    head = add_ellipsoid("FisherHead", (0.0, -0.02, 0.668), (0.118, 0.122, 0.128), (0.08, 0.0, 0.0), subdiv=4)
    paint_obj(head, (0.95, 0.80, 0.68), (0.78, 0.60, 0.49), wash_amp=0.03, seed=61)
    objs.append(head)

    nose = add_ellipsoid("Nose", (0.0, -0.140, 0.658), (0.022, 0.024, 0.020), subdiv=2)
    paint_obj(nose, (0.91, 0.71, 0.59), (0.74, 0.54, 0.44), seed=62)
    objs.append(nose)

    # Silver-white hair tufts at back & sides under hat brim (matching Sheet 3!)
    hair = add_ellipsoid("SilverHair", (0.0, 0.015, 0.685), (0.122, 0.112, 0.105), subdiv=3)
    paint_obj(hair, (0.85, 0.83, 0.79), (0.62, 0.60, 0.58), seed=63)
    objs.append(hair)

    for side in (-1, 1):
        eye = add_ellipsoid(f"Eye_{side}", (side * 0.042, -0.126, 0.682), (0.013, 0.011, 0.015), subdiv=2)
        paint_obj(eye, (0.20, 0.15, 0.12), (0.12, 0.09, 0.07), wash_amp=0.0, seed=64)
        cheek = add_ellipsoid(f"Cheek_{side}", (side * 0.058, -0.108, 0.648), (0.024, 0.014, 0.017), subdiv=2)
        paint_obj(cheek, (0.89, 0.61, 0.53), (0.76, 0.48, 0.42), wash_amp=0.02, seed=65)
        ear = add_ellipsoid(f"Ear_{side}", (side * 0.112, -0.015, 0.662), (0.022, 0.020, 0.028), subdiv=2)
        paint_obj(ear, (0.93, 0.77, 0.64), (0.75, 0.57, 0.46), seed=66)
        objs.extend([eye, cheek, ear])

    # 6. Weathered wide-brimmed felt hat (softly pinched crown + wavy organic brim + ribbon band)
    brim = add_ellipsoid(
        "HatBrim",
        (0.0, -0.012, 0.742),
        (0.235, 0.242, 0.022),
        (-0.08, 0.0, 0.0),
        subdiv=4,
        warp_fn=lambda x, y, z, p: (
            x,
            y,
            z - 0.024 * (p.x * p.x + p.y * p.y) + 0.014 * math.cos(math.atan2(p.y, p.x) * 2.0),
        ),
    )
    paint_obj(brim, (0.68, 0.61, 0.46), (0.46, 0.40, 0.30), wash_amp=0.05, seed=71)
    objs.append(brim)

    crown = add_ellipsoid(
        "HatCrown",
        (0.0, -0.008, 0.798),
        (0.125, 0.132, 0.082),
        (-0.08, 0.0, 0.0),
        subdiv=4,
        warp_fn=lambda x, y, z, p: (
            x * (1.0 - max(0, p.z) * 0.18),
            y * (1.0 - max(0, p.z) * 0.12),
            z - (0.022 * math.exp(-p.x * p.x * 6.0) if p.z > 0.35 else 0.0),
        ),
    )
    paint_obj(crown, (0.64, 0.57, 0.43), (0.44, 0.38, 0.28), wash_amp=0.05, seed=72)
    objs.append(crown)

    band = add_ellipsoid("HatBand", (0.0, -0.010, 0.756), (0.128, 0.134, 0.018), (-0.08, 0.0, 0.0), subdiv=3)
    paint_obj(band, (0.43, 0.35, 0.25), (0.29, 0.23, 0.16), seed=73)
    objs.append(band)

    # Join and export
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = "fisher_hero"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    out_path = os.path.join(OUT_DIR, "fisher_hero.glb")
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


def render_preview(fisher):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 960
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
    cam_data.lens = 55
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.95, -1.65, 0.72)
    direction = Vector((0.04, -0.05, 0.40)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)
    print(f"Rendered preview to {PREVIEW_PATH}")


def main():
    clear_scene()
    fisher = build_fisherman()
    render_preview(fisher)


if __name__ == "__main__":
    main()
