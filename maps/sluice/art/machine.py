"""The machine: three pumps with their wheels, the twin engine over the low one, the beam above it and the two sight glasses.
Warm metal is what moves. Yellow is only what a Ram works."""
import math
from works import *
from hall import moving

PUMPS = [LEVEL['marks'][f'pump/{i}']['at'] for i in range(3)]           # axes of the game


def lagging(p, r, z0, z1, m=None, staves=28, bands=3, mat='iron_green'):
    """A cylinder clad in narrow staves with brass bands around it."""
    m = m or Matrix.Identity(4)
    w = 2 * math.pi * r / staves
    for i in range(staves):
        a = 2 * math.pi * i / staves
        p.box((w - 0.006, 0.05, z1 - z0), (0, -0.025, (z0 + z1) / 2), mat, 0.008, m @ turn('Z', math.degrees(a)) @ move(0, r, 0), skip='-y -z +z')
    for i in range(bands):
        z = z0 + (z1 - z0) * (i + 0.5) / bands
        p.lathe([(r - 0.02, z - 0.035), (r + 0.012, z - 0.03), (r + 0.012, z + 0.03), (r - 0.02, z + 0.035)], m, 'brass_brushed', 40)


def handwheel(p, r, z, spokes, bore=0.0, mat='wheel'):
    """The cast wheel of a pump, lying flat with its top at z. Its rim is flat above and below and has a wave of grips for a fist around it.
    Curved arms carry a hub, which is closed or sits on a spindle of radius `bore`."""
    tall, grips = 0.15, spokes * 5
    zc, n = z - 0.012 - tall / 2, grips * 6
    edge = [r + 0.079 + 0.013 * math.cos(2 * math.pi * grips * i / n) for i in range(n)]
    p.slab([(q * math.cos(2 * math.pi * i / n), q * math.sin(2 * math.pi * i / n)) for i, q in enumerate(edge)], tall, move(0, 0, zc), mat, 0.02, [circle(r - 0.085, 80)])
    # Two beads on the flat of the rim, above and below.
    for s in (-1, 1):
        q = move(0, 0, zc) @ (Matrix.Identity(4) if s > 0 else turn('X', 180))
        for k in (r - 0.050, r + 0.034):
            p.lathe([(k + 0.014, tall / 2 - 0.002), (k + 0.010, tall / 2 + 0.012), (k - 0.010, tall / 2 + 0.012), (k - 0.014, tall / 2 - 0.002)], q, mat, 72)
    root, tip, steps = 0.25, r - 0.07, 12
    for i in range(spokes):
        q = turn('Z', 360 / spokes * i) @ move(0, 0, zc)
        def arm(grow):
            left, right = [], []
            for k in range(steps + 1):
                t = k / steps
                x, y = root + (tip - root) * t, 0.0625 * r * math.sin(2 * math.pi * t)
                w = (0.068 - 0.022 * t + 0.045 * t ** 6 + 0.03 * (1 - t) ** 6) * grow
                left.append((x, y + w)); right.append((x, y - w))
            return right + left[::-1]
        p.slab(arm(1), 0.062, q, mat, 0.016)
        p.slab(arm(0.34), 0.118, q, mat, 0.012)
        # A boss and a bolt where the arm meets the rim.
        p.lathe([(0.066, tall / 2 - 0.002), (0.062, tall / 2 + 0.010), (0.0, tall / 2 + 0.010)], q @ move(r - 0.008, 0, 0), mat, 20)
        a = 2 * math.pi * i / spokes
        p.bolt((math.cos(a) * (r - 0.008), math.sin(a) * (r - 0.008), z - 0.004), Z, 0.05)
    hub = [(max(bore, 0.12), zc - 0.10), (0.24, zc - 0.10), (0.27, zc - 0.07), (0.335, zc - 0.05), (0.345, zc - 0.03), (0.345, z - 0.075), (0.325, z - 0.055), (0.275, z - 0.055), (0.272, z - 0.09)]
    p.lathe(hub + ([(0.19, z - 0.09), (0.185, z + 0.005), (0.14, z + 0.02), (bore, z + 0.02)] if bore else [(0.0, z - 0.09)]), None, mat, 48)
    for i in range(12):
        a = 2 * math.pi * (i + 0.5) / 12
        p.bolt((math.cos(a) * 0.301, math.sin(a) * 0.301, z - 0.056), Z, 0.024, washer=False)


