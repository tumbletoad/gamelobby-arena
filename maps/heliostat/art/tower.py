"""The furnace tower: the Hearth with its gates, the Ring above it, the gallery outside, and the head that throws the light."""
from works import *

# Sides count from the east over the south, 45 degrees each: 2 south, 4 west, 5 north-west, 6 north, 7 north-east.
GATES, WINDOWS = {0: 4.4, 1: 4.4, 2: 4.4, 3: 4.4, 4: 4.4, 6: 4.4}, {0: 3.6, 2: 3.6, 4: 3.2, 6: 3.6}
GALLERY = (2, 3, 4, 5, 6)
HEAD = 38.0


def build():
    walls()
    courses()
    gates()
    belts()
    ring()
    ceiling()
    gallery()
    stairs()
    neck()
    lights()
    lantern()


def by_side(at, n, s):
    """Texture coordinates along the side that a wall belongs to, so that its blocks meet at the corners."""
    return at.dot(Vector((-n.y, n.x, 0))), at.z


def walls():
    outer = lambda s, n, at: upright(s, n, at)
    see = lambda at, n: (0, max(0.5 * (1 - at.z / 0.7) if at.z < 1 else 0, 0.45 * (1 - abs(at.z - 8.4) / 0.9), 0.35 * (1 - abs(at.z - 3.9) / 0.6), 0), 0)
    place.skin('tower_walls', place.faces('tower/hearth', 'tower/ring ', keep=lambda s, n, at: outer(s, n, at) and 'floor' not in s.name), lambda s, n, at: 'ashlar' if below(at) < DADO and (at.z < 4 or n.dot(at - TOWER) < 0) else 'limestone_block', (0.7, DADO, 3.3, 5.2, UPPER + DADO, 7.5), see, by_side)
    place.skin('tower_shaft', place.faces('tower/shaft', keep=lambda s, n, at: n.z < 0.5), 'limestone_block', (9.6, 12.2), see, by_side)
    place.skin('tower_heads', place.faces('tower/hearth', 'tower/ring ', keep=lambda s, n, at: abs(n.z) > 0.5 and 'floor' not in s.name), 'limestone_block')


def courses():
    """The pale stone inside is cut large and laid in two courses."""
    p = Part('tower_courses')
    for r, z0, holes in ((6.1, 0.0, GATES), (6.7, UPPER, WINDOWS)):
        for k in range(8):
            m, half = side(k, r)
            m = m @ turn('Y', 180)
            hole, frame = holes.get(k, 0) / 2, 0.3 if z0 == 0 else 0.2
            for x0, x1 in ((-half, -hole - frame), (hole + frame, half)) if hole else ((-half, half),):
                w = x1 - x0
                if w < 0.5:
                    continue
                low, high = 0.27, DADO - 0.09
                mid = (low + high) / 2
                p.box((w, 0.012, 0.004), ((x0 + x1) / 2, z0 + mid, 0.001), 'joint', 0, m, skip='-z -x +x -y +y')
                n = max(1, round(w / 1.3))
                for y, shift in ((mid - (high - low) / 4, 0.0), (mid + (high - low) / 4, 0.5)):
                    for i in range(n + 1):
                        x = x0 + w * (i + shift) / n
                        if x0 + 0.1 < x < x1 - 0.1:
                            p.box((0.012, (high - low) / 2, 0.004), (x, z0 + y, 0.001), 'joint', 0, m, skip='-z -x +x -y +y')
                if z0:
                    # The same foot and the same dark line as on the floor below, see gates().
                    p.box((w, 0.3, 0.045), ((x0 + x1) / 2, z0 + 0.12, 0), 'limestone', 0.012, m, skip='-z -y')
                    p.box((w, 0.09, 0.045), ((x0 + x1) / 2, z0 + DADO - 0.045, -0.002), 'glaze_petrol', 0.006, m, skip='-z')
    p.object()


