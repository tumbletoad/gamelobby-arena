"""The Lip: a slab of bare concrete over the drop, on iron struts. Behind it, on a pillar of rock, stands the crane that brought every mirror up here."""
from works import *
from far import PLAIN, rock

CRANE = Vector((43.0, -13.5, -3.2))                                     # beyond the edge of the arena, where no runner gets


def build():
    slab()
    catwalk()
    struts()
    crane()


def slab():
    stops = place.find('lip/stop')
    place.skin('lip', place.faces('lip/', keep=lambda s, n, at: s not in stops or upright(s, n, at)), lambda s, n, at: 'tile_cream' if s in stops else 'concrete_cast' if n.z > 0.5 else 'concrete_board_weathered', (0.3,),
               lambda at, n: (0, 0.12 if n.z > 0.5 else 0.5 if n.z < -0.5 else 0.35, 0), step=2.4, texels=8)
    p = Part('lip_iron')
    for n, poly in place.find('lip/slab')[0].sides:
        if abs(n.z) > 0.5:
            continue
        m, w, h = flat(n, poly)
        # An iron nose guards the edge. It also lies between the slab and what stands beside it.
        p.box((w + 0.02, 0.22, 0.05), (0, h / 2 - 0.112, 0.001), 'iron_green', 0.008, m, skip='-z')
        p.box((w + 0.02, 0.05, 0.16), (0, h / 2 - 0.022, -0.058), 'steel_tread', 0.006, m, skip='-z')
        for i in range(max(1, round(w / 0.42))):
            stud(p, m @ Vector((-w / 2 + w * (i + 0.5) / max(1, round(w / 0.42)), h / 2 - 0.13, 0.026)), n, 0.045, 'iron_green')
    for s in stops:
        top = next(q for n, q in s.sides if n.z > 0.5)
        # The lid stands out by a few millimetres all around.
        c = middle(top)
        p.slab([(v.x, v.y) for v in (c + (v - c) * (1 + 0.012 / (v - c).length) for v in top)], 0.06, move(0, 0, 1.1 - 0.012), 'iron_green', 0.012)
    # Its treads are narrow, at the usual density they took the dark of their undersides.
    p.object()['texels'] = 8


def catwalk():
    """Plates between two channels, on arms that come out of the cliff."""
    faces = place.faces('catwalk/')
    deck('catwalk_deck', faces)
    p = Part('catwalk_iron')
    for s, n, poly in faces:
        if abs(n.z) > 0.5:
            continue
        m, w, h = flat(n, poly)
        if h < 0.1 or abs(w * h - area(poly).length / 2) > 0.05:
            continue
        p.box((w + 0.01, h, 0.03), (0, 0, -0.008), 'iron_green', 0.005, m, skip='-x +x +y')
        p.box((w + 0.01, 0.045, 0.05), (0, h / 2 - 0.02, -0.012), 'brass_brushed', 0.004, m, skip='-x +x')
    from tower import joists
    for s in place.find('catwalk/north', 'catwalk/south leg'):
        joists(p, s)
    # The climb hangs on its two cheeks, whose sides are slanted.
    s = place.find('catwalk/climb')[0]
    for n, poly in s.sides:
        if abs(n.z) < 0.3 and abs(n.x) > 0.5:
            p.slab([(v.y * n.x, v.z) for v in poly], 0.03, Matrix.Translation((middle(poly).x - n.x * 0.004, 0, 0)) @ facing((0, 0, 0), n), 'iron_green', 0.004)
    p.object()


def struts():
    """Two raking struts carry the slab. One sees them from the catwalk."""
    p = Part('lip_struts')
    for y in (0.6, -6.6):
        foot, head = Vector((21.45, y, -7.4)), Vector((29.2, y, -1.1))
        d = (head - foot).normalized()
        p.tube([foot, head], 0.2, 'iron_green', 14)
        p.lathe([(0.55, 0), (0.55, 0.1), (0.4, 0.16), (0.28, 0.5)], facing(foot, X), 'iron_green', 16)
        p.box((1.5, 0.7, 0.12), (29.0, y, -0.96), 'iron_green', 0.015)
        for t in (0.35, 0.7):
            p.lathe([(0.2, -0.09), (0.28, -0.07), (0.28, 0.07), (0.2, 0.09)], facing(foot.lerp(head, t), d), 'brass_brushed', 14)
        p.tube([foot.lerp(head, 0.5), Vector((25.3, y, -0.95))], 0.1, 'iron_green', 10)
    p.box((0.35, 8.4, 0.3), (29.0, -3.0, -1.05), 'iron_green', 0.015)
    p.object()['light'] = 'probe'


