"""Author Gideon (Bear) as a review-pending village study GLB (Blender 5.3+).

Gideon is the locked cast's weary hearth-father and former boatbuilder:
broad-shouldered warm brown bear, greying muzzle, heavy madder/umber wool
cardigan with visibly darned elbow patches, salt-stained boots, and a
tarnished brass compass at his belt. Reference hand:
  - docs/art-direction/cast-bridge-dusk-concept.jpg
  - docs/art-direction/cast-depth-study-sheet.jpg
  - docs/village/STORY.md

The builder matches the live critter GLB contract in
`apps/web/src/components/village/critters/critterGlbRig.ts`:
  - 17-bone biped armature named `CritterRig`, plus GripLeft/GripRight,
    Ear_L/Ear_R and Tail
  - skinned mesh named `Critter_Mesh`, grounded at y = 0, facing +Z in glTF
    (Blender -Y), authored taller and broader than the 0.76 m Phase 1 rigs
  - one 512x512 baked watercolor atlas on a single rough material
  - Idle, Walk, and Work skeletal clips
  - exported without Draco to
    apps/web/public/models/village/studies/gideon_bear_study.glb

This builder remains the canonical CritterRig, matte material, atlas and clip
reference for the cast. For raw Image-to-3D or hand-sculpted meshes, use
`scripts/blender/admit_character_sculpt.py` instead. The temporary primitive
`gideon_bear_study.glb` was removed after that admission script landed.

The study is NOT admitted to hero/manifest.json. Review it beside the concept
sheets and the live villagers before promotion.

Run from the repository root:
    /Applications/Blender.app/Contents/MacOS/Blender --background \
      --factory-startup --python-exit-code 1 \
      --python scripts/blender/build_gideon_bear.py

Optional arguments after `--`:
    --out PATH            override the output GLB path
    --preview PATH        render a studio preview to PATH
    --view front|side|back|three-quarter
    --atlas-size 512      baked atlas resolution (default 512)
"""
from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = (
    ROOT
    / "apps"
    / "web"
    / "public"
    / "models"
    / "village"
    / "studies"
    / "gideon_bear_study.glb"
)
MAX_BYTES = round(1.2 * 1024 * 1024)

# Name masks shared with the live cast atlas conventions.
MESH_NAME = "Critter_Mesh"
RIG_NAME = "CritterRig"
MATERIAL_NAME = "Material_0"


# ---------------------------------------------------------------------------
# Coordinates & colour helpers
# ---------------------------------------------------------------------------
def to_blender(p):
    """Game character-local (right, up, forward) -> Blender (right, back, up)."""
    x, y, z = p
    return (x, -z, y)


def to_game(p):
    """Blender (right, back, up) -> game character-local (right, up, forward)."""
    x, y, z = p
    return (x, z, -y)


def srgb_to_linear(c):
    return tuple(
        v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
        for v in c
    )


def hex_lin(h):
    h = h.lstrip("#")
    return srgb_to_linear(
        (
            int(h[0:2], 16) / 255.0,
            int(h[2:4], 16) / 255.0,
            int(h[4:6], 16) / 255.0,
        )
    )


