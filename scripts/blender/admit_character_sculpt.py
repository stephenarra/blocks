"""Admit a raw organic character sculpt GLB into the /village watercolor pipeline (Blender 5.3+).

Takes an Image-to-3D or hand-sculpted character GLB (assumed facing +Z in glTF,
front toward Blender -Y) and prepares a review-pending study or hero GLB that
matches the live critter contract in
`apps/web/src/components/village/critters/critterGlbRig.ts`:
  - one skinned mesh named `Critter_Mesh` on a `CritterRig` armature
  - the 22-bone biped conventions from `scripts/blender/build_gideon_bear.py`
    (17-bone spine/arms/legs plus GripLeft/GripRight, Ear_L/Ear_R and Tail)
  - `Idle`, `Walk`, and `Work` skeletal clips pushed to NLA tracks
  - matte watercolor material finish (roughness 0.94, metallic 0, low specular)
    while preserving the sculpt's painted albedo texture
  - grounded at y = 0 and centered on X/Z in glTF, scaled to `--height`
  - decimated to `--target-tris` and exported as WebP GLB without Draco

Run from the repository root:
    /Applications/Blender.app/Contents/MacOS/Blender --background \
      --factory-startup --python-exit-code 1 \
      --python scripts/blender/admit_character_sculpt.py -- \
      --input path/to/raw_sculpt.glb \
      --output apps/web/public/models/village/studies/character_study.glb \
      --height 0.96 --target-tris 9000 \
      --render-preview /tmp/character-review

CLI arguments after `--`:
    --input PATH          raw sculpt GLB (required)
    --output PATH         output GLB path (required)
    --height FLOAT        target height in metres (required, e.g. 0.96, 0.78, 0.62, 0.48)
    --target-tris INT     triangle budget (default 9000)
    --render-preview DIR  optional 640x640 EEVEE front/three-quarter/back previews

Pass one body mesh. Every mesh in the file is joined into `Critter_Mesh`,
so a scarf, apron, coat, satchel, or compass belongs in its own file.

The raw form stays a study under `apps/web/public/models/village/studies/`
until it is reviewed beside the concept sheets and admitted into
`apps/web/public/models/village/hero/manifest.json`.
"""
from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Vector

MAX_BYTES = round(1.2 * 1024 * 1024)
MAX_TEXTURE_SIZE = 1024
WEBP_QUALITY = 82

# Name masks shared with the live cast atlas conventions.
MESH_NAME = "Critter_Mesh"
RIG_NAME = "CritterRig"
MATERIAL_NAME = "Material_0"

# Proportions from build_gideon_bear.py were authored at this height.
REFERENCE_HEIGHT = 0.96


# ---------------------------------------------------------------------------
# Coordinates & colour helpers
# ---------------------------------------------------------------------------
def to_blender(p):
    """Game character-local (right, up, forward) -> Blender (right, back, up)."""
    x, y, z = p
    return (x, -z, y)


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


# ---------------------------------------------------------------------------
# Scene & import helpers
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 24
    scene.render.fps_base = 1.0
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def purge_orphans():
    for coll in (
        bpy.data.objects,
        bpy.data.meshes,
        bpy.data.armatures,
        bpy.data.actions,
        bpy.data.materials,
        bpy.data.cameras,
        bpy.data.lights,
        bpy.data.worlds,
    ):
        for item in list(coll):
            if item.users == 0:
                coll.remove(item)


def _helper_objects():
    """Bone display shapes and not-exported helper meshes created by the glTF importer."""
    helpers = set()
    for obj in bpy.context.scene.objects:
        if obj.type == "ARMATURE":
            for pbone in obj.pose.bones:
                if pbone.custom_shape is not None:
                    helpers.add(pbone.custom_shape)
    for coll in bpy.data.collections:
        if coll.name.startswith("glTF_not_exported"):
            helpers.update(coll.objects)
    return helpers


