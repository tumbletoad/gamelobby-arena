"""The decks and their counterweights. Built once, as Tide's: the tower is at -x, the pivot in the middle of the floor. scenery.ts turns the copy for Ember."""
from mathutils import geometry
from quarry import number
from works import *

L, W, H = LONG, WIDE, HULL
SLING = 15.6                                                            # height of the ring where both slings meet


def build():
    deck()
    column()
    ropes()


def deck():
    p = Part('deck')
    top(p)
    hull(p)
    slings(p)
    cargo(p)
    limed(p)
    # Every plank and block has aged on its own. The pale plates have less dirt, or some of them would be as dark as the straps.
    ob = tones(moving(p, 'deck'), None, 0.5, random.Random(77))
    slots, layer = [ob.data.materials.find(name) for name in ('iron_limed', 'iron_chalk', 'iron_ivory')], surface.colours(ob.data)
    for face in ob.data.polygons:
        if face.material_index in slots:
            for i in face.loop_indices:
                r, dirt, wet, light_ = layer.data[i].color
                layer.data[i].color = (r, dirt * 0.4, wet, light_)


def top(p):
    e, w = 0.55, 0.0
    # A margin of tread plates in a frame, and between it baulks that lead to the tower.
    for s in (-1, 1):
        n = 12
        for i in range(n):
            y = -W + 2 * W * (i + 0.5) / n
            p.box((e - 0.006, 2 * W / n - 0.008, 0.05), (s * (L - e / 2), y, -0.025), 'steel_tread', 0.005, skip='-z')
        n = 8
        long = 2 * (L - e)
        for i in range(n):
            x = -L + e + long * (i + 0.5) / n
            p.box((long / n - 0.008, e - 0.006, 0.05), (x, s * (W - e / 2), -0.025), 'steel_tread', 0.005, skip='-z')
    dice = random.Random(5)
    straps = (-2.35, 2.35)
    a, b = -L + e, L - e
    ends = [a, straps[0] - 0.16, straps[0] + 0.16, straps[1] - 0.16, straps[1] + 0.16, b]
    # As wide as a board of the picture, or its joints would lie on the planks.
    n = round(2 * (W - e) / 0.25)
    wide = 2 * (W - e) / n
    for i in range(n):
        y = -W + e + wide * (i + 0.5)
        for x0, x1 in ((ends[0], ends[1]), (ends[2], ends[3]), (ends[4], ends[5])):
            p.box((x1 - x0 - 0.012, wide - 0.012, 0.12), ((x0 + x1) / 2, y, -0.06 - dice.uniform(0, 0.006)), 'timber', 0.008, skip='-z', grain='x')
    for x in straps:
        p.box((0.31, 2 * (W - e), 0.05), (x, 0, -0.025), IRON, 0.005, skip='-z', grain='y')
        rivets(p, (x - 0.1, -W + e + 0.15, 0), (x - 0.1, W - e - 0.15, 0), Z, 0.63, 0.05, 'steel_dark')
        rivets(p, (x + 0.1, -W + e + 0.15, 0), (x + 0.1, W - e - 0.15, 0), Z, 0.63, 0.05, 'steel_dark')
    p.box((2 * L - 0.1, 2 * W - 0.1, 0.02), (0, 0, -0.14), 'steel_dark', 0, skip='-z -x +x -y +y')


def cells(w):
    return 8 if w > 8 else 6


def limed(p):
    """The plates between the straps of the hull. The floods have left their lime on them, so whoever stands in the sump stands before a pale wall. The side to the tower is the palest: it closes the long view through the sump."""
    tall, down = H - 0.9, 5
    for n, w, far in ((-X, W, L), (X, W, L), (Y, L, W), (-Y, L, W)):
        body, across = facing(n * far + Z * -H / 2, n) @ move(0, -0.42, 0), cells(w)
        for i in range(across):
            for j in range(down):
                p.box((2 * w / across - 0.02, tall / down - 0.02, 0.008), (2 * w * ((i + 0.5) / across - 0.5), tall * ((j + 0.5) / down - 0.5), 0), 'iron_chalk' if n == -X else 'iron_limed', 0, body, skip='-z')


