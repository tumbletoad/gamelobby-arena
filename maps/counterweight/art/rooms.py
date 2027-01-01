"""Inside the tower: the gate room behind the door, the winch chamber under the open well, the two aisles, the sump with its piers, and the ramp behind a deck.
What a runner can touch stands out three centimetres at most, because the collision there is a flat wall. Ceilings may carry more."""
from works import *
from deck import coat, ragged
from tower import ashlar, portal, tread

CEIL, SLAB = HEAD - 0.4, WINCH - 0.4
INNER = WALL - 0.6                                                       # the back of the front wall
NEAR, FARTHER = 6.0, 6.8                                                 # the walls of the aisles along y
GATE = (7.0, 7.8)                                                        # the wall between gate room and winch chamber along x


def build():
    skins()
    for name, make in (('doors', doors), ('ceilings', ceilings), ('dado', dado), ('track', track), ('stair', stair), ('chest', chest), ('pump', pump), ('piers', piers), ('back', back)):
        for ob in both(name, make):
            if name in ('piers', 'back'):
                tones(ob, damp, 0.4)
    for ob in both('pit_field', pit_field, light='map'):
        tones(ob, lambda at: [v * max(0, min(1, (SUMP + 0.95 - at.z) / 0.8)) for v in (0.42, 0.3)], 0.08)
    paving()
    fittings()


def damp(at, n=None):
    """Water has stood in the sump, and splashes on."""
    foot = max(0, 1 - (at.z - SUMP) / 1.4)
    return 0.25 + 0.5 * foot, max(0, min(1, (-3.7 - at.z) / 1.3)) * 0.7


def skins():
    names = [f'{t}/{n}' for t in ('ember', 'tide') for n in ('gate', 'aisle')]
    place.skin('rooms', place.faces(*names), ASHLAR, (0.5, 1.2, 3.4), grime(WINCH, CEIL))
    piers_ = place.faces(*(f'{t}/sump/pier' for t in ('ember', 'tide')))
    place.skin('sump_piers', piers_, ASHLAR, (-4.4, -3.4, -2.0), lambda at, n: (0, max(0.2, 0.75 * (1 - (at.z - SUMP) / 1.6)), max(0, min(1, (-3.4 - at.z) / 1.6)) * 0.7))
    floor = place.faces(*(f'{t}/winch/floor' for t in ('ember', 'tide')), keep=lambda s, n, at: n.z < 0.5 and abs(at.x) < 11.9)
    place.skin('winch_under', floor, STONE, step=1.5, see=lambda at, n: (0, 0.35, 0))
    place.done.update(f'{t}/{n}' for t in ('ember', 'tide') for n in ('stair', 'chamber/chest', 'sump/pump', 'sump/main', 'back-rake/step'))


