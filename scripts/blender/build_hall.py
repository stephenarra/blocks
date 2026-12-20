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


def face_oriented(points, tile, color, uv=None, role=0, hint=(0, 0, 1)):
    # New hand-shaped parts choose their own outward normal. Reversing the loop
    # keeps the wash sphere reading curved caps and sloping faces correctly.
    pts = [Vector(p) for p in points]
    normal = Vector((0, 0, 0))
    for i in range(1, len(pts)-1):
        normal += (pts[i]-pts[0]).cross(pts[i+1]-pts[0])
    if normal.dot(Vector(hint)) < 0:
        pts.reverse()
        if uv is not None:
            uv = list(reversed(uv))
    face([tuple(p) for p in pts], tile, color, uv, role)


def pillow_stone(outline, zdir, zback, zfront, tint, tile="lime",
                 bevel=.008, uv_shift=(0, 0)):
    # A chipped irregular stone with a flat hand-dressed face, one eased bevel
    # ring and a real return to the wall. The bevel replaces the old pyramid
    # facets: edges catch light while the painted face stays quiet.
    pts2 = [(x, y) for x, y in outline]
    area = sum(pts2[i][0]*pts2[(i+1) % len(pts2)][1] -
               pts2[(i+1) % len(pts2)][0]*pts2[i][1] for i in range(len(pts2)))
    if area < 0:
        pts2.reverse()
    xs = [p[0] for p in pts2]
    ys = [p[1] for p in pts2]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    sx, sy = max(x1-x0, .001), max(y1-y0, .001)
    cx, cy = (x0+x1)*.5, (y0+y1)*.5
    fx = min(.22, 2*bevel/sx)
    fy = min(.24, 2*bevel/sy)
    inner2 = [(cx+(x-cx)*(1-fx), cy+(y-cy)*(1-fy)) for x, y in pts2]

    def uv_at(x, y):
        return (.07+.80*(x-x0)/sx+uv_shift[0], .07+.80*(y-y0)/sy+uv_shift[1])

    rim = [(x, y, zdir*zfront) for x, y in pts2]
    inner = [(x, y, zdir*(zfront+bevel*.78)) for x, y in inner2]
    back = [(x, y, zdir*zback) for x, y in pts2]
    n = len(pts2)
    for j in range(1, n-1):
        face_oriented(
            [inner[0], inner[j], inner[j+1]], tile, tint,
            [uv_at(*inner2[0]), uv_at(*inner2[j]), uv_at(*inner2[j+1])],
            hint=(0, 0, zdir),
        )
    for i in range(n):
        j = (i+1) % n
        dx, dy = pts2[j][0]-pts2[i][0], pts2[j][1]-pts2[i][1]
        length = max((dx*dx+dy*dy)**.5, .001)
        nx, ny = dy/length, -dx/length
        face_oriented(
            [rim[i], rim[j], inner[j], inner[i]], tile, tint,
            [uv_at(*pts2[i]), uv_at(*pts2[j]), uv_at(*inner2[j]), uv_at(*inner2[i])],
            hint=(nx*.65, ny*.65, zdir),
        )
        face_oriented(
            [rim[i], back[i], back[j], rim[j]], tile, tint,
            [(0, 0), (0, 1), (1, 1), (1, 0)], hint=(nx, ny, 0),
        )


