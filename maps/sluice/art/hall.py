"""The pump hall: a nave of iron and glass over a concrete shell, two arcades with galleries, and what stands in them.
Its big shapes are the glass roof, the round windows with the works of the sluice behind them, and the two sight glasses."""
import math
from works import *
from works import _minus
from lib import light
from structure import truss

EAVES, RIDGE = 13.0, 18.0
SLOPE = math.degrees(math.atan2(RIDGE - EAVES, 12))
SLOT = (4.5, -6.5, 12.0, -1.5)
ROSE = (0.0, 14.2, 2.9)                                                 # y, z, radius


# In the coordinates of a half. The first two lie on the line between the halves, which share them.
DRAINS = ((0, 1.5, 0.25, 8.75), (0, -8.75, 0.25, -1.5), (0, 8.75, 14, 9.0), (0, -9.0, 14, -8.75))
WAYS = (((14, 5), (8, 4.4), (1.8, 2.6), (0, 2.4)), ((14, 5), (13, 10.5)), ((14, 5), (13, -3), (12.8, -9), (7, -9.6), (2.6, -3.4), (0, -2.4)),
        ((14, -15), (7, -14.6), (0, -14)), ((14, 15.5), (7, 15.4), (0, 15.6)), ((3.4, 6), (3, 10.6)))
UNDER = HIGH - 0.4 + 0.08                                               # the pale plates below a floor, just above the lower flanges, where the marks of shots lie
RAMP_LIGHT = 163                                                        # watts, for each side
PUDDLES = ((4.4, 12.2, 1.5), (1.1, 11.6, 1.2), (8.5, -11.6, 1.5), (5.8, 11.3, 1.0), (11.5, 0.6, 1.4), (0.6, -6.6, 1.3), (11.0, -17.0, 1.4))


def _apart(x, y, ax, ay, bx, by):
    """How far a point is from the line between two others."""
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(x - ax - dx * t, y - ay - dy * t)


def floors():
    for h in HALVES:
        p = h.part('paving')
        kerb = (3.9, -7.0, 12.0, -1.0)
        bed = (0, -1.0, 7.0, 1.0)
        # Courses of warm limestone frame the machine and run below the arcades, with a strip of tiles on their inner side.
        # A drain in the middle of the hall takes the water from pump to pump. Between them lie grey slabs.
        bands = [(0, -12, 14, -11), (0, 11, 14, 12), (0, 1.0, 7.0, 2.0), (0, -2.0, 3.9, -1.0), (0.25, 2.0, 0.75, 8.75), (0.25, -8.75, 0.75, -2.0)]
        tiles = [(0, 10.5, 14, 11), (0, -11, 14, -10.5)]
        holes = [kerb, bed, (12.0, -7.0, 14.0, -1.0), *bands, *tiles, *DRAINS]
        paving(p, (0, -11, 14, 11), (1, 1), 0, holes)
        paving(p, (0, -18, 14, -11), (2, 1), 0, bands, bond=True)
        paving(p, (0, 11, 14, 18), (2, 1), 0, bands, bond=True)
        for band in bands:
            paving(p, band, (1.0, 1.0), 0, mat='limestone')
        for band in tiles:
            paving(p, band, (2.0, 0.5), 0, mat='tile_sea', bevel=0.004)
        for x0, y0, x1, y1 in DRAINS:
            w, l, x, y = x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2
            p.box((w, l, 0.02), (x, y, -0.13), 'steel_dark', 0, skip='-z -x +x -y +y')
            # The one in the middle belongs to both halves, so it has a wall on one side only.
            for s in (-1, 1):
                if w > l:
                    p.box((w, 0.02, 0.15), (x, y + s * (l / 2 + 0.01), -0.075), 'steel_dark', 0, skip='-z +z -x +x ' + ('+y' if s > 0 else '-y'))
                    p.box((w, 0.03, 0.02), (x, y + s * (l / 2 - 0.015), -0.0085), 'steel_dark', 0.003, skip='-z')
                elif s > 0:
                    p.box((0.02, l, 0.15), (x1 + 0.01, y, -0.075), 'steel_dark', 0, skip='-z +z -y +y +x')
                    p.box((0.03, l, 0.02), (x1 - 0.015, y, -0.0085), 'steel_dark', 0.003, skip='-z')
        # The edge of the slot is one course of long stones with an iron nose.
        for a, b, c, d in ((3.9, -7.0, 12.0, -6.5), (3.9, -1.5, 12.0, -1.0)):
            paving(p, (a, b, c, d), (2.7, 0.5), 0, mat='limestone')
        paving(p, (3.9, -6.5, 4.504, -1.5), (0.604, 2.5), 0, mat='limestone')
        paving(p, (11.496, -6.5, 12.0, -1.5), (0.504, 2.5), 0, mat='limestone')
        paving(p, (12.0, -7.0, 14.0, -1.0), (2, 2), 0)
        # The bed of the engine runs flush through the floor.
        for i in range(7):
            p.box((0.992, 1.992, 0.05), (i + 0.5, 0, -0.025), 'steel_tread', 0.004, skip='-z')
        for y in (-6.5, -1.5):
            s = 1 if y > -4 else -1
            p.box((7.0, 0.06, 0.012), (8.0, y + s * 0.03, 0.0), 'steel_dark', 0.004, skip='-z')
            p.box((7.0, 0.012, 0.10), (8.0, y + s * 0.002, -0.05), 'steel_dark', 0.003)
        p.box((0.06, 5.0, 0.012), (11.53, -4, 0.0), 'steel_dark', 0.004, skip='-z')
        ob = p.object()

        def near(at, half=h):
            q = half.back(at)
            slot = max(0, 1 - max(abs(q.y + 4) - 2.5, abs(q.x - 8) - 4.2, 0) / 1.6)
            pump = max(0, 1 - max(0, math.hypot(q.x, q.y) - 1.6) / 1.3)
            wall = max(0, 1 - (18 - abs(q.y)) / 0.8, 1 - (14 - q.x) / 0.7 if abs(q.y - 5) > 3.4 else 0)
            spot = max(0.0, *(1 - math.hypot(q.x - x, q.y - y) / r for x, y, r in PUDDLES))
            gutter = max(0, 1 - q.x / 0.9 if 1.5 < abs(q.y) < 9 else 0, 1 - abs(abs(q.y) - 8.87) / 0.6)
            # Feet keep the ways through the hall clean, dust stays beside them.
            way = min(_apart(q.x, q.y, *a, *b) for line in WAYS for a, b in zip(line, line[1:]))
            walked = max(0.0, min(1.0, 1.55 - way / 0.95))
            return max(0.42 * (1 - walked), wall * 0.6, slot * 0.5, gutter * 0.4), max(slot * 0.62, pump * 0.58, min(0.9, spot * 1.5), gutter * 0.3), walked
        tones(ob, near, 0.34)


