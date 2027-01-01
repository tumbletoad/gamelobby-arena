"""What all recipes of Heliostat share: the shape, its circles and its few plain colours.
Everything is written in Blender's axes: x east, y north, z up. `flip` turns a point of the game into one of these."""
import json
import math
import os
import random
import bpy
import numpy as np
from mathutils import Matrix, Vector
from lib import kit, light, scene, surface
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, turn
from lib.place import *
from lib.place import Place

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, 'place.json'), encoding='utf8') as f:
    PLACE = json.load(f)
place = Place(os.path.join(HERE, '..', 'generated', 'level.json'))
rng = random.Random(7)
_skin = place.skin
place.skin = lambda name, faces, *rest, **more: _skin(name, hem(faces), *rest, **more)

# The numbers of plan.ts and layout.ts.
UPPER, TOP, BOWL = 4.5, 9.0, -2.0
TOWER = Vector((1, -1, 0))
DISH, RIM, FLAT = Vector((-2.5, 17, 0)), 8.5, 4.5
GREAT, FACE, SILL, HIGH, PARTS = Vector((-2, -13, 0)), 44.0, 39.5, 27.0, 10
LIGHT = 4.0                                                             # radius of the lit floor
HOURS, COURSES = 32, (0.0, 0.62, 1.9)                                   # the stones around the Dish and how far their courses reach from its rim


def compass(degrees, r=1.0, z=0.0, at=Vector((0, 0, 0))):
    """A point on a circle. Degrees count from the east over the south, as in layout.ts."""
    a = math.radians(degrees)
    return Vector((at.x + r * math.cos(a), at.y - r * math.sin(a), z))


# The great mirror stands on a part of a circle, in ten straight pieces.

def arc(r, i, z=0.0):
    a = math.radians(-42 + 74 * i / PARTS)
    return Vector((GREAT.x + r * math.sin(a), GREAT.y + r * math.cos(a), z))


def along(r, i, z=0.0):
    """Like arc, but on the straight line between two whole corners."""
    k = min(PARTS - 1, int(i))
    return arc(r, k, z).lerp(arc(r, k + 1, z), i - k)


def piece(r, i):
    """The frame of a straight piece: x along it, y up from the yard, z to the middle of the map. And its length."""
    a, b = arc(r, i), arc(r, i + 1)
    m = facing((a + b) / 2, (GREAT - (a + b) / 2).normalized())
    return m, (b - a).length


def side(k, r=7.5, at=TOWER, sides=8):
    """The frame of a side of the tower: x along it, y up from the yard, z outwards. And its half width."""
    c = compass(k * 360 / sides, r, 0, at)
    return facing(c, (c - at).normalized()), r * math.tan(math.pi / sides)


def hem(faces, deep=0.03):
    """Walls reach a little below the floors that they stand on, so that nobody sees light through the joint. Where no floor lies before a wall, the one below
    it goes on in the same plane, and both would claim the same pixels."""
    lows = (BOWL, 0.0, UPPER, TOP)

    def floor(n, poly):
        low = min(v.z for v in poly)
        foot = [v + n * 0.06 for v in poly if v.z < low + 0.01]
        return any(place.ground(*a.lerp(b, t)[:2], low + 0.5)[0] > low - 0.1 for a, b in zip(foot, foot[1:] + foot[:1]) for t in (0.03, 0.25, 0.5, 0.75, 0.97))
    return [(s, n, [v - Z * deep if min(abs(v.z - z) for z in lows) < 1e-3 and v.z < max(q.z for q in poly) - 0.05 else v for v in poly] if abs(n.z) < 0.5 and floor(n, poly) else poly) for s, n, poly in faces]


def reach(faces, top, by=0.021):
    """Walls that end at `top` below a deck go on to its drawn underside, which lies two centimetres above the solid one. Nobody sees light through the joint then."""
    return [(s, n, [v + Z * by if abs(n.z) < 0.5 and abs(v.z - top) < 1e-3 else v for v in poly]) for s, n, poly in faces]


DADO = 2.2


def below(at, floors=(0.0, UPPER, TOP)):
    """How high a point stands above the floor under it, one of the levels where people walk."""
    return at.z - max((z for z in floors if z <= at.z + 0.01), default=0.0)


def stone_or_dado(mat, pale='limewash', high=DADO):
    """Walls are pale and calm up to above the head of a runner. The suit of a runner is dark, so in shade only a wall that is brighter than
    cut stone shows all eight colours."""
    return lambda s, n, at: pale if abs(n.z) < 0.5 and s.high.z > at.z and below(at) < high and at.z > -0.1 else mat