def paving():
    """Every floor of the inside in slabs. They wear along the ways that people take."""
    for h in HALVES:
        dice = random.Random(51)
        p = Part('floor_winch')
        hole = [(0.4, 10.8), (6.6, 10.8), (6.6, FAR), (0.4, FAR)]
        rail = [(0.73, -1.05), (INNER + 0.6, -1.05), (INNER + 0.6, 1.05), (0.73, 1.05)]
        flagstones(p, grid((0, -FAR, INNER + 0.6, FAR), (1.45, 1.0), [hole, rail], bond=True), WINCH, STONE, rng=dice)
        flagstones(p, grid((1.23, -0.67, INNER + 0.6, 0.67), (0.9, 0.67)), WINCH, STONE, rng=dice)
        ob = p.object()
        ob.matrix_world = h.m
        bpy.context.view_layer.update()

        def worn(at, n=None, half=h):
            q = half.m.inverted() @ at
            # Clean where boots go: from the door to the wheel and along the aisles.
            way = min(abs(q.y) if q.x > 1 else 9, abs(abs(q.y) - 9.0) + 0.6)
            return min(0.4, 0.1 + 0.12 * way), 0.3 + 0.35 * max(0, noise.noise(Vector((at.x * 0.3, at.y * 0.3, 7))))
        tones(ob, worn, 0.36, random.Random(52))
        p = Part('floor_sump')
        gutters = [(0, 7.0), (EDGE, 7.0), (EDGE, 7.6), (0, 7.6)], [(0, -7.6), (EDGE, -7.6), (EDGE, -7.0), (0, -7.0)]
        flagstones(p, grid((0, -FAR, EDGE, FAR), (1.82, 1.4), list(gutters), bond=True), SUMP, STONE, rng=dice)
        flagstones(p, grid((EDGE, PIT, END, FAR), (1.7, 1.7), bond=True), SUMP, STONE, rng=dice)
        for y in (-7.3, 7.3):
            # A drain below a grate, on the way that the water takes to the pump.
            n = 11
            p.box((EDGE, 0.6, 0.02), (EDGE / 2, y, SUMP - 0.1), 'steel_dark', 0, skip='-z -x +x -y +y')
            for i in range(n):
                w = EDGE / n
                for k in (-0.275, 0.275):
                    p.box((w - 0.01, 0.05, 0.05), (w * (i + 0.5), y + k, SUMP - 0.026), IRON, 0.005, skip='-z')
                for k in range(-4, 5):
                    p.box((w - 0.01, 0.018, 0.04), (w * (i + 0.5), y + k * 0.052, SUMP - 0.022), 'steel_dark', 0, skip='-z -x +x')
                p.box((0.05, 0.5, 0.045), (w * i + 0.03, y, SUMP - 0.024), IRON, 0, skip='-z')
        ob = p.object()
        ob.matrix_world = h.m
        bpy.context.view_layer.update()
        tones(ob, lambda at, n=None: (0.4, 0.45), 0.5, random.Random(54))


def doors(p):
    thick = GATE[1] - GATE[0]
    portal(p, facing((GATE[1], 0, 0), X), -2.4, 2.4, 3.4, 0.3, 0.6, 0.03, thick=thick)
    portal(p, facing((GATE[0], 0, 0), -X), -2.4, 2.4, 3.4, 0.3, 0.6, 0.03, thick=0)
    portal(p, facing((0, -NEAR, 0), Y), -4.6, -1.0, 3.0, 0.26, 0.5, 0.03, thick=thick)
    portal(p, facing((0, -FARTHER, 0), -Y), 1.0, 4.6, 3.0, 0.26, 0.5, 0.03, thick=0)
    # The way from the gate room to an aisle has walls for posts, so it only needs a girder.
    for y, n in ((NEAR, -Y), (FARTHER, Y), (-NEAR, Y), (-FARTHER, -Y)):
        m = facing((0, y, 0), n)
        k = m.to_3x3() @ X
        mid = (GATE[1] + INNER) / 2 * k.x
        long = INNER - GATE[1]
        if y < 0:
            mid, long = (4.86 + INNER) / 2 * k.x, INNER - 4.86
            continue
        p.box((long, 0.44, 0.02), (mid, 3.24, 0.01), IRON, 0.004, m, skip='-z')
        for z in (3.05, 3.43):
            p.box((long, 0.07, 0.03), (mid, z, 0.015), IRON, 0.006, m, skip='-z')
        rivets(p, m @ Vector((mid - long / 2 + 0.1, 3.24, 0.02)), m @ Vector((mid + long / 2 - 0.1, 3.24, 0.02)), n, 0.22, 0.045)
    p.box((INNER - GATE[1], FARTHER - NEAR, 0.02), ((INNER + GATE[1]) / 2, (NEAR + FARTHER) / 2, 2.996), IRON, 0, skip='-x +x +z')