def slot():
    def mat(n, at):
        if n.z > 0.5:
            return None
        return 'concrete_board_stained'
    walls = [b for b in boxes('hall/floor', 'apron')]
    shell('slot_walls', walls, lambda n, at: mat(n, at) if at.z < 0 and abs(at.x) < 19.01 and abs(abs(at.y) - 4) < 2.55 and abs(at.x) > 4.4 else None,
          (-4.1, -3.2, -2.3, -1.2, -0.5), grime(DEEP, 0, 0.5, 0.3, (DEEP, -1.5)))
    shell('culvert_floor', boxes('culvert/floor'), lambda n, at: 'concrete_cast' if n.z > 0.5 else None, step=1.0, see=lambda at, n: (0, 0.35, 0.4))
    for h in HALVES:
        # The ramp has ribs across, so that its fall reads from above.
        p = h.part('ramp')
        length, slope = math.hypot(7.5, 4.1), math.degrees(math.atan2(4.1, 7.5))
        n = 12
        for i in range(n):
            t = (i + 0.5) / n
            p.box((length / n - 0.008, 4.99, 0.10), (0, 0, -0.05), 'concrete_precast', 0.008, move(4.5 + 7.5 * t, -4, -4.1 * t) @ turn('Y', slope), skip='-z')
        ob = p.object()
        tones(ob, lambda at: (0.3 + 0.25 * min(1, -at.z / 4), 0.2 + 0.5 * min(1, max(0, -at.z - 0.4) / 2.6)))
        for y, n in ((-6.5 + 0.001, Y), (-1.5 - 0.001, -Y)):
            algae(h, (10.0, y, 0), (19, y, 0), -3.0, n)
        for x in (13.2, 17.4):
            h.put('lamp_bulkhead', (x, -6.5, -2.2), 0, lod=2)
        # Lamps behind the lintel shine on the lower half of the ramp. From the chamber nobody sees them, only bright stone at the end of a dark
        # way. Whoever stands in the mouth stands dark before it, also through twenty metres of water. Their shield keeps the culvert as it is.
        p = h.part('ramp_lamps')
        p.box((0.012, 4.7, 0.25), (11.488, -4, -1.065), 'iron_green', 0.003, skip='+x')
        p.box((0.17, 4.7, 0.012), (11.409, -4, -0.946), 'iron_green', 0.003)
        p.box((0.012, 4.7, 0.06), (11.330, -4, -0.970), 'iron_green', 0.003)
        for y in (-6.344, -4.78, -3.22, -1.656):
            p.box((0.16, 0.012, 0.24), (11.408, y, -1.066), 'iron_green', 0.003)
        # Three centimetres from the lamp, so all of it would be as white as the tubes.
        p.object()['glare'] = 0.3
        # The tubes only glow. What they would light, the lamp above them does, and it reaches no farther than the foot of the ramp.
        p = h.part('ramp_tubes')
        for y in (-5.562, -4, -2.438):
            p.tube([(11.445, y - 0.70, -1.02), (11.445, y + 0.70, -1.02)], 0.022, 'ramp_glow', 10)
            for s in (-1, 1):
                p.box((0.05, 0.05, 0.05), (11.445, y + s * 0.735, -1.02), 'steel_dark', 0.004)
        ob = p.object()
        ob.visible_diffuse = ob.visible_shadow = False
        fill((0, 0, 0), (0.04, 4.5), RAMP_LIGHT, m=h.m @ move(11.455, -4, -0.985) @ turn('Y', 30), bounces=0)
        m = on_wall(h, (11.499, -4, -0.6), -X)
        for i in range(8):
            sign(h, 'hazard', on_wall(h, (11.499, -6.15 + 0.6 * i, -0.62), -X), 0.6)


def dado(p, a, b, normal, body='tile_cream', trim='tile_sea'):
    """The tiled foot of a wall between two points. It lies in the plane of the wall and only its cap comes forward."""
    a, b, n = Vector(a), Vector(b), Vector(normal)
    length, mid = (b - a).length, (a + b) / 2
    m = facing(mid, n)
    e = 0.012
    for z0, z1, mat in ((0, 0.2, trim), (0.2, 1.2, body), (1.2, 1.36, trim)):
        p.box((length, z1 - z0, e), (0, (z0 + z1) / 2, e / 2), mat, 0, m, skip='-x +x -y +y -z')
    p.box((length, 0.045, 0.028), (0, 1.38, 0.014), trim, 0.012, m, skip='-z')


def walls():
    inner = lambda at: abs(at.x) < 14.01 and abs(at.y) < 18.01
    parts = [b for b in boxes('hall/front/aisle', 'hall/left', 'hall/right')]

    def mat(n, at):
        if n.z < -0.5 and at.z < 0.01:
            return None
        return 'concrete_board' if inner(at) and at.z < 9.4 else 'concrete_board_weathered'
    top = grime(0, 9.5)
    shell('hall_walls', parts, mat, (0.55, 1.4, 5.4, 8.6), top, thin=('hall/gallery', 'catwalk', 'balcony'))
    for h in HALVES:
        # The front of the nave with its openings in one pour.
        p = h.part('front')
        circ = circle(ROSE[2] + 0.02, 48, 0, (ROSE[0], ROSE[1]))
        outline = [(-12, 0), (1.5, 0), (1.5, 4.1), (8.5, 4.1), (8.5, 0), (12, 0), (12, EAVES), (0, RIDGE), (-12, EAVES)]
        holes = [[(1.5, 4.5), (8.5, 4.5), (8.5, 9.5), (1.5, 9.5)], [(-10.5, 5.5), (-1.5, 5.5), (-1.5, 11), (-10.5, 11)], circ]
        p.slab(outline, 1.0, facing((14.5, 0, 0), X), 'concrete_board', 0.014, holes)
        for z in (0.55, 1.4, 4.5, 5.4, 9.4, 11.1, 13):
            p.cut((0, 0, z))
        # Where the pour meets the walls of the aisles, the joint is filled up to its edge. A deeper one is too narrow for the light and shines.
        for y in (-12, 12):
            s = 1 if y > 0 else -1
            p.box((0.995, 0.022, 9.4), (14.5, y - s * 0.008, 4.7), 'concrete_board', 0)
            # Above the walls of the aisles the pour goes on up to their roofs.
            p.slab([(s * 11.9, 9.3), (s * 18.2, 9.3), (s * 18.2, 9.5), (s * 11.9, 10.88)], 0.9, facing((14.5, 0, 0), X), 'concrete_board', 0)
        for y in (-8, -4, 0, 4, 8):
            p.cut((0, y, 0), Y)
        ob = p.object(shade=0.1)
        for mat in ('concrete_board_weathered', 'tile_sea'):
            ob.data.materials.append(surface.material(mat))
        for poly in ob.data.polygons:
            at = h.back(poly.center)
            if at.x > 14.9:
                poly.material_index = 2 if at.z < 1.4 else 1
        surface.mark(ob, grime(0, 18, head=0))
        openings(h)
        pours(ob, (5.4, 9.4, 13), 4, lambda at, n: abs(at.x) > 14.9 and at.z > 1.4)
        # Outside the hall stands on glazed tiles, as inside.
        p = h.part('plinth_cap')
        for a, b in ((-12, 1.0), (9.0, 12)):
            p.box((0.028, b - a, 0.14), (15.014, (a + b) / 2, 1.42), 'limestone', 0.008, skip='-x')
        p.object()
        # Tiles where shoulders and hands go. The two halves wear them the other way round.
        p = h.part('dado')
        tiles = ('tile_cream', 'tile_sea') if h.ember else ('tile_sea', 'tile_cream')
        for y in (-18, 18):
            dado(p, (0, y, 0), (14, y, 0), (0, -math.copysign(1, y), 0), *tiles)
        # They end at the stone and the iron around the ways through. Under them the cap would lie in the same plane and shine through.
        for a, b in ((-18, -17.76), (-13.24, 1.0), (9.0, 12.94)):
            dado(p, (14, a, 0), (14, b, 0), (-1, 0, 0), *tiles)
        p.object()