def hull(p):
    # The plates themselves. Their upper edge is the nose of the floor.
    p.box((2 * L, 2 * W, H - 0.05), (0, 0, -0.05 - (H - 0.05) / 2), IRON, 0.0, skip='+z')
    for n, w in ((-X, W), (X, W), (Y, L), (-Y, L)):
        far = L if abs(n.x) > 0.5 else W
        m = facing(n * far + Z * -H / 2, n)
        # A white line below a fender of oak, the zero of the marks.
        p.box((2 * w + 0.09, 0.26, 0.09), (0, H / 2 - 0.2, 0.045), 'timber', 0.02, m, skip='-z', grain='x')
        p.box((2 * w, 0.2, 0.016), (0, H / 2 - 0.5, 0.008), 'enamel_white', 0.004, m, skip='-z')
        for x in range(-int(w) + 1, int(w), 2):
            p.box((0.16, 0.34, 0.02), (x, H / 2 - 0.2, 0.1), IRON, 0.004, m, skip='-z')
            stud(p, m @ Vector((x, H / 2 - 0.12, 0.11)), n, 0.05, IRON)
            stud(p, m @ Vector((x, H / 2 - 0.28, 0.11)), n, 0.05, IRON)
        body = m @ move(0, -0.42, 0)
        clad(p, body, 2 * w, H - 0.9, IRON, 0.16, 0.014, (cells(w), 5), 0.4, 0.045)
        # Marks for the crew of the tower: one line for a quarter of a step, a long one for a whole.
        for k in (-1, 1):
            x = k * (w - 1.0)
            for i in range(1, 13):
                y = H / 2 - NOTCH / 4 * i - 0.35
                long = 0.9 if i % 4 == 0 else 0.42
                p.box((long, 0.09, 0.006), (x - k * (0.45 - long / 2), y, 0.017), 'enamel_white', 0, m, skip='-z')
        # Shoes that run on the rails of the pit.
        for k in (-1, 1):
            for y in (H / 2 - 1.5, -H / 2 + 1.5):
                q = m @ move(k * (w - 2.6), y, 0)
                p.box((0.62, 0.8, 0.06), (0, 0, 0.03), IRON, 0.01, q, skip='-z')
                for t in (-1, 1):
                    p.box((0.12, 0.6, 0.3), (t * 0.17, 0, 0.16), IRON, 0.015, q, skip='-z')


