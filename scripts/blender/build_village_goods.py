"""Watercolor handheld goods for Willow Bend: coin pouch, tied log bundle, flour sack.

Run from the repository root:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/blender/build_village_goods.py

Game coordinates are right (+X), up (+Y), toward the viewer/front (+Z), matching
`apps/web/src/components/village/villageGoods.ts`. Blender is Z-up, so geometry
is authored in game space and converted (x, -z, y) on the way into the mesh.

The three meshes carry flat watercolor pigment in a POINT colour attribute and
no materials, UVs or extras. Each mesh is fitted to the placeholder's local
bounds so dropping the GLB in place preserves stock/carry alignment.
"""
import math
from math import atan2, cos, pi, radians, sin, sqrt, tau
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "apps/web/public/models/village/hero/goods.glb"
# Carried goods are tiny in the live village; keep each mesh in the 500-1,200
# triangle band instead of the earlier ~2.9k per-mesh export (~8.7k total).
TARGET_TRIS_PER_MESH = 900

# Local axis-aligned bounds measured from the cached Paint goods (right, up, front).
TARGET_BOUNDS = {
    "Pouch": ((-0.0945, -0.0970, -0.0709), (0.0945, 0.1300, 0.0951)),
    "LogBundle": ((-0.1670, -0.0677, -0.0677), (0.1670, 0.0917, 0.0675)),
    "FlourSack": ((-0.1043, -0.1200, -0.0750), (0.1000, 0.1920, 0.0899)),
}


def clamp(v, lo=0.0, hi=1.0):
    return max(lo, min(hi, v))


def h2rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def rgb2h(c):
    return "".join(f"{max(0, min(255, round(v))):02x}" for v in c)


def mix(a, b, t):
    t = clamp(t)
    ca, cb = h2rgb(a), h2rgb(b)
    return rgb2h(tuple(x + (y - x) * t for x, y in zip(ca, cb)))


def hashf(*args):
    x = 0.0
    for i, a in enumerate(args):
        x += (float(a) + 1.0) * (12.9898 + 78.233 * i)
    return (math.sin(x * 43758.5453) * 0.5 + 0.5) % 1.0


class Builder:
    """Collects game-space vertices, per-vertex pigment and mixed smooth/flat faces."""

    def __init__(self, name):
        self.name = name
        self.game = []
        self.colors = []
        self.faces = []
        self.smooth = []

    def add(self, p, color):
        self.game.append((float(p[0]), float(p[1]), float(p[2])))
        self.colors.append(color)
        return len(self.game) - 1

    def face(self, ids, smooth=True):
        self.faces.append(tuple(ids))
        self.smooth.append(smooth)


def add_ellipsoid(mb, center, radii, color, segs=8, bands=4, smooth=True):
    cx, cy, cz = center
    rx, ry, rz = radii

    def col(p):
        return color(p) if callable(color) else color

    bot = mb.add((cx, cy - ry, cz), col((cx, cy - ry, cz)))
    top = mb.add((cx, cy + ry, cz), col((cx, cy + ry, cz)))
    rings = []
    for j in range(1, bands):
        phi = -pi / 2 + pi * j / bands
        rr, yy = cos(phi), sin(phi)
        ring = []
        for i in range(segs):
            th = tau * i / segs
            p = (cx + rx * rr * cos(th), cy + ry * yy, cz + rz * rr * sin(th))
            ring.append(mb.add(p, col(p)))
        rings.append(ring)
    for i in range(segs):
        i2 = (i + 1) % segs
        mb.face((bot, rings[0][i], rings[0][i2]), smooth)
        mb.face((top, rings[-1][i2], rings[-1][i]), smooth)
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        for i in range(segs):
            i2 = (i + 1) % segs
            mb.face((a[i], a[i2], b[i2], b[i]), smooth)


def add_oriented_ellipsoid(mb, center, axes, radii, color, segs=7, bands=4, smooth=True):
    """axes = (ex, ey, ez) unit-ish vectors mapped to radii (rx, ry, rz)."""
    c = Vector(center)
    ex, ey, ez = (Vector(a) for a in axes)
    rx, ry, rz = radii

    def col(p):
        return color(p) if callable(color) else color

    def pt(sx, sy, sz):
        return tuple(c + ex * (rx * sx) + ey * (ry * sy) + ez * (rz * sz))

    p_bot = pt(0, -1, 0)
    p_top = pt(0, 1, 0)
    bot = mb.add(p_bot, col(p_bot))
    top = mb.add(p_top, col(p_top))
    rings = []
    for j in range(1, bands):
        phi = -pi / 2 + pi * j / bands
        rr, yy = cos(phi), sin(phi)
        ring = []
        for i in range(segs):
            th = tau * i / segs
            p = pt(rr * cos(th), yy, rr * sin(th))
            ring.append(mb.add(p, col(p)))
        rings.append(ring)
    for i in range(segs):
        i2 = (i + 1) % segs
        mb.face((bot, rings[0][i], rings[0][i2]), smooth)
        mb.face((top, rings[-1][i2], rings[-1][i]), smooth)
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        for i in range(segs):
            i2 = (i + 1) % segs
            mb.face((a[i], a[i2], b[i2], b[i]), smooth)


def add_tube(mb, points, radii, sides, color, cap=False, smooth=True, ref=(0, 0, 1), closed=False):
    pts = [Vector(p) for p in points]
    n = len(pts)
    rings = []
    for i, p in enumerate(pts):
        if closed:
            t = pts[(i + 1) % n] - pts[(i - 1) % n]
        else:
            t = pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]
        if t.length < 1e-9:
            t = Vector((0, 1, 0))
        t.normalize()
        rv = Vector(ref)
        e1 = rv - t * rv.dot(t)
        if e1.length < 1e-4:
            rv = Vector((0, 1, 0))
            e1 = rv - t * rv.dot(t)
            if e1.length < 1e-4:
                rv = Vector((0, 0, 1))
                e1 = rv - t * rv.dot(t)
        e1.normalize()
        e2 = t.cross(e1).normalized()
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        ring = []
        for k in range(sides):
            a = tau * k / sides
            p2 = p + e1 * (cos(a) * r) + e2 * (sin(a) * r)
            c = color(i, k, a, tuple(p2)) if callable(color) else color
            ring.append(mb.add(tuple(p2), c))
        rings.append(ring)
    m = n if closed else n - 1
    for i in range(m):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for k in range(sides):
            k2 = (k + 1) % sides
            mb.face((r0[k], r0[k2], r1[k2], r1[k]), smooth)
    if cap and not closed:
        for end in (0, n - 1):
            c = pts[end]
            cc = color(end, 0, 0, tuple(c)) if callable(color) else color
            ci = mb.add(tuple(c), cc)
            ring = rings[end]
            for k in range(sides):
                k2 = (k + 1) % sides
                mb.face((ci, ring[k], ring[k2]), smooth)


def lathe_z_strip(mb, cx, cy, r0, z0, r1, z1, segs, color_fn, smooth=True):
    ring0, ring1 = [], []
    for i in range(segs):
        th = tau * i / segs
        p0 = (cx + r0 * cos(th), cy + r0 * sin(th), z0)
        p1 = (cx + r1 * cos(th), cy + r1 * sin(th), z1)
        ring0.append(mb.add(p0, color_fn(th, r0, z0, p0)))
        ring1.append(mb.add(p1, color_fn(th, r1, z1, p1)))
    for i in range(segs):
        i2 = (i + 1) % segs
        mb.face((ring0[i], ring0[i2], ring1[i2], ring1[i]), smooth)


def lathe_z_disc(mb, cx, cy, r, z, segs, color_fn, smooth=True):
    p0 = (cx, cy, z)
    center = mb.add(p0, color_fn(0.0, 0.0, z, p0))
    ring = []
    for i in range(segs):
        th = tau * i / segs
        p = (cx + r * cos(th), cy + r * sin(th), z)
        ring.append(mb.add(p, color_fn(th, r, z, p)))
    for i in range(segs):
        mb.face((center, ring[i], ring[(i + 1) % segs]), smooth)


