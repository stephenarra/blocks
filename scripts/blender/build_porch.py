"""Run Blender -b --factory-startup -P scripts/blender/build_porch.py.
Coordinates are game units (right, up, towards the lane)."""
import bpy
import bmesh
from math import sin, cos, pi, exp, radians
from mathutils import Vector
from pathlib import Path
from random import Random

root = Path(__file__).resolve().parents[2]
out = root / "apps/web/public/models/village/hero/cottage.glb"
# The committed hero/cottage.glb packs 62,159 triangles (53,455 near / 8,704
# distant). Future exports target a leaner ceiling while keeping the painted
# silhouette and LOD split.
NEAR_TARGET_TRIS = 24000
FAR_TARGET_TRIS = 4000
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
atlas = bpy.data.images.load(str(root / "docs/art-direction/sheets/materials.png"))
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
def finish(obj, tile, tint, bevel=0, custom=None, segments=None):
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
        mod.width, mod.segments = bevel, (1 if bevel < .009 else 3) if segments is None else segments
        mod.harden_normals = True
    return obj

cream=(1,1,1)
oak=(.81,.78,.76)
ink=(.30,.27,.25)

def recalc_normals(mesh):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

def triangle_count(obj):
    return sum(len(poly.vertices) - 2 for poly in obj.data.polygons)

def decimate_to_budget(obj, budget):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active=obj
    tris = triangle_count(obj)
    for _ in range(6):
        if tris <= budget:
            break
        mod=obj.modifiers.new("Budget silhouette","DECIMATE")
        mod.ratio=max(0.0005,(budget-2)/float(max(tris,1)))
        mod.use_collapse_triangulate=True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.validate()
        obj.data.update()
        reduced=triangle_count(obj)
        if reduced>=tris:
            break
        tris=reduced
    return tris

def mesh_part(name, local, faces, center, tile, tint, bevel=0, segments=None, custom=None):
    # Local coordinates use the builder's game axes (right, up, towards lane).
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([xyz(v) for v in local], [], faces)
    mesh.update()
    recalc_normals(mesh)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.location = xyz(center)
    return finish(obj, tile, tint, bevel, custom=custom, segments=segments)

def box(name,p,d,tile='wood',tint=oak,b=.004,segments=None):
    bpy.ops.mesh.primitive_cube_add(size=1,location=xyz(p))
    obj=bpy.context.object
    obj.name=name
    obj.dimensions=(d[0],d[2],d[1])
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    finish(obj,tile,tint,b,segments=segments)
    # Keep the quiet wall tessellation around the openings; flat door boards
    # need no interior vertices now that vertex lighting is not baked.
    if name in ("Limewash", "Return", "Side wall"):
        grid = obj.modifiers.new("Wash samples","SUBSURF")
        grid.subdivision_type = "SIMPLE"
        grid.levels = grid.render_levels = 3
    return obj

def beam(a,b,w,tint=oak,bow=None,segments=None):
    p,q=Vector(a),Vector(b)
    L=(p-q).length
    if bow and any(abs(v) > 1e-7 for v in bow):
        # A load-bearing member can settle along a gentle bow while both
        # ends remain square to their joints. Bow is given in game axes.
        rot=xyz(q-p).to_track_quat('Z','Y')
        offset=rot.inverted() @ xyz(bow)
        rings=7
        half=w/2
        verts,faces=[],[]
        for j in range(rings):
            t=j/(rings-1)
            k=sin(pi*t)
            cx,cy=offset.x*k,offset.y*k
            z=(t-.5)*L
            for sx,sz in ((-1,-1),(1,-1),(1,1),(-1,1)):
                verts.append((cx+sx*half,cy+sz*half,z))
        for j in range(rings-1):
            a0,b0=j*4,(j+1)*4
            for i in range(4):
                faces.append((a0+i,a0+(i+1)%4,b0+(i+1)%4,b0+i))
        faces.append((3,2,1,0))
        faces.append(((rings-1)*4,(rings-1)*4+1,(rings-1)*4+2,(rings-1)*4+3))
        mesh=bpy.data.meshes.new("Timber")
        mesh.from_pydata(verts,[],faces)
        mesh.update()
        recalc_normals(mesh)
        obj=bpy.data.objects.new("Timber",mesh)
        scene.collection.objects.link(obj)
        obj.location=xyz((p+q)/2)
        obj.rotation_euler=rot.to_euler()
        finish(obj,'wood',tint,w*.13,segments=segments)
    else:
        obj=box("Timber",(p+q)/2,(w,L,w),'wood',tint,w*.13,segments=segments)
        obj.rotation_euler=xyz(q-p).to_track_quat('Z','Y').to_euler()
    if w >= .017:
        obj.name = "Standing oak" if abs(p.y-q.y) > abs(p.x-q.x)+abs(p.z-q.z) else "Cross rail"
    return obj

