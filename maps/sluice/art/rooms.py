"""Behind the walls and beyond them: the base with its tide clock, the machine gallery with the dynamos, the duct with the main,
the gate of the culvert, the doors on the quay, and the storm gate that stands over each side.
What a runner can touch stands out three centimetres at most, because the collision there is a flat wall."""
import math
from works import *
from hall import dado, moving
from lib import light

BASE = (40.6, 46.0, -14.0, 18.0)                                       # x0, x1, y0, y1 inside
CLOCK = (46.0, 2.0, 6.42, 1.78)                                        # x, y, z, radius


def tiles(h):
    return ('tile_cream', 'tile_sea') if h.ember else ('tile_sea', 'tile_cream')


def stripe(h, p, a, b, normal, size=0.5):
    """A band of enamel in the colour of a side with its white teeth or waves. It tells whose house this is through every window."""
    a, b = Vector(a), Vector(b)
    m = facing((a + b) / 2, normal)
    p.box(((b - a).length, size * 1.1, 0.012), (0, 0, 0.006), f'enamel_{h.name}', 0.003, m, skip='-z')
    for s in (-1, 1):
        p.box(((b - a).length, 0.04, 0.022), (0, s * size * 0.57, 0.011), 'iron_green', 0.004, m, skip='-z')
    teeth(h, p, m @ move(0, 0, 0.0135), (b - a).length - 0.1, size * 0.94)


def base():
    x0, x1, y0, y1 = BASE
    for h in HALVES:
        p = h.part('base_dado')
        t = tiles(h)
        for a, b in ((y0, -3.42), (5.02, y1)):
            dado(p, (x1, a, 0), (x1, b, 0), -X, *t)
        for a, b in ((y0, -9), (-5, 3), (7, 13.2)):
            dado(p, (x0, a, 0), (x0, b, 0), X, *t)
        dado(p, (x0, y1, 0), (x1, y1, 0), -Y, *t)
        for a, b in ((x0, 41.5), (45, x1)):
            dado(p, (a, y0, 0), (b, y0, 0), Y, *t)
        p.object()
        p = h.part('base_trim')
        for a, b in ((y0 + 0.05, -0.12), (4.2, y1 - 0.05)):
            stripe(h, p, (x1, a, 7.0), (x1, b, 7.0), -X)
        stripe(h, p, (x1, y0 + 0.05, 2.35), (x1, -3.6, 2.35), -X, 0.4)
        stripe(h, p, (x1, 5.2, 2.35), (x1, y1 - 0.05, 2.35), -X, 0.4)
        # Joists below the upper floor and below the roof.
        for y in [y0 + 1 + 2 * i for i in range(16)]:
            p.box((x1 - x0 if y < -1 or y > 5 else 2.3, 0.09, 0.22), ((x0 + x1) / 2 if y < -1 or y > 5 else 41.75, y, 3.99), 'iron_green', 0.006, skip='-x +x +z')
            if y < 13:
                p.box((x1 - x0, 0.09, 0.22), ((x0 + x1) / 2, y, 8.59), 'iron_green', 0.006, skip='-x +x +z')
        # The edge of the opening over the stair.
        for a, b, n in (((42.9, -1, 0), (42.9, 5, 0), X), ((42.9, -1, 0), (46, -1, 0), Y), ((42.9, 5, 0), (46, 5, 0), -Y)):
            a, b = Vector(a), Vector(b)
            m = facing((a + b) / 2 + Z * 4.3, n)
            length = (b - a).length
            p.box((length, 0.38, 0.014), (0, 0, 0.007), 'iron_green', 0.003, m, skip='-z')
            for z in (-0.17, 0.17):
                p.box((length, 0.05, 0.026), (0, z, 0.013), 'iron_green', 0.005, m, skip='-z')
            for i in range(round(length / 0.3)):
                p.rivet(m @ Vector((-length / 2 + 0.15 + 0.3 * i, 0, 0.014)), n, 0.04)
        p.object()
        for i in range(2):
            h.put('pipe_main_4m', (45.62, -12 + 4 * i, 3.45), 90, lod=1)
            h.put('pipe_small_4m', (45.75, -12 + 4 * i, 3.02), 90, lod=1)
            h.put('pipe_main_bracket', (45.65, -11.2 + 4 * i, 3.45), -90, lod=1)
            h.put('pipe_small_bracket', (45.78, -11.6 + 4 * i, 3.02), -90, lod=1)
        # Slabs on the upper floor, up to the edge of the stair.
        p = h.part('upper_floor')
        paving(p, (40.6, -14, 46, 18), (2, 1), HIGH, [(42.9, -1, 46, 5)], bond=True)
        tones(p.object(), lambda at: (0.2, 0))
        steps(h)
        clock(h)
        instruments(h, (x0, -1.0, 1.95), X)
        switchboard(h)
        # The door to the sea.
        p = h.part('sea_door')
        for a, b, c, d in ((41.2, 41.5, 0, 3.7), (45, 45.3, 0, 3.7), (41.5, 45, 3.4, 3.7)):
            p.box((b - a, 0.028, d - c), ((a + b) / 2, -14.614, (c + d) / 2), 'concrete_precast', 0.01, skip='+y')
        p.box((3.4, 0.01, 0.24), (43.25, -14.632, 3.55), f'enamel_{h.name}', 0.003, skip='+y')
        p.object()
        frieze(h, (41.7, -14.638, 3.55), (44.8, -14.638, 3.55), -Y, 0.22)


