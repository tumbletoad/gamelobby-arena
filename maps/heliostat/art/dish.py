"""The Dish: a shallow bowl of glazed stone, laid out like a sundial. Its joints all point to the middle, where the light rests."""
from works import *
from yard import band, bare, inside, stone


def build():
    bowl()
    ribs()
    rim()
    medal()
    for name in ('dish/block low', 'west yard/step', 'west yard/step high', 'east road/block'):
        block(name)


def polar(at, n, s):
    """Texture coordinates of the bowl: u along the rim, v towards the middle, the same way down the slope and over the bottom."""
    a = math.degrees(math.atan2(-(at.y - DISH.y), at.x - DISH.x)) % 360
    k = POLAR[0]
    c = compass((k + 0.5) * 22.5, 1.0)
    d = Vector((at.x - DISH.x, at.y - DISH.y, 0))
    far = d.dot(c)
    flat_at = FLAT * math.cos(math.radians(11.25))
    run = far if far <= flat_at + 1e-4 else flat_at + (far - flat_at) * math.hypot(1, 0.5 / math.cos(math.radians(11.25)))
    return d.dot(Vector((c.y, -c.x, 0))) + k * 0.37 * 2, -run


POLAR = [0]


def bowl():
    slopes = place.faces('dish/slope', keep=lambda s, n, at: 0.5 < n.z < 0.99)
    for s, n, poly in slopes:
        POLAR[0] = int(s.name.split()[-1])
        # Cut where the dust ends, so that the glaze between rim and foot stays clean.
        place.skin('dish_slope', [(s, n, poly)], 'glaze_jade', (BOWL + 0.25, -0.34), uv=polar, see=dust, texels=16)
    # The bottom in sixteen wedges, so that its tiles run around the middle.
    place.done.add('dish/bottom')
    bottom = place.find('dish/bottom')[0]
    for k in range(16):
        POLAR[0] = k
        wedge = [compass(k * 22.5, FLAT, BOWL, DISH), Vector((DISH.x, DISH.y, BOWL)), compass((k + 1) * 22.5, FLAT, BOWL, DISH)]
        if area(wedge).z < 0:
            wedge.reverse()
        # Cut into courses, so that dust and wear can change on the way.
        pieces, c = [wedge], compass((k + 0.5) * 22.5, 1.0)
        for r in (1.2, 2.4, 3.6):
            pieces = [q for w in pieces for q in cut(w, c, r + DISH.dot(c)) if q]
        place.skin('dish_bottom', [(bottom, Z, w) for w in pieces], 'glaze_petrol', uv=polar, see=dust, texels=16)


def dust(at, n):
    """Sand slides down and stays where the slope ends."""
    r = math.hypot(at.x - DISH.x, at.y - DISH.y)
    foot = max(0, 1 - abs(r - FLAT) / 0.5) * 0.35
    return 0, max(foot, 0.25 * max(0, 1 - (RIM - r) / 0.7)), 0


def ribs():
    """Brass strips cover the joints of the sixteen parts. They lie five millimetres proud."""
    p = Part('dish_ribs')
    for k in range(16):
        a, b, c = compass(k * 22.5, RIM - 0.02, 0, DISH), compass(k * 22.5, FLAT, BOWL, DISH), compass(k * 22.5, 1.0, BOWL, DISH)
        a.z = -0.01
        for u, v, wide in ((a, b, 0.055), (b, c, 0.04)):
            d = (v - u).normalized()
            s = d.cross(Z).normalized()
            n = s.cross(d)
            if n.z < 0:
                n = -n
            m = Matrix((d, n.cross(d), n)).transposed().to_4x4()
            m.translation = (u + v) / 2
            p.box(((v - u).length, wide, 0.014), (0, 0, -0.002), 'brass_brushed', 0.002, m, skip='-z')
    band(p, DISH, FLAT, 0.05, BOWL + 0.005, 'brass_brushed', 16)
    p.object()