def rounded_outline(width, depth, inset, radii, arc):
    hx=max(width/2-inset,.002)
    hz=max(depth/2-inset,.002)
    corners=(
        ( 1, 1, radii[0], 0, pi/2),
        (-1, 1, radii[1], pi/2, pi),
        (-1,-1, radii[2], pi, 3*pi/2),
        ( 1,-1, radii[3], 3*pi/2, 2*pi),
    )
    points=[]
    for sx,sz,r0,a0,a1 in corners:
        r=max(min(r0-inset,hx,hz),.0015)
        cx,cz=sx*(hx-r),sz*(hz-r)
        for k in range(arc+1):
            a=a0+(a1-a0)*k/arc
            points.append((cx+r*cos(a),cz+r*sin(a)))
    return points

def worn_slab(name,p,d,tile,tint,bevel_top=.010,bevel_bottom=.005,
              radii=(.014,.012,.010,.013),wear=.003,wear_center=(0,0),
              arc=4,top_steps=2,inner_rings=2):
    # A hand-dressed slab: eased plan corners, rolled top nosing and a shallow
    # worn hollow in the top face. Its outer extents match the old box.
    width,height,depth=d
    top=height/2
    bottom=-height/2
    boundary=rounded_outline(width,depth,bevel_top,radii,arc)
    rings=[]
    def add_ring(pts,y):
        rings.append([(x,y,z) for x,z in pts])
    # Lower eased edge.
    add_ring(rounded_outline(width,depth,bevel_bottom,radii,arc),bottom)
    add_ring(rounded_outline(width,depth,0,radii,arc),bottom+bevel_bottom)
    # Vertical side up to the start of the rolled top nosing.
    add_ring(rounded_outline(width,depth,0,radii,arc),top-bevel_top)
    for k in range(1,top_steps+1):
        a=(pi/2)*k/top_steps
        inset=bevel_top*(1-cos(a))
        y=top-bevel_top+bevel_top*sin(a)
        add_ring(rounded_outline(width,depth,inset,radii,arc),y)
    center=None
    if wear > 1e-6 and inner_rings > 0:
        wx,wz=wear_center
        for k in range(1,inner_rings+1):
            s=k/(inner_rings+1)
            y=top-wear*(s*s*(3-2*s))
            rings.append([(wx+(x-wx)*(1-s),y,wz+(z-wz)*(1-s)) for x,z in boundary])
        center=(wx,top-wear,wz)
    n=len(rings[0])
    verts=[v for ring in rings for v in ring]
    faces=[]
    # Bottom cap.
    faces.append(tuple(reversed(range(n))))
    for j in range(len(rings)-1):
        a0,b0=j*n,(j+1)*n
        for i in range(n):
            faces.append((a0+i,a0+(i+1)%n,b0+(i+1)%n,b0+i))
    if center is not None:
        ci=len(verts)
        verts.append(center)
        last=(len(rings)-1)*n
        for i in range(n):
            faces.append((last+i,last+(i+1)%n,ci))
    else:
        faces.append(tuple(range((len(rings)-1)*n,len(rings)*n)))
    return mesh_part(name,verts,faces,p,tile,tint)

