"""Build the founding hall with Blender 5.3. Game axes are right, up, lane."""
from math import cos, sin, pi, exp
from pathlib import Path
from random import Random

import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "apps/web/public/models/village/hero/hall.glb"
ATLAS = ROOT / "docs/art-direction/sheets/materials.png"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rand = Random(624).uniform
image = bpy.data.images.load(str(ATLAS))
tiles = {"straw": (0, 1), "lime": (1, 1), "oak": (0, 0), "rock": (1, 0)}
materials = []
for name in ("HallWash", "LitGlass", "HallInk"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    tree = mat.node_tree
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tree.links.new(tex.outputs[0], tree.nodes["Principled BSDF"].inputs[0])
    materials.append(mat)

# Components stay separate in the working file. Every face carries its own
# grain direction, pigment and ink. Joining for export preserves those layers.
parts = []
white = (1, 1, 1)
umber = (.48, .36, .29)
honey = (.91, .80, .66)
ink = (.34, .24, .20)
parts_data = []


def xyz(p):
    return (p[0], -p[2], p[1])


def face(points, tile="lime", color=white, uv=None, role=0):
    a, b = tiles[tile]
    if uv is None:
        uv = [(0, 0), (1, 0), (1, 1), (0, 1)][:len(points)]
    coords = [(.5*a+.018+.464*u, .5*b+.018+.464*v) for u, v in uv]
    parts_data.append(([xyz(p) for p in points], coords, color, role))


def finish(name):
    vertices, faces = [], []
    for points, *_ in parts_data:
        faces.append(tuple(range(len(vertices), len(vertices)+len(points))))
        vertices.extend(points)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    for m in materials:
        mesh.materials.append(m)
    uv = mesh.uv_layers.new()
    pigment = mesh.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="CORNER")
    for poly, (_, coords, tint, role) in zip(mesh.polygons, parts_data):
        poly.material_index = role
        for k, xy in zip(poly.loop_indices, coords):
            uv.data[k].uv = xy
            pigment.data[k].color_srgb = (*tint, 1)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    parts.append(obj)
    parts_data.clear()


def box(center, size, tile="oak", color=white, role=0):
    c = Vector(center)
    h = Vector(size)*.5
    for i in range(3):
        j, k = (i+1) % 3, (i+2) % 3
        for sign in (-1, 1):
            pts, uv = [], []
            for u, v in ((0, 0), (1, 0), (1, 1), (0, 1)):
                p = c.copy()
                p[i] += sign*h[i]
                p[j] += (2*u-1)*h[j]*sign
                p[k] += (2*v-1)*h[k]
                pts.append(p)
                if tile == "oak":
                    s, t = (u, v) if h[k] >= h[j] else (v, u)
                    uv.append((.28 + .21*sin(23*c.x+9*c.y) + .12*s, t))
                else:
                    s, t = (u, v) if k == 1 else (v, u)
                    if tile == "rock":
                        # A short riser samples a few courses instead of compressing the wall.
                        width, height = (h[j], h[k]) if k == 1 else (h[k], h[j])
                        s = .5 + (s-.5)*min(1,width*2)
                        t = .5 + (t-.5)*min(1,height*2)
                    uv.append((s,t))
            face(pts, tile, color, uv, role)


def rod(a, b, radius, color=umber, end=None, n=5, role=0):
    p, q = Vector(a), Vector(b)
    d = (q-p).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    ring = [u*cos(2*pi*i/n)+v*sin(2*pi*i/n) for i in range(n)]
    r = radius if end is None else end
    for i, j in zip(ring, ring[1:]+ring[:1]):
        face([p+i*radius, p+j*radius, q+j*r, q+i*r], "lime", color, role=role)
        if r > .01:
            face([q, q+i*r, q+j*r], "lime", color)


def nib(a, b, normal, width=.005, tint=ink):
    # Taper each pen stroke into the wash. The separate ink pass can fade
    # when the hall is small, without losing the underlying coat of paint.
    p, q, n = Vector(a), Vector(b), Vector(normal)
    mid = p.lerp(q, .36)
    side = n.cross(q-p).normalized()*width
    face([p, mid-side, q, mid+side*.55], "lime", tint, role=2)


def anchor(name, p):
    obj = bpy.data.objects.new(name, None)
    scene.collection.objects.link(obj)
    obj.location = xyz(p)
    obj.empty_display_size = .06


# Ground contact, stone skirt and quiet plaster above it.
box((0, .125, 0), (1.72, .28, 1.06), "rock", (.82, .80, .76))
for sign in (-1, 1):
    for row in range(2):
        left = -.87
        while left < .865:
            right = min(.87, left+rand(.14,.32))
            if .87-right < .085:
                right = .87
            y = .055+row*.127+rand(-.007,.007)
            box(((left+right)/2,y,sign*.521),(right-left-.005,.123,.05),"lime",
                (rand(.78,.96),rand(.72,.88),rand(.61,.78)))
            nib((left,y+.061,sign*.548),(right,y+.059,sign*.548),(0,0,sign),.005)
            left = right