# ---------------------------------------------------------------------------
# 1. Ochre gathered coin pouch
# ---------------------------------------------------------------------------
def build_pouch():
    mb = Builder("Pouch")
    SEG = 45
    CZ = -0.001

    OCHRE = "#d8a03e"
    GOLD = "#e7ba58"
    GOLD_LIGHT = "#f0c869"
    DEEP = "#ac7628"
    DEEP_DARK = "#8c5f25"
    TIE = "#9c4d2d"
    TIE_LIGHT = "#b8643a"
    TIE_DARK = "#7d3d26"
    COIN = "#f7d66e"
    COIN_LIGHT = "#edcc78"
    COIN_RIM = "#c29336"
    COIN_DEEP = "#9b6f2d"

    # (y, rx, rz, pleat amplitude)
    profile = [
        (-0.0955, 0.024, 0.018, 0.0),
        (-0.0900, 0.058, 0.044, 0.0),
        (-0.0780, 0.082, 0.061, 0.0),
        (-0.0560, 0.0935, 0.0692, 0.0),
        (-0.0280, 0.0945, 0.0700, 0.008),
        (0.0020, 0.0878, 0.0655, 0.022),
        (0.0210, 0.0750, 0.0575, 0.040),
        (0.0335, 0.0610, 0.0490, 0.062),
        (0.0410, 0.0538, 0.0436, 0.078),
        (0.0560, 0.0575, 0.0465, 0.082),
        (0.0710, 0.0640, 0.0505, 0.094),
        (0.0885, 0.0685, 0.0535, 0.104),
        (0.1035, 0.0690, 0.0540, 0.108),
    ]

    def outer_color(x, y, z, amp, pl):
        # Flat pigment washes: warm gold pools upper-left, deeper ochre lower-right.
        d = sqrt(((x + 0.030) / 0.072) ** 2 + (y / 0.060) ** 2 + ((z - 0.060) / 0.055) ** 2)
        base = mix(OCHRE, GOLD, clamp(1.0 - d) * 0.92)
        d2 = sqrt(((x - 0.048) / 0.085) ** 2 + ((y + 0.072) / 0.060) ** 2 + ((z + 0.050) / 0.065) ** 2)
        base = mix(base, DEEP, clamp(1.0 - d2) * 0.55)
        base = mix(base, "#b47c2e", clamp((-0.086 - y) / 0.012) * 0.55)
        if amp > 0:
            k = min(1.0, amp / 0.07)
            if pl > 0.12:
                base = mix(base, GOLD_LIGHT if y > 0.052 else GOLD, (pl - 0.12) * 0.62 * k)
            elif pl < -0.12:
                base = mix(base, DEEP, (-pl - 0.12) * 0.78 * k)
            else:
                base = mix(base, DEEP, 0.14 * k)
        return base

    rings = []
    # Outer shell from the base up through the gathered mouth.
    for (y, rx, rz, amp) in profile:
        ring = []
        for i in range(SEG):
            th = tau * i / SEG
            pl = cos(9 * th + 0.15)
            f = 1.0 + amp * pl
            x, z = rx * f * cos(th), CZ + rz * f * sin(th)
            ring.append(mb.add((x, y, z), outer_color(x, y, z, amp, pl)))
        rings.append(ring)

    # Ruffle rim, shared by the outer wall and the dark interior.
    rim = []
    for i in range(SEG):
        th = tau * i / SEG
        pl = cos(9 * th + 0.35)
        f = 1.0 + 0.052 * pl
        y = 0.1250 + 0.0050 * cos(9 * th + 0.55)
        x, z = 0.0720 * f * cos(th), CZ + 0.0560 * f * sin(th)
        col = mix(GOLD, GOLD_LIGHT, clamp(0.28 + 0.30 * pl) * 0.72)
        col = mix(col, DEEP, clamp(-pl) * 0.32)
        rim.append(mb.add((x, y, z), col))
    rings.append(rim)

    # Inner wall descending into the mouth.
    inner_specs = [
        (0.1130, 0.0700 * 0.74, 0.0545 * 0.74, 0.050),
        (0.0980, 0.0700 * 0.47, 0.0545 * 0.47, 0.028),
        (0.0840, 0.0700 * 0.22, 0.0545 * 0.22, 0.012),
    ]
    for idx, (y, rx, rz, amp) in enumerate(inner_specs):
        ring = []
        for i in range(SEG):
            th = tau * i / SEG
            pl = cos(9 * th + 0.35)
            f = 1.0 + amp * pl
            x, z = rx * f * cos(th), CZ + rz * f * sin(th)
            col = mix(mix(GOLD, DEEP, 0.45 + 0.2 * idx), DEEP_DARK, 0.2 + 0.3 * idx)
            col = mix(col, DEEP_DARK, clamp(-pl) * 0.25)
            ring.append(mb.add((x, y, z), col))
        rings.append(ring)

    bot = mb.add((0.0, -0.0975, CZ), "#b47c2e")
    inner_bot = mb.add((0.0, 0.0755, CZ), "#7b5324")

    # Bottom fan, outer/inner loft, inner floor fan.
    for i in range(SEG):
        i2 = (i + 1) % SEG
        mb.face((bot, rings[0][i2], rings[0][i]), True)
        mb.face((inner_bot, rings[-1][i], rings[-1][i2]), True)
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        for i in range(SEG):
            i2 = (i + 1) % SEG
            mb.face((a[i], a[i2], b[i2], b[i]), True)

    # Two wrapped drawstring cords at the cinched neck.
    def wrap_cord(y0, rx, rz, tube, steps, sides, phase, loop_id):
        loops = []
        for i in range(steps):
            th = tau * i / steps
            wob = 0.0010 * sin(3 * th + phase)
            p = Vector((rx * cos(th), y0 + wob, CZ + rz * sin(th)))
            t = Vector((-rx * sin(th), 0.0030 * cos(3 * th + phase), rz * cos(th))).normalized()
            e1 = Vector((0, 1, 0))
            e1 = (e1 - t * e1.dot(t)).normalized()
            e2 = t.cross(e1).normalized()
            ring = []
            for k in range(sides):
                a = tau * k / sides
                p2 = p + e1 * (cos(a) * tube) + e2 * (sin(a) * tube)
                strand = 0.5 + 0.5 * sin(9 * th + 3 * a + loop_id * 1.3)
                col = mix(TIE, TIE_LIGHT, max(0.0, strand - 0.18) * 0.85)
                col = mix(col, TIE_DARK, max(0.0, 0.28 - strand) * 0.95)
                ring.append(mb.add(tuple(p2), col))
            loops.append(ring)
        for i in range(steps):
            r0, r1 = loops[i], loops[(i + 1) % steps]
            for k in range(sides):
                k2 = (k + 1) % sides
                mb.face((r0[k], r0[k2], r1[k2], r1[k]), True)

    wrap_cord(0.0452, 0.0590, 0.0480, 0.0058, 24, 6, 0.4, 0)
    wrap_cord(0.0528, 0.0576, 0.0472, 0.0052, 24, 6, 1.9, 1)

    # Knot and two dangling drawstring ends tipped with little gold beads.
    def knot_color(p):
        x, y, z = p
        t = clamp(0.45 + (p[1] - 0.050) / 0.026 + (p[0] - 0.018) / 0.10)
        col = mix(TIE_DARK, TIE, 0.35 + 0.65 * t)
        return mix(col, TIE_LIGHT, clamp(t - 0.55) * 0.8)

    add_ellipsoid(mb, (0.018, 0.0505, 0.0565), (0.016, 0.013, 0.0115), knot_color, segs=8, bands=4)

    def tail_color(i, k, a, p):
        strand = 0.5 + 0.5 * sin(i * 1.15 + 3 * a + 0.6)
        col = mix(TIE, TIE_LIGHT, max(0.0, strand - 0.2) * 0.8)
        return mix(col, TIE_DARK, max(0.0, 0.25 - strand) * 0.85)

    tail_a = [(0.028, 0.046, 0.058), (0.039, 0.031, 0.061), (0.047, 0.013, 0.059),
              (0.050, -0.005, 0.054), (0.049, -0.017, 0.050)]
    add_tube(mb, tail_a, [0.0050, 0.0048, 0.0045, 0.0041, 0.0035], 6, tail_color, cap=True, ref=(0, 0, 1))
    tail_b = [(0.009, 0.045, 0.059), (0.017, 0.030, 0.064), (0.024, 0.014, 0.066),
              (0.028, -0.004, 0.064), (0.029, -0.015, 0.060)]
    add_tube(mb, tail_b, [0.0048, 0.0046, 0.0043, 0.0039, 0.0033], 6, tail_color, cap=True, ref=(0, 0, 1))

    def bead_color(p):
        return mix(COIN, GOLD, clamp((p[1] + 0.030) / 0.02) * 0.5)

    add_ellipsoid(mb, (0.049, -0.0235, 0.048), (0.0068, 0.0082, 0.0062), bead_color, segs=7, bands=4)
    add_ellipsoid(mb, (0.029, -0.0215, 0.058), (0.0062, 0.0076, 0.0058), bead_color, segs=7, bands=4)

    # Raised leather coin boss on the front, carrying the stamped coin.
    cx, cy = 0.0, -0.016
    BOSS_SEG = 24

    def boss_z(r):
        pts = [(0.0360, 0.0768), (0.0410, 0.0758), (0.0450, 0.0738), (0.0475, 0.0690), (0.0485, 0.0580)]
        if r <= pts[0][0]:
            return pts[0][1]
        for (r0, z0), (r1, z1) in zip(pts, pts[1:]):
            if r <= r0:
                return z1 + (z0 - z1) * (r - r1) / (r0 - r1)
        return pts[-1][1]

    boss_strips = [
        (0.0485, 0.0580, 0.0475, 0.0690, DEEP_DARK),
        (0.0475, 0.0690, 0.0450, 0.0738, mix(DEEP, OCHRE, 0.25)),
        (0.0450, 0.0738, 0.0410, 0.0758, mix(DEEP, OCHRE, 0.42)),
        (0.0410, 0.0758, 0.0360, 0.0768, mix(DEEP, OCHRE, 0.55)),
    ]
    for (r0, z0, r1, z1, c) in boss_strips:
        lathe_z_strip(mb, cx, cy, r0, z0, r1, z1, BOSS_SEG,
                      lambda th, r, z, p, c=c: mix(c, DEEP_DARK, 0.18 + 0.14 * sin(3 * th + r * 40)),
                      smooth=True)
    lathe_z_disc(mb, cx, cy, 0.0360, 0.0768, BOSS_SEG,
                 lambda th, r, z, p: mix(DEEP, "#c08c38", clamp((0.036 - r) / 0.012) * 0.35),
                 smooth=True)

    # Blanket stitches around the boss rim.
    for t in range(12):
        ang = tau * t / 12 + 0.12
        u = (cos(ang), sin(ang))
        v = (-sin(ang), cos(ang))
        r_in, r_out, hw = 0.0408, 0.0462, 0.0018
        quad = []
        for (rr, sgn) in ((r_in, -1), (r_out, -1), (r_out, 1), (r_in, 1)):
            px = cx + u[0] * rr + v[0] * hw * sgn
            py = cy + u[1] * rr + v[1] * hw * sgn
            quad.append(mb.add((px, py, boss_z(rr) + 0.0009), "#f0d08a"))
        mb.face(quad, False)

    # Stamped gold coin: rim, recessed field, embossed eight-point rosette.
    COIN_SEG = 24

    def metal_color(th, r, z, p, base, alt, k):
        return mix(base, alt, k * (0.5 + 0.5 * sin(3 * th + r * 70)))

    lathe_z_strip(mb, cx, cy, 0.0368, 0.0765, 0.0368, 0.0905, COIN_SEG,
                  lambda th, r, z, p: metal_color(th, r, z, p, COIN_RIM, COIN_DEEP, 0.5), smooth=True)
    lathe_z_strip(mb, cx, cy, 0.0368, 0.0905, 0.0350, 0.0930, COIN_SEG,
                  lambda th, r, z, p: mix(COIN_RIM, GOLD, 0.58), smooth=False)
    lathe_z_strip(mb, cx, cy, 0.0350, 0.0930, 0.0292, 0.0941, COIN_SEG,
                  lambda th, r, z, p: mix(GOLD, COIN, 0.38), smooth=False)
    lathe_z_strip(mb, cx, cy, 0.0292, 0.0941, 0.0268, 0.0922, COIN_SEG,
                  lambda th, r, z, p: mix(COIN_RIM, COIN_DEEP, 0.25), smooth=False)
    lathe_z_strip(mb, cx, cy, 0.0268, 0.0922, 0.0248, 0.0932, COIN_SEG,
                  lambda th, r, z, p: mix(COIN_RIM, GOLD, 0.35), smooth=False)
    lathe_z_disc(mb, cx, cy, 0.0248, 0.0922, COIN_SEG,
                 lambda th, r, z, p: mix(COIN, COIN_LIGHT, 0.25 + 0.15 * sin(2 * th + r * 160)),
                 smooth=False)

    # Eight-point stamped star, bevelled with a centre boss.
    star_pts = 16
    base_z, top_z = 0.0922, 0.0947
    ring_base, ring_top = [], []
    for i in range(star_pts):
        th = tau * i / star_pts + pi / 16
        rr = 0.0212 if i % 2 == 0 else 0.0088
        p_b = (cx + rr * cos(th), cy + rr * sin(th), base_z)
        rt = rr * (0.94 if i % 2 == 0 else 0.90)
        p_t = (cx + rt * cos(th), cy + rt * sin(th), top_z)
        c_b = mix(COIN_DEEP, GOLD, 0.35)
        c_t = mix(COIN_RIM, COIN_DEEP, 0.30 if i % 2 == 0 else 0.55)
        ring_base.append(mb.add(p_b, c_b))
        ring_top.append(mb.add(p_t, c_t))
    star_center = mb.add((cx, cy, top_z + 0.0002), mix(COIN_RIM, COIN_DEEP, 0.15))
    for i in range(star_pts):
        i2 = (i + 1) % star_pts
        mb.face((star_center, ring_top[i], ring_top[i2]), False)
        mb.face((ring_top[i], ring_base[i], ring_base[i2], ring_top[i2]), False)

    # Little stamped centre pip.
    lathe_z_strip(mb, cx, cy, 0.0048, top_z, 0.0038, top_z + 0.0005, 10,
                  lambda th, r, z, p: mix(COIN_RIM, COIN_LIGHT, 0.45), smooth=True)
    lathe_z_disc(mb, cx, cy, 0.0038, top_z + 0.0005, 10,
                 lambda th, r, z, p: COIN_LIGHT, smooth=True)

    # Humble stitched seam down the back of the pouch.
    def back_z(y):
        for (ya, _, rza, _), (yb, _, rzb, _) in zip(profile, profile[1:]):
            if ya <= y <= yb:
                return CZ - (rza + (rzb - rza) * (y - ya) / (yb - ya))
        return CZ - profile[-1][2]

    for idx in range(7):
        yc = -0.074 + idx * 0.0155
        hw, hh = 0.0013, 0.0047
        quad = []
        for (sx, sy) in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)):
            wy = yc + sy
            quad.append(mb.add((sx, wy, back_z(wy) - 0.0009), mix(DEEP, GOLD_LIGHT, 0.45)))
        mb.face(quad, False)

    return mb


