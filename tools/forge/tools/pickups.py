"""Everything that lies in the arena apart from the tools, and the charge that is thrown.
Each item stands on its own place along X and becomes a node at the origin. Shapes first: a cross, a shield, a pair of spools."""
from family import *

ENAMEL = 'ivory'
CAGE = 3.5  # mm, larger than for the tools because the items are
REACH = 90
PACK = 'AABB'
SPILL = False
ITEMS = {'charge': 0, 'health_small': 700, 'health_large': 1700, 'shield': 2700, 'charges': 3600, 'marker': 5000}


def spool(t, x, y, z, s, node, name, first=None):
    """The thrown charge: a steel drum between two rubber tyres. The band around its waist is the fuse."""
    if first:
        shift_ = Matrix.Translation((x, y, z)) @ Matrix.Scale(s, 4)
        for k in ('core', 'tyre', 'tyre#m', 'hub', 'hub#m', 'cage', 'fuse'):
            t.again(f'{name}_{k}', f'{first}_{k}', shift_, node)
        return
    a = (0, 0, 1)
    t.lathe(name + '_core', [(-34, 0), (-34, 27, 2), (-22, 27, 2), (-19, 23, 2), (-11, 23, 1), (-11, 20.5, .5), (11, 20.5, .5), (11, 23, 1), (19, 23, 2), (22, 27, 2), (34, 27, 2), (34, 0)], (0, 0, 0), a, 'dark', node, seg=28, paint={'wear': .4})
    tyre = [(20, 26), (20, 38, 4), (24, 43, 5), (38, 43, 5), (42, 38, 4), (42, 26)]
    fine = [(20, 26), (20, 38, 4), (24, 43, 3)] + [q for k in range(3) for q in ((26.2 + k * 4, 43.4, .5), (27.4 + k * 4, 41.6, .5), (28.8 + k * 4, 41.6, .5), (30 + k * 4, 43.4, .5))] + [(38.5, 43, 3), (42, 38, 4), (42, 26)]
    t.lathe(name + '_tyre', tyre, (0, 0, 0), a, 'rubber', node, seg=28, steps=2, closed=False, hi_profile=fine, paint={'wear': .5})
    t.lathe(name + '_hub', [(33, 26.4), (40, 26.4, 1), (41, 22, 1), (39, 20, 1), (39, 12, 1), (45, 10, 2), (45, 0)], (0, 0, 0), a, 'brass', node, seg=24, closed=False, paint={'wear': .6})
    t.cast(name + '_cage', join(*[box((25.5 * math.cos(q), 25.5 * math.sin(q), 0), (6, 6, 38), 1.6) for q in [i * math.pi / 2 for i in range(4)]], k=0), 'steel', node, tris=260, voxel=.5, paint={'wear': .5})
    t.node(name + '_fuse', (0, 0, 0), node)
    t.lathe(name + '_fuse', [(-10.6, 20.8), (-10.6, 22.6, .8), (10.6, 22.6, .8), (10.6, 20.8)], (0, 0, 0), a, 'fuse', name + '_fuse', seg=28, closed=False)
    for part in ('_tyre', '_hub'):
        t.again(name + part + '#m', name + part, Matrix.Scale(-1, 4, (0, 0, 1)))


