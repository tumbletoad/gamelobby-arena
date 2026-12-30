"""The great mirror in the north, 57 metres long and 22 metres high, with the Sill at its foot."""
from works import *
from structure import truss

ROWS, COLS, FOOT = 15, 4, 0.36
DOORS = (2, 6)                                                          # pieces with a door below the Sill


def build():
    glass()
    frame()
    crest()
    sill()
    front()
    door()
    buttresses()
    pier()
    sunlight()


def glass():
    """Six hundred panes, each turned a hair differently, so every one shows its own piece of the sky. scenery.ts gives them their light."""
    verts, faces, ends = [], [], ((0, 0), (1, 0), (1, 1), (0, 1))
    size = (HIGH - UPPER - FOOT) / ROWS
    for i in range(PARTS):
        m, long = piece(FACE, i)
        w = long / COLS
        for c in range(COLS):
            for r in range(ROWS):
                at = m @ Vector((-long / 2 + w * (c + 0.5), UPPER + FOOT + size * (r + 0.5), -0.014))
                tilt = m.to_3x3().to_4x4() @ turn('X', rng.gauss(0, 0.26)) @ turn('Y', rng.gauss(0, 0.26))
                start = len(verts)
                for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    verts.append(at + tilt @ Vector((sx * w / 2, sy * size / 2, 0)))
                faces.append((start, start + 1, start + 2, start + 3))
    me = bpy.data.meshes.new('great_glass')
    me.from_pydata(verts, [], faces)
    me.materials.append(surface.material('mirror'))
    # Red says how clean a pane is. Some were washed this week. Green and blue run from edge to edge.
    layer = surface.colours(me)
    for poly in me.polygons:
        clean = rng.random()
        for li, (u, v) in zip(poly.loop_indices, ends):
            layer.data[li].color = (clean, u, v, 1)
    ob = scene.link(bpy.data.objects.new('great_glass', me))
    surface.box_uv(ob)
    ob['moves'], ob['light'] = 1, 'shade'


def frame():
    """Iron holds the panes. It stays within three centimetres of the face. The thin bars are parts of their own: on the low level scenery.ts
    leaves them out and draws them in the glass, where they do not sparkle from afar."""
    p, bars = Part('great_frame'), Part('great_bars')
    size = (HIGH - UPPER - FOOT) / ROWS
    high = HIGH - UPPER
    for i in range(PARTS):
        m, long = piece(FACE, i)
        w = long / COLS
        p.box((long, high, 0.02), (0, UPPER + high / 2, -0.07), 'steel_dark', 0, m, skip='-z -x +x -y +y')
        p.box((long, FOOT, 0.05), (0, UPPER + FOOT / 2, 0), 'iron_green', 0.005, m, skip='-z -x +x -y')
        p.box((long, 0.035, 0.012), (0, UPPER + FOOT - 0.06, 0.027), 'brass_brushed', 0.003, m, skip='-z -x +x')
        for r in range(1, ROWS + 1):
            y = UPPER + FOOT + size * r
            heavy = r % 5 == 0
            (p if heavy else bars).box((long, 0.25 if r == 5 else 0.13 if heavy else 0.045, 0.036 if heavy else 0.024), (0, y - (0.065 if r == ROWS else 0), 0), 'iron_green', 0.004, m, skip='-z -x +x')
            if r == 5:
                # The transom below which nobody washes the panes.
                for e in (-0.1, 0.1):
                    p.box((long, 0.03, 0.012), (0, y + e, 0.022), 'brass_brushed', 0.003, m, skip='-z -x +x')
                for k in range(24):
                    stud(p, m @ Vector((-long / 2 + long * (k + 0.5) / 24, y, 0.018)), m.to_3x3() @ Z, 0.05, 'iron_green')
        for c in range(1, COLS):
            x = -long / 2 + w * c
            bars.box((0.06 if c == 2 else 0.045, high - FOOT, 0.03), (x, UPPER + FOOT + (high - FOOT) / 2, 0), 'iron_green', 0.004, m, grain='y', skip='-z -y +y')
        for c in range(1, COLS):
            for r in range(0, ROWS):
                x, y = -long / 2 + w * c, UPPER + FOOT + size * r
                if r:
                    boss(bars if r % 5 else p, m, x, y, 0.044 if r % 5 else 0.06, 10 if r < 6 else 7)
        for k in range(24):
            stud(p, m @ Vector((-long / 2 + long * (k + 0.5) / 24, UPPER + 0.12, 0.025)), m.to_3x3() @ Z, 0.032, 'iron_green')
    # Posts on the corners between the straight pieces.
    for i in range(1, PARTS):
        c = arc(FACE, i)
        n = (GREAT - c).normalized()
        m = facing(c, n)
        p.box((0.24, high, 0.05), (0, UPPER + high / 2, 0.012), 'iron_green', 0.006, m, grain='y', skip='-z -y +y')
        for r in range(0, ROWS * 2):
            y = UPPER + 0.4 + (high - 0.6) * r / (ROWS * 2 - 1)
            if y < 16 or r % 2 == 0:
                for s in (-1, 1):
                    stud(p, m @ Vector((s * 0.085, y, 0.037)), n, 0.034, 'iron_green')
    p.object()['light'] = 'probe'
    ob = bars.object()
    ob['moves'], ob['light'] = 1, 'shade'
    shell = place.faces('great/mirror', keep=lambda s, n, at: n.z > 0.5 or abs(n.z) < 0.5 and n.dot((GREAT - at).normalized()) < 0.5)
    place.skin('great_back', shell, 'iron_green', texels=1)


