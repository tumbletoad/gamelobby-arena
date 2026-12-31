"""The way up, painted so that nobody has to look for it. It has a colour of its own, and nothing else on this map is green.
Every ramp and stair that leads up wears it on both edges and in bars across, like the rungs of a ladder. The rising main of the pump wears it
too: it runs along the walls of every room to the next ramp, through a wall where the way goes through one, and climbs beside the ramp to the
head. Plates with a stair and an arrow stand at the corners. `marks` lists what of it can be seen, for check.py."""
from works import *

GREEN = 'enamel_green'
MID, WIDE = (WALL + EDGE) / 2, EDGE - WALL
BACK_MID = (REAR + END) / 2
ACROSS_RAMP = 5 / 9                                                      # both ramps and the stair climb this much from the sump
PIPE, LOW, HIGH = 0.085, -1.9, 3.15                                      # the main: its radius, and its height in the sump and on the winch floor
marks = []                                                               # (place, normal or None, how far away it still counts)


def build():
    both('ways', lines)
    both('way_main', main)
    both('way_plates', plates)


def lamp(p, m):
    """As on the edges of the bridge."""
    p.lathe([(0.05, 0), (0.05, 0.008), (0.035, 0.024), (0, 0.03)], m @ move(0, 0, 0.006), 'beacon', 10)
    p.lathe([(0.075, 0), (0.07, 0.012), (0.05, 0.014)], m @ move(0, 0, 0.004), 'steel_dark', 10)


def edge(p, a, b, offsets, wide=0.14, lift=0.002, rungs=0.0, lamps=True):
    """Along a slope from a to b, `offsets` metres beside its middle line: long green plates and short white ones. `rungs` is the length of the
    green bars across, one at every white plate."""
    a, b = Vector(a), Vector(b)
    d = b - a
    x = d.normalized()
    y = Z.cross(x).normalized()
    m = Matrix((x, y, x.cross(y))).transposed().to_4x4()
    n = round(d.length / 1.3)
    step = d.length / n
    for i in range(n):
        for o in offsets:
            for mat, at, long in ((GREEN, 0.36, 0.72), ('enamel_white', 0.86, 0.28)):
                m.translation = a + d * (i + at) / n + y * o
                p.box((step * long - 0.012, wide, 0.012), (0, 0, lift), mat, 0.003, m, skip='-z')
            if lamps:
                m.translation = a + d * (i + 0.36) / n + y * o
                lamp(p, m)
            marks.append((a + d * (i + 0.5) / n + y * o + Z * 0.08, None, 26))
        if rungs:
            m.translation = a + d * (i + 0.86) / n
            p.box((0.15, rungs, 0.01), (0, 0, lift - 0.001), GREEN, 0.002, m, skip='-z')


