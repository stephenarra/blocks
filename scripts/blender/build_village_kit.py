"""
Procedural Blender 5.x Hero Asset Kit Generator for Blocks Cozy Storybook Village.

Exports 6 clean, UV-mapped, storybook-proportioned .glb assets into
apps/web/public/models/village/:
  - cottage.glb  (half-timbered Brambleshire-style cottage with flared curved eaves, dormer, flowerboxes, chimney)
  - market.glb   (storybook bakery/market stall with scalloped awning, counter, crates)
  - mill.glb     (tapered stone windmill with conical cap and separate rotatable MillSails node)
  - tower.glb    (tapered stone bell/watch tower with overhanging half-timber belfry & flared spire)
  - oak.glb      (gnarled root-flared oak trunk + alpha leaf-cluster cards with smooth dome-transferred normals)
  - pine.glb     (5-tier scalloped drooping storybook conifer)

Run headlessly:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/build_village_kit.py
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Matrix, Vector, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
# Lean per-asset triangle ceilings for the procedural village kit. Near/far LODs
# stay light for the live village; hero/cottage.glb (built by build_porch.py)
# is committed at 62,159 tris and should target a lower ceiling on next export.
TARGET_TRIS = {
    "cottage.glb": 4500,
    "market.glb": 3500,
    "mill.glb": 1500,
    "tower.glb": 1200,
    "oak.glb": 1000,
    "pine.glb": 600,
}
TEX_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "textures", "village")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "village_kit_preview.png")

os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, roughness=0.88, metallic=0.0, alpha_image=None):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if alpha_image and os.path.exists(alpha_image):
            tex_node = nodes.new("ShaderNodeTexImage")
            tex_node.image = bpy.data.images.load(alpha_image, check_existing=True)
            links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
            links.new(tex_node.outputs["Alpha"], bsdf.inputs["Alpha"])
    return mat


def get_materials():
    leaf_png = os.path.join(TEX_DIR, "oak-leaf-card.png")
    return {
        "stucco": make_material("mat_stucco", (0.95, 0.90, 0.81), 0.92),
        "roof": make_material("mat_roof", (0.76, 0.38, 0.28), 0.88),
        "timber": make_material("mat_timber", (0.49, 0.34, 0.22), 0.86),
        "stone": make_material("mat_stone", (0.80, 0.75, 0.67), 0.94),
        "door": make_material("mat_door", (0.36, 0.47, 0.38), 0.82),
        "window": make_material("mat_window", (0.98, 0.82, 0.48), 0.35),
        "flower": make_material("mat_flower", (0.89, 0.56, 0.36), 0.85),
        "ivy": make_material("mat_ivy", (0.35, 0.52, 0.32), 0.90),
        "bark": make_material("mat_bark", (0.42, 0.30, 0.21), 0.92),
        "foliage_card": make_material(
            "mat_foliage_card",
            (0.45, 0.62, 0.34),
            0.88,
            alpha_image=leaf_png if os.path.exists(leaf_png) else None,
        ),
        "pine_needle": make_material("mat_pine_needle", (0.32, 0.49, 0.31), 0.90),
        "awning_a": make_material("mat_awning_a", (0.95, 0.90, 0.80), 0.85),
        "awning_b": make_material("mat_awning_b", (0.76, 0.38, 0.28), 0.85),
    }


def add_box_uvs(obj, scale=1.0):
    """Assign clean world-proportion cubic projection UVs to a mesh."""
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0), smooth=False, uv_scale=1.2):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    if mat:
        obj.data.materials.append(mat)
    if uv_scale is not None:
        add_box_uvs(obj, scale=uv_scale)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    return obj


def bm_box(size_x, size_y, size_z, center=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(size_x, size_y, size_z), verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            segments=2,
            affect="EDGES",
            clamp_overlap=True,
        )
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return bm


def bm_tapered_prism(r_bot, r_top, height, segs=8, z0=0.0, wobble=0.0, seed=1):
    rng = random.Random(seed)
    bm = bmesh.new()
    rings = 5
    ring_verts = []
    for ri in range(rings):
        t = ri / (rings - 1)
        z = z0 + t * height
        r = r_bot * (1.0 - t) + r_top * t
        # gentle storybook belly
        belly = math.sin(t * math.pi) * wobble * 0.6
        verts = []
        for si in range(segs):
            ang = (si / segs) * math.pi * 2.0
            jitter = 1.0 + (rng.random() - 0.5) * wobble * 0.4
            rr = (r + belly) * jitter
            verts.append(bm.verts.new((math.cos(ang) * rr, math.sin(ang) * rr, z)))
        ring_verts.append(verts)
    for ri in range(rings - 1):
        for si in range(segs):
            sn = (si + 1) % segs
            bm.faces.new(
                (ring_verts[ri][si], ring_verts[ri][sn], ring_verts[ri + 1][sn], ring_verts[ri + 1][si])
            )
    bm.faces.new(list(reversed(ring_verts[0])))
    bm.faces.new(ring_verts[-1])
    return bm


def bm_curved_gable_roof(width, depth, rise, eave_flare=0.09, sag=0.025, thickness=0.055):
    """
    Create a charming storybook gable roof with gently flared upturned eaves
    and a tiny organic ridge dip (like Brambleshire Inn).
    Width along X, ridge runs along Y, height along Z (base at z=0).
    """
    bm = bmesh.new()
    nx = 8  # across slope from left eave -> ridge -> right eave
    ny = 6  # along ridge
    top_grid = []
    bot_grid = []
    half_w = width * 0.5
    half_d = depth * 0.5

    for iy in range(ny + 1):
        ty = iy / ny
        y = (ty - 0.5) * depth
        ridge_sag = -math.sin(ty * math.pi) * sag
        top_row = []
        bot_row = []
        for ix in range(nx + 1):
            tx = (ix / nx) * 2.0 - 1.0  # -1..1
            ax = abs(tx)
            # Sweeping concave curve: steeper near ridge, flared gently at eaves
            slope_curve = (1.0 - ax) ** 1.28
            x = tx * (half_w + eave_flare * (ax ** 1.6))
            z_top = slope_curve * rise + ridge_sag * (1.0 - ax * 0.5)
            z_bot = z_top - thickness
            top_row.append(bm.verts.new((x, y, z_top)))
            bot_row.append(bm.verts.new((x, y, z_bot)))
        top_grid.append(top_row)
        bot_grid.append(bot_row)

    for iy in range(ny):
        for ix in range(nx):
            bm.faces.new((top_grid[iy][ix], top_grid[iy][ix + 1], top_grid[iy + 1][ix + 1], top_grid[iy + 1][ix]))
            bm.faces.new((bot_grid[iy][ix], bot_grid[iy + 1][ix], bot_grid[iy + 1][ix + 1], bot_grid[iy][ix + 1]))

    # Stitch eaves & gable edges
    for iy in range(ny):
        bm.faces.new((top_grid[iy][0], top_grid[iy + 1][0], bot_grid[iy + 1][0], bot_grid[iy][0]))
        bm.faces.new((top_grid[iy][nx], bot_grid[iy][nx], bot_grid[iy + 1][nx], top_grid[iy + 1][nx]))
    for ix in range(nx):
        bm.faces.new((top_grid[0][ix], bot_grid[0][ix], bot_grid[0][ix + 1], top_grid[0][ix + 1]))
        bm.faces.new((top_grid[ny][ix], top_grid[ny][ix + 1], bot_grid[ny][ix + 1], bot_grid[ny][ix]))

    return bm


def triangle_count(obj):
    return sum(len(poly.vertices) - 2 for poly in obj.data.polygons)


def decimate_to_budget(objects, budget):
    """Collapse objects proportionally until the exported kit fits its budget."""
    total = sum(triangle_count(obj) for obj in objects)
    if budget is None or total <= budget:
        return total
    for _ in range(8):
        if total <= budget:
            break
        ratio = max(0.0005, (budget - 2) / float(max(total, 1)))
        for obj in objects:
            if triangle_count(obj) == 0:
                continue
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new("Budget Decimate", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)
            obj.data.validate()
            obj.data.update()
        reduced = sum(triangle_count(obj) for obj in objects)
        if reduced >= total:
            break
        total = reduced
    return total


def export_glb(objects, filename):
    triangles = decimate_to_budget(objects, TARGET_TRIS.get(filename))
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    if objects:
        bpy.context.view_layer.objects.active = objects[0]
    filepath = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_yup=True,
    )
    print(
        f"Exported {filepath} ({os.path.getsize(filepath)} bytes, "
        f"{triangles} tris, budget {TARGET_TRIS.get(filename)})"
    )


def build_cottage(mats):
    objs = []
    # 1. Deep stone foundation plinth (extends to Z=-0.52 so hillside slopes never expose air)
    objs.append(create_mesh_obj("CottagePlinth", bm_box(0.78, 0.72, 0.66, (0, 0, -0.21), bevel=0.02), mats["stone"], uv_scale=1.6))

    # 2. Main warm stucco body (slight organic outward flare at upper story)
    bm_wall = bm_box(0.72, 0.66, 0.50, (0, 0, 0.37), bevel=0.012)
    for v in bm_wall.verts:
        if v.co.z > 0.45:
            v.co.x *= 1.04
            v.co.y *= 1.03
    objs.append(create_mesh_obj("CottageBody", bm_wall, mats["stucco"], uv_scale=1.4))

    # Gable triangles front & back
    for sy in (-0.33, 0.33):
        bm_g = bmesh.new()
        v0 = bm_g.verts.new((-0.37, sy, 0.60))
        v1 = bm_g.verts.new((0.37, sy, 0.60))
        v2 = bm_g.verts.new((0.0, sy, 0.98))
        v3 = bm_g.verts.new((-0.37, sy * 0.92, 0.60))
        v4 = bm_g.verts.new((0.37, sy * 0.92, 0.60))
        v5 = bm_g.verts.new((0.0, sy * 0.92, 0.98))
        if sy > 0:
            bm_g.faces.new((v0, v1, v2))
            bm_g.faces.new((v3, v5, v4))
        else:
            bm_g.faces.new((v0, v2, v1))
            bm_g.faces.new((v3, v4, v5))
        bm_g.faces.new((v0, v3, v5, v2))
        bm_g.faces.new((v1, v2, v5, v4))
        objs.append(create_mesh_obj(f"CottageGable_{'F' if sy > 0 else 'B'}", bm_g, mats["stucco"], uv_scale=1.4))

    # 3. Half-timbered honey-oak framing (corner posts, sill beam, mid belt, gable braces)
    for sx in (-0.365, 0.365):
        for sy in (-0.335, 0.335):
            objs.append(create_mesh_obj("TimberPost", bm_box(0.055, 0.055, 0.52, (sx, sy, 0.37), bevel=0.006), mats["timber"]))
    objs.append(create_mesh_obj("TimberBelt", bm_box(0.77, 0.71, 0.045, (0, 0, 0.61), bevel=0.005), mats["timber"]))
    objs.append(create_mesh_obj("TimberMid", bm_box(0.755, 0.695, 0.036, (0, 0, 0.36), bevel=0.004), mats["timber"]))
    # Diagonal gable braces
    for sy in (-0.34, 0.34):
        for sx in (-1, 1):
            b = create_mesh_obj("TimberBrace", bm_box(0.034, 0.03, 0.28, (0, 0, 0), bevel=0.003), mats["timber"])
            b.location = (sx * 0.14, sy, 0.72)
            b.rotation_euler = (0, sx * 0.52, 0)
            objs.append(b)

    # 4. Curved overhanging storybook gable roof + ridge beam
    roof = create_mesh_obj(
        "CottageRoof",
        bm_curved_gable_roof(width=0.92, depth=0.86, rise=0.44, eave_flare=0.11, sag=0.025, thickness=0.055),
        mats["roof"],
        location=(0, 0, 0.58),
        smooth=False,
        uv_scale=2.0,
    )
    objs.append(roof)
    objs.append(create_mesh_obj("RoofRidge", bm_box(0.06, 0.90, 0.06, (0, 0, 1.015), bevel=0.012), mats["timber"]))

    # Cozy front roof dormer
    objs.append(create_mesh_obj("DormerBody", bm_box(0.24, 0.22, 0.20, (0.0, -0.24, 0.74), bevel=0.008), mats["stucco"]))
    dormer_roof = create_mesh_obj(
        "DormerRoof",
        bm_curved_gable_roof(width=0.32, depth=0.28, rise=0.14, eave_flare=0.035, sag=0.0, thickness=0.032),
        mats["roof"],
        location=(0.0, -0.25, 0.82),
        rotation=(0, 0, math.pi * 0.5),
        uv_scale=2.2,
    )
    objs.append(dormer_roof)
    objs.append(create_mesh_obj("DormerWin", bm_box(0.12, 0.03, 0.11, (0.0, -0.355, 0.75)), mats["window"]))

    # 5. Sage-green arched front door (facing +Y -> Three.js -Z or +Z) + stone step + porch canopy
    objs.append(create_mesh_obj("DoorFrame", bm_box(0.22, 0.05, 0.33, (0.0, 0.34, 0.28), bevel=0.006), mats["timber"]))
    objs.append(create_mesh_obj("DoorLeaf", bm_box(0.16, 0.04, 0.29, (0.0, 0.352, 0.265), bevel=0.005), mats["door"]))
    objs.append(create_mesh_obj("DoorStep", bm_box(0.28, 0.16, 0.07, (0.0, 0.41, 0.11), bevel=0.012), mats["stone"]))
    # Tiny overhanging porch hood
    hood = create_mesh_obj(
        "PorchHood",
        bm_curved_gable_roof(width=0.34, depth=0.22, rise=0.11, eave_flare=0.03, sag=0.0, thickness=0.028),
        mats["roof"],
        location=(0.0, 0.40, 0.44),
        uv_scale=2.2,
    )
    objs.append(hood)

    # 6. Glowing multi-pane windows + shutters + flowerboxes
    win_spots = [
        (-0.22, 0.345, 0.36, 0.0),
        (0.22, 0.345, 0.36, 0.0),
        (-0.375, 0.0, 0.38, math.pi * 0.5),
        (0.375, 0.0, 0.38, math.pi * 0.5),
        (0.0, 0.345, 0.73, 0.0),
    ]
    for idx, (wx, wy, wz, rotz) in enumerate(win_spots):
        g_frame = create_mesh_obj(f"WinFrame_{idx}", bm_box(0.15, 0.04, 0.16, (0, 0, 0), bevel=0.004), mats["timber"])
        g_frame.location = (wx, wy, wz)
        g_frame.rotation_euler = (0, 0, rotz)
        objs.append(g_frame)

        g_glass = create_mesh_obj(f"WinGlass_{idx}", bm_box(0.11, 0.048, 0.12, (0, 0, 0)), mats["window"])
        g_glass.location = (wx, wy, wz)
        g_glass.rotation_euler = (0, 0, rotz)
        objs.append(g_glass)

        if idx < 4:
            # Overflowing wooden flowerbox beneath lower windows
            fb = create_mesh_obj(f"FlowerBox_{idx}", bm_box(0.18, 0.07, 0.05, (0, 0, 0), bevel=0.005), mats["timber"])
            fb.location = (wx + math.sin(rotz) * 0.025, wy + math.cos(rotz) * 0.025, wz - 0.095)
            fb.rotation_euler = (0, 0, rotz)
            objs.append(fb)
            # Little flower mound
            bm_fl = bmesh.new()
            bmesh.ops.create_icosphere(bm_fl, subdivisions=1, radius=0.042)
            bmesh.ops.scale(bm_fl, vec=(1.9, 0.9, 0.75), verts=bm_fl.verts)
            fl = create_mesh_obj(f"Flowers_{idx}", bm_fl, mats["flower"], smooth=True)
            fl.location = (wx + math.sin(rotz) * 0.03, wy + math.cos(rotz) * 0.03, wz - 0.062)
            fl.rotation_euler = (0, 0, rotz)
            objs.append(fl)

    # 7. Tapered stone/brick chimney + clay pot
    objs.append(create_mesh_obj("Chimney", bm_tapered_prism(0.11, 0.085, 0.52, segs=4, z0=0.72, wobble=0.06, seed=7), mats["stone"], location=(0.24, -0.16, 0.0), rotation=(0, 0, math.pi * 0.25), uv_scale=2.0))
    objs.append(create_mesh_obj("ChimneyCap", bm_box(0.19, 0.19, 0.045, (0.24, -0.16, 1.24), bevel=0.008), mats["stone"]))

    # 8. Climbing ivy accent near one corner
    bm_ivy = bmesh.new()
    for iz, (ix, iy, r) in enumerate([(-0.37, 0.26, 0.065), (-0.38, 0.22, 0.058), (-0.36, 0.18, 0.052), (-0.34, 0.29, 0.048)]):
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=r)
        bmesh.ops.translate(tmp, vec=(ix, iy, 0.20 + iz * 0.11), verts=tmp.verts)
        for v in tmp.verts:
            bm_ivy.verts.new(v.co)
        tmp.free()
    # Simpler clean merged icospheres for ivy
    bm_ivy.free()
    for iz, (ix, iy, r) in enumerate([(-0.37, 0.26, 0.068), (-0.38, 0.22, 0.06), (-0.36, 0.18, 0.055), (-0.34, 0.29, 0.05)]):
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=r)
        bmesh.ops.translate(tmp, vec=(ix, iy, 0.20 + iz * 0.11), verts=tmp.verts)
        objs.append(create_mesh_obj(f"Ivy_{iz}", tmp, mats["ivy"], smooth=True))

    # 9. Stacked firewood & cozy side bush for lived-in grounding
    for row in range(2):
        for col in range(3):
            log = create_mesh_obj(
                f"Log_{row}_{col}",
                bm_tapered_prism(0.028, 0.026, 0.16, segs=6, z0=-0.08, wobble=0.05, seed=row * 5 + col),
                mats["timber"],
                location=(0.41, -0.14 + col * 0.055, 0.14 + row * 0.045),
                rotation=(0, math.pi * 0.5, 0),
            )
            objs.append(log)

    return objs


def build_market(mats):
    objs = []
    # 1. Stone floor plinth extending down for hillsides
    objs.append(create_mesh_obj("MarketPlinth", bm_box(0.88, 0.82, 0.64, (0, 0, -0.21), bevel=0.02), mats["stone"], uv_scale=1.6))

    # 2. Back stucco shop hall (360-degree detailed so it looks cozy from every orbit angle)
    objs.append(create_mesh_obj("MarketBack", bm_box(0.76, 0.40, 0.48, (0, -0.15, 0.34), bevel=0.012), mats["stucco"], uv_scale=1.4))

    # Gable triangles front & back so no hollow roof gap
    for sy in (-0.35, 0.05):
        bm_g = bmesh.new()
        v0 = bm_g.verts.new((-0.38, sy, 0.56))
        v1 = bm_g.verts.new((0.38, sy, 0.56))
        v2 = bm_g.verts.new((0.0, sy, 0.87))
        v3 = bm_g.verts.new((-0.38, sy - 0.03, 0.56))
        v4 = bm_g.verts.new((0.38, sy - 0.03, 0.56))
        v5 = bm_g.verts.new((0.0, sy - 0.03, 0.87))
        bm_g.faces.new((v0, v1, v2))
        bm_g.faces.new((v3, v5, v4))
        bm_g.faces.new((v0, v3, v5, v2))
        bm_g.faces.new((v1, v2, v5, v4))
        objs.append(create_mesh_obj(f"MarketGable_{'F' if sy > 0 else 'B'}", bm_g, mats["stucco"], uv_scale=1.4))

    # 3. Full half-timbered framing (front pavilion posts + back/side corner posts, belts & braces)
    for sx in (-0.37, 0.37):
        objs.append(create_mesh_obj("MarketFrontPost", bm_box(0.058, 0.058, 0.48, (sx, 0.31, 0.34), bevel=0.006), mats["timber"]))
        objs.append(create_mesh_obj("MarketMidPost", bm_box(0.055, 0.055, 0.49, (sx, 0.04, 0.34), bevel=0.006), mats["timber"]))
        objs.append(create_mesh_obj("MarketBackPost", bm_box(0.058, 0.058, 0.49, (sx, -0.35, 0.34), bevel=0.006), mats["timber"]))
    # Horizontal timber beams around all sides
    objs.append(create_mesh_obj("MarketTopBeam", bm_box(0.80, 0.72, 0.045, (0, -0.02, 0.57), bevel=0.005), mats["timber"]))
    objs.append(create_mesh_obj("MarketBackBelt", bm_box(0.79, 0.43, 0.038, (0, -0.15, 0.34), bevel=0.004), mats["timber"]))
    # Diagonal half-timber braces on the back wall & gable
    for sx in (-1, 1):
        b_back = create_mesh_obj("MarketBackBrace", bm_box(0.034, 0.03, 0.28, (0, 0, 0), bevel=0.003), mats["timber"])
        b_back.location = (sx * 0.25, -0.355, 0.45)
        b_back.rotation_euler = (0, sx * 0.45, 0)
        objs.append(b_back)
        b_gable = create_mesh_obj("MarketGableBrace", bm_box(0.032, 0.028, 0.24, (0, 0, 0), bevel=0.003), mats["timber"])
        b_gable.location = (sx * 0.13, -0.355, 0.68)
        b_gable.rotation_euler = (0, sx * 0.52, 0)
        objs.append(b_gable)

    # 4. Warm glowing windows on front, back, AND both sides (with timber frames & flowerboxes)
    objs.append(create_mesh_obj("MarketFrontWin", bm_box(0.32, 0.04, 0.18, (0, 0.05, 0.38)), mats["window"]))
    # Back glowing double window + frame + flowerbox
    for bx in (-0.16, 0.16):
        objs.append(create_mesh_obj("MarketBackWinFrame", bm_box(0.16, 0.04, 0.17, (bx, -0.355, 0.37), bevel=0.004), mats["timber"]))
        objs.append(create_mesh_obj("MarketBackWinGlass", bm_box(0.12, 0.048, 0.13, (bx, -0.358, 0.37)), mats["window"]))
    objs.append(create_mesh_obj("MarketBackFlowerBox", bm_box(0.42, 0.07, 0.05, (0, -0.385, 0.26), bevel=0.005), mats["timber"]))
    bm_mfl = bmesh.new()
    bmesh.ops.create_icosphere(bm_mfl, subdivisions=1, radius=0.048)
    bmesh.ops.scale(bm_mfl, vec=(3.4, 0.9, 0.72), verts=bm_mfl.verts)
    objs.append(create_mesh_obj("MarketBackFlowers", bm_mfl, mats["flower"], location=(0, -0.39, 0.295), smooth=True))
    # Side windows
    for sx in (-0.385, 0.385):
        objs.append(create_mesh_obj("MarketSideWinFrame", bm_box(0.04, 0.18, 0.16, (sx, -0.15, 0.37), bevel=0.004), mats["timber"]))
        objs.append(create_mesh_obj("MarketSideWinGlass", bm_box(0.048, 0.13, 0.12, (sx, -0.15, 0.37)), mats["window"]))

    # 5. Wooden counter + cozy crates & barrels (front + back corner)
    objs.append(create_mesh_obj("MarketCounter", bm_box(0.72, 0.18, 0.22, (0, 0.18, 0.21), bevel=0.01), mats["timber"]))
    for cx, cy in [(-0.22, 0.24), (0.20, 0.22)]:
        objs.append(create_mesh_obj("Crate", bm_box(0.14, 0.12, 0.10, (cx, cy, 0.35), bevel=0.006), mats["flower"]))
    # Two rustic oak barrels tucked beside the back-left corner
    for idx, (bx, by) in enumerate([(-0.34, -0.40), (-0.23, -0.42)]):
        objs.append(
            create_mesh_obj(
                f"MarketBarrel_{idx}",
                bm_tapered_prism(0.052, 0.048, 0.15, segs=8, z0=0.10, wobble=0.03, seed=20 + idx),
                mats["timber"],
                location=(bx, by, 0.0),
            )
        )
    # Climbing ivy on back-right corner
    for iz, (ix, iy, r) in enumerate([(0.37, -0.34, 0.064), (0.38, -0.28, 0.056), (0.36, -0.32, 0.05)]):
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=r)
        bmesh.ops.translate(tmp, vec=(ix, iy, 0.18 + iz * 0.12), verts=tmp.verts)
        objs.append(create_mesh_obj(f"MarketIvy_{iz}", tmp, mats["ivy"], smooth=True))

    # 6. Curved storybook roof + ridge beam + small baker's chimney
    objs.append(
        create_mesh_obj(
            "MarketRoof",
            bm_curved_gable_roof(width=0.98, depth=0.88, rise=0.36, eave_flare=0.11, sag=0.018, thickness=0.052),
            mats["roof"],
            location=(0, -0.02, 0.54),
            uv_scale=2.0,
        )
    )
    objs.append(create_mesh_obj("MarketRidge", bm_box(0.06, 0.92, 0.06, (0, -0.02, 0.895), bevel=0.012), mats["timber"]))
    objs.append(create_mesh_obj("MarketChimney", bm_tapered_prism(0.09, 0.072, 0.36, segs=4, z0=0.68, wobble=0.05, seed=11), mats["stone"], location=(-0.22, -0.18, 0.0), rotation=(0, 0, math.pi * 0.25), uv_scale=2.0))
    objs.append(create_mesh_obj("MarketChimneyCap", bm_box(0.15, 0.15, 0.04, (-0.22, -0.18, 1.04), bevel=0.006), mats["stone"]))

    # 7. Striped front cloth awning
    stripes = 7
    total_w = 0.78
    sw = total_w / stripes
    for i in range(stripes):
        x = -total_w * 0.5 + (i + 0.5) * sw
        mat = mats["awning_a"] if i % 2 == 0 else mats["awning_b"]
        st = create_mesh_obj(f"Awning_{i}", bm_box(sw * 1.02, 0.32, 0.026, (0, 0, 0), bevel=0.004), mat)
        st.location = (x, 0.34, 0.50)
        st.rotation_euler = (0.34, 0, 0)
        objs.append(st)

    return objs


def build_mill(mats):
    objs = []
    # Stone foundation skirt + tapered octagonal stone tower
    objs.append(create_mesh_obj("MillPlinth", bm_tapered_prism(0.42, 0.38, 0.62, segs=8, z0=-0.50, wobble=0.03, seed=3), mats["stone"], uv_scale=1.6))
    objs.append(create_mesh_obj("MillBody", bm_tapered_prism(0.37, 0.27, 1.05, segs=8, z0=0.10, wobble=0.04, seed=4), mats["stone"], uv_scale=1.5))
    # Timber gallery ring
    objs.append(create_mesh_obj("MillGallery", bm_tapered_prism(0.34, 0.34, 0.08, segs=8, z0=1.08), mats["timber"]))
    # Conical shingled cap (gently flared brim)
    objs.append(create_mesh_obj("MillCap", bm_tapered_prism(0.41, 0.03, 0.44, segs=10, z0=1.14, wobble=0.05, seed=5), mats["roof"], uv_scale=2.2))
    # Sage door & warm windows
    objs.append(create_mesh_obj("MillDoor", bm_box(0.15, 0.08, 0.26, (0, 0.35, 0.23), bevel=0.006), mats["door"]))
    objs.append(create_mesh_obj("MillWin", bm_box(0.12, 0.08, 0.13, (0, 0.31, 0.68)), mats["window"]))

    # Separate rotatable MillSails object (centered at hub so Three.js rotates local Y/Z cleanly)
    bm_sails = bmesh.new()
    # Hub
    bmesh.ops.create_icosphere(bm_sails, subdivisions=1, radius=0.065)
    for i in range(4):
        ang = i * (math.pi * 0.5) + math.pi * 0.25
        rot = Matrix.Rotation(ang, 4, "Y")
        # Wooden spar along local X/Z in XZ plane (front faces +Y)
        spar = bm_box(0.032, 0.025, 0.46, (0, 0.02, 0.24), bevel=0.003)
        bmesh.ops.transform(spar, matrix=rot, verts=spar.verts)
        for f in spar.faces:
            vs = [bm_sails.verts.new(v.co) for v in f.verts]
            bm_sails.faces.new(vs)
        spar.free()
        # Lattice cloth panel
        cloth = bm_box(0.12, 0.014, 0.32, (0.065, 0.03, 0.28), bevel=0.002)
        bmesh.ops.transform(cloth, matrix=rot, verts=cloth.verts)
        for f in cloth.faces:
            vs = [bm_sails.verts.new(v.co) for v in f.verts]
            bm_sails.faces.new(vs)
        cloth.free()

    sails = create_mesh_obj("MillSails", bm_sails, mats["awning_a"], location=(0, 0.36, 1.02))
    objs.append(sails)
    return objs


def build_tower(mats):
    objs = []
    # Deep stone base + tapered keep
    objs.append(create_mesh_obj("TowerPlinth", bm_tapered_prism(0.36, 0.33, 0.60, segs=8, z0=-0.50, wobble=0.03, seed=8), mats["stone"], uv_scale=1.6))
    objs.append(create_mesh_obj("TowerKeep", bm_tapered_prism(0.32, 0.26, 1.20, segs=8, z0=0.08, wobble=0.03, seed=9), mats["stone"], uv_scale=1.6))
    # Overhanging half-timbered belfry gallery
    objs.append(create_mesh_obj("TowerCorbel", bm_tapered_prism(0.27, 0.34, 0.14, segs=8, z0=1.24), mats["timber"]))
    objs.append(create_mesh_obj("TowerBelfry", bm_tapered_prism(0.33, 0.34, 0.34, segs=8, z0=1.38), mats["stucco"], uv_scale=1.5))
    # Glowing lantern windows around belfry
    for i in range(4):
        ang = i * (math.pi * 0.5)
        w = create_mesh_obj(f"TowerWin_{i}", bm_box(0.11, 0.05, 0.17, (0, 0, 0)), mats["window"])
        w.location = (math.sin(ang) * 0.325, math.cos(ang) * 0.325, 1.54)
        w.rotation_euler = (0, 0, -ang)
        objs.append(w)
    # Steep flared shingled spire
    objs.append(create_mesh_obj("TowerSpire", bm_tapered_prism(0.42, 0.02, 0.56, segs=10, z0=1.70, wobble=0.04, seed=10), mats["roof"], uv_scale=2.2))
    objs.append(create_mesh_obj("TowerDoor", bm_box(0.14, 0.07, 0.25, (0, 0.30, 0.22), bevel=0.005), mats["door"]))
    return objs


def build_oak(mats):
    """
    Gnarled storybook oak tree with flared roots, spreading limbs,
    and 44 alpha leaf-cluster cards using smooth dome-transferred normals
    (the Ghibli / Tiny Glade painterly foliage technique!).
    """
    objs = []
    rng = random.Random(42)

    # 1. Sculpted gnarled trunk with flared roots
    bm_trunk = bmesh.new()
    rings = 7
    segs = 8
    ring_verts = []
    for ri in range(rings):
        t = ri / (rings - 1)
        z = -0.25 + t * 1.15
        # Wide root flare at base, tapering gracefully to crown
        flare = max(0.0, (0.28 - t) / 0.28) ** 2 * 0.12
        r = (0.14 * (1.0 - t) + 0.075 * t) + flare
        lean_x = math.sin(t * 2.1) * 0.06
        lean_y = math.cos(t * 1.8) * 0.04 - 0.04
        verts = []
        for si in range(segs):
            ang = (si / segs) * math.pi * 2.0
            root_rib = 1.0 + (0.28 * math.cos(ang * 4.0) if t < 0.3 else 0.0) * max(0.0, 1.0 - t * 3.0)
            rr = r * root_rib * (0.94 + rng.random() * 0.12)
            verts.append(bm_trunk.verts.new((lean_x + math.cos(ang) * rr, lean_y + math.sin(ang) * rr, z)))
        ring_verts.append(verts)
    for ri in range(rings - 1):
        for si in range(segs):
            sn = (si + 1) % segs
            bm_trunk.faces.new(
                (ring_verts[ri][si], ring_verts[ri][sn], ring_verts[ri + 1][sn], ring_verts[ri + 1][si])
            )
    bm_trunk.faces.new(list(reversed(ring_verts[0])))
    bm_trunk.faces.new(ring_verts[-1])
    trunk_obj = create_mesh_obj("OakTrunk", bm_trunk, mats["bark"], smooth=True, uv_scale=1.5)
    objs.append(trunk_obj)

    # 3 spreading storybook branches
    branch_specs = [(0.18, 0.10, 0.72, 0.55, 0.45), (-0.16, 0.12, 0.78, -0.58, 0.35), (0.04, -0.18, 0.74, 0.20, -0.60)]
    for idx, (bx, by, bz, rx, ry) in enumerate(branch_specs):
        br = create_mesh_obj(f"OakBranch_{idx}", bm_tapered_prism(0.055, 0.025, 0.38, segs=6, z0=0.0), mats["bark"], smooth=True)
        br.location = (bx * 0.3, by * 0.3, bz)
        br.rotation_euler = (ry, rx, 0)
        objs.append(br)

    # 2. Alpha leaf-cluster cards arranged in a billowy asymmetrical storybook crown
    bm_cards = bmesh.new()
    uv_layer = bm_cards.loops.layers.uv.verify()

    crown_lobes = [
        (0.0, 0.0, 1.22, 0.48),
        (0.28, 0.16, 1.04, 0.36),
        (-0.26, 0.14, 1.08, 0.38),
        (0.10, -0.26, 1.02, 0.35),
        (-0.18, -0.20, 1.12, 0.34),
    ]
    for lx, ly, lz, lr in crown_lobes:
        cards_in_lobe = 10
        for ci in range(cards_in_lobe):
            # Golden-angle distribution over each lobe surface
            phi = math.acos(1.0 - 2.0 * (ci + 0.5) / cards_in_lobe)
            theta = ci * 2.39996 + rng.uniform(-0.3, 0.3)
            rad = lr * rng.uniform(0.55, 1.02)
            cx = lx + math.sin(phi) * math.cos(theta) * rad
            cy = ly + math.sin(phi) * math.sin(theta) * rad
            cz = lz + math.cos(phi) * rad * 0.78
            size = rng.uniform(0.32, 0.46)
            rot = Euler(
                (rng.uniform(-0.7, 0.7), rng.uniform(-0.7, 0.7), rng.uniform(0, math.pi * 2)),
                "XYZ",
            ).to_matrix().to_4x4()
            # Two crossed slightly bent quads per cluster for full 360-degree volume
            for cross_ang in (0.0, math.pi * 0.52):
                cmat = Matrix.Translation((cx, cy, cz)) @ rot @ Matrix.Rotation(cross_ang, 4, "Z")
                hs = size * 0.5
                v0 = bm_cards.verts.new(cmat @ Vector((-hs, 0.0, -hs)))
                v1 = bm_cards.verts.new(cmat @ Vector((hs, 0.0, -hs)))
                v2 = bm_cards.verts.new(cmat @ Vector((hs, 0.0, hs)))
                v3 = bm_cards.verts.new(cmat @ Vector((-hs, 0.0, hs)))
                face = bm_cards.faces.new((v0, v1, v2, v3))
                uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
                for loop, uv in zip(face.loops, uvs):
                    loop[uv_layer].uv = uv

    cards_mesh = bpy.data.meshes.new("OakCanopy")
    bm_cards.to_mesh(cards_mesh)
    bm_cards.free()
    cards_obj = bpy.data.objects.new("OakCanopy", cards_mesh)
    bpy.context.collection.objects.link(cards_obj)
    cards_obj.data.materials.append(mats["foliage_card"])
    for p in cards_mesh.polygons:
        p.use_smooth = True

    # Transfer smooth outward normals from a proxy dome onto every leaf card
    # so light wraps softly across the entire oak canopy like a watercolor wash!
    bm_dome = bmesh.new()
    bmesh.ops.create_icosphere(bm_dome, subdivisions=3, radius=0.72)
    bmesh.ops.scale(bm_dome, vec=(1.15, 1.10, 0.85), verts=bm_dome.verts)
    bmesh.ops.translate(bm_dome, vec=(0.0, 0.0, 1.12), verts=bm_dome.verts)
    dome_obj = create_mesh_obj("OakNormalProxy", bm_dome, None, smooth=True, uv_scale=None)

    dt = cards_obj.modifiers.new(name="SmoothFoliageNormals", type="DATA_TRANSFER")
    dt.object = dome_obj
    dt.use_loop_data = True
    dt.data_types_loops = {"CUSTOM_NORMAL"}
    dt.loop_mapping = "POLYINTERP_NEAREST"

    bpy.context.view_layer.objects.active = cards_obj
    bpy.ops.object.modifier_apply(modifier=dt.name)
    bpy.data.objects.remove(dome_obj, do_unlink=True)

    objs.append(cards_obj)
    return objs


def build_pine(mats):
    objs = []
    # Trunk extending slightly below 0
    objs.append(create_mesh_obj("PineTrunk", bm_tapered_prism(0.09, 0.03, 1.45, segs=7, z0=-0.25), mats["bark"], smooth=True))

    # 5 drooping scalloped storybook spruce tiers
    tiers = [
        (0.32, 0.56, 0.50, 11),
        (0.62, 0.47, 0.46, 10),
        (0.90, 0.37, 0.42, 9),
        (1.16, 0.27, 0.38, 8),
        (1.38, 0.16, 0.34, 7),
    ]
    rng = random.Random(19)
    for idx, (z0, rad, height, segs) in enumerate(tiers):
        bm = bmesh.new()
        apex = bm.verts.new((rng.uniform(-0.02, 0.02), rng.uniform(-0.02, 0.02), z0 + height))
        mid_ring = []
        bot_ring = []
        for si in range(segs):
            ang = (si / segs) * math.pi * 2.0 + idx * 0.45
            scallop = 0.86 + 0.28 * (si % 2) + rng.uniform(-0.05, 0.05)
            droop = -0.05 if si % 2 == 1 else 0.02
            mid_ring.append(
                bm.verts.new((math.cos(ang) * rad * 0.56 * scallop, math.sin(ang) * rad * 0.56 * scallop, z0 + height * 0.48))
            )
            bot_ring.append(
                bm.verts.new((math.cos(ang) * rad * scallop, math.sin(ang) * rad * scallop, z0 + droop))
            )
        for si in range(segs):
            sn = (si + 1) % segs
            bm.faces.new((apex, mid_ring[si], mid_ring[sn]))
            bm.faces.new((mid_ring[si], bot_ring[si], bot_ring[sn], mid_ring[sn]))
        bm.faces.new(list(reversed(bot_ring)))
        objs.append(create_mesh_obj(f"PineTier_{idx}", bm, mats["pine_needle"], smooth=True, uv_scale=1.6))
    return objs


def render_preview(all_groups):
    """Render a quick clean turntable lineup preview of all 6 hero assets."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 640
    scene.render.filepath = PREVIEW_PATH

    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.93, 0.90, 0.83, 1.0)
        bg.inputs["Strength"].default_value = 0.9

    # Arrange groups along X for a clean lineup
    offsets = [-3.0, -1.7, -0.4, 0.9, 2.1, 3.3]
    for group_objs, ox in zip(all_groups, offsets):
        for o in group_objs:
            o.location.x += ox

    # Ground plane
    bm_g = bm_box(12, 8, 0.1, (0, 0, -0.05))
    create_mesh_obj("PreviewGround", bm_g, make_material("mat_preview_g", (0.62, 0.72, 0.50), 0.95))

    # Sun light
    light_data = bpy.data.lights.new("Sun", type="SUN")
    light_data.energy = 3.2
    light_obj = bpy.data.objects.new("Sun", light_data)
    bpy.context.collection.objects.link(light_obj)
    light_obj.rotation_euler = (0.75, 0.2, 0.65)

    # Camera
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 42
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.2, 6.2, 2.7)
    direction = Vector((0.2, 0.0, 0.75)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)
    print(f"Rendered preview to {PREVIEW_PATH}")


def main():
    clear_scene()
    mats = get_materials()

    builders = [
        ("cottage.glb", build_cottage),
        ("market.glb", build_market),
        ("mill.glb", build_mill),
        ("tower.glb", build_tower),
        ("oak.glb", build_oak),
        ("pine.glb", build_pine),
    ]

    all_groups = []
    for filename, builder in builders:
        objs = builder(mats)
        export_glb(objs, filename)
        all_groups.append(objs)

    try:
        render_preview(all_groups)
    except Exception as exc:
        print(f"Preview render skipped: {exc}")


if __name__ == "__main__":
    main()