def steps(h):
    """Treads on the slope of the stair in the base. Their noses touch the plane that runners walk on."""
    p = h.part('base_steps')
    n = 26
    going, rise = 8.4 / n, HIGH / n
    for i in range(n):
        y = -3.4 + (i + 0.5) * going
        p.box((2.56, going + 0.02, 0.05), (44.7, y, (i + 1) * rise - 0.052), 'concrete_precast', 0.01)
        p.box((2.56, 0.045, 0.012), (44.7, y - going / 2 + 0.025, (i + 1) * rise - 0.026), 'steel_dark', 0.003, skip='-z')
    # Its side carries an iron string and the sign of the house, to be read through the doors.
    slope = math.atan2(HIGH, 8.4)
    m = move(43.4, 0.8, HIGH / 2) @ turn('X', math.degrees(slope))
    p.box((0.024, 9.3, 0.36), (-0.012, 0, -0.2), 'iron_green', 0.005, m, skip='+x')
    for z in (-0.05, -0.35):
        p.box((0.03, 9.3, 0.05), (-0.015, 0, z), 'iron_green', 0.006, m, skip='+x')
    for i in range(30):
        p.rivet(m @ Vector((-0.024, -4.5 + 0.31 * i, -0.2)), -X, 0.045)
    p.box((0.02, 7.2, 0.22), (43.39, 1.4, 0.11), 'steel_dark', 0.004, skip='+x -z')
    dado(p, (43.4, 5, 0), (46, 5, 0), Y, *tiles(h))
    stripe(h, p, (43.45, 5, 2.35), (45.95, 5, 2.35), Y, 0.4)
    p.object()
    sign(h, emblem(h), on_wall(h, (43.396, 3.1, 1.32), -X), 1.9, team_paint(h))


def clock(h):
    """The tide clock: how far the own chamber has filled, on a dial two floors high. Its hand is in scenery.ts."""
    x, y, z, r = CLOCK
    m = facing((x, y, z), -X)
    p = h.part('clock')
    p.lathe([(r + 0.16, 0), (r + 0.16, 0.016), (r + 0.12, 0.028), (r + 0.03, 0.028), (r + 0.01, 0.010)], m, 'brass_brushed', 72)
    p.lathe([(r + 0.012, 0.008), (0.0, 0.008)], m, 'dial', 72)
    for i in range(32):
        a = 2 * math.pi * i / 32
        p.rivet(m @ Vector(((r + 0.08) * math.cos(a), (r + 0.08) * math.sin(a), 0.027)), -X, 0.05, 'brass_brushed')
    # From empty at the lower left, over the top, to the red line at the lower right.
    for i in range(33):
        a = math.radians(225 - 270 * i / 32)
        long = i % 4 == 0
        q = m @ turn('Z', math.degrees(a))
        size = 0.30 if long else 0.15
        p.box((size, 0.055 if long else 0.028, 0.003), (r - 0.07 - size / 2, 0, 0.0095), 'enamel_black' if i < 28 else 'red_line', 0, q, skip='-z')
    arc = [math.radians(225 - 270 * k / 32) for k in (28, 29, 30, 31, 32)]
    p.slab([((r - 0.45) * math.cos(a), (r - 0.45) * math.sin(a)) for a in arc] + [((r - 0.55) * math.cos(a), (r - 0.55) * math.sin(a)) for a in arc[::-1]], 0.003, m @ move(0, 0, 0.0095), 'red_line', 0, back=False)
    p.object()
    sign(h, emblem(h), h.m @ facing((x - 0.0095, y, z - 0.72), -X), 0.7, team_paint(h))
    p = Part(f'{h.name}_hand')
    p.slab([(-0.42, -0.055), (0.2, -0.05), (r - 0.36, -0.018), (r - 0.24, 0), (r - 0.36, 0.018), (0.2, 0.05), (-0.42, 0.055), (-0.55, 0)], 0.007, move(0, 0, 0.021), 'enamel_black', 0.002)
    p.lathe([(0.12, 0.012), (0.12, 0.027), (0.10, 0.030), (0, 0.030)], None, 'enamel_black', 28)
    ob = p.object()
    ob.matrix_world = h.m @ m
    moving(ob, f'{h.name}_hand')