def sunlight():
    """What the panes throw at the head of the tower. Each straight piece sends one pool of sun, and where they meet the stone shines."""
    for i in range(PARTS):
        m, long = piece(FACE - 1.0, i)
        for y, high, power in ((21.0, 25.5 + (i % 3) * 1.6, 26000), (12.0, 15.5 + (i * 3 % 4) * 1.9, 24000)):
            at, aim = m @ Vector((0, y, 0)), Vector((TOWER.x, TOWER.y, high))
            lamp_ = bpy.data.lights.new('great_sun', 'SPOT')
            lamp_.energy, lamp_.color = power, surface.linear('#ffd0a0')[:3]
            lamp_.spot_size, lamp_.spot_blend, lamp_.use_square, lamp_.shadow_soft_size = math.radians(13), 0.35, True, 0.35
            ob = scene.link(bpy.data.objects.new('great_sun', lamp_))
            ob.matrix_world = Matrix.Translation(at) @ (aim - at).to_track_quat('-Z', 'Y').to_matrix().to_4x4()
        # The lower panes give back the bright yard, so nothing on the Sill has a black side.
        at = m @ Vector((0, 8.6, 0))
        fill(at, (long, 6.5), 85, '#ffe6cc').matrix_world = Matrix.Translation(at) @ (m.to_3x3() @ -Z).to_track_quat('Z', 'Y').to_matrix().to_4x4()


def boss(p, m, x, y, r, sides):
    p.lathe([(r, 0.0), (r, 0.018), (r * 0.72, 0.027), (0, 0.030)], m @ Matrix.Translation((x, y, 0.006)), 'brass_brushed', sides, exact=True)


