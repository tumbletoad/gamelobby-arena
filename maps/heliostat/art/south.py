"""The south: the terrace of mirrors, the colonnade under it, and the Crown, the deck of a great wheel that turns the last mirror of the course to the sun."""
from works import *
from dish import medal
from tower import by_side, cordon
from yard import stone

CROWN, RING = Vector((13, -22, 0)), 4.3


def build():
    terrace()
    colonnade()
    crown_edge()
    crown_below()
    crown_floor()
    piers()


def terrace():
    names = ('field/', 'west yard/', 'east road/')
    ramps = place.find('field/ramp$')
    place.done.update(('west yard/step', 'west yard/step high', 'east road/block'))
    # The sides of the field towards the drop are cut rock, see scarp_cut in far.py.
    faces = place.faces(*names, keep=lambda s, n, at: not (s.name == 'field/east' and (n.x > 0.3 or n.y < -0.9)) and s.name not in ('west yard/step', 'west yard/step high', 'east road/block') and not (n.z > 0.5 and min(abs(s.high.z - UPPER), abs(s.high.z - TOP)) < 0.01) and not (s in ramps and n.z > 0.5) and at.z > -25)
    dark = lambda at, n: (0, max(0.45 * (1 - at.z / 0.5) if 0 <= at.z < 0.5 else 0, 0.4 * (1 - (at.z - UPPER) / 0.5) if UPPER <= at.z < 5 else 0, 0.2 if abs(n.z) > 0.5 else 0), 0)
    place.skin('terrace', faces, stone_or_dado('limestone_block'), (0.5, DADO, UPPER, 5.0, UPPER + DADO), dark, by_side, texels=6)
    dado(faces)
    p = Part('terrace_courses')
    for s in place.find('field/wall', 'field/end wall', 'field/baffle', 'east road/parapet', 'colonnade/parapet'):
        coping(p, s)
    p.object()
    for s in ramps:
        cordon('field_ramp', s, 'limestone', 0.92, 0.016)


def coping(p, s, mat='limestone'):
    """Long stones on a free wall. They stay within three centimetres of it."""
    x, y = s.high.x - s.low.x + 0.05, s.high.y - s.low.y + 0.05
    k = max(1, round(max(x, y) / 1.8))
    for i in range(k):
        t = (i + 0.5) / k - 0.5
        p.box((x / k - 0.008, y, 0.14) if x > y else (x, y / k - 0.008, 0.14), ((s.low.x + s.high.x) / 2 + (t * x if x > y else 0), (s.low.y + s.high.y) / 2 + (0 if x > y else t * y), s.high.z - 0.047), mat, 0.012)


