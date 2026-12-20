"""The leaning pollard from sheets/willow.png. X faces along the brook.
Run Blender -b --factory-startup -P scripts/blender/build_brook_willow.py.

The crown is built as separate drooping twig strands around the original ten
bough tips. Tapering twigs live in Pollard; lanceolate leaves live in
WillowSprays, grouped by the same outward/upward bough normal. Masses are
asymmetric and overlap in space, with open gaps that expose branch ink.
"""
import bpy
from math import sin, cos, tau, radians, atan2, pi, hypot
from mathutils import Vector as V
from pathlib import Path
from random import Random

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(315)
rand = rng.uniform
up = V((0, 0, 1))
vertices, faces, pigments = [], [], []
custom_normals = []


def ray(a):
    return V((cos(a), sin(a), 0))


def face_normal(ids):
    p0, p1, p2 = vertices[ids[0]], vertices[ids[1]], vertices[ids[2]]
    return (p1 - p0).cross(p2 - p0)


def add_face(ids, normal=None):
    # Thin sheets are double sided. Winding follows the group normal so the
    # runtime's front-face flip gives one coherent band per bough mass.
    if normal is not None and face_normal(ids).dot(normal) < 0:
        # Reverse orientation while keeping the quad's original diagonal.
        ids = (ids[2], ids[1], ids[0], ids[3]) if len(ids) == 4 else tuple(reversed(ids))
    faces.append(tuple(ids))