def health(t, node, x, z, reach, R, big):
    """A six-way pipe cross, so it is a plus from every side. The glass sleeves glow while it can be taken."""
    c = (x, 0, z)
    t.node(node, (x, 0, 0), None)
    arms = []
    for axis in 'xyz':
        k = AXES[axis]
        cc = (c[k[1]], c[k[2]])
        arms.append(cyl(axis, cc, c[k[0]] - R * 1.95, c[k[0]] + R * 1.95, R, 3))
        arms += [cyl(axis, cc, c[k[0]] + s * R * 1.8 - R * .16, c[k[0]] + s * R * 1.8 + R * .16, R * 1.30, 3) for s in (-1, 1)]
    t.cast(node + '_body', join(ball(c, R * 1.42), *arms, k=R * .22), 'ivory', node, tris=5200 if big else 3600, voxel=2.0 if big else 1.5, texel=.5, paint={'bare': lambda p, n: np.where(np.max(np.abs(p - np.array(c)[:, None]), 0) > R * 1.94, 1, -9)})
    d0, d1 = R * 1.95, reach - R * .62
    prof = [(d0, 0), (d0, R * .62), (d1, R * .62), (d1, 0)]
    t.node(node + '_glow', c, node)
    ends = {'z+': (0, 0, 1), 'z-': (0, 0, -1), 'x+': (1, 0, 0), 'x-': (-1, 0, 0), 'y+': (0, 1, 0), 'y-': (0, -1, 0)}
    base = None
    for key, d in ends.items():
        turn_ = frame(c, d) @ frame(c, (0, 0, 1)).inverted()
        if base is None:
            t.lathe(node + '_fluid', prof, c, d, 'level', node + '_glow', seg=18, texel=.2)
            t.lathe(node + '_glass', [(d0 - 2, R * .84), (d1 + 2, R * .84)], c, d, 'glass', node, seg=24, closed=False)
            cap = [(d1, 0), (d1, R * 1.16, 3), (d1 + R * .26, R * 1.16, 3), (d1 + R * .32, R * .98, 3), (reach, R * .92, 5), (reach, 0)]
            t.lathe(node + '_cap', cap, c, d, 'ivory', node, seg=28, steps=2, texel=.5, paint={'wear': .3})
            t.lathe(node + '_collar', [(d0 - 1, R * .8), (d0 - 1, R * .98, 1.5), (d0 + R * .16, R * .98, 1.5), (d0 + R * .16, R * .8)], c, d, 'brass', node, seg=26, closed=False, texel=.5, paint={'wear': .5})
            a = R * 1.06
            t.lathe(node + '_tie', [(d0 - 6, 0), (d0 - 6, 5, 1), (d1 + 2, 5, 1), (d1 + 2, 0)], (c[0] + a, 0, c[2]), d, 'steel', node, seg=8, texel=.4)
            t.copies(node + '_tie', ring(3, 'z', c))
            base = [node + k for k in ('_fluid', '_glass', '_cap', '_collar', '_tie', '_tie#1', '_tie#2')]
        else:
            for name in base:
                t.again(name + key, name, turn_)
    if big:
        # The large one wears a hand wheel, so it differs in shape and not just in size.
        wheel = join(torus('z', (c[0], c[1]), c[2], reach * .93, 17), *[ball((c[0] + math.cos(q) * reach * .93, c[1] + math.sin(q) * reach * .93, c[2]), 25) for q in [math.pi / 4 + i * math.pi / 2 for i in range(4)]], k=9)
        t.cast(node + '_wheel', wheel, 'bright', node, tris=1700, voxel=2.0, texel=.4, paint={'wear': .5})


