"""The shape of a map as something to build on: every solid of generated/level.json as flat faces, the parts of them that
one can see, and skins, paving, paint and age that follow them.

    from lib.place import Place
    place = Place('maps/heliostat/generated/level.json')
    place.skin('walls', place.faces('tower/hearth'), lambda s, n, at: 'limestone_block' if abs(n.z) < 0.5 else None)

All coordinates are Blender's: x east, y north, z up. `flip` turns a point of the game into one of these."""
import json
import math
import random
import bpy
from mathutils import Matrix, Vector
from . import scene, surface
from .mesh import Part, Z, facing, turn

TINY = 1e-5
SKIN = 0.004                                                            # decals float this far above what they mark


def flip(p):
    """From the axes of the game to those of Blender."""
    return Vector((p[0], -p[2], p[1]))


# Flat convex pieces

def area(poly):
    """Twice the area as a vector along the normal."""
    out = Vector((0, 0, 0))
    for a, b in zip(poly[1:], poly[2:]):
        out += (a - poly[0]).cross(b - poly[0])
    return out


def middle(poly):
    return sum(poly, Vector((0, 0, 0))) / len(poly)


def cut(poly, n, d):
    """Splits a piece by the plane n.p = d. Returns the parts below and above it, None where nothing is left."""
    far = [p.dot(n) - d for p in poly]
    if max(far) < 1e-4:
        return poly, None
    if min(far) > -1e-4:
        return None, poly
    low, high = [], []
    for i, p in enumerate(poly):
        q, a, b = poly[(i + 1) % len(poly)], far[i], far[(i + 1) % len(poly)]
        if a <= 1e-6:
            low.append(p)
        if a >= -1e-6:
            high.append(p)
        if a * b < 0 and abs(a) > 1e-6 and abs(b) > 1e-6:
            m = p.lerp(q, a / (a - b))
            low.append(m)
            high.append(m)
    return low if len(low) > 2 else None, high if len(high) > 2 else None