def finish(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    colors = mesh.color_attributes.new(name='Pigment', type='BYTE_COLOR', domain='POINT')
    for datum, pigment in zip(colors.data, pigments):
        datum.color_srgb = (*[v/255 for v in bytes.fromhex(pigment)], 1)
    for p in mesh.polygons:
        p.use_smooth = True
    if name == 'WillowSprays':
        mesh.normals_split_custom_set_from_vertices(
            [tuple(n) if n is not None else (0., 1., 0.) for n in custom_normals])
    else:
        # Smooth tubes, crisp end caps. Keeps each limb a coherent cylinder.
        mesh.set_sharp_from_angle(angle=radians(65))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    print(name, sum(len(p.vertices)-2 for p in mesh.polygons))
    vertices.clear()
    faces.clear()
    pigments.clear()
    custom_normals.clear()


BARK = ['77563e', '6f4f3a', '7d5b41', '73533d',
        '6b4c39', '7b5940', '71513c', '7f5d43']
# Fine twigs read as sepia branch ink while staying warm like the limbs.
TWIG_BARK = ['6a4c38', '604434', '72543e', '664936']
# Dark contact pigment only; no baked light or continuous ambient occlusion.
TWIG_CONTACT = ['4e392c', '463327', '523b2d']


def loft(rows):
    start = len(vertices)
    n = len(rows[0])
    for j, row in enumerate(rows):
        for i, (point, ink) in enumerate(row):
            vertices.append(point)
            pigments.append(ink)
            custom_normals.append(None)
            if j:
                a = start+j*n+i
                b = start+j*n+(i+1)%n
                faces.append((a-n, b-n, b, a))
    faces.append(tuple(reversed(range(start, start+n))))
    faces.append(tuple(range(len(vertices)-n, len(vertices))))


def limb(points, widths, n=7, palette=None):
    # Bark keeps a small warm/cool cambium variation without baked light.
    palette = palette or BARK
    rows = []
    for j, (p, w) in enumerate(zip(points, widths)):
        tangent = (points[min(len(points)-1, j+1)]-points[max(0, j-1)]).normalized()
        x = tangent.cross(V((0, 1, .1))).normalized()
        y = tangent.cross(x)
        row = []
        # Contact pigment gathers at the joint where a small twig leaves a limb.
        ink = TWIG_CONTACT[0] if (palette is TWIG_BARK and j == 0) else palette[j % len(palette)]
        for k in range(n):
            a = k*tau/n+j*.14
            row.append((p+(x*cos(a)+y*sin(a))*w*rand(.84, 1.14), ink))
        rows.append(row)
    loft(rows)


bole = list(map(V, [(0, 0, -.09), (-.06, 0, .16), (-.04, .01, .39), (.12, 0, .77),
                     (.19, .03, 1.02), (.14, .05, 1.38), (.31, .08, 1.79), (.34, 0, 2.34)]))
limb(bole, [.34, .24, .19, .18, .205, .14, .105, .04], 16)
for i in range(7):
    d = ray(i*2.4)
    limb([bole[2], d*.21+up*.14, d*.39+up*.06, d*rand(.49, .71)-up*.045],
         [.093, .094, .055, .012], 6)

# Leave a sky window above the bell and a clear arch above the path.
sprays = []
for i, (x, y, z, w, drop) in enumerate([
    (1.22, -.18, 2.08, .48, .83), (-.71, .12, 2.18, .52, .51), (.66, .82, 2.37, .61, .73),
    (-.42, -.63, 2.51, .46, .46), (.58, -.64, 2.49, .56, .58), (-.32, .68, 2.57, .55, .59),
    (.94, .14, 2.72, .51, .51), (.04, -.13, 2.97, .67, .59), (.43, .39, 3.06, .52, .45),
    (.12, -.32, 2.72, .45, .62)
]):
    tip = V((x, y, z))
    d = V((x-.14, y, 0)).normalized()
    joint = bole[3+i % 3]
    elbow = joint.lerp(tip, .52)+d*.13-up*.11
    wrist = elbow.lerp(tip, .67)+up*.09
    limb([joint, elbow, wrist, tip], [.12, .082, .048, .015])
    for sign in (-1, 1):
        fork = tip+up.cross(d)*sign*w*.63-up*.16
        limb([elbow, wrist.lerp(fork, .58), fork], [.049, .031, .009], 5)
    sprays.append((tip, w, drop))


def rgb(pigment):
    return tuple(int(pigment[i:i+2], 16) for i in (0, 2, 4))


def shade(a, b, t):
    ca, cb = rgb(a), rgb(b)
    return ''.join(f'{max(0, min(255, round(x+(y-x)*t))):02x}' for x, y in zip(ca, cb))


LIGHT = ['cfc98e', 'c5c285', 'd8cf99', 'bac38a', 'dad296']
MID = ['8d9a5c', 'a2a566', '959f67', 'a8ae74', '9da46b']
LOW = ['627349', '56694a', '718051', '5c6f4d', '7b8859']
# Base leaf pigment for the four watercolor bands and TREE_WASH to steer.
BODY = ['9ba66a', 'a3ac70', '95a164', 'aab176', '9da76d', '8f9d60']

# One normal per bough tip keeps the hard shadow bands as broad, drawn shapes
# instead of flipping on every hanging leaf. Coordinates are Blender
# right/back/up; the exporter maps them to the game's right/up/forward.
crown_center = V((.12, 0., 2.1))


def crown_normal(tip):
    d = tip - crown_center
    return V((d.x, d.y, d.z * .55 + .45)).normalized()


frng = Random(517)
frnd = frng.uniform
fr = frnd
fchoice = frng.choice

# Per-tip crown asymmetry: some boughs carry long layered curtains, others stay
# lighter so branch ink and sky read through the gaps. Values are leaves only;
# strand reach and drop still follow each original bough's own envelope.
CROWN_PROFILE = [
    # count, length scale, reach scale
    (8, .88, .86), (5, .86, .86), (7, .95, .94), (4, .70, .74),
    (7, .96, .96), (5, .88, .86), (5, .90, .90), (8, .97, .96),
    (4, .76, .82), (5, .84, .84),
]

strands = []
for i, (tip, w, drop) in enumerate(sprays):
    normal = crown_normal(tip)
    count, length_scale, reach_scale = CROWN_PROFILE[i]
    sun, mid, low = fchoice(LIGHT), fchoice(MID), fchoice(LOW)
    cluster_base = BODY[i % len(BODY)]
    phase = frnd(0, tau)
    outward = atan2(tip.y, tip.x - crown_center.x)
    edge_distance = hypot(tip.x - crown_center.x, tip.y)
    for j in range(count):
        # Boughs nearer the outside gather most strands on their outward side;
        # the inner side stays open over the fork. Centre tips carry volume all
        # the way round so orbit never finds a flat face.
        if edge_distance > .34 and j % 5 in (0, 1, 2):
            a = outward + frnd(-1.10, 1.10)
        else:
            a = phase + j*2.399963 + frnd(-.34, .34)
        d, side = ray(a), ray(a+tau/4)
        if j % 4 == 0:
            reach = w*reach_scale*frnd(.22, .56)
            length = drop*length_scale*frnd(.34, .64)
            twig_n = 4
        elif j % 4 == 1:
            reach = w*reach_scale*frnd(.56, .96)
            length = drop*length_scale*frnd(.76, 1.08)
            twig_n = 4
        else:
            reach = w*reach_scale*frnd(.34, .90)
            length = drop*length_scale*frnd(.44, 1.00)
            twig_n = 4
        root = tip + d*w*frnd(-.05, .16) + up*frnd(-.01, .10) + side*(frnd(-.11, .11)*w)
        lift = frnd(.008, .11)
        arch = frnd(.010, .062)
        bend = frnd(-.14, .14)
        sway = frnd(-.06, .06)
        swing = frnd(-.05, .05)
        curl = frnd(.03, .12) if j % 2 == 0 else frnd(-.02, .04)
        strand_phase = frnd(0, tau)
        palette_sun = shade(sun, fchoice(LIGHT), frnd(0, .34))
        palette_mid = shade(mid, fchoice(MID), frnd(0, .32))
        palette_low = shade(low, fchoice(LOW), frnd(0, .30))
        base = shade(cluster_base, palette_mid, .05+.07*sin(j*1.9+phase))

        def curve(t, root=root, d=d, side=side, reach=reach, length=length,
                  lift=lift, arch=arch, bend=bend, swing=swing, curl=curl,
                  strand_phase=strand_phase):
            out = reach*(.04+.96*t**.86)
            h = lift+arch*sin(t*pi)-length*t**1.42
            if t > .80:
                h += curl*((t-.80)/.20)**2
            lat = bend*t*t+.04*sin(strand_phase+t*2.7)+swing*t
            return root+d*out+up*h+side*lat

        # The fine twig is the strand's ink line: it tapers to a hair at the
        # lifted tip and stays exposed wherever the leaves break.
        pts = [curve(t) for t in (0., .50, 1.)]
        twig_w = frnd(.013, .022)*(.76+.34*min(1.0, length/.62))
        widths = [twig_w, twig_w*.46, .002]
        limb(pts, widths, twig_n, TWIG_BARK)
        # Occasional secondary twiglet forks off a long strand, drawing a
        # second thin line through the gap below the bough.
        if length > .30 and j % 3 == 1:
            froot = curve(.42)
            fdir = (side*frnd(.65, 1.05) + d*frnd(-.25, .35) - up*frnd(.25, .55)).normalized()
            ftip = froot + fdir*length*frnd(.30, .46)
            fmid = froot.lerp(ftip, .55) + up*frnd(-.02, .05)
            fw = twig_w*.56
            limb([froot, fmid, ftip], [fw, fw*.46, .002], 3, TWIG_BARK)

        strands.append({
            'i': i, 'tip': tip, 'w': w, 'drop': drop, 'normal': normal,
            'd': d, 'side': side, 'reach': reach, 'length': length,
            'root': root, 'lift': lift, 'arch': arch, 'bend': bend,
            'swing': swing, 'curl': curl, 'phase': strand_phase,
            'sun': palette_sun, 'mid': palette_mid, 'low': palette_low,
            'base': base, 'j': j, 'long': length > .30,
        })

    # Two short leafy tufts at each bough tip cover the twig roots and break
    # the top outline with leaf points instead of a ring of bare stem ends.
    for q in range(2):
        a = phase + q*tau/2 + frnd(-.6, .6)
        d, side = ray(a), ray(a+tau/4)
        reach = w*frnd(.06, .24)
        length = drop*frnd(.20, .36)
        root = tip + d*w*frnd(0, .12) + up*frnd(.0, .08) + side*(frnd(-.08, .08)*w)
        lift = frnd(.05, .14)
        arch = frnd(.012, .045)
        bend = frnd(-.08, .08)
        sway = frnd(-.04, .04)
        swing = frnd(-.03, .03)
        curl = frnd(.02, .08)
        strand_phase = frnd(0, tau)
        palette_sun = shade(sun, fchoice(LIGHT), frnd(0, .34))
        palette_mid = shade(mid, fchoice(MID), frnd(0, .32))
        palette_low = shade(low, fchoice(LOW), frnd(0, .30))
        base = shade(cluster_base, palette_mid, .04+frnd(0, .08))
        strands.append({
            'i': i, 'tip': tip, 'w': w, 'drop': drop, 'normal': normal,
            'd': d, 'side': side, 'reach': reach, 'length': length,
            'root': root, 'lift': lift, 'arch': arch, 'bend': bend,
            'swing': swing, 'curl': curl, 'phase': strand_phase,
            'sun': palette_sun, 'mid': palette_mid, 'low': palette_low,
            'base': base, 'j': q, 'long': False, 'tuft': True,
        })

finish('Pollard')


def curve_point(s, t):
    out = s['reach']*(.04+.96*t**.86)
    h = s['lift']+s['arch']*sin(t*pi)-s['length']*t**1.42
    if t > .80:
        h += s['curl']*((t-.80)/.20)**2
    lat = s['bend']*t*t+.04*sin(s['phase']+t*2.7)+s['swing']*t
    return s['root']+s['d']*out+up*h+s['side']*lat


def leaf_at(p, axis, wdir, half_width, fold, colors, normal):
    b = len(vertices)
    m = p+axis*.46
    ridge = m+fold*(half_width*.38)
    vertices.extend([p, m-wdir*half_width, p+axis, m+wdir*half_width, ridge])
    pigments.extend(colors)
    custom_normals.extend([normal]*5)
    for ids in [(b, b+1, b+4), (b+1, b+2, b+4), (b+2, b+3, b+4), (b+3, b, b+4)]:
        add_face(ids, normal)


def strand_leaf(s, t, direction, length_bias=1.0, lifted=False):
    center = curve_point(s, clamp01(t))
    t0 = clamp01(t-.03)
    t1 = clamp01(t+.03)
    tangent = (curve_point(s, t1)-curve_point(s, t0))
    if tangent.length < 1e-5:
        tangent = -up
    tangent.normalize()
    d, side, normal = s['d'], s['side'], s['normal']
    lateral = direction.normalized()
    # Hanging leaves keep a downward bias; lifted terminal leaves turn up and
    # out so trailing ends break away from the hanging curtain silhouette.
    if lifted:
        axis_dir = (d*frnd(.18, .60)+side*frnd(-.46, .46)+up*frnd(.16, .52)+lateral*frnd(.18, .42))
    else:
        axis_dir = (tangent*frnd(.46, .74)+lateral*frnd(.34, .72)
                    + up*frnd(-.94, -.40)+d*frnd(.08, .26))
    if axis_dir.length < 1e-5:
        axis_dir = -up
    axis_dir.normalize()
    ll = frnd(.21, .35)*length_bias*(.82+.28*min(1.0, s['length']/.68))
    axis = axis_dir*ll
    p = center+lateral*frnd(.008, .026)+up*frnd(-.015, .015)
    # Width runs around the leaf spine rather than staying a flat fan.
    wdir = axis.cross(up)
    if wdir.length < .08:
        wdir = axis.cross(d)
    wdir.normalize()
    fold = axis.cross(wdir)
    if fold.length < 1e-5:
        fold = normal.copy()
    fold.normalize()
    half_width = frnd(.035, .060)*(.84+.24*min(1.0, ll/.25))
    # Localized pigment: contact darkening at the attachment, a midrib lift
    # and small leaf-to-leaf wash variation, with no direction-light ramp.
    lsun = shade(s['sun'], fchoice(LIGHT), frnd(0, .36))
    lmid = shade(s['mid'], fchoice(MID), frnd(0, .30))
    llow = shade(s['low'], fchoice(LOW), frnd(0, .28))
    lbase = shade(s['base'], lmid, .04+frnd(0, .10))
    colors = [
        shade(lbase, llow, frnd(.18, .30)),
        shade(lbase, lmid, frnd(.06, .13)),
        shade(lbase, lsun if (lifted or frnd(0, 1) < .62) else lmid, frnd(.09, .16)),
        shade(lbase, lmid, frnd(.05, .12)),
        shade(lbase, lsun, frnd(.14, .22)),
    ]
    leaf_at(p, axis, wdir, half_width, fold, colors, normal)


def clamp01(t):
    return max(0.0, min(1.0, t))


for s in strands:
    length = s['length']
    tuft = s.get('tuft', False)
    stations = 4 if tuft else max(4, min(9, round(length/.105)+1))
    d, side = s['d'], s['side']
    for k in range(stations):
        t = .04+.90*(k/max(1, stations-1))
        # Break a station near the tail on some strands so trailing leaves
        # separate into broken tips instead of ending in a neat comb.
        if k == stations-2 and s['long'] and fr(0, 1) < .30:
            continue
        center = curve_point(s, t)
        t0, t1 = clamp01(t-.03), clamp01(t+.03)
        tangent = curve_point(s, t1)-curve_point(s, t0)
        if tangent.length < 1e-5:
            tangent = -up
        tangent.normalize()
        b1 = tangent.cross(up)
        if b1.length < .08:
            b1 = tangent.cross(d)
        b1.normalize()
        b2 = tangent.cross(b1).normalized()
        # A fuller hanging tassel around each station: two opposite primary
        # fans and a shorter cross pair wrap the stem in volume. Ragged skips
        # keep the curtain from reading as a regular comb.
        for sign in (-1, 1):
            if k > 1 and fr(0, 1) < .06:
                continue
            ang = sign*frnd(.66, 1.02)+frnd(-.18, .18)
            lateral = b1*cos(ang)+b2*sin(ang)*.72
            strand_leaf(s, t+frnd(-.018, .018), lateral)
        if tuft or length > .16 or s['reach'] > .13:
            for sign in (-1, 1):
                if fr(0, 1) < .22:
                    continue
                ang = sign*frnd(1.58, 2.18)+frnd(-.20, .20)
                lateral = b1*cos(ang)+b2*sin(ang)
                strand_leaf(s, t+frnd(-.014, .014), lateral, .70)
    # Broken terminal leaves: one or two hang past the twig end while at
    # least one turns its tip up and outward to catch the sky.
    end_tangent = curve_point(s, 1.0)-curve_point(s, .94)
    if end_tangent.length < 1e-5:
        end_tangent = -up
    end_tangent.normalize()
    terminal = 2 if s['long'] or s['i'] in (0, 7) else 1
    for q in range(terminal+1):
        if q == 0:
            dirv = (d*frnd(.15, .5)+side*frnd(-.35, .35)+up*frnd(.18, .65)).normalized()
            # nudge base beyond the twig end so the leaf reads as trailing
            strand_leaf(s, 1.0, dirv, .84, lifted=True)
        else:
            dirv = (d*frnd(.05, .35)+side*frnd(-.7, .7)+up*frnd(-.35, .1)).normalized()
            strand_leaf(s, 1.0-frnd(0, .025), dirv, .78)

finish('WillowSprays')
root = Path(__file__).resolve().parents[2]
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'scripts/blender/brook-willow.blend'), compress=True)
bpy.ops.export_scene.gltf(filepath=str(root/'apps/web/public/models/village/hero/brook-willow.glb'),
                          export_vertex_color='ACTIVE', export_materials='NONE')