def gates():
    """Iron portals around the openings, and a stone foot between them."""
    p = Part('tower_gates')
    q = Part('tower_foot')
    for k in range(8):
        for r, sign in ((7.5, 1), (6.1, -1)):
            m, half = side(k, r)
            if sign < 0:
                m = m @ turn('Y', 180)
            wide = GATES.get(k, 0) / 2
            for s in (-1, 1):
                w = half - wide - 0.3 if wide else half
                if w > 0.1:
                    x = s * (wide + 0.3 + w / 2) if wide else s * w / 2
                    q.box((w, 0.3, 0.045), (x, 0.12, 0.0), 'limestone', 0.012, m, skip='-z -y')
                    q.box((w, 0.09, 0.045), (x, DADO - 0.045, -0.002), 'glaze_petrol', 0.006, m, skip='-z')
                if wide:
                    # A post on each side, and the plate that lines the opening.
                    p.box((0.3, 3.53, 0.036), (s * (wide + 0.15), 1.735, 0.006), 'iron_green', 0.006, m, grain='y', skip='-z -y')
                    for i in range(13):
                        for x in (0.07, 0.23):
                            stud(p, m @ Vector((s * (wide + x), 0.2 + 3.1 * i / 12, 0.023)), m.to_3x3() @ Z, 0.036, 'iron_green')
            if wide:
                p.box((2 * wide + 0.6, 0.51, 0.036), (0, 3.755, 0.008), 'iron_green', 0.006, m, skip='-z')
                for i in range(17):
                    for y in (3.58, 3.92):
                        stud(p, m @ Vector((-wide - 0.2 + (2 * wide + 0.4) * i / 16, y, 0.025)), m.to_3x3() @ Z, 0.036, 'iron_green')
                p.lathe([(0.2, 0), (0.2, 0.012), (0.165, 0.022), (0.15, 0.014), (0.09, 0.014), (0.05, 0.026), (0, 0.028)], m @ Matrix.Translation((0, 3.75, 0.024)), 'brass_brushed', 24, exact=True)
        if k in GATES:
            m, half = side(k, 6.8)
            wide = GATES[k] / 2
            for s in (-1, 1):
                p.box((0.02, 3.53, 1.42), (s * (wide - 0.004), 1.735, 0), 'iron_green', 0.004, m, grain='y', skip='-y ' + ('+x' if s > 0 else '-x'))
                clad(p, m @ move(s * (wide - 0.014), 1.735, 0) @ turn('Y', -90 * s), 1.38, 3.49, 'iron_green', 0.13, 0.01, (1, 3), 0.24, 0.032)
            p.box((2 * wide, 0.02, 1.42), (0, 3.496, 0), 'iron_green', 0.004, m, skip='+y')
    p.object()
    surface.mark(q.object(), lambda at, n: (0, max(0, 0.7 * (1 - at.z / 0.6)), 0))
    # The side towards the wheel of the Throat is closed. A door of iron shows where the machine sits.
    p = Part('throat_machine')
    m, half = side(5, 7.5)
    clad(p, m @ move(0, 1.75, 0), 3.9, 3.1, 'iron_green', 0.16, 0.02, (3, 2), 0.2, 0.036)
    p.box((3.9, 3.1, 0.02), (0, 1.75, 0.0), 'iron_bone', 0, m, skip='-z')
    p.object()


def belts():
    """The floor of the Ring shows outside as a riveted belt, the upper cornice as two."""
    p = Part('tower_belts')
    for k in range(8):
        m, half = side(k)
        for y0, y1, out in ((4.0, 4.5, 0.028), (8.06, 8.46, 0.024)):
            p.box((2 * half + 0.02, y1 - y0, 0.05), (0, (y0 + y1) / 2, out - 0.025), 'iron_green', 0.006, m, skip='-z -x +x')
            n = 14
            for i in range(n):
                for y in (y0 + 0.07, y1 - 0.07):
                    stud(p, m @ Vector((-half + 2 * half * (i + 0.5) / n, y, out)), m.to_3x3() @ Z, 0.034, 'iron_green')
        p.box((2 * half + 0.02, 0.05, 0.03), (0, 4.477, 0.028), 'brass_brushed', 0.004, m, skip='-z -x +x')
        # Angles on the corners.
        c = compass(k * 45 + 22.5, 7.5 / math.cos(math.pi / 8), 0, TOWER)
        n = (c - TOWER).normalized(); n.z = 0
        for y0, y1 in ((0.0, 4.0), (4.5, 8.06), (9.0 if k in (2, 3, 4, 5) else 8.46, 12.55)):
            for s in (-1, 1):
                f = facing(c, compass(k * 45 + 22.5 - s * 22.5, 1))
                p.box((0.22, y1 - y0, 0.03), (s * 0.11, (y0 + y1) / 2, 0.01), 'iron_green', 0.005, f, grain='y', skip='-z')
                for i in range(int((y1 - y0) / 0.56)):
                    stud(p, f @ Vector((s * 0.13, y0 + 0.2 + i * 0.56, 0.025)), f.to_3x3() @ Z, 0.034, 'iron_green')
        # Under the cornice the tower wears the glaze of the Dish, between two lines of brass.
        for mat, y, h, out in (('glaze_jade', 11.95, 0.62, 0.014), ('brass_brushed', 11.62, 0.045, 0.024), ('brass_brushed', 12.28, 0.045, 0.024)):
            p.box((2 * half - 0.4, h, 0.05), (0, y, out - 0.025), mat, 0.004, m, skip='-x +x -z')
        # The cornice of the shaft lies above everybody's head.
        for y0, y1, out in ((12.45, 12.65, 0.07), (12.65, 12.85, 0.16), (12.85, 13.0, 0.26)):
            grown = (7.5 + out) * math.tan(math.pi / 8)
            p.box((2 * grown, y1 - y0, out + 0.1), (0, (y0 + y1) / 2, out / 2 - 0.05), 'limestone', 0.015, m, skip='-x +x -z')
    p.object()