def instruments(h, at, normal, dials=4, width=3.0):
    """A flat board with dials and handles."""
    p = h.part('instruments')
    m = facing(at, normal)
    p.box((width, 0.9, 0.014), (0, 0, 0.007), 'enamel_black', 0.004, m, skip='-z')
    for s in (-1, 1):
        p.box((width + 0.08, 0.05, 0.024), (0, s * 0.45, 0.012), 'brass_brushed', 0.005, m, skip='-z')
        p.box((0.05, 0.9, 0.024), (s * width / 2, 0, 0.012), 'brass_brushed', 0.005, m, skip='-z')
    for i in range(dials):
        q = m @ move((i - (dials - 1) / 2) * width / dials, 0.10, 0.014)
        p.lathe([(0.25, 0), (0.25, 0.014), (0.23, 0.019), (0.215, 0.019), (0.215, 0.003)], q, 'brass_brushed', 32)
        dial(p, q @ move(0, 0, 0.004), 0.214, (150, 118, 135, 82, 128, 104)[i])
        for k in range(3):
            p.box((0.03, 0.14, 0.014), ((k - 1) * 0.16, -0.38, 0.007), 'brass_brushed', 0.004, q)
    p.object()


def switchboard(h):
    """The main board of the upper floor. It stands behind the open window, so nobody looks past it at those who start. Outside it shows the sign of the house, inside its dials."""
    p = h.part('main_board')
    x0, x1, y, long, top = 42.3, 42.6, 10, 4.8, 3.0
    p.box((x1 - x0, long, top), ((x0 + x1) / 2, y, HIGH + top / 2), 'iron_green', 0.02, skip='-z')
    p.box((x1 - x0 + 0.05, long + 0.05, 0.14), ((x0 + x1) / 2, y, HIGH + 0.07), 'steel_dark', 0.01, skip='-z')
    p.box((x1 - x0 + 0.05, long + 0.05, 0.10), ((x0 + x1) / 2, y, HIGH + top - 0.04), 'brass_brushed', 0.012)
    for x, n in ((x0, -X), (x1, X)):
        m = facing((x, y, HIGH), n)
        for i in range(4):
            c = (i - 1.5) * long / 4
            p.box((long / 4 - 0.06, 0.95, 0.014), (c, 0.70, 0.007), 'iron_pale', 0.006, m, skip='-z')
            for k in range(6):
                p.box((long / 4 - 0.34, 0.035, 0.022), (c, 0.44 + 0.10 * k, 0.012), 'steel_dark', 0.004, m, skip='-z')
        for a in range(5):
            for b in (0.25, 1.15, 2.05, 2.8):
                if n == X and b == 2.05 and abs(a - 2) < 2:
                    continue                                                # the board with the dials is there
                p.bolt(m @ Vector(((a - 2) * long / 4 * 0.985, b, 0.0)), n, 0.03, washer=False)
    stripe(h, p, (x0, y - long / 2 + 0.06, HIGH + 2.62), (x0, y + long / 2 - 0.06, HIGH + 2.62), -X, 0.3)
    p.object()
    instruments(h, (x1, y, HIGH + 1.85), X, 6, 4.4)
    sign(h, emblem(h), on_wall(h, (x0 - 0.003, y, HIGH + 1.78), -X), 1.25, team_paint(h))