def ceilings(p):
    """Riveted joists carry the head and the floor of the winch. The well has an iron edge."""
    z = CEIL - 0.11
    for y in (-2.2, -0.6, 1.0, 2.6, 4.2, 5.6):
        beam(p, (GATE[1], y, z), (INNER, y, z), 0.22, 0.2, IRON, 0.02, 0.025)
    for x in (0.8, 6.0, 7.6, 9.2, 10.8):
        beam(p, (x, FARTHER, z), (x, FAR, z), 0.22, 0.2, IRON, 0.02, 0.025)
    for x in (0.8, 2.4, 4.0, 7.6, 9.2, 10.8):
        beam(p, (x, -FAR, z), (x, -FARTHER, z), 0.22, 0.2, IRON, 0.02, 0.025)
    for (x0, y0, x1, y1, n) in ((5.6, -5.2, 5.6, 5.2, -X), (0, 5.2, 5.6, 5.2, -Y), (0, -5.2, 5.6, -5.2, Y)):
        a, b = Vector((x0, y0, HEAD - 0.2)), Vector((x1, y1, HEAD - 0.2))
        m = facing((a + b) / 2, n)
        long = (b - a).length
        p.box((long, 0.4, 0.02), (0, 0, 0.01), IRON, 0.003, m, skip='-z')
        for k in (-0.17, 0.17):
            p.box((long, 0.06, 0.05), (0, k, 0.025), IRON, 0.006, m, skip='-z')
        rivets(p, m @ Vector((-long / 2 + 0.12, 0, 0.02)), m @ Vector((long / 2 - 0.12, 0, 0.02)), n, 0.26, 0.05)
    z = SLAB - 0.11
    for x in (1.0, 7.3, 11.6):
        beam(p, (x, -FAR, z), (x, 10.8, z), 0.22, 0.22, IRON, 0.02, 0.028)
    for x in (2.6, 4.2, 5.8, 9.2):
        beam(p, (x, -2.0, z), (x, 2.0, z), 0.22, 0.2, IRON, 0.02, 0.025)
        beam(p, (x, 6.2, z), (x, 10.8, z), 0.22, 0.2, IRON, 0.02, 0.025)
        beam(p, (x, -FAR, z), (x, -6.2, z), 0.22, 0.2, IRON, 0.02, 0.025)


def dado(p):
    """Boards of oak as high as a hip between straps of iron, where trolleys once met the wall."""
    dice = random.Random(66)
    high = 1.16
    for at, n, a, b in (((GATE[0], 0, 0), -X, -5.94, -2.76), ((GATE[0], 0, 0), -X, 2.76, 5.94), ((0, NEAR, 0), -Y, 0.0, 6.96), ((0, -NEAR, 0), Y, 0.0, 0.7), ((0, -NEAR, 0), Y, 4.9, 6.96),
                        ((GATE[1], 0, 0), X, -5.94, -2.76), ((GATE[1], 0, 0), X, 2.76, 5.94), ((INNER, 0, 0), -X, -7.0, -2.4), ((INNER, 0, 0), -X, 2.4, 7.0),
                        ((0, FARTHER, 0), Y, 0.0, 7.0), ((0, -FARTHER, 0), -Y, 4.9, INNER - 0.05)):
        m = facing(at, n)
        k = 1 if (m.to_3x3() @ X).dot(X if abs(n.y) > 0.5 else Y) > 0 else -1
        lo, hi = sorted((a * k, b * k))
        long, mid = hi - lo, (lo + hi) / 2
        clad(p, m @ move(mid, high / 2, 0), long, high, IRON, 0.11, 0.012, (max(1, round(long / 1.15)), 1), 0.2)
        p.box((long, 0.05, 0.028), (mid, high + 0.02, 0.014), IRON, 0.008, m, skip='-z')
        boards, tall = 4, high - 0.04
        for i in range(boards):
            p.box((long - 0.02, tall / boards - 0.01, 0.02), (mid, 0.02 + tall * (i + 0.5) / boards, -0.004 - dice.uniform(0, 0.004)), 'timber', 0.004, m, skip='-z', grain='x')


