"""Build review LODs from a static, textured GLB. Preserve near UVs and project color onto a smaller distant atlas."""
import argparse
import json
from pathlib import Path
import sys
import tempfile

import bpy
import bmesh

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "colab")]
from village_anatomy import fit_character, fit_static
from batch import ART, textured
from rig_triposr_critter import (clear_scene, import_and_normalize,
                                build_biped_armature, author_skeletal_clips)


def clean_folds(data):
    # Small overlapping shells join the surface at edges with 3+ faces.
    # Only trim tiny patches touching such junctions. Leave detached pieces
    # (buttons, buckles, spokes) alone.
    bm = bmesh.new()
    bm.from_mesh(data)
    remaining = set(bm.faces)
    discard = []
    while remaining:
        stack = [remaining.pop()]
        patch = []
        junction = False
        while stack:
            face = stack.pop()
            patch.append(face)
            for edge in face.edges:
                if len(edge.link_faces) > 2:
                    junction = True
                elif len(edge.link_faces) == 2:
                    other = edge.link_faces[0] if edge.link_faces[1] == face else edge.link_faces[1]
                    if other in remaining:
                        remaining.remove(other)
                        stack.append(other)
        if junction and len(patch) < 32:
            discard.extend(patch)
    if discard:
        bmesh.ops.delete(bm, geom=discard, context="FACES")
        bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if len(e.link_faces) > 2])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(data)
        print("Removed", len(discard), "faces from overlapping folds")
    bm.free()


def keep_largest_surface(data):
    # A single boulder can acquire disconnected flecks of moss in midair.
    bm = bmesh.new()
    bm.from_mesh(data)
    unseen = set(bm.verts)
    groups = []
    while unseen:
        stack = [unseen.pop()]
        component = []
        while stack:
            vertex = stack.pop()
            component.append(vertex)
            for edge in vertex.link_edges:
                other = edge.other_vert(vertex)
                if other in unseen:
                    unseen.remove(other)
                    stack.append(other)
        groups.append(component)
    groups.sort(key=len, reverse=True)
    if len(groups) > 1:
        bmesh.ops.delete(bm, geom=[v for group in groups[1:] for v in group], context="VERTS")
        bm.to_mesh(data)
    bm.free()


def distant_surface(original, budget, species):
    """Reproject the original pigment onto a watertight distant silhouette."""
    mesh = original.copy()
    mesh.data = original.data.copy()
    bpy.context.collection.objects.link(mesh)
    original.select_set(False)
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    if species in {"stump", "rock_b"}:
        # Voxel filling can remove the thin sawn face or open holes between
        # strata. Both silhouettes can be traced in closed horizontal rings.
        from math import cos, sin, tau
        from mathutils import Vector
        # Trace the outer bark at successive heights, then cap both rings.
        # The root flare needs more samples than the straight trunk.
        count = min(44, (budget + 4) // 12)
        levels = (.012, .08, .18, .36, .75, .985)
        height = original.dimensions.z
        samples = [v.co.copy() for v in original.data.vertices]
        vertices, faces = [], []
        for row, level in enumerate(levels):
            for i in range(count):
                direction = Vector((cos(tau * i / count), sin(tau * i / count), 0))
                # Sparse bark samples at the base can fall between spokes.
                # Penalize distant samples continuously instead of leaving holes.
                nearest = max(samples, key=lambda p: p.dot(direction)
                              - 2 * abs(p.z - level * height)
                              - abs(p.x * direction.y - p.y * direction.x))
                radius = nearest.dot(direction)
                if radius < height * .25:
                    raise ValueError(f"Open {species} silhouette at {row}, {i}")
                point = direction * radius
                point.z = level * height
                vertices.append(point)
                if row:
                    a = (row - 1) * count + i
                    b = (row - 1) * count + (i + 1) % count
                    faces.append((a, b, b + count, a + count))
        faces.extend([tuple(reversed(range(count))), tuple(range(len(vertices) - count, len(vertices)))])
        mesh.data.clear_geometry()
        mesh.data.from_pydata(vertices, [], faces)
        mesh.data.update()
        return mesh
    # Voxel resolution scales with the LOD budget. A fixed fine resolution
    # can leave hundreds of tiny handles that Decimate cannot collapse below
    # the target face count.
    area = sum(poly.area for poly in original.data.polygons)
    target_tris = max(budget * 10, 2400)
    fine = max(mesh.dimensions) / 110
    coarse = (2.0 * area / target_tris) ** 0.5
    mesh.data.remesh_voxel_size = max(fine, coarse)
    mesh.data.use_remesh_preserve_volume = True
    bpy.ops.object.voxel_remesh()
    bpy.ops.object.shade_smooth()
    return mesh


def transfer_color(original, mesh, resolution, deep=False):
    # Keep the source image unlit. Only the distant mesh gets a compact atlas.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.12, island_margin=0.009)
    bpy.ops.object.mode_set(mode="OBJECT")
    mesh.data.materials.clear()
    mat = bpy.data.materials.new("Distant pigment")
    mat.use_nodes = True
    mesh.data.materials.append(mat)
    nodes = mat.node_tree.nodes
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.new("Distant pigment", width=resolution, height=resolution, alpha=False)
    nodes.active = tex
    for src in original.data.materials:
        tree = src.node_tree
        color = tree.nodes.get("Principled BSDF").inputs["Base Color"]
        emissive = tree.nodes.new("ShaderNodeEmission")
        tree.links.new(color.links[0].from_socket, emissive.inputs["Color"])
        tree.links.new(emissive.outputs[0], tree.nodes.get("Material Output").inputs["Surface"])
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    original.select_set(True)
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=True, margin=4,
                        cage_extrusion=max(mesh.dimensions) * (.075 if deep else .022),
                        max_ray_distance=max(mesh.dimensions) * (.18 if deep else .05))
    if deep:
        # A ray can miss inside a deep root cleft. Extend nearby pigment
        # into unpainted texels without blurring any painted pixels.
        import numpy as np
        pixels = np.empty(resolution * resolution * 4, dtype=np.float32)
        tex.image.pixels.foreach_get(pixels)
        rgb = pixels.reshape(resolution, resolution, 4)[:, :, :3]
        for _ in range(24):
            empty = rgb.max(axis=2) == 0
            if not empty.any():
                break
            for axis in (0, 1):
                for sign in (-1, 1):
                    adjacent = np.roll(rgb, sign, axis=axis)
                    fill = empty & (adjacent.max(axis=2) > 0)
                    rgb[fill] = adjacent[fill]
                    empty[fill] = False
        tex.image.pixels.foreach_set(pixels)
        tex.image.update()
    tex.image.pack()
    mat.node_tree.links.new(tex.outputs["Color"], nodes.get("Principled BSDF").inputs["Base Color"])
    bpy.data.objects.remove(original, do_unlink=True)


