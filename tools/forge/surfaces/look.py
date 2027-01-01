"""Pictures of surfaces for a critical eye: 1 m, 4 m, along the wall and from 60 m.
node tools/forge/blender.mjs tools/forge/surfaces/look.py <folder> [--sky studio] [--samples 48] <names ...>"""
import os
import sys
import tempfile
import bpy
import numpy as np
from lib import image, scene, surface

args = sys.argv[sys.argv.index('--') + 1:]


def option(name, default):
    if name in args:
        i = args.index(name)
        value = args[i + 1]
        del args[i:i + 2]
        return value
    return default


sky, samples, views = option('--sky', 'studio'), int(option('--samples', 48)), int(option('--views', 4))
out, names = args[0], args[1:]
scene.reset()
scene.sky(sky)
sun = bpy.data.objects['sun']
sun.rotation_euler = (0.90, 0.0, 1.05)      # rakes over a wall that faces -Y


def plane(name, corners):
    me = bpy.data.meshes.new(name)
    me.from_pydata(corners, [], [range(len(corners))])
    return surface.box_uv(scene.link(bpy.data.objects.new(name, me)))


wall = plane('wall', [(-45, 0, 0), (45, 0, 0), (45, 0, 12), (-45, 0, 12)])
floor = plane('floor', [(-45, -75, 0), (45, -75, 0), (45, 0, 0), (-45, 0, 0)])
sheet = plane('sheet', [(-6, -0.004, 0), (6, -0.004, 0), (6, -0.004, 6), (-6, -0.004, 6)])
for ob in (wall, floor, sheet):
    surface.colours(ob.data)
VIEWS = [((0.55, -1.0, 1.55), (0.25, 0, 1.35), 62), ((3.2, -4.0, 1.7), (0.8, 0, 1.5), 70),
         ((-9, -2.2, 1.7), (14, 1.5, 2.2), 78), ((8, -60, 1.7), (0, 0, 4.0), 34)]
for name in names:
    for ob in (wall, floor):
        ob.data.materials.clear()
        ob.data.materials.append(surface.material('concrete_board' if surface.index()[name].get('decal') else name))
    sheet.hide_render = not surface.index()[name].get('decal')
    sheet.data.materials.clear()
    sheet.data.materials.append(surface.material(name))
    tiles = []
    for eye, target, fov in VIEWS[:views]:
        cam = scene.camera(eye, target, fov)
        with tempfile.TemporaryDirectory() as tmp:
            path = scene.render(os.path.join(tmp, 'v.png'), (960, 540), samples, 0.35, 'AgX - Medium High Contrast')
            tiles.append(image.read(path)[..., :3])
        bpy.data.objects.remove(cam)
    image.write(os.path.join(out, name + '.png'), np.vstack([np.hstack(tiles[i:i + 2]) for i in range(0, views, 2)]))
    print('looked at', name)
