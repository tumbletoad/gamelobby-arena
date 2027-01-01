"""Riveter. A hammer runs in a slot along the receiver and strikes the top rivet of the wheel out through the snout.
One seat of the wheel passes through a heating loop. The rivet there glows when the second function is ready."""
from family import *

ENAMEL = 'green'
HOLD = dict(at=(.200, .385, -.226), turn=(1.2, 2.6, 0))
BORE = 88
HUB = 44
SEATS = 9
PITCH = BORE - HUB
WHEEL = 118  # middle of the wheel along the tool


def build(t):
    handle(t, 34, 74)
    along = lambda p, n: p[2] + .04 * p[0]

    # Receiver: one bar of steel, milled open for the hammer on top and on the holder's side.
    bar = ext('y', block(21, 54, 114, 8, 6), -65, 104, 1.1)
    tang = ext('x', [(-60, 27, 4), (-65, 40, 3), (-65, 58), (30, 58), (30, 27, 5), (16, 32, 4), (-18, 32, 4)], -13.5, 13.5, 1.4)
    bed = ext('x', [(24, 30, 5), (36, 24, 5), (84, 24, 6), (101, 38, 5), (101, 60), (24, 60)], -19, 19, 1.4)
    body = join(bar, tang, bed, k=2.2)
    body = cut(body, ext('y', [(-11.5, 84, 1), (11.5, 84, 1), (11.5, 130), (-11.5, 130)], 2, 94, .8), k=1)
    body = cut(body, ext('x', [(12, 78, 3), (12, 98, 3), (86, 98, 3), (92, 92, 3), (92, 78, 3)], -40, -8, .6), k=1.2)
    body = cut(body, cyl('y', (0, BORE), -52, 120, 14.6, .3), k=.8)
    # Slanted ports let the air of each stroke out.
    ports = [ext('x', [(-50 + i * 9.5, 76, 1.6), (-45.5 + i * 9.5, 76, 1.6), (-38.5 + i * 9.5, 102, 1.6), (-43 + i * 9.5, 102, 1.6)], 15.5, 40, .4) for i in range(5)]
    body = cut(body, both(join(*ports, k=0)), k=.8)
    # A step along the top and a relief under the panel keep the long faces from looking like a box.
    body = cut(body, both(ext('y', [(15.5, 109.5), (15.5, 130), (40, 130), (40, 109.5)], -54, 96, .6)), ext('x', [(40, 20), (48, 32, 4), (76, 32, 4), (84, 20)], -40, 40, .8), k=1)
    t.cast('receiver', body, 'graphite', tris=6200, paint={'oil': near((0, 48, 86), 14, 44), 'wear': strongest(near((0, 20, 114), 8, 40), near((-20, 60, 100), 6, 34)), 'grain': along})
    # Painted panel, screwed on.
    panel = ext('x', [(-60, 58, 1.5), (-55, 70, 1.5), (4, 70, 1.5), (14, 73.5, 1.5), (92, 73.5, 1.5), (99, 67, 1.5), (99, 42, 1.5), (87, 31, 1.5), (34, 31, 1.5), (24, 43, 1.5), (18, 58, 1.5)], 18.5, 23.4, .9)
    panel = cut(panel, ext('x', [(36, 39, 2), (30, 47, 2), (30, 62, 2), (36, 66, 2), (86, 66, 2), (91, 61, 2), (91, 46, 2), (83, 39, 2)], 22.2, 30, .4), k=.6)
    t.cast('panel', panel, 'enamel', tris=900, voxel=.5, paint={'wear': strongest(near((22, 30, 32), 8, 34), near((22, 95, 70), 6, 26), .12), 'oil': near((22, 60, 74), 6, 26)})
    t.mirror('panel')
    t.bolts('panelbolt', [(23.4, -48, 64.2), (23.4, 6, 64.2), (23.4, 33.5, 34.8 + 2), (23.4, 95, 69)], (1, 0, 0), size=3.8, kind='cap', mat='dark')
    t.mirror('panelbolt', 'panelbolt#1', 'panelbolt#2', 'panelbolt#3')
    t.lathe('cylinder', [(-52, 0), (-52, 14, .6), (1, 14, .8), (1, 9, 1), (6, 9, .8), (6, 0)], (0, 0, BORE), (0, 1, 0), 'steel', seg=22, paint={'oil': .5})
    back_plate(t, -65, 23.5, 50, 117, 94)

    # Hammer. Its top stands out of the slot, so every stroke can be seen.
    t.node('hammer', (0, 35, BORE))
    head = ext('y', [(-10.6, 74, 1), (-10.6, 113, 1), (-7, 119.5, 1), (7, 119.5, 1), (10.6, 113, 1), (10.6, 74, 1)], 12, 55, 1.2)
    head = cut(head, *[ext('x', [(y, 113.5, .6), (y + 3.4, 113.5, .6), (y + 5, 125), (y + 1.2, 125)], -30, 30, .3) for y in (17, 23.5, 30, 36.5)], k=.5)
    shoe = ext('x', [(14, 80, 1.5), (14, 96, 1.5), (53, 96, 1.5), (53, 80, 1.5)], -17, 0, .9)
    nose = turned('y', (0, BORE), [(50, 0), (50, 13.6, 2), (64, 13.6, 2), (68, 9, 1.5), (76, 9, 1), (76, 0)])
    t.cast('hammer', join(head, shoe, nose, k=1.6), 'steel', 'hammer', tris=2100, paint={'wear': .5, 'oil': near((0, 35, 80), 8, 30), 'heat': near((0, 78, BORE), 2, 20), 'grain': lambda p, n: p[2] + p[0] * .1})
    t.prism('gib', [(17, 83, 1), (50, 83, 1), (50, 93, 1), (17, 93, 1)], -19.6, -16.4, 'x', 'brass', 'hammer', bevel=.6, paint={'wear': 1.0})
    t.bolts('gibbolt', [(-19.6, 23, BORE), (-19.6, 44, BORE)], (-1, 0, 0), size=3.4, kind='cap', node='hammer')
    t.lathe('nose', [(0, 0), (0, 8.4, .6), (12, 7.8, 2), (12, 0)], (0, 75, BORE), (0, 1, 0), 'tungsten', 'hammer', seg=16, paint={'wear': 1.0})
    t.lathe('piston', [(0, 0), (0, 5.6, .4), (48, 5.6, .4), (48, 0)], (0, -28, BORE), (0, 1, 0), 'bright', 'hammer', seg=12)

    # Rivet wheel: a nine-sided sprocket with plain steel rivets.
    w0, w1 = WHEEL - 13, WHEEL + 11
    t.node('wheel', (0, WHEEL, HUB))
    spot = lambda i, r=PITCH: (r * math.cos(math.pi / 2 + i * 2 * math.pi / SEATS), HUB + r * math.sin(math.pi / 2 + i * 2 * math.pi / SEATS))
    disc = ext('y', [(*spot(i + d, 55.5), 1.5) for i in range(SEATS) for d in (-.17, .17)], w0, w1, 1.3)
    disc = cut(disc, *[ext('y', [(*spot(i + .5 + a, r), 2) for a, r in ((-.26, 60), (-.10, 40.5), (.10, 40.5), (.26, 60))], w0 - 9, w1 + 9, .5) for i in range(SEATS)], k=1)
    disc = cut(disc, turned('y', (0, HUB), [(w0 - 5, 20), (w0 - 5, 33.5), (w0 + 4, 32.5, 1), (w0 + 4, 21, 1)]), k=.8)
    disc = cut(disc, *[cyl('y', spot(i), w0 - 5, w0 + 2.4, 10.8, .3) for i in range(SEATS)], k=.5)
    t.cast('wheel', disc, 'dark', 'wheel', tris=2700, paint={'wear': lambda p, n: np.clip((np.hypot(p[0], p[2] - HUB) - 49) / 7, 0, 1) * .6, 'grain': lambda p, n: np.hypot(p[0], p[2] - HUB) + p[1]})
    t.prism('hub', [(q[0], q[1], 1) for q in ngon(6, 15, 0, HUB)], w0 - 4, w0 + 1, 'y', 'steel', 'wheel', bevel=1.2, paint={'wear': .5})
    x, z = spot(0)
    t.lathe('rivet', [(0, 0), (0, 9.0, .3), (1.6, 9.0, .8), (5.0, 7.0, 4), (6.6, 0)], (x, w0 + 2.4, z), (0, -1, 0), 'steel', 'wheel', seg=16, steps=2, texel=1.2, paint={'wear': .4})
    t.copies('rivet', [m for i, m in enumerate(ring(SEATS, 'y', (0, 0, HUB))) if i != SEATS - 2])
    # The seat beside the bore, on the holder's side, belongs to the heater.
    hx, hz = spot(1)
    t.node('hot', (hx, w0 + 2, hz))
    t.lathe('hot', [(0, 9.2), (1.7, 9.2, .8), (5.4, 7.2, 4), (7.2, 0)], (hx, w0 + 2.2, hz), (0, -1, 0), 'hot', 'hot', seg=18, steps=2, closed=False)
    y0 = w0 - 5
    lo, hi = coil_path('y', (hx, hz), y0 - 1, y0 - 10, 12.6, 2, 16, phase=-1.2)
    tail = lambda e, k: [Vector(q) for q in e] + curve([e[-1], (hx - 9, y0 - 17, hz + 3), (-33, 74, 71), (-31, 62, 70)], k)[1:]
    first = lambda e, k: curve([(-31, 62, 61), (-37, 74, 58), (hx - 12, y0 - 10, hz - 14), e[0]], k)[:-1]
    t.sweep('loop', first(lo, 5) + tail(lo, 5), 2.0, 'copper', sides=8, hi_path=first(hi, 12) + tail(hi, 12), texel=1.2, paint={'heat': near((hx, y0 - 4, hz), 14, 24)})
    t.cast('terminal', cut(ext('x', [(41, 57, 2), (41, 73, 2), (57, 73, 2), (60, 69, 2), (60, 57, 2)], -32, -22, 1.2), *[box((-30, y, 80), (30, 2.6, 12), .4) for y in (45, 51)], k=.6), 'porcelain', tris=420, voxel=.5)

    # Yoke: a flat plate before the wheel that carries barrel, axle and front handle.
    p0, p1 = w1 + 4, w1 + 15
    edge = [(-17, 116, 2), (17, 116, 2), (32, 106, 2), (63, 70, 2), (63, 18, 2), (38, -14, 2), (-16, -14, 2), (-34, 4, 2), (-34, 24, 2), (-20, 42, 2), (-23, 70, 2), (-23, 106, 2)]
    yoke = join(ext('y', edge, p0, p1, 1.4), cyl('y', (0, HUB), w1 - 14, p1 + 3, 12, 1), k=2)
    web = ext('x', [(p0, 16, 3), (p0, 74), (206, 74, 2), (216, 68, 2), (190, 46, 6), (178, 16, 3)], -9.5, 9.5, 1.6)
    yoke = join(yoke, web, ext('y', block(20, 66, 111, 9, 9), p1 - 4, p1 + 10, 1.2), k=2.4)
    yoke = cut(yoke, cyl('y', (0, BORE), 90, 240, 13, 0), both(ext('x', [(158, 48, 4), (158, 64, 3), (196, 64, 3), (181, 48, 5)], 6.5, 20, .8)), k=1)
    yoke = cut(yoke, ext('y', [(30, 24, 4), (30, 56, 4), (48, 56, 4), (54, 48, 4), (54, 26, 4), (44, 14, 4)], p0 + 5, p1 + 9, .8), k=1)
    t.cast('yoke', yoke, 'graphite', tris=4200, paint={'wear': strongest(near((62, p0, 66), 6, 28), near((30, p0, -14), 6, 30)), 'heat': near((0, p1 + 10, BORE), 2, 14), 'grain': lambda p, n: p[0] + p[2] * .1})
    # Guard over the far side of the wheel, bent from plate and painted.
    skin = lambda d: [(17 + d * .5, 116 + d, 2), (32 + d * .9, 106 + d * .7, 2), (63 + d, 70 + d * .4, 2), (63 + d, 18 - d * .4, 2), (38 + d * .6, -14 - d, 2), (14, -14 - d, 2)]
    guard = ext('y', skin(0) + [(q[0], q[1], 2) for q in reversed(skin(-4.2))], w0 - 2, p0 + 1, .9)
    guard = cut(guard, ext('x', [(w0 + 6, 30, 3), (w0 + 6, 58, 3), (p0 - 6, 58, 3), (p0 - 6, 30, 3)], 50, 80, .5), k=.8)
    t.cast('guard', guard, 'enamel', tris=1300, voxel=.6, paint={'wear': strongest(near((63, w0, 70), 6, 34), near((36, w0, -14), 6, 34), .12)})
    t.bolts('yokebolt', [(48, p0, 78), (52, p0, 12), (22, p0, -7)], (0, -1, 0), size=5, kind='cap')
    t.bolts('axle', [(0, p1 + 3, HUB)], (0, 1, 0), size=11, mat='steel')

    # Barrel: an eight-sided jacket with slots, the recoil spring inside.
    b0, b1 = p1 + 8, 238
    flat = [(q[0], q[1], 1) for q in ngon(8, 20.5, 0, BORE, math.pi / 8)]
    jacket = ext('y', flat, b0, b1, 1.2)
    jacket = cut(jacket, cyl('y', (0, BORE), b0 - 9, b1 + 9, 14.6, 0), k=.6)
    slots = []
    for i in range(8):
        a = i * 45
        if a == 270:
            continue
        for y in (168, 204):
            slots.append(turn(ext('x', [(y, BORE - 3.4, 3.2), (y, BORE + 3.4, 3.2), (y + 27, BORE + 3.4, 3.2), (y + 27, BORE - 3.4, 3.2)], 6, 40, .5), 'y', a, (0, 0, BORE)))
    jacket = cut(jacket, *slots, k=.8)
    t.cast('jacket', jacket, 'graphite', tris=3800, voxel=.6, paint={'wear': near((0, 236, BORE + 20), 6, 40), 'heat': lambda p, n: np.clip((p[1] - 214) / 60, 0, 1) * .3, 'grain': lambda p, n: np.arctan2(p[0], p[2] - BORE) * 20})
    t.lathe('tube', [(b0 - 6, 0), (b0 - 6, 8.6), (b1 - 4, 8.6), (b1 - 4, 0)], (0, 0, BORE), (0, 1, 0), 'bright', seg=14, texel=.6)
    lo, hi = coil_path('y', (0, BORE), b0 + 2, b1 - 4, 11.6, 11, 12)
    t.sweep('spring', lo, 1.8, 'steel', sides=5, hi_path=hi, texel=.5)
    nut = cut(ext('y', [(q[0], q[1], 1.2) for q in ngon(8, 22.5, 0, BORE, math.pi / 8)], b1, b1 + 13, 1.5), cyl('y', (0, BORE), b1 - 5, b1 + 20, 10, 0), k=.6)
    t.cast('nut', nut, 'dark', tris=520, voxel=.6, paint={'wear': .35})
    t.lathe('snout', [(b1 + 4, 0), (b1 + 4, 12.8), (b1 + 34, 12.0, .8), (b1 + 36, 10.6, .8), (b1 + 46, 10.6), (b1 + 46, 0)], (0, 0, BORE), (0, 1, 0), 'steel', seg=26, texel=1.0, paint={'heat': lambda p, n: np.clip((p[1] - 246) / 40, 0, 1) * .55})
    # The set: four hard jaws that hold a rivet until it is struck.
    e0, e1 = b1 + 42, 312
    jaws = ext('y', [(q[0], q[1], 1) for q in ngon(8, 16.5, 0, BORE, math.pi / 8)], e0, e1, 1.6)
    jaws = join(jaws, ext('y', [(q[0], q[1], 1) for q in ngon(8, 18.5, 0, BORE, math.pi / 8)], e0 + 6, e0 + 14, 1.2), k=1)
    jaws = cut(jaws, cyl('y', (0, BORE), e0 + 12, e1 + 9, 8.2, 0), *[turn(box((0, e1 - 4, BORE), (60, 22, 2.6), .3), 'y', a, (0, 0, BORE)) for a in (45, 135)], k=.7)
    t.cast('jaws', jaws, 'dark', tris=1100, voxel=.5, paint={'heat': lambda p, n: np.clip((p[1] - e0) / 30, 0, 1) * .8, 'wear': near((0, e1, BORE), 5, 20)})

    fore_grip(t, (0, 156, 20), (0, 162, -62))
    t.point('muzzle', (0, e1 + 2, BORE))
    t.point('grip_l', (0, 157, -22), (0, 1, 0))
