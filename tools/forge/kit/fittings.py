"""Doors, shutters, lamps, vents, trays and panels."""
import math
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, rounded_rect, turn
from structure import i_section


def door_leaf(p, w=1.0, h=2.4, paint='iron_red', hand=1):
    """Riveted plate door that faces +Y. The hinge is at x = 0, the leaf runs to x = hand * w."""
    f = p.frame
    p.frame = f @ move(hand * w / 2, 0, 0)
    p.box((w - 0.01, 0.022, h - 0.01), (0, 0, h / 2), paint, 0.003)
    t = 0.036
    for x in (-w / 2 + 0.06, w / 2 - 0.06):
        p.box((0.11, t, h - 0.02), (x, 0, h / 2), paint, 0.004)
        for i in range(round(h / 0.15)):
            for s in (-1, 1):
                p.rivet((x, s * t / 2, 0.09 + i * 0.15), (0, s, 0), 0.026, paint)
    for z in (0.07, h * 0.42, h - 0.07):
        p.box((w - 0.24, t, 0.12), (0, 0, z), paint, 0.004, skip='-x +x')
        for i in range(round((w - 0.3) / 0.15) + 1):
            for s in (-1, 1):
                p.rivet((-w / 2 + 0.15 + i * (w - 0.30) / max(1, round((w - 0.3) / 0.15)), s * t / 2, z), (0, s, 0), 0.026, paint)
    # A small window of wired glass at eye height and a lever with a brass grip.
    ww, wh, wz = min(0.36, w * 0.42), 0.42, h * 0.70
    for s in (-1, 1):
        q = move(0, s * 0.017, wz) @ turn('X', 90)
        p.slab(rounded_rect(ww + 0.10, wh + 0.10, 0.06, 4 if p.lod == 0 else 2), 0.014, q, paint, 0.004, [rounded_rect(ww, wh, 0.03, 4 if p.lod == 0 else 2)])
        for a in range(8):
            x, z = ((-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0))[a]
            p.bolt((x * (ww / 2 + 0.025), s * 0.024, wz + z * (wh / 2 + 0.025)), (0, s, 0), 0.010, washer=False)
        p.box((ww + 0.01, 0.002, wh + 0.01), (0, s * 0.0135, wz), 'glass_wired', 0, skip='-x +x -z +z ' + ('-y' if s > 0 else '+y'))
        lx = hand * (w / 2 - 0.06)
        p.lathe([(0.034, 0), (0.034, 0.010), (0.022, 0.016), (0.016, 0.05), (0.022, 0.054), (0, 0.062)], facing((lx, s * 0.018, h * 0.42), (0, s, 0)), 'steel_dark', 16)
        p.tube([(lx, s * 0.060, h * 0.42), (lx - hand * 0.05, s * 0.065, h * 0.42), (lx - hand * 0.19, s * 0.065, h * 0.42)], 0.013, 'brass_polished', 10)
    for z in (0.32, h - 0.32):
        p.lathe([(0.018, -0.07), (0.021, -0.068), (0.021, 0.068), (0.018, 0.07), (0.010, 0.085), (0, 0.088)], move(-hand * (w / 2 + 0.004), 0.014, z), 'steel_dark', 12)
        p.slab([(0, -0.045), (0.34, -0.020), (0.34, 0.020), (0, 0.045)], 0.010, move(-hand * w / 2, 0.024, z) @ turn('X', 90) @ (turn('Z', 0) if hand > 0 else turn('Y', 180)), 'steel_dark', 0.002)
    p.frame = f


