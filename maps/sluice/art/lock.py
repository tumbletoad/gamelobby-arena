"""Outside: the front of the hall, the chamber with its floating stair, the quays, and the coast around the works."""
import math
from works import *
from hall import moving
from lib import light
from trims import cornice, coping

CHAMBER = (19, -8, 35, 8)


def inside_chamber(at):
    return 18.9 < abs(at.x) < 35.1 and abs(at.y) < 8.01


def ground():
    for h in HALVES:
        p = h.part('quay')
        slot_top = (14, -6.5, 19, -1.5)
        rim = (18.3, -8.7, 35.7, 8.7)
        paving(p, (14, -21, 40, 18), (2, 1), 0, [rim, (15, 12.5, 40, 18)], bond=True)
        for a, b in ((14, 19), (23, 26), (33.2, 38)):
            paving(p, (a, -21.504, b, -21), (2, 0.504), 0)
        # A course of heavy stones around the basin.
        for a in ((18.3, -8.7, 35.7, -7.996), (18.3, 7.996, 35.7, 8.7)):
            paving(p, a, (1.74, 0.7), 0, bevel=0.018, thick=0.10)
        for a in ((18.3, -8, 19.004, 8), (34.996, -8, 35.7, 8)):
            paving(p, a, (0.7, 1.6), 0, bevel=0.018, thick=0.10)
        ob = p.object()

        def near(at, half=h):
            q = half.back(at)
            d = max(abs(q.x - 27) - 8, abs(q.y) - 8)
            wall = max(1 - (q.x - 15) / 0.7, 1 - (q.y + 21) / 0.9, 1 - abs(q.y + 12) / 0.7, 1 - abs(q.y + 13.5) / 0.7, 1 - (12.5 - q.y) / 0.7 if q.y < 12.6 else 0)
            return max(0.62 * max(0, wall), 0.5 * max(0, 1 - d / 1.2)), max(0.0, 0.34 * (1 - d / 2.2), 0.42 * max(0, 1 - (q.y + 21) / 3.4))
        tones(ob, near)
        p = h.part('base_floor')
        paving(p, (40, -14, 46, 13.2), (2, 2), 0)
        # Its corner behind the duct, and the step of the door to the sea quay.
        paving(p, (40.6, 13.2, 46, 18), (2, 1.2), 0)
        paving(p, (41.5, -14.6, 45, -14), (1.75, 0.6), 0)
        paving(p, (40, -21, 46.6, -14.6), (2, 1), 0, bond=True)
        tones(p.object(), lambda at: (0.2, 0))
        p = h.part('duct_floor')
        paving(p, (15, 13.2, 40.6, 18), (2, 1.2), 0)
        paving(p, (18.5, 12.5, 22, 13.2), (1.75, 0.7), 0); paving(p, (31, 12.5, 34.5, 13.2), (1.75, 0.7), 0)
        tones(p.object(), lambda at: (0.3, 0.1))


def basin():
    shell('basin_walls', boxes('apron', 'quay-left/ground', 'quay-right/ground', 'base/ground', 'chamber/steps/landing'),
          lambda n, at: 'concrete_board_stained' if abs(n.z) < 0.5 and inside_chamber(at) and at.z < 0 else None, (-3.6, -2.9, -2.2, -1.2, -0.5), grime(DEEP, 0, 0.55, 0.25, (-3.8, -0.6)))
    shell('basin_floor', boxes('chamber/floor', 'chamber/drain/bottom'), lambda n, at: 'concrete_cast' if n.z > 0.5 else 'concrete_board_stained' if at.z > -7.01 and inside_chamber(at) and abs(n.z) < 0.5 else None, step=1.0,
          see=lambda at, n: (0, 0.45 + 0.25 * math.sin(at.x * 1.7) * math.sin(at.y * 1.3), 0.50 + 0.16 * math.sin(at.x * 0.9 + at.y * 0.6)))
    for h in HALVES:
        p = h.part('drain')
        for i in range(17):
            p.box((0.08, 1.8, 0.14), (min(max(19 + i, 19.05), 34.95), 0, DEEP - 0.11), 'steel_dark', 0.005, skip='-y +y')
        for y in (-0.9, 0.9):
            p.box((16, 0.10, 0.012), (27, y * 1.03, DEEP + 0.002), 'steel_dark', 0.003, skip='-z -x +x')
        # The cradle has iron rails for the hull.
        for y in (2.7, 6.3):
            p.box((14.1, 0.22, 0.05), (27, y, DEEP - 0.43), 'steel_dark', 0.01, skip='-z')
        p.object()
        # Steps, with the walkable slope through their noses.
        p = h.part('steps')
        n = 24
        going, rise = 8 / n, 4.1 / n
        for i in range(n):
            x0 = 26 + i * going
            p.box((going + 0.05, 2.6, rise), (x0 + going / 2 + 0.025, -6.7, DEEP + (i + 0.5) * rise - 0.05), 'concrete_precast', 0.012, skip='-z +x')
            p.box((0.05, 2.5, 0.01), (x0 + 0.035, -6.7, DEEP + (i + 1) * rise - 0.049), 'steel_dark', 0.003, skip='-z')
        p.slab([(26, DEEP), (34, DEEP), (34, -0.10)], 0.02, move(0, -5.412, 0) @ turn('X', 90), 'concrete_board_stained', 0)
        p.box((1.004, 2.604, 0.1), (34.498, -6.698, -0.05), 'concrete_precast', 0.015, skip='-z')
        ob = p.object()
        surface.mark(ob, lambda at, n: (0, 0.3, max(0, min(1, (-1.0 - at.z) / 2.5)) * 0.5))
        for a, b, n in (((19.0, -8, 0), (35, -8, 0), Y), ((19, 8, 0), (35, 8, 0), -Y), ((19, -1.5, 0), (19, 8, 0), X), ((19, -8, 0), (19, -6.5, 0), X), ((35, -5.4, 0), (35, 8, 0), -X)):
            algae(h, a, b, -3.0, n)
        red_line(h)
        gate(h)
        # Here the pumps of the other side pour in. ripples.ts knows the same places.
        for at, n in (((20.9, -8, -1.35), Y), ((24.3, -8, -1.35), Y), ((11.6, -1.5, -1.35), -Y)):
            mouth(h, at, n)


