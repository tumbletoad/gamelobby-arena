"""What moves: the mirrors of the arena, the shutters of the stations and their wheels. Each stands at the origin and scenery.ts places it."""
from works import *
from machines import valve_wheel


def build():
    mirror()
    shutter()
    wheels()
    fan()
    beds()


def moving(p, name, at=(0, 0, 0)):
    ob = p.object()
    if name.startswith('shutter'):
        # Nobody may hide in the shade between the lamellas.
        layer = surface.colours(ob.data)
        for c in layer.data:
            c.color = (*c.color[:3], 0.55 + 0.45 * c.color[3])
    if name not in ('wheel', 'fan'):
        # A yaw of 0 looks north in the game, which is +y here.
        ob.data.transform(turn('Z', 180))
    ob.name, ob.location = name, at
    ob['moves'], ob['light'] = 1, 'gone'
    return ob


def mirror():
    """A heliostat: six panes in an iron frame, five metres wide. The back shows how it is made."""
    p = Part('mirror')
    w, h, d = 5.0, 3.6, 0.4
    p.box((w - 0.02, 0.02, h - 0.02), (0, 0.10, h / 2), 'iron_bone', 0)
    # The front looks to the south in Blender, to +z in the game.
    front = -d / 2
    for x in (-w / 2 + 0.07, w / 2 - 0.07):
        p.box((0.14, d, h), (x, 0, h / 2), 'iron_green', 0.012, grain='z')
    for z in (0.07, h - 0.07):
        p.box((w - 0.28, d, 0.14), (0, 0, z), 'iron_green', 0.012, skip='-x +x')
    for x in (-0.79, 0.79):
        p.box((0.06, 0.09, h - 0.28), (x, front + 0.05, h / 2), 'iron_green', 0.006, grain='z', skip='-z +z')
    p.box((w - 0.28, 0.09, 0.06), (0, front + 0.05, h / 2), 'iron_green', 0.006, skip='-x +x')
    for x in (-w / 2 + 0.07, w / 2 - 0.07):
        for i in range(12):
            for y, n in ((front, -Y), (-front, Y)):
                stud(p, (x, y, 0.2 + (h - 0.4) * i / 11), n, 0.036, 'iron_green')
    for z in (0.07, h - 0.07):
        for i in range(15):
            for y, n in ((front, -Y), (-front, Y)):
                stud(p, (-w / 2 + 0.4 + (w - 0.8) * i / 14, y, z), n, 0.036, 'iron_green')
    # Ribs on the back.
    for x in (-1.6, -0.55, 0.55, 1.6):
        p.box((0.05, 0.2, h - 0.28), (x, 0.09, h / 2), 'iron_green', 0.004, grain='z', skip='-z +z')
        p.box((0.16, 0.016, h - 0.28), (x, 0.188, h / 2), 'iron_green', 0.004, grain='z', skip='-z +z')
    for z in (1.1, h / 2, h - 1.1):
        p.box((w - 0.28, 0.12, 0.08), (0, 0.13, z), 'iron_green', 0.006, skip='-x +x')
    for z in (1.1, h - 1.1):
        p.lathe([(0.3, 0), (0.3, 0.02), (0.24, 0.035), (0.1, 0.04), (0.08, 0.055), (0, 0.055)], facing((0, 0.15, z), Y), 'brass_brushed', 24)
    for i in range(2):
        for x0, x1 in ((-w / 2 + 0.14, -0.82), (-0.76, 0.76), (0.82, w / 2 - 0.14)):
            z0, z1 = (0.14, h / 2 - 0.03) if i == 0 else (h / 2 + 0.03, h - 0.14)
            y = front + 0.045
            p.box((x1 - x0, 0.012, z1 - z0), ((x0 + x1) / 2, y, (z0 + z1) / 2), 'mirror', 0)
    p.box((w, 0.05, 0.03), (0, front + 0.02, h - 0.012), 'brass_brushed', 0.004)
    moving(p, 'mirror')