# ---------------------------------------------------------------------------
# 2. Tied log bundle with end grain and worn bark
# ---------------------------------------------------------------------------
def build_log_bundle():
    mb = Builder("LogBundle")

    BARK_MID = "#8d6546"
    BARK_DARK = "#715039"
    BARK_DEEP = "#5f4634"
    BARK_LIGHT = "#a77a52"
    BARK_PALE = "#b88e61"
    LUMP_WOOD = "#c39a6c"
    END = "#e8cc9a"
    END_LIGHT = "#e5c68f"
    END_RING = "#b78b57"
    END_PITH = "#9d7448"
    END_PALE = "#ead0a0"
    CRACK = "#7c5a3c"
    TWINE = "#d4b586"
    TWINE_LIGHT = "#ead3a9"
    TWINE_DARK = "#9c7d52"

    SEG = 16

    def theta_of(k, seg=SEG):
        return tau * k / seg

    def end_radius_factor():
        return 0.86

    def lump(j, k, n_rings, seed):
        th = theta_of(k)
        edge = (j == 0 or j == n_rings - 1)
        near = (j == 1 or j == n_rings - 2)
        base = 0.86 if edge else (0.955 if near else 1.0)
        wave = 1.0
        if not edge:
            wave += 0.040 * sin(3.0 * th + seed + j * 0.55)
            wave += 0.022 * sin(7.0 * th - seed * 1.9 + j * 1.15)
            if not near:
                wave += 0.018 * sin(5.0 * th + j * 1.7 + seed * 0.7)
        return base * wave

    def ang_diff(a, b):
        return atan2(sin(a - b), cos(a - b))

    def bark_color(j, k, n_rings, seed, t, palette):
        th = theta_of(k)
        ridge = 0.5 + 0.5 * sin(2.6 * th + 0.62 * sin(t * 5.6 + seed) + seed * 1.7)
        band = 0.5 + 0.5 * sin(t * 14.0 + th * 1.7 + seed * 2.3)
        worn = 0.5 + 0.5 * sin(t * 19.0 - th * 2.4 + seed * 3.7 + j * 0.5)
        if palette == "dark":
            base = mix(BARK_DEEP, BARK_DARK, 0.12 + 0.78 * ridge)
            light, pale = BARK_MID, BARK_LIGHT
            wear_th, wear_t = 4.25, 0.38
        elif palette == "light":
            base = mix(BARK_MID, BARK_LIGHT, 0.12 + 0.80 * ridge)
            light, pale = BARK_PALE, LUMP_WOOD
            wear_th, wear_t = 0.40, 0.60
        else:
            base = mix(BARK_DARK, BARK_MID, 0.12 + 0.80 * ridge)
            light, pale = BARK_LIGHT, BARK_PALE
            wear_th, wear_t = 1.35, 0.46
        # Longitudinal streak variation: lighter raised cords, deeper furrows.
        if band > 0.58:
            base = mix(base, light, clamp((band - 0.58) / 0.42) * 0.62)
        elif band < 0.42:
            base = mix(base, BARK_DEEP, clamp((0.42 - band) / 0.42) * 0.42)
        if worn > 0.58:
            base = mix(base, light, clamp((worn - 0.58) / 0.42) * 0.82)
        # One soft scuffed patch of worn pale bark per log.
        wear = math.exp(-(ang_diff(th, wear_th) / 0.34) ** 2 - ((t - wear_t) / 0.16) ** 2)
        if wear > 0.08:
            base = mix(base, pale, clamp(wear) * 0.78)
        h = hashf(seed, j, k)
        if h > 0.83:
            base = mix(base, pale, 0.58)
        # Dark worn creases in the deepest valleys and at the cut ends.
        if ridge < 0.27:
            base = mix(base, BARK_DEEP, (0.27 - ridge) / 0.27 * 0.85)
        if j == 0 or j == n_rings - 1:
            base = mix(END_RING, MUD_EDGE, 0.55)
        elif j == 1 or j == n_rings - 2:
            base = mix(base, mix(BARK_LIGHT, LUMP_WOOD, 0.35), 0.45)
        return base

    MUD_EDGE = "#a9835b"

    def add_end_cap(cx0, cy, cz, rend, side_sign, x_end, seed):
        # side_sign: -1 for -X end face, +1 for +X end face
        x_face = x_end + side_sign * 0.0002
        fracs = [0.0, 0.22, 0.50, 0.78, 1.0]
        ring_cols = [END_PITH, END_LIGHT, END_RING, END, END_PALE]
        # centre vertex
        c_idx = mb.add((x_face, cy, cz), mix(END_PITH, END_RING, 0.35))
        ring_idx = []
        for fi, fr in enumerate(fracs):
            if fi == 0:
                ring_idx.append(None)
                continue
            ring = []
            for k in range(SEG):
                th = theta_of(k)
                lumping = lump(0, k, 9, seed)
                rr = rend * (lumping / end_radius_factor()) * fr
                y = cy + rr * cos(th)
                z = cz + rr * sin(th)
                base = ring_cols[fi]
                # Subtle growth-ring pigment variation around the disc.
                col = mix(base, mix(base, END_RING, 0.55), 0.35 * (0.5 + 0.5 * sin(2 * th + seed + fi)))
                ring.append(mb.add((x_face, y, z), col))
            ring_idx.append(ring)
        # centre fan
        for k in range(SEG):
            k2 = (k + 1) % SEG
            mb.face((c_idx, ring_idx[1][k], ring_idx[1][k2]), False)
        for fi in range(1, len(fracs) - 1):
            a, b = ring_idx[fi], ring_idx[fi + 1]
            for k in range(SEG):
                k2 = (k + 1) % SEG
                mb.face((a[k], a[k2], b[k2], b[k]), False)
        # Two radial cracks, painted slightly proud of the cut face.
        for cr in range(2):
            ang = seed * 1.7 + cr * 2.35 + 0.4
            r0, r1 = 0.26 * rend, 0.93 * rend
            hw0, hw1 = 0.070, 0.035
            p = []
            for (rr, da) in ((r0, -hw0), (r1, -hw1), (r1, hw1), (r0, hw0)):
                p.append(mb.add((x_face + side_sign * 0.0007, cy + rr * cos(ang + da), cz + rr * sin(ang + da)), CRACK))
            mb.face(tuple(p), False)

    logs = [
        # x0, x1, cy, cz, radius, seed, palette
        (-0.158, 0.159, -0.0180, 0.0330, 0.0305, 1.7, "warm"),
        (-0.155, 0.157, -0.0180, -0.0310, 0.0300, 4.3, "dark"),
        (-0.157, 0.156, 0.0475, 0.0005, 0.0310, 7.1, "light"),
    ]
    ts = [0.0, 0.04, 0.12, 0.28, 0.48, 0.68, 0.85, 0.96, 1.0]
    n_rings = len(ts)

    for (x0, x1, cy, cz, r, seed, palette) in logs:
        rings = []
        pts_per_ring = []
        for j, t in enumerate(ts):
            x = x0 + (x1 - x0) * t
            ring = []
            for k in range(SEG):
                th = theta_of(k)
                rr = r * lump(j, k, n_rings, seed)
                y = cy + rr * cos(th)
                z = cz + rr * sin(th)
                col = bark_color(j, k, n_rings, seed, t, palette)
                ring.append(mb.add((x, y, z), col))
            rings.append(ring)
        for j in range(n_rings - 1):
            a, b = rings[j], rings[j + 1]
            for k in range(SEG):
                k2 = (k + 1) % SEG
                mb.face((a[k], a[k2], b[k2], b[k]), True)
        # Flat, ring-banded end grain at both sawn faces.
        rend = r * end_radius_factor()
        add_end_cap(x0, cy, cz, rend, -1, x0, seed * 1.3 + 0.2)
        add_end_cap(x1, cy, cz, rend, 1, x1, seed * 2.1 + 1.1)

    # Bark knots: dark collar with a lighter heart, seated on the log surface.
    def add_bark_knot(log, t_pos, theta, size, seed):
        x0, x1, cy, cz, r = log[:5]
        x = x0 + (x1 - x0) * t_pos
        n = Vector((0.0, cos(theta), sin(theta)))
        et = Vector((0.0, -sin(theta), cos(theta)))
        ex = Vector((1.0, 0.0, 0.0))
        jf = t_pos * (n_rings - 1)
        j0 = int(clamp(jf, 1, n_rings - 2))
        lumping = lump(j0, int(round((theta % tau) / tau * SEG)) % SEG, n_rings, seed)
        surf = Vector((x, cy + r * lumping * cos(theta), cz + r * lumping * sin(theta)))
        c1 = surf - n * (size * 0.12)
        add_oriented_ellipsoid(mb, tuple(c1), (ex, et, n),
                               (size * 1.45, size * 1.25, size * 0.55),
                               lambda p: mix(BARK_DEEP, BARK_DARK, 0.35), segs=7, bands=4)
        c2 = surf + n * (size * 0.16)
        add_oriented_ellipsoid(mb, tuple(c2), (ex, et, n),
                               (size * 0.72, size * 0.62, size * 0.40),
                               lambda p: mix(BARK_LIGHT, LUMP_WOOD, 0.55), segs=7, bands=4)

    add_bark_knot(logs[0], 0.30, 1.10, 0.0095, 1.7)
    add_bark_knot(logs[1], 0.74, 3.70, 0.0090, 4.3)
    add_bark_knot(logs[2], 0.63, 0.50, 0.0090, 7.1)

    # Raised bark plates and worn pale flakes running along each log.
    def log_surface_point(log, t, theta, lift=0.0):
        x0, x1, cy, cz, r, seed, palette = log
        j = t * (n_rings - 1)
        e = min(j, n_rings - 1 - j)
        e = max(0.0, e)
        if e < 1.0:
            base = 0.86 + 0.095 * e
        else:
            base = 0.955 + 0.045 * min(1.0, e - 1.0)
        wave = 1.0
        if e > 0.01:
            wave += 0.040 * sin(3.0 * theta + seed + j * 0.55)
            wave += 0.022 * sin(7.0 * theta - seed * 1.9 + j * 1.15)
            if e > 1.0:
                wave += 0.018 * sin(5.0 * theta + j * 1.7 + seed * 0.7)
        rr = r * base * wave + lift
        return (x0 + (x1 - x0) * t, cy + rr * cos(theta), cz + rr * sin(theta))

    def add_bark_strip(log, t0, t1, theta, half_angle, height, c_edge, c_mid, c_tip):
        samples = 6
        rows = []
        for s in range(samples):
            u = s / (samples - 1)
            t = t0 + (t1 - t0) * u
            taper = max(0.0, sin(pi * u)) ** 0.38
            w = half_angle * max(0.32, taper)
            row = []
            for off in (-1.0, 0.0, 1.0):
                ang = theta + off * w
                if off == 0.0:
                    lift = 0.0007 + height * taper
                    col = mix(c_mid, c_tip, clamp(taper * 0.85))
                else:
                    lift = 0.0007 + height * 0.18 * taper
                    col = c_edge
                row.append(mb.add(log_surface_point(log, t, ang, lift), col))
            rows.append(row)
        for s in range(samples - 1):
            a, b = rows[s], rows[s + 1]
            mb.face((a[0], a[1], b[1], b[0]), True)
            mb.face((a[1], a[2], b[2], b[1]), True)

    BARK_CREASE = "#5b4232"
    add_bark_strip(logs[0], 0.42, 0.59, 2.42, 0.105, 0.0020, BARK_MID, BARK_LIGHT, BARK_PALE)
    add_bark_strip(logs[0], 0.09, 0.30, 1.28, 0.105, 0.0021, BARK_MID, BARK_DARK, BARK_DEEP)
    add_bark_strip(logs[0], 0.72, 0.92, 0.55, 0.095, 0.0020, BARK_MID, BARK_DARK, BARK_CREASE)
    add_bark_strip(logs[1], 0.42, 0.59, 0.80, 0.105, 0.0021, BARK_MID, BARK_DARK, BARK_DEEP)
    add_bark_strip(logs[1], 0.72, 0.92, 1.45, 0.100, 0.0020, BARK_DARK, BARK_MID, BARK_LIGHT)
    add_bark_strip(logs[1], 0.09, 0.30, 2.55, 0.105, 0.0020, BARK_MID, BARK_DARK, BARK_CREASE)
    add_bark_strip(logs[2], 0.42, 0.59, -0.30, 0.105, 0.0020, BARK_MID, BARK_LIGHT, BARK_PALE)
    add_bark_strip(logs[2], 0.72, 0.92, 1.00, 0.100, 0.0020, BARK_MID, BARK_DARK, BARK_DEEP)
    add_bark_strip(logs[2], 0.09, 0.30, 3.55, 0.100, 0.0020, BARK_MID, BARK_DARK, BARK_CREASE)

    # Twine bindings: two twisted loops around the stack, each knotted on top.
    STEPS = 32
    SIDES = 6

    for loop_id, (lx, phase) in enumerate(((-0.058, 0.0), (0.058, 1.2))):
        cy0, ry0, rz0, tube, wob = 0.01166, 0.07314, 0.0610, 0.0066, 0.0018
        rings = []
        for i in range(STEPS):
            th = tau * i / STEPS
            p = Vector((lx + wob * sin(2 * th + phase), cy0 + ry0 * cos(th), rz0 * sin(th)))
            t = Vector((wob * 2.0 * cos(2 * th + phase), -ry0 * sin(th), rz0 * cos(th))).normalized()
            e1 = Vector((1.0, 0.0, 0.0))
            e1 = (e1 - t * e1.dot(t)).normalized()
            e2 = t.cross(e1).normalized()
            ring = []
            for k in range(SIDES):
                a = tau * k / SIDES
                # One helical light cord over a darker groove reads as twisted twine.
                strand = cos(8 * th + a + phase)
                rad = tube * (1.0 + 0.10 * strand)
                p2 = p + e1 * (cos(a) * rad) + e2 * (sin(a) * rad)
                if strand < 0.0:
                    col = mix(TWINE, TWINE_DARK, -strand)
                else:
                    col = mix(TWINE, TWINE_LIGHT, strand)
                ring.append(mb.add(tuple(p2), col))
            rings.append(ring)
        for i in range(STEPS):
            r0, r1 = rings[i], rings[(i + 1) % STEPS]
            for k in range(SIDES):
                k2 = (k + 1) % SIDES
                mb.face((r0[k], r0[k2], r1[k2], r1[k]), True)

        # Knot and two short ends lying over the top log.
        kc = (lx, 0.0830, 0.0228)

        def knot_col(p, kc=kc):
            t = clamp(0.5 + (p[1] - kc[1]) / 0.015 + (p[2] - kc[2]) / 0.018)
            col = mix(TWINE_DARK, TWINE, 0.35 + 0.55 * t)
            return mix(col, TWINE_LIGHT, clamp(t - 0.55) * 0.85)

        add_oriented_ellipsoid(
            mb, kc,
            ((1, 0, 0), (0, cos(0.55), sin(0.55)), (0, -sin(0.55), cos(0.55))),
            (0.0125, 0.0085, 0.0072), knot_col, segs=8, bands=4)

        def tail_col(i, k, a, p):
            strand = cos(i * 1.5 + a + loop_id)
            if strand < 0.0:
                return mix(TWINE, TWINE_DARK, -strand)
            return mix(TWINE, TWINE_LIGHT, strand)

        for sgn in (-1, 1):
            pts = [(lx + sgn * 0.0015, 0.0810, 0.0270),
                   (lx + sgn * 0.0070, 0.0735, 0.0298),
                   (lx + sgn * 0.0125, 0.0650, 0.0322)]
            add_tube(mb, pts, [0.0042, 0.0038, 0.0030], 5, tail_col, cap=True, ref=(0, 0, 1))
            ex = pts[-1]
            add_ellipsoid(mb, (ex[0], ex[1] - 0.0005, ex[2] + 0.0006), (0.0042, 0.0038, 0.0038),
                          TWINE_LIGHT, segs=6, bands=3)

    return mb