def hewn_beam(a, b, w, d, color=white, tile="oak", bow=(0, 0, 0),
              scale_a=(1, 1), scale_mid=(.92, .92), scale_b=(.94, .94),
              cap_a=True, cap_b=True, role=0, side_hint=(1, 0, 0)):
    # Bowed, tapered timber with two eased corners. Three stations carry the
    # bow without subdividing every face or adding a modifier.
    a, b = Vector(a), Vector(b)
    bow = Vector(bow)
    axis = (b-a).normalized()
    side = Vector(side_hint)
    side = side-axis*side.dot(axis)
    if side.length < 1e-5:
        side = Vector((0, 0, 1))-axis*Vector((0, 0, 1)).dot(axis)
    side.normalize()
    up = axis.cross(side).normalized()
    rings, sections = [], []
    for t, (su, sv) in zip((0, .5, 1), (scale_a, scale_mid, scale_b)):
        c = a.lerp(b, t)+bow*sin(pi*t)
        hw, hd = w*.5*su, d*.5*sv
        cu = min(hw, hd)*.34
        sec = [(-hw, -hd), (hw-cu, -hd), (hw, -hd+cu),
               (hw, hd), (-hw+cu, hd), (-hw, hd-cu)]
        sections.append(sec)
        rings.append([tuple(c+side*u+up*v) for u, v in sec])
    for i in range(len(rings)-1):
        ra, rb, sec = rings[i], rings[i+1], sections[i]
        for j in range(6):
            k = (j+1) % 6
            du, dv = sec[k][0]-sec[j][0], sec[k][1]-sec[j][1]
            face_oriented([ra[j], ra[k], rb[k], rb[j]], tile, color,
                          hint=side*dv-up*du, role=role)
    for ring, center, hint, use in ((rings[0], a, -axis, cap_a),
                                    (rings[-1], b, axis, cap_b)):
        if not use:
            continue
        for j in range(1, 5):
            face_oriented([ring[0], ring[j], ring[j+1]], tile, color,
                          hint=hint, role=role)


def sweep_tube(points, radius, color, tile="lime", n=5, role=0, cap=True):
    # One continuous rod: the doors' arch, rose canes and stems no longer
    # stack individual capped rods. Radius may taper along the path.
    pts = [Vector(p) for p in points]
    radii = radius if isinstance(radius, (list, tuple)) else [radius]*len(pts)
    rings, frames = [], []
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1]-pts[0]).normalized()
        elif i == len(pts)-1:
            tangent = (pts[-1]-pts[-2]).normalized()
        else:
            tangent = (pts[i+1]-pts[i-1]).normalized()
        up = Vector((0, 0, 1))
        u = tangent.cross(up)
        if u.length < 1e-4:
            u = tangent.cross(Vector((1, 0, 0)))
        u.normalize()
        v = tangent.cross(u).normalized()
        frames.append((u, v))
        rings.append([tuple(p+(u*cos(2*pi*j/n)+v*sin(2*pi*j/n))*radii[i])
                      for j in range(n)])
    for i in range(len(pts)-1):
        ra, rb = rings[i], rings[i+1]
        for j in range(n):
            k = (j+1) % n
            a = 2*pi*(j+.5)/n
            hint = frames[i][0]*cos(a)+frames[i][1]*sin(a)
            face_oriented([ra[j], ra[k], rb[k], rb[j]], tile, color,
                          hint=hint, role=role)
    if cap:
        for ring, center, hint in ((rings[0], pts[0], -(pts[1]-pts[0])),
                                   (rings[-1], pts[-1], pts[-1]-pts[-2])):
            for j in range(1, n-1):
                face_oriented([ring[0], ring[j], ring[j+1]], tile, color,
                              hint=hint, role=role)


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
box((0, .846, 0), (1.69, 1.17, 1.034), "lime")


def chipped_rect(x0, x1, yb0, yb1, yt0, yt1, chip=None, cx=0, cy=0):
    # CCW corners: bottom-left, bottom-right, top-right, top-left. Slight
    # bedding tilt comes from the caller; a chip replaces one corner with a
    # short pair of edges instead of scattering noise over every stone.
    corners = [(x0, yb0), (x1, yb1), (x1, yt1), (x0, yt0)]
    if chip is None:
        return corners
    pts = []
    for i, p in enumerate(corners):
        if i != chip:
            pts.append(p)
        elif chip == 0:
            pts.extend([(x0, yb0+cy), (x0+cx, yb0)])
        elif chip == 1:
            pts.extend([(x1-cx, yb1), (x1, yb1+cy)])
        elif chip == 2:
            pts.extend([(x1, yt1-cy), (x1-cx, yt1)])
        else:
            pts.extend([(x0+cx, yt0), (x0, yt0-cy)])
    return pts


