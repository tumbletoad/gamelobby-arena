"""What lies around the arena: natural rock behind the cut faces, the desert below, and quiet table mountains on the horizon."""
import numpy as np
from works import *

PLAIN = -34.0


def build():
    cliffs()
    desert()
    plateau()
    scarp()
    mesas()
    rocks()
    field()
    breath()


def breath():
    """The mouth of the duct that blows through the gap of the catwalk. One sees it, its turning fan and its streamers before one falls."""
    # So deep that a fall ends before the eye gets into the pipe. scenery.ts and air.ts take the place from place.json.
    c = Vector((26.9, 9.85, -13.7))
    pipe = c.z - 4.2
    p = Part('breath_duct')
    r = 2.35
    # Out of the cliff, a bend, and a round mouth that looks up.
    p.tube([Vector((20.5, 9.85, pipe)), Vector((26.9, 9.85, pipe)), Vector((26.9, 9.85, c.z - 0.2))], r, 'iron_bone', 28, 2.0, caps=False, steps=8)
    for x in (22.4, 24.0):
        p.lathe([(r, -0.12), (r + 0.16, -0.1), (r + 0.16, 0.1), (r, 0.12)], facing((x, 9.85, pipe), X), 'iron_green', 28)
    m = Matrix.Translation(c)
    p.lathe([(r - 0.02, -0.5), (r + 0.28, -0.4), (r + 0.34, -0.1), (r + 0.3, 0.05), (r + 0.05, 0.12), (r - 0.1, 0.02), (r - 0.1, -1.6)], m, 'iron_green', 36)
    p.lathe([(r + 0.2, 0.09), (r + 0.12, 0.15), (r, 0.13), (r - 0.05, 0.06)], m, 'brass_brushed', 36)
    p.lathe([(r - 0.1, -1.6), (0, -1.6)], m, 'steel_dark', 36)
    for i in range(24):
        a = i * math.pi / 12
        stud(p, m @ Vector(((r + 0.31) * math.cos(a), (r + 0.31) * math.sin(a), -0.12)), (math.cos(a), math.sin(a), 0), 0.09, 'iron_green')
    # The grille.
    for i in range(6):
        p.box((2 * r - 0.1, 0.07, 0.1), (0, 0, -0.06), 'iron_green', 0.01, m @ turn('Z', i * 30), skip='-x +x')
    for q in (0.8, 1.6):
        p.lathe([(q + 0.035, -0.09), (q + 0.035, 0.0), (q - 0.035, 0.0), (q - 0.035, -0.09)], m, 'iron_green', 32, exact=True)
    # A saddle carries the bend.
    for y in (8.6, 11.1):
        p.tube([Vector((21.4, y, pipe - 5.9)), Vector((26.6, y, pipe - 2.2))], 0.17, 'iron_green', 10)
    p.box((1.0, 3.6, 0.3), (26.4, 9.85, pipe - 2.35), 'iron_green', 0.02)
    p.object()['light'] = 'probe'
    # Lamps in the mouth light the air from below.
    for i in range(4):
        a = i * math.pi / 2 + 0.79
        kit.place('lamp_bulkhead', c + Vector(((r - 0.14) * math.cos(a), (r - 0.14) * math.sin(a), -0.7)), math.degrees(a) + 90, 1.8, lod=2)['light'] = 'probe'


def cliffs():
    """The west side was cut out of the rock. The saw left flat faces, higher up it is as wind made it."""
    names = ('cliff/', 'ledge/rock')
    larger(place.skin('cliff_faces', place.faces(*names), 'rock_cut', (1, 3, 5), lambda at, n: (0, 0.25 if n.z > 0.5 else 0.6 * max(0, 1 - max(at.z - 4.5, 0) / 0.7) if at.z > 4 else 0, 0), texels=6), 2)


def bumps(x, y, seed, sizes):
    """Soft noise from a few waves. It needs no picture and looks the same every time."""
    r = np.random.default_rng(seed)
    out = np.zeros_like(x)
    for size, high in sizes:
        for _ in range(5):
            a, b = r.uniform(0, 2 * math.pi, 2)
            out += np.sin((x * math.cos(a) + y * math.sin(a)) * 2 * math.pi / size / r.uniform(0.7, 1.4) + b) * high / 3
    return out


