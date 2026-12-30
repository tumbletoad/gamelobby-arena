"""What all recipes of Sluice share: the level, its two halves, shells around the collision, paving, paint and age.

Everything is written once in the coordinates of a half: x metres from the middle of the map towards the own base,
y metres to the right for somebody who stands there and faces the hall, z up. Tide's half has these axes in Blender.
Ember's half is the same after half a turn."""
import json
import math
import os
import random
import bpy
import numpy as np
from mathutils import Matrix, Vector, geometry
from lib import kit, scene, surface
from lib import mesh
from lib.mesh import X, Y, Z, circle, facing, move, rect, turn

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, '..', 'generated', 'level.json'), encoding='utf8') as f:
    LEVEL = json.load(f)
# The heights of plan.ts.
DEEP, HIGH, RED, SEA = -4.1, 4.5, -0.2, -2.0
SKIN = 0.004                                                            # decals float this far above what they mark
rng = random.Random(7)


class Part(mesh.Part):
    """The parts of a map stand in it by the hundred, so small fasteners have fewer edges than those of the kit. Large ones keep theirs."""

    def bolt(self, at, normal, d=0.02, mat='steel_dark', washer=True, spin=None):
        if d >= 0.045 or self.lod:
            return super().bolt(at, normal, d, mat, washer, spin)
        m, s, k = facing(at, normal) @ turn('Z', self.rng.random() * 60 if spin is None else spin), d * 0.87, d * 0.64
        if washer:
            self.lathe([(d * 1.08, 0), (d * 1.0, d * 0.16), (s * 0.8, d * 0.16)], m, mat, 9, exact=True)
        return self.lathe([(s, 0), (s * 0.93, k), (0, k)], m, mat, 6, exact=True)

    def rivet(self, at, normal, d=0.03, mat='iron_green'):
        r = d / 2
        if d >= 0.06 or self.lod:
            return super().rivet(at, normal, d, mat)
        # A finger wide: smooth normals round it off, from half a metre on nobody sees that it is a cone.
        return self.lathe([(r, 0), (0, r * 0.74)] if d < 0.045 else [(r, 0), (r * 0.68, r * 0.52), (0, r * 0.74)], facing(at, normal), mat, 6, exact=True)

    def paver(self, size, at, mat, bevel, sides=()):
        """A slab of a floor: its top, the chamfers around it and only those sides that somebody can see."""
        m, h, c = self.frame @ Matrix.Translation(at), [v / 2 for v in size], bevel
        ou, ov = self._origin(mat)
        slot, worn, ring = self._slot(mat), self._wear(c), ((-1, -1), (1, -1), (1, 1), (-1, 1))
        rows = [[Vector((x * (h[0] - q), y * (h[1] - q), z)) for x, y in ring] for q, z in ((c, h[2]), (0, h[2] - c), (0, -h[2]))]
        made = [[self.bm.verts.new(m @ v) for v in row] for row in rows]
        self._face(made[0], [(v.x + ou, v.y + ov) for v in rows[0]], slot)
        for i, side in enumerate(('-y', '+x', '+y', '-x')):
            j = (i + 1) % 4
            q = ((1, i), (1, j), (0, j), (0, i))
            self._face([made[a][b] for a, b in q], [(rows[a][b].x + ou, rows[a][b].y + ov) for a, b in q], slot, edge=worn)
            if side in sides:
                q = ((2, i), (2, j), (1, j), (1, i))
                self._face([made[a][b] for a, b in q], [(rows[a][b][i % 2] + ou, rows[a][b].z + ov) for a, b in q], slot)
        return self


class Half:
    def __init__(self, team):
        self.team, self.name = team, ('ember', 'tide')[team]
        self.m = Matrix.Rotation(math.pi, 4, 'Z') if team == 0 else Matrix.Identity(4)
        self.ember = team == 0

    def part(self, name, lod=0):
        p = Part(f'{self.name}_{name}', lod)
        p.frame = self.m
        return p

    def put(self, name, at, turn=0, **more):
        """A part of the kit. It faces +y at turn 0."""
        return kit.place(name, self.m @ Vector(at), turn + (180 if self.ember else 0), **more)

    def at(self, x, y, z):
        return self.m @ Vector((x, y, z))

    def back(self, v):
        """From the map to this half."""
        return self.m.inverted() @ Vector(v)


