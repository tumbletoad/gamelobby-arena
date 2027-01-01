"""A court of 20 by 20 m made only of the shared kit and surfaces. It proves the whole path: parts, surfaces, light bake, engine.
node tools/forge/blender.mjs --minutes 30 tools/forge/yard/yard.py <folder> [--final] [--look] [--no-bake]
  --look     renders the cameras in Cycles as well
  --no-bake  only the pictures"""
import json
import math
import os
import random
import sys
import bpy
from mathutils import Matrix, Vector
from lib import heaven, kit, light, scene, surface
from lib.mesh import Part, move

args = sys.argv[sys.argv.index('--') + 1:]
out = os.path.abspath(args[0])
ENVIRONMENT = {
    'sun': {'azimuth': 226, 'elevation': 37, 'color': '#ffeddb', 'power': 6, 'softness': 1.2},
    'sky': {'brightness': 1.1, 'haze': 2.4, 'clouds': 0.42, 'cloudColor': '#dfe2e2', 'streaks': 0.5, 'ground': '#6d6a60'},
    'air': {'density': 0.0022, 'height': 30, 'glow': 0.7},
    'picture': {'exposure': 1.15, 'contrast': 1.08, 'saturation': 0.95, 'shadows': '#eef7ff', 'highlights': '#fffcf7', 'bloom': 0.06},
}
# Eye, target, field of view across in degrees. Blender axes.
CAMERAS = {
    'court': ((8.4, -8.6, 1.75), (-3.2, 5.0, 2.3), 82),
    'gallery': ((-7.0, 8.2, 5.65), (3.5, -2.5, 0.6), 86),
    'arcade': ((-8.2, 1.2, 1.7), (-3.5, 11.0, 1.9), 80),
    'wheel': ((4.2, 6.7, 1.7), (7.0, 3.1, 1.15), 62),
    'channel': ((-5.5, -1.75, -0.35), (6.0, -1.1, 0.25), 84),
}
scene.reset()
rng = random.Random(4)


def grime(low, high):
    """Marks of a wall: splash and dust at its foot, wet dirt below its top."""
    def see(at, n):
        if abs(n.z) > 0.5:
            return 0, 0.1, 0
        return 0, max(0.72 * (1 - (at.z - low) / 0.55), 0.5 * (1 - (high - at.z) / 0.9)), 0
    return see


def blocks(name, mat, *boxes, bevel=0.02, foot=None, **props):
    """Poured or laid walls. Each box is (x0, y0, z0, x1, y1, z1). foot = (bottom, top) makes them dirty there."""
    p = Part(name)
    for x0, y0, z0, x1, y1, z1 in boxes:
        p.box((x1 - x0, y1 - y0, z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), mat, bevel)
    if foot:
        p.cut((0, 0, foot[0] + 0.55)).cut((0, 0, foot[1] - 0.9))
    ob = p.object()
    surface.box_uv(ob)
    if foot:
        surface.mark(ob, grime(*foot))
    for k, v in props.items():
        ob[k] = v
    return ob


def wall(name, mat, axis, at, thick, start, stop, height, holes=(), base=0.0, bevel=0.012, **props):
    """A wall along x or y with rectangular holes (from, to, bottom, top), cut into plain boxes."""
    cuts = sorted({start, stop, *(v for h in holes for v in h[:2])})
    boxes = []
    for a, b in zip(cuts, cuts[1:]):
        inside = sorted((h[2], h[3]) for h in holes if h[0] <= a and h[1] >= b)
        z = base
        for low, high in [*inside, (height, height)]:
            if low > z:
                boxes.append((a, at, z, b, at + thick, low) if axis == 'x' else (at, a, z, at + thick, b, low))
            z = high
    # Neighbouring pieces of the same height are one pour, so only the outer edges are chamfered.
    return blocks(name, mat, *boxes, bevel=bevel if not holes else 0.0, foot=(base, height), **props)


