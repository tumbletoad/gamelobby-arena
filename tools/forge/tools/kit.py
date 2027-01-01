"""Geometry kit for the tools. Millimetres, Blender axes: X right, Y forward, Z up.

Castings are signed distance fields, so bosses and ribs flow together with real fillets.
Machined parts are lathes, prisms and sweeps with explicit bevels.
Every part exists twice: `hi` carries the detail that is baked, `lo` is what ships.
"""
import math
import bpy
import bmesh
import numpy as np
import openvdb
from mathutils import Matrix, Vector

AXES = {'x': (0, 1, 2), 'y': (1, 0, 2), 'z': (2, 0, 1)}


# ---------------------------------------------------------------- outlines

def outline(pts, steps=8):
    """Closed polygon. A third number on a point rounds that corner with this radius."""
    out = []
    n = len(pts)
    for i in range(n):
        p = pts[i]
        if len(p) < 3 or p[2] <= 0:
            out.append((p[0], p[1]))
            continue
        a, b, c = (np.array(q[:2], float) for q in (pts[i - 1], p, pts[(i + 1) % n]))
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        cosang = float(np.clip(u @ v, -1, 1))
        half = math.acos(cosang) / 2
        if half > math.pi / 2 - 1e-3:
            out.append(tuple(b))
            continue
        cut = min(p[2] / math.tan(half), lu * .499, lv * .499)
        r = cut * math.tan(half)
        mid = (u + v) / np.linalg.norm(u + v)
        centre = b + mid * r / math.sin(half)
        s, e = b + u * cut - centre, b + v * cut - centre
        a0, a1 = math.atan2(s[1], s[0]), math.atan2(e[1], e[0])
        d = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        k = max(1, int(math.ceil(steps * abs(d) / (math.pi / 2))))
        for j in range(k + 1):
            t = a0 + d * j / k
            out.append((centre[0] + r * math.cos(t), centre[1] + r * math.sin(t)))
    return out


def ngon(n, r, cu=0, cv=0, phase=0):
    return [(cu + r * math.cos(phase + 2 * math.pi * i / n), cv + r * math.sin(phase + 2 * math.pi * i / n)) for i in range(n)]


# ---------------------------------------------------------------- distance fields

def sd_polygon(u, v, pts):
    pts = np.asarray(pts, np.float32)
    d = None
    flip = None
    for i in range(len(pts)):
        a, b = pts[i], pts[i - 1]
        e = b - a
        ee = float(e @ e)
        if ee < 1e-9:
            continue
        wu, wv = u - a[0], v - a[1]
        t = np.clip((wu * e[0] + wv * e[1]) / ee, 0, 1)
        q = (wu - e[0] * t) ** 2 + (wv - e[1] * t) ** 2
        c1, c2, c3 = v >= a[1], v < b[1], e[0] * wv > e[1] * wu
        f = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
        d = q if d is None else np.minimum(d, q)
        flip = f if flip is None else flip ^ f
    d = np.sqrt(d)
    return np.where(flip, -d, d).astype(np.float32)


class Field:
    def __init__(self, fn, lo, hi):
        self.fn, self.lo, self.hi = fn, np.array(lo, float), np.array(hi, float)

    def __call__(self, p):
        return self.fn(p)


def _slab(d2, w, lo, hi, r):
    a = d2 + r
    b = np.abs(w - (lo + hi) / 2) - (hi - lo) / 2 + r
    return np.minimum(np.maximum(a, b), 0) + np.sqrt(np.maximum(a, 0) ** 2 + np.maximum(b, 0) ** 2) - r


