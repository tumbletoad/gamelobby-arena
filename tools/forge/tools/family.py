"""Parts that every tool shares: the closed handle, the dial that faces its holder, small fittings."""
import math
import numpy as np
from mathutils import Matrix, Vector
from kit import *

RAKE = -9  # degrees that the handle leans back

# The rule of the family: flat machined blocks with firm bevels, graphite and blackened steel as the mass, matte grey paint on
# screwed panels only, chips only where hands and floors touch, brass only for the ring of the gauge and one fitting, a small
# gauge sunk into the back plate. It is the work of the people who also built the armour of the runners.


def block(half, low, high, corner=8, foot=6, x=0):
    """Section of a machined bar across the tool: a rectangle with cut corners."""
    return [(x - half, low + foot, 1.2), (x - half, high - corner, 1.2), (x - half + corner, high, 1.2), (x + half - corner, high, 1.2), (x + half, high - corner, 1.2), (x + half, low + foot, 1.2), (x + half - foot, low, 1.2), (x - half + foot, low, 1.2)]


def back_plate(t, y, half, low, high, z, thick=11, R=10.5, corner=9, mat='dark', screws=True):
    """Closes the rear of a tool. The gauge lies in a well, behind the face of the plate."""
    plate = ext('y', block(half, low, high, corner, 8), y - thick, y, 1.4)
    plate = cut(plate, cyl('y', (0, z), y - thick - 5, y - thick + 7.5, R + 3.4, .6), k=1.2)
    plate = cut(plate, ext('y', [(-half * .62, low + 7, 2), (half * .62, low + 7, 2), (half * .52, z - R - 9, 2), (-half * .52, z - R - 9, 2)], y - thick - 5, y - thick + 2.2, .4), k=.8) if z - R - 9 > low + 12 else plate
    t.cast('back', plate, mat, tris=900, voxel=.6, paint={'wear': .15, 'grain': lambda p, n: p[2] + p[0] * .05})
    dial(t, 'dial', (0, y - thick + 6.6, z), (0, -1, 0), R)
    if screws:
        t.bolts('backbolt', [(s * (half - 7.5), y - thick, w) for s in (-1, 1) for w in (low + 13, high - 13)], (0, -1, 0), size=4.4, kind='cap', mat='dark')


def handle(t, top=36, bow=76, trigger_y=39):
    """Closed handle, the same on every tool so one hand pose fits all. The palm centre is the origin."""
    inside = max(top, 32)  # The core always runs up into the body.
    core = turn(ext('x', [(-21, inside + 6, 4), (16, inside + 6, 4), (15, 18, 14), (17, -18, 30), (14, -52, 20), (17, -76, 6), (-20, -78, 9), (-22, -46, 30), (-18, 4, 40)], -16.5, 16.5, 11.5), 'x', RAKE)
    pads = turn(ribs(turn(core, 'x', -RAKE), 'z', 6.2, 1.5, -66, 22, .35), 'x', RAKE)
    t.cast('grip', core, 'rubber', tris=1500, fine=pads, paint={'wear': near((0, -16, 24), 10, 46)}, texel=.8)
    strap = turn(cut(ext('x', [(-24.5, inside + 8, 4), (-12, inside + 8), (-12, -80), (-23, -80, 6), (-25, -46, 30), (-21, 4, 40)], -8, 8, 2.4), ext('x', [(-19.5, inside + 20), (20, inside + 20), (20, -90), (-18, -90), (-20, -46, 30), (-16, 4, 40)], -20, 20, .5)), 'x', RAKE)
    t.cast('strap', strap, 'dark', tris=420, paint={'wear': near((0, -24, 12), 14, 60)}, texel=.8)
    bowl = ext('x', [(-14, -92, 9), (bow - 14, -92, 20), (bow + 2, top - 4, 6), (bow + 2, top + 8), (bow - 9, top + 8), (bow - 9, top - 4, 6), (bow - 23, -82, 12), (-6, -82, 3), (-6, -74), (-14, -74)], -8, 8, 3.6)
    foot = turn(ext('x', [(-24, -74, 5), (19, -74, 5), (17, -90, 7), (-21, -90, 7)], -15, 15, 5), 'x', RAKE)
    t.cast('bow', join(bowl, foot, k=6), 'dark', tris=1100, paint={'wear': strongest(near((0, bow - 5, -60), 10, 44), near((0, -10, -90), 8, 30))}, texel=.8)
    t.node('trigger', (0, trigger_y - 4, 30))
    blade = cut(ext('x', [(trigger_y - 8, 36, 2), (trigger_y + 5, 36, 2), (trigger_y + 4, 22, 12), (trigger_y + 10, 3, 4), (trigger_y + 5, 1, 2), (trigger_y - 4, 20, 12)], -6, 6, 2.2), k=0)
    t.cast('trigger', blade, 'steel', 'trigger', tris=260, paint={'wear': 1.0}, texel=.8)
    t.bolts('bowbolt', [(8.6, bow - 6, top - 6)], (1, 0, 0), size=5, kind='cap', mat='dark')
    t.mirror('bowbolt')
    t.point('grip_r', (0, 0, 0), (0, 1, 0))