def track(p):
    """Two rails let into the floor, from the landing to the yellow wheel. The stones came this way before the shaft was deep."""
    a, b = 1.23, INNER + 0.6
    for y in (-0.86, 0.86):
        n = 5
        w = (b - a) / n
        for i in range(n):
            x = a + w * (i + 0.5)
            p.box((w - 0.01, 0.37, 0.05), (x, y, -0.027), IRON, 0.004, skip='-z')
            p.box((w - 0.004, 0.085, 0.05), (x, y - 0.07, -0.022), 'steel_dark', 0.008, skip='-z', grain='x')
            for k in range(4):
                stud(p, (x - w / 2 + w * (k + 0.5) / 4, y + 0.1, -0.002), Z, 0.06, 'steel_dark')
    p.box((0.5, 2.1, 0.05), (0.98, 0, -0.026), IRON, 0.004, skip='-z')


def stair(p):
    """The iron stair from the sump, between a plate and the rock."""
    y0, y1 = 10.8, FAR
    foot, top_ = Vector((9.4, (y0 + y1) / 2, SUMP)), Vector((0.4, (y0 + y1) / 2, WINCH))
    tread(p, foot, top_, y1 - y0 - 0.02, 11)
    # Bars across it, flat enough to run over.
    d, n = top_ - foot, 34
    x = d.normalized()
    z = x.cross(Z.cross(x).normalized())
    m = Matrix((x, Z.cross(x).normalized(), z)).transposed().to_4x4()
    for i in range(n):
        m.translation = foot + d * (i + 0.5) / n
        p.box((0.05, y1 - y0 - 0.5, 0.012), (0, 0, 0.006), 'steel_dark', 0.004, m, skip='-z')
    m = facing((0, y0, 0), -Y)
    # Its upper edge ends a centimetre below the plates that people walk on.
    p.slab([(0.4, SUMP), (9.382, SUMP), (0.4, WINCH - 0.01)], 0.03, m @ move(0, 0, -0.016), IRON, 0.0, back=False)
    slope = lambda x_: SUMP + (9.4 - x_) * 5 / 9
    for i in range(1, 9):
        x_ = 9.4 - i
        high = slope(x_) - SUMP - 0.12
        if high > 0.2:
            p.box((0.09, high, 0.028), (x_, SUMP + high / 2, 0.012), IRON, 0.005, m, skip='-z')
    a, b = m @ Vector((9.4, SUMP, 0.012)), m @ Vector((0.4, WINCH, 0.012))
    q = facing((a + b) / 2, -Y, (Vector((5, 0, 9))).normalized())
    p.box(((b - a).length, 0.16, 0.03), (0, -0.09, 0), IRON, 0.008, q, skip='-z')
    rivets(p, a + Vector((-0.3, -0.018, 0.08)), b + Vector((0.2, -0.018, -0.2)), -Y, 0.24, 0.05)
    # The edge of the opening in the winch floor.
    for m2, long in ((facing((6.6, (y0 + y1) / 2, -0.2), -X), y1 - y0), (facing((3.5, y0, -0.2), Y), 6.2)):
        p.box((long, 0.42, 0.02), (0, 0.005, 0.01), IRON, 0.004, m2, skip='-z')
        rivets(p, m2 @ Vector((-long / 2 + 0.1, 0, 0.02)), m2 @ Vector((long / 2 - 0.1, 0, 0.02)), m2.to_3x3() @ Z, 0.24, 0.05)


def chest(p):
    """Where the riggers keep their shackles."""
    c = Vector((4.1, 3.9, 0))
    p.box((1.4, 1.4, 0.12), c + Z * 0.06, 'steel_dark', 0.01, skip='-z')
    crib(p, c, 1.36, 1.36, 1.08)
    p.box((1.4, 1.4, 0.12), c + Z * 1.24, IRON, 0.02)
    for y in (-0.4, 0.4):
        p.box((1.42, 0.09, 0.016), c + Vector((0, y, 1.3)), 'steel_dark', 0.004, skip='-z')


