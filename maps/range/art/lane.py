"""The floor, the samples of every material with their signs, the marks, the rails of the targets, and the shaft with its wheel."""
from works import *
from machines import valve_wheel

OF = {'concrete': 'concrete_sample', 'stone': 'limestone_block', 'tile': 'tile_cream', 'iron': 'iron_hull', 'grate': 'grating', 'wood': 'timber', 'sand': 'sand', 'rubber': 'rubber_stud', 'glass': 'vault_light'}
EDGE = WEST + DEEP


def build():
    floor()
    samples()
    paint()
    drive()
    wheel()


def near(at, n):
    """Dust lies along the walls and below the crates."""
    d = min(at.x - WEST, EAST - at.x, at.y - SOUTH, NORTH - at.y)
    return 0, 0.1 + 0.5 * max(0, 1 - d / 1.2), 0


def floor():
    place.skin('floor', place.faces('floor', keep=lambda s, n, at: n.z > 0.5), 'concrete_cast', see=near, step=1.0)


def samples():
    for i, kind in enumerate(SAMPLES):
        y0 = FIRST - WIDE / 2 - 0.0 + i * WIDE
        faces = place.faces(f'sample/{kind} floor$', keep=lambda s, n, at: n.z > 0.5) + place.faces(f'sample/{kind} wall$')
        if kind == 'grate':
            bars(y0)
            place.skin('grate_bed', faces, 'sign_dark', lift=-0.05)
        else:
            place.skin('sample_' + kind, faces, OF[kind], see=lambda at, n: (0, 0.3 * max(0, 1 - at.z / 0.4) if abs(n.z) < 0.5 else 0.08, 0))
    p = Part('sample_frames')
    for i in range(len(SAMPLES) + 1):
        y = FIRST - WIDE / 2 + i * WIDE
        # A strip in the floor and one on the wall, so each field ends where its sound does.
        p.box((DEEP - 0.3, 0.07, 0.03), ((WEST + 0.3 + EDGE) / 2, y, -0.005), 'steel_dark', 0.004, skip='-z')
        p.box((0.03, 0.09, HIGH), (WEST + 0.3, y, HIGH / 2), 'steel_dark', 0.004, skip='-x -z')
    for a, b in ((FIRST - WIDE / 2, FIRST - WIDE / 2 + 9 * WIDE),):
        p.box((0.07, b - a, 0.03), (EDGE, (a + b) / 2, -0.005), 'steel_dark', 0.004, skip='-z')
        p.box((0.34, b - a, 0.05), (WEST + 0.155, (a + b) / 2, HIGH), 'steel_dark', 0.006, skip='-x')
    p.object()
    p = Part('sample_signs')
    for i, kind in enumerate(SAMPLES):
        m = facing((WEST, FIRST + i * WIDE, 3.62), X)
        glyph(p, sign_plate(p, m, 0.9, 0.9), kind)
    p.object()


def bars(y0):
    for i in range(2):
        kit.place('grating_1x2', (WEST + 0.3 + 0.625 + 1.25 * i, y0 + WIDE / 2, 0), 0, scale=(1.25, WIDE / 2, 1))
    m = facing((WEST + 0.3, y0 + WIDE / 2, HIGH / 2), X)
    for j in range(3):
        for s in (-1, 1):
            ob = kit.place('grating_1x1', (0, 0, 0), 0)
            ob.scale = (WIDE / 2, 1, 1)
            ob.matrix_world = m @ move(s * WIDE / 4, j - 1, 0) @ Matrix.Diagonal((WIDE / 2, 1, 1, 1))


def paint():
    p = Part('marks')
    for far, w in ((0, 0.2), *((n, 0.1) for n in MARKS)):
        y = LINE + far
        p.box((SHAFT_X - 0.8 - EDGE, w, 0.012), ((SHAFT_X - 0.8 + EDGE) / 2, y, -0.003), 'chalk', 0, skip='-z')
    p.object()['light'] = 'map'
    p = Part('rails')
    i = 0
    while f'way/{i}/from' in place.level['marks']:
        a, b = mark(f'way/{i}/from'), mark(f'way/{i}/to')
        d = (b - a).normalized()
        side = Z.cross(d).normalized()
        up = d.cross(side)
        m = Matrix((d, side, up)).transposed().to_4x4()
        m.translation = (a + b) / 2
        long = (b - a).length + 0.5
        if abs(d.y) < 0.1:
            # This one runs along a mark, which shows on both sides of it.
            p.box((long + 0.2, 0.42, 0.012), (0, 0, -0.0035), 'chalk', 0, m, skip='-z')
        # Two flat rails and a dark slot between them, as if the targets once ran on wheels.
        p.box((long, 0.16, 0.012), (0, 0, 0.0), 'sign_dark', 0, m, skip='-z')
        for s in (-1, 1):
            p.box((long, 0.05, 0.02), (0, s * 0.085, 0.0), 'steel_dark', 0.003, m, skip='-z')
        for e in (-1, 1):
            p.box((0.1, 0.34, 0.024), (e * long / 2, 0, 0.0), 'steel_dark', 0.004, m, skip='-z')
        i += 1
    p.object()