HALVES = (Half(0), Half(1))


def share(name, make, lod=0):
    """One mesh for things that stand in several places. Returns a function that places it by a matrix."""
    me = bpy.data.meshes.get(name)
    if me is None:
        p = Part(name, lod)
        make(p)
        ob = p.object()
        me = ob.data
        bpy.data.objects.remove(ob)
        me.name = name
        me.use_fake_user = True

    def place(m, **props):
        ob = bpy.data.objects.new(name, me)
        ob['part'] = name
        for k, v in props.items():
            ob[k] = v
        scene.link(ob)
        ob.matrix_world = m
        return ob
    return place


def plate_girder(p, length, height, paint='iron_green'):
    """The riveted girder of the kit for long runs: the same section, made of what one sees of it. Three hundred metres of it run through the hall."""
    kept, p.lod = p.lod, 1
    middle = -height / 2
    p.box((length, 0.014, height - 0.04), (0, 0, middle), paint, 0, skip='-x +x +z -z')
    for s in (-1, 1):
        p.box((length, 0.26, 0.022), (0, 0, middle + s * (height / 2 - 0.011)), paint, 0.003)
        for y in (-1, 1):
            p.box((length, 0.013, 0.09), (0, y * 0.0125, middle + s * (height / 2 - 0.067)), paint, 0, skip='-x +x')
    n = round(length / 0.36)
    for i in range(n):
        x = -length / 2 + length / n * (i + 0.5)
        for y in (-1, 1):
            for z in (-0.072, 0.072 - height):
                p.rivet((x, y * 0.019, z), (0, y, 0), 0.038, paint)
    n = round(length)
    for i in range(n + 1):
        x = max(-length / 2 + 0.02, min(length / 2 - 0.02, -length / 2 + length / n * i))
        for y in (-1, 1):
            p.box((0.014, 0.10, height - 0.044), (x, y * 0.063, middle), paint, 0, skip='-z +z')
    # Plates close its ends, which show where a gallery turns.
    for s in (-1, 1):
        p.box((0.012, 0.24, height - 0.044), (s * (length / 2 - 0.007), 0, -height / 2), paint, 0.002, skip='-z +z')
    p.lod = kept


# The collision as clean walls

def lining(q, across, a, b, z0, z1, w0, w1, sill=False):
    """An opening from a to b in a wall between w0 and w1 is lined with iron, thin enough for the way through to stay as it is. across puts the wall on x, otherwise on y."""
    put = (lambda size, at, **k: q.box((size[1], size[0], size[2]), (at[1], at[0], at[2]), 'iron_green', 0.006, **k)) if across else (lambda size, at, **k: q.box(size, at, 'iron_green', 0.006, **k))
    deep, mid, t = w1 - w0 + 0.02, (w0 + w1) / 2, 0.024
    for s, y in ((1, a), (-1, b)):
        put((t, deep, z1 - z0), (y + s * t / 2, mid, (z0 + z1) / 2))
        for w in (w0 + 0.12, w1 - 0.12):
            for i in range(round((z1 - z0) / 0.45)):
                at = (y + s * t, w, z0 + 0.22 + 0.45 * i)
                q.rivet((at[1], at[0], at[2]) if across else at, (0, s, 0) if across else (s, 0, 0), 0.044)
    put((b - a, deep, t), ((a + b) / 2, mid, z1 - t / 2))
    if sill:
        put((b - a, deep, 0.018), ((a + b) / 2, mid, z0 + 0.009))


def surround(q, across, a, b, z0, z1, faces, w=0.24, sill=False, wide=None):
    """Cast stone around an opening, three centimetres proud of the wall. faces are the planes of the wall and where each looks: ((15, 1), (14, -1)).
    Its foot stands on a block and its head has a keystone, so that the hole reads as built and not as cut out. wide = (left, right) where a corner leaves less room."""
    l, r = wide or (w, w)
    for at, look in faces:
        def put(y0, y1, za, zb, t, bevel=0.012):
            size, mid = (y1 - y0, t, zb - za), ((y0 + y1) / 2, at + look * t / 2, (za + zb) / 2)
            q.box((size[1], size[0], size[2]) if across else size, (mid[1], mid[0], mid[2]) if across else mid, 'concrete_precast', bevel)
        foot = 0.42 if z0 < 0.1 else 0.0
        for y0, y1 in ((a - l, a), (b, b + r)):
            put(y0, y1, z0 + foot, z1, 0.024)
            if foot:
                put(y0 - (0.02 if y0 < a and l >= w else 0), y1 + (0.02 if y1 > b and r >= w else 0), z0, z0 + foot, 0.03, 0.016)
        put(a - l, b + r, z1, z1 + w, 0.024)
        mid = (a + b) / 2
        put(mid - 0.17, mid + 0.17, z1, z1 + w + 0.05, 0.03, 0.016)
        if sill:
            put(a - l - 0.03, b + r + 0.03, z0 - 0.14, z0, 0.03, 0.014)