# Two unequal courses of pillowed footing stones. Joint widths and the one
# broken corner belong to each block, so the wall has no global jitter.
foundation_rng = Random(415)
foundation_tints = [
    (.94, .86, .75), (.89, .82, .71), (.98, .91, .80),
    (.86, .83, .76), (.92, .85, .73), (.97, .89, .77),
]
for sign in (-1, 1):
    for row in range(2):
        y0 = .004 if row == 0 else .121
        y1 = .116 if row == 0 else .246
        left = -.862
        col = 0
        while left < .858:
            span = foundation_rng.uniform(.21, .33) + (.02 if row == 0 else 0)
            right = left + span
            if .858-right < .15:
                right = .858
            x0, x1 = left+.002, right-.002
            tilt = [foundation_rng.uniform(-.0015, .0015) for _ in range(4)]
            chip = None
            if col % 2 == (0 if row == 0 else 1) or foundation_rng.random() < .22:
                chip = foundation_rng.choice([1, 2, 2])
            outline = chipped_rect(
                x0, x1, y0+tilt[0], y0+tilt[1], y1+tilt[3], y1+tilt[2],
                chip, foundation_rng.uniform(.016, .034),
                foundation_rng.uniform(.012, .028),
            )
            zfront = .540 + foundation_rng.uniform(0, .006)
            bevel = foundation_rng.uniform(.007, .010)
            tint = foundation_tints[(col + row*2 + (0 if sign > 0 else 1)) % len(foundation_tints)]
            pillow_stone(
                [(x, y) for x, y in outline], sign, .512, zfront, tint,
                "lime", bevel=bevel,
                uv_shift=(foundation_rng.uniform(-.025, .025), foundation_rng.uniform(-.025, .025)),
            )
            # A short broken joint stroke just proud of the upper bed.
            face_z = zfront+bevel*.78+.0025
            nib((x0+.018, y1+tilt[3]-.006, sign*face_z),
                (x1-.022, y1+tilt[2]-.006, sign*face_z),
                (0, 0, sign), .0038)
            left = right
            col += 1

# Corner quoins: eight deliberately long/short courses wrap each corner. Every
# stone has its own width, proud face and pillow; about half have a chipped
# outer corner. The top and bottom courses are taller to key the corner.
quoin_rng = Random(812)
quoin_heights = [.158, .134, .148, .124, .144, .156, .130, .164]
quoin_widths = [.174, .108, .154, .110, .180, .106, .148, .100]
quoin_tints = [
    (.95, .87, .76), (.90, .82, .70), (.98, .91, .80),
    (.88, .84, .77), (.93, .85, .72), (.96, .89, .78),
    (.86, .80, .73), (.97, .90, .78),
]
for side in (-1, 1):
    x = side*.845
    face([(x, 1.43, -.517), (x, 1.43, .517), (x, 2.04, 0)], "lime")
    for zsign in (-1, 1):
        course_y = .272
        corner_id = (0 if side < 0 else 1) + (0 if zsign < 0 else 2)
        pattern = quoin_heights[4:]+quoin_heights[:4] if corner_id in (1, 2) else quoin_heights
        widths = quoin_widths[2:]+quoin_widths[:2] if corner_id in (0, 3) else quoin_widths
        for row in range(8):
            h = pattern[row]
            y0, y1 = course_y, course_y+h
            course_y = y1
            w = widths[row]*(1.03 if corner_id % 2 == 0 else .97)
            w += quoin_rng.uniform(-.008, .008)
            xo = .861 + (.006 if row in (0, 1, 7) else .002) + quoin_rng.uniform(0, .004)
            xi = xo - max(.098, w)
            left, right = (side*xi, side*xo) if side > 0 else (side*xo, side*xi)
            gap = .0008
            ys = [y0+gap+quoin_rng.uniform(-.0016, .0016) for _ in range(2)]
            yt = [y1-gap+quoin_rng.uniform(-.0016, .0016) for _ in range(2)]
            chip = None
            if (row + corner_id) % 2 == 0 or quoin_rng.random() < .18:
                # Chip the corner that faces out from the wall, top or bottom.
                chip = (1 if side > 0 else 0) if row % 2 == 0 else (2 if side > 0 else 3)
            outline = chipped_rect(
                left, right, ys[0], ys[1], yt[0], yt[1], chip,
                quoin_rng.uniform(.018, .040), quoin_rng.uniform(.015, .032),
            )
            zfront = .539 + quoin_rng.uniform(0, .007)
            tint = quoin_tints[(row + corner_id*3) % len(quoin_tints)]
            pillow_stone(
                outline, zsign, .512, zfront, tint, "lime",
                bevel=quoin_rng.uniform(.008, .012),
                uv_shift=(quoin_rng.uniform(-.03, .03), quoin_rng.uniform(-.03, .03)),
            )
    for k in range(16):
        z = rand(-.43, .43)
        y = rand(.28, 1.39)
        nib((side*.847, y, z), (side*.847, y+.008, z+.067), (side, 0, 0), .004, (.63, .52, .41))