def crest():
    """A walk for the people who clean the panes runs along the top. It tells how large the mirror is."""
    for i in range(PARTS):
        m, long = piece(FACE + 0.35, i)
        p = Part(f'great_crest_{i}')
        p.frame = m
        for y, h, d, z in ((HIGH + 0.10, 0.20, 0.62, 0.10), (HIGH + 0.28, 0.16, 0.90, 0.16)):
            p.box((long + 0.1, h, d), (0, y, z), 'iron_green', 0.012, skip='-x +x')
        p.box((long + 0.1, 0.05, 0.05), (0, HIGH + 0.18, 0.60), 'brass_brushed', 0.01, skip='-x +x')
        for k in range(4):
            p.box((0.09, 0.34, 0.5), (-long / 2 + long * (k + 0.5) / 4, HIGH - 0.05, 0.28), 'iron_green', 0.006, taper=(1, 1))
        p.object()
        n = m.to_3x3() @ Z
        yaw = math.degrees(math.atan2(n.y, n.x)) + 90
        rail = kit.place('railing_4m', m @ Vector((0, HIGH + 0.36, 0.5)), yaw, (long / 4, 1, 1), lod=2)
        post = arc(FACE + 0.2, i)
        q = Part('great_finial')
        if i:
            share('great_finial', finial)(Matrix.Translation((post.x, post.y, HIGH + 0.3)))
    # The carriage that carries a bucket and two cleaners along the wall.
    m, long = piece(FACE + 0.6, 6)
    p = Part('great_carriage')
    p.frame = m @ move(0.8, HIGH + 0.36, 0)
    for x in (-1.0, 1.0):
        for z in (-0.5, 0.5):
            p.lathe([(0.26, -0.05), (0.28, -0.03), (0.28, 0.03), (0.26, 0.05), (0.08, 0.06), (0, 0.06)], move(x, 0.28, z), 'steel_dark', 20)
        p.box((0.12, 0.2, 1.3), (x, 0.55, 0), 'iron_green', 0.01)
        p.tube([(x, 0.6, -0.5), (x, 2.5, 0.1), (x, 2.7, 1.5)], 0.055, 'iron_red', 10, 0.5)
        p.tube([(x, 0.6, 0.5), (x, 2.35, 0.35)], 0.04, 'iron_red', 8)
        p.lathe([(0.13, -0.04), (0.16, -0.03), (0.13, 0), (0.16, 0.03), (0.13, 0.04)], move(x, 2.68, 1.5) @ turn('Y', 90), 'brass_brushed', 16)
    p.box((2.3, 0.14, 0.14), (0, 0.55, -0.55), 'iron_green', 0.01)
    p.box((2.3, 0.14, 0.14), (0, 0.55, 0.55), 'iron_green', 0.01)
    p.lathe([(0.3, -0.7), (0.3, -0.66), (0.2, -0.64), (0.2, 0.64), (0.3, 0.66), (0.3, 0.7)], move(0, 0.95, 0) @ turn('Y', 90), 'steel_dark', 20)
    p.tube([(-1, 2.6, 1.0), (1, 2.6, 1.0)], 0.05, 'iron_red', 8)
    p.object()


def finial(p):
    p.box((0.34, 0.34, 0.5), (0, 0, 0.25), 'iron_green', 0.02)
    p.lathe([(0.21, 0.5), (0.23, 0.53), (0.12, 0.62), (0.07, 0.8), (0.13, 0.92), (0.24, 1.08), (0.26, 1.2), (0.2, 1.36), (0.05, 1.5), (0.03, 2.3), (0, 2.34)], None, 'brass_brushed', 16)


def sill():
    """The walk at the foot of the mirror: long stones that follow its curve."""
    dim(place.skin('sill_bed', place.faces('sill/floor', keep=level), 'joint', lift=-BED))
    radii = (SILL + 0.09, SILL + 0.75, SILL + 2.05, SILL + 3.35, FACE)
    p = Part('sill_paving')
    for i in range(PARTS):
        for r0, r1, n, shift in ((radii[0], radii[1], 3, 0), (radii[1], radii[2], 4, 0.5), (radii[2], radii[3], 4, 0), (radii[3], radii[4], 4, 0.5)):
            cuts = [0] + [(k + shift) / n for k in range(n + 1) if 0 < (k + shift) / n < 1] + [1]
            for a, b in zip(cuts, cuts[1:]):
                q = [Vector((*along(r, i + min(t, 0.99999))[:2], 0)) for r, t in ((r0, a), (r0, b), (r1, b), (r1, a))]
                flagstones(p, [q if area(q).z > 0 else q[::-1]], UPPER, 'limestone' if r0 == radii[0] else 'paving', gap=0.016, rng=rng)
    quiet(tones(p.object(), lambda at: (max(0, 1 - (FACE - (Vector((at.x, at.y, 0)) - GREAT).length) / 0.6) * 0.6, 0), 0.24, rng))
    p = Part('sill_edge')
    for i in range(PARTS):
        m, long = piece(SILL, i)
        p.box((long, 0.10, 0.10), (0, UPPER - 0.046, -0.042), 'iron_green', 0.006, m, skip='-x +x -z')
        for k in range(9):
            stud(p, m @ Vector((-long / 2 + long * (k + 0.5) / 9, UPPER + 0.004, -0.045)), Z, 0.026, 'iron_green')
    p.object()


