"""The machines that work this place, on the ways that lead to a station: the cable that hauls mirrors along the south wall, the rails of the long
ramp, the shaft over the west gate of the Ring, the gauges on bare walls that say how long the light stays, and the arm on the tower that sights the light.
Where a runner can touch it nothing stands out more than three centimetres. Everything else is out of reach."""
from works import *
from lip import CRANE, lattice
from machines import bearing, coupling, gear, shaft

WALL, LINE, HEAD = 7.02, -30.5, 11.6                                    # the top of the south wall, its middle, and the heads of the masts on it
MASTS = (-27.0, -14.0, -0.9, 12.6, 26.0)
RAILS = (-1.45, -0.35)
SIGHT = 16.55                                                           # height of the pivot of the arm. scenery.ts knows it as well


def build():
    cableway()
    drive()
    rails()
    gate()
    # scenery.ts reads the same table.
    for one in PLACE['gauges']:
        yaw = math.radians(one['yaw'])
        quadrant(flip(one['at']), Vector((-math.sin(yaw), math.cos(yaw), 0)), one['size'])
    hand()
    sight()


def framed(d, up, at):
    """A frame whose x runs along d and whose z looks along up."""
    d = d.normalized()
    m = Matrix((d, up.cross(d), up)).transposed().to_4x4()
    m.translation = at
    return m


def rope(a, b, sag, n=10):
    return [a.lerp(b, i / n) - Z * (4 * sag * (i / n) * (1 - i / n)) for i in range(n + 1)]


def cableway():
    """Five masts on the south wall carry two ropes from the crane of the Lip to the end of the Field. A mirror hangs in them."""
    p = Part('cable_masts', 1)
    for x in MASTS:
        c = Vector((x, LINE, 0))
        p.box((2.4, 0.86, 0.1), (x, LINE, WALL + 0.05), 'iron_green', 0.012, skip='-z')
        for s in (-1, 1):
            lattice(p, c + Vector((s * 0.85, 0, WALL + 0.1)), c + Vector((s * 0.34, 0, HEAD - 0.2)), 0.56, 0.042, 6)
        p.box((1.3, 0.12, 0.14), (x, LINE, 9.5), 'iron_green', 0.012)
        p.box((1.5, 0.84, 0.2), (x, LINE, HEAD - 0.1), 'iron_green', 0.02)
        p.box((1.54, 0.88, 0.04), (x, LINE, HEAD - 0.03), 'brass_brushed', 0.006)
        for y in (-0.42, 0.0, 0.42):
            p.slab([(-0.46, 0.0), (0.46, 0.0), (0.12, 0.66), (-0.12, 0.66)], 0.05, facing((x, LINE + y, HEAD), Y), 'iron_green', 0.008)
        p.tube([(x, LINE - 0.5, HEAD + 0.55), (x, LINE + 0.5, HEAD + 0.55)], 0.05, 'steel_dark', 10)
        for y in (-0.21, 0.21):
            m = facing((x, LINE + y, HEAD + 0.55), Y)
            p.lathe([(0, -0.03), (0.36, -0.03), (0.4, -0.06), (0.52, -0.075), (0.47, 0.0), (0.52, 0.075), (0.4, 0.06), (0.36, 0.03), (0, 0.03)], m, 'steel_dark', 28)
    p.object()['light'] = 'probe'
    p = Part('cable_ropes')
    top = HEAD + 1.04
    for y in (-0.21, 0.21):
        heads = [Vector((x, LINE + y, top)) for x in MASTS]
        for a, b in zip(heads, heads[1:]):
            p.tube(rope(a, b, 0.55), 0.026, 'steel_dark', 5, caps=False)
        p.tube([heads[0], Vector((-31.2, LINE + y, WALL + 0.1))], 0.026, 'steel_dark', 5, caps=False)
        p.tube(rope(heads[-1], CRANE + Vector((y, 0, 14.0)), 0.9), 0.026, 'steel_dark', 5, caps=False)
    p.box((0.5, 0.8, 0.4), (-31.2, LINE, WALL + 0.1), 'iron_green', 0.02)
    p.object()['light'] = 'probe'
    # Its load, a pane for the Field.
    p = Part('cable_load')
    a, b = MASTS[2], MASTS[3]
    x = 5.2
    t = (x - a) / (b - a)
    z = top - 4 * 0.55 * t * (1 - t)
    for y in (-0.21, 0.21):
        for s in (-0.45, 0.45):
            p.lathe([(0, -0.03), (0.13, -0.03), (0.1, 0), (0.13, 0.03), (0, 0.03)], facing((x + s, LINE + y, z + 0.11), Y), 'brass_brushed', 14)
    p.box((1.2, 0.62, 0.1), (x, LINE, z - 0.12), 'iron_red', 0.014)
    f = Matrix.Translation((x, LINE, z - 2.15)) @ turn('Z', 6)
    for s in (-1, 1):
        p.tube([(x + s * 0.4, LINE, z - 0.17), f @ Vector((s * 1.35, 0, 1.05))], 0.024, 'steel_dark', 5)
        p.box((0.1, 0.2, 2.1), (s * 1.55, 0, 0), 'iron_green', 0.01, f, grain='z')
        p.box((3.0, 0.2, 0.1), (0, 0, s * 1.0), 'iron_green', 0.01, f, skip='-x +x')
        for k in (-1, 1):
            p.box((1.46, 0.02, 1.9), (k * 0.755, s * 0.05, 0), 'mirror_far', 0, f)
    p.box((0.05, 0.14, 1.9), (0, 0, 0), 'iron_green', 0.006, f, grain='z', skip='-z +z')
    p.object()['light'] = 'probe'


