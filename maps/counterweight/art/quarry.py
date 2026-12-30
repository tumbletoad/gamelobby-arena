"""The shaft: sawn stone from the sump to the daylight. Every wall stands in flat courses. What comes out of it has a job:
a sill that sheds the rain at every step back, corbels below the rim, ring bolts, and the staffs that measure the water."""
from works import *

# Heights of the saw cuts. Whoever began at the bottom moved the biggest blocks. One cut runs all around at the last waterline.
LOWER = (-5.0, -2.1, 1.3, FLOOD, 7.4, 9.5)
# Courses of every step back above, and how long the blocks of each part are.
COURSES, LENGTHS = (3, 3, 4), (4.8, 3.6, 2.4, 1.8)
# Nobody comes near the walls above the first step back. A chamfer up there is thinner than a pixel, and the sun turns it into a row of white dashes.
# So those stones have sharp edges and wide joints, filled with mortar this far behind the wall, a little darker than the stone.
MORTAR, GREY = 0.008, 0.5


def build():
    place.done.update(s.name for s in place.find('ember/shaft', 'tide/shaft'))
    walls()
    sills()
    pit()
    shelf()
    floors()
    rim()
    level()
    rings()


def blocks(p, m, length, heights, dice, deep=0.012, thick=1.3, bevel=0.02, long=4.8, mortar=False):
    """One wall in the frame m: x along it, y up, z out of it to the runners. Nothing comes out further than the plane.
    The blocks of a course are equally long, and every second course begins with half a one."""
    kerf, deep, bevel = (0.018, 0.004, 0) if mortar else (0.006, deep, bevel)
    n = max(1, round(length / long))
    step = length / n
    for k, (z0, z1) in enumerate(zip(heights, heights[1:])):
        cuts = [0.0, *(step * (i + (0.5 if k % 2 else 0)) + dice.uniform(-0.05, 0.05) * step for i in range(0 if k % 2 else 1, n)), length]
        for a, b in zip(cuts, cuts[1:]):
            back = dice.uniform(0, deep)
            p.box((b - a - 2 * kerf, z1 - z0 - 2 * kerf, thick - back), ((a + b) / 2, (z0 + z1) / 2, -back - (thick - back) / 2), STONE, bevel, m, skip='-z')
        if mortar:
            fill = lambda a, b, low, high: p.box((b - a, high - low, 0.02), ((a + b) / 2, (low + high) / 2, -MORTAR - 0.01), STONE, 0, m, skip='-z -x +x -y +y')
            fill(0, length, z1 - kerf, z1 + kerf)
            for c in cuts[1:-1]:
                fill(c - kerf, c + kerf, z0 + kerf, z1 - kerf)
            continue
        # Behind the cuts it is dark, and nobody looks through.
        p.box((length, z1 - z0, 0.02), (length / 2, (z0 + z1) / 2, -thick + 0.02), STONE, 0, m, skip='-z -x +x -y +y')


def walls():
    rise = (TOP - LEDGE) / COUNT
    for h in HALVES:
        dice = random.Random(41 + h.team)
        for i in range(COUNT + 1):
            near = BACK * i
            heights = LOWER if i == 0 else [LEDGE + rise * (i - 1 + k / COURSES[i - 1]) for k in range(COURSES[i - 1] + 1)]
            for name, m, length in (
                ('left', facing((0, -FAR - near, 0), Y), END + near),
                ('right', facing((END + near, FAR + near, 0), -Y), END + near),
                # It reaches behind the two others, so that no corner opens where blocks sit deeper.
                ('end', facing((END + near, -FAR - near - 1.2, 0), -X), 2 * (FAR + near + 1.2)),
            ):
                p, at_wall = Part(f'wall_{h.name}_{name}_{i}'), h.m @ m @ move(-length, 0, 0)
                blocks(p, at_wall, length, heights, dice, thick=1.35 if i else 1.1, bevel=0.01, long=LENGTHS[i], mortar=i > 0)
                if i == 0:                                              # the lowest step reaches below the wall behind it
                    p.box((length, 0.1, 0.3), (-length / 2, LEDGE - 0.07, -1.2), STONE, 0, h.m @ m, skip='-x +x -y -z')
                ob = p.object()
                ob['light'] = 'map'
                if i:
                    ob['texels'] = 6
                wet = lambda at, n=None: (max(0, 0.75 * (1 - (at.z + 5) / 1.6), 0.4 * (1 - abs(at.z - 9.3) / 0.8) if at.z < 9.6 else 0, silt(at.z)), max(soaked(at.z), max(0, min(1, (-3.4 - at.z) / 2.2)) * 0.75))
                tones(ob, wet, 0.3, dice)
                if i:
                    joints(ob, at_wall)