def ext(axis, pts, lo, hi, r=1.0, draft=0.0):
    """Outline pushed along an axis. draft narrows it towards both ends, as a two-part mould needs."""
    w, u, v = AXES[axis]
    poly = outline(pts)
    arr = np.array(poly)

    def fn(p):
        d = sd_polygon(p[u], p[v], poly)
        if draft:
            d = d + draft * np.abs(p[w] - (lo + hi) / 2) / ((hi - lo) / 2)
        return _slab(d, p[w], lo, hi, r)
    l, h = [0, 0, 0], [0, 0, 0]
    l[w], h[w] = lo, hi
    l[u], h[u] = arr[:, 0].min(), arr[:, 0].max()
    l[v], h[v] = arr[:, 1].min(), arr[:, 1].max()
    return Field(fn, l, h)


def box(c, s, r=1.0):
    c, s = np.array(c, float), np.array(s, float) / 2

    def fn(p):
        q = [np.abs(p[i] - c[i]) - s[i] + r for i in range(3)]
        out = np.sqrt(sum(np.maximum(k, 0) ** 2 for k in q))
        return out + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r
    return Field(fn, c - s, c + s)


def cyl(axis, c, lo, hi, R, r=1.0, R2=None):
    w, u, v = AXES[axis]
    R2 = R if R2 is None else R2

    def fn(p):
        d = np.sqrt((p[u] - c[0]) ** 2 + (p[v] - c[1]) ** 2)
        d = d - (R if R == R2 else R + (R2 - R) * np.clip((p[w] - lo) / (hi - lo), 0, 1))
        return _slab(d, p[w], lo, hi, r)
    l, h, m = [0, 0, 0], [0, 0, 0], max(R, R2)
    l[w], h[w], l[u], h[u], l[v], h[v] = lo, hi, c[0] - m, c[0] + m, c[1] - m, c[1] + m
    return Field(fn, l, h)


def turned(axis, c, profile):
    """Body of revolution as a field. profile is an outline in (along, radius)."""
    w, u, v = AXES[axis]
    poly = outline(profile)
    arr = np.array(poly)
    top = arr[:, 1].max()

    def fn(p):
        rad = np.sqrt((p[u] - c[0]) ** 2 + (p[v] - c[1]) ** 2)
        return sd_polygon(p[w], rad, poly + [(q[0], -q[1]) for q in reversed(poly)] if arr[:, 1].min() <= 0 else poly)
    l, h = [0, 0, 0], [0, 0, 0]
    l[w], h[w], l[u], h[u], l[v], h[v] = arr[:, 0].min(), arr[:, 0].max(), c[0] - top, c[0] + top, c[1] - top, c[1] + top
    return Field(fn, l, h)


def capsule(a, b, R, R2=None):
    a, b = np.array(a, float), np.array(b, float)
    R2 = R if R2 is None else R2
    e = b - a

    def fn(p):
        q = [p[i] - a[i] for i in range(3)]
        t = np.clip((q[0] * e[0] + q[1] * e[1] + q[2] * e[2]) / float(e @ e), 0, 1)
        return np.sqrt(sum((q[i] - e[i] * t) ** 2 for i in range(3))) - (R + (R2 - R) * t)
    m = max(R, R2)
    return Field(fn, np.minimum(a, b) - m, np.maximum(a, b) + m)


def ball(c, R, squash=(1, 1, 1)):
    def fn(p):
        k = np.sqrt(sum(((p[i] - c[i]) / squash[i]) ** 2 for i in range(3)))
        return (k - R) * min(squash)
    s = np.array(squash) * R
    return Field(fn, np.array(c) - s, np.array(c) + s)


def torus(axis, c, along, R, r):
    w, u, v = AXES[axis]

    def fn(p):
        q = np.sqrt((p[u] - c[0]) ** 2 + (p[v] - c[1]) ** 2) - R
        return np.sqrt(q * q + (p[w] - along) ** 2) - r
    l, h = [0, 0, 0], [0, 0, 0]
    l[w], h[w], l[u], h[u], l[v], h[v] = along - r, along + r, c[0] - R - r, c[0] + R + r, c[1] - R - r, c[1] + R + r
    return Field(fn, l, h)