def drive():
    """One long shaft on the coping turns the wheels of the masts."""
    # Nobody comes nearer than three metres.
    p = Part('wall_shaft', 2)
    y, z = LINE + 0.27, WALL + 0.185
    ends = (MASTS[0] + 1.6, MASTS[-1] - 0.6)
    long = ends[1] - ends[0]
    p.frame = move((ends[0] + ends[1]) / 2, y, z)
    shaft(p, long, 0.055)
    n = round(long / 4.4)
    for i in range(n):
        p.frame = move(ends[0] + long * (i + 0.5) / n, y, z)
        bearing(p, 0.055)
        if i:
            p.frame = move(ends[0] + long * i / n, y, z)
            coupling(p, 0.05)
    for x in MASTS[1:4]:
        p.frame = move(x, y, z)
        wheel(p, 0.3, 22, 0.1, 4)
        p.frame = move(x, y, z + 0.94)
        wheel(p, 0.62, 44, 0.09, 6)
        p.frame = Matrix.Identity(4)
        p.tube([(x - 0.75, y, z + 0.94), (x + 0.75, y, z + 0.94)], 0.045, 'steel_dark', 10)
        for s in (-1, 1):
            p.box((0.1, 0.36, 0.2), (x + s * 0.66, y - 0.06, z + 0.94), 'iron_green', 0.01)
        # The crank that goes up to the head.
        p.box((0.05, 0.12, 0.6), (x + 0.12, y, z + 1.18), 'iron_red', 0.01)
        p.tube([(x + 0.19, y, z + 1.42), (x + 0.19, LINE + 0.5, HEAD + 0.3)], 0.032, 'iron_red', 8)
        for at in ((x + 0.17, y, z + 1.42), (x + 0.17, LINE + 0.5, HEAD + 0.3)):
            p.lathe([(0.085, -0.05), (0.085, 0.05), (0, 0.055)], facing(at, X), 'brass_brushed', 12)
    p.frame = Matrix.Identity(4)
    p.object()['light'] = 'probe'


def wheel(p, r, teeth, width, spokes):
    """A toothed wheel around x for places far from the eye. Its teeth are plain blocks."""
    m = turn('Y', 90)
    deep = 2 * r / teeth
    p.lathe([(r * 0.8, -width / 2), (r - deep * 0.8, -width / 2), (r - deep * 0.8, width / 2), (r * 0.8, width / 2), (r * 0.8, -width / 2)], m, 'iron_green', 32, exact=True)
    for i in range(teeth):
        p.box((deep * 1.8, deep * 1.3, width), (r, 0, 0), 'steel_dark', 0, m @ turn('Z', i * 360 / teeth), skip='-x')
    p.lathe([(0, -width * 0.7), (r * 0.2, -width * 0.7), (r * 0.2, width * 0.7), (0, width * 0.7)], m, 'iron_green', 14, exact=True)
    for i in range(spokes):
        p.box((r * 0.66, r * 0.13, width * 0.5), (r * 0.5, 0, 0), 'iron_green', 0, m @ turn('Z', i * 360 / spokes), skip='-x +x')