def ring():
    """The upper floor inside: iron plates around the hole that the light falls through."""
    from yard import band
    floors = place.faces('tower/ring floor')
    # Beams as deep as the floor carry it, so its plates lie higher.
    deck('ring_deck', floors, 0.1)
    p = Part('ring_irons')
    for k in range(8):
        inner, half = side(k, 2.7)
        m = inner @ turn('Y', 180)
        # Dark and plain. The only bright line on this floor is the edge of the light.
        p.box((2 * half + 0.03, 0.5, 0.05), (0, 4.25, 0.004), 'steel_dark', 0.006, m, skip='-x +x')
        n = 10
        for i in range(n):
            for y in (4.08, 4.42):
                stud(p, m @ Vector((-half + 2 * half * (i + 0.5) / n, y, 0.028)), m.to_3x3() @ Z, 0.034, 'steel_dark')
        # Beams run to the wall.
        for t in (-0.92, 0.0):
            a, b = side(k, 2.7), side(k, 6.7)
            p0, p1 = a[0] @ Vector((t * a[1], 0, 0)), b[0] @ Vector((t * b[1], 0, 0))
            d = p1 - p0
            f = Matrix.Translation((p0 + p1) / 2 + Z * 4.24) @ turn('Z', math.degrees(math.atan2(d.y, d.x)))
            p.box((d.length, 0.012, 0.42), (0, 0, 0), 'iron_green', 0, f, skip='-x +x')
            p.box((d.length, 0.14, 0.02), (0, 0, -0.2), 'iron_green', 0.003, f, skip='-x +x')
            seam(p, p0, p1)
        for r in (4.0, 5.4):
            m, half = side(k, r)
            p.box((2 * half, 0.012, 0.1), (0, 4.05, 0), 'iron_green', 0.003, m, skip='-x +x')
            p.box((2 * half, 0.06, 0.012), (0, 4.08, 0), 'iron_green', 0, m, skip='-x +x')
    # A dark ring lies flush in the plates where the light ends, so that its edge shows up here as well. It is a little wider than the rim and the line of the holder.
    band(p, TOWER, LIGHT - 0.12, 0.48, UPPER, 'steel_dark', 96, 0.002)
    p.object()
    # Frames in the openings. They stand out of the stone by three millimetres on the inside.
    p = Part('ring_frames')
    for k, wide in WINDOWS.items():
        for r, flip_ in ((7.5, 0), (6.7, 180)):
            m, half = side(k, r)
            m = m @ turn('Y', flip_)
            for s in (-1, 1):
                p.box((0.203, 3.397, 0.032), (s * (wide / 2 + 0.0985), 6.1985, 0.008), 'iron_green', 0.005, m, grain='y', skip='-z')
                for i in range(11):
                    stud(p, m @ Vector((s * (wide / 2 + 0.1), 4.7 + 3.0 * i / 10, 0.024)), m.to_3x3() @ Z, 0.036, 'iron_green')
            p.box((wide + 0.4, 0.203, 0.032), (0, 7.9985, 0.008), 'iron_green', 0.005, m, skip='-z')
    p.object()


def ceiling():
    """The Ring looks up into the throat of the furnace: sixteen ribs run to a round eye, through which the light falls."""
    p = Part('ring_ceiling')
    high = 8.5
    for i in range(16):
        k, odd = divmod(i, 2)
        # Every second rib meets a corner.
        end = 6.7 / math.cos(math.pi / 8) if odd else 6.7
        d = compass(i * 22.5, 1)
        f = facing(Vector((TOWER.x, TOWER.y, high)) + d * (2.2 + end) / 2, -Z, d)
        # Nobody sees the top of the lower plate. Its dark would spread to the narrow sides, which share its patch of the light map.
        p.box((0.05, end - 2.2, 0.2275), (0, 0, 0.11375), 'iron_green', 0.006, f, grain='y', skip='-z +z -y +y')
        p.box((0.2, end - 2.2, 0.025), (0, 0, 0.24), 'iron_green', 0.005, f, grain='y', skip='-z -y +y')
    for r, wide in ((4.4, 0.16),):
        p.lathe([(r + wide, high - 0.2), (r + wide, high - 0.23), (r - wide, high - 0.23), (r - wide, high - 0.2)][::-1], Matrix.Translation((TOWER.x, TOWER.y, 0)), 'iron_green', 16, exact=True)
    m = Matrix.Translation((TOWER.x, TOWER.y, high)) @ turn('X', 180)
    p.lathe([(2.5, 0.0), (2.5, 0.2), (2.42, 0.28), (2.2, 0.3), (2.12, 0.24), (2.05, 0.08)], m, 'iron_green', 48)
    p.lathe([(2.12, 0.22), (2.1, 0.27), (1.98, 0.27), (1.95, 0.06)], m, 'brass_brushed', 48)
    p.lathe([(1.97, 0.05), (0, 0.05)], m, 'oculus', 48)
    for i in range(8):
        p.box((0.05, 1.95, 0.05), (0, 0.98, 0.07), 'iron_green', 0.006, m @ turn('Z', i * 45), skip='-z')
    for i in range(32):
        a = i * math.pi / 16
        stud(p, m @ Vector((2.31 * math.cos(a), 2.31 * math.sin(a), 0.295)), -Z, 0.05, 'iron_green')
    p.object()


