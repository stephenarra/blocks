"""Run Blender -b --factory-startup -P scripts/blender/build_porch.py.
Coordinates are game units (right, up, towards the lane)."""
import bpy
from math import sin, cos, pi, exp
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from pathlib import Path
from random import Random

root = Path(__file__).resolve().parents[2]
out = root / "apps/web/public/models/village/hero/cottage.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
atlas = bpy.data.images.load(str(Path(__file__).with_name("porch-atlas.png")))
def xyz(p):
    x,y,z = p
    return Vector((x,-z,y))

def paint(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tree = m.node_tree
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = atlas
    tree.links.new(tex.outputs[0], tree.nodes.get('Principled BSDF').inputs[0])
    return m

surface, glass, straw = paint("Wash"), paint("LitGlass"), paint("Thatch")
# Work in separate editable parts, join only for the runtime export.
def finish(obj, tile, tint, bevel=0, custom=None):
    mesh = obj.data
    obj.data.materials.append({'glass':glass, 'straw':straw}.get(tile, surface))
    uv = mesh.uv_layers.active or mesh.uv_layers.new()
    color = mesh.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="CORNER")
    size = None if custom else Vector(tuple(max(v.co[i] for v in mesh.vertices)-min(v.co[i] for v in mesh.vertices) for i in range(3)))
    for face in mesh.polygons:
        for i in face.loop_indices:
            k = mesh.loops[i].vertex_index
            if custom:
                u,v = custom[k]
            else:
                x,y,z = mesh.vertices[k].co
                u,v = (x if abs(face.normal.y) > .6 else y),z
                if abs(face.normal.z) > .6:
                    u,v = x,y
                u,v = .5+u/max(size.x if abs(face.normal.y)>.6 or abs(face.normal.z)>.6 else size.y,.001),.5+v/max(size.z if abs(face.normal.z)<.6 else size.y,.001)
                if tile == 'wood':
                    u = .41+.26*sin(obj.location.x*41+obj.location.y*17)+.13*u
            a,b = {'straw':(0,1),'lime':(1,1),'wood':(0,0),'stone':(1,0),'glass':(1,1)}[tile]
            uv.data[i].uv = (.5*a+.025+.45*u, .5*b+.025+.45*v)
            color.data[i].color_srgb = (*tint,1)
    if bevel:
        mod = obj.modifiers.new("Worn edges","BEVEL")
        mod.width, mod.segments = bevel, 1 if bevel < .009 else 3
        mod.harden_normals = True
    return obj

cream=(1,1,1)
oak=(.81,.78,.76)
ink=(.30,.27,.25)
def box(name,p,d,tile='wood',tint=oak,b=.004):
    bpy.ops.mesh.primitive_cube_add(size=1,location=xyz(p))
    obj=bpy.context.object
    obj.name=name
    obj.dimensions=(d[0],d[2],d[1])
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if name in ("Tread", "Landing", "Sill"):
        for vert in obj.data.vertices:
            vert.co.z += rand(-.004,.004)
            vert.co.y += rand(-.008,.008)
    finish(obj,tile,tint,b)
    # Provide interior samples for the baked shadow of the eave and windows.
    if name in ("Limewash", "Return", "Side wall", "Landing", "Tread", "Sage"):
        grid = obj.modifiers.new("Wash samples","SUBSURF")
        grid.subdivision_type = "SIMPLE"
        grid.levels = grid.render_levels = {
            "Sage": 1, "Landing": 2, "Tread": 1,
        }.get(name, 3)
    return obj

def beam(a,b,w,tint=oak):
    p,q=Vector(a),Vector(b)
    obj=box("Timber",(p+q)/2,(w,(p-q).length,w),'wood',tint,w*.13)
    if w >= .03:
        # Hewn edges stay seated at the joint but taper toward one end.
        for vert in obj.data.vertices:
            vert.co.x *= 1 + .09*sin(37*p.x + 23*p.y + 5*vert.co.z)
            vert.co.y *= 1 + .08*sin(23*q.x + 13*vert.co.z)
    if w >= .017:
        obj.name = "Standing oak" if abs(p.y-q.y) > abs(p.x-q.x)+abs(p.z-q.z) else "Cross rail"
    obj.rotation_euler=xyz(q-p).to_track_quat('Z','Y').to_euler()