def worn(ob):
    """Fists took the paint off the grips of a wheel and boots off its flat, more in one place than in the next. In its own coordinates, so before it gets its place."""
    from mathutils import noise
    rim = max(math.hypot(v.co.x, v.co.y) for v in ob.data.vertices)
    def see(at, n):
        far = math.hypot(at.x, at.y)
        often = noise.noise(at * 2.3) * 0.5 + 0.5
        grip = max(0, min(1, (far - rim + 0.024) / 0.024)) if abs(n.z) < 0.5 else 0
        flat = 0.16 if n.z > 0.9 else 0
        return grip * (0.16 + 0.3 * often) + flat * often, 0, 0
    return surface.mark(ob, see)


def low_pump():
    p = Part('pump_low')
    p.lathe([(1.42, 0.0), (1.42, 0.012), (1.33, 0.02)], None, 'steel_dark', 48)
    p.lathe([(1.325, 0.0), (1.325, 0.09), (1.29, 0.12), (1.27, 0.14), (1.27, 0.56), (1.30, 0.60), (1.30, 0.67), (1.22, 0.70), (1.10, 0.70), (1.09, 0.71), (1.09, 0.858), (1.08, 0.868), (0.40, 0.868), (0.39, 0.858), (0.39, 0.74), (0.0, 0.74)], None, 'iron_green', 64)
    for i in range(16):
        q = turn('Z', 22.5 * i)
        p.slab([(1.24, 0.10), (1.318, 0.10), (1.318, 0.16), (1.29, 0.58), (1.24, 0.58)], 0.05, q @ turn('X', 90), 'iron_green', 0.006)
        p.bolt((1.305 * math.cos(math.radians(22.5 * i + 11.25)), 1.305 * math.sin(math.radians(22.5 * i + 11.25)), 0.10), Z, 0.03, washer=False)
        p.bolt((1.0 * math.cos(math.radians(22.5 * i + 11.25)), 1.0 * math.sin(math.radians(22.5 * i + 11.25)), 0.868), Z, 0.028, washer=False)
    for k in (0, 180):
        # The pipes of the engine leave through the floor.
        q = turn('Z', k)
        p.box((0.5, 0.9, 0.02), (1.62, 0, 0.006), 'steel_tread', 0.005, q)
    # The stem of the valve comes up through its packing.
    p.lathe([(0.15, 0.74), (0.15, 0.765), (0.13, 0.775)], None, 'steel_dark', 32)
    p.lathe([(0.105, 0.74), (0.105, 0.86)], None, 'brass_brushed', 24)
    for i in range(6):
        a = math.pi / 3 * i
        p.bolt((0.25 * math.cos(a), 0.25 * math.sin(a), 0.74), Z, 0.034, washer=False)
    ob = p.object()
    p = Part('wheel_0')
    handwheel(p, 1.2, 1.02, 6)
    w = worn(p.object())
    p = Part('lens_0')
    p.lathe([(0.27, 0.93), (0.27, 0.95), (0.20, 0.985), (0.10, 1.0), (0, 1.004)], None, 'lens', 40)
    moving(p.object(), 'lens_0')
    moving(w, 'wheel_0')
    # Strips between the flanges of the bridge carry the same light, for everybody who comes through a portal.
    p = Part('lens_0_bridge')
    for s in (-1, 1):
        p.box((0.012, 5.96, 0.22), (s * 1.50, 0, HIGH - 0.20), 'lens_flat', 0.002, skip='-x' if s > 0 else '+x')
    moving(p.object(), 'lens_0_bridge')
    p = Part('bridge_lamps')
    for s in (-1, 1):
        for k in (-1, 1):
            p.box((0.03, 0.06, 0.26), (s * 1.50, k * 3.01, HIGH - 0.20), 'brass_brushed', 0.006)
    p.object()


