"""
Sculpted Beatrix Potter Thatched Stone Cottage Generator (Blender 5.x).

Replicates the hero cottage from the user's Beatrix Potter floating-island inspiration:
  - cottage_hero.glb : Warm Lake District stone-and-plaster cottage with individual
                       beveled limestone masonry quoins, thick bowed golden-ochre thatched
                       roof with scalloped eaves & rolled straw ridge, twin stone chimneys
                       with terracotta pots, cozy gabled oak porch, arched plank door,
                       warm glowing mullioned windows (#ffd573 triggers dusk glow in watercolor3D.ts),
                       climbing garden roses & ivy, and potted doorstep blooms.

Sized to match `storybook3DKit.ts`'s hearth cottage (~1.5m x 1.15m footprint, ~1.95m tall)
so it drops straight into `Building3D` with chimney smoke aligned!

Run headlessly:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/build_cottage_kit.py
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Euler, noise

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "cottage_preview.png")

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


def make_vertex_color_material(name="mat_watercolor_cottage"):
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


def paint_obj(obj, base_col, shade_col=None, wash_amp=0.04, seed=1, smooth=True, unlit_glow=False):
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    if shade_col is None:
        shade_col = lerp_col(base_col, (0.30, 0.25, 0.22), 0.36)
    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    off = Vector((seed * 2.1, seed * 3.7, seed * 1.3))
    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            co = mesh.vertices[v_idx].co
            nrm = mesh.vertices[v_idx].normal if smooth else poly.normal
            if unlit_glow:
                c = base_col
            else:
                ndl = nrm.dot(sun_dir)
                c = lerp_col(shade_col, base_col, max(0.0, min(1.0, ndl * 0.62 + 0.54)))
                w = noise.noise(co * 7.5 + off) * wash_amp
                c = tuple(max(0.0, min(1.0, ch + w)) for ch in c)
            lin = srgb_to_linear(c)
            color_attr.data[loop_idx].color = (*lin, 1.0)
    mesh.materials.append(make_vertex_color_material())


def make_beveled_box(name, loc, size, rot=(0, 0, 0), bevel=0.04, segs=2, jitter=0.0, seed=1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segs, affect="EDGES")
    sx, sy, sz = size
    off = Vector((seed * 1.9, seed * 3.1, seed * 2.3))
    for v in bm.verts:
        p = v.co
        j = noise.noise(p * 3.0 + off) * jitter if jitter > 0 else 0.0
        v.co = Vector((p.x * sx * (1 + j), p.y * sy * (1 + j), p.z * sz * (1 + j)))
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = Euler(rot)
    bpy.context.collection.objects.link(obj)
    return obj


def make_ellipsoid(name, loc, scale, rot=(0, 0, 0), subdiv=3):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    sx, sy, sz = scale
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = Euler(rot)
    bpy.context.collection.objects.link(obj)
    return obj


def build_thatched_roof():
    """
    Sculpts a thick, softly bowed golden-ochre Beatrix Potter thatched roof
    with scalloped overhanging eaves, combed straw texture, and a rolled ridge cap.
    (Blender Z-up, -Y is front facing the camera/garden).
    """
    bm = bmesh.new()
    nu, nv = 34, 24

    def roof_pt(u, v, thickness=0.0):
        # u along X (-1.04..+1.04), v along Y (-0.82..+0.82)
        x = (u - 0.5) * 2.08
        y = (v - 0.5) * 1.64
        rx = abs(x / 1.04)
        ry = abs(y / 0.82)
        # Bowed cottage roof gable along Y (ridge runs along X!)
        arch = 0.72 * max(0.0, 1.0 - (ry ** 1.72))
        # Gentle organic saddle sag along X + soft hipped rounding at gable ends
        hip_droop = -0.14 * (rx ** 2.6)
        # Cozy eyebrow lift above front porch (-Y)
        brow = 0.09 * math.exp(-x * x * 5.2) * max(0.0, (-y - 0.32) * 1.8)
        # Subtle combed straw waves + scalloped eave thickness
        comb = 0.018 * math.sin(x * 16.0 + y * 3.0) + 0.014 * math.cos(y * 12.0)
        z = 0.74 + arch + hip_droop + brow + comb + thickness
        # Soft eave flare outward
        flare = 1.0 + 0.04 * (ry ** 2)
        return Vector((x * flare, y * flare, z))

    top_grid = []
    bot_grid = []
    for j in range(nv + 1):
        v = j / nv
        t_row, b_row = [], []
        for i in range(nu + 1):
            u = i / nu
            p_top = roof_pt(u, v, 0.065)
            p_bot = roof_pt(u, v, -0.055)
            t_row.append(bm.verts.new(p_top))
            b_row.append(bm.verts.new(p_bot))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for j in range(nv):
        for i in range(nu):
            bm.faces.new((top_grid[j][i], top_grid[j][i + 1], top_grid[j + 1][i + 1], top_grid[j + 1][i]))
            bm.faces.new((bot_grid[j + 1][i], bot_grid[j + 1][i + 1], bot_grid[j][i + 1], bot_grid[j][i]))

    # Stitch thick rounded thatch eaves around all 4 perimeter edges
    for i in range(nu):
        bm.faces.new((top_grid[0][i + 1], top_grid[0][i], bot_grid[0][i], bot_grid[0][i + 1]))
        bm.faces.new((top_grid[nv][i], top_grid[nv][i + 1], bot_grid[nv][i + 1], bot_grid[nv][i]))
    for j in range(nv):
        bm.faces.new((top_grid[j][0], top_grid[j + 1][0], bot_grid[j + 1][0], bot_grid[j][0]))
        bm.faces.new((top_grid[j + 1][nu], top_grid[j][nu], bot_grid[j][nu], bot_grid[j + 1][nu]))

    bm.normal_update()
    mesh = bpy.data.meshes.new("ThatchRoof")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("ThatchRoof", mesh)
    bpy.context.collection.objects.link(obj)

    # Paint golden-ochre straw thatch with darker weathered eaves & subtle combed stripes
    for poly in mesh.polygons:
        poly.use_smooth = True
    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    straw_lit = (0.90, 0.78, 0.52)
    straw_mid = (0.78, 0.64, 0.40)
    straw_deep = (0.56, 0.44, 0.28)
    eave_under = (0.38, 0.29, 0.20)

    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            co = mesh.vertices[v_idx].co
            nrm = mesh.vertices[v_idx].normal
            if nrm.z < -0.25:
                c = eave_under
            else:
                ndl = nrm.dot(sun_dir)
                stripe = math.sin(co.x * 28.0 + noise.noise(co * 4.5) * 3.0) * 0.045
                c = lerp_col(straw_deep, straw_mid, max(0.0, min(1.0, ndl * 0.7 + 0.55)))
                if ndl > 0.35:
                    c = lerp_col(c, straw_lit, (ndl - 0.35) * 1.1)
                # Slightly weathered darker straw near bottom eaves
                eave_dark = max(0.0, 1.0 - (co.z - 0.68) * 2.2)
                c = lerp_col(c, straw_deep, eave_dark * 0.42)
                c = tuple(max(0.0, min(1.0, ch + stripe)) for ch in c)
            lin = srgb_to_linear(c)
            color_attr.data[loop_idx].color = (*lin, 1.0)
    mesh.materials.append(make_vertex_color_material())
    return obj


def add_window(objs, loc, rot_z, w=0.25, h=0.27):
    """Adds a cozy mullioned glowing cottage window with warm oak frame & sill."""
    rot = (0.0, 0.0, rot_z)
    mat = Euler(rot).to_matrix()

    def off(lx, ly, lz):
        v = mat @ Vector((lx, ly, lz))
        return (loc[0] + v.x, loc[1] + v.y, loc[2] + v.z)

    # Dark timber outer frame
    frame = make_beveled_box("WinFrame", off(0, -0.015, 0), (w + 0.06, 0.055, h + 0.06), rot, bevel=0.08)
    paint_obj(frame, (0.38, 0.29, 0.21), (0.24, 0.18, 0.13), seed=1)
    objs.append(frame)

    # Warm glowing window pane (#ffd573 triggers dusk glow in watercolor3D.ts!)
    pane = make_beveled_box("WinPane", off(0, -0.036, 0), (w, 0.02, h), rot, bevel=0.0)
    paint_obj(pane, (1.0, 0.84, 0.45), unlit_glow=True)
    objs.append(pane)

    # Delicate oak mullions (crossbars) + projecting stone/oak sill
    m_v = make_beveled_box("MulV", off(0, -0.048, 0), (0.022, 0.022, h + 0.02), rot, bevel=0.05)
    m_h = make_beveled_box("MulH", off(0, -0.048, 0), (w + 0.02, 0.022, 0.022), rot, bevel=0.05)
    sill = make_beveled_box("WinSill", off(0, -0.056, -h * 0.54), (w + 0.10, 0.085, 0.042), rot, bevel=0.12)
    paint_obj(m_v, (0.52, 0.39, 0.27), seed=2)
    paint_obj(m_h, (0.52, 0.39, 0.27), seed=3)
    paint_obj(sill, (0.82, 0.76, 0.65), seed=4)
    objs.extend([m_v, m_h, sill])


def build_cottage():
    """
    Blender Z-up, -Y is front (becomes +Z in Three.js after glTF export).
    """
    objs = []
    rng = random.Random(709)

    stone_pal = [
        (0.87, 0.82, 0.72),
        (0.80, 0.74, 0.63),
        (0.73, 0.68, 0.59),
        (0.68, 0.66, 0.62),
        (0.83, 0.77, 0.66),
    ]

    # 1. Warm lime-washed stone cottage body (softly rounded corners) + gable fills
    body = make_beveled_box("CottageBody", (0, 0, 0.44), (1.46, 1.12, 0.88), bevel=0.06, segs=2, jitter=0.02, seed=10)
    paint_obj(body, (0.91, 0.86, 0.76), (0.68, 0.63, 0.56), wash_amp=0.05, seed=10)
    objs.append(body)

    # Gable triangle fills on left & right ends (+X / -X)
    for side in (-1, 1):
        gable = make_beveled_box(
            f"Gable_{side}",
            (side * 0.69, 0, 0.96),
            (0.10, 0.88, 0.46),
            bevel=0.04,
            seed=12 + side,
        )
        # Pinch top into gable pitch
        for v in gable.data.vertices:
            if v.co.z > 0:
                v.co.y *= 0.22
        gable.data.update()
        paint_obj(gable, (0.89, 0.84, 0.74), (0.66, 0.61, 0.54), seed=14 + side)
        objs.append(gable)

    # 2. Hand-laid Lake District stone masonry courses & corner quoins
    for side_y in (-1, 1):
        for row in range(3):
            count = 7
            for i in range(count):
                x = ((i + 0.5) / count - 0.5) * 1.44 + (row % 2) * 0.04
                if side_y == -1 and abs(x) < 0.28:
                    continue  # leave doorway clear
                z = 0.09 + row * 0.145
                if row > 0 and rng.random() > 0.52:
                    continue  # organic stonework peeking through plaster
                st = make_beveled_box(
                    f"WallStone_{side_y}_{row}_{i}",
                    (x, side_y * 0.565, z),
                    (0.18 + rng.uniform(-0.02, 0.03), 0.08, 0.125),
                    (0, rng.uniform(-0.04, 0.04), 0),
                    bevel=0.14,
                    seed=100 + row * 20 + i,
                )
                paint_obj(st, stone_pal[(i + row) % len(stone_pal)], seed=100 + i)
                objs.append(st)

    # Corner stone quoins on all 4 corners
    for sx in (-1, 1):
        for sy in (-1, 1):
            for k in range(5):
                q = make_beveled_box(
                    f"Quoin_{sx}_{sy}_{k}",
                    (sx * 0.72, sy * 0.55, 0.10 + k * 0.155),
                    (0.14 if k % 2 == 0 else 0.10, 0.12 if k % 2 == 1 else 0.16, 0.135),
                    bevel=0.14,
                    seed=200 + k,
                )
                paint_obj(q, stone_pal[(k + (0 if sx > 0 else 2)) % len(stone_pal)], seed=200 + k)
                objs.append(q)

    # 3. Sculpted bowed golden-ochre thatched roof + rolled ridge straw bolster
    objs.append(build_thatched_roof())
    ridge = make_beveled_box("ThatchRidge", (0, 0, 1.49), (1.72, 0.24, 0.14), bevel=0.22, segs=3, jitter=0.05, seed=31)
    paint_obj(ridge, (0.86, 0.73, 0.46), (0.60, 0.48, 0.30), wash_amp=0.05, seed=31)
    objs.append(ridge)

    # 4. Twin Lake District stone chimneys with corbelled crowns & terracotta pots (matching hero inspiration!)
    for idx, cx in enumerate((-0.66, 0.66)):
        chim = make_beveled_box(f"Chimney_{idx}", (cx, 0.06, 1.38), (0.26, 0.26, 0.86), bevel=0.08, jitter=0.03, seed=40 + idx)
        paint_obj(chim, stone_pal[idx], seed=40 + idx)
        cap = make_beveled_box(f"ChimCap_{idx}", (cx, 0.06, 1.82), (0.32, 0.32, 0.075), bevel=0.12, seed=44 + idx)
        paint_obj(cap, stone_pal[2], seed=44 + idx)
        pot = make_ellipsoid(f"ChimPot_{idx}", (cx, 0.06, 1.94), (0.062, 0.062, 0.115), subdiv=2)
        paint_obj(pot, (0.78, 0.47, 0.34), (0.54, 0.31, 0.22), seed=48 + idx)
        objs.extend([chim, cap, pot])

    # 5. Cozy gabled timber-and-thatch entrance porch + arched oak plank door (-Y front)
    porch_l = make_beveled_box("PorchPostL", (-0.23, -0.72, 0.30), (0.065, 0.065, 0.60), bevel=0.12, seed=51)
    porch_r = make_beveled_box("PorchPostR", (0.23, -0.72, 0.30), (0.065, 0.065, 0.60), bevel=0.12, seed=52)
    paint_obj(porch_l, (0.50, 0.36, 0.24), seed=51)
    paint_obj(porch_r, (0.50, 0.36, 0.24), seed=52)
    objs.extend([porch_l, porch_r])

    # Small pitched porch hood
    for s in (-1, 1):
        hood = make_beveled_box(
            f"PorchHood_{s}",
            (s * 0.15, -0.66, 0.67),
            (0.32, 0.34, 0.075),
            (0.0, s * 0.48, 0.0),
            bevel=0.14,
            seed=55 + s,
        )
        paint_obj(hood, (0.80, 0.66, 0.42), (0.55, 0.43, 0.27), seed=55 + s)
        objs.append(hood)

    # Arched oak plank door & stone doorstep
    door_bg = make_beveled_box("DoorFrame", (0, -0.56, 0.31), (0.42, 0.06, 0.60), bevel=0.06, seed=60)
    paint_obj(door_bg, (0.31, 0.22, 0.16), seed=60)
    objs.append(door_bg)
    for k in range(-2, 3):
        plank = make_beveled_box(f"DoorPlank_{k}", (k * 0.072, -0.59, 0.30), (0.066, 0.036, 0.56), bevel=0.08, seed=62 + k)
        paint_obj(plank, (0.60, 0.44, 0.30) if k % 2 == 0 else (0.52, 0.38, 0.26), seed=62 + k)
        objs.append(plank)
    step = make_beveled_box("DoorStep", (0, -0.69, 0.04), (0.56, 0.24, 0.08), bevel=0.14, seed=68)
    paint_obj(step, stone_pal[0], seed=68)
    objs.append(step)

    # 6. Warm glowing mullioned windows on front, sides & back
    add_window(objs, (-0.47, -0.56, 0.48), 0.0, 0.24, 0.25)
    add_window(objs, (0.47, -0.56, 0.48), 0.0, 0.24, 0.25)
    add_window(objs, (-0.73, 0.0, 0.48), -math.pi * 0.5, 0.26, 0.26)
    add_window(objs, (0.73, 0.0, 0.48), math.pi * 0.5, 0.26, 0.26)
    add_window(objs, (0.0, 0.56, 0.50), math.pi, 0.28, 0.26)

    # 7. Foundation mossy shrubs & climbing pink cottage roses flanking the doorway
    shrub_spots = [
        (-0.56, -0.62, 0.14, 0.18),
        (0.58, -0.62, 0.13, 0.16),
        (-0.36, -0.64, 0.10, 0.11),
        (0.36, -0.64, 0.10, 0.11),
        (-0.76, -0.35, 0.15, 0.16),
    ]
    for idx, (sx, sy, sz, sr) in enumerate(shrub_spots):
        bush = make_ellipsoid(f"Shrub_{idx}", (sx, sy, sz), (sr, sr * 0.85, sr * 0.78), subdiv=3)
        paint_obj(bush, (0.52, 0.64, 0.36), (0.34, 0.45, 0.25), wash_amp=0.06, seed=80 + idx)
        objs.append(bush)
        for b in range(4):
            ang = b * 1.6 + idx
            bl = make_ellipsoid(
                f"Rose_{idx}_{b}",
                (sx + math.cos(ang) * sr * 0.72, sy - sr * 0.62, sz + sr * 0.38 + (b % 2) * 0.04),
                (0.032, 0.028, 0.032),
                subdiv=2,
            )
            paint_obj(bl, (0.95, 0.72, 0.68) if b % 2 == 0 else (0.98, 0.94, 0.84), seed=90 + b)
            objs.append(bl)

    # Join & export
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = "cottage_hero"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    out_path = os.path.join(OUT_DIR, "cottage_hero.glb")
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


def render_preview(cottage):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 768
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
    cam_data.lens = 50
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (1.85, -3.15, 1.65)
    direction = Vector((0.0, 0.0, 0.82)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)
    print(f"Rendered preview to {PREVIEW_PATH}")


def main():
    clear_scene()
    cottage = build_cottage()
    render_preview(cottage)


if __name__ == "__main__":
    main()