def _round_min(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    return np.maximum(k, np.minimum(a, b)) - np.sqrt(np.maximum(k - a, 0) ** 2 + np.maximum(k - b, 0) ** 2)


def _round_max(a, b, k):
    if k <= 0:
        return np.maximum(a, b)
    return np.minimum(-k, np.maximum(a, b)) + np.sqrt(np.maximum(k + a, 0) ** 2 + np.maximum(k + b, 0) ** 2)


def join(*fields, k=4.0):
    """Union with a casting fillet of radius k in the inner corners."""
    def fn(p):
        d = fields[0](p)
        for f in fields[1:]:
            d = _round_min(d, f(p), k)
        return d
    return Field(fn, np.min([f.lo for f in fields], 0), np.max([f.hi for f in fields], 0))


def cut(a, *tools, k=1.0):
    """a minus tools, with the new edges rounded by k."""
    def fn(p):
        d = a(p)
        for f in tools:
            d = _round_max(d, -f(p), k)
        return d
    return Field(fn, a.lo, a.hi)


def meet(a, b, k=1.0):
    return Field(lambda p: _round_max(a(p), b(p), k), np.maximum(a.lo, b.lo), np.minimum(a.hi, b.hi))


def facets(planes, lo, hi, k=3.0):
    """Solid between flat faces, each given by its normal and one point on it. Mirrored in x = 0."""
    ready = []
    for n, at in planes:
        n = np.array(n, float) / np.linalg.norm(n)
        ready.append((n, float(np.dot(n, at))))

    def fn(p):
        x, best = np.abs(p[0]), None
        for n, d in ready:
            v = x * n[0] + p[1] * n[1] + p[2] * n[2] - d
            best = v if best is None else _round_max(best, v, k)
        return best

    return Field(fn, lo, hi)


def ribs(a, axis, spacing, depth, lo, hi, sharp=.5):
    """Grooves across an axis between lo and hi."""
    w = AXES[axis][0]

    def fn(p):
        t = p[w]
        wave = np.clip(.5 + np.cos(2 * np.pi * t / spacing) / (2 * sharp), 0, 1)
        fade = np.clip((t - lo) / 3, 0, 1) * np.clip((hi - t) / 3, 0, 1)
        return a(p) + depth * wave * fade
    return Field(fn, a.lo, a.hi)


def grow(a, d):
    return Field(lambda p: a(p) - d, a.lo - d, a.hi + d)


def turn(f, axis, degrees, pivot=(0, 0, 0)):
    """Rotates a field, right-handed about the axis."""
    w, _, _ = AXES[axis]
    i, j = (w + 1) % 3, (w + 2) % 3
    c, s = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))

    def fn(p):
        q = list(p)
        a, b = p[i] - pivot[i], p[j] - pivot[j]
        q[i], q[j] = c * a + s * b + pivot[i], -s * a + c * b + pivot[j]
        return f(q)
    corners = np.array([[(f.lo, f.hi)[(n >> k) & 1][k] for k in range(3)] for n in range(8)]) - pivot
    m = np.array(Matrix.Rotation(math.radians(degrees), 3, axis.upper()))
    corners = corners @ m.T + pivot
    return Field(fn, corners.min(0), corners.max(0))


def shift(f, d):
    return Field(lambda p: f([p[i] - d[i] for i in range(3)]), f.lo + d, f.hi + d)


def both(f):
    """Mirrors the +X half to the other side."""
    m = max(abs(f.lo[0]), abs(f.hi[0]))
    return Field(lambda p: f([np.abs(p[0]), p[1], p[2]]), (-m, f.lo[1], f.lo[2]), (m, f.hi[1], f.hi[2]))