def shutter():
    """A tall frame with a mast. Edge-on it is a post, turned to the station it is a wall of lamellas."""
    w, h, d = 3.8, 3.2, 0.4
    for name, mast in (('shutter', True), ('shutter_low', False)):
        p = Part(name)
        for x in (-w / 2 + 0.08, w / 2 - 0.08):
            p.box((0.16, d, h), (x, 0, h / 2), 'iron_green', 0.012, grain='z')
            for i in range(11):
                for s in (-1, 1):
                    stud(p, (x, s * d / 2, 0.2 + (h - 0.4) * i / 10), (0, s, 0), 0.036, 'iron_green')
        for z in (0.08, h - 0.08):
            p.box((w - 0.32, d, 0.16), (0, 0, z), 'iron_green', 0.012, skip='-x +x')
        p.box((0.12, d - 0.04, h - 0.32), (0, 0, h / 2), 'iron_green', 0.008, grain='z', skip='-z +z')
        # Dark iron between them. The frame stops every shot, so no slit may show what stands behind it.
        p.box((w - 0.3, 0.012, h - 0.3), (0, 0, h / 2), 'steel_dark', 0, skip='-x +x -z +z')
        n = 10
        size = (h - 0.32) / n
        for i in range(n):
            for x in (-1, 1):
                # Lamellas that lean, so each throws a line of shade on the next one and no light comes through.
                p.box((w / 2 - 0.18, 0.03, size * 1.34), (x * (w / 4 - 0.05), 0, 0.16 + size * (i + 0.5)), 'iron_bone', 0.005, Matrix.Translation((0, 0, 0.16 + size * (i + 0.5))) @ turn('X', 32) @ Matrix.Translation((0, 0, -0.16 - size * (i + 0.5))), skip='-x +x')
        for s in (-1, 1):
            p.box((w, 0.02, 0.04), (0, s * (d / 2 - 0.004), h - 0.02), 'brass_brushed', 0.004)
            # The sun of the builders on both faces, with the gear that turns the lamellas behind it.
            f = facing((0, s * (d / 2 - 0.02), h / 2), (0, s, 0))
            p.lathe([(0.42, -0.12), (0.42, 0.0), (0.4, 0.014), (0.36, 0.014), (0.345, 0.0), (0, 0.0)], f, 'steel_dark', 28, exact=True)
            p.lathe([(0.115, -0.004), (0.115, 0.01), (0.105, 0.016), (0, 0.018)], f, 'brass_brushed', 16, exact=True)
            for i in range(12):
                r1, wide = (0.315, 0.026) if i % 2 == 0 else (0.25, 0.015)
                p.slab([(0.145, -wide), (r1, -0.004), (r1, 0.004), (0.145, wide)], 0.012, f @ turn('Z', i * 30 + 90) @ move(0, 0, 0.004), 'brass_brushed', 0.0, back=False)
            for x in (-1, 1):
                p.box((0.07, 0.03, h - 0.4), (x * (w / 4 - 0.05), s * (d / 2 - 0.05), h / 2), 'iron_green', 0.006, grain='z', skip='-z +z')
        if mast:
            p.box((0.37, 0.37, 7.5 - h), (0, 0, (7.5 + h) / 2), 'iron_green', 0.03, grain='z', skip='-z')
            for z in (h, 5.2, 7.2):
                p.box((0.44, 0.44, 0.22), (0, 0, z + 0.11), 'iron_green', 0.02)
            p.lathe([(0.21, 7.42), (0.24, 7.5), (0.24, 7.56), (0.13, 7.64), (0.12, 7.9), (0.16, 7.94), (0.12, 8.06), (0, 8.14)], None, 'brass_brushed', 16)
        moving(p, name)