def gallery():
    slabs = place.faces('tower/gallery', 'tower/balcony', 'span/deck', 'bellows/landing', 'bellows/span')
    deck('gallery_deck', slabs)
    # The landing is thinner than the balcony that it leans on. It cuts the edge there, so that the edge keeps its height beside it and a strip shows below it.
    # The strip ends a little inside the landing, whose drawn underside lies two centimetres higher than the solid one.
    s, landing = place.find('tower/balcony')[0], place.find('bellows/landing')[0]
    free, rest = cut(next(q for n, q in s.sides if n.x > 0.99), Y, landing.low.y)
    slabs = [f for f in slabs if f[0] is not s or f[1].x < 0.99] + [(s, X, free), (s, X, cut(rest, Z, landing.low.z + 0.03)[0])]
    p = Part('gallery_irons')
    for s, n, poly in slabs:
        if abs(n.z) > 0.5:
            continue
        m, w, h = flat(n, poly)
        # Where two decks meet only a sliver of the side shows.
        if w < 0.02 or h < 0.05 or n.dot((TOWER - middle(poly)).normalized()) > 0.9 and 'gallery' in s.name:
            continue
        # Floors and their undersides end at the same heights, so the iron keeps two millimetres away from both.
        p.box((w + 0.01, h - 0.004, 0.03), (0, 0, -0.008), 'iron_green', 0.005, m, skip='-x +x +y')
        p.box((w + 0.01, 0.04, 0.10), (0, -h / 2 + 0.018, -0.05), 'iron_green', 0.004, m, skip='-x +x')
        if h < 0.2:
            continue
        p.box((w + 0.01, 0.045, 0.05), (0, h / 2 - 0.02, -0.012), 'brass_brushed', 0.004, m, skip='-x +x')
        k = max(1, round(w / 0.24))
        for i in range(k):
            stud(p, m @ Vector((-w / 2 + w * (i + 0.5) / k, -h / 2 + 0.1, 0.007)), n, 0.034, 'iron_green')
    # Joists under the plates, 1.2 metres apart.
    for name in ('tower/gallery', 'tower/balcony', 'span/deck', 'bellows/landing', 'bellows/span'):
        for s in place.find(name):
            joists(p, s)
    p.object()
    for k in (*GALLERY, 7):
        a = k * 45 - 22.5
        kit.place('bracket_arch_2m', compass(a, 7.5 / math.cos(math.pi / 8), 8.46, TOWER), -a, lod=1)
    for s in place.find('tower/shield'):
        place.skin('gallery_shield', place.faces(s.name + '$', keep=lambda s, n, at: n.z > -0.5), 'iron_bone')
        q = Part('gallery_shield_iron')
        for n, poly in s.sides:
            if abs(n.z) < 0.5:
                m, w, h = flat(n, poly)
                clad(q, m, w, h, 'iron_green', 0.1, 0.012, (max(1, round(w / 1.2)), 1), 0.2, 0.03)
                q.box((w, 0.04, 0.02), (0, h / 2 - 0.02, 0.012), 'brass_brushed', 0.004, m, skip='-z')
        q.object()


def joists(p, s):
    """Where two plates of a deck meet, across its shorter side: a flat iron below them, which ends where shots stop, and the strip on top."""
    n, poly = next((n, q) for n, q in s.sides if n.z > 0.5)
    best = max(zip(poly, poly[1:] + poly[:1]), key=lambda e: (e[1] - e[0]).length)
    d = (best[1] - best[0]).normalized()
    across = d.cross(Z).normalized()
    lo, hi = min(v.dot(d) for v in poly), max(v.dot(d) for v in poly)
    for i in range(1, round((hi - lo) / 1.2)):
        at = lo + (hi - lo) * i / round((hi - lo) / 1.2)
        line = [v for v in _crossing(poly, d, at)]
        if len(line) != 2 or (line[0] - line[1]).length < 0.3:
            continue
        a, b = line
        f = Matrix.Translation((a + b) / 2 - Z * (s.high.z - s.low.z)) @ turn('Z', math.degrees(math.atan2((b - a).y, (b - a).x)))
        p.box(((b - a).length - 0.04, 0.12, 0.022), (0, 0, 0.012), 'iron_green', 0.003, f, skip='-x +x +z')
        seam(p, a, b)


def seam(p, a, b):
    """A flat bar over the joint of two plates, held by rivets at its ends."""
    d = b - a
    f = Matrix.Translation((a + b) / 2) @ turn('Z', math.degrees(math.atan2(d.y, d.x)))
    p.box((d.length - 0.06, 0.09, 0.02), (0, 0, -0.006), 'steel_dark', 0.004, f, skip='-z -x +x')
    for s in (-1, 1):
        for e in (0.1, 0.32):
            stud(p, f @ Vector((s * (d.length / 2 - e), 0, 0.004)), Z, 0.032, 'steel_dark')


def _crossing(poly, d, at):
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        x, y = a.dot(d) - at, b.dot(d) - at
        if x * y < 0:
            out.append(a.lerp(b, x / (x - y)))
    return out


