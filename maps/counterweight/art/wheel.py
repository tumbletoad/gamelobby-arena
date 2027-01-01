"""The great wheel over the shaft, the two frames that carry it, the jibs of the counterweights, and the winch below it in the middle of the tower."""
from works import *
from machines import bearing, valve_wheel

ROPE = 0.062                                                            # radius of one of the four ropes of a deck
FOOT, TIP = 17.0, FAR + 0.62                                            # the frames stand on the lowest ledge of the long walls
ACROSS = turn('X', -90)                                                 # local z becomes +y, the way the axle lies


def build():
    great()
    frames()
    jibs()
    winch()
    turner()


def spin(a, r, y=0.0):
    """A point of the wheel. Its angle counts from the lowest point towards +x."""
    return Vector((r * math.sin(a), y, -r * math.cos(a)))


def great():
    p = Part('great')
    R, parts = GREAT, 16
    # The rim is a trough for the ropes, closed below by the soles that everybody in the shaft looks at.
    p.lathe([(R - 1.2, -1.02), (R - 0.02, -1.02), (R, -1.0), (R, -0.9), (R - 0.02, -0.88), (R - 0.34, -0.8), (R - 0.34, 0.8), (R - 0.02, 0.88), (R, 0.9), (R, 1.0), (R - 0.02, 1.02), (R - 1.2, 1.02), (R - 1.2, -1.02)],
            ACROSS, RED, 128, exact=True)
    for y in (-0.45, -0.15, 0.15, 0.45):
        n, r = 128, R - 0.34 + ROPE
        p.lathe([(r, y - ROPE), (r + ROPE, y), (r, y + ROPE)], ACROSS, 'steel_dark', n, exact=True)
    # Flat rings on both cheeks, and pegs of hard wood that the winch takes hold of.
    for s in (-1, 1):
        p.lathe([(R - 1.2, s * 1.0), (R - 1.2, s * 1.05), (R - 0.92, s * 1.05), (R - 0.92, s * 1.0)][::-s], ACROSS, RED, 128, exact=True)
    pegs = 128
    for i in range(pegs):
        a = 2 * math.pi * (i + 0.5) / pegs
        for s in (-1, 1):
            m = facing(spin(a, R - 0.5, s * 1.02), (0, s, 0), -spin(a, 1))
            p.box((0.36, 0.5, 0.34), (0, 0, 0.16), 'timber', 0.03, m, skip='-z', grain='z')
    for i in range(parts):
        a = 2 * math.pi * i / parts
        # Joints of the rim: a plate below it and one on each cheek.
        for s in (-1, 1):
            q = facing(spin(a, R - 1.06, s * 1.05), (0, s, 0), -spin(a, 1))
            p.box((1.5, 0.24, 0.03), (0, 0, 0.012), RED, 0.006, q, skip='-z')
            for k in range(6):
                stud(p, q @ Vector((-0.6 + 0.24 * k, 0, 0.027)), (0, s, 0), 0.06, RED)
        inner = facing(spin(a, R - 1.2), -spin(a, 1), Y)
        p.box((1.3, 1.9, 0.03), (0, 0, 0.012), RED, 0.006, inner, skip='-z')
    # Twice sixteen spokes from a wide hub, so that the wheel has a body for somebody who stands below its edge.
    for i in range(parts):
        for s in (-1, 1):
            a = 2 * math.pi * (i + (0.25 if s > 0 else -0.25)) / parts
            foot, tip = spin(a, 2.0, s * 3.9), spin(a, R - 1.2, s * 0.72)
            side_ = foot.cross(tip).normalized()
            beam(p, foot, tip, 0.44, 0.34, RED, 0.03, 0.05, up=side_)
            # A shoe at the rim and one at the hub.
            m = facing(tip, -spin(a, 1), Y)
            p.box((0.8, 0.46, 0.06), (0, 0, 0.03), RED, 0.012, m, skip='-z')
            for x in (-0.3, 0.3):
                for y in (-0.14, 0.14):
                    stud(p, m @ Vector((x, y, 0.06)), -spin(a, 1), 0.07, RED)
    for r, w in ((9.6, 0.16), (16.8, 0.14)):
        t = (r - 2.0) / (GREAT - 3.2)
        y = 3.9 + (0.72 - 3.9) * t
        for s in (-1, 1):
            p.tube([spin(2 * math.pi * i / 64, r, s * y) for i in range(64)], w, RED, 8, closed=True)
        for i in range(parts):
            a = 2 * math.pi * i / parts
            p.tube([spin(a, r, -y), spin(a, r, y)], 0.07, RED, 8, caps=False)
    # Axle and hub.
    for s in (-1, 1):
        p.lathe([(2.5, 3.62), (2.56, 3.7), (2.56, 4.1), (2.5, 4.18), (1.35, 4.18), (1.3, 4.3), (1.3, 4.8), (1.2, 4.92), (0.9, 4.96)], facing((0, 0, 0), (0, s, 0)), RED, 40, exact=True)
        p.lathe([(1.4, 3.62), (2.5, 3.62)], facing((0, 0, 0), (0, s, 0)), RED, 40, exact=True)
        for i in range(24):
            a = 2 * math.pi * i / 24
            stud(p, spin(a, 2.36, s * 4.18), (0, s, 0), 0.12, RED)
        p.lathe([(0.94, 4.6), (0.62, 9.0), (0.55, TIP + 0.5), (0.5, TIP + 0.56), (0, TIP + 0.56)], facing((0, 0, 0), (0, s, 0)), RED, 24, exact=True)
    p.lathe([(1.7, -3.7), (1.7, 3.7)], ACROSS, RED, 32, exact=True)
    moving(p, 'great').location = (0, 0, AXLE)