finish("Limewash and quoins")


def casement(x, y, z, w, h, side=False):
    # Work in a local outward-facing frame: u across the casement, v upward
    # and d out from the wall. Bars taper, ease their arrises and seat on
    # bowed stone sills with rounded noses.
    sign = 1 if (x if side else z) > 0 else -1
    origin = Vector((x, y, z))
    U = Vector((0, 0, -sign)) if side else Vector((sign, 0, 0))
    V = Vector((0, 1, 0))
    D = Vector((sign, 0, 0)) if side else Vector((0, 0, sign))

    def point(u, v, d):
        return tuple(origin + U*u + V*v + D*d)

    def hewn_bar(axis, uc, vc, length, width, d0, d1, tint=white,
                 taper=.0, ease=.14, twist=.0012):
        def end(s):
            l = s*length*.5
            wc = width*(1-s*taper)
            df = d1-(d1-d0)*s*taper*.25
            def p(cross, d):
                if axis == "v":
                    return point(uc+cross, vc+l, d)
                return point(uc+l, vc+cross, d)
            return {
                "bl": p(-wc*.5, d0), "br": p(wc*.5, d0),
                "fr": p(wc*.5*(1-2*ease), df-twist*s),
                "fl": p(-wc*.5*(1-2*ease), df+twist*s),
            }
        r0, r1 = end(-1), end(1)
        # Five visible faces (the back stays buried against the casement).
        face_oriented([r0["fl"], r1["fl"], r1["fr"], r0["fr"]], "oak", tint,
                      [(0, 0), (0, 1), (1, 1), (1, 0)], hint=D)
        face_oriented([r0["bl"], r0["fl"], r1["fl"], r1["bl"]], "oak", tint,
                      [(0, 0), (1, 0), (1, 1), (0, 1)], hint=-U)
        face_oriented([r0["br"], r0["fr"], r1["fr"], r1["br"]], "oak", tint,
                      [(0, 0), (1, 0), (1, 1), (0, 1)], hint=U)
        axis_vec = V if axis == "v" else U
        face_oriented([r0["bl"], r0["br"], r0["fr"], r0["fl"]], "oak", tint,
                      hint=-axis_vec)
        face_oriented([r1["bl"], r1["br"], r1["fr"], r1["fl"]], "oak", tint,
                      hint=axis_vec)

    def shaped_sill(uc, vc, width, height, d0, d1, bow, sag, wear, tint=honey):
        vtop, vbot = vc+height*.5, vc-height*.5
        sections = []
        for su in (-1.0, 0.0, 1.0):
            u = uc+su*width*.5
            curve = 1-su*su
            top = vtop-wear*curve
            de = d1+bow*curve-.0045*(abs(su)**3)
            drop = sag*curve
            sections.append([
                point(u, top+.001, d0),
                point(u, top-.001-drop*.25, de-.009),
                point(u, top-.006-drop, de),
                point(u, top-height*.64-drop*.35, de-.004),
                point(u, vbot+.003, de-.008),
                point(u, vbot, d0),
            ])
        # Four visible sweeps plus the wall-side bottom; the last point closes
        # the hidden back. Profile: top, rounded nose, lower fillet, underside.
        specs = [(0, 1, V*.92+D*.22), (1, 2, V*.48+D*.82),
                 (2, 3, -V*.08+D), (3, 4, -V+D*.15)]
        for i in range(2):
            sa, sb = sections[i], sections[i+1]
            for a, b, h in specs:
                face_oriented([sa[a], sb[a], sb[b], sa[b]], "rock", tint, hint=h)
        for idx, su in ((0, -1), (2, 1)):
            sec = sections[idx]
            for j in range(1, 4):
                face_oriented([sec[0], sec[j], sec[j+1]], "rock", tint, hint=U*su)

    # Dark rebate and lit pane are single outward faces; their backs and
    # thickness were never visible and had cost twenty hidden triangles each.
    face_oriented([
        point(-w*.5-.03, -h*.5-.03, .019), point(w*.5+.03, -h*.5-.03, .019),
        point(w*.5+.03, h*.5+.03, .019), point(-w*.5-.03, h*.5+.03, .019),
    ], "lime", ink, hint=D)
    face_oriented([
        point(-w*.5, -h*.5, .029), point(w*.5, -h*.5, .029),
        point(w*.5, h*.5, .029), point(-w*.5, h*.5, .029),
    ], "lime", (1, .86, .57), hint=D, role=1)

    phase = sin((x*31.1+y*17.7+(x if side else z)*9.3)*100)
    phase_b = cos((x*11.9+y*43.1+(z if not side else x)*7.7)*100)
    phase_c = sin((x*23.3+y*7.9+(z if not side else x)*19.1)*100)
    # Hand-planed frame: stiles pinch at the head, rails differ slightly in
    # length, and a shallow twist catches the light across each front face.
    for s in (-1, 1):
        hewn_bar("v", s*w/2, 0, h+.055, .024, .0195, .0645,
                 taper=.020+.018*phase, twist=.0011)
        hewn_bar("u", 0, s*h/2, w, .025, .019, .061,
                 taper=(.012+.012*phase_b)*(1 if s > 0 else -1), twist=.0010)
    hewn_bar("v", -.002, 0, h, .016, .035, .055,
             taper=.032+.018*phase_c, ease=.11, twist=.0006)
    hewn_bar("u", 0, .045, w, .014, .035, .055,
             taper=.018*phase_b+.006, ease=.11, twist=.0006)

    shaped_sill(
        0, -h/2-.031, w+.092, .033, -.006, .103,
        bow=.0045+.0025*phase_b, sag=.0015+.0015*abs(phase_c),
        wear=.0026+.0014*(.5+.5*phase_c),
    )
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