def pump(p):
    """The old pump of the sump, a drum of cast iron, with its main up to the ceiling."""
    x, y = 10.2, -10.0
    m = move(x, y, SUMP)
    p.lathe([(1.3, 0), (1.3, 0.12), (1.27, 0.16), (1.245, 0.2), (1.245, 0.86), (1.285, 0.9), (1.285, 1.02), (1.245, 1.06), (1.245, 1.72), (1.285, 1.76), (1.285, 1.88), (1.245, 1.92), (1.245, 2.2), (1.3, 2.24), (1.3, 2.36), (1.26, 2.4), (0, 2.4)], m, IRON, 48, exact=True)
    for z in (0.12, 0.96, 2.38):
        for i in range(24):
            a = 2 * math.pi * i / 24
            stud(p, m @ Vector(((1.27 if z < 1 else 1.12) * math.cos(a), (1.27 if z < 1 else 1.12) * math.sin(a), z + 0.02)), Z, 0.07, 'steel_dark')
    for i in range(12):
        a = math.radians(30 * i + 15)
        q = m @ turn('Z', math.degrees(a))
        p.box((0.05, 0.07, 0.64), (1.25, 0, 0.53), IRON, 0.008, q, skip='-z +z')
        p.box((0.05, 0.07, 0.64), (1.25, 0, 1.39), IRON, 0.008, q, skip='-z +z')
    p.tube([(x, y, SUMP + 2.36), (x, y, SLAB)], 0.3, IRON, 24, caps=False)
    for z in (SUMP + 2.5, SLAB - 0.12):
        p.lathe([(0.3, -0.05), (0.44, -0.05), (0.44, 0.05), (0.3, 0.05)], move(x, y, z), IRON, 28, exact=True)
        for i in range(10):
            a = 2 * math.pi * i / 10
            stud(p, (x + 0.37 * math.cos(a), y + 0.37 * math.sin(a), z + 0.05), Z, 0.07, 'steel_dark')
    # A plate with two gauges looks to the front.
    q = m @ facing((1.27, 0, 1.4), X)
    p.box((0.62, 0.34, 0.1), (0, 0, -0.028), 'enamel_black', 0.004, q, skip='-z')
    for k in (-0.15, 0.15):
        p.lathe([(0.125, 0), (0.125, 0.018), (0.11, 0.02), (0.1, 0.01), (0, 0.01)], q @ move(k, 0, 0.02), 'brass_brushed', 20, exact=True)
        p.lathe([(0.1, 0.0112), (0, 0.0112)], q @ move(k, 0, 0.02), 'enamel_white', 20, exact=True)
        p.box((0.012, 0.09, 0.002), (0.02, 0.02, 0.013), 'enamel_black', 0, q @ move(k, 0, 0.02) @ turn('Z', -40 * k / 0.15))


PIERS = ((2.0, 6.4, -6.2, -2.0), (2.0, 6.4, 2.0, 6.2), (8.1, 11.1, -5.9, -2.9))