def surface_of(name, rings, mat, smooth=True, **props):
    """A mesh from rows of points of the same length."""
    n = len(rings[0])
    verts = [tuple(v) for row in rings for v in row]
    faces = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(len(rings) - 1) for j in range(n - 1)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(surface.material(mat))
    me.validate()
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
    surface.colours(me)
    ob = scene.link(bpy.data.objects.new(name, me))
    surface.box_uv(ob)
    for k, v in props.items():
        ob[k] = v
    return ob


def plain_at(x, y):
    """How high the plain lies."""
    r = np.hypot(x, y)
    return PLAIN + bumps(x, y, 3, ((420, 5), (170, 2.8), (88, 1.5), (46, 0.5))) * np.minimum(1, r / 160) - r * 0.004


def desert():
    """The plain, coarser the further away."""
    turns, radii = np.linspace(0, 2 * math.pi, 145), np.array([0, 40, 55, 70, *range(82, 330, 9), 352, 390, 440, 520, 660, 820, 985])
    rows = []
    for r in radii:
        x, y = r * np.cos(turns), r * np.sin(turns)
        rows.append(np.stack([x, y, plain_at(x, y)], 1))
    # Dust, dry river beds and paler flats, tens of metres wide. Near the arena one sees them move past.
    surface.mark(surface_of('desert', [row[::-1] for row in rows], 'sand', texels=0.02), lambda at, n: (0, float(np.clip(0.4 + 0.7 * bumps(np.array([at.x]), np.array([at.y]), 9, ((160, 1.0), (55, 0.9), (24, 0.5)))[0], 0, 1)), 0))


# The outline of everything that was built, from the pier of the great mirror over the north, the west and the south to the end of the Field,
# and back along the drop in the east. The land around it closes against this line.
def _outline():
    back = [arc(46.2, i) for i in range(10, 1, -1)]
    return [(19.6, 28.1), *[(p.x, p.y) for p in back], (-28.6, 28.2), (-35.6, 28.2), (-35.6, -33.1), (24.1, -33.1), (24.1, -23), (22.1, -17), (21.6, -16), (21.6, 21.0)]


def edge_at(turns):
    """The distance of that line from the middle of the map in every direction."""
    line = _outline()
    out = np.full(len(turns), 0.0)
    for (ax, ay), (bx, by) in zip(line, line[1:] + line[:1]):
        dx, dy = bx - ax, by - ay
        c, s = np.cos(turns), np.sin(turns)
        # The ray (c, s) * r meets a + (b - a) * t.
        det = c * -dy + s * dx
        with np.errstate(divide='ignore', invalid='ignore'):
            r, t = (ax * -dy + ay * dx) / det, (c * ay - s * ax) / det
        hit = (np.abs(det) > 1e-9) & (t >= -1e-6) & (t <= 1 + 1e-6) & (r > 0)
        out = np.where(hit, np.maximum(out, r), out)
    return out


def ragged(turns, seed, share):
    """How far the rock stands out, by direction: buttresses and gullies."""
    r = np.random.default_rng(seed)
    return 1 + share * sum(np.sin(k * turns * 6 + r.uniform(0, 6.28)) / k ** 0.6 for k in (1, 2, 3, 5, 8)) / 2.4