class Solid:
    """A convex block. `move` places a moving part, whose solids are written around its own origin."""

    def __init__(self, raw, move=None):
        self.name, self.kind, self.blocks = raw.get('name', ''), raw['surface'], raw['blocks']
        planes = raw['planes']
        self.planes = []
        for i in range(raw['faces']):
            x, y, z, d = planes[4 * i:4 * i + 4]
            n = Vector((x, -z, y))
            if move:
                n = move.to_3x3() @ n
                d += n.dot(move.translation)
            self.planes.append((n, d))
        self.sides = []
        for i, (n, d) in enumerate(self.planes):
            m = facing(n * d, n)
            poly = [m @ Vector((a * 500, b * 500, 0)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            for k, (o, e) in enumerate(self.planes):
                if k != i and poly:
                    poly = cut(poly, o, e)[0]
            if poly and area(poly).length > TINY:
                self.sides.append((n, poly))
        points = [p for _, q in self.sides for p in q]
        self.low = Vector([min(p[i] for p in points) for i in range(3)])
        self.high = Vector([max(p[i] for p in points) for i in range(3)])

    def hides(self, n, poly):
        """The parts of a piece that this solid does not cover, when it lies right in front of it."""
        eps = n * 2e-3
        low, high = [min(p[i] for p in poly) for i in range(3)], [max(p[i] for p in poly) for i in range(3)]
        if any(high[i] < self.low[i] - 0.003 or low[i] > self.high[i] + 0.003 for i in range(3)):
            return [poly]
        kept, rest = [], poly
        for o, d in self.planes:
            e = d - o.dot(eps) - 1e-4
            inside, outside = cut(rest, o, e) if abs(o.dot(n)) < 0.9999 else ((rest, None) if o.dot(rest[0]) <= e else (None, rest))
            if inside is None or area(inside).length < TINY:
                return [poly]
            if outside is not None and area(outside).length > TINY:
                kept.append(outside)
            rest = inside
        return kept


class Place:
    """All still solids of a map. `clear` names the kinds that hide nothing behind them."""

    def __init__(self, path, clear=('glass', 'grate')):
        with open(path, encoding='utf8') as f:
            self.level = json.load(f)
        self.solids = [Solid(s) for s in self.level['solids'] if s['blocks'] != 1]
        self.clear = clear
        self.done = set()
        self.rng = random.Random(7)

    def find(self, *starts):
        """Solids whose name begins with one of these. A name that ends in $ has to fit exactly."""
        return [s for s in self.solids if any(s.name == q[:-1] if q.endswith('$') else s.name.startswith(q) for q in starts)]

    def faces(self, *starts, keep=None, all=False):
        """[(solid, normal, piece)] that can be seen, and remembers their solids as dressed. keep(solid, normal, middle) picks some."""
        out = []
        for s in self.find(*starts):
            self.done.add(s.name)
            out += self.seen(s, keep, all)
        return out

    def seen(self, s, keep=None, all=False):
        out = []
        for n, poly in s.sides:
            if keep and not keep(s, n, middle(poly)):
                continue
            pieces = [poly]
            if not all:
                for o in self.solids:
                    if o is not s and (o.kind not in self.clear or s.kind in self.clear):
                        pieces = [q for p in pieces for q in o.hides(n, p)]
                        if not pieces:
                            break
            out += [(s, n, p) for p in pieces]
        return out

    def left(self):
        """Solids that no recipe has dressed yet."""
        return [s for s in self.solids if s.name not in self.done]

    def ground(self, x, y, top=100.0):
        """Height and normal of the highest solid below (x, y, top)."""
        best, normal = -1e9, Z
        for s in self.solids:
            if not (s.low.x - 0.01 <= x <= s.high.x + 0.01 and s.low.y - 0.01 <= y <= s.high.y + 0.01):
                continue
            low, high, n0 = -1e9, 1e9, Z
            for n, d in s.planes:
                rest = d - n.x * x - n.y * y
                if abs(n.z) < 1e-9:
                    if rest < -1e-4:
                        high = -1e9
                elif n.z > 0:
                    if rest / n.z < high:
                        high, n0 = rest / n.z, n
                else:
                    low = max(low, rest / n.z)
            if low < high and high <= top + 1e-3 and high > best:
                best, normal = high, n0
        return best, normal

    # Skins

    def skin(self, name, faces, mat, cuts=(), see=None, uv=None, step=0.0, lift=0.0, **props):
        """One mesh from faces. mat is a surface or mat(solid, normal, middle) that names it or None. Walls are cut at the heights
        in cuts and floors into cells of `step`, so that marks can change there. see(point, normal) gives wear, dirt and water.
        uv(point, normal, solid) gives texture coordinates in metres, else the side a face looks at decides."""
        verts, polys, mats, slots, index, own = [], [], [], {}, {}, []
        for s, n, poly in faces:
            pieces = [poly]
            if abs(n.z) < 0.98:
                for z in cuts:
                    pieces = [q for p in pieces for q in cut(p, Z, z) if q]
            if step and abs(n.z) > 0.5:
                for axis in (0, 1):
                    e = Vector((1, 0, 0)) if axis == 0 else Vector((0, 1, 0))
                    lo, hi = min(p[axis] for p in poly), max(p[axis] for p in poly)
                    for k in range(math.ceil(lo / step), math.ceil(hi / step)):
                        pieces = [q for p in pieces for q in cut(p, e, k * step) if q]
            for p in pieces:
                if area(p).length < 1e-4:
                    continue
                surf = mat(s, n, middle(p)) if callable(mat) else mat
                if surf is None:
                    continue
                ring = []
                for v in p:
                    v = v + n * lift
                    key = (*(round(c, 4) for c in v), *(round(c, 2) for c in n))
                    if key not in index:
                        index[key] = len(verts)
                        verts.append(v)
                    if not ring or index[key] != ring[-1]:
                        ring.append(index[key])
                if len(ring) > 2 and ring[0] == ring[-1]:
                    ring.pop()
                if len(set(ring)) < 3:
                    continue
                polys.append(ring)
                own.append(s)
                mats.append(slots.setdefault(surf, len(slots)))
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], polys)
        for m in slots:
            me.materials.append(surface.material(m))
        me.polygons.foreach_set('material_index', mats)
        surface.colours(me)
        ob = scene.link(bpy.data.objects.new(name, me))
        surface.box_uv(ob)
        if uv:
            layer = me.uv_layers['UVMap']
            for poly, s in zip(me.polygons, own):
                for li in poly.loop_indices:
                    layer.data[li].uv = uv(me.vertices[me.loops[li].vertex_index].co, poly.normal, s)
        if see:
            surface.mark(ob, see)
        for k, v in props.items():
            ob[k] = v
        return ob


# Meshes that stand in several places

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


def sheet(name, quads, mat, uv=None, m=None, **props):
    """Loose flat quads with one surface, for glass, gratings and paint. Texture coordinates in metres unless given."""
    me = bpy.data.meshes.new(name)
    size = [len(q) for q in quads]
    start = [sum(size[:i]) for i in range(len(size))]
    me.from_pydata([p for q in quads for p in q], [], [tuple(range(a, a + n)) for a, n in zip(start, size)])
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


# Stone floors

def flagstones(p, outlines, top, mat, thick=0.05, gap=0.008, bevel=0.007, rng=None, m=None, sink=0.0025):
    """One slab per outline (convex, seen from above). `tones` gives each its own colour afterwards."""
    rng = rng or random.Random(3)
    for o in outlines:
        poly = inset([Vector((*q[:2], 0)) for q in o], gap / 2)
        if poly and area(poly).length > 0.02:
            z = top - thick / 2 - rng.uniform(0, sink)
            p.slab([(q.x, q.y) for q in poly], thick, (m or Matrix.Identity(4)) @ Matrix.Translation((0, 0, z)), mat, bevel, back=False)


