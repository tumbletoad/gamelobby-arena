"""What all recipes of Counterweight share: the shape, its two halves, and the few plain colours of this map.

Everything that belongs to a side is written once, as somebody sees it who stands on the own deck and faces the tower:
x metres from the middle of the tower to the own end, y metres to the right, z up. Tide's half has these axes in Blender.
Ember's half is the same after half a turn."""
import json
import math
import os
import random
import bpy
from mathutils import Matrix, Vector, noise
from lib import kit, light, scene, surface
from lib.mesh import Part, X, Y, Z, circle, facing, move, rect, turn
from lib.place import *
from lib.place import Place

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, 'place.json'), encoding='utf8') as f:
    PLACE = json.load(f)
place = Place(os.path.join(HERE, '..', 'generated', 'level.json'))
rng = random.Random(7)

# The numbers of plan.ts.
SUMP, WINCH, HEAD = -5.0, 0.0, 4.5
DECK, LONG, WIDE, HULL, NOTCH, MOST = 24.0, 7.0, 10.0, 13.0, 3.25, 6.5
WALL, EDGE, REAR, END, FAR, PIT, TOP = 12.0, 16.4, 31.6, 35.2, 14.0, 10.6, 22.0
LEDGE, BACK, COUNT = 9.5, 1.2, 3
CROWN, LONG_B, RAMP_B = HEAD + 0.6, 5.6, 1.5                               # the bridge
AXLE, GREAT, THICK = 34.5, 24.0, 1.2
JIB = AXLE - (AXLE - LEDGE) * 9.6 / 17                                  # where a leg of the frame passes over a counterweight
FLOOD = 4.95                                                            # where the water stands at the end of every round
# Oxblood is the colour of the machine: whatever moves, and what carries it. Everything that was built around it is blackened iron,
# so the red of a runner never stands before red at the height of the eyes.
RED, IRON, STONE, ASHLAR = 'iron_red', 'iron_ash', 'limestone', 'limestone_block'


class Half:
    def __init__(self, team):
        self.team, self.name = team, ('ember', 'tide')[team]
        self.m = Matrix.Rotation(math.pi, 4, 'Z') if team == 0 else Matrix.Identity(4)

    def put(self, name, at, spin=0, **more):
        """A part of the kit. It faces +y at 0 degrees."""
        return kit.place(name, self.m @ Vector(at), spin + (0 if self.team else 180), **more)


HALVES = (Half(0), Half(1))


def both(name, make, **props):
    """Builds a part once and stands it in both halves."""
    stand = share(name, make)
    return [stand(h.m, **props) for h in HALVES]


def flip(p):
    """From the axes of the game to those of Blender."""
    return Vector((p[0], -p[2], p[1]))


def moving(p, name, **props):
    """A part that scenery.ts moves. Its pivot is the origin, and it carries no light map."""
    ob = p.object()
    ob.name = name
    ob['moves'], ob['light'] = 1, 'gone'
    for k, v in props.items():
        ob[k] = v
    return ob


def soaked(z, low=0.32, more=0.06):
    """Stone below the last waterline never dries, and the deeper the darker. From half on it would stand in pools, also on a wall."""
    return 0 if z > FLOOD else low + more * min(1, (FLOOD - z) / 10)


def fill(at, size, watts, color='#fff0dc'):
    """Soft light from a ceiling, only in the bake. It stands for what the lamps and the pale stone scatter, so that nobody disappears in the dark."""
    lamp = bpy.data.lights.new('fill', 'AREA')
    lamp.shape, lamp.size, lamp.size_y, lamp.energy, lamp.color = 'RECTANGLE', *size, watts, surface.linear(color)[:3]
    ob = scene.link(bpy.data.objects.new('fill', lamp))
    ob.location, ob.visible_camera = at, False
    return ob


def wash(m, size, watts, color):
    """Soft light from a wall, only in the bake, out of the frame m as `facing` gives it. It stands for a lamp that hangs there."""
    ob = fill((0, 0, 0), size, watts, color)
    ob.matrix_world = m @ turn('X', 180)
    return ob


def upright(s, n, at):
    return abs(n.z) < 0.5


def level(s, n, at):
    return n.z > 0.5


def rivets(p, a, b, normal, step=0.25, d=0.036, mat=IRON, ends=True):
    """A row of rivets between two points."""
    a, b = Vector(a), Vector(b)
    n = max(1, round((b - a).length / step))
    for i in range(n + 1) if ends else range(1, n):
        stud(p, a.lerp(b, i / n), normal, d, mat)


def beam(p, a, b, h, w, mat=IRON, web=0.014, flange=0.022, up=Z, step=0.0):
    """A riveted I-section from a to b, h high along `up` and w wide."""
    a, b = Vector(a), Vector(b)
    d = b - a
    x = d.normalized()
    y = Vector(up).cross(x).normalized()
    z = x.cross(y)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = (a + b) / 2
    p.box((d.length, web, h - 2 * flange), (0, 0, 0), mat, 0, m, skip='-x +x -z +z')
    for s in (-1, 1):
        p.box((d.length, w, flange), (0, 0, s * (h - flange) / 2), mat, 0.004, m)
        if step:
            n = max(1, round(d.length / step))
            for i in range(n):
                q = -d.length / 2 + d.length * (i + 0.5) / n
                for k in (-1, 1):
                    stud(p, m @ Vector((q, k * w * 0.32, s * h / 2)), m.to_3x3() @ (Z * s), 0.036, mat)
    return m