def red_line(h):
    """The mark that ends a flood runs around the whole basin, and boards with bars tell how far it is."""
    p = h.part('red_line')
    e = 0.012
    runs = (((19, -7.999), (26, -7.999), Y), ((26, -7.999), (35, -7.999), Y), ((19, 7.999), (35, 7.999), -Y), ((19.001, -1.5), (19.001, 8), X), ((19.001, -8), (19.001, -6.5), X), ((34.999, -5.4), (34.999, 8), -X))
    for a, b, n in runs:
        a, b = Vector((*a, 0)), Vector((*b, 0))
        m = facing((a + b) / 2, n)
        length = (b - a).length
        p.box((length, 0.12, e), (0, RED, e / 2), 'red_line', 0.002, m, skip='-z')
        for z in (RED + 0.085, RED - 0.085):
            p.box((length, 0.03, e), (0, z, e / 2), 'enamel_white', 0.002, m, skip='-z')
    p.object()
    p = h.part('scales')
    boards = (((22.5, 7.999), -Y), ((31.5, 7.999), -Y), ((34.999, 1.2), -X), ((22.5, -7.999), Y), ((19.001, 7.2), X), ((19.001, -0.9), X))
    for (x, y), n in boards:
        m = facing((x, y, 0), n)
        p.box((0.62, 3.6, 0.016), (0, -2.12, 0.008), 'enamel_white', 0.003, m, skip='-z')
        for i in range(12):
            z = -0.47 - 0.3 * i
            if i % 2 == 0:
                p.box((0.54, 0.15, 0.004), (0, z - 0.075, 0.017), 'enamel_black', 0, m, skip='-z')
            else:
                p.box((0.27, 0.15, 0.004), (-0.135, z - 0.075, 0.017), 'enamel_black', 0, m, skip='-z')
    p.object()['light'] = 'map'


def mouth(h, at, normal):
    """The end of a pipe in a wall, closed with bars. Nothing of it stands out more than 3 cm."""
    p = h.part('mouth')
    m = facing(at, normal)
    p.lathe([(0.64, 0.0), (0.64, 0.024), (0.61, 0.028), (0.47, 0.028), (0.44, 0.018), (0.44, 0.003)], m, 'iron_green', 40)
    p.lathe([(0.44, 0.003), (0.0, 0.003)], m, 'enamel_black', 40)
    for i in range(-2, 3):
        x = i * 0.15
        p.box((0.035, 2 * math.sqrt(0.45 ** 2 - x * x), 0.016), (x, 0, 0.012), 'steel_dark', 0.004, m, skip='-z')
    for i in range(12):
        a = math.pi * (i + 0.5) / 6
        p.bolt(m @ Vector((0.55 * math.cos(a), 0.55 * math.sin(a), 0.016)), m.to_3x3() @ Z, 0.03, washer=False)
    p.object()


def gate(h):
    """The gate to the sea, shut for good behind the basin: iron plates in a frame, flush with the wall."""
    p = h.part('gate')
    m = facing((35, 3.4, -2.35), -X)
    w, t = 7.6, 3.4
    p.box((w, t, 0.02), (0, 0, 0.004), 'iron_green', 0, m, skip='-z')
    for x in range(-3, 4):
        p.box((0.16, t, 0.028), (x * 1.2, 0, 0.018), 'iron_green', 0.006, m, skip='-z')
    for y in (-1.6, -0.55, 0.55, 1.6):
        p.box((w, 0.20, 0.03), (0, y, 0.018), 'iron_green', 0.006, m, skip='-z')
        for i in range(38):
            p.rivet(m @ Vector((-3.7 + 0.2 * i, y, 0.032)), m.to_3x3() @ Z, 0.045, 'iron_green')
    ob = p.object()
    surface.mark(ob, lambda at, n: (0, 0.35 + 0.4 * max(0, (-2.6 - at.z) / 1.5), 0.3))
    for i in range(6):
        rust(h, (34.97, 0.4 + 1.2 * i, -1.0 - 0.3 * (i % 3)), -X, 1.1)