def dynamo(h, x, y, face):
    """Three metres of cast iron with a ring of copper in its face. The box around it is the one of the rules."""
    p, q = h.part('dynamo'), h.part('dynamo_bearings')
    m = move(x, y, HIGH) @ turn('Z', 0 if face < 0 else 180)                # its face looks along -y
    p.box((3.06, 1.72, 0.14), (0, 0, 0.07), 'iron_green', 0.012, m, skip='-z')
    p.box((3.09, 1.70, 1.98), (0, 0, 1.10), 'iron_green', 0.045, m, skip='-z -x +x')   # its bevel ends where the plates begin
    f = m @ facing((0, -0.85, 1.08), -Y)
    p.lathe([(1.0, 0), (1.0, 0.020), (0.97, 0.028), (0.90, 0.028), (0.88, 0.010)], f, 'iron_green', 64)
    p.lathe([(0.885, 0.006), (0, 0.006)], f, 'enamel_black', 64)
    for i in range(40):
        p.box((0.38, 0.042, 0.018), (0.66, 0, 0.012), 'copper', 0.003, f @ turn('Z', 9 * i), skip='-z -x +x')
    p.lathe([(0.45, 0.006), (0.45, 0.022), (0.42, 0.028), (0.30, 0.028), (0.28, 0.018), (0.14, 0.018), (0.13, 0.028), (0, 0.030)], f, 'brass_brushed', 48)
    for i in range(24):
        a = 2 * math.pi * i / 24
        p.bolt(f @ Vector((0.935 * math.cos(a), 0.935 * math.sin(a), 0.026)), f.to_3x3() @ Z, 0.03, washer=False)
    for s in (-1, 1):
        # Ribs beside the ring and the cooling slots of the ends.
        for k in (1.12, 1.36):
            p.box((0.07, 1.86, 0.026), (s * k, 0.02, 0.013), 'iron_green', 0.006, f, skip='-z')
        # Whoever comes down the corridor looks at its ends: a pale plate with the copper of the bearing deep in it, ring within ring.
        e = m @ facing((s * 1.5, 0, 1.10), (s, 0, 0))
        p.slab([(-0.846, -0.98), (0.846, -0.98), (0.846, 0.986), (-0.846, 0.986)], 0.02, e, 'iron_pale', 0.004, [circle(0.70, 40)], back=False)
        # The corners of the body, so that the plate sits in a frame.
        for a in (-1, 1):
            p.box((0.05, 1.97, 0.022), (a * 0.825, 0.005, 0.017), 'iron_green', 0.006, e, skip='-z')
        p.box((1.6, 0.05, 0.022), (0, 0.965, 0.017), 'iron_green', 0.006, e, skip='-z')
        q.lathe([(0.775, 0.008), (0.775, 0.022), (0.755, 0.028), (0.70, 0.028), (0.685, 0.016), (0.685, -0.13)], e, 'iron_green', 40)
        q.lathe([(0.69, -0.13), (0, -0.13)], e, 'enamel_black', 24)
        for k in range(4):
            r = 0.655 - 0.115 * k
            q.lathe([(r, -0.13), (r - 0.012, -0.040 + 0.018 * k), (r - 0.058, -0.040 + 0.018 * k), (r - 0.07, -0.13)], e, 'copper', 36)
        q.lathe([(0.20, -0.13), (0.20, 0.008), (0.17, 0.024), (0.07, 0.024), (0.06, 0.012), (0, 0.012)], e, 'brass_brushed', 24)
        for i in range(3):
            q.box((0.50, 0.075, 0.05), (0.435, 0, -0.012), 'iron_green', 0.008, e @ turn('Z', 90 + 120 * i), skip='-z -x +x')
        for i in range(12):
            a = math.pi * (i + 0.5) / 6
            p.bolt(e @ Vector((0.735 * math.cos(a), 0.735 * math.sin(a), 0.027)), e.to_3x3() @ Z, 0.028, washer=False)
        for a in (-0.7, 0.7):
            for b in (-0.84, 0.84):
                p.bolt(e @ Vector((a, b, 0.010)), e.to_3x3() @ Z, 0.034, washer=False)
        # Copper bars rise to the ceiling at its back.
        p.box((0.10, 0.02, 2.0), (s * 0.4, 0.80, 3.05), 'copper', 0.003, m, skip='-z')
    p.box((2.5, 1.2, 0.024), (0, 0, 2.096), 'steel_tread', 0.004, m, skip='-z')
    sign(h, emblem(h), h.m @ m @ facing((1.24, -0.879, 1.75), -Y), 0.24, team_paint(h))
    p.object()
    # Small rings need finer light than a wall.
    q.object()['texels'] = 40.0