def anchor(name,p):
    obj=bpy.data.objects.new(name,None)
    scene.collection.objects.link(obj)
    obj.location=xyz(p)

def roof(name,point,n,m,thickness):
    verts,faces,uvs=[],[],[]
    for j in range(m+1):
        for i in range(n+1):
            u,v=i/n,j/m
            verts.append(xyz(point(u,v)))
            # Break up parallel stalks and follow the sweep of the eave.
            t=abs(2*v-1)
            uvs.append((u+.012*sin(18*u+4*v)*t+.009*sin(32*u-2*v),1-t))
            k=len(verts)-1
            if i and j:
                faces.append((k-n-2,k-n-1,k,k-1))
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    for f in mesh.polygons:
        f.use_smooth=True
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    finish(obj,'straw',(.86,.88,.92),custom=uvs)
    # A darker cut edge under a sunlit roll, painted into the outer course.
    for loop in mesh.loops:
        u,v=uvs[loop.vertex_index]
        edge=exp(-v*14)
        tint=.92+.05*sin(18*u+v*4)-.25*edge
        mesh.color_attributes["Pigment"].data[loop.index].color_srgb=(tint,tint,tint,1)
    obj.modifiers.new('Deep soffit','SOLIDIFY').thickness=thickness
    edge=obj.modifiers.new('Rolled lip','BEVEL')
    edge.width,edge.segments=thickness*.44,3

def shingles(point, columns, rows, depth):
    """Lay split shakes on the same curved roof as the backing boards.
    The reveal, grain and patina follow the slope even around a window brow.
    """
    rng = Random(510 + columns)
    verts, faces, uv, colors = [], [], [], []
    def vertex(u,t,h,tint):
        v = .5 + side*t*.5
        p = Vector(point(u,v))
        along = Vector(point(u+.001,v))-Vector(point(u-.001,v))
        across = Vector(point(u,v+.001))-Vector(point(u,v-.001))
        normal = along.cross(across).normalized()
        verts.append(xyz(p + normal*h))
        uv.append((u,1-t))
        colors.append(tint)
        return len(verts)-1

    def panel(a,b,c,d):
        faces.append((a,b,c,d) if side==1 else (d,c,b,a))

    for side in (-1,1):
        for row in range(rows):
            # Start alternate courses with a half shake. Share boundaries
            # so varying the widths never leaves daylight through a joint.
            edges = [0] + [(i-.5*(row%2)+rng.uniform(-.13,.13))/columns
                           for i in range(1,columns+row%2)] + [1]
            for left,right in zip(edges,edges[1:]):
                top = max(0,(row-.22)/rows)
                toe = (row+1+rng.uniform(-.105,.105))/rows
                lean = rng.uniform(-.09,.09)/rows
                lift = rng.uniform(.83,1.17)*depth
                value = rng.uniform(.78,1.02)
                hue = rng.uniform(-.065,.06)
                color = (value, value*(.93+hue*.5), value*(.88+hue))
                last = None
                if row in (3,4) and .25 < left < .34 and columns > 10:
                    color = (1.13,1.06,.99)
                profile = [(0,.14),(.13,.024),(.56,0),(.9,.028),(1,.12)]
                # A few cedar ends have split with the grain or lost a corner.
                damage = rng.random()
                if damage < .125:
                    profile[2:3] = [(.39,0),(.45,.27),(.49,.015)]
                elif damage < .24:
                    profile[:2] = [(0,.36),(.24,.055)]
                for f,cut in profile:
                    u = left+(right-left)*f
                    t = toe + lean*f-cut/rows
                    # Light-catching bevel followed by a dark cut end.
                    strip = []
                    for y,h,k in [(top,.003,.92),((top+t)*.5,lift*.58,.99),
                                  (t-.02/rows,lift,1.04),(t,lift*.79,.80),
                                  (t,lift*.09,.43)]:
                        strip.append(vertex(u,y,h,tuple(c*k for c in color)))
                    if last:
                        for i in range(4):
                            panel(last[i],strip[i],strip[i+1],last[i+1])
                    # Close the exposed sides of lifted shakes against the deck.
                    if f in (0,1):
                        bottom = vertex(u,(top+t)*.5,0,tuple(c*.55 for c in color))
                        rim = strip+[bottom]
                        if f==1:
                            rim.reverse()
                        faces.append(tuple(rim if side==1 else rim[::-1]))
                    last = strip
    mesh=bpy.data.meshes.new("Split cedar")
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj=bpy.data.objects.new("Shakes",mesh)
    scene.collection.objects.link(obj)
    for face in mesh.polygons:
        face.use_smooth = len(face.vertices)==4
    finish(obj,'straw',cream,custom=uv)
    pigment=mesh.color_attributes["Pigment"]
    for loop in mesh.loops:
        pigment.data[loop.index].color_srgb=(*colors[loop.vertex_index],1)