def facade():
    for h in HALVES:
        p = h.part('portal')
        o = 0.028
        # Iron around the opening: broad straps outside and in, plates on the jambs.
        for x, n in ((15, X), (14, -X)):
            for y0, y1, z0, z1 in ((1.0, 1.5, 0, 4.1), (8.5, 9.0, 0, 4.1), (1.0, 9.0, 4.1, 4.5)):
                if x == 14 and z0 > 0:
                    continue
                m = facing((x, (y0 + y1) / 2, (z0 + z1) / 2), n)
                p.box((y1 - y0, z1 - z0, o), (0, 0, o / 2), 'iron_green', 0.008, m, skip='-z')
                if z0 > 0:
                    # The lintel wears the enamel of its side.
                    p.box((y1 - y0 - 0.9, 0.37, 0.008), (0, 0, o + 0.004), f'enamel_{h.name}', 0.003, m, skip='-z')
                    continue
                long = z1 - z0
                for i in range(round(long / 0.34)):
                    d = -long / 2 + (i + 0.5) * long / round(long / 0.34)
                    for e in (-0.18, 0.18):
                        p.rivet(m @ Vector((e, d, o)), m.to_3x3() @ Z, 0.055)
        for y, n in ((1.5, Y), (8.5, -Y)):
            m = facing((14.5, y, 2.05), n)
            p.box((1.05, 4.1, 0.02), (0, 0, 0.01), 'iron_green', 0.006, m, skip='-z')
            for x in (-0.3, 0.3):
                p.box((0.10, 4.1, 0.026), (x, 0, 0.013), 'steel_dark', 0.006, m, skip='-z')
        p.box((1.05, 7, 0.02), (14.5, 5, 4.09), 'iron_green', 0.004, skip='+z')
        # Balcony opening
        for y0, y1, z0, z1 in ((1.1, 1.5, 4.5, 9.5), (8.5, 8.9, 4.5, 9.5), (1.1, 8.9, 9.5, 9.9)):
            m = facing((15, (y0 + y1) / 2, (z0 + z1) / 2), X)
            p.box((y1 - y0, z1 - z0, o), (0, 0, o / 2), 'concrete_precast', 0.012, m, skip='-z')
        p.object()
        # Mouldings end the walls above.
        for y0, y1, z in ((-19, -12, 9.5), (12, 19, 9.5)):
            q = h.part(f'cornice_{y0}')
            q.frame = h.m @ move(15, (y0 + y1) / 2, z) @ turn('Z', -90)
            cornice(q, y1 - y0)
            q.object()
        q = h.part('gable_coping')
        slope, length = math.degrees(math.atan2(5, 12)), 13.1
        for s in (-1, 1):
            q.box((1.24, length, 0.16), (0, 0, 0), 'concrete_precast', 0.02, move(14.5, s * 6, 15.5 + 0.06) @ turn('X', -s * slope))
            q.box((1.3, 1.3, 0.5), (14.5, s * 12.0, 13.05), 'concrete_precast', 0.03)
        q.box((1.4, 1.2, 0.4), (14.5, 0, 18.06), 'concrete_precast', 0.03)
        for y0, y1 in ((-12, -1.0), (8.95, 12)):
            q.box((0.05, y1 - y0, 0.30), (15.01, (y0 + y1) / 2, 4.3), 'concrete_precast', 0.02, skip='-x')
        q.object()
        # Whose hall this is: one large sign on the calm wall, a frieze over the way in.
        sign(h, emblem(h), on_wall(h, (15.002, -5.6, 2.35), X), 3.4, team_paint(h))
        frieze(h, (15.0365, 1.5, 4.3), (15.0365, 8.5, 4.3), X, 0.35)
        for y, big in ((-11.4, 1.7), (-9.0, 1.3), (-3.4, 1.5), (0.4, 1.9), (9.6, 1.8), (11.3, 1.4)):
            leak(h, (15.004, y, 12.9 if abs(y) > 9 else 5.4 if y < 0 else 11), X, big)
        for y in (0.4, 9.6):
            h.put('lamp_bulkhead', (15.03, y, 3.3), -90, lod=2)