def field_mesh(name, field, voxel):
    pad = 3
    lo = np.floor(field.lo / voxel).astype(int) - pad
    n = np.ceil(field.hi / voxel).astype(int) + pad - lo + 1
    grid_axes = [((lo[i] + np.arange(n[i])) * voxel).astype(np.float32) for i in range(3)]
    grid = openvdb.FloatGrid(3.0)
    # Slab by slab, so a long casting needs little memory. Leaves of the grid are eight voxels wide.
    for i in range(0, n[0], 64):
        p = [grid_axes[0][i:i + 64, None, None], grid_axes[1][None, :, None], grid_axes[2][None, None, :]]
        d = np.clip(np.broadcast_to(field(p), (len(p[0]), n[1], n[2])) / voxel, -3, 3).astype(np.float32)
        grid.copyFromArray(np.ascontiguousarray(d), ijk=(i, 0, 0))
    pts, quads = grid.convertToQuads(0.0)
    pts = (pts + lo) * voxel
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(pts))
    mesh.vertices.foreach_set('co', np.asarray(pts, np.float32).ravel())
    quads = np.asarray(quads, np.int32)
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set('vertex_index', quads.ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.validate()
    return mesh


# ---------------------------------------------------------------- explicit meshes

def frame(origin, direction, up=(0, 0, 1)):
    """Matrix whose local Z runs along direction."""
    z = Vector(direction).normalized()
    u = Vector(up)
    if abs(z.dot(u)) > .98:
        u = Vector((0, 1, 0))
    x = u.cross(z).normalized()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


def from_bmesh(name, bm):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def lathe_mesh(name, profile, segments, steps, matrix, closed=True):
    """profile: outline in (along local Z, radius). UVs follow arc length, so turning marks and texels stay even."""
    pts = outline(profile, steps)
    if closed:
        pts = pts + [pts[0]]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    rings = []
    for t, r in pts:
        if r < 1e-4:
            rings.append([bm.verts.new((0, 0, t))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / segments), r * math.sin(2 * math.pi * i / segments), t)) for i in range(segments)])
    if closed and len(rings[0]) == len(rings[-1]):
        for v in rings[-1]:
            bm.verts.remove(v)
        rings[-1] = rings[0]
    where = {}
    # Direction: positive area in (t, r) means the outline runs counter-clockwise.
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        if len(a) == 1 and len(b) == 1:
            continue
        for i in range(segments):
            j = (i + 1) % segments
            quad = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            seen = []
            for v in quad:
                if v not in seen:
                    seen.append(v)
            if len(seen) < 3:
                continue
            if area > 0:
                seen.reverse()
            try:
                f = bm.faces.new(seen)
            except ValueError:
                continue
            for loop in f.loops:
                v = loop.vert
                on_b = v in b and (v not in a or a is b)
                row = k + 1 if on_b else k
                spot = rings[row]
                col = i + .5 if len(spot) == 1 else (i if spot[i] is v else i + 1)
                where[loop] = (k, row, col)
    chart_uvs(pts, segments, where, uv)
    mesh = from_bmesh(name, bm)
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    # Turning marks run around the axis: the grain coordinate only knows height and radius.
    mesh.attributes.new('grain', 'FLOAT', 'POINT').data.foreach_set('value', co[:, 2] + np.hypot(co[:, 0], co[:, 1]))
    mesh.transform(matrix)
    return mesh


LONGEST = 280  # mm, so that no island is longer than the sheet


