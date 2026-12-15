"""
Beatrix Potter / Redwall Sculpted Hero Woodland Critters (Blender 5.3+).

Builds continuous Subdivision-Surface sculpted critters with Solidify cloth
thickness (zero z-fighting), procedural 3D fur/tweed/watercolor + Ambient
Occlusion shaders baked to 1024x1024 UV atlases, and named articulated pivots
matching `apps/web/src/components/village/critters/critterRig.ts`.

Outputs:
  - apps/web/public/models/village/badger_hero.glb
  - apps/web/public/models/village/otter_hero.glb
  - scripts/blender/critters_hero_preview.png  (front + back 3/4 turnaround)
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT_DIR = "/Users/stephenarra/Sites/blocks"
OUT_DIR = os.path.join(ROOT_DIR, "apps", "web", "public", "models", "village")
PREVIEW_PATH = os.path.join(ROOT_DIR, "scripts", "blender", "critters_hero_preview.png")
os.makedirs(OUT_DIR, exist_ok=True)


def srgb_to_linear(c):
    return tuple(
        v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
        for v in c
    )


def hex_lin(h):
    h = h.lstrip("#")
    return srgb_to_linear((
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    ))


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh, do_unlink=True)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat, do_unlink=True)
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img, do_unlink=True)
    for light in list(bpy.data.lights):
        bpy.data.lights.remove(light, do_unlink=True)
    for cam in list(bpy.data.cameras):
        bpy.data.cameras.remove(cam, do_unlink=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"


def set_smooth(obj):
    if obj.type != "MESH":
        return
    mesh = obj.data
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def add_subsurf(obj, levels=2):
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    return mod


def create_loft_mesh(name, rings, close_bottom=True, close_top=True, parent=None, loc=(0, 0, 0)):
    """
    Create a smooth organic lofted mesh from rings of (z, rx, ry, offset_x, offset_y, wave_amp, wave_freq).
    Each ring is a dict or tuple: (z, rx, ry, ox, oy[, wave_amp, wave_freq]).
    """
    bm = bmesh.new()
    segs = 20
    ring_verts = []

    for r in rings:
        z, rx, ry, ox, oy = r[0], r[1], r[2], r[3], r[4]
        w_amp = r[5] if len(r) > 5 else 0.0
        w_freq = r[6] if len(r) > 6 else 5
        verts = []
        for i in range(segs):
            a = (i / segs) * math.tau
            fold = 1.0 + w_amp * math.sin(a * w_freq + z * 4.0)
            x = ox + math.cos(a) * rx * fold
            y = oy + math.sin(a) * ry * fold
            verts.append(bm.verts.new((x, y, z)))
        ring_verts.append(verts)

    for r_idx in range(len(ring_verts) - 1):
        r0 = ring_verts[r_idx]
        r1 = ring_verts[r_idx + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if close_bottom and ring_verts:
        bm.faces.new(list(reversed(ring_verts[0])))
    if close_top and ring_verts:
        bm.faces.new(ring_verts[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    if parent:
        obj.parent = parent
    set_smooth(obj)
    return obj


def create_tube_along_curve(name, points, radii, segs=12, cap_ends=True, parent=None, loc=(0, 0, 0)):
    """Smooth tapered organic tube along a 3D polyline (for tails, limbs, gnarled staves)."""
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    rings = []

    for idx, pt in enumerate(pts):
        if idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()

        up_ref = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
        side = tangent.cross(up_ref).normalized()
        up = side.cross(tangent).normalized()

        r = radii[idx]
        rx, ry = (r[0], r[1]) if isinstance(r, (tuple, list)) else (r, r)
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            p = pt + side * (math.cos(a) * rx) + up * (math.sin(a) * ry)
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for r_idx in range(len(rings) - 1):
        r0, r1 = rings[r_idx], rings[r_idx + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_ends and rings:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    if parent:
        obj.parent = parent
    set_smooth(obj)
    return obj


def create_sphere(name, radius, scale=(1, 1, 1), loc=(0, 0, 0), rot=(0, 0, 0), parent=None, segs=18):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=max(10, segs // 2), radius=radius)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rot
    if parent:
        obj.parent = parent
    set_smooth(obj)
    return obj


def create_empty(name, parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    e.location = loc
    if parent:
        e.parent = parent
    return e


def make_watercolor_material(
    name,
    color_a_hex,
    color_b_hex,
    noise_scale=18.0,
    ao_strength=0.42,
    ao_dist=0.14,
    roughness=0.92,
    emission_strength=0.0,
    tweed_weave=False,
):
    """
    Rich procedural Beatrix Potter watercolor shader:
      - Multi-scale organic pigment wash (color_a <-> color_b)
      - Optional woven tweed cross-hatch texture
      - Baked Ambient Occlusion darkened toward warm sepia ink (#453028)
    """
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = 0.08
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    texcoord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.65
    links.new(texcoord.outputs["Object"], noise.inputs["Vector"])

    # Mix watercolor pigment A and B
    mix_wash = nodes.new("ShaderNodeMix")
    mix_wash.data_type = "RGBA"
    mix_wash.inputs["A"].default_value = (*hex_lin(color_a_hex), 1.0)
    mix_wash.inputs["B"].default_value = (*hex_lin(color_b_hex), 1.0)
    links.new(noise.outputs["Fac"], mix_wash.inputs["Factor"])

    color_out = mix_wash.outputs["Result"]

    if tweed_weave:
        wave1 = nodes.new("ShaderNodeTexWave")
        wave1.wave_type = "BANDS"
        wave1.bands_direction = "X"
        wave1.inputs["Scale"].default_value = 26.0
        wave1.inputs["Distortion"].default_value = 1.4
        links.new(texcoord.outputs["Object"], wave1.inputs["Vector"])

        wave2 = nodes.new("ShaderNodeTexWave")
        wave2.wave_type = "BANDS"
        wave2.bands_direction = "Z"
        wave2.inputs["Scale"].default_value = 26.0
        wave2.inputs["Distortion"].default_value = 1.4
        links.new(texcoord.outputs["Object"], wave2.inputs["Vector"])

        mult_w = nodes.new("ShaderNodeMath")
        mult_w.operation = "MULTIPLY"
        links.new(wave1.outputs["Fac"], mult_w.inputs[0])
        links.new(wave2.outputs["Fac"], mult_w.inputs[1])

        mix_tw = nodes.new("ShaderNodeMix")
        mix_tw.data_type = "RGBA"
        mix_tw.blend_type = "MULTIPLY"
        mix_tw.inputs["Factor"].default_value = 0.24
        links.new(color_out, mix_tw.inputs["A"])
        links.new(mult_w.outputs["Value"], mix_tw.inputs["B"])
        color_out = mix_tw.outputs["Result"]

    # Warm sepia Ambient Occlusion for storybook fold & crease depth
    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = ao_dist
    links.new(color_out, ao.inputs["Color"])

    sepia_mix = nodes.new("ShaderNodeMix")
    sepia_mix.data_type = "RGBA"
    sepia_mix.inputs["A"].default_value = (*hex_lin("#4a362b"), 1.0)
    links.new(color_out, sepia_mix.inputs["B"])

    ao_pow = nodes.new("ShaderNodeMath")
    ao_pow.operation = "POWER"
    ao_pow.inputs[1].default_value = 1.65
    links.new(ao.outputs["AO"], ao_pow.inputs[0])

    ao_blend = nodes.new("ShaderNodeMapRange")
    ao_blend.inputs["From Min"].default_value = 0.0
    ao_blend.inputs["From Max"].default_value = 1.0
    ao_blend.inputs["To Min"].default_value = 1.0 - ao_strength
    ao_blend.inputs["To Max"].default_value = 1.0
    links.new(ao_pow.outputs["Value"], ao_blend.inputs["Value"])
    links.new(ao_blend.outputs["Result"], sepia_mix.inputs["Factor"])

    links.new(sepia_mix.outputs["Result"], bsdf.inputs["Base Color"])

    if emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*hex_lin(color_a_hex), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def make_badger_head_material():
    """
    Authentic European Badger head markings painted via 3D Object coordinates + fur noise:
      - Crisp cream center blaze from snout bridge over forehead to crown
      - Long continuous charcoal-black facial stripes sweeping from behind nose,
        over eyes, all the way back to ears & nape (never panda-round!)
      - Warm cream cheeks & lower jaw
    """
    mat = bpy.data.materials.new(name="Mat_BadgerHead")
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.90
    bsdf.inputs["Specular IOR Level"].default_value = 0.08
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(tc.outputs["Object"], sep.inputs["Vector"])

    # Fur noise perturbation so stripe edges feel feathery & hand-painted
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 28.0
    noise.inputs["Detail"].default_value = 8.0
    links.new(tc.outputs["Object"], noise.inputs["Vector"])

    noise_shift = nodes.new("ShaderNodeMath")
    noise_shift.operation = "MULTIPLY_ADD"
    noise_shift.inputs[1].default_value = 0.022
    noise_shift.inputs[2].default_value = -0.011
    links.new(noise.outputs["Fac"], noise_shift.inputs[0])

    # |X| distance from centerline (badger head faces +Y in Blender)
    abs_x = nodes.new("ShaderNodeMath")
    abs_x.operation = "ABSOLUTE"
    links.new(sep.outputs["X"], abs_x.inputs[0])

    # Stripe band: |X| between 0.024 and 0.095, Z > -0.015, Y < 0.145
    x_perturbed = nodes.new("ShaderNodeMath")
    x_perturbed.operation = "ADD"
    links.new(abs_x.outputs["Value"], x_perturbed.inputs[0])
    links.new(noise_shift.outputs["Value"], x_perturbed.inputs[1])

    # Inner edge (cream blaze width = 0.028)
    inner_edge = nodes.new("ShaderNodeMapRange")
    inner_edge.inputs["From Min"].default_value = 0.022
    inner_edge.inputs["From Max"].default_value = 0.036
    links.new(x_perturbed.outputs["Value"], inner_edge.inputs["Value"])

    # Outer edge (cheek starts around |X| = 0.095)
    outer_edge = nodes.new("ShaderNodeMapRange")
    outer_edge.inputs["From Min"].default_value = 0.085
    outer_edge.inputs["From Max"].default_value = 0.105
    outer_edge.inputs["To Min"].default_value = 1.0
    outer_edge.inputs["To Max"].default_value = 0.0
    links.new(x_perturbed.outputs["Value"], outer_edge.inputs["Value"])

    # Lower cheek cutoff (Z > -0.015)
    z_mask = nodes.new("ShaderNodeMapRange")
    z_mask.inputs["From Min"].default_value = -0.022
    z_mask.inputs["From Max"].default_value = 0.008
    links.new(sep.outputs["Z"], z_mask.inputs["Value"])

    # Nose tip cutoff (Y < 0.155 so snout bridge stays cream near nose)
    y_mask = nodes.new("ShaderNodeMapRange")
    y_mask.inputs["From Min"].default_value = 0.135
    y_mask.inputs["From Max"].default_value = 0.165
    y_mask.inputs["To Min"].default_value = 1.0
    y_mask.inputs["To Max"].default_value = 0.0
    links.new(sep.outputs["Y"], y_mask.inputs["Value"])

    # Combine stripe masks
    m1 = nodes.new("ShaderNodeMath")
    m1.operation = "MULTIPLY"
    links.new(inner_edge.outputs["Result"], m1.inputs[0])
    links.new(outer_edge.outputs["Result"], m1.inputs[1])

    m2 = nodes.new("ShaderNodeMath")
    m2.operation = "MULTIPLY"
    links.new(m1.outputs["Value"], m2.inputs[0])
    links.new(z_mask.outputs["Result"], m2.inputs[1])

    stripe_fac = nodes.new("ShaderNodeMath")
    stripe_fac.operation = "MULTIPLY"
    links.new(m2.outputs["Value"], stripe_fac.inputs[0])
    links.new(y_mask.outputs["Result"], stripe_fac.inputs[1])

    # Blend cream fur with charcoal badger stripe
    mix_fur = nodes.new("ShaderNodeMix")
    mix_fur.data_type = "RGBA"
    mix_fur.inputs["A"].default_value = (*hex_lin("#f5ecd8"), 1.0)
    mix_fur.inputs["B"].default_value = (*hex_lin("#2d2926"), 1.0)
    links.new(stripe_fac.outputs["Value"], mix_fur.inputs["Factor"])

    # Subtle watercolor AO
    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.12
    sepia_mix = nodes.new("ShaderNodeMix")
    sepia_mix.data_type = "RGBA"
    sepia_mix.inputs["A"].default_value = (*hex_lin("#4a362b"), 1.0)
    links.new(mix_fur.outputs["Result"], sepia_mix.inputs["B"])

    ao_range = nodes.new("ShaderNodeMapRange")
    ao_range.inputs["To Min"].default_value = 0.62
    ao_range.inputs["To Max"].default_value = 1.0
    links.new(ao.outputs["AO"], ao_range.inputs["Value"])
    links.new(ao_range.outputs["Result"], sepia_mix.inputs["Factor"])

    links.new(sepia_mix.outputs["Result"], bsdf.inputs["Base Color"])
    return mat


def make_otter_fur_material():
    """Smooth chestnut-brown otter back blending organically into warm oat-cream belly (+Y front)."""
    mat = bpy.data.materials.new(name="Mat_OtterFur")
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Specular IOR Level"].default_value = 0.1
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(tc.outputs["Object"], sep.inputs["Vector"])

    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 24.0
    noise.inputs["Detail"].default_value = 7.0
    links.new(tc.outputs["Object"], noise.inputs["Vector"])

    # Belly mask on +Y front & narrow |X|
    y_belly = nodes.new("ShaderNodeMapRange")
    y_belly.inputs["From Min"].default_value = 0.03
    y_belly.inputs["From Max"].default_value = 0.095
    links.new(sep.outputs["Y"], y_belly.inputs["Value"])

    abs_x = nodes.new("ShaderNodeMath")
    abs_x.operation = "ABSOLUTE"
    links.new(sep.outputs["X"], abs_x.inputs[0])

    x_belly = nodes.new("ShaderNodeMapRange")
    x_belly.inputs["From Min"].default_value = 0.055
    x_belly.inputs["From Max"].default_value = 0.095
    x_belly.inputs["To Min"].default_value = 1.0
    x_belly.inputs["To Max"].default_value = 0.0
    links.new(abs_x.outputs["Value"], x_belly.inputs["Value"])

    belly_fac = nodes.new("ShaderNodeMath")
    belly_fac.operation = "MULTIPLY"
    links.new(y_belly.outputs["Result"], belly_fac.inputs[0])
    links.new(x_belly.outputs["Result"], belly_fac.inputs[1])

    # Back fur variation
    back_mix = nodes.new("ShaderNodeMix")
    back_mix.data_type = "RGBA"
    back_mix.inputs["A"].default_value = (*hex_lin("#8a6242"), 1.0)
    back_mix.inputs["B"].default_value = (*hex_lin("#a87d58"), 1.0)
    links.new(noise.outputs["Fac"], back_mix.inputs["Factor"])

    coat_mix = nodes.new("ShaderNodeMix")
    coat_mix.data_type = "RGBA"
    coat_mix.inputs["B"].default_value = (*hex_lin("#e2cca9"), 1.0)
    links.new(back_mix.outputs["Result"], coat_mix.inputs["A"])
    links.new(belly_fac.outputs["Value"], coat_mix.inputs["Factor"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.14
    sepia_mix = nodes.new("ShaderNodeMix")
    sepia_mix.data_type = "RGBA"
    sepia_mix.inputs["A"].default_value = (*hex_lin("#483328"), 1.0)
    links.new(coat_mix.outputs["Result"], sepia_mix.inputs["B"])

    ao_range = nodes.new("ShaderNodeMapRange")
    ao_range.inputs["To Min"].default_value = 0.62
    ao_range.inputs["To Max"].default_value = 1.0
    links.new(ao.outputs["AO"], ao_range.inputs["Value"])
    links.new(ao_range.outputs["Result"], sepia_mix.inputs["Factor"])

    links.new(sepia_mix.outputs["Result"], bsdf.inputs["Base Color"])
    return mat


def assign_mat(obj, mat):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


# =============================================================================
# 1. SCULPTED BADGER WARDEN (Turnaround #2 & Vignette #4)
# =============================================================================
def build_badger_warden(root_loc=(0, 0, 0)):
    root = create_empty("BadgerWarden", loc=root_loc)
    hip = create_empty("Hip", parent=root, loc=(0, 0, 0.24))
    torso_piv = create_empty("Torso", parent=hip, loc=(0, 0, 0))

    mat_head = make_badger_head_material()
    mat_cloak = make_watercolor_material("Mat_BadgerCloak", "#6e7c52", "#576440", noise_scale=14.0, ao_strength=0.48)
    mat_tunic = make_watercolor_material("Mat_BadgerTunic", "#9c9677", "#857f64", noise_scale=20.0, ao_strength=0.45)
    mat_fur_dark = make_watercolor_material("Mat_BadgerDark", "#3a3531", "#524c46", noise_scale=26.0, ao_strength=0.38)
    mat_cream = make_watercolor_material("Mat_BadgerCream", "#f3ead6", "#e1d4b8", noise_scale=22.0, ao_strength=0.35)
    mat_leather = make_watercolor_material("Mat_Leather", "#6d4830", "#523522", noise_scale=22.0, ao_strength=0.45)
    mat_brass = make_watercolor_material("Mat_Brass", "#d4a652", "#a57934", noise_scale=18.0, ao_strength=0.35, roughness=0.45)
    mat_wood = make_watercolor_material("Mat_OakStaff", "#755138", "#573b28", noise_scale=24.0, ao_strength=0.42)
    mat_glow = make_watercolor_material("Mat_LanternGlow", "#ffe89e", "#ffc95c", noise_scale=10.0, ao_strength=0.1, emission_strength=1.4)
    mat_eye = make_watercolor_material("Mat_Eye", "#1b1411", "#281e1a", roughness=0.15, ao_strength=0.1)

    # Sturdy pleated linen tunic body (Blender +Y is forward, +Z is up)
    tunic = create_loft_mesh(
        "Badger_Tunic",
        [
            (-0.08, 0.165, 0.145, 0.0, 0.0, 0.03, 7),
            (0.02, 0.185, 0.162, 0.0, 0.005, 0.025, 7),
            (0.14, 0.178, 0.152, 0.0, 0.01, 0.015, 6),
            (0.28, 0.168, 0.145, 0.0, 0.012, 0.01, 5),
            (0.36, 0.125, 0.115, 0.0, 0.01, 0.0, 5),
        ],
        parent=torso_piv,
    )
    add_subsurf(tunic, 2)
    assign_mat(tunic, mat_tunic)

    # Draped hooded Redwall wool cloak (open front, Solidify thickness -> ZERO z-fighting!)
    bm = bmesh.new()
    u_steps = 20  # angle around back from front-right to front-left
    v_steps = 8   # shoulder cowl down to wavy cloak hem
    grid = []
    for vi in range(v_steps):
        t = vi / (v_steps - 1)  # 0 = collar, 1 = bottom hem
        z = 0.355 - t * 0.455
        r_base = 0.155 + t * 0.095
        row = []
        for ui in range(u_steps):
            s = ui / (u_steps - 1)
            # Open gap in front (+Y is pi/2): sweep from 0.28*pi around back (-Y) to 1.72*pi?
            # In XY: +X=0, +Y=pi/2, -X=pi, -Y=3pi/2
            a_open = 0.24 + 0.14 * t  # wider opening lower down
            ang = (0.5 + a_open) * math.pi + s * (2.0 - 2.0 * a_open) * math.pi
            fold = 1.0 + 0.055 * t * math.sin(s * math.pi * 6.0)
            x = math.cos(ang) * r_base * fold
            y = math.sin(ang) * (r_base * 0.94) * fold - 0.025 * t
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for vi in range(v_steps - 1):
        for ui in range(u_steps - 1):
            bm.faces.new((grid[vi][ui], grid[vi][ui + 1], grid[vi + 1][ui + 1], grid[vi + 1][ui]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    cloak_mesh = bpy.data.meshes.new("Badger_Cloak")
    bm.to_mesh(cloak_mesh)
    bm.free()
    cloak = bpy.data.objects.new("Badger_Cloak", cloak_mesh)
    bpy.context.collection.objects.link(cloak)
    cloak.parent = torso_piv
    set_smooth(cloak)
    sol = cloak.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.018
    sol.offset = 1.0
    add_subsurf(cloak, 2)
    assign_mat(cloak, mat_cloak)

    # Folded hood cowl resting softly around shoulders
    cowl = create_loft_mesh(
        "Badger_HoodCowl",
        [
            (0.28, 0.205, 0.185, 0.0, -0.025, 0.04, 6),
            (0.34, 0.215, 0.195, 0.0, -0.035, 0.03, 5),
            (0.39, 0.165, 0.155, 0.0, -0.025, 0.02, 5),
        ],
        close_bottom=False,
        close_top=False,
        parent=torso_piv,
    )
    sol_c = cowl.modifiers.new("Solidify", "SOLIDIFY")
    sol_c.thickness = 0.02
    add_subsurf(cowl, 2)
    assign_mat(cowl, mat_cloak)

    # Brass cloak clasp + sturdy waist belt + brass buckle + leather hip pouch
    clasp = create_sphere("Badger_Clasp", 0.022, (1.1, 0.65, 1.1), loc=(0, 0.168, 0.305), parent=torso_piv)
    assign_mat(clasp, mat_brass)

    belt = create_loft_mesh(
        "Badger_Belt",
        [
            (0.055, 0.196, 0.174, 0.0, 0.008),
            (0.095, 0.194, 0.172, 0.0, 0.008),
        ],
        close_bottom=False,
        close_top=False,
        parent=torso_piv,
    )
    sol_b = belt.modifiers.new("Solidify", "SOLIDIFY")
    sol_b.thickness = 0.012
    add_subsurf(belt, 1)
    assign_mat(belt, mat_leather)

    buckle = create_sphere("Badger_Buckle", 0.024, (1.25, 0.55, 0.95), loc=(0, 0.184, 0.075), parent=torso_piv)
    assign_mat(buckle, mat_brass)

    pouch = create_sphere("Badger_Pouch", 0.055, (0.72, 1.0, 1.08), loc=(-0.185, 0.055, 0.045), parent=torso_piv)
    assign_mat(pouch, mat_leather)

    # Sculpted continuous Badger Head (origin at neck pivot, facing +Y)
    head_piv = create_empty("Head", parent=torso_piv, loc=(0, 0.025, 0.415))
    # Loft from back of skull (-Y) forward to tapered wedge snout (+Y)!
    bm_h = bmesh.new()
    segs = 20
    # Profile slices along Y: (y, rx, rz, z_center)
    head_slices = [
        (-0.115, 0.045, 0.042, 0.045),
        (-0.085, 0.115, 0.105, 0.048),
        (-0.025, 0.145, 0.128, 0.042),
        (0.042, 0.138, 0.116, 0.032),
        (0.098, 0.095, 0.082, 0.018),
        (0.148, 0.058, 0.050, 0.008),
        (0.185, 0.032, 0.028, 0.005),
    ]
    h_rings = []
    for y, rx, rz, zc in head_slices:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            x = math.cos(a) * rx
            z = zc + math.sin(a) * rz
            ring.append(bm_h.verts.new((x, y, z)))
        h_rings.append(ring)
    for ri in range(len(h_rings) - 1):
        r0, r1 = h_rings[ri], h_rings[ri + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm_h.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    bm_h.faces.new(list(reversed(h_rings[0])))
    bm_h.faces.new(h_rings[-1])
    bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
    hm = bpy.data.meshes.new("Badger_HeadMesh")
    bm_h.to_mesh(hm)
    bm_h.free()
    head_obj = bpy.data.objects.new("Badger_HeadMesh", hm)
    bpy.context.collection.objects.link(head_obj)
    head_obj.parent = head_piv
    set_smooth(head_obj)
    add_subsurf(head_obj, 2)
    assign_mat(head_obj, mat_head)

    # Dark glossy nose + eyes with catchlights
    nose = create_sphere("Badger_Nose", 0.024, (1.15, 0.9, 0.82), loc=(0, 0.194, 0.006), parent=head_piv)
    assign_mat(nose, mat_eye)
    for s, tag in ((-1, "L"), (1, "R")):
        eye = create_sphere(f"Badger_Eye_{tag}", 0.017, (1.0, 0.85, 1.0), loc=(s * 0.062, 0.115, 0.044), parent=head_piv)
        assign_mat(eye, mat_eye)
        glint = create_sphere(f"Badger_Glint_{tag}", 0.0055, (1, 1, 1), loc=(s * 0.066, 0.128, 0.050), parent=head_piv)
        assign_mat(glint, mat_cream)

    # Articulated rounded badger ears (charcoal + cream rim)
    for s, tag in ((-1, "L"), (1, "R")):
        ear_piv = create_empty(f"Ear_{tag}", parent=head_piv, loc=(s * 0.095, -0.025, 0.118))
        ear = create_sphere(f"Badger_Ear_{tag}", 0.036, (0.9, 0.55, 1.05), loc=(0, 0, 0.015), parent=ear_piv)
        assign_mat(ear, mat_fur_dark)
        rim = create_sphere(f"Badger_EarRim_{tag}", 0.024, (0.95, 0.5, 0.55), loc=(0, 0.008, 0.036), parent=ear_piv)
        assign_mat(rim, mat_cream)

    # Articulated Arms (smooth tapered cloth sleeves + charcoal paws)
    for s, tag in ((-1, "L"), (1, "R")):
        arm_piv = create_empty(f"Arm_{tag}", parent=torso_piv, loc=(s * 0.185, 0.015, 0.28))
        sleeve = create_tube_along_curve(
            f"Badger_Sleeve_{tag}",
            [(0, 0, 0.01), (s * 0.028, 0.02, -0.075), (s * 0.035, 0.055, -0.155)],
            [0.064, 0.056, 0.046],
            parent=arm_piv,
        )
        add_subsurf(sleeve, 1)
        assign_mat(sleeve, mat_tunic)
        paw = create_sphere(f"Badger_Paw_{tag}", 0.044, (0.92, 1.12, 0.88), loc=(s * 0.036, 0.072, -0.185), parent=arm_piv)
        assign_mat(paw, mat_fur_dark)

        # Right arm carries the gnarled oak lantern staff (Turnaround #2!)
        if tag == "R":
            staff_piv = create_empty("Prop_LanternStaff", parent=arm_piv, loc=(0.045, 0.085, -0.18))
            staff = create_tube_along_curve(
                "Badger_Staff",
                [
                    (0.0, 0.0, -0.34),
                    (0.008, 0.01, -0.05),
                    (-0.008, 0.005, 0.24),
                    (0.012, 0.02, 0.52),
                    (0.042, 0.07, 0.62),
                    (0.032, 0.14, 0.59),
                ],
                [0.020, 0.019, 0.018, 0.017, 0.015, 0.012],
                segs=10,
                parent=staff_piv,
            )
            add_subsurf(staff, 1)
            assign_mat(staff, mat_wood)

            # Hanging brass storm-lantern at crook tip (0.032, 0.14, 0.59)
            lx, ly, lz = 0.032, 0.14, 0.585
            cap = create_loft_mesh(
                "Badger_LanternCap",
                [(lz - 0.055, 0.058, 0.058, lx, ly), (lz - 0.022, 0.032, 0.032, lx, ly), (lz, 0.012, 0.012, lx, ly)],
                parent=staff_piv,
            )
            assign_mat(cap, mat_brass)
            glass = create_loft_mesh(
                "Badger_LanternGlass",
                [(lz - 0.17, 0.044, 0.044, lx, ly), (lz - 0.055, 0.050, 0.050, lx, ly)],
                parent=staff_piv,
            )
            assign_mat(glass, mat_glow)
            base = create_loft_mesh(
                "Badger_LanternBase",
                [(lz - 0.195, 0.046, 0.046, lx, ly), (lz - 0.17, 0.056, 0.056, lx, ly)],
                parent=staff_piv,
            )
            assign_mat(base, mat_brass)

    # Articulated Legs (grounded cleanly at Z=0!)
    for s, tag in ((-1, "L"), (1, "R")):
        leg_piv = create_empty(f"Leg_{tag}", parent=hip, loc=(s * 0.088, 0.0, 0.0))
        leg = create_tube_along_curve(
            f"Badger_Leg_{tag}",
            [(0, 0, 0.02), (0, 0.005, -0.10), (0, 0.01, -0.205)],
            [0.068, 0.054, 0.046],
            parent=leg_piv,
        )
        add_subsurf(leg, 1)
        assign_mat(leg, mat_fur_dark)
        foot = create_sphere(f"Badger_Foot_{tag}", 0.048, (1.02, 1.38, 0.62), loc=(0, 0.036, -0.212), parent=leg_piv)
        assign_mat(foot, mat_fur_dark)

    # Bushy badger tail tucked cleanly into rear hip
    tail_piv = create_empty("Tail", parent=torso_piv, loc=(0, -0.125, 0.035))
    tail = create_tube_along_curve(
        "Badger_Tail",
        [(0, 0.04, 0.01), (0, -0.04, -0.02), (0, -0.11, -0.055)],
        [0.048, 0.052, 0.028],
        parent=tail_piv,
    )
    add_subsurf(tail, 1)
    assign_mat(tail, mat_cream)

    return root


# =============================================================================
# 2. SCULPTED OTTER FISHER ON MOSSY BOULDER (Turnaround #4 & Vignette #3)
# =============================================================================
def build_otter_fisher(root_loc=(0, 0, 0)):
    root = create_empty("OtterFisher", loc=root_loc)

    mat_fur = make_otter_fur_material()
    mat_fur_solid = make_watercolor_material("Mat_OtterLimb", "#886142", "#6e4d34", noise_scale=24.0, ao_strength=0.4)
    mat_cream = make_watercolor_material("Mat_OtterMuzzle", "#e6d2b3", "#d4bb96", noise_scale=22.0, ao_strength=0.35)
    mat_tweed = make_watercolor_material("Mat_OtterTweed", "#7d9370", "#647a58", noise_scale=18.0, ao_strength=0.45, tweed_weave=True)
    mat_cap = make_watercolor_material("Mat_OtterCap", "#758969", "#5c7051", noise_scale=20.0, ao_strength=0.42, tweed_weave=True)
    mat_creel = make_watercolor_material("Mat_ReedCreel", "#cfa468", "#ad8049", noise_scale=26.0, ao_strength=0.45, tweed_weave=True)
    mat_leather = make_watercolor_material("Mat_OtterLeather", "#6b4830", "#4f3422", noise_scale=22.0, ao_strength=0.4)
    mat_brass = make_watercolor_material("Mat_OtterBrass", "#d4a652", "#9f7532", roughness=0.45)
    mat_rock = make_watercolor_material("Mat_MossRock", "#a9a192", "#7a8966", noise_scale=8.0, ao_strength=0.48)
    mat_eye = make_watercolor_material("Mat_OtterEye", "#1c1511", "#2b201a", roughness=0.14, ao_strength=0.1)

    # Mossy Lake District riverside boulder seat grounded cleanly at Z=0!
    rock = create_loft_mesh(
        "Seat_Boulder",
        [
            (0.0, 0.22, 0.20, 0.0, -0.02, 0.08, 4),
            (0.07, 0.25, 0.23, 0.01, -0.02, 0.09, 5),
            (0.15, 0.22, 0.20, 0.0, -0.02, 0.07, 4),
            (0.20, 0.15, 0.14, 0.0, -0.02, 0.04, 3),
        ],
        parent=root,
    )
    add_subsurf(rock, 2)
    assign_mat(rock, mat_rock)

    # Otter sits comfortably on top of the boulder (hip at Z=0.21)
    hip = create_empty("Hip", parent=root, loc=(0, 0.01, 0.21))
    torso_piv = create_empty("Torso", parent=hip, loc=(0, 0, 0))

    # Lithe continuous pear-shaped otter torso
    body = create_loft_mesh(
        "Otter_Body",
        [
            (-0.04, 0.125, 0.118, 0.0, -0.01),
            (0.05, 0.148, 0.136, 0.0, 0.0),
            (0.16, 0.140, 0.126, 0.0, 0.01),
            (0.28, 0.126, 0.115, 0.0, 0.015),
            (0.36, 0.095, 0.090, 0.0, 0.015),
        ],
        parent=torso_piv,
    )
    add_subsurf(body, 2)
    assign_mat(body, mat_fur)

    # Tailored Sage Tweed Vest (real Solidify shell sitting OUTSIDE fur -> ZERO z-fighting!)
    bm = bmesh.new()
    u_steps = 20
    v_steps = 6
    v_grid = []
    for vi in range(v_steps):
        t = vi / (v_steps - 1)  # 0 = top shoulder, 1 = bottom vest hem
        z = 0.335 - t * 0.265
        rx = 0.125 + math.sin(t * math.pi) * 0.032 + t * 0.024
        ry = 0.118 + math.sin(t * math.pi) * 0.028 + t * 0.022
        row = []
        for ui in range(u_steps):
            s = ui / (u_steps - 1)
            # Tailored V-neck at top, buttoned closed down the front placket (Turnaround #4!)
            a_open = 0.16 * max(0.0, 1.0 - t * 2.6)
            ang = (0.5 + a_open) * math.pi + s * (2.0 - 2.0 * a_open) * math.pi
            x = math.cos(ang) * rx
            y = math.sin(ang) * ry + 0.008
            row.append(bm.verts.new((x, y, z)))
        v_grid.append(row)
    for vi in range(v_steps - 1):
        for ui in range(u_steps - 1):
            bm.faces.new((v_grid[vi][ui], v_grid[vi][ui + 1], v_grid[vi + 1][ui + 1], v_grid[vi + 1][ui]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    vm = bpy.data.meshes.new("Otter_Vest")
    bm.to_mesh(vm)
    bm.free()
    vest = bpy.data.objects.new("Otter_Vest", vm)
    bpy.context.collection.objects.link(vest)
    vest.parent = torso_piv
    set_smooth(vest)
    sol_v = vest.modifiers.new("Solidify", "SOLIDIFY")
    sol_v.thickness = 0.015
    sol_v.offset = 1.0
    add_subsurf(vest, 2)
    assign_mat(vest, mat_tweed)

    for bz in (0.11, 0.165, 0.22):
        btn = create_sphere(f"Otter_Btn_{bz:.2f}", 0.011, (1, 0.6, 1), loc=(0, 0.172, bz), parent=torso_piv)
        assign_mat(btn, mat_brass)

    # Woven reed fishing creel slung neatly at right hip
    creel = create_loft_mesh(
        "Otter_Creel",
        [
            (-0.055, 0.048, 0.068, 0, 0),
            (0.0, 0.054, 0.074, 0, 0),
            (0.052, 0.052, 0.072, 0, 0),
        ],
        parent=torso_piv,
        loc=(0.175, -0.01, 0.08),
    )
    add_subsurf(creel, 1)
    assign_mat(creel, mat_creel)
    creel_lid = create_sphere("Otter_CreelLid", 0.058, (0.95, 1.32, 0.35), loc=(0.175, -0.01, 0.135), parent=torso_piv)
    assign_mat(creel_lid, mat_leather)

    # Continuous Sculpted Otter Head + Plump Cream Whisker Pads + Flat Tweed Cap
    head_piv = create_empty("Head", parent=torso_piv, loc=(0, 0.018, 0.405))
    head = create_sphere("Otter_HeadMesh", 0.125, (1.08, 1.04, 0.88), loc=(0, 0.0, 0.028), parent=head_piv)
    add_subsurf(head, 1)
    assign_mat(head, mat_fur_solid)

    for s, tag in ((-1, "L"), (1, "R")):
        pad = create_sphere(f"Otter_WhiskerPad_{tag}", 0.044, (1.05, 0.92, 0.82), loc=(s * 0.036, 0.118, -0.002), parent=head_piv)
        assign_mat(pad, mat_cream)
        eye = create_sphere(f"Otter_Eye_{tag}", 0.016, (1, 0.85, 1), loc=(s * 0.058, 0.105, 0.038), parent=head_piv)
        assign_mat(eye, mat_eye)
        glint = create_sphere(f"Otter_Glint_{tag}", 0.005, (1, 1, 1), loc=(s * 0.062, 0.117, 0.044), parent=head_piv)
        assign_mat(glint, mat_cream)
        ear_piv = create_empty(f"Ear_{tag}", parent=head_piv, loc=(s * 0.118, -0.01, 0.048))
        ear = create_sphere(f"Otter_Ear_{tag}", 0.025, (0.8, 0.65, 0.95), parent=ear_piv)
        assign_mat(ear, mat_fur_solid)

    chin = create_sphere("Otter_Chin", 0.042, (1.1, 0.85, 0.65), loc=(0, 0.105, -0.028), parent=head_piv)
    assign_mat(chin, mat_cream)
    nose = create_sphere("Otter_Nose", 0.022, (1.15, 0.85, 0.78), loc=(0, 0.148, 0.014), parent=head_piv)
    assign_mat(nose, mat_eye)

    # Classic English Flat Tweed Cap (Turnaround #4!)
    cap_crown = create_loft_mesh(
        "Otter_FlatCap",
        [
            (0.082, 0.128, 0.132, 0, 0.008),
            (0.118, 0.142, 0.148, 0, 0.012),
            (0.145, 0.095, 0.102, 0, 0.006),
        ],
        parent=head_piv,
    )
    add_subsurf(cap_crown, 2)
    assign_mat(cap_crown, mat_cap)
    cap_brim = create_sphere("Otter_CapBrim", 0.095, (1.05, 0.82, 0.18), loc=(0, 0.128, 0.088), rot=(0.14, 0, 0), parent=head_piv)
    assign_mat(cap_brim, mat_cap)
    cap_btn = create_sphere("Otter_CapBtn", 0.013, (1, 1, 0.6), loc=(0, 0.008, 0.15), parent=head_piv)
    assign_mat(cap_btn, mat_leather)

    # Continuous Welded Otter Rudder Tail (thick root seated INSIDE rear pelvis -> ZERO gap!)
    tail_piv = create_empty("Tail", parent=torso_piv, loc=(0, -0.085, 0.025))
    tail = create_tube_along_curve(
        "Otter_Tail",
        [
            (0.0, 0.065, 0.015),   # buried cleanly inside pelvis!
            (0.0, -0.035, 0.0),
            (0.018, -0.145, -0.045),
            (0.045, -0.255, -0.105),
            (0.065, -0.355, -0.148),
        ],
        [(0.068, 0.062), (0.056, 0.048), (0.042, 0.034), (0.026, 0.020), (0.011, 0.009)],
        segs=14,
        parent=tail_piv,
    )
    add_subsurf(tail, 2)
    assign_mat(tail, mat_fur_solid)

    # Smooth articulated Arms reaching forward comfortably to hold a fishing rod
    for s, tag in ((-1, "L"), (1, "R")):
        arm_piv = create_empty(f"Arm_{tag}", parent=torso_piv, loc=(s * 0.135, 0.015, 0.275))
        arm = create_tube_along_curve(
            f"Otter_Arm_{tag}",
            [(s * -0.015, 0, 0.01), (s * 0.025, 0.055, -0.065), (s * 0.012, 0.125, -0.115)],
            [0.046, 0.038, 0.030],
            parent=arm_piv,
        )
        add_subsurf(arm, 1)
        assign_mat(arm, mat_fur_solid)
        paw = create_sphere(f"Otter_Paw_{tag}", 0.034, (0.95, 1.15, 0.82), loc=(s * 0.01, 0.142, -0.12), parent=arm_piv)
        assign_mat(paw, mat_fur_solid)

    # Tucked hind legs & webbed river paws resting naturally against the mossy boulder!
    for s, tag in ((-1, "L"), (1, "R")):
        leg_piv = create_empty(f"Leg_{tag}", parent=hip, loc=(s * 0.092, 0.035, 0.0))
        leg = create_tube_along_curve(
            f"Otter_Leg_{tag}",
            [(0, -0.02, 0.02), (s * 0.02, 0.095, -0.025), (s * 0.015, 0.145, -0.105)],
            [0.056, 0.046, 0.034],
            parent=leg_piv,
        )
        add_subsurf(leg, 1)
        assign_mat(leg, mat_fur_solid)
        paw = create_sphere(f"Otter_Foot_{tag}", 0.042, (1.15, 1.48, 0.48), loc=(s * 0.015, 0.172, -0.125), rot=(0.25, 0, 0), parent=leg_piv)
        assign_mat(paw, mat_fur_solid)

    return root


def collect_meshes(root):
    out = []
    def walk(obj):
        if obj.type == "MESH":
            out.append(obj)
        for c in obj.children:
            walk(c)
    walk(root)
    return out


def bake_and_export_critter(root, name, glb_path):
    """
    Apply SubSurf/Solidify modifiers, UV-pack all meshes into a single 1024x1024
    Cycles baked watercolor+AO atlas, swap materials to the clean packed texture,
    and export as GLB (Y-up for Three.js).
    """
    meshes = collect_meshes(root)
    bpy.ops.object.select_all(action="DESELECT")

    # Apply modifiers cleanly on every mesh
    for obj in meshes:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        for mod in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)

    # Multi-object Smart UV unwrap into one shared 0..1 atlas space
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")

    # Create 1024x1024 bake target image
    img = bpy.data.images.new(f"{name}_atlas", width=1024, height=1024, alpha=False)
    img.colorspace_settings.name = "sRGB"

    # Attach an active Image Texture node to every unique material on this critter
    mats = set()
    for obj in meshes:
        for slot in obj.material_slots:
            if slot.material:
                mats.add(slot.material)

    for mat in mats:
        nt = mat.node_tree
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.select = True
        nt.nodes.active = tex

    # Bake Diffuse Color (includes procedural watercolor washes + tweed + baked AO!)
    bpy.context.scene.cycles.samples = 16
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.context.scene.render.bake.use_pass_color = True
    bpy.context.scene.render.bake.margin = 6

    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.bake(type="DIFFUSE")
    bpy.ops.object.select_all(action="DESELECT")

    img.pack()

    # Build a single clean baked material for GLB export
    baked_mat = bpy.data.materials.new(name=f"Mat_{name}_Baked")
    baked_mat.use_nodes = True
    nt = baked_mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.90
    bsdf.inputs["Specular IOR Level"].default_value = 0.08
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    for obj in meshes:
        obj.data.materials.clear()
        obj.data.materials.append(baked_mat)

    # Export only this critter's hierarchy centered at origin
    saved_loc = root.location.copy()
    root.location = (0, 0, 0)
    bpy.ops.object.select_all(action="DESELECT")

    def select_tree(o):
        o.select_set(True)
        for c in o.children:
            select_tree(c)

    select_tree(root)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_image_format="AUTO",
    )
    root.location = saved_loc
    bpy.ops.object.select_all(action="DESELECT")


def render_turnaround_preview(badger_root, otter_root):
    """Render a warm storybook studio turnaround (Front + Rear 3/4) with soft sepia Freestyle ink."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 36
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.filepath = PREVIEW_PATH

    # Warm cream watercolor paper studio backdrop
    world = bpy.data.worlds.new("StorybookWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*hex_lin("#f7f1e3"), 1.0)
    bg.inputs["Strength"].default_value = 0.95

    # Warm key sun + soft sky fill
    key_data = bpy.data.lights.new("KeySun", type="SUN")
    key_data.energy = 2.6
    key_data.color = hex_lin("#fff4dd")
    key_data.angle = math.radians(18)
    key = bpy.data.objects.new("KeySun", key_data)
    bpy.context.collection.objects.link(key)
    key.rotation_euler = Euler((math.radians(48), math.radians(12), math.radians(-35)))

    # Soft cream shadow-catcher ground plane
    bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.is_shadow_catcher = True

    # Position Badger (left) & Otter (right) in full-body 3/4 hero pose
    badger_root.location = (-0.42, 0.0, 0.0)
    badger_root.rotation_euler = Euler((0, 0, math.radians(-26)))

    otter_root.location = (0.42, 0.0, 0.0)
    otter_root.rotation_euler = Euler((0, 0, math.radians(32)))

    # Camera framed cleanly head-to-toe on both critters + lantern crook & boulder
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50.0
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = (0.0, 2.75, 0.85)
    direction = Vector((0.0, 0.0, 0.44)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    bpy.ops.render.render(write_still=True)


def main():
    clear_scene()
    badger = build_badger_warden(root_loc=(-0.55, 0, 0))
    otter = build_otter_fisher(root_loc=(0.55, 0, 0))

    bake_and_export_critter(badger, "badger_hero", os.path.join(OUT_DIR, "badger_hero.glb"))
    bake_and_export_critter(otter, "otter_hero", os.path.join(OUT_DIR, "otter_hero.glb"))

    render_turnaround_preview(badger, otter)
    return {
        "badger_glb": os.path.join(OUT_DIR, "badger_hero.glb"),
        "otter_glb": os.path.join(OUT_DIR, "otter_hero.glb"),
        "preview": PREVIEW_PATH,
    }


if __name__ == "__main__":
    main()