ANCHOR_BONES = {"GripLeft": "Forearm_L", "GripRight": "Forearm_R"}


def author_anchor(name, mesh, arm, points):
    """Create the named socket node expected by the review and game rigs."""
    from mathutils import Matrix, Vector

    if name in points:
        world = points[name]
    elif name in ANCHOR_BONES:
        if not arm:
            raise ValueError(f"{name} requires a rig")
        bone = arm.data.bones.get(ANCHOR_BONES[name])
        if not bone:
            raise ValueError(f"Missing bone for {name}")
        world = arm.matrix_world @ bone.tail_local
    elif name in ("Stock", "Crown"):
        corners = [mesh.matrix_world @ Vector(c) for c in mesh.bound_box]
        lo = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
        hi = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
        height = hi.z - lo.z
        z = hi.z if name == "Crown" else lo.z + height * 0.58
        world = Vector(((lo.x + hi.x) * 0.5, (lo.y + hi.y) * 0.5, z))
    else:
        raise ValueError(f"Unknown anchor {name}")

    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.05
    bpy.context.collection.objects.link(empty)
    if arm and name in ANCHOR_BONES:
        empty.parent = arm
        empty.parent_type = "BONE"
        empty.parent_bone = ANCHOR_BONES[name]
    bpy.context.view_layer.update()
    empty.matrix_world = Matrix.Translation(world)
    bpy.context.view_layer.update()
    return empty