def cordon(name, s, mat='limestone', step=0.62, proud=0.026):
    """A stepped slope: long stones that each lean back a little, so their noses give the foot a hold."""
    n, poly = max(((n, q) for n, q in s.sides if n.z > 0.5), key=lambda e: area(e[1]).length)
    place.done.add(s.name)
    up = Vector((-n.x, -n.y, 0)).normalized()
    up = (up - n * up.dot(n)).normalized()                              # climbs along the slope
    right = up.cross(n)
    c = middle(poly)
    lo, hi = min((v - c).dot(up) for v in poly), max((v - c).dot(up) for v in poly)
    left, far = min((v - c).dot(right) for v in poly), max((v - c).dot(right) for v in poly)
    m = Matrix((right, up, n)).transposed().to_4x4()
    m.translation = c
    p = Part(name)
    k = round((hi - lo) / step)
    size = (hi - lo) / k
    lean = math.degrees(math.atan2(proud, size))
    # What one sees through the joints.
    dim(sheet(name + '_bed', [[v - n * 0.05 for v in poly]], 'joint'))
    for i in range(k):
        y = lo + size * (i + 0.5)
        split = 0.5 + (0.12 if i % 2 else -0.12)
        x = left + (far - left) * split
        for x0, x1 in ((left, x), (x, far)):
            p.box((x1 - x0 - 0.007, size - 0.004, 0.09), ((x0 + x1) / 2, y, -0.045 + proud / 2 - 0.002), mat, 0.010, m @ Matrix.Translation((0, y, 0)) @ turn('X', -lean) @ Matrix.Translation((0, -y, 0)), skip='-z')
    ob = tones(p.object(), lambda at: (0.25, 0), 0.4, rng)
    return ob


def stairs():
    for name in ('tower/stair low', 'court/stair$'):
        for s in place.find(name):
            cordon(s.name.replace('/', '_'), s)
            cheeks = [f for f in place.seen(s) if abs(f[1].z) < 0.5]
            place.skin('stair_cheeks', cheeks, stone_or_dado('limestone_block', 'ashlar'), (0.5, DADO), grime(0, 4.5, 0.45, 0))
            dado(cheeks, 0.0, pale='ashlar')
    for s in place.find('tower/stair high'):
        cordon('stair_high', s, 'steel_tread', 0.5, 0.02)
        flight(s)
    s = place.find('tower/column')[0]
    place.skin('tower_column', reach(place.faces(s.name, keep=upright), 4.0), stone_or_dado('limestone_block', 'ashlar'), (0.6, DADO), grime(0, 4, 0.5, 0.3))


def flight(s, back=0.14):
    """A hanging stair, built like the gallery beside it: beams along both edges, ribs across, a plate between them, and brackets on the wall of the tower.
    The lower edges of the iron lie where the solid ends, the plate lies above them."""
    p = Part('flight')
    for _, n, poly in place.seen(s):
        if abs(n.z) > 0.3:
            continue
        m, w, h = flat(n, poly)
        # Its sides are slanted, so the parts follow the edges and not the box around them.
        q = [m.inverted() @ v for v in poly]
        p.slab([(v.x, v.y) for v in q], 0.03, m @ move(0, 0, -0.008), 'iron_green', 0.005)
        edges = sorted((((a + b) / 2, b - a) for a, b in zip(q, q[1:] + q[:1]) if abs((b - a).x) > w * 0.6), key=lambda e: e[0].y)
        for (c, d), inwards, high, mat in zip((edges[0], edges[-1]), (1, -1), (0.05, 0.045), ('iron_green', 'brass_brushed')):
            f = m @ Matrix.Translation(c) @ turn('Z', math.degrees(math.atan2(d.y, d.x)))
            up = 1 if abs(math.degrees(math.atan2(d.y, d.x))) < 90 else -1
            # It covers the edge of the side and stands out of it by two millimetres.
            p.box((d.length, high, 0.046), (0, inwards * up * (high / 2 - 0.002), -0.002), mat, 0.004, f, skip='-x +x')
            for i in range(int(d.length / 0.3)):
                stud(p, f @ Vector((-d.length / 2 + 0.15 + i * 0.3, inwards * up * 0.1, 0.007)), n, 0.034, 'iron_green')
    n, poly = min(((n, q) for n, q in s.sides), key=lambda e: e[0].z)
    up = (Z - n * n.z).normalized()
    if up.z < 0:
        up = -up
    right = up.cross(n)
    c = middle(poly)
    m = Matrix((right, up, n)).transposed().to_4x4()
    m.translation = c
    wide = max(abs((v - c).dot(right)) for v in poly)
    long = max(abs((v - c).dot(up)) for v in poly)
    p.box((2 * wide - 0.05, 2 * long - 0.02, 0.02), (0, 0, -back), 'iron_bone', 0, m, grain='y', skip='-z -x +x -y +y')
    for t in (-1, 1):
        p.box((0.2, 2 * long, 0.02), (t * (wide - 0.1), 0, -0.012), 'iron_green', 0.004, m, grain='y', skip='-y +y')
        p.box((0.016, 2 * long, back), (t * (wide - 0.12), 0, -back / 2), 'iron_green', 0, m, grain='y', skip='-y +y +z -z')
    k = round(2 * long / 1.2)
    for i in range(k + 1):
        y = -long + 0.07 + (2 * long - 0.14) * i / k
        p.box((2 * wide - 0.4, 0.12, 0.018), (0, y, -0.012), 'iron_green', 0.003, m, skip='-x +x')
        p.box((2 * wide - 0.24, 0.014, back), (0, y, -back / 2), 'iron_green', 0, m, skip='-x +x +z -z')
    for x in (-wide / 3, wide / 3):
        p.box((0.09, 2 * long, 0.016), (x, 0, -0.03), 'iron_green', 0.003, m, grain='y', skip='-y +y')
    p.object()
    # Brackets carry the upper half from the wall. Lower down they would hang before the heads of the yard.
    a = 45.0
    out = (compass(a, 1) - compass(a, 0)).normalized()
    for share_ in (0.36, 0.78):
        at = c + up * long * share_
        at += out * (7.5 - (at - TOWER).dot(out))
        kit.place('bracket_arch_2m', Vector((at.x, at.y, at.z - 0.03)), -a, lod=1)


