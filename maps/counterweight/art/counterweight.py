"""Builds Counterweight around its collision, bakes its light and writes what ships.

node tools/forge/blender.mjs --minutes 45 maps/counterweight/art/counterweight.py [--look [names]] [--moving] [--bake] [--final [samples]] [--out folder]
  --look    pictures from Cycles, all cameras or the named ones, in .audit/counterweight/look
  --cameras file   with --look: other cameras than those of place.json
  --deck=   with --look: the height of Ember's deck in metres, Tide's stands as far on the other side of zero
  --check   lists what hangs in the air, where the picture and the collision differ, and from where the way up can be seen
  --moving  only the model of what moves, which carries no light
  --bake    light maps, probes and models into maps/counterweight/assets, quick unless --final"""
import json
import math
import os
import sys
import time
import bpy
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
from works import PLACE, flip
works.materials()
import deck, quarry, rooms, tower, ways, wheel
if '--check' in args:
    import check
    check.record()
for part in (quarry, tower, rooms, ways, wheel, deck):
    began = time.time()
    part.build()
    print(f'[counterweight] {part.__name__} built in {time.time() - began:.1f} s')
tower.rest()
bpy.context.view_layer.update()
light.spot((-24, 0, 3), (-35.2, -14, -5), (-12, 14, 9.5), 'ember')
light.spot((24, 0, 3), (12, -14, -5), (35.2, 14, 9.5), 'tide')
light.spot((0, 8, 6.5), (-12, -14, 4.5), (12, 14, 14), 'head')

BAKED = {**PLACE['environment'], 'sky': {**PLACE['environment']['sky'], **PLACE['bake']}}
triangles = {}
for ob in bpy.context.scene.objects:
    if ob.type == 'MESH':
        ob.data.calc_loop_triangles()
        key = ob.get('part') or ob.name.split('.')[0]
        triangles[key] = triangles.get(key, 0) + len(ob.data.loop_triangles)
print('[counterweight]', sum(triangles.values()), 'triangles')
for key, n in sorted(triangles.items(), key=lambda i: -i[1])[:24]:
    print('[counterweight]  ', n, key)
moves = [o for o in bpy.context.scene.objects if o.get('moves')]

if '--check' in args:
    began = time.time()
    check.hangs()
    check.run(works.place)
    check.way_up(works.place)
    print(f'[counterweight] checked in {time.time() - began:.0f} s')

if '--look' in args:
    names = value('--look')
    deck.pose(float(value('--deck', 0)))
    heaven.light(BAKED)
    out, cameras = value('--out', os.path.join(ROOT, '.audit', 'counterweight', 'look')), PLACE['cameras']
    if value('--cameras'):
        with open(value('--cameras'), encoding='utf8') as f:
            cameras = json.load(f)['cameras']
    for name, c in cameras.items():
        if names and name not in names.split(','):
            continue
        cam = scene.camera(flip(c['eye']), flip(c['at']), c.get('fov', 100))
        scene.render(os.path.join(out, name + '.png'), (1600, 900), int(value('--samples', 48)), math.log2(PLACE['environment']['picture']['exposure']), 'AgX - Medium High Contrast')
        bpy.data.objects.remove(cam)

if '--bake' in args or '--moving' in args:
    out = value('--out', os.path.join(HERE, '..', 'assets'))
    os.makedirs(out, exist_ok=True)
    for o in moves:
        o['light'], o.hide_render = 'shade', True
    export.glb(moves, os.path.join(out, 'moving.glb'), textures='none')
if '--bake' in args:
    began = time.time()
    light.bake(out, BAKED, preview='--final' not in args, samples=int(value('--final', 0)) or None, density=12, spacing=2.0,
               bounds=((-35, -14, -6), (35, 14, 14)), cell=600.0, scratch=os.path.join(ROOT, '.audit', 'counterweight', 'light'), map_id='counterweight')
    print(f'[counterweight] baked in {time.time() - began:.0f} s')
