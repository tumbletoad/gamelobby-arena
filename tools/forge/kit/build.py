"""Builds the kit.
node tools/forge/blender.mjs --light tools/forge/kit/build.py [families or parts ...]     GLB files and kit.json
node tools/forge/blender.mjs tools/forge/kit/build.py --look <folder> [families or parts]  pictures only"""
import json
import math
import os
import sys
import time
import traceback
import bpy
from mathutils import Vector
from lib import export, kit, scene, surface

args = sys.argv[sys.argv.index('--') + 1:]
look = None
if '--look' in args:
    i = args.index('--look')
    look = args[i + 1]
    del args[i:i + 2]
out = os.path.join(surface.ROOT, 'assets', 'kit')
scene.reset()
every = kit.parts()
broken = []


def sound(names):
    """The parts that build. The others are reported and make the run fail at its end."""
    good = []
    for n in names:
        try:
            kit.make(n)
            good.append(n)
        except Exception:
            broken.append(n)
            print(f'{n} does not build', flush=True)
            traceback.print_exc()
    return good


def frame(points, way, fov=40, margin=1.06):
    """A camera that looks along `way` and just holds all points."""
    right = way.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(way)
    wide = math.tan(math.radians(fov / 2)) / margin
    middle, far = sum(points, Vector()) / len(points), 50.0
    for _ in range(12):
        seen = [(d.dot(right) / d.dot(way), d.dot(up) / d.dot(way)) for d in (p - middle + way * far for p in points)]
        low, high = [min(q[i] for q in seen) for i in (0, 1)], [max(q[i] for q in seen) for i in (0, 1)]
        middle += (right * (low[0] + high[0]) + up * (low[1] + high[1])) / 2 * far
        far *= max((high[0] - low[0]) / 2 / wide, (high[1] - low[1]) / 2 / (wide * 9 / 16)) ** 0.8
    return scene.camera(middle - way * far, middle, fov)


def triangles(me):
    me.calc_loop_triangles()
    return len(me.loop_triangles)


names = sound(n for n, (family, _) in every.items() if not args or n in args or family in args)
if look:
    scene.sky('studio')
    sun = bpy.data.objects['sun']
    sun.rotation_euler = (0.85, 0.0, 2.6)
    floor = bpy.data.meshes.new('floor')
    floor.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    ob = surface.box_uv(scene.link(bpy.data.objects.new('floor', floor)))
    ob.data.materials.append(surface.material('concrete_cast'))
    surface.colours(ob.data)
    groups = {}
    for n in names:
        groups.setdefault(every[n][0] if not args or every[n][0] in args else 'parts', []).append(n)
    for group, members in groups.items():
        sheets = [members[i:i + 8] for i in range(0, len(members), 8)]
        for k, sheet in enumerate(sheets):
            made, x, line, depth = [], 0.0, 0.0, 0.0
            sizes = []
            for n in sheet:
                me = kit.make(n)
                co = [v.co for v in me.vertices]
                sizes.append((n, Vector([min(c[i] for c in co) for i in range(3)]), Vector([max(c[i] for c in co) for i in range(3)])))
            wide = max(6.0, sum(hi.x - lo.x + 0.4 for _, lo, hi in sizes) / 2)
            for n, lo, hi in sorted(sizes, key=lambda s: -(s[2].z - s[1].z)):
                if x + hi.x - lo.x > wide and x > 0:
                    x, line, depth = 0.0, line + depth + 0.7, 0.0
                made.append(kit.place(n, (x - lo.x, line - lo.y, -lo.z)))
                x += hi.x - lo.x + 0.4
                depth = max(depth, hi.y - lo.y)
            bpy.context.view_layer.update()
            corners = [ob.matrix_world @ Vector(c) for ob in made for c in ob.bound_box]
            cam = frame(corners, Vector((-0.28, -0.86, -0.42)).normalized())
            scene.render(os.path.join(look, f'kit_{group}_{k}.png'), (1920, 1080), 48, 0.1, 'AgX - Medium High Contrast')
            for ob in (*made, cam):
                bpy.data.objects.remove(ob)
    sys.exit(len(broken) > 0)

index_path = os.path.join(out, 'kit.json')
index = json.load(open(index_path)) if os.path.exists(index_path) and args else {}
families = sorted({every[n][0] for n in names}, key=kit.FAMILIES.index)
for family in families:
    began = time.time()
    objects = []
    for n in [n for n, (f, _) in every.items() if f == family and n not in broken]:
        me = kit.make(n)
        count = [triangles(me)]
        objects.append(kit.place(n))
        for lod in (1, 2):
            if count[0] < (400, 1200)[lod - 1]:
                break
            lighter = kit.make(n, lod)
            t = triangles(lighter)
            if t > count[-1] * 0.7:
                continue
            count.append(t)
            ob = kit.place(n, lod=lod)
            ob.name = f'{n}_lod{len(count) - 1}'
            objects.append(ob)
        co = [v.co for v in me.vertices]
        lo, hi = [min(c[i] for c in co) for i in range(3)], [max(c[i] for c in co) for i in range(3)]
        index[n] = dict(file=family + '.glb', triangles=count, materials=[m.name for m in me.materials],
                        min=[round(lo[0], 3), round(lo[2], 3), round(-hi[1], 3)], max=[round(hi[0], 3), round(hi[2], 3), round(-lo[1], 3)])
    export.glb(objects, os.path.join(out, family + '.glb'), textures='none')
    for ob in objects:
        bpy.data.objects.remove(ob)
    print(f'{family}: {len(objects)} meshes in {time.time() - began:.0f} s', flush=True)
index = {n: index[n] for n in every if n in index}
with open(index_path, 'w', encoding='utf8', newline='\n') as f:
    f.write('{\n' + ',\n'.join(f' {json.dumps(n)}: {json.dumps(v)}' for n, v in index.items()) + '\n}\n')
sys.exit(len(broken) > 0)