door=.425
def main(u,v):
    x=2.06*(u-.5)
    z=(.76+.019*sin(6*x)+.012*cos(10*x))*(1-2*v)
    t=abs(2*v-1)
    brow=.125*exp(-((x+.46)/.29)**2)+.16*exp(-((x-door)/.235)**2)
    return (x,1.36-.58*t**1.45+.018*sin(5*x)-.032*sin(pi*u)**2*(1-t)+t**3*(brow+.011*sin(17*x)+.004*sin(41*x)),z)
roof("Thatch",main,52,26,.053)
shingles(main,17,8,.021)
# Recess the fascia under the shingles and follow the wave of the eaves.
for side in (-1,1):
    def fascia(u):
        x,y,z=main(u,.5+side*.486)
        return (x,y-.058,z)
    for i in range(36):
        beam(fascia(i/36),fascia((i+1)/36),.036,(.67,.61,.56))
# Side returns fill the gables up to the sloping soffit.
# Split the walls around the openings to recess the glass.
for sign, center in ((1,-.463),(-1,-.396)):
    for left,right in ((-.9,center-.167),(center+.167,.9)):
        box("Limewash",((left+right)/2,.45,sign*.498),(right-left,.90,.104),'lime',cream,0)
    for bottom,top in ((0,.31),(.656,.90)):
        box("Return",(center,(top+bottom)/2,sign*.498),(.334,top-bottom,.104),'lime',cream,0)
    box("Side wall",(sign*.85,.381,0),(.1,.762,.894),'lime',cream,0)
for side in (-1,1):
    verts,faces,uvs=[],[],[]
    for i in range(33):
        z=.55*(1-i/16)
        for y in (.75,1.315-.58*abs(z/.76)**1.45):
            verts.append(xyz((side*.899,y,z)))
            uvs.append((i/32,(y-.75)/.55))
        k=2*i
        if i:
            faces.append((k-2,k,k+1,k-1)[::side])
    mesh=bpy.data.meshes.new("Gable return")
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj=bpy.data.objects.new("Gable return",mesh)
    scene.collection.objects.link(obj)
    finish(obj,'lime',cream,custom=uvs)
# Stone, foliage and scuffs share a mesh, the existing wash atlas and AO bake.
# Keep the seed independent of the rest of the cottage.
rng = Random(1729)
rand = rng.uniform
verts, faces, coords, pigments = [], [], [], []
point_ids = {}

def patch(points, tint, shade=None):
    # Reuse corners so a leaf or a stone has continuous baked shading.
    indices = []
    for i, p in enumerate(points):
        if p not in point_ids:
            point_ids[p] = len(verts)
            verts.append(xyz(p))
            coords.append((.5+.38*sin(18*p[0]+9*p[2]), .5+.39*sin(26*p[1]+4*p[0])))
        indices.append(point_ids[p])
        pigments.append(tuple(c*(shade[i] if shade else 1) for c in tint))

    faces.append(indices)

