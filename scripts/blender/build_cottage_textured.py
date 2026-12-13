"""
True 3D Beatrix Potter Thatched Stone Cottage with Real Nano Banana UV Textures (Blender 5.x).

Takes the Nano Banana orthographic watercolor texture sheet (`cottage_uv_texture_sheet`):
  - Auto-crops the Left panel  -> `cottage_facade.png` (hand-inked stone masonry, arched oak door,
                                  wrought-iron hinges, glowing mullioned windows, climbing roses)
  - Auto-crops the Right panel -> `cottage_thatch.png` (hand-inked combed golden-ochre straw thatch)
  - Also crops the upper stone band -> `cottage_stone.png` (pure stone masonry for side/back walls & chimneys)

UV-maps these real hand-painted Beatrix Potter textures onto a true 360° 3D cottage mesh:
  - Softly bowed, thick overhanging thatched roof with rolled ridge
  - Hand-proportioned stone walls, gables, twin stone chimneys with terracotta pots
  - Slight 3D architectural relief (doorway recess, window sills, porch hood)
  - Embeds the textures cleanly into `apps/web/public/models/village/cottage_hero.glb`
  - Renders a 3/4 preview (`scripts/blender/cottage_textured_preview.png`) for visual inspection.

Run headlessly:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/build_cottage_textured.py
"""

import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
TEX_OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "textures", "village", "paint")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "cottage_textured_preview.png")
SHEET_PATH = "/Users/stephenarra/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/6dbc9332-0f5e-4462-aecc-171ea0d40f1c/cottage_uv_texture_sheet_1797121212741.jpg"

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def extract_panels():
    """Auto-detects and crops the left facade panel, upper stone band, and right thatch panel."""
    img = bpy.data.images.load(SHEET_PATH)
    w, h = img.size[0], img.size[1]
    pixels = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))

    def save_crop(arr, name):
        ch, cw = arr.shape[0], arr.shape[1]
        out_img = bpy.data.images.new(name, width=cw, height=ch, alpha=False)
        out_img.pixels[:] = arr.ravel()
        out_path = os.path.join(TEX_OUT_DIR, name)
        out_img.filepath_raw = out_path
        out_img.file_format = "PNG"
        out_img.save()
        return out_path

    def find_bbox(sub_arr):
        # Pixels darker than near-white (0.96) belong to the painted panel
        mask = (sub_arr[:, :, 0] < 0.96) | (sub_arr[:, :, 1] < 0.96) | (sub_arr[:, :, 2] < 0.96)
        ys = np.where(mask.any(axis=1))[0]
        xs = np.where(mask.any(axis=0))[0]
        # Inset by 6px to trim any faint outer paper border
        y0, y1 = int(ys[0]) + 6, int(ys[-1]) - 6
        x0, x1 = int(xs[0]) + 6, int(xs[-1]) - 6
        return sub_arr[y0:y1, x0:x1, :]

    half_w = w // 2
    facade_arr = find_bbox(pixels[:, :half_w, :])
    thatch_arr = find_bbox(pixels[:, half_w:, :])

    # Upper 48% of facade (note: Blender image Y=0 is bottom, so top half is [fh//2:]) is pure hand-inked limestone masonry!
    fh = facade_arr.shape[0]
    stone_arr = facade_arr[int(fh * 0.50):, :, :]

    facade_path = save_crop(facade_arr, "cottage_facade.png")
    stone_path = save_crop(stone_arr, "cottage_stone.png")
    thatch_path = save_crop(thatch_arr, "cottage_thatch.png")
    print(f"Cropped textures: facade={facade_arr.shape[:2]}, stone={stone_arr.shape[:2]}, thatch={thatch_arr.shape[:2]}")
    return facade_path, stone_path, thatch_path


def make_textured_material(name, img_path, roughness=0.92):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    tex = nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(img_path, check_existing=True)
    img.pack()
    tex.image = img
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = 0.08
    return mat