def openings(h):
    """What holds the wall up over each way through it, outside and inside: cast stone around it, iron in it, a step of steel below it."""
    p = h.part('openings')
    both = ((15, 1), (14, -1))
    for a, b, z0, z1, wide in ((-17.5, -13.5, 0, 3.6, None), (13.2, 17.8, 0, 3.6, (0.24, 0.17)), (-16.5, -12.5, HIGH, 7.6, None), (13.2, 17.8, HIGH, 8.1, (0.24, 0.17))):
        surround(p, True, a, b, z0, z1, both, wide=wide)
        lining(p, True, a, b, z0, z1, 14, 15)
        p.box((1.0, b - a - 0.05, 0.012), (14.5, (a + b) / 2, z0 + 0.004), 'steel_dark', 0.004, skip='-z')
    p.box((0.03, 4.6, 0.14), (15.015, -14.5, HIGH - 0.07), 'concrete_precast', 0.012, skip='-x')
    surround(p, True, 1.5, 8.5, HIGH, 9.5, ((14, -1),))
    lining(p, True, 1.5, 8.5, HIGH, 9.5, 14, 15)
    surround(p, False, 3.5, 7.5, HIGH, 7.6, ((-19, -1), (-18, 1)))
    lining(p, False, 3.5, 7.5, HIGH, 7.6, -19, -18)
    p.box((3.95, 1.0, 0.012), (5.5, -18.5, HIGH + 0.004), 'steel_dark', 0.004, skip='-z')
    surface.mark(p.object(), lambda at, n: (0, max(0, 0.8 * (1 - (at.z % HIGH) / 0.7), 0.35 * (at.z % HIGH) / 3.4 if abs(n.z) < 0.5 else 0), 0))
    for y, z, n in ((-17.62, 3.55, X), (-13.36, 3.55, X), (13.08, 3.55, X), (17.9, 8.0, X), (-12.4, 7.55, X)):
        leak(h, (15.031, y, z), n, 0.8)


def windows():
    for h in HALVES:
        p = h.part('windows')
        glaze(p, facing((14.5, -6, 5.5), -X), 9, 5.5, 3, 3, 4, 6)
        glaze(p, facing((11, -18.9, 5.5), Y), 4, 3.2, 1, 1, 4, 4)
        glaze(p, facing((7, 18.9, 5.5), -Y), 12, 3.2, 3, 1, 4, 4)
        for y in (-12.1, 12.1):
            s = 1 if y > 0 else -1
            glaze(p, facing((7, y, 11), (0, -s, 0)), 14, 2, 7, 1, 2, 2, frame=0.09)
        p.object()
        # The sill of the great window is a stone.
        p = h.part('sills')
        p.box((1.06, 9.1, 0.10), (14.5, -6, 5.47), 'concrete_precast', 0.012)
        p.box((0.84, 4.0, 0.08), (0, 0, 0), 'concrete_precast', 0.01, move(11, -18.38, 5.48) @ turn('Z', 90))
        p.box((0.84, 12.0, 0.08), (0, 0, 0), 'concrete_precast', 0.01, move(7, 18.38, 5.48) @ turn('Z', 90))
        p.object()


def glaze(p, m, w, h, bays, stories, cols, rows, frame=0.14, bar=0.03):
    """A tall works window: strong frames between bays, fine bars within. m stands in the middle of the sill and looks into the hall."""
    bw, bh = w / bays, h / stories
    for i in range(bays + 1):
        p.box((frame, h, 0.16), (-w / 2 + i * bw + (frame / 2 if i == 0 else -frame / 2 if i == bays else 0), h / 2, 0), 'iron_green', 0.012, m, skip='-y +y')
    for j in range(stories + 1):
        p.box((w, frame, 0.14), (0, j * bh + (frame / 2 if j == 0 else -frame / 2 if j == stories else 0), 0), 'iron_green', 0.012, m, skip='-x +x')
    for i in range(bays):
        for c in range(1, cols):
            p.box((bar, h, 0.055), (-w / 2 + (i + c / cols) * bw, h / 2, 0), 'iron_green', 0.004, m, skip='-y +y')
    for j in range(stories):
        for r in range(1, rows):
            p.box((w, bar, 0.05), (0, (j + r / rows) * bh, 0), 'iron_green', 0.004, m, skip='-x +x')