def _box(s):
    """Lower and upper corner in Blender axes, or None for anything that is not a box along the axes."""
    p = s['planes']
    if s['faces'] != 6 or any(sorted(abs(v) for v in p[i:i + 3])[:2] != [0, 0] for i in range(0, 24, 4)):
        return None
    (x0, y0, z0), (x1, y1, z1) = s['min'], s['max']
    return (x0, -z1, y0), (x1, -z0, y1)


SOLIDS = [(s['name'], s['surface'], _box(s)) for s in LEVEL['solids'] if s['blocks'] != 1]
WALLS = [(n, b) for n, kind, b in SOLIDS if b and kind not in ('glass', 'grate')]


def boxes(*starts):
    """Boxes of the level whose name begins like this, without the name of the team."""
    out = []
    for name, _, box in SOLIDS:
        short = name.split('/', 1)[1] if name.split('/', 1)[0] in ('ember', 'tide') else name
        if box and any(short.startswith(s) for s in starts):
            out.append((name, box))
    return out


def shell(name, solids, mat, cuts=(), see=None, step=0.0, thin=(), **props):
    """The visible faces of these boxes. Where another solid touches, nothing is made.
    mat(n, at) names the surface or None. cuts are heights at which walls change. step limits the size of floor cells.
    thin names boxes that are thinner to the eye than in the rules, so they hide nothing."""
    verts, faces, mats, slots = [], [], [], {}
    others = [b for n, b in WALLS if not any(t in n for t in thin)]
    for _, (lo, hi) in solids:
        for axis in range(3):
            a, b = [i for i in range(3) if i != axis]
            for sign in (-1, 1):
                c = (hi if sign > 0 else lo)[axis]
                n = Vector([sign if i == axis else 0 for i in range(3)])
                hidden = []
                for olo, ohi in others:
                    if olo == lo and ohi == hi:
                        continue
                    beyond = ohi[axis] > c + 1e-4 and olo[axis] <= c + 1e-4 if sign > 0 else olo[axis] < c - 1e-4 and ohi[axis] >= c - 1e-4
                    if beyond and olo[a] < hi[a] - 1e-4 and ohi[a] > lo[a] + 1e-4 and olo[b] < hi[b] - 1e-4 and ohi[b] > lo[b] + 1e-4:
                        hidden.append((olo[a], ohi[a], olo[b], ohi[b]))
                lines = []
                for i, k in ((a, 0), (b, 2)):
                    marks = {lo[i], hi[i], *(v for h in hidden for v in h[k:k + 2] if lo[i] < v < hi[i])}
                    if i == 2:
                        marks |= {v for v in cuts if lo[2] < v < hi[2]}
                    elif step:
                        first = math.ceil(lo[i] / step + 1e-6)
                        marks |= {v for v in (j * step for j in range(first, math.ceil(hi[i] / step))) if lo[i] < v < hi[i]}
                    row = sorted(marks)
                    lines.append([row[0], *(q for p, q in zip(row, row[1:]) if q - p > 1e-4)])
                grid = {}
                for i0, i1 in zip(lines[0], lines[0][1:]):
                    for j0, j1 in zip(lines[1], lines[1][1:]):
                        u, v = (i0 + i1) / 2, (j0 + j1) / 2
                        if any(h[0] < u < h[1] and h[2] < v < h[3] for h in hidden):
                            continue
                        at = Vector((0, 0, 0)); at[axis], at[a], at[b] = c, u, v
                        surf = mat(n, at)
                        if surf is None:
                            continue
                        quad = []
                        for p, q in ((i0, j0), (i1, j0), (i1, j1), (i0, j1)):
                            if (p, q) not in grid:
                                w = [0, 0, 0]; w[axis], w[a], w[b] = c, p, q
                                grid[p, q] = len(verts)
                                verts.append(w)
                            quad.append(grid[p, q])
                        if (sign > 0) == (axis == 1):
                            quad.reverse()
                        faces.append(quad)
                        mats.append(slots.setdefault(surf, len(slots)))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    for m in slots:
        me.materials.append(surface.material(m))
    me.polygons.foreach_set('material_index', mats)
    surface.colours(me)
    ob = scene.link(bpy.data.objects.new(name, me))
    surface.box_uv(ob)
    if see:
        surface.mark(ob, see)
    for k, v in props.items():
        ob[k] = v
    return ob


