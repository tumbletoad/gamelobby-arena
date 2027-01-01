"""What stands behind the walls. The works that made the tools, and the great drop hammer on which they broke whatever had to hold. The shaft of the yard ends at it."""
from works import *
from machines import gear

H = Vector((-8, 76, 0))                                                 # the middle of the hammer
CROWN, BIG = 47.0, 1.15                                                 # the height of its axle, and the size of it all against the numbers below


def build():
    ground()
    hammer()
    crown()
    works_hall()
    chimney(Vector((30, 62, 0)), 46)
    tank(Vector((-36, 52, 0)))


def far(p, texels=1.5, **props):
    ob = p.object(shade=0)
    ob['light'], ob['texels'] = 'map', texels
    for k, v in props.items():
        ob[k] = v
    return ob


def ground():
    r = 260
    quads = [[(-r, -r, -0.02), (r, -r, -0.02), (r, SOUTH - 1, -0.02), (-r, SOUTH - 1, -0.02)], [(-r, NORTH + 1, -0.02), (r, NORTH + 1, -0.02), (r, r, -0.02), (-r, r, -0.02)],
             [(-r, SOUTH - 1, -0.02), (WEST - 1, SOUTH - 1, -0.02), (WEST - 1, NORTH + 1, -0.02), (-r, NORTH + 1, -0.02)], [(EAST + 1, SOUTH - 1, -0.02), (r, SOUTH - 1, -0.02), (r, NORTH + 1, -0.02), (EAST + 1, NORTH + 1, -0.02)]]
    sheet('ground', quads, 'gravel', light='map', texels=0.5)


def hammer():
    p = Part('hammer')
    p.frame = Matrix.Translation(H) @ Matrix.Scale(BIG, 4) @ Matrix.Translation(-H)
    at = lambda x, y, z: H + Vector((x, y, z))
    low, high, top = (14.0, 8.0), (5.6, 4.0), 42.0
    leg = lambda sx, sy, z: at(sx * (low[0] + (high[0] - low[0]) * z / top), sy * (low[1] + (high[1] - low[1]) * z / top), z)
    for sx in (-1, 1):
        for sy in (-1, 1):
            strut(p, leg(sx, sy, 0), leg(sx, sy, top), 1.5, 1.5, IRON, 0.06, up=Y)
    levels = (13.0, 23.5, 33.0, top)
    for z in levels:
        for sy in (-1, 1):
            strut(p, leg(-1, sy, z), leg(1, sy, z), 0.8, 1.1, IRON, 0.05)
        for sx in (-1, 1):
            strut(p, leg(sx, -1, z), leg(sx, 1, z), 0.8, 1.1, IRON, 0.05)
    # The braces leave the middle free for the block.
    for a, b in zip((0.0, *levels), levels):
        for sx in (-1, 1):
            strut(p, leg(sx, -1, a), leg(sx, 1, b), 0.35, 0.5, IRON, 0.03)
            strut(p, leg(sx, 1, a), leg(sx, -1, b), 0.35, 0.5, IRON, 0.03)
            for sy in (-1, 1):
                strut(p, leg(sx, sy, a), at(sx * 4.6, sy * 2.2, b), 0.4, 0.5, IRON, 0.03, up=Y)
    # Two guides and the crosshead.
    for sx in (-1, 1):
        strut(p, at(sx * 4.4, 0, 0), at(sx * 4.4, 0, CROWN - 1), 0.9, 1.3, 'steel_dark', 0.04, up=Y)
    for y in (-3.2, 3.2):
        strut(p, at(-9, y, top + 1.3), at(9, y, top + 1.3), 1.1, 1.8, IRON, 0.06)
    for x in (-8, 8):
        strut(p, at(x, -3.8, top + 1.3), at(x, 3.8, top + 1.3), 1.1, 1.4, IRON, 0.06)
    for y in (-1.9, 1.9):
        p.slab([(-3, 0), (3, 0), (1.0, 4.4), (-1.0, 4.4)], 0.6, Matrix.Translation(at(0, y, top + 2.1)) @ turn('X', 90), IRON, 0.05)
    # The block: dark red like everything in the works that moves, with a face of bare steel.
    z = 21.0
    p.box((7.6, 5.6, 8.4), at(0, 0, z + 5.6), 'iron_red', 0.18)
    for k in (1.9, 5.6, 9.3):
        p.box((7.9, 5.9, 0.7), at(0, 0, z + k), 'iron_red', 0.08)
    p.slab([(-3.2, 1.45), (3.2, 1.45), (2.0, -0.6), (-2.0, -0.6)], 4.6, Matrix.Translation(at(0, 0, z)) @ turn('X', 90), 'steel_dark', 0.12)
    for x in (-3.0, 3.0):
        for k in (3.75, 7.45):
            for i in (-1, 1):
                p.box((0.5, 0.2, 0.5), at(x, -2.85, z + k + i * 0.9), 'iron_red', 0.05)
    for x in (-0.5, 0.5):
        p.tube([at(x, 0, z + 9.7), at(x, 0, CROWN - 0.5)], 0.13, 'steel_dark', 8)
    # The anvil ends just over the wall for whoever stands on the deck.
    p.box((15, 11, 5), at(0, 0, 2.5), STONE, 0.2)
    p.box((9, 7, 2.4), at(0, 0, 6.2), 'steel_dark', 0.15)
    far(p, 2)