def chart_uvs(pts, segments, where, uv):
    """Unrolls the walls of a lathe and lays its flat faces out as discs. Values are millimetres."""
    kinds, charts, run = [], [], 0.0
    for (t0, r0), (t1, r1) in zip(pts, pts[1:]):
        flat = abs(r1 - r0) > abs(t1 - t0)
        step = math.hypot(t1 - t0, r1 - r0)
        if not kinds or kinds[-1] != flat or (not flat and run + step > LONGEST):
            charts.append(dict(flat=flat, rows=[]))
            run = 0.0
        kinds.append(flat)
        charts[-1]['rows'].append(len(kinds) - 1)
        run += step
    owner = {k: (n, c) for n, c in enumerate(charts) for k in c['rows']}
    length = [0.0]
    for a, b in zip(pts, pts[1:]):
        length.append(length[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    for loop, (k, row, col) in where.items():
        n, c = owner[k]
        a = 2 * math.pi * col / segments
        if c['flat']:
            r = pts[row][1]
            loop[uv].uv = (n * 4000 + r * math.cos(a), r * math.sin(a))
        else:
            mean = sum(pts[j][1] + pts[j + 1][1] for j in c['rows']) / (2 * len(c['rows']))
            loop[uv].uv = (n * 4000 + a * mean, length[row] + 2000)


def sweep_mesh(name, path, radius, sides, closed=False, caps=True, section=None):
    """Tube along points. radius may be a list. section gives a custom outline."""
    path = [Vector(p) for p in path]
    n = len(path)
    radii = radius if hasattr(radius, '__len__') else [radius] * n
    bm = bmesh.new()
    tangent = lambda i: ((path[(i + 1) % n] - path[i - 1]) if closed or 0 < i < n - 1 else (path[1] - path[0] if i == 0 else path[-1] - path[-2])).normalized()
    t = tangent(0)
    normal = t.orthogonal().normalized()
    rings = []
    for i in range(n):
        t2 = tangent(i)
        normal = (t.rotation_difference(t2) @ normal).normalized()
        t = t2
        side = t.cross(normal)
        shape = section or [(math.cos(2 * math.pi * k / sides), math.sin(2 * math.pi * k / sides)) for k in range(sides)]
        rings.append([bm.verts.new(path[i] + (normal * c + side * s) * radii[i]) for c, s in shape])
    m = len(rings[0])
    uv = bm.loops.layers.uv.new('UVMap')
    length, chart, start = 0.0, 0, 0.0
    around = 2 * math.pi * sum(radii) / len(radii)
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        step = (path[(i + 1) % n] - path[i]).length
        if length + step - start > LONGEST * .6:
            chart, start = chart + 1, length
        for k in range(m):
            f = bm.faces.new((a[k], a[(k + 1) % m], b[(k + 1) % m], b[k]))
            for loop, (c, v) in zip(f.loops, ((k, length), (k + 1, length), (k + 1, length + step), (k, length + step))):
                loop[uv].uv = (chart * 1000 + around * c / m, v - start)
        length += step
    if caps and not closed:
        for ring_, off in ((list(reversed(rings[0])), -500), (rings[-1], -1000)):
            f = bm.faces.new(ring_)
            for i, loop in enumerate(f.loops):
                w = 2 * math.pi * i / m
                loop[uv].uv = (off + radii[0] * math.cos(w), radii[0] * math.sin(w))
    return from_bmesh(name, bm)


def prism_mesh(name, pts, lo, hi, bevel, steps, matrix=None, axis='x', corner_steps=8):
    """Outline pushed along an axis with bevelled rims."""
    w, u, v = AXES[axis]
    poly = outline(pts, corner_steps)
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))
    if area < 0:
        poly = poly[::-1]
    bm = bmesh.new()

    def vert(a, b, c):
        co = [0, 0, 0]
        co[u], co[v], co[w] = a, b, c
        return bm.verts.new(co)
    low, top = [vert(a, b, lo) for a, b in poly], [vert(a, b, hi) for a, b in poly]
    n = len(poly)
    even = axis != 'y'
    f = [bm.faces.new(low if not even else low[::-1]), bm.faces.new(top if even else top[::-1])]
    for i in range(n):
        q = [low[i], low[(i + 1) % n], top[(i + 1) % n], top[i]]
        bm.faces.new(q if even else q[::-1])
    if bevel > 0:
        edges = [e for e in bm.edges if e.calc_face_angle(0) > math.radians(35)]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=steps, profile=.5, affect='EDGES', clamp_overlap=True)
    mesh = from_bmesh(name, bm)
    if matrix is not None:
        mesh.transform(matrix)
    return mesh