def rails():
    """Mirrors for the Field came up the long ramp on a cart. Its rails end before the winch in the wall."""
    p = Part('haul_rails')
    foot, top = Vector((0, -13, 0)), Vector((0, -24, UPPER))
    slope = framed(top - foot, (top - foot).cross(-X).normalized(), (foot + top) / 2)
    long = (top - foot).length
    for x in RAILS:
        p.box((long, 0.09, 0.03), (0, 0, 0.016), 'steel_dark', 0.004, Matrix.Translation((x, 0, 0)) @ slope, skip='-z')
        p.box((5.9, 0.09, 0.03), (0, 0, 0.0), 'steel_dark', 0.004, framed(-Y, Z, Vector((x, -26.95, UPPER + 0.006))), skip='-z')
        p.box((1.0, 0.09, 0.03), (0, 0, 0.0), 'steel_dark', 0.004, framed(-Y, Z, Vector((x, -12.5, 0.006))), skip='-z')
    middle_ = sum(RAILS) / 2
    # Rollers keep the rope off the stone.
    q = Matrix.Translation((middle_, 0, 0)) @ slope
    n = 6
    for i in range(n):
        at = -long / 2 + long * (i + 0.5) / n
        p.box((0.34, 0.46, 0.028), (at, 0, 0.012), 'iron_green', 0.004, q, skip='-z')
        p.box((0.2, 0.3, 0.004), (at, 0, 0.026), 'enamel_dark', 0, q, skip='-z')
        p.tube([q @ Vector((at, -0.13, 0.008)), q @ Vector((at, 0.13, 0.008))], 0.022, 'brass_brushed', 8)
    p.tube([q @ Vector((-long / 2, 0, 0.026)), q @ Vector((long / 2, 0, 0.026))], 0.009, 'steel_dark', 5)
    # The cart turns on a plate before the ramp.
    c = Matrix.Translation((middle_, -11.2, 0))
    p.lathe([(0.98, -0.01), (0.98, 0.011), (0.96, 0.017), (0.86, 0.017), (0.84, 0.012)], c, 'iron_green', 40, exact=True)
    p.lathe([(0.84, 0.012), (0, 0.012)], c, 'iron_bone', 40, exact=True)
    p.lathe([(0.82, 0.012), (0.82, 0.018), (0.78, 0.018), (0.78, 0.012)], c, 'brass_brushed', 40, exact=True)
    for x in RAILS:
        w = 2 * math.sqrt(0.76 ** 2 - (x - middle_) ** 2)
        p.box((0.09, w, 0.012), (x, -11.2, 0.016), 'steel_dark', 0.003, skip='-z')
    for i in range(12):
        stud(p, compass(i * 30, 0.91, 0.017, Vector((middle_, -11.2, 0))), Z, 0.034, 'iron_green')
    # The doors of the winch.
    m = facing((middle_, -30.0, UPPER + 1.06), Y)
    p.box((2.0, 2.06, 0.03), (0, 0, -0.004), 'iron_bone', 0.004, m, skip='-z')
    clad(p, m @ move(0, 0, 0.009), 2.04, 2.1, 'iron_green', 0.14, 0.008, (2, 1), 0.22, 0.034)
    p.lathe([(0.34, 0.0), (0.34, 0.024), (0.3, 0.029), (0.27, 0.024), (0.12, 0.024), (0.09, 0.029), (0, 0.03)], m @ move(0, 0.1, 0), 'brass_brushed', 28, exact=True)
    p.object()['light'] = 'probe'


def gate():
    """A shaft hangs from the gallery over the west opening of the Ring. Its wheel worked the shutters there."""
    p = Part('gate_shaft', 1)
    m, half = side(4, 7.5)
    out, high = 0.62, 7.72
    c = m @ Vector((0, high, out))
    d = m.to_3x3() @ X
    f = framed(d, Z, c)
    p.frame = f
    shaft(p, 5.4, 0.055)
    for x in (-2.35, 0.0, 2.35):
        # The bearing hangs head down from an iron strap.
        p.frame = f @ move(x, 0, 0) @ turn('X', 180)
        bearing(p, 0.055)
        p.frame = f
        for s in (-1, 1):
            p.box((0.1, 0.03, 0.34), (x, s * 0.2, 0.33), 'iron_green', 0.004, skip='-z +z')
    p.frame = f @ move(1.15, 0, 0)
    coupling(p, 0.05)
    p.frame = f @ move(-2.0, 0, 0)
    gear(p, 0.42, 30, 0.1, 'iron_green', 5)
    p.frame = f @ move(-2.0, -0.05, 0)
    # The rod that went down to the wheels of the shutters runs on the wall.
    p.frame = Matrix.Identity(4)
    box = m @ move(-2.0, 0, 0)
    p.box((0.34, 0.5, 0.3), (0, high - 0.02, 0.15), 'iron_green', 0.016, box, skip='-z')
    p.lathe([(0.055, 0), (0.12, 0.0), (0.12, 0.05), (0.055, 0.06)], box @ move(0, high, 0.3), 'brass_brushed', 14)
    p.object()['light'] = 'probe'


