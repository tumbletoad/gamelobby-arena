"""Pipework: flanged iron mains in two sizes, a riser system of small pipe, valves, gauges and what holds them."""
import math
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, turn


def around(r):
    """Sides of a pipe. Large ones need more, or their edge shows corners."""
    return 24 if r < 0.2 else 44


def flange(p, m, r, paint, bolts=True):
    """Half a joint. Local Z points out of the pipe, the face is at 0."""
    w, t = r * 1.42 + 0.02, 0.022 + r * 0.05
    p.lathe([(r * 1.0, -t * 2.1), (r * 1.08, -t * 1.7), (r * 1.10, -t - 0.004), (w - 0.004, -t), (w, -t + 0.004), (w, -0.003), (w - 0.003, 0), (r * 0.8, 0)], m, paint, around(r) + 4)
    if not bolts:
        return
    n = 8 if r < 0.12 else 12 if r < 0.3 else 20
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        q = m @ move(math.cos(a) * (r * 1.24 + 0.01), math.sin(a) * (r * 1.24 + 0.01), -t)
        p.bolt(q.translation, m.to_3x3() @ -Z, max(0.014, min(0.036, r * 0.14)), washer=False)


def ends(p, r, paint, *frames):
    for m in frames:
        flange(p, m, r, paint)


def straight(p, r=0.15, length=2.0, paint='iron_green'):
    """Runs along X, centred."""
    p.tube([(-length / 2, 0, 0), (length / 2, 0, 0)], r, paint, around(r), caps=False)
    ends(p, r, paint, facing((length / 2, 0, 0), X), facing((-length / 2, 0, 0), -X))
    if length > 1.5 and p.lod < 2:                                       # maker's band around the middle of the casting
        p.lathe([(r, -0.03), (r * 1.05, -0.022), (r * 1.05, 0.022), (r, 0.03)], facing((0, 0, 0), X), paint, around(r))


def elbow(p, r=0.15, paint='iron_green'):
    """From -X, turning up to +Z. Centre lines meet at the origin, half a metre each way."""
    d = 0.5
    p.tube([(-d, 0, 0), (0, 0, 0), (0, 0, d)], r, paint, around(r), d * 0.72, caps=False, steps=9)
    ends(p, r, paint, facing((-d, 0, 0), -X), facing((0, 0, d), Z))


def tee(p, r=0.15, paint='iron_green'):
    d = 0.5
    p.tube([(-d, 0, 0), (d, 0, 0)], r, paint, around(r), caps=False)
    p.tube([(0, 0, 0), (0, 0, d)], r, paint, around(r), caps=False)
    p.lathe([(r * 1.32, r * 0.72), (r * 1.16, r * 1.0), (r * 1.04, r * 1.2), (r, r * 1.45)], None, paint, 24)
    ends(p, r, paint, facing((-d, 0, 0), -X), facing((d, 0, 0), X), facing((0, 0, d), Z))


def cap(p, r=0.15, paint='iron_green'):
    """Blind end for a pipe that comes from -X."""
    w, t = r * 1.42 + 0.02, 0.022 + r * 0.05
    p.lathe([(w, 0.002), (w, t), (w - 0.005, t + 0.005), (r * 1.05, t + 0.006), (r * 0.9, t + 0.02), (r * 0.5, t + 0.045), (0, t + 0.055)], facing((0, 0, 0), X), paint, around(r) + 4)
    n = 8 if r < 0.12 else 12 if r < 0.3 else 20
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        p.bolt((t + 0.005, math.cos(a) * (r * 1.24 + 0.01), math.sin(a) * (r * 1.24 + 0.01)), X, max(0.014, min(0.036, r * 0.14)), washer=False)


def handwheel(p, m, r=0.16, paint='iron_red', spokes=5, rim=0.016):
    """Local Z is the spindle. The rim is worn to bright metal by hands."""
    n = p.sides(28)
    ring = [(m @ move(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0)).translation for i in range(n)]
    p.tube(ring, rim, paint, 10, closed=True)
    p.lathe([(r * 0.20, -rim), (r * 0.24, -rim * 0.4), (r * 0.24, rim * 0.6), (r * 0.18, rim * 1.4), (0.012, rim * 1.5)], m, paint, 14)
    for i in range(spokes):
        a = 2 * math.pi * i / spokes
        q = [(m @ move(d * math.cos(a), d * math.sin(a), z)).translation for d, z in ((r * 0.18, 0), (r * 0.6, rim * 0.5), (r, 0))]
        p.tube(q, rim * 0.62, paint, 8, caps=False)
    p.bolt((m @ move(0, 0, rim * 1.5)).translation, m.to_3x3() @ Z, 0.02, 'brass_brushed', False)