def side_pumps():
    """A low base with the wheel, a spindle that turns with it, and the wide pipe above the heads with the lamp. Whoever turns the wheel sees who stands opposite."""
    low, mouth = HIGH + 0.8, HIGH + 2.9
    for i in (1, 2):
        x, _, z = PUMPS[i]
        m = move(x, -z, 0)
        p = Part(f'pump_{i}')
        # Below the gallery its foot carries it to the floor.
        foot = [(1.34, 0), (1.34, 0.10), (1.27, 0.14), (1.27, 1.19), (1.31, 1.20), (1.31, 1.32), (1.27, 1.33), (1.27, 2.69), (1.31, 2.70), (1.31, 2.82), (1.27, 2.83), (1.27, 3.93), (1.31, 3.94), (1.31, 4.1)]
        p.lathe(foot, m, 'iron_green', 48)
        base = [(1.52, HIGH), (1.52, HIGH + 0.08), (1.47, HIGH + 0.12), (1.47, HIGH + 0.42), (1.50, HIGH + 0.46), (1.50, HIGH + 0.53), (1.42, HIGH + 0.56), (1.285, HIGH + 0.56), (1.275, HIGH + 0.57), (1.275, HIGH + 0.655), (1.265, HIGH + 0.665), (0.40, HIGH + 0.665), (0.39, HIGH + 0.655), (0.39, HIGH + 0.61), (0.0, HIGH + 0.61)]
        p.lathe(base, m, 'iron_green', 64)
        for k in range(24):
            a = 2 * math.pi * k / 24
            p.slab([(1.44, HIGH + 0.10), (1.512, HIGH + 0.10), (1.512, HIGH + 0.14), (1.49, HIGH + 0.44), (1.44, HIGH + 0.44)], 0.05, m @ turn('Z', 15 * k) @ turn('X', 90), 'iron_green', 0.006)
        for k in range(12):
            a = 2 * math.pi * k / 12
            p.bolt(m @ Vector((1.18 * math.cos(a), 1.18 * math.sin(a), HIGH + 0.665)), Z, 0.03, washer=False)
        p.lathe([(0.20, HIGH + 0.61), (0.20, HIGH + 0.635), (0.17, HIGH + 0.645), (0.0, HIGH + 0.645)], m, 'steel_dark', 32)
        # The pipe ends in a bell with a gland of brass, where the spindle goes in.
        shaft = [(0.30, mouth + 0.16), (0.55, mouth + 0.12), (0.82, mouth + 0.04), (0.90, mouth), (1.02, mouth), (1.03, mouth + 0.02), (1.03, mouth + 0.10), (1.0, mouth + 0.13), (0.965, mouth + 0.14), (0.965, 8.6)]
        z0 = 8.6
        for z1 in (10.5,):
            shaft += [(1.01, z0 + 0.02), (1.01, z0 + 0.10), (1.02, z0 + 0.12), (1.02, z0 + 0.20), (1.01, z0 + 0.22), (1.01, z0 + 0.30), (0.965, z0 + 0.34), (0.965, z1)]
            z0 = z1
        for z1 in (13.2, 15.8, 18.4):
            shaft += [(1.08, z0 + 0.02), (1.08, z0 + 0.13), (1.08, z0 + 0.29), (0.965, z0 + 0.32), (0.965, z1)]
            z0 = z1
        shaft += [(1.1, 18.42), (1.1, 18.7), (0.98, 18.74), (0.98, 20.3), (1.12, 20.5), (1.12, 20.9), (0.9, 21.0), (0.86, 20.6)]
        # Above the band nobody comes near it.
        k = next(i for i, (_, z) in enumerate(shaft) if z == 8.6) + 1
        p.lathe(shaft[:k], m, 'iron_green', 48)
        p.lathe(shaft[k - 1:], m, 'iron_green', 32)
        p.lathe([(0.0, mouth + 0.10), (0.15, mouth + 0.10), (0.17, mouth + 0.02), (0.27, mouth + 0.02), (0.29, mouth + 0.04), (0.29, mouth + 0.10), (0.36, mouth + 0.12), (0.36, mouth + 0.17)], m, 'brass_brushed', 40)
        for k in range(8):
            a = 2 * math.pi * k / 8
            p.bolt(m @ Vector((0.22 * math.cos(a), 0.22 * math.sin(a), mouth + 0.02)), -Z, 0.03, washer=False)
        for z, d, n in ((mouth, 0.96, 24), (8.62, 0.988, 20)):
            for k in range(n):
                a = 2 * math.pi * k / n
                p.bolt(m @ Vector((d * math.cos(a), d * math.sin(a), z)), -Z, 0.036, washer=False)
        # A collar where the pipe leaves through the sheet iron.
        p.lathe([(1.0, 10.0), (1.35, 9.85), (1.36, 9.9), (1.0, 10.1)], m, 'steel_dark', 40)
        # The band that shows whose pump it is.
        for z in (7.60, 8.34):
            p.lathe([(0.96, z - 0.04), (1.02, z - 0.035), (1.025, z), (1.02, z + 0.035), (0.96, z + 0.04)], m, 'brass_brushed', 48)
        p.object()
        p = Part(f'lens_{i}')
        p.lathe([(1.0, 7.63), (1.0, 8.31)], None, 'lens', 48)
        ob = p.object()
        ob.matrix_world = m
        moving(ob, f'lens_{i}')
        p = Part(f'wheel_{i}')
        handwheel(p, 1.39, low + 0.012, 8, 0.105)
        # Smooth where the packing holds it, with a thread that climbs into the bell when the wheel turns.
        p.lathe([(0.105, HIGH + 0.62), (0.105, mouth + 0.12)], None, 'brass_brushed', 24)
        turns, steps = 12, 9
        p.tube([(0.104 * math.cos(2 * math.pi * k / steps), 0.104 * math.sin(2 * math.pi * k / steps), low + 0.75 + 0.1 * 14 / turns * k / steps) for k in range(steps * turns)], 0.016, 'brass_brushed', 5)
        ob = worn(p.object())
        ob.matrix_world = m
        moving(ob, f'wheel_{i}')


