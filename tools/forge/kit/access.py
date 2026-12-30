"""How people get around: stairs, ramps, railings, gratings and walkways. Nothing here is a ladder."""
import math
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, rounded_rect, turn

POST = 1.05                                                             # height of the top rail


def baluster(p, x, y, z=0.0, paint='iron_green', foot=True):
    """Cast stanchion with a ball where each rail passes through."""
    if foot:
        p.lathe([(0.062, 0), (0.062, 0.012), (0.040, 0.020), (0.030, 0.050), (0.022, 0.075)], move(x, y, z), paint, 14)
        for a in (45, 135, 225, 315):
            c, s = math.cos(math.radians(a)) * 0.047, math.sin(math.radians(a)) * 0.047
            p.bolt((x + c, y + s, z + 0.013), Z, 0.011, washer=False)
    body = [(0.022, 0.06 if foot else 0), (0.019, 0.48), (0.030, 0.495), (0.038, 0.525), (0.030, 0.555), (0.018, 0.57), (0.016, POST - 0.052), (0.028, POST - 0.036), (0.036, POST), (0.028, POST + 0.032), (0.0, POST + 0.040)]
    p.lathe(body, move(x, y, z), paint, 12)


def railing(p, length=2.0, kick=True, paint='iron_green'):
    """Rail of `length` with posts every metre, half a pitch from the ends, so that rails join in a straight run.
    The top rail is brass, where every hand has been."""
    n = round(length)
    for i in range(n):
        baluster(p, -length / 2 + 0.5 + i, 0, paint=paint)
    p.tube([(-length / 2, 0, POST), (length / 2, 0, POST)], 0.024, 'brass_polished', 14, caps=False)
    p.tube([(-length / 2, 0, 0.525), (length / 2, 0, 0.525)], 0.015, paint, 10, caps=False)
    if kick:
        p.box((length, 0.008, 0.13), (0, -0.030, 0.085), 'steel_dark', 0.002, skip='-x +x')
        for i in range(n):
            for d in (-0.03, 0.03):
                p.bolt((-length / 2 + 0.5 + i + d, -0.026, 0.09), Y, 0.010, washer=False)


def railing_end(p, paint='iron_green'):
    """The rail turns down into the floor. Joins a run at +X."""
    baluster(p, 0.30, 0, paint=paint)
    p.tube([(0.5, 0, POST), (0.06, 0, POST), (0.06, 0, 0.0)], 0.024, 'brass_polished', 14, 0.16, caps=False, steps=8)
    p.lathe([(0.052, 0), (0.052, 0.012), (0.030, 0.022), (0.026, 0.05)], move(0.06, 0, 0), paint, 14)
    p.tube([(0.5, 0, 0.525), (0.06, 0, 0.525)], 0.015, paint, 10, caps=False)


def railing_corner(p, paint='iron_green'):
    """Quarter turn from a run along -X to a run along -Y."""
    r = 0.22
    p.tube([(-0.5, 0, POST), (0, 0, POST), (0, -0.5, POST)], 0.024, 'brass_polished', 14, r, caps=False, steps=8)
    p.tube([(-0.5, 0, 0.525), (0, 0, 0.525), (0, -0.5, 0.525)], 0.015, paint, 10, r, caps=False, steps=8)
    d = r * (1 - math.sqrt(0.5))
    baluster(p, -d, -d, paint=paint)


def railing_slope(p, run=2.0, rise=1.0, paint='iron_green'):
    """For stairs and ramps that climb along +X."""
    n = round(run)
    for i in range(n):
        t = (i + 0.5) / n
        baluster(p, -run / 2 + run * t, 0, rise * t, paint)
    p.tube([(-run / 2, 0, POST), (run / 2, 0, POST + rise)], 0.024, 'brass_polished', 14, caps=False)
    p.tube([(-run / 2, 0, 0.525), (run / 2, 0, 0.525 + rise)], 0.015, paint, 10, caps=False)