def quays():
    # What a runner sees of a wall tells him where he stands: limestone below the base, one long pour with water runs under the gallery, dark stained boards along the breakwater, limewash inside.
    walls = boxes('breakwater', 'sea-quay/hut', 'sea-quay/end', 'gallery/inner', 'gallery/outer', 'base/front', 'base/left', 'base/rear', 'gallery/roof', 'base/roof', 'base/upper')
    # The parapet runs through the foot of the wall that ends the quay. It keeps its own face there.
    ends = [w for w in walls if 'sea-quay/end' in w[0]]
    walls = [w for w in walls if w not in ends]
    for name, (lo, hi) in ends:
        low = hi[1] < 0
        for y0, y1, z0 in ((-21, hi[1], lo[2]), (lo[1], -21, 1.0)) if low else ((lo[1], 21, lo[2]), (21, hi[1], 1.0)):
            walls.append((name, (type(lo)((lo[0], y0, z0)), type(hi)((hi[0], y1, hi[2])))))
    # Below the stair of the base nobody sees the wall behind it. In that closed hollow light would only find cracks. Its outer side stays whole.
    for name, (lo, hi) in [w for w in walls if 'base/rear' in w[0]]:
        walls.remove((name, (lo, hi)))
        s = 1 if hi[0] > 0 else -1
        for x0, x1, y0, y1, z0 in ((46.3, 46.6, -14, 18, 0), (46, 46.3, -14, -2.6, 0), (46, 46.3, -2.6, -1.4, 0.3), (46, 46.3, -1.4, 0, 0.95), (46, 46.3, 0, 1.5, 1.7),
                                   (46, 46.3, 1.5, 3, 2.5), (46, 46.3, 3, 5, 3.3), (46, 46.3, 5, 18, 0)):
            walls.append((name, (type(lo)((min(s * x0, s * x1), min(s * y0, s * y1), z0)), type(hi)((max(s * x0, s * x1), max(s * y0, s * y1), hi[2])))))

    def mat(n, at):
        if n.z < -0.5 and at.z < 0.01:
            return None
        q, k = inside(at, n)
        if k:
            return None if n.z > 0.5 and abs(at.z - HIGH) < 0.01 else 'limewash'
        if n.z > 0.5:
            return 'concrete_precast'
        if at.z > 8.6:
            return 'concrete_cast'
        if abs(q.y + 12.75) < 0.8 and q.x < 40:
            return 'concrete_board_stained'
        if 39.9 < q.x < 40.61 and q.y > -13.9:
            return 'concrete_board_stained' if at.z < 0.55 else 'limestone' if at.z < 4.3 else 'concrete_board_weathered'
        return 'concrete_board_stained' if at.z < 0.9 and q.y > 0 else 'concrete_board_weathered'

    def inside(at, n):
        """The place in half coordinates, and whether this face looks into a room."""
        q = Vector(at) * (1 if at.x > 0 else -1); q.z = at.z
        c = q + Vector(n) * (1 if at.x > 0 else -1) * 0.05; c.z = at.z + n.z * 0.05
        return q, c.z < 8.72 and (40.6 < c.x < 46 and -14 < c.y < 18 or 15 < c.x < 40.7 and 13.2 < c.y < 18)

    def see(at, n):
        if abs(n.z) > 0.5:
            return 0, 0.15, 0
        if inside(at, n)[1]:
            return 0, max(0, 0.3 * (1 - (at.z % HIGH) / 0.55)), 0
        return 0, max(0, 0.72 * (1 - at.z / 0.55), 0.5 * (1 - (9.1 - at.z) / 0.9)), 0
    rows = (0.55, 0.9, 2.4, 4.3, 6.4, 8.2)
    ob = shell('outer_walls', walls, mat, rows, see, step=4.0, thin=('gallery/floor', 'gallery/motor', 'duct/main', 'base/stair'))
    pours(ob, (0.55, 4.3, 6.4), 4.0, lambda at, n: not inside(at, n)[1])
    shell('sea_walls', boxes('sea-quay/parapet', 'slip/stage', 'sea-stair', 'quay-left/ground', 'apron/left', 'base/ground', 'hall/floor/left'),
          lambda n, at: None if n.z < -0.5 or n.z > 0.5 and at.z < 0.01 and abs(at.y) < 21.4 or inside_chamber(at) and at.z < 0.01 or abs(at.y) < 18.9 and at.z < 0.01 else 'concrete_precast' if n.z > 0.5 else 'concrete_board_stained',
          (-5, -2.6, -1.6, -0.8), lambda at, n: (0, max(0.2, 0.7 * (1 - abs(at.z + 1.6) / 1.4)), 0.4 if at.z < -1.5 else 0))
    for h in HALVES:
        p = h.part('copings')
        for a, b in ((15, 17.5), (21, 26), (29.5, 40)):
            p.box((b - a + 0.012, 1.56, 0.03), ((a + b) / 2, -12.75, 3.0), 'concrete_precast', 0.01)
        for a, b in ((19, 23), (26, 33.2), (38, 46)):
            p.box((b - a + 0.012, 0.55, 0.03), ((a + b) / 2, -21.25, 1.0), 'concrete_precast', 0.01)
        # The gaps in the breakwater end in blocks of cast stone, worn by the crates that went through, with a step of steel between them.
        for a, b in ((17.5, 21), (26, 29.5)):
            for x, s in ((a, -1), (b, 1)):
                p.box((0.024, 1.55, 2.98), (x - s * 0.012, -12.75, 1.49), 'concrete_precast', 0.01, skip='-z')
                for y, t in ((-13.5, -1), (-12.0, 1)):
                    for i in range(6):
                        wide = 0.52 if i % 2 else 0.34
                        p.box((wide, 0.026, 0.48), (x + s * (wide / 2 - 0.024), y + t * 0.013, 0.25 + 0.4966 * i), 'concrete_precast', 0.014, skip='-y' if t > 0 else '+y')
            p.box((b - a - 0.05, 0.10, 0.012), ((a + b) / 2, -12.05, 0.003), 'steel_dark', 0.004, skip='-z')
        surface.mark(p.object(), lambda at, n: (0, max(0, 0.85 * (1 - at.z / 0.7)) if at.z < 2.9 and abs(n.z) < 0.5 else 0.15, 0))
        p = h.part('beacon')
        # The beacon on its hut
        m = move(32.6, -16.8, 0)
        p.lathe([(1.02, 3.2), (1.02, 3.5), (0.98, 3.55), (0.97, 9.4), (1.0, 9.45), (1.0, 9.7), (0.5, 9.7)], m, 'concrete_board_weathered', 40)
        p.lathe([(0.5, 9.7), (0.92, 9.7), (0.92, 9.78), (0.86, 9.8)], m, 'iron_green', 32)
        p.lathe([(0.44, 10.62), (0.98, 10.62), (0.98, 10.70), (0.7, 11.0), (0.2, 11.3), (0.12, 11.6), (0, 11.62)], m, 'iron_green', 32)
        for i in range(8):
            a = math.pi * i / 4
            p.box((0.05, 0.05, 0.85), (0.86, 0, 10.22), 'iron_green', 0.006, m @ turn('Z', 45 * i), skip='-z +z')
        p.lathe([(0.45, 9.7), (0.45, 10.62)], m, f'sign_{h.name}', 32)
        q = p.object()
        # Paint on the breakwater and the wall of the pipe gallery.
        for x in (23.5, 34.5):
            sign(h, emblem(h), on_wall(h, (x, -11.998, 1.6), Y), 1.9, team_paint(h))
        for x in (26.0,):
            sign(h, emblem(h), on_wall(h, (x, 12.498, 2.7), -Y), 3.0, team_paint(h))
        for x, z, big in ((16.2, 8.5, 1.5), (18.0, 5.3, 1.0), (21.7, 8.5, 1.9), (26.1, 5.0, 1.2), (30.5, 8.5, 1.7), (33.8, 5.0, 1.1), (36.9, 8.5, 1.8), (39.1, 8.5, 1.4)):
            leak(h, (x, 12.496, z), -Y, big)
        for x, big in ((16.3, 0.7), (22.0, 0.9), (25.1, 0.7), (31.2, 0.9), (36.9, 0.8), (38.8, 0.7)):
            leak(h, (x, -11.996, 2.95), Y, big)
        p = h.part('gallery_floor')
        for a, b, c, d in ((15, 13.1, 24.3, 18), (24.3, 14.9, 27.7, 18), (27.7, 13.1, 40.6, 18)):
            p.box((c - a, d - b, 0.4), ((a + c) / 2, (b + d) / 2, HIGH - 0.2), 'steel_tread', 0.004)
        p.object()
        # Works windows where nobody fits through are left open, as in the rules. Their edges are stone.
        q = h.part('frames')
        for x0, x1, z0, z1 in ((17, 20.5, 5.3, 7.9), (24, 28, 5.3, 7.9), (32, 36, 5.3, 7.9), (18.5, 22, 0, 3.4), (31, 34.5, 0, 3.4)):
            w = 0.22
            surround(q, False, x0, x1, z0, z1, ((12.5, -1),), w, z0 > 0)
        for y0, y1, z0, z1 in ((-9, -5, 0, 3.4), (3, 7, 0, 3.4), (-13.8, -10.5, 4.5, 7.9), (-6, -2, 4.5, 7.9), (2, 6, 5.3, 7.9), (8.5, 11.5, 4.5, 7.9)):
            surround(q, True, y0, y1, z0, z1, ((40, -1),), 0.24, z0 > 0)
        # The walls of the court stand on a course of cast stone and are held by flat pilasters. Water leaves its dirt on both.
        for a, b in ((-14.6, -9.26), (-4.74, 2.74), (7.26, 12.5)):
            q.box((0.025, b - a, 0.5), (39.9875, (a + b) / 2, 0.25), 'concrete_precast', 0.018, skip='+x -z')
        for a, b in ((15, 18.26), (22.24, 30.76), (34.74, 40)):
            q.box((b - a, 0.025, 0.5), ((a + b) / 2, 12.4875, 0.25), 'concrete_precast', 0.018, skip='+y -z')
        for z, tall in ((2.32, 3.64), (6.5, 4.2)):
            for y in (-14.33, -9.76, 7.76, 12.2):
                q.box((0.024, 0.46, tall), (39.988, y, z), 'concrete_precast', 0.012, skip='+x')
            for x in (15.9, 23.0, 29.5, 37.9):
                q.box((0.46, 0.024, tall), (x, 12.488, z), 'concrete_precast', 0.012, skip='+y')
        q.box((25, 0.028, 0.26), (27.5, 12.486, 4.27), 'concrete_precast', 0.01, skip='+y')
        surface.mark(q.object(), lambda at, n: (0, max(0, 0.85 * (1 - at.z / 0.75), 0.55 * (1 - (8.6 - at.z) / 1.6)) if abs(n.z) < 0.5 else 0.2, 0))
        # Every opening is lined with iron, thin enough for the way through to stay as it is. A stone course parts the storeys.
        q = h.part('linings')
        for y0, y1, z0, z1 in ((-9, -5, 0, 3.4), (3, 7, 0, 3.4), (-13.8, -10.5, 4.5, 7.9), (-6, -2, 4.5, 7.9), (2, 6, 5.3, 7.9), (8.5, 11.5, 4.5, 7.9)):
            lining(q, True, y0, y1, z0, z1, 40, 40.6, z0 > 0)
        for x0, x1, z0, z1 in ((17, 20.5, 5.3, 7.9), (24, 28, 5.3, 7.9), (32, 36, 5.3, 7.9), (18.5, 22, 0, 3.4), (31, 34.5, 0, 3.4)):
            lining(q, False, x0, x1, z0, z1, 12.5, 13.2, z0 > 0)
        q.box((0.028, 26.0, 0.26), (39.986, -0.6, 4.27), 'concrete_precast', 0.01, skip='+x')
        q.object()
        for y, z, big in ((-8.6, 8.5, 1.6), (-1.2, 8.5, 1.9), (1.3, 8.5, 1.3), (6.9, 8.5, 1.8), (11.4, 8.5, 1.3), (-12.9, 4.1, 1.2), (-4.4, 4.1, 1.4), (9.4, 4.1, 1.3), (11.1, 4.1, 0.9)):
            leak(h, (39.996, y, z), -X, big)
        for s, y0, y1 in ((1, -14.6, 12.5),):
            c = h.part('base_cornice')
            c.frame = h.m @ move(40, (y0 + y1) / 2, 9.1) @ turn('Z', 90)
            cornice(c, y1 - y0)
            c.object()
        c = h.part('gallery_cornice')
        c.frame = h.m @ move(27.5, 12.5, 9.1) @ turn('Z', 180)
        cornice(c, 25)
        c.object()
        sign(h, emblem(h), on_wall(h, (39.996, -0.0, 6.2), -X), 3.4, team_paint(h))
        # The slopes outside, plain until their turn comes.
        p = h.part('slopes')
        for x0, z0, x1, z1, y, w in ((15.5, 0, 7.5, HIGH, -21, 3.6),):
            n = 26
            for i in range(n):
                t = (i + 0.5) / n
                p.box((8 / n + 0.04, w, 0.2), (x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * (i + 1) / n - 0.16), 'concrete_precast', 0.012, skip='-z')
            p.slab([(15.5, -0.1), (7.5, HIGH - 0.1), (7.5, -5), (15.5, -5)], 3.56, move(0, y, 0) @ turn('X', 90), 'concrete_board_stained', 0)
        p.slab([(34, 0), (24, -4.5), (24, -8), (34, -8)], 3.5, move(0, -23.25, 0) @ turn('X', 90), 'concrete_board_stained', 0)
        p.slab([(-3.4, 0), (5, HIGH), (5, 0)], 2.6, facing((44.7, 0, 0), X), 'limewash', 0.01)
        p.object()


