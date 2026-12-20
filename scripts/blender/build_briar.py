"""Wild rose from willow-brook.png (lower right) and sheets/botanicals.png.
Run with Blender -b -P scripts/blender/build_briar.py from the repository root.
"""
import bpy
from math import sin, cos, tau
from mathutils import Vector
from pathlib import Path
from random import Random

rng = Random(417)
bpy.ops.wm.read_factory_settings(use_empty=True)
vertices, faces, pigments = [], [], []
up = Vector((0, 0, 1))


def radial(a):
    return Vector((cos(a), sin(a), 0))


def dab(center, axis, side, thick, pigment, count=5):
    # Closed, tapered brush stroke. A raised keel catches light along each leaf.
    start = len(vertices)
    normal = axis.cross(side).normalized() * thick
    vertices.extend([center - normal, center + normal])
    for i in range(count):
        a = tau * i / count
        vertices.append(center + (axis*cos(a) + side*sin(a))*rng.uniform(.88, 1.12))
        j, k = start+2+i, start+2+(i+1)%count
        faces.extend([(start, k, j), (start+1, j, k)])
    pigments.extend([pigment] * (count+2))


for i in range(13):
    angle = i * 2.4
    ray, across = radial(angle), radial(angle+tau/4)
    reach = .12 + .29 * (i / 12)**.65
    tip = ray*reach + up*(.59 - reach*.85 + rng.uniform(-.06, .08))
    elbow = tip*.49 + up*.075
    dab(elbow, tip*.56, across*.025, .019, '604427')
    dab(elbow - up*.045, ray*.135, across*.125, .135, rng.choice(['354839','465939','525c36']), 8)
    for j in range(10):
        a = angle + j*2.4
        lift = rng.uniform(-.3, .7)
        leaf = (radial(a)+up*lift)*rng.uniform(.065,.105)
        base = elbow.lerp(tip, j/11)
        color = rng.choice(['566d47','76844b','919456','b8a663','6a7844'] if j>3 else ['354831','455537','606d3a'])
        dab(base+leaf, leaf, radial(a+tau/4)*.045, .016, color)
    if i in (2, 5, 9):
        continue
    # Outward-facing five-petal cups, pale lips and ochre stamens.
    outward = (up + ray*.86).normalized()
    tangent = across.cross(outward)
    rose = rng.choice([('b9565c','f6ad9f'), ('db867a','ffdfcc'), ('eeb788','fff6dc')])
    for j in range(5):
        a = tau*j/5
        r = (tangent*cos(a)+across*sin(a))*.052
        dab(tip+r, r+outward*.023, outward.cross(r)*.92, .012, rose[1], 7)
        # Pigment gathers in the throat and thins at the curled lip.
        pigments[-9] = rose[0]
        pigments[-8] = rose[0]
        for index in (3, 4):
            pigments[-7+index] = rose[0]
    dab(tip+outward*.021, tangent*.028, across*.028, .019, 'a46029')
    dab(tip+outward*.036, tangent*.021, across*.021, .012, 'f5c363')

def finish(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    colors = mesh.color_attributes.new(name='Pigment', type='BYTE_COLOR', domain='POINT')
    for datum, pigment in zip(colors.data, pigments):
        datum.color_srgb = (*[v/255 for v in bytes.fromhex(pigment)], 1)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    vertices.clear()
    faces.clear()
    pigments.clear()


finish('SweetBriar')


def stem(a, b, radius, color):
    delta = b-a
    side = delta.cross(Vector((0, 1, 0))).normalized()
    dab((a+b)/2, delta*.63, side*radius, radius, color, 6)


# Willow sheet in miniature. Bend the crown over the left bank, leaving
# the sightline from the hollow to the first cottage's windows open.
dab(up*.012, radial(0)*.42, radial(tau/4)*.35, .05, '778441', 14)
for i in range(8):
    ray = radial(.48*i+.3)
    dab(ray*.35+up*.04, ray*.058, up*.05, .077, rng.choice(['99816c','d6b890','c2ac85']))
fork = Vector((-.19, 0, .21))
crown = Vector((-.38, .01, .4))
stem(up*.01, fork, .061, '573824')
stem(fork, crown, .046, '754125')
for i in range(13):
    ray = radial(2.4*i)
    side = radial(2.4*i+tau/4)
    tip = crown+ray*rng.uniform(.13,.26)+up*rng.uniform(-.065,.065)
    stem(crown-up*.05, tip, .019, '664125')
    dab(tip, ray*.115, side*.085, .07, rng.choice(['526b40','87994d','b3b766']))
    for j in range(4):
        start = tip+side*(j-1.5)*.047
        end = start+ray*.08-up*rng.uniform(.14,.32)
        stem(start, end, .007, '5d6322')
        for k in range(6):
            base = start.lerp(end,k/6)
            leaf = ray*.02+side*(.02*(-1)**k)-up*.05
            dab(base+leaf*.6, leaf, side*.018, .009,
                rng.choice(['c7b96c','92a34e','748948','afb160']))
finish('WillowHollow')

# Foxglove spires and pinnate fern fronds along the water in Willow Brook.
for i in range(8):
    ray = radial(i*2.4)
    side = radial(i*2.4+tau/4)
    reach = rng.uniform(.18,.34)
    for j in range(6):
        t = j/6
        base = ray*reach*t+up*(.025+.18*sin(t*2.3))
        for sign in [-1,1]:
            leaf = (ray*.051+side*sign*.055+up*(.04-.052*t))*(1.15-.6*t)
            dab(base+leaf, leaf, ray*.022, .009, rng.choice(['3d6244','648650','91a256','b6b968']))
for i in range(4):
    ray = radial(i*2.4)
    foot = ray*.092
    tip = foot+up*(.64-i*.083)+ray*.066
    stem(foot,tip,.012,'536728')
    for j in range(10):
        side = radial(j*2.4)
        bud = tip.lerp(foot,j*.042)
        axis = (side*.024-up*.025)*(.53+j*.073)
        dab(bud+axis,axis,side*.021,.025,rng.choice(['653766','a45994','d989b9','eeaed5'] if i else ['ffdea2','fff5cb']))
        dab(bud+axis*1.85,side*.014,up*.01,.016,'fff3cd')
finish('Foxgloves')

root = Path(__file__).resolve().parents[2]
bpy.ops.wm.save_as_mainfile(filepath=str(root/'scripts/blender/sweet-briar.blend'), compress=True)
bpy.ops.export_scene.gltf(filepath=str(root/'apps/web/public/models/village/hero/briar.glb'),
                          export_vertex_color='ACTIVE', export_materials='NONE')