def smooth(a, b, value):
    t = min(1.0, max(0.0, (value - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# Scene & material helpers
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def _band_wave(nodes, links, tc, axis, scale, distortion=1.4):
    wave = nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = axis
    wave.inputs["Scale"].default_value = scale
    wave.inputs["Distortion"].default_value = distortion
    links.new(tc.outputs["Object"], wave.inputs["Vector"])
    return wave


def make_wash_material(
    name,
    colors,
    *,
    noise_scale=18.0,
    noise_stretch=(1.0, 1.0, 1.0),
    weave=False,
    weave_scale=34.0,
    weave_strength=0.16,
    salt_stains=False,
    roughness=0.94,
):
    """Hand-painted watercolor wash in object coordinates, baked to the atlas.

    No directional light or continuous AO nodes are used: only flat pigment
    variation, optional knit crosshatch and selective boot salt stains.
    """
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = 0.05
    if "Metallic" in bsdf.inputs:
        bsdf.inputs["Metallic"].default_value = 0.0
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nodes.new("ShaderNodeTexCoord")
    tex_vec = tc.outputs["Object"]
    if noise_stretch != (1.0, 1.0, 1.0):
        mapping = nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = noise_stretch
        links.new(tex_vec, mapping.inputs["Vector"])
        tex_vec = mapping.outputs["Vector"]

    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.62
    noise.inputs["Distortion"].default_value = 0.35
    links.new(tex_vec, noise.inputs["Vector"])

    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "EASE"
    elements = ramp.color_ramp.elements
    elements[0].position = 0.24
    elements[0].color = (*hex_lin(colors[0]), 1.0)
    elements[1].position = 0.78
    elements[1].color = (*hex_lin(colors[-1]), 1.0)
    if len(colors) == 3:
        mid = elements.new(0.51)
        mid.color = (*hex_lin(colors[1]), 1.0)
    elif len(colors) > 3:
        for i, c in enumerate(colors[1:-1], start=1):
            el = elements.new(0.24 + 0.54 * i / (len(colors) - 1))
            el.color = (*hex_lin(c), 1.0)
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    color_out = ramp.outputs["Color"]

    if weave:
        wave_x = _band_wave(nodes, links, tc, "X", weave_scale, 2.0)
        wave_y = _band_wave(nodes, links, tc, "Y", weave_scale, 2.0)
        mult_w = nodes.new("ShaderNodeMath")
        mult_w.operation = "MULTIPLY"
        links.new(wave_x.outputs["Fac"], mult_w.inputs[0])
        links.new(wave_y.outputs["Fac"], mult_w.inputs[1])
        mix_w = nodes.new("ShaderNodeMix")
        mix_w.data_type = "RGBA"
        mix_w.blend_type = "MULTIPLY"
        mix_w.inputs["Factor"].default_value = weave_strength
        links.new(color_out, mix_w.inputs["A"])
        links.new(mult_w.outputs["Value"], mix_w.inputs["B"])
        color_out = mix_w.outputs["Result"]

    if salt_stains:
        # Blender object coords: Z = up, -Y = forward (toe). Salt pools low
        # around soaked toes and the boot foot with a broken tide line.
        sep = nodes.new("ShaderNodeSeparateXYZ")
        links.new(tc.outputs["Object"], sep.inputs["Vector"])

        low = nodes.new("ShaderNodeMapRange")
        low.clamp = True
        low.inputs["From Min"].default_value = 0.003
        low.inputs["From Max"].default_value = 0.050
        low.inputs["To Min"].default_value = 0.32
        low.inputs["To Max"].default_value = 0.0
        links.new(sep.outputs["Z"], low.inputs["Value"])

        toe = nodes.new("ShaderNodeMapRange")
        toe.clamp = True
        toe.inputs["From Min"].default_value = -0.090
        toe.inputs["From Max"].default_value = 0.010
        toe.inputs["To Min"].default_value = 0.21
        toe.inputs["To Max"].default_value = 0.0
        links.new(sep.outputs["Y"], toe.inputs["Value"])

        add = nodes.new("ShaderNodeMath")
        add.operation = "ADD"
        links.new(low.outputs["Result"], add.inputs[0])
        links.new(toe.outputs["Result"], add.inputs[1])

        speck = nodes.new("ShaderNodeTexNoise")
        speck.inputs["Scale"].default_value = 46.0
        speck.inputs["Detail"].default_value = 5.0
        speck.inputs["Roughness"].default_value = 0.7
        links.new(tc.outputs["Object"], speck.inputs["Vector"])
        speck_range = nodes.new("ShaderNodeMapRange")
        speck_range.clamp = True
        speck_range.inputs["From Min"].default_value = 0.38
        speck_range.inputs["From Max"].default_value = 0.76
        speck_range.inputs["To Min"].default_value = 0.0
        speck_range.inputs["To Max"].default_value = 1.0
        links.new(speck.outputs["Fac"], speck_range.inputs["Value"])

        salt_fac = nodes.new("ShaderNodeMath")
        salt_fac.operation = "MULTIPLY"
        links.new(add.outputs["Value"], salt_fac.inputs[0])
        links.new(speck_range.outputs["Result"], salt_fac.inputs[1])

        salt_clamp = nodes.new("ShaderNodeMath")
        salt_clamp.operation = "MINIMUM"
        salt_clamp.inputs[1].default_value = 0.56
        links.new(salt_fac.outputs["Value"], salt_clamp.inputs[0])

        salt_mix = nodes.new("ShaderNodeMix")
        salt_mix.data_type = "RGBA"
        salt_mix.inputs["B"].default_value = (*hex_lin("#d2c6ad"), 1.0)
        links.new(salt_clamp.outputs["Value"], salt_mix.inputs["Factor"])
        links.new(color_out, salt_mix.inputs["A"])
        color_out = salt_mix.outputs["Result"]

    links.new(color_out, bsdf.inputs["Base Color"])
    return mat


# ---------------------------------------------------------------------------
# Geometry primitives (authored in game right/up/forward coordinates)
# ---------------------------------------------------------------------------
COLLECTION = None
PARTS = []


def _finish_mesh(name, verts_game, faces, material, role, *, smooth_shade=True):
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    mesh.from_pydata([to_blender(p) for p in verts_game], [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    if smooth_shade:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj["gideon_role"] = role
    mesh.materials.append(material)
    COLLECTION.objects.link(obj)
    PARTS.append(obj)
    return obj


def add_subsurf(obj, levels=1):
    if levels <= 0:
        return None
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.subdivision_type = "CATMULL_CLARK"
    mod.levels = levels
    mod.render_levels = levels
    return mod


def add_solidify(obj, thickness=0.008, offset=1.0):
    mod = obj.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = thickness
    mod.offset = offset
    return mod


def create_loft(
    name,
    rings,
    *,
    segs=22,
    material,
    role="torso",
    close_bottom=True,
    close_top=True,
    loc=(0.0, 0.0, 0.0),
):
    """Vertical organic loft. Ring: (y, rx, rz, ox, oz[, wave_amp, wave_freq])."""
    ox0, oy0, oz0 = loc
    verts = []
    ring_verts = []
    for ring in rings:
        y, rx, rz, ox, oz = ring[:5]
        amp = ring[5] if len(ring) > 5 else 0.0
        freq = ring[6] if len(ring) > 6 else 5.0
        row = []
        for i in range(segs):
            a = (i / segs) * math.tau
            fold = 1.0 + amp * math.sin(a * freq + y * 5.2)
            pt = (
                ox0 + ox + math.cos(a) * rx * fold,
                oy0 + y,
                oz0 + oz + math.sin(a) * rz * fold,
            )
            row.append(len(verts))
            verts.append(pt)
        ring_verts.append(row)
    faces = []
    for r0, r1 in zip(ring_verts[:-1], ring_verts[1:]):
        for i in range(segs):
            ni = (i + 1) % segs
            faces.append((r0[i], r0[ni], r1[ni], r1[i]))
    if close_bottom:
        faces.append(tuple(reversed(ring_verts[0])))
    if close_top:
        faces.append(tuple(ring_verts[-1]))
    return _finish_mesh(name, verts, faces, material, role)


def create_loft_z(
    name,
    rings,
    *,
    segs=16,
    material,
    role="boot_R",
    close_back=True,
    close_front=True,
    loc=(0.0, 0.0, 0.0),
):
    """Horizontal loft along forward +Z. Ring: (z, rx, ry, cx, cy[, amp, freq])."""
    ox0, oy0, oz0 = loc
    verts = []
    ring_verts = []
    for ring in rings:
        z, rx, ry, cx, cy = ring[:5]
        amp = ring[5] if len(ring) > 5 else 0.0
        freq = ring[6] if len(ring) > 6 else 4.0
        row = []
        for i in range(segs):
            a = (i / segs) * math.tau
            fold = 1.0 + amp * math.sin(a * freq + z * 4.8)
            row.append(len(verts))
            verts.append(
                (
                    ox0 + cx + math.cos(a) * rx * fold,
                    oy0 + cy + math.sin(a) * ry * fold,
                    oz0 + z,
                )
            )
        ring_verts.append(row)
    faces = []
    for r0, r1 in zip(ring_verts[:-1], ring_verts[1:]):
        for i in range(segs):
            ni = (i + 1) % segs
            faces.append((r0[i], r0[ni], r1[ni], r1[i]))
    if close_back:
        faces.append(tuple(reversed(ring_verts[0])))
    if close_front:
        faces.append(tuple(ring_verts[-1]))
    return _finish_mesh(name, verts, faces, material, role)


def create_tube(
    name,
    points,
    radii,
    *,
    segs=12,
    material,
    role="torso",
    cap_ends=True,
    closed=False,
):
    pts = [Vector(p) for p in points]
    rings = []
    verts = []
    for idx, pt in enumerate(pts):
        if closed:
            tangent = (pts[(idx + 1) % len(pts)] - pts[(idx - 1) % len(pts)]).normalized()
        elif idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()
        up_ref = Vector((0, 1, 0)) if abs(tangent.y) < 0.92 else Vector((1, 0, 0))
        side = tangent.cross(up_ref).normalized()
        up = side.cross(tangent).normalized()
        r = radii[idx] if isinstance(radii, (list, tuple)) else radii
        rx, ry = (r[0], r[1]) if isinstance(r, (tuple, list)) else (r, r)
        row = []
        for i in range(segs):
            a = (i / segs) * math.tau
            p = pt + side * (math.cos(a) * rx) + up * (math.sin(a) * ry)
            row.append(len(verts))
            verts.append((p.x, p.y, p.z))
        rings.append(row)
    faces = []
    count = len(rings)
    span = count if closed else count - 1
    for r_idx in range(span):
        r0 = rings[r_idx]
        r1 = rings[(r_idx + 1) % count]
        for i in range(segs):
            ni = (i + 1) % segs
            faces.append((r0[i], r0[ni], r1[ni], r1[i]))
    if cap_ends and not closed:
        faces.append(tuple(reversed(rings[0])))
        faces.append(tuple(rings[-1]))
    return _finish_mesh(name, verts, faces, material, role)


def create_ellipsoid(
    name,
    center,
    radii,
    *,
    rot=(0.0, 0.0, 0.0),
    segs=16,
    vsegs=10,
    material,
    role="head",
):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=vsegs, radius=1.0)
    rot_m = Euler(rot, "XYZ").to_matrix()
    cx, cy, cz = center
    rx, ry, rz = radii
    for v in bm.verts:
        local = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
        p = rot_m @ local + Vector((cx, cy, cz))
        v.co = Vector(to_blender((p.x, p.y, p.z)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj["gideon_role"] = role
    mesh.materials.append(material)
    COLLECTION.objects.link(obj)
    PARTS.append(obj)
    return obj


# ---------------------------------------------------------------------------
# Landmarks & cardigan profile (game coords: x right, y up, z forward)
# ---------------------------------------------------------------------------
# Kept just over 0.96 m tall and deliberately broader than the 0.76 m Phase 1
# rigs while keeping the same ground origin and bone proportions.
CARDIGAN_RINGS = [
    (0.318, 0.170, 0.134, 0.0, 0.018, 0.010, 5),
    (0.336, 0.218, 0.172, 0.0, 0.020, 0.030, 7),
    (0.378, 0.234, 0.184, 0.0, 0.025, 0.027, 7),
    (0.432, 0.242, 0.192, 0.0, 0.030, 0.022, 6),
    (0.492, 0.246, 0.195, 0.0, 0.032, 0.018, 6),
    (0.556, 0.246, 0.191, 0.0, 0.028, 0.016, 6),
    (0.620, 0.250, 0.184, 0.0, 0.022, 0.014, 5),
    (0.682, 0.258, 0.175, 0.0, 0.016, 0.012, 5),
    (0.730, 0.226, 0.156, 0.0, 0.012, 0.010, 5),
    (0.762, 0.150, 0.122, 0.0, 0.008, 0.006, 5),
]


def shoulder(sign):
    return Vector((sign * 0.192, 0.692, 0.0))


def elbow(sign):
    return Vector((sign * 0.256, 0.574, -0.008))


def wrist(sign):
    return Vector((sign * 0.289, 0.468, 0.036))


def grip(sign):
    return Vector((sign * 0.302, 0.430, 0.064))


def hip(sign):
    return Vector((sign * 0.105, 0.374, 0.0))


def knee(sign):
    return Vector((sign * 0.108, 0.204, 0.004))


def ankle(sign):
    return Vector((sign * 0.108, 0.072, -0.004))


def foot_tip(sign):
    return Vector((sign * 0.108, 0.022, 0.118))


def cardigan_at(y):
    rings = CARDIGAN_RINGS
    if y <= rings[0][0]:
        return rings[0][1:]
    if y >= rings[-1][0]:
        return rings[-1][1:]
    for a, b in zip(rings[:-1], rings[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * t for i in range(1, 7))
    return rings[-1][1:]


def cardigan_front_z(y, x):
    rx, rz, _ox, oz, _amp, _freq = cardigan_at(y)
    q = max(0.0, 1.0 - (x / max(rx, 1e-4)) ** 2)
    return oz + rz * math.sqrt(q)


# ---------------------------------------------------------------------------
# Character parts
# ---------------------------------------------------------------------------
def build_materials():
    return {
        "fur": make_wash_material(
            "Gideon_Fur",
            ["#6c442b", "#8e5c3a", "#ad7a52"],
            noise_scale=24.0,
            noise_stretch=(1.0, 0.45, 1.0),
        ),
        "fur_dark": make_wash_material(
            "Gideon_FurDark",
            ["#4f3020", "#6b452d", "#835a3c"],
            noise_scale=26.0,
            noise_stretch=(1.0, 0.5, 1.0),
        ),
        "muzzle_grey": make_wash_material(
            "Gideon_GreyMuzzle",
            ["#746f67", "#9e988d", "#c8c0b1"],
            noise_scale=28.0,
            noise_stretch=(1.0, 0.55, 1.0),
        ),
        "ear_inner": make_wash_material(
            "Gideon_EarInner",
            ["#8d8172", "#b6aa98", "#d3c8b4"],
            noise_scale=26.0,
        ),
        "nose": make_wash_material(
            "Gideon_Nose",
            ["#241a15", "#3a2a20", "#4d382b"],
            noise_scale=30.0,
        ),
        "eye": make_wash_material(
            "Gideon_Eye",
            ["#1b130f", "#2b1e17", "#3a291e"],
            noise_scale=40.0,
        ),
        "glint": make_wash_material(
            "Gideon_Glint",
            ["#f5ecd8", "#fff7e7"],
            noise_scale=8.0,
        ),
        "cardigan": make_wash_material(
            "Gideon_Cardigan",
            ["#552c24", "#7a3f30", "#9a5941"],
            noise_scale=17.0,
            noise_stretch=(1.0, 1.0, 1.0),
            weave=True,
            weave_scale=42.0,
            weave_strength=0.22,
        ),
        "cardigan_trim": make_wash_material(
            "Gideon_CardiganTrim",
            ["#43221d", "#613026", "#7d4434"],
            noise_scale=20.0,
            weave=True,
            weave_scale=54.0,
            weave_strength=0.24,
        ),
        "patch": make_wash_material(
            "Gideon_ElbowPatch",
            ["#7a4e34", "#a06b45", "#bd8954"],
            noise_scale=24.0,
            weave=True,
            weave_scale=60.0,
            weave_strength=0.30,
        ),
        "thread": make_wash_material(
            "Gideon_DarningThread",
            ["#b89b69", "#d8c092", "#ead8b0"],
            noise_scale=40.0,
        ),
        "trousers": make_wash_material(
            "Gideon_Trousers",
            ["#302723", "#443730", "#59493f"],
            noise_scale=18.0,
            weave=True,
            weave_scale=36.0,
            weave_strength=0.15,
        ),
        "boots": make_wash_material(
            "Gideon_Boots",
            ["#231711", "#39251a", "#4e3426"],
            noise_scale=22.0,
            salt_stains=True,
        ),
        "sole": make_wash_material(
            "Gideon_Sole",
            ["#1c1613", "#2b211b", "#3a2d24"],
            noise_scale=26.0,
        ),
        "brass": make_wash_material(
            "Gideon_Brass",
            ["#67552f", "#95804b", "#c0a25f", "#7d7553"],
            noise_scale=24.0,
        ),
        "compass_face": make_wash_material(
            "Gideon_CompassFace",
            ["#3a3024", "#564836", "#70604a"],
            noise_scale=30.0,
        ),
        "compass_ink": make_wash_material(
            "Gideon_CompassInk",
            ["#2a2119", "#3d2f22", "#4c3b2a"],
            noise_scale=34.0,
        ),
        "leather": make_wash_material(
            "Gideon_Leather",
            ["#352419", "#523726", "#6d4a32"],
            noise_scale=22.0,
        ),
        "buttons": make_wash_material(
            "Gideon_Buttons",
            ["#9b825b", "#c1a77c", "#dfcaa0"],
            noise_scale=26.0,
        ),
        "pocket": make_wash_material(
            "Gideon_Pockets",
            ["#4a271f", "#69372b", "#824936"],
            noise_scale=20.0,
            weave=True,
            weave_scale=46.0,
            weave_strength=0.22,
        ),
    }


def build_cardigan(mats):
    body = create_loft(
        "Gideon_CardiganBody",
        CARDIGAN_RINGS,
        segs=20,
        material=mats["cardigan"],
        role="torso",
    )
    add_subsurf(body, 1)

    # Raised front placket band along the cardigan opening.
    placket_pts = []
    for y in (0.338, 0.40, 0.47, 0.54, 0.61, 0.68, 0.735, 0.762):
        placket_pts.append((0.012, y, cardigan_front_z(y, 0.012) + 0.004))
    placket = create_tube(
        "Gideon_CardiganPlacket",
        placket_pts,
        [0.0125] * len(placket_pts),
        segs=7,
        material=mats["cardigan_trim"],
        role="torso",
    )
    add_subsurf(placket, 0)

    # Heavy knitted shawl collar: lapels + back roll in one continuous roll.
    collar_pts = [
        (-0.088, 0.628, cardigan_front_z(0.628, -0.088) + 0.016),
        (-0.110, 0.686, cardigan_front_z(0.686, -0.110) + 0.016),
        (-0.126, 0.727, cardigan_front_z(0.727, -0.126) + 0.010),
    ]
    for deg in range(150, 401, 30):
        a = math.radians(deg)
        x = math.cos(a) * 0.146
        z = 0.010 + math.sin(a) * 0.120
        y = 0.756 + 0.006 * math.sin(a)
        collar_pts.append((x, y, z))
    collar_pts.extend(
        [
            (0.126, 0.727, cardigan_front_z(0.727, 0.126) + 0.010),
            (0.110, 0.686, cardigan_front_z(0.686, 0.110) + 0.016),
            (0.088, 0.628, cardigan_front_z(0.628, 0.088) + 0.016),
        ]
    )
    collar_radii = [0.022, 0.027, 0.030] + [0.031] * 9 + [0.030, 0.027, 0.022]
    collar = create_tube(
        "Gideon_ShawlCollar",
        collar_pts,
        collar_radii,
        segs=10,
        material=mats["cardigan_trim"],
        role="torso",
    )
    add_subsurf(collar, 0)

    # Four worn buttons down the placket.
    for i, y in enumerate((0.425, 0.505, 0.585, 0.665)):
        button = create_ellipsoid(
            f"Gideon_Button_{i}",
            (0.024, y, cardigan_front_z(y, 0.024) + 0.017),
            (0.016, 0.016, 0.0075),
            segs=10,
            vsegs=6,
            material=mats["buttons"],
            role="torso",
        )
        button["gideon_role"] = "torso"

    # Lower patch pockets, curved onto the belly rather than flat slabs.
    for tag, s in (("L", -1), ("R", 1)):
        x = s * 0.137
        y = 0.452
        pocket = create_ellipsoid(
            f"Gideon_Pocket_{tag}",
            (x, y, cardigan_front_z(y, x) + 0.006),
            (0.054, 0.045, 0.017),
            rot=(0.0, s * 0.16, s * 0.40),
            segs=12,
            vsegs=6,
            material=mats["pocket"],
            role="torso",
        )
        pocket["gideon_role"] = "torso"


def build_arms(mats):
    for tag, s in (("L", -1), ("R", 1)):
        sh, el, wr = shoulder(s), elbow(s), wrist(s)
        mid1 = sh.lerp(el, 0.52)
        mid2 = el.lerp(wr, 0.52)
        sleeve_pts = [
            sh + Vector((-s * 0.030, 0.006, 0.0)),
            sh.lerp(el, 0.35),
            mid1,
            el,
            mid2,
            wr + Vector((s * 0.004, 0.004, 0.004)),
        ]
        sleeve_radii = [
            (0.086, 0.088),
            (0.083, 0.086),
            (0.079, 0.083),
            (0.070, 0.076),
            (0.064, 0.070),
            (0.058, 0.063),
        ]
        sleeve = create_tube(
            f"Gideon_Sleeve_{tag}",
            sleeve_pts,
            sleeve_radii,
            segs=10,
            material=mats["cardigan"],
            role=f"arm_{tag}",
        )
        add_subsurf(sleeve, 0)

        # Ribbed wool cuff around the wrist.
        axis = (wr - el).normalized()
        cuff_a = wr - axis * 0.018
        cuff_b = wr + axis * 0.010
        cuff = create_tube(
            f"Gideon_Cuff_{tag}",
            [(cuff_a.x, cuff_a.y, cuff_a.z), (cuff_b.x, cuff_b.y, cuff_b.z)],
            [0.0615, 0.0615],
            segs=10,
            material=mats["cardigan_trim"],
            role=f"arm_{tag}",
        )
        add_subsurf(cuff, 0)

        # Large warm-brown bear paw.
        paw_center = wr.lerp(grip(s), 0.72) + Vector((0.0, -0.004, 0.006))
        paw = create_ellipsoid(
            f"Gideon_Paw_{tag}",
            (paw_center.x, paw_center.y, paw_center.z),
            (0.053, 0.047, 0.058),
            rot=(0.0, 0.0, s * 0.22),
            segs=14,
            vsegs=8,
            material=mats["fur"],
            role=f"arm_{tag}",
        )
        # Soft knuckle lobes break up the mitten silhouette.
        for k, (dx, dy, dz) in enumerate(
            ((0.0, -0.020, 0.036), (-s * 0.022, -0.018, 0.028), (s * 0.022, -0.020, 0.025))
        ):
            create_ellipsoid(
                f"Gideon_PawKnuckle_{tag}_{k}",
                (
                    paw_center.x + dx,
                    paw_center.y + dy,
                    paw_center.z + dz,
                ),
                (0.021, 0.019, 0.024),
                segs=8,
                vsegs=5,
                material=mats["fur"],
                role=f"arm_{tag}",
            )

        # Curved darned elbow patch hugging the outer elbow.
        arm_axis = (wr - sh).normalized()
        out = Vector((s, 0.0, 0.0))
        out = (out - arm_axis * out.dot(arm_axis)).normalized()
        perp = arm_axis.cross(out).normalized()
        u_steps, v_steps = 7, 7
        patch_verts = []
        patch_faces = []
        for j in range(v_steps):
            v = -0.56 + 1.12 * (j / (v_steps - 1))
            for i in range(u_steps):
                u = -0.058 + 0.116 * (i / (u_steps - 1))
                tap = 1.0 - 0.12 * (u / 0.058) ** 2 - 0.10 * (v / 0.56) ** 2
                radius = (0.0765 + 0.004) * (1.0 - 0.10 * (u / 0.058) ** 2)
                p = (
                    el
                    + arm_axis * u
                    + (out * math.cos(v) + perp * math.sin(v)) * radius
                )
                patch_verts.append((p.x, p.y, p.z))
        for j in range(v_steps - 1):
            for i in range(u_steps - 1):
                a = j * u_steps + i
                b = (j + 1) * u_steps + i
                c = j * u_steps + (i + 1)
                d = (j + 1) * u_steps + (i + 1)
                patch_faces.append((a, b, c))
                patch_faces.append((c, b, d))
        patch = _finish_mesh(
            f"Gideon_ElbowPatch_{tag}",
            patch_verts,
            patch_faces,
            mats["patch"],
            f"arm_{tag}",
        )
        add_solidify(patch, thickness=0.006, offset=1.0)
        add_subsurf(patch, 0)

        # Cream darning thread: crossed stitches across each elbow patch.
        for line_idx, slope in enumerate((-1.0, 1.0)):
            pts = []
            for k in range(5):
                t = -0.038 + 0.076 * (k / 4)
                u = t
                v = slope * (t / 0.070) * 0.36
                radius = 0.089 - 0.010 * (u / 0.058) ** 2
                p = (
                    el
                    + arm_axis * u
                    + (out * math.cos(v) + perp * math.sin(v)) * radius
                )
                pts.append((p.x, p.y, p.z))
            stitch = create_tube(
                f"Gideon_ElbowStitch_{tag}_{line_idx}",
                pts,
                [0.0032] * len(pts),
                segs=5,
                material=mats["thread"],
                role=f"arm_{tag}",
                cap_ends=True,
            )
            add_subsurf(stitch, 0)
        # Two short cross tack stitches framing the darn.
        for line_idx, u_fix in enumerate((-0.046, 0.046)):
            pts = []
            for k in range(3):
                v = -0.24 + 0.48 * (k / 2)
                radius = 0.089 - 0.010 * (u_fix / 0.058) ** 2
                p = (
                    el
                    + arm_axis * u_fix
                    + (out * math.cos(v) + perp * math.sin(v)) * radius
                )
                pts.append((p.x, p.y, p.z))
            stitch = create_tube(
                f"Gideon_ElbowTack_{tag}_{line_idx}",
                pts,
                [0.0028] * len(pts),
                segs=5,
                material=mats["thread"],
                role=f"arm_{tag}",
                cap_ends=True,
            )
            add_subsurf(stitch, 0)


def build_legs_boots(mats):
    for tag, s in (("L", -1), ("R", 1)):
        hp, kn, an = hip(s), knee(s), ankle(s)
        leg_pts = [
            hp,
            hp.lerp(kn, 0.45) + Vector((0.0, 0.0, 0.012)),
            hp.lerp(kn, 0.82),
            kn.lerp(an, 0.35),
            (s * 0.108, 0.128, 0.0),
        ]
        leg_radii = [0.079, 0.074, 0.069, 0.065, 0.058]
        leg = create_tube(
            f"Gideon_TrouserLeg_{tag}",
            leg_pts,
            leg_radii,
            segs=10,
            material=mats["trousers"],
            role=f"leg_{tag}",
        )
        add_subsurf(leg, 0)

        # Salt-stained boot shaft and rounded upper.
        cx = s * 0.108
        shaft_rings = [
            (0.026, 0.068, 0.073, cx, -0.006, 0.012, 5),
            (0.060, 0.066, 0.071, cx, -0.006, 0.010, 5),
            (0.098, 0.069, 0.074, cx, -0.004, 0.012, 5),
            (0.132, 0.071, 0.076, cx, 0.0, 0.014, 5),
            (0.152, 0.073, 0.078, cx, 0.002, 0.008, 5),
        ]
        shaft = create_loft(
            f"Gideon_BootShaft_{tag}",
            shaft_rings,
            segs=14,
            material=mats["boots"],
            role=f"boot_{tag}",
        )
        add_subsurf(shaft, 0)

        foot_rings = [
            (-0.074, 0.048, 0.036, cx, 0.062),
            (-0.048, 0.067, 0.050, cx, 0.064),
            (0.004, 0.074, 0.055, cx, 0.062),
            (0.058, 0.072, 0.049, cx, 0.058),
            (0.102, 0.065, 0.040, cx, 0.051),
            (0.132, 0.052, 0.030, cx, 0.041),
            (0.148, 0.034, 0.020, cx, 0.033),
        ]
        foot = create_loft_z(
            f"Gideon_BootFoot_{tag}",
            foot_rings,
            segs=14,
            material=mats["boots"],
            role=f"boot_{tag}",
        )
        add_subsurf(foot, 0)

        # Rounded sole resting on the ground plane.
        sole_rings = [
            (-0.076, 0.050, 0.010, cx, 0.010),
            (-0.042, 0.070, 0.012, cx, 0.012),
            (0.008, 0.078, 0.012, cx, 0.012),
            (0.066, 0.076, 0.012, cx, 0.012),
            (0.112, 0.067, 0.011, cx, 0.011),
            (0.144, 0.044, 0.009, cx, 0.009),
            (0.154, 0.026, 0.007, cx, 0.007),
        ]
        sole = create_loft_z(
            f"Gideon_BootSole_{tag}",
            sole_rings,
            segs=14,
            material=mats["sole"],
            role=f"boot_{tag}",
        )
        add_subsurf(sole, 0)


def build_belt_compass(mats):
    # Heavy leather belt over the cardigan waist.
    belt_rings = [
        (0.382, 0.236, 0.187, 0.0, 0.029, 0.008, 5),
        (0.400, 0.246, 0.196, 0.0, 0.031, 0.010, 5),
        (0.419, 0.236, 0.187, 0.0, 0.029, 0.008, 5),
    ]
    belt = create_loft(
        "Gideon_Belt",
        belt_rings,
        segs=18,
        material=mats["leather"],
        role="torso",
    )
    add_subsurf(belt, 0)

    # Compass at his left-front hip (viewer's left in the concept sheets).
    cx = -0.118
    cy = 0.400
    front_z = 0.031 + 0.196 * math.sqrt(max(0.0, 1.0 - (cx / 0.246) ** 2))
    cz = front_z + 0.012

    case_rings = [
        (-0.014, 0.032, 0.032, 0.0, 0.0),
        (-0.010, 0.040, 0.040, 0.0, 0.0),
        (-0.002, 0.043, 0.043, 0.0, 0.0),
        (0.008, 0.042, 0.042, 0.0, 0.0),
        (0.013, 0.036, 0.036, 0.0, 0.0),
        (0.015, 0.030, 0.030, 0.0, 0.0),
    ]
    case = create_loft_z(
        "Gideon_CompassCase",
        case_rings,
        segs=16,
        material=mats["brass"],
        role="torso",
        loc=(cx, cy, cz),
    )
    add_subsurf(case, 0)

    # Closed brass lid face with a raised rim and embossed compass rose.
    face = create_loft_z(
        "Gideon_CompassFace",
        [
            (0.0135, 0.028, 0.028, 0.0, 0.0),
            (0.0160, 0.026, 0.026, 0.0, 0.0),
            (0.0172, 0.020, 0.020, 0.0, 0.0),
        ],
        segs=16,
        material=mats["compass_face"],
        role="torso",
        loc=(cx, cy, cz),
    )
    rim_pts = [
        (
            cx + math.cos(a) * 0.031,
            cy + math.sin(a) * 0.031,
            cz + 0.0158,
        )
        for a in [i * math.tau / 16 for i in range(16)]
    ]
    rim = create_tube(
        "Gideon_CompassRim",
        rim_pts,
        [0.0052] * len(rim_pts),
        segs=5,
        material=mats["brass"],
        role="torso",
        closed=True,
    )
    add_subsurf(rim, 0)

    # Painted compass rose lines on the closed lid.
    for i in range(4):
        a = i * math.pi / 4
        dx, dy = math.cos(a) * 0.023, math.sin(a) * 0.023
        line = create_tube(
            f"Gideon_CompassRose_{i}",
            [
                (cx - dx, cy - dy, cz + 0.0178),
                (cx + dx, cy + dy, cz + 0.0178),
            ],
            [0.0017, 0.0017],
            segs=5,
            material=mats["compass_ink"],
            role="torso",
        )
    center_boss = create_ellipsoid(
        "Gideon_CompassBoss",
        (cx, cy, cz + 0.0188),
        (0.0068, 0.0068, 0.0042),
        segs=8,
        vsegs=5,
        material=mats["brass"],
        role="torso",
    )
    center_boss["gideon_role"] = "torso"

    # Crown loop and leather keeper attaching the compass to the belt.
    loop = create_tube(
        "Gideon_CompassLoop",
        [
            (cx, cy + 0.048, cz + 0.004),
            (cx, cy + 0.058, cz + 0.001),
            (cx, cy + 0.052, cz - 0.002),
            (cx, cy + 0.042, cz + 0.002),
        ],
        [0.0048] * 4,
        segs=5,
        material=mats["brass"],
        role="torso",
        closed=True,
    )
    add_subsurf(loop, 0)
    keeper = create_ellipsoid(
        "Gideon_CompassKeeper",
        (cx, cy + 0.006, cz - 0.017),
        (0.014, 0.028, 0.010),
        segs=8,
        vsegs=5,
        material=mats["leather"],
        role="torso",
    )
    keeper["gideon_role"] = "torso"


def build_head(mats):
    create_ellipsoid(
        "Gideon_Neck",
        (0.0, 0.778, 0.012),
        (0.083, 0.064, 0.080),
        segs=12,
        vsegs=8,
        material=mats["fur"],
        role="neck",
    )

    create_ellipsoid(
        "Gideon_Skull",
        (0.0, 0.842, 0.012),
        (0.118, 0.108, 0.118),
        segs=16,
        vsegs=10,
        material=mats["fur"],
        role="head",
    )

    # Broad bear cheeks, weary brows and gentle upper lids.
    for tag, s in (("L", -1), ("R", 1)):
        create_ellipsoid(
            f"Gideon_Cheek_{tag}",
            (s * 0.074, 0.800, 0.046),
            (0.053, 0.057, 0.062),
            segs=12,
            vsegs=7,
            material=mats["fur"],
            role="head",
        )
        create_ellipsoid(
            f"Gideon_Brow_{tag}",
            (s * 0.052, 0.896, 0.103),
            (0.035, 0.0135, 0.020),
            rot=(0.0, 0.0, s * -0.22),
            segs=10,
            vsegs=6,
            material=mats["fur_dark"],
            role="head",
        )
        create_ellipsoid(
            f"Gideon_UpperLid_{tag}",
            (s * 0.058, 0.881, 0.127),
            (0.0185, 0.0075, 0.0095),
            segs=10,
            vsegs=6,
            material=mats["fur_dark"],
            role="head",
        )

    create_ellipsoid(
        "Gideon_SnoutBridge",
        (0.0, 0.864, 0.086),
        (0.060, 0.043, 0.062),
        segs=12,
        vsegs=7,
        material=mats["fur"],
        role="head",
    )

    # Greying muzzle, chin and small beard tuft.
    create_ellipsoid(
        "Gideon_Muzzle",
        (0.0, 0.806, 0.148),
        (0.071, 0.059, 0.083),
        segs=14,
        vsegs=8,
        material=mats["muzzle_grey"],
        role="head",
    )
    create_ellipsoid(
        "Gideon_Chin",
        (0.0, 0.771, 0.126),
        (0.053, 0.037, 0.063),
        segs=12,
        vsegs=7,
        material=mats["muzzle_grey"],
        role="head",
    )
    create_ellipsoid(
        "Gideon_BeardTuft",
        (0.0, 0.748, 0.118),
        (0.044, 0.032, 0.045),
        segs=10,
        vsegs=6,
        material=mats["muzzle_grey"],
        role="head",
    )

    create_ellipsoid(
        "Gideon_Nose",
        (0.0, 0.834, 0.236),
        (0.033, 0.026, 0.025),
        segs=14,
        vsegs=8,
        material=mats["nose"],
        role="head",
    )

    for tag, s in (("L", -1), ("R", 1)):
        create_ellipsoid(
            f"Gideon_Eye_{tag}",
            (s * 0.058, 0.866, 0.120),
            (0.0175, 0.0175, 0.0175),
            segs=12,
            vsegs=7,
            material=mats["eye"],
            role="head",
        )
        create_ellipsoid(
            f"Gideon_Glint_{tag}",
            (s * 0.058 - 0.005, 0.870, 0.137),
            (0.0048, 0.0048, 0.0048),
            segs=8,
            vsegs=5,
            material=mats["glint"],
            role="head",
        )

    # Round bear ears, grounded just under the 0.96 m target height.
    for tag, s in (("L", -1), ("R", 1)):
        ear_role = f"ear_{tag}"
        create_ellipsoid(
            f"Gideon_Ear_{tag}",
            (s * 0.088, 0.916, 0.000),
            (0.040, 0.044, 0.026),
            rot=(0.0, 0.0, s * 0.10),
            segs=14,
            vsegs=8,
            material=mats["fur"],
            role=ear_role,
        )
        create_ellipsoid(
            f"Gideon_EarInner_{tag}",
            (s * 0.088, 0.918, 0.017),
            (0.025, 0.028, 0.014),
            rot=(0.0, 0.0, s * 0.10),
            segs=12,
            vsegs=6,
            material=mats["ear_inner"],
            role=ear_role,
        )

    # Small bear tail peeking below the cardigan hem.
    create_ellipsoid(
        "Gideon_Tail",
        (0.0, 0.322, -0.172),
        (0.034, 0.036, 0.028),
        segs=12,
        vsegs=6,
        material=mats["fur"],
        role="tail",
    )


# ---------------------------------------------------------------------------
# Modifier apply, deterministic skin weights, join
# ---------------------------------------------------------------------------
def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)


def _closest_on_segment(p, a, b):
    ab = b - a
    denom = ab.length_squared
    if denom < 1e-12:
        return 0.0, (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / denom))
    q = a + ab * t
    return t, (p - q).length


def arm_weights(p, sign):
    chain = [shoulder(sign), elbow(sign), wrist(sign), grip(sign)]
    seg_lengths = [(b - a).length for a, b in zip(chain[:-1], chain[1:])]
    total = sum(seg_lengths)
    best = None
    for idx, (a, b) in enumerate(zip(chain[:-1], chain[1:])):
        t, dist = _closest_on_segment(p, a, b)
        if best is None or dist < best[0]:
            along = sum(seg_lengths[:idx]) + seg_lengths[idx] * t
            best = (dist, along / max(total, 1e-6))
    s = best[1] if best else 0.0
    fore = smooth(0.40, 0.58, s)
    sh = (1.0 - smooth(0.02, 0.14, s)) * 0.35
    upper = max(0.0, 1.0 - fore - sh)
    return {"Shoulder": sh, "UpperArm": upper, "Forearm": fore}


def weights_for(role, p):
    x, y, z = p
    if role == "head":
        return {"Head": 1.0}
    if role == "neck":
        return {"Neck": 0.78, "Head": 0.22}
    if role == "tail":
        return {"Tail": 1.0}
    if role in ("ear_L", "ear_R"):
        return {f"Ear_{role[-1]}": 1.0}
    if role == "torso":
        chest = smooth(0.50, 0.64, y)
        pelvis = 1.0 - smooth(0.385, 0.475, y)
        spine = max(0.0, 1.0 - chest - pelvis)
        total = max(pelvis + spine + chest, 1e-6)
        return {
            "Pelvis": pelvis / total,
            "Spine": spine / total,
            "Chest": chest / total,
        }
    if role in ("arm_L", "arm_R"):
        tag = role[-1]
        sign = -1 if tag == "L" else 1
        raw = arm_weights(p, sign)
        return {
            f"{bone}_{tag}": weight
            for bone, weight in raw.items()
            if weight > 1e-4
        }
    if role in ("leg_L", "leg_R"):
        tag = role[-1]
        shin = 1.0 - smooth(0.170, 0.250, y)
        return {
            f"Thigh_{tag}": max(0.0, 1.0 - shin),
            f"Shin_{tag}": shin,
        }
    if role in ("boot_L", "boot_R"):
        tag = role[-1]
        foot = 1.0 - smooth(0.048, 0.130, y)
        return {
            f"Shin_{tag}": max(0.0, 1.0 - foot),
            f"Foot_{tag}": foot,
        }
    return {"Pelvis": 1.0}


def assign_weights(obj):
    role = str(obj.get("gideon_role", "torso"))
    groups = {}
    for v in obj.data.vertices:
        gp = Vector(to_game(v.co))
        weights = weights_for(role, gp)
        total = sum(w for w in weights.values() if w > 0.0)
        if total <= 1e-6:
            weights = {"Pelvis": 1.0}
            total = 1.0
        for bone, weight in weights.items():
            if weight <= 1e-5:
                continue
            if bone not in groups:
                groups[bone] = obj.vertex_groups.new(name=bone)
            groups[bone].add([v.index], weight / total, "REPLACE")


def build_joined_mesh():
    for obj in list(PARTS):
        apply_modifiers(obj)
        assign_weights(obj)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in PARTS:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = PARTS[0]
    bpy.ops.object.join()
    mesh_obj = bpy.context.active_object
    mesh_obj.name = MESH_NAME
    mesh_obj.data.name = MESH_NAME

    # Normalize ground origin to exactly y = 0 in game coordinates.
    min_z = min(v.co.z for v in mesh_obj.data.vertices)
    if abs(min_z) > 1e-6:
        for v in mesh_obj.data.vertices:
            v.co.z -= min_z
    mesh_obj.data.update()
    bpy.ops.object.select_all(action="DESELECT")
    return mesh_obj


# ---------------------------------------------------------------------------
# Atlas unwrap + diffuse bake + baked material
# ---------------------------------------------------------------------------
def unwrap_atlas(mesh_obj):
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")


def bake_atlas(mesh_obj, name, size):
    img = bpy.data.images.new(f"{name}_atlas", width=size, height=size, alpha=False)
    img.colorspace_settings.name = "sRGB"
    mats = {
        slot.material
        for slot in mesh_obj.material_slots
        if slot.material is not None
    }
    for mat in mats:
        nt = mat.node_tree
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.select = True
        nt.nodes.active = tex

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 6

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.bake(type="DIFFUSE")
    bpy.ops.object.select_all(action="DESELECT")
    img.pack()

    baked_mat = bpy.data.materials.new(name=MATERIAL_NAME)
    baked_mat.use_nodes = True
    nt = baked_mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.94
    bsdf.inputs["Specular IOR Level"].default_value = 0.05
    if "Metallic" in bsdf.inputs:
        bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.select = True
    nt.nodes.active = tex
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    mesh_obj.data.materials.clear()
    mesh_obj.data.materials.append(baked_mat)
    return img


# ---------------------------------------------------------------------------
# 17-bone critter armature + Idle/Walk/Work clips
# ---------------------------------------------------------------------------
def build_armature():
    arm_data = bpy.data.armatures.new(RIG_NAME)
    arm_obj = bpy.data.objects.new(RIG_NAME, arm_data)
    COLLECTION.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False):
        bone = eb.new(name)
        bone.head = Vector(to_blender(head))
        bone.tail = Vector(to_blender(tail))
        if parent is not None:
            bone.parent = parent
            bone.use_connect = connect
        return bone

    pelvis = add_bone("Pelvis", (0.0, 0.345, 0.0), (0.0, 0.452, 0.0))
    spine = add_bone("Spine", (0.0, 0.452, 0.0), (0.0, 0.566, 0.0), pelvis, True)
    chest = add_bone("Chest", (0.0, 0.566, 0.0), (0.0, 0.706, 0.0), spine, True)
    neck = add_bone("Neck", (0.0, 0.706, 0.0), (0.0, 0.796, 0.006), chest, True)
    head = add_bone("Head", (0.0, 0.796, 0.006), (0.0, 0.925, 0.006), neck, True)

    for tag, s in (("L", -1), ("R", 1)):
        sh = shoulder(s)
        el = elbow(s)
        wr = wrist(s)
        gr = grip(s)
        sh_b = add_bone(
            f"Shoulder_{tag}",
            (s * 0.040, 0.688, 0.0),
            (sh.x, sh.y, sh.z),
            chest,
            False,
        )
        ua_b = add_bone(
            f"UpperArm_{tag}",
            (sh.x, sh.y, sh.z),
            (el.x, el.y, el.z),
            sh_b,
            True,
        )
        fa_b = add_bone(
            f"Forearm_{tag}",
            (el.x, el.y, el.z),
            (wr.x, wr.y, wr.z),
            ua_b,
            True,
        )
        add_bone(
            "GripLeft" if tag == "L" else "GripRight",
            (wr.x, wr.y, wr.z),
            (gr.x, gr.y, gr.z),
            fa_b,
            True,
        )
        hp, kn, an, tip = hip(s), knee(s), ankle(s), foot_tip(s)
        th_b = add_bone(
            f"Thigh_{tag}",
            (hp.x, hp.y, hp.z),
            (kn.x, kn.y, kn.z),
            pelvis,
            False,
        )
        shin_b = add_bone(
            f"Shin_{tag}",
            (kn.x, kn.y, kn.z),
            (an.x, an.y, an.z),
            th_b,
            True,
        )
        add_bone(
            f"Foot_{tag}",
            (an.x, an.y, an.z),
            (tip.x, tip.y, tip.z),
            shin_b,
            True,
        )
        add_bone(
            f"Ear_{tag}",
            (s * 0.088, 0.892, 0.0),
            (s * 0.088, 0.944, 0.0),
            head,
            False,
        )

    add_bone("Tail", (0.0, 0.345, -0.140), (0.0, 0.315, -0.200), pelvis, False)

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    return arm_obj


def bind_mesh(mesh_obj, arm_obj):
    mesh_obj.parent = arm_obj
    mesh_obj.matrix_parent_inverse.identity()
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True
    mod.use_bone_envelopes = False


def set_pose_rot(arm_obj, bone_name, deg_xyz, frame):
    pb = arm_obj.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler(tuple(math.radians(d) for d in deg_xyz), "XYZ")
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def set_pose_loc(arm_obj, bone_name, loc_xyz, frame):
    pb = arm_obj.pose.bones.get(bone_name)
    if not pb:
        return
    pb.location = Vector(loc_xyz)
    pb.keyframe_insert(data_path="location", frame=frame)


def reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def push_action_to_nla(arm_obj, action):
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action.name
    strip = track.strips.new(action.name, 1, action)
    strip.action_frame_start = action.frame_range[0]
    strip.action_frame_end = action.frame_range[1]
    arm_obj.animation_data.action = None


def author_skeletal_clips(arm_obj):
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    # Idle: slow heavy breath, small weary glance, ears settling.
    act_idle = bpy.data.actions.new(name="Idle")
    arm_obj.animation_data.action = act_idle
    reset_pose(arm_obj)
    for f, breath, yaw in [
        (1, 0.0, 0.0),
        (13, 1.0, 5.0),
        (25, 0.0, 0.0),
        (37, 1.0, -5.0),
        (49, 0.0, 0.0),
    ]:
        set_pose_loc(arm_obj, "Pelvis", (0.0, 0.0, 0.0035 * breath), f)
        set_pose_rot(arm_obj, "Spine", (2.2 * breath, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Chest", (-1.6 * breath, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Neck", (1.0, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Head", (2.4 + 1.5 * breath, 0.0, yaw), f)
        set_pose_rot(arm_obj, "Shoulder_L", (0.0, 0.0, -2.0), f)
        set_pose_rot(arm_obj, "Shoulder_R", (0.0, 0.0, 2.0), f)
        set_pose_rot(
            arm_obj, "UpperArm_L", (2.0, 0.0, -8.0 - 1.5 * breath), f
        )
        set_pose_rot(
            arm_obj, "UpperArm_R", (2.0, 0.0, 8.0 + 1.5 * breath), f
        )
        set_pose_rot(arm_obj, "Forearm_L", (8.0 + 1.2 * breath, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Forearm_R", (8.0 + 1.2 * breath, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Ear_L", (1.5 * breath, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Ear_R", (1.5 * breath, 0.0, 0.0), f)
    push_action_to_nla(arm_obj, act_idle)

    # Walk: slower, weighty bear stride with hip roll and heavy arms.
    act_walk = bpy.data.actions.new(name="Walk")
    arm_obj.animation_data.action = act_walk
    reset_pose(arm_obj)
    walk_keys = [
        # frame, hipZ, roll, chestYaw, thighL, shinL, footL, thighR, shinR, footR, armL, armR
        (1, 0.000, 3.0, -5.0, 22.0, -7.0, -7.0, -20.0, -12.0, 9.0, -14.0, 14.0),
        (7, 0.014, 0.0, 0.0, 4.0, -9.0, 4.0, 5.0, -29.0, 10.0, 0.0, 0.0),
        (13, 0.000, -3.0, 5.0, -20.0, -12.0, 9.0, 22.0, -7.0, -7.0, 14.0, -14.0),
        (19, 0.014, 0.0, 0.0, 5.0, -29.0, 10.0, 4.0, -9.0, 4.0, 0.0, 0.0),
        (25, 0.000, 3.0, -5.0, 22.0, -7.0, -7.0, -20.0, -12.0, 9.0, -14.0, 14.0),
    ]
    for f, hz, hroll, cyaw, tL, sL, fL, tR, sR, fR, aL, aR in walk_keys:
        set_pose_loc(arm_obj, "Pelvis", (0.0, 0.0, hz), f)
        set_pose_rot(arm_obj, "Pelvis", (3.0, hroll, -cyaw * 0.5), f)
        set_pose_rot(arm_obj, "Spine", (4.0, -hroll * 0.5, cyaw * 0.4), f)
        set_pose_rot(arm_obj, "Chest", (2.0, 0.0, cyaw), f)
        set_pose_rot(arm_obj, "Head", (-4.0, 0.0, -cyaw * 0.6), f)
        set_pose_rot(arm_obj, "Thigh_L", (tL, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Shin_L", (sL, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Foot_L", (fL, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Thigh_R", (tR, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Shin_R", (sR, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Foot_R", (fR, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "UpperArm_L", (aL, 0.0, -10.0), f)
        set_pose_rot(
            arm_obj, "Forearm_L", (12.0 + max(0.0, aL) * 0.35, 0.0, 0.0), f
        )
        set_pose_rot(arm_obj, "UpperArm_R", (aR, 0.0, 10.0), f)
        set_pose_rot(
            arm_obj, "Forearm_R", (12.0 + max(0.0, aR) * 0.35, 0.0, 0.0), f
        )
    push_action_to_nla(arm_obj, act_walk)

    # Work: a warm, heavy nod and one paw easing toward a doorway or child.
    act_work = bpy.data.actions.new(name="Work")
    arm_obj.animation_data.action = act_work
    reset_pose(arm_obj)
    for f, nod, gest in [
        (1, 0.0, 0.0),
        (10, 8.0, 1.0),
        (19, -2.0, 0.2),
        (28, 6.0, 0.9),
        (37, 0.0, 0.0),
    ]:
        set_pose_rot(arm_obj, "Spine", (4.0, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Chest", (2.0, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "Head", (nod, 0.0, 4.0 * gest), f)
        set_pose_rot(arm_obj, "UpperArm_L", (8.0, 0.0, -9.0), f)
        set_pose_rot(arm_obj, "Forearm_L", (18.0, 0.0, 0.0), f)
        set_pose_rot(arm_obj, "UpperArm_R", (26.0 + 16.0 * gest, 0.0, 8.0), f)
        set_pose_rot(
            arm_obj, "Forearm_R", (20.0 + 12.0 * gest, 0.0, 0.0), f
        )
    push_action_to_nla(arm_obj, act_work)

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")


# ---------------------------------------------------------------------------
# Optional studio preview
# ---------------------------------------------------------------------------
def render_preview(path, arm_obj, mesh_obj, view="three-quarter"):
    from mathutils import Vector as V

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 720
    scene.render.resolution_y = 780
    scene.render.filepath = str(path)
    scene.view_settings.view_transform = "Standard"

    world = bpy.data.worlds.new("GideonPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*hex_lin("#f7f1e3"), 1.0)
    bg.inputs["Strength"].default_value = 1.0

    key_data = bpy.data.lights.new("GideonKey", type="SUN")
    key_data.energy = 2.5
    key_data.color = hex_lin("#fff4dd")
    key_data.angle = math.radians(18)
    key = bpy.data.objects.new("GideonKey", key_data)
    scene.collection.objects.link(key)
    key.rotation_euler = Euler((math.radians(52), math.radians(8), math.radians(-32)))

    bpy.ops.mesh.primitive_plane_add(size=6.0, location=(0.0, 0.0, 0.0))
    ground = bpy.context.active_object
    ground.is_shadow_catcher = True

    cam_data = bpy.data.cameras.new("GideonCam")
    cam_data.lens = 62.0
    cam = bpy.data.objects.new("GideonCam", cam_data)
    scene.collection.objects.link(cam)
    if view == "side":
        cam.location = (1.95, 0.0, 0.56)
    elif view == "back":
        cam.location = (-0.55, 1.9, 0.6)
    elif view == "front":
        cam.location = (0.0, -1.95, 0.55)
    else:
        cam.location = (0.92, -1.75, 0.62)
    target = V((0.0, 0.0, 0.48))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    bpy.ops.render.render(write_still=True)


# ---------------------------------------------------------------------------
# Export & summary
# ---------------------------------------------------------------------------
def export_glb(out_path, arm_obj, mesh_obj):
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_animations=True,
        export_nla_strips=True,
        export_skins=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=82,
        export_draco_mesh_compression_enable=False,
        export_cameras=False,
        export_lights=False,
    )
    bpy.ops.object.select_all(action="DESELECT")


def glb_summary(path):
    data = Path(path).read_bytes()
    json_len = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + json_len])
    meshes = gltf.get("meshes", [])
    triangles = 0
    for mesh in meshes:
        for prim in mesh.get("primitives", []):
            if prim.get("mode", 4) != 4:
                continue
            if "indices" in prim:
                triangles += gltf["accessors"][prim["indices"]]["count"] // 3
            else:
                triangles += (
                    gltf["accessors"][prim["attributes"]["POSITION"]]["count"] // 3
                )
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    for mesh in meshes:
        for prim in mesh.get("primitives", []):
            acc = gltf["accessors"][prim["attributes"]["POSITION"]]
            for k in range(3):
                mins[k] = min(mins[k], acc.get("min", [0.0] * 3)[k])
                maxs[k] = max(maxs[k], acc.get("max", [0.0] * 3)[k])
    return {
        "bytes": len(data),
        "meshes": len(meshes),
        "nodes": len(gltf.get("nodes", [])),
        "materials": [m.get("name") for m in gltf.get("materials", [])],
        "images": [
            {"mimeType": i.get("mimeType"), "name": i.get("name")}
            for i in gltf.get("images", [])
        ],
        "animations": [
            {"name": a.get("name"), "channels": len(a.get("channels", []))}
            for a in gltf.get("animations", [])
        ],
        "skins": len(gltf.get("skins", [])),
        "triangles": triangles,
        "bounds": {"min": [round(v, 4) for v in mins], "max": [round(v, 4) for v in maxs]},
    }


def main():
    global COLLECTION
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    out_path = DEFAULT_OUT
    preview_path = None
    view = "three-quarter"
    atlas_size = 512
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--out" and i + 1 < len(argv):
            out_path = Path(argv[i + 1]).resolve()
            i += 2
        elif arg == "--preview" and i + 1 < len(argv):
            preview_path = Path(argv[i + 1]).resolve()
            i += 2
        elif arg == "--view" and i + 1 < len(argv):
            view = argv[i + 1]
            i += 2
        elif arg == "--atlas-size" and i + 1 < len(argv):
            atlas_size = int(argv[i + 1])
            i += 2
        else:
            raise SystemExit(f"Unknown argument: {arg}")

    clear_scene()
    COLLECTION = bpy.context.collection
    PARTS.clear()
    mats = build_materials()
    build_cardigan(mats)
    build_arms(mats)
    build_legs_boots(mats)
    build_belt_compass(mats)
    build_head(mats)

    mesh_obj = build_joined_mesh()
    unwrap_atlas(mesh_obj)
    bake_atlas(mesh_obj, "Gideon", atlas_size)
    arm_obj = build_armature()
    bind_mesh(mesh_obj, arm_obj)
    author_skeletal_clips(arm_obj)
    export_glb(out_path, arm_obj, mesh_obj)

    if preview_path is not None:
        preview_path.parent.mkdir(parents=True, exist_ok=True)
        render_preview(preview_path, arm_obj, mesh_obj, view)

    summary = glb_summary(out_path)
    summary["out"] = str(out_path)
    summary["bytes_under_budget"] = summary["bytes"] <= MAX_BYTES
    summary["budget_bytes"] = MAX_BYTES
    summary["blend_triangles"] = sum(
        len(p.vertices) - 2 for p in mesh_obj.data.polygons
    )
    print("GIDEON_SUMMARY " + json.dumps(summary))
    if summary["bytes"] > MAX_BYTES:
        raise SystemExit(
            f"Study GLB {summary['bytes']} bytes exceeds mobile budget {MAX_BYTES}"
        )
    return summary


if __name__ == "__main__":
    main()