def joints(ob, m):
    """All mortar has the same grey."""
    layer, back = surface.colours(ob.data), m.inverted() @ ob.matrix_world
    for face in ob.data.polygons:
        if abs((back @ face.center).z + MORTAR) < 0.001:
            for i in face.loop_indices:
                r, _, wet, light_ = layer.data[i].color
                layer.data[i].color = (r, GREY, wet, light_)


def sills():
    """Kerbs that throw the rain clear of the wall below every step back, and corbels that carry the last one."""
    rise = (TOP - LEDGE) / COUNT
    for h in HALVES:
        p = Part('sills')
        for i in range(COUNT + 1):
            near, z = BACK * i, LEDGE + rise * i
            # The lowest one is within reach of a runner on a high deck, so it stays as flat as everything there.
            out, high = (0.03, 0.3) if i == 0 else (0.13, 0.36)
            for m, length in ((facing((0, -FAR - near, 0), Y), END + near), (facing((END + near, FAR + near, 0), -Y), END + near), (facing((END + near, -FAR - near, 0), -X), 2 * (FAR + near))):
                n = round(length / 2.4)
                for k in range(n):
                    p.box((length / n - (0.004 if i else 0.01), high, 0.7), (-(k + 0.5) * length / n, z - high / 2 + 0.012, out - 0.35), STONE, 0 if i else 0.008, h.m @ m, skip='-z')
                if i == COUNT:
                    n = round(length / 2.4)
                    for k in range(n):
                        for t, w in ((0, 0.34), (1, 0.18)):
                            p.box((0.5, 0.3, w + 0.2), (-(k + 0.5) * length / n, z - high - 0.15 - 0.3 * t, w / 2 - 0.1), STONE, 0, h.m @ m, skip='-z')
        ob = p.object()
        ob['light'], ob['texels'] = 'map', 6
        tones(ob, lambda at, n=None: (0.25, 0), 0.3, random.Random(43 + h.team))


def silt(z):
    """What the water leaves on the last blocks that it reached."""
    return 0.62 if FLOOD - 0.3 < z < FLOOD else 0


def unsawn(faces):
    """The faces without those where the stones of the pit stand, see pit(). A skin before a stone takes all of its light and fights it for the pixel."""
    out = []
    for s, n, poly in faces:
        at = middle(poly)
        if abs(n.x) > 0.9 and (abs(abs(at.x) - EDGE) < 0.02 and n.x * at.x > 0 or abs(abs(at.x) - REAR) < 0.02 and n.x * at.x < 0):
            poly = cut(poly, Z, SUMP)[1]                                       # these stones end at the floor of the sump
        elif abs(n.y) > 0.9 and abs(abs(at.y) - PIT) < 0.02 and n.y * at.y < 0:
            poly = cut(poly, X if at.x > 0 else -X, REAR + 0.3)[1]             # it goes on behind the pit, up to the back wall
        if poly:
            out.append((s, n, poly))
    return out


