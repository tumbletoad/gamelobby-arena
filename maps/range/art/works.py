"""What the recipes of the Range share: the shape, the signs without words, and the few plain colours of this map."""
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

# The numbers of plan.ts.
WEST, EAST, SOUTH, NORTH, WALL = -14.0, 14.0, -25.0, 25.0, 7.0
LINE, MARKS = -18.0, (5, 10, 20, 40)
SHAFT_X, SHAFT_Z = 3.2, 4.5
PLATE = (1.3, 0.8, 3.3)
SAMPLES = ('concrete', 'stone', 'tile', 'iron', 'grate', 'wood', 'sand', 'rubber', 'glass')
FIRST, WIDE, DEEP, HIGH = -14.5, 2.6, 2.8, 3.0
IRON, STONE = 'iron_green', 'concrete_precast'


def materials():
    looks(PLACE['looks'])
    plain('chalk', '#ddd8c9', 0.85)
    plain('sign_dark', '#22282a', 0.45)
    plain('behind_glass', '#1c2526', 0.3)


def mark(name):
    return flip(place.level['marks'][name]['at'])


def moving(p, name):
    """A part that scenery.ts moves. Its pivot is the origin, and it carries no light map."""
    ob = p.object()
    ob.name = name
    ob['moves'], ob['light'] = 1, 'gone'
    return ob


def fill(at, size, watts, color='#fff0dc'):
    """Soft light from a ceiling, only in the bake. It stands for what the lamps and the pale walls scatter, so that nobody disappears in the dark."""
    lamp = bpy.data.lights.new('fill', 'AREA')
    lamp.shape, lamp.size, lamp.size_y, lamp.energy, lamp.color = 'RECTANGLE', *size, watts, surface.linear(color)[:3]
    ob = scene.link(bpy.data.objects.new('fill', lamp))
    ob.location, ob.visible_camera = at, False
    return ob


def strut(p, a, b, w, d, mat=IRON, bevel=0.02, up=Z):
    """A square bar from a to b, w wide and d deep."""
    a, b = Vector(a), Vector(b)
    x = (b - a).normalized()
    y = Vector(up).cross(x)
    y = (y if y.length > 1e-3 else Y.copy()).normalized()
    m = Matrix((x, y, x.cross(y))).transposed().to_4x4()
    m.translation = (a + b) / 2
    p.box(((b - a).length, w, d), (0, 0, 0), mat, bevel, m)
    return m


def stroke(p, m, a, b, w=0.06, mat='chalk'):
    """A painted bar on a plate, between two points of it."""
    a, b = Vector((*a, 0)), Vector((*b, 0))
    d = b - a
    p.box((d.length + w, w, 0.012), (0, 0, 0.004), mat, 0, m @ move(*((a + b) / 2)) @ turn('Z', math.degrees(math.atan2(d.y, d.x))), skip='-z')


def ring(p, m, r, w=0.05, at=(0, 0), n=32, mat='chalk'):
    p.slab(circle(r + w / 2, n), 0.012, m @ move(*at, 0.004), mat, 0, [circle(r - w / 2, n)] if w < 2 * r else (), back=False)


def dot(p, m, at, r=0.035, mat='chalk'):
    p.slab(circle(r, 14), 0.012, m @ move(*at, 0.004), mat, 0, back=False)


def block(p, m, x0, y0, x1, y1, mat='chalk'):
    p.box((x1 - x0, y1 - y0, 0.012), ((x0 + x1) / 2, (y0 + y1) / 2, 0.004), mat, 0, m, skip='-z')


def frame(p, m, r, w=0.05):
    for a, b in (((-r, r), (r, r)), ((r, r), (r, -r)), ((r, -r), (-r, -r)), ((-r, -r), (-r, r))):
        stroke(p, m, a, b, w)


SEGMENTS = ('1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011')