def plateau():
    """The land in the north, the west and the south, on which everything stands. At both ends it narrows and falls to the plain, so no place hangs in the air."""
    lo, hi = math.atan2(28.1, 19.6), math.radians(306.0)
    turns = np.linspace(lo, hi, 131)
    inner = edge_at(turns)
    # Wide in the west, a ledge at its two ends. In the north it stays close to the wall for longer: whoever leaps off the yard there falls past it.
    wide = np.clip(np.minimum((turns - lo) / math.radians(42) - 0.1, (hi - turns) / math.radians(48)), 0, 1)
    wide = wide * wide * (3 - 2 * wide)
    c, s = np.cos(turns), np.sin(turns)
    rough = ragged(turns, 8, 0.22)
    # At both ends it closes against the corners of the drop, without a gap between the two rocks.
    shut = np.clip(np.minimum(hi - turns, turns - lo) / math.radians(5), 0, 1)
    rows = []
    for r in (-0.4, 5, 14, 32, 58, 96, 126, 146):
        q = inner + (r if r < 0 else 1.6 * shut + r * wide * (rough if r > 90 else 1))
        x, y = c * q, s * q
        lift = 3.6 + 1.9 * wide + 2.2 * np.sin(turns * 3) * wide
        rows.append(np.column_stack([x, y, lift * (0.35 + 0.65 * wide) + wide * (min(1, max(r, 0) / 30) * (4 + bumps(x, y, 5, ((70, 4), (28, 1.6), (11, 0.6)))) - max(0, r - 90) * 0.12)]))
    top = rows[-1]
    surface_of('plateau', [row[::-1] for row in rows], 'sand', texels=0.2)
    # Its cliff.
    rows = [top]
    for t, out in ((0.02, 0.5), (0.22, 1.4), (0.24, 2.6), (0.5, 4.0), (0.53, 6.5), (0.72, 13), (1.0, 30)):
        q = np.hypot(top[:, 0], top[:, 1]) + out * (0.35 * shut + 0.65 * wide) * ragged(turns, 21, 0.5 if out < 10 else 0.25)
        x, y = c * q, s * q
        rows.append(np.column_stack([x, y, top[:, 2] + (plain_at(x, y) - 1.5 - top[:, 2]) * t]))
    # Its ends turn in behind the rock of the drop, or one sees a black slit where that one steps back.
    tuck = lambda p: [(p[0] * (1 - 0.5 / math.hypot(p[0], p[1])), p[1] * (1 - 0.5 / math.hypot(p[0], p[1])), p[2])]
    rows = [np.vstack([tuck(row[0]), row, tuck(row[-1])]) for row in rows]
    ob = surface_of('plateau_cliff', [row[::-1] for row in rows], 'rock_cut', False, texels=0.3)
    # The picture repeats every 15 metres. It leaves the drop at one end and meets it again at the other, half a metre is the part that turns in.
    line, start = rows[0][:, :2], -way((24.1, -33.1))
    layers(ob, rows, line, start - 0.5, round((start + np.hypot(*np.diff(line, axis=0).T).sum()) / 15) * 15 + 0.5)
    larger(ob, 2.5)
    fissure(np.array([row[-2] for row in rows]), np.array([row[-3] for row in rows]))


def fissure(corner, beside):
    """One of the cracks of the rock runs down where the cliff meets the drop, so the grain changes inside it. The edge beside it is broken and stands out by up to
    a hand's breadth, because whoever falls past sees the cliff begin behind it."""
    z = np.linspace(corner[0, 2] - 0.01, -17.9, 97)
    corner, beside = (np.column_stack([np.interp(-z, -c[:, 2], c[:, k]) for k in (0, 1)]) for c in (corner, beside))
    west = (beside - corner) / np.hypot(*(beside - corner).T)[:, None]
    # Straight bits with a kink between them, as cracks go. It closes to a hair and opens again.
    r = np.random.default_rng(21)
    kinks = np.cumsum(r.uniform(0.25, 1.1, 60)) - 2
    bits = lambda low, high, fine: np.interp(-z, kinks, r.uniform(low, high, 60)) + r.uniform(-fine, fine, len(z))
    edge, off, wide = bits(0.03, 0.12, 0.012), bits(0.03, 0.22, 0.01), bits(0.008, 0.06, 0.005)
    # Metres from the corner, back along the cliff or north along the drop, how far it stands out, dirt and light. The first and the last lie inside the rock.
    across = ((-0.45, -0.05, 0, 1), (-0.12, 0.7 * edge, 0, 1), (0, edge, 0, 0.9), (off - 0.012, edge, 0.3, 0.5), (off, edge - 0.028, 1, 0.03), (off + wide, edge - 0.028, 1, 0.03), (off + wide + 0.012, edge, 0.3, 0.5), (off + wide + 0.1, 0.7 * edge, 0, 1), (0.65, -0.05, 0, 1))
    rows, first = [], np.minimum(1, (z[0] - z) / 0.6)
    for s, out, _, _ in across:
        s, out = (np.broadcast_to(v, len(z))[:, None] for v in (s, -0.05 + (out + 0.05) * first))
        rows.append(np.column_stack([corner + np.where(s < 0, -s * west, s * (-0.1, 1)) + out * np.where(s < 0, west[:, ::-1] * (-1, 1), (1, 0)), z]))
    # A light point every six centimetres. With fewer the dark of the crack spreads half a metre to both sides.
    ob = surface_of('fissure', rows, 'rock_cut', texels=16)
    # Its picture is the one of both walls. The bottom takes its colour from the darkest fissure in that picture.
    uv, marks, start = ob.data.uv_layers['UVMap'].data, surface.colours(ob.data).data, way((24.1, -33.1))
    for i, loop in enumerate(ob.data.loops):
        col, row = divmod(loop.vertex_index, len(z))
        s = np.broadcast_to(across[col][0], len(z))[row]
        uv[i].uv = (5.288 + 0.02 * (col - 4), 5.895 + 0.01 * z[row]) if i // 4 // (len(z) - 1) == 4 else (start + s, z[row])
        marks[i].color = (0, across[col][2], 0, across[col][3])
    larger(ob, 2.5)