def roof():
    def lattice(p):
        # High up nobody sees its double bars. The plates on its chords are what the light falls on.
        truss(p, 12.7, 1.1)
        for z in (-0.006, -1.094):
            p.box((12.7, 0.20, 0.012), (0, 0, z), 'iron_green', 0, skip='-x +x')
    rafter = share('sluice_rafter', lattice, 2)
    for x in (-10, -6, -2, 2, 6, 10):
        for s in (-1, 1):
            # Along the slope, top chord under the purlins.
            along = Vector((0, -s * 12, RIDGE - EAVES)).normalized()
            up = Vector((0, s * (RIDGE - EAVES), 12)).normalized()
            m = Matrix((along, up.cross(along), up)).transposed().to_4x4()
            m.translation = Vector((x, s * 6, (EAVES + RIDGE) / 2)) - up * 0.42
            rafter(m)
    for h in HALVES:
        p = h.part('roof')
        for x in (2, 6, 10):
            p.tube([(x, -12, 12.72), (x, 12, 12.72)], 0.028, 'steel_dark', 8)
            for y in (-6, 0, 6):
                p.tube([(x, y, 12.72), (x, y, EAVES + (12 - abs(y)) * 5 / 12 - 1.4)], 0.018, 'steel_dark', 6)
        for s in (-1, 1):
            up = Vector((0, s * 5, 12)).normalized()
            slope = lambda t, d=0.0: Vector((0, s * 12 * (1 - t), EAVES + 5 * t)) + up * d
            for i in range(7):
                t = min(max(i / 6, 0.012), 0.988)
                at = slope(t, -0.33)
                m = Matrix.Translation((7, at.y, at.z)) @ turn('X', -s * SLOPE)
                p.box((14, 0.10, 0.16), (0, 0, 0), 'iron_green', 0.01, m, skip='-x +x')
            # Few and strong bars: finer ones shimmer when one runs.
            for i in range(20):
                x = 0.35 + i * 0.7
                a, b = slope(0, -0.2), slope(1, -0.2)
                q = Matrix.Translation((x, (a.y + b.y) / 2, (a.z + b.z) / 2)) @ turn('X', -s * SLOPE)
                p.box((0.06 if i % 4 != 2 else 0.10, 13, 0.08 if i % 4 != 2 else 0.12), (0, 0, 0), 'iron_green', 0.006, q, skip='-y +y')
            # The gutter beam on the arcade.
            p.box((14, 0.34, 0.5), (7, s * 12.1, EAVES - 0.02), 'iron_green', 0.03, skip='-x +x')
        p.box((14, 0.5, 0.22), (7, 0, RIDGE + 0.02), 'iron_green', 0.03, skip='-x +x')
        p.object()
        for s in (-1, 1):
            q = h.part('arcade_beam_' + 'lr'[s > 0])
            q.frame = h.m @ move(7, s * 12.12, 11.0)
            plate_girder(q, 14, 0.75)
            q.object()
            for d, a in ((1, 0), (-1, 180)):
                h.put('bracket_arch_2m', (7.2 + d * 0.3, s * 12.12, 10.25), a, lod=2)
        # Sheet iron over the aisles, on slim beams.
        for s in (-1, 1):
            q = h.part('aisle_roof_' + 'lr'[s > 0])
            tilt = math.degrees(math.atan2(1.5, 7))
            m = Matrix.Translation((7.5, s * 15.5, 10.25)) @ turn('X', -s * tilt)
            q.box((15, 7.16, 0.03), (0, 0, -0.36), 'soffit', 0, m, skip='+z -x +x -y +y')
            q.box((15.3, 7.5, 0.06), (0, 0, 0.0), 'steel_galvanised', 0.02, m)
            q.box((0.05, 7.2, 0.4), (7.5, 0, -0.18), 'iron_green', 0.01, m)
            for i in range(8):
                q.box((0.09, 7.1, 0.16), (-6.5 + 2 * i, 0, -0.44), 'iron_green', 0.01, m, skip='-y +y +z')
            for y in (-2.2, 0.4, 2.9):
                # Counted from the nave, so that those of both halves meet in the middle of the hall.
                q.box((15, 0.07, 0.09), (0, s * y, -0.40), 'iron_green', 0.006, m, skip='-x +x +z')
            q.object()


def columns():
    for h in HALVES:
        for s in (-1, 1):
            y0, y1 = (12, 13.1) if s > 0 else (-13.1, -11.5)
            p = h.part('pillar_' + 'lr'[s > 0])
            mid = (y0 + y1) / 2
            p.box((1.6, y1 - y0, 2.32), (7.2, mid, 1.16), 'concrete_board', 0.03, skip='-z')
            # A foot of cast stone, a cap in two steps, and iron on the corners, where carts used to hit them.
            p.box((1.65, y1 - y0 + 0.05, 0.30), (7.2, mid, 0.15), 'concrete_precast', 0.02, skip='-z')
            p.box((1.625, y1 - y0 + 0.025, 0.07), (7.2, mid, 2.25), 'concrete_precast', 0.012)
            p.box((1.65, y1 - y0 + 0.05, 0.12), (7.2, mid, 2.34), 'concrete_precast', 0.02)
            for a in (-1, 1):
                for b in (-1, 1):
                    x, y = 7.2 + a * 0.8, mid + b * (y1 - y0) / 2
                    p.box((0.09, 0.014, 1.93), (x - a * 0.033, y + b * 0.005, 1.255), 'iron_green', 0.003)
                    p.box((0.014, 0.09, 1.93), (x + a * 0.005, y - b * 0.033, 1.255), 'iron_green', 0.003)
                    for z in (0.45, 1.25, 2.05):
                        p.rivet((x - a * 0.045, y + b * 0.012, z), (0, b, 0), 0.034)
                        p.rivet((x + a * 0.012, y - b * 0.045, z), (a, 0, 0), 0.034)
            m = move(7.2, s * 12.3, 0)
            shaft = [(0.36, 2.4), (0.36, 2.52), (0.33, 2.56), (0.33, 3.5), (0.36, 3.54), (0.36, 3.62), (0.325, 3.66),
                     (0.325, 4.9), (0.35, 4.94), (0.35, 5.02), (0.32, 5.06), (0.31, 10.0), (0.35, 10.06), (0.36, 10.14), (0.35, 10.22), (0.31, 10.28),
                     (0.31, 11.6), (0.36, 11.9), (0.5, 12.3), (0.56, 12.5), (0.56, 12.62)]
            p.lathe(shaft, m, 'iron_green', 28)
            for k in range(8):
                p.bolt((7.2 + 0.345 * math.cos(k * math.pi / 4), s * 12.3 + 0.345 * math.sin(k * math.pi / 4), 2.52), Z, 0.03)
            ob = p.object()
            surface.mark(ob, lambda at, n: (0, max(0, 0.6 * (1 - at.z / 0.5)), 0) if at.z < 2.4 else (0, 0, 0))
            # A painted band tells whose half this is.
            for z, size in ((1.72, 0.8),):
                sign(h, emblem(h), on_wall(h, (7.2, (y0 if s > 0 else y1), z), (0, -s, 0)), size * 0.94, team_paint(h))
                for y in ((y0 + y1) / 2,):
                    for nx in (-1, 1):
                        sign(h, emblem(h), on_wall(h, (7.2 + nx * 0.8, y, z), (nx, 0, 0)), size * 0.94, team_paint(h))


