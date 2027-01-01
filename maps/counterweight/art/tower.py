"""The tower: what was left standing when the shaft was sunk around it. Dressed stone, iron around every opening, iron ramps on its front."""
from works import *

SKIN = 0.6                                                              # thickness of the front wall
FRONT = facing((WALL, 0, 0), X)                                         # x to the right of somebody who comes out, which is +y, and y up


def build():
    front()
    ramps()
    head()
    soffits()


# Masonry

def ashlar(p, m, box, courses, dice, long=(0.8, 1.5), thick=SKIN, relief=0.012, mat=STONE, bevel=0.016):
    """Squared stone in courses, in the frame m with its face at z = 0. box is (left, low, right, high)."""
    x0, z0, x1, z1 = box
    lines = [z0] + [c for c in courses if z0 + 0.12 < c < z1 - 0.12] + [z1]
    for k, (a, b) in enumerate(zip(lines, lines[1:])):
        cuts = [0.0]
        w = x1 - x0
        if w <= long[1] * 1.15:
            cuts = [0.0, w]
        else:
            n = max(2, round(w / dice.uniform(*long)))
            step = w / n
            shift = step * (0.5 if k % 2 else 0)
            cuts = sorted({0.0, w, *(round(i * step + shift + dice.uniform(-0.08, 0.08), 3) for i in range(1 if shift == 0 else 0, n))})
            cuts = [c for i, c in enumerate(cuts) if i == 0 or c - cuts[i - 1] > 0.28 or c == w]
            if len(cuts) > 2 and cuts[-1] - cuts[-2] < 0.28:
                cuts.pop(-2)
        for c, d in zip(cuts, cuts[1:]):
            e, back = 0.004, dice.uniform(0, relief)
            p.box((d - c - 2 * e, b - a - 2 * e, thick - 2 * back), (x0 + (c + d) / 2, (a + b) / 2, -thick / 2), mat, bevel, m)
    p.box((x1 - x0 - 0.05, z1 - z0 - 0.05, thick - 0.08), ((x0 + x1) / 2, (z0 + z1) / 2, -thick / 2), mat, 0, m)


def portal(p, m, left, right, high, wide=0.3, deep=0.5, proud=0.05, colour=None, thick=SKIN):
    """An iron frame around an opening that reaches the floor: posts, a girder over them, and angles on the corners of a wall that is `thick`.
    Between the angles the reveal is stone, because a black plate as deep as the wall would hide whoever stands before it."""
    for s, x in ((-1, left), (1, right)):
        p.box((wide, high, proud), (x + s * wide / 2, high / 2, proud / 2), IRON, 0.008, m, skip='-z', grain='y')
        for z in (-0.05, 0.05 - thick) if thick else ():
            p.box((0.02, high, 0.12), (x + s * 0.004, high / 2, z), IRON, 0.002, m, skip='-y')
        n = round(high / 0.3)
        for i in range(n):
            for k in (0.25, 0.75):
                stud(p, m @ Vector((x + s * wide * k, high * (i + 0.5) / n, proud)), m.to_3x3() @ Z, 0.045, IRON)
        p.box((wide + 0.12, 0.3, proud + 0.03), (x + s * wide / 2, 0.15, (proud + 0.03) / 2), IRON, 0.012, m, skip='-z')
    a, b = left - wide - 0.12, right + wide + 0.12
    mid, w = (a + b) / 2, b - a
    p.box((w, deep, proud), (mid, high + deep / 2, proud / 2), IRON, 0.006, m, skip='-z')
    for y in (0.035, deep - 0.035):
        p.box((w, 0.07, proud + 0.075), (mid, high + y, (proud + 0.075) / 2), IRON, 0.01, m, skip='-z')
    n = max(3, round(w / 0.6))
    for i in range(n + 1):
        x = a + 0.05 + (w - 0.1) * i / n
        p.box((0.05, deep - 0.14, proud + 0.05), (x, high + deep / 2, (proud + 0.05) / 2), IRON, 0.005, m, skip='-z')
    for i in range(n):
        for k in (0.33, 0.67):
            for y in (0.12, deep - 0.12):
                stud(p, m @ Vector((a + 0.05 + (w - 0.1) * (i + k) / n, high + y, proud)), m.to_3x3() @ Z, 0.045, IRON)
    if thick:
        p.box((right - left, 0.02, thick + 0.02), (mid, high - 0.004, -thick / 2), IRON, 0, m, skip='-x +x')
    if colour:
        p.box((w - 1.3, deep - 0.24, 0.012), (mid, high + deep / 2, proud + 0.056), colour, 0.003, m, skip='-z')
        for x in (a + 0.62, b - 0.62):
            for y in (-0.08, 0.08):
                stud(p, m @ Vector((x + (0.06 if x < mid else -0.06), high + deep / 2 + y, proud + 0.062)), m.to_3x3() @ Z, 0.035, 'steel_dark')