def frames():
    """Two great trestles astride the tower. From the decks they lead the eye to the axle. scenery.ts stands them, because the one on
    the side of the sun throws no shadow there. It would lie over the shadow of the wheel, and that one shows where the decks go."""
    for s in (1,):
        p = Part('frame')
        y = s * TIP
        head_ = Vector((0, y, AXLE))
        for k in (-1, 1):
            foot = Vector((k * FOOT, y, LEDGE))
            d = (head_ - foot).normalized()
            across = d.cross(Y).normalized()
            for w in (-0.42, 0.42):
                beam(p, foot + across * w, head_ - d * 0.9 + across * w * 0.7, 0.3, 0.8, RED, 0.03, 0.05, up=across)
            # Lacing between the two booms of a leg.
            n = 22
            long = (head_ - foot).length - 2.4
            for i in range(n):
                a, b = foot + d * (0.7 + long * i / n), foot + d * (0.7 + long * (i + 1) / n)
                t = 1 if i % 2 else -1
                for f in (-0.36, 0.36):
                    m = facing((a + b) / 2 + Y * f, Y * (1 if f > 0 else -1), ((b + across * 0.4 * t) - (a - across * 0.4 * t)))
                    p.box((0.13, ((b - a) + across * 0.8).length, 0.025), (0, 0, 0), RED, 0, m)
            # The foot stands on a stone with a plate.
            p.box((2.6, 1.1, 0.5), (k * FOOT, s * (FAR + 0.6), LEDGE + 0.25), STONE, 0.04, skip='-z')
            p.box((2.0, 0.96, 0.1), (k * FOOT, s * (FAR + 0.6), LEDGE + 0.55), RED, 0.015, skip='-z')
            for x in (-0.86, 0.86):
                for w in (-0.36, 0.36):
                    p.bolt((k * FOOT + x, s * (FAR + 0.6) + w, LEDGE + 0.6), Z, 0.09, 'steel_dark')
        for z in (15.8, JIB, 27.4):
            x = FOOT * (AXLE - z) / (AXLE - LEDGE)
            for w in (-0.3, 0.3):
                beam(p, (-x, y, z + w), (x, y, z + w), 0.16, 0.5, RED, 0.02, 0.03)
            n = max(4, round(2 * x / 1.1))
            for i in range(n):
                a, b = -x + 2 * x * i / n, -x + 2 * x * (i + 1) / n
                t = 1 if i % 2 else -1
                m = facing(((a + b) / 2, y, z), (0, -s, 0), Vector((b - a, 0, 0.6 * t)))
                p.box((0.09, math.hypot(b - a, 0.6), 0.02), (0, 0, 0), RED, 0, m)
        # The bearing.
        m = Matrix.Translation(head_)
        p.box((2.6, 0.9, 0.34), (0, 0, -1.05), RED, 0.03, m)
        p.box((1.9, 0.8, 1.0), (0, 0, -0.4), RED, 0.05, m, taper=(0.86, 1))
        p.lathe([(0.7, -0.44), (0.98, -0.44), (0.98, 0.44), (0.7, 0.44)], m @ ACROSS, RED, 28, exact=True)
        p.lathe([(0.56, -0.5), (0.72, -0.5), (0.72, 0.5), (0.56, 0.5)], m @ ACROSS, 'brass_brushed', 28, exact=True)
        moving(p, 'frame')