def floors():
    """What the bottom of the shaft and the walks beside a deck are cut from. Slabs lie on top, see rooms.py."""
    place.skin('sump_floor', unsawn(place.faces('ember/sump/floor', 'tide/sump/floor', 'ember/gutter', 'tide/gutter', 'ember/shelf$', 'tide/shelf$', 'ember/back-rake', 'tide/back-rake', keep=lambda s, n, at: 'step' not in s.name and not (n.z > 0.5 and 'shelf' not in s.name))),
               STONE, (-7, -5, -2.5, 0, 2.25), lambda at, n: (0, max(0.15, 0.6 * (1 - (at.z + 5) / 1.2)), max(soaked(at.z), max(0, min(1, (-3.6 - at.z) / 1.6)) * 0.75)), step=1.5, light='map')


def rim():
    """Turf over the last ledge, and a kerb of dressed stone, seen from below against the sky."""
    out = BACK * COUNT + 1.2
    p = Part('rim')
    for h in HALVES:
        for m, length in ((facing((0, -FAR - out + 1.2, 0), Y), END + out + 0.9), (facing((END + out + 0.9, FAR + out - 1.2, 0), -Y), END + out + 0.9), (facing((END + out - 1.2, -FAR - out - 0.9, 0), -X), 2 * (FAR + out + 0.9))):
            n = round(length / 2)
            for k in range(n):
                p.box((length / n - 0.004, 0.42, 1.5), (-(k + 0.5) * length / n, TOP + 0.21, -0.55), STONE, 0, h.m @ m)
    p.object()['texels'] = 5


def pit():
    """Below the walks beside a deck the saw went on. Rails of iron lead the decks."""
    down = (-23, -19, -15.5, -12.5, -10, -7.5, SUMP)
    for h in HALVES:
        dice = random.Random(61 + h.team)
        p = Part(f'pit_{h.name}')
        # `facing` has its x to the right of the wall itself, which is to the left of who looks at it.
        for corner, n, length, heights in (((REAR + 0.3, -PIT, 0), Y, REAR + 0.3 - EDGE, (*down, -2.5, 0.0, 2.25, HEAD)), ((EDGE, PIT, 0), -Y, REAR - EDGE, down),
                                           ((EDGE, -PIT - 0.05, 0), X, 2 * PIT + 0.1, down), ((REAR, PIT + 0.05, 0), -X, 2 * PIT + 0.1, down)):
            blocks(p, h.m @ facing(corner, n), length, heights, dice, thick=0.6)
        ob = p.object()
        ob['light'], ob['texels'] = 'map', 6
        tones(ob, lambda at, n=None: (max(0, min(0.8, (-3 - at.z) / 10)), max(soaked(at.z), max(0, min(1, (-3.6 - at.z) / 2.4)) * 0.75)), 0.3, dice)
        p = Part(f'rails_{h.name}')
        for at, n, top in (((DECK - 4.4, -PIT), Y, HEAD), ((DECK + 4.4, -PIT), Y, HEAD), ((DECK - 4.4, PIT), -Y, SUMP), ((DECK + 4.4, PIT), -Y, SUMP),
                           ((EDGE, -7.4), X, SUMP), ((EDGE, 7.4), X, SUMP), ((REAR, -7.4), -X, SUMP), ((REAR, 7.4), -X, SUMP)):
            m = facing((*at, 0), n)
            long = top + 22
            p.box((0.3, long, 0.03), (0, top - long / 2, 0.015), IRON, 0.004, m, skip='-z', grain='y')
            p.box((0.09, long, 0.2), (0, top - long / 2 , 0.12), 'steel_dark', 0.008, m, skip='-z', grain='y')
            for i in range(24):
                for s in (-1, 1):
                    stud(p, m @ Vector((s * 0.1, top - 0.2 - i * 0.6, 0.03)), n, 0.05, IRON)
        ob = p.object()
        ob.matrix_world = h.m