def front():
    place.done.update(s.name for s in place.find(*(f'{t}/front/' for t in ('ember', 'tide'))))
    courses = (0.55, 1.25, 1.95, 2.65, 3.4)
    for h in HALVES:
        dice = random.Random(90)
        p = Part('front')
        for box in ((-FAR, 0, -10.4, 4.1), (-10.4, 2.8, -7.2, 4.1), (-7.2, 0, -2, 4.1), (-2, 3.4, 2, 4.1), (2, 0, 7.2, 4.1), (7.2, 3.0, 10.4, 4.1), (10.4, 0, FAR, 4.1)):
            ashlar(p, FRONT, box, courses, dice)
        ob = p.object()
        ob.matrix_world = h.m
        bpy.context.view_layer.update()

        def near(at, half=h):
            q = half.m.inverted() @ at
            foot = max(0, 1 - q.z / 0.5) * 0.7 if q.x > WALL - 0.1 else 0.2
            drip = max(0, 1 - (4.1 - q.z) / 0.7) * 0.55
            return max(foot, drip), max(soaked(q.z), max(0, 1 - q.z / 0.35) * 0.55)
        tones(ob, near, 0.28, random.Random(8))
        ob['light'] = 'map'
        # The edge of the head: a course that throws the rain clear of the wall.
        p = Part('cornice')
        n = 20
        for i in range(n):
            w = 2 * FAR / n
            y = -FAR + w * (i + 0.5)
            p.box((0.5, w - 0.01, 0.4), (WALL - 0.21, y, 4.3), STONE, 0.02)
        for i in range(24):
            w = 2 * FAR / 24
            p.box((0.4, w - 0.01, 0.38), (WALL - 0.2, -FAR + w * (i + 0.5), -0.2), STONE, 0.018)
        ob = p.object()
        ob.matrix_world = h.m
        bpy.context.view_layer.update()
        tones(ob, lambda at, n=None: (0.3, soaked(at.z)), 0.32, random.Random(4))
        p = Part('portals')
        portal(p, FRONT, -2, 2, 3.4, 0.34, 0.62, 0.05, 'enamel_white')
        portal(p, FRONT, 7.2, 10.4, 3.0, 0.24, 0.46, 0.04)
        portal(p, FRONT, -10.4, -7.2, 2.8, 0.24, 0.46, 0.04)
        p.object().matrix_world = h.m
        bpy.context.view_layer.update()
        what = 'sun' if h.team == 0 else 'waves'
        sign(what, h.m @ facing((WALL + 0.001, 4.72, 2.05), X), 2.3, 'decal_marks_dark')
        # The mark of the crew stands on the plate over its door, between two arrows down to the wheel.
        plate = facing((WALL + 0.12, 0, 3.71), X)
        sign(what, h.m @ plate, 0.62, 'decal_marks_dark')
        for x in (-1.05, 1.05):
            sign('dashes', h.m @ plate @ move(x, 0, 0), 0.5, 'decal_marks_dark')
        # The left lamp hangs over the ramp, so that the plate beside the door keeps the place that every start sees past the goods on the deck.
        for y, z in ((-5.2, 3.7), (3.0, 3.0)):
            h.put('lamp_bulkhead', (WALL, y, z), -90, scale=1.5, lod=1)
        for y in (-7.0, -2.7, 7.0, 10.6):
            leak(h.m @ Vector((WALL, y, 4.06)), h.m.to_3x3() @ X, 0.9, random.Random(int(y * 10)))
        for y in (-7.8, -9.9, 2.6, 8.0, 10.0, -2.4):
            rust(h.m @ Vector((WALL + 0.001, y, 2.9 if abs(y) > 5 else 3.42)), h.m.to_3x3() @ X, 1.1, random.Random(int(y * 7)))


