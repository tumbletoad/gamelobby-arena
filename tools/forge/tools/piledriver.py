"""Piledriver. A drop hammer lying on its side. A heavy weight runs along rails on top of the tube and drives the slug out.
Then a rack winds the weight back. When it is home, the tool is ready. The next slug waits in the tray on the left."""
from family import *

ENAMEL = 'oxide'
HOLD = dict(at=(.200, .430, -.268), turn=(.4, 3.0, 0))
# The weight at the end of its fall, for the light on what it covers.
OPEN = {'weight': (0, 247, 0)}
BORE = 62
SLUG = (-66, 176, 84)
GAUGE = (0, -119, 137)
TILT = -38


def build(t):
    handle(t, 12, 74)
    face = lambda R, r=1.5: [(q[0], q[1], r) for q in ngon(8, R, 0, BORE, math.pi / 8)]
    hole = lambda R, a, b: cyl('y', (0, BORE), a, b, R, 0)
    # Tube: an eight-sided bar with a round bore.
    tube = cut(ext('y', face(50), -250, 396, 1.6), hole(39, -300, 450), k=1)
    tube = cut(tube, *[both(ext('x', [(y, BORE - 9, 3), (y, BORE + 9, 3), (y + 74, BORE + 9, 3), (y + 74, BORE - 9, 3)], 44.4, 60, .6)) for y in (-176, 118, 296)], k=.8)
    t.cast('tube', tube, 'graphite', tris=3600, voxel=.8, texel=.8, paint={
        'wear': strongest(near((0, -40, 110), 20, 50), near((-46, 60, 62), 16, 60), .06), 'grain': lambda p, n: np.arctan2(p[0], p[2] - BORE) * 40})
    t.lathe('liner', [(-252, 36), (-252, 42, 1), (-240, 42)], (0, 0, BORE), (0, 1, 0), 'steel', seg=32, closed=False, texel=.6)
    t.lathe('dark_in', [(-200, 39), (-200, 0)], (0, 0, BORE), (0, 1, 0), 'ink', seg=20, closed=False, texel=.2)
    # Saddle: carries handle, rails and tray.
    keel = ext('x', [(-56, 4, 3), (-64, 16, 3), (-64, 60), (246, 60), (246, 16, 3), (232, 4, 3), (74, 4, 3), (60, -3, 3), (-40, -3, 3)], -23, 23, 1.8)
    clamps = [ext('y', face(59, 2), y0, y1, 1.8) for y0, y1 in ((-64, -40), (86, 106), (250, 274))]
    pads = [both(ext('y', [(36, 88, 1.5), (36, 101, 1.5), (59, 101, 1.5), (59, 84, 2), (50, 74, 2)], y0, y1, 1.5)) for y0, y1 in ((-64, -40), (86, 106), (250, 274))]
    body = cut(join(keel, *clamps, *pads, k=2.4), ext('y', face(50.4, 0), -90, 300, 0), k=.6)
    body = cut(body, both(ext('x', [(-46, 8, 3), (-46, 22, 3), (54, 22, 3), (54, 14, 3), (40, 8, 3)], 19.5, 40, .7)), both(ext('x', [(84, 12, 3), (84, 26, 3), (236, 26, 3), (236, 20, 3), (226, 12, 3)], 19.5, 40, .7)), k=1)
    t.cast('saddle', body, 'dark', tris=5200, voxel=.7, paint={'wear': strongest(near((0, 250, 10), 10, 50), near((52, -50, 100), 6, 30), near((-52, -50, 100), 6, 30))})
    panel = ext('x', [(88, 15, 1.5), (88, 23, 1.5), (233, 23, 1.5), (233, 21, 1.5), (225, 15, 1.5)], 18, 24, .8)
    t.cast('panel', panel, 'enamel', tris=220, voxel=.6, texel=.8, paint={'wear': .2})
    t.mirror('panel')
    # Rails and the rack between them.
    for s, n in ((-1, 'l'), (1, 'r')):
        t.prism('rail' + n, [(s * 42, 101), (s * 42, 107), (s * 39.5, 110), (s * 39.5, 114.5, 1), (s * 57, 114.5, 1), (s * 57, 110), (s * 54, 107), (s * 54, 101)], -118, 300, 'y', 'bright', bevel=.6, texel=.9, paint={'oil': .7, 'grain': lambda p, n: p[0] * 1.2 + p[2]})
    rack = [(-104, 106.5)]
    pitch = 10.4
    for i in range(38):
        y = -104 + i * pitch
        rack += [(y + 1.4, 106.5), (y + 3.2, 113), (y + 6.0, 113), (y + 7.8, 106.5)]
    rack += [(-104 + 38 * pitch, 106.5), (-104 + 38 * pitch, 103), (-104, 103)]
    t.pair('rack', prism_mesh('rack', rack, -9, 9, .5, 2), prism_mesh('rack', rack, -9, 9, 0, 1), 'steel', texel=.8, paint={'oil': .8, 'wear': .4})
    # Rear stop with the gauge on its slope, front stop that takes the blow.
    rear = join(ext('y', [(-62, 96, 2), (-62, 114, 2), (-42, 132, 2), (42, 132, 2), (62, 114, 2), (62, 96, 2)], -128, -112, 1.6),
                ext('x', [(-136, 108, 2), (-136, 122, 1.5), (-114, 150, 1.5), (-106, 150, 2), (-106, 108, 2)], -20, 20, 1.6), ext('y', face(57, 2), -128, -112, 1.6), k=2.4)
    rear = cut(rear, ext('y', face(50.4, 0), -150, -90, 0), turn(cyl('y', (0, GAUGE[2]), GAUGE[1] - 30, GAUGE[1] + 5, 13.4, .5), 'x', TILT, GAUGE), k=.8)
    t.cast('rearstop', rear, 'graphite', tris=2400, voxel=.6, paint={'wear': strongest(near((0, -112, 150), 6, 26), near((-50, -128, 124), 6, 26), near((50, -128, 124), 6, 26))})
    d = Vector((0, -math.cos(math.radians(TILT)), -math.sin(math.radians(TILT))))
    dial(t, 'dial', Vector(GAUGE) - d * 3.8, d, 10.4)
    t.bolts('rearbolt', [(s * 48, -128, 108) for s in (-1, 1)], (0, -1, 0), size=6, kind='cap')
    front = ext('y', [(-64, 92, 2), (-64, 112, 2), (-44, 134, 2), (44, 134, 2), (64, 112, 2), (64, 92, 2)], 284, 306, 1.8)
    front = join(front, ext('y', face(59, 2), 280, 312, 1.8), both(ext('x', [(304, 98), (304, 128, 2), (342, 104, 2), (342, 94)], 22, 32, 1.4)), k=2.4)
    front = cut(front, ext('y', face(50.4, 0), 250, 340, 0), k=.6)
    t.cast('frontstop', front, 'graphite', tris=2400, voxel=.6, paint={'wear': lambda p, n: np.where((n[1] < -.8) & (p[2] > 104), .9, .1)})
    for s, n in ((-1, 'l'), (1, 'r')):
        t.lathe('buffer' + n, [(0, 0), (0, 9, 1), (10, 9, 2), (13, 6, 1), (13, 0)], (s * 27, 285, 122), (0, -1, 0), 'rubber', seg=18, paint={'wear': .7})
    # The weight: one block of iron.
    t.node('weight', (0, -42, 122))
    lump = ext('y', [(-62, 88, 2), (-67, 95, 2), (-67, 121, 2), (-48, 140, 2), (48, 140, 2), (67, 121, 2), (67, 95, 2), (62, 88, 2)], -106, 22, 2)
    lump = cut(lump, ext('y', face(51.5, 0), -140, 60, 0), both(ext('y', [(38.5, 90), (38.5, 116.5), (58.5, 116.5), (58.5, 90)], -140, 60, .4)), ext('y', [(-12, 80), (-12, 118, 1), (12, 118, 1), (12, 80)], -140, 60, .4), k=1)
    lump = cut(lump, both(ext('x', [(-88, 99, 3), (-88, 115, 3), (4, 115, 3), (4, 99, 3)], 63, 90, .7)), *[ext('x', [(y, 135.5, 1), (y, 150), (y + 6, 150), (y + 6, 135.5, 1)], -34, 34, .6) for y in (-94, -82, 0 - 8, 4)], k=1)
    lump = cut(lump, *[cyl('z', (0, y), 126, 160, 7, .4) for y in (-58, -26)], k=.8)
    t.cast('weight', lump, 'iron', 'weight', tris=4200, voxel=.6, paint={
        'wear': lambda p, n: np.maximum(np.clip((p[1] - 12) / 8, 0, 1) * .9, np.where((p[2] < 118) & (np.abs(p[0]) > 38) & (np.abs(p[0]) < 59), .8, 0)), 'oil': near((0, -40, 112), 20, 50)})
    for s, n in ((-1, 'l'), (1, 'r')):
        q = Matrix.Translation((s * 57.5, -42, 130.5)) @ Matrix.Rotation(s * math.radians(45), 4, 'Y')
        plate = [(-10, -50, 2), (10, -50, 2), (10, 50, 2), (-10, 50, 2)]
        t.pair('weightplate' + n, prism_mesh('p', plate, -5, 3, 1, 3, q, 'z', 8), prism_mesh('p', plate, -1, 3, 1, 1, q, 'z', 2), 'enamel', 'weight', paint={'wear': .2})
        t.bolts('platebolt' + n, [tuple(q @ Vector((0, y, 3))) for y in (-42, 42)], q.to_3x3() @ Vector((0, 0, 1)), size=4, kind='cap', node='weight')
    t.lathe('pinion', [(-9, 0), (-9, 14, 1), (9, 14, 1), (9, 0)], (0, -80, 121), (1, 0, 0), 'steel', 'weight', seg=16, texel=.6)
    # Tray with the next slug, folded from plate.
    t.node('tray', (-46, 176, 46))
    x, y, z = SLUG
    trough = ext('y', [(-107, 100, 1.5), (-107, 66, 2), (-88, 45, 2), (-40, 45, 2), (-32, 56, 2), (-32, 74, 1.5)], 110, 244, 1.4)
    trough = cut(trough, ext('y', [(-101.5, 130), (-101.5, 68, 2), (-85.5, 50.5, 2), (-43, 50.5, 2), (-37.5, 58, 2), (-37.5, 130)], 115.5, 260, .5), k=.8)
    trough = cut(trough, *[ext('x', [(q, 70, 3), (q, 90, 3), (q + 32, 90, 3), (q + 32, 70, 3)], -130, -95, .4) for q in (128, 174)], k=.6)
    hinge = [cyl('y', (-46, 42), q - 9, q + 9, 8, 1) for q in (128, 226)]
    t.cast('tray', join(trough, *hinge, k=1.6), 'dark', 'tray', tris=1700, voxel=.6, paint={'wear': strongest(lambda p, n: np.where(np.hypot(p[0] - x, p[2] - z) < 40, .5, 0), near((-107, 120, 98), 6, 24))})
    t.node('slug', SLUG, 'tray')
    t.lathe('slug', [(-60, 0), (-60, 27, 1.5), (-56, 32, 1.5), (-30, 32), (-30, 30.6, .6), (-26, 30.6, .6), (-26, 32), (22, 32, 2), (50, 15, 2), (60, 11, 1.5), (60, 0)], SLUG, (0, 1, 0), 'steel', 'slug', seg=30, steps=2, texel=1.1, paint={'wear': .4})
    t.lathe('slugband', [(-50, 31), (-50, 33.6, .6), (-40, 33.6, .6), (-40, 31)], SLUG, (0, 1, 0), 'brass', 'slug', seg=30, closed=False, texel=1.1, paint={'wear': .5})
    t.lathe('slugcap', [(-60.2, 13), (-62.5, 12, 1), (-62.5, 5, 1), (-61, 4), (-61, 0)], SLUG, (0, 1, 0), 'dark', 'slug', seg=18, closed=False)
    # Muzzle: an eight-sided block with three slots on every second face.
    muzzle = cut(join(ext('y', face(58, 2), 386, 440, 2), ext('y', face(54, 1.5), 368, 390, 1.4), k=2), hole(39, 300, 500), k=1.6)
    muzzle = cut(muzzle, *[turn(ext('x', [(398 + i * 13, BORE + 36), (398 + i * 13, BORE + 80), (405 + i * 13, BORE + 80), (405 + i * 13, BORE + 36)], -13, 13, .8), 'y', a, (0, 0, BORE)) for a in (0, 90, 270) for i in range(3)], k=1)
    t.cast('muzzle', muzzle, 'dark', tris=2800, voxel=.7, paint={'heat': lambda p, n: np.clip((p[1] - 404) / 44, 0, 1) * .75, 'wear': lambda p, n: np.clip((p[1] - 430) / 10, 0, 1) * .7})
    # Shoulder pad.
    pad = ext('x', [(-218, 24, 2), (-228, 4, 3), (-216, -34, 4), (-196, -34, 4), (-160, 6, 4), (-124, 24, 2)], -20, 20, 5)
    t.cast('pad', pad, 'rubber', tris=600, voxel=.8, texel=.6)
    t.cast('padhoop', cut(ext('y', face(57, 2), -216, -194, 1.6), ext('y', face(50.4, 0), -240, -170, 0), k=.8), 'dark', tris=700, voxel=.8, texel=.6)
    fore_grip(t, (0, 206, 8), (0, 216, -74), 16.5)
    t.bolts('padbolt', [(s * 48, y, 101) for s in (-1, 1) for y in (-52, 262)], (0, 0, 1), size=4.4, kind='cap')
    t.bolts('keelbolt', [(-23, 62, 32), (-23, 240, 36), (-23, -55, 34)], (-1, 0, 0), size=6, kind='cap')
    t.mirror('keelbolt', 'keelbolt#1', 'keelbolt#2')
    t.point('muzzle', (0, 440, BORE))
    t.point('grip_l', (0, 211, -34), (0, 1, 0))