def rubble(side, facing, extent, depth):
    # Each course shares the undulating seam of the one below. Corners
    # alternate between long and short returns as in a bonded wall.
    def seam(row, t):
        return (-.005,.069,.139,.211)[row]+.008*sin(11*t+row)+.005*sin(23*t+row)
    def point(t, h, d):
        return (t*side,h,d*side) if facing else (d*side,h,-t*side)
    for row in range(3):
        end=extent+(.034 if facing == (row%2==0) else -.001)
        left=-end
        while left<end:
            right=min(end,left+rand(.084,.206))
            if end-right<.068:
                right=end
            tint=rng.choice([(.72,.71,.73),(.69,.68,.64),(.81,.78,.71),
                             (.64,.66,.68),(.74,.68,.61),(.84,.82,.79)])
            width=right-left
            proud=depth+rand(.021,.049)
            # Broken corners, occasional chip and a worn, inset rim.
            outline=[(.02,.22), (rand(.08,.26),.02), (.85,.04),(.99,.17),
                     (.98,.79), (rand(.75,.93),.97),(.22,.99),(.01,.81)]
            if rng.random()<.32:
                outline[6:6]=[(.62,.99),(.53,.79),(.44,.96)]
            rings=[[],[],[]]
            for u,v in outline:
                t=left+width*u
                h=seam(row,t)*(1-v)+seam(row+1,t)*v+rand(-.003,.003)
                rings[0].append(point(t,h,depth-.004))
                rings[1].append(point(t,h,proud-.009+rand(-.003,.003)))
                rings[2].append(point(t+(.5-u)*.014,h+(.5-v)*.015,proud+rand(-.004,.004)))
            for a,b in zip(rings,rings[1:]):
                for k in range(len(a)):
                    patch([a[k-1],a[k],b[k],b[k-1]],tint,[.8,.8,1,1])
            # Sample a single mineral wash inside the fieldstone quadrant.
            # Map by face coordinates to avoid stretching the whole atlas row.
            patch(rings[2],tuple(min(1,c*1.16) for c in tint))
            for idx,(u,v) in zip(faces[-1],outline):
                coords[idx]=(.055+u*.20+.026*sin(31*left),.694+.22*v)
            left=right

for side in (-1,1):
    rubble(side,True,.90,.55)
    rubble(side,False,.55,.90)
    box("Bedding",(0,.09,side*.55),(1.81,.211,.012),'lime',(.47,.46,.42),0)
    box("Bedding",(side*.9,.09,0),(.012,.211,1.1),'lime',(.47,.46,.42),0)

stone_faces=len(faces)

def moss(x,y,z,r):
    # Overlapping scallops gathering in the damp, shaded joints.
    for j in range(7):
        a=x+rand(-r,r)
        b=y+rand(-.009,.009)
        w=rand(.008,.024)
        c=rng.choice([(.42,.49,.24),(.52,.58,.29),(.59,.61,.3)])
        ring=[(a+w*cos(i*pi/3),b+w*.58*sin(i*pi/3),z-.011) for i in range(6)]
        for i in range(6):
            patch([ring[i-1],ring[i],(a,b,z+.005)],c,[.76,.8,1.05])

for x,y in [(-.85,.134),(-.73,.2),(-.57,.07),(-.24,.13),(.079,.066),(.79,.135),(.87,.21)]:
    moss(x,y,.599,.059)

def ivy_leaf(x,y,z,length,angle):
    def leaf(u,v,bend=0):
        return (x+length*(u*cos(angle)+v*sin(angle)),
                y+length*(u*sin(angle)-v*cos(angle)),z+length*(bend+.14*v))
    outline=[(0,0),(-.41,-.12),(-.38,.2),(-.62,.44),(-.23,.48),
             (0,1),(.23,.48),(.62,.44),(.38,.2),(.41,-.12)]
    points=[leaf(u,v,rand(-.045,.05)) for u,v in outline]
    mid=leaf(0,.31,.15)
    color=rng.choice([(.31,.47,.26),(.47,.61,.29),(.36,.55,.33),
                      (.54,.65,.31),(.29,.43,.29)])
    for i in range(len(points)):
        patch([points[i-1],points[i],mid],color,[.88,.88,1.12])
    patch([leaf(-.028,.30,.16),leaf(.028,.30,.16),leaf(0,.95,.019)],(.72,.75,.42))