# Ramps

def tread(p, a, b, wide, plates, mat='steel_tread', lift=0.0):
    """Plates across a slope from a to b, points on its middle line."""
    a, b = Vector(a), Vector(b)
    d = b - a
    x = d.normalized()
    y = Z.cross(x).normalized()
    z = x.cross(y)
    m = Matrix((x, y, z)).transposed().to_4x4()
    for i in range(plates):
        m.translation = a + d * (i + 0.5) / plates
        p.box((d.length / plates - 0.008, wide, 0.05), (0, 0, -0.025 + lift), mat, 0.005, m, skip='-z')
        if mat == 'steel_tread':
            for s in (-1, 1):
                for k in (-0.4, 0.4):
                    stud(p, m @ Vector((k * d.length / plates, s * (wide / 2 - 0.07), lift)), z, 0.045, 'steel_dark')
    return m


def below(poly, room):
    """The part of a polygon where room(point) is not negative."""
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        ra, rb = room(a), room(b)
        if ra >= 0:
            out.append(a)
        if (ra >= 0) != (rb >= 0):
            t = ra / (ra - rb)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    # Two corners in one place make a face without a normal.
    return [q for q, r in zip(out, out[1:] + out[:1]) if math.dist(q, r) > 0.012]


def ramps():
    mid, wide = (WALL + EDGE) / 2, EDGE - WALL

    def upper(p):
        # A flight of iron from the landing to the head: two riveted girders, ribs between them, plates on top.
        a, b = Vector((mid, -2, WINCH)), Vector((mid, -11, HEAD))
        d = b - a
        tread(p, a, b, wide - 0.32, 9)
        for x in (WALL + 0.09, EDGE - 0.09):
            q = Vector((x - mid, 0, -0.215))
            beam(p, a + q, b + q, 0.43, 0.18, IRON, 0.03, 0.03)
        n = 9
        for i in range(n + 1):
            c = a + d * i / n - Z * 0.2
            p.box((wide - 0.2, 0.07, 0.26), c, IRON, 0.004, skip='-x +x +z')
        # Rivets on the outer web.
        for k in range(28):
            c = a.lerp(b, (k + 0.5) / 28)
            for z in (-0.09, -0.34):
                stud(p, (EDGE - 0.072, c.y, c.z + z), X, 0.045, IRON)
        # The top runs level to the wall of the shaft.
        for x0, x1, y0, y1 in ((WALL, EDGE, -12.4, -11), (WALL, WALL + 1.2, -FAR, -12.4)):
            n = 3 if x1 - x0 > 2 else 1
            w = (x1 - x0) / n
            for i in range(n):
                p.box((w - 0.008, y1 - y0 - 0.008, 0.05), (x0 + w * (i + 0.5), (y0 + y1) / 2, HEAD - 0.025), 'steel_tread', 0.005, skip='-z')
            p.box((x1 - x0, y1 - y0, 0.34), ((x0 + x1) / 2, (y0 + y1) / 2, HEAD - 0.225), IRON, 0.01)
            for y, n_ in ((y0, -Y), (y1, Y)):
                rivets(p, (x0 + 0.1, y, HEAD - 0.12), (x1 - 0.1, y, HEAD - 0.12), n_, 0.24, 0.045)
            rivets(p, (x1, y0 + 0.1, HEAD - 0.12), (x1, y1 - 0.1, HEAD - 0.12), X, 0.24, 0.045)
        # A post of cast iron with brackets under its end.
        x, y = EDGE - 0.6, -11.8
        p.lathe([(0.4, 0), (0.4, 0.18), (0.36, 0.24), (0.38, 0.5), (0.34, 0.6), (0.34, 8.3), (0.37, 8.36), (0.37, 8.46), (0.34, 8.5), (0.34, 8.7), (0.4, 9.0), (0.4, 9.1)], move(x, y, SUMP), IRON, 20)
        for i in range(8):
            a_ = math.radians(45 * i)
            p.box((0.05, 0.05, 7.6), (x + 0.34 * math.cos(a_), y + 0.34 * math.sin(a_), SUMP + 4.45), IRON, 0.008, skip='-z +z')

    def landing(p):
        for i in range(4):
            p.box((wide / 4 - 0.008, 3.992, 0.05), (WALL + wide / 4 * (i + 0.5), 0, -0.025), 'steel_tread', 0.005, skip='-z')
        p.box((wide - 0.04, 3.96, 0.3), (mid, 0, -0.22), IRON, 0.01)
        for y in (-1.9, -0.65, 0.65, 1.9):
            beam(p, (WALL, y, -0.2), (EDGE - 0.02, y, -0.2), 0.36, 0.16)
        beam(p, (EDGE - 0.08, -2, -0.23), (EDGE - 0.08, 2, -0.23), 0.34, 0.16)
        rivets(p, (EDGE - 0.066, -1.9, -0.09), (EDGE - 0.066, 1.9, -0.09), X, 0.2, 0.045)
        rivets(p, (EDGE - 0.066, -1.9, -0.31), (EDGE - 0.066, 1.9, -0.31), X, 0.2, 0.045)

    def lower(p):
        # Cut from the rock: long steps of stone laid flush, each a little worn, with an iron nose along the pit.
        a, b = Vector((mid - 0.05, 11, SUMP)), Vector((mid - 0.05, 2, WINCH))
        tread(p, a, b, wide - 0.1, 17, STONE)
        p.tube([(EDGE - 0.05, 11, SUMP - 0.05), (EDGE - 0.05, 2, WINCH - 0.05)], 0.07, IRON, 8)
        dice = random.Random(12)
        # Both sides in courses that follow the ground: one looks at the deck, the other one into the tunnel under the winch.
        for x_, n in ((EDGE, X), (WALL, -X)):
            m, turn_ = facing((x_, 0, 0), n), 1 if n.x > 0 else -1
            for k in range(8):
                z0, z1 = SUMP + 0.625 * k, SUMP + 0.625 * (k + 1)
                y_of = lambda z: 11 - (z - SUMP) * 9 / 5
                end0 = y_of(z0)
                x = 2.0
                while x < end0 - 0.05:
                    w = dice.uniform(0.9, 1.7)
                    n0 = min(x + w, end0)
                    if end0 - n0 < 0.35:
                        n0 = end0
                    e = 0.004
                    pts = below([(x + e, z0 + e), (n0 - e, z0 + e), (n0 - e, z1 - e), (x + e, z1 - e)], lambda q: SUMP + (11 - q[0]) * 5 / 9 - 0.03 - q[1])
                    if turn_ < 0:
                        pts = [(-q[0], q[1]) for q in pts[::-1]]
                    p.slab(pts, 0.4, m @ move(0, 0, -0.2 - dice.uniform(0, 0.012)), STONE, 0.014, back=False)
                    x = n0
                    if n0 >= end0 - 1e-6:
                        break
        # Its high end, beside the mouth of the tunnel.
        ashlar(p, facing((0, 2, 0), -Y), (WALL + 0.02, SUMP, EDGE - 0.02, WINCH - 0.42), [SUMP + 0.625 * k for k in range(1, 8)], dice, (0.9, 1.6), 0.5)

    place.done.update(s.name for s in place.find(*(f'{t}/rake/' for t in ('ember', 'tide'))))
    both('ramp_upper', upper)
    both('ramp_landing', landing)
    for ob in both('ramp_lower', lower):
        tones(ob, lambda at, n=None: (max(0, 0.6 * (1 - (at.z + 5) / 1.5)), max(soaked(at.z), 0.75 * (1 - (at.z + 5) / 1.2))), 0.3)