def piers(p):
    """Each pier stands on a plinth, and iron bands hold it where the load comes down."""
    for x0, x1, y0, y1 in PIERS:
        c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0))
        for n, w, far in ((X, y1 - y0, (x1 - x0) / 2), (-X, y1 - y0, (x1 - x0) / 2), (Y, x1 - x0, (y1 - y0) / 2), (-Y, x1 - x0, (y1 - y0) / 2)):
            m = facing(c + n * far, n)
            k = max(2, round(w / 0.9))
            for i in range(k):
                p.box((w / k - 0.008 + (0.02 if i in (0, k - 1) else 0), 0.42, 0.05), (-w / 2 + w * (i + 0.5) / k, SUMP + 0.21, 0.005), STONE, 0.018, m, skip='-z -y')
            for z in (SLAB - 0.34,):
                p.box((w + 0.05, 0.2, 0.024), (0, z, 0.012), IRON, 0.005, m, skip='-z')
                for i in range(round(w / 0.24)):
                    stud(p, m @ Vector((-w / 2 + 0.12 + 0.24 * i, z, 0.024)), n, 0.055, IRON)
    # The high end of the inner stair, for whoever comes from the other half of the sump.
    ashlar(p, facing((0.4, (10.8 + FAR) / 2, 0), -X), (-(FAR - 10.8) / 2, SUMP, (FAR - 10.8) / 2, SLAB + 0.03), [SUMP + 0.625 * k for k in range(1, 7)], random.Random(63), (0.9, 1.5), 0.4)
    # The pier in the left aisle wears iron on its corners.
    x0, x1, y0, y1 = 5.0, 6.8, -10.6, -8.2
    for x, sx in ((x0, -1), (x1, 1)):
        for y, sy in ((y0, -1), (y1, 1)):
            p.box((0.16, 0.016, 2.2), (x - sx * 0.08, y + sy * 0.008, 1.1), IRON, 0.004)
            p.box((0.016, 0.16 + 0.016, 2.2), (x + sx * 0.008, y - sy * 0.072, 1.1), IRON, 0.004)
            for i in range(8):
                stud(p, (x - sx * 0.09, y + sy * 0.016, 0.2 + 0.27 * i), (0, sy, 0), 0.05, IRON)
                stud(p, (x + sx * 0.016, y - sy * 0.09, 0.2 + 0.27 * i), (sx, 0, 0), 0.05, IRON)


def back(p):
    """Behind the deck: two flights of long stone steps laid flush, a landing between them, and the block that somebody climbs."""
    mid, wide = (REAR + END) / 2, END - REAR
    tread(p, (mid, 11, SUMP), (mid, 2, WINCH), wide - 0.02, 17, STONE)
    tread(p, (mid, -2, WINCH), (mid, -11, HEAD), wide - 0.02, 16, STONE)
    flagstones(p, grid((REAR, -2, END, 2), (1.2, 1.0), bond=True), WINCH, STONE, rng=random.Random(5))
    # An iron nose along the pit, all the way up.
    p.tube([(REAR + 0.05, 11, SUMP - 0.05), (REAR + 0.05, 2, WINCH - 0.05), (REAR + 0.05, -2, WINCH - 0.05), (REAR + 0.05, -11, HEAD - 0.05)], 0.07, IRON, 8)
    c = Vector((REAR + 0.8, -12.1, HEAD))
    p.box((1.6, 2.6, 0.1), c + Z * 0.05, 'steel_dark', 0.0, skip='-z')
    crib(p, c, 1.56, 2.56)
    for i in range(2):
        p.box((1.6, 1.3 - 0.008, 0.06), c + Vector((0, -0.65 + 1.3 * i, 1.07)), 'steel_tread', 0.006)


def pit_field(p):
    """A broad ivory field on the wall where the walk beside a deck ends and the ramp begins, up to the shoulders of a runner. Whoever stands there stands out by it.
    It is the paint of the counterweights. The water has eaten its lower edge and left a few flakes under it. The sign above hangs on bare stone."""
    dice = random.Random(83)
    m, half, top_ = facing((END, 12.5, SUMP), -X) @ move(0, 0, 0.005), 1.33, 1.47
    a, b, c = (dice.uniform(0, math.tau) for _ in range(3))
    low = lambda x: 0.36 + 0.06 * math.sin(3.1 * x + a) + 0.04 * math.sin(7.7 * x + b) + 0.025 * math.sin(17 * x + c)
    spot = lambda x, y, r: [(x + math.cos(k * math.tau / 9) * r * dice.uniform(0.6, 1.35), y + math.sin(k * math.tau / 9) * r * dice.uniform(0.5, 1.1)) for k in range(9)]
    outline = [(x, low(x) + dice.uniform(-0.014, 0.014) if y < 0.4 else y) for x, y in ragged(dice, [(-half, 0.36), (half, 0.36), (half, top_), (-half, top_)])]
    outline = [q for i, q in enumerate(outline) if math.dist(q, outline[i - 1]) > 0.01]
    bare = []
    for i in range(11):
        x, r = -1.15 + 0.23 * i + dice.uniform(-0.05, 0.05), dice.uniform(0.012, 0.042)
        bare.append(spot(x, low(x) + 0.08 + r + 0.45 * dice.random() ** 2, r)[::-1])
    coat(p, [outline, *bare], m, 'iron_ivory')
    for i in range(14):
        x, r = -1.2 + 0.185 * i + dice.uniform(-0.04, 0.04), dice.uniform(0.01, 0.034)
        coat(p, [spot(x, low(x) - 0.05 - r - 0.12 * dice.random() ** 2, r)], m, 'iron_ivory')