def slings(p):
    top_, dice = Vector((0, 0, SLING)), random.Random(19)
    for s in (-1, 1):
        foot = Vector((0, s * 6.4, 2.3))
        # The stool: two cheeks with a pin between them on a plate, as wide as somebody can hide behind.
        p.box((1.6, 2.4, 0.1), (0, s * 6.4, 0.05), RED, 0.015, skip='-z')
        for x in (-0.6, 0.6):
            m = facing((x, s * 6.4, 0), X, Z)
            p.slab([(-1.2, 0.1), (1.2, 0.1), (1.2, 0.5), (0.44, 2.05), (0.3, 2.25), (-0.3, 2.25), (-0.44, 2.05), (-1.2, 0.5)], 0.14, m, RED, 0.012)
            for a, b in (((-1.05, 0.55), (-0.42, 1.9)), ((1.05, 0.55), (0.42, 1.9))):
                for i in range(6):
                    t = i / 5
                    for z in (-0.07, 0.07):
                        stud(p, m @ Vector((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z)), m.to_3x3() @ (Z * (1 if z > 0 else -1)), 0.05, RED)
        p.box((1.06, 2.2, 1.7), (0, s * 6.4, 0.95), RED, 0.02, skip='-z -x +x', taper=(1, 0.42))
        # Worn ivory on the four sides, or a runner in the shaded pit would stand before dark iron when the deck is down.
        for x in (-1, 1):
            field(p, facing((x * 0.67, s * 6.4, 0.9), X * x), [(-0.96, -0.64), (0.96, -0.64), (0.96, -0.36), (0.45, 0.7), (-0.45, 0.7), (-0.96, -0.36)], dice)
        for y in (-1, 1):
            field(p, facing((0, s * 6.4 + y * 0.781, 0.94), (0, y * 1.68, 0.638)), [(-0.4, -0.75), (0.4, -0.75), (0.4, 0.75), (-0.4, 0.75)], dice)
        p.lathe([(0.2, -0.78), (0.24, -0.76), (0.24, -0.7), (0.15, -0.68), (0.15, 0.68), (0.24, 0.7), (0.24, 0.76), (0.2, 0.78), (0, 0.78)], move(0, s * 6.4, 1.96) @ turn('Y', 90), 'steel_dark', 20)
        # A chain of flat bars with eyes, two and three beside each other.
        a, b = Vector((0, s * 6.4, 1.96)), top_ + Vector((0, s * 0.42, 0))
        d, n = (b - a), 4
        side_ = d.normalized()
        for i in range(n):
            q0, q1 = a + d * i / n, a + d * (i + 1) / n
            mid, long = (q0 + q1) / 2, (q1 - q0).length
            m = facing(mid, X, side_)
            for x in ((-0.09, 0.09) if i % 2 else (-0.17, 0.0, 0.17)):
                w, r = 0.085, 0.19
                outline = [(-w, -long / 2 + 0.24), (-w, long / 2 - 0.24)] + [(r * math.cos(math.radians(t)), long / 2 + r * math.sin(math.radians(t))) for t in range(205, -26, -23)] + \
                          [(w, long / 2 - 0.24), (w, -long / 2 + 0.24)] + [(r * math.cos(math.radians(t)), -long / 2 + r * math.sin(math.radians(t))) for t in range(25, -206, -23)]
                p.slab(outline, 0.05, m @ move(0, 0, x), RED, 0.006)
            if i:
                p.lathe([(0.0, -0.25), (0.1, -0.25), (0.1, 0.25), (0.0, 0.25)], facing(q0, X), 'steel_dark', 14)
    # The ring where everything meets, and the clamps of the ropes above it.
    m = facing(top_, X)
    p.slab([(-0.66, -0.26), (0.66, -0.26), (0.66, 0.1), (0.42, 0.7), (-0.42, 0.7), (-0.66, 0.1)], 0.12, m, RED, 0.012)
    p.lathe([(0, -0.3), (0.12, -0.3), (0.12, 0.3), (0, 0.3)], m @ move(-0.42, 0, 0), 'steel_dark', 14)
    p.lathe([(0, -0.3), (0.12, -0.3), (0.12, 0.3), (0, 0.3)], m @ move(0.42, 0, 0), 'steel_dark', 14)
    for z in (0.62, 3.4, 6.2, 9.0, 11.8):
        p.box((0.24, 1.14, 0.2), (0, 0, SLING + z), RED, 0.02)
        for y in (-0.3, 0, 0.3):
            for x in (-1, 1):
                stud(p, (x * 0.12, y, SLING + z), (x, 0, 0), 0.07, 'steel_dark')


def strap(p, low, high, at, axis, mat='steel_dark'):
    """A flat iron band around a block, across `axis`, with a turnbuckle on one side."""
    t, w = 0.012, 0.085
    lo, hi = Vector(low), Vector(high)
    c = (lo + hi) / 2
    size = hi - lo
    for s in (-1, 1):
        o = 1 - axis
        q = Vector((c.x, c.y, c.z))
        q[axis] = at
        q[o] = hi[o] + t / 2 if s > 0 else lo[o] - t / 2
        box = [0, 0, size.z + t]
        box[axis], box[o] = w, t
        p.box(box, q, mat, 0.003)
    q = Vector((c.x, c.y, hi.z + t / 2))
    q[axis] = at
    box = [0, 0, t]
    box[axis], box[1 - axis] = w, size[1 - axis] + 2 * t
    p.box(box, q, mat, 0.003)