def jibs():
    """A bracket on the frame carries the sheave of each counterweight."""
    def make(p):
        x, y0, y1, r = 9.6, -TIP + 0.4, -4.4, 0.045
        # The rope of the weight hangs at y1, down the free side of the sheave.
        reach = 0.54 + r
        hub, top = y1 - reach, JIB + reach
        # The leg behind it leans, so what is tied to it higher up is tied further in.
        lean = FOOT / (AXLE - LEDGE)
        for k in (-0.34, 0.34):
            beam(p, (x + k, y0 - 0.1, JIB), (x + k, hub + 0.3, JIB), 0.34, 0.16, RED, 0.02, 0.03)
            stay = Vector((x + k, hub - 0.42, JIB + 0.3))
            p.tube([(x + k - 4.6 * lean, y0 - 0.05, JIB + 4.6), stay], 0.05, RED, 8)
            p.tube([(x + k + 3.0 * lean, y0 - 0.05, JIB - 3.0), (x + k, y0 + 4.2, JIB - 0.1)], 0.07, RED, 8)
            p.slab([(-0.2, -0.14), (0.2, -0.14), (0.09, 0.06), (0, 0.1), (-0.09, 0.06)], 0.13, facing(stay, X, Z), RED, 0.008)
            # A cheek on each side of the beam holds the axle of the sheave.
            for t in (-0.095, 0.095):
                q = facing((x + k + t, hub, JIB), X, Z)
                p.slab([(-0.34, -0.17), (0.3, -0.17), (0.3, 0.17), (0.17, 0.24), (-0.17, 0.24), (-0.34, 0.17)], 0.03, q, RED, 0.006)
                for u, v in ((-0.25, -0.1), (-0.25, 0.1), (0.23, -0.1), (0.23, 0.1)):
                    stud(p, q @ Vector((u, v, math.copysign(0.015, t))), (math.copysign(1, t), 0, 0), 0.05, RED)
            p.lathe([(0.1, -0.13), (0.16, -0.13), (0.16, 0.13), (0.1, 0.13)], move(x + k, hub, JIB) @ turn('Y', 90), 'steel_dark', 16)
        for i in range(8):
            y = y0 + (y1 - 1.6 - y0) * (i + 0.5) / 8
            p.box((0.68, 0.1, 0.1), (x, y, JIB), RED, 0.006, skip='-x +x')
        m = move(x, hub, JIB) @ turn('Y', 90)
        p.lathe([(0.09, -0.12), (0.58, -0.12), (0.62, -0.1), (0.62, -0.07), (0.54, 0), (0.62, 0.07), (0.62, 0.1), (0.58, 0.12), (0.09, 0.12)], m, RED, 32, exact=True)
        p.lathe([(0, -0.52), (0.08, -0.52), (0.1, -0.5), (0.1, 0.5), (0.08, 0.52), (0, 0.52)], m, 'steel_dark', 12)
        # It runs over the sheave, back to the leg, over a small block there and down to the stone the leg stands on.
        p.tube([(x, hub + reach * math.cos(math.radians(a)), JIB + reach * math.sin(math.radians(a))) for a in range(0, 91, 6)], r, 'steel_dark', 8)
        down = Vector((lean, 0, -1)).normalized()
        turn_, bend = Vector((x, y0 + 0.09, top)), 0.3
        foot = turn_ + down * ((top - LEDGE - 0.5) / -down.z)
        p.tube([(x, hub, top), turn_, foot], r, 'steel_dark', 8, bend)
        c = turn_ + (Y + down) * bend
        q = Matrix((Y, down, Y.cross(down))).transposed().to_4x4()
        q.translation = c
        p.lathe([(0, -0.07), (0.33, -0.07), (0.33, -0.05), (bend - r, 0), (0.33, 0.05), (0.33, 0.07), (0, 0.07)], q, 'steel_dark', 24, exact=True)
        for t in (-0.11, 0.11):
            p.slab([(-bend - 0.12, -0.34), (-0.1, -0.24), (0.14, -0.14), (0.2, 0), (0.14, 0.14), (-0.1, 0.24), (-bend - 0.12, 0.34)], 0.04, q @ move(0, 0, t), RED, 0.006)
        p.lathe([(0, -0.17), (0.06, -0.17), (0.06, 0.17), (0, 0.17)], q, 'steel_dark', 10)
        p.lathe([(0, -0.02), (0.13, -0.02), (0.13, 0.12), (0.09, 0.3), (0, 0.3)], move(*foot), 'steel_dark', 14)
    for ob in both('jib', make):
        ob['light'] = 'probe'