box((0, .846, 0), (1.69, 1.17, 1.034), "lime")
for side in (-1, 1):
    x = side*.845
    face([(x, 1.43, -.517), (x, 1.43, .517), (x, 2.04, 0)], "lime")
    for k in range(9):
        for z in (-.49, .49):
            w = rand(.10,.19)
            box((side*(.86-w/2), .32+k*.123, z), (w,.115,rand(.09,.125)), "lime",
                (rand(.84,.99),rand(.79,.91),rand(.68,.80)))
    for k in range(16):
        z = rand(-.43,.43)
        y = rand(.28,1.39)
        nib((side*.847,y,z), (side*.847,y+.008,z+.067), (side,0,0), .004, (.63,.52,.41))
finish("Limewash and quoins")


def casement(x, y, z, w, h, side=False):
    # Convert window coordinates to an outward-facing wall frame.
    sign = 1 if (x if side else z) > 0 else -1
    def point(u,v,d):
        return (x+sign*d,y+v,z-sign*u) if side else (x+sign*u,y+v,z+sign*d)
    def panel(u,v,d,a,b,c,tile="oak",color=white,role=0):
        box(point(u,v,d), (c,b,a) if side else (a,b,c),tile,color,role)
    panel(0,0,.008,w+.06,h+.06,.022,"lime",ink)
    panel(0,0,.024,w,h,.01,"lime",(1,.86,.57),1)
    for s in (-1,1):
        panel(s*w/2,0,.042,.024,h+.055,.045)
        panel(0,s*h/2,.04,w,.025,.042)
    panel(0,0,.045,.016,h,.02)
    panel(0,.045,.045,w,.014,.02)
    panel(0,-h/2-.031,.049,w+.092,.033,.109,"rock",honey)
    for s in (-1,1):
        for direction in (-1,1):
            u = s*w*.25
            for j in range(2):
                v = (j-.5)*h*.5
                nib(point(u-w*.22,v-direction*h*.22,.032),
                    point(u+w*.22,v+direction*h*.22,.032),
                    (sign,0,0) if side else (0,0,sign),.004)
    nib(point(-w*.62,-h*.5-.055,.012),point(w*.46,-h*.5-.054,.012),
        (sign,0,0) if side else (0,0,sign),.009)


for sign in (-1,1):
    for x in (-.55, 0, .55):
        casement(x,1.134,sign*.517,.224,.28)
    for x in ([-.555,-.106] if sign==1 else [-.47,.37]):
        casement(x,.547,sign*.517,.237,.326)
    for y in (.54,1.16):
        casement(.845*sign,y,0,.25,.32,True)
finish("Leaded casements")

# The rise above each casement dies out before reaching the continuous ridge.
def roof(u, v, sign, drop=0):
    x = (u-.5)*1.976
    brows = sum(exp(-((x-x0)/.169)**2) for x0 in (-.55,0,.55))
    line = 1.274 + .198*brows + .022*sin(8*x+.5*sign)
    ridge = 2.027 + .034*cos(x*5+.45) + .016*sin(x*7)
    y = ridge + (line-ridge)*v + .067*sin(pi*v) + .01*sin(21*x+3*v)
    return (x, y-drop, sign*(.722*v+.016*sin(x*6)*v))


def surface(nx, ny, point, tile, color=white):
    for i in range(nx):
        for j in range(ny):
            uv = [((i+di)/nx,(j+dj)/ny) for di,dj in [(0,0),(1,0),(1,1),(0,1)]]
            face([point(u,v) for u,v in uv],tile,color,[(u,1-v) for u,v in uv])