def way(p):
    """Where a place lies in the picture of the drop: the metres along its outline, which end with 0 in the north."""
    at = drop()[0]
    step = np.diff(at, axis=0)
    long = np.hypot(*step.T)
    t = np.clip(((np.array(p) - at[:-1]) * step).sum(1) / long ** 2, np.where(np.arange(len(step)), 0, -9), 1)
    i = np.argmin(np.hypot(*(at[:-1] + step * t[:, None] - p).T))
    return t[i] * long[i] - long[i:].sum()


def drop():
    """The outline of the solid rock along the drop, ten centimetres before it, from the end of the Field to the pier of the great mirror."""
    corners = [(20.7, -33.1), (24.1, -33.1), (24.1, -22.9), (22.1, -22.9), (22.1, -16.9), (21.6, -16.9), (21.6, 21.96), (23.72, 25.35), (22.4, 26.12), (20.6, 26.12), (19.6, 28.1)]
    at, out = [], []
    ways = [np.array([by - ay, ax - bx]) / math.hypot(bx - ax, by - ay) for (ax, ay), (bx, by) in zip(corners, corners[1:])]
    for i, ((ax, ay), (bx, by)) in enumerate(zip(corners, corners[1:])):
        n = max(1, round(math.hypot(bx - ax, by - ay) / 1.0))
        for k in range(n + (i == len(ways) - 1)):
            at.append((ax + (bx - ax) * k / n, ay + (by - ay) * k / n))
            # At a corner both walls keep their distance.
            both = ways[i] + ways[i - 1] if k == 0 and i else 2 * ways[i]
            out.append(both * 2 / both.dot(both))
    return np.array(at), np.array(out)