# On top

def head():
    names = [f'{t}/head/{n}' for t in ('ember', 'tide') for n in ('floor', 'bridge', 'parapet', 'drum', 'chest')]
    faces = place.faces(*names[:1], *names[5:6], keep=lambda s, n, at: n.z < 0.5 and (at.x ** 2 < 11.9 ** 2 or n.z < -0.5))
    place.skin('head_under', faces, STONE, step=1.5)
    place.done.update(s.name for s in place.find(*names))
    for h in HALVES:
        # Slabs of the own stone, larger in the middle, with a course along the well and the edges.
        dice = random.Random(17)
        hole = [(9.6 - 1.8, -4.4 - 1.8), (9.6 + 1.8, -4.4 - 1.8), (9.6 + 1.8, -4.4 + 1.8), (9.6 - 1.8, -4.4 + 1.8)]
        front = WALL - 0.46                                                 # the stones of the edge begin here
        ring = [(hole[0][0] - 0.4, hole[0][1] - 0.4), (front, hole[1][1] - 0.4), (front, hole[2][1] + 0.4), (hole[3][0] - 0.4, hole[3][1] + 0.4)]
        slot = [(1.6, 7.6), (5.2, 7.6), (5.2, 11.6), (1.6, 11.6)]
        edge = [(1.2, 7.2), (5.6, 7.2), (5.6, 12.0), (1.2, 12.0)]
        p = Part('head_floor')
        flagstones(p, grid((5.6, -FAR, front, FAR), (1.49, 1.0), [ring, edge], bond=True), HEAD, STONE, rng=dice)
        flagstones(p, grid((0, -FAR, 5.6, -5.2), (1.4, 1.1), [], bond=True), HEAD, STONE, rng=dice)
        flagstones(p, grid((0, 5.2, 5.6, FAR), (1.4, 1.1), [edge], bond=True), HEAD, STONE, rng=dice)
        for outer, inner in ((ring, hole), (edge, slot)):
            (a, b), (c, d) = outer[0], outer[2]
            (e, f), (g, k) = inner[0], inner[2]
            for box, size in (((a, b, c, f), (0.88, 0.4)), ((a, k, c, d), (0.88, 0.4)), ((a, f, e, k), (0.4, 0.9)), ((g, f, c, k), (0.4, 0.9))):
                flagstones(p, grid(box, size), HEAD, STONE, rng=dice)
            # An iron angle around the hole.
            for (x0, y0), (x1, y1) in zip(inner, inner[1:] + inner[:1]):
                n = Vector((y1 - y0, x0 - x1, 0)).normalized()
                q = facing(((x0 + x1) / 2, (y0 + y1) / 2, HEAD - 0.2), -n)
                p.box((math.dist((x0, y0), (x1, y1)), 0.42, 0.02), (0, 0.005, 0.01), IRON, 0.004, q, skip='-z')
        ob = p.object()
        ob.matrix_world = h.m
        bpy.context.view_layer.update()
        # It dries last where a slab lies low.
        tones(ob, lambda at, n=None: (0.12, 0.12 + 0.42 * max(0, min(1, 0.5 + 1.1 * noise.noise(Vector((at.x * 0.23, at.y * 0.23, 3)))))), 0.3, random.Random(31))
        p = Part('parapet')
        q = FRONT
        ashlar(p, q, (4.5, HEAD, 11, HEAD + 0.78), (), random.Random(3), (1.0, 1.4), 0.4)
        for i in range(5):
            w = 6.5 / 5
            p.box((0.46, w - 0.008, 0.22), (WALL - 0.2, 4.5 + w * (i + 0.5), HEAD + 0.89), STONE, 0.03)
        ob = p.object()
        ob.matrix_world = h.m
        bpy.context.view_layer.update()
        tones(ob, lambda at, n=None: (0.15, 0.0), 0.3)

    def bridge(p):
        """A low hump that stays dry in the flood. White and black edges and a row of small lamps draw its shape from across the shaft."""
        n = 3
        flat = LONG_B - RAMP_B
        for i in range(n):
            p.box((flat / n - 0.008, 3.392, 0.05), (flat / n * (i + 0.5), 0, CROWN - 0.025), 'steel_tread', 0.005, skip='-z')
        a, b = Vector((LONG_B, 0, HEAD)), Vector((flat, 0, CROWN))
        tread(p, a, b, 3.392, 2)
        for y in (-1.62, -0.55, 0.55, 1.62):
            beam(p, (0, y, CROWN - 0.225), (flat, y, CROWN - 0.225), 0.35, 0.16)
            beam(p, a + Vector((0, y, -0.225)), b + Vector((0, y, -0.225)), 0.35, 0.16)
        for s in (-1, 1):
            rivets(p, (0.1, s * 1.627, CROWN - 0.34), (flat - 0.1, s * 1.627, CROWN - 0.34), (0, s, 0), 0.22, 0.04)
            # The edge: plates of enamel, flush on top and hanging over the side down to the last water.
            for p0, p1, k in ((Vector((0, 0, CROWN)), b, 6), (b, a, 2)):
                d = p1 - p0
                m = Matrix((d.normalized(), Y, d.normalized().cross(Y))).transposed().to_4x4()
                for i in range(k):
                    m.translation = p0 + d * (i + 0.5) / k + Vector((0, s * 1.62, 0))
                    mat = 'enamel_white' if (i + (k == 2)) % 2 == 0 else 'enamel_black'
                    p.box((d.length / k - 0.006, 0.17, 0.012), (0, 0, 0.002), mat, 0.003, m, skip='-z')
                    p.box((d.length / k - 0.006, 0.014, 0.23), (0, s * 0.088, -0.11), mat, 0.003, m, skip='-y' if s > 0 else '+y')
            for i in range(4):
                x = 0.34 + i * 1.18
                p.lathe([(0, 0.03), (0.035, 0.024), (0.05, 0.008), (0.05, 0)][::-1], move(x, s * 1.62, CROWN + 0.008), 'beacon', 12)
                p.lathe([(0.075, 0), (0.07, 0.012), (0.05, 0.014)], move(x, s * 1.62, CROWN + 0.006), 'steel_dark', 12)
            # A lamp on a post at each corner, outside of where anybody walks.
            q = Vector((LONG_B - 0.32, s * 1.86, HEAD - 0.36))
            p.box((0.2, 0.24, 0.24), q + Vector((0, -s * 0.13, 0.1)), IRON, 0.01)
            p.lathe([(0.055, 0), (0.055, 0.5), (0.034, 0.56), (0.034, 1.72), (0.05, 1.75), (0.075, 1.78), (0.075, 1.8)], move(*q), 'steel_dark', 12)
            for k in range(3):
                p.lathe([(0.037, 0.86 + 0.26 * k), (0.037, 0.99 + 0.26 * k)], move(*q), 'enamel_white', 12)
            p.lathe([(0.062, 1.8), (0.07, 1.86), (0.07, 1.98), (0.05, 2.04), (0, 2.05)], move(*q), 'beacon', 14)
            for k in range(4):
                t = math.pi / 4 + math.pi / 2 * k
                p.box((0.012, 0.012, 0.25), q + Vector((0.08 * math.cos(t), 0.08 * math.sin(t), 1.92)), 'steel_dark', 0)
            p.lathe([(0.1, 2.04), (0.09, 2.07), (0.03, 2.11), (0, 2.12)], move(*q), 'steel_dark', 14)
        # Across both ends of the dry part.
        for i in range(4):
            p.box((0.14, 0.76, 0.012), (flat - 0.09, -1.14 + 0.76 * i, CROWN + 0.002), 'enamel_white' if i % 2 else 'enamel_black', 0.003, skip='-z')

    def drum(p):
        """The drum that takes up the rope of the counterweight, between two cheeks."""
        c, m = Vector((1.9, -10.3, HEAD)), move(1.9, -10.3, HEAD + 1.35) @ ACROSS
        p.box((3.8, 4.2, 0.14), c + Z * 0.07, RED, 0.02, skip='-z')
        # The bed below it, so that nothing is seen through where nothing passes.
        p.box((3.3, 3.7, 0.4), c + Z * 0.34, IRON, 0.02, skip='-z')
        rope = 0.055
        prof = [(1.0, -1.5)]
        for i in range(27):
            y = -1.5 + rope * 2 * i
            prof += [(1.0 + rope * 0.4, y + 0.008), (1.0 + rope * 1.7, y + rope), (1.0 + rope * 0.4, y + 2 * rope - 0.008)]
        p.lathe(prof + [(1.0, 1.5)], m, 'steel_dark', 40, exact=True)
        for s in (-1, 1):
            p.lathe([(0.3, s * 1.5), (1.22, s * 1.5), (1.25, s * 1.53), (1.25, s * 1.63), (1.22, s * 1.66), (1.1, s * 1.66), (1.08, s * 1.6), (0.3, s * 1.6)][::s], m, RED, 40, exact=True)
            q = facing(c + Vector((0, s * 1.96, 0)), (0, s, 0))
            p.slab([(-1.85, 0.14), (1.85, 0.14), (1.85, 0.4), (0.5, 1.75), (-0.5, 1.75), (-1.85, 0.4)], 0.2, q, RED, 0.015)
            p.lathe([(0.0, -0.2), (0.3, -0.2), (0.3, 0.14), (0.24, 0.2), (0, 0.2)], q @ move(0, 1.35, 0), 'steel_dark', 20)
        # A hood of plate over it keeps the rain off the rope. Somebody can stand on it, so its top is flat.
        for i in range(3):
            w = 4.2 / 3
            p.box((3.8, w - 0.008, 0.05), (1.9, -12.4 + w * (i + 0.5), HEAD + 2.575), RED, 0.006)
        for s in (-1, 1):
            q = facing((1.9 + s * 1.88, -10.3, HEAD + 2.44), (s, 0, 0))
            p.box((4.16, 0.22, 0.04), (0, 0, -0.02), RED, 0.006, q)
            rivets(p, q @ Vector((-1.98, 0, 0)), q @ Vector((1.98, 0, 0)), (s, 0, 0), 0.2, 0.035, RED)
            q = facing((1.9, -10.3 + s * 2.08, HEAD + 2.3), (0, s, 0))
            p.box((3.76, 0.5, 0.04), (0, 0, -0.02), RED, 0.006, q)
            clad(p, q, 3.76, 0.5, RED, 0.09, 0.012, (3, 1), 0.2)
            for x in (0.12, 3.68):
                p.box((0.14, 0.14, 2.43), (x, -10.3 + s * 1.96, HEAD + 1.34), RED, 0.012, skip='-z +z')
        # A cage all around it. Nobody gets in, and no bullet does, so nobody sees through it either: bars stand only where the rope fills
        # what is behind them, from the bed up to the hood. Beside the drum and at its ends the plates go all the way up.
        window, low, high = 1.6, 0.52, 2.35
        for n in (X, -X):
            q = facing(c + n * 1.88, n)
            clad(p, q @ move(0, 0.33, 0), 3.8, 0.38, IRON, 0.08, 0.012, (3, 1), 0.2)
            p.box((3.8, 0.38, 0.03), (0, 0.33, -0.016), IRON, 0, q)
            for s in (-1, 1):
                p.box((1.93 - window, high - low + 0.04, 0.03), (s * (1.93 + window) / 2, (low + high) / 2, -0.016), IRON, 0, q)
                p.box((0.07, high - low, 0.05), (s * window, (low + high) / 2, -0.016), IRON, 0.008, q, skip='-y +y')
                rivets(p, q @ Vector((s * (window + 0.13), low + 0.12, 0)), q @ Vector((s * (window + 0.13), high - 0.12, 0)), n, 0.2, 0.035)
            for z in (low + 0.02, 1.13, 1.74):
                p.box((2 * window, 0.05, 0.04), (0, z, -0.02), IRON, 0.006, q, skip='-x +x')
            bars = round(2 * window / 0.17)
            for i in range(bars):
                p.box((0.026, high - low, 0.026), (-window + 2 * window * (i + 0.5) / bars, (low + high) / 2, -0.02), IRON, 0, q, skip='-y +y')
        for n in (Y, -Y):
            q = facing(c + n * 2.07, n)
            clad(p, q @ move(0, 1.1, 0), 3.62, 1.92, IRON, 0.1, 0.012, (3, 2), 0.2)
            p.box((3.72, 1.96, 0.03), (0, 1.1, -0.016), IRON, 0, q)

    def chest(p):
        c = Vector((6.6, 8.2, HEAD))
        p.box((2.0, 1.2, 0.12), c + Z * 0.06, 'steel_dark', 0.01, skip='-z')
        p.box((1.94, 1.14, 0.98), c + Z * 0.6, IRON, 0.015)
        p.box((2.0, 1.2, 0.09), c + Z * 1.14, IRON, 0.02)
        for s in (-1, 1):
            clad(p, facing(c + Vector((0, s * 0.57, 0.6)), (0, s, 0)), 1.94, 0.98, IRON, 0.1, 0.012, (3, 1), 0.16)
            clad(p, facing(c + Vector((s * 0.97, 0, 0.6)), (s, 0, 0)), 1.14, 0.98, IRON, 0.1, 0.012, (2, 1), 0.16)
    both('head_bridge', bridge)
    both('head_drum', drum)
    both('head_chest', chest)