def neck():
    """The stone narrows to the head. Eight iron ribs and three belts hold it."""
    slope = place.faces('tower/neck', keep=lambda s, n, at: n.z < 0.9)
    place.skin('tower_neck', slope, 'limestone_block', (16, 20, 24, 28), lambda at, n: (0, max(0, 0.5 * (at.z - 24) / 6, 0.4 * (1 - (at.z - 13) / 1.5)), 0), by_side, texels=8)
    place.faces('tower/neck')
    p = Part('neck_iron')
    r0, r1 = 7.5 / math.cos(math.pi / 8), 4.6 / math.cos(math.pi / 8)
    radius = lambda z: r0 + (r1 - r0) * (z - 13) / 17
    for k in range(8):
        a = k * 45 + 22.5
        foot, top = compass(a, r0 + 0.02, 13, TOWER), compass(a, r1 + 0.02, 30, TOWER)
        d = (top - foot).normalized()
        out = compass(a, 1).normalized()
        out = (out - d * out.dot(d)).normalized()
        m = Matrix((d.cross(out), d, out)).transposed().to_4x4()
        m.translation = (foot + top) / 2
        long = (top - foot).length
        p.box((0.34, long, 0.10), (0, 0, 0.03), 'iron_green', 0.012, m, grain='y', skip='-z -y')
        p.box((0.05, long, 0.26), (0, 0, 0.16), 'iron_green', 0.008, m, grain='y', skip='-z -y')
        p.box((0.2, long, 0.03), (0, 0, 0.30), 'iron_green', 0.006, m, grain='y', skip='-y')
    for z, h in ((17.6, 0.5), (22.4, 0.5), (27.0, 0.6)):
        for k in range(8):
            r = radius(z) * math.cos(math.pi / 8)
            m, half = side(k, r)
            lean = math.degrees(math.atan2(7.5 - 4.6, 17))
            f = m @ Matrix.Translation((0, z, 0)) @ turn('X', -lean)
            p.box((2 * half + 0.05, h, 0.12), (0, 0, 0.03), 'iron_green', 0.012, f, skip='-z -x +x')
            p.box((2 * half + 0.1, 0.09, 0.05), (0, h / 2 - 0.1, 0.11), 'brass_brushed', 0.01, f, skip='-z -x +x')
            p.box((2 * half + 0.1, 0.09, 0.05), (0, -h / 2 + 0.1, 0.11), 'brass_brushed', 0.01, f, skip='-z -x +x')
            for i in range(9):
                stud(p, f @ Vector((-half + 2 * half * (i + 0.5) / 9, 0, 0.09)), f.to_3x3() @ Z, 0.07, 'iron_green')
    # A ladder with hoops on the north side. It gives the height a measure.
    m, half = side(6, 7.5)
    a, b = m @ Vector((-1.3, 13.0, 0.14)), side(6, 4.6)[0] @ Vector((-1.0, 30.6, 0.14))
    d = (b - a).normalized()
    wide = m.to_3x3() @ X
    out = wide.cross(d).normalized()
    for s in (-0.24, 0.24):
        p.tube([a + wide * s, b + wide * s], 0.028, 'iron_red', 6)
    n = int((b - a).length / 0.32)
    for i in range(n):
        at = a + d * 0.32 * (i + 0.5)
        p.tube([at - wide * 0.24, at + wide * 0.24], 0.014, 'iron_red', 5, caps=False)
        if i % 3 == 2:
            p.tube([at + wide * 0.36 * math.cos(math.radians(t)) + out * (0.62 * math.sin(math.radians(t))) for t in range(0, 181, 30)], 0.018, 'iron_red', 5, caps=False)
    p.object()['light'] = 'probe'
    # Two pairs of pipes carry the heat of the head down to the Hearth.
    p = Part('risers')
    for k in (1, 5):
        m, half = side(k, 7.5)
        top = side(k, 4.6)[0]
        n = m.to_3x3() @ Z
        for s in (-1, 1):
            foot, head = m @ Vector((s * 1.05, 13.0, 0.62)), top @ Vector((s * 0.95, 29.0, 0.62))
            low, d = m @ Vector((s * 1.05, 13.0, 0.0)), (head - foot).normalized()
            p.tube([foot - Z * 0.02, foot + d * 1.0, head, head + Z * 0.7 - n * 0.75], 0.36, 'iron_bone', 20, 0.8)
            p.lathe([(0.58, 0), (0.58, 0.14), (0.44, 0.2), (0.42, 0.42)], Matrix.Translation(foot), 'iron_green', 20)
            long = (head - foot).length
            for j in range(1, 7):
                at = foot + d * (long * j / 6.5)
                f = facing(at, d)
                p.lathe([(0.36, -0.10), (0.47, -0.08), (0.47, -0.012), (0.45, 0), (0.47, 0.012), (0.47, 0.08), (0.36, 0.10)], f, 'iron_green' if j % 2 else 'brass_brushed', 20)
        for z, reach in ((17.6, 0.5), (22.4, 0.5), (27.0, 0.5)):
            r = radius(z) * math.cos(math.pi / 8)
            f, _ = side(k, r)
            p.box((3.0, 0.22, 0.7), (0, z, 0.32), 'iron_green', 0.02, f, skip='-z')
    p.object()['light'] = 'probe'
    # Round windows light the stair inside. A person fits through one.
    p = Part('portholes')
    for k in (0, 2, 4, 6, 7, 3):
        for z in (15.4, 20.0, 24.8):
            r = radius(z) * math.cos(math.pi / 8)
            m, half = side(k, r)
            f = m @ Matrix.Translation((0.55 if k == 6 else 0, z, 0)) @ turn('X', -math.degrees(math.atan2(7.5 - 4.6, 17)))
            p.lathe([(0.74, -0.05), (0.74, 0.07), (0.68, 0.11), (0.56, 0.11), (0.52, 0.06)], f, 'iron_green', 28)
            p.lathe([(0.55, 0.05), (0.55, 0.08), (0.50, 0.10), (0.46, 0.05)], f, 'brass_brushed', 28)
            p.lathe([(0.48, 0.03), (0, 0.045)], f, 'enamel_dark', 28)
            for t in (0, 90):
                p.box((0.96, 0.035, 0.03), (0, 0, 0.05), 'brass_brushed', 0.004, f @ turn('Z', t), skip='-z')
            for i in range(8):
                stud(p, f @ Vector((0.62 * math.cos(i * math.pi / 4 + 0.39), 0.62 * math.sin(i * math.pi / 4 + 0.39), 0.11)), f.to_3x3() @ Z, 0.05, 'iron_green')
    p.object()['light'] = 'probe'
    # The head turns on a toothed ring. Four wheels drive it.
    p = Part('drive')
    p.frame = Matrix.Translation(TOWER)
    p.lathe([(4.9, 29.05), (5.18, 29.1), (5.18, 29.5), (4.9, 29.55)], None, 'steel_dark', 64)
    for i in range(72):
        p.box((0.2, 0.2, 0.36), (5.24, 0, 29.3), 'steel_dark', 0.03, turn('Z', i * 5), skip='-x')
    for k in (0, 2, 4, 6):
        f = turn('Z', k * -45)
        for z in (28.95, 29.66):
            p.box((2.0, 0.44, 0.12), (5.5, 0, z), 'iron_green', 0.02, f)
        p.lathe([(0.2, 28.7), (0.24, 28.74), (0.24, 28.86), (0.13, 28.9), (0.13, 29.7), (0.42, 29.72), (0.42, 30.05), (0.36, 30.12), (0, 30.12)], f @ move(6.22, 0, 0), 'iron_green', 20)
    p.object()['light'] = 'probe'
    for k in (0, 2, 4, 6):
        c = compass(k * 45, 5.24 + 0.98, 29.3, TOWER)
        kit.place('gear_2m', c, k * -45, tilt=0, lod=2).rotation_euler = (0, math.radians(90), 0)


