"""Builds parts the way they are made: plates, sections, tubes, turned pieces and bolts, with chamfers, texture
coordinates in metres, surfaces by name and lighter versions of the same part."""
import math
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, geometry
from mathutils.bvhtree import BVHTree
from . import scene, surface

# These surfaces carry a pattern that has to line up. All others start at a random place on each piece.
ALIGNED = ('tile_', 'concrete_board', 'concrete_cast', 'steel_tread', 'rubber', '_block', 'grating')
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def move(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


def turn(axis, degrees):
    return Matrix.Rotation(math.radians(degrees), 4, axis)


def facing(at, normal, up=Z):
    """A frame at `at` whose Z looks along normal."""
    n = Vector(normal).normalized()
    u = Vector(up)
    if abs(n.dot(u)) > 0.98:
        u = Y if abs(n.dot(Y)) < 0.9 else X
    x = u.cross(n).normalized()
    m = Matrix((x, n.cross(x), n)).transposed().to_4x4()
    m.translation = Vector(at)
    return m


def circle(r, n, start=0.0, at=(0, 0)):
    return [(at[0] + r * math.cos(start + 2 * math.pi * i / n), at[1] + r * math.sin(start + 2 * math.pi * i / n)) for i in range(n)]


def rect(w, h, at=(0, 0)):
    return [(at[0] + sx * w / 2, at[1] + sy * h / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def rounded_rect(w, h, r, n=4, at=(0, 0)):
    out = []
    for cx, cy, a in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n + 1):
            t = math.radians(a + 90 * i / n)
            out.append((at[0] + cx * (w / 2 - r) + r * math.cos(t), at[1] + cy * (h / 2 - r) + r * math.sin(t)))
    return out


def fillet(points, radius, steps):
    """Rounds the corners of a polyline."""
    p = [Vector(q) for q in points]
    out = [p[0]]
    for a, b, c in zip(p, p[1:], p[2:]):
        u, v = (a - b).normalized(), (c - b).normalized()
        ang = u.angle(v, math.pi)
        if ang > math.pi - 0.02 or radius <= 0:
            out.append(b)
            continue
        d = min(radius / math.tan(ang / 2), (a - b).length * 0.499, (c - b).length * 0.499)
        r = d * math.tan(ang / 2)
        centre = b + (u + v).normalized() * (r / math.sin(ang / 2))
        s, e = b + u * d - centre, b + v * d - centre
        axis, sweep = s.cross(e).normalized(), math.pi - ang
        out += [centre + Matrix.Rotation(sweep * i / steps, 3, axis) @ s for i in range(steps + 1)]
    return out + [p[-1]]


class Part:
    """One mesh under construction. lod 0 is full detail, 1 drops small bolts and sides, 2 keeps the silhouette."""

    def __init__(self, name, lod=0):
        self.name, self.lod = name, lod
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.edge = self.bm.faces.layers.int.new('edge')          # chamfers, where paint wears first, in percent
        self.round = self.bm.faces.layers.int.new('round')        # small heads that stay smooth all over
        self.mats, self.count = [], 0
        self.rng = np.random.default_rng(sum(map(ord, name)))
        self.frame = Matrix.Identity(4)

    # Bookkeeping

    def sides(self, n):
        return max(5, round(n * (1, 0.6, 0.4)[self.lod] / 2) * 2)

    def _slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def _origin(self, mat):
        self.count += 1
        if mat == 'timber':
            return self.rng.random() * 2, (self.rng.integers(8) + 0.5) * 0.25
        if any(a in mat for a in ALIGNED):
            return 0.0, 0.0
        return self.rng.random() * 3, self.rng.random() * 3

    def _wear(self, width):
        """How far the paint is gone on the chamfers of a piece. Half of an edge at most, or it reads as an outline."""
        return int(self.rng.uniform(24, 40) * (0.6 if width > 0.009 else 1))

    def _face(self, verts, uvs, slot, smooth=True, edge=0):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None
        f.material_index, f.smooth = slot, smooth
        f[self.edge] = edge
        for loop, uv in zip(f.loops, uvs):
            loop[self.uv].uv = uv
        return f

    # Pieces

    def box(self, size, at=(0, 0, 0), mat='steel_dark', bevel=0.004, m=None, edge=None, grain=None, skip='', taper=None):
        """A plate or block with chamfered edges, `at` is its centre. grain 'y' or 'z' turns the texture along that axis.
        skip lists sides that nobody sees, such as '-z +x'. edge is another surface for the chamfers."""
        m = self.frame @ (m or Matrix.Identity(4)) @ Matrix.Translation(at)
        h = [s / 2 for s in size]
        c = 0 if self.lod == 2 else min(bevel, min(h) * 0.9)
        ou, ov = self._origin(mat)
        slot, edge_slot = self._slot(mat), self._slot(edge) if edge and c else None
        verts = {}

        def vert(sx, sy, sz, axis):
            """A corner of the big face that looks along axis."""
            key = (sx, sy, sz, axis if c else 0)
            if key not in verts:
                p = [s * (h[i] - (0 if i == axis or not c else c)) for i, s in enumerate((sx, sy, sz))]
                if taper and sz > 0:
                    p[0] *= taper[0]; p[1] *= taper[1]
                verts[key] = (self.bm.verts.new(m @ Vector(p)), p)
            return verts[key]

        def place(p, axis, sign):
            if axis == 2:
                u, v = p[0], p[1]
            elif axis == 0:
                u, v = p[1] * sign, p[2]
            else:
                u, v = -p[0] * sign, p[2]
            along = {'x': 0, 'y': 1, 'z': 2}.get(grain or '')
            if along is not None and along != axis:
                other = 3 - along - axis
                u, v = p[along], p[other]
            return u + ou, v + ov

        ring = ((-1, -1), (1, -1), (1, 1), (-1, 1))
        for axis in range(3):
            for sign in (-1, 1):
                if ('+' if sign > 0 else '-') + 'xyz'[axis] in skip:
                    continue
                a, b = [i for i in range(3) if i != axis]
                pts = []
                for u, v in ring:
                    s = [0, 0, 0]
                    s[axis], s[a], s[b] = sign, u, v
                    pts.append(vert(*s, axis))
                if (sign > 0) == (axis == 1):
                    pts.reverse()
                self._face([p[0] for p in pts], [place(p[1], axis, sign) for p in pts], slot)
        if c:
            es, worn = slot if edge_slot is None else edge_slot, self._wear(c)
            for axis in range(3):                                       # the edge that runs along axis
                a, b = [i for i in range(3) if i != axis]
                for sa in (-1, 1):
                    for sb in (-1, 1):
                        gone = [('+' if s > 0 else '-') + 'xyz'[i] in skip for i, s in ((a, sa), (b, sb))]
                        if any(gone):
                            continue
                        s = [0, 0, 0]
                        s[a], s[b] = sa, sb
                        lo, hi = list(s), list(s)
                        lo[axis], hi[axis] = -1, 1
                        q = [vert(*lo, a), vert(*lo, b), vert(*hi, b), vert(*hi, a)]
                        n = Vector([s[i] for i in range(3)])
                        co = [Vector(v[1]) for v in q]
                        if (co[1] - co[0]).cross(co[2] - co[0]).dot(n) < 0:
                            q.reverse()
                        self._face([v[0] for v in q], [place(v[1], a, sa) for v in q], es, edge=worn)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    for sz in (-1, 1):
                        if any(('+' if s > 0 else '-') + n in skip for s, n in ((sx, 'x'), (sy, 'y'), (sz, 'z'))):
                            continue
                        q = [vert(sx, sy, sz, i) for i in range(3)]
                        if sx * sy * sz < 0:
                            q.reverse()
                        self._face([v[0] for v in q], [place(v[1], 0, sx) for v in q], es, edge=worn)
        return self

    def slab(self, outline, depth, m=None, mat='steel_dark', bevel=0.003, holes=(), grain=None, back=True):
        """A plate cut to an outline (counter-clockwise, in the local XY plane), `depth` thick along local Z, centred."""
        m = self.frame @ (m or Matrix.Identity(4))
        c = 0 if self.lod == 2 else min(bevel, depth * 0.45)
        ou, ov = self._origin(mat)
        slot = self._slot(mat)
        put = (lambda x, y: (y + ou, x + ov)) if grain == 'y' else (lambda x, y: (x + ou, y + ov))

        def inset(loop, d):
            out = []
            n = len(loop)
            for i in range(n):
                a, b, e = Vector(loop[i - 1]), Vector(loop[i]), Vector(loop[(i + 1) % n])
                u, v = (b - a).normalized(), (e - b).normalized()
                nu, nv = Vector((-u.y, u.x)), Vector((-v.y, v.x))
                k = (nu + nv)
                k = k / max(k.length_squared / 2, 0.35)
                out.append(tuple(b + k * d))
            return out

        def area(loop):
            return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(loop, loop[1:] + loop[:1]))
        worn = self._wear(c)
        loops = [list(outline) if area(list(outline)) > 0 else list(outline)[::-1]]
        loops += [list(q) if area(list(q)) < 0 else list(q)[::-1] for q in holes]
        z = depth / 2
        for sign in ((1, -1) if back else (1,)):
            flat = [inset(q, c) for q in loops]
            verts = [self.bm.verts.new(m @ Vector((x, y, z * sign))) for q in flat for x, y in q]
            coords = [p for q in flat for p in q]
            for tri in geometry.tessellate_polygon([[Vector((x, y, 0)) for x, y in q] for q in flat]):
                a, b, e = (Vector(coords[i]) for i in tri)
                up = (b - a).cross(e - a)
                if abs(up) < 1e-12:
                    continue
                t = tri if (up > 0) == (sign > 0) else tri[::-1]
                self._face([verts[i] for i in t], [put(*coords[i]) for i in t], slot)
            start = 0
            if c:
                for q in loops:
                    n = len(q)
                    low = [self.bm.verts.new(m @ Vector((x, y, (z - c) * sign))) for x, y in q]
                    for i in range(n):
                        j = (i + 1) % n
                        f = [low[i], low[j], verts[start + j], verts[start + i]]
                        uv = [put(*q[i]), put(*q[j]), put(*coords[start + j]), put(*coords[start + i])]
                        self._face(f if sign > 0 else f[::-1], uv if sign > 0 else uv[::-1], slot, edge=worn)
                    start += n
        for q in loops:
            n, run = len(q), 0.0
            for i in range(n):
                a, b = q[i], q[(i + 1) % n]
                step_ = math.dist(a, b)
                w = z - c
                f = [self.bm.verts.new(m @ Vector((*p, s))) for p, s in ((a, -w), (b, -w), (b, w), (a, w))]
                self._face(f, [(run + ou, -w + ov), (run + step_ + ou, -w + ov), (run + step_ + ou, w + ov), (run + ou, w + ov)], slot)
                run += step_
        return self

    def extrude(self, outline, length, m=None, mat='steel_dark', caps=True, bevel=0.0):
        """A rolled section: outline in local YZ, running along local X, centred."""
        frame = (m or Matrix.Identity(4)) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        ou, ov = self._origin(mat)
        slot = self._slot(mat)
        out = list(outline)
        if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(out, out[1:] + out[:1])) < 0:
            out.reverse()
        world = self.frame @ frame
        run = 0.0
        for a, b in zip(out, out[1:] + out[:1]):
            s = math.dist(a, b)
            v = [self.bm.verts.new(world @ Vector((*p, e * length / 2))) for p, e in ((a, -1), (b, -1), (b, 1), (a, 1))]
            # Upright faces keep height as v, so that streaks run down.
            va, vb = (a[1], b[1]) if abs(b[1] - a[1]) > abs(b[0] - a[0]) else (run, run + s)
            self._face(v, [(-length / 2 + ou, va + ov), (-length / 2 + ou, vb + ov), (length / 2 + ou, vb + ov), (length / 2 + ou, va + ov)], slot)
            run += s
        if caps:
            for e in (-1, 1):
                v = [self.bm.verts.new(world @ Vector((*p, e * length / 2))) for p in out]
                for tri in geometry.tessellate_polygon([[Vector((*p, 0)) for p in out]]):
                    a, b, c = (Vector(out[i]) for i in tri)
                    up = (b - a).cross(c - a)
                    if abs(up) < 1e-12:
                        continue
                    t = tri if (up > 0) == (e > 0) else tri[::-1]
                    self._face([v[i] for i in t], [(out[i][0] + ou, out[i][1] + ov) for i in t], slot)
        return self

    def tube(self, points, r, mat='iron_green', sides=16, bend=0.0, caps=True, closed=False, steps=6):
        """A pipe, rail or rod along a path. bend is the radius of its corners."""
        n = self.sides(sides)
        pts = [Vector(p) for p in points]
        if bend and not closed:
            pts = fillet(pts, bend, max(2, round(steps * (1, 0.6, 0.35)[self.lod])))
        if self.lod == 0 and not closed:                                # a ring near each end, so that grime stays there
            for i, j in ((0, 1), (-1, -2)):
                if (pts[j] - pts[i]).length > 0.5:
                    pts.insert(1 if i == 0 else len(pts) - 1, pts[i] + (pts[j] - pts[i]).normalized() * 0.1)
        ou, ov = self._origin(mat)
        slot = self._slot(mat)
        k = len(pts)
        tang = []
        for i in range(k):
            a = pts[i - 1] if i or closed else pts[0]
            b = pts[(i + 1) % k] if i < k - 1 or closed else pts[-1]
            tang.append((b - a).normalized())
        ref = Z if abs(tang[0].z) < 0.9 else Y
        side = ref.cross(tang[0]).normalized()
        upright = sum(abs(t.z) for t in tang) / k > 0.6
        rings, run = [], 0.0
        for i in range(k):
            if i:
                q = tang[i - 1].rotation_difference(tang[i])
                side = q @ side
                run += (pts[i] - pts[i - 1]).length
            other = tang[i].cross(side)
            stretch = 1.0
            if 0 < i < k - 1 or closed:
                half = tang[i].angle(pts[i] - pts[i - 1], 0) if i else 0
                stretch = 1 / max(math.cos(half), 0.5)
            ring = []
            for j in range(n + 1):
                a = 2 * math.pi * j / n
                off = side * math.cos(a) + other * math.sin(a)
                ring.append(self.bm.verts.new(self.frame @ (pts[i] + off * r * (stretch if stretch < 1.5 else 1))) if j < n else ring[0])
            rings.append((ring, run))
        if closed:
            rings.append((rings[0][0], run + (pts[0] - pts[-1]).length))
        for (a, ra), (b, rb) in zip(rings, rings[1:]):
            for j in range(n):
                va, vb = j / n * 2 * math.pi * r, (j + 1) / n * 2 * math.pi * r
                uv = [(ra, va), (ra, vb), (rb, vb), (rb, va)]
                if upright:
                    uv = [(v, u) for u, v in uv]
                self._face([a[j], a[j + 1], b[j + 1], b[j]], [(u + ou, v + ov) for u, v in uv], slot)
        if caps and not closed:
            for ring, flip in ((rings[0][0], True), (rings[-1][0], False)):
                v = [self.bm.verts.new(p.co) for p in ring[:n]]
                uv = [(r * math.cos(2 * math.pi * j / n) + ou, r * math.sin(2 * math.pi * j / n) + ov) for j in range(n)]
                self._face(v[::-1] if flip else v, uv[::-1] if flip else uv, slot)
        return self

    def lathe(self, profile, m=None, mat='iron_green', sides=24, start=0.0, exact=False):
        """A turned piece: (radius, height) pairs from bottom to top around local Z."""
        n = sides if exact else self.sides(sides)
        m = self.frame @ (m or Matrix.Identity(4))
        ou, ov = self._origin(mat)
        slot = self._slot(mat)
        wide = max(p[0] for p in profile)
        rings, run, last = [], 0.0, None
        for r, z in profile:
            if last:
                run += math.dist(last, (r, z))
            last = (r, z)
            if r < 1e-5:
                rings.append(([self.bm.verts.new(m @ Vector((0, 0, z)))], run))
            else:
                rings.append(([self.bm.verts.new(m @ Vector((r * math.cos(start + 2 * math.pi * j / n), r * math.sin(start + 2 * math.pi * j / n), z))) for j in range(n)], run))
        for (a, ra), (b, rb) in zip(rings, rings[1:]):
            for j in range(n):
                k = (j + 1) % n
                u0, u1 = j / n * 2 * math.pi * wide + ou, (j + 1) / n * 2 * math.pi * wide + ou
                if len(a) == 1 and len(b) == 1:
                    continue
                if len(a) == 1:
                    self._face([a[0], b[k], b[j]], [((u0 + u1) / 2, ra + ov), (u1, rb + ov), (u0, rb + ov)], slot)
                elif len(b) == 1:
                    self._face([a[j], a[k], b[0]], [(u0, ra + ov), (u1, ra + ov), ((u0 + u1) / 2, rb + ov)], slot)
                else:
                    self._face([a[j], a[k], b[k], b[j]], [(u0, ra + ov), (u1, ra + ov), (u1, rb + ov), (u0, rb + ov)], slot)
        return self

    def bolt(self, at, normal, d=0.02, mat='steel_dark', washer=True, spin=None):
        """Hexagon head on a washer. d is the size of the thread. Far versions leave small bolts out."""
        if self.lod == 2 or (self.lod == 1 and d < 0.024):
            return self
        m = facing(at, normal) @ turn('Z', self.rng.random() * 60 if spin is None else spin)
        s, k = d * 0.87, d * 0.64
        if self.lod == 1:
            return self.lathe([(s, 0), (s, k), (0, k)], m, mat, 6, exact=True)
        z = 0.0
        if washer:
            z = d * 0.16
            self.lathe([(d * 1.08, 0), (d * 1.08, z * 0.7), (d * 1.0, z), (s * 0.8, z)], m, mat, 12, exact=True)
        self.lathe([(s, z), (s, z + k * 0.82), (s * 0.80, z + k), (0, z + k)], m, mat, 6, exact=True)
        return self

    def rivet(self, at, normal, d=0.03, mat='iron_green'):
        """Round head, d wide."""
        if self.lod == 2 or (self.lod == 1 and d < 0.034):
            return self
        r = d / 2
        shape = [(r, 0), (r * 0.80, r * 0.42), (r * 0.42, r * 0.66), (0, r * 0.74)] if self.lod == 0 else [(r, 0), (0, r * 0.7)]
        return self.lathe(shape, facing(at, normal), mat, 8 if self.lod == 0 else 5, exact=True)

    def dome(self, at, normal, d=0.03, mat='iron_green'):
        """The head of a rivet from 13 points, for things that need hundreds. Smooth shading makes it round, so it needs no hard edges."""
        m, r = self.frame @ facing(at, normal), d / 2
        ou, ov = self._origin(mat)
        slot, flat = self._slot(mat), [(math.cos(math.pi * k / 3), math.sin(math.pi * k / 3)) for k in range(6)]
        low, high = ([(x * r * w, y * r * w, z * r) for x, y in flat] for w, z in ((1, 0), (0.72, 0.52)))
        points = [*low, *high, (0, 0, 0.74 * r)]
        verts = [self.bm.verts.new(m @ Vector(p)) for p in points]
        for k in range(6):
            n = (k + 1) % 6
            for face in ((k, n, 6 + n, 6 + k), (6 + k, 6 + n, 12)):
                self._face([verts[i] for i in face], [(points[i][0] + ou, points[i][1] + ov) for i in face], slot)[self.round] = 1
        return self

    def cut(self, at, normal=Z):
        """Splits all faces along a plane, so that marks can change there."""
        bm = self.bm
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=self.frame @ Vector(at), plane_no=Vector(normal), dist=1e-4)
        return self

    # Result

    def object(self, angle=32, shade=0.22, link=True):
        """Finishes the mesh: normals that keep flats flat, and marks of use in the vertex colours."""
        bm = self.bm
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        for name in self.mats:
            me.materials.append(surface.material(name))
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        me.set_sharp_from_angle(angle=math.radians(angle))
        heads, sharp = np.empty(len(me.polygons), np.int32), me.attributes.get('sharp_edge')
        me.attributes['round'].data.foreach_get('value', heads)
        if sharp and heads.any():
            sizes, edges, hard = np.empty(len(me.polygons), np.int32), np.empty(len(me.loops), np.int32), np.empty(len(me.edges), bool)
            me.polygons.foreach_get('loop_total', sizes)
            me.loops.foreach_get('edge_index', edges)
            sharp.data.foreach_get('value', hard)
            hard[edges[np.repeat(heads, sizes) > 0]] = False
            sharp.data.foreach_set('value', hard)
        mod = ob.modifiers.new('normals', 'WEIGHTED_NORMAL')
        mod.mode, mod.weight, mod.keep_sharp, mod.thresh = 'FACE_AREA', 50, True, 0.01
        graph = bpy.context.evaluated_depsgraph_get()
        done = bpy.data.meshes.new_from_object(ob.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
        ob.modifiers.clear()
        ob.data = done
        done.name = self.name
        bpy.data.meshes.remove(me)
        done.attributes.remove(done.attributes['round'])
        self._shade(done, shade)
        bm.free()
        if not link:
            bpy.context.scene.collection.objects.unlink(ob)
        return ob

    def _shade(self, me, reach, rays=24):
        """Marks for the engine: red is where edges lose their paint, green is dirt in corners, alpha is how much of the
        light around it a place receives. Occlusion counts over a short distance only. Long faces take none, because it
        would blend from their corners over all of them."""
        surface.colours(me)
        n = len(me.vertices)
        co = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        cn = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
        vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi)
        tree = BVHTree.FromPolygons([tuple(c) for c in co], [tuple(p.vertices) for p in me.polygons])
        g = (math.sqrt(5) - 1) / 2
        dirs = [Vector((math.sqrt(1 - z * z) * math.cos(2 * math.pi * g * i), math.sqrt(1 - z * z) * math.sin(2 * math.pi * g * i), z))
                for i, z in ((i, math.sqrt((i + 0.5) / rays)) for i in range(rays))]
        cache, value = {}, np.ones(len(me.loops), np.float32)
        for p in me.polygons:
            round_ = [co[v] for v in p.vertices]
            soft = min(1.0, max(0.0, (max(math.dist(a, b) for a, b in zip(round_, round_[1:] + round_[:1])) - 0.15) / 0.4))
            for li in p.loop_indices:
                normal = Vector(cn[li])
                key = (vi[li], round(normal.x, 1), round(normal.y, 1), round(normal.z, 1))
                if key not in cache:
                    m = facing((0, 0, 0), normal).to_3x3()
                    origin = Vector(co[vi[li]]) + normal * 0.004
                    hit = 0.0
                    for d in dirs:
                        dist = tree.ray_cast(origin, m @ d, reach)[3]
                        if dist is not None:
                            hit += 1 - dist / reach * 0.6
                    cache[key] = 1 - hit / rays
                value[li] = 1 - (1 - max(0.30, cache[key])) * (1 - soft)
        marks = np.zeros((len(value), 4), np.float32)
        edge = me.attributes.get('edge')
        if edge:
            worn = np.empty(len(me.polygons), np.int32)
            edge.data.foreach_get('value', worn)
            size = np.empty(len(me.polygons), np.int32)
            me.polygons.foreach_get('loop_total', size)
            marks[:, 0] = np.repeat(worn, size) / 100 * np.clip(value * 1.5 - 0.5, 0, 1)
            me.attributes.remove(edge)
        marks[:, 1] = np.clip((0.92 - value) * 1.3, 0, 1)
        marks[:, 3] = value
        me.color_attributes['Color'].data.foreach_set('color', marks.ravel())