def runner(path, size):
    for i, (p,q) in enumerate(zip(path,path[1:])):
        x,y,z=p
        dx,dy,dz=q
        w=.0045*(1-.5*i/len(path))
        # Two crossing strokes keep even a horizontal stem legible.
        for a,b in [(w,0),(0,w)]:
            patch([(x-a,y-b,z),(dx-a,dy-b,dz),(dx+a,dy+b,dz),(x+a,y+b,z)],(.32,.31,.16))
        count=max(2,int((Vector(q)-Vector(p)).length/.024))
        for k in range(count):
            t=(k+rand(.18,.82))/count
            offset=(-1 if k%2 else 1)*rand(.30,1.55)
            ivy_leaf(x+t*(dx-x),y+t*(dy-y),z+t*(dz-z)+rand(.002,.018),
                     size*rand(.58,1.18)*(1-.38*i/len(path)),offset)

runner([(-.86,.05,.61),(-.79,.21,.608),(-.82,.35,.569),(-.747,.53,.565),
        (-.76,.684,.567),(-.63,.746,.57),(-.48,.757,.57),(-.39,.725,.569)],.073)
runner([(-.8,.34,.569),(-.693,.302,.57),(-.62,.27,.601),(-.49,.23,.607)],.058)
runner([(-.76,.673,.566),(-.865,.715,.569),(-.887,.59,.571)],.066)
runner([(.88,.07,.61),(.81,.236,.61),(.84,.35,.566),(.8,.48,.565)],.058)
runner([(.81,.235,.61),(.74,.201,.606),(.666,.22,.61)],.049)

# The runtime draws the plaster fissures independently for each home.
# Give the remaining baked wood and brick details their own stream.
rng.seed(907)
# Thin exposed wood below the door handle.
for i in range(23):
    x=rng.choice([.322,.365,.407,.453,.492,.533])+rand(-.012,.012)
    y=rand(.171,.253) if i<17 else rand(.366,.422)
    patch([(x,y,.5945),(x+rand(.002,.008),y+.004,.5945),(x+.002,y+rand(.009,.048),.5945)],(.76,.66,.46))

mesh=bpy.data.meshes.new("Weathering")
mesh.from_pydata(verts,[],faces)
mesh.update()
obj=bpy.data.objects.new("Weathering",mesh)
scene.collection.objects.link(obj)
finish(obj,'lime',cream,custom=coords)
# The atlas stores lime above stone with equal half-height tiles.
for face in list(mesh.polygons)[:stone_faces]:
    for i in face.loop_indices:
        mesh.uv_layers.active.data[i].uv.y -= .5
for face in list(mesh.polygons)[stone_faces:]:
    face.use_smooth=True
for i,c in enumerate(pigments):
    mesh.color_attributes["Pigment"].data[i].color_srgb=(*c,1)

# Overlapping ridge caps settle with the rafters. The small rise at the
# leading edge leaves a crescent of shadow on the neighbouring cap.
for i in range(14):
    def cap(u,v):
        along=(i+1.07*u)/14
        x,y,z=main(along,.5)
        return (x,y+.019+.013*u+.007*sin(i*2.7)-.048*(2*v-1)**2,.096*(1-2*v))
    roof("Ridge cap",cap,2,8,.016)

def porch(u,v):
    return (door+.355*(2*v-1),1.177-.302*abs(2*v-1)**1.32+.026*u-.025*sin(pi*u),.28+.65*u)
roof("Porch",porch,18,36,.041)
shingles(porch,6,4,.016)
for s in (-1,1):
    x=door+s*.258
    for course in range(3):
        shift=.004*sin(9*course+s)
        block=box("Pier",(x+shift,.039+.078*course,.842+shift),
                  (.122-.009*course,.076,.122-.007*course),'stone',
                  (.81+shift*15,.81+shift*12,.78+shift*7),.009)
        block.rotation_euler.z=shift*12
    beam((x,.216,.842),(x,.889,.842),.054)
    beam((x,.875,.842),(x,.875,.538),.052)
    # Curved corner brackets and dark pegs set into the post.
    def bracket(t):
        return (x-s*.16*(1-cos(t)),.66+.219*sin(t),.842)
    for k in range(6):
        beam(bracket(k*pi/12),bracket((k+1)*pi/12),.034)
    for y in (.704,.869):
        box("Peg",(x,y,.871),(.012,.012,.007),'wood',ink,.002)
    beam((door,.1+1.002,.883),(door+s*.332,.828,.883),.045)