def stair():
    """The floating stair. Hull in red iron, because it moves. Its pivot is the top of the raft."""
    for h in HALVES:
        p = Part(f'{h.name}_raft', 1)
        p.frame = turn('Z', 180) if h.ember else Matrix.Identity(4)
        # Flight from x = 4 up to x = -4.5, and the landing. The red paint of the whole stair is thinner where people walk, and still there: from far away it is one red shape.
        n = 26
        going, rise = 8.5 / n, 4.6 / n
        for i in range(n):
            x = 4 - (i + 0.5) * going
            p.box((going + 0.03, 3.852, 0.03), (x, 0, (i + 1) * rise - 0.055), 'tread_red', 0.003)
            p.box((0.05, 3.86, 0.036), (x + going / 2, 0, (i + 1) * rise - 0.054), 'iron_red', 0.008)
        p.box((2.506, 4.006, 0.03), (-5.75, 0, 4.586), 'tread_red', 0.004)
        for y in (-1.5, -0.8, 0.8, 1.5):
            p.cut((0, y, 0), Y)
        # Hull with strakes, riveted, with a brass rubbing band at the water.
        p.box((13.98, 4.98, 0.86), (0, 0, -0.46), 'iron_red', 0.05)
        for s in (-1, 1):
            for z in (-0.12, -0.80):
                p.box((14.0, 0.03, 0.10), (0, s * 2.495, z), 'iron_red', 0.008)
            for i in range(14):
                p.box((0.08, 0.026, 0.56), (-6.5 + i, s * 2.493, -0.46), 'iron_red', 0.006)
            for i in range(56):
                p.rivet((-6.875 + 0.25 * i, s * 2.51, -0.12), (0, s, 0), 0.036, 'iron_red')
        for s in (-1, 1):
            for z in (-0.12, -0.80):
                p.box((0.03, 5.0, 0.10), (s * 6.995, 0, z), 'iron_red', 0.008)
        # Deck
        for i in range(7):
            for j in range(2):
                p.box((1.992, 2.35, 0.03), (-6 + 2 * i, -1.18 + 2.36 * j, -0.014), 'steel_tread', 0.004, skip='-z')
        for s in (-1, 1):
            p.box((14.0, 0.13, 0.028), (0, s * 2.43, -0.012), f'enamel_{h.name}', 0.008, skip='-z')
            p.box((0.13, 4.74, 0.028), (s * 6.93, 0, -0.012), f'enamel_{h.name}', 0.008, skip='-z')
        slope, length = math.degrees(math.atan2(4.6, 8.5)), math.hypot(4.6, 8.5)
        for s in (-1, 1):
            m = move(-0.25, s * 1.985, 2.3 - 0.12) @ turn('Y', slope)
            p.box((length, 0.025, 0.42), (0, 0, 0), 'iron_red', 0.004, m)
            for z in (-0.21, 0.21):
                p.box((length, 0.09, 0.02), (0, -s * 0.033, z), 'iron_red', 0.004, m)
            for i in range(24):
                p.rivet(m @ Vector((-4.6 + 0.4 * i, s * 0.013, 0.14)), (0, s, 0), 0.036, 'iron_red')
            # Closed below, as far as nobody fits under it.
            p.slab([(3.9, 0), (-0.8, 0), (-0.8, 2.32)], 0.03, move(0, s * 1.96, 0) @ turn('X', 90), 'iron_red', 0.004)
        p.box((0.03, 3.9, 2.3), (-0.8, 0, 1.15), 'iron_red', 0.004)
        # Landing
        for y in (-1.98, 1.98):
            p.box((2.5, 0.04, 0.4), (-5.75, y, 4.4), 'iron_red', 0.006)
        for x in (-6.98, -4.52):
            p.box((0.04, 4.0, 0.4), (x, 0, 4.4), 'iron_red', 0.006)
        for x in (-6.2, -5.4):
            p.box((0.08, 3.9, 0.2), (x, 0, 4.46), 'iron_red', 0.006, skip='-y +y')
        for s in (-1, 1):
            p.box((2.5, 0.10, 0.012), (-5.75, s * 1.94, 4.602), f'enamel_{h.name}', 0.004, skip='-z')
            p.lathe([(0.32, 0), (0.32, 0.05), (0.25, 0.09), (0.235, 0.14), (0.235, 4.0), (0.30, 4.12), (0.30, 4.2)], move(-6, s * 1.7, 0), 'iron_red', 24)
            # A brace from each post up to the beam between them.
            p.tube([(-6, s * 1.62, 3.30), (-6, s * 0.86, 4.10)], 0.05, 'iron_red', 14)
        p.box((0.12, 3.2, 0.12), (-6, 0, 4.14), 'iron_red', 0.01)
        ob = p.object()
        def paint(at, n):
            side = abs(at.y)
            if at.z < 0.1 or side > 1.95:
                return 0, 0, 0
            return (0.3 if side < 1 else 0.05) if n.z < 0.9 else 0, 1.0 if side > 1.7 else 0.88 if side > 1.0 else 0.68, 0
        surface.mark(ob, paint)
        ob.matrix_world = h.m @ move(27, 4.5, DEEP + 0.45) @ (turn('Z', 180) if h.ember else Matrix.Identity(4))
        ob.hide_render = False
        moving(ob, f'{h.name}_raft')
        ob['light'] = 'gone'                                             # it rises and falls, so its shade is not baked


