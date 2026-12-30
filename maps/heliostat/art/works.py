"""What all recipes of Heliostat share: the shape, its circles and its few plain colours.
Everything is written in Blender's axes: x east, y north, z up. `flip` turns a point of the game into one of these."""
import json
import math
import os
import random
import bpy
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
    """Walls reach a little below the floors that they stand on, so that nobody sees light through the joint."""
    lows = (BOWL, 0.0, UPPER, TOP)
    return [(s, n, [v - Z * deep if abs(n.z) < 0.5 and min(abs(v.z - z) for z in lows) < 1e-3 and v.z < max(q.z for q in poly) - 0.05 else v for v in poly]) for s, n, poly in faces]


def upright(s, n, at):
    return abs(n.z) < 0.5


def level(s, n, at):
    return n.z > 0.5


def dim(ob, share=0.3):
    """Little light reaches the bottom of a joint. No light map is fine enough to know that, so the probes light it."""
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


def bed(name, deep=0.03, grow=0.05):
    """Sand below the stones of a floor. It reaches under the next floor, so that no sky shows between two of them."""
    out = []
    for s in place.find(name):
        for n, poly in s.sides:
            if n.z > 0.999:
                out.append([v - Z * deep for v in beyond(poly, grow)])
    if out:
        dim(sheet('bed', out, 'joint'))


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
        if len(tidy) > 2 and area(tidy).z > 0.02:
            done.append(tidy)
    return done


def lamp(at, normal):
    """A small lamp on a wall. The normal says where it looks."""
    kit.place('lamp_bulkhead', at, math.degrees(math.atan2(normal.y, normal.x)) - 90, 1.5, lod=1)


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
    plain('eye', '#ffdfae', 0.4, 0.0, 6.0)
    plain('enamel_dark', '#20262b', 0.3)
    plain('oculus', '#ffdfae', 0.4, 0.0, 2.2)