def shield(t, node, x, z):
    """The breast plate of a heavy suit: flat faces, a hollow back, a lit line that follows its edges."""
    t.node(node, (x, 0, 0), None)
    lo, hi = (-240, -120, -300), (240, 150, 260)

    def chest(d):
        return facets([((.20, .95, .22), (60, 118 + d, 20)), ((.70, .68, .18), (160, 66 + d, 20)), ((.975, .20, -.08), (214 + d, -20, 0)), ((.10, .66, .75), (80, 78 + d, 140 + d * .4)),
                        ((.60, .38, .70), (172 + d * .6, 22 + d * .4, 158 + d * .4)), ((.14, .80, -.58), (60, 112 + d, -44)), ((0, 0, -1), (0, 0, -112 - d))], lo, hi, 4)

    def waist(d):
        return facets([((.24, .965, -.09), (40, 66 + d, -150)), ((.86, .48, -.17), (134 + d, 6, -170)), ((0, 0, 1), (0, 0, -40)), ((.42, 0, -.91), (0, 0, -276 - d))], lo, hi, 4)

    def body(d):
        return join(chest(d), waist(d), k=5)

    neck = ext('y', [(-88, 300), (-68, 152, 14), (-34, 116, 14), (34, 116, 14), (68, 152, 14), (88, 300)], -400, 400, 0)
    arm = both(ext('x', [(-200, 6, 30), (-26, 6, 46), (16, 60, 40), (16, 170, 40), (-30, 400), (-200, 400)], 138, 400, 0))
    back = box((0, -300, 0), (900, 420, 900), 0)
    top = turn(box((0, 0, 398), (900, 900, 400), 0), 'x', 9, (0, 0, 198))
    shape = chest(0)

    def rim(p):
        # Distance to the nearest edge of the plate, measured along its skin.
        return np.minimum(np.minimum(neck(p), arm(p)), np.minimum(back(p), top(p)))

    def at(f):
        return shift(f, (x, 0, z))

    openings = (neck, arm, back, top)
    outer = cut(shape, body(-22), *openings, k=2.5)
    line = Field(lambda p: np.maximum(np.abs(rim(p) - 21) - 3.6, np.abs(shape(p)) - 4), lo, hi)
    # The lower half is a separate dark plate that slides under the first.
    seams = [ext('y', [(-300, q + 24, 0), (0, q, 0), (300, q + 24, 0), (300, q + 29, 0), (0, q + 5, 0), (-300, q + 29, 0)], -80, 200, 0) for q in (-176, -226)]
    groove = Field(lambda p: np.maximum(np.minimum(seams[0](p), seams[1](p)), -waist(0)(p) - 6), lo, hi)
    middle = Field(lambda p: np.maximum(np.abs(p[0]) - 1.8, np.maximum(-shape(p) - 5, -p[2] - 100)), lo, hi)
    plate = cut(outer, line, middle, k=1.2)
    lower = cut(waist(0), body(-22), *openings, chest(2.5), groove, k=2)
    t.cast(node + '_lower', at(lower), 'graphite', node, tris=1500, voxel=1.7, texel=.5, paint={'wear': near((x, 60, z - 262), 16, 90)})
    t.cast(node + '_plate', at(plate), 'ivory', node, tris=2800, voxel=1.7, texel=.55, paint={
        'wear': strongest(near((x + 205, -40, z - 60), 20, 90), near((x - 205, -40, z - 60), 20, 90), near((x + 110, 10, z + 196), 10, 60), near((x - 110, 10, z + 196), 10, 60))})
    liner = cut(body(-21), body(-36), *[grow(q, 9) for q in openings], k=2)
    t.cast(node + '_liner', at(liner), 'rubber', node, tris=1300, voxel=2.2, texel=.4)
    buckle = ext('y', [(-34, -84, 3), (-24, -132, 3), (24, -132, 3), (34, -84, 3), (26, -74, 3), (-26, -74, 3)], 60, 122, 3)
    t.cast(node + '_buckle', at(buckle), 'iron', node, tris=300, voxel=1.4, texel=.6, paint={'wear': .4})
    # Webbing over the shoulders that hangs down inside, with a folded end. On the sides short tongues with a hole.
    belt = ext('x', [(-30, 180, 2), (-106, 193, 24), (-146, 158, 26), (-152, 62, 3), (-141, 60, 3), (-136, 152, 17), (-103, 181, 15), (-30, 168, 2)], 84, 126, 2.5)
    fold = box((105, -146.5, 70), (43, 17, 20), 3)
    tongue = cut(join(box((192, -84, -62), (12, 50, 46), 4), cyl('x', (0, -108, -62), 186, 198, 23, 3), k=0), cyl('x', (0, -110, -62), 170, 214, 8), k=1)
    strap = both(join(belt, fold, tongue, k=0))
    t.cast(node + '_strap', at(strap), 'dark', node, tris=900, voxel=1.6, texel=.5, paint={'wear': .3})
    t.node(node + '_glow', (x, 0, z), node)
    lamp = Field(lambda p: np.maximum(np.maximum(np.abs(rim(p) - 21) - 3.0, np.abs(shape(p) + 1.5) - 2.6), -body(-22)(p)), lo, hi)
    t.cast(node + '_seam', at(lamp), 'pale', node + '_glow', tris=1500, voxel=1.5)
    for s_, n in ((-1, 'l'), (1, 'r')):
        d = Vector((s_ * .975, .20, -.08)).normalized()
        t.bolts(node + '_bolt' + n, [(x + s_ * 213.5, -46, z - 42), (x + s_ * 209.5, -46, z - 88)], d, size=13, node=node, mat='steel', texel=.5)


