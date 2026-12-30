"""Everything that has no recipe of its own yet: the right material, straps where iron meets, long stones on its floors."""
from works import *
from tower import by_side
from yard import stone

KILN = Vector((-21, -2, 0))
SKINS = (('kiln/', 'firebrick'), ('ledge/gate', 'firebrick'), ('bellows/', 'iron_bone'), ('lip/', 'concrete_board_weathered'), ('crown/', 'limestone_block'), ('catwalk/', 'grating'),
         ('field/', 'limestone_block'), ('colonnade/', 'limestone_block'), ('west yard/', 'limestone'), ('east road/', 'limestone_block'), ('ledge/', 'limestone_block'), ('court/', 'limestone_block'), ('yard/', 'rock_strata'))

# Their tops get slabs, so the pale top of the block itself must not show in the joints.
PAVED = ('ledge/floor', 'ledge/gate', 'court/stair head', 'court/rock', 'field/west', 'field/head', 'field/east', 'crown/deck', 'crown/apron', 'crown/tongue')


def build():
    paved = {s.name for name in PAVED for s in place.find(name) if s.high.z >= 1}
    left = {s.name for s in place.left()}
    for start, mat in SKINS:
        names = sorted({n for n in left if n.startswith(start)})
        if not names:
            continue
        for n in names:
            left.discard(n)
        faces = place.faces(*(n + '$' for n in names), keep=lambda s, n, at: not (start == 'yard/' and n.z > 0.5) and not (s.name in paved and n.z > 0.9) and at.z > -25)
        place.skin('rest_' + start.strip('/').replace(' ', '_'), faces, mat, (0.6, 4.4, 5.2, *((2.4, 6.6) if start == 'kiln/' else ())),
                   lambda at, n: (0, max(0.6 * (1 - at.z / 0.6) if 0 <= at.z < 0.6 else 0, 0.5 * (1 - (at.z - 4.5) / 0.7) if 4.5 <= at.z < 5.2 else 0, 0.15 if n.z > 0.5 else 0, soot(at, n) if start == 'kiln/' else 0), 0), by_side if start in ('kiln/', 'lip/') else None, texels=6)
        if start == 'bellows/':
            iron(faces)
    if left:
        print('[heliostat] without a recipe:', sorted(left))
    floors()
    kiln()


def soot(at, n):
    """Smoke has blackened the inside of the Kiln below its floor and below its open top. Outside only a breath of it shows."""
    foot, top = (2.4, 4.4) if at.z < 4.45 else (6.6, 8.6)
    return max(0, min(1, (at.z - foot) / (top - foot))) * (0.62 if (at - KILN).dot(n * (1 - abs(n.z))) < 0 else 0.3)


def iron(faces):
    p = Part('bellows_straps')
    for s, n, poly in faces:
        if abs(n.z) > 0.3:
            continue
        m, w, h = flat(n, poly)
        if w > 0.7 and h > 0.6 and abs(w * h - area(poly).length / 2) < 0.02:
            clad(p, m, w, h, 'iron_green', 0.14, 0.014, (max(1, round(w / 1.8)), max(1, round(h / 2.2))), 0.32, 0.036)
        # The roof has standing seams, like every roof of sheet iron.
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
            p.box((0.06, top - foot, 0.09), (lo + 0.03 + (hi - lo - 0.06) * i / k, (foot + top) / 2, 0.03), 'iron_bone', 0.008, m, grain='y', skip='-z')
        p.box((hi - lo + 0.1, 0.3, 0.14), (0, top - 0.1, 0.03), 'iron_green', 0.02, m, skip='-z')
    p.object()


def floors():
    p = Part('upper_paving')
    for name in ('sill/floor', 'court/', 'ledge/', 'field/', 'crown/'):
        bed(name)
    # Where two floors of one height lie over each other, the first one gets the slabs.
    laid = [(s.high.z, q if area(q).z > 0 else q[::-1]) for s in place.find('sill/floor') for n, q in s.sides if n.z > 0.9]
    for name in PAVED:
        for s in place.find(name):
            for n, poly in s.sides:
                if n.z < 0.9 or s.high.z < 1:
                    continue
                x0, x1, y0, y1 = s.low.x, s.high.x, s.low.y, s.high.y
                for q in grid((x0, y0, x1, y1), (1.4, 0.7), keep=[(v.x, v.y) for v in poly], bond=True):
                    parts = [[Vector((*v[:2], 0)) for v in q]]
                    for z, other in laid:
                        if abs(z - s.high.z) < 0.02:
                            parts = [r for part in parts for r in beside(part, [Vector((*v[:2], 0)) for v in other])]
                    for r in parts:
                        c = middle(r)
                        if place.ground(c.x, c.y, s.high.z + 0.9)[0] < s.high.z + 0.05:
                            stone(p, r, 'paving', s.high.z)
                laid.append((s.high.z, poly if area(poly).z > 0 else poly[::-1]))
    quiet(tones(p.object(), None, 0.24, rng))


def kiln():
    """Iron hoops around the Kiln, as around every oven that has to keep its shape."""
    p = Part('kiln_hoops')
    for k in range(12):
        m, half = side(k, 8.0, KILN, 12)
        for z, h in ((4.15, 0.34), (8.2, 0.34)):
            p.box((2 * half + 0.02, h, 0.05), (0, z, 0.002), 'iron_green', 0.006, m, skip='-z -x +x')
            for i in range(16):
                stud(p, m @ Vector((-half + 2 * half * (i + 0.5) / 16, z, 0.027)), m.to_3x3() @ Z, 0.036, 'iron_green')
    p.object()