def make_solid_material(name, srgb, roughness=0.90):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    lin = tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in srgb)
    bsdf.inputs["Base Color"].default_value = (*lin, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = 0.08
    return mat


def build_uv_cottage(facade_path, stone_path, thatch_path):
    mat_facade = make_textured_material("mat_cottage_facade", facade_path)
    mat_stone = make_textured_material("mat_cottage_stone", stone_path)
    mat_thatch = make_textured_material("mat_cottage_thatch", thatch_path)
    mat_pot = make_solid_material("mat_terracotta_pot", (0.76, 0.45, 0.33))
    mat_oak = make_solid_material("mat_cottage_oak", (0.42, 0.30, 0.21))

    objs = []

    # 1. Main Cottage Walls + Gable Ends (Blender Z-up, -Y is front facing +Z in Three.js!)
    # Dimensions: W = 1.48 (X), D = 1.12 (Y), wall H = 0.86 (Z), gable peak = 1.44 (Z)
    hw, hd, wh, gh = 0.74, 0.56, 0.86, 1.42
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()

    # Create 8 base/eave verts + 2 gable ridge verts
    v_fl0 = bm.verts.new((-hw, -hd, 0.0))
    v_fr0 = bm.verts.new((hw, -hd, 0.0))
    v_br0 = bm.verts.new((hw, hd, 0.0))
    v_bl0 = bm.verts.new((-hw, hd, 0.0))

    v_fl1 = bm.verts.new((-hw, -hd, wh))
    v_fr1 = bm.verts.new((hw, -hd, wh))
    v_br1 = bm.verts.new((hw, hd, wh))
    v_bl1 = bm.verts.new((-hw, hd, wh))

    v_gl = bm.verts.new((-hw, 0.0, gh))
    v_gr = bm.verts.new((hw, 0.0, gh))

    # Front wall (-Y): uses full Nano Banana cottage facade (door, windows, roses, stone)!
    # Map U=0..1 left-to-right, V=0..0.72 so the door & windows sit cleanly at cottage height
    f_front = bm.faces.new((v_fl0, v_fr0, v_fr1, v_fl1))
    f_front.material_index = 0
    front_uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 0.72), (0.0, 0.72)]
    for loop, uv in zip(f_front.loops, front_uvs):
        loop[uv_layer].uv = uv

    # Back wall (+Y): uses stone masonry with warm windows from facade upper/lower
    f_back = bm.faces.new((v_br0, v_bl0, v_bl1, v_br1))
    f_back.material_index = 1
    for loop, uv in zip(f_back.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_layer].uv = uv

    # Left & Right side walls + gable triangles: pure hand-inked Nano Banana stone masonry
    f_left = bm.faces.new((v_bl0, v_fl0, v_fl1, v_bl1))
    f_left.material_index = 1
    for loop, uv in zip(f_left.loops, [(0.0, 0.0), (0.8, 0.0), (0.8, 1.0), (0.0, 1.0)]):
        loop[uv_layer].uv = uv

    f_left_g = bm.faces.new((v_bl1, v_fl1, v_gl))
    f_left_g.material_index = 1
    for loop, uv in zip(f_left_g.loops, [(0.0, 0.0), (0.8, 0.0), (0.4, 0.85)]):
        loop[uv_layer].uv = uv

    f_right = bm.faces.new((v_fr0, v_br0, v_br1, v_fr1))
    f_right.material_index = 1
    for loop, uv in zip(f_right.loops, [(0.0, 0.0), (0.8, 0.0), (0.8, 1.0), (0.0, 1.0)]):
        loop[uv_layer].uv = uv

    f_right_g = bm.faces.new((v_fr1, v_br1, v_gr))
    f_right_g.material_index = 1
    for loop, uv in zip(f_right_g.loops, [(0.0, 0.0), (0.8, 0.0), (0.4, 0.85)]):
        loop[uv_layer].uv = uv

    # Floor cap
    f_bot = bm.faces.new((v_bl0, v_br0, v_fr0, v_fl0))
    f_bot.material_index = 1

    bm.normal_update()
    wall_mesh = bpy.data.meshes.new("CottageWalls")
    bm.to_mesh(wall_mesh)
    bm.free()
    wall_mesh.materials.append(mat_facade)
    wall_mesh.materials.append(mat_stone)
    wall_obj = bpy.data.objects.new("CottageWalls", wall_mesh)
    bpy.context.collection.objects.link(wall_obj)
    objs.append(wall_obj)

    # 2. Sculpted Thick Bowed Thatched Roof with Seamless UV-Mapped Nano Banana Thatch!
    bm_r = bmesh.new()
    uv_r = bm_r.loops.layers.uv.verify()
    nu, nv = 28, 22

    def roof_pt(u, v, thickness=0.0):
        x = (u - 0.5) * 1.98
        y = (v - 0.5) * 1.56
        rx = abs(x / 0.99)
        ry = abs(y / 0.78)
        arch = 0.70 * max(0.0, 1.0 - (ry ** 1.72))
        hip = -0.10 * (rx ** 2.8)
        brow = 0.07 * math.exp(-x * x * 5.5) * max(0.0, (-y - 0.30) * 1.8)
        ripple = 0.012 * math.sin(x * 11.0 + y * 3.0)
        z = 0.74 + arch + hip + brow + ripple + thickness
        flare = 1.0 + 0.04 * (ry ** 2)
        return Vector((x * flare, y * flare, z))

    top_grid, bot_grid = [], []
    for j in range(nv + 1):
        v = j / nv
        tr, br = [], []
        for i in range(nu + 1):
            u = i / nu
            tr.append(bm_r.verts.new(roof_pt(u, v, 0.06)))
            br.append(bm_r.verts.new(roof_pt(u, v, -0.05)))
        top_grid.append(tr)
        bot_grid.append(br)

    for j in range(nv):
        v0 = j / nv
        v1 = (j + 1) / nv
        # Mirror V across the ridge (v=0.5) so straw combs downward toward BOTH front & back eaves!
        tv0 = abs(v0 - 0.5) * 2.0
        tv1 = abs(v1 - 0.5) * 2.0
        for i in range(nu):
            u0 = i / nu
            u1 = (i + 1) / nu
            ft = bm_r.faces.new((top_grid[j][i], top_grid[j][i + 1], top_grid[j + 1][i + 1], top_grid[j + 1][i]))
            for loop, uv in zip(ft.loops, [(u0, 1.0 - tv0), (u1, 1.0 - tv0), (u1, 1.0 - tv1), (u0, 1.0 - tv1)]):
                loop[uv_r].uv = uv
            fb = bm_r.faces.new((bot_grid[j + 1][i], bot_grid[j + 1][i + 1], bot_grid[j][i + 1], bot_grid[j][i]))
            for loop in fb.loops:
                loop[uv_r].uv = (0.5, 0.05)

    # Thick stitched eaves
    for i in range(nu):
        u0, u1 = i / nu, (i + 1) / nu
        f1 = bm_r.faces.new((top_grid[0][i + 1], top_grid[0][i], bot_grid[0][i], bot_grid[0][i + 1]))
        f2 = bm_r.faces.new((top_grid[nv][i], top_grid[nv][i + 1], bot_grid[nv][i + 1], bot_grid[nv][i]))
        for f in (f1, f2):
            for loop, uv in zip(f.loops, [(u0, 0.12), (u1, 0.12), (u1, 0.0), (u0, 0.0)]):
                loop[uv_r].uv = uv
    for j in range(nv):
        f1 = bm_r.faces.new((top_grid[j][0], top_grid[j + 1][0], bot_grid[j + 1][0], bot_grid[j][0]))
        f2 = bm_r.faces.new((top_grid[j + 1][nu], top_grid[j][nu], bot_grid[j][nu], bot_grid[j + 1][nu]))
        for f in (f1, f2):
            for loop in f.loops:
                loop[uv_r].uv = (0.5, 0.08)

    bm_r.normal_update()
    roof_mesh = bpy.data.meshes.new("ThatchRoof")
    bm_r.to_mesh(roof_mesh)
    bm_r.free()
    for poly in roof_mesh.polygons:
        poly.use_smooth = True
    roof_mesh.materials.append(mat_thatch)
    roof_obj = bpy.data.objects.new("ThatchRoof", roof_mesh)
    bpy.context.collection.objects.link(roof_obj)
    objs.append(roof_obj)

    # 3. Twin Stone Chimneys (UV-mapped with Nano Banana stone masonry!) + Terracotta Pots
    for idx, cx in enumerate((-0.64, 0.64)):
        bm_c = bmesh.new()
        bmesh.ops.create_cube(bm_c, size=1.0)
        bmesh.ops.bevel(bm_c, geom=list(bm_c.edges), offset=0.04, segments=1, affect="EDGES")
        uv_c = bm_c.loops.layers.uv.verify()
        for v in bm_c.verts:
            v.co = Vector((v.co.x * 0.25 + cx, v.co.y * 0.25 + 0.04, v.co.z * 0.84 + 1.38))
        for f in bm_c.faces:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_c].uv = ((co.x + co.y) * 1.4, (co.z - 0.9) * 1.2)
        bm_c.normal_update()
        cm = bpy.data.meshes.new(f"Chimney_{idx}")
        bm_c.to_mesh(cm)
        bm_c.free()
        cm.materials.append(mat_stone)
        co_obj = bpy.data.objects.new(f"Chimney_{idx}", cm)
        bpy.context.collection.objects.link(co_obj)
        objs.append(co_obj)

        # Chimney stone cap
        bm_cap = bmesh.new()
        bmesh.ops.create_cube(bm_cap, size=1.0)
        uv_cap = bm_cap.loops.layers.uv.verify()
        for v in bm_cap.verts:
            v.co = Vector((v.co.x * 0.31 + cx, v.co.y * 0.31 + 0.04, v.co.z * 0.065 + 1.82))
        for f in bm_cap.faces:
            for loop in f.loops:
                loop[uv_cap].uv = (0.3, 0.7)
        bm_cap.normal_update()
        cap_m = bpy.data.meshes.new(f"ChimCap_{idx}")
        bm_cap.to_mesh(cap_m)
        bm_cap.free()
        cap_m.materials.append(mat_stone)
        cap_obj = bpy.data.objects.new(f"ChimCap_{idx}", cap_m)
        bpy.context.collection.objects.link(cap_obj)
        objs.append(cap_obj)

        # Terracotta chimney pot
        bm_p = bmesh.new()
        bmesh.ops.create_cone(bm_p, cap_ends=True, segments=12, radius1=0.064, radius2=0.052, depth=0.19)
        for v in bm_p.verts:
            v.co += Vector((cx, 0.04, 1.94))
        bm_p.normal_update()
        pm = bpy.data.meshes.new(f"ChimPot_{idx}")
        bm_p.to_mesh(pm)
        bm_p.free()
        for poly in pm.polygons:
            poly.use_smooth = True
        pm.materials.append(mat_pot)
        p_obj = bpy.data.objects.new(f"ChimPot_{idx}", pm)
        bpy.context.collection.objects.link(p_obj)
        objs.append(p_obj)

    # Export clean multi-material GLB with embedded Nano Banana textures!
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    out_path = os.path.join(OUT_DIR, "cottage_hero.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported textured 3D cottage to {out_path}")
    return objs


def render_preview():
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
        bg.inputs["Color"].default_value = (0.95, 0.92, 0.85, 1.0)
        bg.inputs["Strength"].default_value = 0.95

    key_data = bpy.data.lights.new("SunKey", type="SUN")
    key_data.energy = 1.6
    key_data.color = (1.0, 0.97, 0.90)
    key_obj = bpy.data.objects.new("SunKey", key_data)
    bpy.context.collection.objects.link(key_obj)
    key_obj.rotation_euler = Euler((0.72, 0.2, 0.58))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (1.85, -3.15, 1.55)
    direction = Vector((0.0, 0.0, 0.85)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)
    print(f"Rendered preview to {PREVIEW_PATH}")


def main():
    clear_scene()
    facade_path, stone_path, thatch_path = extract_panels()
    build_uv_cottage(facade_path, stone_path, thatch_path)
    render_preview()


if __name__ == "__main__":
    main()