def slabs(name, mat, spots, thick=0.025):
    """Paving of one metre slabs at these corners. No two lie quite level or have the same colour."""
    p, tone = Part(name), {}
    for x, y in spots:
        tone[x, y] = rng.uniform(0, 0.42)
        tilt = Matrix.Rotation(rng.gauss(0, 0.0012), 4, 'X') @ Matrix.Rotation(rng.gauss(0, 0.0012), 4, 'Y')
        p.box((0.992, 0.992, thick), (0, 0, -thick / 2 + rng.uniform(-0.002, 0)), mat, 0.007, move(x + 0.5, y + 0.5) @ tilt, skip='-z')
    ob = p.object()

    def see(at, n):
        near = 1 - min(abs(abs(at.x) - 10), abs(abs(at.y) - 10)) / 0.9
        return 0, max(tone.get((math.floor(at.x), math.floor(at.y)), 0), 0.7 * near), 0
    return surface.mark(ob, see)


def decal(name, cell, at, size, turn=0.0, flat=False, tint=None):
    """A picture from a decal sheet. cell is (left, bottom, right, top) of the sheet, 0 to 1. at is its middle.
    turn is the way it faces, counter-clockwise from -Y. flat lays it on the floor."""
    spec = surface.index()[name]
    w, h = spec.get('size', (spec['tile'],) * 2)
    me = bpy.data.meshes.new(name)
    a, b = size[0] / 2, size[1] / 2
    me.from_pydata([(-a, 0, -b), (a, 0, -b), (a, 0, b), (-a, 0, b)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name='UVMap')
    l, d, r, t = cell
    for i, (u, v) in enumerate(((l, d), (r, d), (r, t), (l, t))):
        uv.data[i].uv = (u * w, v * h)
    me.materials.append(surface.material(name))
    surface.colours(me)
    ob = scene.link(bpy.data.objects.new(name, me))
    ob.location = at
    ob.rotation_euler = (math.radians(-90) if flat else 0, 0, math.radians(turn))
    return ob


def rust(x, y, z, turn, big=1.0):
    c, r = rng.randrange(4), rng.randrange(2)
    decal('decal_rust', (c / 4, r / 2, (c + 1) / 4, (r + 1) / 2), (x, y, z - 0.48 * big), (0.5 * big, 1.0 * big), turn)


def leak(x, y, z, turn, big=1.0):
    c = rng.randrange(4)
    decal('decal_leak', (c / 4, 0, (c + 1) / 4, 1), (x, y, z - big), (0.55 * big * rng.uniform(0.8, 1.5), 2 * big), turn)


def sign(col, row, at, size, turn=0.0, flat=True, paint='decal_marks_ochre'):
    """A painted mark, four by four on the sheet, row 0 on top."""
    decal(paint, (col / 4, 1 - (row + 1) / 4, (col + 1) / 4, 1 - row / 4), at, (size, size), turn, flat)


put = kit.place
E = 0.004                                                               # decals float this far above what they mark

# Ground: a paved court with a channel through it
plates = [(x, 5) for x in range(-4, 2)]
slabs('paving', 'concrete_precast', [(x, y) for x in range(-10, 10) for y in (*range(-10, -3), *range(0, 10)) if (x, y) not in plates and (y >= 0 or x >= -6 or y == -4)])
blocks('mortar', 'concrete_cast', (-10, 0.2, -0.6, 10, 10, -0.011), (-10, -4, -0.6, -6, -3.2, -0.011), (-6, -10, -0.6, 10, -3.2, -0.011), bevel=0)
blocks('channel_bed', 'gravel', (-11, -3.4, -2.2, 11, 0.4, -1.6), bevel=0)
wall('channel_north', 'concrete_board_stained', 'x', 0.0, 0.2, -11, 11, 0.0, base=-1.6)
wall('channel_south', 'concrete_board_stained', 'x', -3.2, 0.2, -11, 11, 0.0, base=-1.6)
for x0 in range(-9, 12, 3):
    decal('decal_algae', (0, 0, 1, 1), (x0 - 0.5, -E, -0.95), (3, 1.5), 0)
    decal('decal_algae', (0, 0, 1, 1), (x0 - 0.5, -3 + E, -0.95), (3, 1.5), 180)
blocks('channel_ends', 'concrete_cast', (-11, -3, -1.6, -10, 0, 0.0), (10, -3, -1.6, 11, 0, 0.0), foot=(-1.6, 0.9))

# Walls
north = [(-3.5, -0.5, 0, 3), (2, 4, 4, 7), (5.5, 7.5, 4, 7), (6, 8, 0, 2.5)]
wall('north', 'concrete_board', 'x', 10, 0.4, -10.4, 10.4, 8.5, north)
wall('west', 'concrete_board_weathered', 'y', -10.4, 0.4, -10.4, 10.4, 7)
wall('east', 'concrete_cast', 'y', 10, 0.4, -10.4, 10.4, 6)
wall('south', 'concrete_board_weathered', 'x', -10.4, 0.4, -10, 10, 3)
for i in range(10):
    put('coping_concrete_2m', (-9 + 2 * i, -10.2, 3))
    put('coping_concrete_2m', (10.2, -9 + 2 * i, 6), 90)
    put('coping_concrete_2m', (-10.2, -9 + 2 * i, 7), 90)
    put('cornice_2m', (-9 + 2 * i, 10, 8.5), 180)
for y in (-6.5, 1.8, 6.2):
    put('pilaster_4m', (10, y, 0), 90)
for x in (-3.5, 1.5, 6.5):
    put('buttress_3m', (x, -10, 0), 0)

# The hall behind the north wall, seen through the door and the windows
blocks('hall_floor', 'tile_sea', (-10.4, 10.4, -0.4, 10.4, 16, 0), bevel=0)
wall('hall_back', 'tile_cream', 'x', 16, 0.3, -10.4, 10.4, 8.5)
blocks('hall_sides', 'concrete_cast', (-10.8, 10.4, 0, -10.4, 16.3, 8.5), (10.4, 10.4, 0, 10.8, 16.3, 8.5), (-10.8, 10.0, 8.5, 10.8, 10.7, 8.9), (-10.8, 13.7, 8.5, 10.8, 16.3, 8.9), bevel=0)   # open along the ridge, for the light
for x in (-6, -2, 2, 6):
    put('lamp_pendant', (x, 13.2, 7.4))
    put('truss_6m', (x, 13.2, 8.45), 90)
put('gear_3m', (-1.2, 14.8, 1.9), 90)
put('bearing', (-1.2, 14.4, 1.9), 90)

# Doors and windows
put('door_frame_3m', (-2, 10.2, 0))
put('door_double', (7, 10.2, 0), 180)
for x in (3, 6.5):
    put('window_2x3', (x, 10.2, 4), 180)
for x in (-9, -7, -5):
    put('dado_2m', (x, 10, 0), 180)
put('dado_2m', (0.5, 10, 0), 180); put('dado_2m', (2.5, 10, 0), 180); put('dado_2m', (4.5, 10, 0), 180)
for y in (1, 3, 5, 7, 9):
    put('dado_2m', (-10, y, 0), -90)

# Arcade and gallery in the west
for y in (0.7, 4.7, 8.7):
    blocks(f'pad_{y}', 'concrete_precast', (-6.5, y - 0.5, 0, -5.5, y + 0.5, 0.175))
    put('column_iron_3m', (-6, y, 0.175))
    for s in (90, -90):
        put('bracket_arch_1m', (-6, y + (0.2 if s > 0 else -0.2), 3.175), s)
for y in (2.7, 6.7):
    put('girder_4m', (-6, y, 3.775), 90)
put('girder_2m', (-6, -0.3, 3.775), 90)
put('girder_2m', (-6, 9.7, 3.775), 90)
for y in (0.7, 2.7, 4.7, 6.7, 8.7):
    put('beam_4m', (-8, y, 3.775))
for x in (-9, -7):
    for y, part in ((1, 'walkway_4m'), (5, 'walkway_4m'), (8, 'walkway_2m'), (10, 'walkway_2m')):
        put(part, (x, y, 4), 90)
for y in (1, 5):
    put('railing_4m', (-6.08, y, 4.01), 90)
put('railing_2m', (-6.08, 8, 4.01), 90); put('railing_1m', (-6.08, 9.5, 4.01), 90)
put('railing_2m', (-9, -0.92, 4.01), 180)

# A platform in the south-west and the stairs up to it and on to the gallery
blocks('platform', 'concrete_board_weathered', (-10, -10, 0, -6, -4, 1.85), bevel=0.02)
blocks('platform_top', 'concrete_precast', (-10, -10, 1.85, -5.94, -3.94, 2.0), bevel=0.012)
put('stair_concrete_2x2', (-3, -8, 0), 180)
put('stair_steel_2x2', (-7, -4, 2), 90)
for x in (-5.94, -8.06):
    put('railing_slope_3x2', (x, -2.5, 2.0), 90)
put('railing_2m', (-9, -4.0, 2), 0)
put('railing_1m', (-6.0, -5.5, 2), 90); put('railing_1m', (-6.0, -4.5, 2), 90); put('railing_1m', (-6.0, -6.45, 2), 90)

# Bridge over the channel
put('walkway_4m', (3, -1.5, 0.008), 90)
for x in (2.05, 3.95):
    put('railing_4m', (x, -1.5, 0.01), 90 if x < 3 else -90)
for x in (-9, -7, -5, -3, -1, 1, 5, 7, 9):
    put('kerb_2m', (x, 0.1, 0), 180)
    put('kerb_2m', (x, -3.1, 0), 0)

# Gantry with hook
for y in (0.9, -4.2):
    put('column_iron_6m', (-1.6, y, 0))
    put('bracket_arch_1m', (-1.6, y + (-0.2 if y > 0 else 0.2), 6), -90 if y > 0 else 90)
put('crane_beam_6m', (-1.6, -1.65, 6.0), 90)
put('chain_2m', (-1.6, -1.2, 6.0)); put('chain_1m', (-1.6, -1.2, 4.05)); put('hook', (-1.6, -1.2, 3.1), 35)

# Pipework in the east
for y in (2.5, 4.5, 6.5):
    put('pipe_large_2m', (8.9, y, 0.8), 90)
put('pipe_large_2m', (8.9, 8.5, 0.8), 90); put('pipe_large_elbow', (8.9, 0.5, 0.8), -90)
UP = (0, math.radians(-90), 0)                                          # local X to world up
put('pipe_large_4m', (8.9, 0.5, 3.8)).rotation_euler = UP; put('pipe_large_cap', (8.9, 0.5, 5.8)).rotation_euler = UP
for y in (2.0, 5.6, 9.2):
    put('pipe_large_saddle', (8.9, y, 0.8), 90)
put('valve_pedestal', (7.0, 3.1, 0), 215)
a = math.radians(215)
put('valve_wheel', (7.0 - math.sin(a) * 0.42, 3.1 + math.cos(a) * 0.42, 1.25), 215)
for z, tag in ((4.45, 'main'), (4.9, 'small')):
    for y in (-8, -4, 0, 4, 8):
        x = 9.65 if tag == 'main' else 9.8
        put(f'pipe_{tag}_4m', (x, y, z), 90)
        for d in (-1.2, 1.2):
            put(f'pipe_{tag}_bracket', (x, y + d, z), 90)
put('pipe_main_valve', (3.0, 9.65, 0.75), 0); put('pipe_main_2m', (1.5, 9.65, 0.75)); put('pipe_main_1m', (4.0, 9.65, 0.75)); put('pipe_main_elbow', (5.0, 9.65, 0.75))
put('pipe_main_4m', (5.0, 9.65, 3.25)).rotation_euler = UP; put('pipe_main_cap', (5.0, 9.65, 5.25)).rotation_euler = UP
for x in (1.2, 2.2, 4.0):
    put('pipe_main_saddle', (x, 9.65, 0.75)).scale = (1, 1, 1.5)
put('pipe_main_cap', (0.5, 9.65, 0.75), 180)
put('gauge', (3.75, 9.65, 1.06), 180)
for x in (0.4, 2.4, 6.4, 8.4):
    put('cable_tray_2m', (x, 9.78, 3.5)); put('tray_bracket', (x, 10, 3.5), 180)
put('junction_box', (0.4, 10, 1.7), 180)
put('panel_1x2', (1.35, 10, 1.42), 180)
put('vent_2x1', (-7.5, 10, 5.6), 180); put('cowl', (4.4, 6.9, 0), 160)

# Loose things
put('hatch', (5.2, -6.6, 0.0)); put('bollard', (0.9, 1.1, 0)); put('bollard', (6.4, -4.0, 0))
put('winch', (3.0, -8.9, 0), 8)
put('baulk_2m', (6.6, -9.2, 0), 4); put('baulk_2m', (6.7, -8.92, 0), 2); put('baulk_2m', (6.6, -9.1, 0.25), -3)
for x, y in plates:
    put('cover_plate_1x1', (x + 0.5, y + 0.5, -0.012))
for x, y in ((-8.6, 10), (-5.2, 10)):
    put('lamp_bulkhead', (x, y, 2.5), 180)
for y in (-2, -8):
    put('lamp_bulkhead', (10, y, 2.5), 90)
for y in (2.7, 6.7):
    put('lamp_strip', (-8, y + 1, 3.76), 90)

# Age
for x, big in ((-9.3, 1.5), (-6.1, 1.0), (-3.9, 1.9), (0.4, 1.6), (1.0, 0.8), (4.9, 1.7), (8.8, 1.2)):
    leak(x, 10 - E, 8.05, 0, big)
for y, big in ((-8.9, 1.6), (-7.6, 0.9), (-3.4, 1.8), (0.6, 1.2), (4.4, 1.9), (7.9, 1.4)):
    leak(10 - E, y, 5.95, -90, big)
for y, big in ((-8.0, 1.8), (-5.2, 1.2), (-1.4, 1.9), (0.9, 1.0), (3.8, 1.7), (6.9, 1.4), (8.8, 1.9)):
    leak(-10 + E, y, 6.95, 90, big)
for x, big in ((-4.6, 0.9), (0.2, 1.1), (4.9, 1.0), (8.7, 1.2)):
    leak(x, -10 + E, 2.95, 180, big)
for x in (2.25, 3.0, 3.8, 5.75, 6.5, 7.3):
    rust(x, 10 - E, 4.0, 0, rng.uniform(0.7, 1.2))
for y in (-9.2, -6.8, -5.2, -2.8, 1.2, 2.8, 5.2, 6.8, 9.2):
    rust(10 - E, y, 4.22, -90, rng.uniform(0.6, 1.1))
for y in (0.7, 4.7, 8.7):
    rust(-10 + E, y, 3.5, 90, 1.2)
for x, s, big in ((-7.2, 1, 0.8), (-2.1, 1, 0.6), (4.6, 1, 0.8), (-3.4, -1, 0.7), (1.2, -1, 0.6), (7.4, -1, 0.8)):
    leak(x, -E * 2 if s > 0 else -3 + E * 2, -0.07, 0 if s > 0 else 180, big)
for i in range(7):
    sign(0, 0, (-3.25 + 0.5 * i, 9.3, E), 0.5)
sign(3, 0, (-2, 7.9, E), 1.0, 0); sign(3, 0, (-2, 6.4, E), 1.0, 0)
sign(1, 2, (1.35, -10 + E, 1.7), 0.8, 180, False); sign(2, 0, (-10 + E, -7, 3.5), 1.0, 90, False, 'decal_marks')

# What stands outside: a water tower, a chimney and a long shed. Nobody gets there, so they stay simple.
blocks('ground', 'gravel', *((*a, -1.2, *b, -0.7) for a, b in (((-90, -90), (90, -10.4)), ((-90, 16.3), (90, 90)), ((-90, -10.4), (-11, 16.3)), ((11, -10.4), (90, 16.3)))), bevel=0, texels=0.25)
blocks('shed', 'concrete_board_weathered', (-26, -42, -0.7, 22, -25, 8), foot=(-0.7, 8), texels=1.5)
blocks('shed_top', 'concrete_precast', (-26.4, -42.4, 8, 22.4, -24.6, 8.6), (-24, -36, 8.6, 20, -31, 10.4), bevel=0.05, texels=1.5)
blocks('store', 'concrete_cast', (24, 4, -0.7, 44, 40, 13), foot=(-0.7, 13), texels=1.5)
p = Part('chimney')
p.lathe([(2.6, -1), (2.6, 3), (2.2, 3.2), (1.45, 30), (1.7, 30.4), (1.7, 31.2), (1.45, 31.4), (1.2, 31.4), (1.2, 29)], move(27, -33), 'concrete_board_weathered', 32)
for z in range(6, 30, 4):
    p.lathe([(2.235 - z * 0.0272, z), (2.265 - z * 0.0272, z + 0.02), (2.262 - z * 0.0272, z + 0.14), (2.232 - z * 0.0272, z + 0.16)], move(27, -33), 'steel_dark', 32)
p.object()['texels'] = 1.5
p = Part('tower')
p.frame = move(-25, 23)
p.lathe([(0, 13.4), (2.5, 13.9), (4.1, 15.2), (4.2, 15.3), (4.2, 20.4), (4.45, 20.5), (4.45, 20.7), (3.0, 22.0), (0.5, 22.9), (0.5, 23.4), (0, 23.6)], None, 'iron_green', 40)
for z in (15.3, 16.9, 18.6, 20.2):
    p.lathe([(4.2, z), (4.26, z + 0.01), (4.26, z + 0.13), (4.2, z + 0.14)], None, 'iron_green', 40)
legs = [Vector((math.cos(a), math.sin(a), 0)) for a in (math.pi * (i + 0.5) / 3 for i in range(6))]
for a, b in zip(legs, legs[1:] + legs[:1]):
    p.tube([a * 4.9 + Vector((0, 0, -1)), a * 3.9 + Vector((0, 0, 15.4))], 0.19, 'iron_green', 10)
    for z in (4.6, 9.6):
        r = 4.9 - (z + 1) / 16.4
        p.tube([a * r + Vector((0, 0, z)), b * r + Vector((0, 0, z))], 0.09, 'iron_green', 8)
        for u, v in ((a, b), (b, a)):
            p.tube([u * (r + 0.3) + Vector((0, 0, z - 4.7)), v * r + Vector((0, 0, z))], 0.025, 'steel_dark', 6)
p.tube([(0, 0, -1), (0, 0, 13.6)], 0.4, 'iron_green', 16)
p.object()['texels'] = 1.5

# Bake and look
light.spot((0, 4, 1.8), (-5.5, 0, 0), (10, 10, 9)); light.spot((-8, 5, 1.8), (-10, 0, 0), (-5.5, 10, 3.6))
light.spot((2, -6.5, 1.8), (-6, -10, 0), (10, -3, 9)); light.spot((0, 13, 1.8), (-10.4, 10.4, 0), (10.4, 16, 8.5)); light.spot((1, -1.5, -0.5), (-10, -3, -1.6), (10, 0, 0))
if '--look' in args or '--no-bake' in args:
    heaven.light(ENVIRONMENT)
    for name, (eye, target, fov) in CAMERAS.items():
        cam = scene.camera(eye, target, fov)
        scene.render(os.path.join(out, f'cycles_{name}.png'), (1600, 900), 96, 0.3, 'AgX - Medium High Contrast')
        bpy.data.objects.remove(cam)
if '--no-bake' not in args:
    light.bake(out, ENVIRONMENT, preview='--final' not in args, spacing=1.25, bounds=((-10, -10, -1.6), (10, 16, 8.5)))
with open(os.path.join(out, 'yard.json'), 'w', encoding='utf8', newline='\n') as f:
    views = {}
    for name, (eye, target, fov) in CAMERAS.items():
        d = Vector(target) - Vector(eye)
        # The engine looks along -Z at yaw 0, and yaw turns to the left.
        views[name] = dict(x=eye[0], y=eye[2], z=-eye[1], yaw=math.atan2(-d.x, d.y), pitch=math.atan2(d.z, math.hypot(d.x, d.y)), roll=0, fov=math.radians(fov), zoom=1)
    json.dump(dict(environment=ENVIRONMENT, cameras=views), f, indent=1)