def gallery():
    for h in HALVES:
        dynamo(h, 22, 17.15, -1)
        dynamo(h, 30, 14.05, 1)
        t = tiles(h)
        p = h.part('gallery_dado')
        for a, b in ((15, 20.5), (23.5, 46)):
            dado(p, (a, 18, HIGH), (b, 18, HIGH), -Y, *t)
        for a, b in ((15, 17), (20.5, 24), (36, 40.6)):
            dado(p, (a, 13.2, HIGH), (b, 13.2, HIGH), Y, *t)
        p.object()
        p = h.part('gallery_trim')
        stripe(h, p, (15.1, 18, 7.0), (40.4, 18, 7.0), -Y)
        for i in range(11):
            p.box((0.10, 4.8, 0.24), (16.2 + 2.4 * i, 15.6, 8.58), 'iron_green', 0.006, skip='-y +y +z')
        # Bars of copper on white insulators below the roof take the current away.
        for k in range(3):
            p.box((25.6, 0.02, 0.09), (27.8, 17.66 - 0.16 * k, 8.24), 'copper', 0.003, skip='-x +x')
        for i in range(9):
            for k in range(3):
                p.lathe([(0.045, 0), (0.06, 0.04), (0.04, 0.07), (0.06, 0.11), (0.04, 0.17)], move(16.6 + 2.8 * i, 17.66 - 0.16 * k, 8.29), 'enamel_white', 10)
        # The hatch over the pipes has a steel edge with stripes.
        for a, b, y, n in ((24.3, 27.7, 13.2, Y), (24.3, 27.7, 14.9, -Y)):
            p.box((b - a, 0.02, 0.34), ((a + b) / 2, y + n.y * 0.010, 4.28), 'steel_dark', 0.004, skip='-y' if n.y > 0 else '+y')
        for x, n in ((24.3, X), (27.7, -X)):
            p.box((0.02, 1.7, 0.34), (x + n.x * 0.010, 14.05, 4.28), 'steel_dark', 0.004, skip='-x' if n.x > 0 else '+x')
        p.object()
        for i in range(10):
            sign(h, 'hazard', on_wall(h, (24.47 + 0.34 * i, 14.879, 4.28), -Y), 0.33)