def parapet_glass(p, length=2.0):
    """Wired glass in an iron frame, chest high."""
    for x in (-length / 2 + 0.035, length / 2 - 0.035):
        p.box((0.07, 0.07, 1.1), (x, 0, 0.55), 'iron_green', 0.008, skip='-z')
    p.box((length - 0.14, 0.05, 0.07), (0, 0, 0.115), 'iron_green', 0.006, skip='-x +x')
    p.box((length, 0.085, 0.035), (0, 0, 1.1175), 'brass_polished', 0.012)
    p.box((length - 0.14, 0.018, 0.95), (0, 0, 0.625), 'glass_wired', 0.002, skip='-x +x -z +z')
    for x in (-length / 2 + 0.078, length / 2 - 0.078):
        p.box((0.016, 0.04, 0.95), (x, 0, 0.625), 'steel_dark', 0.003, skip='-z +z')
    for z in (0.158, 1.092):
        p.box((length - 0.172, 0.04, 0.016), (0, 0, z), 'steel_dark', 0.003, skip='-x +x')


def grating(p, sx=1.0, sy=1.0, depth=0.035, frame=True):
    """Bearing bars along Y, twisted rods across. The top is at z = 0. Far versions use the flat surface with holes."""
    if p.lod:
        p.box((sx, sy, depth), (0, 0, -depth / 2), 'grating', 0, skip='-x +x -y +y -z')
        p.box((sx, sy, 0.002), (0, 0, -depth), 'grating', 0, skip='-x +x -y +y +z')
    else:
        n, k = round(sx * 30), round(sy * 10)
        for i in range(n):
            p.box((0.0035, sy - (0.012 if frame else 0), depth), (-sx / 2 + (i + 0.5) / 30, 0, -depth / 2), 'steel_galvanised', 0, skip='-y +y', grain='y')
        for j in range(k):
            p.box((sx - (0.012 if frame else 0), 0.006, 0.006), (0, -sy / 2 + (j + 0.5) / 10, -0.0035), 'steel_galvanised', 0, skip='-x +x -z')
    if frame:
        for s in (-1, 1):
            p.box((sx, 0.006, depth + 0.004), (0, s * (sy / 2 - 0.003), -depth / 2 - 0.002), 'steel_galvanised', 0.001)
            p.box((0.006, sy - 0.012, depth + 0.004), (s * (sx / 2 - 0.003), 0, -depth / 2 - 0.002), 'steel_galvanised', 0.001, skip='-y +y', grain='y')


def stair_steel(p, width=2.0, rise=2.0, run=3.0):
    """Channel stringers and tread plate steps with worn noses. Climbs along +X from the origin, centred on Y."""
    n = round(rise / 0.2)
    going = run / n
    slope = math.atan2(rise, run)
    length = math.hypot(run, rise)
    for s in (-1, 1):
        y = s * (width / 2 - 0.035)
        m = move(run / 2, y, rise / 2 - 0.05) @ turn('Y', -math.degrees(slope))
        p.box((length + 0.12, 0.012, 0.26), (0, 0, 0), 'iron_green', 0.003, m)
        for z in (-0.124, 0.124):
            p.box((length + 0.12, 0.07, 0.012), (0, -s * 0.029, z), 'iron_green', 0.003, m)
    for i in range(n):
        x, z = (i + 0.5) * going, (i + 1) * rise / n
        p.box((going + 0.02, width - 0.10, 0.008), (x, 0, z - 0.004), 'steel_tread', 0.001, skip='-y +y')
        p.box((0.045, width - 0.10, 0.011), (x - going / 2 + 0.012, 0, z - 0.0045), 'brass_brushed' if False else 'steel_dark', 0.003, skip='-y +y')
        p.box((0.008, width - 0.10, 0.050), (x - going / 2 - 0.006, 0, z - 0.032), 'steel_dark', 0.002, skip='-y +y')
        if p.lod == 0:
            for s in (-1, 1):
                p.box((going * 0.8, 0.045, 0.006), (x, s * (width / 2 - 0.066), z - 0.012), 'iron_green', 0.001)
                for d in (-0.07, 0.07):
                    p.bolt((x + d, s * (width / 2 - 0.029), z - 0.035), (0, s, 0), 0.014, washer=False)


