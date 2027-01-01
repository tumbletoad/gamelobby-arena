"""The Kiln: a round oven of firebrick, blackened inside, held by iron hoops. Its three mouths have iron frames, its balcony a stone floor."""
from works import *
from dish import medal
from tower import by_side
from yard import stone

KILN = Vector((-21, -2, 0))
INNER, BALCONY, OUTER, HIGH, SIDES = 5.8, 7.5, 8.0, 8.6, 12
DOORS, WINDOWS = (0, 3, 9), (0, 3, 5, 7, 9)
WIDE = 1 / math.cos(math.pi / SIDES)


def build():
    walls()
    doors()
    windows()
    hoops()
    floor()
    balcony()
    table()
    for k in range(3):
        fill(compass(k * 120 + 45, 3.2, 7.2, KILN), (3, 3), 70, '#ffd0a4')


def soot(at, n):
    """Smoke has blackened the inside below the balcony and below the open top. Outside only a breath of it shows."""
    foot, top = (2.6, 4.4) if at.z < 4.45 else (6.8, HIGH)
    return max(0, min(1, (at.z - foot) / (top - foot))) * (0.55 if (at - KILN).dot(n) < 0 else 0.25)


def walls():
    # Every height at which a door or a window ends is a cut, or light would come through the hair of a gap at its corners.
    place.skin('kiln_walls', place.faces('kiln/wall', 'kiln/shell', keep=lambda s, n, at: n.z < 0.5), stone_or_dado('firebrick'), (0.6, DADO, 3.3, 3.8, UPPER, UPPER + DADO, 7.8),
               lambda at, n: (0, max(0.6 * (1 - at.z / 0.6) if 0 <= at.z < 0.6 else 0, soot(at, n) if abs(n.z) < 0.5 else 0), 0), by_side, texels=6)
    # A course of iron on the edge of the darker brick, and stone on the open top.
    p = Part('kiln_courses')
    for k in range(SIDES):
        for r, z, sign in ((OUTER, DADO, 1), (INNER, DADO, -1), (OUTER, UPPER + DADO, 1), (BALCONY, UPPER + DADO, -1)):
            m, half = side(k, r, KILN, SIDES)
            if sign < 0:
                m = m @ turn('Y', 180)
            # The line ends at the frames of the doors and the windows. A door takes its whole side, its posts stand on the sides beside it.
            low, high = -half - 0.005 * (sign > 0), half + 0.005 * (sign > 0)
            if z == DADO:
                if k in DOORS:
                    continue
                before, after = ((k - 1) % SIDES in DOORS, (k + 1) % SIDES in DOORS)[::sign]
                parts = [(low + 0.3 * after, high - 0.3 * before)]
            else:
                parts = [(low, -1.7), (1.7, high)] if k in WINDOWS else [(low, high)]
            for x0, x1 in parts:
                p.box((x1 - x0, 0.11, 0.05), ((x0 + x1) / 2, z, 0.001), 'glaze_petrol', 0.006, m, skip='-z')
            if len(parts) == 1:
                for x in (-half / 3, half / 3):
                    p.box((0.012, DADO - 0.05, 0.004), (x, z - DADO / 2 - 0.02, 0.001), 'joint', 0, m, skip='-z -x +x -y +y')
        q = [compass(a, r * WIDE, 0, KILN) for r, a in ((BALCONY - 0.02, k * 30 - 15), (BALCONY - 0.02, k * 30 + 15), (OUTER + 0.025, k * 30 + 15), (OUTER + 0.025, k * 30 - 15))]
        p.slab([(v.x, v.y) for v in q], 0.14, move(0, 0, HIGH - 0.045), 'limestone', 0.014)
    p.object()


