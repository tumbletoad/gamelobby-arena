"""Everything to climb, jump and slide on: the crates, the stones, the stair and the slope to the deck, the duct, the room, and the ledge that takes a kick off the wall."""
from works import *


def build():
    crates()
    stones()
    deck()
    perch()


def crates():
    for s in place.find('crate/'):
        place.done.add(s.name)
        w, h, c = s.high.x - s.low.x, s.high.z, (s.low + s.high) / 2
        p = Part('crate_' + s.name[-1])
        n = max(2, round(h / 0.24))
        for side, along in ((-Y, w), (Y, w), (X, w), (-X, w)):
            m = facing(Vector((c.x, c.y, 0)) + side * (w / 2), side)
            for i in range(n):
                p.box((along - 0.02, h / n - 0.008, 0.04), (0, h * (i + 0.5) / n, -0.02), 'timber', 0.006, m, skip='-z')
        for i in range(8):
            p.box((w - 0.02, w / 8 - 0.008, 0.04), (c.x, s.low.y + w * (i + 0.5) / 8, h - 0.02), 'timber', 0.006, skip='-z')
        p.box((w - 0.06, w - 0.06, h - 0.06), (c.x, c.y, h / 2 - 0.01), 'sign_dark', 0, skip='-z')
        for x in (-1, 1):
            for y in (-1, 1):
                q = Vector((c.x + x * w / 2, c.y + y * w / 2, h / 2))
                p.box((0.12, 0.016, h), q + Vector((-x * 0.055, y * 0.004, 0)), IRON, 0.004)
                p.box((0.016, 0.12, h), q + Vector((x * 0.004, -y * 0.055, 0)), IRON, 0.004)
                for z in (-h / 2 + 0.1, h / 2 - 0.1):
                    stud(p, q + Vector((-x * 0.07, y * 0.012, z)), (0, y, 0), 0.045, IRON)
                    stud(p, q + Vector((x * 0.012, -y * 0.07, z)), (x, 0, 0), 0.045, IRON)
        for y in (-1, 1):
            p.box((w, 0.09, 0.014), (c.x, c.y + y * (w / 2 - 0.045), h + 0.002), IRON, 0.004)
            p.box((0.09, w - 0.18, 0.014), (c.x + y * (w / 2 - 0.045), c.y, h + 0.002), IRON, 0.004)
        p.object()


def stones():
    place.skin('stones', place.faces('stone/'), lambda s, n, at: STONE if n.z > 0.5 else 'limestone_block', see=grime(0, 1, 0.6, 0.1))
    p = Part('stone_edges')
    ends = [s for s in place.find('stone/')]
    for s, e in ((ends[0], -1), (ends[1], 1), (ends[1], -1), (ends[2], 1)):
        # The line to jump from, and the one to come down behind.
        x = s.low.x if e < 0 else s.high.x
        p.box((0.1, s.high.y - s.low.y - 0.1, 0.012), (x - e * 0.15, (s.low.y + s.high.y) / 2, s.high.z), 'chalk', 0, skip='-z')
    p.object()