def swept_trim(name,points,w,tint,chamfer=.006):
    # Continuous hand-hewn fascia following the curved thatch cut edge.
    pts=[Vector(p) for p in points]
    h=w/2
    c=min(chamfer,h*.45)
    profile=[(h,-h+c),(h,h-c),(h-c,h),(-h+c,h),(-h,h-c),(-h,-h+c),(-h+c,-h),(h-c,-h)]
    verts,faces=[],[]
    for i,pt in enumerate(pts):
        if i==0: tangent=pts[1]-pts[0]
        elif i==len(pts)-1: tangent=pts[-1]-pts[-2]
        else: tangent=pts[i+1]-pts[i-1]
        tangent.normalize()
        side=tangent.cross(Vector((0,1,0)))
        if side.length < 1e-5:
            side=Vector((0,0,1))
        side.normalize()
        up=side.cross(tangent).normalized()
        for sx,sy in profile:
            p=pt+side*sx+up*sy
            verts.append(tuple(p))
    n=len(profile)
    for j in range(len(pts)-1):
        a0,b0=j*n,(j+1)*n
        for i in range(n):
            faces.append((a0+i,a0+(i+1)%n,b0+(i+1)%n,b0+i))
    faces.append(tuple(reversed(range(n))))
    faces.append(tuple(range((len(pts)-1)*n,len(pts)*n)))
    center=tuple(sum(p[i] for p in pts)/len(pts) for i in range(3))
    local=[(p[0]-center[0],p[1]-center[1],p[2]-center[2]) for p in verts]
    return mesh_part(name,local,faces,center,'wood',tint)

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
    finish(obj,'straw',(.95,.95,.93),custom=uvs)
    # Muted honey-ochre straw over a darker cut edge, painted into the outer course.
    for loop in mesh.loops:
        u,v=uvs[loop.vertex_index]
        edge=exp(-v*14)
        shade=.97+.03*sin(18*u+v*4)
        cut=min(1.0,edge*1.12)
        colour=tuple(shade*(1-cut)*c+cut*d for c,d in zip((.95,.95,.93),(.49,.40,.30)))
        mesh.color_attributes["Pigment"].data[loop.index].color_srgb=(*colour,1)
    obj.modifiers.new('Deep soffit','SOLIDIFY').thickness=thickness
    edge=obj.modifiers.new('Rolled lip','BEVEL')
    edge.width,edge.segments=thickness*.44,3

door=.425
def main(u,v):
    x=2.06*(u-.5)
    z=(.76+.019*sin(6*x)+.012*cos(10*x))*(1-2*v)
    t=abs(2*v-1)
    brow=.125*exp(-((x+.46)/.29)**2)+.16*exp(-((x-door)/.235)**2)
    return (x,1.36-.58*t**1.45+.018*sin(5*x)-.032*sin(pi*u)**2*(1-t)+t**3*(brow+.011*sin(17*x)+.004*sin(41*x)),z)