beam((door-.268,.879,.848),(door+.268,.879,.848),.044)
beam((door,.88,.843),(door,1.092,.843),.04)
box("Landing",(door,.081,.72),(.55,.162,.36),'lime',(.75,.76,.8),.014)
box("Tread",(door,.045,.949),(.477,.09,.142),'lime',(.85,.86,.89),.014)
box("Door reveal",(door,.452,.56),(.344,.59,.038),'wood',ink)
for i in range(7):
    box("Sage",(door+(i-3)*.042,.444,.582),(.041,.55,.024),'lime',(.49,.62,.49),.002)
for s in (-1,1):
    beam((door+s*.164,.165,.598),(door+s*.164,.738,.598),.03)
beam((door-.18,.739,.598),(door+.18,.739,.598),.034)
# Tapered, hand-forged strap hinges and the heads of the fixing nails.
for y in (.255,.635):
    strap=box("Hinge",(door-.085,y,.6),(.131,.021,.009),'lime',(.27,.23,.2),.002)
    for vert in strap.data.vertices:
        if vert.co.x>0:
            vert.co.z*=.53
    for offset in (-.138,-.091,-.039):
        box("Stud",(door+offset,y,.606),(.009,.009,.004),'lime',(.64,.47,.31),.001)
# A ring pull and a dark escutcheon.
box("Escutcheon",(door,.542,.601),(.031,.044,.012),'wood',ink)
bpy.ops.mesh.primitive_torus_add(major_radius=.023,minor_radius=.004,major_segments=20,minor_segments=5,location=xyz((door,.517,.612)),rotation=(pi/2,0,0))
finish(bpy.context.object,'lime',(.69,.48,.17))
box("Latch",(door+.102,.405,.608),(.026,.03,.024),'lime',(.8,.55,.21),.01)
anchor("Threshold",(door,.162,.85))
anchor("Lamp",(door,.769,.852))
beam((door,.884,.852),(door,.808,.852),.009,ink)
box("Light",(door,.765,.852),(.061,.083,.061),'glass',(1,.86,.53))
for y in (.72,.81):
    box("Brass",(door,y,.852),(.086,.015,.086),'wood',ink)
for s in (-1,1):
    beam((door+s*.032,.72,.884),(door+s*.032,.81,.884),.007,ink)

def window(x,z,s):
    anchor("WindowFront" if s>0 else "WindowBack",(x,.488,z))
    box("Reveal",(x,.488,z-s*.06),(.359,.392,.039),'wood',ink)
    box("Panes",(x,.488,z-s*.037),(.296,.326,.004),'glass',(.68,.79,.86))
    for dx in (-.156,0,.156):
        beam((x+dx,.316,z-s*.02),(x+dx,.66,z-s*.02),.017 if dx else .012)
    for i in range(4):
        beam((x-.158,.32+i*.112,z-s*.02),(x+.158,.32+i*.112,z-s*.02),.013)
    for dx in (-.17,.17):
        beam((x+dx,.3,z),(x+dx,.681,z),.038,(.96,.96,1))
    beam((x-.192,.674,z),(x+.192,.674,z),.04,(.96,.96,1))
    box("Sill",(x,.288,z+s*.043),(.405,.035,.104),'wood',(.95,.96,1))
window(-.463,.553,1)
window(-.396,-.553,-1)
# Seat and slatted back.
anchor("Seat",(-.064,.19,.652))
box("Seat boards",(-.064,.173,.657),(.35,.03,.142))
for x in (-.213,.085):
    for z in (.609,.707):
        beam((x,.01,z),(x,.26 if z>.65 else .36,z),.024)
    beam((x,.26,.59),(x,.26,.733),.023)
for i in range(8):
    x=-.185+i*.035
    beam((x,.181,.61),(x,.34,.591),.014)