def engine():
    for h in HALVES:
        p = h.part('cylinder')
        m = move(4.3, 0, 0)
        p.lathe([(1.325, 0), (1.325, 0.10), (1.29, 0.14), (1.26, 0.16)], m, 'iron_green', 64)
        for i in range(20):
            a = 2 * math.pi * i / 20
            p.bolt(m @ Vector((1.29 * math.cos(a), 1.29 * math.sin(a), 0.13)), Z, 0.034, washer=False)
        lagging(p, 1.285, 0.16, 1.72, m, 32, 3)
        p.lathe([(1.24, 1.72), (1.31, 1.73), (1.325, 1.76), (1.325, 1.88), (1.30, 1.92), (1.18, 1.94), (1.18, 1.98), (1.115, 1.98), (1.115, 1.70)], m, 'iron_green', 64)
        p.lathe([(1.112, 1.90), (1.175, 1.96), (1.175, 2.0), (1.112, 2.0)], m, 'brass_polished', 64)
        for i in range(24):
            a = 2 * math.pi * i / 24
            p.bolt(m @ Vector((1.25 * math.cos(a), 1.25 * math.sin(a), 1.925)), Z, 0.03, washer=False)
        p.object()
    p = Part('piston')
    p.lathe([(1.0, -2.6), (1.1, -2.6), (1.1, -0.26), (1.09, -0.25)], None, 'brass_brushed', 64)
    p.lathe([(1.09, -0.25), (1.105, -0.24), (1.105, -0.03), (1.09, -0.006), (1.04, 0.0)], None, 'steel_dark', 64)
    p.lathe([(1.04, 0.0), (0.0, 0.0)], None, 'steel_tread', 64)
    for i in range(12):
        a = 2 * math.pi * i / 12
        p.bolt((0.94 * math.cos(a), 0.94 * math.sin(a), 0), Z, 0.026, washer=False)
    # Rings of dark steel show the stroke.
    for z in (-0.7, -1.2, -1.7, -2.2):
        p.lathe([(1.098, z - 0.03), (1.106, z - 0.025), (1.106, z + 0.025), (1.098, z + 0.03)], None, 'steel_dark', 64)
    a = p.object()
    b = bpy.data.objects.new('piston_east', a.data)
    scene.link(b)
    moving(a, 'piston_west').matrix_world = move(-4.3, 0, 2.1)
    moving(b, 'piston_east').matrix_world = move(4.3, 0, 2.1)