def inset(poly, d):
    """A flat convex outline with every side moved in by d."""
    up = area(poly)
    if up.length < 1e-9:
        return None
    up.normalize()
    out = poly
    for a, b in zip(poly, poly[1:] + poly[:1]):
        if (b - a).length < 1e-6:
            continue
        n = (b - a).cross(up).normalized()
        out = cut(out, n, a.dot(n) - d)[0]
        if not out:
            return None
    return out


def grid(area_, size, holes=(), bond=False, keep=None):
    """Outlines of slabs on x, y = (x0, y0, x1, y1), cut to the convex outline `keep` and around convex holes."""
    x0, y0, x1, y1 = area_
    out, row, y = [], 0, y0
    while y < y1 - 1e-6:
        x = x0 - (size[0] / 2 if bond and row % 2 else 0)
        while x < x1 - 1e-6:
            a, b, c, d = max(x, x0), y, min(x + size[0], x1), min(y + size[1], y1)
            if c - a > 1e-6:
                pieces = [[Vector((a, b, 0)), Vector((c, b, 0)), Vector((c, d, 0)), Vector((a, d, 0))]]
                if keep:
                    pieces = [q for q in (within(r, keep) for r in pieces) if q]
                for h in holes:
                    pieces = [q for r in pieces for q in without(r, h)]
                out += pieces
            x += size[0]
        y += size[1]
        row += 1
    return out


def _sides(outline):
    pts = [Vector((*q[:2], 0)) for q in outline]
    if area(pts).z < 0:
        pts.reverse()
    for a, b in zip(pts, pts[1:] + pts[:1]):
        n = Vector((b.y - a.y, a.x - b.x, 0)).normalized()
        yield n, a.dot(n)


def within(poly, outline):
    """The part of a flat piece inside a convex outline."""
    for n, d in _sides(outline):
        poly = cut(poly, n, d)[0]
        if not poly:
            return None
    return poly


def without(poly, outline):
    """The parts of a flat piece outside a convex outline."""
    out, rest = [], poly
    for n, d in _sides(outline):
        rest, over = cut(rest, n, d)
        if over:
            out.append(over)
        if not rest:
            return [poly]
    return out


def tones(ob, near=None, spread=0.42, rng=None):
    """No two slabs have the same colour. near(at) adds (dirt, water) by place."""
    me, m = ob.data, ob.matrix_world
    rng = rng or random.Random(11)
    seen, parent = {}, list(range(len(me.vertices)))                    # slabs are separate islands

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
            dirt, wet = near(m @ me.vertices[me.loops[li].vertex_index].co) if near else (0, 0)
            old = layer.data[li].color
            layer.data[li].color = (old[0], max(old[1], t, min(dirt, 1)), max(0, min(1, wet)), old[3])
    return ob


# Age and paint

def grime(low, high, foot=0.72, head=0.5, floor=0.12):
    """Marks of a wall: splash and dust at its foot, dirt below its top."""
    def see(at, n):
        if abs(n.z) > 0.5:
            return 0, floor, 0
        return 0, max(0, foot * (1 - (at.z - low) / 0.55), head * (1 - (high - at.z) / 0.9)), 0
    return see


def decal(name, cell, m, size, tag='decal'):
    """A picture of a decal sheet on the plane of m: x right, y up, z out of the wall. cell is (left, bottom, right, top)."""
    spec = surface.index().get(name, {})
    w, h = spec.get('size', (spec.get('tile', 2),) * 2)
    a, b = size[0] / 2, size[1] / 2
    l, d, r, t = cell
    return sheet(tag, [[(-a, -b, SKIN), (a, -b, SKIN), (a, b, SKIN), (-a, b, SKIN)]], name, [[(l * w, d * h), (r * w, d * h), (r * w, t * h), (l * w, t * h)]], m)


def rust(at, normal, big=1.0, rng=random):
    c, r = rng.randrange(4), rng.randrange(2)
    return decal('decal_rust', (c / 4, r / 2, (c + 1) / 4, (r + 1) / 2), facing(Vector(at) - Z * 0.48 * big, normal), (0.5 * big, big), 'rust')


def leak(at, normal, big=1.0, rng=random):
    c = rng.randrange(4)
    return decal('decal_leak', (c / 4, 0, (c + 1) / 4, 1), facing(Vector(at) - Z * big, normal), (0.55 * big * rng.uniform(0.8, 1.5), 2 * big), 'leak')