for sign in (-1,1):
    surface(32,6,lambda u,v: roof(u,v,sign),"straw")
    surface(32,3,lambda u,v: roof(u,v,sign,.077),"lime",(.54,.378,.237))
    def lip(u,t):
        x,y,z = roof(u,1,sign,.077*t)
        return x,y,z+.025*sign*sin(pi*t)
    surface(32,3,lip,"straw",(.84,.73,.62))
    for end in (0,1):
        surface(6,1,lambda v,t: roof(end,v,sign,.077*t),"straw",honey)
    for i in range(32):
        u = (i+.5)/32
        for j in range(3):
            s = u+rand(-.012,.012)
            t = rand(.32,.91)
            a,b = roof(s,t,sign,-.006),roof(s+.002,min(.998,t+rand(.045,.16)),sign,-.006)
            nib(a,b,(0,1,sign),rand(.003,.006),(.51,.326,.156))
        a,b = lip(i/32,.92),lip((i+1)/32,.92)
        nib(a,b,(0,0,sign),.008)
    # The binding is a row of crossed withies over the raised ridge roll.
    for i in range(16):
        x0,x1 = i/16,(i+1)/16
        rod(roof(x0,.11,sign,-.01),roof(x1,.11,sign,-.01),.013,honey,n=4)
        for v in (.055,.166):
            nib(roof(x0,v,sign,-.018),roof(x1,.221-v,sign,-.018),(0,1,sign),.007)
    for j in range(32):
        a, b = j/32, (j+1)/32
        # A dark return closes the sliver above each projecting eyebrow.
        l, r = roof(a,.718,sign,.074), roof(b,.718,sign,.074)
        face([l, r, (r[0],1.36,r[2]), (l[0],1.36,l[2])], "lime", (.86,.761,.633))
finish("Bound thatch")

# Keep the front posts in the two existing collision boxes. The centres of
# the treads and the threshold are the exact three stops in core/visits.ts.
door = .425
box((door,.045,.99),(.485,.09,.22),"rock")
box((door,.081,.726),(.53,.162,.387),"rock")
anchor("Threshold",(door,.162,.85))
box((door,.414,.537),(.418,.51,.04),"lime",ink)
for i in range(7):
    dx = (i-3)*.049
    h = .465 + (.175**2-dx**2)**.5
    box((door+dx,.16+h*.5,.565),(.048,h,.053),"oak",(.97,.89,.74))
for i in range(12):
    def arch(j):
        return (door+.192*cos(pi*j/12),.635+.192*sin(pi*j/12),.579)
    rod(arch(i),arch(i+1),.029,umber,n=5)
for side in (-1,1):
    x = door+side*.258
    box((x,.25,.84),(.112,.23,.116),"rock")
    box((x,.604,.84),(.061,.54,.064))
    box((x,.82,.702),(.068,.065,.43))
    box((door+side*.19,.423,.577),(.036,.53,.064))
    rod((x,.66,.84),(x-side*.168,.935,.84),.026,umber,n=4)
    rod((x,.84,.90),(door,1.061,.90),.034,umber,n=4)
    def porch(u,v):
        return (door+side*.322*v,1.095-.269*v-.018*sin(u*pi),.454+.506*u)
    surface(5,3,porch,"oak")
    surface(5,1,lambda u,t:(door+side*.322,.826-.018*sin(u*pi)-.033*t,.454+.506*u),"oak",honey)
    for j in range(3):
        nib((x+.009*j,.41,.874),(x+.009*j-.005,.655,.874),(0,0,1),.003)
for y in (.284,.586):
    box((door+.102,y,.599),(.13,.018,.013),"lime",ink)
rod((door-.1,.414,.59),(door-.1,.414,.632),.017,honey,.026,n=7)
rod((door,1.037,.909),(door,.964,.909),.009)
box((door,.915,.909),(.066,.093,.066),"lime",(1,.78,.32),1)
for y in (.862,.968):
    box((door,y,.909),(.09,.018,.09),"lime",ink)
anchor("Lamp",(door,.915,.909))
finish("Arrival")

# Open-sided cupola with a flared brass bell, clapper and four hips.
box((0,2.048,0),(.374,.26,.364))
box((0,2.16,0),(.422,.051,.423),"oak",honey)
for x in (-.155,.155):
    for z in (-.155,.155):
        box((x,2.315,z),(.044,.315,.044))
        rod((x,2.312,z),(x*.36,2.466,z),.017,umber,n=4)
box((0,2.463,0),(.412,.056,.414))
brass = (.94,.657,.268)
rod((0,2.456,0),(0,2.366,0),.014)
rod((0,2.383,0),(0,2.266,0),.048,brass,.085,n=10)
rod((0,2.266,0),(0,2.246,0),.09,brass,.109,n=10)
rod((0,2.245,0),(0,2.208,0),.021,umber)
for i in range(4):
    def hip(u,v):
        a,b = ((u-.5)*.526,.263)
        for _ in range(i):
            a,b = -b,a
        return (a*(1-.98*v),2.472 + .266*v-.033*sin(pi*v),b*(1-.98*v))
    surface(4,4,hip,"oak",(1,.74,.56))
    rod(hip(0,0),hip(0,1),.011,honey,.007,n=4)
    for k in range(1,4):
        nib(hip(.01,k/4),hip(.99,k/4),(0,1,0),.009)
rod((0,2.72,0),(0,2.794,0),.016,brass,.025)
finish("Bell and cupola")

box((-.775,1.898,-.152),(.218,.732,.211),"rock")
for y,w in [(2.23,.269),(2.289,.233)]:
    box((-.775,y,-.152),(w,.048,w),"rock",honey)