def rim():
    """Two rings of long stones with an iron edge that guards the glaze. The brass of the bowl runs on through them, as the hours of a sundial do."""
    p = Part('dish_rim')
    for i in range(HOURS):
        a, b = i * 360 / HOURS, (i + 1) * 360 / HOURS
        for r0, r1 in zip(COURSES, COURSES[1:]):
            # The bowl has sixteen sides. The stones follow them inside and a rounder line outside.
            inner = [(RIM + r0) * (math.cos(math.pi / 16) if r0 == 0 and k % 2 else 1) for k in (i, i + 1)]
            q = [compass(b, inner[1], 0, DISH), compass(a, inner[0], 0, DISH), compass(a, RIM + r1, 0, DISH), compass(b, RIM + r1, 0, DISH)]
            if bare(q):
                stone(p, q if area(q).z > 0 else q[::-1], 'limestone')
    quiet(tones(p.object(), None, 0.3, rng))
    p = Part('dish_edge')
    for i in range(16):
        a, b = compass(i * 22.5, RIM, 0, DISH), compass((i + 1) * 22.5, RIM, 0, DISH)
        m = facing((a + b) / 2, (DISH - (a + b) / 2).normalized())
        w = (b - a).length
        p.box((w, 0.05, 0.05), (0, -0.018, -0.028), 'steel_dark', 0.004, m, skip='-z -x +x')
        # Each ray ends at the outer ring or at the wall.
        long = COURSES[-1]
        while long > 0.2 and inside(*compass(i * 22.5, RIM + long, 0, DISH)[:2]):
            long -= 0.02
        p.box((long, 0.075 if i % 4 == 0 else 0.05, 0.02), (long / 2, 0, -0.008), 'brass_brushed', 0.002, Matrix.Translation(compass(i * 22.5, RIM, 0, DISH)) @ turn('Z', -i * 22.5), skip='-z')
    band(p, DISH, RIM + COURSES[-1], 0.05, 0.002, 'brass_brushed', HOURS)
    p.object()


def medal(at=Vector((DISH.x, DISH.y, BOWL)), name='dish_medal', big=1.0):
    """The mark of the builders in the middle of a light: a sun of brass in black iron."""
    p = Part(name)
    p.frame = Matrix.Translation(at) @ Matrix.Diagonal((big, big, 1, 1))
    p.lathe([(1.0, -0.02), (1.0, 0.006), (0.99, 0.010), (0.90, 0.010), (0.89, 0.006), (0, 0.006)], None, 'steel_dark', 48, exact=True)
    p.lathe([(0.27, 0.004), (0.27, 0.012), (0.262, 0.016), (0, 0.018)], None, 'brass_brushed', 32, exact=True)
    for i in range(16):
        a = i * 22.5
        r0, r1, w = 0.33, 0.80 if i % 2 == 0 else 0.62, 0.052 if i % 2 == 0 else 0.03
        p.slab([(r0, -w), (r1, -0.006), (r1, 0.006), (r0, w)], 0.012, turn('Z', a) @ move(0, 0, 0.008), 'brass_brushed', 0.002, back=False)
    for i in range(16):
        stud(p, compass(i * 22.5 + 11.25, 0.945, 0.010), Z, 0.03, 'steel_dark')
    p.object()


def block(name='dish/block low', tall=1.1):
    """Cover that can be jumped: dressed stones under iron straps, ready for the crane."""
    s = place.find(name + '$')[0]
    place.done.add(s.name)
    lo, hi = s.low, s.high
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z
    c = (lo + hi) / 2
    p = Part(name.replace('/', '_').replace(' ', '_'))
    rows = max(1, round(h / tall))
    for r in range(rows):
        split = w * (0.53 if r % 2 == 0 else 0.44)
        for x0, x1 in ((0, split), (split, w)):
            p.box((x1 - x0 - 0.006, d, h / rows - (0.006 if rows > 1 else 0)), (lo.x + (x0 + x1) / 2, c.y, h / rows * (r + 0.5)), 'limestone', 0.022, skip='-z' if r == 0 else '')
    for x in (w * 0.2, w * 0.8):
        for size, at, back in (((0.1, d + 0.024, 0.016), (lo.x + x, c.y, h + 0.004), ''), ((0.1, 0.016, h), (lo.x + x, lo.y - 0.004, h / 2 + 0.004), ' +y'), ((0.1, 0.016, h), (lo.x + x, hi.y + 0.004, h / 2 + 0.004), ' -y')):
            p.box(size, at, 'iron_green', 0.003, skip='-z' + back)
        stud(p, (lo.x + x, lo.y + 0.12, h + 0.012), Z, 0.036, 'iron_green')
        stud(p, (lo.x + x, hi.y - 0.12, h + 0.012), Z, 0.036, 'iron_green')
    ob = p.object()
    # The floor is open below it, and its lower edge is rounded.
    dim(sheet('bed', [[Vector((x, y, -BED)) for x, y in ((lo.x - 0.1, lo.y - 0.1), (hi.x + 0.1, lo.y - 0.1), (hi.x + 0.1, hi.y + 0.1), (lo.x - 0.1, hi.y + 0.1))]], 'joint'))
    surface.mark(ob, lambda at, n: (0, max(0, 0.6 * (1 - at.z / 0.4)), 0))