def shelf():
    """The walk beside the deck: a kerb with an iron nose above the pit, slabs behind it, and the block that somebody climbs."""
    def make(p):
        dice = random.Random(9)
        flagstones(p, grid((EDGE, -PIT - 0.5, REAR, -PIT), (1.9, 0.5)), HEAD, STONE, rng=dice)
        flagstones(p, grid((EDGE, -FAR, REAR, -PIT - 0.5), (1.45, 1.45), bond=True), HEAD, STONE, rng=dice)
        n = 8
        for i in range(n):
            w = (REAR - EDGE) / n
            p.box((w - 0.01, 0.03, 0.2), (EDGE + w * (i + 0.5), -PIT + 0.004, HEAD - 0.1), IRON, 0.006)
            p.box((w - 0.01, 0.16, 0.012), (EDGE + w * (i + 0.5), -PIT - 0.07, HEAD + 0.0), IRON, 0.004, skip='-z')
        # The step.
        c = Vector((DECK, -11.5, HEAD))
        p.box((2.8, 1.8, 0.1), c + Z * 0.05, 'steel_dark', 0.0, skip='-z')
        for i in range(2):
            p.box((1.4 - 0.008, 1.8, 0.06), c + Vector((-0.7 + 1.4 * i, 0, 1.07)), 'steel_tread', 0.006)
        crib(p, c, 2.76, 1.76)
    place.done.update(f'{t}/shelf/step' for t in ('ember', 'tide'))
    dry = {}
    for ob in both('shelf', make):
        tones(ob, lambda at, n=None: (0.15, soaked(at.z) * dry.setdefault((round(at.x / 1.45), round(at.y / 1.45)), random.Random(hash((round(at.x / 1.45), round(at.y / 1.45)))).uniform(0.2, 1.3))), 0.3)


# How deep

# Strokes of the numbers in a box one wide and two high, cut as a stencil for paint would be.
C = 0.22
STROKES = {
    '0': [[(0, C), (0, 2 - C), (C, 2), (1 - C, 2), (1, 2 - C), (1, C), (1 - C, 0), (C, 0), (0, C)]],
    '1': [[(0.15, 1.6), (0.55, 2), (0.55, 0)]],
    '2': [[(0, 1.6), (0, 2 - C), (C, 2), (1 - C, 2), (1, 2 - C), (1, 1.3), (0, 0.25), (0, 0), (1, 0)]],
    '3': [[(0, 2), (1, 2), (0.45, 1.2), (1 - C, 1.2), (1, 1.2 - C), (1, C), (1 - C, 0), (C, 0), (0, C)]],
    '4': [[(0.75, 0), (0.75, 2), (0, 0.6), (1.05, 0.6)]],
    '5': [[(1, 2), (0, 2), (0, 1.15), (1 - C, 1.15), (1, 1.15 - C), (1, C), (1 - C, 0), (C, 0), (0, C)]],
    '6': [[(1, 1.7), (1 - C, 2), (C, 2), (0, 2 - C), (0, C), (C, 0), (1 - C, 0), (1, C), (1, 1.1 - C), (1 - C, 1.1), (0, 1.1)]],
    '7': [[(0, 2), (1, 2), (0.35, 0)]],
    '8': [[(C, 1.1), (0, 1.1 - C), (0, C), (C, 0), (1 - C, 0), (1, C), (1, 1.1 - C), (1 - C, 1.1), (C, 1.1), (0.05, 1.1 + C), (0.05, 2 - C), (C, 2), (1 - C, 2), (0.95, 2 - C), (0.95, 1.1 + C), (1 - C, 1.1)]],
    '9': [[(0, 0.3), (C, 0), (1 - C, 0), (1, C), (1, 2 - C), (1 - C, 2), (C, 2), (0, 2 - C), (0, 0.9 + C), (C, 0.9), (1, 0.9)]],
}