def scribed(p, n, poly, top, cap):
    """The foot of a wall that is no whole rectangle, for example beside a slope. It gets no panel. The joints and the dark line of the panels are laid
    on its stone, as far as it reaches."""
    m, w, h = flat(n, poly)
    if w < 0.35 or area(poly).length < 0.6:
        return
    q, along = [m.inverted() @ v for v in poly], Vector((-n.y, n.x, 0))

    def reach(axis, at):
        """How far the piece reaches along the other axis where this one is `at`."""
        found = [a[1 - axis] + (b[1 - axis] - a[1 - axis]) * (at - a[axis]) / (b[axis] - a[axis]) for a, b in zip(q, q[1:] + q[:1]) if min(a[axis], b[axis]) <= at <= max(a[axis], b[axis]) and abs(b[axis] - a[axis]) > 1e-6]
        return (min(found), max(found)) if len(found) > 1 else (0, 0)

    line = top - m.translation.z
    has = cap and line <= h / 2 + 0.01
    if has:
        # A slope may cut the line, so it ends where its shorter edge ends.
        (a, b), (c, d) = reach(1, line - 0.002), reach(1, line - 0.09)
        a, b = max(a, c), min(b, d)
        if b - a > 0.1:
            p.box((b - a, 0.09, 0.05), ((a + b) / 2, line - 0.045, 0.002), cap, 0.008, m, skip='-z')
    # Joints stand at the same places on all pieces of a wall.
    zero, sign = m.translation.dot(along), 1 if (m.to_3x3() @ Vector((1, 0, 0))).dot(along) > 0 else -1
    for i in range(math.ceil((zero - w / 2) / 1.8), math.floor((zero + w / 2) / 1.8) + 1):
        x = (i * 1.8 - zero) * sign
        if abs(x) > w / 2 - 0.12:
            continue
        low, high = reach(0, x)
        high = min(high, line - 0.09) if has else high
        if high - low > 0.3:
            p.box((0.012, high - low, 0.004), (x, (low + high) / 2, 0.001), 'joint', 0, m, skip='-z -x +x -y +y')


def dado(faces, foot=None, high=DADO, pale='limewash', cap='glaze_petrol', out=0.016):
    """Smooth panels along the foot of walls under a line of dark glaze, within three centimetres of the collision. Boots, sand and shoulders
    have taken the paint off at the floor and at the corners."""
    p, corners = Part('dado'), []
    for s, n, poly in faces:
        if abs(n.z) > 0.3:
            continue
        for z0 in ((foot,) if foot is not None else (0.0, UPPER)):
            q = cut(poly, Z, z0)[1]
            q = q and cut(q, Z, z0 + high)[0]
            if not q:
                continue
            m, w, h = flat(n, q)
            # Only a whole rectangle that starts at the floor gets a panel.
            if w < 0.35 or h < high - 0.05 or abs(w * h - area(q).length / 2) > 0.03 or min(v.z for v in q) > z0 + 0.05:
                scribed(p, n, q, z0 + high, cap)
                continue
            corners += [m @ Vector((s_ * w / 2, 0, 0)) for s_ in (-1, 1)]
            tall = h - 0.09
            p.box((w - 0.004, tall, 0.05), (0, -0.045, out - 0.025), pale, 0.006, m, skip='-z -y +z')
            # The front is a grid, so that its age can change along it.
            inner = w - 0.012
            k = max(1, math.ceil((inner - 1.0) / 0.9)) if inner > 1.3 else 1
            xs = [0, 0.16, 0.5, *(0.5 + (inner - 1.0) * i / k for i in range(1, k)), inner - 0.5, inner - 0.16, inner] if inner > 1.3 else [0, inner / 3, inner * 2 / 3, inner]
            ys = [0, 0.1, 0.26, 0.5, 1.0, tall - 0.006]
            slot, (ou, ov) = p._slot(pale), p._origin(pale)
            points = [[p.bm.verts.new(m @ Vector((x - inner / 2, y - h / 2, out))) for x in xs] for y in ys]
            for j in range(len(ys) - 1):
                for i in range(len(xs) - 1):
                    p._face([points[j][i], points[j][i + 1], points[j + 1][i + 1], points[j + 1][i]], [(xs[u] + ou, ys[v] + ov) for u, v in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))], slot)
            # Long walls are made of plates.
            for i in range(1, round(w / 1.8) if w > 2.6 else 1):
                p.box((0.012, tall - 0.01, 0.004), (w * i / round(w / 1.8) - w / 2, -0.045, out + 0.001), 'joint', 0, m, skip='-z -x +x -y +y')
            if cap:
                p.box((w + 2 * out - 0.006, 0.09, 0.05), (0, h / 2 - 0.045, 0.002), cap, 0.008, m, skip='-z')
    if not p.bm.faces:
        return

    def age(at, n):
        up = below(at)
        near = min(((c - at).xy.length for c in corners if abs(c.z - at.z) < 2.5), default=9)
        # Uneven along the wall, the same in every build.
        some = 0.5 + 0.25 * math.sin(at.x * 1.7 + at.y * 2.3) + 0.25 * math.sin(at.x * 0.6 - at.y * 0.9 + 1)
        foot_ = max(0, 1 - up / (0.22 + 0.3 * some))
        corner = max(0, 1 - near / 0.3) * max(0, 1 - max(0, up - 0.6) / 1.4) * (0.35 + 0.5 * some)
        return max(foot_ * (0.5 + 0.35 * some), corner), max(0.65 * max(0, 1 - up / (0.5 + 0.5 * some)), corner * 0.6), 0
    surface.mark(p.object(), age)