def fan():
    """One fan of the Bellows. It turns around y and faces north in the game, as a wheel does."""
    p = Part('fan')
    m = turn('X', -90)
    p.lathe([(0.0, -0.5), (0.26, -0.5), (0.3, -0.46), (0.3, -0.12), (0.22, -0.05), (0, -0.04)], m, 'steel_dark', 20)
    for i in range(8):
        a = m @ turn('Z', i * 45)
        # A blade twists from its root to its tip.
        rows = []
        for r, wide, lean in ((0.26, 0.2, 58), (0.6, 0.34, 46), (1.0, 0.46, 36), (1.44, 0.5, 28)):
            t = math.radians(lean)
            rows.append([(r, s_ * wide / 2 * math.cos(t) * 2 * 0.62, -0.3 + s_ * wide / 2 * math.sin(t)) for s_ in (-1, 1)])
        for (u0, v0), (u1, v1) in zip(rows, rows[1:]):
            for quad, back in (((u0, u1, v1, v0), 0), ((v0, v1, u1, u0), -0.012)):
                p._face([p.bm.verts.new(a @ Vector((q[0], q[1], q[2] + back))) for q in quad], [(q[0], q[1]) for q in quad], p._slot('iron_cream'))
    p.lathe([(1.47, -0.4), (1.47, -0.2), (1.42, -0.2), (1.42, -0.4), (1.47, -0.4)], m, 'iron_green', 40, exact=True)
    moving(p, 'fan')


def wheels():
    """The five wheels that call the light. Only they are yellow."""
    p = Part('wheel')
    valve_wheel(p)
    for i, name in enumerate(p.mats):
        if name == 'iron_red':
            p.mats[i] = 'wheel'
    moving(p, 'wheel')


def beds():
    """Iron rings in the floor on which the mirrors and shutters turn, and the plates behind the wheels."""
    p = Part('turntables')
    r = 0.95
    for mover, at in zip(place.level['movers'], POSTS):
        c = flip(at)
        p.lathe([(r, c.z - 0.02), (r, c.z + 0.012), (r - 0.02, c.z + 0.02), (r - 0.14, c.z + 0.02), (r - 0.16, c.z + 0.012), (r - 0.18, c.z + 0.012), (0, c.z + 0.012)],
                Matrix.Translation((c.x, c.y, 0)), 'steel_dark', 40, exact=True)
        for i in range(12):
            stud(p, compass(i * 30, r - 0.08, c.z + 0.02, Vector((c.x, c.y, 0))), Z, 0.034, 'steel_dark')
    p.object()
    p = Part('wheel_plates')
    for name, mark in place.level['marks'].items():
        if not name.startswith('wheel/'):
            continue
        at, yaw = flip(mark['at']), mark['yaw']
        # A yaw of 0 looks north, 90 looks west.
        n = Vector((-math.sin(math.radians(yaw)), math.cos(math.radians(yaw)), 0))
        m = facing(at, n)
        # The wall of the Dish is hollow, so its plate stands on a ring that fills the bend.
        if name == 'wheel/dish':
            p.lathe([(1.04, -0.1), (1.04, 0.05), (1.0, 0.055)], m, 'limestone', 40, exact=True)
            m = m @ move(0, 0, 0.05)
        p.lathe([(1.0, -0.02), (1.0, 0.012), (0.98, 0.02), (0.88, 0.02), (0.86, 0.012), (0, 0.012)], m, 'iron_green', 40, exact=True)
        for i in range(16):
            a = math.radians(i * 22.5)
            stud(p, m @ Vector((0.93 * math.cos(a), 0.93 * math.sin(a), 0.02)), n, 0.04, 'iron_green')
    p.object()


# Where the movers of layout.ts stand: seven mirrors, then two shutters for dish, lip, crown, kiln and throat.
POSTS = [m['at'] for name, m in place.level['marks'].items() if name.startswith('mirror/')] + \
    [place.level['marks'][f'shutter/{s} {i}']['at'] for s in ('dish', 'lip', 'crown', 'kiln', 'throat') for i in (0, 1)]
