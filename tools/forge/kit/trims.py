"""Edges and dressings that end a wall properly: tiled dado, skirting, copings, kerbs, pilasters, stone and timber."""
import math
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, rounded_rect, turn


def quarter(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def dado(p, length=2.0, body='tile_cream', trim='tile_sea'):
    """Tiled wainscot for the lower wall, 1.4 m high: a coved plinth, courses of tile, a band and a rounded cap.
    Stands against a wall at y = 0 and faces +Y."""
    n = (6, 3, 2)[p.lod]
    d = 0.03
    # Each strip starts on a course of the tile pattern.
    p.box((length, d, 1.0), (0, d / 2, 0.70), body, 0, skip='-x +x -y -z +z')
    band = [(0, 1.20), (d + 0.008, 1.20), (d + 0.012, 1.206), (d + 0.012, 1.294), (d + 0.008, 1.30), (0, 1.30)]
    p.extrude(band, length, None, trim, False)
    cap = [(0, 1.30), (d + 0.006, 1.30)] + quarter(d + 0.004, 1.335, 0.030, -80, 90, n) + [(d - 0.004, 1.367), (0, 1.40)]
    p.extrude(cap, length, None, trim, False)
    foot = [(0, 0), (d + 0.055, 0), (d + 0.050, 0.012)] + quarter(d + 0.055, 0.075, 0.055, 262, 180, n) + [(d + 0.002, 0.19), (d, 0.20), (0, 0.20)]
    p.extrude(foot, length, None, trim, False)


def coping(p, length=2.0, width=0.5, mat='concrete_precast', h=0.12, over=0.05):
    """Weathered coping for a wall `width` thick, with a drip groove under each lip. Stands on z = 0."""
    a = width / 2 + over
    n = (4, 2, 1)[p.lod]
    half = [(a - 0.045, 0), (a - 0.045, 0.012), (a - 0.03, 0.012), (a - 0.03, 0)] if p.lod < 2 else []
    side = half + [(a - 0.008, 0), (a, 0.008)] + quarter(a - 0.02, h - 0.035, 0.02, 0, 75, n)
    sec = side + [(0, h)] + [(-y, z) for y, z in side[::-1]]
    p.extrude(sec, length - 0.006, None, mat)


def skirting(p, length=2.0, mat='concrete_precast'):
    p.extrude([(0, 0), (0.05, 0), (0.05, 0.10), (0.02, 0.135), (0, 0.135)], length, None, mat, True)


def kerb(p, length=2.0):
    """Concrete kerb with a steel angle on its edge."""
    p.box((length - 0.006, 0.20, 0.20), (0, 0, 0.10), 'concrete_precast', 0.015)
    p.box((length - 0.006, 0.008, 0.075), (0, 0.1015, 0.165), 'steel_dark', 0.002)
    p.box((length - 0.006, 0.075, 0.008), (0, 0.066, 0.2015), 'steel_dark', 0.002)
    for i in range(round(length / 0.5)):
        p.bolt((-length / 2 + 0.25 + i * 0.5, 0.1055, 0.155), Y, 0.014, washer=False)


def cornice(p, length=2.0, mat='concrete_precast'):
    """Heavy moulded band below a roof. Back at y = 0, top at z = 0."""
    n = (6, 3, 2)[p.lod]
    sec = [(0, -0.42), (0.05, -0.42), (0.05, -0.36), (0.085, -0.345)] + quarter(0.085, -0.225, 0.115, 270, 360, n)[1:] + [(0.215, -0.215), (0.215, -0.175)] + quarter(0.275, -0.175, 0.06, 180, 90, n)[1:] + [(0.32, -0.115), (0.32, -0.025), (0.305, -0.012), (0, 0)]
    p.extrude(sec, length, None, mat)


def pilaster(p, height=4.0, mat='concrete_board_weathered'):
    """Flat pier, 1 m wide, that breaks up a long wall. Back at y = 0."""
    p.box((1.0, 0.25, height - 0.5), (0, 0.125, (height - 0.5) / 2 + 0.25), mat, 0.025, skip='-y -z +z')
    p.box((1.12, 0.31, 0.25), (0, 0.155, 0.125), 'concrete_precast', 0.02, skip='-y -z')
    p.box((1.12, 0.31, 0.25), (0, 0.155, height - 0.125), 'concrete_precast', 0.02, skip='-y')


def stone(p, l, w, h, mat='limestone'):
    """One dressed block, for steps, benches and loose stones."""
    p.box((l - 0.006, w - 0.006, h - 0.003), (0, 0, h / 2), mat, 0.022, skip='-z')


def baulk(p, length=2.0, s=0.25):
    """Square timber with iron straps near its ends. Lies along X on z = 0."""
    p.box((length, s - 0.004, s - 0.004), (0, 0, s / 2), 'timber', 0.012, grain='x')
    for e in (-1, 1):
        x = e * (length / 2 - 0.14)
        for a, at in ((0, (0, 0, s)), (90, (0, -s / 2, s / 2)), (-90, (0, s / 2, s / 2))):
            p.box((0.06, s + 0.002, 0.006), (0, 0, 0.001), 'steel_dark', 0.002, move(x, at[1], at[2]) @ turn('X', a), skip='-z')
        p.bolt((x, 0, s + 0.004), Z, 0.022)


def fender(p, height=3.0):
    """Upright timber on two iron chairs, against a quay wall at y = 0."""
    s = 0.25
    p.box((s, s, height), (0, 0.07 + s / 2, height / 2), 'timber', 0.018, grain='z')
    for z in (0.5, height - 0.5):
        p.box((0.46, 0.022, 0.26), (0, 0.011, z), 'iron_green', 0.004, skip='-y')
        for x in (-1, 1):
            p.box((0.020, 0.22, 0.20), (x * (s / 2 + 0.011), 0.12, z), 'iron_green', 0.004)
            for k in (-0.08, 0.08):
                p.bolt((x * 0.185, 0.022, z + k), Y, 0.026)
            p.bolt((x * (s / 2 + 0.021), 0.16, z), (x, 0, 0), 0.030)


def bollard(p):
    """Mooring bollard, knee high."""
    p.box((0.56, 0.56, 0.04), (0, 0, 0.02), 'iron_green', 0.008, skip='-z')
    p.lathe([(0.20, 0.04), (0.165, 0.07), (0.140, 0.13), (0.135, 0.34), (0.150, 0.40), (0.205, 0.44), (0.225, 0.47), (0.222, 0.50), (0.195, 0.525), (0.10, 0.545), (0, 0.55)], None, 'iron_green', 28)
    p.lathe([(0.1365, 0.16), (0.1385, 0.165), (0.1400, 0.33), (0.1370, 0.335)], None, 'steel_dark', 28)
    for x in (-0.21, 0.21):
        for y in (-0.21, 0.21):
            p.bolt((x, y, 0.04), Z, 0.034)


PARTS = {
    'dado_1m': lambda p: dado(p, 1), 'dado_2m': dado, 'dado_4m': lambda p: dado(p, 4),
    'coping_concrete_2m': coping, 'coping_concrete_1m': lambda p: coping(p, 1),
    'coping_stone_1m': lambda p: coping(p, 1, 0.5, 'limestone', 0.16), 'coping_stone_2m': lambda p: coping(p, 2, 0.5, 'limestone', 0.16),
    'skirting_2m': skirting, 'kerb_2m': kerb, 'cornice_2m': cornice, 'cornice_stone_2m': lambda p: cornice(p, 2, 'limestone'),
    'pilaster_4m': pilaster, 'pilaster_stone_4m': lambda p: pilaster(p, 4, 'limestone_block'),
    'stone_1x05x05': lambda p: stone(p, 1, 0.5, 0.5), 'stone_2x05x05': lambda p: stone(p, 2, 0.5, 0.5), 'stone_1x1x05': lambda p: stone(p, 1, 1, 0.5),
    'baulk_2m': baulk, 'baulk_4m': lambda p: baulk(p, 4), 'fender_3m': fender, 'bollard': bollard,
}
