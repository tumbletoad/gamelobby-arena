"""Builds Sluice around its collision, bakes its light and writes what ships.

node tools/forge/blender.mjs --minutes 45 maps/sluice/art/sluice.py [--look [names]] [--moving] [--bake] [--final [samples]] [--out folder]
  --look    pictures from Cycles, all cameras or the named ones, in .audit/sluice/look
  --water=  with --look: both chambers full up to these heights, one picture each, to see how much the level changes the light
  --moving  only the model of what moves, which carries no light
  --bake    light maps, probes and models into maps/sluice/assets, quick unless --final, which takes 768 samples or as many as it says"""
import json
import math
import os
import sys
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lib import export, heaven, kit, light, scene, surface

ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
args = [part for text in sys.argv[sys.argv.index('--') + 1:] for part in (text.split('=', 1) if text.startswith('--') else [text])]


def value(flag, other=None):
    return args[args.index(flag) + 1] if flag in args and args.index(flag) + 1 < len(args) and not args[args.index(flag) + 1].startswith('--') else other


with open(os.path.join(HERE, 'place.json'), encoding='utf8') as f:
    PLACE = json.load(f)
# The drawn sky is clear. Under it everything in the shade would be blue and dark, so the bake has a whiter and brighter one.
BAKED = {**PLACE['environment'], 'sky': {**PLACE['environment']['sky'], **PLACE['bake']}}
scene.reset()
import works
works.materials()
import hall, machine, lock, rooms
hall.build(); machine.build(); lock.build(); rooms.build()
works.spare()
bpy.context.view_layer.update()

triangles = {}
for ob in bpy.context.scene.objects:
    if ob.type == 'MESH':
        ob.data.calc_loop_triangles()
        key = ob.get('part') or ob.name
        triangles[key] = triangles.get(key, 0) + len(ob.data.loop_triangles)
print('[sluice]', sum(triangles.values()), 'triangles')
for key, n in sorted(triangles.items(), key=lambda i: -i[1])[:24]:
    print('[sluice]  ', n, key)

def flood(z):
    """Fills both chambers up to z and lifts the floating stairs. Seen from above, water of this map is dark and smooth."""
    if not bpy.data.materials.get('water_test'):
        works.plain('water_test', '#2c5450', 0.06)
    for h in works.HALVES:
        if old := bpy.data.objects.get(f'{h.name}_water'):
            bpy.data.objects.remove(old)
        works.sheet(f'{h.name}_water', [[(19, -8, z), (35, -8, z), (35, 8, z), (19, 8, z)], [(4.5, -6.5, z), (19, -6.5, z), (19, -1.5, z), (4.5, -1.5, z)]], 'water_test', [[(0, 0)] * 4] * 2, h.m)
        bpy.data.objects[f'{h.name}_raft'].location.z = max(works.DEEP + 0.45, z + 0.4)


if '--look' in args:
    names = value('--look')
    heaven.light(BAKED)
    out = value('--out', os.path.join(ROOT, '.audit', 'sluice', 'look'))
    levels = [float(v) for v in args[args.index('--water') + 1].split(',')] if '--water' in args else [None]
    for name, c in PLACE['cameras'].items():
        if names and name not in names.split(','):
            continue
        # Cameras are written in the axes of the game.
        flip = lambda v: (v[0], -v[2], v[1])
        cam = scene.camera(flip(c['eye']), flip(c['at']), c.get('fov', 100))
        for z in levels:
            if z is not None:
                flood(z)
                bpy.context.view_layer.update()
            scene.render(os.path.join(out, name + ('' if z is None else f'_{-z:g}') + '.png'), (1600, 900) if z is None else (960, 540), 48 if z is None else 160, math.log2(PLACE['environment']['picture']['exposure']), 'AgX - Medium High Contrast' if z is None else 'None')
        bpy.data.objects.remove(cam)

if '--bake' in args or '--moving' in args:
    out = value('--out', os.path.join(HERE, '..', 'assets'))
    os.makedirs(out, exist_ok=True)
    moves = [o for o in bpy.context.scene.objects if o.get('moves')]
    for o in moves:
        if o.get('light') == 'gone':
            o['light'], o.hide_render = 'shade', True
    # Each moving thing has its own node with its pivot at the origin of its mesh.
    export.glb(moves, os.path.join(out, 'moving.glb'), textures='none')

if '--bake' in args:
    light.bake(out, BAKED, preview='--final' not in args, samples=int(value('--final', 0)) or None, density=12, spacing=2.0, bounds=((-47, -30, -4), (47, 30, 13)), cell=600.0,
               scratch=os.path.join(ROOT, '.audit', 'sluice', 'light'), map_id='sluice')