def block(p, low, high, dice, bevel=0.03, rough='-x +x -y +y'):
    """A block of the quarry. The sides in `rough` were split off with wedges, the others are sawn."""
    lo, hi = Vector(low), Vector(high)
    deep = 0.055
    a, b = lo.copy(), hi.copy()
    for side_ in rough.split():
        axis = 'xyz'.index(side_[1])
        if side_[0] == '+':
            b[axis] -= deep + 0.004
        else:
            a[axis] += deep + 0.004
    p.box(b - a, (a + b) / 2, STONE, bevel, grain=dice.choice(('x', 'z', None)))
    c, size = (a + b) / 2, b - a - Vector((bevel, bevel, bevel)) * 2
    for side_ in rough.split():
        axis, k = 'xyz'.index(side_[1]), 1 if side_[0] == '+' else -1
        n = Vector((0, 0, 0))
        n[axis] = k
        at = c.copy()
        at[axis] = hi[axis] if k > 0 else lo[axis]
        split(p, facing(at, n), size[1 - axis], size.z, dice, deep)


def drilled(p, x, y0, y1, z0, z1, normal, step=0.24):
    """Halves of drill holes along the edge where a block was split off."""
    n = max(2, round((y1 - y0) / step))
    for i in range(n):
        y = y0 + (y1 - y0) * (i + 0.5) / n
        q = [Vector((x, y, z0)), Vector((x, y, z1))] if abs(normal.x) > 0.5 else [Vector((y, x, z0)), Vector((y, x, z1))]
        p.tube(q, 0.022, 'steel_dark', 6, caps=False)