roof("Thatch",main,42,22,.088)
# Follow the cut edge with one continuous, chamfered oak fascia.
for side in (-1,1):
    def fascia(u):
        x,y,z=main(u,.5+side*.486)
        return (x,y-.056,z)
    swept_trim("Cross rail",[fascia(i/24) for i in range(25)],.036,(.67,.61,.56))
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
    # Each course shares the undulating seam of the one below. Larger stones
    # settle at the footing and smaller ones finish the top course.
    row_sizes=((.108,.205),(.090,.175),(.078,.150))
    def seam(row, t):
        return (-.005,.069,.139,.211)[row]+.008*sin(11*t+row)+.005*sin(23*t+row)
    def point(t, h, d):
        return (t*side,h,d*side) if facing else (d*side,h,-t*side)
    for row in range(3):
        end=extent+(.034 if facing == (row%2==0) else -.001)
        left=-end
        while left<end:
            lo,hi=row_sizes[row]
            right=min(end,left+rand(lo,hi))
            if end-right<.062:
                right=end
            tint=rng.choice([(.72,.71,.73),(.69,.68,.64),(.81,.78,.71),
                             (.64,.66,.68),(.74,.68,.61),(.84,.82,.79)])
            width=right-left
            proud=depth+rand(.021,.047)
            # Each stone is set on its own shallow tilt and projection; the
            # face stays planar rather than carrying per-vertex jitter.
            slope_u=rand(-.0045,.0045)
            slope_v=rand(-.0035,.0035)
            inset=rand(.010,.017)
            bl,br=rand(.07,.16),rand(.07,.16)
            tl,tr=rand(.07,.16),rand(.07,.16)
            outline=[
                (rand(.006,.026),rand(.15,.24)),
                (bl,rand(.012,.034)),
                (rand(.38,.46),rand(0,.010)),
                (1-br,rand(.012,.034)),
                (1-rand(.006,.026),rand(.17,.26)),
                (1-rand(.004,.022),rand(.73,.84)),
                (1-tr,rand(.966,.990)),
                (rand(.54,.62),1.0),
                (tl,rand(.966,.990)),
                (rand(.004,.024),rand(.72,.84)),
            ]
            if rng.random()<.22:
                # An occasional split stone has a wedge missing from its top bed.
                notch=[(.62,1.0),(.54,rand(.82,.90)),(.46,1.0)]
                outline[7:8]=notch
            rings=[[],[],[]]
            for u,v in outline:
                t=left+width*u
                h=seam(row,t)*(1-v)+seam(row+1,t)*v
                face_depth=proud+slope_u*(u-.5)+slope_v*(v-.5)
                rings[0].append(point(t,h,depth-.004))
                rings[1].append(point(t,h,face_depth-.010))
                rings[2].append(point(t+(.5-u)*inset,h+(.5-v)*(inset+.002),face_depth))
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

# One tied ridge runs through both roof slopes. The binding threads
# follow the straw instead of repeating a straight strip above the sag.
def roll(u,v):
    x,y,z=main(u,.5)
    return (x,y+.041+.007*cos(17*u)-.064*(2*v-1)**2,.122*(1-2*v))
roof("Ridge roll",roll,28,6,.023)
for side in (-1,1):
    for i in range(14):
        def knot(u,d):
            x,y,z=roll(u,.5+side*d)
            return (x,y+.009,z)
        beam(knot(i/14,.13),knot((i+1)/14,.39),.009,(.62,.46,.32))
        beam(knot(i/14,.39),knot((i+1)/14,.13),.009,(.71,.52,.37))

def porch(u,v):
    return (door+.355*(2*v-1),1.177-.302*abs(2*v-1)**1.32+.026*u-.025*sin(pi*u),.28+.65*u)
roof("Porch",porch,12,18,.059)
for s in (-1,1):
    x=door+s*.258
    for course in range(3):
        radii=((.017,.012,.010,.015),(.012,.017,.013,.010),(.010,.013,.016,.011))[course]
        worn_slab("Pier",(x,.039+.078*course,.842),
                  (.122-.009*course,.076,.122-.007*course),'stone',
                  (.81-.003*course,.81-.004*course,.78-.005*course),
                  bevel_top=.011,bevel_bottom=.005,radii=radii,wear=0,
                  arc=3,top_steps=2,inner_rings=0)
    beam((x,.216,.842),(x,.889,.842),.054,bow=(s*.0038,0,.0018),segments=2)
    beam((x,.875,.842),(x,.875,.538),.052,bow=(0,-.0045,0),segments=2)
    # Curved corner brackets and dark pegs set into the post.
    def bracket(t):
        return (x-s*.16*(1-cos(t)),.66+.219*sin(t),.842)
    for k in range(6):
        beam(bracket(k*pi/12),bracket((k+1)*pi/12),.034)
    for y in (.704,.869):
        box("Peg",(x,y,.871),(.012,.012,.007),'wood',ink,.002)
    beam((door,.1+1.002,.883),(door+s*.332,.828,.883),.045,
         bow=(0,-.0028,0),segments=2)