def valve(p, r=0.15, paint='iron_green'):
    """Gate valve, one metre between its faces, spindle up."""
    d = 0.5
    p.tube([(-d, 0, 0), (d, 0, 0)], r, paint, around(r), caps=False)
    ends(p, r, paint, facing((-d, 0, 0), -X), facing((d, 0, 0), X))
    s = r / 0.15
    p.lathe([(r * 1.05, -r * 1.35), (r * 1.25, -r * 1.2), (r * 1.32, 0), (r * 1.25, r * 1.1), (r * 1.2, r * 1.5), (r * 1.62, r * 1.52), (r * 1.62, r * 1.72)], None, paint, 24)
    p.lathe([(0, -r * 1.42), (r * 0.7, -r * 1.42), (r * 1.05, -r * 1.35)], None, paint, 24)
    p.lathe([(r * 1.62, r * 1.74), (r * 1.62, r * 1.92), (r * 1.15, r * 1.96), (r * 1.05, r * 2.3), (r * 0.55, r * 2.9), (r * 0.42, r * 3.1), (r * 0.42, r * 3.5), (r * 0.52, r * 3.52), (r * 0.52, r * 3.65), (0.02, r * 3.68)], None, paint, 24)
    for i in range(8):
        a = math.radians(45 * i + 22.5)
        p.bolt((math.cos(a) * r * 1.42, math.sin(a) * r * 1.42, r * 1.92), Z, 0.02 * s ** 0.5, washer=False)
    for y in (-1, 1):
        p.box((0.05 * s, 0.022 * s, r * 2.0), (0, y * r * 0.52, r * 4.5), paint, 0.005)
    p.box((0.075 * s, r * 1.35, 0.035 * s), (0, 0, r * 5.55), paint, 0.008)
    p.tube([(0, 0, r * 3.6), (0, 0, r * 6.6)], 0.014 * s, 'brass_brushed', 10)
    handwheel(p, move(0, 0, r * 6.0), r * 1.35)