def main_pipe():
    """The Main: a square duct of riveted iron, as wide as a runner is tall, that one can walk along."""
    for h in HALVES:
        p = h.part('main')
        x0, x1, y0 = 15, 40.6, 16.4
        p.box((x1 - x0, 1.6, 1.6), ((x0 + x1) / 2, 17.2, 0.8), 'iron_green', 0.04, skip='-z +y')
        # Its ends show in the hall and in the base: a bolted plate in a frame.
        for x, look in ((x0, -X), (x1, X)):
            q = facing((x, 17.2, 0.8), look)
            for s in (-1, 1):
                p.box((0.15, 1.52, 0.024), (s * 0.685, 0, 0.012), 'iron_green', 0.006, q, skip='-z')
                p.box((1.22, 0.15, 0.024), (0, s * 0.685, 0.012), 'iron_green', 0.006, q, skip='-z')
                for k in range(6):
                    p.bolt(q @ Vector((s * 0.685, (k - 2.5) * 0.25, 0.024)), look, 0.03, washer=False)
                for k in range(4):
                    p.bolt(q @ Vector(((k - 1.5) * 0.30, s * 0.685, 0.024)), look, 0.03, washer=False)
            p.box((1.22, 1.22, 0.010), (0, 0, 0.005), 'iron_pale', 0.003, q, skip='-z')
        n = 10
        for i in range(n + 1):
            x = min(max(x0 + (x1 - x0) * i / n, x0 + 0.08), x1 - 0.08)
            p.box((0.16, 0.026, 1.6), (x, y0 - 0.013, 0.8), 'iron_green', 0.006, skip='-z +y')
            p.box((0.16, 1.6, 0.02), (x, 17.2, 1.61), 'iron_green', 0.006, skip='-z')
            for k in range(7):
                for e in (-0.045, 0.045):
                    p.bolt((x + e, y0 - 0.026, 0.16 + 0.215 * k), -Y, 0.026, washer=False)
        for i in range(n):
            x = x0 + (x1 - x0) * (i + 0.5) / n
            p.box((2.3, 1.0, 0.012), (x, 17.15, 1.604), 'steel_tread', 0.003, skip='-z')
            if i % 3 == 1:
                # Lids for the men who cleaned it.
                m = facing((x, y0, 0.8), -Y)
                p.lathe([(0.50, 0), (0.50, 0.018), (0.47, 0.026), (0.16, 0.026), (0.14, 0.014), (0, 0.014)], m, 'iron_red', 40)
                for k in range(12):
                    a = math.pi * k / 6
                    p.bolt(m @ Vector((0.43 * math.cos(a), 0.43 * math.sin(a), 0.024)), -Y, 0.03, washer=False)
            else:
                for z in (0.42, 1.18):
                    p.box((2.36, 0.020, 0.05), (x, y0 - 0.010, z), 'brass_brushed', 0.004, skip='+y')
            # Between the dark flanges the plates have the lighter enamel, so that nobody is lost before them.
            p.box((2.36, 0.008, 1.40), (x, y0 - 0.004, 0.80), 'iron_pale', 0.003, skip='+y')
        # Two smaller ones cross the duct at the height of a chest.
        for a, b, c, d in ((24, 25.2, 13.2, 16.4), (28, 29.2, 14.8, 16.4)):
            p.box((b - a, d - c, 1.05), ((a + b) / 2, (c + d) / 2, 1.675), 'iron_green', 0.03, skip='-y +y')
            for y in (c + 0.08, d - 0.08):
                p.box((b - a + 0.05, 0.14, 1.10), ((a + b) / 2, y, 1.675), 'iron_green', 0.01)
            # A bolted plate on each side for whoever has to look inside, with the sign of the house.
            middle, wide = (c + d) / 2, d - c - 0.62
            for x, look in ((a, -X), (b, X)):
                q = facing((x, middle, 1.675), look)
                p.box((wide, 0.80, 0.018), (0, 0, 0.009), 'iron_pale', 0.006, q, skip='-z')
                k = round(wide / 0.24)
                for i in range(k + 1):
                    for z in (-0.35, 0.35):
                        p.bolt(q @ Vector(((i / k - 0.5) * (wide - 0.10), z, 0.018)), look, 0.03, washer=False)
                for i in (-1, 1):
                    p.bolt(q @ Vector((i * (wide - 0.10) / 2, 0, 0.018)), look, 0.03, washer=False)
            # It hangs from the ceiling beside the hatch: angle irons below it, on rods with nuts. The wall carries the other end.
            for y in (15.1, 16.1):
                p.box((b - a + 0.16, 0.07, 0.028), ((a + b) / 2, y, 1.137), 'steel_dark', 0.005)
                for x in (a - 0.045, b + 0.045):
                    p.tube([(x, y, 1.10), (x, y, 4.1)], 0.014, 'steel_dark', 8, caps=False)
                    p.box((0.05, 0.05, 0.024), (x, y, 1.111), 'steel_dark', 0.004)
                    p.box((0.05, 0.05, 0.024), (x, y, 1.163), 'steel_dark', 0.004)
                    p.box((0.12, 0.12, 0.016), (x, y, 4.092), 'iron_green', 0.004)
        p.object()
        for x, look in ((x0 - 0.011, -X), (x1 + 0.011, X)):
            sign(h, emblem(h), on_wall(h, (x, 17.2, 0.8), look), 0.80, team_paint(h))
        for a, b, c, d in ((24, 25.2, 13.2, 16.4), (28, 29.2, 14.8, 16.4)):
            for x, look in ((a - 0.019, -X), (b + 0.019, X)):
                sign(h, emblem(h), on_wall(h, (x, (c + d) / 2, 1.675), look), 0.80, team_paint(h))
        for i in (0, 3, 6, 9):
            x = x0 + (x1 - x0) * (i + 0.5) / n
            sign(h, 'arrow', on_wall(h, (x, y0 - 0.004, 0.8), -Y, 90 if h.ember else -90), 0.55, team_paint(h))
        t = tiles(h)
        p = h.part('duct_dado')
        for a, b in ((15, 18.5), (22, 31), (34.5, 40.6)):
            dado(p, (a, 13.2, 0), (b, 13.2, 0), Y, *t)
        for i in range(13):
            p.box((0.09, 4.8, 0.2), (15.8 + 2.0 * i if abs(15.8 + 2.0 * i - 26) > 1.75 else 24.2, 15.6, 4.0), 'iron_green', 0.006, skip='-y +y +z')
        p.object()
        grounded(h, [(15.2, 16.4), (40.4, 16.4)], 0.6, False)


def culvert_gate():
    """The Gate: a striped blade that waits in the roof of the tunnel, and the grooves it would run down in."""
    for h in HALVES:
        p = h.part('blade')
        m = facing((19, -4, -0.62), X)
        p.box((4.98, 1.10, 0.022), (0, 0, 0.011), 'steel_dark', 0.004, m, skip='-z')
        p.box((4.98, 0.10, 0.03), (0, 0.502, 0.015), 'iron_green', 0.006, m, skip='-z')
        p.box((4.98, 0.08, 0.03), (0, -0.52, 0.015), 'steel_dark', 0.006, m, skip='-z')
        for i in range(21):
            p.bolt(m @ Vector((-2.4 + 0.24 * i, 0.5, 0.029)), X, 0.034, washer=False)
        for x in (18.1, 12.6):
            p.box((0.36, 4.98, 0.028), (x, -4, -1.214), 'steel_dark', 0.006, skip='+z')
            for y, n in ((-6.5, Y), (-1.5, -Y)):
                q = facing((x, y, -2.65), n)
                for s in (-1, 1):
                    p.box((0.09, 2.9, 0.028), (s * 0.21, 0, 0.014), 'iron_green', 0.006, q, skip='-z')
                p.box((0.32, 2.9, 0.006), (0, 0, 0.003), 'steel_dark', 0, q, skip='-z')
        p.object()
        for i in range(5):
            sign(h, 'hazard', on_wall(h, (19.0225, -6.0 + 1.0 * i, -0.63), X), 1.0)


