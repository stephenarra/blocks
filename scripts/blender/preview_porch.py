"""Render the exported GLB, including vertex pigments, from three angles."""
import bpy
from pathlib import Path
from mathutils import Vector
root = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / "apps/web/public/models/village/hero/cottage.glb"))
scene=bpy.context.scene

# Validate the reimported file, including the coordinate conversion used by glTF.
house = scene.objects["PorchCottage"]
scene.objects["PorchDistance"].hide_render=True
assert 2.0 < house.dimensions.x < 2.15, "Check footprint scale"
assert abs(min(v.co.z for v in house.data.vertices)) < .02, "Ground origin moved"
assert house.data.uv_layers and house.data.color_attributes, "Missing paint data"
assert {m.name for m in house.data.materials} == {"Wash", "LitGlass", "Thatch"}
assert scene.objects["Flue"].location.z >= max(v.co.z for v in house.data.vertices)
assert scene.objects["Lamp"].location.z > scene.objects["Threshold"].location.z
assert scene.objects["Seat"].location.x < scene.objects["Threshold"].location.x

assert scene.objects["WindowFront"].location.y < 0 < scene.objects["WindowBack"].location.y
scene.render.engine='BLENDER_EEVEE'
scene.render.resolution_x=760
scene.render.resolution_y=660
scene.view_settings.view_transform='Standard'
scene.world=bpy.data.worlds.new('Paper')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.56,.61,.68,1)
bpy.ops.mesh.primitive_plane_add(size=1000)
bpy.ops.object.light_add(type='SUN',rotation=(.6,-.46,.21))
bpy.context.object.data.energy=1.65
bpy.ops.object.camera_add()
cam=scene.camera=bpy.context.object
cam.data.lens=49
for name,p in [('front',(-1.74,-4.14,1.62)),('back',(2.65,3.67,2.05)),('build',(2.03,-3.05,3.52))]:
    cam.location=p
    cam.rotation_euler=(Vector((0,-.05,.83))-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(root / f'docs/village/reference/porch-{name}.png')
    bpy.ops.render.render(write_still=True)