def finish(source, dest, budget, rig, yaw, single_surface, target_height, anchors, species):
    clear_scene()
    mesh = import_and_normalize(str(source), target_height=target_height,
                                rot_deg=(0, 0, yaw))
    if not mesh.data.uv_layers or mesh.find_armature():
        raise ValueError("Expected a static mesh with UVs")
    # glTF splits positions at UV seams. Weld positions while retaining
    # per-loop UVs so heat weights can propagate across the texture islands.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.000001)
    bpy.ops.object.mode_set(mode="OBJECT")
    if single_surface:
        keep_largest_surface(mesh.data)
    distant = dest.stem != "near"
    if distant:
        original = mesh
        # Preserve thin loops and spokes through voxelization before reducing.
        detail = max(budget, {"watering_can": 2200, "carrot_basket": 1550, "handcart": 2200}.get(species, 0))
        mesh = distant_surface(original, detail, species)
        if single_surface:
            keep_largest_surface(mesh.data)
    else:
        clean_folds(mesh.data)
    mesh.data.validate()
    mesh.data.update()
    # Voxel remesh produces quads, so triangulate first and count polygons
    # directly; cached loop_triangles can be stale after remesh.
    if any(len(poly.vertices) != 3 for poly in mesh.data.polygons):
        tri = mesh.modifiers.new("Triangulate", "TRIANGULATE")
        tri.quad_method = "BEAUTY"
        bpy.context.view_layer.objects.active = mesh
        bpy.ops.object.modifier_apply(modifier=tri.name)
        mesh.data.validate()
        mesh.data.update()
    tris = len(mesh.data.polygons)
    print(f"finish {dest.name}: {tris} faces, budget {budget}")
    for _ in range(6):
        if tris <= budget:
            break
        mod = mesh.modifiers.new("Reduce", "DECIMATE")
        mod.ratio = (budget - 2) / tris
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        mesh.data.validate()
        mesh.data.update()
        reduced = len(mesh.data.polygons)
        if reduced >= tris:
            break
        tris = reduced
    if tris > budget:
        raise ValueError(f"Decimation left {tris} faces, over {budget} budget")
    if distant:
        transfer_color(original, mesh, 256 if dest.stem == "tiny" else 512,
                       deep=species in {"stump", "rock", "rock_b"})
    if rig:
        arm = build_biped_armature(mesh, auto_weights=False)
        fit_character(mesh, arm, target_height, species)
        if any(not v.groups for v in mesh.data.vertices):
            raise ValueError(f"{species}: anatomy pass left unbound vertices")
        bpy.context.view_layer.objects.active = mesh
        bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
        mesh.data.validate()
    # Parent sockets in bind pose, before NLA evaluates the work gesture.
    points = {} if rig else fit_static(mesh, species, target_height)
    sockets = [author_anchor(name, mesh, arm if rig else None, points) for name in anchors]
    contacts = {o.name: list(o.matrix_world.translation) for o in sockets}
    if rig:
        bpy.context.view_layer.objects.active = arm
        author_skeletal_clips(arm)
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    if rig:
        arm.select_set(True)
        bpy.context.view_layer.objects.active = arm
    else:
        bpy.context.view_layer.objects.active = mesh
    for socket in sockets:
        socket.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(dest), export_format="GLB", use_selection=True,
                              export_animations=rig, export_nla_strips=rig,
                              export_skins=rig, export_image_format="AUTO")
    if not textured(dest):
        raise ValueError("Export lost UVs or embedded paint")
    data = dest.read_bytes()
    doc = json.loads(data[20:20 + int.from_bytes(data[12:16], 'little')])
    count = sum(doc["accessors"][p["indices"]]["count"] // 3
                for m in doc["meshes"] for p in m["primitives"])
    if count > budget:
        raise ValueError(f"{count} exceeds {budget}")
    if rig and (not doc.get("skins") or not {"Idle", "Walk", "Work"} <=
                {a["name"] for a in doc.get("animations", [])}):
        raise ValueError("Missing skin or clips")
    node_names = {node.get("name") for node in doc.get("nodes", [])}
    missing = [anchor for anchor in anchors if anchor not in node_names]
    if missing:
        raise ValueError("Missing exported anchors: " + ", ".join(missing))
    print(dest.name, count, "triangles", len(data), "bytes")
    return {"triangles": count, "bytes": len(data), "budget": budget,
            "clips": [clip["name"] for clip in doc.get("animations", [])],
            "anchors": list(anchors), "contactsBlender": contacts}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("name")
    parser.add_argument("source", type=Path)
    parser.add_argument("--yaw", type=float)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    rows = json.loads((ART / "batch.json").read_text())["assets"]
    row = next(r for r in rows if r["name"] == args.name)
    if args.yaw is None:
        args.yaw = row.get("yaw", 0)
    source = args.source.resolve()
    if source.name != "raw.glb" or not textured(source):
        raise ValueError("Expected a textured raw.glb")
    with tempfile.TemporaryDirectory(dir=source.parent) as tmp:
        report = {"name": args.name, "yaw": args.yaw, "blender": bpy.app.version_string,
                  "targetHeight": row.get("targetHeight", 0.76 if row["rig"] else 1.0)}
        for level, budget in zip(("near", "far", "tiny"), row["lod"], strict=True):
            report[level] = finish(source, Path(tmp) / (level + ".glb"), budget, row["rig"],
                                   args.yaw, row.get("singleSurface", False),
                                   report["targetHeight"], row.get("anchors", []), args.name)
        (Path(tmp) / "finish.json").write_text(json.dumps(report, indent=2) + "\n")
        for path in Path(tmp).iterdir():
            path.replace(source.parent / path.name)
