"""Builds the Range around its collision, bakes its light and writes what ships.

node tools/forge/blender.mjs --minutes 45 maps/range/art/range.py [--look [names]] [--moving] [--bake] [--final [samples]] [--out folder]
  --look    pictures from Cycles, all cameras or the named ones, in .audit/range/look
  --moving  only the model of what moves, which carries no light
  --bake    light maps, probes and models into maps/range/assets, quick unless --final"""
import math
import os
import sys
import time
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lib import export, heaven, light, scene

ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
args = [part for text in sys.argv[sys.argv.index('--') + 1:] for part in (text.split('=', 1) if text.startswith('--') else [text])]


def value(flag, other=None):
    return args[args.index(flag) + 1] if flag in args and args.index(flag) + 1 < len(args) and not args[args.index(flag) + 1].startswith('--') else other


scene.reset()
import works
from works import PLACE, flip, place
works.materials()
import beyond, course, lane, walls
for part in (walls, lane, course, beyond):
    began = time.time()
    part.build()
    print(f'[range] {part.__name__} built in {time.time() - began:.1f} s')
print('[range] not dressed:', ', '.join(sorted({s.name for s in place.left()})) or 'nothing')
bpy.context.view_layer.update()
light.spot((-3, 0, 2.5), (-14, -25, 0), (14, 25, 12), 'yard')
light.spot((9, 21, 1.8), (4.4, 17, 0), (14, 25, 3.6), 'room')

BAKED = {**PLACE['environment'], 'sky': {**PLACE['environment']['sky'], **PLACE['bake']}}
triangles = {}
for ob in bpy.context.scene.objects:
    if ob.type == 'MESH':
        ob.data.calc_loop_triangles()
        key = ob.get('part') or ob.name.split('.')[0]
        triangles[key] = triangles.get(key, 0) + len(ob.data.loop_triangles)
print('[range]', sum(triangles.values()), 'triangles')
for key, n in sorted(triangles.items(), key=lambda i: -i[1])[:16]:
    print('[range]  ', n, key)
moves = [o for o in bpy.context.scene.objects if o.get('moves')]

if '--look' in args:
    names = value('--look')
    heaven.light(BAKED)
    for name, c in PLACE['cameras'].items():
        if names and name not in names.split(','):
            continue
        cam = scene.camera(flip(c['eye']), flip(c['at']), c.get('fov', 100))
        scene.render(os.path.join(value('--out', os.path.join(ROOT, '.audit', 'range', 'look')), name + '.png'), (1280, 720), int(value('--samples', 32)), math.log2(PLACE['environment']['picture']['exposure']), 'AgX - Medium High Contrast')
        bpy.data.objects.remove(cam)

if '--bake' in args or '--moving' in args:
    out = value('--out', os.path.join(HERE, '..', 'assets'))
    os.makedirs(out, exist_ok=True)
    where = [(o, o.location.copy()) for o in moves]
    for o in moves:
        # Each part turns around its own middle, and scenery.ts puts it in its place.
        o.location, o['light'], o.hide_render = (0, 0, 0), 'shade', True
    bpy.context.view_layer.update()
    export.glb(moves, os.path.join(out, 'moving.glb'), textures='none')
    for o, at in where:
        o.location = at
if '--bake' in args:
    began = time.time()
    light.bake(out, BAKED, preview='--final' not in args, samples=int(value('--final', 0)) or None, density=12, spacing=2.0,
               bounds=((-14, -25, 0), (14, 25, 9)), cell=600.0, scratch=os.path.join(ROOT, '.audit', 'range', 'light'), map_id='range')
    print(f'[range] baked in {time.time() - began:.0f} s')