beam((door-.268,.879,.848),(door+.268,.879,.848),.044,
     bow=(0,.0036,0),segments=2)
beam((door,.88,.843),(door,1.092,.843),.04,bow=(.0026,0,0),segments=2)
worn_slab("Landing",(door,.081,.72),(.55,.162,.36),'lime',(.75,.76,.8),
          bevel_top=.015,bevel_bottom=.006,radii=(.030,.024,.014,.019),
          wear=.0022,wear_center=(0,.02),arc=5,top_steps=3,inner_rings=2)
worn_slab("Tread",(door,.045,.949),(.477,.09,.142),'lime',(.85,.86,.89),
          bevel_top=.017,bevel_bottom=.006,radii=(.024,.028,.012,.016),
          wear=.011,wear_center=(0,.008),arc=5,top_steps=3,inner_rings=2)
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
    worn_slab("Sill",(x,.288,z+s*.043),(.405,.035,.104),'wood',(.95,.96,1),
              bevel_top=.010,bevel_bottom=.004,radii=(.013,.011,.009,.012),
              wear=.003,wear_center=(0,.006),arc=3,top_steps=2,inner_rings=2)
window(-.463,.553,1)
window(-.396,-.553,-1)
# Seat and slatted back.
anchor("Seat",(-.064,.19,.652))
worn_slab("Seat boards",(-.064,.173,.657),(.35,.03,.142),'wood',oak,
          bevel_top=.009,bevel_bottom=.004,radii=(.012,.010,.008,.011),
          wear=.0025,wear_center=(0,.010),arc=3,top_steps=2,inner_rings=1)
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
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,location=xyz(p))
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
# Willow Brook plate. The lane chooses the door facing, so the first cottage
# seen past the arbor needs a lit room on the gable and on the brook side.
def casement(point, width, height, side=False):
    def panel(name,x,y,z,w,h,d,tile='wood',colour=oak,b=.003):
        box(name,point(x,y,z),(d,h,w) if side else (w,h,d),tile,colour,b)
    panel("Rebate",0,0,0,width+.064,height+.064,.036,'wood',ink)
    panel("Panes",0,0,.022,width,height,.01,'glass',cream,b=0)
    for i in (-1,0,1):
        thick,depth=(.025,.024) if i else (.015,.017)
        panel("Mullion",i*width/2,0,.035 if i else .031,
              thick,height+.04,depth)
        thick,depth=(.025,.024) if i else (.014,.017)
        panel("Rail",0,i*height/2,.036 if i else .032,
              width+.04,thick,depth)
    c=point(0,-height/2-.036,.042)
    worn_slab("Sill",c,(.103 if side else width+.12,.042,width+.12 if side else .103),
              'wood',oak,bevel_top=.009,bevel_bottom=.004,
              radii=(.014,.011,.010,.013),wear=.0025,wear_center=(0,.006),
              arc=3,top_steps=2,inner_rings=2)

def shutters(point, width, side=False, seed=0):
    gap=.003
    total=3*.047+2*gap
    for sign in (-1,1):
        x=sign*(width/2+.113)
        patterns=((.047,.049,.045),(.045,.050,.046))
        boards=patterns[(seed+(1 if sign>0 else 0))%2]
        cursor=-total/2
        for j,w in enumerate(boards):
            cx=cursor+w/2
            cursor+=w+gap
            k=j-1
            dims=(w,.398,.036)
            box("Shutter",point(x+cx,0,.014),dims[::-1] if side else dims,
                'lime',(.39+.04*k,.56+.035*k,.37),.003)
        for y in (-.126,.126):
            beam(point(x-.076,y,.039),point(x+.076,y,.039),.021,(.57,.56,.39))

