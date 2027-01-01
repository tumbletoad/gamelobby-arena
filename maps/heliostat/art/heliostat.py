"""Builds Heliostat around its collision, bakes its light and writes what ships.

node tools/forge/blender.mjs --minutes 45 maps/heliostat/art/heliostat.py [--look [names]] [--bake] [--final [samples]] [--out folder]
  --look    pictures from Cycles, all cameras or the named ones, in .audit/forge/heliostat/look
  --cameras another table of cameras, a file
  --holder  the station that the light rests on in these pictures
  --bake    everything that ships into maps/heliostat/assets: the picture for the great mirror, models, light maps and probes, quick unless --final
  --mirror  only that picture, with 256 rays or as many as it says"""
import json
import math
import os
import sys
import time
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lib import export, heaven, light, scene

ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
args = [part for text in sys.argv[sys.argv.index('--') + 1:] for part in (text.split('=', 1) if text.startswith('--') else [text])]


def value(flag, other=None):
    return args[args.index(flag) + 1] if flag in args and args.index(flag) + 1 < len(args) and not args[args.index(flag) + 1].startswith('--') else other


scene.reset()
import works
from works import PLACE, flip, turn
works.materials()
import bellows, dish, far, gear, great, kiln, lip, moving, rest, south as terrace, tower, yard
for part in (yard, dish, great, tower, kiln, bellows, lip, terrace, gear, moving, far, rest):
    began = time.time()
    part.build()
    print(f'[heliostat] {part.__name__} built in {time.time() - began:.1f} s')
bpy.context.view_layer.update()
light.spot((-2, 17, 4.5), (-31, 8.5, -2), (21, 31.5, 27), 'dish')
light.spot((1, -1, 2.0), (-5.1, -7.1, 0), (7.1, 5.1, 4.0), 'hearth')
light.spot((1, -1, 6.3), (-5.7, -7.7, 4.5), (7.7, 5.7, 8.5), 'ring')
light.spot((-16, 14, 3.0), (-31, 8, 0), (-10, 22, 14), 'court')
light.spot((-9, -10, 3.0), (-31, -17, 0), (12, 2, 14), 'south')
light.spot((12, 12, 4.0), (6, 4, 0), (22, 30, 14), 'east')

BAKED = {**PLACE['environment'], 'sky': {**PLACE['environment']['sky'], **PLACE['bake']}}
triangles = {}
for ob in bpy.context.scene.objects:
    if ob.type == 'MESH':
        ob.data.calc_loop_triangles()
        key = ob.get('part') or ob.name.split('.')[0]
        triangles[key] = triangles.get(key, 0) + len(ob.data.loop_triangles)
print('[heliostat]', sum(triangles.values()), 'triangles')
for key, n in sorted(triangles.items(), key=lambda i: -i[1])[:24]:
    print('[heliostat]  ', n, key)

moves = [o for o in bpy.context.scene.objects if o.get('moves')]


def pose():
    """Puts the moving parts where they stand while the light rests on the Dish, for the pictures from Cycles."""
    aim = flip(PLACE_LIGHT)
    for i, at in enumerate(moving.POSTS):
        c, low = flip(at), i >= 15
        name = 'mirror' if i < 7 else 'shutter_low' if low else 'shutter'
        ob = bpy.data.objects.new(f'{name}_{i}', bpy.data.objects[name].data)
        d = aim - c
        face = math.degrees(math.atan2(d.y, d.x)) - 90                   # the front looks along y
        own = i < 7 or i in (7, 8)
        ob.matrix_world = Matrix.Translation(c) @ turn('Z', face if own else face + 90)
        scene.link(ob)
    for name in ('mirror', 'shutter', 'shutter_low', 'wheel'):
        bpy.data.objects[name].hide_render = True
    # The arm on the tower points at the light, the gauges stand in the middle.
    arm, sight = bpy.data.objects['hand'], bpy.data.objects['sight']
    d = aim - works.TOWER
    arm.matrix_world = Matrix.Translation(arm.location) @ turn('Z', math.degrees(math.atan2(d.y, d.x)))
    sight.matrix_world = arm.matrix_world @ Matrix.Translation((8.85, 0, 0)) @ turn('Y', 50)
    for one in PLACE['gauges']:
        ob = scene.link(bpy.data.objects.new('gauge', bpy.data.objects['gauge_hand'].data))
        ob.matrix_world = Matrix.Translation(flip(one['at'])) @ turn('Z', one['yaw'] + 180) @ Matrix.Diagonal(Vector((one['size'], 1, one['size'], 1))) @ turn('Y', -90)
    bpy.data.objects['gauge_hand'].hide_render = True
    for name, mark in works.place.level['marks'].items():
        if name.startswith('wheel/'):
            yaw = math.radians(mark['yaw'])
            ob = bpy.data.objects.new(name, bpy.data.objects['wheel'].data)
            ob.matrix_world = works.facing(flip(mark['at']) + Vector((-math.sin(yaw), math.cos(yaw), 0)) * 0.13, (-math.sin(yaw), math.cos(yaw), 0)) @ turn('X', 90)
            scene.link(ob)