def doors():
    """An opening takes a whole side of the twelve. Iron lines it, as it lines the gates of the tower, and a lamp hangs over it on both sides."""
    p = Part('kiln_doors')
    for k in DOORS:
        for r, sign in ((OUTER, 1), (INNER, -1)):
            for t in (-1, 1):
                m, half = side(k + t, r, KILN, SIDES)
                if sign < 0:
                    m = m @ turn('Y', 180)
                x = t * sign * (half - 0.15)
                p.box((0.3, 3.8, 0.036), (x, 1.87, 0.006), 'iron_green', 0.006, m, grain='y', skip='-z -y')
                for i in range(12):
                    stud(p, m @ Vector((x + t * sign * 0.06, 0.25 + 3.3 * i / 11, 0.023)), m.to_3x3() @ Z, 0.036, 'iron_green')
            m, half = side(k, r, KILN, SIDES)
            if sign < 0:
                m = m @ turn('Y', 180)
            p.box((2 * half + 0.03, 0.503, 0.036), (0, 3.5485, 0.008), 'iron_green', 0.006, m, skip='-z')
            n = 14 if sign > 0 else 10
            for i in range(n):
                for y in (3.37, 3.73):
                    stud(p, m @ Vector((-half + 2 * half * (i + 0.5) / n, y, 0.025)), m.to_3x3() @ Z, 0.036, 'iron_green')
            p.lathe([(0.2, 0), (0.2, 0.012), (0.165, 0.022), (0.15, 0.014), (0.09, 0.014), (0.05, 0.026), (0, 0.028)], m @ Matrix.Translation((0, 3.55, 0.024)), 'brass_brushed', 24, exact=True)
            lamp(m @ Vector((0, 4.12, 0.0)), m.to_3x3() @ Z)
        # The cheeks and the head of the passage.
        c = compass(k * 30, (INNER + OUTER) / 2, 0, KILN)
        for t in (-15, 15):
            at = compass(k * 30 + t, (INNER + OUTER) / 2 * WIDE, 0, KILN)
            out = (at - KILN).normalized()
            n = (c - at) - out * (c - at).dot(out)
            p.box(((OUTER - INNER) * WIDE - 0.02, 3.3, 0.02), (0, 1.65, 0), 'ashlar', 0.003, facing(at, n.normalized()), skip='-z -y')
        f = facing(Vector((c.x, c.y, 3.294)), -Z, (c - KILN).normalized())
        deep = (OUTER - INNER) / 2 - 0.01
        p.slab([(-1.55, -deep), (1.55, -deep), (2.13, deep), (-2.13, deep)], 0.02, f, 'ashlar', 0.003, back=False)
        fill(Vector((c.x, c.y, 3.2)), (1.6, 1.6), 30, '#ffe6cc')
    p.object()


def windows():
    p = Part('kiln_windows')
    for k in WINDOWS:
        for r, sign in ((OUTER, 1), (BALCONY, -1)):
            m, half = side(k, r, KILN, SIDES)
            if sign < 0:
                m = m @ turn('Y', 180)
            for s in (-1, 1):
                p.box((0.2, 3.3, 0.032), (s * 1.6, 6.15, 0.008), 'iron_green', 0.005, m, grain='y', skip='-z')
                for i in range(10):
                    stud(p, m @ Vector((s * 1.6, 4.75 + 2.85 * i / 9, 0.024)), m.to_3x3() @ Z, 0.036, 'iron_green')
            p.box((3.4, 0.2, 0.032), (0, 7.9, 0.008), 'iron_green', 0.005, m, skip='-z')
        m, _ = side(k, (BALCONY + OUTER) / 2, KILN, SIDES)
        for s in (-1, 1):
            p.box((0.02, 3.3, OUTER - BALCONY + 0.02), (s * 1.494, 6.15, 0), 'iron_green', 0.003, m, grain='y', skip='+x' if s > 0 else '-x')
        p.box((3.0, 0.02, OUTER - BALCONY + 0.02), (0, 7.794, 0), 'iron_green', 0.003, m, skip='+y')
    p.object()


def hoops():
    """Iron hoops, as around every oven that has to keep its shape. The seams lie under bolted clamps."""
    p = Part('kiln_hoops')
    for k in range(SIDES):
        m, half = side(k, OUTER, KILN, SIDES)
        for z, h in ((4.18, 0.34), (8.28, 0.3)):
            p.box((2 * half + 0.02, h, 0.05), (0, z, 0.002), 'iron_green', 0.006, m, skip='-z -x +x')
            for i in range(14):
                stud(p, m @ Vector((-half + 2 * half * (i + 0.5) / 14, z, 0.027)), m.to_3x3() @ Z, 0.036, 'iron_green')
    p.object()


def outline(r):
    """The twelve corners at a distance r of the sides, counter-clockwise from above."""
    return [compass(-15 - k * 30, r * WIDE, 0, KILN) for k in range(SIDES)]