def beam():
    """The girder over the engine, from gable to gable. Its cover is a steep roof, so nobody stands on it."""
    p = Part('beam')
    for s in (-1, 1):
        p.box((28, 0.03, 0.8), (0, s * 0.56, 9.4), 'iron_red', 0, skip='-x +x')
        for z in (9.02, 9.78):
            p.box((28, 0.14, 0.04), (0, s * 0.53, z), 'iron_red', 0.006, skip='-x +x')
        for i in range(28):
            p.box((0.09, 0.05, 0.72), (-13.5 + i, s * 0.59, 9.4), 'iron_red', 0.006, skip='-z +z')
            for z in (9.1, 9.7):
                for d in (-0.25, 0.25):
                    p.rivet((-13.5 + i + d, s * 0.576, z), (0, s, 0), 0.05, 'iron_red')
        top = Vector((0, s * 1.1, 0.6)).normalized()
        q = Matrix.Translation((0, s * 0.30, 10.35)) @ turn('X', -s * math.degrees(math.atan2(1.1, 0.6)))
        p.box((28, 1.26, 0.02), (0, 0, 0), 'iron_red', 0, q, skip='-x +x -z')
        for i in range(15):
            p.box((0.08, 1.26, 0.05), (-14 + 2 * i, 0, 0.01), 'iron_red', 0.008, q, skip='-z')
    p.box((28, 1.12, 0.03), (0, 0, 9.015), 'iron_red', 0, skip='-x +x +z')
    p.box((28, 0.16, 0.10), (0, 0, 10.88), 'iron_red', 0.03, skip='-x +x')
    p.object()
    for h in HALVES:
        # Brackets take its load into the gables.
        p = h.part('beam_seat')
        p.slab([(14, 7.3), (14, 9.0), (12.9, 9.0), (12.9, 8.8)], 0.7, move(0, 0, 0) @ turn('X', 90), 'iron_green', 0.02)
        p.box((0.05, 1.0, 1.9), (13.975, 0, 8.05), 'iron_green', 0.01)
        for z in (7.3, 7.9, 8.5):
            for y in (-0.42, 0.42):
                p.bolt((13.95, y, z), -X, 0.05)
        p.object()


GLASS = (9.8, 1.2)                                                      # x, y of a sight glass in its half
FOOT, HEAD = 0.95, 11.05                                                # the glass shows from empty to the red line