SIGNS = {'hazard': (0, 0), 'chevron': (1, 0), 'double': (2, 0), 'arrow': (3, 0), 'bar': (0, 1), 'upright': (1, 1), 'ring': (2, 1), 'dot': (3, 1),
         'triangle': (0, 2), 'waves': (1, 2), 'sun': (2, 2), 'cross': (3, 2), 'corner': (0, 3), 'hatch': (1, 3), 'bars': (2, 3), 'dashes': (3, 3)}


def sign(what, m, size, paint='decal_marks'):
    """One painted sign. m comes from `facing(at, normal) @ turn('Z', degrees)`."""
    c, r = SIGNS[what]
    e = 0.004
    return decal(paint, (c / 4 + e, 1 - (r + 1) / 4 + e, (c + 1) / 4 - e, 1 - r / 4 - e), m, (size, size), 'sign')


# Colours of a map

def plain(name, color, rough=0.5, metal=0.0, glow=0.0):
    """A colour of one map without pictures. The model carries it into the game."""
    m = bpy.data.materials.new(name)
    m.use_fake_user = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*surface.linear(color), 1)
    p.inputs['Roughness'].default_value, p.inputs['Metallic'].default_value = rough, metal
    if glow:
        p.inputs['Emission Color'].default_value, p.inputs['Emission Strength'].default_value = (*surface.linear(color), 1), glow
    return m


def tinted(name, tint='#ffffff', brightness=1.0):
    """Changes a surface for one map, as `tint` and `brightness` of the engine's SurfaceLook do. The scenery needs the same values,
    so that light that bounces has the colour one sees."""
    t = surface.material(name).node_tree
    socket = t.nodes['Principled BSDF'].inputs['Base Color']
    old = socket.links[0].from_socket
    mul = t.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = [c * brightness for c in surface.linear(tint)]
    t.links.new(old, mul.inputs[0])
    t.links.new(mul.outputs[0], socket)


def looks(table):
    """Applies the looks of a map, a table from its place.json that its scenery gives to the engine as well:
    {name: {surface, tint, brightness}}. A name of its own makes a second version of a surface."""
    # Copies first, or a tint of the original would come along.
    for name, look in table.items():
        if look.get('surface', name) != name:
            m = surface.material(look['surface']).copy()
            m.name = name
            m.use_fake_user = True
            m['surface'] = look['surface']                             # pack.mjs asks how large its picture is
    for name, look in table.items():
        tinted(name, look.get('tint', '#ffffff'), look.get('brightness', 1.0))


# Plates on the shape

def flat(n, poly, up=Z):
    """A frame in the middle of an upright rectangle with x to the right, y up and z out of it, and its width and height."""
    m = facing((0, 0, 0), n, up)
    back = m.inverted()
    points = [back @ p for p in poly]
    x0, x1, y0, y1 = min(p.x for p in points), max(p.x for p in points), min(p.y for p in points), max(p.y for p in points)
    m.translation = m @ Vector(((x0 + x1) / 2, (y0 + y1) / 2, points[0].z))
    return m, x1 - x0, y1 - y0


def stud(p, at, normal, d=0.034, mat='iron_green'):
    """A rivet of 18 triangles, for places that need hundreds."""
    if p.lod < 2:
        p.dome(at, normal, d, mat)


def clad(p, m, w, h, mat, frame=0.14, proud=0.012, cells=(1, 1), rivet=0.24, head=0.03, metal=None):
    """Riveted straps on a plate of w by h metres: around it and between its cells. The plate itself is the skin below. The straps end a few
    millimetres before its rim, so none of their sides lies in the plane of the next face."""
    metal = metal or mat
    if min(w, h) < frame * 2.2:
        return
    e = 0.004
    for i in range(cells[0] + 1):
        x = max(-w / 2 + frame / 2 + e, min(w / 2 - frame / 2 - e, -w / 2 + w * i / cells[0]))
        p.box((frame, h - 2 * e, proud + 0.01), (x, 0, proud / 2 - 0.005), mat, 0.003, m, grain='y', skip='-z')
        n = max(1, round((h - frame) / rivet))
        for k in range(n + 1):
            stud(p, m @ Vector((x, -h / 2 + frame / 2 + (h - frame) * k / n, proud)), m.to_3x3() @ Z, head, metal)
    for j in range(cells[1] + 1):
        y = max(-h / 2 + frame / 2 + e, min(h / 2 - frame / 2 - e, -h / 2 + h * j / cells[1]))
        long = (w - frame * (cells[0] + 1)) / cells[0]
        for i in range(cells[0]):
            x = -w / 2 + frame + long / 2 + i * (long + frame)
            p.box((long, frame, proud + 0.006), (x, y, proud / 2 - 0.005), mat, 0.003, m, skip='-z -x +x')
            n = max(1, round(long / rivet))
            for k in range(n):
                stud(p, m @ Vector((x - long / 2 + long * (k + 0.5) / n, y, proud - 0.002)), m.to_3x3() @ Z, head, metal)
