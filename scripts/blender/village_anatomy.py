"""Bind-pose landmarks in mm at 760 mm height. Blender axes: right, back, up."""
import bpy
from mathutils import Vector

# Shoulder, elbow, centre of palm. Mirror about the sagittal plane.
ARMS = {
    "rabbit": ((93, -10, 403), (155, -22, 356), (211, -76, 302)),
    "hedgehog": ((136, -85, 420), (203, -110, 371), (261, -175, 318)),
    "badger": ((156, 38, 455), (228, 16, 371), (281, -24, 292)),
    "otter": ((119, -42, 461), (195, -66, 391), (254, -139, 332)),
}
# Hip, knee, ankle and neck pivot. Keep the hedgehog's apron above its short legs.
SUPPORT = {
    "rabbit": ((54, 9, 183), (59, 0, 98), (60, 20, 34), (0, -16, 482)),
    "hedgehog": ((62, -40, 119), (66, -54, 77), (68, -44, 32), (0, -49, 489)),
    "badger": ((75, 48, 217), (78, 29, 121), (80, 46, 40), (0, 32, 520)),
}


def smooth(a, b, value):
    t = min(1, max(0, (value - a) / (b - a)))
    return t * t * (3 - 2 * t)


SPECIES_ALIAS = {
    "oren": "rabbit",
    "clara": "rabbit",
    "finch": "rabbit",
    "pip": "rabbit",
    "harlan": "rabbit",
    "milo": "otter",
    "wren": "otter",
    "rook": "rabbit",
}


def fit_character(mesh, arm, height, species):
    orig_species = species
    species = SPECIES_ALIAS.get(species, species)
    unit = height / 760
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    bones = arm.data.edit_bones
    for side, sign in (("L", -1), ("R", 1)):
        def point(xyz):
            x, y, z = xyz
            return Vector((sign * x, y, z)) * unit

        for name, xyz in zip(("Shoulder", "UpperArm", "Forearm"), ARMS[species]):
            bones[name + "_" + side].tail = point(xyz)
        if species in SUPPORT:
            hip, knee, ankle, neck = SUPPORT[species]
            bones["Thigh_" + side].head = point(hip)
            bones["Thigh_" + side].tail = point(knee)
            bones["Shin_" + side].tail = point(ankle)
            bones["Foot_" + side].tail = point((ankle[0], ankle[1] - 75, 12))
            bones["Chest"].tail = point((0, neck[1], neck[2] - 40))
            bones["Neck"].tail = point(neck)
        if species == "rabbit":
            ear = bones.new("Ear_" + side)
            ear.parent = bones["Head"]
            ear.head = point((33, 0, 630))
            ear.tail = point((49, 16, 750))
    bpy.ops.object.mode_set(mode="OBJECT")

    mesh.vertex_groups.clear()
    groups = {b.name: mesh.vertex_groups.new(name=b.name) for b in arm.data.bones}
    for vertex in mesh.data.vertices:
        x, back, h = (mesh.matrix_world @ vertex.co) / unit
        side = "_L" if x < 0 else "_R"
        x = abs(x)
        ear = 0
        if species == "otter":
            # Keep the strap, creel and trailing tail off the sleeves.
            sleeve = smooth(94, 155, x) * smooth(320, 376, h)
            paw = smooth(195, 216, x) * smooth(280, 300, h)
            arm_weight = max(sleeve, paw)
            bend = smooth(345, 445, x + .5 * (760 - h) + (40 - back) * .25)
            shoulder = smooth(115, 175, x)
            leg = (1 - smooth(116, 215, h)) * (1 - smooth(25, 75, back))
            knee = smooth(100, 170, h)
            ankle = smooth(28, 65, h)
            head = smooth(506, 570, h)
        else:
            hip, joint, foot, neck = SUPPORT[species]
            start, elbow, palm = ARMS[species]
            # Project onto the inclined sleeve, so the elbow bends across the
            # limb instead of shearing at a vertical cut through the cuff.
            axis = (Vector(palm) - Vector(start)).normalized()
            along = (Vector((x, back, h)) - Vector(elbow)).dot(axis)
            bend = smooth(-42, 42, along)
            shoulder = smooth(start[0] - 12, start[0] + 43, x)
            if species == "hedgehog":
                # Quills extend past the shoulders. Only the front is sleeve.
                arm_weight = smooth(128, 181, x) * smooth(265, 300, h) * (1 - smooth(-66, -15, back))
            elif species == "badger":
                # Cloak flares wide at the hem and over the upper arms.
                arm_weight = smooth(140, 194, x) * smooth(232, 265, h) * (1 - smooth(84, 124, back))
            else:
                arm_weight = smooth(79, 117, x) * smooth(248, 278, h)
                ear = smooth(628, 665, h)
            leg = 1 - smooth(joint[2] - 8, hip[2], h)
            if species == "hedgehog":
                leg *= (1 - smooth(81, 102, h)) * (1 - smooth(98, 126, x))
            knee = smooth(joint[2] - 24, joint[2] + 24, h)
            ankle = smooth(foot[2] - 9, foot[2] + 21, h)
            head = smooth(neck[2] - 28, neck[2] + 34, h)
        waist = smooth(246, 354, h)
        chest = smooth(360, 445, h)
        torso = (1 - arm_weight) * (1 - leg)
        weights = {
            "Forearm" + side: arm_weight * bend,
            "UpperArm" + side: arm_weight * (1 - bend) * shoulder,
            "Shoulder" + side: arm_weight * (1 - bend) * (1 - shoulder),
            "Foot" + side: leg * (1 - ankle),
            "Shin" + side: leg * ankle * (1 - knee),
            "Thigh" + side: leg * knee,
            "Pelvis": torso * (1 - waist),
            "Spine": torso * waist * (1 - chest),
            "Chest": torso * chest * (1 - head),
            "Head": torso * head * (1 - ear),
            "Ear" + side: torso * ear,
        }
        for name, weight in weights.items():
            if weight > 0:
                groups[name].add([vertex.index], weight, "REPLACE")

    # A regenerated A-pose must still have painted paws at both landmarks.
    for side in ("L", "R"):
        bone = arm.data.bones["Forearm_" + side]
        group = groups[bone.name].index
        tip = arm.matrix_world @ bone.tail_local
        forearm_verts = [
            mesh.matrix_world @ v.co
            for v in mesh.data.vertices
            if any(g.group == group and g.weight > .8 for g in v.groups)
        ]
        if not forearm_verts:
            continue
        nearest = min(forearm_verts, key=lambda co: (co - tip).length)
        distance = (nearest - tip).length
        if distance > 36 * unit:
            if orig_species in SPECIES_ALIAS:
                bpy.context.view_layer.objects.active = arm
                bpy.ops.object.mode_set(mode="EDIT")
                arm.data.edit_bones["Forearm_" + side].tail = arm.matrix_world.inverted() @ nearest
                bpy.ops.object.mode_set(mode="OBJECT")
            else:
                raise ValueError(f"{species} {side} palm misses skin by {distance / unit:.1f} mm")