def quadrant(at, n, size):
    """A half ring of iron with brass marks, let into the wall. Its hand moves, see below."""
    p = Part('quadrant')
    m = facing(at, n) @ Matrix.Diagonal(Vector((size, size, 1, 1)))
    r0, r1, k = 0.98, 1.2, 36
    bow = lambda r, a: (r * math.cos(math.radians(a)), r * math.sin(math.radians(a)))
    # A plate of painted iron behind the hand, so that no joint of the wall looks like a second one. It lies before the panels of a dado.
    p.slab([(r0 + 0.02, -0.03), *[bow(r0 + 0.02, 180 * i / k) for i in range(k + 1)], (-r0 - 0.02, -0.03)], 0.02, m @ move(0, 0, 0.0102), 'iron_bone', 0.002, back=False)
    p.slab([bow(r1, 180 * i / k) for i in range(k + 1)] + [bow(r0, 180 - 180 * i / k) for i in range(k + 1)], 0.03, m @ move(0, 0, 0.007), 'iron_green', 0.004, back=False)
    p.box((2 * r1 + 0.16, 0.12, 0.03), (0, -0.05, 0.004), 'iron_green', 0.004, m, skip='-z')
    for i in range(37):
        a = i * 5
        long, wide = (0.13, 0.016) if a % 15 == 0 else (0.07, 0.009)
        p.box((long, wide, 0.005), (r1 - 0.03 - long / 2, 0, 0.0235), 'brass_brushed', 0, m @ turn('Z', a), skip='-z')
    for i in range(9):
        if i != 4:
            stud(p, m @ Vector((-1.12 + 2.24 * i / 8, -0.05, 0.018)), n, 0.03, 'iron_green')
    p.object()['light'] = 'probe'


def hand():
    """It says how long the light still stays: at the right end when it has just come, at the left one when it leaves. It looks south in the game."""
    p = Part('gauge_hand')
    m = facing((0, 0, 0), -Y)
    p.lathe([(0.2, 0), (0.2, 0.018), (0.17, 0.026), (0.07, 0.026), (0.05, 0.03), (0, 0.03)], m, 'brass_brushed', 24, exact=True)
    p.slab([(0.16, -0.032), (0.95, -0.012), (1.09, 0.0), (0.95, 0.012), (0.16, 0.032)], 0.012, m @ move(0, 0, 0.021), 'brass_brushed', 0.002, back=False)
    # A short tail with a small sun on it.
    p.slab([(-0.46, -0.016), (-0.16, -0.026), (-0.16, 0.026), (-0.46, 0.016)], 0.012, m @ move(0, 0, 0.019), 'brass_brushed', 0.002, back=False)
    p.lathe([(0.09, 0.0), (0.09, 0.02), (0.07, 0.026), (0, 0.027)], m @ move(-0.52, 0, 0), 'brass_brushed', 16, exact=True)
    moves(p, 'gauge_hand', (0, 0, 0))


def moves(p, name, at):
    ob = p.object()
    ob.name, ob.location = name, at
    ob['moves'], ob['light'] = 1, 'gone'