PLACE_LIGHT = works.place.level['marks']['station/' + value('--holder', 'dish')]['at']
if '--look' in args:
    names = value('--look')
    pose()
    heaven.light(BAKED)
    out = value('--out', os.path.join(ROOT, '.audit', 'forge', 'heliostat', 'look'))
    views = value('--cameras')
    for name, c in (json.load(open(views, encoding='utf8')) if views else PLACE['cameras']).items():
        if names and name not in names.split(','):
            continue
        cam = scene.camera(flip(c['eye']), flip(c['at']), c.get('fov', 100))
        scene.render(os.path.join(out, name + '.png'), (1600, 900), int(value('--samples', 96)), math.log2(PLACE['environment']['picture']['exposure']), 'AgX - Medium High Contrast')
        bpy.data.objects.remove(cam)


def soft(path, step, blur):
    """The same picture `step` times smaller and out of focus by `blur` of its pixels, for the lower panes that nobody washes."""
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = np.minimum(px.reshape(h, w, 4)[..., :3], 8).reshape(h // step, step, w // step, step, 3).mean((1, 3))
    reach = math.ceil(blur * 3)
    k = np.exp(-(np.arange(-reach, reach + 1) / blur) ** 2 / 2)
    k /= k.sum()
    for axis in (0, 1):
        wide = np.pad(px, [(reach, reach) if i == axis else (0, 0) for i in range(3)], 'edge')
        px = np.apply_along_axis(lambda line: np.convolve(line, k, 'valid'), axis, wide)
    small = bpy.data.images.new('soft', w // step, h // step, float_buffer=True, is_data=True)
    small.pixels.foreach_set(np.dstack([px, np.ones(px.shape[:2])]).astype(np.float32).ravel())
    small.filepath_raw, small.file_format = path.replace('.exr', '_soft.exr'), 'OPEN_EXR'
    small.save()
    for one in (img, small):
        bpy.data.images.remove(one)
    return path.replace('.exr', '_soft.exr')


def south(out, samples):
    """Everything in the south as one picture for the panes of the great mirror, taken from a point in front of it. scenery.ts knows its place and its angles."""
    began, s, view = time.time(), bpy.context.scene, PLACE['mirror']
    # The panes themselves, their frame and whatever moves stay out of it. The sun that they throw stays.
    away = [o for o in s.objects if o.type != 'LIGHT' and not o.hide_render and (o.name.startswith(('great_', 'petal_glass')) or o in moves)]
    for o in away:
        o.hide_render = True
    heaven.light(PLACE['environment'])
    cam = scene.camera(flip(view['at']), flip(view['at']) + Vector((0, -10, 0)))
    data = cam.data
    data.type, data.panorama_type = 'PANO', 'EQUIRECTANGULAR'
    data.longitude_min, data.longitude_max = (math.radians(k * view['wide'] / 2) for k in (-1, 1))
    data.latitude_min, data.latitude_max = (math.radians(v) for v in view['tall'])
    clamp = s.cycles.sample_clamp_indirect
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = *view['size'], 100
    s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces, s.cycles.sample_clamp_indirect = samples, True, 8, 8
    s.render.image_settings.file_format, s.render.image_settings.color_depth, s.render.image_settings.color_mode = 'OPEN_EXR', '16', 'RGB'
    s.render.filepath = os.path.join(SCRATCH, 'south.exr')
    bpy.ops.render.render(write_still=True)
    s.cycles.sample_clamp_indirect = clamp
    bpy.data.objects.remove(cam)
    for o in away:
        o.hide_render = False
    export.pack('texture', s.render.filepath, os.path.join(out, 'south.ktx2'), '--kind', 'hdr')
    export.pack('texture', soft(s.render.filepath, 4, 1.6), os.path.join(out, 'south_soft.ktx2'), '--kind', 'hdr')
    print(f"[heliostat] south.ktx2 {os.path.getsize(os.path.join(out, 'south.ktx2')) / 1e6:.2f} MB in {time.time() - began:.0f} s", flush=True)


SCRATCH = os.path.join(ROOT, '.audit', 'forge', 'heliostat', 'light')
if '--bake' in args or '--mirror' in args:
    out = value('--out', os.path.join(HERE, '..', 'assets'))
    os.makedirs(out, exist_ok=True)
    os.makedirs(SCRATCH, exist_ok=True)
    south(out, int(value('--mirror', 256)))
if '--bake' in args:
    for o in moves:
        if o.get('light') == 'gone':
            o['light'], o.hide_render = 'shade', True
    export.glb(moves, os.path.join(out, 'moving.glb'), textures='none')
    began = time.time()
    # The engine draws the edges of the sun itself. What is left for the map is soft.
    light.bake(out, BAKED, preview='--final' not in args, samples=int(value('--final', 0)) or None, density=10 if '--final' in args else 14, spacing=2.0,
               bounds=((-36, -34, -3), (32, 32, 13)), cell=600.0, scratch=SCRATCH, map_id='heliostat', clefts=('rock_cut',))
    print(f'[heliostat] baked in {time.time() - began:.0f} s')