def colonnade():
    """Walls of limewash and seven lamps under iron beams. Whoever stands in here is seen from the road."""
    faces = place.faces('colonnade/', keep=lambda s, n, at: n.z < 0.5 and at.z > -25)
    place.skin('colonnade', faces, lambda s, n, at: 'limewash' if at.z > 0 else 'rock_cut', (0.4, 3.0), lambda at, n: (0, 0.35 * max(0, 1 - at.z / 0.4) if at.z >= 0 else 0, 0), by_side, texels=8)
    p = Part('colonnade_joints')
    for _, n, q in faces:
        q = abs(n.z) < 0.3 and cut(q, Z, 0.0)[1]
        if q and flat(n, q)[1] > 2.6:
            scribed(p, n, q, 99, None)
    p.object()
    back = place.faces('field/east$', keep=lambda s, n, at: n.y > 0.9)
    p = Part('colonnade_iron')
    # The wall in the back belongs to the terrace. Its upper half is a band of glaze.
    for s, n, poly in back:
        poly = cut(poly, Z, 0.0)[1]
        m, w, h = flat(n, poly) if poly else (None, 0, 0)
        if h < 3:
            continue
        for y0, y1, mat, out in ((2.3, 3.0, 'glaze_jade', 0.012), (2.24, 2.3, 'brass_brushed', 0.02), (3.0, 3.06, 'brass_brushed', 0.02), (3.06, 3.98, 'limewash', 0.014)):
            p.box((w, y1 - y0, 0.04), (0, (y0 + y1) / 2 - h / 2, out - 0.02), mat, 0.004, m, skip='-z -x +x')
    for s in place.find('colonnade/pier'):
        for n, poly in s.sides:
            if abs(n.z) > 0.5:
                continue
            m, w, h = flat(n, poly)
            for y, high in ((0.09, 0.18), (3.82, 0.34)):
                p.box((w + 0.02, high, 0.04), (0, y - h / 2, 0.004), 'iron_green', 0.006, m, skip='-z')
                for i in range(4):
                    stud(p, m @ Vector((-w / 2 + w * (i + 0.5) / 4, y - h / 2, 0.024)), n, 0.038, 'iron_green')
    # Beams carry the terrace.
    for x in (5.9, 7.4, 9.7, 11.2, 12.5, 13.8, 15.3, 17.1, 18.6, 20.9):
        p.box((0.16, 5.9, 0.2), (x, -20.0, 3.9), 'iron_green', 0.008, skip='-y +y +z')
        p.box((0.3, 5.9, 0.03), (x, -20.0, 3.79), 'iron_green', 0.006, skip='-y +y')
    p.object()
    for x in (6.7, 11.8, 16.2, 19.8):
        lamp(Vector((x, -22.985, 2.65)), Y)
    for x in (9.7, 15.3, 20.9):
        lamp(Vector((x, -18.41, 2.65)), -Y)
    for x in (6.8, 11.9, 17.0, 20.6):
        fill((x, -20.6, 3.72), (3.4, 3.6), 150, '#fff0de')


def edge_faces():
    return [(s, n, q) for s, n, q in place.faces('crown/deck', 'crown/apron', 'crown/tongue', keep=upright)]


def crown_edge():
    """The rim of the deck is a toothed wheel laid flat: an iron tyre with teeth that hang from it, and brass where they meet the pinions."""
    p, q = Part('crown_tyre'), Part('crown_teeth')
    for s, n, poly in edge_faces():
        m, w, h = flat(n, poly)
        if h < 0.4 or w < 0.3:
            continue
        p.box((w + 0.03, 0.38, 0.05), (0, h / 2 - 0.31, 0.003), 'iron_green', 0.008, m, skip='-z -y')
        p.box((w + 0.04, 0.12, 0.07), (0, h / 2 - 0.064, -0.008), 'limestone', 0.012, m, skip='-z')
        p.box((w + 0.04, 0.035, 0.03), (0, h / 2 - 0.14, 0.012), 'brass_brushed', 0.005, m, skip='-z')
        # It ends at the underside of the deck. A part inside the deck would lie in the dark and draw a black line along the edge that one sees.
        p.box((w, 0.035, 0.34), (0, -h / 2 - 0.0175, -0.15), 'iron_green', 0.008, m, skip='+y')
        k = max(1, round(w / 0.62))
        for i in range(k):
            x = -w / 2 + w * (i + 0.5) / k
            q.slab([(-0.21, 0.0), (-0.21, -0.12), (-0.12, -0.46), (0.12, -0.46), (0.21, -0.12), (0.21, 0.0)], 0.2, m @ move(x, -h / 2 - 0.03, -0.11), 'iron_green', 0.012)
            q.box((0.2, 0.05, 0.206), (x, -h / 2 - 0.42, -0.11), 'brass_brushed', 0.006, m)
            for y in (-0.38, -0.22):
                stud(p, m @ Vector((x, h / 2 + y, 0.028)), n, 0.05, 'iron_green')
    p.object()
    q.object()


