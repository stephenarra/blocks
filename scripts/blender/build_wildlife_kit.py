"""
Sculpted Beatrix Potter Wildlife Kit Generator (Blender 5.x).

Replicates the Beatrix Potter floating-island wildlife:
  - duck_hero.glb   : Sculpted Mallard brook duck (continuous boat body + graceful S-curved
                      neck, emerald head, crisp white collar ring, russet breast, layered
                      folded wing plumes with blue speculum, upturned tail curl, sculpted bill)
  - rabbit_hero.glb : Sculpted Peter Rabbit meadow bunny (pear-shaped crouching torso, plump
                      haunches, cream chest ruff, sculpted cheeks/muzzle, gracefully curved
                      cupped ears with blush inner lining, fluffy multi-tuft cottontail)

Aligned to `LivingNature3D.tsx` local coordinates (+Z forward in Three.js -> -Y forward in Blender).

Run headlessly:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/blender/build_wildlife_kit.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler, noise

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "wildlife_preview.png")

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


def make_vertex_color_material(name="mat_watercolor_wildlife"):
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
        bsdf.inputs["Roughness"].default_value = 0.90
        bsdf.inputs["Specular IOR Level"].default_value = 0.10
    return mat


def paint_obj(obj, base_col, shade_col=None, wash_amp=0.035, seed=1):
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = True
    if shade_col is None:
        shade_col = lerp_col(base_col, (0.28, 0.24, 0.22), 0.36)
    sun_dir = Vector((0.55, -0.45, 0.70)).normalized()
    off = Vector((seed * 2.1, seed * 3.7, seed * 1.3))
    color_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            co = mesh.vertices[v_idx].co
            nrm = mesh.vertices[v_idx].normal
            ndl = nrm.dot(sun_dir)
            c = lerp_col(shade_col, base_col, max(0.0, min(1.0, ndl * 0.62 + 0.55)))
            w = noise.noise(co * 14.0 + off) * wash_amp
            lin = srgb_to_linear(tuple(max(0.0, min(1.0, ch + w)) for ch in c))
            color_attr.data[loop_idx].color = (*lin, 1.0)
    mesh.materials.append(make_vertex_color_material())


def add_ellipsoid(name, loc, scale, rot=(0, 0, 0), subdiv=3, warp_fn=None):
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


def build_mallard_duck():
    """Sculpted Mallard duck facing -Y in Blender (+Z in Three.js)."""
    objs = []

    # Sculpted boat-shaped floating body (tapered softly toward upturned tail at +Y)
    body = add_ellipsoid(
        "DuckBody",
        (0.0, 0.01, 0.068),
        (0.102, 0.162, 0.072),
        subdiv=4,
        warp_fn=lambda x, y, z, p: (
            x * (1.0 - max(0, p.y) * 0.36),
            y,
            z + max(0, p.y) * 0.042,
        ),
    )
    paint_obj(body, (0.93, 0.90, 0.82), (0.72, 0.68, 0.61), seed=1)
    objs.append(body)

    # Warm russet-chestnut mallard breast (-Y front)
    breast = add_ellipsoid("DuckBreast", (0.0, -0.092, 0.080), (0.086, 0.084, 0.066), (0.12, 0, 0), subdiv=3)
    paint_obj(breast, (0.64, 0.41, 0.29), (0.44, 0.27, 0.19), seed=2)
    objs.append(breast)

    # Layered folded wings with slate-blue speculum & dark primary feather tips
    for side in (-1, 1):
        wing = add_ellipsoid(
            f"DuckWing_{side}",
            (side * 0.080, 0.015, 0.088),
            (0.036, 0.118, 0.048),
            (-0.08, side * -0.18, side * 0.12),
            subdiv=3,
            warp_fn=lambda x, y, z, p: (x, y, z + max(0, p.y) * 0.022),
        )
        paint_obj(wing, (0.78, 0.73, 0.64), (0.54, 0.49, 0.43), seed=3 + side)
        spec = add_ellipsoid(
            f"DuckSpec_{side}",
            (side * 0.092, 0.055, 0.084),
            (0.018, 0.052, 0.024),
            (-0.10, side * -0.15, side * 0.16),
            subdiv=2,
        )
        paint_obj(spec, (0.37, 0.48, 0.60), (0.24, 0.31, 0.42), seed=5 + side)
        tip = add_ellipsoid(
            f"DuckWingTip_{side}",
            (side * 0.062, 0.115, 0.104),
            (0.022, 0.065, 0.022),
            (-0.24, side * -0.10, side * 0.22),
            subdiv=2,
        )
        paint_obj(tip, (0.48, 0.43, 0.37), (0.31, 0.27, 0.24), seed=7 + side)
        objs.extend([wing, spec, tip])

    # Upturned tail + characteristic dark mallard tail curl (+Y back)
    tail = add_ellipsoid("DuckTail", (0.0, 0.165, 0.112), (0.046, 0.072, 0.030), (-0.48, 0, 0), subdiv=3)
    paint_obj(tail, (0.93, 0.89, 0.81), (0.70, 0.66, 0.59), seed=9)
    curl = add_ellipsoid("DuckCurl", (0.0, 0.182, 0.136), (0.024, 0.040, 0.024), (-0.75, 0, 0), subdiv=2)
    paint_obj(curl, (0.32, 0.28, 0.24), (0.20, 0.17, 0.15), seed=10)
    objs.extend([tail, curl])

    # Graceful S-curved neck, crisp white collar ring & emerald-pine head (-Y front)
    neck_low = add_ellipsoid("NeckLow", (0.0, -0.102, 0.120), (0.050, 0.052, 0.048), (0.16, 0, 0), subdiv=3)
    paint_obj(neck_low, (0.64, 0.41, 0.29), (0.44, 0.27, 0.19), seed=11)
    collar = add_ellipsoid("Collar", (0.0, -0.108, 0.144), (0.046, 0.048, 0.015), subdiv=3)
    paint_obj(collar, (0.98, 0.97, 0.93), (0.82, 0.80, 0.76), seed=12)
    neck_hi = add_ellipsoid("NeckHi", (0.0, -0.112, 0.164), (0.042, 0.044, 0.032), subdiv=3)
    paint_obj(neck_hi, (0.30, 0.45, 0.34), (0.19, 0.29, 0.22), seed=13)
    head = add_ellipsoid("DuckHead", (0.0, -0.120, 0.190), (0.054, 0.064, 0.052), subdiv=4)
    paint_obj(head, (0.30, 0.45, 0.34), (0.19, 0.29, 0.22), seed=14)
    objs.extend([neck_low, collar, neck_hi, head])

    # Sculpted golden-ochre flat bill + dark nail tip
    bill = add_ellipsoid(
        "DuckBill",
        (0.0, -0.192, 0.178),
        (0.036, 0.056, 0.017),
        (-0.08, 0, 0),
        subdiv=3,
        warp_fn=lambda x, y, z, p: (x * (1.0 + max(0, -p.y) * 0.12), y, z),
    )
    paint_obj(bill, (0.88, 0.65, 0.29), (0.66, 0.45, 0.19), seed=15)
    nail = add_ellipsoid("BillTip", (0.0, -0.242, 0.174), (0.014, 0.012, 0.010), subdiv=2)
    paint_obj(nail, (0.48, 0.35, 0.19), seed=16)
    objs.extend([bill, nail])

    for side in (-1, 1):
        eye = add_ellipsoid(f"DuckEye_{side}", (side * 0.044, -0.145, 0.202), (0.011, 0.011, 0.011), subdiv=2)
        paint_obj(eye, (0.14, 0.11, 0.09), (0.08, 0.06, 0.05), wash_amp=0.0, seed=17)
        glint = add_ellipsoid(f"DuckGlint_{side}", (side * 0.049, -0.152, 0.206), (0.004, 0.004, 0.004), subdiv=2)
        paint_obj(glint, (0.99, 0.98, 0.94), wash_amp=0.0, seed=18)
        objs.extend([eye, glint])

    return join_and_export(objs, "duck_hero.glb")


def build_meadow_rabbit():
    """Sculpted Peter Rabbit crouching bunny facing -Y in Blender (+Z in Three.js)."""
    objs = []

    fur_main = (0.73, 0.56, 0.42)
    fur_warm = (0.79, 0.62, 0.48)
    fur_deep = (0.60, 0.44, 0.32)
    cream = (0.95, 0.92, 0.85)
    tail_white = (0.99, 0.97, 0.94)
    ear_pink = (0.88, 0.73, 0.69)

    # Plump pear-shaped crouching torso & rounded haunches
    torso = add_ellipsoid(
        "RabbitTorso",
        (0.0, 0.025, 0.118),
        (0.100, 0.142, 0.092),
        (-0.10, 0, 0),
        subdiv=4,
        warp_fn=lambda x, y, z, p: (x * (1.0 + max(0, p.y) * 0.14), y, z),
    )
    paint_obj(torso, fur_main, fur_deep, seed=21)
    haunch = add_ellipsoid("RabbitHaunch", (0.0, 0.088, 0.105), (0.095, 0.092, 0.085), (-0.15, 0, 0), subdiv=3)
    paint_obj(haunch, fur_deep, (0.44, 0.32, 0.23), seed=22)
    belly = add_ellipsoid("RabbitBelly", (0.0, -0.032, 0.086), (0.075, 0.088, 0.064), (0.14, 0, 0), subdiv=3)
    paint_obj(belly, cream, (0.78, 0.73, 0.65), seed=23)
    ruff = add_ellipsoid("RabbitRuff", (0.0, -0.086, 0.138), (0.058, 0.054, 0.048), (-0.12, 0, 0), subdiv=3)
    paint_obj(ruff, cream, (0.78, 0.73, 0.65), seed=24)
    objs.extend([torso, haunch, belly, ruff])

    # Fluffy multi-tuft cottontail (+Y back)
    tail = add_ellipsoid("RabbitTail", (0.0, 0.172, 0.118), (0.048, 0.048, 0.050), subdiv=3)
    paint_obj(tail, tail_white, (0.84, 0.80, 0.74), seed=25)
    objs.append(tail)

    # Sculpted head, soft cheeks & muzzle (-Y front)
    head = add_ellipsoid("RabbitHead", (0.0, -0.108, 0.208), (0.074, 0.084, 0.068), (-0.08, 0, 0), subdiv=4)
    paint_obj(head, fur_warm, fur_deep, seed=26)
    muzzle = add_ellipsoid("RabbitMuzzle", (0.0, -0.172, 0.190), (0.040, 0.036, 0.032), subdiv=3)
    paint_obj(muzzle, cream, (0.78, 0.73, 0.65), seed=27)
    nose = add_ellipsoid("RabbitNose", (0.0, -0.200, 0.198), (0.016, 0.014, 0.013), subdiv=2)
    paint_obj(nose, (0.83, 0.61, 0.56), seed=28)
    objs.extend([head, muzzle, nose])

    for side in (-1, 1):
        cheek = add_ellipsoid(f"RabbitCheek_{side}", (side * 0.046, -0.138, 0.194), (0.036, 0.038, 0.032), subdiv=3)
        paint_obj(cheek, fur_main, fur_deep, seed=29 + side)
        eye = add_ellipsoid(f"RabbitEye_{side}", (side * 0.052, -0.154, 0.224), (0.014, 0.013, 0.015), subdiv=2)
        paint_obj(eye, (0.15, 0.11, 0.09), (0.08, 0.06, 0.05), wash_amp=0.0, seed=31)
        glint = add_ellipsoid(f"RabbitGlint_{side}", (side * 0.058, -0.162, 0.230), (0.005, 0.005, 0.005), subdiv=2)
        paint_obj(glint, tail_white, wash_amp=0.0, seed=32)

        # Gracefully curved cupped rabbit ear (sculpted with subtle backward curve!)
        ear = add_ellipsoid(
            f"RabbitEar_{side}",
            (side * 0.038, -0.084, 0.326),
            (0.022, 0.025, 0.092),
            (0.28, side * 0.18, side * 0.14),
            subdiv=3,
            warp_fn=lambda x, y, z, p: (x * (1.0 - max(0, p.z) * 0.3), y + (p.z * p.z) * 0.018, z),
        )
        paint_obj(ear, fur_main, fur_deep, seed=33 + side)
        ear_in = add_ellipsoid(
            f"RabbitEarIn_{side}",
            (side * 0.038, -0.098, 0.322),
            (0.012, 0.012, 0.066),
            (0.28, side * 0.18, side * 0.14),
            subdiv=2,
            warp_fn=lambda x, y, z, p: (x * (1.0 - max(0, p.z) * 0.3), y + (p.z * p.z) * 0.018, z),
        )
        paint_obj(ear_in, ear_pink, (0.72, 0.54, 0.50), seed=35 + side)

        # Tucked forepaws & rounded hind feet
        fpaw = add_ellipsoid(f"RabbitFPaw_{side}", (side * 0.046, -0.090, 0.036), (0.024, 0.038, 0.026), subdiv=3)
        hpaw = add_ellipsoid(f"RabbitHPaw_{side}", (side * 0.064, 0.052, 0.034), (0.032, 0.058, 0.028), (0, 0, side * -0.14), subdiv=3)
        paint_obj(fpaw, fur_warm, fur_deep, seed=37 + side)
        paint_obj(hpaw, fur_deep, (0.44, 0.32, 0.23), seed=39 + side)
        objs.extend([cheek, eye, glint, ear, ear_in, fpaw, hpaw])

    return join_and_export(objs, "rabbit_hero.glb")


def render_preview(duck, rabbit):
    duck.location = (-0.24, 0.0, 0.0)
    duck.rotation_euler = Euler((0, 0, 0.55))
    rabbit.location = (0.24, 0.0, 0.0)
    rabbit.rotation_euler = Euler((0, 0, -0.45))

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 640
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
    cam_obj.location = (0.0, -1.15, 0.42)
    direction = Vector((0.0, 0.0, 0.16)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)
    print(f"Rendered preview to {PREVIEW_PATH}")


def main():
    clear_scene()
    duck = build_mallard_duck()
    rabbit = build_meadow_rabbit()
    render_preview(duck, rabbit)


if __name__ == "__main__":
    main()