def worn_step(xc, zback, zfront, ytop, half_w, nose_r, bow, corner, wear, tint=white):
    # Five stations across the tread carry a shallow foot-worn dish, rounded
    # plan corners and a bullnose that rolls under its lip instead of meeting
    # the ground at a right angle.
    us = (-1, -.56, 0, .56, 1)

    def step_uv(p):
        return (.08+.84*((p[0]-(xc-half_w))/(2*half_w)),
                .08+.84*((p[2]-zback)/(zfront-zback+.02)))

    rows = []
    for u in us:
        zf = zfront-bow*u*u-corner*(abs(u)**3)
        dish = wear*(1-u*u)
        x = xc+half_w*u
        rows.append([
            (x, ytop-dish*.45, zback),
            (x, ytop-dish-.0008, zf-nose_r*.86),
            (x, max(.018, ytop*.45)-dish*.12, zf),
            (x, .004, zf-nose_r*.48),
        ])
    for i in range(len(rows)-1):
        a, b = rows[i], rows[i+1]
        pts = [a[0], b[0], b[1], a[1]]
        face_oriented(pts, "rock", tint, [step_uv(p) for p in pts], hint=(0, 1, 0))
        pts = [a[1], b[1], b[2], a[2]]
        face_oriented(pts, "rock", tint, [step_uv(p) for p in pts], hint=(0, .45, 1))
        pts = [a[2], b[2], b[3], a[3]]
        face_oriented(pts, "rock", tint, [step_uv(p) for p in pts], hint=(0, -.2, 1))
    for idx, hint in ((0, (-1, 0, 0)), (len(rows)-1, (1, 0, 0))):
        r = rows[idx]
        face_oriented([r[0], r[1], r[2]], "rock", tint, hint=hint)
        face_oriented([r[0], r[2], r[3]], "rock", tint, hint=hint)


