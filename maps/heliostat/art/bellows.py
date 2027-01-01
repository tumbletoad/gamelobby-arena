"""The Bellows: an iron house that blows. Three great fans turn behind round grilles, in the mouth of its hood and in both gables."""
from works import *

R = 1.5                                                                 # of a fan. scenery.ts turns them
# The middle of the face of each fan and the way it looks. scenery.ts reads the same table.
FANS = [(flip(f['at']), Vector((-round(math.sin(math.radians(f['yaw']))), round(math.cos(math.radians(f['yaw']))), 0))) for f in PLACE['fans']]


def behind(n, at):
    """Whether a face carries a fan. These faces have a round hole and are built below."""
    return any(n.dot(f) > 0.99 and abs((at - c).dot(f)) < 0.05 and (at - c).length < 1.6 for c, f in FANS)


def build():
    faces = place.faces('bellows/', keep=lambda s, n, at: s.name not in ('bellows/landing', 'bellows/span'))
    plain_ = [f for f in faces if not behind(f[1], middle(f[2]))]
    place.skin('bellows', reach(plain_, 4.1), stone_or_dado('iron_bone', 'iron_cream'), (DADO, UPPER + DADO), lambda at, n: (0, 0.12 if n.z > 0.5 else 0.5 * max(0, 1 - below(at) / 0.5), 0), texels=6)
    cladding(plain_)
    roof(plain_)
    fans()
    lights()


def cladding(faces):
    dado(faces, pale='iron_cream', cap='iron_green', out=0.014)
    p = Part('bellows_iron')
    for s, n, poly in faces:
        if abs(n.z) > 0.3:
            continue
        # Above the pale plates the sheets of the house stand in frames.
        base = max(z for z in (0.0, UPPER) if z <= min(v.z for v in poly) + 0.05)
        top = max(v.z for v in poly) - base
        q = cut(poly, Z, base + DADO)[1] if top > DADO + 0.6 else poly if top < DADO else None
        if not q:
            continue
        m, w, h = flat(n, q)
        if w > 0.7 and h > 0.5 and abs(w * h - area(q).length / 2) < 0.02:
            clad(p, m, w, h, 'iron_green', 0.14, 0.014, (max(1, round(w / 1.8)), 1), 0.6, 0.042)
    p.object()


def roof(faces):
    """Standing seams, as on every roof of sheet iron, and a ridge with a line of brass."""
    p = Part('bellows_roof')
    for s, n, poly in faces:
        if not 0.3 < n.z < 0.9:
            continue
        up = (Z - n * n.z).normalized()
        across = up.cross(n)
        c = middle(poly)
        lo, hi = min((v - c).dot(across) for v in poly), max((v - c).dot(across) for v in poly)
        foot, top = min((v - c).dot(up) for v in poly), max((v - c).dot(up) for v in poly)
        m = Matrix((across, up, n)).transposed().to_4x4()
        m.translation = c
        k = round((hi - lo) / 0.75)
        for i in range(k + 1):
            # The outer ones stay a centimetre behind the plane of the gable.
            p.box((0.06, top - foot, 0.09), (lo + 0.04 + (hi - lo - 0.08) * i / k, (foot + top) / 2, 0.03), 'iron_bone', 0.008, m, grain='y', skip='-z')
        p.box((hi - lo + 0.1, 0.3, 0.14), (0, top - 0.1, 0.03), 'iron_green', 0.02, m, skip='-z')
        p.box((hi - lo + 0.12, 0.05, 0.03), (0, top - 0.2, 0.105), 'brass_brushed', 0.006, m, skip='-z')
    p.object()


def fans():
    walls = {id(f): next((n, q) for s in place.find('bellows/hood') for n, q in s.sides if n.dot(f[1]) > 0.99 and abs((middle(q) - f[0]).dot(f[1])) < 0.05 and (middle(q) - f[0]).length < 1.6) for f in FANS}
    p = Part('bellows_fans')
    for f in FANS:
        c, n = f
        m = facing(c, n)
        back = m.inverted()
        sheet_ = [back @ v for v in walls[id(f)][1]]
        # The mouth of the hood shows less of its back wall than the wall has.
        if n == -X:
            sheet_ = [Vector((max(-1.9, min(1.9, v.x)), max(-1.8, min(1.8, v.y)), 0)) for v in sheet_]
        p.slab([(v.x, v.y) for v in sheet_], 0.002, m @ move(0, 0, -0.001), 'iron_bone', 0.0, [circle(R + 0.1, 40)], back=False)
        # The drum behind it.
        p.lathe([(R + 0.1, 0.0), (R + 0.1, -0.75), (0, -0.75)], m, 'steel_dark', 40, exact=True)
        for i in range(3):
            p.box((2 * R + 0.1, 0.12, 0.1), (0, 0, -0.62), 'iron_green', 0.01, m @ turn('Z', i * 60 + 30), skip='-x +x -z')
        # A riveted rim, a line of brass, and the bars of the grille.
        p.lathe([(R + 0.34, 0.0), (R + 0.34, 0.018), (R + 0.32, 0.027), (R + 0.1, 0.027), (R + 0.08, 0.018), (R + 0.08, -0.05)], m, 'iron_green', 48, exact=True)
        p.lathe([(R + 0.13, 0.026), (R + 0.13, 0.031), (R + 0.08, 0.031), (R + 0.075, 0.02)], m, 'brass_brushed', 48, exact=True)
        for i in range(28):
            a = 2 * math.pi * i / 28
            stud(p, m @ Vector(((R + 0.24) * math.cos(a), (R + 0.24) * math.sin(a), 0.026)), n, 0.045, 'iron_green')
        for i in range(8):
            p.box((R - 0.12, 0.04, 0.03), (0.2 + (R - 0.12) / 2, 0, 0.0), 'iron_green', 0.006, m @ turn('Z', i * 45 + 22.5), skip='-x +x')
        for r in (0.62, 1.1):
            p.lathe([(r + 0.016, -0.012), (r + 0.016, 0.012), (r - 0.016, 0.012), (r - 0.016, -0.012)], m, 'iron_green', 40, exact=True)
        p.lathe([(0.24, -0.03), (0.24, 0.012), (0.19, 0.026), (0.1, 0.028), (0, 0.03)], m, 'brass_brushed', 24, exact=True)
    p.object()


def lights():
    """Two lamps at the vent, so that the alcove is a place and no hole."""
    lamp(Vector((17.8, 11.9, 2.9)), -X)
    lamp(Vector((17.8, 5.6, 2.9)), -X)
    lamp(Vector((14.3, 12.0, 2.9)), X)
    fill((17.0, 8.5, 3.9), (3, 6), 110, '#ffecd6')
