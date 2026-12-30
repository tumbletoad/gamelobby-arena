"""Plumbline. A surveyor's instrument. A steel wire runs from a ratchet drum over a mast and two bridges to the head of a cast truss, as the stay of a crane jib. Released, it throws a needle along a perfectly straight line.
The plumb bob hangs free and shows every movement of the holder. One large lens on a folding arm does the seeing. Its line of sight passes clear above mast and tip."""
from family import *

ENAMEL = 'bone'
HOLD = dict(at=(.190, .400, -.296), turn=(.3, 1.4, 0))
BORE = 56
TIP = 900
LENS = (0, 34, 150)
BOB = (-44, 168, 94)
BRIDGES = ((388, 60), (590, 40), (780, 24))
ANCHOR = (0, 100, 101)
GAUGE = (0, -22, 112)
TILT = -28


def wire_points():
    return [ANCHOR] + [(0, y, BORE + h) for y, h in BRIDGES] + [(0, TIP - 34, BORE + 18)]


def build(t):
    handle(t, 24, 72)
    # Stock: a thick plate with a deep belly under the drum, where the wire pulls hardest.
    body = ext('x', [(-54, 20, 3), (-60, 30, 2), (-60, 74, 2), (-52, 82, 2), (96, 82, 2), (112, 74, 2), (240, 74, 2), (240, 14, 2), (216, -10, 2), (124, -10, 2), (92, 14, 3), (-30, 14, 3)], -18, 18, 1.8)
    body = cut(body, both(ext('x', [(-46, 32, 3), (-46, 66, 3), (42, 66, 3), (42, 32, 3)], 15.4, 30, .5)), both(ext('x', [(122, 62, 2), (226, 62, 2), (226, 20, 2), (208, 2, 2), (122, 2, 2)], 15.4, 30, .5)), k=1)
    body = cut(body, ext('x', [(70, 28, 3), (60, 38, 3), (60, 60, 3), (70, 70, 3), (92, 70, 3), (102, 60, 3), (102, 38, 3), (92, 28, 3)], -30, 30, 1), *[ext('x', [(q, 82.6), (q, 78.5, .8), (q + 5, 78.5, .8), (q + 5, 90)], -30, 30, .4) for q in (62, 72, 82)], k=.8)
    t.cast('stock', body, 'graphite', tris=3400, voxel=.6, paint={
        'wear': strongest(near((0, -56, 80), 8, 34), near((0, 20, 16), 6, 26), near((0, 216, -10), 6, 30)), 'grain': lambda p, n: p[2] + p[1] * .03})
    # The ratchet of the drum, seen through the window.
    t.node('ratchet', (0, 81, 49))
    teeth = []
    for k in range(12):
        a = 2 * math.pi * k / 12
        teeth += [(81 + 16 * math.cos(a), 49 + 16 * math.sin(a)), (81 + 11.8 * math.cos(a + .1), 49 + 11.8 * math.sin(a + .1))]
    t.prism('ratchet', teeth, -7, 7, 'x', 'steel', 'ratchet', bevel=.6, paint={'wear': .8})
    t.lathe('ratchethub', [(-9.5, 0), (-9.5, 6, .8), (9.5, 6, .8), (9.5, 0)], (0, 81, 49), (1, 0, 0), 'dark', 'ratchet', seg=16)
    panel = ext('x', [(-43, 35, 1.5), (-43, 63, 1.5), (39, 63, 1.5), (39, 43, 1.5), (31, 35, 1.5)], 13.8, 18.6, .8)
    t.cast('panel', panel, 'enamel', tris=240, voxel=.5, paint={'wear': near((18, -43, 62), 5, 30)})
    side = ext('x', [(125, 5, 1.5), (125, 59, 1.5), (223, 59, 1.5), (223, 21, 1.5), (207, 5, 1.5)], 13.8, 18.6, .8)
    t.cast('side', side, 'enamel', tris=240, voxel=.5, paint={'wear': near((18, 212, 8), 5, 34)})
    t.bolts('panelbolt', [(18.6, -37, 41), (18.6, -37, 57), (18.6, 33, 57)], (1, 0, 0), size=3.6, kind='cap')
    t.bolts('sidebolt', [(18.6, 131, 11), (18.6, 131, 53), (18.6, 217, 53), (18.6, 202, 11)], (1, 0, 0), size=3.6, kind='cap')
    t.mirror('panel', 'side', *['panelbolt' + q for q in ('', '#1', '#2')], *['sidebolt' + q for q in ('', '#1', '#2', '#3')])
    # Shoulder rest: two bars and a bent plate, open in between.
    for i, (z0, z1) in enumerate(((32, 6), (66, 50))):
        bar = ext('x', [(-204, z1 - 5, 1), (-204, z1 + 5, 1), (-56, z0 + 5, 1), (-56, z0 - 5, 1)], -4.5, 4.5, 1.2)
        t.cast('rod%d' % i, bar, 'dark', tris=160, voxel=.6, texel=.8, paint={'wear': near((0, -120, 40), 20, 60)})
    rest = ext('x', [(-198, 74, 2), (-194, 44, 3), (-194, 8, 3), (-190, -26, 2), (-201, -31, 2), (-208, 4, 4), (-208, 46, 4), (-210, 77, 2)], -11, 11, 1.6)
    t.cast('crescent', cut(rest, *[box((0, -200, q), (9, 40, 14), 2) for q in (28, -10)], k=1), 'graphite', tris=1000, voxel=.6, texel=.8, paint={'wear': strongest(near((0, -204, 74), 6, 24), near((0, -198, -28), 6, 24))})
    t.cast('pad', ext('x', [(-201, -29, 2), (-208, 4, 4), (-208, 46, 4), (-210, 76, 2), (-219, 74, 3), (-217, 46, 4), (-217, 4, 4), (-210, -32, 3)], -13, 13, 2.4), 'rubber', tris=400, voxel=.8, texel=.6)
    # The boom: a square cast rail over a truss, in two sections with bolted flanges, like the jib of a crane.
    low = lambda y: -22 + (y - 356) * .112
    t.cast('neck', ext('y', block(15, BORE - 15, BORE + 15, 4, 4), 234, 358, 1.2), 'graphite', tris=120, voxel=.7, texel=.7)
    for i, (y0, y1, h) in enumerate(((352, 634, 15), (630, 862, 12.5))):
        rail = ext('y', block(h, BORE - h, BORE + h, 4, 4), y0, y1, 1)
        rail = cut(rail, both(ext('x', [(y0 + 20, BORE - 4, 2), (y0 + 20, BORE + 4, 2), (y1 - 16, BORE + 4, 2), (y1 - 16, BORE - 4, 2)], h - 2.4, 40, .3)), k=.6)
        web = ext('x', [(y0, low(y0)), (y1, low(y1)), (y1, BORE - 8), (y0, BORE - 8)], -5.5, 5.5, 1)
        holes, y, up = [], y0 + 15, True
        while y < y1 - 24:
            tall = BORE - h - 4 - low(y) - 9
            if tall < 6:
                break
            wide = tall * 1.05 + 10
            c = y + wide / 2
            foot, head = (low(c) + 9, BORE - h - 4)
            tri = [(y, foot, 2.4), (y + wide, foot + wide * .08, 2.4), (c, head, 2.4)] if up else [(y, head, 2.4), (y + wide, head, 2.4), (c, foot, 2.4)]
            holes.append(ext('x', tri, -30, 30, 0))
            y += wide * .5 + 9
            up = not up
        chord = ext('x', [(y0, low(y0), 1), (y0, low(y0) + 7, 1), (y1, low(y1) + 7, 1), (y1, low(y1), 1)], -11 + i * 1.5, 11 - i * 1.5, 1.2)
        t.cast('boom%d' % i, join(rail, cut(web, *holes, k=1), chord, k=1.6), 'graphite', tris=(2600, 1900)[i], voxel=.7, texel=.8, paint={'wear': lambda p, n: np.where(p[2] < low(p[1]) + 3, .35, .0), 'grain': lambda p, n: p[2] + p[0] * .4})
    for i, (y, h, z0) in enumerate(((352, 20, low(352) - 3), (632, 16.5, low(632) - 3))):
        plate = ext('y', block(h, z0, BORE + h, 5, 5), y - 6, y + 6, 1.2)
        t.cast('flange%d' % i, plate, 'dark', tris=220, voxel=.6, paint={'wear': .3})
        t.bolts('flangebolt%d' % i, [(s * (h - 4.5), y - 6, w) for s in (-1, 1) for w in (z0 + 8, BORE + h - 9)], (0, -1, 0), size=4.6, kind='hex')
    # The head: a heavy square block with open sides. The needle waits in the bore.
    head = ext('y', block(18, BORE - 20, BORE + 18, 6, 6), 846, 890, 1.6)
    head = cut(head, both(ext('x', [(856, BORE - 5, 3), (856, BORE + 5, 3), (882, BORE + 5, 3), (882, BORE - 5, 3)], 9, 40, .4)), cyl('y', (0, BORE), 850, 900, 8, 0), k=1)
    t.cast('head', head, 'dark', tris=900, voxel=.6, texel=1.1, paint={'wear': near((0, 890, BORE - 18), 6, 30), 'heat': lambda p, n: np.clip((p[1] - 866) / 24, 0, 1) * .5})
    t.lathe('tip', [(880, 3.6), (880, 12, .8), (892, 12, 1), (896, 9, 1), (TIP, 9, .8), (TIP, 4, .6), (884, 3.6)], (0, 0, BORE), (0, 1, 0), 'steel', seg=22, texel=1.1, paint={'wear': .3, 'heat': lambda p, n: np.clip((p[1] - 878) / 24, 0, 1) * .6})
    t.lathe('needle', [(846, 0), (846, 3, .4), (884, 3, .6), (898, .4), (898, 0)], (0, 0, BORE), (0, 1, 0), 'bright', seg=10)
    # Bridges: a clamp, a flat post and a grooved wheel that carries the wire.
    for i, (y, h) in enumerate(BRIDGES):
        r = (15, 15, 12.5)[i]
        top = BORE + h
        foot, w = 18 - i * 3, 4.8 - i * .5
        clamp = join(ext('y', block(r + 3, BORE - 6, BORE + r + 3, 4, 2), y - 9, y + 9, 1.2), ext('x', [(y - foot, BORE + r, 1), (y - 4.4, top - 3, 1), (y + 4.4, top - 3, 1), (y + foot, BORE + r, 1)], -w, w, 1), k=2)
        if i == 0:
            clamp = cut(clamp, ext('x', [(y - 7, BORE + 23, 1.5), (y - 3.4, BORE + 42, 1.5), (y + 3.4, BORE + 42, 1.5), (y + 7, BORE + 23, 1.5)], -9, 9, 0), k=.8)
        fork = cut(join(clamp, cyl('x', (y, top - 5), -w, w, 5.8, .8), k=1.6), box((0, y, top - 1), (3.8, 30, 14), .3), k=.5)
        t.cast('bridge%d' % i, fork, 'dark', tris=(900, 600, 560)[i], voxel=.5, texel=.9, paint={'wear': .3})
        t.lathe('wheel%d' % i, [(-1.6, 0), (-1.6, 5, .3), (-.5, 4.2), (.5, 4.2), (1.6, 5, .3), (1.6, 0)], (0, y, top - 5), (1, 0, 0), 'steel', seg=14, texel=.7, paint={'wear': .8})
    # Wire. Its shape keys make it swing after a shot.
    t.node('wire', ANCHOR)
    pts = [Vector(p) for p in wire_points()]
    fine, span = [], []
    for k in range(len(pts) - 1):
        n = 10
        for j in range(n):
            fine.append(pts[k].lerp(pts[k + 1], j / n))
            span.append(math.sin(math.pi * j / n) * (1 if k % 2 == 0 else -1) * (1 - .12 * k))
    fine.append(pts[-1])
    span.append(0)
    t.sweep('wire', fine, 1.3, 'bright', 'wire', sides=5, texel=.5)
    t.morph('wire', 'pluck', lambda co, f=np.array([p.y for p in fine]), a=np.array(span): np.stack([np.zeros(len(co)), np.zeros(len(co)), np.interp(co[:, 1], f, a) * 9], 1))
    # Tension drum: turns with the ratchet while the wire is drawn.
    cheeks = both(ext('x', [(62, 72), (62, 98, 2), (76, 112, 2), (108, 112, 2), (122, 96, 2), (128, 70)], 13, 18, 1.2))
    t.cast('drumframe', cheeks, 'dark', tris=520, voxel=.6, paint={'wear': .3})
    t.node('drum', (0, 92, 96))
    t.lathe('drum', [(-12.6, 0), (-12.6, 14, .8), (-10, 14, .8), (-9, 8, 1), (9, 8, 1), (10, 14, .8), (12.6, 14, .8), (12.6, 0)], (0, 92, 96), (1, 0, 0), 'steel', 'drum', seg=20)
    t.lathe('winding', [(-8.6, 8)] + [q for k in range(7) for q in ((-8.4 + k * 2.4, 8.2), (-7.2 + k * 2.4, 9.5), (-6.0 + k * 2.4, 8.2))][:-1] + [(8.6, 8)], (0, 92, 96), (1, 0, 0), 'bright', 'drum', seg=18, closed=False, texel=.8)
    for s, n in ((-1, 'l'), (1, 'r')):
        knob = [(0, 0), (0, 6, .5), (2, 6, .5), (2.4, 15, .8), (4, 16, .8), (12, 16, .8), (13.6, 14, .8), (13.6, 6, .6), (12, 5, .5), (12, 0)]
        t.lathe('knob' + n, knob, (s * 18, 92, 96), (s, 0, 0), 'dark', 'drum', seg=20, paint={'wear': .5}, texel=1.1)
        for k in range(18):
            a = 2 * math.pi * k / 18
            q = Matrix.Translation((s * 26, 92 + 15.8 * math.sin(a), 96 + 15.8 * math.cos(a)))
            t.etch('grip%s%d' % (n, k), 'knob' + n, prism_mesh('k', [(-3.4, -.9), (3.4, -.9), (3.4, .9), (-3.4, .9)], -.5, .8, .2, 2, q @ Matrix.Rotation(-a, 4, 'X'), 'z'), 'dark')
    # Lens on a hinged arm.
    x, y, z = LENS
    t.node('sight', (0, y + 1, 84))
    arm = join(ext('x', [(y - 13, 78, 1.5), (y - 5, z - 31, 1.5), (y + 5, z - 31, 1.5), (y + 13, 78, 1.5)], -6, 6, 1.4), cyl('x', (y + 1, 84), -11, 11, 7.5, 1), k=1.6)
    arm = cut(arm, ext('x', [(y - 6, 95, 1.5), (y - 1.6, z - 37, 1.5), (y + 1.6, z - 37, 1.5), (y + 6, 95, 1.5)], -9, 9, 0), k=.6)
    t.cast('lensarm', arm, 'dark', 'sight', tris=520, voxel=.6, paint={'wear': .3})
    t.lathe('lensring', [(-7, 27.4), (-7, 30.6, .8), (-5, 32.4, .8), (5, 32.4, .8), (7, 30.6, .8), (7, 27.4, .5), (1.4, 27), (-1.4, 27)], LENS, (0, 1, 0), 'graphite', 'sight', seg=44, steps=2, texel=1.3, paint={'wear': .35})
    t.lathe('lens', [(-1, 27.2), (-2.6, 20), (-3.5, 10), (-3.8, 0)], LENS, (0, 1, 0), 'lens', 'sight', seg=36, closed=False)
    t.lathe('lensback', [(1, 27.2), (2.6, 20), (3.5, 10), (3.8, 0)], LENS, (0, 1, 0), 'lens', 'sight', seg=36, closed=False)
    # Gauge of the tension and level, on one sloping block.
    hood = join(ext('x', [(-46, 78, 2), (-46, 90, 2), (-36, 98, 1.5), (-17, 126, 1.5), (-4, 126, 2), (8, 100, 2), (8, 78, 2)], -17.5, 17.5, 1.6))
    hood = cut(hood, turn(cyl('y', (0, GAUGE[2]), GAUGE[1] - 30, GAUGE[1] + 6, 12.9, .5), 'x', TILT, GAUGE), cyl('x', (-9, 126.4), -14.5, 14.5, 4.9, 0), k=.8)
    t.cast('gaugebox', hood, 'graphite', tris=1100, voxel=.5, paint={'wear': near((0, -34, 98), 5, 26)})
    d = Vector((0, -math.cos(math.radians(TILT)), -math.sin(math.radians(TILT))))
    dial(t, 'dial', Vector(GAUGE) - d * 4.8, d, 9.9)
    t.lathe('vial', [(-14, 0), (-14, 4.1, 1), (14, 4.1, 1), (14, 0)], (0, -9, 125.8), (1, 0, 0), 'aqua', seg=14)
    for s, n in ((-1, 'l'), (1, 'r')):
        t.lathe('vialcap' + n, [(0, 0), (0, 4.8, .5), (3, 4.8, .5), (3, 0)], (s * 11.4, -9, 125.8), (s, 0, 0), 'dark', seg=14, paint={'wear': .5})
    t.node('bubble', (0, -9, 128.4))
    t.lathe('bubble', [(-4, 0), (-2.8, 2, 1), (2.8, 2, 1), (4, 0)], (0, -9, 128.0), (1, 0, 0), 'level', 'bubble', seg=10)
    # Plumb bob on its outrigger.
    bx, by, bz = BOB
    pipe(t, 'outrigger', [(-14, 178, 66), (-26, 176, 82), (-32, 172, 96), (bx, by, bz + 4)], 2.8, 'dark', sides=8)
    t.lathe('eye', [(-3, 0), (-3, 4, .8), (3, 4, .8), (3, 0)], (bx, by, bz + 2), (0, 0, 1), 'dark', seg=12)
    t.node('bob', BOB)
    t.sweep('line', [(bx, by, bz), (bx, by, bz - 42)], .7, 'steel', 'bob', sides=5, texel=.5)
    t.lathe('bob', [(0, 0), (0, 2, .4), (5, 2.4, .8), (6, 4.4, .8), (9, 4.4, .8), (10, 3.2, .8), (12, 10, 1), (16, 12, .8), (30, 12, .8), (60, 1.6, .8), (61, 0)], (bx, by, bz - 36), (0, 0, -1), 'brass', 'bob', seg=24, steps=2, texel=1.3, paint={'wear': .7})
    # Sleeve for the supporting hand.
    sleeve = ext('y', block(19, BORE - 20, BORE + 18, 8, 9), 238, 348, 3)
    t.cast('sleeve', sleeve, 'rubber', tris=420, voxel=.7, texel=.8, fine=cut(ribs(sleeve, 'y', 6.2, 1.6, 246, 342, .4), k=0), paint={'wear': near((0, 300, BORE - 16), 14, 50)})
    t.point('muzzle', (0, TIP, BORE))
    t.point('lens', LENS, (0, 1, 0), node='sight')
    t.point('grip_l', (0, 300, BORE), (1, 0, 0), (0, 1, 0))