def sight():
    """An arm on a rail around the neck of the tower. It points at the station of the light, or already at the next one. scenery.ts moves it."""
    p = Part('sight_rail')
    p.frame = Matrix.Translation(TOWER)
    p.lathe([(8.35, 16.2), (8.55, 16.2), (8.55, 16.4), (8.35, 16.4), (8.35, 16.2)], None, 'iron_green', 64, exact=True)
    p.lathe([(8.551, 16.25), (8.575, 16.26), (8.575, 16.34), (8.551, 16.35)], None, 'brass_brushed', 64, exact=True)
    for i in range(72):
        if i % 3:
            continue
        p.box((0.03, 0.05, 0.2), (8.57, 0, 16.3), 'steel_dark', 0, turn('Z', i * 5 + 2.5), skip='-x')
    for k in range(8):
        f = turn('Z', -(k * 45 + 22.5))
        # Out from the ribs, and a stay below.
        p.box((1.0, 0.2, 0.16), (7.98, 0, 16.12), 'iron_green', 0.012, f, skip='-x')
        p.tube([f @ Vector((8.4, 0, 16.06)), f @ Vector((7.75, 0, 15.1))], 0.05, 'iron_green', 8)
        p.box((0.06, 0.3, 0.5), (7.84, 0, 15.15), 'iron_green', 0.01, f @ Matrix.Rotation(math.radians(-10), 4, 'Y'))
    p.object()['light'] = 'probe'

    # The carriage in front, its weight behind, and the hoop that joins them.
    p = Part('hand')
    low = 16.3 - SIGHT
    p.lathe([(8.39, low + 0.1), (8.51, low + 0.1), (8.51, low + 0.17), (8.39, low + 0.17)], None, 'steel_dark', 64, exact=True)
    for s in (-1, 1):
        p.slab([(8.3, low - 0.2), (8.78, low - 0.2), (8.98, -0.12), (8.98, 0.12), (8.72, 0.12), (8.3, low + 0.24)], 0.05, move(0, s * 0.36, 0) @ turn('X', 90), 'iron_red', 0.01)
        p.lathe([(0, -0.05), (0.12, -0.05), (0.12, 0.05), (0, 0.05)], move(8.68, s * 0.24, low), 'steel_dark', 14)
        p.lathe([(0, 0), (0.1, 0), (0.1, 0.03), (0.06, 0.05), (0, 0.05)], facing((8.85, s * 0.385, 0), (0, s, 0)), 'brass_brushed', 14)
    p.tube([(8.85, -0.38, 0), (8.85, 0.38, 0)], 0.045, 'steel_dark', 10)
    p.box((0.5, 0.72, 0.05), (8.52, 0, low + 0.24), 'iron_red', 0.01)
    p.box((0.56, 1.3, 0.62), (-8.5, 0, low + 0.06), 'steel_dark', 0.05)
    p.box((0.6, 0.12, 0.66), (-8.5, 0, low + 0.06), 'brass_brushed', 0.02)
    moves(p, 'hand', TOWER + Z * SIGHT)
    # The arm: two bars that meet, a ring to look through with the sun of the builders, and a short tail that balances it. It lies along x.
    p = Part('sight')
    ring_, long = 0.62, 3.3
    for s in (-1, 1):
        p.tube([(-0.75, s * 0.12, 0), (0, s * 0.25, 0), (long, s * 0.1, 0)], 0.042, 'brass_brushed', 8, caps=True)
    for i in range(6):
        x0, x1 = long * i / 6, long * (i + 1) / 6
        w = lambda x: 0.25 - 0.15 * x / long
        p.tube([(x0, w(x0), 0), (x1, -w(x1), 0)] if i % 2 else [(x0, -w(x0), 0), (x1, w(x1), 0)], 0.018, 'iron_green', 5, caps=False)
    p.box((0.34, 0.42, 0.34), (-0.8, 0, 0), 'steel_dark', 0.03)
    # The ring stands across the arm, so one looks along the arm through it.
    f = facing((long, 0, 0), X)
    p.lathe([(ring_ - 0.05, -0.05), (ring_ + 0.05, -0.05), (ring_ + 0.05, 0.05), (ring_ - 0.05, 0.05), (ring_ - 0.05, -0.05)], f, 'brass_brushed', 40, exact=True)
    for i in range(12):
        r = ring_ + (0.34 if i % 2 == 0 else 0.2)
        p.slab([(ring_ + 0.03, -0.055), (r, -0.006), (r, 0.006), (ring_ + 0.03, 0.055)], 0.03, f @ turn('Z', i * 30), 'brass_brushed', 0.004)
    for t in (0, 90):
        p.box((2 * ring_ - 0.06, 0.03, 0.03), (0, 0, 0), 'steel_dark', 0, f @ turn('Z', t + 45), skip='-x +x')
    p.lathe([(0.1, -0.02), (0.1, 0.02), (0.06, 0.03), (0, 0.03)], f, 'brass_brushed', 16)
    moves(p, 'sight', (0, 0, 0))