# ---------------------------------------------------------------------------
# 3. Soft cream flour sack with wheat label
# ---------------------------------------------------------------------------
def build_flour_sack():
    mb = Builder("FlourSack")

    CLOTH = "#e9d9b8"
    # Kept just below the shared shader's warm-glow window so cloth stays cloth.
    LIGHT = "#e6dcc8"
    RIM_LIGHT = "#ede6d9"
    SHADE = "#cbb994"
    CAVITY = "#a28963"
    CAVITY_DEEP = "#8d7350"
    TIE = "#9c6b40"
    TIE_LIGHT = "#b88455"
    TIE_DARK = "#7f5431"
    LABEL = "#b58444"
    LABEL_LIGHT = "#c99a58"
    LABEL_DARK = "#966a36"
    FIELD = "#f1e9dc"
    FIELD_LIGHT = "#f5efe4"
    WHEAT = "#b58444"
    WHEAT_MID = "#c59246"
    WHEAT_LIGHT = "#d6ab5f"
    WHEAT_DARK = "#986830"
    WHEAT_DEEP = "#855a2a"
    SAGE = "#8f9b5c"
    SAGE_LIGHT = "#a7b076"
    SAGE_DARK = "#73804a"
    THREAD = "#e5c992"
    HEM_THREAD = "#bca47d"

    SEG = 36
    SUPER_N = 3.0

    # Outer silhouette: (y, rx, rz, pleat amplitude, pleat lobes).
    profile = [
        (-0.1195, 0.073, 0.0530, 0.000, 7),
        (-0.1160, 0.089, 0.0650, 0.000, 7),
        (-0.1030, 0.097, 0.0715, 0.000, 7),
        (-0.0780, 0.100, 0.0750, 0.000, 7),
        (-0.0450, 0.0995, 0.0750, 0.000, 7),
        (-0.0080, 0.0960, 0.0730, 0.000, 7),
        (0.0250, 0.0900, 0.0685, 0.010, 7),
        (0.0480, 0.0810, 0.0615, 0.025, 7),
        (0.0640, 0.0700, 0.0535, 0.045, 7),
        (0.0780, 0.0570, 0.0450, 0.070, 7),
        (0.0880, 0.0470, 0.0385, 0.095, 7),
        (0.0980, 0.0405, 0.0340, 0.115, 7),
        (0.1070, 0.0375, 0.0320, 0.105, 7),
        (0.1110, 0.0372, 0.0320, 0.095, 7),
        (0.1280, 0.0380, 0.0325, 0.060, 7),
        (0.1380, 0.0430, 0.0355, 0.090, 7),
        (0.1510, 0.0505, 0.0400, 0.120, 7),
        (0.1640, 0.0565, 0.0438, 0.150, 7),
        (0.1730, 0.0588, 0.0450, 0.150, 7),
    ]

    def body_point(th, y, rx, rz, amp, lobes, phase=0.55):
        c, s = cos(th), sin(th)
        ux = math.copysign(abs(c) ** (2.0 / SUPER_N), c)
        uz = math.copysign(abs(s) ** (2.0 / SUPER_N), s)
        pl = cos(lobes * th + phase)
        f = 1.0 + amp * pl
        # Gentle cloth unevenness, never baked shading.
        wav = 1.0 + 0.011 * sin(3 * th + y * 34.0 + 0.6) + 0.006 * sin(5 * th - y * 52.0)
        return (rx * ux * f * wav, y, rz * uz * f * wav), pl

    def cloth_color(x, y, z, th, amp, pl, ring_idx):
        front = clamp((z + 0.005) / 0.075)
        patch = 0.5 + 0.5 * sin(x * 24.0 + y * 16.0 + 0.4) * sin(y * 38.0 - x * 12.0 + 1.2)
        base = mix(CLOTH, LIGHT, 0.16 + 0.26 * patch + 0.12 * front)
        base = mix(base, SHADE, 0.08 + 0.08 * (0.5 + 0.5 * sin(2 * th - 0.4)))
        # Side seams at theta = 0 and pi read as stitched cloth joins.
        k = th / tau * SEG
        dseam = min(abs(k % SEG), abs(k % SEG - SEG), abs(k % SEG - SEG / 2.0))
        if dseam < 0.6:
            base = mix(base, SHADE, 0.38)
        elif dseam < 1.35:
            base = mix(base, SHADE, 0.16)
        # Dusty base contact pigment.
        if y < -0.106:
            base = mix(base, "#d3c19d", clamp((-0.106 - y) / 0.012) * 0.65)
        # Gathered pleats at the shoulder, cinch and ruffle.
        if amp > 0.004:
            kk = clamp((amp - 0.004) / 0.10)
            if pl > 0.10:
                base = mix(base, LIGHT if y < 0.126 else RIM_LIGHT, (pl - 0.10) * 0.85 * kk)
            elif pl < -0.10:
                base = mix(base, SHADE, (-pl - 0.10) * 1.0 * kk)
            else:
                base = mix(base, SHADE, 0.12 * kk)
        return base

    rings = []
    for ridx, (y, rx, rz, amp, lobes) in enumerate(profile):
        ring = []
        for i in range(SEG):
            th = tau * i / SEG
            (x, yy, z), pl = body_point(th, y, rx, rz, amp, lobes)
            ring.append(mb.add((x, yy, z), cloth_color(x, yy, z, th, amp, pl, ridx)))
        rings.append(ring)

    # Ruffled rim: playfully lobed, catching cream light on the lips.
    rim = []
    for i in range(SEG):
        th = tau * i / SEG
        pl = cos(7 * th + 0.55)
        f = 1.0 + 0.105 * pl
        y = 0.182 + 0.010 * cos(7 * th + 0.55)
        x, z = 0.0600 * f * cos(th), 0.0455 * f * sin(th)
        col = mix(RIM_LIGHT, LIGHT, 0.35)
        col = mix(col, SHADE, clamp(-pl) * 0.55)
        rim.append(mb.add((x, y, z), col))
    rings.append(rim)

    # Inner wall falling into the dark mouth of the sack.
    inner_specs = [
        (0.1710, 0.0500, 0.0390, 0.075),
        (0.1590, 0.0390, 0.0310, 0.045),
        (0.1490, 0.0240, 0.0195, 0.020),
    ]
    for idx, (y, rx, rz, amp) in enumerate(inner_specs):
        ring = []
        for i in range(SEG):
            th = tau * i / SEG
            (x, yy, z), pl = body_point(th, y, rx, rz, amp, 7)
            col = mix(SHADE, CAVITY, 0.5 + 0.25 * idx)
            col = mix(col, CAVITY_DEEP, clamp(0.4 + 0.3 * idx + 0.2 * (-pl)))
            ring.append(mb.add((x, yy, z), col))
        rings.append(ring)

    bot = mb.add((0.0, -0.1200, 0.0), "#c4b08c")
    inner_bot = mb.add((0.0, 0.1440, 0.0), CAVITY_DEEP)

    for i in range(SEG):
        i2 = (i + 1) % SEG
        mb.face((bot, rings[0][i2], rings[0][i]), True)
        mb.face((inner_bot, rings[-1][i], rings[-1][i2]), True)
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        for i in range(SEG):
            i2 = (i + 1) % SEG
            mb.face((a[i], a[i2], b[i2], b[i]), True)

    # Tied cloth band around the cinched neck.
    tie_rows = [
        (0.1102, 0.0390, 0.0334, 0.0),
        (0.1134, 0.0418, 0.0360, 0.22),
        (0.1196, 0.0432, 0.0372, 0.78),
        (0.1258, 0.0420, 0.0362, 0.24),
        (0.1298, 0.0392, 0.0336, 0.0),
    ]
    TIE_SEG = 30
    tie_rings = []
    for (y, rx, rz, light_t) in tie_rows:
        ring = []
        for i in range(TIE_SEG):
            th = tau * i / TIE_SEG
            f = 1.0 + 0.018 * sin(2 * th + 0.5)
            yy = y + 0.0007 * sin(3 * th + 0.9)
            x, z = rx * f * cos(th), rz * f * sin(th)
            col = mix(TIE_DARK, TIE, 0.25 + 0.7 * light_t)
            col = mix(col, TIE_LIGHT, light_t * (0.55 + 0.25 * sin(2 * th + 0.8)))
            ring.append(mb.add((x, yy, z), col))
        tie_rings.append(ring)
    for j in range(len(tie_rings) - 1):
        a, b = tie_rings[j], tie_rings[j + 1]
        for i in range(TIE_SEG):
            i2 = (i + 1) % TIE_SEG
            mb.face((a[i], a[i2], b[i2], b[i]), True)

    # Helper for the front-most cloth surface at (x, y), used by label and ties.
    def front_surface_z(x, y):
        if y <= profile[0][0]:
            rx, rz = profile[0][1], profile[0][2]
        elif y >= 0.173:
            rx, rz = 0.0588, 0.0450
        else:
            rx = rz = None
            for r0, r1 in zip(profile, profile[1:]):
                if r0[0] <= y <= r1[0]:
                    f = (y - r0[0]) / (r1[0] - r0[0])
                    rx = r0[1] + (r1[1] - r0[1]) * f
                    rz = r0[2] + (r1[2] - r0[2]) * f
                    break
        t = clamp(abs(x) / rx, 0.0, 0.999)
        return rz * (1.0 - t ** SUPER_N) ** (1.0 / SUPER_N)

    # Tie knot and two hanging ends with little frayed tassels.
    def tie_knot_color(p):
        t = clamp(0.45 + (p[1] - 0.119) / 0.022 + (p[0] - 0.014) / 0.05 * 0.2)
        col = mix(TIE_DARK, TIE, 0.3 + 0.7 * t)
        return mix(col, TIE_LIGHT, clamp(t - 0.5) * 0.8)

    add_ellipsoid(mb, (0.014, 0.1200, 0.0406), (0.0115, 0.0100, 0.0082), tie_knot_color, segs=8, bands=4)

    def tie_tail_color(i, k, a, p):
        strand = 0.5 + 0.5 * sin(i * 1.2 + 3 * a + 0.9)
        col = mix(TIE, TIE_LIGHT, max(0.0, strand - 0.2) * 0.82)
        return mix(col, TIE_DARK, max(0.0, 0.28 - strand) * 0.88)

    def tail_path(controls, z_extra):
        pts = []
        for (x, y) in controls:
            if y >= 0.110:
                z = 0.0372 + z_extra
            else:
                z = front_surface_z(x, y) + z_extra
            pts.append((x, y, z))
        return pts

    controls_a = [(0.019, 0.1190), (0.026, 0.1080), (0.030, 0.0950), (0.031, 0.0815), (0.028, 0.0685)]
    pts_a = tail_path(controls_a, 0.0062)
    pts_a[0] = (pts_a[0][0], pts_a[0][1], 0.0410)
    add_tube(mb, pts_a, [0.0042, 0.0041, 0.0038, 0.0034, 0.0028], 6, tie_tail_color, cap=True, ref=(0, 0, 1))
    controls_b = [(0.010, 0.1200), (0.017, 0.1090), (0.020, 0.0960), (0.018, 0.0830), (0.012, 0.0700)]
    pts_b = tail_path(controls_b, 0.0058)
    pts_b[0] = (pts_b[0][0], pts_b[0][1], 0.0408)
    add_tube(mb, pts_b, [0.0040, 0.0039, 0.0036, 0.0032, 0.0026], 6, tie_tail_color, cap=True, ref=(0, 0, 1))

    for (px, py, pz), rad in (((pts_a[-1][0], pts_a[-1][1] - 0.001, pts_a[-1][2] + 0.0005), 0.0046),
                              ((pts_b[-1][0], pts_b[-1][1] - 0.001, pts_b[-1][2] + 0.0005), 0.0042)):
        add_ellipsoid(mb, (px, py, pz), (rad, rad * 1.05, rad), tie_knot_color, segs=7, bands=4)
        # Short flared tassel skirt.
        end = (px, py - 0.002, pz)
        skirt = [(px, py - 0.003, pz), (px + 0.0005, py - 0.011, pz + 0.0004)]
        add_tube(mb, skirt, [rad * 0.62, rad * 1.08], 6, TIE_LIGHT, cap=True, ref=(0, 0, 1))

    # ---- Woven label patch with stitched border and wheat emblem ----
    LCX, LCY = 0.0, -0.0220
    LRX, LRY = 0.0560, 0.0400
    L_SEG = 24
    FIELD_LIFT = 0.0021

    def label_point(dx, dy, lift):
        wx, wy = LCX + dx, LCY + dy
        return (wx, wy, front_surface_z(wx, wy) + lift)

    def label_ring(radius_frac, lift, color_fn):
        pts = []
        for i in range(L_SEG):
            th = tau * i / L_SEG
            dx = LRX * radius_frac * cos(th)
            dy = LRY * radius_frac * sin(th)
            pts.append(mb.add(label_point(dx, dy, lift), color_fn(th, radius_frac)))
        return pts

    def label_strip(r0, l0, c0, r1, l1, c1):
        a = label_ring(r0, l0, c0)
        b = label_ring(r1, l1, c1)
        for i in range(L_SEG):
            i2 = (i + 1) % L_SEG
            mb.face((a[i], a[i2], b[i2], b[i]), True)

    label_strip(1.040, 0.0008, lambda th, r: mix(LABEL_DARK, SHADE, 0.25 + 0.08 * sin(3 * th)),
                1.000, 0.0033, lambda th, r: mix(LABEL, LABEL_DARK, 0.12 + 0.10 * sin(3 * th + 0.5)))
    label_strip(1.000, 0.0033, lambda th, r: mix(LABEL, LABEL_LIGHT, 0.25 + 0.18 * sin(2 * th + 1.0)),
                0.865, 0.0035, lambda th, r: mix(LABEL, LABEL_LIGHT, 0.30 + 0.16 * sin(2 * th + 1.0)))
    label_strip(0.865, 0.0035, lambda th, r: mix(LABEL_DARK, LABEL, 0.35),
                0.815, FIELD_LIFT, lambda th, r: mix(FIELD, SHADE, 0.28))
    label_strip(0.815, FIELD_LIFT, lambda th, r: mix(FIELD, FIELD_LIGHT, 0.22 + 0.16 * sin(2 * th + 0.4)),
                0.500, FIELD_LIFT + 0.0003, lambda th, r: mix(FIELD, FIELD_LIGHT, 0.16 + 0.16 * sin(2 * th + 0.4)))
    center = mb.add(label_point(0.0, 0.0, FIELD_LIFT + 0.0004), FIELD_LIGHT)
    inner_ring = label_ring(0.500, FIELD_LIFT + 0.0003, lambda th, r: mix(FIELD, FIELD_LIGHT, 0.28))
    for i in range(L_SEG):
        mb.face((center, inner_ring[i], inner_ring[(i + 1) % L_SEG]), True)

    # Blanket stitches around the label border.
    for t in range(16):
        ang = tau * t / 16 + 0.10
        r0, r1, hw = 0.885, 0.978, 0.031
        quad = []
        for (rr, da) in ((r0, -hw), (r1, -hw * 0.85), (r1, hw * 0.85), (r0, hw)):
            a = ang + da
            quad.append(mb.add(label_point(LRX * rr * cos(a), LRY * rr * sin(a), 0.0039),
                               "#e5c992" if t % 3 else "#dabf8c"))
        mb.face(quad, False)

    # Embossed emblem sits on the recessed cream field.
    def dp(dx, dy, lift):
        return label_point(dx, dy, FIELD_LIFT + 0.0002 + lift)

    # Curved central stem.
    def stem_x(dy):
        # dy runs from -0.027 to 0.0245
        t = clamp((dy + 0.027) / 0.0515)
        return -0.0018 + 0.0046 * t + 0.0012 * sin(t * pi * 1.8)

    stem_samples = 7
    left, right = [], []
    for s in range(stem_samples):
        t = s / (stem_samples - 1)
        dy = -0.027 + 0.0515 * t
        dx = stem_x(dy)
        # slope for perpendicular width
        dnext = stem_x(dy + 0.002) - stem_x(dy - 0.002)
        nlen = sqrt(1.0 + (dnext / 0.004) ** 2)
        px, py = 1.0 / nlen, -(dnext / 0.004) / nlen
        w = 0.0017 + 0.0015 * (1.0 - t)
        col = mix(WHEAT_DEEP, WHEAT, t * 0.8 + 0.15)
        left.append(mb.add(dp(dx - px * w, dy - py * w, 0.0011), col))
        right.append(mb.add(dp(dx + px * w, dy + py * w, 0.0011), col))
    for s in range(stem_samples - 1):
        mb.face((left[s], left[s + 1], right[s + 1], right[s]), False)

    # Embossed teardrop grains.
    def add_grain(cx, cy, ax, ay, length, width, tone_a, tone_b):
        al = sqrt(ax * ax + ay * ay)
        ax, ay = ax / al, ay / al
        px, py = -ay, ax
        L, W = length, width
        local = [
            (-0.50 * L, 0.0),
            (-0.16 * L, -0.46 * W),
            (0.18 * L, -0.50 * W),
            (0.50 * L, 0.0),
            (0.18 * L, 0.50 * W),
            (-0.16 * L, 0.46 * W),
        ]
        top, base = [], []
        for idx, (u, v) in enumerate(local):
            dx = cx + ax * u + px * v
            dy = cy + ay * u + py * v
            if idx == 3:
                tc = WHEAT_LIGHT
            elif idx in (1, 5):
                tc = WHEAT_MID if tone_a != tone_b else tone_b
            elif idx == 0:
                tc = WHEAT_DARK
            else:
                tc = tone_a
            top.append(mb.add(dp(dx, dy, 0.0040), tc))
            base.append(mb.add(dp(dx, dy, 0.0001), WHEAT_DEEP))
        tc = mb.add(dp(cx, cy, 0.0045), mix(WHEAT_LIGHT, WHEAT_MID, 0.35))
        for i in range(6):
            i2 = (i + 1) % 6
            mb.face((tc, top[i], top[i2]), False)
            mb.face((top[i], base[i], base[i2], top[i2]), False)

    grain_dys = [-0.0055, 0.0005, 0.0065, 0.0125, 0.0185]
    for gi, dy in enumerate(grain_dys):
        sx = stem_x(dy)
        for sgn in (-1, 1):
            # Grain points outward and upward from the stem.
            ax, ay = sgn * 0.62, 0.785
            px, py = -ay * sgn, ax * sgn
            cx = sx + sgn * (0.0064 + 0.0004 * (gi / 4.0)) + ax * 0.0015
            cy = dy + 0.0032
            tone_a = WHEAT if (gi + (sgn > 0)) % 2 else WHEAT_MID
            add_grain(cx, cy, ax, ay, 0.0148, 0.0082, tone_a, WHEAT_MID)

    # Terminal grain at the ear's tip.
    tx = stem_x(0.0245)
    add_grain(tx, 0.0245, 0.10, 0.995, 0.0126, 0.0076, WHEAT_MID, WHEAT)

    # Fine wheat awns fanning above the ear (kept inside the border).
    for (dx0, dy0, dx1, dy1) in [(-0.0030, 0.0225, -0.0105, 0.0310),
                                 (-0.0010, 0.0275, -0.0030, 0.0320),
                                 (0.0030, 0.0280, 0.0060, 0.0322),
                                 (0.0055, 0.0235, 0.0120, 0.0308)]:
        w = 0.00085
        p0 = stem_x(dy0) if abs(dx0) < 0.004 and dy0 < 0.026 else dx0
        a = mb.add(dp(p0 - w, dy0, 0.0028), WHEAT)
        b = mb.add(dp(p0 + w, dy0, 0.0028), WHEAT)
        c = mb.add(dp(dx1, dy1, 0.0022), WHEAT_LIGHT)
        mb.face((a, b, c), False)

    # Two sage leaves curving out from the stem base.
    def add_leaf(centerline, widths):
        n = len(centerline)
        mid, side_a, side_b = [], [], []
        for s, (dx, dy) in enumerate(centerline):
            if s == 0:
                tx, ty = centerline[1][0] - dx, centerline[1][1] - dy
            elif s == n - 1:
                tx, ty = dx - centerline[s - 1][0], dy - centerline[s - 1][1]
            else:
                tx, ty = centerline[s + 1][0] - centerline[s - 1][0], centerline[s + 1][1] - centerline[s - 1][1]
            ln = sqrt(tx * tx + ty * ty)
            tx, ty = tx / ln, ty / ln
            px, py = -ty, tx
            w = widths[s]
            t = s / (n - 1)
            col = mix(SAGE_DARK, SAGE, clamp(0.15 + t * 1.1))
            col = mix(col, SAGE_LIGHT, clamp(t - 0.35) * 0.8)
            ccol = mix(SAGE, SAGE_LIGHT, clamp(0.25 + t * 0.8))
            side_a.append(mb.add(dp(dx + px * w, dy + py * w, 0.0010), col))
            side_b.append(mb.add(dp(dx - px * w, dy - py * w, 0.0010), col))
            mid.append(mb.add(dp(dx, dy, 0.0014), ccol))
        for s in range(n - 1):
            mb.face((side_a[s], side_a[s + 1], mid[s + 1], mid[s]), False)
            mb.face((mid[s], mid[s + 1], side_b[s + 1], side_b[s]), False)

    add_leaf([(-0.0015, -0.0265), (-0.0080, -0.0200), (-0.0155, -0.0125), (-0.0220, -0.0035), (-0.0250, 0.0060)],
             [0.0014, 0.0030, 0.0040, 0.0032, 0.0006])
    add_leaf([(0.0005, -0.0265), (0.0075, -0.0195), (0.0160, -0.0115), (0.0230, -0.0030), (0.0265, 0.0055)],
             [0.0014, 0.0030, 0.0040, 0.0030, 0.0006])

    # Tiny binding band across the stem base.
    band = [(-0.0052, -0.0242), (0.0050, -0.0242), (0.0046, -0.0212), (-0.0048, -0.0212)]
    mb.face(tuple(mb.add(dp(dx, dy, 0.0020), WHEAT_DARK if i % 2 else WHEAT) for i, (dx, dy) in enumerate(band)), False)

    # Stitched bottom hem across the front of the sack.
    for t in range(10):
        cxh = -0.054 + t * 0.012
        cyh = -0.105
        half_len, half_w = 0.0042, 0.00115
        quad = []
        for (sx, sy) in ((-half_len, -half_w), (half_len, -half_w), (half_len, half_w), (-half_len, half_w)):
            wx, wy = cxh + sx, cyh + sy
            quad.append(mb.add((wx, wy, front_surface_z(wx, wy) + 0.0009), HEM_THREAD))
        mb.face(quad, False)

    # Small hand-mended cloth patch below the label on the left hip.
    PCX, PCY, PROT = -0.063, -0.084, -0.16

    def patch_pt(u, v, lift):
        x = PCX + u * cos(PROT) - v * sin(PROT)
        y = PCY + u * sin(PROT) + v * cos(PROT)
        return (x, y, front_surface_z(x, y) + 0.0019 + lift)

    half = 0.0135
    for gy in range(2):
        for gx in range(2):
            tone = "#b9b88f" if (gx + gy) % 2 == 0 else "#c6c49c"
            quad = []
            for (u, v) in ((-half + gx * half, -half + gy * half),
                           (-half + (gx + 1) * half, -half + gy * half),
                           (-half + (gx + 1) * half, -half + (gy + 1) * half),
                           (-half + gx * half, -half + (gy + 1) * half)):
                quad.append(mb.add(patch_pt(u * 0.94, v * 0.94, 0.0), tone))
            mb.face(quad, False)
    # Cross stitches over the mend.
    for (u0, v0, u1, v1) in ((-0.0098, -0.0098, 0.0098, 0.0098), (-0.0098, 0.0098, 0.0098, -0.0098)):
        du, dv = u1 - u0, v1 - v0
        ln = sqrt(du * du + dv * dv)
        pu, pv = -dv / ln * 0.00125, du / ln * 0.00125
        quad = []
        for (uu, vv) in ((u0 - pu, v0 - pv), (u1 - pu, v1 - pv), (u1 + pu, v1 + pv), (u0 + pu, v0 + pv)):
            quad.append(mb.add(patch_pt(uu, vv, 0.0009), "#8c7050"))
        mb.face(quad, False)
    # Four corner tacks holding the patch.
    for (su, sv) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        u, v = su * 0.0120, sv * 0.0120
        quad = []
        for (du, dv) in ((-0.0015, -0.0015), (0.0015, -0.0015), (0.0015, 0.0015), (-0.0015, 0.0015)):
            quad.append(mb.add(patch_pt(u + du, v + dv, 0.0010), "#937656"))
        mb.face(quad, False)

    return mb


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------
def fit_bounds(mb, target_min, target_max):
    mn = [min(p[i] for p in mb.game) for i in range(3)]
    mx = [max(p[i] for p in mb.game) for i in range(3)]
    for i in range(3):
        span = mx[i] - mn[i]
        if span < 1e-9:
            raise ValueError(f"{mb.name}: degenerate axis {i}")
        tspan = target_max[i] - target_min[i]
        scale = tspan / span
        for vi, p in enumerate(mb.game):
            q = list(p)
            q[i] = target_min[i] + (p[i] - mn[i]) * scale
            mb.game[vi] = tuple(q)
    return mn, mx