def lights():
    """Lamps in the corners of the Hearth and of the Ring, where the sun does not come."""
    for k in range(8):
        a = k * 45 + 22.5
        inwards = -compass(a, 1)
        inwards.normalize()
        lamp(compass(a, 6.1 / math.cos(math.pi / 8) - 0.05, 3.55, TOWER), inwards)
        lamp(compass(a, 6.7 / math.cos(math.pi / 8) - 0.05, 7.5, TOWER), inwards)
    # What the head sends down the shaft and the walls scatter.
    fill((1, -1, 8.2), (7, 7), 320, '#fff3e6')
    fill((1, -1, 3.95), (8, 8), 330, '#fff1e2')


def lantern():
    """The head: a ring of mirrors that catches the light of the great mirror, and the eye that throws it down."""
    p = Part('lantern')
    p.frame = Matrix.Translation(TOWER)
    e = math.pi / 8
    p.lathe([(4.6 / math.cos(e), 29.9), (5.3, 30.15), (5.6, 30.2), (5.6, 30.55), (5.4, 30.6), (0, 30.6)], None, 'iron_green', 8, e, exact=True)
    p.lathe([(5.62, 30.22), (5.7, 30.26), (5.7, 30.34), (5.62, 30.38)], None, 'brass_brushed', 8, e, exact=True)
    # The furnace core: a drum of iron with a copper belt, on which the frame of the head stands.
    p.lathe([(3.0, 30.6), (3.0, 31.0), (2.7, 31.1), (2.55, 33.8), (2.75, 33.9), (2.75, 34.3), (2.2, 34.6), (1.2, 35.0), (0.9, 35.2), (0.9, 40.6)], None, 'iron_red', 32)
    p.lathe([(2.72, 32.2), (2.8, 32.25), (2.8, 32.65), (2.7, 32.7)], None, 'brass_brushed', 32)
    for i in range(8):
        a = i * 45 + 22.5
        foot, knee, top = compass(a, 4.7, 30.6), compass(a, 4.9, 35.6), compass(a, 5.6, 37.0)
        p.tube([foot, knee, top], 0.13, 'iron_green', 12, 1.0)
        p.lathe([(0.32, 0), (0.32, 0.12), (0.2, 0.2), (0.16, 0.3)], Matrix.Translation(foot), 'iron_green', 12)
        p.tube([compass(a, 2.7, 33.9), knee], 0.08, 'iron_green', 10)
        p.tube([foot + Z * 0.4, compass(a + 45, 4.86, 34.6)], 0.035, 'steel_dark', 6)
        p.tube([foot + Z * 4.0, compass(a + 45, 4.72, 31.0)], 0.035, 'steel_dark', 6)
    for z, r, h in ((35.55, 4.9, 0.3), (37.0, 5.62, 0.24)):
        p.lathe([(r - 0.12, z - h / 2), (r + 0.10, z - h / 2), (r + 0.14, z), (r + 0.10, z + h / 2), (r - 0.12, z + h / 2), (r - 0.12, z - h / 2)], None, 'iron_green', 48)
    p.lathe([(5.72, 36.94), (5.82, 36.97), (5.82, 37.03), (5.72, 37.06)], None, 'brass_brushed', 48)
    # The cap.
    p.lathe([(0.9, 40.6), (2.6, 40.7), (2.7, 40.8), (2.5, 41.1), (1.0, 41.9), (0.5, 42.3), (0.36, 43.0), (0.5, 43.2), (0.46, 43.5), (0.1, 43.8), (0.05, 46.0), (0, 46.05)], None, 'iron_green', 32)
    p.lathe([(2.66, 40.72), (2.8, 40.76), (2.8, 40.9), (2.66, 40.94)], None, 'brass_brushed', 32)
    p.object()['light'] = 'probe'
    for k in range(8):
        m, half = side(k, 5.42)
        n = m.to_3x3() @ Z
        kit.place('railing_4m', m @ Vector((0, 30.6, -0.1)), math.degrees(math.atan2(n.y, n.x)) + 90, (2 * half / 4, 1, 1), lod=2)
    # Sixteen petals open to the great mirror and the sky.
    petal = Part('petals')
    glass = []
    for i in range(16):
        m = facing(compass(i * 22.5, 5.75, 37.1, TOWER), compass(i * 22.5, 1), Z) @ turn('X', -38)
        outline = [(-0.86, 0.0), (0.86, 0.0), (1.42, 2.5), (1.18, 3.3), (0.55, 3.7), (-0.55, 3.7), (-1.18, 3.3), (-1.42, 2.5)]
        petal.slab(outline, 0.07, m, 'iron_green', 0.012)
        for x in (-0.55, 0.0, 0.55):
            petal.box((0.06, 3.3 if x == 0 else 2.9, 0.10), (x * 1.2, 1.75, 0.07), 'iron_green', 0.008, m, grain='y')
        inner = [Vector((x * 0.9, 0.12 + y * 0.92, -0.04)) for x, y in outline]
        glass.append([m @ v for v in reversed(inner)])
    petal.object()['light'] = 'probe'
    g = sheet('petal_glass', glass, 'mirror')
    g['moves'], g['light'] = 1, 'shade'
    eye()