rod((-.775,2.30,-.152),(-.775,2.451,-.152),.067,(.753,.42,.29),.057,n=8)
rod((-.775,2.436,-.152),(-.775,2.47,-.152),.075,(.681,.332,.247),n=8)
anchor("Flue",(-.775,2.47,-.152))
finish("Chimney")

# Dog roses curl up the porch returns. Folded leaves face both sides of the lane.
for x, height, drift in [(-.783,1.05,.04),(.105,1.035,.146),(.782,.946,-.038)]:
    def cane(t):
        return Vector((x+drift*t+.03*sin(9*t),.044+t*height,.598+.055*sin(6*t)))
    for i in range(10):
        rod(cane(i/10),cane((i+1)/10),.011,(.37,.371,.16),.008,n=3)
    for i in range(44):
        t = rand(.06,1)
        origin = cane(t)
        axis = Vector((rand(.042,.094)*(-1 if i%2 else 1),rand(-.042,.105),rand(.015,.095)))
        mid = origin+.5*axis
        wing = Vector((-.24*axis.y,.24*axis.x,.022))
        face([origin, mid+wing, origin+axis, mid-wing],"lime",(rand(.39,.61),rand(.5,.66),.248))
        if i % 4 == 0:
            bud = mid+Vector((0,0,.034))
            for k in range(5):
                a = k*pi*.4
                petal = Vector((cos(a),sin(a),.48))*.036
                w = Vector((-sin(a),cos(a),.14))*.014
                face([bud,bud+petal*.59+w,bud+petal,bud+petal*.59-w],"lime",
                     (1,rand(.46,.83),rand(.48,.68)))
            rod(bud,bud+Vector((0,0,.012)),.008,brass,n=3)
finish("Dog roses")

# Broken mortar, kept mostly at the corners so large wall planes stay quiet.
for sign in (-1,1):
    for x in (-.744,-.326,.16,.72):
        for k in range(8):
            y = .26+k*.123+rand(-.018,.018)
            a = x+rand(-.076,.025)
            b = a+rand(.044,.129)
            nib((a,y,.521*sign),(b,y+.005,.521*sign),(0,0,sign),.006,(.663,.54,.413))
            if k%3 == 0:
                # Small areas of lime have worn away beside the openings.
                dz = sign*.520
                face([(a,y,dz), (b,y,dz), (b-.009,y+.043,dz), (a-.018,y+.052,dz)],
                     "lime", (.90,.806,.68))
                nib((b,y+.005,.521*sign),(b-.01,y+.049,.521*sign),(0,0,sign),.004,(.68,.595,.483))
finish("Masonry marks")

# Bake contact shadows at the source vertices. Lit panes and pen strokes
# bypass this wash. All parts share local coordinates and a single atlas.
vertices, polys = [], []
for part in parts:
    mesh = part.data
    polys.extend([tuple(i+len(vertices) for i in f.vertices) for f in mesh.polygons])
    vertices.extend([v.co.copy() for v in mesh.vertices])
tree = BVHTree.FromPolygons(vertices, polys)
rays = [Vector((cos(i*2.4)*(1-h*h)**.5,sin(i*2.4)*(1-h*h)**.5,h))
        for i in range(24) for h in [(i+.5)/12-1]]
for part in parts:
    mesh = part.data
    pigment = mesh.color_attributes["Pigment"]
    for f in mesh.polygons:
        if f.material_index != 0:
            continue
        n = f.normal.copy()
        if part.name == "Bound thatch" and n.z < 0:
            n.negate()
        for idx in f.loop_indices:
            point = mesh.vertices[mesh.loops[idx].vertex_index].co + n*.004
            hits = 0
            for ray in rays:
                weight = ray.dot(n)
                if weight <= 0:
                    continue
                d = tree.ray_cast(point,ray,.235)[3]
                if d is not None:
                    hits += weight*(1-d/.235)
            shade = min(.46,hits*.082)
            r,g,b,_ = pigment.data[idx].color
            pigment.data[idx].color = (r*(1-shade),g*(1-shade),b*(1-.7*shade),1)

# Optional fully editable file with packed pigments for artist revisions.
if "--" in sys.argv:
    image.pack()
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--")+1])
for part in parts:
    part.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
hall = bpy.context.object
hall.name = "BellHall"
hall.data.calc_loop_triangles()
print("Hall triangles:",len(hall.data.loop_triangles))
assert len(hall.data.loop_triangles) < 9000
bpy.ops.export_scene.gltf(filepath=str(OUTPUT),export_format="GLB",
                          export_vertex_color="ACTIVE",export_image_format="JPEG",export_jpeg_quality=92)