def drive():
    place.skin('pier', place.faces('wheel/pier'), STONE, cuts=(0.3, 2.2), see=grime(0, 2.5, 0.6, 0.3))
    place.faces('shaft/post', 'shaft/plate')
    p = Part('posts')
    for k, far in enumerate(MARKS):
        y, low = LINE + far + 1.0, 2.5 if k == 0 else 0.0
        top = SHAFT_Z - 0.2
        p.box((0.3, 0.3, top - low), (SHAFT_X, y, (top + low) / 2), IRON, 0.012, skip='-z')
        for z in (low + 0.03, top - 0.05):
            p.box((0.36, 0.36, 0.06), (SHAFT_X, y, z), IRON, 0.008)
        for z in (low + 0.22, top - 0.24):
            for x in (-0.09, 0.09):
                p.bolt((SHAFT_X + x, y - 0.15, z), -Y, 0.022, washer=False)
        w, h, z = PLATE
        m = facing((SHAFT_X, LINE + far + 0.82, z), -Y)
        p.box((w, h, 0.06), (0, 0, 0), 'sign_dark', 0.006, m)
        front = m @ move(0, 0, 0.03)
        for a, b in (((-1, 1), (1, 1)), ((1, 1), (1, -1)), ((1, -1), (-1, -1)), ((-1, -1), (-1, 1))):
            stroke(p, front, (a[0] * (w / 2 - 0.07), a[1] * (h / 2 - 0.07)), (b[0] * (w / 2 - 0.07), b[1] * (h / 2 - 0.07)), 0.022)
        number(p, front, str(far))
        kit.place('bearing', (SHAFT_X, y, SHAFT_Z), 90, scale=(1.5, 1.1, 1.1))
    # The housing that takes the turn of the wheel up to the shaft.
    p.box((0.9, 0.5, 0.16), (SHAFT_X, -12.15, 2.57), IRON, 0.02)
    # Where the shaft leaves the yard for the hammer behind the wall.
    m = facing((SHAFT_X, NORTH, SHAFT_Z), -Y)
    p.lathe([(0.14, 0.0), (0.42, 0.0), (0.42, 0.03), (0.40, 0.045), (0.24, 0.05), (0.2, 0.12), (0.14, 0.12)], m, IRON, 32)
    for i in range(8):
        a = math.pi * i / 4
        p.bolt(m @ Vector((0.33 * math.cos(a), 0.33 * math.sin(a), 0.045)), -Y, 0.03)
    p.object()
    p = Part('shaft')
    a, b = -12.5, NORTH - 0.02
    p.tube([(0, a, 0), (0, b, 0)], 0.085, 'steel_dark', 20)
    for far in MARKS:
        y = LINE + far + 1.0
        for s in (-1, 1):
            p.lathe([(0.085, -0.05), (0.2, -0.05), (0.21, -0.04), (0.21, 0.04), (0.2, 0.05), (0.085, 0.05)], facing((0, y + s * 0.42, 0), Y), IRON, 24)
            # One head stands out on each collar, so that one sees it turn from the line.
            p.box((0.1, 0.1, 0.12), (0, y + s * 0.42, 0.24), 'chalk', 0.008)
    # Keys along the shaft catch the light in turn.
    for y in range(-10, 24, 3):
        p.box((0.05, 1.1, 0.05), (0, y, 0.095), 'steel_galvanised', 0.006)
    moving(p, 'shaft').location = (SHAFT_X, 0, SHAFT_Z)


def wheel():
    at = mark('wheel')
    p = Part('spindle')
    p.lathe([(0.3, 0), (0.3, 0.04), (0.28, 0.06), (0.16, 0.07), (0.12, 0.14), (0.12, 0.3)], facing((at.x, -12.6, at.z), -Y), IRON, 28)
    for i in range(6):
        a = math.pi * i / 3
        p.bolt((at.x + 0.23 * math.cos(a), -12.66, at.z + 0.23 * math.sin(a)), -Y, 0.026)
    p.object()
    p = Part('wheel')
    p.frame = turn('Z', 180)
    valve_wheel(p, 0.75, 'iron_red')
    ob = moving(p, 'wheel')
    ob.location = at
    ob.data.materials[list(ob.data.materials.keys()).index('iron_red')] = plain('wheel', '#ffd02e', 0.5)