def galleries():
    for h in HALVES:
        p = h.part('gallery')
        # Plates on joists, with a riveted girder along the edge. Its top flange is the rim, and the plates end against it.
        rims = ((4, 12, 14, 12.26), (0, 8.5, 4, 8.76), (3.74, 8.5, 4, 12))
        for s in (-1, 1):
            plates = [(2 * i, 12 + 2 * j, 2 * i + 2, 14 + 2 * j) for i in range(7) for j in range(3)] + [(2 * i, 8.5, 2 * i + 2, 12) for i in range(2)]
            for rim in rims:
                plates = [q for plate in plates for q in _minus(plate, rim)]
            for a, b, c, d in plates:
                p.box((c - a - 0.008, d - b - 0.008, 0.03), ((a + c) / 2, s * (b + d) / 2, HIGH - 0.015), 'steel_tread', 0.003, skip='-z')
            p.box((14, 5.87, 0.02), (7, s * 15.065, UNDER + 0.01), 'soffit', 0, skip='+z -x +x -y +y')
            for i in range(8):
                x = min(max(2 * i, 0.09), 13.91)
                # Under the landing they go on to its edge.
                edge = 8.70 if x < 3.7 else 12.2
                p.box((0.03, 18 - edge, UNDER - 4.12), (x, s * (18 + edge) / 2, (UNDER + 4.12) / 2), 'iron_green', 0, skip='-y +y -z +z')
                p.box((0.15, 18 - edge, 0.02), (x, s * (18 + edge) / 2, 4.112), 'iron_green', 0.004, skip='-y +y')
        for s in (-1, 1):
            p.box((3.87, 3.5, 0.02), (1.935, s * 10.38, UNDER + 0.01), 'soffit', 0, skip='+z -x +x -y +y')
        p.object()
        # Edges. Girders stand with their outer flange exactly on the collision.
        for x, y, length, a in ((9, -12.13, 10, 0), (9, 12.13, 10, 0), (2, -8.63, 4, 0), (2, 8.63, 4, 0), (3.87, -10.25, 3.5, 90), (3.87, 10.25, 3.5, 90)):
            q = h.part(f'edge_{x}_{y}')
            q.frame = h.m @ move(x, y, HIGH) @ turn('Z', a)
            plate_girder(q, length, 0.4)
            q.object()
        for s in (-1, 1):
            for d, a in ((1, 0), (-1, 180)):
                h.put('bracket_arch_1m', (7.2 + d * 0.33, s * 12.3, 4.1), a, lod=2)
        for i in range(8):
            for s in (-1, 1):
                if i % 2:
                    h.put('bracket_arch_1m', (min(2 * i, 13.9), s * 18, 4.12), -90 * s, lod=2)
    decks()


def decks():
    """The floors that stand free in the hall. They stop every shot, so nobody sees through them: tread plates above, pale plates below. A path
    of glass blocks runs down their middle. Daylight goes through it to the floor of the hall, sight and shots do not."""
    p, light_ = Part('bridge'), []
    for s in (-1, 1):
        q = Part(f'bridge_side_{s}')
        q.frame = move(s * 1.47, 0, HIGH) @ turn('Z', 90)
        plate_girder(q, 17, 0.4)
        q.object()
    _path(p, (-1.34, -8.5, 1.34, 8.5), (-0.5, -8.5, 0.5, 8.5), (-1.463, -8.63, 1.463, 8.63), [i + 0.5 for i in range(-8, 8)])
    light_.append((p.frame, -0.5, -8.5, 0.5, 8.5))
    p.object()
    for h in HALVES:
        p = h.part('catwalk')
        _path(p, (11.26, -12, 13.74, 12), (12, -12, 13, 12), (11.137, -12.13, 13.863, 12.13), range(-11, 12))
        # The balcony begins at the stone sill of the portal.
        _path(p, (15.024, 1.76, 19.24, 8.24), (15.12, 4, 19.12, 6), (15, 1.637, 19.363, 8.363), (16.12, 17.12, 18.12), 0)
        p.object()
        light_ += [(h.m, 12, -12, 13, 12), (h.m, 15.12, 4, 19.12, 6)]
        for x, y, length, a in ((11.13, 0, 24, 90), (13.87, 0, 24, 90), (19.37, 5, 7, 90), (17.25, 1.63, 4.5, 0), (17.25, 8.37, 4.5, 0)):
            q = h.part(f'edge_{x}_{y}')
            q.frame = h.m @ move(x, y, HIGH) @ turn('Z', a)
            plate_girder(q, length, 0.4)
            q.object()
        # Its side girders rest on plates over brackets, which are bolted to the iron straps beside the portal. The portal itself stays free.
        p = h.part('balcony_seats')
        for y, girder in ((1.42, 1.63), (8.58, 8.37)):
            h.put('bracket_arch_1m', (15.028, y, 4.078), 0, lod=2)
            a, b = sorted((y + math.copysign(0.075, y - girder), girder + math.copysign(0.13, girder - y)))
            p.box((1.0, b - a, 0.022), (15.528, (a + b) / 2, 4.089), 'iron_green', 0.004)
            for x in (15.2, 15.55, 15.9):
                p.bolt((x, girder, 4.078), -Z, 0.024, washer=False)
        p.object()
    # Blocks of glass above and below. One picture is four by four of them.
    quads, uv = [], []
    for m, x0, y0, x1, y1 in light_:
        flat = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        for z, ring in ((HIGH - 0.005, flat), (UNDER + 0.004, flat[::-1])):
            quads.append([m @ Vector((*c, z)) for c in ring])
            uv.append([(x - x0, y - y0) for x, y in ring])
    sheet('floor_lights', quads, 'vault_light', uv, light='map')
    # The drains of the chamber and the hall are gratings.
    fields = [(h.m, 19, -0.9, 35, 0.9, DEEP) for h in HALVES] + [(h.m, *rect, -0.003) for h in HALVES for rect in DRAINS]
    corners = [[(x0, y0), (x1, y0), (x1, y1), (x0, y1)] for _, x0, y0, x1, y1, _ in fields]
    sheet('grates', [[m @ Vector((*c, f[-1])) for c in row] for (m, *f), row in zip(fields, corners)], 'grating', corners)


def _path(p, top, glass, under, ribs, way=1):
    """One floor with its path of glass along x (way 0) or y. `top` ends at the rims of the girders, `under` at their webs. The ribs stand across it, in line with the frames of the glass."""
    k = way
    rim = (glass[0] - 0.05, top[1], glass[2] + 0.05, top[3]) if k else (top[0], glass[1] - 0.05, top[2], glass[3] + 0.05)
    cut = lambda r: _minus(r, rim)
    n = round((top[k + 2] - top[k]) / 2)
    step = (top[k + 2] - top[k]) / n
    for i in range(n):
        cell = list(top)
        cell[k], cell[k + 2] = top[k] + step * i, top[k] + step * (i + 1)
        for a, b, c, d in cut(tuple(cell)):
            p.box((c - a - 0.008, d - b - 0.008, 0.03), ((a + c) / 2, (b + d) / 2, HIGH - 0.015), 'steel_tread', 0.003, skip='-z')
    for a, b, c, d in cut(under):
        p.box((c - a, d - b, 0.02), ((a + c) / 2, (b + d) / 2, UNDER + 0.01), 'soffit', 0, skip='+z -x +x -y +y')
    # Flat iron holds the glass on both sides.
    for a, b, c, d in _minus(rim, glass):
        for z, side in ((HIGH - 0.012, '-z'), (UNDER, '+z')):
            p.box((c - a, d - b, 0.02), ((a + c) / 2, (b + d) / 2, z), 'iron_green', 0.002, skip=side)
    for i in ribs:
        size, at = [under[2] - under[0], under[3] - under[1], UNDER - 4.121], [(under[0] + under[2]) / 2, (under[1] + under[3]) / 2, (UNDER + 4.121) / 2]
        size[k], at[k] = 0.08, i
        p.box(size, at, 'iron_green', 0.004, skip='+z ' + ('-x +x' if k else '-y +y'))