def front():
    """The wall below the Sill, the north side of the Dish: large quiet blocks between flat pilasters."""
    inner = lambda s, n, at: upright(s, n, at) and n.dot((GREAT - at).normalized()) > 0.9
    for i in range(PARTS):
        m, long = piece(SILL, i)
        back = m.inverted()
        place.skin('sill_front', place.faces(f'sill/floor {i}$', keep=inner), stone_or_dado('field_block', 'tile_cream'), (0.3, 0.6, DADO, 3.6),
                   lambda at, n: (0, max(0.6 * (1 - at.z / 0.6), 0.5 * (at.z - 3.0) / 1.5, 0), 0), uv=lambda at, n, s: ((back @ at).x, at.z))
    place.skin('sill_rest', place.faces('sill/floor', keep=lambda s, n, at: upright(s, n, at) and not inner(s, n, at)), 'limestone_block', texels=2)
    p = Part('sill_trim')
    for i in range(PARTS):
        m, long = piece(SILL, i)
        for y0, y1, out in ((3.86, 4.0, 0.018), (4.0, 4.405, 0.028)):
            p.box((long, y1 - y0, 0.05 + out), (0, (y0 + y1) / 2, (out - 0.05) / 2), 'limestone', 0.01, m, skip='-x +x -z')
        # The foot of the wall stops at a door.
        for a, b in (((-long / 2, -0.68), (0.68, long / 2)) if i in DOORS else ((-long / 2, long / 2),)):
            p.box((b - a, 0.3, 0.076), ((a + b) / 2, 0.12, -0.012), 'limestone', 0.01, m, skip='-z' if i in DOORS else '-x +x -z')
        p.box((long, 0.09, 0.05), (0, DADO - 0.045, -0.006), 'glaze_petrol', 0.006, m, skip='-x +x -z')
        # A band of the glaze of the Dish between two lines of brass runs along the whole wall.
        p.box((long, 0.38, 0.05), (0, 3.63, -0.011), 'glaze_jade', 0.004, m, skip='-x +x -z')
        for y in (3.425, 3.835):
            p.box((long, 0.03, 0.05), (0, y, -0.004), 'brass_brushed', 0.004, m, skip='-x +x -z')
    wheel = flip(place.level['marks']['wheel/dish']['at'])
    for i in range(1, PARTS):
        c = arc(SILL, i)
        # The wheel has the wall for itself.
        if (c - wheel).xy.length < 1.6:
            continue
        m = facing(c, (GREAT - c).normalized())
        for w, y0, y1, out, mat in ((0.86, 0, DADO, 0.028, 'ashlar'), (0.86, DADO, 3.86, 0.028, 'limestone'), (1.0, 0, 0.36, 0.036, 'limestone'), (1.0, 3.4, 3.86, 0.036, 'limestone')):
            p.box((w, y1 - y0, 0.06), (0, (y0 + y1) / 2, out - 0.03), mat, 0.012, m, skip='-z')
        # A brass sun on every pilaster. Large suns belong to the wheels.
        p.lathe([(0.17, 0), (0.17, 0.012), (0.14, 0.02), (0.13, 0.012), (0.10, 0.012), (0.05, 0.022), (0, 0.024)], m @ Matrix.Translation((0, 3.63, 0.04)), 'brass_brushed', 20, exact=True)
    ob = p.object()
    surface.mark(ob, lambda at, n: (0, max(0, 0.6 * (1 - at.z / 0.5)), 0))
    # Rain is rare here. When it comes it leaves the dust of a year on the stone.
    for i in range(PARTS):
        m, long = piece(SILL, i)
        if i % 3 != 1:
            at = m @ Vector((rng.uniform(-0.36, 0.36) * long, 3.87, 0.002))
            leak(at, m.to_3x3() @ Z, rng.uniform(0.6, 1.0), rng)