def rooms():
    """Lamps under every ceiling behind the walls, so nobody disappears in there."""
    for h in HALVES:
        for x in (18.5, 23, 27.5, 32, 36.5):
            h.put('lamp_strip', (x, 15.6, 8.7), 0, lod=2)
        for x in (17, 21, 31, 35, 38.5):
            h.put('lamp_strip', (x, 14.4, 4.1), 0, lod=2)
        for y in (-11.5, -7.5, -3.5, 0.5, 4.5, 8.5, 15):
            h.put('lamp_strip', (43, y, 8.7), 90, lod=2)
        for y in (-11.5, -7, -2.5, 2, 6.5, 11):
            h.put('lamp_strip', (41.8, y, 4.1), 90, lod=2)


def coast():
    """What nobody reaches: the great conduits that march out to sea and an old mole with a light. The mountains behind them are in coast.ts, because they take no baked light."""
    # Behind the second pier the conduits are one thing, and too far away for a light map.
    p = Part('conduit', 2)
    for h in HALVES:
        for i in range(2, 16):
            p.frame = h.m @ move(0, -34 - 22 * i, 0)
            _pier(p)
            p.frame = h.m @ move(0, -45 - 22 * i, 0)
            _span(p)
    p.frame = Matrix.Identity(4)
    ob = p.cut((0, 0, 0.6)).object()
    surface.mark(ob, tidal)
    ob['light'] = 'probe'
    pier = share('sluice_pier', _pier)
    surface.mark(pier(HALVES[1].m @ move(0, -34, 0), light='map', texels=2.0), tidal)
    span = share('sluice_span', _span)
    for h in HALVES:
        for i in range(2):
            y = -34 - 22 * i
            if i or h.ember:
                pier(h.m @ move(0, y, 0), light='map', texels=2.0)
            span(h.m @ move(0, y - 11, 0), light='map', texels=2.0)
        # From the wall of the hall to the first pier. There the pipes turn down through the roof of the aisle, to the pumps.
        span(h.m @ move(0, -26.4, 0) @ Matrix.Diagonal((1, 15.2 / 22, 1, 1)), light='map', texels=2.0)
        p = h.part('elbow')
        for x in (-2.0, 2.0):
            arc = [(x, -17.8 + 2.1 * math.sin(a), 11.25 + 2.1 * math.cos(a)) for a in (math.pi / 2 * k / 9 for k in range(10))]
            p.tube([(x, -18.7, 13.35), *arc, (x, -15.7, 9.95)], 1.75, 'iron_green', 28, caps=False)
            # Its lower edge follows the sheet iron. The tube has a second ring close to its end, which has to rise as well.
            for v in p.bm.verts:
                if v.co.z < 10.06:
                    v.co.z = 10.05 - (abs(v.co.y) - 15.5) * 1.5 / 7
            p.lathe([(1.75, 10.5), (1.98, 10.52), (1.98, 10.74), (1.75, 10.76)], move(x, -15.7, 0), 'iron_green', 32)
            p.lathe([(1.75, -0.16), (1.98, -0.14), (1.98, 0.14), (1.75, 0.16)], facing((x, -18.75, 13.35), Y), 'iron_green', 32)
        p.box((9.0, 1.1, 1.95), (0, -18.5, 10.42), 'concrete_precast', 0.05, skip='-z')
        p.object()['texels'] = 3.0
        p = h.part('mole')
        p.box((170, 9, 9), (165, -78, -3.4), 'concrete_board_weathered', 0.2, m=turn('Z', -11))
        p.box((170, 2.0, 2.4), (165, -81, 2.0), 'concrete_board_weathered', 0.1, m=turn('Z', -11))
        m = turn('Z', -11) @ move(84, -78, 0)
        p.lathe([(5.4, -8), (5.4, -1.2), (5.4, 0.2), (5.4, 1.4), (4.9, 1.6), (3.1, 2.2), (2.2, 19.6), (2.35, 19.8), (2.9, 20.2), (2.9, 20.7), (1.5, 20.75)], m, 'concrete_board_weathered', 28)
        # The lantern: glass between slim bars under a dark cap, and a gallery with a rail around it.
        p.lathe([(1.6, 20.7), (1.6, 21.5), (1.42, 21.55)], m, 'iron_green', 20)
        p.lathe([(1.4, 21.5), (1.4, 23.7)], m, 'dial', 20)
        for i in range(10):
            p.box((0.14, 0.12, 2.3), (1.43, 0, 22.6), 'iron_green', 0, m @ turn('Z', 36 * i), skip='-z +z')
        p.lathe([(1.42, 22.52), (1.5, 22.6), (1.42, 22.68)], m, 'iron_green', 20)
        p.lathe([(1.3, 23.6), (2.0, 23.6), (2.0, 23.85), (1.5, 24.6), (0.7, 25.3), (0.35, 25.5), (0.35, 26.0), (0.12, 26.2), (0.08, 28.0), (0, 28.0)], m, 'iron_green', 20)
        for z in (21.3, 21.9):
            p.lathe([(2.72, z - 0.05), (2.8, z), (2.72, z + 0.05), (2.66, z), (2.72, z - 0.05)], m, 'iron_green', 28)
        for i in range(14):
            p.box((0.09, 0.09, 1.25), (2.72, 0, 21.3), 'iron_green', 0, m @ turn('Z', 360 / 14 * i), skip='-z +z')
        for z in (-1.0, 0.3):
            p.cut((0, 0, z))
        ob = p.object()
        surface.mark(ob, tidal)
        ob['texels'] = 0.8