def deck(name, faces, under=0.02):
    """A floor of iron plates. It stops every shot, so nobody may look through it. Pale plates close it from below as well, near its lower face,
    where the marks of shots lie, and the joists stand out of them."""
    place.skin(name, [f for f in faces if f[1].z > 0.5], 'tread_deck', lift=-0.004)
    sheet(name + '_under', [[v - n * under for v in poly] for s, n, poly in faces if n.z < -0.5], 'iron_bone')


def upright(s, n, at):
    return abs(n.z) < 0.5


def level(s, n, at):
    return n.z > 0.5


def dim(ob, share=0.62):
    """Joints are wide, shallow and hardly darker than the stone. A thin black line breaks into dashes from afar. Less light reaches their bottom. No light map is fine enough to know that, so the probes light it."""
    ob['light'] = 'probe'
    layer = surface.colours(ob.data)
    for c in layer.data:
        c.color = (*c.color[:3], share)
    return ob


def quiet(ob):
    """The bevels of a floor take their light as its top does. The low sun would turn every edge that looks at it into a line of gold."""
    me = ob.data
    normals = [n.vector.copy() for n in me.corner_normals]
    for poly in me.polygons:
        if 0.5 < poly.normal.z < 0.999:
            for li in poly.loop_indices:
                normals[li] = Z
    me.normals_split_custom_set(normals)
    return ob


def beyond(poly, grow):
    """A level outline (convex, seen from above) whose sides move out by `grow` wherever another floor of the same height goes on."""
    z = poly[0].z
    out = [Vector((x, y, z)) for x, y in ((-90, -90), (90, -90), (90, 90), (-90, 90))]
    for a, b in zip(poly, poly[1:] + poly[:1]):
        if (b - a).length < 1e-6:
            continue
        n = (b - a).cross(Z).normalized()
        near = [a.lerp(b, t) + n * 0.06 for t in (0.03, 0.25, 0.5, 0.75, 0.97)]
        met = sum(abs(place.ground(q.x, q.y, z + 0.9)[0] - z) < 0.02 for q in near)
        # Where only a part of the side has a neighbour, the bed would show as a dark line along the rest of it.
        out = cut(out, n, a.dot(n) + (grow if met == len(near) else 0.003 if met else 0))[0]
    return out


BED = 0.012


def bed(name, deep=BED, grow=0.05):
    """Sand below the stones of a floor. It reaches under the next floor, so that no sky shows between two of them."""
    out = []
    for s in place.find(name):
        for n, poly in s.sides:
            if n.z > 0.999:
                out.append([v - Z * deep for v in beyond(poly, grow)])
    if out:
        dim(sheet('bed', out, 'joint'))


def cores(*names):
    """A dark body inside every thick wall. Two skins that meet in a corner leave a seam of less than a pixel, and the bright sky must not shine through it.
    Where two solids touch their bodies touch as well, behind every face that one sees they stay six centimetres back."""
    import bmesh
    for s in place.find(*names):
        if s.kind in place.clear or s.high.z - s.low.z < 0.4:
            continue
        back = []
        for n, poly in s.sides:
            pieces = [poly]
            for o in place.solids:
                if o is not s and o.kind not in place.clear:
                    pieces = [q for p in pieces for q in o.hides(n, p)]
            back.append(0.0 if sum(area(q).length for q in pieces) < 0.02 * area(poly).length else 0.06)
        bm, seen = bmesh.new(), []
        for v in (v for n, poly in s.sides for v in poly):
            if any((v - w).length < 1e-3 for w in seen):
                continue
            seen.append(v)
            near = [(n, b) for (n, poly), b in zip(s.sides, back) if any((v - w).length < 1e-3 for w in poly)]
            step = np.linalg.lstsq(np.array([n[:] for n, b in near]), np.array([-b for n, b in near]), rcond=None)[0]
            bm.verts.new(v + Vector(step))
        bmesh.ops.convex_hull(bm, input=bm.verts)
        me = bpy.data.meshes.new('core')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(surface.material('core'))
        surface.colours(me)
        ob = scene.link(bpy.data.objects.new('core', me))
        surface.box_uv(ob)
        ob['light'] = 'probe'


