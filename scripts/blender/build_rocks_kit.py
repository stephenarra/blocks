"""
Sculpted Beatrix Potter Lake District Rocks & Shards Kit Generator (Blender 5.x).

Replicates the Nano Banana watercolor concept sheet (`lake_district_rock_cliff_studies`):
  - boulder_a.glb   : Hero mossy riverbank boulder + companion stones + smooth river pebbles
  - boulder_b.glb   : Tall stratified limestone outcrop + stepped shelf + cobbles
  - boulder_c.glb   : Broad weathered stepping-stone cluster + mossy bank pebbles
  - cliff_shard.glb : Detached floating mossy limestone shard with crooked sepia rootlets

Uses high-detail sculpted smooth-normal geometry with real Voronoi fracture grooves,
sedimentary strata ridges, and baked warm-ochre / cool-slate / burnt-sienna / moss
watercolor vertex colors (COLOR_0).

Run headlessly:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/build_rocks_kit.py
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Euler, noise

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "rocks_kit_preview.png")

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


def make_vertex_color_material(name="mat_watercolor_rock"):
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


def voronoi_edge_distance(p, cells):
    """Returns (f1, f2 - f1): distance to nearest cell & distance to cell fracture boundary."""
    d1 = 1e9
    d2 = 1e9
    for c in cells:
        d = (p - c).length
        if d < d1:
            d2 = d1
            d1 = d
        elif d < d2:
            d2 = d
    return d1, d2 - d1


def create_sculpted_limestone(
    name,
    scale_xyz,
    seed,
    subdiv=4,
    moss_cap=True,
    flat_bottom=True,
    strata_strength=0.085,
    fracture_strength=0.14,
    smooth_pebble=False,
):
    """
    Sculpts a smooth, organic Beatrix Potter Lake District limestone boulder:
    - Subdiv 4 smooth mesh (no low-poly crystal triangles!)
    - Real sculpted planar rock faces + Voronoi fracture fissures + sedimentary strata
    - Per-vertex warm cream-ochre sunlit faces, cool bluish-slate shadow faces,
      warm burnt-sienna base stain, deep sepia fracture crevices, and a draped
      organic sage-moss crown (covering ~30-35% of the top, leaving sunlit rock visible).
    """
    rng = random.Random(seed)
    rx, ry, rz = scale_xyz

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)

    # Broad sculpted limestone planes (softened so edges feel weathered, not polygonal)
    planes = []
    cells = []
    if not smooth_pebble:
        for _ in range(7):
            n = Vector((rng.uniform(-1, 1), rng.uniform(-0.85, 0.85), rng.uniform(-0.65, 0.9))).normalized()
            d = rng.uniform(0.70, 0.92)
            planes.append((n, d))
        for _ in range(14):
            cells.append(Vector((rng.uniform(-1.1, 1.1), rng.uniform(-1.1, 1.1), rng.uniform(-1.1, 1.1))))

    offset = Vector((seed * 3.17, seed * 1.91, seed * 5.43))
    vert_fissure = []

    for v in bm.verts:
        p = v.co.copy()
        fissure = 0.0
        if not smooth_pebble:
            # Softly flatten against natural limestone cleavage planes
            for pn, pd in planes:
                proj = p.dot(pn)
                if proj > pd:
                    excess = proj - pd
                    # Smooth quadratic bevel transition so faces look weathered, not sharp crystal cuts
                    p -= pn * (excess * 0.68)

            # Voronoi rock fracture grooves (creates real carved rock cracks!)
            _, edge_dist = voronoi_edge_distance(p, cells)
            fissure = max(0.0, 1.0 - edge_dist / 0.14) ** 2.2
            p *= 1.0 - fissure * 0.085

            # Organic multi-octave relief + weathered horizontal strata
            n_coarse = noise.noise(p * 1.65 + offset)
            n_med = noise.noise(p * 3.8 + offset * 1.5)
            strata = math.sin(p.z * 6.4 + n_coarse * 2.6) * strata_strength
            disp = 1.0 + n_coarse * fracture_strength + n_med * 0.042 + strata
            p *= disp
        else:
            # Smooth water-worn river pebble
            n_peb = noise.noise(p * 1.5 + offset) * 0.10
            p *= 1.0 + n_peb

        x = p.x * rx
        y = p.y * ry
        z = p.z * rz

        if flat_bottom and z < -rz * 0.24:
            z = -rz * 0.24 + (z + rz * 0.24) * 0.20

        v.co = Vector((x, y, z))
        vert_fissure.append(fissure)

    bm.normal_update()

    # Compute real geometric concavity per vertex for natural crease shading
    vert_cav = []
    for v in bm.verts:
        if not v.link_edges:
            vert_cav.append(0.0)
            continue
        avg_pos = Vector((0, 0, 0))
        for e in v.link_edges:
            avg_pos += e.other_vert(v).co
        avg_pos /= len(v.link_edges)
        concavity = (avg_pos - v.co).dot(v.normal)
        vert_cav.append(max(0.0, min(1.0, concavity * 24.0)))

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    # Smooth normals everywhere so the sculpted high-res form reads organically (never faceted low-poly!)
    for poly in mesh.polygons:
        poly.use_smooth = True

    # Exact Beatrix Potter concept-sheet palette (from lake_district_rock_cliff_studies.jpg)
    col_sun_cream = (0.94, 0.89, 0.77)    # #f0e3c4 warm sunlit limestone cream
    col_ochre_mid = (0.85, 0.74, 0.57)    # #d9bd91 warm honey-ochre face
    col_sienna_base = (0.64, 0.45, 0.31)  # #a3734f burnt-sienna base & crevice wash
    col_slate_shade = (0.58, 0.59, 0.59)  # #949696 cool bluish-slate shadow side
    col_slate_deep = (0.45, 0.46, 0.47)   # #737578 deep slate shadow
    col_crevice = (0.31, 0.23, 0.17)      # #4f3b2b dip-pen sepia rock crack
    col_moss_light = (0.68, 0.75, 0.44)   # #adbf70 sunlit sage-chartreuse moss
    col_moss_deep = (0.46, 0.56, 0.31)    # #758f4f deep olive moss

    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    sun_dir = Vector((0.62, -0.42, 0.66)).normalized()

    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            co = mesh.vertices[v_idx].co
            nrm = mesh.vertices[v_idx].normal
            cav = vert_cav[v_idx]
            fis = vert_fissure[v_idx]

            # Signature Beatrix Potter warm-ochre sunlit face vs cool slate-grey shadow side
            ndl = nrm.dot(sun_dir)
            if ndl < 0.0:
                base = lerp_col(col_slate_deep, col_slate_shade, max(0.0, min(1.0, ndl + 1.0)))
            else:
                base = lerp_col(col_slate_shade, col_ochre_mid, max(0.0, min(1.0, ndl * 1.45)))
                if ndl > 0.45:
                    base = lerp_col(base, col_sun_cream, (ndl - 0.45) * 1.35)

            # Warm burnt-sienna damp earth/water stain along lower third
            z_norm = (co.z + rz * 0.32) / max(0.001, rz * 1.32)
            base_stain = max(0.0, 1.0 - z_norm * 2.6)
            base = lerp_col(base, col_sienna_base, base_stain * 0.58)

            # Draped organic moss cap: restricted to the top crown + slightly back/left
            # so the broad sunlit cream-ochre front face stays beautifully exposed!
            if moss_cap and nrm.z > 0.60 and z_norm > 0.62:
                moss_n = noise.noise(co * 7.2 + offset * 0.9) * 0.5 + 0.5
                # Bias slightly away from the bright front-right face
                crown_bias = (nrm.z - 0.60) * 2.5 + (z_norm - 0.62) * 1.6 - max(0.0, co.x / max(0.01, rx)) * 0.45
                moss_mask = max(0.0, min(1.0, (crown_bias + (moss_n - 0.48) * 1.45)))
                moss_col = lerp_col(col_moss_deep, col_moss_light, max(0.0, min(1.0, ndl * 0.6 + 0.45)))
                base = lerp_col(base, moss_col, moss_mask * 0.92)

            # Paint carved rock cracks & concave crevices with warm sepia-umber
            crack = max(cav * 0.72, fis * 0.85)
            base = lerp_col(base, col_crevice, min(0.82, crack))

            # Subtle wet-on-wet pigment granulation
            wash = noise.noise(co * 5.8 + offset) * 0.045
            final_srgb = tuple(max(0.0, min(1.0, c + wash)) for c in base)
            final_lin = srgb_to_linear(final_srgb)
            color_attr.data[loop_idx].color = (*final_lin, 1.0)

    obj.data.materials.append(make_vertex_color_material())
    return obj


def create_crooked_root(name, points, r_start, r_end):
    """Creates a crooked sepia rootlet dangling from a floating rock shard."""
    curve_data = bpy.data.curves.new(name + "_curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = r_start
    curve_data.bevel_resolution = 2
    spline = curve_data.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        t = i / max(1, len(points) - 1)
        spline.points[i].co = (pt[0], pt[1], pt[2], 1.0)
        spline.points[i].radius = 1.0 - t * (1.0 - r_end / max(0.001, r_start))

    obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    mesh = obj.data
    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    root_lin = srgb_to_linear((0.33, 0.24, 0.17))
    for i in range(len(color_attr.data)):
        color_attr.data[i].color = (*root_lin, 1.0)
    mesh.materials.append(make_vertex_color_material())
    obj.select_set(False)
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


def build_boulder_a():
    """Hero mossy riverbank boulder + companion stones + smooth water-worn pebbles."""
    objs = []
    main = create_sculpted_limestone("MainRock", (0.25, 0.20, 0.185), seed=17, subdiv=4, moss_cap=True)
    main.location = (0.0, 0.0, 0.085)
    main.rotation_euler = Euler((0.06, -0.05, 0.28))
    objs.append(main)

    left = create_sculpted_limestone("LeftRock", (0.145, 0.125, 0.105), seed=41, subdiv=3, moss_cap=True)
    left.location = (-0.22, -0.09, 0.048)
    left.rotation_euler = Euler((0.04, 0.08, -0.55))
    objs.append(left)

    right = create_sculpted_limestone("RightRock", (0.125, 0.105, 0.088), seed=73, subdiv=3, moss_cap=True)
    right.location = (0.23, 0.04, 0.040)
    right.rotation_euler = Euler((-0.04, 0.05, 1.1))
    objs.append(right)

    # Smooth water-worn river pebbles clustered in front (-Y is camera-front in Blender)
    pebble_specs = [
        ((0.09, -0.19, 0.032), (0.082, 0.064, 0.044), 101),
        ((-0.07, -0.22, 0.022), (0.066, 0.052, 0.030), 113),
        ((0.19, -0.15, 0.020), (0.054, 0.042, 0.026), 127),
        ((-0.17, -0.21, 0.016), (0.044, 0.036, 0.021), 139),
        ((0.01, -0.25, 0.014), (0.040, 0.030, 0.018), 151),
    ]
    for idx, (loc, sc, sd) in enumerate(pebble_specs):
        peb = create_sculpted_limestone(
            f"Pebble_{idx}", sc, seed=sd, subdiv=3, moss_cap=False, smooth_pebble=True
        )
        peb.location = loc
        objs.append(peb)

    return join_and_export(objs, "boulder_a.glb")


def build_boulder_b():
    """Tall fractured Lake District limestone outcrop + stepped shelf + cobbles."""
    objs = []
    tall = create_sculpted_limestone(
        "TallOutcrop", (0.195, 0.175, 0.225), seed=211, subdiv=4, moss_cap=True, strata_strength=0.11
    )
    tall.location = (-0.03, 0.02, 0.115)
    tall.rotation_euler = Euler((0.05, -0.07, 0.72))
    objs.append(tall)

    shelf = create_sculpted_limestone("ShelfRock", (0.175, 0.145, 0.105), seed=239, subdiv=3, moss_cap=True)
    shelf.location = (0.16, -0.08, 0.05)
    shelf.rotation_euler = Euler((-0.04, 0.04, -0.45))
    objs.append(shelf)

    cobble = create_sculpted_limestone(
        "Cobble", (0.085, 0.072, 0.048), seed=263, subdiv=3, moss_cap=False, smooth_pebble=True
    )
    cobble.location = (-0.17, -0.14, 0.024)
    objs.append(cobble)

    return join_and_export(objs, "boulder_b.glb")


def build_boulder_c():
    """Broad flat weathered stepping-stone cluster + mossy bank pebbles."""
    objs = []
    slab = create_sculpted_limestone("FlatSlab", (0.26, 0.22, 0.115), seed=313, subdiv=4, moss_cap=True)
    slab.location = (0.0, 0.0, 0.055)
    slab.rotation_euler = Euler((0.03, 0.04, -0.25))
    objs.append(slab)

    side = create_sculpted_limestone("SideStone", (0.14, 0.13, 0.125), seed=347, subdiv=3, moss_cap=True)
    side.location = (-0.21, 0.05, 0.062)
    objs.append(side)

    for idx, (loc, sc, sd) in enumerate([
        ((0.21, -0.12, 0.026), (0.080, 0.064, 0.040), 373),
        ((0.08, -0.21, 0.020), (0.060, 0.048, 0.028), 397),
    ]):
        peb = create_sculpted_limestone(
            f"StepPebble_{idx}", sc, seed=sd, subdiv=3, moss_cap=False, smooth_pebble=True
        )
        peb.location = loc
        objs.append(peb)

    return join_and_export(objs, "boulder_c.glb")


def build_cliff_shard():
    """Detached floating mossy limestone shard with crooked dangling sepia rootlets."""
    objs = []
    shard = create_sculpted_limestone(
        "FloatingShard",
        (0.28, 0.22, 0.21),
        seed=421,
        subdiv=4,
        moss_cap=True,
        flat_bottom=False,
        strata_strength=0.11,
        fracture_strength=0.18,
    )
    shard.rotation_euler = Euler((0.12, -0.14, 0.35))
    objs.append(shard)

    r1 = create_crooked_root(
        "RootA",
        [(0.06, -0.02, -0.12), (0.09, -0.04, -0.23), (0.04, -0.06, -0.34), (0.08, -0.08, -0.44)],
        0.009,
        0.002,
    )
    r2 = create_crooked_root(
        "RootB",
        [(-0.07, 0.03, -0.10), (-0.11, 0.05, -0.21), (-0.08, 0.02, -0.31)],
        0.008,
        0.002,
    )
    objs.extend([r1, r2])
    return join_and_export(objs, "cliff_shard.glb")


def render_preview(assets):
    """Renders all 4 sculpted rock assets cleanly framed on warm watercolor cream paper."""
    positions = [(-0.78, 0.0, 0.0), (0.0, 0.0, 0.0), (0.78, 0.0, 0.0), (0.0, 0.15, 0.62)]
    for obj, pos in zip(assets, positions):
        obj.location = pos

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
    key_obj.rotation_euler = Euler((0.75, 0.2, 0.65))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, -3.15, 1.35)
    direction = Vector((0.0, 0.0, 0.24)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)
    print(f"Rendered preview to {PREVIEW_PATH}")


def main():
    clear_scene()
    a = build_boulder_a()
    b = build_boulder_b()
    c = build_boulder_c()
    d = build_cliff_shard()
    render_preview([a, b, c, d])


if __name__ == "__main__":
    main()
