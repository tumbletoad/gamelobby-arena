"""Arc. A valve bulb in a steel cage stores the charge and shows it. Porcelain sheds keep it off the holder, an open coil raises it, three electrodes let it go."""
from family import *

ENAMEL = 'teal'
HOLD = dict(at=(.206, .400, -.256), turn=(.5, 3.0, 0))
BORE = 72
BULB = (0, 18, 90)
GAUGE = (0, -49, 92)
TILT = -26


def build(t):
    handle(t, 30, 74)
    along = lambda p, n: p[2] + .05 * p[0]
    # Spine: one machined bar from the handle to the coil.
    spine = join(ext('x', [(-54, 26, 3), (-60, 40, 2), (-60, 54, 2), (156, 54, 2), (156, 30, 3), (148, 22, 3), (36, 22, 4), (18, 28, 3), (-18, 28, 3), (-28, 24, 3)], -17, 17, 1.6), ext('y', block(24, 34, 60, 4, 6), 64, 150, 1.4), k=2)
    # Cage: a block with a round chamber, open to the holder, to both sides and to the top.
    cage = ext('y', block(47, 44, 136, 17, 9), -30, 66, 1.4)
    front = ext('y', block(43, 34, 112, 15, 9), 60, 92, 1.4)
    body = join(spine, cage, front, k=2.4)
    body = cut(body, ball(BULB, 42.5), k=1.6)
    body = cut(body, both(ext('x', [(-19, 60, 6), (-19, 108, 6), (-9, 122, 6), (44, 122, 6), (55, 108, 6), (55, 60, 6), (45, 52, 6), (-9, 52, 6)], 20, 80, .8)),
               ext('z', [(-31, -17, 5), (31, -17, 5), (31, 53, 5), (-31, 53, 5)], 96, 170, .8), ext('y', [(-31, 62, 6), (-31, 108, 6), (-22, 122, 5), (22, 122, 5), (31, 108, 6), (31, 62, 6)], -60, -8, .8), k=1.2)
    bracket = ext('x', [(-60, 48, 2), (-60, 82, 1.5), (-48, 108, 1.5), (-37, 108, 2), (-26, 90, 2), (-26, 48, 2)], -17.5, 17.5, 1.5)
    body = join(body, cut(bracket, ball(BULB, 47), k=1), k=2)
    body = cut(body, turn(cyl('y', (0, GAUGE[2]), GAUGE[1] - 30, GAUGE[1] + 6, 12.8, .5), 'x', TILT, GAUGE), k=1)
    body = cut(body, both(ext('x', [(74, 26, 3), (74, 48, 3), (146, 48, 3), (146, 34, 3), (138, 26, 3)], 14.5, 40, .5)), k=.8)
    t.cast('body', body, 'graphite', tris=7000, paint={'grain': along,
        'wear': strongest(near((-40, -30, 126), 6, 30), near((40, -30, 126), 6, 30), near((0, -58, 104), 6, 26), near((-43, 90, 104), 5, 26)), 'heat': near(BULB, 40, 52)})
    d = Vector((0, -math.cos(math.radians(TILT)), -math.sin(math.radians(TILT))))
    dial(t, 'dial', Vector(GAUGE) - d * 4.8, d, 9.8)
    panel = ext('x', [(77, 29, 1.5), (77, 45, 1.5), (143, 45, 1.5), (143, 35, 1.5), (137, 29, 1.5)], 13, 18.6, .8)
    t.cast('panel', panel, 'enamel', tris=240, voxel=.5, paint={'wear': .2})
    t.bolts('panelbolt', [(18.6, 82, 37), (18.6, 136, 38)], (1, 0, 0), size=3.4, kind='cap')
    side = ext('x', [(66, 58, 1.5), (66, 98, 1.5), (71, 103, 1.5), (83, 103, 1.5), (88, 98, 1.5), (88, 58, 1.5)], 41, 45.4, .8)
    t.cast('side', side, 'enamel', tris=240, voxel=.5, paint={'wear': strongest(near((45, 88, 100), 5, 24), .15)})
    t.bolts('sidebolt', [(45.4, 77, 65), (45.4, 77, 95)], (1, 0, 0), size=3.6, kind='cap')
    t.mirror('panel', 'panelbolt', 'panelbolt#1', 'side', 'sidebolt', 'sidebolt#1')
    t.bolts('cagebolt', [(s * 38, -30, z) for s in (-1, 1) for z in (58, 114)], (0, -1, 0), size=4.4, kind='cap')
    # Bulb: glass, electrode, discharge.
    x, y, z = BULB
    bulb = [(-39.5, 0)] + [(-39.5 * math.cos(a), 39.5 * math.sin(a)) for a in np.linspace(.12, math.pi - .5, 18)] + [(40, 17), (46, 15, 3), (50, 15)]
    t.lathe('bulb', bulb, BULB, (0, 1, -.12), 'glass', seg=32, closed=False)
    t.lathe('seal', [(0, 0), (0, 20, 1), (6, 20, 1), (8, 16, 1), (14, 16, 1), (14, 0)], (x, y + 54, z - 6), (0, -1, .12), 'porcelain', seg=24)
    t.lathe('stem', [(0, 0), (0, 4), (26, 3.4), (28, 0)], (x, y + 42, z - 5), (0, -1, .12), 'steel', seg=10, texel=.7)
    t.lathe('electrode', [(-9, 0), (-9, 6, 1), (-3, 11, 2), (3, 11, 2), (9, 6, 1), (9, 0)], (x, y + 10, z - 1.5), (0, 1, 0), 'tungsten', seg=18, texel=.8, paint={'wear': .5, 'heat': .6})
    centre = Vector((x, y + 10, z - 1.5))
    t.node('plasma', tuple(centre))
    rng = np.random.default_rng(7)
    streams = []
    for i in range(7):
        # Discharges leave the electrode and end on the glass, mostly on the holder's side.
        w = Vector((rng.normal(0, 1), -abs(rng.normal(.5, .7)), rng.normal(.35, .8))).normalized()
        a = centre + w * 10
        end = Vector(BULB) + (a + w * 40 - Vector(BULB)).normalized() * 37.5
        pts = [a]
        for k in range(1, 6):
            f = k / 6
            pts.append(a.lerp(end, f) + Vector(rng.normal(0, 1, 3)) * 3.4 * math.sin(math.pi * f))
        streams.append(sweep_mesh('s', curve(pts + [end], 4), [.95 * (1 - .55 * k / 24) for k in range(25)], 5))
    t.pair('plasma', merged('plasma.hi', [m.copy() for m in streams]), merged('plasma.lo', streams), 'arc', 'plasma', .5)
    # Sheds.
    for i, (at, r) in enumerate(((98, 51), (122, 47), (146, 43))):
        prof = [(-6, 16), (-6, 26, 1), (0, 28, 2), (3, r - 1, 1.2), (0, r, .8), (6, r, 1), (12, 30, 3), (17, 26, 2), (17, 16)]
        t.lathe('shed%d' % i, prof, (0, at, BORE), (0, 1, 0), 'porcelain', seg=36, steps=2, paint={'wear': .2})
    # Coil between two plates, round a glass core.
    t.lathe('tube', [(164, 15), (300, 15)], (0, 0, BORE), (0, 1, 0), 'glass', seg=24, closed=False)
    t.node('beam', (0, 166, BORE))
    lo, hi = coil_path('y', (0, BORE), 166, 306, 4.6, 9, 9, R2=3.2)
    t.sweep('beam', lo, 1.2, 'filament', 'beam', sides=5, hi_path=hi, texel=.5)
    face = lambda R, r=1.2: [(q[0], q[1], r) for q in ngon(8, R, 0, BORE, math.pi / 8)]
    t.cast('rearplate', cut(ext('y', face(43), 163, 172, 1.3), cyl('y', (0, BORE), 150, 190, 15.6, .4), k=.6), 'dark', tris=520, voxel=.6, paint={'wear': .3})
    lo, hi = coil_path('y', (0, BORE), 180, 292, 27, 7, 18, phase=-2.2)
    lead = lambda c: curve([(-24, 160, 46), (-29, 170, 50), c[0]], 4)[:-1] + [Vector(q) for q in c] + curve([c[-1], (c[-1][0] * .98, 299, c[-1][2]), (c[-1][0] * .9, 307, c[-1][2] + 2)], 4)[1:]
    t.sweep('coil', lead(lo), 4.4, 'copper', sides=9, hi_path=lead(hi), texel=1.1, paint={'heat': lambda p, n: np.clip((p[1] - 226) / 90, 0, 1) * .6})
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        q = Matrix.Translation((36.5 * math.cos(a), 0, BORE + 36.5 * math.sin(a))) @ Matrix.Rotation(-a, 4, 'Y')
        rail = [(-4, -5.5, 1), (4, -5.5, 1), (4, 5.5, 1), (-4, 5.5, 1)]
        turned_ = q @ Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        t.pair('stay%d' % k, prism_mesh('s', rail, 170, 306, .7, 2, turned_, 'z'), prism_mesh('s', rail, 170, 306, .7, 1, turned_, 'z', 2), 'graphite', texel=.8, paint={'wear': .25})
    head = cut(ext('y', face(43), 303, 322, 1.5), cyl('y', (0, BORE), 280, 340, 17, 1), k=1)
    head = join(head, *[turn(ext('y', [(-9, BORE + 24, 1.5), (-9, BORE + 45, 1.5), (9, BORE + 45, 1.5), (9, BORE + 24, 1.5)], 304, 346, 1.5), 'y', k * 120, (0, 0, BORE)) for k in range(3)], k=1.6)
    head = cut(head, *[turn(box((0, 342, BORE + 35), (7.6, 30, 40), .3), 'y', k * 120, (0, 0, BORE)) for k in range(3)], k=.6)
    t.cast('head', head, 'graphite', tris=2600, paint={'wear': strongest(near((0, 346, BORE + 45), 6, 24), .1), 'heat': lambda p, n: np.clip((p[1] - 326) / 40, 0, 1) * .4})
    t.bolts('headbolt', [(33 * math.cos(math.radians(90 + 60 + 120 * k)), 322, BORE + 33 * math.sin(math.radians(90 + 60 + 120 * k))) for k in range(3)], (0, 1, 0), size=5, kind='cap')
    # Electrodes: three flat blades in forks. They open, then close in on the axis where the beam starts.
    t.node('prongs', (0, 336, BORE))
    blade = ext('x', [(326, BORE + 28, 2), (326, BORE + 41, 2), (376, BORE + 43, 3), (416, BORE + 32, 3), (442, BORE + 13, 1.2), (442, BORE + 8, 1.2), (432, BORE + 9, 2), (406, BORE + 23, 4), (376, BORE + 31, 5), (350, BORE + 28, 4)], -3.4, 3.4, 1.1)
    blade = cut(blade, ext('x', [(350, BORE + 33.5, 1.6), (350, BORE + 37.5, 1.6), (376, BORE + 38.5, 1.6), (394, BORE + 33.5, 1.6), (392, BORE + 30.5, 1.6), (374, BORE + 34.5, 1.6)], -9, 9, .4), k=.6)
    t.cast('prong', blade, 'tungsten', 'prongs', tris=520, voxel=.4, texel=1.2, paint={'heat': lambda p, n: np.clip((p[1] - 376) / 66, 0, 1) * .85, 'wear': lambda p, n: np.clip((p[1] - 424) / 18, 0, 1), 'grain': lambda p, n: p[2]})
    t.bolts('prongbolt', [(9, 334, BORE + 34.5)], (1, 0, 0), size=4, kind='cap')
    for n in ('prong', 'prongbolt'):
        t.copies(n, ring(3, 'y', (0, 0, BORE)))
    pipe(t, 'cable', [(-17, 24, 38), (-30, 50, 28), (-46, 116, 32), (-50, 190, 38), (-48, 270, 44), (-38, 306, 52)], 4.2, 'rubber', sides=9, per=5)
    t.lathe('gland', [(0, 0), (0, 8, 1), (6, 8, 1), (7, 6, 1), (13, 6, 1), (13, 0)], (-16, 22, 38), (-.9, .4, -.15), 'dark', seg=16, paint={'wear': .4})
    fore_grip(t, (0, 136, 24), (0, 144, -66))
    t.point('muzzle', (0, 448, BORE))
    t.point('grip_l', (0, 140, -26), (0, 1, 0))