def tidal(at, n):
    """The dark and damp foot of everything that stands in the sea."""
    low = max(0, min(1, (1.5 - at.z) / 1.9))
    return 0, 0.95 * low, 0.9 * low


def _pier(p):
    cap, foot = ('concrete_precast', 'concrete_board_stained') if p.lod < 2 else ('concrete_board_weathered',) * 2
    for s in (-1, 1):
        p.box((2.0, 2.4, 22), (s * 3.1, 0, -1.0), 'concrete_board_weathered', 0.12, skip='-z', taper=(0.8, 0.9))
    p.box((9.2, 3.2, 1.5), (0, 0, 10.75), cap, 0.1)
    p.box((5.4, 1.4, 1.0), (0, 0, 4.0), 'concrete_board_weathered', 0.08, skip='-x +x')
    p.box((10.4, 4.2, 3.0), (0, 0, -2.4), foot, 0.25, skip='-z')
    if p.lod < 2:
        for z in (-0.4, 1.5):
            p.cut((0, 0, z))


def _span(p):
    # The far ones keep only their shape.
    for s in (-1, 1):
        p.tube([(s * 2.0, -11, 13.35), (s * 2.0, 11, 13.35)], 1.75, 'iron_green', 24, caps=False)
        for y in (-7.4, 0, 7.4) if p.lod == 0 else (0,):
            p.lathe([(1.75, -0.14), (1.95, -0.12), (1.95, 0.12), (1.75, 0.14)] if p.lod == 0 else [(1.75, -0.13), (1.95, 0), (1.75, 0.13)], facing((s * 2.0, y, 13.35), Y), 'iron_green', 24)
        p.box((0.4, 22, 1.0), (s * 3.6, 0, 11.9), 'iron_green', 0.03, skip='-y +y')
    p.box((7.0, 22, 0.25), (0, 0, 11.5), 'iron_green', 0.03, skip='-y +y')


def build():
    ground(); basin(); facade(); quays(); rooms(); stair(); coast()
    for h in HALVES:
        def spot(at, lo, hi):
            a, b, c = h.at(*at), h.at(*lo), h.at(*hi)
            light.spot(a, [min(b[i], c[i]) for i in range(3)], [max(b[i], c[i]) for i in range(3)])
        spot((27, 0, 1.2), (15, -12, -4.1), (40, 12.5, 18))
        # Behind the shield of the lamps over the ramp, or the steel in the whole culvert mirrors their tubes.
        spot((15.2, -4, -1.8), (4.5, -6.5, -4.1), (19, -1.5, 0.5))
        spot((27, -17, 1.8), (15, -40, -2), (46, -13.5, 14))
