"""Breaker. A quarry crusher you can carry. Nine bores sit between two toothed jaws.
The whole front half is a sled that slams back against two springs. The heavy puck for the second function lies in the well before the holder."""
from family import *

ENAMEL = 'ochre'
HOLD = dict(at=(.229, .420, -.262), turn=(.6, 3.0, 0))
GAUGE = (0, -53.5, 82)
TILT = -30


def tooth(x, y0, z, up, w=13.0, length=34.0):
    s = 1 if up else -1
    return ext('x', [(y0 - 26, z + s * 14, 1.5), (y0 + length * .3, z + s * 10, 1.5), (y0 + length, z - s * 4, 1.2), (y0 + length * .7, z - s * 7, 1.5), (y0 - 26, z - s * 8, 1.5)], x - w / 2, x + w / 2, 1.6, 2.4)


def build(t):
    handle(t, 30, 76)
    # Cradle: base plate, cheeks and the bulkhead that faces the holder. All cut from thick plate.
    base = ext('z', [(-44, -56, 1.5), (44, -56, 1.5), (72, -22, 1.5), (72, 150, 1.5), (-72, 150, 1.5), (-72, -22, 1.5)], 26, 43, 1.6)
    cheeks = both(ext('x', [(-34, 26, 2), (-48, 40, 2), (-48, 70, 2), (-36, 82, 2), (26, 82, 2), (50, 64, 2), (150, 64, 2), (150, 26, 2)], 62, 73, 1.6))
    bulk = ext('y', [(-73, 40, 2), (-73, 74, 2), (-61, 92, 2), (-36, 92, 2), (-27, 82, 2), (27, 82, 2), (36, 92, 2), (61, 92, 2), (73, 74, 2), (73, 40, 2), (58, 27, 2), (-58, 27, 2)], -58, -44, 1.6)
    hood = ext('x', [(-63, 50, 2), (-63, 66, 1.5), (-44, 99, 1.5), (-32, 99, 2), (-24, 86, 2), (-24, 50, 2)], -21, 21, 1.6)
    body = join(base, cheeks, bulk, hood, k=2.4)
    body = cut(body, both(ext('x', [(-30, 50, 3), (-30, 66, 3), (18, 66, 3), (36, 52, 3), (132, 50, 3), (132, 36, 3), (-20, 36, 3)], 70.4, 90, .6)), k=.8)
    body = cut(body, turn(cyl('y', (0, GAUGE[2]), GAUGE[1] - 30, GAUGE[1] + 6.8, 14.2, .5), 'x', TILT, GAUGE), k=1)
    body = cut(body, cyl('z', (0, 16), 31, 60, 38.5, .8), both(ext('y', [(33, 42, 2), (33, 62, 2), (56, 62, 2), (56, 42, 2)], -90, -55.6, .4)), k=.9)
    t.cast('cradle', body, 'graphite', tris=5200, voxel=.6, paint={
        'wear': strongest(near((-61, -56, 92), 8, 30), near((61, -56, 92), 8, 30), near((0, 146, 30), 10, 40)), 'oil': near((0, 60, 43), 20, 60), 'grain': lambda p, n: p[2] + p[1] * .04 + p[0] * .3})
    # Painted panels in the pockets of the cheeks.
    panel = ext('x', [(-27, 53, 1.5), (-27, 63, 1.5), (16, 63, 1.5), (34, 49, 1.5), (129, 47, 1.5), (129, 39, 1.5), (-18, 39, 1.5)], 69, 73.6, .8)
    t.cast('panel', panel, 'enamel', tris=420, voxel=.5, paint={'wear': strongest(near((73, 129, 43), 6, 30), .15)})
    t.bolts('panelbolt', [(73.6, -14, 45), (73.6, -20, 58), (73.6, 122, 43)], (1, 0, 0), size=3.6, kind='cap')
    t.mirror('panel', 'panelbolt', 'panelbolt#1', 'panelbolt#2')
    d = Vector((0, -math.cos(math.radians(TILT)), -math.sin(math.radians(TILT))))
    dial(t, 'dial', Vector(GAUGE) - d * 5.4, d, 11)
    t.bolts('bulkbolt', [(s * x, -58, z) for s in (-1, 1) for x, z in ((66, 48), (30, 34))], (0, -1, 0), size=5, kind='cap')
    # Recoil rods with springs.
    for s, n in ((-1, 'l'), (1, 'r')):
        t.lathe('rod' + n, [(0, 0), (0, 7, 1), (150, 7, 1), (150, 0)], (s * 54, -58, 78), (0, 1, 0), 'bright', seg=16, paint={'oil': .6})
        t.prism('nut' + n, [(q[0], q[1], .8) for q in ngon(6, 13, s * 54, 78, math.pi / 6)], -67, -57, 'y', 'steel', bevel=1.2, paint={'wear': .4})
        t.node('spring_' + n, (s * 54, -40, 78))
        lo, hi = coil_path('y', (s * 54, 78), -36, 70, 13.2, 8, 14, phase=.4 * s)
        t.sweep('spring_' + n, lo, 3.6, 'steel', 'spring_' + n, sides=7, hi_path=hi, texel=.8)
    # Puck for the second function.
    t.node('puck', (0, 16, 72))
    t.lathe('puck', [(-13, 0), (-13, 29, 1.5), (-9, 35.5, 1), (9, 35.5, 1), (13, 29, 1.5), (13, 18, 1), (9.5, 16.5, 1), (9.5, 0)], (0, 16, 72), (0, 0, 1), 'steel', 'puck', seg=36, steps=2, paint={'wear': .4})
    t.lathe('puckband', [(-5, 35), (-5, 36.8, .5), (5, 36.8, .5), (5, 35)], (0, 16, 72), (0, 0, 1), 'dark', 'puck', seg=36, closed=False, paint={'wear': .5})
    t.lathe('puckhub', [(0, 0), (0, 10, 1), (3, 9, 1), (3, 4.5, .6), (1.4, 4), (1.4, 0)], (0, 16, 81.4), (0, 0, 1), 'brass', 'puck', seg=18, paint={'wear': .7})
    t.bolts('puckbolt', [(23 * math.cos(a), 16 + 23 * math.sin(a), 84.6) for a in (0.3, 0.3 + 2.094, 0.3 + 4.189)], (0, 0, 1), size=4, kind='cap', node='puck')
    for s, n in ((-1, 'l'), (1, 'r')):
        t.prism('guide' + n, [(-36, 43, 1), (-36, 56, 1), (-30, 61, 1), (66, 61, 1), (66, 43, 1)], s * 39 - 2.6, s * 39 + 2.6, 'x', 'dark', bevel=.8, paint={'wear': .5})
    # Sled.
    t.node('sled', (0, 150, 80))
    block = ext('x', [(72, 48, 2), (72, 102, 2), (84, 114, 2), (192, 114, 2), (232, 104, 2), (232, 48, 2)], -76, 76, 1.8)
    block = cut(block, both(ext('y', [(63, 118), (63, 113.5), (76, 100), (90, 100), (90, 118)], 60, 260, .6)), k=1)
    block = cut(block, box((0, 236, 80), (136, 76, 53), 2), k=1.6)
    block = cut(block, *[ext('x', [(98 + i * 16, 107, 1.6), (98 + i * 16, 140), (106 + i * 16, 140), (106 + i * 16, 107, 1.6)], -44, 44, .8) for i in range(5)], k=.8)
    side = both(ext('x', [(90, 58, 3), (90, 88, 3), (98, 95, 3), (176, 95, 3), (184, 88, 3), (184, 58, 3)], 73.4, 100, .5))
    block = cut(block, side, both(cyl('y', (54, 78), 60, 74.5, 15.6, 0)), k=.8)
    # The puck goes in here.
    block = cut(block, box((0, 96, 72), (80, 70, 31), 2), k=1.6)
    lugs = both(join(ext('x', [(q[0], q[1], 1.5) for q in ngon(8, 16, 196, 100, math.pi / 8)], 68, 84, 1.6), ext('x', [(q[0], q[1], 1.5) for q in ngon(8, 16, 196, 62, math.pi / 8)], 68, 84, 1.6), k=1.5))
    block = join(block, lugs, k=2)
    t.cast('sled', block, 'graphite', 'sled', tris=5200, voxel=.6, paint={
        'heat': near((0, 236, 80), 24, 56), 'wear': strongest(near((-70, 84, 108), 6, 40), near((70, 84, 108), 6, 40), near((0, 74, 112), 8, 40)), 'grain': lambda p, n: p[0] * .9 + p[2] * .3})
    plate = ext('x', [(93, 61, 2), (93, 87, 2), (99, 92, 2), (175, 92, 2), (181, 87, 2), (181, 61, 2)], 71, 77.2, .8)
    plate = cut(plate, *[ext('x', [(118 + i * 17, 66, 1.5), (125 + i * 17, 66, 1.5), (133 + i * 17, 87, 1.5), (126 + i * 17, 87, 1.5)], 74.4, 90, .4) for i in range(3)], k=.5)
    t.cast('sledplate', plate, 'enamel', 'sled', tris=620, voxel=.5, paint={'wear': strongest(near((77, 93, 90), 6, 30), .15)})
    t.bolts('sledbolt', [(77.2, 100, 67), (77.2, 104, 86), (77.2, 174, 67)], (1, 0, 0), size=3.8, kind='cap', node='sled')
    t.mirror('sledplate', 'sledbolt', 'sledbolt#1', 'sledbolt#2')
    step = 26.4
    for i in range(9):
        x, z = ((i - 2) * step, 92.5) if i < 5 else ((i - 6.5) * step, 67.5)
        prof = [(0, 8.6), (0, 12, 1), (30, 12, 1), (30, 8.6, 1.6)]
        if i == 0:
            t.lathe('bore', prof, (x, 190, z), (0, 1, 0), 'steel', 'sled', seg=18, paint={'heat': lambda p, n: np.clip((p[1] - 196) / 24, 0, 1) * .8})
            first = Vector((x, 190, z))
            places = []
        else:
            places.append(Matrix.Translation(Vector((x, 190, z)) - first))
    t.copies('bore', places)
    t.pair('throat', box_mesh('throat.hi', (0, 197, 80), (134, 1.6, 51)), box_mesh('throat.lo', (0, 197, 80), (134, 1.6, 51)), 'ink', 'sled', .3)
    # Jaws: welded from thick plate, with hard teeth.
    t.node('jaw_u', (0, 196, 100), 'sled')
    t.node('jaw_l', (0, 196, 62), 'sled')
    upper = ext('x', [(182, 113, 2), (194, 134, 2), (240, 138, 2), (300, 122, 2), (300, 111, 2), (246, 111, 2), (236, 119, 2), (200, 117, 2)], -67, 67, 1.8)
    arms = both(ext('x', [(182, 92, 2), (184, 118, 2), (198, 132, 2), (240, 128, 2), (246, 113, 2), (212, 88, 2), (192, 84, 2)], 84.5, 95, 1.6))
    bridge = both(ext('x', [(198, 121, 2), (202, 133, 2), (238, 133, 2), (240, 121, 2)], 60, 95, 1.6))
    ridge = [ext('x', [(194, 130, 2), (206, 146, 2), (242, 146, 2), (294, 126, 2), (292, 116)], x - 5, x + 5, 1.4) for x in (-45, -15, 15, 45)]
    up = join(upper, *ridge, bridge, arms, k=2)
    up = join(up, *[tooth(x, 296, 117, True) for x in (-54, -27, 0, 27, 54)], k=1.6)
    wear = lambda p, n: np.clip((p[1] - 284) / 30, 0, 1)
    t.cast('jaw_u', up, 'iron', 'jaw_u', tris=4600, voxel=.6, paint={'wear': wear})
    lower = ext('x', [(182, 48, 2), (194, 26, 2), (238, 20, 2), (296, 38, 2), (296, 50, 2), (246, 50, 2), (236, 42, 2), (200, 44, 2)], -67, 67, 1.8)
    larm = both(ext('x', [(182, 70, 2), (184, 44, 2), (198, 28, 2), (240, 32, 2), (246, 48, 2), (212, 74, 2), (192, 78, 2)], 84.5, 95, 1.6))
    lbridge = both(ext('x', [(198, 40, 2), (202, 28, 2), (238, 28, 2), (240, 40, 2)], 60, 95, 1.6))
    lo = join(lower, lbridge, larm, k=2)
    lo = join(lo, *[tooth(x, 290, 44, False) for x in (-40.5, -13.5, 13.5, 40.5)], k=1.6)
    t.cast('jaw_l', lo, 'iron', 'jaw_l', tris=3000, voxel=.6, texel=.6, paint={'wear': lambda p, n: np.clip((p[1] - 278) / 30, 0, 1)})
    for z, n in ((100, 'jaw_u'), (62, 'jaw_l')):
        t.prism('pin_' + n, [(q[0], q[1], .8) for q in ngon(6, 10.5, 196, z)], -101, -94, 'x', 'steel', n, bevel=1.2, paint={'wear': .5})
        t.mirror('pin_' + n)
    # Hydraulic pair that works the upper jaw.
    for s, n in ((-1, 'l'), (1, 'r')):
        a, b = Vector((s * 30, 104, 124)), Vector((s * 30, 212, 143))
        d = (b - a).normalized()
        t.lathe('ram' + n, [(-6, 0), (-6, 7, 1), (0, 9, .8), (60, 9, .8), (60, 10.4, .8), (68, 10.4, 1), (68, 0)], a, d, 'dark', 'sled', seg=18, paint={'wear': .3})
        t.lathe('ramrod' + n, [(0, 0), (0, 4.8), (50, 4.8), (50, 0)], a + d * 60, d, 'bright', 'jaw_u', seg=12)
        t.cast('rameye' + n, ext('x', [(200, 138, 1.5), (204, 152, 2), (220, 152, 2), (226, 138, 1.5)], s * 30 - 8, s * 30 + 8, 1.4), 'iron', 'jaw_u', tris=180)
        t.cast('ramfoot' + n, ext('x', [(90, 112, 1.5), (92, 130, 2), (108, 130, 2), (112, 112, 1.5)], s * 30 - 12, s * 30 + 12, 1.4), 'graphite', 'sled', tris=180)
        pipe(t, 'hose_' + n, [(s * 30, 158, 143), (s * 42, 150, 138), (s * 50, 128, 128), (s * 50, 100, 119), (s * 44, 84, 108)], 2.6, 'rubber', 'sled', 8, 5)
    fore_grip(t, (0, 122, 27), (0, 132, -58), 16.5)
    t.bolts('basebolt', [(-60, 134, 43), (60, 134, 43)], (0, 0, 1), size=6)
    t.point('muzzle', (0, 306, 80), node='sled')
    t.point('grip_l', (0, 127, -18), (0, 1, 0))