casement(lambda u,v,d:(.92+d,.535+v,u),.406,.355,True)
shutters(lambda u,v,d:(.92+d,.535+v,u),.406,True,seed=1)
# The chimney runs up the other gable. Leave its brickwork exposed.
for sign,cx in ((-1,.117),(1,-.36)):
    shutters(lambda u,v,d:((-.463 if sign==1 else -.396)+u,.494+v,sign*(.561+d)),.33,seed=sign+2)
    # The dormer cheeks disappear into the slope. Shape the hood from the
    # same atlas as the main roof, with a swept kick at both corners.
    def hood(u,v):
        t=2*v-1
        return (cx+.315*t,1.427+.055*u-.273*abs(t)**1.37-.035*sin(pi*u),
                sign*(.108+.61*u))
    # Reverse the longitudinal parameter to preserve outward winding.
    roof("Eyebrow",lambda u,v:hood(u if sign==1 else 1-u,v),10,14,.052)
    # Fit the plaster under the hood at each section, including the sag
    # halfway up the roof. A rectangular return pierces the pitched thatch.
    verts,faces,uvs=[],[],[]
    for j in range(5):
        u=.45+.117*j
        for i in range(9):
            x,y,z=hood(u,.18+.08*i)
            k=len(verts)
            verts.extend([xyz((x,1.015,z)),xyz((x,y-.022,z))])
            uvs.extend([(i/8,0),(i/8,1)])
            if i and j in (0,4):
                faces.append((k-2,k,k+1,k-1)[::sign if j else -sign])
            if j and i in (0,8):
                faces.append((k-18,k,k+1,k-17)[::-sign if i else sign])
    mesh=bpy.data.meshes.new("Loft")
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    loft=bpy.data.objects.new("Loft",mesh)
    scene.collection.objects.link(loft)
    finish(loft,'lime',cream,custom=uvs)
    casement(lambda u,v,d:(cx+u,1.183+v,sign*(.683+d)),.247,.214)
    for s in (-1,1):
        beam((cx+s*.194,1.026,sign*.672),(cx+s*.194,1.264,sign*.672),.034)
        for j in range(5):
            def rake(t):
                x,y,z=hood(1,.5+s*.5*t)
                return (x,y-.048,z)
            beam(rake(j/5),rake((j+1)/5),.029,(.53,.41,.31))

# A box of rambling roses breaks across the sill. Keep the sprigs in one
# pigment stream so changing the planting never reshuffles the chimney.
flowers=Random(473)
def roses(point, length, count):
    for j in range(count):
        u=length*((j+.5)/count-.5)
        v=flowers.uniform(.005,.08)
        for s in (-1,1):
            petal(point(u+s*.023,v-.035,.025),(.056,.032,.024),j+s,
                  (.29+.1*s,.46+.08*s,.19))
        petal(point(u,v,.05),(.038,.035,.035),j,(.83,.19,.23))
        petal(point(u,v+.017,.063),(.025,.024,.023),j,(1,.61,.51))
box("Rose box",(.99,.267,0),(.154,.112,.59),'wood',oak,.010,segments=2)
roses(lambda u,v,d:(1.011+d,.319+v,u),.574,8)
box("Rose box",(-.396,.221,-.624),(.503,.104,.139),'wood',oak,.010,segments=2)
roses(lambda u,v,d:(-.396+u,.273+v,-.652-d),.491,7)

# A fan-trained climber on the blank return, clear of both shutters.
for x,dx,h in ((.51,-.35,.74),(.53,.18,.69),(.52,-.16,.49)):
    last=(x,.09,-.605)
    for j in range(1,8):
        t=j/7
        tip=(x+dx*t*t+.04*sin(j*2),.09+h*t,-.575-.024*cos(j*3))
        beam(last,tip,.014,(.38,.41,.22))
        for side in (-1,1):
            petal((tip[0]+side*.039,tip[1],-.61),(.064,.03,.031),j,
                  (.35,.49+.09*side,.22))
        if j in (3,5,7):
            petal((tip[0],tip[1],-.642),(.049,.038,.045),j,(.87,.23,.32))
            petal((tip[0],tip[1]+.015,-.661),(.035,.029,.026),j,(1,.65,.62))
        last=tip