def import_sculpt(input_path):
    """Import the raw GLB and return one consolidated, transform-applied mesh object."""
    if not input_path.is_file():
        raise SystemExit(f"Input GLB not found: {input_path}")

    bpy.ops.import_scene.gltf(filepath=str(input_path))
    helpers = _helper_objects()
    meshes = [
        obj
        for obj in bpy.context.scene.objects
        if obj.type == "MESH" and obj not in helpers
    ]
    if not meshes:
        raise SystemExit(f"No character mesh found in {input_path}")

    for obj in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        if obj.parent is not None:
            world = obj.matrix_world.copy()
            obj.parent = None
            obj.matrix_world = world
        if obj.data.shape_keys:
            obj.shape_key_clear()
        obj.modifiers.clear()
        obj.vertex_groups.clear()
        obj.animation_data_clear()
        obj.rotation_mode = "XYZ"

    keep = set(meshes)
    for obj in list(bpy.data.objects):
        if obj not in keep:
            bpy.data.objects.remove(obj, do_unlink=True)
    for coll in list(bpy.data.collections):
        if not coll.objects:
            bpy.data.collections.remove(coll)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    purge_orphans()

    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.join()
    mesh_obj = bpy.context.view_layer.objects.active
    mesh_obj.name = MESH_NAME
    mesh_obj.data.name = MESH_NAME

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    _weld_and_fix_normals(mesh_obj)
    return mesh_obj