def flank(p, x, n, a, b, below, high=0.15):
    """The same on the side of a ramp, `below` metres under its edge. a and b are (y, z) at both ends."""
    m = facing((x, 0, 0), n)
    k = 1 if (m.to_3x3() @ X).y > 0 else -1
    parts = round(math.dist(a, b) / 1.3)
    for i in range(parts):
        for mat, t0, t1 in ((GREEN, 0.005, 0.715), ('enamel_white', 0.725, 0.995)):
            (y0, z0), (y1, z1) = ((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in ((i + t0) / parts, (i + t1) / parts))
            pts = [(y0 * k, z0 - below - high), (y1 * k, z1 - below - high), (y1 * k, z1 - below), (y0 * k, z0 - below)]
            if k * (y1 - y0) < 0:
                pts.reverse()
            p.slab(pts, 0.012, m @ move(0, 0, 0.004), mat, 0.0, back=False)
        t = (i + 0.5) / parts
        marks.append((Vector((x, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - below)) + Vector(n) * 0.05, Vector(n), 26))


def lines(p):
    half = WIDE / 2 - 0.1
    # From the sump to the landing at the door, and from there to the head.
    edge(p, (MID, 11, SUMP), (MID, 2, WINCH), (half, -half), rungs=WIDE - 0.36)
    flank(p, EDGE, X, (10.4, SUMP + 0.6 * ACROSS_RAMP), (2.0, WINCH), 0.22)
    edge(p, (MID, -2, WINCH), (MID, -11, HEAD), (half - 0.14, 0.14 - half), 0.1, rungs=WIDE - 0.62)
    flank(p, EDGE - 0.074, X, (-2.2, WINCH + 0.1), (-10.9, HEAD - 0.05), 0.15, 0.13)
    # The landing between them, seen from a deck.
    for i in range(3):
        p.box((0.14, 4 / 3 - 0.012, 0.012), (EDGE - 0.1, -2 + 4 / 3 * (i + 0.5), 0.002), GREEN, 0.003, skip='-z')
    # The stair inside.
    mid, wide = (10.8 + FAR) / 2, FAR - 10.8
    edge(p, (9.4, mid, SUMP), (0.4, mid, WINCH), (wide / 2 - 0.1, 0.1 - wide / 2), rungs=wide - 0.36)
    m = facing((0, 10.8, 0), -Y)
    z = lambda x: SUMP + (9.4 - x) * ACROSS_RAMP
    for i in range(7):
        for mat, t0, t1 in ((GREEN, 0.005, 0.715), ('enamel_white', 0.725, 0.995)):
            x0, x1 = 9.2 - 1.25 * (i + t0), 9.2 - 1.25 * (i + t1)
            p.slab([(x1, z(x1) - 0.22), (x1, z(x1) - 0.08), (x0, z(x0) - 0.08), (x0, z(x0) - 0.22)][::-1], 0.012, m @ move(0, 0, 0.032), mat, 0.0, back=False)
        marks.append((Vector((9.2 - 1.25 * (i + 0.5), 10.74, z(9.2 - 1.25 * (i + 0.5)) - 0.15)), -Y, 26))
    # Behind the deck.
    for a, b in (((BACK_MID, 11, SUMP), (BACK_MID, 2, WINCH)), ((BACK_MID, -2, WINCH), (BACK_MID, -11, HEAD))):
        edge(p, a, b, ((END - REAR) / 2 - 0.16, 0.16 - (END - REAR) / 2), rungs=END - REAR - 0.5)


# The rising main

def collar(p, at, n, r=0.17):
    """Where the main goes into a wall. No end of it stops in the air."""
    m = facing(at, n)
    p.lathe([(r, 0), (r, 0.02), (r - 0.02, 0.035), (0, 0.035)], m, 'steel_dark', 18, exact=True)
    for i in range(6):
        a = math.tau * i / 6
        stud(p, m @ Vector((0.13 * math.cos(a), 0.13 * math.sin(a), 0.035)), m.to_3x3() @ Z, 0.035, 'steel_dark')


def run(p, points, every=2.4, hang=None):
    """One line of the main with a flange every few metres. `hang` is the height of a ceiling that carries it on rods."""
    points = [Vector(q) for q in points]
    p.tube(points, PIPE, GREEN, 14, bend=0.16)
    for a, b in zip(points, points[1:]):
        d = b - a
        if d.length < 0.7:
            continue
        n = max(1, round(d.length / every))
        for i in range(n):
            at = a + d * (i + 0.5) / n
            m = facing(at, d)
            for s in (-1, 1):
                p.lathe([(PIPE, -0.02), (PIPE + 0.045, -0.02), (PIPE + 0.045, 0.02), (PIPE, 0.02)], m @ move(0, 0, s * 0.024), 'steel_dark', 14, exact=True)
            if hang is not None and abs(d.z) < 0.1:
                p.box((0.03, 0.03, hang - at.z - PIPE), at + d.normalized() * 0.3 + Z * ((hang - at.z + PIPE) / 2), 'steel_dark', 0, skip='-z +z')
        k = max(1, round(d.length / 1.2))
        marks.extend((a + d * (i + 0.5) / k, None, 18) for i in range(k))


def main(p):
    sunk = 0.03                                                         # within reach of a runner it is let into the stone up to here
    top = lambda y: (y - 2) * -ACROSS_RAMP                              # the lower ramp
    # From the pump along the open front of the sump. Beside the ramp it follows the slope down to its foot.
    front = WALL - 0.1
    meet = 2 + (-LOW - 0.5) / ACROSS_RAMP                               # where the line in the ramp has the height of the one along the front
    run(p, [(front, -PIT + 0.03, LOW), (front, meet, LOW), (front, 10.2, top(10.2) - 0.5)], hang=-0.4)
    run(p, [(10.4, -10.0, LOW), (front, -10.0, LOW)])
    # The wall beside the lowest deck, and across to the tower.
    run(p, [(REAR - 0.2, -PIT + sunk, LOW), (front, -PIT + sunk, LOW)])
    # Out of the tunnel between the piers.
    run(p, [(0, 0, LOW), (0, 1.92, LOW), (front, 1.92, LOW)], hang=-0.4)
    # Up through the floor beside the door, over it, and out where the next ramp begins.
    inner = WALL - 0.6
    run(p, [(front, 3.0, LOW), (inner + sunk, 3.0, LOW), (inner + sunk, 3.0, 3.56), (inner + sunk, -2.9, 3.56), (inner + sunk, -2.9, HIGH)])
    collar(p, (inner + sunk, 3.0, 0.0), Z)
    # Outside it is the rail of the upper ramp, up to the head.
    rail = lambda y: (-y - 2) * 0.5 + 0.95
    out = WALL + sunk
    run(p, [(out, -2.9, HIGH), (out, -2.9, rail(-2.9)), (out, -8.7, rail(-8.7)), (out, -9.3, HEAD - 0.12), (out - 0.4, -9.3, HEAD - 0.12)])
    # Along the long wall from behind the deck to the inner stair, whose rail it becomes.
    wall, y = -2.25, FAR - sunk
    back = lambda q: (q - 2) * -ACROSS_RAMP + 1.0
    end, over = END - sunk, 3.72                                         # over a door, on its girder
    at = 2 + (1.0 - wall) / ACROSS_RAMP
    run(p, [(end, at, wall), (end, y, wall), (6.25, y, wall), (0.4, y, 1.0), (0, y, 1.0), (0, y, HIGH), (0, 6.9, HIGH), (7.9, 6.9, HIGH), (7.9, 2.9, HIGH), (7.9, 2.9, over), (7.9, -2.9, over), (7.9, -2.9, HIGH), (inner, -2.9, HIGH)])
    foot = SUMP + 1.0 - 0.2 * ACROSS_RAMP
    run(p, [(9.6, y + 0.3, foot), (9.6, y, foot), (6.25, y, wall)])
    # The rail behind the deck, to the shelf.
    run(p, [(end + 0.3, 10.8, back(10.8)), (end, 10.8, back(10.8)), (end, 2, 1.0), (end, -2, 1.0), (end, -11, HEAD + 1.0), (end, -12.1, HEAD + 1.0), (end + 0.3, -12.1, HEAD + 1.0)])
    # The left aisle, through its wall into the winch chamber, and on through the next one to the door.
    run(p, [(inner - 0.02, -6.9, HIGH), (5.35, -6.9, HIGH), (5.35, -5.9, HIGH), (6.9, -5.9, HIGH), (6.9, -2.9, HIGH), (7.9, -2.9, HIGH)])
    run(p, [(0, 6.9, HIGH), (0, 5.9, HIGH), (6.9, 5.9, HIGH), (6.9, 2.9, HIGH), (7.9, 2.9, HIGH)])
    for spot, n in (((5.35, -6.8, HIGH), -Y), ((5.35, -6.0, HIGH), Y), ((7.0, -2.9, HIGH), -X), ((7.8, -2.9, HIGH), X), ((7.0, 2.9, HIGH), -X), ((7.8, 2.9, HIGH), X),
                    ((inner, -2.9, HIGH), -X), ((WALL, -2.9, HIGH), X), ((7.9, 6.8, HIGH), Y), ((7.9, 6.0, HIGH), -Y), ((WALL, -9.3, HEAD - 0.12), X), ((0, 6.8, HIGH), Y), ((0, 6.0, HIGH), -Y),
                    ((9.6, FAR, foot), -Y), ((END, 10.8, back(10.8)), -X), ((END, -12.1, HEAD + 1.0), -X)):
        collar(p, spot, n)


# Plates

def plate(p, m, left=False, size=0.8):
    """A stair and an arrow along it, white on black. It climbs to the right of whoever reads it, or to the left."""
    w, h, k = 1.5 * size, 0.96 * size, -1 if left else 1
    p.box((w, h, 0.03), (0, 0, 0.015), GREEN, 0.006, m, skip='-z')
    marks.append((m @ Vector((0, 0, 0.05)), m.to_3x3() @ Z, 34 * size))
    for x, y, a, b in ((0, h / 2 - 0.045, w - 0.06, 0.03), (0, 0.045 - h / 2, w - 0.06, 0.03), (w / 2 - 0.045, 0, 0.03, h - 0.12), (0.045 - w / 2, 0, 0.03, h - 0.12)):
        p.box((a, b, 0.004), (x, y, 0.031), 'enamel_white', 0, m, skip='-z')
    n, step = 5, 0.2 * size
    for i in range(n):
        high = 0.1 * size * (i + 1)
        p.box((step + 0.002, high, 0.004), (k * (-0.34 * size + step * i), -0.37 * size + high / 2, 0.032), 'enamel_white', 0, m, skip='-z')
    # The arrow lies over the stair, as steep as it is and well clear of it.
    slope = math.atan2(0.1, 0.2)
    q = m @ move(k * -0.24 * size, 0.13 * size, 0.032) @ turn('Z', k * math.degrees(slope))
    p.box((0.56 * size, 0.08 * size, 0.004), (0, 0, 0), 'enamel_white', 0, q, skip='-z')
    tip = [(0.24, -0.14), (0.48, 0.0), (0.24, 0.14)] if k > 0 else [(-0.24, 0.14), (-0.48, 0.0), (-0.24, -0.14)]
    p.slab([(x * size, y * size) for x, y in tip], 0.004, q, 'enamel_white', 0.0, back=False)
    for x in (-1, 1):
        for y in (-1, 1):
            stud(p, m @ Vector((x * (w / 2 - 0.1 * size), y * (h / 2 - 0.1 * size), 0.03)), m.to_3x3() @ Z, 0.03, 'steel_dark')


def plates(p):
    eye, high = SUMP + 1.93, WINCH + 1.96
    e = 0.004
    # The sump: on the piers, on the ends of ramp and stair, and on the walls where somebody arrives.
    plate(p, facing((6.4 + e, 4.1, eye), X))
    plate(p, facing((2.0 - e, 4.1, eye), -X), True)
    plate(p, facing((4.2, 6.2 + e, eye), Y), True)
    plate(p, facing((4.2, 2.0 - e, eye), -Y))
    plate(p, facing((6.4 + e, -4.1, eye), X))
    plate(p, facing((2.0 - e, -4.1, eye), -X))
    plate(p, facing((11.1 + e, -4.4, eye), X))
    plate(p, facing((9.6, -5.9 - e, eye), -Y), True)
    plate(p, facing((8.1 - e, -4.4, eye), -X), True)
    plate(p, facing((MID, 2.0 - e, eye), -Y), True)
    plate(p, facing((0.4 - e, 12.4, eye), -X))
    plate(p, facing((11.4, FAR - e, eye), -Y), True)
    plate(p, facing((8.4, -FAR + e, eye), Y))
    plate(p, facing((14.2, -FAR + e, eye), Y))
    plate(p, facing((EDGE - e, -12.3, eye), -X), True)
    # Around a deck that is down.
    plate(p, facing((19.6, -PIT + e, -0.98), Y), size=1.0)
    plate(p, facing((27.6, -PIT + e, -0.98), Y), size=1.0)
    plate(p, facing((19.6, FAR - e, -1.3), -Y), True, size=1.0)
    plate(p, facing((28.6, FAR - e, -1.3), -Y), size=1.0)
    plate(p, facing((24.0, FAR - e, eye - 0.1), -Y), True, size=1.0)
    plate(p, facing((END - e, 12.4, eye + 0.12), -X), size=1.0)            # clear of the ivory field under it, see rooms.py
    plate(p, facing((END - e, 0, high), -X), size=1.0)
    # The front of the tower, for the head.
    plate(p, facing((WALL + e, -3.68, 3.62), X), True, size=0.9)
    # The winch floor: towards the door from everywhere, because the next ramp begins behind it.
    plate(p, facing((WALL - 0.6 - e, 4.6, high), -X))
    plate(p, facing((7.0 - e, 4.2, high), -X))
    plate(p, facing((7.0 - e, -4.2, high), -X), True)
    plate(p, facing((2.2, 6.0 - e, high), -Y))
    plate(p, facing((6.1, -6.0 + e, high), Y), True)
    plate(p, facing((2.4, 6.8 + e, high), Y), True)
    plate(p, facing((5.8, 6.8 + e, high), Y), True)
    plate(p, facing((WALL - 0.6 - e, 12.3, high), -X))
    plate(p, facing((5.0 - e, -9.4, high), -X), True)
    plate(p, facing((6.8 + e, -9.4, high), X))
    plate(p, facing((8.2, -6.8 - e, high), -Y), True)
    plate(p, facing((8.0, -FAR + e, high), Y))