def scarp():
    """The drop in the east. As far as somebody falls, the rock stands where the solid one does and shows its layers a hand's breadth deep. Below that it comes
    forward and ends in rubble."""
    at, out = drop()
    turns = np.arctan2(at[:, 1], at[:, 0])
    away, rough, fine = at / np.hypot(at[:, 0], at[:, 1])[:, None], ragged(turns, 4, 0.5), ragged(turns * 3, 6, 0.6)
    rows = []

    def row(z, far, wave=0.0):
        # Close to the wall straight away from it, farther out away from the middle of the map.
        far = np.broadcast_to(far, len(at))
        t = np.clip((far - 0.3) / 2, 0, 1)[:, None]
        rows.append(np.column_stack([at + (out * (1 - t) + away * t) * far[:, None], z + wave * (rough - 1)]))

    # Two centimetres before the cut, so that the picture runs on through the recesses. They run out towards the cliff in the south.
    back, still = -0.08, np.clip(np.hypot(*(at - (24.1, -33.1)).T) / 3, 0, 1)
    # The rows begin in sight. A face behind the cut would share a patch of the light map with the first step, and a patch with hidden light points comes out black.
    row(-6.4, back)
    for i, (top, low) in enumerate(((-6.6, -9.4), (-10.0, -13.1), (-13.6, -17.2))):
        stands = back + (np.clip(0.34 * (ragged(turns, 40 + i, 1.1) - 0.75), back, 0.17) - back) * still
        row(top, back)
        # Steep enough that these faces share their patch of the light map with the wall. In small patches of their own some light points miss the sky.
        row(top - 0.4, stands, 0.1)
        row(low, np.clip(stands + 0.05 * still, back, 0.17), 0.1)
        row(low - 0.35, back)
    for z, far in ((-18.0, 0.17), (-18.6, 1.3), (-20.5, 2.2), (-23, 4.2), (-23.6, 5.6), (-28, 9.0), (-36.5, 22)):
        row(z, far * (rough + 0.25 * (fine - 1)) if far > 1 else far, 0.5 if far > 1 else 0.0)
    ob = surface_of('scarp', [line[::-1] for line in rows], 'rock_cut', False, texels=1.0)
    layers(ob, rows, at)
    larger(ob, 2.5)
    # The upper part is the cut itself. Below that the rock from above hides it.
    larger(place.skin('scarp_cut', [(s_, n, q) for s_, n, q in place.faces('yard/east', 'field/east$', keep=lambda s_, n, at: abs(n.z) < 0.5 and (n.x > 0.3 or n.y < -0.9)) if s_.name == 'yard/east' or min(v.z for v in q) < -5], lambda s_, n, at: 'rock_cut' if at.z > -7.2 else None, (-7.2, -4), lambda at, n: (0, 0.2 * max(0, 1 + at.z / 1.5) if at.z < 0.2 else 0, 0), lambda at, n, s_: (way((at + n * 0.1)[:2]), at.z), texels=2), 2.5)


def rock(name, at, size, high, seed, sides=56, foot=1.35, mat='rock_strata', texels=0.2, times=1.0):
    """A block of layered rock: rubble slopes up to a third, above it a cliff with buttresses, one ledge and a flat top. `times` stretches its picture."""
    r = random.Random(seed)
    waves = [(k, r.uniform(0, 6.28), r.uniform(0.6, 1.2)) for k in (1, 2, 3, 5, 8, 13)]
    ragged = [r.uniform(-1, 1) for _ in range(sides)]
    rows = []
    # Height, width, and how strongly the buttresses show at this height.
    for t, w, deep in ((0, foot, 0.3), (0.16, foot * 0.86 + 0.14, 0.5), (0.34, 1.10, 0.8), (0.36, 1.05, 1.0), (0.62, 1.0, 1.0), (0.64, 0.95, 0.9), (0.97, 0.90, 0.8), (1.0, 0.86, 0.7), (1.015, 0.5, 0.2), (1.02, 0, 0)):
        row = []
        for i in range(sides + 1):
            a = 2 * math.pi * i / sides
            out = 1 + sum(0.16 / k ** 0.75 * s * math.sin(k * a + b) for k, b, s in waves) * (0.4 + 0.6 * deep) + ragged[i % sides] * 0.035 * deep
            row.append(Vector((at[0] + size[0] * w * out * math.cos(a), at[1] + size[1] * w * out * math.sin(a), at[2] + high * (t + (0.015 * math.sin(3 * a + seed) + 0.01 * ragged[i % sides] if 0 < w else 0)))))
        rows.append(row)
    rows = np.array(rows)[::-1]
    ob = surface_of(name, [row[::-1] for row in rows], mat, False, texels=texels)
    # The picture is six metres wide and closes behind the rock.
    line, wide = rows[6][:, :2], 6 * times
    layers(ob, rows, line, 0, max(1, round(np.hypot(*np.diff(line, axis=0).T).sum() / wide)) * wide, 0.8)
    larger(ob, times)
    return ob