def crown():
    """The great gear at the top of the hammer turns with the small shaft in the yard. It is seen from nearly everywhere."""
    p = Part('crown')
    p.frame = Matrix.Scale(BIG, 4) @ turn('Z', 90)
    gear(p, 4.6, 48, 1.0, IRON, 8)
    moving(p, 'crown').location = H + Vector((0, -4.6, CROWN)) * BIG


def works_hall():
    """A hall with a saw of glass on its roof. Its front is the east wall of the yard."""
    x0, x1, y0, eave, ridge, pitch, n = 15.2, 46.0, -38.0, 9.2, 14.2, 9.0, 8
    p = Part('hall')
    y1 = y0 + n * pitch
    p.box((x1 - x0, y1 - y0, eave), ((x0 + x1) / 2, (y0 + y1) / 2, eave / 2), 'firebrick', 0, skip='-z')
    for i in range(n):
        a, b = y0 + i * pitch, y0 + (i + 1) * pitch
        # The slope looks south and the glass north, as light for work has to come.
        outline = [(a, eave), (b, eave), (b, ridge - 0.5), (b - 0.6, ridge)]
        m = Matrix((Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0)))).transposed().to_4x4()
        p.slab(outline, x1 - x0, Matrix.Translation(((x0 + x1) / 2, 0, 0)) @ m, 'firebrick', 0)
        # Sheets on the slope and a coping along the gable.
        up = Vector((0, b - 0.6 - a, ridge - eave))
        strut(p, (x0 + 0.3, a, eave + 0.1), (x0 + 0.3, b - 0.6, ridge + 0.1), 0.9, 0.28, STONE, 0.03, up=up.cross(X))
        mid = Vector(((x0 + x1) / 2, (a + b - 0.6) / 2, (eave + ridge) / 2))
        q = Matrix((X, up.normalized(), X.cross(up.normalized()))).transposed().to_4x4()
        q.translation = mid + q.to_3x3() @ Z * 0.06
        p.box((x1 - x0 - 0.8, up.length, 0.1), (0, 0, 0), 'steel_galvanised', 0, q)
        p.box((x1 - x0 - 1.4, 0.06, ridge - eave - 1.3), ((x0 + x1) / 2, b + 0.02, (eave + ridge) / 2 - 0.2), 'behind_glass', 0)
        # A round window in every gable.
        g = facing((x0, b - 3.1, eave + 1.45), -X)
        p.lathe([(0.78, 0.0), (1.02, 0.0), (1.02, 0.08), (0.96, 0.12), (0.78, 0.12)], g, STONE, 28)
        p.slab(circle(0.8, 28), 0.03, g, 'behind_glass', 0, back=False)
        strut(p, g @ Vector((-0.78, 0, 0.04)), g @ Vector((0.78, 0, 0.04)), 0.07, 0.07, IRON, 0)
        strut(p, g @ Vector((0, -0.78, 0.04)), g @ Vector((0, 0.78, 0.04)), 0.07, 0.07, IRON, 0, up=Y)
    p.box((0.5, y1 - y0, 0.35), (x0, (y0 + y1) / 2, eave - 0.1), STONE, 0.03)
    far(p, 3)


def chimney(at, high):
    p = Part('chimney')
    p.lathe([(3.4, 0), (3.4, 9), (3.0, 9.6), (1.75, high - 3.2), (2.3, high - 2.2), (2.3, high - 0.8), (1.95, high), (1.3, high), (1.3, high - 2)], Matrix.Translation(at), 'firebrick', 32)
    for z in (14, 20, 26, 32, 38):
        r = 3.0 + (1.75 - 3.0) * (z - 9.6) / (high - 12.8)
        p.lathe([(r - 0.05, -0.18), (r + 0.1, -0.18), (r + 0.1, 0.18), (r - 0.05, 0.18)], Matrix.Translation(at + Z * z), IRON, 32)
    far(p, 1.5)


def tank(at):
    """The water of the works."""
    p = Part('tank')
    r, low, high = 6.0, 17.0, 25.0
    p.lathe([(0.01, low - 2.2), (2.6, low - 1.8), (4.8, low - 0.9), (r, low), (r, high), (r + 0.3, high), (r + 0.3, high + 0.25), (3.0, high + 1.9), (0.01, high + 2.4)], Matrix.Translation(at), IRON, 40)
    for z in (low + 0.1, (low + high) / 2, high - 0.15):
        p.lathe([(r - 0.05, -0.15), (r + 0.1, -0.15), (r + 0.1, 0.15), (r - 0.05, 0.15)], Matrix.Translation(at + Z * z), IRON, 40)
    n = 8
    foot = lambda i, z: at + Vector(((7.0 - 1.4 * z / low) * math.cos(2 * math.pi * i / n), (7.0 - 1.4 * z / low) * math.sin(2 * math.pi * i / n), z))
    for i in range(n):
        strut(p, foot(i, 0), foot(i, low), 0.55, 0.55, IRON, 0.03)
        for a, b in ((6.0, 11.5), (11.5, low)):
            strut(p, foot(i, a), foot(i + 1, b), 0.18, 0.18, IRON, 0)
            strut(p, foot(i + 1, a), foot(i, b), 0.18, 0.18, IRON, 0)
        for z in (6.0, 11.5):
            strut(p, foot(i, z), foot(i + 1, z), 0.3, 0.3, IRON, 0)
    p.lathe([(0.9, 0), (0.9, low - 1.9)], Matrix.Translation(at), IRON, 16)
    far(p, 1.5)