def door_frame(p, w=2.0, h=2.5, depth=0.30, paint='iron_green'):
    """Portal of channel sections that lines an opening of w by h, centred on x = 0, in a wall `depth` thick around y = 0."""
    for s in (-1, 1):
        p.box((0.014, depth + 0.04, h), (s * (w / 2 - 0.007), 0, h / 2), paint, 0.003, skip='-z')
        for y in (-1, 1):
            p.box((0.144, 0.014, h + 0.13), (s * (w / 2 + 0.058), y * (depth / 2 + 0.013), h / 2 + 0.065), paint, 0.003, skip='-z')
            for i in range(round(h / 0.3)):
                p.bolt((s * (w / 2 + 0.085), y * (depth / 2 + 0.02), 0.18 + i * 0.3), (0, y, 0), 0.020)
    p.box((w - 0.028, depth + 0.04, 0.014), (0, 0, h - 0.007), paint, 0.003, skip='-x +x')
    for y in (-1, 1):
        p.box((w - 0.028, 0.014, 0.144), (0, y * (depth / 2 + 0.013), h + 0.058), paint, 0.003, skip='-x +x')
        for i in range(round(w / 0.4)):
            p.bolt((-w / 2 + (i + 0.5) * w / round(w / 0.4), y * (depth / 2 + 0.02), h + 0.085), (0, y, 0), 0.020)
    p.box((w, depth + 0.04, 0.012), (0, 0, 0.003), 'steel_tread', 0.002, skip='-z')


def door_double(p):
    f = p.frame
    p.frame = f @ move(-0.984, 0, 0.012)
    door_leaf(p, 0.982, 2.465, hand=1)
    p.frame = f @ move(0.984, 0, 0.012)
    door_leaf(p, 0.982, 2.465, hand=-1)
    p.frame = f
    # A strip covers the gap between the leaves, and stops behind them close the other edges.
    p.box((0.055, 0.008, 2.42), (0, 0.0225, 1.245), 'iron_red', 0.002)
    for x in (-1, 1):
        p.box((0.030, 0.022, 2.474), (x * 0.971, -0.030, 1.249), 'iron_green', 0.002, skip='-z')
    p.box((1.912, 0.022, 0.030), (0, -0.030, 2.471), 'iron_green', 0.002, skip='-x +x')
    door_frame(p)


def shutter(p, w=3.0, h=3.0):
    """Rolling shutter of curved slats, with guides and the housing of the roll. Faces +Y."""
    n = round(h / 0.10)
    if p.lod == 0:
        arc = [(0.018 * math.sin(math.pi * i / 5), 0.092 * i / 5) for i in range(6)]
        for i in range(n):
            z = i * h / n
            sec = [(y, z + v) for y, v in arc] + [(-0.004, z + 0.092), (-0.004, z + 0.1), (-0.010, z + 0.1), (-0.010, z)]
            p.extrude(sec, w - 0.10, None, 'steel_galvanised', False)
    else:
        for i in range(n if p.lod == 1 else 1):
            k = n if p.lod == 1 else 1
            p.box((w - 0.10, 0.022, h / k - 0.006), (0, 0, (i + 0.5) * h / k), 'steel_galvanised', 0.008, skip='-x +x')
    for s in (-1, 1):
        x = s * (w / 2 - 0.035)
        for y in (-0.045, 0.045):
            p.box((0.10, 0.010, h + 0.1), (x, y, h / 2 + 0.05), 'iron_green', 0.002, skip='-z')
        p.box((0.010, 0.10, h + 0.1), (x + s * 0.045, 0, h / 2 + 0.05), 'iron_green', 0.002, skip='-z')
        for i in range(round(h / 0.5)):
            p.bolt((x + s * 0.02, 0.05, 0.25 + i * 0.5), Y, 0.014, washer=False)
    p.box((w - 0.11, 0.055, 0.09), (0, 0, 0.045), 'iron_red', 0.006)
    p.box((w + 0.10, 0.42, 0.44), (0, 0.02, h + 0.27), 'iron_green', 0.05)
    for s in (-1, 1):
        p.lathe([(0, 0.03), (0.05, 0.03), (0.055, 0.02), (0.09, 0.018), (0.10, 0)], facing((s * (w / 2 + 0.05), 0.02, h + 0.27), (s, 0, 0)), 'iron_green', 20)