def dial(t, name, at, direction, R, up=(0, 0, 1), sweep=(-125, 125), low=.22, ticks=11, node='body', mat='brass'):
    """Round gauge. Its needle is a node that turns about its own Z, clockwise for the reader from sweep[0] to sweep[1]."""
    m = frame(at, direction, up)
    d = Vector(direction).normalized()
    a = Vector(at)
    t.lathe(name + '_bezel', [(-5, R - 1), (-5, R + 2.2, 1), (2, R + 2.6, 1.2), (4.4, R + .6, 1.4), (4.4, R - 2.2, .8), (.6, R - 2.6)], at, direction, mat, node, seg=36, steps=2, texel=1.3, paint={'wear': .35})
    t.lathe(name + '_face', [(0, R - 1.4), (.6, 0)], at, direction, 'face', node, seg=36, closed=False, texel=1.6)
    marks = []
    for i in range(ticks):
        f = i / (ticks - 1)
        ang = math.radians(90 - (sweep[0] + (sweep[1] - sweep[0]) * f))
        major = i % 5 == 0
        r0, r1, w = R * (.60 if major else .70), R * .84, R * (.050 if major else .026)
        q = m @ Matrix.Rotation(ang, 4, 'Z')
        marks.append(prism_mesh('t', [(r0, -w), (r1, -w), (r1, w), (r0, w)], .4, .85, 0, 1, q, 'z'))
    t.etch(name + '_ticks', name + '_face', merged(name + '_ticks', marks))
    arc = [math.radians(90 - (sweep[0] + (sweep[1] - sweep[0]) * low * k / 8)) for k in range(9)]
    zone = [(R * .84 * math.cos(x), R * .84 * math.sin(x)) for x in arc] + [(R * .74 * math.cos(x), R * .74 * math.sin(x)) for x in reversed(arc)]
    t.etch(name + '_low', name + '_face', prism_mesh(name + '_low', zone, .3, .7, 0, 1, m, 'z'), 'warn')
    t.node(name, tuple(a), node)
    t.nodes[name]['axis'] = tuple(d)
    needle = prism_mesh('n', [(-R * .05, -R * .22), (R * .05, -R * .22), (R * .035, R * .3), (R * .012, R * .78), (-R * .012, R * .78), (-R * .035, R * .3)], 1.4, 2.2, .1, 1, m, 'z')
    hub = lathe_mesh('n', [(1.0, R * .12), (3.0, R * .10), (3.0, 0)], 12, 1, m, False)
    t.pair(name + '_needle', merged(name + '_needle.hi', [needle.copy(), hub.copy()]), merged(name + '_needle.lo', [needle, hub]), 'needle', name, 1.2)
    t.lathe(name + '_glass', [(2.6, R - 1.8), (4.2, R * .6), (4.8, 0)], at, direction, 'glass', node, seg=32, closed=False)


def fore_grip(t, top, bottom, R=15.5, name='fore', node='body', cap='dark'):
    """Rubber handle for the supporting hand."""
    a, b = Vector(top), Vector(bottom)
    L = (b - a).length
    prof = [(0, 0), (0, R - 2, 1), (6, R, 3), (L * .5, R + 1.6, 40), (L - 6, R, 3), (L, R - 2, 1), (L, 0)]
    fine = [(0, 0), (0, R - 2, 1), (5, R, 2)]
    n = int((L - 18) / 6.2)
    for i in range(n):
        z = 9 + i * 6.2
        s = R + 1.6 * math.sin(math.pi * z / L)
        fine += [(z, s, .8), (z + 1.0, s - 1.6, .4), (z + 2.6, s - 1.6, .4), (z + 3.6, s, .8)]
    fine += [(L - 5, R, 2), (L, R - 2, 1), (L, 0)]
    t.lathe(name, prof, a, b - a, 'rubber', node, seg=20, steps=2, texel=.8, hi_profile=fine)
    t.lathe(name + '_cap', [(0, 0), (0, R + 1, 1), (6, R + 1, 2), (9, R - 5, 2), (9, 0)], b, b - a, cap, node, seg=20, steps=1, texel=.7, paint={'wear': .5})


def oil_cup(t, name, at, direction=(0, 0, 1), node='body', s=1.0):
    t.lathe(name, [(0, 0), (0, 3.2 * s), (3 * s, 3.2 * s), (3 * s, 5.2 * s, .6), (10 * s, 5.2 * s, .8), (10.6 * s, 6 * s, .5), (13 * s, 6 * s, .8), (15 * s, 3 * s, 2), (15 * s, 0)], at, direction, 'dark', node, seg=14, texel=.8, paint={'wear': .5})


def pipe(t, name, points, r=1.7, mat='copper', node='body', sides=7, per=6, texel=.7):
    t.sweep(name, curve(points, per), r, mat, node, sides, hi_path=curve(points, per * 3), texel=texel)


def coil_path(axis, c, lo, hi, R, turns, per=14, R2=None, phase=0.0, dense=40):
    return helix(axis, c, lo, hi, R, turns, per, phase, R2), helix(axis, c, lo, hi, R, turns, dense, phase, R2)