def soffits():
    """The undersides of the bridge and of the ramp up to the head: riveted sheets that close the space between the girders and the ribs, which stand out
    below them. They are a still part among those that move, so the probes light them and no light map has to know them. Their iron is a lighter one,
    because all they get is what the wet floor throws back."""
    p, plate = Part('under'), 'iron_under'

    def sheet(a, b, y0, y1, straps, lift, rows=0.045):
        """Parallel to the slope from a to b, points on its middle line, `lift` below it and from y0 to y1 across. The straps carry two rows of rivets."""
        a, b = Vector(a) - Z * lift, Vector(b) - Z * lift
        d = b - a
        x = d.normalized()
        y = Z.cross(x).normalized()
        m = Matrix((x, -y, -x.cross(y))).transposed().to_4x4()                # looks down
        m.translation = (a + b) / 2
        wide = y1 - y0
        p.box((d.length, wide, 0.012), (0, -(y0 + y1) / 2, -0.006), plate, 0, m, skip='-z')
        for i in range(straps + 1):
            q = max(-d.length / 2 + 0.08, min(d.length / 2 - 0.08, d.length * (i / straps - 0.5)))
            p.box((rows * 2 + 0.07, wide, 0.014), (q, -(y0 + y1) / 2, 0.003), plate, 0.003, m, skip='-z')
            n = round(wide / 0.24)
            for k in range(n):
                for s in (-rows, rows):
                    stud(p, m @ Vector((q + s, -y0 - wide * (k + 0.5) / n, 0.01)), m.to_3x3() @ Z, 0.036, plate)

    # A shot ends at the lower edge of the girders. The bridge shows 10 cm of them, the ramp 6 cm of its ribs, each on a strap.
    flat = LONG_B - RAMP_B
    sheet((0, 0, CROWN), (flat, 0, CROWN), -1.61, 1.61, 3, 0.3)
    sheet((flat, 0, CROWN), (LONG_B, 0, HEAD), -1.61, 1.61, 1, 0.3)
    mid, half = (WALL + EDGE) / 2, (EDGE - WALL) / 2 - 0.1
    sheet((mid, -2, WINCH), (mid, -11, HEAD), -half, half, 9, 0.27, 0.062)
    moving(p, 'under')


ACROSS = turn('X', -90)


def rest():
    """Runs last. Whatever nobody dressed yet carries a skin of its kind, so that no picture ever has a hole."""
    kinds = {'iron': IRON, 'stone': STONE, 'concrete': ASHLAR, 'tile': STONE}
    groups = {}
    for s in place.left():
        if s.name.split('/')[1:2] != ['shaft']:
            groups.setdefault(kinds.get(s.kind, IRON), []).append(s.name + '$')
    for mat, names in groups.items():
        print('[counterweight] plain', mat, ', '.join(sorted({n.split('/', 1)[1] for n in names})))
        place.skin('rest_' + mat, place.faces(*names), mat, step=1.5)