def gauges():
    """The sight glass of a chamber, as tall as the hall. White enamel stands behind the water, so its edge reads from everywhere."""
    for h in HALVES:
        x, y = GLASS
        m = move(x, y, 0)
        p = h.part('gauge')
        p.lathe([(1.075, 0), (1.075, 0.12), (1.03, 0.16), (1.03, 0.62), (1.07, 0.66), (1.07, 0.82), (1.05, 0.86), (1.05, FOOT), (0.99, FOOT), (0.88, FOOT)], m, 'iron_green', 48)
        p.lathe([(0.88, HEAD), (0.99, HEAD), (1.05, HEAD), (1.05, HEAD + 0.10), (1.07, HEAD + 0.14), (1.07, 11.55), (1.03, 11.6), (1.03, 11.8), (1.06, 11.84), (1.06, 12.0), (0.8, 12.02), (0.5, 12.3), (0, 12.36)], m, 'iron_green', 48)
        for z in (0.74, HEAD + 0.30):
            for i in range(24):
                a = 2 * math.pi * i / 24
                p.bolt(m @ Vector((1.066 * math.cos(a), 1.066 * math.sin(a), z)), (math.cos(a), math.sin(a), 0), 0.03, washer=False)
        for z in (FOOT + 0.03, HEAD - 0.03):
            p.lathe([(0.98, z - 0.05), (1.065, z - 0.045), (1.065, z + 0.045), (0.98, z + 0.05), (0.98, z - 0.05)], m, 'brass_polished', 48)
        rods = 6
        for i in range(rods):
            a = 2 * math.pi * (i + 0.5) / rods
            p.tube([m @ Vector((1.045 * math.cos(a), 1.045 * math.sin(a), z)) for z in (FOOT, HEAD)], 0.022, 'brass_brushed', 10, caps=False)
        for i in range(1, 6):
            z = FOOT + (HEAD - FOOT) * i / 6
            p.lathe([(1.02, z - 0.03), (1.062, z - 0.028), (1.062, z + 0.028), (1.02, z + 0.03), (1.02, z - 0.03)], m, 'brass_brushed', 48)
        p.object()
        p = Part(f'{h.name}_level')
        p.lathe([(0.93, FOOT), (0.93, HEAD)], None, f'gauge_{h.name}', 48)
        # Its marks are in scenery.ts, a ring of iron for each would be four thousand triangles.
        ob = p.object()
        ob.matrix_world = h.m @ m
        moving(ob, f'{h.name}_level')
        # The colour of the side sits on top, where nothing hides it: teeth for Ember, waves for Tide.
        p = h.part('gauge_collar')
        p.lathe([(1.068, 11.16), (1.072, 11.17), (1.072, 11.52), (1.068, 11.53)], m, f'enamel_{h.name}', 48)
        p.object()['light'] = 'probe'
        p = h.part('gauge_red')
        # The line that ends a flood, the same as around the basin.
        z = HEAD - 0.17
        p.lathe([(1.006, z - 0.10), (1.012, z - 0.10), (1.012, z + 0.10), (1.006, z + 0.10)], m, 'red_line', 48)
        for d in (-0.13, 0.13):
            p.lathe([(1.006, z + d - 0.03), (1.012, z + d - 0.03), (1.012, z + d + 0.03), (1.006, z + d + 0.03)], m, 'enamel_white', 48)
        p.object()['light'] = 'probe'
        # A float rides on the water.
        p = h.part('float')
        p.lathe([(0.91, -0.16), (0.96, -0.16), (0.98, -0.12), (0.98, 0.12), (0.96, 0.16), (0.91, 0.16), (0.91, -0.16)], None, f'enamel_{h.name}', 48)
        if h.ember:
            for i in range(12):
                q = turn('Z', 30 * i)
                p.slab([(-0.17, -0.11), (0.17, -0.11), (0, 0.13)], 0.012, q @ move(0, 0.985, 0) @ turn('X', 90), 'enamel_white', 0.002)
        else:
            for i in range(12):
                a0 = 2 * math.pi * i / 12
                for z in (-0.06, 0.06):
                    p.tube([Vector((0.985 * math.cos(a0 + t * 0.44), 0.985 * math.sin(a0 + t * 0.44), z + 0.028 * math.sin(t * 2 * math.pi))) for t in (k / 8 for k in range(9))], 0.014, 'enamel_white', 6)
        p.frame = Matrix.Identity(4)
        ob = p.object()
        ob.matrix_world = h.m @ m @ move(0, 0, 6)
        moving(ob, f'{h.name}_float')


def build():
    low_pump(); side_pumps(); engine(); beam(); gauges()