def saddle(p, r=0.15, height=0.5):
    """Floor support. The centre of the pipe is at the origin, the floor at -height."""
    p.box((0.36, r * 2 + 0.24, 0.02), (0, 0, -height + 0.01), 'iron_green', 0.004, skip='-z')
    top = -r * 0.55
    n = max(4, p.sides(16) // 2)
    arc = [((r + 0.004) * math.cos(t), (r + 0.004) * math.sin(t)) for t in (math.radians(200 + 140 * i / n) for i in range(n + 1))]
    w = r + 0.05
    p.slab([(w, top), (w * 0.8, -height + 0.02), (-w * 0.8, -height + 0.02), (-w, top)] + arc, 0.022, turn('Z', 90) @ turn('X', 90), 'iron_green', 0.003)
    p.slab([(0.015, -height + 0.02), (0.13, -height + 0.02), (0.03, -r - 0.03), (0.015, -r - 0.03)], 0.016, turn('X', 90), 'iron_green', 0.002)
    p.slab([(-0.015, -height + 0.02), (-0.13, -height + 0.02), (-0.03, -r - 0.03), (-0.015, -r - 0.03)], 0.016, turn('X', 90), 'iron_green', 0.002)
    k = max(8, p.sides(20))
    strap = [(0, (r + 0.006) * math.cos(t), (r + 0.006) * math.sin(t)) for t in (math.pi * i / k for i in range(k + 1))]
    for a, b in zip(strap, strap[1:]):
        mid = [(u + v) / 2 for u, v in zip(a, b)]
        ang = math.degrees(math.atan2(b[2] - a[2], b[1] - a[1]))
        p.box((0.05, math.dist(a, b) * 1.03, 0.007), (0, 0, 0), 'steel_dark', 0, move(*mid) @ turn('X', ang), skip='-y +y')
    for x in (-0.13, 0.13):
        for y in (-1, 1):
            p.bolt((x, y * (r + 0.075), -height + 0.02), Z, 0.022)


def wall_bracket(p, r=0.15, reach=0.35):
    """Holds a pipe at the origin, `reach` in front of a wall at -Y."""
    p.box((0.16, 0.018, r * 2 + 0.30), (0, -reach + 0.009, 0), 'iron_green', 0.004, skip='-y')
    p.box((0.05, reach - 0.02, 0.05), (0, -reach / 2, -r - 0.030), 'iron_green', 0.005, skip='-y')
    p.slab([(-reach + 0.018, -r - 0.05), (-reach + 0.018, -r - 0.17), (-0.02, -r - 0.05)], 0.014, turn('Z', 90) @ turn('X', 90), 'iron_green', 0.002)
    n = max(10, p.sides(24))
    ring = [(0, (r + 0.006) * math.cos(2 * math.pi * i / n), (r + 0.006) * math.sin(2 * math.pi * i / n)) for i in range(n)]
    for a, b in zip(ring, ring[1:] + ring[:1]):
        mid = [(u + v) / 2 for u, v in zip(a, b)]
        p.box((0.045, math.dist(a, b) * 1.03, 0.007), (0, 0, 0), 'steel_dark', 0, move(*mid) @ turn('X', math.degrees(math.atan2(b[2] - a[2], b[1] - a[1]))), skip='-y +y')
    for x in (-0.05, 0.05):
        for z in (-1, 1):
            p.bolt((x, -reach + 0.018, z * (r + 0.10)), Y, 0.020)


def gauge(p):
    """Pressure gauge on a short stem, facing +Y. Brass rim, plain pale dial, one dark hand."""
    p.tube([(0, 0, -0.16), (0, 0, -0.07)], 0.009, 'brass_brushed', 10)
    p.lathe([(0.016, -0.12), (0.016, -0.10), (0.011, -0.095)], None, 'brass_brushed', 6, exact=True)
    m = facing((0, -0.02, 0), Y)
    p.lathe([(0, 0), (0.074, 0), (0.080, 0.006), (0.080, 0.036), (0.086, 0.040), (0.086, 0.050), (0.078, 0.054), (0.074, 0.048)], m, 'brass_polished', 28)
    p.lathe([(0.074, 0.040), (0, 0.040)], m, 'enamel', 28)
    for i in range(9):
        a = math.radians(-225 + i * 270 / 8 - 90 + 90)
        p.box((0.002, 0.010, 0.001), (0, 0.062, 0.0405), 'steel_dark', 0, m @ turn('Z', -math.degrees(a) - 90)) if p.lod == 0 else None
    p.box((0.004, 0.062, 0.002), (0, 0.022, 0.043), 'steel_dark', 0, m @ turn('Z', 52))


PARTS = {}
for tag, r in (('small', 0.055), ('main', 0.15), ('large', 0.45)):
    for n in (1, 2, 4):
        PARTS[f'pipe_{tag}_{n}m'] = lambda p, r=r, n=n: straight(p, r, n)
    PARTS[f'pipe_{tag}_cap'] = lambda p, r=r: cap(p, r)
    if tag != 'large':
        PARTS[f'pipe_{tag}_elbow'] = lambda p, r=r: elbow(p, r)
        PARTS[f'pipe_{tag}_tee'] = lambda p, r=r: tee(p, r)
        PARTS[f'pipe_{tag}_bracket'] = lambda p, r=r: wall_bracket(p, r, 0.35 if r > 0.1 else 0.2)
        PARTS[f'pipe_{tag}_valve'] = lambda p, r=r: valve(p, r)


def large_elbow(p):
    d, r, paint = 1.0, 0.45, 'iron_green'
    p.tube([(-d, 0, 0), (0, 0, 0), (0, 0, d)], r, paint, 28, 0.82, caps=False, steps=10)
    ends(p, r, paint, facing((-d, 0, 0), -X), facing((0, 0, d), Z))


PARTS['pipe_large_elbow'] = large_elbow
PARTS['pipe_main_saddle'] = saddle
PARTS['pipe_large_saddle'] = lambda p: saddle(p, 0.45, 0.8)
PARTS['gauge'] = gauge