def beside(poly, ring):
    """What is left of an outline outside a convex ring, both counter-clockwise from above. Each part follows the ring as one line,
    where `without` would leave a star of slivers."""
    n, sides = len(ring), []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        out = Vector((b.y - a.y, a.x - b.x, 0)).normalized()
        # Half a millimetre narrower, so that a slab that only touches it stays whole.
        sides.append((out, a.dot(out) - 5e-4))

    def on(p):
        """The side of the ring that a point lies on."""
        return min(range(n), key=lambda i: (p - ring[i].lerp(ring[(i + 1) % n], max(0, min(1, (p - ring[i]).dot(ring[(i + 1) % n] - ring[i]) / max((ring[(i + 1) % n] - ring[i]).length_squared, 1e-9))))).length)
    chains, chain, met = [], [], False
    for a, b in zip(poly, poly[1:] + poly[:1]):
        t0, t1 = 0.0, 1.0
        for out, d in sides:
            u, v = a.dot(out) - d, b.dot(out) - d
            if u > 0 and v > 0:
                t1 = -1
            elif u > 0:
                t0 = max(t0, u / (u - v))
            elif v > 0:
                t1 = min(t1, u / (u - v))
        if t1 - t0 < 1e-6:
            chain.append(a)
            continue
        met = True
        if t0 > 0:
            chain += [a, a.lerp(b, t0)]
        if chain:
            chains.append(chain)
        chain = [a.lerp(b, t1)] if t1 < 1 else []
    if not met:
        return [poly]
    if chain:
        # The first chain goes on where the last one ends.
        if chains and (chains[0][0] - poly[0]).length < 1e-6:
            chains[0] = chain + chains[0]
        else:
            chains.append(chain)
    done = []
    for c in chains:
        k, last, bent = on(c[-1]), on(c[0]), list(c)
        while k != last:
            bent.append(ring[k])
            k = (k - 1) % n
        # A point on a corner of the ring lies on two of its sides. The wrong one would lead all the way around.
        if 0 < area(bent).z <= area(poly).z + 1e-4:
            c = bent
        tidy = [p for p, q in zip(c, c[1:] + c[:1]) if (p - q).length > 1e-3]
        # Where a side runs along the ring, a hair of the outline is left there. It goes out and comes straight back.
        tidy = [p for o, p, q in zip(tidy[-1:] + tidy, tidy, tidy[1:] + tidy[:1]) if (p - o).normalized().dot((q - p).normalized()) > -0.999]
        if len(tidy) > 2 and area(tidy).z > 0.02:
            done.append(tidy)
    return done


def lamp(at, normal):
    """A small lamp on a wall. The normal says where it looks."""
    kit.place('lamp_bulkhead', at, math.degrees(math.atan2(normal.y, normal.x)) - 90, 1.5, lod=2)


def fill(at, size, watts, color='#ffd2a0'):
    """Soft light from above that no lamp shows: what a room of this height scatters by itself."""
    lamp_ = bpy.data.lights.new('fill', 'AREA')
    lamp_.shape, lamp_.size, lamp_.size_y, lamp_.energy, lamp_.color = 'RECTANGLE', *size, watts, surface.linear(color)[:3]
    ob = scene.link(bpy.data.objects.new('fill', lamp_))
    ob.location = at
    ob.visible_camera = False
    return ob


def materials():
    """Has to run after scene.reset() and before anything is built."""
    looks(PLACE['looks'])
    # These get their look from scenery.ts. In a bake a mirror throws light on as metal does.
    plain('mirror', '#c9d2d6', 0.02, 1.0)
    plain('wheel', '#FFD02E', 0.38)
    plain('mirror_far', '#dfe8ee', 0.06, 1.0)
    # Sand in the shade of a far mirror. The shadow map ends long before the plain does.
    plain('mirror_shade', '#4c4444', 1.0)
    plain('rut', '#a8927c', 1.0)
    plain('core', '#1d1a17', 1.0)
    plain('eye', '#ffdfae', 0.4, 0.0, 6.0)
    plain('enamel_dark', '#20262b', 0.3)
    plain('oculus', '#ffdfae', 0.4, 0.0, 2.2)