def cargo(p):
    dice = random.Random(23)
    for s in (-1, 1):
        def span(a, b):
            return (min(s * a, s * b), max(s * a, s * b))
        # In front of the slings: two courses of cut stone on bearers, ready for the rope.
        y0, y1 = span(3.4, 5.8)
        x0, x1 = -5.6, -3.4
        for y in (y0 + 0.35, y1 - 0.35):
            p.box((x1 - x0 - 0.05, 0.2, 0.16), ((x0 + x1) / 2, y, 0.08), 'timber', 0.012, grain='x')
        if s < 0:
            block(p, (x0, y0, 0.16), (x1, y1, 1.24), dice, rough='-x +x')
            seam = 1.265
            block(p, (x0, y0 + 0.02, 1.29), (x1 - 0.02, (y0 + y1) / 2 - 0.02, 2.38), dice, rough='-x +x -y')
            block(p, (x0 + 0.02, (y0 + y1) / 2 + 0.02, 1.29), (x1, y1, 2.36), dice, rough='+x')
        else:
            block(p, (x0, y0, 0.16), (x1, y0 + 1.5, 1.4), dice, rough='-x -y')
            block(p, (x0 + 0.02, y0 + 1.53, 0.16), (x1, y1, 1.4), dice, rough='+x +y')
            seam = 1.425
            block(p, (x0, y0, 1.45), (x1, y1, 2.38), dice, rough='-x +y')
            stamp(p, 'triangle', facing((x1, (y0 + y1) / 2 - 0.5, 1.92), X), 0.5)
            stamp(p, 'bars', facing((x1, (y0 + y1) / 2 + 0.25, 1.92), X), 0.5)
        for at in (x0 + 0.5, x1 - 0.5):
            strap(p, (x0, y0, 0.16), (x1, y1, 2.38), at, 0)
            # The upper course lies on slats, so that a rope passes below it.
            p.box((0.2, y1 - y0 - 0.05, 0.056), (at, (y0 + y1) / 2, seam), 'timber', 0.006, grain='y')
        # At the corners: skips of oak with rubble. Boards between two iron bands and four posts.
        y0, y1 = span(8.2, 10)
        x0, x1 = -4.4, -2.6
        c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0))
        p.box((1.7, 1.7, 0.12), c + Z * 0.06, IRON, 0.02, skip='-z')
        for n in (X, -X, Y, -Y):
            m = facing(c + n * 0.85 + Z * 1.21, n)
            for i in range(8):
                p.box((1.5, 0.27, 0.06), (0, -1.0 + 0.285 * i, -0.01 - dice.uniform(0, 0.012)), 'timber', 0.01, m, skip='-z', grain='x')
            for z in (-0.74, 0.7):
                p.box((1.72, 0.13, 0.03), (0, z, 0.034), IRON, 0.006, m, skip='-z')
                for i in range(7):
                    stud(p, m @ Vector((-0.6 + 0.2 * i, z, 0.049)), n, 0.045, IRON)
            p.box((1.8, 0.12, 0.09), (0, 1.13, 0.0), IRON, 0.02, m, skip='')
        # Full to the brim: nobody looks through between the boards, and the rubble lies on more of it.
        p.box((1.6, 1.6, 2.1), c + Z * 1.15, 'steel_dark', 0, skip='-z')
        for x in (-1, 1):
            for y in (-1, 1):
                p.box((0.16, 0.16, 2.24), c + Vector((x * 0.82, y * 0.82, 1.2)), IRON, 0.015, skip='-z')
        for i in range(16):
            r = dice.uniform(0.22, 0.42)
            m = move(c.x + dice.uniform(-0.55, 0.55), c.y + dice.uniform(-0.55, 0.55), 2.23 + dice.uniform(-0.06, 0.05)) @ turn('Z', dice.uniform(0, 90)) @ turn('X', dice.uniform(-32, 32)) @ turn('Y', dice.uniform(-25, 25))
            p.box((r * 1.3, r, r * 0.75), (0, 0, 0), STONE, 0.05, m)
        # Behind: one block as it came from the wall, with the holes of the drill along its edges.
        y0, y1 = span(5, 8.2)
        x0, x1 = 3.2, 5.4
        for x in (x0 + 0.4, x1 - 0.4):
            p.box((0.24, y1 - y0 - 0.06, 0.2), (x, (y0 + y1) / 2, 0.1), 'timber', 0.015, grain='y')
        block(p, (x0, y0, 0.2), (x1, y1, 2.38), dice, 0.05, '-y +y' if s > 0 else '-y +y +x')
        if s > 0:
            stamp(p, 'cross', facing((x1, (y0 + y1) / 2, 1.0), X), 0.6)
        for x, n in ((x0 - 0.004, -X), (x1 + 0.004, X))[:2 if s > 0 else 1]:
            drilled(p, x, y0 + 0.2, y1 - 0.2, 1.5 if n.x > 0 else 1.75, 2.33, n)
        for y in (y0 + 0.7, y1 - 0.7):
            strap(p, (x0, y0, 0.2), (x1, y1, 2.38), y, 1)
            p.lathe([(0.03, 0), (0.03, 0.02)], move((x0 + x1) / 2, y, 2.39), 'steel_dark', 8)
    # The chest of the riggers, of younger oak than the deck: it stands in the shade behind whoever defends.
    x0, x1, since = 4.8, 6.2, len(p.bm.faces)
    p.box((1.36, 3.16, 1.0), ((x0 + x1) / 2, 0, 0.56), 'timber', 0.015, grain='y')
    p.box((1.4, 3.2, 0.1), ((x0 + x1) / 2, 0, 1.13), 'timber', 0.02, grain='y')
    repaint(p, since, 'timber', 'timber_pale')
    p.box((1.3, 3.1, 0.06), ((x0 + x1) / 2, 0, 0.03), 'steel_dark', 0, skip='-z')
    for y in (-1.5, -0.5, 0.5, 1.5):
        for x, n in ((x0 - 0.004, -1), (x1 + 0.004, 1)):
            p.box((0.02, 0.1, 1.12), (x, y, 0.6), IRON, 0.004)
            for z in (0.2, 0.5, 0.8, 1.1):
                stud(p, (x + n * 0.01, y, z), (n, 0, 0), 0.04, IRON)
        p.box((1.42, 0.1, 0.02), ((x0 + x1) / 2, y, 1.19), IRON, 0.004)


