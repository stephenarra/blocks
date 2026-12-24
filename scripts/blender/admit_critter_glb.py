"""Admit a TRELLIS.2 + UniRig rigged critter GLB into the /village pipeline.

Takes a rigged critter `.glb` (rabbit, badger, hedgehog or otter), normalizes
its height, snaps its feet to the ground, centers it, creates the standard
modular prop/accessory sockets, and exports a clean `.glb` with embedded
textures and skinning preserved.

Usage from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background \
      --factory-startup --python-exit-code 1 \
      --python scripts/blender/admit_critter_glb.py -- \
      input.glb apps/web/public/models/village/critters/rabbit.glb \
      --height 0.68

CLI arguments after `--`:
    input_glb             source TRELLIS.2 + UniRig GLB (required)
    output_glb            destination GLB path (required)
    --height FLOAT        target height in metres (default: 0.68)
    --target-tris INT     triangle budget (default: 5000)

Coordinate conventions:
    Blender is Z-up; the glTF exporter converts to Y-up. Critters face
    Blender -Y (glTF +Z), so their right hand rests on Blender -X (glTF -X).

Sockets created as Blender empties (one per standard name):
    Socket_Hat      proportional crown anchor, parented to the head bone
    Socket_Face     proportional muzzle/eye line anchor, parented to head
    Socket_Carry    two-handed chest anchor, parented to spine/chest
    Socket_Hand_R   right-hand grip anchor, parented to the right hand/arm
    Socket_Back     shoulder/back anchor, parented to spine/chest
If an Armature with matching bones is present, each socket is bone-parented;
otherwise it stays at its proportional world anchor.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

DEFAULT_HEIGHT = 0.68
# Live village critters (*-mixamo.glb) render at small on-screen scale, so keep
# them in the 4.5k-5.5k triangle band instead of the ~12k Mixamo/UniRig export.
DEFAULT_TARGET_TRIS = 5000

# (socket name, (x, y, z) proportional to target height in Blender Z-up space,
#  bone role used for parenting when an armature is present)
SOCKET_SPECS = (
    ("Socket_Hat", (0.0, 0.0, 0.82), "head"),
    ("Socket_Face", (0.0, -0.16, 0.68), "head"),
    ("Socket_Carry", (0.0, -0.18, 0.42), "spine"),
    ("Socket_Hand_R", (-0.20, -0.06, 0.38), "hand_r"),
    ("Socket_Back", (0.0, 0.14, 0.48), "spine"),
)

BONE_PATTERNS = {
    "head": (r"head",),
    "spine": (r"spine", r"chest", r"hips", r"pelvis", r"root"),
    "hand_r": (r"hand.*r", r"r.*hand", r"right.*hand"),
    "arm_r": (
        r"upperarm.*r",
        r"arm.*r",
        r"shoulder.*r",
        r"right.*arm",
        r"right.*shoulder",
    ),
}


# ---------------------------------------------------------------------------
# Scene helpers
# ---------------------------------------------------------------------------
def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 24
    scene.render.fps_base = 1.0
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def remove_existing_sockets() -> None:
    for obj in list(bpy.data.objects):
        if obj.name.lower().startswith("socket_"):
            bpy.data.objects.remove(obj, do_unlink=True)


def import_glb(input_path: Path) -> None:
    if not input_path.is_file():
        raise SystemExit(f"Input GLB not found: {input_path}")
    bpy.ops.import_scene.gltf(filepath=str(input_path))
    remove_existing_sockets()
    bpy.context.view_layer.update()


def mesh_objects() -> list[bpy.types.Object]:
    return [
        obj
        for obj in bpy.context.scene.objects
        if obj.type == "MESH" and not obj.name.startswith("Socket_")
    ]


def armature_objects() -> list[bpy.types.Object]:
    return [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]


def triangle_count(obj: bpy.types.Object) -> int:
    return sum(len(poly.vertices) - 2 for poly in obj.data.polygons)


def total_triangles(objects: list[bpy.types.Object]) -> int:
    return sum(triangle_count(obj) for obj in objects)


def _activate(obj: bpy.types.Object) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def _triangulate(obj: bpy.types.Object) -> None:
    if all(len(poly.vertices) == 3 for poly in obj.data.polygons):
        return
    _activate(obj)
    mod = obj.modifiers.new("Triangulate", "TRIANGULATE")
    mod.quad_method = "BEAUTY"
    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.validate()
    obj.data.update()


def _decimate(obj: bpy.types.Object, ratio: float) -> None:
    _activate(obj)
    mod = obj.modifiers.new("Budget Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    # Apply ahead of the Armature modifier so skinning and vertex groups stay intact.
    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.validate()
    obj.data.update()


def decimate_meshes(target_tris: int) -> tuple[int, int]:
    """Collapse all skinned meshes proportionally into a total triangle budget."""
    meshes = mesh_objects()
    source_tris = total_triangles(meshes)
    if source_tris <= target_tris:
        return source_tris, source_tris
    for obj in meshes:
        _triangulate(obj)
    current = total_triangles(meshes)
    for _ in range(8):
        if current <= target_tris:
            break
        ratio = max(0.0005, (target_tris - 2) / float(max(current, 1)))
        for obj in meshes:
            if triangle_count(obj) > 0:
                _decimate(obj, ratio)
        reduced = total_triangles(meshes)
        if reduced >= current:
            break
        current = reduced
    if current > target_tris:
        print(
            f"ADMIT_CRITTER_WARN decimation left {current} tris over {target_tris} budget"
        )
    return source_tris, current


def world_bounds(objects: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    """Return exact world-space (min, max) bounds using evaluated geometry."""
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        try:
            matrix = eval_obj.matrix_world
            for vertex in mesh.vertices:
                point = matrix @ vertex.co
                mins.x = min(mins.x, point.x)
                mins.y = min(mins.y, point.y)
                mins.z = min(mins.z, point.z)
                maxs.x = max(maxs.x, point.x)
                maxs.y = max(maxs.y, point.y)
                maxs.z = max(maxs.z, point.z)
        finally:
            eval_obj.to_mesh_clear()
    if not all(part != float("inf") and part != float("-inf") for part in (*mins, *maxs)):
        raise SystemExit("No vertex geometry found in input GLB")
    return mins, maxs


def normalize_scene(height: float) -> dict:
    """Uniformly scale to `height`, snap feet to z = 0, center X/Y."""
    meshes = mesh_objects()
    if not meshes:
        raise SystemExit("No mesh objects found in input GLB")

    mins, maxs = world_bounds(meshes)
    size = maxs - mins
    if size.z <= 1e-6:
        raise SystemExit("Input critter GLB has zero height")

    scale = height / size.z
    center_x = (mins.x + maxs.x) * 0.5
    center_y = (mins.y + maxs.y) * 0.5

    # Transform every imported top-level node together so armature parenting and
    # skinning remain intact. Child meshes inherit the transform automatically.
    top_level = [obj for obj in bpy.context.scene.objects if obj.parent is None]
    transform = Matrix.Translation(
        Vector((-center_x * scale, -center_y * scale, -mins.z * scale))
    ) @ Matrix.Scale(scale, 4)
    for obj in top_level:
        obj.matrix_world = transform @ obj.matrix_world
    bpy.context.view_layer.update()

    new_mins, new_maxs = world_bounds(meshes)
    return {
        "sourceHeight": round(size.z, 5),
        "scale": round(scale, 6),
        "bounds": {
            "min": [round(v, 5) for v in new_mins],
            "max": [round(v, 5) for v in new_maxs],
        },
    }


# ---------------------------------------------------------------------------
# Bone discovery & sockets
# ---------------------------------------------------------------------------
def find_bone_name(armature: bpy.types.Object, role: str) -> str | None:
    patterns = BONE_PATTERNS.get(role, ())
    names = [bone.name for bone in armature.data.bones]
    for pattern in patterns:
        regex = re.compile(pattern, re.IGNORECASE)
        for name in names:
            if regex.search(name):
                return name
    return None


def resolve_socket_bones() -> dict[str, tuple[bpy.types.Object, str]]:
    arms = armature_objects()
    if not arms:
        return {}
    armature = max(arms, key=lambda obj: len(obj.data.bones))
    resolved: dict[str, tuple[bpy.types.Object, str]] = {}
    head = find_bone_name(armature, "head")
    spine = find_bone_name(armature, "spine")
    hand_r = find_bone_name(armature, "hand_r") or find_bone_name(armature, "arm_r")
    if head:
        resolved["head"] = (armature, head)
    if spine:
        resolved["spine"] = (armature, spine)
    if hand_r:
        resolved["hand_r"] = (armature, hand_r)
        resolved["arm_r"] = (armature, hand_r)
    return resolved


def create_sockets(height: float) -> list[dict]:
    """Create the standard socket empties, bone-parented when possible."""
    scene = bpy.context.scene
    resolved_bones = resolve_socket_bones()
    created: list[dict] = []

    for name, (px, py, pz), role in SOCKET_SPECS:
        world_location = Vector((px * height, py * height, pz * height))
        world_matrix = Matrix.Translation(world_location)
        socket = bpy.data.objects.new(name, None)
        socket.empty_display_type = "PLAIN_AXES"
        socket.empty_display_size = max(0.02, height * 0.06)
        scene.collection.objects.link(socket)
        socket.matrix_world = world_matrix

        parenting = None
        bone_target = resolved_bones.get(role)
        if role == "hand_r" and bone_target is None:
            bone_target = resolved_bones.get("arm_r")
        if bone_target is not None:
            armature, bone_name = bone_target
            socket.parent = armature
            socket.parent_type = "BONE"
            socket.parent_bone = bone_name
            bpy.context.view_layer.update()
            # Preserve the proportional world anchor after bone parenting.
            socket.matrix_world = world_matrix
            bpy.context.view_layer.update()
            parenting = {"armature": armature.name, "bone": bone_name}
        created.append(
            {
                "name": name,
                "location": [round(v, 5) for v in world_location],
                "parentedTo": parenting,
            }
        )
    return created


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------
def export_glb(output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(output_path),
        export_format="GLB",
        use_selection=False,
        export_apply=False,
        export_yup=True,
        export_animations=True,
        export_nla_strips=True,
        export_skins=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_draco_mesh_compression_enable=False,
        export_cameras=False,
        export_lights=False,
    )
    if not output_path.is_file():
        raise SystemExit(f"Export did not produce {output_path}")


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Admit a TRELLIS.2 + UniRig critter GLB for /village."
    )
    parser.add_argument("input_glb", type=Path, help="Rigged input GLB")
    parser.add_argument("output_glb", type=Path, help="Admitted output GLB")
    parser.add_argument(
        "--height",
        type=float,
        default=DEFAULT_HEIGHT,
        help="Target height in metres (default: 0.68)",
    )
    parser.add_argument(
        "--target-tris",
        type=int,
        default=DEFAULT_TARGET_TRIS,
        help=f"Triangle budget (default: {DEFAULT_TARGET_TRIS})",
    )
    args = parser.parse_args(argv)
    args.input_glb = args.input_glb.resolve()
    args.output_glb = args.output_glb.resolve()
    if args.height <= 0.0:
        raise SystemExit("--height must be greater than 0")
    if args.target_tris < 100:
        raise SystemExit("--target-tris must be at least 100")
    return args


def main() -> None:
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    args = parse_args(argv)

    clear_scene()
    import_glb(args.input_glb)
    source_tris, decimated_tris = decimate_meshes(args.target_tris)
    normalization = normalize_scene(args.height)
    sockets = create_sockets(args.height)
    export_glb(args.output_glb)

    summary = {
        "input": str(args.input_glb),
        "output": str(args.output_glb),
        "targetHeight": args.height,
        "sourceTriangles": source_tris,
        "targetTriangles": args.target_tris,
        "triangles": decimated_tris,
        "bytes": args.output_glb.stat().st_size,
        "normalization": normalization,
        "sockets": sockets,
        "armatures": len(armature_objects()),
    }
    print("ADMIT_CRITTER_SUMMARY " + json.dumps(summary))


if __name__ == "__main__":
    main()