def stair_concrete(p, width=2.0, rise=1.0, run=1.5):
    """Solid steps of precast concrete with a steel nosing let into each edge."""
    n = round(rise / 0.2)
    going, h = run / n, rise / n
    for i in range(n):
        x0 = i * going
        p.box((run - x0, width, h), ((x0 + run) / 2, 0, (i + 0.5) * h), 'concrete_precast', 0.006, skip='-z +x' if i == 0 else '-z +x')
        p.box((0.040, width - 0.06, 0.008), (x0 + 0.026, 0, (i + 1) * h + 0.0005), 'steel_dark', 0.002, skip='-z')
    if p.lod < 2:
        for s in (-1, 1):
            p.slab([(-0.12, 0), (run, 0), (run, rise + 0.10), (run - 0.05, rise + 0.10), (-0.12, 0.10)], 0.14, move(0, s * (width / 2 + 0.07), 0) @ turn('X', 90), 'concrete_precast', 0.012)


def ramp_steel(p, width=2.0, rise=1.0, run=3.0):
    """Tread plate on a frame, with low kerbs. Climbs along +X from the origin."""
    slope, length = math.degrees(math.atan2(rise, run)), math.hypot(run, rise)
    m = move(run / 2, 0, rise / 2) @ turn('Y', -slope)
    p.box((length, width, 0.010), (0, 0, -0.005), 'steel_tread', 0.002, m)
    for s in (-1, 1):
        p.box((length, 0.012, 0.20), (0, s * (width / 2 - 0.006), -0.045), 'iron_green', 0.003, m)
        p.box((length, 0.06, 0.012), (0, s * (width / 2 - 0.030), 0.061), 'iron_green', 0.003, m)
        for i in range(round(length / 0.4)):
            p.bolt((m @ move(-length / 2 + 0.2 + i * 0.4, s * width / 2, -0.09)).translation, (0, s, 0), 0.016)
    for i in range(round(length)):
        p.box((0.06, width - 0.03, 0.10), (-length / 2 + 0.5 + i, 0, -0.062), 'iron_green', 0.003, m)


def walkway(p, length=4.0, width=2.0):
    """A stretch of gantry floor: two channels, cross beams and grating. Walks along X, top at z = 0."""
    for s in (-1, 1):
        y = s * (width / 2 - 0.006)
        p.box((length, 0.012, 0.24), (0, y, -0.105), 'iron_green', 0.003, skip='-x +x')
        for z in (0.009, -0.219):
            p.box((length, 0.07, 0.012), (0, s * (width / 2 - 0.035), z), 'iron_green', 0.003, skip='-x +x')
        for i in range(round(length / 0.5)):
            p.bolt((-length / 2 + 0.25 + i * 0.5, s * width / 2, -0.10), (0, s, 0), 0.020)
    for i in range(round(length)):
        x = -length / 2 + 0.5 + i
        p.box((0.010, width - 0.03, 0.12), (x, 0, -0.10), 'iron_green', 0.002)
        p.box((0.070, width - 0.03, 0.010), (x, 0, -0.040), 'iron_green', 0.002)
    frame = p.frame
    for i in range(round(length)):
        p.frame = frame @ move(-length / 2 + 0.5 + i, 0, 0)
        grating(p, 0.995, width - 0.145, 0.035)
    p.frame = frame


PARTS = {
    'railing_1m': lambda p: railing(p, 1), 'railing_2m': railing, 'railing_4m': lambda p: railing(p, 4),
    'railing_end': railing_end, 'railing_corner': railing_corner,
    'railing_slope_2x1': railing_slope, 'railing_slope_3x2': lambda p: railing_slope(p, 3, 2), 'railing_slope_3x1': lambda p: railing_slope(p, 3, 1),
    'parapet_glass_2m': parapet_glass,
    'grating_1x1': grating, 'grating_1x2': lambda p: grating(p, 1, 2), 'grating_2x2': lambda p: grating(p, 2, 2),
    'stair_steel_2x2': stair_steel, 'stair_steel_2x1': lambda p: stair_steel(p, 2, 1, 1.5),
    'stair_concrete_2x1': stair_concrete, 'stair_concrete_3x1': lambda p: stair_concrete(p, 3, 1, 1.5), 'stair_concrete_2x2': lambda p: stair_concrete(p, 2, 2, 3),
    'ramp_steel_2x1': ramp_steel, 'ramp_steel_3x1': lambda p: ramp_steel(p, 3, 1, 4),
    'walkway_2m': lambda p: walkway(p, 2), 'walkway_4m': walkway,
}
