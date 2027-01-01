"""What holds the works up: cast columns, riveted girders, lattice trusses, brackets and concrete piers."""
import math
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, turn


def i_section(h, w, web, flange):
    a, b, t = w / 2, h / 2, web / 2
    return [(-a, -b), (a, -b), (a, -b + flange), (t, -b + flange), (t, b - flange), (a, b - flange), (a, b), (-a, b), (-a, b - flange), (-t, b - flange), (-t, -b + flange), (-a, -b + flange)]


def angle_section(s, t):
    return [(0, 0), (s, 0), (s, t), (t, t), (t, s), (0, s)]


def column_iron(p, height=4.0, paint='iron_green'):
    """Hollow cast column: a ribbed foot bolted to a stone pad, a slim shaft, rings, and a head that carries a girder."""
    p.box((0.84, 0.84, 0.12), (0, 0, 0.06), 'concrete_precast', 0.012, skip='-z')
    p.box((0.62, 0.62, 0.035), (0, 0, 0.1375), paint, 0.005, skip='-z')
    for x in (-0.25, 0.25):
        for y in (-0.25, 0.25):
            p.bolt((x, y, 0.155), Z, 0.032, 'steel_dark')
    z = 0.155
    top = height - 0.155
    foot = [(0.215, z), (0.215, z + 0.03), (0.185, z + 0.05), (0.180, z + 0.24), (0.198, z + 0.255), (0.205, z + 0.275), (0.198, z + 0.295),
            (0.158, z + 0.33), (0.146, z + 0.42)]
    if height > 3.4:
        ring = z + 1.12
        foot += [(0.143, ring - 0.05), (0.160, ring - 0.035), (0.168, ring), (0.160, ring + 0.035), (0.143, ring + 0.05)]
    head = [(0.132, top - 0.52), (0.150, top - 0.50), (0.158, top - 0.475), (0.150, top - 0.45), (0.134, top - 0.43), (0.137, top - 0.30),
            (0.160, top - 0.21), (0.205, top - 0.12), (0.255, top - 0.07), (0.262, top - 0.04), (0.250, top)]
    p.lathe(foot + head, None, paint, 28)
    for k in range(8):                                                   # ribs at the foot
        a = k * 45 + 22.5
        p.slab([(0.17, 0), (0.285, 0), (0.285, 0.02), (0.19, 0.19), (0.17, 0.19)], 0.018, turn('Z', a) @ move(0, 0, z) @ turn('X', 90), paint, 0.003)
    p.box((0.62, 0.62, 0.035), (0, 0, top + 0.0175), paint, 0.005)
    p.box((0.50, 0.50, 0.12), (0, 0, height - 0.06), paint, 0.006, skip='+z')
    for x in (-0.25, 0.25):
        for y in (-0.25, 0.25):
            p.bolt((x, y, top), -Z, 0.026, 'steel_dark', False)


def bracket_arch(p, size=1.0, paint='iron_green'):
    """Cast spandrel between a column and a girder: a quarter arch, a straight back and a ring in the corner. Lies along +X."""
    n = {0: 14, 1: 8, 2: 5}[p.lod]
    r = size - 0.09
    arc = [(size - r * math.cos(t), -size + r * math.sin(t)) for t in (math.pi / 2 * i / n for i in range(n + 1))]
    outline = [(0, 0), (0, -size)] + arc + [(size, 0)]
    hole_r = size * 0.17
    at = (size * 0.27, -size * 0.27)
    holes = [circle(hole_r, p.sides(24), 0, at)]
    m = turn('X', 90)
    p.slab(outline, 0.028, m, paint, 0.004, holes)
    ring = [(at[0] + hole_r * math.cos(2 * math.pi * i / p.sides(24)), 0, at[1] + hole_r * math.sin(2 * math.pi * i / p.sides(24))) for i in range(p.sides(24))]
    p.tube(ring, 0.022, paint, 8, closed=True)
    p.tube([(x, 0, z) for x, z in arc], 0.030, paint, 8)
    p.box((0.022, 0.13, size - 0.01), (0.011, 0, -size / 2), paint, 0.004)
    p.box((size - 0.022, 0.13, 0.022), (size / 2 + 0.011, 0, -0.011), paint, 0.004)
    for t in (0.18, 0.5, 0.82):
        for y in (-0.042, 0.042):
            p.bolt((0.022, y, -size * t), X, 0.018)
            p.bolt((size * t + 0.02, y, -0.022), -Z, 0.018)


def girder(p, length=4.0, height=0.6, paint='iron_green'):
    """Riveted plate girder. Web, flanges of two plates, angles in the corners, stiffeners every metre. Top at z = 0."""
    zc = -height / 2
    p.box((length, 0.014, height - 0.05), (0, 0, zc), paint, 0.001, skip='-x +x +z -z')
    for s in (1, -1):
        p.box((length, 0.26, 0.022), (0, 0, zc + s * (height / 2 - 0.011)), paint, 0.003)
        for y in (1, -1):
            # Angles that tie web and flange together.
            sec = [(y * (0.007 + a), zc + s * (height / 2 - 0.022 - b)) for a, b in angle_section(0.085, 0.011)]
            p.extrude(sec, length, None, paint, False)
    pitch = 0.125 if p.lod == 0 else 0.25
    n = round(length / pitch)
    for i in range(n):
        x = -length / 2 + pitch * (i + 0.5)
        for y in (-1, 1):
            for s in (1, -1):
                p.rivet((x, y * 0.018, zc + s * (height / 2 - 0.022 - 0.050)), (0, y, 0), 0.028, paint)
                p.rivet((x, y * 0.095, zc + s * (height / 2 - 0.022)), (0, 0, s), 0.028, paint) if s < 0 else None
    for i in range(round(length) + 1):
        x = -length / 2 + i
        x = max(-length / 2 + 0.045, min(length / 2 - 0.045, x))
        for y in (-1, 1):
            p.box((0.075, 0.010, height - 0.066), (x, y * 0.023, zc), paint, 0.002, skip='-z +z')
            p.box((0.012, 0.085, height - 0.066), (x - 0.03, y * 0.066, zc), paint, 0.002, skip='-z +z')
            for k in range(1, 4):
                p.rivet((x + 0.015, y * 0.028, -height * k / 4), (0, y, 0), 0.028, paint)