def marker(t, node, x):
    """Lies in the floor under every item. The ring fills while the item returns: U runs once around, V from the inside out."""
    t.node(node, (x, 0, 0), None)
    n = 6
    disc = turned('z', (x, 0), [(-30, 0), (-30, 600, 0), (0, 600, 0), (14, 570, 6), (14, 512, 4), (7, 508, 2), (7, 430, 2), (14, 426, 4), (14, 300, 6), (6, 290, 4), (6, 0)])
    disc = cut(disc, *[turn(ext('z', [(x - 17, 336, 17), (x + 17, 336, 17), (x + 17, 398, 17), (x - 17, 398, 17)], 3, 30, 1), 'z', i * 360 / n, (x, 0, 0)) for i in range(n)], k=3)
    disc = cut(disc, *[turn(ext('z', [(x - 60, 140, 10), (x + 60, 140, 10), (x + 100, 262, 14), (x - 100, 262, 14)], -2, 30, 1), 'z', i * 360 / n, (x, 0, 0)) for i in range(n)], k=3)
    t.cast(node + '_plate', disc, 'iron', node, tris=5200, voxel=3.0, texel=.42, paint={'wear': lambda p, n_: np.where(p[2] > 12.5, .45, 0)})
    t.bolts(node + '_bolt', [(x + 541 * math.cos(a), 541 * math.sin(a), 13) for a in [math.pi / 6 + i * math.pi / 3 for i in range(n)]], (0, 0, 1), size=15, node=node, mat='steel', texel=.4)
    t.node(node + '_ring', (x, 0, 9), node)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    seg = 96
    for i in range(seg):
        a, b = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        # Starts at the front and runs clockwise, seen from above.
        q = [(436, a), (502, a), (502, b), (436, b)]
        f = bm.faces.new([bm.verts.new((x + r * math.sin(w), r * math.cos(w), 9)) for r, w in reversed(q)])
        for loop, (r, w) in zip(f.loops, reversed(q)):
            loop[uv].uv = ((w / (2 * math.pi)), 0 if r < 470 else 1)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.001)
    mesh = from_bmesh(node + '_ring', bm)
    t.pair(node + '_ring', mesh.copy(), mesh, 'pale', node + '_ring')


def build(t):
    t.node('charge', (0, 0, 0), None)
    spool(t, 0, 0, 0, 1, 'charge', 'charge')
    health(t, 'health_small', ITEMS['health_small'], 0, 165, 48, False)
    health(t, 'health_large', ITEMS['health_large'], 0, 255, 68, True)
    shield(t, 'shield', ITEMS['shield'], 0)
    x = ITEMS['charges']
    t.node('charges', (x, 0, 0), None)
    for s in (-1, 1):
        spool(t, x + s * 104, 0, 0, 2.0, 'charges', 'charges' + 'lr'[s > 0], 'charge')
    frame_ = join(box((x, 0, -104), (430, 150, 22), 9), box((x, 0, 104), (400, 96, 18), 8), box((x, 0, 0), (22, 90, 210), 8), k=12)
    grip = join(ext('y', [(x - 74, 100), (x - 60, 172, 26), (x + 60, 172, 26), (x + 74, 100), (x + 50, 100), (x + 42, 148, 14), (x - 42, 148, 14), (x - 50, 100)], -13, 13, 7), k=1)
    t.cast('charges_frame', join(frame_, grip, k=10), 'iron', 'charges', tris=2600, voxel=1.8, texel=.5, paint={'wear': strongest(near((x, 0, 172), 20, 80), .1)})
    marker(t, 'marker', ITEMS['marker'])