def mesas():
    """Table mountains, each paler than the one before it. The haze of the engine ends at a thousand metres, so all of it is nearer and as much smaller."""
    # Bearing from the middle of the map (0 east, 90 north), distance, half length, half depth, height.
    for i, (a, r, w, d, h) in enumerate(((16, 430, 84, 46, 62), (33, 720, 160, 60, 96), (-3, 800, 120, 70, 84), (56, 600, 64, 48, 90), (72, 860, 190, 72, 104), (-24, 620, 126, 58, 76),
                                         (-47, 830, 180, 70, 92), (-70, 480, 58, 38, 58), (-95, 850, 200, 80, 96), (-119, 560, 70, 45, 68), (100, 800, 140, 70, 98), (130, 700, 124, 76, 86), (170, 840, 180, 76, 100))):
        t = math.radians(a)
        rock(f'mesa_{i}', (r * math.cos(t), r * math.sin(t), PLAIN - r * 0.004 - 4), (w, d), h, 11 + i, 88, 1.75, texels=0.02, times=9)
    # Low hills close the plain above the eye of everybody up here, so the ground never ends in a line.
    r, turns = random.Random(3), np.linspace(0, 2 * math.pi, 241)
    waves = [(k, r.uniform(0, 6.28), r.uniform(0.6, 1.2) / k ** 0.6) for k in (3, 5, 9, 14, 23, 41)]
    high = 78 + 13 * sum(s * np.sin(k * turns + b) for k, b, s in waves)
    rows = [np.stack([q * np.cos(turns), q * np.sin(turns), PLAIN - 5 + high * t], 1) for q, t in ((880, 0.0), (915, 0.55), (945, 0.92), (975, 1.0))]
    larger(surface_of('hills', [row[::-1] for row in rows], 'rock_strata', texels=0.01), 9)


def layers(ob, rows, line, first=0.0, last=None, flat=1.0):
    """The layers of the picture run on along a wall of rock and down over its steps. A picture that follows every face by itself breaks into blocks there.
    They lie at the same height in every wall. `first` and `last` are the metres of the picture at both ends, so that a wall can take over where another one stops. Faces that look up by more than `flat` keep what they have."""
    grid = np.array(rows)[:, ::-1]
    along = np.append(0, np.cumsum(np.hypot(*np.diff(line[::-1], axis=0).T)))
    if last is not None:
        along = first + along * (last - first) / along[-1]
    step = np.diff(grid, axis=0)
    down = np.cumsum(np.vstack([-grid[:1, :, 2], np.maximum(np.abs(step[:, :, 2]), 0.7 * np.linalg.norm(step, axis=2))]), axis=0)
    place_ = np.dstack([np.broadcast_to(-along, down.shape), -down]).reshape(-1, 2)
    me, uv = ob.data, ob.data.uv_layers['UVMap'].data
    corner, own, up, sides = np.empty(len(me.loops), np.int32), np.empty(len(me.loops) * 2, np.float32), np.empty(len(me.polygons) * 3, np.float32), np.empty(len(me.polygons), np.int32)
    me.loops.foreach_get('vertex_index', corner)
    uv.foreach_get('uv', own)
    me.polygons.foreach_get('normal', up)
    me.polygons.foreach_get('loop_total', sides)
    lies = np.repeat(up[2::3] > flat, sides)[:, None]
    uv.foreach_set('uv', np.where(lies, own.reshape(-1, 2), place_[corner]).astype(np.float32).ravel())


def larger(ob, times):
    """Stretches the picture of a surface, so its layers still show from half a kilometre away."""
    uv = ob.data.uv_layers['UVMap'].data
    values = np.empty(len(uv) * 2, np.float32)
    uv.foreach_get('uv', values)
    uv.foreach_set('uv', values / times)


def rocks():
    """Rock that stands on the plateau behind the cut faces."""
    for i, (x, y, z, w, d, h) in enumerate(((-42, 33, 4, 8, 11, 17), (-47, 8, 3, 9, 10, 11), (-52, 20, 5, 14, 16, 21), (-41, -14, 3, 6, 8, 8), (-60, -20, 3, 16, 15, 15), (-70, 50, 4, 22, 20, 30), (-38, 47, 4, 9, 9, 22))):
        rock(f'rock_{i}', (x, y, z), (w, d), h, 40 + i, 34, 1.3, texels=0.7)