def make_object(mb, sharp_angle_deg=55.0):
    tmin, tmax = TARGET_BOUNDS[mb.name]
    src_min, src_max = fit_bounds(mb, tmin, tmax)
    verts = [(x, -z, y) for (x, y, z) in mb.game]
    mesh = bpy.data.meshes.new(mb.name)
    mesh.from_pydata(verts, [], mb.faces)
    mesh.update()

    # Per-vertex flat pigment in sRGB (Blender stores scene-linear for glTF COLOR_0).
    colors = mesh.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="POINT")
    for datum, pig in zip(colors.data, mb.colors):
        datum.color_srgb = (*[v / 255.0 for v in h2rgb(pig)], 1.0)
    mesh.color_attributes.active_color = colors
    mesh.color_attributes.render_color_index = 0

    for poly, sm in zip(mesh.polygons, mb.smooth):
        poly.use_smooth = sm

    # Orient every closed shell outward without touching vertex order or layers.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    mesh.set_sharp_from_angle(angle=radians(sharp_angle_deg))

    obj = bpy.data.objects.new(mb.name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    return obj, src_min, src_max


def triangle_count(obj):
    return sum(len(poly.vertices) - 2 for poly in obj.data.polygons)


def decimate_to_budget(obj, budget):
    if triangle_count(obj) <= budget:
        return triangle_count(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    tris = triangle_count(obj)
    for _ in range(6):
        if tris <= budget:
            break
        mod = obj.modifiers.new("Budget Decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.0005, (budget - 2) / float(max(tris, 1)))
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.validate()
        obj.data.update()
        reduced = triangle_count(obj)
        if reduced >= tris:
            break
        tris = reduced
    return tris


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    builders = [build_pouch(), build_log_bundle(), build_flour_sack()]
    objs = []
    for mb in builders:
        obj, src_min, src_max = make_object(mb)
        decimate_to_budget(obj, TARGET_TRIS_PER_MESH)
        objs.append(obj)
        mesh = obj.data
        tris = sum(len(p.vertices) - 2 for p in mesh.polygons)
        gmin = [min(p[i] for p in mb.game) for i in range(3)]
        gmax = [max(p[i] for p in mb.game) for i in range(3)]
        print(f"{obj.name}: {len(mesh.vertices)} verts, {tris} tris "
              f"(budget {TARGET_TRIS_PER_MESH}), "
              f"authored {tuple(round(v, 4) for v in src_min)}..{tuple(round(v, 4) for v in src_max)}, "
              f"bounds {tuple(round(v, 4) for v in gmin)}..{tuple(round(v, 4) for v in gmax)}")

    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_tangents=False,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_attributes=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )
    print(f"Wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