def quay():
    for h in HALVES:
        p = h.part('hut')
        # An iron door in the hut of the beacon, slits with bars, rungs up to the lamp.
        m = facing((30.5, -15.9, 1.08), -X)
        p.box((1.32, 2.28, 0.016), (0, 0.02, 0.008), 'iron_green', 0.004, m, skip='-z')
        p.box((1.10, 2.08, 0.026), (0, -0.03, 0.013), 'iron_red', 0.006, m, skip='-z')
        for z in (-0.65, 0.62):
            p.box((0.8, 0.10, 0.030), (-0.14, z, 0.015), 'steel_dark', 0.006, m, skip='-z')
        p.lathe([(0.09, 0.026), (0.09, 0.030), (0, 0.030)], m @ move(0.4, -0.05, 0), 'brass_brushed', 20)
        for at, n in (((34, -16.6, 1.9), X), ((32.2, -18.2, 1.9), -Y)):
            q = facing(at, n)
            p.box((0.9, 1.1, 0.018), (0, 0, 0.009), 'concrete_precast', 0.006, q, skip='-z')
            p.box((0.66, 0.86, 0.004), (0, 0, 0.018), 'enamel_black', 0, q, skip='-z')
            for i in range(4):
                p.box((0.035, 0.86, 0.012), (-0.21 + 0.14 * i, 0, 0.024), 'steel_dark', 0.003, q, skip='-z')
        # The sign of the house around each barred window tells from the sea which half this is.
        for at, n in (((34.001, -16.6, 1.9), X), ((32.2, -18.201, 1.9), -Y)):
            sign(h, emblem(h), on_wall(h, at, n), 2.55 if h.ember else 3.0, team_paint(h))
        p.box((3.58, 4.78, 0.10), (32.25, -15.85, 3.21), 'concrete_precast', 0.02, skip='-z')
        for i in range(24):
            a = math.radians(-40)
            q = facing((32.6 + 0.985 * math.cos(a), -16.8 + 0.985 * math.sin(a), 3.6 + 0.26 * i), (math.cos(a), math.sin(a), 0))
            p.box((0.42, 0.028, 0.028), (0, 0, 0.016), 'steel_dark', 0.006, q)
        p.object()
        # Rings in the outer wall, where ships lay.
        p = h.part('moorings')
        for x in (20.5, 28, 31.5, 41, 44.5):
            q = facing((x, -21.5, -0.75), -Y)
            p.lathe([(0.16, 0), (0.16, 0.02), (0.13, 0.03), (0, 0.03)], q, 'iron_green', 20)
            p.tube([q @ Vector((0.2 * math.cos(a), 0.2 * math.sin(a) - 0.16, 0.05)) for a in (2 * math.pi * i / 20 for i in range(20))], 0.03, 'steel_dark', 8, closed=True)
        p.object()


# Lower edge and height of the leaf in its place, radius and height of the wheels that carry it. gate.ts has the same numbers.
STORM, WINCH = (15, 25), (3.5, 52.4)


def _winch(p):
    p.lathe([(3.1, -0.8), (3.9, -0.8), (3.9, 0.8), (3.1, 0.8), (3.1, -0.8)], None, 'iron_red', 40)
    for k in range(6):
        p.box((6.6, 0.45, 0.6), (0, 0, 0), 'iron_red', 0, turn('Z', 30 * k))