def field():
    """Hundreds of small mirrors stand on the plain in the east and south and look to the tower. Each has a post, a round footing and the shadow of the low sun."""
    def make(p):
        lean = Matrix.Translation((0, 0, 2.7)) @ turn('X', 28)
        p.box((3.4, 0.14, 2.4), (0, 0, 0), 'iron_green', 0, lean)
        for x in (-0.83, 0.83):
            p.box((1.56, 0.04, 2.2), (x, -0.07, 0), 'mirror_far', 0, lean, skip='+y -x +x -z +z')
        p.box((0.3, 0.3, 3.2), (0, 0.12, 1.1), 'iron_green', 0, skip='-z +z +y')
        p.lathe([(1.5, -0.6), (1.4, 0.16), (0, 0.16)], None, 'limestone', 7, exact=True)
    def far_(p):
        lean = Matrix.Translation((0, 0, 2.7)) @ turn('X', 28)
        p.box((3.4, 0.14, 2.4), (0, 0, 0), 'iron_green', 0, lean, skip='-z')
        p.box((3.1, 0.04, 2.2), (0, -0.07, 0), 'mirror_far', 0, lean, skip='+y -x +x -z +z')
        p.box((0.3, 0.3, 3.2), (0, 0.12, 1.1), 'iron_green', 0, skip='-z +z +y')
    put, distant = share('small_heliostat', make, 2), share('small_heliostat_far', far_, 2)
    r = random.Random(5)
    away = Vector((math.sin(math.radians(235)), math.cos(math.radians(235)), 0)) * -1
    shade = []
    for ring in range(13):
        radius = 95 + ring * 17 + max(0, ring - 7) * 4
        n = int(radius * 1.9 / 7)
        for k in range(n):
            a = math.radians(-105 + 150 * (k + 0.5 * (ring % 2)) / n)
            x, y = radius * math.cos(a), radius * math.sin(a)
            z = float(plain_at(np.array([x]), np.array([y]))[0])
            aim = math.degrees(math.atan2(-y, -x)) + 90 + r.uniform(-4, 4)
            (put if ring < 5 else distant)(Matrix.Translation((x, y, z)) @ turn('Z', aim) @ turn('X', r.uniform(-2, 2)), light='probe')
            wide = (turn('Z', aim) @ Vector((1.7, 0, 0)))
            quad = []
            for e, high in ((-1, 1.6), (1, 1.6), (1, 3.7), (-1, 3.7)):
                q = Vector((x, y, 0)) + wide * e + away * (high / math.tan(math.radians(21)))
                quad.append(Vector((q.x, q.y, float(plain_at(np.array([q.x]), np.array([q.y]))[0]) + 0.12)))
            shade.append(quad if area(quad).z > 0 else quad[::-1])
    sheet('field_shade', shade, 'mirror_shade')['light'] = 'probe'
    tracks()


def tracks():
    """Wheels have cut ruts between the rows, and one road leads out to them from the foot of the rock."""
    lines = [[(math.radians(a), 95 + (ring + 0.5) * 17 + 1.2 * math.sin(a / 9 + ring)) for a in np.arange(-104, 45, 2.5)] for ring in (0, 1, 3, 5)]
    lines.append([(math.radians(-14 + 7 * math.sin(r / 46)), r) for r in np.arange(52, 330, 7)])
    lines.append([(math.radians(-62 + 5 * math.sin(r / 38 + 1)), r) for r in np.arange(60, 300, 7)])
    quads = []
    for line in lines:
        points = [Vector((r * math.cos(a), r * math.sin(a), 0)) for a, r in line]
        for side_ in (-0.95, 0.95):
            rows = []
            for i, p in enumerate(points):
                d = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
                across = Vector((-d.y, d.x, 0))
                rows.append([p + across * (side_ + e) for e in (0.34, -0.34)])
            for a, b in zip(rows, rows[1:]):
                q = [a[1], b[1], b[0], a[0]]
                q = [Vector((v.x, v.y, float(plain_at(np.array([v.x]), np.array([v.y]))[0]) + 0.1)) for v in q]
                quads.append(q if area(q).z > 0 else q[::-1])
    sheet('field_tracks', quads, 'rut')['light'] = 'probe'