def stairs():
    for h in HALVES:
        p = h.part('stair')
        n = 26
        rise, going = HIGH / n, 8 / n
        for i in range(n):
            x, z = 12 - (i + 0.5) * going, (i + 1) * rise
            p.box((going + 0.03, 2.86, 0.03), (x, 10.5, z - 0.055), 'steel_tread', 0.003)
            p.box((0.05, 2.868, 0.034), (x + going / 2, 10.5, z - 0.054), 'steel_dark', 0.006)
            # A riser below every nose closes it.
            p.box((0.012, 2.90, rise - 0.03), (x + going / 2 - 0.004, 10.5, z - 0.055 - rise / 2), 'iron_green', 0, skip='-y +y -z +z')
        slope, length = math.degrees(math.atan2(HIGH, 8)), math.hypot(HIGH, 8)
        # Its cheeks are cut plumb and level where they meet the floor and the landing, and stand there on bolted shoes.
        half = 0.2 / math.cos(math.radians(slope))
        line = lambda z, d: 12 - (z + 0.10 - d) * 8 / HIGH                      # x where the upper (d = half) or lower edge has this height
        for y, inner in ((9.04, 1), (11.96, -1)):
            across = move(0, y, 0) @ turn('X', 90)
            foot, rest = line(0, -half), line(HIGH, half)
            p.slab([(foot, 0), (12.0, 0), (12.0, half - 0.10), (rest, HIGH), (4.02, HIGH), (4.02, 7.98 * HIGH / 8 - 0.10 - half)], 0.025, across, 'iron_green', 0.004)
            for x0, x1, d in ((12.0, rest, half), (foot, 4.02, -half)):
                z0, z1 = ((12 - x) * HIGH / 8 - 0.10 + d for x in (x0, x1))
                p.box((math.hypot(x1 - x0, z1 - z0), 0.08, 0.02), (0, 0, -math.copysign(0.01, d)), 'iron_green', 0.004, move((x0 + x1) / 2, y + inner * 0.0275, (z0 + z1) / 2) @ turn('Y', slope))
            for i in range(20):
                x = 11.5 - 0.38 * i
                p.rivet((x, y - inner * 0.0125, (12 - x) * HIGH / 8 - 0.10), (0, -inner, 0), 0.044)
            # The shoe on the floor and the cleat on the girder of the landing.
            p.box((0.74, 0.20, 0.022), (11.68, y, 0.011), 'steel_dark', 0.005, skip='-z')
            p.box((0.62, 0.014, 0.13), (11.68, y - inner * 0.0195, 0.087), 'iron_green', 0.004)
            for x in (11.45, 11.68, 11.91):
                p.bolt((x, y - inner * 0.0265, 0.085), (0, -inner, 0), 0.03, washer=False)
            for x in (11.40, 11.96):
                p.bolt((x, y - inner * 0.065, 0.022), Z, 0.03, washer=False)
            p.box((0.15, 0.014, 0.36), (4.10, y - inner * 0.0195, HIGH - 0.21), 'iron_green', 0.004)
            for z in (0.10, 0.21, 0.32):
                p.bolt((4.10, y - inner * 0.0265, HIGH - z), (0, -inner, 0), 0.03, washer=False)
        # The upper half has a pale underside between the cheeks, just inside the solid one.
        under = lambda x: (12 - x) * HIGH / 8 - 0.4 + 0.06
        p.slab([(8.0, under(8.0)), (3.9, under(3.9)), (3.9, under(3.9) + 0.02), (8.0, under(8.0) + 0.02)], 2.90, move(0, 10.5, 0) @ turn('X', 90), 'soffit', 0)
        for x in (4.7, 5.8, 6.9):
            p.box((0.08, 2.86, 0.05), (x, 10.5, under(x) - 0.02), 'iron_green', 0.004, skip='-y +y')
        # Closed below, as far as nobody fits under it: a block of its own, with a foot and a bearing stone under the iron.
        p.slab([(8.02, 0), (12, 0), (8.02, 2.05)], 2.8, move(0, 10.5, 0) @ turn('X', 90), 'concrete_board', 0.01)
        p.box((0.06, 2.88, 0.24), (8.0, 10.5, 0.12), 'concrete_precast', 0.014, skip='-z')
        p.box((0.06, 2.88, 0.16), (8.0, 10.5, 1.93), 'concrete_precast', 0.014)
        for y in (9.085, 11.915):
            p.box((3.4, 0.03, 0.24), (9.7, y, 0.12), 'concrete_precast', 0.012, skip='-z')
        p.box((0.05, 2.86, 0.02), (12.0, 10.5, 0.008), 'steel_dark', 0.004, skip='-z')
        ob = p.object()
        surface.mark(ob, lambda at, n: (0, max(0, 0.75 * (1 - at.z / 0.6)), 0) if abs(n.z) < 0.5 else (0, 0, 0))
        leak(h, (7.968, 9.7, 1.85), -X, 0.8)
        leak(h, (7.968, 11.2, 1.85), -X, 0.9)


def _gear(p, r, teeth, width, spokes):
    """A cast wheel around X. High up behind bars only its teeth, its arms and its hub show."""
    m, pitch, d = turn('Y', 90), 2 * math.pi / teeth, r * 2 / teeth
    out, root = r + d * 0.9, r - d * 1.15
    rim = root - 0.055 * r - 0.02
    outline = [(q * math.cos(a), q * math.sin(a)) for i in range(teeth) for q, a in ((root, (i - 0.29) * pitch), (out, (i - 0.13) * pitch), (out, (i + 0.13) * pitch), (root, (i + 0.29) * pitch))]
    p.slab(outline, width, m, 'iron_red', 0, [circle(rim, 40)])
    hub = max(0.10, r * 0.17)
    p.lathe([(0, -width * 0.62), (hub, -width * 0.62), (hub * 1.04, -width * 0.5), (hub * 1.04, width * 0.5), (hub, width * 0.62), (0, width * 0.62)], m, 'iron_red', 18, exact=True)
    for i in range(spokes):
        q, long = m @ turn('Z', 360 / spokes * i), rim - hub * 0.9
        p.box((long, hub * 0.95, width * 0.24), (hub * 0.9 + long / 2, 0, 0), 'iron_red', 0, q, skip='-x +x')
        p.box((long, width * 0.2, width * 0.78), (hub * 0.9 + long / 2, 0, 0), 'iron_red', 0, q, skip='-x +x')