def stone_pier(cx, cz, y0, y1, w, d, tint=white, lean=(0, 0)):
    # A hand-cut plinth: wider foot, eased shoulder, pinched top with one
    # chipped corner and a softly pillowed cap. No box corners survive.
    ys = [y0, y0+(y1-y0)*.66, y1]
    scales = [(1.03, 1.02), (.95, .96), (.89, .91)]
    offs = [(0, 0), lean, (lean[0]*1.35, lean[1]*1.35)]
    rings = []
    for i, (yy, s, off) in enumerate(zip(ys, scales, offs)):
        hw, hd = w*.5*s[0], d*.5*s[1]
        ox, oz = off
        yvals = [yy, yy, yy, yy]
        if i == 2:
            yvals = [yy-.003, yy-.006, yy+.001, yy-.001]
        rings.append([
            (cx+ox-hw, yvals[0], cz+oz-hd), (cx+ox+hw, yvals[1], cz+oz-hd),
            (cx+ox+hw, yvals[2], cz+oz+hd), (cx+ox-hw, yvals[3], cz+oz+hd),
        ])
    for i in range(2):
        ra, rb = rings[i], rings[i+1]
        for j in range(4):
            k = (j+1) % 4
            quad = [ra[j], ra[k], rb[k], rb[j]]
            mx = sum(p[0] for p in quad)*.25-cx
            mz = sum(p[2] for p in quad)*.25-cz
            face_oriented(quad, "rock", tint, hint=(mx, 0, mz))
    top = rings[2]
    ctop = (sum(p[0] for p in top)*.25, y1+.003, sum(p[2] for p in top)*.25)
    for j in range(4):
        k = (j+1) % 4
        face_oriented([ctop, top[j], top[k]], "rock", tint, hint=(0, 1, 0))


def pillow_plank(xc, y0, y1, zfront, zback, w, bulge, tint):
    # Door boards carry a hand-planed belly on the front; the hidden back face
    # is omitted, so the extra curvature still costs twelve triangles.
    hw = w*.5
    pts = {
        "bl": (xc-hw, y0, zfront), "br": (xc+hw, y0, zfront),
        "tr": (xc+hw, y1, zfront), "tl": (xc-hw, y1, zfront),
    }
    uvs = {"bl": (0, 0), "br": (1, 0), "tr": (1, .98), "tl": (0, .98)}
    mid = (xc+.0006, (y0+y1)*.5, zfront+bulge)
    for a, b in (("bl", "br"), ("br", "tr"), ("tr", "tl"), ("tl", "bl")):
        face_oriented([mid, pts[a], pts[b]], "oak", tint,
                      [(.5, .5), uvs[a], uvs[b]], hint=(0, 0, 1))
    back = {"bl": (xc-hw, y0, zback), "br": (xc+hw, y0, zback),
            "tr": (xc+hw, y1, zback), "tl": (xc-hw, y1, zback)}
    for a, b, hint in (("bl", "tl", (-1, 0, 0)), ("br", "tr", (1, 0, 0)),
                       ("tl", "tr", (0, 1, 0)), ("bl", "br", (0, -1, 0))):
        face_oriented([pts[a], pts[b], back[b], back[a]], "oak", tint, hint=hint)


def lantern_glass(cx, cy, cz, bw, bd, tw, td, hh, color):
    yb, yy = cy-hh*.5, cy+hh*.5
    def ring(h, w, d):
        return [(cx-w*.5, h, cz-d*.5), (cx+w*.5, h, cz-d*.5),
                (cx+w*.5, h, cz+d*.5), (cx-w*.5, h, cz+d*.5)]
    low, high = ring(yb, bw, bd), ring(yy, tw, td)
    for j in range(4):
        k = (j+1) % 4
        quad = [low[j], low[k], high[k], high[j]]
        mx = sum(p[0] for p in quad)*.25-cx
        mz = sum(p[2] for p in quad)*.25-cz
        face_oriented(quad, "lime", color, hint=(mx, 0, mz), role=1)
    face_oriented(high, "lime", color, hint=(0, 1, 0), role=1)
    face_oriented(low, "lime", color, hint=(0, -1, 0), role=1)


def porch_pt(u, v, side):
    # u runs from the wall to the gable, v from ridge to eave. The ridge keeps
    # a quiet bow while the eave settles further at mid-span and lifts a hair
    # at the gable tip, so the sag reads as the weight of the little roof.
    ridge_y = 1.097-.007*sin(pi*u)-.004*sin(pi*u*1.7)
    eave_y = .827-.032*(max(0, sin(pi*u))**1.25)+.002*(u**3)
    y = ridge_y*(1-v)+eave_y*v-.010*sin(pi*u)*sin(pi*v)
    x = door+side*(.327*v)*(1-.035*sin(pi*u)*v)
    z = .454+.506*u+.012*v*sin(pi*u)
    return (x, y, z)