def helix(axis, c, lo, hi, R, turns, per_turn=20, phase=0.0, R2=None):
    w, u, v = AXES[axis]
    n = int(turns * per_turn)
    R2 = R if R2 is None else R2
    out = []
    for i in range(n + 1):
        t = i / n
        a = phase + 2 * math.pi * turns * t
        p = [0, 0, 0]
        rad = R + (R2 - R) * t
        p[w], p[u], p[v] = lo + (hi - lo) * t, c[0] + rad * math.cos(a), c[1] + rad * math.sin(a)
        out.append(tuple(p))
    return out


def curve(points, per=8):
    """Catmull-Rom through points, for hoses and wires."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for k in range(per):
            t = k / per
            a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
            out.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [p[-2]]


# ---------------------------------------------------------------- the tool under construction

class Part:
    """proto: the part whose texture space this one reuses. host: the part this one is baked onto, for detail without its own light mesh."""

    def __init__(self, name, hi, lo, mat, node, texel, proto=None, host=None, matrix=None):
        self.name, self.hi, self.lo, self.mat, self.node, self.texel, self.proto, self.host, self.matrix = name, hi, lo, mat, node, texel, proto, host, matrix


class Tool:
    """Collects parts. detail: 'clay' builds fast high meshes only, 'full' builds both."""

    def __init__(self, name, detail='full', voxel=.5):
        self.name, self.detail, self.voxel = name, detail, voxel
        self.parts, self.nodes, self.points, self.morphs = {}, {}, {}, {}
        self.node('body', (0, 0, 0), None)

    def node(self, name, pivot, parent='body'):
        self.nodes[name] = dict(pivot=tuple(pivot), parent=parent)

    def point(self, name, at, direction=(0, 1, 0), up=(0, 0, 1), node='body'):
        """A named empty: muzzle, grips, places where effects start."""
        self.points[name] = dict(at=tuple(at), dir=tuple(direction), up=tuple(up), node=node)

    def _store(self, name, hi, lo, mat, node, texel, paint):
        assert name not in self.parts, name
        assert node in self.nodes, node
        paint = {'bare': -9.0, 'stripe': -9.0, **(paint or {})}
        n = len(hi.vertices)
        co, no = np.empty(n * 3, np.float32), np.empty(n * 3, np.float32)
        hi.vertices.foreach_get('co', co)
        hi.vertex_normals.foreach_get('vector', no)
        for key, fn in paint.items():
            value = fn(co.reshape(-1, 3).T, no.reshape(-1, 3).T) if callable(fn) else fn
            hi.attributes.new(key, 'FLOAT', 'POINT').data.foreach_set('value', np.broadcast_to(np.asarray(value, np.float32), n).copy())
        if 'grain' not in hi.attributes:
            co = np.empty(len(hi.vertices) * 3, np.float32)
            hi.vertices.foreach_get('co', co)
            hi.attributes.new('grain', 'FLOAT', 'POINT').data.foreach_set('value', co.reshape(-1, 3) @ np.array((.31, .02, .95), np.float32))
        remember(hi)
        self.parts[name] = Part(name, hi, lo, mat, node, texel)
        return self.parts[name]

    def cast(self, name, field, mat='enamel', node='body', tris=1500, texel=1.0, voxel=None, paint=None, fine=None):
        """fine is the same shape with detail that only the dense model carries."""
        v = voxel or self.voxel
        hi = field_mesh(name + '.hi', fine or field, v)
        hi.attributes.new('bend', 'FLOAT', 'POINT').data.foreach_set('value', bend(fine or field, hi))
        lo = None
        if self.detail == 'full':
            lo = decimated(name + '.lo', field_mesh(name + '.tmp', field, max(v, .8)), tris)
        return self._store(name, hi, lo, mat, node, texel, paint)

    def lathe(self, name, profile, at, direction, mat='steel', node='body', seg=28, steps=1, texel=1.0, closed=True, hi_profile=None, paint=None):
        m = frame(at, direction)
        hi = lathe_mesh(name + '.hi', hi_profile or profile, 96, 5, m, closed)
        lo = lathe_mesh(name + '.lo', profile, seg, steps, m, closed)
        return self._store(name, hi, lo, mat, node, texel, paint)

    def sweep(self, name, path, radius, mat='steel', node='body', sides=8, hi_path=None, closed=False, texel=1.0, section=None, paint=None):
        hi = sweep_mesh(name + '.hi', hi_path or path, radius if not hasattr(radius, '__len__') or not hi_path else radius[0], 20, closed, section=section)
        lo = sweep_mesh(name + '.lo', path, radius, sides, closed, section=section)
        return self._store(name, hi, lo, mat, node, texel, paint)

    def prism(self, name, pts, lo_at, hi_at, axis='x', mat='steel', node='body', bevel=1.0, texel=1.0, matrix=None, paint=None):
        hi = prism_mesh(name + '.hi', pts, lo_at, hi_at, bevel, 5, matrix, axis, 12)
        lo = prism_mesh(name + '.lo', pts, lo_at, hi_at, bevel, 1, matrix, axis, 2)
        return self._store(name, hi, lo, mat, node, texel, paint)

    def pair(self, name, hi, lo, mat='steel', node='body', texel=1.0, paint=None):
        return self._store(name, hi, lo, mat, node, texel, paint)

    def morph(self, part, key, offset):
        """A shape key on the light mesh. offset maps vertex positions to displacements."""
        self.morphs[(part, key)] = offset

    def etch(self, name, host, mesh, mat='ink'):
        """Detail that exists only in the bake of its host."""
        h = self.parts[host]
        remember(mesh)
        self.parts[name] = Part(name, mesh, None, mat, h.node, 0, None, host)

    def bolt(self, name, at, direction, size=6.0, mat='dark', node='body', kind='hex', texel=1.0, washer=True):
        """size is the thread diameter. hex: head with washer. cap: socket head."""
        m = frame(at, direction)
        s = size
        bm_parts = []
        if kind == 'hex':
            hexa = ngon(6, s * .95, phase=math.pi / 6)
            bm_parts.append((prism_mesh('t', hexa, s * .18, s * .85, s * .1, 3, m, 'z'), prism_mesh('t', hexa, s * .18, s * .85, s * .12, 1, m, 'z')))
            if washer:
                w = [(0, 0), (0, s * 1.15), (s * .2, s * 1.15, s * .06), (s * .2, 0)]
                bm_parts.append((lathe_mesh('t', w, 32, 3, m), lathe_mesh('t', [(0, s * 1.15), (s * .2, s * 1.15), (s * .2, s * .8)], 10, 1, m, False)))
        else:
            cap = [(0, 0), (0, s * .82), (s * .95, s * .82, s * .14), (s * .95, s * .46, s * .05), (s * .4, s * .46), (s * .4, 0)]
            bm_parts.append((lathe_mesh('t', cap, 40, 3, m), lathe_mesh('t', [(0, s * .82), (s * .95, s * .82, s * .14), (s * .95, 0)], 12, 1, m, False)))
        hi, lo = merged(name + '.hi', [p[0] for p in bm_parts]), merged(name + '.lo', [p[1] for p in bm_parts])
        return self._store(name, hi, lo, mat, node, texel, None)

    def again(self, name, source, matrix, node=None):
        """Repeats a finished part under a new name. It shares the texture space of the first. A mirror is allowed."""
        p = self.parts[source]
        m = matrix @ p.matrix if p.matrix else matrix.copy()
        hi = placed(self.parts[p.proto or source].hi, m)
        self.parts[name] = Part(name, hi, None, p.mat, node or p.node, p.texel, p.proto or source, None, m)

    def copies(self, source, matrices, node=None):
        for i, m in enumerate(matrices):
            self.again(f'{source}#{i + 1}', source, m, node)

    def bolts(self, name, places, direction, **kw):
        """The first place makes the bolt, the rest are copies."""
        self.bolt(name, places[0], direction, **kw)
        self.copies(name, [Matrix.Translation(Vector(q) - Vector(places[0])) for q in places[1:]])

    def mirror(self, *names):
        """Copies to the other side of X = 0."""
        for n in names:
            self.again(n + '#m', n, Matrix.Scale(-1, 4, (1, 0, 0)))


def placed(mesh, matrix):
    out = mesh.copy()
    out.transform(matrix)
    if matrix.determinant() < 0:
        out.flip_normals()
    return out


def bend(field, mesh, reach=4.5):
    """Curvature at the scale of a knock: positive on outer edges, negative in corners. Read from the field itself."""
    n = len(mesh.vertices)
    co, no = np.empty(n * 3, np.float32), np.empty(n * 3, np.float32)
    mesh.vertices.foreach_get('co', co)
    mesh.vertex_normals.foreach_get('vector', no)
    co, no = co.reshape(-1, 3), no.reshape(-1, 3)
    other = np.where(np.abs(no[:, :1]) < .7, np.array([[1, 0, 0]], np.float32), np.array([[0, 1, 0]], np.float32))
    a = np.cross(no, other)
    a /= np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-6)
    b = np.cross(no, a)
    total = np.zeros(n, np.float32)
    for d in (a, -a, b, -b, (a + b) * .7071, (a - b) * .7071, (b - a) * .7071, -(a + b) * .7071):
        q = co + d * reach
        total += np.broadcast_to(field([q[:, 0], q[:, 1], q[:, 2]]), n)
    return total / 8 / reach


def remember(mesh):
    """Keeps the assembled position, so noise and paint stay in place wherever a part is moved to."""
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get('co', co)
    mesh.attributes.new('rest', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', co)


def merged(name, meshes):
    laid_out = all(m.uv_layers for m in meshes)
    bm = bmesh.new()
    for m in meshes:
        bm.from_mesh(m)
        bpy.data.meshes.remove(m)
    mesh = from_bmesh(name, bm)
    if not laid_out:
        while mesh.uv_layers:
            mesh.uv_layers.remove(mesh.uv_layers[0])
    return mesh


def decimated(name, mesh, tris):
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new('d', 'DECIMATE')
    mod.ratio = min(1, tris / (len(mesh.polygons) * 2))
    mod.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    out.name = name
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(mesh)
    return out


def near(c, inner, outer):
    """Paint: 1 within inner mm of a point, falling to 0 at outer."""
    c = np.array(c, np.float32)[:, None]

    def fn(p, n):
        t = np.clip((outer - np.linalg.norm(p - c, axis=0)) / (outer - inner), 0, 1)
        return t * t * (3 - 2 * t)
    return fn


def strongest(*fns):
    return lambda p, n: np.max([np.broadcast_to(f(p, n) if callable(f) else f, p.shape[1]) for f in fns], 0)


def band(direction, at, width):
    """Paint: signed distance to a stripe across a direction."""
    d = np.array(direction, np.float32)
    d = d / np.linalg.norm(d)
    return lambda p, n: width / 2 - np.abs(d @ p - at)


def facing(direction, plane, slack=.6):
    """Paint: machined where the surface lies in a plane, given by a normal and its distance."""
    d = np.array(direction, np.float32)
    d = d / np.linalg.norm(d)
    return lambda p, n: np.minimum(slack - np.abs(d @ p - plane), (d @ n - .97) * 30)


def ring(n, axis, c, start=0.0):
    """Rotation matrices that repeat a part n times around an axis, without the first."""
    a = Vector(c)
    return [Matrix.Translation(a) @ Matrix.Rotation(start + 2 * math.pi * i / n, 4, axis.upper()) @ Matrix.Translation(-a) for i in range(1, n)]


def box_mesh(name, c, s):
    return prism_mesh(name, [(c[0] - s[0] / 2, c[1] - s[1] / 2), (c[0] + s[0] / 2, c[1] - s[1] / 2), (c[0] + s[0] / 2, c[1] + s[1] / 2), (c[0] - s[0] / 2, c[1] + s[1] / 2)], c[2] - s[2] / 2, c[2] + s[2] / 2, 0, 1, None, 'z')