beam((-.231,.351,.591),(.103,.351,.591),.03)
# Cloth stays in the same Wash draw as the woodwork. The weave follows each
# fold and narrow woven bands use vertex pigment, without another texture.
def cloth(name, surface_point, width, height, base, stripe):
    points, faces, texcoords = [], [], []
    for row in range(height+1):
        for col in range(width+1):
            u,v = col/width,row/height
            points.append(xyz(surface_point(u,v)))
            texcoords.append((.1+.8*u,.1+.8*v))
            k=len(points)-1
            if row and col:
                faces.append((k-width-2,k-1,k,k-width-1))
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(points,[],faces)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    finish(obj,'lime',base,custom=texcoords)
    pigment=mesh.color_attributes["Pigment"]
    for face in mesh.polygons:
        face.use_smooth=True
        j,i=divmod(face.index,width)
        band=i in (1,width-2) or j in (height-3,height-1)
        for idx in face.loop_indices:
            u,v=texcoords[mesh.loops[idx].vertex_index]
            shade=.88+.12*cos(7*pi*u)
            pigment.data[idx].color_srgb=(*(shade*c for c in (stripe if band else base)),1)

for sign in (-1,1):
    def curtain(u,v):
        gather=exp(-((v-.64)/.21)**2)
        width=.082-.047*gather-.022*v
        return (-.463+sign*(.149-u*width),.646-.319*v+.006*cos(5*pi*u)*v,
                .521+.0018*sin(5*pi*u))
    cloth("Gathered linen",curtain,12,12,(.78,.29,.2),(.99,.79,.53))

# Follow the seat over the front edge, leaving the hem just above the lane.
def throw(u,v):
    path=[(.6,.359),(.61,.355),(.622,.305),(.63,.244),(.645,.201),
          (.684,.201),(.718,.201),(.741,.193),(.748,.154),(.749,.13),
          (.751,.104),(.756,.093),(.759,.083),(.762,.067)]
    z,y=path[round(v*(len(path)-1))]
    ripple=.006*sin(6*pi*u+.9*v)
    return (-.192+.143*u+.009*sin(v*5),y+ripple,z+ripple)
cloth("Wool throw",throw,14,13,(.74,.31,.21),(.98,.91,.73))

# A real terracotta pot and a loose spray of primroses on the landing.
px,pz=.612,.733
for y,r1,r2,h in ((.206,.044,.062,.092),(.251,.066,.066,.016)):
    bpy.ops.mesh.primitive_cone_add(vertices=28,radius1=r1,radius2=r2,depth=h,location=xyz((px,y,pz)))
    finish(bpy.context.object,'lime',(.76,.42,.28),.003)
def petal(p,scale,angle,tint):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8,ring_count=4,location=xyz(p))
    o=bpy.context.object
    o.scale=scale
    o.rotation_euler=(0,-.36,angle)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    finish(o,'lime',tint)
    for face in o.data.polygons:
        face.use_smooth=True
for k in range(13):
    a=k*2.4
    petal((px+.04*cos(a),.26+.014*sin(k*4),pz-.04*sin(a)),(.056,.018,.007),a,(.43+.09*sin(k),.57,.28))
for k in range(6):
    a=2.4*k
    x,y,z=px+.054*cos(a),.308+.026*sin(k*9),pz+.041*sin(a)
    beam((px,.249,pz),(x,y,z),.004,(.5,.62,.29))
    for i in range(5):
        t=2*pi*i/5
        petal((x+.012*cos(t),y+.009*sin(t),z-.008*sin(t)),(.011,.008,.007),t,cream)
    petal((x,y+.004,z+.005),(.008,.008,.008),0,(1,.68,.1))
# Staggered chimney courses, cap and pot.
box("Mortar",(-.91,.847,.032),(.166,1.694,.189),'lime',(.76,.69,.64))
for i in range(30):
    for s in (-1,1):
        p=(-.91+s*.044 if i%2 else -.91,.211+.05*i,.032 if i%2 else .032+s*.05)
        brick=box("Brick",p,(.086,.047,.2) if i%2 else (.176,.047,.098),'lime',(.66+.045*sin(i+2*s),.43+.054*cos(i+s),.34+.033*sin(i)),rand(.002,.006))
        brick.location += Vector((rand(-.004,.004),rand(-.004,.004),rand(-.002,.002)))
        brick.rotation_euler=(rand(-.028,.028),rand(-.044,.044),rand(-.048,.048))
        if rng.random()<.33:
            corner=rng.choice(list(brick.data.vertices))
            corner.co *= .92