worn_step(door, .886, 1.100, .090, .2425, .026,
          bow=.009, corner=.024, wear=.0065)
worn_step(door, .533, .920, .162, .265, .030,
          bow=.007, corner=.026, wear=.0030)
anchor("Threshold", (door, .162, .85))
box((door, .414, .537), (.418, .51, .04), "lime", ink)
plank_bulge = [.0045, .0035, .0055, .0025, .0050, .0032, .0045]
for i in range(7):
    dx = (i-3)*.049
    h = .465+(.175**2-dx**2)**.5
    pillow_plank(door+dx, .16, .16+h, .5915, .539, .048,
                 plank_bulge[i], (.97, .89, .74))
arch_pts = [(door+.192*cos(pi*j/12), .635+.192*sin(pi*j/12), .579) for j in range(13)]
sweep_tube(arch_pts, .029, umber, "lime", n=5, cap=True)
for side in (-1, 1):
    x = door+side*.258
    stone_pier(x, .84, .136, .366, .114, .118, lean=(side*.002, 0))
    # Bowed, eased porch post: wider foot, pinched waist, a quiet outward lean.
    hewn_beam(
        (x-side*.002, .334, .84), (x+side*.004, .874, .84), .064, .068,
        color=white, bow=(side*.003, 0, .002),
        scale_a=(1, 1), scale_mid=(.88, .89), scale_b=(.93, .94),
        cap_a=False, cap_b=True, side_hint=(1, 0, 0),
    )
    # Eave bearer tucked below the sagging slope: it drops with the roof at
    # mid-span and draws in toward its front end so no corner pierces the oak.
    hewn_beam(
        (x, .812, .487), (x, .804, .915), .062, .050,
        color=white, bow=(side*.002, -.022, 0),
        scale_a=(1, 1), scale_mid=(.90, .90), scale_b=(.92, .92),
        cap_a=False, cap_b=True, side_hint=(1, 0, 0),
    )
    hewn_beam(
        (door+side*.19, .158, .577), (door+side*.19, .688, .577), .036, .064,
        color=white, bow=(side*.002, 0, .002),
        scale_a=(1, 1), scale_mid=(.92, .93), scale_b=(.92, .93),
        cap_a=True, cap_b=True, side_hint=(1, 0, 0),
    )
    rod((x, .66, .84), (x-side*.168, .935, .84), .026, umber, n=4)
    rod((x, .84, .90), (door, 1.061, .90), .034, umber, n=4)
    # Little gabled porch: bowed top, thick rolled front lip and a fascia that
    # follows the sagging eave down its full length.
    for i in range(6):
        for j in range(3):
            u0, u1 = i/6, (i+1)/6
            v0, v1 = j/3, (j+1)/3
            pts = [porch_pt(u0, v0, side), porch_pt(u1, v0, side),
                   porch_pt(u1, v1, side), porch_pt(u0, v1, side)]
            uv = [(u0, 1-v0), (u1, 1-v0), (u1, 1-v1), (u0, 1-v1)]
            face_oriented(pts, "oak", white, uv, hint=(0, 1, 0))
    for j in range(4):
        v0, v1 = j/4, (j+1)/4
        def lip(v):
            px, py, pz = porch_pt(1, v, side)
            return [(px, py, pz), (px, py-.007, pz+.008), (px, py-.023, pz-.001)]
        l0, l1 = lip(v0), lip(v1)
        face_oriented([l0[0], l1[0], l1[1], l0[1]], "oak", white, hint=(0, .35, 1))
        face_oriented([l0[1], l1[1], l1[2], l0[2]], "oak", honey, hint=(0, -.5, .8))
    for i in range(6):
        u0, u1 = i/6, (i+1)/6
        t0, t1 = porch_pt(u0, 1, side), porch_pt(u1, 1, side)
        b0 = (t0[0]-side*.005, t0[1]-.033, t0[2]-.002)
        b1 = (t1[0]-side*.005, t1[1]-.033, t1[2]-.002)
        face_oriented([t0, t1, b1, b0], "oak", honey,
                      [(0, 0), (0, 1), (1, 1), (1, 0)], hint=(side, 0, 0))
    for j in range(3):
        nib((x+.009*j, .41, .872), (x+.009*j-.005, .655, .872), (0, 0, 1), .003)