def rose():
    """The round window in each gable. Behind it turn the works that drive the gates."""
    y, z, r = ROSE
    big = share('sluice_gear_big', lambda p: _gear(p, 1.78, 64, 0.24, 8), 1)
    small = share('sluice_gear_small', lambda p: _gear(p, 0.72, 26, 0.24, 5), 1)
    for h in HALVES:
        p = h.part('rose')
        m = facing((14.5, y, z), X)
        for side in (-1, 1):
            q = m @ (Matrix.Identity(4) if side > 0 else turn('Y', 180))
            p.lathe([(r + 0.33, 0.50), (r + 0.33, 0.515), (r + 0.30, 0.54), (r + 0.16, 0.54), (r + 0.10, 0.56), (r - 0.04, 0.56), (r - 0.10, 0.53), (r - 0.10, 0.36)], q, 'iron_green', 48)
            for i in range(24):
                a = 2 * math.pi * (i + 0.5) / 24
                p.rivet((q @ Vector((math.cos(a) * (r + 0.23), math.sin(a) * (r + 0.23), 0.54))), q.to_3x3() @ Z, 0.058)
        p.lathe([(r, 0.5), (r - 0.02, 0.5), (r - 0.02, -0.5), (r, -0.5)], m, 'iron_green', 48)
        # Bars of the glass outside, and three arms inside that hold the shafts.
        for i in range(12):
            q = m @ turn('Z', 30 * i)
            p.box((r - 0.5, 0.06, 0.07), (0.5 + (r - 0.5) / 2, 0, 0.36), 'iron_green', 0.006, q, skip='-x +x')
        for rr in (0.5, 1.9):
            p.lathe([(rr + 0.03, 0.32), (rr + 0.03, 0.40), (rr - 0.03, 0.40), (rr - 0.03, 0.32), (rr + 0.03, 0.32)], m, 'iron_green', 32)
        for i in range(3):
            q = m @ turn('Z', 120 * i + 90)
            p.box((r, 0.16, 0.10), (r / 2, 0, -0.36), 'iron_green', 0.012, q, skip='+x')
            p.box((r, 0.05, 0.16), (r / 2, 0, -0.29), 'iron_green', 0.008, q, skip='+x')
        p.lathe([(0, -0.46), (0.17, -0.46), (0.2, -0.43), (0.2, -0.28), (0.09, -0.26), (0.09, 0.33)], m @ move(-0.62, -0.22, 0), 'iron_green', 24)
        p.object()
        moving(big(h.m @ m @ move(-0.62, -0.22, 0.02) @ turn('Y', -90)), f'{h.name}_gear_big')
        moving(small(h.m @ m @ move(1.70, 0.72, 0.02) @ turn('Y', -90)), f'{h.name}_gear_a')
        moving(small(h.m @ m @ move(0.98, -2.02, 0.02) @ turn('Y', -90)), f'{h.name}_gear_b')



# The counterweights of the gates: how far from the middle of the gable, and where their undersides are at rest and at the end of a flood.
WEIGHTS = (13.36, 4.95, 13.55, 11.2)


def weights():
    """Two stacks of iron beside each round window. They sink while the chamber behind them fills, and fall on their buffers when it floods."""
    x, y, _, low = WEIGHTS
    for h in HALVES:
        p = h.part('weight_guides')
        for s in (-1, 1):
            for d in (-0.34, 0.34):
                p.tube([(x, s * y + d, low - 0.1), (x, s * y + d, 15.35)], 0.03, 'steel_dark', 10)
            p.tube([(x, s * y, low), (x, s * y, 15.2)], 0.018, 'steel_dark', 8)
            # A shelf with a buffer of oak below, a sheave above.
            p.box((1.3, 1.36, 0.07), (13.36, s * y, low - 0.115), 'iron_green', 0.01)
            for d in (-0.5, 0.5):
                p.slab([(14, low - 0.75), (14, low - 0.15), (12.8, low - 0.15), (12.8, low - 0.22)], 0.05, move(0, s * y + d, 0) @ turn('X', 90), 'iron_green', 0.006)
            p.box((0.75, 0.75, 0.075), (13.36, s * y, low - 0.045), 'brass_brushed', 0.02)
            p.box((1.24, 0.14, 0.12), (13.4, s * y - 0.13, 15.42), 'iron_green', 0.01)
            p.box((1.24, 0.14, 0.12), (13.4, s * y + 0.13, 15.42), 'iron_green', 0.01)
            p.lathe([(0.10, -0.05), (0.24, -0.05), (0.20, -0.02), (0.20, 0.02), (0.24, 0.05), (0.10, 0.05)], move(x, s * y, 15.30) @ turn('X', 90), 'iron_red', 28)
        p.object()
        p = Part(f'{h.name}_weight')
        p.frame = h.m
        for s in (-1, 1):
            m = move(x, s * y, 0)
            for i in range(5):
                z = 0.30 * i
                p.lathe([(0.12, z), (0.52, z), (0.56, z + 0.03), (0.56, z + 0.235), (0.52, z + 0.265), (0.12, z + 0.265)], m, 'iron_red' if i != 2 else f'enamel_{h.name}', 26)
            p.lathe([(0.30, 0.2), (0.30, 1.4)], m, 'iron_red', 14)
            p.lathe([(0.14, 1.46), (0.12, 1.55), (0.05, 1.62), (0.02, 1.66)], m, 'iron_red', 20)
        ob = p.object()
        ob.matrix_world = move(0, 0, WEIGHTS[2])
        moving(ob, f'{h.name}_weight')


def moving(ob, name):
    """Things the game turns or lifts. They leave the bake as a model of their own."""
    ob.name = name
    assert ob.name == name, f'Two things are called {name}'
    ob['moves'] = True
    ob['light'] = 'shade'
    return ob