def ragged(dice, corners, step=0.07):
    """The outline of a field that was painted by hand and has lost its edges since, most at the corners, which go counter-clockwise."""
    out = []
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
        long = math.dist((ax, ay), (bx, by))
        ux, uy, n = (bx - ax) / long, (by - ay) / long, round(long / step)
        for i in range(n):
            q = long * i / n
            gone = dice.uniform(0, 0.007) + 0.022 * max(0, 1 - min(q, long - q) / 0.1) * dice.uniform(0.4, 1) + (dice.uniform(0.01, 0.03) if dice.random() < 0.1 else 0)
            # A corner has lost paint on both of its sides.
            out.append((ax + ux * (q + gone * (i == 0)) - uy * gone, ay + uy * (q + gone * (i == 0)) + ux * gone))
    return out


def coat(p, loops, m, mat):
    """Paint: a face without a thickness, cut to the first of the loops, with a hole for every other one."""
    m, (ou, ov), slot = p.frame @ m, p._origin(mat), p._slot(mat)
    at = [q for loop in loops for q in loop]
    verts = [p.bm.verts.new(m @ Vector((x, y, 0))) for x, y in at]
    for tri in geometry.tessellate_polygon([[Vector((x, y, 0)) for x, y in loop] for loop in loops]):
        (ax, ay), (bx, by), (cx, cy) = (at[i] for i in tri)
        up = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(up) > 1e-10:
            tri = tri if up > 0 else tri[::-1]
            p._face([verts[i] for i in tri], [(at[i][0] + ou, at[i][1] + ov) for i in tri], slot)


def label(p, m, w, h, text, dice):
    """An ivory field on a block of the counterweight, with its number and with the red of the iron where the paint has come off."""
    x, y = w / 2 - 0.05, h / 2 - 0.05
    inner = [(-x, -y), (x, -y), (x, y), (-x, y)]
    coat(p, [ragged(dice, [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]), inner[::-1]], m @ move(0, 0, 0.006), 'iron_ivory')
    coat(p, [inner], m @ move(0, 0, 0.006), 'iron_ivory')
    number(p, text, m @ move(-w / 2 + 0.16, h / 2 - 0.13 - 0.42, 0.009), 0.42)
    for i in range(9):
        r = dice.uniform(0.007, 0.024)
        q = Vector((dice.uniform(-x, x), dice.uniform(-y, y), 0))
        if i > 2:
            q[i % 2] = math.copysign((x, y)[i % 2] + 0.02, q[i % 2])
        chip(p, m @ move(q.x, q.y, 0.015), r, dice)


def chip(p, m, r, dice):
    """A place where the paint has come off."""
    coat(p, [[(math.cos(k * math.tau / 7) * r * dice.uniform(0.6, 1.3), math.sin(k * math.tau / 7) * r * dice.uniform(0.6, 1.3)) for k in range(7)]], m, RED)


def field(p, m, corners, dice):
    """A worn ivory field without a word on it. The frame lies on the iron, its origin inside the field. Most of the paint is lost near the edges."""
    coat(p, [ragged(dice, corners)], m @ move(0, 0, 0.006), 'iron_ivory')
    for i in range(12):
        (ax, ay), (bx, by) = corners[i % len(corners)], corners[(i + 1) % len(corners)]
        t, near = dice.random(), dice.uniform(0.9, 0.98) if i % 4 else dice.uniform(0.2, 0.8)
        chip(p, m @ move((ax + (bx - ax) * t) * near, (ay + (by - ay) * t) * near, 0.012), dice.uniform(0.007, 0.024), dice)