def crown_below():
    """What one sees from the terrace: girders, a turning ring with its spokes, and pinions on the piers that drive the teeth."""
    # The pale floor throws light up into the machine.
    fill((CROWN.x, CROWN.y, 4.7), (9, 8), 170, '#fff0de').rotation_euler = (math.pi, 0, 0)
    faces = place.faces('crown/deck', 'crown/apron', 'crown/tongue', keep=lambda s, n, at: n.z < -0.5)
    # The tongue runs on into the deck, so its underside ends where the one of the deck begins.
    deck_ = next(q for n, q in place.find('crown/deck')[0].sides if n.z < -0.5)[::-1]
    faces = [(s, n, r) for s, n, q in faces for r in ([p[::-1] for p in beside(q[::-1], deck_)] if s.name == 'crown/tongue' else [q])]
    place.skin('crown_below', faces, 'iron_cream', texels=5)
    p = Part('crown_ring')
    high = 8.5
    for r, wide, deep in ((3.6, 0.34, 0.3), (1.2, 0.3, 0.34)):
        p.lathe([(r - wide / 2, high), (r - wide / 2, high - deep), (r + wide / 2, high - deep), (r + wide / 2, high)], Matrix.Translation((CROWN.x, CROWN.y, 0)), 'iron_green', 48, exact=True)
        p.lathe([(r - 0.05, high - deep - 0.012), (r + 0.05, high - deep - 0.012)], Matrix.Translation((CROWN.x, CROWN.y, 0)), 'brass_brushed', 48, exact=True)
    p.lathe([(1.05, high - 0.05), (0, high - 0.05)][::-1], Matrix.Translation((CROWN.x, CROWN.y, 0)), 'steel_dark', 32, exact=True)
    for i in range(12):
        m = Matrix.Translation((CROWN.x, CROWN.y, high)) @ turn('Z', i * 30 + 15)
        p.box((2.2, 0.05, 0.22), (2.4, 0, -0.11), 'iron_green', 0.006, m, skip='-x +x +z')
        p.box((2.2, 0.18, 0.03), (2.4, 0, -0.22), 'iron_green', 0.006, m, skip='-x +x')
    for i in range(48):
        a = i * math.pi / 24
        stud(p, (CROWN.x + 3.72 * math.cos(a), CROWN.y + 3.72 * math.sin(a), high - 0.3), -Z, 0.05, 'iron_green')
    # Girders from pier to pier, and rollers on which the ring runs.
    for a, b in (((8.2, -17.8), (17.0, -18.6)), ((9.4, -26.2), (17.8, -26.2)), ((8.2, -17.8), (9.4, -26.2)), ((17.0, -18.6), (17.8, -26.2))):
        a, b = Vector((*a, 0)), Vector((*b, 0))
        d = b - a
        f = Matrix.Translation((a + b) / 2) @ turn('Z', math.degrees(math.atan2(d.y, d.x)))
        p.box((d.length - 1.1, 0.06, 0.4), (0, 0, high - 0.2), 'iron_green', 0.006, f, skip='-x +x +z')
        p.box((d.length - 1.1, 0.3, 0.035), (0, 0, high - 0.41), 'iron_green', 0.006, f, skip='-x +x')
    for k in range(4):
        c = compass(k * 90 + 45, 3.6, high - 0.42, CROWN)
        f = facing(c, compass(k * 90 + 45, 1))
        p.lathe([(0.0, -0.22), (0.16, -0.22), (0.17, -0.2), (0.17, 0.2), (0.16, 0.22), (0, 0.22)], f, 'steel_dark', 16)
    p.object()
    # Pinions with their shafts: where on the edge they stand, the way out, and how far the shaft runs back to its pier.
    p = Part('crown_shafts')
    for x, y, way, long in ((7.0, -18.25, -X, 0.7), (9.4, -27.5, -Y, 0.75), (17.8, -27.5, -Y, 0.75), (19.0, -26.45, X, 0.65), (19.0, -20.2, X, 1.6)):
        c = Vector((x, y, 7.62)) - way * 0.11
        kit.place('gear_2m', c, math.degrees(math.atan2(way.y, way.x)), 0.56, lod=2)
        m = facing(c, way)
        p.lathe([(0.0, -long), (0.07, -long), (0.07, 0.1), (0.1, 0.12), (0.1, 0.17), (0.0, 0.19)], m, 'steel_dark', 14)
        p.box((0.34, 0.95, 0.12), (0, 0.42, -long + 0.12), 'iron_green', 0.012, m)
        p.lathe([(0.15, -long + 0.04), (0.17, -long + 0.08), (0.17, -long + 0.24), (0.15, -long + 0.28)], m, 'brass_brushed', 16)
    p.object()