def deck():
    place.skin('deck', place.faces('deck'), lambda s, n, at: 'concrete_cast' if n.z > 0.5 else STONE, step=2.0, see=lambda at, n: (0, 0.15, 0))
    place.skin('room', place.faces('room'), lambda s, n, at: 'limewash' if n.x > 0.5 or abs(n.y) > 0.5 else 'firebrick', cuts=(0.4,), see=grime(0, 3.6, 0.6, 0.2))

    def slope(s, n, at):
        if n.z > 0.5:
            return 'concrete_cast'
        # Inside the duct it is pale, so that nobody hides there.
        return 'limewash' if abs(n.y) > 0.5 or n.z < -0.5 else 'firebrick'
    # The blocks fill what lies under the plate. Nobody sees where they meet.
    hidden = lambda s, n, at: n.z > -0.5 if s.name == 'slope' else n.z < 0.5
    place.skin('slope', place.faces('slope', keep=hidden), slope, cuts=(0.4,), see=lambda at, n: (0, 0.1 if n.z > 0.5 else 0.5 * max(0, 1 - at.z / 0.5), 0))
    stair, = place.find('stair')
    place.done.add('stair')
    p = Part('stair')
    n, x0, x1, y0, y1, h = 20, stair.low.x, stair.high.x, stair.low.y, stair.high.y, stair.high.z
    for i in range(n):
        a, top = y0 + (y1 - y0) * i / n, h * (i + 1) / n
        deep = (y1 - y0) / n
        p.box((x1 - x0, deep, top), ((x0 + x1) / 2, a + deep / 2, top / 2), STONE, 0.008, skip='-z +x +y' if i < n - 1 else '-z +x')
        p.box((x1 - x0 - 0.1, 0.05, 0.02), ((x0 + x1) / 2, a + 0.035, top), 'steel_dark', 0.004, skip='-z')
    p.object()
    p = Part('deck_edges')
    s, = place.find('slope$')
    edge = [q for m, q in s.sides if m.z > 0.5][0]
    for x in (s.low.x + 0.056, s.high.x - 0.056):
        ys = sorted({round(v.y, 3): v for v in edge}.values(), key=lambda v: v.y)
        a, b = Vector((x, ys[0].y, ys[0].z)), Vector((x, ys[-1].y, ys[-1].z))
        strut(p, a, b, 0.1, 0.02, 'steel_dark', 0.004)
    d, = place.find('deck')
    p.box((0.1, d.high.y - d.low.y, 0.02), (d.low.x + 0.05, (d.low.y + d.high.y) / 2, d.high.z), 'steel_dark', 0.004, skip='-z')
    p.box((0.02, d.high.y - d.low.y, 0.34), (d.low.x, (d.low.y + d.high.y) / 2, d.high.z - 0.2), IRON, 0.004)
    for i in range(20):
        stud(p, (d.low.x - 0.01, d.low.y + 0.2 + 0.4 * i, d.high.z - 0.1), -X, 0.04)
        stud(p, (d.low.x - 0.01, d.low.y + 0.2 + 0.4 * i, d.high.z - 0.3), -X, 0.04)
    p.object()
    kit.place('door_frame_3m', (d.low.x + 0.2, 21.5, 0), 90, scale=(1, 1.33, 1))
    for x in (7, 11):
        kit.place('lamp_strip', (x, 21, d.low.z), 0)
        fill((x, 21, d.low.z - 0.15), (3, 5), 260)
    kit.place('lamp_bulkhead', (4, 24.2, 2.6), 90)


def ledge_plate(at):
    """How one gets up to the ledge, seen as one stands before it: a jump along the wall, a kick at the ring, and up. Nothing else depends on this picture."""
    p = Part('perch_plate')
    m = sign_plate(p, facing(at, X), 1.8, 1.25)
    floor, ledge, foot = -0.46, 0.1, (-0.06, 0.02)
    stroke(p, m, (-0.76, floor), (0.76, floor), 0.045)
    block(p, m, 0.3, ledge - 0.09, 0.8, ledge)
    for x, y in ((-0.62, floor + 0.05), (0.62, ledge + 0.03)):
        p.slab([(x - 0.05, y), (x + 0.05, y), (x + 0.075, y + 0.19), (x - 0.075, y + 0.19)], 0.012, m @ move(0, 0, 0.004), 'chalk', 0, back=False)
        dot(p, m, (x, y + 0.255), 0.052)
    # Two flights, each through its highest point.
    for (x0, y0), (x1, y1), top, n in (((-0.48, floor + 0.1), foot, 0.1, 6), (foot, (0.42, ledge + 0.07), 0.26, 6)):
        for i in range(1, n):
            t = i / n
            dot(p, m, (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + 4 * top * t * (1 - t)), 0.022)
    ring(p, m, 0.07, 0.03, foot, 20)
    dot(p, m, foot, 0.025)
    p.object()


def perch():
    s, = place.find('perch$')
    place.skin('perch', place.faces('perch$'), STONE, see=lambda at, n: (0, 0.35 if n.z < -0.5 else 0.15, 0))
    place.faces('perch/knee')
    p = Part('perch_iron')
    for k in place.find('perch/knee'):
        y = (k.low.y + k.high.y) / 2
        a, b = k.low.z, k.high.z
        p.box((0.06, 0.2, b - a), (WEST + 0.03, y, (a + b) / 2), IRON, 0.006)
        p.box((k.high.x - WEST, 0.2, 0.06), ((k.high.x + WEST) / 2, y, b - 0.03), IRON, 0.006)
        p.slab([(0, 0), (k.high.x - WEST, b - a), (0, b - a)], 0.19, Matrix.Translation((WEST, y, a)) @ turn('X', 90), IRON, 0.005)
        for z in (a + 0.15, a + 0.5, a + 0.85):
            p.bolt((WEST + 0.06, y - 0.07, z), X, 0.02)
            p.bolt((WEST + 0.06, y + 0.07, z), X, 0.02)
    p.box((0.02, s.high.y - s.low.y, 0.2), (s.high.x, (s.low.y + s.high.y) / 2, s.high.z - 0.1), IRON, 0.004)
    p.object()
    ledge_plate((WEST, (s.low.y + s.high.y) / 2, 1.7))
    kit.place('lamp_bulkhead', (WEST, s.low.y - 0.8, 3.0), -90)