for y in (.284, .586):
    box((door+.102, y, .599), (.13, .018, .013), "lime", ink)
rod((door-.1, .414, .59), (door-.1, .414, .632), .017, honey, .026, n=7)
rod((door, 1.037, .909), (door, .964, .909), .009)
lantern_glass(door, .915, .909, .052, .054, .064, .066, .093, (1, .78, .32))
for y in (.862, .968):
    box((door, y, .909), (.09, .018, .09), "lime", ink)
anchor("Lamp", (door, .915, .909))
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

# Dog roses curl up the porch returns. Each leaf is a four-triangle folded
# blade whose midrib lifts and whose tip rolls sideways; the canes are single
# tapered tubes. Four fewer flat leaves and three fewer buds per cane pay for
# the extra fold without growing the rose budget.
rose_rng = Random(411)
leaf_palette = [
    (.33, .48, .25), (.46, .59, .28), (.38, .55, .31), (.52, .63, .31),
    (.30, .44, .28), (.43, .57, .25), (.40, .52, .24),
]
for ci, (x, height, drift) in enumerate([(-.783, 1.05, .04), (.105, 1.035, .146), (.782, .946, -.038)]):
    def cane(t):
        return Vector((
            x+drift*t+.03*sin(9*t)+.007*sin(15*t+ci*1.3),
            .044+t*height+.004*sin(6*t+ci*.7),
            .598+.055*sin(6*t)+.008*sin(8*t+ci),
        ))
    path = [cane(j/10) for j in range(11)]
    sweep_tube(path, [.011-.003*(j/10) for j in range(11)],
               (.37, .371, .16), "lime", n=3, cap=False)
    blooms = {2, 6, 10, 14, 18, 22, 26, 30}
    for i in range(34):
        t = .065+.905*(i+.45+rose_rng.uniform(-.18, .18))/34
        t = max(.035, min(.985, t))
        origin = cane(t)
        side = 1 if i % 2 == 0 else -1
        length = rose_rng.uniform(.055, .094)*(1-.26*t)
        droop = rose_rng.random() < .28
        dy = rose_rng.uniform(-.08, .28) if droop else rose_rng.uniform(.22, .72)
        d = Vector((side*rose_rng.uniform(.62, 1.0), dy, rose_rng.uniform(.12, .36))).normalized()
        nrm = Vector((side*.12, .08, 1)).normalized()
        lat = d.cross(nrm).normalized()
        W = rose_rng.uniform(.034, .052)
        curl = side*rose_rng.uniform(.010, .024)
        lift = rose_rng.uniform(-.004, .010)
        B = origin
        Lp = B+d*length*.42-lat*W*.5+nrm*.007
        Rp = B+d*length*.42+lat*W*.5+nrm*.007
        M = B+d*length*.50+nrm*.018
        T = B+d*length+lat*curl+nrm*(lift-.011)
        colour = leaf_palette[(i+ci*2) % len(leaf_palette)]
        base_c = tuple(v*.88 for v in colour)
        tip_c = tuple(min(1, v*1.08) for v in colour)
        face_oriented([B, Lp, M], "lime", base_c, hint=nrm)
        face_oriented([B, M, Rp], "lime", base_c, hint=nrm)
        face_oriented([Lp, T, M], "lime", tip_c, hint=nrm)
        face_oriented([M, T, Rp], "lime", tip_c, hint=nrm)
        if i in blooms:
            bud = origin+Vector((side*.026, .018, .038))
            scale = 1.02+.09*cos(i*1.7+ci)
            rose_colour = (1, rose_rng.uniform(.46, .83), rose_rng.uniform(.48, .68))
            for k in range(5):
                a = k*pi*.4
                petal = Vector((cos(a), sin(a), .48))*.036*scale
                w = Vector((-sin(a), cos(a), .14))*.014*scale
                face([bud, bud+petal*.59+w, bud+petal, bud+petal*.59-w],
                     "lime", rose_colour)
            rod(bud, bud+Vector((0, 0, .012)), .008, brass, n=3)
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