def floor():
    """Worn stones point to the table inside a border of brick."""
    p = Part('kiln_floor')
    for r0, r1 in ((1.1, 3.0), (3.0, 5.1)):
        for k in range(SIDES):
            a, b = -15 - k * 30, -45 - k * 30
            for t0, t1 in ((0, 0.5), (0.5, 1)) if r0 > 2 else ((0, 1),):
                q = [compass(a, r * WIDE, 0, KILN).lerp(compass(b, r * WIDE, 0, KILN), t) for r, t in ((r0, t0), (r0, t1), (r1, t1), (r1, t0))]
                stone(p, q if area(q).z > 0 else q[::-1], 'paving')
    tones(p.object(), lambda at: (0.3 * max(0, 1 - (at - KILN).length / 3), 0), 0.24, rng)
    p = Part('kiln_border')
    for k in range(SIDES):
        a, b = -15 - k * 30, -45 - k * 30
        for t0, t1 in ((0, 0.5), (0.5, 1)):
            lo, hi = [compass(a, r * WIDE, 0, KILN).lerp(compass(b, r * WIDE, 0, KILN), t) for r in (5.1,) for t in (t0, t1)], [compass(a, INNER * WIDE, 0, KILN).lerp(compass(b, INNER * WIDE, 0, KILN), t) for t in (t0, t1)]
            ring_ = [hi[0], hi[1], lo[1], lo[0]]
            stone(p, ring_ if area(ring_).z > 0 else ring_[::-1], 'firebrick')
    ob = p.object()
    surface.mark(ob, lambda at, n: (0, 0.3 * max(0, 1 - abs((at - KILN).length - 5.0) / 1.2), 0))
    quiet(ob)


def balcony():
    p = Part('kiln_balcony')
    dim(sheet('bed', [[compass(-15 - k * 30, INNER * WIDE, UPPER - BED, KILN), compass(-45 - k * 30, INNER * WIDE, UPPER - BED, KILN), compass(-45 - k * 30, OUTER * WIDE, UPPER - BED, KILN), compass(-15 - k * 30, OUTER * WIDE, UPPER - BED, KILN)][::-1] for k in range(SIDES)], 'joint'))
    for k in range(SIDES):
        a, b = -15 - k * 30, -45 - k * 30
        for r0, r1, n, mat in ((INNER, INNER + 0.42, 1, 'limestone'), (INNER + 0.42, OUTER if (-1 - k) % SIDES in WINDOWS else BALCONY, 2, 'paving')):
            for i in range(n):
                q = [compass(a, r * WIDE, 0, KILN).lerp(compass(b, r * WIDE, 0, KILN), t / n) for r, t in ((r0, i), (r0, i + 1), (r1, i + 1), (r1, i))]
                stone(p, q if area(q).z > 0 else q[::-1], mat, UPPER)
    quiet(tones(p.object(), None, 0.24, rng))
    # Its edge towards the light.
    p = Part('kiln_edge')
    for k in range(SIDES):
        m, half = side(k, INNER, KILN, SIDES)
        m = m @ turn('Y', 180)
        p.box((2 * half, 0.36, 0.05), (0, UPPER - 0.2, 0.001), 'iron_green', 0.006, m, skip='-x +x -z')
        p.box((2 * half, 0.03, 0.06), (0, UPPER - 0.013, -0.004), 'brass_brushed', 0.004, m, skip='-x +x -z')
        for i in range(9):
            stud(p, m @ Vector((-half + 2 * half * (i + 0.5) / 9, UPPER - 0.22, 0.026)), m.to_3x3() @ Z, 0.036, 'iron_green')
    p.object()


def table():
    """What is burned stands here, in the middle of the light: a drum of brick with an iron top that carries the sun of the builders."""
    place.done.add('kiln/table')
    s = place.find('kiln/table')[0]
    place.skin('kiln_table', place.faces('kiln/table', keep=upright), 'firebrick', (0.3,), lambda at, n: (0, 0.5 * max(0, 1 - at.z / 0.4), 0), by_side, texels=12)
    p = Part('kiln_table_iron')
    for n, poly in s.sides:
        if abs(n.z) > 0.5:
            continue
        m, w, h = flat(n, poly)
        for y, high in ((h / 2 - 0.11, 0.22), (-h / 2 + 0.07, 0.14)):
            p.box((w + 0.012, high, 0.04), (0, y, 0.002), 'iron_green', 0.006, m, skip='-z')
            for i in range(2):
                stud(p, m @ Vector((w * (i - 0.5) / 2, y, 0.022)), n, 0.036, 'iron_green')
    top = next(q for n, q in s.sides if n.z > 0.5)
    p.slab([(v.x, v.y) for v in top], 0.03, move(0, 0, 1.1 - 0.005), 'steel_dark', 0.008, back=False)
    p.object()
    medal(Vector((KILN.x, KILN.y, 1.108)), 'kiln_medal')