def winch():
    """The housing in the middle of the tower, its two rods and the shoe that grips the great wheel from below."""
    place.done.update(s.name for s in place.find('winch/', 'great-wheel/'))
    p = Part('winch')
    z = WINCH
    # Two side frames of cast iron with a gear train between them, seen from both chambers.
    p.box((1.4, 5.4, 0.3), (0, 0, z + 0.15), STONE, 0.03, skip='-z')
    p.box((1.3, 5.2, 0.08), (0, 0, z + 0.34), IRON, 0.012, skip='-z')
    p.box((1.3, 5.2, 0.12), (0, 0, z + 2.84), IRON, 0.015)
    p.box((1.22, 5.0, 2.4), (0, 0, z + 1.58), 'steel_dark', 0.0, skip='-z +z')
    for k in (-1, 1):
        x = k * 0.58
        for y in (-2.45, -1.3, 1.3, 2.45):
            p.box((0.22, 0.24, 2.4), (x, y, z + 1.58), IRON, 0.02, grain='z', skip='-z +z')
            rivets(p, (x + k * 0.11, y, z + 0.5), (x + k * 0.11, y, z + 2.66), (k, 0, 0), 0.24, 0.045)
        for y0, y1 in ((-2.45, -1.3), (1.3, 2.45)):
            m = facing((k * 0.6, (y0 + y1) / 2, z + 1.58), (k, 0, 0))
            for a in (-52, 52):
                p.box((0.12, 2.3, 0.04), (0, 0, 0.03), IRON, 0.006, m @ turn('Z', a * 0.42))
            p.lathe([(0.3, 0), (0.3, 0.07), (0.26, 0.09), (0, 0.09)], m, IRON, 24)
        p.box((0.2, 2.4, 0.2), (x, 0, z + 2.62), IRON, 0.015, skip='-y +y')
        # The end is as far out as its columns, so a shot at it stops where the picture stops it.
        clad(p, facing((0, k * 2.56, z + 1.58), (0, k, 0)), 0.94, 2.38, IRON, 0.08, 0.012, (1, 2), 0.2)
        p.box((0.96, 0.09, 2.4), (0, k * 2.515, z + 1.58), IRON, 0, skip='-x +x -z +z')
        # The bearing of the yellow wheel: a ring of cast iron around a turned face of steel, with a groove, a boss and twelve bolts.
        m = facing((k * 0.61, 0, z + 1.2), (k, 0, 0))
        p.lathe([(1.16, 0.0), (1.16, 0.05), (1.1, 0.07), (0.98, 0.07), (0.96, 0.05)], m, IRON, 40, exact=True)
        p.lathe([(0.97, 0.056), (0.6, 0.056), (0.59, 0.046), (0.54, 0.046), (0.53, 0.056), (0.3, 0.056), (0.27, 0.07), (0, 0.07)], m, 'steel_turned', 40, exact=True)
        for i in range(12):
            a = math.radians(30 * i + 15)
            stud(p, m @ Vector((0.78 * math.cos(a), 0.78 * math.sin(a), 0.056)), (k, 0, 0), 0.05, 'steel_dark')
    low, high = z + 2.9, AXLE - GREAT - 1.4
    for s in (-1, 1):
        y = s * 2.2
        p.lathe([(0.34, low), (0.34, low + 0.1), (0.31, low + 0.16), (0.31, low + 0.6), (0.27, low + 0.66), (0.245, low + 0.68), (0.245, high)], move(0, y, 0), 'steel_dark', 20)
        # Two great screws. They push the shoe up against the wheel.
        turns = round((high - 0.75 - low - 0.75) / 0.2)
        for i in range(turns):
            q = low + 0.75 + 0.2 * i
            p.lathe([(0.243, q), (0.32, q + 0.035), (0.32, q + 0.09), (0.243, q + 0.125)], move(0, y, 0), 'steel_dark', 18, exact=True)
        for h in (low + 0.45, high - 0.3):
            p.lathe([(0.24, -0.2), (0.36, -0.2), (0.38, -0.17), (0.38, 0.17), (0.36, 0.2), (0.24, 0.2)], move(0, y, h), RED, 20)
            for i in range(6):
                a = i * math.pi / 3
                stud(p, (0.33 * math.cos(a), y + 0.33 * math.sin(a), h + 0.2), Z, 0.06, 'steel_dark')
    # The shoe: a yoke with two pinions, one at each cheek of the wheel.
    p.box((3.2, 6.2, 0.34), (0, 0, high + 0.17), RED, 0.03)
    for y in (-2.9, -1.62, 1.62, 2.9):
        for x in (-1.2, 0, 1.2):
            stud(p, (x, y, high), -Z, 0.08, RED)
    for s in (-1, 1):
        for x in (-1.1, 1.1):
            p.box((0.3, 0.9, 0.62), (x, s * 2.5, high + 0.6), RED, 0.03, skip='-z')
            m = move(x, s * 1.5, high + 0.62) @ ACROSS
            p.lathe([(0.12, -0.35), (0.12, 1.4)] if s > 0 else [(0.12, -1.4), (0.12, 0.35)], m, 'steel_dark', 12)
            p.lathe([(0.2, -0.24), (0.42, -0.24), (0.42, 0.24), (0.2, 0.24)], m, 'steel_dark', 18)
        p.box((2.9, 0.12, 0.16), (0, s * 2.98, high + 0.42), RED, 0.012)
    p.object()


def turner():
    """The yellow wheel that a Ram turns. One on each side of the housing."""
    p = Part('wheel')
    # The part of the kit looks along +y. Here x is its axle.
    p.frame = turn('Z', -90)
    valve_wheel(p, 1.0)
    p.frame = Matrix.Identity(4)
    for i, name in enumerate(p.mats):
        if name == 'iron_red':
            p.mats[i] = 'wheel'
    ob = moving(p, 'wheel')
    ob.location = (0.8, 0, WINCH + 1.2)