def crane():
    """A derrick fourteen metres high with a mirror in its slings. It says from afar where the Lip is, and how the mirrors came here."""
    rock('crane_rock', (CRANE.x, CRANE.y, PLAIN - 1), (6.4, 7.2), CRANE.z - PLAIN + 0.7, 77, 48, 1.5, 'rock_cut', texels=0.7, times=2.5)
    p = Part('crane')
    p.frame = Matrix.Translation(CRANE)
    # A platform of iron beams.
    p.box((7.6, 6.6, 0.3), (0, 0, 0.45), 'iron_green', 0.03)
    for x in (-3.4, 0, 3.4):
        p.box((0.4, 6.9, 0.7), (x, 0, 0.0), 'iron_green', 0.03)
    top, heel, tip = Vector((0, 0, 14.0)), Vector((0, 0.5, 1.5)), Vector((-3.6, 11.0, 13.2))
    # The mast, its two back legs and their ties.
    lattice(p, Vector((0, 0, 0.6)), top, 0.9, 0.1, 9)
    for s in (-1, 1):
        lattice(p, Vector((2.9 + 0.3 * s, -2.9 * s - 0.6, 0.6)), top - Z * 0.5, 0.5, 0.06, 9)
    lattice(p, heel, tip, 0.7, 0.07, 10)
    p.lathe([(0.62, -0.18), (0.72, -0.15), (0.62, -0.06), (0.62, 0.06), (0.72, 0.15), (0.62, 0.18), (0, 0.18)], facing(top + Z * 0.35, (tip - top).cross(Z)), 'brass_brushed', 24)
    p.lathe([(0.0, -0.14), (0.42, -0.14), (0.5, -0.12), (0.42, -0.04), (0.42, 0.04), (0.5, 0.12), (0.42, 0.14), (0, 0.14)], facing(tip, (tip - top).cross(Z)), 'brass_brushed', 20)
    p.lathe([(0.3, 0), (0.36, 0.05), (0.2, 0.3), (0.05, 0.5), (0.04, 2.2), (0, 2.25)], Matrix.Translation(top + Z * 0.6), 'brass_brushed', 14)
    for a, b in ((top + Z * 0.8, tip + Z * 0.3), (top + Z * 0.5, heel.lerp(tip, 0.62))):
        p.tube([a, b], 0.045, 'steel_dark', 6)
    for t in (0.33, 0.66):
        p.tube([top + Z * 0.8, Vector((5.2, -4.6 + 9.2 * t, 0.6))], 0.035, 'steel_dark', 5)
    # Its load: one pane for the field, in a cradle.
    hang = tip - Z * 6.2
    p.tube([tip - Z * 0.4, hang + Z * 1.5], 0.04, 'steel_dark', 6)
    p.lathe([(0.0, 1.0), (0.2, 1.05), (0.26, 1.3), (0.2, 1.55), (0.0, 1.6)], Matrix.Translation(hang), 'iron_green', 12)
    turned = Matrix.Translation(hang) @ turn('Z', 118)
    for x in (-2.0, 2.0):
        p.tube([hang + Z * 1.1, turned @ Vector((x, 0, -0.3))], 0.03, 'steel_dark', 5)
    p.box((5.0, 0.3, 3.6), (0, 0, -2.1), 'iron_green', 0.02, turned)
    for s in (-1, 1):
        for x in (-1.25, 1.25):
            p.box((2.26, 0.03, 3.2), (x, s * 0.155, -2.1), 'mirror_far', 0, turned)
    # The house of the winch.
    p.box((2.4, 2.6, 2.3), (2.2, 1.8, 1.75), 'iron_bone', 0.03, skip='-z')
    p.box((2.9, 3.1, 0.18), (2.2, 1.8, 3.0), 'iron_green', 0.03)
    p.box((0.06, 1.0, 0.8), (0.98, 1.8, 2.1), 'enamel_dark', 0.0)
    p.lathe([(0.55, -0.7), (0.55, -0.62), (0.34, -0.6), (0.34, 0.6), (0.55, 0.62), (0.55, 0.7)], move(0, -1.4, 1.35) @ turn('Y', 90), 'steel_dark', 20)
    p.object()['light'] = 'probe'
    for x, y, a, long in ((0, 3.2, 0, 7.4), (0, -3.2, 180, 7.4), (-3.7, 0, 90, 6.4)):
        kit.place('railing_4m', CRANE + Vector((x, y, 0.6)), a, (long / 4, 1, 1), lod=2)['light'] = 'probe'


def lattice(p, a, b, wide, r, steps):
    """A mast of four bars that narrows to its ends, with crossed laths."""
    d = (b - a).normalized()
    u = d.cross(Z if abs(d.z) < 0.9 else X).normalized()
    v = d.cross(u)
    size = lambda t: wide / 2 * (0.45 + 0.55 * min(1, 4 * min(t, 1 - t)))
    at = lambda t, i: a.lerp(b, t) + (u * (1 if i in (0, 3) else -1) + v * (1 if i < 2 else -1)) * size(t)
    for i in range(4):
        p.tube([at(t, i) for t in (0, 0.25, 0.75, 1)], r, 'iron_green', 6)
    for k in range(steps):
        t0, t1 = k / steps, (k + 1) / steps
        for i in range(4):
            j = (i + 1) % 4
            p.tube([at(t0, i), at(t1, j)] if (k + i) % 2 else [at(t0, j), at(t1, i)], r * 0.5, 'iron_green', 4, caps=False)