PIT_LAMPS, PIT_LAMP = (21, 29), SUMP + 4.6


def pit_lamp(p):
    """Two long lamps of the machine room on the wall over the walk, one for each half of it. They light whoever stands there and the side of the deck behind them.
    A hood keeps the tubes out of the eyes of everybody above, and tie rods hold it up."""
    for u in PIT_LAMPS:
        m = facing((u, FAR, PIT_LAMP), -Y)
        p.box((1.96, 0.21, 0.02), (0, 0.045, 0.01), 'steel_dark', 0.004, m, skip='-z')
        p.extrude([(0.150, 0.0), (0.150, 0.03), (0.045, 0.235), (0.031, 0.228), (0.136, 0.024), (0.136, 0.0)], 1.94, m, IRON)
        p.extrude([(0.132, 0.02), (0.132, 0.026), (0.030, 0.224), (0.025, 0.220), (0.124, 0.020)], 1.92, m, 'enamel_white')
        p.tube([m @ Vector((x, 0.045, 0.105)) for x in (-0.9, 0.9)], 0.027, 'beacon', 12)
        for x in (-0.965, 0.965):
            p.extrude([(0.156, 0.0), (0.156, 0.034), (0.046, 0.242), (0.010, 0.236), (-0.040, 0.06), (-0.040, 0.0)], 0.014, m @ move(x, 0, 0), IRON)
        for x in (-0.6, 0, 0.6):
            p.tube([m @ Vector(q) for q in ((x, 0.030, 0.228), (x, -0.004, 0.17), (x, -0.020, 0.09), (x, -0.030, 0.015))], 0.006, 'steel_dark', 6, 0.04)
        for x in (-0.72, 0.72):
            p.tube([m @ Vector((x, 0.46, 0.012)), m @ Vector((x, 0.075, 0.195))], 0.009, 'steel_dark', 8)
            stud(p, m @ Vector((x, 0.47, 0.0)), -Y, 0.045, 'steel_dark')
            stud(p, m @ Vector((x, 0.078, 0.196)), m.to_3x3() @ Vector((0, 0.89, 0.46)), 0.03, 'steel_dark')
    # They hang on one wire from a box beside the tower.
    y, z, box = FAR - 0.03, PIT_LAMP + 0.09, 16.3
    for a, b in ((box, PIT_LAMPS[0] - 0.96), (PIT_LAMPS[0] + 0.96, PIT_LAMPS[1] - 0.96)):
        p.tube([(a, y, z), (b, y, z)], 0.013, 'steel_galvanised', 8)
        for i in range(1, 4):
            p.box((0.03, 0.05, 0.05), (a + (b - a) * i / 4, FAR - 0.024, z), 'steel_dark', 0.004, skip='+y')
    p.box((0.34, 0.13, 0.46), (box, FAR - 0.064, z), IRON, 0.012, skip='+y')
    p.box((0.27, 0.012, 0.37), (box, FAR - 0.134, z), 'steel_dark', 0.004, skip='+y')
    p.tube([(box, y, z + 0.22), (box, y, z + 2.4), (box, FAR + 0.05, z + 2.4)], 0.013, 'steel_galvanised', 8, 0.08)