def crib(p, c, w, d, high=0.94):
    """Baulks of oak stacked crosswise between four iron angles: a step for somebody who climbs. c lies on the floor below its middle."""
    n = 3
    t = high / n
    for i in range(n):
        z = 0.1 + t * (i + 0.5)
        for s in (-1, 1):
            p.box((w - 0.02, t, t - 0.008), c + Vector((0, s * (d / 2 - t / 2), z)), 'timber', 0.018, grain='x')
            p.box((t, d - 0.02 - 2 * t, t - 0.008), c + Vector((s * (w / 2 - t / 2 - 0.03), 0, z)), 'timber', 0.018, grain='y')
    p.box((w - 0.5, d - 0.5, high - 0.05), c + Z * (0.1 + high / 2), 'steel_dark', 0, skip='-z +z')
    for x in (-1, 1):
        for y in (-1, 1):
            q = c + Vector((x * w / 2, y * d / 2, 0.1 + high / 2))
            p.box((0.13, 0.014, high), q + Vector((-x * 0.06, y * 0.004, 0)), IRON, 0.004)
            p.box((0.014, 0.13, high), q + Vector((x * 0.004, -y * 0.06, 0)), IRON, 0.004)
            for i in range(n):
                stud(p, q + Vector((-x * 0.07, y * 0.011, t * (i - 1))), (0, y, 0), 0.05, IRON)
                stud(p, q + Vector((x * 0.011, -y * 0.07, t * (i - 1))), (x, 0, 0), 0.05, IRON)


def split(p, m, w, h, dice, relief=0.06, cell=0.17, margin=0.07, mat=STONE):
    """A face of stone as the wedge left it, in a drafted margin. m has its origin in the middle, x to the right, y up and z out.
    The margin lies `relief` behind the plane of m and nothing comes out further than that plane."""
    m = p.frame @ m
    slot, (ou, ov), seed = p._slot(mat), p._origin(mat), Vector((dice.uniform(0, 90), dice.uniform(0, 90), 0))

    def lines(size):
        n = max(3, round((size - 2 * margin) / cell))
        return [0.0, margin] + [margin + (size - 2 * margin) * (i + dice.uniform(-0.22, 0.22)) / n for i in range(1, n)] + [size - margin, size]
    xs, ys = lines(w), lines(h)
    grid_ = []
    for j, y in enumerate(ys):
        row = []
        for i, x in enumerate(xs):
            z = -relief
            if 1 < i < len(xs) - 2 and 1 < j < len(ys) - 2:
                q = Vector((x, y, 0)) + seed
                z += relief * max(0.05, min(1, 0.42 + 0.75 * noise.noise(q * 1.5) + 0.5 * noise.noise(q * 4.3)))
            px, py = x - w / 2, y - h / 2
            row.append((p.bm.verts.new(m @ Vector((px, py, z))), (px + ou, py + ov)))
        grid_.append(row)
    for j in range(len(ys) - 1):
        for i in range(len(xs) - 1):
            a, b, c, d = grid_[j][i], grid_[j][i + 1], grid_[j + 1][i + 1], grid_[j + 1][i]
            if i in (0, len(xs) - 2) or j in (0, len(ys) - 2):
                three = [(a, b, c, d)]
            else:
                three = [(a, b, c), (a, c, d)] if dice.random() < 0.5 else [(a, b, d), (b, c, d)]
            for f in three:
                p._face([v[0] for v in f], [v[1] for v in f], slot)


def stamp(p, what, m, size, paint='decal_marks_dark'):
    """A painted sign as a part of something that moves."""
    c, r = SIGNS[what]
    spec = surface.index().get(paint, {})
    w, h = spec.get('size', (spec.get('tile', 2),) * 2)
    e, s = 0.004, size / 2
    m = p.frame @ m
    corners = ((-s, -s, c / 4 + e, 1 - (r + 1) / 4 + e), (s, -s, (c + 1) / 4 - e, 1 - (r + 1) / 4 + e), (s, s, (c + 1) / 4 - e, 1 - r / 4 - e), (-s, s, c / 4 + e, 1 - r / 4 - e))
    p._face([p.bm.verts.new(m @ Vector((x, y, 0.003))) for x, y, _, _ in corners], [(u * w, v * h) for _, _, u, v in corners], p._slot(paint))


def repaint(p, since, old, new):
    """Another look for what was built after face number `since`. Boards are built as timber first, so their edges keep to the joints of its picture."""
    old, new = p._slot(old), p._slot(new)
    p.bm.faces.ensure_lookup_table()
    for f in p.bm.faces[since:]:
        if f.material_index == old:
            f.material_index = new


def materials():
    """Has to run after scene.reset() and before anything is built."""
    looks(PLACE['looks'])
    plain('enamel_white', '#dcdcd4', 0.3)
    plain('enamel_black', '#1f2224', 0.35)
    plain('enamel_green', '#22a559', 0.34, glow=0.08)                     # the way up, and nothing else
    plain('wheel', '#FFD02E', 0.38)
    plain('beacon', '#fff1d0', 0.4, glow=5)