def _enter_edit(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")


def _leave_edit(obj):
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.data.update()


def _weld_and_fix_normals(mesh_obj):
    """Weld glTF seam-split vertices (UVs stay per-loop) and point normals outward."""
    _enter_edit(mesh_obj)
    bpy.ops.mesh.remove_doubles(threshold=1e-6)
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    _leave_edit(mesh_obj)


# ---------------------------------------------------------------------------
# Bounds, scale, grounding & decimation
# ---------------------------------------------------------------------------
def mesh_bounds(mesh_obj):
    pts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def normalize_mesh(mesh_obj, target_height):
    """Uniform-scale to target_height, center X/Y and ground Z = 0 in Blender."""
    lo, hi = mesh_bounds(mesh_obj)
    size = hi - lo
    if size.z <= 1e-5:
        raise SystemExit("Input mesh has zero height; cannot normalize")
    scale = target_height / size.z
    mesh_obj.data.transform(Matrix.Scale(scale, 4))
    mesh_obj.data.update()

    lo, hi = mesh_bounds(mesh_obj)
    center = (lo + hi) * 0.5
    mesh_obj.data.transform(
        Matrix.Translation(Vector((-center.x, -center.y, -lo.z)))
    )
    mesh_obj.data.update()


def triangle_count(mesh_obj):
    return sum(len(poly.vertices) - 2 for poly in mesh_obj.data.polygons)


def decimate_to_budget(mesh_obj, target_tris):
    """Collapse-decimate to <= target_tris while keeping the silhouette and UVs."""
    tris = triangle_count(mesh_obj)
    if tris <= target_tris:
        return tris

    if any(len(poly.vertices) != 3 for poly in mesh_obj.data.polygons):
        bpy.ops.object.select_all(action="DESELECT")
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj
        tri = mesh_obj.modifiers.new("Triangulate", "TRIANGULATE")
        tri.quad_method = "BEAUTY"
        bpy.ops.object.modifier_apply(modifier=tri.name)
        mesh_obj.data.validate()
        mesh_obj.data.update()
        tris = triangle_count(mesh_obj)

    for _ in range(8):
        if tris <= target_tris:
            break
        ratio = max(0.0005, (target_tris - 2) / float(max(tris, 1)))
        mod = mesh_obj.modifiers.new("Decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.select_all(action="DESELECT")
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        mesh_obj.data.validate()
        mesh_obj.data.update()
        reduced = triangle_count(mesh_obj)
        if reduced >= tris:
            break
        tris = reduced
    return tris


def shade_smooth(mesh_obj):
    mesh_obj.data.polygons.foreach_set(
        "use_smooth", [True] * len(mesh_obj.data.polygons)
    )
    mesh_obj.data.update()


# ---------------------------------------------------------------------------
# Matte watercolor material finish (preserve painted albedo texture)
# ---------------------------------------------------------------------------
def _find_principled(material):
    if material.node_tree is None:
        material.use_nodes = True
    nt = material.node_tree
    bsdf = next(
        (node for node in nt.nodes if node.type == "BSDF_PRINCIPLED"), None
    )
    if bsdf is None:
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return bsdf


def _set_bsdf_scalar(material, bsdf, names, value):
    nt = material.node_tree
    for name in names:
        if name not in bsdf.inputs:
            continue
        sock = bsdf.inputs[name]
        for link in list(sock.links):
            nt.links.remove(link)
        sock.default_value = value
        return True
    return False


def enforce_matte_material(material):
    """Keep Base Color/albedo intact; force a matte watercolor response."""
    bsdf = _find_principled(material)
    _set_bsdf_scalar(material, bsdf, ("Roughness",), 0.94)
    _set_bsdf_scalar(material, bsdf, ("Metallic",), 0.0)
    _set_bsdf_scalar(
        material, bsdf, ("Specular IOR Level", "Specular"), 0.05
    )
    # Strip glossy clearcoat / transmission if a raw PBR export carried them.
    _set_bsdf_scalar(material, bsdf, ("Coat Weight", "Clearcoat"), 0.0)
    _set_bsdf_scalar(material, bsdf, ("Transmission Weight",), 0.0)


def ensure_matte_materials(mesh_obj):
    """Ensure the joined mesh carries matte materials and preserve its albedo map."""
    mat = None
    if not mesh_obj.data.materials:
        mat = bpy.data.materials.new(MATERIAL_NAME)
        bsdf = _find_principled(mat)
        color_attr = mesh_obj.data.color_attributes.active_color
        if color_attr is None and mesh_obj.data.color_attributes:
            color_attr = mesh_obj.data.color_attributes[0]
        if color_attr is not None:
            vcol = mat.node_tree.nodes.new("ShaderNodeVertexColor")
            vcol.layer_name = color_attr.name
            mat.node_tree.links.new(
                vcol.outputs["Color"], bsdf.inputs["Base Color"]
            )
        else:
            bsdf.inputs["Base Color"].default_value = (
                *hex_lin("#8a7d68"),
                1.0,
            )
        mesh_obj.data.materials.append(mat)
    else:
        for slot in mesh_obj.material_slots:
            if slot.material is None:
                slot.material = bpy.data.materials.new(MATERIAL_NAME)
                _find_principled(slot.material)

    mats = []
    for slot in mesh_obj.material_slots:
        if slot.material is not None and slot.material not in mats:
            mats.append(slot.material)
    if len(mats) == 1:
        mats[0].name = MATERIAL_NAME
    for material in mats:
        enforce_matte_material(material)

    # Keep embedded albedo textures within the hero budget convention.
    for image in bpy.data.images:
        if image.size[0] <= 0 or image.size[1] <= 0:
            continue
        largest = max(image.size[0], image.size[1])
        if largest <= MAX_TEXTURE_SIZE:
            continue
        ratio = MAX_TEXTURE_SIZE / float(largest)
        image.scale(
            max(1, round(image.size[0] * ratio)),
            max(1, round(image.size[1] * ratio)),
        )
        image.pack()


# ---------------------------------------------------------------------------
# CritterRig armature (bone conventions from build_gideon_bear.py)
# ---------------------------------------------------------------------------
def build_armature(target_height):
    scale = target_height / REFERENCE_HEIGHT
    arm_data = bpy.data.armatures.new(RIG_NAME)
    arm_obj = bpy.data.objects.new(RIG_NAME, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def point(xyz):
        return to_blender(tuple(v * scale for v in xyz))

    def add_bone(name, head, tail, parent=None, connect=False):
        bone = eb.new(name)
        bone.head = Vector(point(head))
        bone.tail = Vector(point(tail))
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
        shoulder = (s * 0.192, 0.692, 0.0)
        elbow = (s * 0.256, 0.574, -0.008)
        wrist = (s * 0.289, 0.468, 0.036)
        grip = (s * 0.302, 0.430, 0.064)
        sh_b = add_bone(
            f"Shoulder_{tag}",
            (s * 0.040, 0.688, 0.0),
            shoulder,
            chest,
            False,
        )
        ua_b = add_bone(
            f"UpperArm_{tag}", shoulder, elbow, sh_b, True
        )
        fa_b = add_bone(f"Forearm_{tag}", elbow, wrist, ua_b, True)
        add_bone(
            "GripLeft" if tag == "L" else "GripRight",
            wrist,
            grip,
            fa_b,
            True,
        )
        hip = (s * 0.105, 0.374, 0.0)
        knee = (s * 0.108, 0.204, 0.004)
        ankle = (s * 0.108, 0.072, -0.004)
        toe = (s * 0.108, 0.022, 0.118)
        th_b = add_bone(f"Thigh_{tag}", hip, knee, pelvis, False)
        shin_b = add_bone(f"Shin_{tag}", knee, ankle, th_b, True)
        add_bone(f"Foot_{tag}", ankle, toe, shin_b, True)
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


# ---------------------------------------------------------------------------
# Binding: automatic weights + robust nearest-bone fallback
# ---------------------------------------------------------------------------
def _closest_on_segment(p, a, b):
    ab = b - a
    denom = ab.length_squared
    if denom < 1e-12:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / denom))
    return (p - (a + ab * t)).length


def _bone_segments(arm_obj):
    segments = []
    for bone in arm_obj.data.bones:
        head = arm_obj.matrix_world @ bone.head_local
        tail = arm_obj.matrix_world @ bone.tail_local
        segments.append((bone.name, head, tail))
    return segments


def _ensure_vertex_groups(mesh_obj, arm_obj):
    groups = {}
    for bone in arm_obj.data.bones:
        group = mesh_obj.vertex_groups.get(bone.name)
        if group is None:
            group = mesh_obj.vertex_groups.new(name=bone.name)
        groups[bone.name] = group
    return groups


def _fill_missing_weights(mesh_obj, arm_obj, all_vertices=False):
    segments = _bone_segments(arm_obj)
    groups = _ensure_vertex_groups(mesh_obj, arm_obj)
    matrix = mesh_obj.matrix_world
    filled = 0
    for vertex in mesh_obj.data.vertices:
        if not all_vertices:
            if any(g.weight > 1e-5 for g in vertex.groups):
                continue
        p = matrix @ vertex.co
        distances = [
            (_closest_on_segment(p, head, tail), name)
            for name, head, tail in segments
        ]
        distances.sort(key=lambda item: item[0])
        if all_vertices and len(distances) > 1:
            # Smooth inverse-distance blend of the three nearest bones.
            chosen = distances[:3]
            weights = [
                (name, 1.0 / ((dist + 1e-4) ** 3))
                for dist, name in chosen
            ]
            total = sum(weight for _, weight in weights)
            for name, weight in weights:
                groups[name].add([vertex.index], weight / total, "REPLACE")
        else:
            _, name = distances[0]
            groups[name].add([vertex.index], 1.0, "REPLACE")
        filled += 1
    return filled


def bind_with_auto_weights(mesh_obj, arm_obj):
    """Bind with Blender Automatic Weights, falling back cleanly on bone-heat failure."""
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    auto_failed = False
    try:
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    except RuntimeError as exc:
        auto_failed = True
        print(f"ADMIT_WARN automatic weights failed: {exc}")

    if mesh_obj.parent is not arm_obj:
        mesh_obj.parent = arm_obj
        mesh_obj.matrix_parent_inverse.identity()
    modifier = next(
        (
            mod
            for mod in mesh_obj.modifiers
            if mod.type == "ARMATURE" and mod.object == arm_obj
        ),
        None,
    )
    if modifier is None:
        modifier = mesh_obj.modifiers.new("Armature", "ARMATURE")
        modifier.object = arm_obj
    modifier.use_vertex_groups = True
    modifier.use_bone_envelopes = False

    filled = _fill_missing_weights(
        mesh_obj, arm_obj, all_vertices=auto_failed
    )

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.select_all(action="DESELECT")
    return {
        "auto_weights_failed": auto_failed,
        "fallback_weighted_vertices": filled,
    }


# ---------------------------------------------------------------------------
# 17-bone critter armature + Idle/Walk/Work clips
# ---------------------------------------------------------------------------
def set_pose_rot(arm_obj, bone_name, deg_xyz, frame):
    pb = arm_obj.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler(
        tuple(math.radians(d) for d in deg_xyz), "XYZ"
    )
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
    """Reuse the Idle/Walk/Work clip conventions from build_gideon_bear.py."""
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

    # Walk: slower, weighty stride with hip roll and heavy arms.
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
# Optional 640x640 EEVEE review previews
# ---------------------------------------------------------------------------
def render_previews(out_dir, target_height):
    out_dir.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    if hasattr(scene, "eevee"):
        scene.eevee.taa_render_samples = 48
        if hasattr(scene.eevee, "use_shadows"):
            scene.eevee.use_shadows = True
    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"

    # Warm cotton-paper world.
    world = bpy.data.worlds.new("AdmitPreviewWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*hex_lin("#f7f1e3"), 1.0)
    bg.inputs["Strength"].default_value = 0.9

    # Soft key + cool fill + rear bounce so front, 3/4 and back all read.
    def add_sun(name, energy, color, rotation):
        data = bpy.data.lights.new(name, type="SUN")
        data.energy = energy
        data.color = hex_lin(color)
        data.angle = math.radians(20)
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.rotation_euler = Euler(
            tuple(math.radians(v) for v in rotation), "XYZ"
        )

    add_sun("AdmitKey", 2.1, "#fff4dd", (52, 8, -32))
    add_sun("AdmitFill", 0.8, "#e8eef5", (58, 0, 148))

    cam_data = bpy.data.cameras.new("AdmitCam")
    cam_data.lens = 58.0
    cam = bpy.data.objects.new("AdmitCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    h = target_height
    target = Vector((0.0, 0.0, h * 0.50))
    views = {
        "front": Vector((0.0, -2.05 * h, h * 0.56)),
        "three-quarter": Vector((0.95 * h, -1.82 * h, h * 0.62)),
        "back": Vector((0.0, 2.05 * h, h * 0.56)),
    }
    outputs = {}
    for name, location in views.items():
        cam.location = location
        direction = target - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        path = out_dir / f"{name}.png"
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        outputs[name] = str(path)
    return outputs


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
        export_image_quality=WEBP_QUALITY,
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
    material_info = []
    for mat in gltf.get("materials", []):
        pbr = mat.get("pbrMetallicRoughness", {})
        spec = mat.get("extensions", {}).get("KHR_materials_specular", {})
        material_info.append(
            {
                "name": mat.get("name"),
                "roughness": round(float(pbr.get("roughnessFactor", 1.0)), 3),
                "metallic": round(float(pbr.get("metallicFactor", 1.0)), 3),
                "specular": spec.get("specularFactor"),
            }
        )
    return {
        "bytes": len(data),
        "meshes": len(meshes),
        "nodes": len(gltf.get("nodes", [])),
        "materials": material_info,
        "images": [
            {"mimeType": image.get("mimeType"), "name": image.get("name")}
            for image in gltf.get("images", [])
        ],
        "animations": [
            {"name": anim.get("name"), "channels": len(anim.get("channels", []))}
            for anim in gltf.get("animations", [])
        ],
        "skins": len(gltf.get("skins", [])),
        "triangles": triangles,
        "bounds": {
            "min": [round(v, 4) for v in mins],
            "max": [round(v, 4) for v in maxs],
        },
    }


def validate_export(summary, out_path):
    if summary["skins"] < 1:
        raise SystemExit("Exported GLB is missing a skin")
    clip_names = {clip["name"] for clip in summary["animations"]}
    missing_clips = {"Idle", "Walk", "Work"} - clip_names
    if missing_clips:
        raise SystemExit(
            "Exported GLB is missing clips: " + ", ".join(sorted(missing_clips))
        )
    bad_images = [
        image
        for image in summary["images"]
        if image["mimeType"] != "image/webp"
    ]
    if bad_images:
        raise SystemExit(
            "Exported GLB contains non-WebP images: "
            + ", ".join(str(image["name"]) for image in bad_images)
        )
    for material in summary["materials"]:
        if material["roughness"] < 0.9 or material["metallic"] != 0.0:
            raise SystemExit(
                f"Material {material['name']} is not matte: {material}"
            )
    if not out_path.is_file():
        raise SystemExit(f"Export did not produce {out_path}")


def parse_args(argv):
    parser = argparse.ArgumentParser(
        description="Prepare a raw character sculpt GLB for /village."
    )
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--height", required=True, type=float)
    parser.add_argument("--target-tris", type=int, default=9000)
    parser.add_argument("--render-preview", type=Path, default=None)
    args = parser.parse_args(argv)
    args.input = args.input.resolve()
    args.output = args.output.resolve()
    if args.render_preview is not None:
        args.render_preview = args.render_preview.resolve()
    if args.height <= 0.0:
        raise SystemExit("--height must be greater than 0")
    if args.target_tris < 100:
        raise SystemExit("--target-tris must be at least 100")
    return args


def main():
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    args = parse_args(argv)

    clear_scene()
    mesh_obj = import_sculpt(args.input)
    source_tris = triangle_count(mesh_obj)
    normalize_mesh(mesh_obj, args.height)
    decimate_to_budget(mesh_obj, args.target_tris)
    _weld_and_fix_normals(mesh_obj)
    normalize_mesh(mesh_obj, args.height)
    shade_smooth(mesh_obj)
    ensure_matte_materials(mesh_obj)

    arm_obj = build_armature(args.height)
    binding = bind_with_auto_weights(mesh_obj, arm_obj)
    author_skeletal_clips(arm_obj)
    export_glb(args.output, arm_obj, mesh_obj)

    previews = None
    if args.render_preview is not None:
        previews = render_previews(args.render_preview, args.height)

    summary = glb_summary(args.output)
    validate_export(summary, args.output)
    bounds_size = [
        round(summary["bounds"]["max"][i] - summary["bounds"]["min"][i], 4)
        for i in range(3)
    ]
    summary.update(
        {
            "input": str(args.input),
            "out": str(args.output),
            "source_triangles": source_tris,
            "target_tris": args.target_tris,
            "blend_triangles": triangle_count(mesh_obj),
            "target_height": args.height,
            "bounds_size": bounds_size,
            "grounded": abs(summary["bounds"]["min"][1]) <= 1e-3,
            "centered_xz": (
                abs(summary["bounds"]["min"][0] + summary["bounds"]["max"][0])
                <= 2e-3
                and abs(summary["bounds"]["min"][2] + summary["bounds"]["max"][2])
                <= 2e-3
            ),
            "budget_bytes": MAX_BYTES,
            "bytes_under_budget": summary["bytes"] <= MAX_BYTES,
            "binding": binding,
            "previews": previews,
        }
    )
    print("ADMIT_SUMMARY " + json.dumps(summary))
    if summary["bytes"] > MAX_BYTES:
        print(
            "ADMIT_WARN output exceeds hero budget "
            f"({summary['bytes']} > {MAX_BYTES} bytes)"
        )
    return summary


if __name__ == "__main__":
    main()