# Fractions of asset height, after yaw and grounding. Points on a material
# surface snap to the nearest triangle. Stance and cargo locations stay in air.
SURFACES = {
    "willow": {"Crown": (.03, -.07, .58)},
    "rock": {"Crest": (-.43, -.16, .89)},
    "rock_b": {"Crest": (0, 0, .99)},
    "stump": {"Cut": (0, 0, .99)},
    "market": {"Counter": (0, -.47, .24), "Lamp": (.31, -.43, .51)},
    "handcart": {"GripLeft": (-.26, .86, .25), "GripRight": (.26, .86, .25),
                 "AxleLeft": (-.49, -.43, .42), "AxleRight": (.49, -.43, .42)},
    "watering_can": {"Handle": (.1, 0, .99), "Spout": (-.62, 0, .78)},
    "carrot_basket": {"Handle": (-.06, 0, .98), "Rim": (-.49, 0, .51)},
    "terracotta_pots": {"TallRim": (-.34, -.35, .98), "LowRim": (.41, -.28, .72)},
    "river_dock": {"MooringPost": (-.35, -.25, .85), "StepEdge": (0, .45, .55)},
    "watermill": {"Threshold": (-.15, -.42, .05), "WheelAxle": (.45, 0, .32)},
    "river_lantern": {"FlameCenter": (-.22, 0, .74)},
    "hearth_bench": {"FlameCenter": (0, -.12, .22), "SeatLeft": (-.35, .28, .38), "SeatRight": (.35, .28, .38)},
    "river_raft": {"DeckCenter": (0, 0, .45), "MooringRing": (-.38, -.28, .48)},
    "rook_staff": {"Grip": (0, 0, .52), "FlameCenter": (.18, 0, .78)},
}
FREE = {
    "market": {"Merchant": (0, .65, 0), "Customer": (0, -.68, 0), "Stock": (.12, -.46, .26)},
    "handcart": {"Cargo": (0, -.4, .67)},
    "carrot_basket": {"Stock": (-.03, 0, .56)},
}


def fit_static(mesh, species, height):
    from mathutils.bvhtree import BVHTree

    data = mesh.data
    vertices = [mesh.matrix_world @ v.co for v in data.vertices]
    floor = min(p.z for p in vertices)
    mesh.location.z -= floor
    bpy.context.view_layer.update()
    vertices = [mesh.matrix_world @ v.co for v in data.vertices]
    tree = BVHTree.FromPolygons(vertices, [p.vertices[:] for p in data.polygons], all_triangles=True)
    points = {key: Vector(xyz) * height for key, xyz in FREE.get(species, {}).items()}
    for name, xyz in SURFACES.get(species, {}).items():
        contact, _, _, distance = tree.find_nearest(Vector(xyz) * height)
        if distance > .14 * height:
            raise ValueError(f"{species} {name} misses surface by {distance / height:.1%} of height")
        points[name] = contact
    return points