def hatch(p, r=0.45, paint='iron_red'):
    """Round pressure hatch that lies on a wall or floor and faces +Z."""
    p.lathe([(r + 0.12, 0), (r + 0.12, 0.022), (r + 0.112, 0.030), (r + 0.03, 0.030), (r + 0.03, 0.075), (r - 0.02, 0.080)], None, 'iron_green', 40)
    p.lathe([(r + 0.01, 0.062), (r + 0.015, 0.075), (r + 0.015, 0.095), (r, 0.105), (r * 0.8, 0.115), (r * 0.45, 0.150), (0.10, 0.165), (0.10, 0.19), (0, 0.19)], None, paint, 40)
    for i in range(12):
        a = 30 * i + 15
        p.bolt((math.cos(math.radians(a)) * (r + 0.075), math.sin(math.radians(a)) * (r + 0.075), 0.030), Z, 0.024)
    for i in range(6):
        q = turn('Z', 60 * i)
        p.box((0.17, 0.045, 0.03), (0, 0, 0), 'steel_dark', 0.006, q @ move(r - 0.02, 0, 0.118))
        p.bolt((q @ move(r + 0.02, 0, 0.133)).translation, Z, 0.022, 'brass_brushed', False)
        p.slab([(0.10, 0.12), (r * 0.82, 0.110), (r * 0.45, 0.158), (0.10, 0.185)], 0.020, q @ turn('X', 90), paint, 0.004)
    p.tube([(-0.09, 0, 0.19), (-0.09, 0, 0.25), (0.09, 0, 0.25), (0.09, 0, 0.19)], 0.014, 'brass_polished', 10, 0.035)


def lamp_bulkhead(p):
    """Oval ship's lamp in a cage. Sits on a wall at y = 0 and shines to +Y."""
    m = facing((0, 0, 0), Y)
    oval = lambda a, b, n: [(a * math.cos(2 * math.pi * i / n), b * math.sin(2 * math.pi * i / n)) for i in range(n)]
    n = p.sides(24)
    p.slab(oval(0.095, 0.15, n), 0.05, m @ move(0, 0, 0.025), 'iron_green', 0.008)
    p.slab(oval(0.085, 0.14, n), 0.016, m @ move(0, 0, 0.056), 'brass_brushed', 0.005)
    rings = [(1.0, 0.0), (0.98, 0.022), (0.86, 0.046), (0.55, 0.064), (0.0, 0.070)] if p.lod < 2 else [(1, 0), (0.8, 0.05), (0, 0.065)]
    slot = p._slot('lamp_glow')
    rows = [[p.bm.verts.new(p.frame @ m @ move(0.070 * k * c, 0.125 * k * s, 0.064 + z).translation) for c, s in circle(1, n)] if k else [p.bm.verts.new((p.frame @ m @ move(0, 0, 0.064 + z)).translation)] for k, z in rings]
    for a, b in zip(rows, rows[1:]):
        for i in range(n):
            j = (i + 1) % n
            q = [a[i], a[j], b[0]] if len(b) == 1 else [a[i], a[j], b[j], b[i]]
            p._face(q, [(0, 0)] * len(q), slot)
    for x in (-0.030, 0.030):
        p.tube([(x, 0.05, -0.125), (x, 0.125, -0.09), (x, 0.145, 0), (x, 0.125, 0.09), (x, 0.05, 0.125)], 0.005, 'steel_dark', 6, 0.05, steps=3)
    for z in (-0.055, 0, 0.055):
        w = 0.082 * math.sqrt(1 - (z / 0.16) ** 2)
        p.tube([(-w, 0.05, z), (-w * 0.8, 0.125, z), (0, 0.150, z), (w * 0.8, 0.125, z), (w, 0.05, z)], 0.005, 'steel_dark', 6, 0.05, steps=3)
    p.tube([(0, 0.022, 0.14), (0, 0.022, 0.30)], 0.011, 'steel_galvanised', 8)


