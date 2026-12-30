"""What lies around the arena: natural rock behind the cut faces, the desert below, and quiet table mountains on the horizon."""
import numpy as np
from works import *

PLAIN = -34.0


def build():
    cliffs()
    desert()
    mesas()
    rocks()
    field()


def cliffs():
    """The west side was cut out of the rock. The saw left flat faces, higher up it is as wind made it."""
    names = ('cliff/', 'ledge/rock')
    place.skin('cliff_faces', place.faces(*names), 'rock_strata', (1, 3, 5), lambda at, n: (0, 0.25 if n.z > 0.5 else 0.6 * max(0, 1 - max(at.z - 4.5, 0) / 0.7) if at.z > 4 else 0, 0), texels=6)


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


def desert():
    """The plain, coarser the further away. In the west and the north the plateau goes on, so nobody looks under it."""
    turns, radii = np.linspace(0, 2 * math.pi, 145), np.array([0, 40, 55, 72, 92, 115, 142, 175, 215, 265, 330, 410, 520, 660, 820, 985])
    rows = []
    for r in radii:
        x, y = r * np.cos(turns), r * np.sin(turns)
        z = PLAIN + bumps(x, y, 3, ((420, 5), (170, 2.4), (60, 0.9))) * min(1, r / 160) - r * 0.004
        rows.append(np.stack([x, y, z], 1))
    # Dust, dry river beds and paler flats, tens of metres wide. Near the arena one sees them move past.
    surface.mark(surface_of('desert', [row[::-1] for row in rows], 'sand', texels=0.02), lambda at, n: (0, float(np.clip(0.35 + 0.5 * bumps(np.array([at.x]), np.array([at.y]), 9, ((160, 1.0), (60, 0.7)))[0], 0, 0.9)), 0))
    # The top of the plateau in the west and north, a little lower than its cut edge.
    turns = np.linspace(math.radians(62), math.radians(262), 61)
    rows = []
    for k, r in enumerate((0, 6, 16, 34, 62, 100, 130, 150)):
        row = []
        for t in turns:
            c, s = math.cos(t), math.sin(t)
            # The inner edge follows the cut faces: x = -35.4 in the west, the back of the great mirror in the north.
            inner = min(35.4 / max(-c, 1e-3), 46.0 / max(s, 1e-3) if s > 0 else 1e9, 60 if s > 0 else 1e9, 46.0 / max(-s, 1e-3) if s < 0 else 1e9)
            row.append((c * (inner + r), s * (inner + r)))
        row = np.array(row)
        lift = np.array([5.5 + 2.5 * math.sin(t * 3) for t in turns])
        z = lift + min(1, r / 30) * (4 + bumps(row[:, 0], row[:, 1], 5, ((70, 4), (28, 1.6), (11, 0.6)))) - max(0, r - 90) * 0.75
        rows.append(np.column_stack([row, z]))
    surface_of('plateau', [row[::-1] for row in rows], 'sand', texels=0.2)


def rock(name, at, size, high, seed, sides=56, foot=1.35, mat='rock_strata', texels=0.2):
    """A block of layered rock: rubble slopes up to a third, above it a cliff with buttresses, one ledge and a flat top."""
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
    return surface_of(name, rows, mat, False, texels=texels)


def mesas():
    """Table mountains, each paler than the one before it. The haze of the engine ends at a thousand metres, so all of it is nearer and as much smaller."""
    # Bearing from the middle of the map (0 east, 90 north), distance, half length, half depth, height.
    for i, (a, r, w, d, h) in enumerate(((16, 430, 84, 46, 62), (33, 720, 160, 60, 96), (-3, 800, 120, 70, 84), (56, 600, 64, 48, 90), (72, 860, 190, 72, 104), (-24, 620, 126, 58, 76),
                                         (-47, 830, 180, 70, 92), (-70, 480, 58, 38, 58), (-95, 850, 200, 80, 96), (-119, 560, 70, 45, 68), (100, 800, 140, 70, 98), (130, 700, 124, 76, 86), (170, 840, 180, 76, 100))):
        t = math.radians(a)
        far = rock(f'mesa_{i}', (r * math.cos(t), r * math.sin(t), PLAIN - r * 0.004 - 4), (w, d), h, 11 + i, 88, 1.75, texels=0.02)
        larger(far, 9)
    # Low hills close the plain above the eye of everybody up here, so the ground never ends in a line.
    r, turns = random.Random(3), np.linspace(0, 2 * math.pi, 241)
    waves = [(k, r.uniform(0, 6.28), r.uniform(0.6, 1.2) / k ** 0.6) for k in (3, 5, 9, 14, 23, 41)]
    high = 78 + 13 * sum(s * np.sin(k * turns + b) for k, b, s in waves)
    rows = [np.stack([q * np.cos(turns), q * np.sin(turns), PLAIN - 5 + high * t], 1) for q, t in ((880, 0.0), (915, 0.55), (945, 0.92), (975, 1.0))]
    larger(surface_of('hills', [row[::-1] for row in rows], 'rock_strata', texels=0.01), 9)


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
    """Hundreds of small mirrors stand on the plain in the east and south and look to the tower."""
    def make(p):
        p.box((3.2, 0.12, 2.2), (0, 0, 2.6), 'mirror_far', 0)
        p.box((0.25, 0.25, 2.6), (0, 0.15, 1.3), 'iron_green', 0, skip='-z +z')
    plain('mirror_far', '#9fb4c4', 0.25, 0.8)
    put = share('small_heliostat', make, 2)
    r = random.Random(5)
    for ring in range(9):
        radius = 95 + ring * 17
        n = int(radius * 1.9 / 7)
        for k in range(n):
            a = math.radians(-105 + 150 * (k + 0.5 * (ring % 2)) / n)
            x, y = radius * math.cos(a), radius * math.sin(a)
            aim = math.degrees(math.atan2(-y, -x)) + 90 + r.uniform(-4, 4)
            put(Matrix.Translation((x, y, PLAIN + 0.2)) @ turn('Z', aim) @ turn('X', 28 + r.uniform(-3, 3)), light='probe')