box("Cap",(-.91,1.715,.032),(.215,.056,.242),'lime',(.64,.38,.29))
for y,r,h in [(1.79,.062,.109),(1.84,.073,.026)]:
    bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=r,depth=h,location=xyz((-.91,y,.032)))
    finish(bpy.context.object,'lime',(.72,.42,.27),.005)
anchor("Flue",(-.91,1.858,.032))

bpy.ops.object.select_all(action='DESELECT')
for obj in scene.objects:
    if obj.type=='MESH':
        obj.select_set(True)
bpy.context.view_layer.objects.active=next(iter(bpy.context.selected_objects))
bpy.ops.object.convert(target='MESH')
# Tag surfaces before joining them. One scalar per vertex lets the runtime
# vary painted finishes without splitting the Wash material into more draws.
roles = {"Limewash": 1, "Return": 1, "Side wall": 1, "Gable return": 1,
         "Sage": 2, "Gathered linen": 3, "Wool throw": 4, "Brick": 5,
         "Standing oak": 6, "Cross rail": 7, "Sill": 7, "Seat boards": 7,
         "Tread": 8, "Landing": 8, "Pier": 9}
for part in bpy.context.selected_objects:
    role = roles.get(part.name.split(".")[0])
    if part.name=="Weathering":
        attr=part.data.attributes.new("_PATINA","FLOAT","POINT")
        for face in list(part.data.polygons)[:stone_faces]:
            for idx in face.vertices:
                attr.data[idx].value=9
    if role:
        attr = part.data.attributes.new("_PATINA", "FLOAT", "POINT")
        attr.data.foreach_set("value", [role] * len(part.data.vertices))
bpy.ops.object.join()
obj=bpy.context.object
obj.name='PorchCottage'
bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
# Bake occlusion into the existing pigments. Rays use model units so the
# result follows the cottage through placement and needs no runtime shadow map.
mesh=obj.data
# The center of the stone tread wears down under repeated foot traffic.
for vertex in mesh.vertices:
    p=vertex.co
    if -.0 < p.z < .17 and p.y < -.90 and abs(p.x-door)<.236:
        depression=exp(-((p.x-door)/.132)**2)
        p.z-=.014*depression*min(1,p.z/.08)
        p.y+=.011*depression
mesh.update()
tree=BVHTree.FromPolygons([v.co for v in mesh.vertices],[p.vertices[:] for p in mesh.polygons])
pigment=mesh.color_attributes["Pigment"]
normals=[v.normal.copy() for v in mesh.vertices]
cache={}
directions=[]
for i in range(64):
    h=(i+.5)/32-1
    r=(1-h*h)**.5
    directions.append(Vector((r*cos(i*2.4),r*sin(i*2.4),h)))
for face in mesh.polygons:
    if obj.material_slots[face.material_index].material == glass:
        continue
    for idx in face.loop_indices:
        v=mesh.vertices[mesh.loops[idx].vertex_index]
        if v.index not in cache:
            n=normals[v.index]
            origin=v.co+.003*n
            weight=occluded=0
            for d in directions:
                w=n.dot(d)
                if w<=0: continue
                weight+=w
                hit=tree.ray_cast(origin,d,.46)[3]
                if hit is not None:
                    occluded+=w*(1-hit/.46)**.65
            cache[v.index]=min(.88,occluded/max(.01,weight))
        a=cache[v.index]
        r,g,b,_=pigment.data[idx].color
        pigment.data[idx].color=(r*(1-.89*a),g*(1-.87*a),b*(1-.76*a),1)
# Simplify once offline after baking. Preserve disconnected material islands
# and the original local coordinates for all the procedural washes.
far=obj.copy()
far.data=obj.data.copy()
far.name="PorchDistance"
scene.collection.objects.link(far)
bpy.context.view_layer.objects.active=far
mod=far.modifiers.new("Distant silhouette","DECIMATE")
mod.ratio=.19
mod.use_collapse_triangulate=True
bpy.ops.object.modifier_apply(modifier=mod.name)
far.data.validate()
far.data.update()
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_attributes=True,export_vertex_color='ACTIVE',export_image_format='JPEG',export_jpeg_quality=90)