def door():
    """A small iron door in the wall, two metres high, with a lamp. It gives the wall and the mirror above it their size."""
    p = Part('sill_door')
    for i in DOORS:
        f, _ = piece(SILL, i)
        p.box((1.36, 2.45, 0.03), (0, 1.195, 0.0), 'iron_green', 0.006, f, skip='-z -y')
        p.box((1.04, 2.2, 0.03), (0, 1.10, 0.008), 'iron_bone', 0.01, f, skip='-z -y')
        for y in (0.25, 1.12, 2.0):
            p.box((1.04, 0.09, 0.02), (0, y, 0.018), 'iron_green', 0.004, f, skip='-z')
            for x in (-0.44, -0.15, 0.15, 0.44):
                stud(p, f @ Vector((x, y, 0.028)), f.to_3x3() @ Z, 0.03, 'iron_green')
        for x in (-0.6, 0.6):
            for k in range(9):
                stud(p, f @ Vector((x, 0.16 + 2.1 * k / 8, 0.015)), f.to_3x3() @ Z, 0.03, 'iron_green')
        p.lathe([(0.19, 0), (0.19, 0.012), (0.15, 0.018), (0.13, 0.008), (0, 0.008)], f @ Matrix.Translation((0, 1.62, 0.02)), 'brass_brushed', 20, exact=True)
        p.box((0.05, 0.3, 0.02), (0.41, 1.4, 0.026), 'brass_brushed', 0.006, f, skip='-z')
        lamp(f @ Vector((0, 2.95, 0)), f.to_3x3() @ Z)
    p.object()


def straps(p, s, heights, mat='iron_green'):
    """Iron bands around an upright block with four or more straight sides."""
    for n, poly in s.sides:
        if abs(n.z) > 0.5:
            continue
        m, w, h = flat(n, poly)
        base = m.translation.z
        for z in heights:
            p.box((w + 0.02, 0.2, 0.026), (0, z - base, 0.008), mat, 0.005, m, skip='-z')
            k = max(2, round(w / 0.3))
            for j in range(k):
                stud(p, m @ Vector((-w / 2 + w * (j + 0.5) / k, z - base, 0.02)), n, 0.04, mat)


def buttresses():
    """Stone fins that hold the mirror, with a tie of iron above everybody's head."""
    for s in place.find('sill/buttress'):
        place.skin('buttress', place.faces(s.name + '$', keep=upright), stone_or_dado('limestone_block', 'ashlar'), (5.1, UPPER + DADO), grime(UPPER, 12, 0.5, 0.4))
        p = Part('buttress_iron')
        dado([(s, n, q) for n, q in s.sides], UPPER, pale='ashlar')
        straps(p, s, (4.7, 8.2, 11.4))
        top = middle([v for v in next(q for n, q in s.sides if n.z > 0.5)])
        out = (GREAT - top); out.z = 0; out.normalize()
        m = facing(Vector((top.x, top.y, 12)), out)
        p.box((2.0, 0.18, 2.1), (0, 0.09, 0), 'limestone', 0.03, m)
        for x in (-0.55, 0.55):
            p.tube([m @ Vector((x, 0.1, 0.7)), m @ Vector((x, 7.5, -0.95))], 0.075, 'iron_green', 12)
            p.lathe([(0.17, 0), (0.17, 0.1), (0.11, 0.16), (0.09, 0.4)], m @ Matrix.Translation((x, 0.16, 0.68)) @ turn('X', -78 - 0), 'brass_brushed', 14)
        p.object()
    for s in place.find('sill/shield'):
        shield(s, 'limestone_block')


def shield(s, mat):
    """A low wall somebody can hide behind: iron plates between posts, with a brass edge."""
    place.skin('shield', place.faces(s.name + '$', keep=lambda s, n, at: n.z > -0.5), 'iron_bone', texels=10, see=grime(s.low.z, s.high.z, 0.45, 0, 0.1))
    p = Part('shield_iron')
    for n, poly in s.sides:
        if abs(n.z) > 0.5:
            continue
        m, w, h = flat(n, poly)
        clad(p, m, w, h, 'iron_green', 0.13, 0.014, (max(1, round(w / 1.1)), 1), 0.22, 0.034)
        p.box((w, 0.045, 0.02), (0, h / 2 - 0.022, 0.012), 'brass_brushed', 0.004, m, skip='-z')
    p.object()


def pier():
    s = place.find('great/pier east')[0]
    faces = place.faces(s.name, keep=lambda s, n, at: n.z > -0.5)
    dado(faces, UPPER, pale='ashlar')
    place.skin('pier', faces, stone_or_dado('limestone_block', 'ashlar'), (0.0, 0.6, DADO, 4.5, UPPER + DADO, 15), grime(0, 16, 0.5, 0.4))
    p = Part('pier_iron')
    straps(p, s, (3.9, 9.0, 15.2))
    p.object()