def crown_floor():
    """Worn stones point to the middle of the light, as in the Dish. Sixteen rays of brass make the deck a crown from above."""
    p = Part('crown_floor')
    for r0, r1, n in ((0.95, 2.6, 16), (2.6, RING, 32)):
        for i in range(n):
            a, b = i * 360 / n, (i + 1) * 360 / n
            q = [compass(b, r0, 0, CROWN), compass(a, r0, 0, CROWN), compass(a, r1, 0, CROWN), compass(b, r1, 0, CROWN)]
            stone(p, q if area(q).z > 0 else q[::-1], 'paving', TOP)
    quiet(tones(p.object(), None, 0.28, rng))
    p = Part('crown_rays')
    for i in range(16):
        a = i * 22.5
        long = 1.5 if i % 4 == 0 else 1.0
        while long > 0.2 and abs(place.ground(*compass(a, RING + long, 0, CROWN)[:2], TOP + 0.5)[0] - TOP) > 0.02:
            long -= 0.05
        p.slab([(0, -0.07), (long, -0.008), (long, 0.008), (0, 0.07)], 0.03, Matrix.Translation(compass(a, RING, TOP - 0.008, CROWN)) @ turn('Z', -a), 'brass_brushed', 0.003, back=False)
    from yard import band
    band(p, CROWN, RING, 0.06, TOP + 0.002, 'brass_brushed', 32)
    # Sixteen stones meet thirty-two here. The ring covers the gap between their sides.
    band(p, CROWN, 2.575, 0.1, TOP + 0.002, 'brass_brushed', 32)
    p.object()
    medal(Vector((CROWN.x, CROWN.y, TOP - 0.004)), 'crown_medal', 0.94)


def ring():
    return [compass(-i * 360 / 32, RING, 0, CROWN) for i in range(32)]


def piers():
    faces = place.faces('crown/pier', keep=upright)
    place.skin('crown_piers', faces, stone_or_dado('limestone_block', 'ashlar'), (5.0, UPPER + DADO), lambda at, n: (0, 0.45 * max(0, 1 - (at.z - UPPER) / 0.5), 0), by_side, texels=8)
    dado(faces, UPPER, pale='ashlar')
    p = Part('crown_pier_iron')
    for s in place.find('crown/pier'):
        for n, poly in s.sides:
            if abs(n.z) > 0.5:
                continue
            m, w, h = flat(n, poly)
            p.box((w + 0.03, 0.3, 0.04), (0, h / 2 - 0.55, 0.006), 'iron_green', 0.006, m, skip='-z')
            for i in range(4):
                stud(p, m @ Vector((-w / 2 + w * (i + 0.5) / 4, h / 2 - 0.55, 0.026)), n, 0.045, 'iron_green')
        c = Vector(((s.low.x + s.high.x) / 2, (s.low.y + s.high.y) / 2, 0))
        lamp(Vector((c.x + math.copysign(0.605, CROWN.x - c.x), c.y, 7.0)), Vector((math.copysign(1, CROWN.x - c.x), 0, 0)))
    p.object()
    fill((CROWN.x, CROWN.y, 8.0), (7, 6), 260, '#ffe4c4')
    for name in ('crown/stair east', 'crown/stair west'):
        for s in place.find(name):
            cordon(s.name.replace('/', '_').replace(' ', '_'), s, 'limestone', 0.74, 0.02)
            cheeks = [f for f in place.seen(s) if abs(f[1].z) < 0.5]
            place.skin('crown_cheeks', cheeks, stone_or_dado('limestone_block'), (5.0, UPPER + DADO), grime(UPPER, 9, 0.5, 0), by_side)
            dado(cheeks, UPPER)