def furniture():
    for h in HALVES:
        # Switch cabinets below the gallery and a board on it.
        p = h.part('cabinet')
        p.box((1.94, 3.56, 0.12), (10, -16.2, 0.06), 'concrete_precast', 0.015, skip='-z')
        p.box((1.9, 3.52, 2.24), (10, -16.2, 1.24), 'iron_green', 0.02, skip='-z')
        p.box((1.98, 3.6, 0.05), (10, -16.2, 2.375), 'iron_green', 0.012)
        for side in (-1, 1):
            for i in range(3):
                y = -16.2 + (i - 1) * 1.16
                m = facing((10 + side * 0.95, y, 1.25), (side, 0, 0))
                p.box((1.06, 1.9, 0.024), (0, 0, 0.012), 'iron_pale', 0.008, m, skip='-z')
                for k in range(7):
                    p.box((0.7, 0.03, 0.012), (0, 0.42 + 0.06 * k, 0.026), 'steel_dark', 0.004, m)
                p.box((0.05, 0.24, 0.014), (0.42, -0.1, 0.03), 'brass_brushed', 0.004, m)
        p.box((1.62, 0.012, 1.9), (10, -14.434, 1.25), 'iron_pale', 0.005, skip='-y')
        p.object()
        p = h.part('switchboard')
        p.box((0.72, 3.36, 2.2), (8.8, -14.9, HIGH + 1.12), 'iron_green', 0.02, skip='-z')
        p.box((0.8, 3.4, 0.08), (8.8, -14.9, HIGH + 2.26), 'iron_green', 0.012)
        for side in (-1, 1):
            m = facing((8.8 + side * 0.36, -14.9, HIGH + 1.25), (side, 0, 0))
            p.box((3.1, 1.7, 0.02), (0, 0, 0.01), 'iron_pale', 0.006, m, skip='-z')
            p.box((2.98, 0.36, 0.008), (0, -0.35, 0.022), 'enamel_black', 0.003, m, skip='-z')
            for i in range(4):
                q = m @ move(-1.15 + 0.77 * i, 0.42, 0.02)
                p.lathe([(0.27, 0), (0.27, 0.015), (0.25, 0.021), (0.235, 0.021), (0.235, 0.004)], q, 'brass_brushed', 32)
                dial(p, q @ move(0, 0, 0.005), 0.234, (128, 96, 142, 110)[i if side < 0 else 3 - i])
            for i in range(9):
                p.box((0.05, 0.22, 0.016), (-1.28 + 0.32 * i, -0.35, 0.03), 'brass_polished', 0.006, m)
        p.object()
        # The valve chest of the engine, where the pipes meet.
        p = h.part('chest')
        p.box((2.16, 1.46, 0.10), (7.5, -0.15, 0.05), 'concrete_precast', 0.012, skip='-z')
        p.box((2.12, 1.42, 0.90), (7.5, -0.15, 0.53), 'iron_green', 0.03, skip='-z')
        p.box((2.2, 1.5, 0.13), (7.5, -0.15, 1.085), 'iron_green', 0.02)
        for i in range(10):
            for y in (-0.82, 0.52):
                p.bolt((6.55 + 0.21 * i, y, 1.15), Z, 0.03, washer=False)
        for y in (-0.6, 0.3):
            for x in (6.48, 8.52):
                p.bolt((x, y, 1.15), Z, 0.03, washer=False)
        for side in (-1, 1):
            m = facing((7.5, -0.15 + side * 0.71, 0.55), (0, side, 0))
            for x in (-0.55, 0.55):
                p.lathe([(0.34, 0), (0.34, 0.02), (0.31, 0.028), (0, 0.028)], m @ move(x, 0, 0), 'iron_green', 32)
                for k in range(8):
                    a = math.pi * k / 4
                    p.bolt(m @ Vector((x + 0.27 * math.cos(a), 0.27 * math.sin(a), 0.026)), m.to_3x3() @ Z, 0.026, washer=False)
        p.object()


def services():
    """Pipes and lamps high up on the walls, out of everybody's way."""
    for h in HALVES:
        for s in (-1, 1):
            turned = 180 if s > 0 else 0
            for i in range(3):
                h.put('pipe_main_4m', (2 + 4 * i, s * 17.62, 3.62), 0, lod=1)
                h.put('pipe_small_4m', (2 + 4 * i, s * 17.75, 3.18), 0, lod=2)
                h.put('pipe_main_bracket', (1.2 + 4 * i, s * 17.65, 3.62), turned, lod=1)
                h.put('pipe_small_bracket', (1.6 + 4 * i, s * 17.78, 3.18), turned, lod=1)
            for x in (3, 7, 11):
                h.put('lamp_strip', (x, s * 15.0, 4.12 - 0.02), 0, lod=2)
        for y in (0.9, 9.1):
            h.put('lamp_bulkhead', (14, y, 2.9), 90, lod=2)
        h.put('lamp_bulkhead', (14, -11.4, 2.7), 90, lod=2)


def lamps():
    """Lamps over the galleries, and the soft light that a glass roof of this size scatters. Shade stays neutral and light enough to see a blue runner in it."""
    fill((0, 0, 12.9), (27, 22), 850)
    for s in (-1, 1):
        fill((0, s * 15.2, 9.5), (27, 5), 440)
        fill((0, s * 15.2, 4.0), (27, 5), 280)
    for h in HALVES:
        for s in (-1, 1):
            for x in (4, 10):
                h.put('lamp_pendant', (x, s * 15.2, 9.78), 0, lod=1)


def age():
    for h in HALVES:
        for y, z, big in ((-11.2, 5.0, 1.5), (-9.4, 5.42, 1.2), (-4.2, 5.42, 1.6), (-2.1, 5.42, 1.0), (0.6, 10.9, 1.7), (9.6, 12.6, 1.9), (10.9, 12.8, 1.5), (-11.3, 12.7, 1.9), (3.1, 12.4, 1.8), (6.8, 11.9, 1.6)):
            leak(h, (13.995, y, z), -X, big)
        for x, big in ((1.6, 1.2), (4.9, 1.6), (9.4, 1.4), (12.6, 1.7)):
            leak(h, (x, 17.995, 5.4), -Y, big * 0.6)
            leak(h, (x, -17.995, 9.3), Y, big)
        for x in (2.6, 6.3, 10.2, 13.0):
            rust(h, (x, 17.99, 4.1), -Y, 0.9)
            rust(h, (x, -17.99, 4.1), Y, 0.8)

        # What stands on the floor for a hundred years leaves its mark around its foot.
        for x, y, r, n in ((4.3, 0, 1.33, 10), (9.8, 1.2, 1.08, 8), (2.5, 13.2, 1.34, 10)):
            grounded(h, [(x + px, y + py) for px, py in circle(r, n)])
        for x0, y0, x1, y1 in ((9.03, -17.98, 10.97, -14.42), (6.4, 12, 8.0, 13.1), (6.4, -13.1, 8.0, -11.5), (6.42, -0.88, 8.58, 0.58)):
            grounded(h, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], 0.6)
        grounded(h, [(12, 9.1), (12, 11.9)], 0.7, False)


def paint():
    for h in HALVES:
        # Over the portal, the first thing one sees of the other side.
        p = h.part('lintel_inside')
        p.box((0.012, 7.0, 0.36), (13.994, 5, 4.3), f'enamel_{h.name}', 0.004, skip='+x')
        p.object()['light'] = 'map'
        frieze(h, (13.986, 1.7, 4.3), (13.986, 8.3, 4.3), -X, 0.33)
        # Floor: a broad band across the hall where each side begins.
        for y in (3.0, 4.0, 5.0, 6.0, 7.0):
            m = h.m @ move(12.6, y, 0) @ turn('Z', 90)
            sign(h, 'chevron' if h.ember else 'waves', m, 0.94, team_paint(h))


def build():
    floors(); slot(); walls(); windows(); roof(); columns(); galleries(); stairs(); rose(); weights(); furniture(); services(); lamps(); age(); paint()
    light.spot((0, 0, 6.2), (-14, -18, 0), (14, 18, 17.5))
    for k in (-1, 1):
        light.spot((0, k * 15, 2.2), (-14, min(k * 12, k * 18), 0), (14, max(k * 12, k * 18), 4.1))
        light.spot((k * 9, 0, 1.8), (min(k * 1, k * 14), -12, 0), (max(k * 1, k * 14), 12, 4.6))