def beam(p, length=4.0, height=0.3, paint='iron_red'):
    """Rolled section with end plates. Top at z = 0."""
    p.extrude([(y, z - height / 2) for y, z in i_section(height, height * 0.5, 0.012, 0.018)], length - 0.03, None, paint, False)
    for s in (-1, 1):
        p.box((0.015, height * 0.5 + 0.02, height + 0.02), (s * (length / 2 - 0.0075), 0, -height / 2), paint, 0.003)
        for y in (-1, 1):
            for z in (0.25, 0.75):
                p.bolt((s * (length / 2 - 0.015), y * height * 0.16, -height * z), (-s, 0, 0), 0.020, washer=False)


def truss(p, length=4.0, height=0.75, paint='iron_green'):
    """Lattice girder of angles and flat bars with gusset plates. Top at z = 0."""
    for z, flip in ((0, -1), (-height, 1)):
        for y in (1, -1):
            sec = [(y * (0.006 + a), z + flip * b) for a, b in angle_section(0.075, 0.010)]
            p.extrude(sec, length, None, paint)
        p.box((length, 0.20, 0.012), (0, 0, z - flip * -0.006 if flip > 0 else z + 0.006 - 0.012), paint, 0.002) if p.lod < 2 else None
    n = round(length / 0.5)
    reach = math.hypot(0.5, height - 0.10)
    tilt = math.degrees(math.atan2(height - 0.10, 0.5))
    for i in range(n):
        x = -length / 2 + 0.25 + i * 0.5
        s = 1 if i % 2 else -1
        for y in (1, -1) if p.lod < 2 else (1,):
            p.box((reach + 0.06, 0.009, 0.060), (0, 0, 0), paint, 0.002, move(x, y * 0.0105, -height / 2) @ turn('Y', -s * tilt), skip='-x +x')
        for e in (-1, 1):
            zt = -0.05 if s * e > 0 else -height + 0.05
            p.rivet((x + e * 0.225, 0.015, zt), Y, 0.030, paint)
            p.rivet((x + e * 0.225, -0.015, zt), -Y, 0.030, paint)
    for i in range(n + 1):
        x = -length / 2 + i * 0.5
        low = i % 2 == 1
        z = -height + 0.085 if low else -0.085
        w = 0.24 if 0 < i < n else 0.14
        x = min(max(x, -length / 2 + w / 2), length / 2 - w / 2)
        p.box((w, 0.012, 0.15), (x, 0, z), paint, 0.002)


def column_concrete(p, height=4.0):
    """Square pier of cast concrete with broad chamfers and a steel shoe against knocks."""
    s = 0.6
    c = 0.05
    ring = [(-s / 2 + c, -s / 2), (s / 2 - c, -s / 2), (s / 2, -s / 2 + c), (s / 2, s / 2 - c), (s / 2 - c, s / 2), (-s / 2 + c, s / 2), (-s / 2, s / 2 - c), (-s / 2, -s / 2 + c)]
    upright = turn('Y', -90) @ turn('X', 90)
    p.extrude([(y, z) for y, z in ring], height, move(0, 0, height / 2) @ turn('Y', 90), 'concrete_board_weathered', True)
    for k in range(4):                                                   # corner irons
        m = turn('Z', 90 * k)
        for dx, a in ((0.0, 45),):
            p.box((0.105, 0.010, 1.1), (0, 0, 0), 'steel_dark', 0.003, m @ move(s / 2 - c / 2 + 0.001, -s / 2 + c / 2 - 0.001, 0.56) @ turn('Z', 45), skip='-z')
        for z in (0.14, 0.56, 0.98):
            p.bolt((m @ move(s / 2 - c / 2 + 0.005, -s / 2 + c / 2 - 0.005, z)).translation, m.to_3x3() @ (X - Y), 0.016, washer=False)


def buttress(p, height=4.0, depth=1.0):
    """Sloping concrete buttress, half a metre wide, that leans against a wall at -Y."""
    w = 0.5
    side = [(0, 0), (depth, 0), (depth, 0.35), (0.34, height), (0, height)]
    p.slab(side, w, turn('Z', 90) @ turn('X', 90), 'concrete_cast', 0.03)


PARTS = {
    'column_iron_3m': lambda p: column_iron(p, 3), 'column_iron_4m': lambda p: column_iron(p, 4), 'column_iron_6m': lambda p: column_iron(p, 6),
    'column_concrete_4m': column_concrete, 'column_concrete_6m': lambda p: column_concrete(p, 6),
    'bracket_arch_1m': bracket_arch, 'bracket_arch_2m': lambda p: bracket_arch(p, 2.0),
    'girder_2m': lambda p: girder(p, 2), 'girder_4m': girder, 'girder_6m': lambda p: girder(p, 6),
    'beam_2m': lambda p: beam(p, 2), 'beam_4m': beam,
    'truss_4m': truss, 'truss_6m': lambda p: truss(p, 6, 1.0),
    'buttress_4m': buttress, 'buttress_3m': lambda p: buttress(p, 3, 0.8),
}