def lamp_pendant(p, drop=1.0):
    """Enamelled shade on a rod. Hangs from the origin."""
    p.lathe([(0.055, -0.03), (0.055, -0.006), (0.045, 0)], None, 'iron_green', 16)
    p.tube([(0, 0, -0.02), (0, 0, -drop)], 0.010, 'steel_dark', 8)
    q = move(0, 0, -drop)
    p.lathe([(0.23, -0.250), (0.236, -0.244), (0.232, -0.236), (0.20, -0.175), (0.14, -0.115), (0.070, -0.075), (0.058, -0.055), (0.058, 0.0), (0.045, 0.015), (0.012, 0.022)], q, 'iron_green', 32)
    p.lathe([(0.055, -0.085), (0.13, -0.125), (0.19, -0.185), (0.226, -0.246), (0.23, -0.250)], q, 'enamel', 32)
    p.lathe([(0, -0.225), (0.045, -0.212), (0.068, -0.175), (0.055, -0.125), (0.035, -0.09)], q, 'lamp_glow', 16)


def lamp_strip(p, length=1.2):
    """Sealed tube lamp under a folded steel hood. Hangs below z = 0 and shines down."""
    p.extrude([(-0.09, -0.075), (-0.045, 0), (0.045, 0), (0.09, -0.075), (0.082, -0.078), (0.040, -0.010), (-0.040, -0.010), (-0.082, -0.078)], length, None, 'iron_green')
    p.tube([(-length / 2 + 0.05, 0, -0.055), (length / 2 - 0.05, 0, -0.055)], 0.022, 'lamp_glow', 12)
    for s in (-1, 1):
        p.box((0.045, 0.06, 0.07), (s * (length / 2 - 0.03), 0, -0.045), 'steel_dark', 0.006)
        p.box((0.004, 0.16, 0.08), (s * (length / 2 - 0.002), 0, -0.040), 'iron_green', 0, skip='')


def vent_louvre(p, w=1.0, h=1.0):
    """Slats in a deep frame, facing +Y, set into a wall at y = 0."""
    for s in (-1, 1):
        p.box((0.06, 0.12, h), (s * (w / 2 - 0.03), 0, h / 2), 'steel_galvanised', 0.004)
        p.box((w - 0.12, 0.12, 0.06), (0, 0, h / 2 + s * (h / 2 - 0.03)), 'steel_galvanised', 0.004, skip='-x +x')
        for z in (0.1, 0.5, 0.9):
            p.bolt((s * (w / 2 - 0.03), 0.06, h * z), Y, 0.014)
    n = round((h - 0.12) / 0.08)
    for i in range(n):
        z = 0.06 + (i + 0.5) * (h - 0.12) / n
        p.box((w - 0.12, 0.004, 0.105), (0, 0, z), 'steel_galvanised', 0, turn('X', 0) @ move(0, 0, 0) @ move(0, 0, z) @ turn('X', 42) @ move(0, 0, -z), skip='-x +x')
    p.box((w - 0.12, 0.004, h - 0.12), (0, -0.055, h / 2), 'rubber_stud', 0, skip='-x +x -z +z -y')


def cowl(p, r=0.25):
    """Ship's ventilator that turns its mouth to +Y. Stands on z = 0."""
    p.lathe([(r * 1.5, 0), (r * 1.5, 0.018), (r * 1.45, 0.024), (r * 1.06, 0.026), (r, 0.05)], None, 'iron_green', 28)
    p.tube([(0, 0, 0.03), (0, 0, 0.85), (0, 0.40, 0.85)], r, 'iron_green', 28, 0.36, caps=False, steps=9)
    p.lathe([(r, -0.02), (r * 1.10, 0.03), (r * 1.28, 0.10), (r * 1.40, 0.16), (r * 1.42, 0.175), (r * 1.36, 0.175), (r * 1.22, 0.10), (r * 1.02, 0.02), (r * 0.9, -0.12), (0, -0.14)], facing((0, 0.40, 0.85), Y), 'iron_red', 28)
    for i in range(8):
        a = math.radians(45 * i + 22.5)
        p.bolt((math.cos(a) * r * 1.27, math.sin(a) * r * 1.27, 0.024), Z, 0.020)