def number(p, text, m, high, mat='enamel_black', lift=0.0):
    """Digits with their foot on the origin of m, from there to the right."""
    k, w = high / 2, high * 0.13
    x = 0.0
    for c in text:
        for line in STROKES[c]:
            for a, b in zip(line, line[1:]):
                d = Vector((b[0] - a[0], b[1] - a[1], 0)) * k
                at = Vector(((a[0] + b[0]) / 2 * k + x, (a[1] + b[1]) / 2 * k + w / 2, lift))
                p.box((d.length + w * 0.75, w, 0.006), (0, 0, 0), mat, 0, m @ Matrix.Translation(at) @ Matrix.Rotation(math.atan2(d.y, d.x), 4, 'Z'), skip='-z')
        x += high * 0.72
    return x


def staff(p, m, low, high):
    """A board with the metres over the floor of the sump, black on white. A double line marks where every flood has ended so far."""
    wide = 0.62
    z = low
    while z < high - 0.01:
        top = min(high, z + 2)
        p.box((wide, top - z - 0.012, 0.03), (0, (z + top) / 2, 0.02), 'enamel_white', 0.006, m, skip='-z')
        for x in (-wide / 2 + 0.05, wide / 2 - 0.05):
            for y in (z + 0.1, top - 0.1):
                stud(p, m @ Vector((x, y, 0.035)), m.to_3x3() @ Z, 0.035, 'steel_dark')
        z = top
    for metre in range(math.ceil(low - SUMP), math.floor(high - SUMP) + 1):
        y = SUMP + metre
        for k, long in ((0, 0.24), (0.25, 0.1), (0.5, 0.17), (0.75, 0.1)):
            if low < y + k < high - 0.02:
                p.box((long, 0.05, 0.006), (-wide / 2 + long / 2 + 0.005, y + k, 0.038), 'enamel_black', 0, m, skip='-z')
        if y + 0.4 < high:
            number(p, str(metre), m @ move(-0.04 if metre < 10 else -0.1, y + 0.08, 0.038), 0.36)
    for y in (FLOOD - 0.035, FLOOD + 0.035):
        p.box((wide + 0.5, 0.035, 0.012), (0, y, 0.042), 'enamel_black', 0, m, skip='-z')


def level():
    """Two staffs in each half: beside the tower on the long wall that the sun reaches for one side and not for the other, and behind the deck."""
    def make(p):
        staff(p, facing((14.2, FAR - 0.004, 0), -Y), SUMP + 0.02, 9.0)
        staff(p, facing((14.2, -FAR + 0.004, 0), Y), HEAD + 0.02, 9.0)
        staff(p, facing((END - 0.004, 4.6, 0), -X), WINCH + 0.02, 9.0)
    both('staff', make)


def rings():
    """One row of ring bolts around the shaft. They held the ropes when the first blocks went up."""
    def ring(p, at, n):
        m = facing(at, n)
        p.box((0.3, 0.3, 0.03), (0, 0, 0.015), IRON, 0.01, m, skip='-z')
        for x in (-0.1, 0.1):
            for y in (-0.1, 0.1):
                stud(p, m @ Vector((x, y, 0.03)), n, 0.045, 'steel_dark')
        p.lathe([(0.055, 0.02), (0.055, 0.08), (0.075, 0.1), (0.075, 0.15), (0.04, 0.17), (0, 0.17)], m, IRON, 10)
        r = 0.17
        p.tube([m @ Vector((r * math.sin(a), -r + 0.02 + r * math.cos(a) - 0.02, 0.115)) for a in (math.pi * 2 * i / 14 for i in range(14))], 0.024, 'steel_dark', 6, closed=True)

    def make(p):
        z = 6.3
        for x in (2.6, 7.4, 17.4, 22.2, 27.0, 31.8):
            ring(p, (x, FAR, z), -Y)
            ring(p, (x, -FAR, z), Y)
        for y in (-9.6, -4.8, 0, 9.6):
            ring(p, (END, y, z), -X)
    both('rings', make)