def sheet(name, quads, mat, uv=None, m=None, **props):
    """Loose flat quads with one surface, for glass, gratings and paint. Texture coordinates in metres unless given."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([p for q in quads for p in q], [], [tuple(range(4 * i, 4 * i + 4)) for i in range(len(quads))])
    me.materials.append(surface.material(mat))
    surface.colours(me)
    ob = scene.link(bpy.data.objects.new(name, me))
    if m is not None:
        ob.matrix_world = m
        bpy.context.view_layer.update()
    if uv is None:
        surface.box_uv(ob)
    else:
        layer = me.uv_layers.new(name='UVMap')
        layer.data.foreach_set('uv', [v for q in uv for c in q for v in c])
    for k, v in props.items():
        ob[k] = v
    return ob


def paving(p, area, size, top, holes=(), mat='concrete_precast', thick=0.06, bond=False, bevel=0.011):
    """Slabs on x, y = (x0, y0, x1, y1), cut around the holes. Their bevels cross in the joint, and at the border and the holes they run on below the walls, so nobody sees through the floor."""
    x0, y0, x1, y1 = area
    # Where two kinds of stone meet, their borders overlap. One lies a little lower, so they never claim the same pixels.
    low = {'limestone': 0.0016, 'tile_sea': 0.0032}.get(mat, 0)
    row, y = 0, y0
    while y < y1 - 1e-6:
        x = x0 - (size[0] / 2 if bond and row % 2 else 0)
        while x < x1 - 1e-6:
            pieces = [(max(x, x0), y, min(x + size[0], x1), min(y + size[1], y1))]
            for h in holes:
                pieces = [q for r in pieces for q in _minus(r, h)]
            for a, b, c, d in pieces:
                if min(c - a, d - b) > 0.05:
                    ends = [any(abs(v - e) < 1e-6 for e in (edge, *[h[k] for h in holes])) for v, edge, k in ((a, x0, 2), (b, y0, 3), (c, x1, 0), (d, y1, 1))]
                    a, b, c, d = (v + out * (0.012 if end else 0.0015) for v, out, end in zip((a, b, c, d), (-1, -1, 1, 1), ends))
                    p.paver((c - a, d - b, thick), ((a + c) / 2, (b + d) / 2, top - low - thick / 2 - rng.uniform(0, 0.001)), mat, bevel, [s for s, end in zip(('-x', '-y', '+x', '+y'), ends) if end])
            x += size[0]
        y += size[1]
        row += 1


def _minus(r, h):
    a, b, c, d = r
    e, f, g, i = max(a, h[0]), max(b, h[1]), min(c, h[2]), min(d, h[3])
    if e >= g - 1e-6 or f >= i - 1e-6:
        return [r]
    out = [(a, b, e, d), (g, b, c, d), (e, b, g, f), (e, i, g, d)]
    return [q for q in out if q[2] - q[0] > 1e-6 and q[3] - q[1] > 1e-6]


def tones(ob, near=None, spread=0.42):
    """No two slabs have the same colour. near(at) adds (dirt, water) by place, and a third number for how clean feet keep it."""
    me, m = ob.data, ob.matrix_world
    seen = {}
    # Slabs are separate islands. Their middle names them.
    parent = list(range(len(me.vertices)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for poly in me.polygons:
        r = root(poly.vertices[0])
        for v in poly.vertices[1:]:
            parent[root(v)] = r
    layer = surface.colours(me)
    for poly in me.polygons:
        t = seen.setdefault(root(poly.vertices[0]), rng.uniform(0, spread))
        for li in poly.loop_indices:
            dirt, wet, *walked = near(m @ me.vertices[me.loops[li].vertex_index].co) if near else (0, 0)
            old = layer.data[li].color
            layer.data[li].color = (old[0], max(old[1], t * (1 - 0.7 * sum(walked)), min(dirt, 1)), max(0, min(1, wet)), old[3])
    return ob


def grime(low, high, foot=0.72, head=0.5, wet=None):
    """Marks of a wall: splash and dust at its foot, damp dirt below its top. wet = (bottom, top) of a tide mark."""
    def see(at, n):
        if abs(n.z) > 0.5:
            return 0, 0.12, 0
        dirt = max(foot * (1 - (at.z - low) / 0.55), head * (1 - (high - at.z) / 0.9))
        water = 0
        if wet:
            water = max(0, min(1, (wet[1] - at.z) / max(wet[1] - wet[0], 0.01))) * 0.4
        return 0, max(0, dirt), water
    return see


# Age and paint

def decal(name, cell, m, size, tag='decal'):
    """A picture of a decal sheet on the plane of m: x right, y up, z out of the wall. cell is (left, bottom, right, top)."""
    spec = surface.index().get(name, {})
    # The shared tools turn metres into a share of the picture, but do not know the paint of this map.
    w, h = (1, 1) if name in PAINTS else spec.get('size', (spec.get('tile', 2),) * 2)
    a, b = size[0] / 2, size[1] / 2
    l, d, r, t = cell
    return sheet(tag, [[(-a, -b, SKIN), (a, -b, SKIN), (a, b, SKIN), (-a, b, SKIN)]], name, [[(l * w, d * h), (r * w, d * h), (r * w, t * h), (l * w, t * h)]], m)


def on_wall(half, at, normal, spin=0.0):
    """A frame on a wall for `decal`."""
    m = facing(at, normal)
    return half.m @ m @ turn('Z', spin)


def rust(half, at, normal, big=1.0):
    c, r = rng.randrange(4), rng.randrange(2)
    decal('decal_rust', (c / 4, r / 2, (c + 1) / 4, (r + 1) / 2), on_wall(half, Vector(at) - Z * 0.48 * big, normal), (0.5 * big, big), 'rust')


def leak(half, at, normal, big=1.0):
    c = rng.randrange(4)
    decal('decal_leak', (c / 4, 0, (c + 1) / 4, 1), on_wall(half, Vector(at) - Z * big, normal), (0.55 * big * rng.uniform(0.8, 1.5), 2 * big), 'leak')


def grounded(half, points, reach=0.8, closed=True):
    """Grime that creeps from under a machine over the floor. points go around its foot, seen from above against the clock. It seats heavy things."""
    points = [Vector((*p, 0)) for p in points]
    for a, b in zip(points, points[1:] + points[:1] if closed else points[1:]):
        length = (b - a).length
        n = max(1, round(length / 0.9))
        for i in range(n):
            at, along = a.lerp(b, (i + 0.5) / n), (b - a).normalized()
            out = Vector((along.y, -along.x, 0))
            long = reach * rng.uniform(0.75, 1.25)
            m = Matrix((-along, -out, Z)).transposed().to_4x4()
            m.translation = at + out * long * 0.46
            c = rng.randrange(4)
            decal('decal_leak', (c / 4, 0, (c + 1) / 4, 1), half.m @ m, (length / n * 1.7, long), 'leak')


def algae(half, a, b, water, normal):
    """The green edge that standing water leaves on a wall, between two points of its foot line."""
    a, b = Vector(a), Vector(b)
    length = (b - a).length
    n = max(1, round(length / 3))
    for i in range(n):
        at = a.lerp(b, (i + 0.5) / n)
        m = on_wall(half, (at.x, at.y, water - 0.92 + 0.75), normal)
        shift = rng.random()
        spec = (shift, 0, shift + length / n / 3, 1)
        decal('decal_algae', spec, m, (length / n, 1.5), 'algae')


def pours(ob, rows, width, only=None, tones=(0, 0.05, 0.12, 0.2, 0.3)):
    """Walls were cast in stretches, and no two batches have the same grey. rows are the heights of the joints, width the length of a stretch.
    The mesh needs lines there. only(at, normal) picks the faces."""
    me, m = ob.data, ob.matrix_world
    layer, turned, seen, dice = surface.colours(me), m.to_3x3(), {}, random.Random(11)
    for poly in me.polygons:
        n, c = turned @ poly.normal, m @ poly.center
        if abs(n.z) > 0.5 or only and not only(c, n) or not me.materials[poly.material_index].name.startswith('concrete'):
            continue
        axis = 0 if abs(n.x) > abs(n.y) else 1
        key = axis, round(c[axis] * 2), sum(c.z > z for z in rows), math.floor(c[1 - axis] / width)
        t = seen.setdefault(key, dice.choice(tones))
        for li in poly.loop_indices:
            old = layer.data[li].color
            layer.data[li].color = (old[0], min(1, old[1] + t), old[2], old[3])


def fill(at, size, power, color=(1, 0.97, 0.93), m=None, bounces=None):
    """Soft light from a ceiling, only in the bake. It stands for what lamps and pale walls scatter, so that nobody disappears in the shade.
    It shines down, or as m turns it. With bounces=0 it lights only what it shines on, and nothing comes back from there."""
    lamp = bpy.data.lights.new('fill', 'AREA')
    lamp.shape, lamp.size, lamp.size_y, lamp.energy, lamp.color = 'RECTANGLE', *size, power, color
    if bounces is not None:
        lamp.cycles.max_bounces = bounces
    scene.link(bpy.data.objects.new('fill', lamp)).matrix_world = (m or Matrix.Identity(4)) @ Matrix.Translation(at)


SIGNS = {'hazard': (0, 0), 'chevron': (1, 0), 'double': (2, 0), 'arrow': (3, 0), 'bar': (0, 1), 'upright': (1, 1), 'ring': (2, 1), 'dot': (3, 1),
         'triangle': (0, 2), 'waves': (1, 2), 'sun': (2, 2), 'cross': (3, 2), 'corner': (0, 3), 'hatch': (1, 3), 'bars': (2, 3), 'dashes': (3, 3)}


def sign(half, what, m, size, paint='decal_marks'):
    c, r = SIGNS[what]
    e = 0.004
    return decal(paint, (c / 4 + e, 1 - (r + 1) / 4 + e, (c + 1) / 4 - e, 1 - r / 4 - e), m, (size, size), 'sign')


LIME = 2.0
PAINTS = ('decal_marks_ember', 'decal_marks_tide')


def team_paint(half):
    return PAINTS[half.team]


def emblem(half):
    """The sign of a side: a sun for Ember, waves for Tide."""
    return 'sun' if half.ember else 'waves'


def frieze(half, a, b, normal, size):
    """White signs in a row on the enamel of a side: teeth for Ember, waves for Tide."""
    a, b = Vector(a), Vector(b)
    n = max(1, round((b - a).length / size))
    for i in range(n):
        at = a.lerp(b, (i + 0.5) / n)
        sign(half, 'triangle' if half.ember else 'waves', on_wall(half, at, normal), size * 0.96)


def flat(p, points, m, mat):
    """One flat face of any outline, counter-clockwise in the local XY plane."""
    p._face([p.bm.verts.new(p.frame @ m @ Vector((x, y, 0))) for x, y in points], points, p._slot(mat))


def dial(p, m, r, angle):
    """The face of an instrument and its needle, without the rim. The marks are those of the tide clock: from the lower left over the top to the lower right,
    every fourth stroke long, and a red arc at the dangerous end. angle is where the needle points, in degrees from the right."""
    p.lathe([(r + 0.002, 0), (0, 0)], m, 'dial', 32)
    for i in range(17):
        size, wide = (0.213 * r, 0.023 * r) if i % 4 == 0 else (0.111 * r, 0.014 * r)
        flat(p, [(0.917 * r - size, -wide), (0.917 * r, -wide), (0.917 * r, wide), (0.917 * r - size, wide)], m @ turn('Z', 225 - 270 * i / 16) @ move(0, 0, 0.002), 'enamel_black')
    arc = [math.radians(-45 + 67.5 * k / 12) for k in range(13)]
    flat(p, [(0.722 * r * math.cos(a), 0.722 * r * math.sin(a)) for a in arc] + [(0.648 * r * math.cos(a), 0.648 * r * math.sin(a)) for a in arc[::-1]], m @ move(0, 0, 0.002), 'red_line')
    p.slab([(x * r, y * r) for x, y in ((-0.255, -0.042), (0.093, -0.037), (0.764, -0.012), (0.796, 0), (0.764, 0.012), (0.093, 0.037), (-0.255, 0.042))],
           0.002, m @ turn('Z', angle) @ move(0, 0, 0.0065), 'enamel_black', 0, back=False)
    p.lathe([(0.093 * r, 0.002), (0.093 * r, 0.010), (0.07 * r, 0.012), (0, 0.012)], m, 'enamel_black', 16)


def teeth(half, p, m, length, size, mat='enamel_white'):
    """The same row in white enamel, for bands that one sees up close: whole triangles for Ember, a wave without an end for Tide."""
    n = max(1, round(length / size))
    step = length / n
    if half.ember:
        for i in range(n):
            x = -length / 2 + (i + 0.5) * step
            flat(p, [(x - step * 0.38, -size * 0.34), (x + step * 0.38, -size * 0.34), (x, size * 0.36)], m, mat)
        return
    k = 8
    wave = [(-length / 2 + step * i / k, math.sin(2 * math.pi * i / k) * size * 0.17) for i in range(n * k + 1)]
    for shift in (-0.18, 0.18):
        for (a, b), (c, d) in zip(wave, wave[1:]):
            y, w = shift * size, size * 0.075
            flat(p, [(a, b + y - w), (c, d + y - w), (c, d + y + w), (a, b + y + w)], m, mat)


def linear(text):
    return (*surface.linear(text), 1)


def plain(name, color, rough=0.5, metal=0.0, glow=0.0):
    """A colour of this map without pictures. The model carries it into the game."""
    m = bpy.data.materials.new(name)
    m.use_fake_user = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = linear(color)
    p.inputs['Roughness'].default_value, p.inputs['Metallic'].default_value = rough, metal
    if glow:
        p.inputs['Emission Color'].default_value, p.inputs['Emission Strength'].default_value = linear(color), glow
    return m


def brighter(name, factor):
    """factor is a number, or one for red, green and blue."""
    t = surface.material(name).node_tree
    socket = t.nodes['Principled BSDF'].inputs['Base Color']
    old = socket.links[0].from_socket
    scale = t.nodes.new('ShaderNodeVectorMath')
    scale.operation = 'MULTIPLY'
    scale.inputs[1].default_value = factor if isinstance(factor, tuple) else (factor,) * 3
    t.links.new(old, scale.inputs[0])
    t.links.new(scale.outputs[0], socket)


# Every surface that a map uses is a download of one to five megabytes. Few would see these apart from their neighbours.
SPARED = {'concrete_cast': 'concrete_precast', 'steel_galvanised': 'steel_dark', 'brass_polished': 'brass_brushed', 'concrete_board': 'concrete_fair', 'tile_sea': 'tile_green', 'limestone': 'warm_stone'}


def spare():
    """Has to run when everything stands."""
    for me in bpy.data.meshes:
        names = [m.name if m else '' for m in me.materials]
        if not SPARED.keys() & set(names):
            continue
        order = list(dict.fromkeys(SPARED.get(n, n) for n in names))
        slot = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get('material_index', slot)
        slot = np.array([order.index(SPARED.get(n, n)) for n in names], np.int32)[slot]
        me.materials.clear()
        for n in order:
            me.materials.append(surface.material(n))
        me.polygons.foreach_set('material_index', slot)


def materials():
    """Has to run after scene.reset() and before anything is built."""
    plain('enamel_ember', '#FF5A36', 0.32)
    plain('enamel_tide', '#2F9BFF', 0.32)
    plain('enamel_white', '#d9d8cf', 0.25)
    plain('enamel_black', '#23292b', 0.3)
    plain('wheel', '#FFD02E', 0.38)
    plain('soffit', '#c6c8bb', 0.72)
    plain('red_line', '#c8371f', 0.36)
    plain('copper', '#b8673f', 0.34, 1.0)
    plain('dial', '#dccfae', 0.35, 0, 0.35)                              # ivory that has seen some years, on every dial and the clock
    plain('ramp_glow', '#ffe7c4', 0.4, 0, 7)                                 # half of what a lamp of the kit glows, because a runner looks straight into these
    # scenery.ts has the same factors, so light that bounces has the colour one sees.
    for name, factor in (('iron_green', 2.4), ('iron_red', 1.4), ('steel_tread', 1.8), ('steel_dark', 1.3)):
        brighter(name, factor)
    # Glass blocks in a floor. The upper ones let daylight in, the lower ones spread most of it over the floor below. To the eye both are closed.
    m = surface.material('vault_light')
    t = m.node_tree
    out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL')
    shell, path, geo, height = (t.nodes.new('ShaderNode' + k) for k in ('MixShader', 'LightPath', 'NewGeometry', 'SeparateXYZ'))
    upper, clear, glow, seen, spread = (t.nodes.new('ShaderNode' + k) for k in ('Math', 'BsdfTransparent', 'BsdfTranslucent', 'AddShader', 'MixShader'))
    clear.inputs[0].default_value = (0.55, 0.62, 0.57, 1)               # what glass and frame let through
    m['passes'] = [0.90, 0.95, 0.90]                                    # of the light behind it, in its own colour, as the game shows it
    tint = t.nodes.new('ShaderNodeVectorMath')
    tint.operation, tint.inputs[1].default_value = 'MULTIPLY', m['passes']
    t.links.new(t.nodes['Principled BSDF'].inputs['Base Color'].links[0].from_socket, tint.inputs[0]); t.links.new(tint.outputs[0], glow.inputs[0])
    upper.operation, upper.inputs[1].default_value = 'GREATER_THAN', HIGH - 0.1
    t.links.new(geo.outputs['Position'], height.inputs[0]); t.links.new(height.outputs[2], upper.inputs[0])
    solid = t.nodes['Principled BSDF'].outputs[0]
    t.links.new(solid, seen.inputs[0]); t.links.new(glow.outputs[0], seen.inputs[1])
    t.links.new(upper.outputs[0], spread.inputs[0]); t.links.new(seen.outputs[0], spread.inputs[1]); t.links.new(clear.outputs[0], spread.inputs[2])
    t.links.new(path.outputs['Is Camera Ray'], shell.inputs[0]); t.links.new(spread.outputs[0], shell.inputs[1]); t.links.new(seen.outputs[0], shell.inputs[2])
    t.links.new(shell.outputs[0], out.inputs['Surface'])
    # A lighter enamel for doors and panels that a runner stands before. The game leaves its rust as dark as on the other iron.
    pale = surface.material('iron_green').copy()
    pale.name, pale.use_fake_user = 'iron_pale', True
    brighter('iron_pale', (2.96, 2.27, 2.25))
    # The same pictures in another colour: limewash on the boards of the rooms, cleaner boards in the hall, green glaze, a warm stone, red treads.
    for name, source, factor in (('limewash', 'concrete_board_weathered', LIME), ('concrete_fair', 'concrete_board_weathered', 1.3), ('tile_green', 'tile_cream', (0.233, 0.357, 0.404)), ('warm_stone', 'concrete_precast', (1.028, 0.914, 0.75)), ('tread_red', 'steel_tread', (1.5, 0.9, 0.8))):
        m = surface.material(source).copy()
        m.name, m.use_fake_user = name, True
        brighter(name, factor)
    # The game gives these their light and their water.
    plain('lens', '#d9d8cf', 0.3)
    plain('lens_flat', '#d9d8cf', 0.3)
    plain('gauge_ember', '#d9d8cf', 0.25)
    plain('gauge_tide', '#d9d8cf', 0.25)
    plain('sign_ember', '#FF5A36', 0.4, 0, 2.0)
    plain('sign_tide', '#2F9BFF', 0.4, 0, 2.0)
    for team, color in (('ember', '#FF5A36'), ('tide', '#2F9BFF')):
        m = surface.material('decal_marks').copy()
        m.name = f'decal_marks_{team}'
        m.use_fake_user = True
        # The picture is white paint. The colour of the team goes over it, as the engine does.
        t = m.node_tree
        next(n for n in t.nodes if n.type == 'VECT_MATH' and n.operation == 'DIVIDE').inputs[1].default_value = (1, 1, 1)
        p = t.nodes['Principled BSDF']
        old = p.inputs['Base Color'].links[0].from_socket
        mul = t.nodes.new('ShaderNodeVectorMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = linear(color)[:3]
        t.links.new(old, mul.inputs[0])
        t.links.new(mul.outputs[0], p.inputs['Base Color'])