def eye():
    """The mirror that throws the light hangs on a boom that turns with it. scenery.ts moves both parts."""
    p = Part('boom')
    for s in (-0.42, 0.42):
        p.box((10.4, 0.16, 0.34), (0, s, 0.55), 'iron_green', 0.012)
    for x in (-5.0, 5.0):
        p.box((0.3, 1.1, 0.42), (x, 0, 0.55), 'iron_red', 0.02)
    p.lathe([(1.5, 0.28), (1.6, 0.32), (1.6, 0.44), (1.5, 0.48), (0.9, 0.5)], None, 'brass_brushed', 40)
    ob = p.object()
    ob.location = TOWER + Z * HEAD
    ob['moves'], ob['light'] = 1, 'shade'
    p = Part('eye')
    p.lathe([(1.35, -0.16), (1.48, -0.12), (1.52, 0.0), (1.46, 0.12), (1.2, 0.24), (0.5, 0.34), (0.3, 0.36), (0, 0.36)], None, 'iron_red', 40)
    p.lathe([(1.36, -0.165), (1.42, -0.18), (1.47, -0.15), (1.5, -0.1)], None, 'brass_brushed', 40)
    p.lathe([(0, -0.09), (1.36, -0.12)], None, 'eye', 40)
    for s in (-0.42, 0.42):
        p.box((0.5, 0.12, 0.5), (0, s, 0.5), 'iron_red', 0.02)
        p.lathe([(0.17, -0.06), (0.2, -0.04), (0.2, 0.04), (0.17, 0.06), (0, 0.06)], move(0, s, 0.78) @ turn('X', 90), 'steel_dark', 16)
    ob = p.object()
    ob.location = TOWER + Z * HEAD
    ob['moves'], ob['light'] = 1, 'shade'