def column():
    """The counterweight: blocks of cast iron on two rods. Every third block has an ivory field with its number. The fields are a notch of the
    deck apart, so wherever the deck comes to rest, one stands at the chest of a runner on the winch floor. Its number says how many steps the
    deck hangs under its highest place, and the pale paint sets off whoever stands before it, in the darkest corner of the gate room."""
    p, dice = Part('weight'), random.Random(41)
    top = (MOST - 2.01) % NOTCH                                          # from the top of the column to the first field
    cuts = [0.35] + [top + NOTCH / 3 * i for i in range(13)] + [15]
    for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
        z, h = -(a + b) / 2, b - a - 0.03
        p.box((2.4, 2.4, h), (0, 0, z), RED, 0.035)
        if i % 3 != 1 or i > 10:
            continue
        for n in (X, -X, Y, -Y):
            m = facing(n * 1.2 + Z * z, n)
            label(p, m, 2.1, h - 0.2, str(i // 3 + 1), dice)
            for x in (-1.08, -0.36, 0.36, 1.08):
                for y in (h / 2 - 0.068, 0.068 - h / 2):
                    stud(p, m @ Vector((x, y, 0)), n, 0.034, RED)
    # What the blocks are strung on closes the slits between them.
    p.box((2.2, 2.2, 14.6), (0, 0, -7.6), 'steel_dark', 0, skip='-z +z')
    p.box((2.0, 2.0, 0.12), (0, 0, -0.29), 'steel_dark', 0.02)
    p.box((2.3, 0.5, 0.22), (0, 0, -0.12), RED, 0.03)
    for x in (-0.8, 0.8):
        p.bolt((x, 0, -0.02), Z, 0.11, 'steel_dark')
    p.lathe([(0.12, -0.05), (0.2, -0.04), (0.2, 0.1), (0.1, 0.2), (0.055, 0.5), (0.05, 0.52), (0, 0.52)], None, 'steel_dark', 16)
    moving(p, 'weight')


def ropes():
    """One metre of the ropes. scenery.ts stretches them between a deck and the wheel, which nobody can tell from steel that runs."""
    p = Part('rope')
    for y in (-0.45, -0.15, 0.15, 0.45):
        p.tube([(0, y, 0), (0, y, 1)], 0.062, 'steel_dark', 10, caps=False)
    moving(p, 'rope')
    p = Part('cord')
    p.tube([(0, 0, 0), (0, 0, 1)], 0.045, 'steel_dark', 8, caps=False)
    moving(p, 'cord')


def pose(h):
    """Stands everything that moves as the rules would, with Ember's deck h metres over the winch floor. For pictures only."""
    of = {o.name: o for o in bpy.context.scene.objects if o.get('moves')}

    def put(name, half, at, scale=1.0):
        ob = bpy.data.objects.new(f'{name}_{half.name}', of[name].data)
        scene.link(ob)
        ob.matrix_world = half.m @ move(*at) @ Matrix.Diagonal((1, 1, scale, 1))
    for half, z in ((HALVES[0], h), (HALVES[1], -h)):
        put('deck', half, (DECK, 0, z))
        put('weight', half, (9.6, -4.4, MOST - z))
        put('rope', half, (DECK, 0, z + SLING + 0.5), AXLE - z - SLING - 0.5)
        put('cord', half, (9.6, -4.4, MOST - z + 0.5), JIB - MOST + z - 0.5)
        put('wheel', half, (0.8, 0, WINCH + 1.2))
    for name in ('deck', 'weight', 'rope', 'cord', 'wheel'):
        of[name].hide_render = True
    of['great'].rotation_euler[1] = h / GREAT