# Staggered chimney courses, cap and pot.
box("Mortar",(-.91,.847,.032),(.166,1.694,.189),'lime',(.76,.69,.64))
for i in range(30):
    for s in (-1,1):
        p=(-.91+s*.044 if i%2 else -.91,.211+.05*i,.032 if i%2 else .032+s*.05)
        brick=box("Brick",p,(.086,.047,.2) if i%2 else (.176,.047,.098),'lime',
                  (.66+.045*sin(i+2*s),.43+.054*cos(i+s),.34+.033*sin(i)),
                  .003+.001*(i%3))
        # Hand-set bond: courses settle by a fraction of a degree, never
        # tumbling brick by brick. Selected exposed corners are worn back.
        yaw=.011*(1 if s>0 else -1)*sin(i*1.1+s*.7)
        tilt=.012*sin(i*.83+(0 if s>0 else 1.9))
        brick.rotation_euler=(tilt*.55,tilt,yaw)
        if (i*7+(3 if s>0 else 0))%5==0:
            corner=min(brick.data.vertices,
                       key=lambda v: v.co.z*2+v.co.x*s-v.co.y)
            corner.co *= .93
box("Cap",(-.91,1.715,.032),(.215,.056,.242),'lime',(.64,.38,.29))
for y,r,h in [(1.79,.062,.109),(1.84,.073,.026)]:
    bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=r,depth=h,location=xyz((-.91,y,.032)))
    finish(bpy.context.object,'lime',(.72,.42,.27),.005)
bpy.ops.mesh.primitive_cylinder_add(vertices=16,radius=.052,depth=.004,location=xyz((-.91,1.854,.032)))
finish(bpy.context.object,'wood',ink)
anchor("Flue",(-.91,1.858,.032))

bpy.ops.object.select_all(action='DESELECT')
for obj in scene.objects:
    if obj.type=='MESH':
        obj.select_set(True)
bpy.context.view_layer.objects.active=next(iter(bpy.context.selected_objects))
bpy.ops.object.convert(target='MESH')

# Group normals by surface family after modifiers are applied. The runtime
# steps a four-band lit sphere; flat faces stay flat, curved roof/cloth/round
# forms share one smooth normal field, and cut edges stay crisp.
smooth_groups = {"Thatch", "Ridge roll", "Porch", "Eyebrow", "Gable return",
                 "Loft", "Gathered linen", "Wool throw", "Icosphere",
                 "Tread", "Landing", "Sill", "Seat boards"}
sharp_roofs = {"Thatch", "Ridge roll", "Porch", "Eyebrow", "Gable return", "Loft",
               "Tread", "Landing", "Sill", "Seat boards"}
round_groups = {"Cone", "Cylinder", "Torus"}
for part in bpy.context.selected_objects:
    name = part.name.split(".")[0]
    mesh = part.data
    if name in smooth_groups:
        mesh.shade_smooth()
        if name in sharp_roofs:
            mesh.set_sharp_from_angle(angle=radians(55))
    elif name in round_groups:
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=radians(65))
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
# The runtime owns continuous light and crevice shade. Keep only painted
# contact pigment authored above (thatch cut lip, stone joint rims, moss, ivy,
# wood scuffs and role-tagged weather), without a second baked AO layer.
mesh=obj.data
mesh.update()
# Simplify once offline. Preserve disconnected material islands
# and the original local coordinates for all the procedural washes.
decimate_to_budget(obj, NEAR_TARGET_TRIS)
far=obj.copy()
far.data=obj.data.copy()
far.name="PorchDistance"
scene.collection.objects.link(far)
decimate_to_budget(far, FAR_TARGET_TRIS)
print(f"PorchCottage {triangle_count(obj)} tris (budget {NEAR_TARGET_TRIS}); "
      f"PorchDistance {triangle_count(far)} tris (budget {FAR_TARGET_TRIS})")
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_attributes=True,export_vertex_color='ACTIVE',export_image_format='JPEG',export_jpeg_quality=90)
