"""The plain walls and all floors above the yard: cut stone with a calm band of limewash behind whoever walks before it."""
from works import *
from kiln import outline
from south import ring
from tower import by_side
from yard import stone

SKINS = (('ledge/gate', 'firebrick'), ('ledge/', 'limestone_block'), ('court/', 'limestone_block'))

# Their tops get slabs, so the pale top of the block itself must not show in the joints.
PAVED = ('colonnade/floor', 'ledge/floor', 'ledge/gate', 'court/stair head', 'court/rock', 'field/west', 'field/head', 'field/east', 'crown/deck', 'crown/apron', 'crown/tongue')


def build():
    paved = {s.name for name in PAVED for s in place.find(name)}
    left = {s.name for s in place.left()}
    for start, mat in SKINS:
        names = sorted({n for n in left if n.startswith(start)})
        left -= set(names)
        if names:
            faces = place.faces(*(n + '$' for n in names), keep=lambda s, n, at: not (s.name in paved and n.z > 0.9) and at.z > -25)
            place.skin('rest_' + start.strip('/').replace('/', '_'), faces, stone_or_dado(mat), (0.5, DADO, 3.3),
                       lambda at, n: (0, max(0.45 * (1 - at.z / 0.5) if 0 <= at.z < 0.5 else 0, 0.15 if n.z > 0.5 else 0), 0), by_side, texels=6)
            dado(faces, 0.0)
    # The rock behind the ledge was dressed as high as a man reaches.
    dado(place.seen(place.find('ledge/rock')[0], upright) + [f for s in place.find('cliff/') for f in place.seen(s, upright)], UPPER)
    if left:
        print('[heliostat] without a recipe:', sorted(left))
    floors()
    cores('tower/hearth', 'tower/ring ', 'tower/shaft', 'tower/column', 'kiln/wall', 'kiln/shell', 'field/', 'colonnade/', 'crown/pier', 'crown/deck', 'court/', 'ledge/', 'sill/', 'cliff/', 'bellows/west', 'bellows/north', 'bellows/south', 'bellows/east', 'bellows/machine')


def floors():
    p = Part('upper_paving')
    for name in ('sill/floor', 'court/', 'ledge/', 'field/', 'crown/', 'colonnade/floor'):
        bed(name)
    # Where two floors of one height lie over each other, the first one gets the slabs.
    laid = [(s.high.z, q if area(q).z > 0 else q[::-1]) for s in place.find('sill/floor') for n, q in s.sides if n.z > 0.9]
    laid += [(UPPER, outline(7.5)), (TOP, ring())]
    # What stands on a floor: the slabs end at its foot and do not vanish below it.
    for s in place.find('crown/stair', 'crown/pier'):
        foot = next(q for n, q in s.sides if n.z < -0.9)
        laid.append((s.low.z, foot if area(foot).z > 0 else foot[::-1]))
    for name in PAVED:
        for s in place.find(name):
            for n, poly in s.sides:
                if n.z < 0.9:
                    continue
                x0, x1, y0, y1 = s.low.x, s.high.x, s.low.y, s.high.y
                for q in grid((x0, y0, x1, y1), (1.8, 0.9), keep=[(v.x, v.y) for v in poly], bond=True):
                    parts = [[Vector((*v[:2], 0)) for v in q]]
                    for z, other in laid:
                        if abs(z - s.high.z) < 0.02:
                            parts = [r for part in parts for r in beside(part, [Vector((*v[:2], 0)) for v in other])]
                    for r in parts:
                        c = middle(r)
                        # Only a slab that something stands on as a whole is left out. The middle of a hollow one may lie outside of it.
                        if any(place.ground(q.x, q.y, s.high.z + 0.9)[0] < s.high.z + 0.05 for q in [c] + [v.lerp(c, 0.04) for v in r]):
                            stone(p, r, 'paving', s.high.z)
                laid.append((s.high.z, poly if area(poly).z > 0 else poly[::-1]))
    quiet(tones(p.object(), None, 0.24, rng))