def cable_tray(p, length=2.0, w=0.3):
    """Punched tray with a bundle of cables, along X. Its underside is at z = 0."""
    for s in (-1, 1):
        p.box((length, 0.003, 0.06), (0, s * w / 2, 0.03), 'steel_galvanised', 0, skip='-x +x')
        p.box((length, 0.014, 0.003), (0, s * (w / 2 - 0.007), 0.060), 'steel_galvanised', 0, skip='-x +x')
    n = round(length / 0.25)
    if p.lod == 0:
        for i in range(n):
            x = -length / 2 + (i + 0.5) * 0.25
            p.box((0.15, w, 0.003), (x, 0, 0.0015), 'steel_galvanised', 0, skip='-y +y')
        for y in (-0.125, 0, 0.125):
            p.box((length, 0.04, 0.003), (0, y, 0.0012), 'steel_galvanised', 0, skip='-x +x')
    else:
        p.box((length, w, 0.003), (0, 0, 0.0015), 'steel_galvanised', 0, skip='-x +x -y +y')
    r = p.rng
    for y, d, mat in ((-0.105, 0.017, 'rubber_plain'), (-0.066, 0.013, 'rubber_plain'), (-0.030, 0.020, 'steel_dark'), (0.016, 0.014, 'rubber_plain'), (0.050, 0.014, 'rubber_plain'), (0.095, 0.022, 'rubber_plain')):
        k = max(2, round(length / 0.5)) if p.lod == 0 else 1
        pts = [(-length / 2 + length * i / k, y + (r.uniform(-0.006, 0.006) if 0 < i < k else 0), d + 0.003) for i in range(k + 1)]
        p.tube(pts, d, mat, 8, 0.2, caps=False, steps=2)


def tray_bracket(p, reach=0.4):
    """Arm for a tray, from a wall at y = 0 towards +Y. Its top is at z = 0."""
    p.box((0.06, 0.010, 0.22), (0, 0.005, -0.06), 'steel_galvanised', 0.002, skip='-y')
    p.slab([(0.01, -0.13), (reach, -0.030), (reach, 0), (0.01, 0)], 0.006, turn('Z', 90) @ turn('X', 90), 'steel_galvanised', 0.001)
    p.box((0.05, reach, 0.006), (0, reach / 2, -0.003), 'steel_galvanised', 0.001)
    for z in (0.025, -0.15):
        p.bolt((0, 0.010, z), Y, 0.014)


def junction_box(p, w=0.3, h=0.4, d=0.16):
    p.box((w, d, h), (0, d / 2, h / 2), 'iron_green', 0.012, skip='-y')
    p.box((w + 0.02, 0.020, h + 0.02), (0, d + 0.008, h / 2), 'iron_green', 0.006)
    for x in (-1, 1):
        for z in (-1, 1):
            p.bolt((x * (w / 2 - 0.022), d + 0.018, h / 2 + z * (h / 2 - 0.022)), Y, 0.016, 'brass_brushed', False)
    for x in (-0.07, 0.07):
        p.lathe([(0.026, 0), (0.026, 0.022), (0.020, 0.028), (0.020, 0.05)], facing((x, d / 2, 0), -Z), 'brass_brushed', 6, exact=True)
        p.tube([(x, d / 2, -0.04), (x, d / 2, -0.25)], 0.013, 'rubber_plain', 8)


