"""Moving things and what turns them: the great valve wheel, gears, shafts, bearings, winches and chain.
Every part that turns has its axis along local X or Z and its centre at the origin, so the game can spin it."""
import math
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, turn
from pipes import handwheel


def valve_wheel(p, r=0.75, paint='iron_red'):
    """The wheel of a pump. It turns around Y and faces +Y. Its rim has six grips, worn to brass."""
    m = facing((0, 0, 0), Y)
    n = p.sides(48)
    rim = [(r * math.cos(2 * math.pi * i / n), 0, r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    p.tube(rim, 0.042, paint, 14, closed=True)
    p.lathe([(0.05, -0.10), (0.125, -0.10), (0.135, -0.09), (0.135, -0.03), (0.165, -0.015), (0.170, 0.0), (0.165, 0.015), (0.135, 0.03), (0.135, 0.075), (0.120, 0.09), (0.07, 0.095)], m, paint, 28)
    p.lathe([(0.075, 0.085), (0.075, 0.12), (0.065, 0.13), (0, 0.13)], m, 'brass_polished', 6, exact=True)
    for i in range(6):
        a = math.radians(60 * i)
        c, s = math.cos(a), math.sin(a)
        mid, out = r * 0.52, r - 0.02
        # Spokes of cross section, thick at the hub.
        q = m @ turn('Z', 60 * i)
        w = out - 0.12
        p.slab([(0.12, -0.050), (out, -0.026), (out, 0.026), (0.12, 0.050)], 0.022, q, paint, 0.005)
        p.slab([(0.12, -0.055), (out, -0.022), (out, 0.022), (0.12, 0.055)], 0.020, q @ turn('X', 90), paint, 0.005)
        b = math.radians(60 * i + 30)
        span = math.radians(9)
        k = 6 if p.lod == 0 else 3
        grip = [(r * math.cos(b + span * t), 0, r * math.sin(b + span * t)) for t in ((j / k) * 2 - 1 for j in range(k + 1))]
        p.tube(grip, 0.050, 'brass_polished', 14, caps=True)
        for t in (-1.12, 1.12):
            d = b + span * t
            f = facing((r * math.cos(d), 0, r * math.sin(d)), (-math.sin(d), 0, math.cos(d)))
            p.lathe([(0.042, -0.012), (0.058, -0.008), (0.058, 0.008), (0.042, 0.012)], f, paint, 14)


def valve_pedestal(p, paint='iron_green'):
    """Stand for the great wheel. The wheel's centre sits at 1.25 m above the floor, 0.42 m in front (+Y)."""
    p.box((0.95, 0.75, 0.14), (0, 0, 0.07), 'concrete_precast', 0.015, skip='-z')
    p.box((0.72, 0.52, 0.03), (0, 0, 0.155), paint, 0.005, skip='-z')
    for x in (-0.3, 0.3):
        for y in (-0.2, 0.2):
            p.bolt((x, y, 0.17), Z, 0.030)
    side = [(-0.21, 0.17), (0.21, 0.17), (0.17, 0.75), (0.155, 1.05), (0.155, 1.44), (-0.155, 1.44), (-0.155, 1.05), (-0.17, 0.75)]
    for s in (-1, 1):
        p.slab(side, 0.030, move(s * 0.20, 0, 0) @ turn('Z', 90) @ turn('X', 90), paint, 0.006, [circle(0.055, p.sides(20), 0, (0, 0.62)), ])
        p.slab([(0.22, 0.17), (0.34, 0.17), (0.235, 0.62), (0.22, 0.62)] if s > 0 else [(-0.22, 0.17), (-0.34, 0.17), (-0.235, 0.62), (-0.22, 0.62)], 0.022, turn('X', 90), paint, 0.004)
    p.box((0.37, 0.022, 0.60), (0, -0.115, 0.48), paint, 0.003)
    p.box((0.44, 0.34, 0.05), (0, 0, 1.462), paint, 0.010)
    m = facing((0, 0, 1.25), Y)
    p.lathe([(0.15, -0.20), (0.15, 0.17), (0.165, 0.18), (0.165, 0.215), (0.11, 0.225), (0.10, 0.25)], m, paint, 28)
    p.lathe([(0.045, 0.2), (0.045, 0.44)], m, 'steel_dark', 20)
    for i in range(6):
        a = math.radians(60 * i + 30)
        p.bolt((math.cos(a) * 0.132, 0.223, 1.25 + math.sin(a) * 0.132), Y, 0.018, washer=False)
    p.lathe([(0.022, 0), (0.022, 0.03), (0.030, 0.034), (0.030, 0.05), (0, 0.056)], move(0, 0, 1.487), 'brass_polished', 14)


def gear(p, r=1.0, teeth=40, width=0.16, paint='iron_green', spokes=6):
    """Spur gear around X. Bright flanks where the teeth meet, painted everywhere else."""
    pitch = 2 * math.pi / teeth
    m = turn('Y', 90)
    d = r * 2 / teeth                                                   # module
    out, root = r + d * 0.9, r - d * 1.15
    if p.lod < 2:
        prof = []
        for i in range(teeth):
            a = i * pitch
            prof += [(root, a - pitch * 0.30), (r * 1.0, a - pitch * 0.225), (out, a - pitch * 0.115), (out, a + pitch * 0.115), (r * 1.0, a + pitch * 0.225), (root, a + pitch * 0.30)]
        outline = [(q * math.cos(a), q * math.sin(a)) for q, a in prof]
    else:
        outline = circle(r, 32)
    inner = root - 0.055 * r - 0.02
    p.slab(outline, width, m, 'steel_dark', 0.004, [circle(inner, p.sides(56))])
    for s in (-1, 1):
        p.lathe([(root - 0.004, 0), (root - 0.004, 0.012), (inner + 0.012 * r, 0.012), (inner - 0.012 * r, 0)], m @ move(0, 0, s * width / 2) @ (turn('X', 180) if s < 0 else turn('X', 0)), paint, 56)
    p.lathe([(inner + 0.001, width / 2), (inner - 0.02 * r, width * 0.2), (inner - 0.02 * r, -width * 0.2), (inner + 0.001, -width / 2)], m, paint, 56)
    hub = max(0.10, r * 0.17)
    p.lathe([(hub * 0.42, -width * 0.62), (hub, -width * 0.62), (hub * 1.04, -width * 0.58), (hub * 1.04, width * 0.58), (hub, width * 0.62), (hub * 0.42, width * 0.62)], m, paint, 28)
    for i in range(spokes):
        q = m @ turn('Z', 360 / spokes * i)
        a, b = hub * 0.95, inner - 0.01 * r
        p.slab([(a, -hub * 0.42), (b, -hub * 0.62), (b, hub * 0.62), (a, hub * 0.42)], width * 0.22, q, paint, 0.006)
        p.slab([(a, -width * 0.40), (b, -width * 0.36), (b, width * 0.36), (a, width * 0.40)], width * 0.20, q @ turn('X', 90), paint, 0.006)


def shaft(p, length=2.0, r=0.06):
    """Turned steel, along X, with collars."""
    p.tube([(-length / 2, 0, 0), (length / 2, 0, 0)], r, 'steel_dark', 20)
    for x in (-length / 2 + 0.22, length / 2 - 0.22):
        p.lathe([(r, -0.035), (r * 1.55, -0.032), (r * 1.6, -0.026), (r * 1.6, 0.026), (r * 1.55, 0.032), (r, 0.035)], facing((x, 0, 0), X), 'steel_dark', 20)
        p.bolt((x, 0, r * 1.6), Z, 0.016, washer=False)


def coupling(p, r=0.06, paint='iron_green'):
    m = turn('Y', 90)
    for s in (-1, 1):
        q = m if s > 0 else m @ turn('X', 180)
        p.lathe([(r, 0.12), (r * 1.7, 0.12), (r * 1.75, 0.115), (r * 1.75, 0.05), (r * 3.0, 0.045), (r * 3.05, 0.040), (r * 3.05, 0.004), (r * 3.0, 0.0)], q, paint, 28)
        for i in range(6):
            a = math.radians(60 * i + (0 if s > 0 else 0))
            p.bolt((s * 0.046, math.cos(a) * r * 2.35, math.sin(a) * r * 2.35), (s, 0, 0), 0.020, washer=False)


def bearing(p, r=0.06, paint='iron_green'):
    """Split bearing block for a shaft along X. The shaft is at the origin, the foot 0.18 m below."""
    h = 0.18
    p.box((0.15, 0.46, 0.035), (0, 0, -h + 0.0175), paint, 0.005, skip='-z')
    n = 12 if p.lod == 0 else 6
    top = [(0.125 * math.cos(math.pi * i / n), 0.125 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    m = turn('Z', 90) @ turn('X', 90)
    p.slab([(-0.15, -h + 0.035), (0.15, -h + 0.035), (0.125, -0.04), (0.125, 0)] + top[1:-1] + [(-0.125, 0), (-0.125, -0.04)], 0.12, m, paint, 0.008)
    p.box((0.13, 0.33, 0.045), (0, 0, 0.0), paint, 0.006)
    for y in (-1, 1):
        p.bolt((0, y * 0.145, 0.023), Z, 0.022)
        p.bolt((0, y * 0.195, -h + 0.035), Z, 0.026)
    p.lathe([(r * 1.02, -0.072), (r * 1.4, -0.072), (r * 1.4, 0.072), (r * 1.02, 0.072)], turn('Y', 90), 'brass_brushed', 20)
    p.lathe([(0.014, 0), (0.014, 0.02), (0.024, 0.024), (0.024, 0.05), (0, 0.055)], move(0, 0, 0.122), 'brass_polished', 12)


def chain(p, length=1.0, d=0.016, pitch=0.075):
    """Welded links hanging down from the origin."""
    n = round(length / pitch)
    w, k = 0.026, (4, 2, 1)[p.lod]
    for i in range(n):
        z = -pitch * (i + 0.5)
        h = pitch / 2 - 0.004
        pts = []
        for s in (1, -1):
            for j in range(k + 1):
                a = math.pi * j / k
                pts.append((s * w * math.cos(a) * 0.72, 0, s * (h * 0.55 + w * math.sin(a) * 0.72) + 0))
        m = move(0, 0, z) @ turn('Z', 90 * (i % 2) + 45)
        p.tube([(m @ move(*q)).translation for q in pts], d / 2 * 0.95, 'steel_dark', 8, closed=True)


def hook(p):
    """Crane hook with its block. Hangs from the origin."""
    m = turn('X', 90)
    p.box((0.05, 0.20, 0.34), (0.055, 0, -0.17), 'iron_red', 0.012)
    p.box((0.05, 0.20, 0.34), (-0.055, 0, -0.17), 'iron_red', 0.012)
    p.lathe([(0.03, -0.028), (0.125, -0.028), (0.105, -0.008), (0.105, 0.008), (0.125, 0.028), (0.03, 0.028)], move(0, 0, -0.14) @ turn('Y', 90), 'steel_dark', 28)
    p.lathe([(0.028, -0.09), (0.028, 0.09)], move(0, 0, -0.14) @ turn('Y', 90), 'brass_brushed', 14)
    p.lathe([(0.045, 0), (0.05, 0.02), (0.05, 0.05), (0.03, 0.055)], move(0, 0, -0.40), 'steel_dark', 16)
    pts = [(0, 0, -0.38), (0, 0, -0.50)]
    pts += [(0.10 * math.sin(a) - 0.0, 0, -0.60 + 0.10 * math.cos(a)) for a in (math.radians(20 + 255 * i / 12) for i in range(13))]
    p.tube(pts, 0.030, 'steel_dark', 12)


def winch(p, paint='iron_green'):
    """Drum with rope between two cheeks. Axis along X at 0.62 m."""
    for s in (-1, 1):
        p.slab([(-0.42, 0), (0.42, 0), (0.42, 0.05), (0.16, 0.74), (0.10, 0.80), (-0.10, 0.80), (-0.16, 0.74), (-0.42, 0.05)], 0.035, move(s * 0.50, 0, 0) @ turn('Z', 90) @ turn('X', 90), paint, 0.006, [circle(0.10, p.sides(20), 0, (0, 0.27))])
        p.lathe([(0.055, 0), (0.12, 0), (0.12, 0.045), (0.105, 0.055), (0.055, 0.055)], facing((s * 0.5175, 0, 0.62), (s, 0, 0)), paint, 24)
        p.box((0.10, 0.92, 0.03), (s * 0.54, 0, 0.015), paint, 0.004, skip='-z')
        for y in (-0.38, 0.38):
            p.bolt((s * 0.565, y, 0.03), Z, 0.026)
        p.lathe([(0.10, 0), (0.33, 0), (0.335, 0.004), (0.335, 0.018), (0.33, 0.022), (0.18, 0.022)], facing((s * 0.445, 0, 0.62), (-s, 0, 0)), paint, 36)
    rope, turns = 0.013, 30 if p.lod == 0 else 0
    if turns:
        prof = []
        for i in range(turns):
            z = -0.41 + 0.82 * (i + 0.5) / turns
            prof += [(0.212, z - 0.0135), (0.222, z - 0.006), (0.222, z + 0.006)]
        p.lathe(prof + [(0.212, 0.41)], facing((0, 0, 0.62), X), 'steel_dark', 28)
    else:
        p.lathe([(0.22, -0.41), (0.22, 0.41)], facing((0, 0, 0.62), X), 'steel_dark', 24)
    p.tube([(-0.68, 0, 0.62), (0.74, 0, 0.62)], 0.038, 'steel_dark', 16)
    handwheel(p, facing((0.74, 0, 0.62), X), 0.30, 'iron_red', 5, 0.020)


def gantry_crane_beam(p, length=6.0):
    """Two channels with a rail for a trolley. Along X, underside at z = 0."""
    for s in (-1, 1):
        sec = [(s * (0.10 + a), b) for a, b in ((0, 0), (0.09, 0), (0.09, 0.014), (0.012, 0.014), (0.012, 0.306), (0.09, 0.306), (0.09, 0.32), (0, 0.32))]
        p.extrude(sec, length, None, 'iron_red')
    for i in range(round(length)):
        p.box((0.10, 0.20, 0.012), (-length / 2 + 0.5 + i, 0, 0.30), 'iron_red', 0.002)
    p.box((length, 0.05, 0.06), (0, 0, 0.35), 'steel_dark', 0.006)


PARTS = {
    'valve_wheel': valve_wheel, 'valve_pedestal': valve_pedestal,
    'gear_2m': gear, 'gear_1m': lambda p: gear(p, 0.5, 24, 0.12, 'iron_red', 5), 'gear_3m': lambda p: gear(p, 1.5, 60, 0.22),
    'shaft_2m': shaft, 'shaft_4m': lambda p: shaft(p, 4), 'coupling': coupling, 'bearing': bearing,
    'chain_1m': chain, 'chain_2m': lambda p: chain(p, 2), 'hook': hook, 'winch': winch,
    'crane_beam_6m': gantry_crane_beam,
}