def number(p, m, text, high=0.5):
    """A number as the stencils of the works cut it. The lit strokes are top, upper left, upper right, middle, lower left, lower right and bottom."""
    wide, gap, h = high * 0.52, 0.16, high / 2
    widths = [0 if c == '1' else wide for c in text]
    x = -(sum(widths) + gap * (len(text) - 1)) / 2
    for c, w in zip(text, widths):
        a = w / 2
        x += a
        lines = (((-a, h), (a, h)), ((-a, 0), (-a, h)), ((a, 0), (a, h)), ((-a, 0), (a, 0)), ((-a, -h), (-a, 0)), ((a, -h), (a, 0)), ((-a, -h), (a, -h)))
        for lit, (q, r) in zip(SEGMENTS[int(c)], lines):
            if lit == '1':
                stroke(p, m, (x + q[0], q[1]), (x + r[0], r[1]), 0.075)
        x += a + gap


def glyph(p, m, kind):
    """What a sample is made of, drawn as one meets it: a cut through concrete, courses of stone, a field of tiles, an iron beam, bars, a log, a heap, a tyre, a pane."""
    r = 0.25
    if kind == 'concrete':
        frame(p, m, r)
        for at, size in (((-0.1, 0.09), 0.055), ((0.1, -0.02), 0.04), ((-0.06, -0.11), 0.035), ((0.09, 0.14), 0.025), ((0.13, -0.15), 0.03)):
            dot(p, m, at, size)
    elif kind == 'stone':
        for y, cuts_ in ((0.12, (-0.28, 0.02, 0.28)), (-0.06, (-0.28, -0.12, 0.14, 0.28)), (-0.24, (-0.28, 0.02, 0.28))):
            for a, b in zip(cuts_, cuts_[1:]):
                block(p, m, a + 0.015, y + 0.015, b - 0.015, y + 0.165)
    elif kind == 'tile':
        for i in range(3):
            for j in range(3):
                block(p, m, -0.27 + 0.185 * i, -0.27 + 0.185 * j, -0.1 + 0.185 * i, -0.1 + 0.185 * j)
    elif kind == 'iron':
        block(p, m, -0.22, 0.18, 0.22, 0.27)
        block(p, m, -0.045, -0.18, 0.045, 0.18)
        block(p, m, -0.22, -0.27, 0.22, -0.18)
    elif kind == 'grate':
        for i in range(6):
            stroke(p, m, (-0.25 + 0.1 * i, -0.25), (-0.25 + 0.1 * i, 0.25), 0.04)
        for y in (-0.17, 0.17):
            stroke(p, m, (-0.25, y), (0.25, y), 0.03)
    elif kind == 'wood':
        for q in (0.27, 0.18, 0.09):
            ring(p, m, q, 0.035)
        dot(p, m, (0, 0), 0.03)
    elif kind == 'sand':
        p.slab([(-0.3, -0.2), (0.3, -0.2), (0.07, 0.06), (0, 0.09), (-0.07, 0.06)], 0.012, m @ move(0, 0, 0.004), 'chalk', 0, back=False)
        for at in ((0, 0.17), (-0.07, 0.24), (0.06, 0.26), (0.15, 0.14), (-0.17, 0.12)):
            dot(p, m, at, 0.022)
    elif kind == 'rubber':
        ring(p, m, 0.2, 0.1)
        for i in range(12):
            a = math.pi * i / 6
            dot(p, m, (0.285 * math.cos(a), 0.285 * math.sin(a)), 0.026)
    elif kind == 'glass':
        frame(p, m, r, 0.04)
        stroke(p, m, (-0.15, -0.02), (0.02, 0.15), 0.035)
        stroke(p, m, (-0.13, -0.14), (0.14, 0.13), 0.035)


def sign_plate(p, m, w, h):
    """An enamelled plate on four screws. m lies on the wall."""
    p.box((w, h, 0.022), (0, 0, 0.009), 'sign_dark', 0.004, m, skip='-z')
    for x in (-1, 1):
        for y in (-1, 1):
            p.bolt(m @ Vector((x * (w / 2 - 0.05), y * (h / 2 - 0.05), 0.02)), m.to_3x3() @ Z, 0.018, washer=False)
    return m @ move(0, 0, 0.02)