def storm_gate():
    """What towers over each side: the gate that keeps the winter sea out, drawn up between two towers. Nobody reaches it, everybody sees it."""
    winch = share('sluice_winch', _winch, 1)
    for h in HALVES:
        x, span, top = 96, 17, 47
        p = h.part('storm_towers', 1)
        for s in (-1, 1):
            p.box((11, 10, top + 9), (x, s * (span + 5), (top - 9) / 2), 'concrete_board_weathered', 0.4, skip='-z', taper=(0.8, 0.86))
            p.box((13, 12, 3), (x, s * (span + 5), -3.5), 'concrete_board_weathered', 0.3, skip='-z')
            p.box((11, 10.2, 1.2), (x, s * (span + 4.7), top + 0.5), 'concrete_board_weathered', 0.2)
            p.box((8, 8.2, 5.5), (x, s * (span + 4.7), top + 3.6), 'concrete_board_weathered', 0.2, skip='-z')
            p.box((9.4, 9.6, 0.6), (x, s * (span + 4.7), top + 6.5), 'iron_green', 0.1)
        # Bridge of lattice between the heads.
        for d in (-3.4, 3.4):
            for z in (top - 3.4, top + 1.2):
                p.box((0.7, 2 * span + 2, 0.7), (x + d, 0, z), 'iron_green', 0.05, skip='-y +y')
            n = 10
            for i in range(n):
                y = -span + (i + 0.5) * 2 * span / n
                a = math.degrees(math.atan2(4.6, 2 * span / n)) * (1 if i % 2 else -1)
                p.box((0.35, 5.7, 0.35), (0, 0, 0), 'iron_green', 0, move(x + d, y, top - 1.1) @ turn('X', a), skip='-y +y')
        p.box((7.4, 2 * span, 0.4), (x, 0, top + 1.6), 'iron_green', 0.05, skip='-y +y')
        # The rails that the leaf runs in, down to the sill.
        for s in (-1, 1):
            for d in (-1, 1):
                p.box((0.9, 0.9, top + 3), (x + d * 1.95, s * (span - 0.35), (top - 3) / 2), 'iron_green', 0.05, skip='-z')
        for z in (-1.0, 1.5, 5.0):
            p.cut((0, 0, z))
        ob = p.object(shade=2.0)
        surface.mark(ob, lambda at, n: (0, 0.9 * max(0, min(1, (5.0 - at.z) / 4.5)), 0.8 * max(0, min(1, (2.0 - at.z) / 3))))
        ob['light'] = 'probe'
        # The leaf falls when its side floods, see gate.ts. Its pivot is its lower edge, and that of the chains the top, where they come off the wheels.
        low, tall = STORM
        p = Part(f'{h.name}_leaf', 1)
        p.box((1.6, 2 * span - 0.6, tall), (0, 0, tall / 2), 'iron_red', 0.1)
        for i in range(6):
            p.box((2.6, 2 * span - 0.8, 0.8), (0, 0, 0.6 + (tall - 1.2) * i / 5), 'iron_red', 0.08)
        for i in range(9):
            p.box((2.1, 0.5, tall - 0.6), (0, -span + 1 + (2 * span - 2) * i / 8, tall / 2), 'iron_red', 0.06)
        ob = p.object()
        ob.matrix_world = h.m @ move(x, 0, low)
        moving(ob, f'{h.name}_leaf')
        p = Part(f'{h.name}_chains', 1)
        long = WINCH[1] - low - tall + 0.4
        for s in (-1, 1):
            for d in (-0.5, 0.5):
                p.box((0.3, 0.5, long), (d, s * (span - 5 - WINCH[0]), -long / 2), 'steel_dark', 0)
        ob = p.object()
        ob.matrix_world = h.m @ move(x, 0, WINCH[1])
        moving(ob, f'{h.name}_chains')
        for s, end in ((-1, 'a'), (1, 'b')):
            moving(winch(h.m @ facing((x, s * (span - 5), WINCH[1]), X)), f'{h.name}_winch_{end}')
        # The sign of the side, ten metres high.
        moving(sign(h, emblem(h), on_wall(h, (x - 1.36, 0, low + tall / 2 + 0.6), -X), 13, team_paint(h)), f'{h.name}_leaf_sign')


def build():
    base(); gallery(); main_pipe(); culvert_gate(); quay(); storm_gate()
    for h in HALVES:
        def spot(at, lo, hi):
            a, b, c = h.at(*at), h.at(*lo), h.at(*hi)
            light.spot(a, [min(b[i], c[i]) for i in range(3)], [max(b[i], c[i]) for i in range(3)])
        for at, size, power in (((43.3, 2, 3.84), (5.0, 31), 430), ((43.3, 2, 8.46), (5.0, 31), 400), ((27.8, 15.6, 8.4), (25, 4.4), 330), ((27.8, 14.8, 3.86), (25, 3.0), 340)):
            fill(h.at(*at), size, power)
        spot((43, -4, 2.0), (40.6, -14, 0), (46, 18, 8.7))
        spot((27, 15, 6.4), (15, 13.2, 4.5), (40.6, 18, 8.7))
        spot((27, 14.8, 2.6), (15, 13.2, 0), (40.6, 18, 4.1))