def panel(p, w=1.0, h=1.0, paint='iron_green'):
    """Cover plate with a raised field and a row of bolts, on a wall at y = 0, facing +Y."""
    p.box((w - 0.008, 0.014, h - 0.008), (0, 0.007, h / 2), paint, 0.003, skip='-y')
    p.box((w - 0.22, 0.012, h - 0.22), (0, 0.020, h / 2), paint, 0.009, skip='-y')
    nx, nz = round(w / 0.25), round(h / 0.25)
    for i in range(nx + 1):
        for z in (0.05, h - 0.05):
            p.bolt((-w / 2 + 0.05 + i * (w - 0.1) / nx, 0.014, z), Y, 0.018)
    for i in range(1, nz):
        for x in (-w / 2 + 0.05, w / 2 - 0.05):
            p.bolt((x, 0.014, 0.05 + i * (h - 0.1) / nz), Y, 0.018)


def cover_plate(p, w=1.0, l=1.0):
    """Loose tread plate over a duct, with two lifting holes. Lies on z = 0, 12 mm proud."""
    holes = [rounded_rect(0.11, 0.032, 0.015, 3, (0, s * (l / 2 - 0.10))) for s in (-1, 1)] if p.lod < 2 else []
    p.slab(rect(w - 0.006, l - 0.006), 0.012, move(0, 0, 0.006), 'steel_tread', 0.002, holes)
    if p.lod < 2:
        for s in (-1, 1):
            p.box((0.14, 0.06, 0.002), (0, s * (l / 2 - 0.10), 0.001), 'steel_dark', 0, skip='-x +x -y +y -z')


def window(p, w=2.0, h=3.0, cols=4, rows=6):
    """Factory window of wired glass in iron glazing bars, centred on x = 0, around y = 0."""
    for s in (-1, 1):
        p.box((0.06, 0.09, h), (s * (w / 2 - 0.03), 0, h / 2), 'iron_green', 0.006)
        p.box((w - 0.12, 0.09, 0.06), (0, 0, h / 2 + s * (h / 2 - 0.03)), 'iron_green', 0.006, skip='-x +x')
    gw, gh = (w - 0.12) / cols, (h - 0.12) / rows
    for i in range(1, cols):
        p.box((0.018, 0.05, h - 0.12), (-w / 2 + 0.06 + i * gw, 0, h / 2), 'iron_green', 0.004, skip='-z +z')
        p.box((0.034, 0.008, h - 0.12), (-w / 2 + 0.06 + i * gw, 0.012, h / 2), 'iron_green', 0.002, skip='-z +z')
    for j in range(1, rows):
        p.box((w - 0.12, 0.05, 0.018), (0, 0, 0.06 + j * gh), 'iron_green', 0.004, skip='-x +x')
        p.box((w - 0.12, 0.008, 0.034), (0, 0.012, 0.06 + j * gh), 'iron_green', 0.002, skip='-x +x')
    p.box((w - 0.11, 0.006, h - 0.11), (0, 0, h / 2), 'glass_wired', 0, skip='-x +x -z +z')


PARTS = {
    'door_leaf': door_leaf, 'door_double': door_double, 'door_frame_2m': door_frame, 'door_frame_3m': lambda p: door_frame(p, 3, 3, 0.4),
    'shutter_3m': shutter, 'hatch': hatch, 'window_2x3': window, 'window_2x2': lambda p: window(p, 2, 2, 4, 4),
    'lamp_bulkhead': lamp_bulkhead, 'lamp_pendant': lamp_pendant, 'lamp_strip': lamp_strip,
    'vent_1x1': vent_louvre, 'vent_2x1': lambda p: vent_louvre(p, 2, 1), 'cowl': cowl,
    'cable_tray_2m': cable_tray, 'tray_bracket': tray_bracket, 'junction_box': junction_box,
    'panel_1x1': panel, 'panel_2x1': lambda p: panel(p, 2, 1), 'panel_1x2': lambda p: panel(p, 1, 2), 'cover_plate_1x1': cover_plate,
}