def fittings():
    both('pit_lamp', pit_lamp)
    for h in HALVES:
        up = 'lamp_bulkhead'
        # The rooms take their light from the well and the slot. Lamps mark the corners where the ways part.
        for x, y, z, turn_ in ((INNER, 4.4, 2.6, 90), (INNER, -4.6, 2.6, 90), (GATE[1], 3.6, 2.7, -90), (GATE[1], -3.9, 2.7, -90), (3.6, NEAR, 2.7, 180), (5.8, -NEAR, 2.7, 0),
                               (8.6, FAR, 2.6, 180), (1.0, FARTHER, 2.6, 0), (2.8, -FAR, 2.6, 0), (9.4, -FAR, 2.6, 0), (6.8, -9.4, 2.6, -90)):
            h.put(up, (x, y, z), turn_, scale=1.25, lod=1)
        for x, y, z, turn_ in ((6.4, 4.1, -2.4, -90), (6.4, -4.1, -2.4, -90), (4.2, 6.2, -2.4, 0), (4.2, -6.2, -2.4, 180), (2.0, 4.1, -2.4, 90), (2.0, -4.1, -2.4, 90), (9.6, -2.9, -2.4, 0), (12.6, -FAR, -2.2, 0), (13.4, FAR, -2.7, 180)):
            h.put(up, (x, y, z), turn_, scale=1.25, lod=1)
        for x, y in ((3.4, 1.0), (8.2, 1.0), (13.4, 1.0), (5.0, 10.2), (10.4, 10.2), (5.0, -10.2), (10.4, -10.2)):
            h.put('lamp_strip', (x, y, SLAB - 0.02), 90, scale=1.2, lod=0)
        # The sump is cool, as deep under the ground as it lies. Only the corner where both ways up begin is warm, so light shows the way out as well.
        cool, warm = '#d3e2f5', '#ffcf8f'
        for at, size, watts, color in (((8.2, 0, SLAB - 0.4), (15, 5), 250, cool), ((8.2, 10.4, SLAB - 0.4), (15, 6), 250, cool), ((8.2, -10.4, SLAB - 0.4), (15, 6), 250, cool), ((11.4, 12.4, SLAB - 0.4), (2, 2), 240, warm),
                                       ((9.6, 0, CEIL - 0.4), (3, 9), 60, None), ((5.4, 10.4, CEIL - 0.4), (9, 5), 60, None), ((5.4, -10.4, CEIL - 0.4), (9, 5), 60, None)):
            fill(h.m @ Vector(at), size, watts, *[color] * bool(color))
        # The pits. Tide's lies under the sunny wall and never sees the sun, so its lamps are stronger: both should play alike. Without them it would be a black
        # hole, and the hull in it too dark to see anybody before it.
        for u in PIT_LAMPS:
            wash(h.m @ facing((u, FAR - 0.3, PIT_LAMP), -Y) @ turn('X', 42), (2.0, 0.3), (100, 140)[h.team], cool)
        dice = random.Random(71 + h.team)
        for at, n in (((GATE[1], 4.9, 3.9), X), ((GATE[0], -4.4, 3.9), -X), ((2.0, NEAR, 3.9), -Y), ((7.4, FARTHER, 3.9), Y), ((9.6, FAR, 3.9), -Y), ((4.4, -FAR, 3.9), Y)):
            leak(h.m @ Vector(at), h.m.to_3x3() @ n, 0.8, dice)
        for at, n in (((6.4, 3.0, -0.6), X), ((6.4, -5.2, -0.6), X), ((3.2, 6.2, -0.6), Y), ((5.4, -6.2, -0.6), -Y), ((11.1, -4.4, -0.6), X), ((9.0, -2.9, -0.6), Y)):
            leak(h.m @ Vector(at), h.m.to_3x3() @ n, 1.2, dice)
        sign('hazard', h.m @ facing((GATE[1] + 0.001, 4.3, 2.0), X), 0.0 + 0.7, 'decal_marks_dark')
