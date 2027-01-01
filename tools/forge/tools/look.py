"""Pictures of the dense models in Cycles, several tools in one run.
node tools/forge/blender.mjs tools/forge/tools/look.py <tool,tool> <folder> [view ...]
Views: fp in the hands, world in the hall, and left right rear front top in the studio. `fine` renders larger and cleaner."""
import importlib
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, Euler
import kit
import paint
import studio
from lib import scene

args = sys.argv[sys.argv.index('--') + 1:]
out = args[1]
views = args[2:] or ['fp', 'left', 'rear']
fine = 'fine' in views
views = [v for v in views if v != 'fine']
SIZE, SAMPLES = ((2560, 1440), 160) if fine else ((1920, 1080), 48)
S = .001
VIEWS = {'left': (-1, .12, .22), 'right': (1, .12, .22), 'rear': (-.42, -1, .55), 'front': (-.6, 1, .35), 'top': (-.05, -.15, 1)}


def gloves(tool, root):
    m = studio.plain('glove', (.035, .036, .04), .62)
    for side, key in (('r', 'grip_r'), ('l', 'grip_l')):
        q = tool.points[key]
        mesh = kit.field_mesh('hand', studio.hand(side, 17), 2.0)
        studio.smooth(mesh)
        turn = Matrix.Rotation(math.radians(-9), 4, 'X') if side == 'r' else Matrix.Rotation(math.radians(80), 4, 'X') if q['up'][1] else Matrix()
        studio.link('hand', mesh, m, root, Matrix.Translation(q['at']) @ turn)


for name in args[0].split(','):
    module = importlib.import_module(name)
    scene.reset()
    bpy.context.scene.render.threads_mode = 'FIXED'
    bpy.context.scene.render.threads = 12
    tool = kit.Tool(name, 'clay', .7)
    module.build(tool)
    root = studio.show(tool, paint.materials(module.ENAMEL, S), S)
    print(name, 'parts', len(tool.parts), 'dense faces', sum(len(p.hi.polygons) for p in tool.parts.values()))
    if hasattr(module, 'ITEMS'):
        # Things that lie in the arena: one picture each.
        scene.sky('studio')
        studio.link('slab', kit.prism_mesh('f', [(-9, -9), (9, -9), (9, 9), (-9, 9)], -.46, -.45, 0, 1, None, 'z'), studio.plain('floor', (.30, .30, .29), .8))
        def family(node):
            while tool.nodes[node]['parent']:
                node = tool.nodes[node]['parent']
            return node
        for item, x in module.ITEMS.items():
            ends = np.concatenate([np.array(o.bound_box) for o in root.children if family(o['node']) == item])
            c, size = Vector((ends.min(0) + ends.max(0)) / 2) * S, float(np.linalg.norm(ends.max(0) - ends.min(0))) * S
            studio.camera(c + Vector((-.5, 1, .42) if item != 'marker' else (-.3, 1, 1.1)).normalized() * size * 2.1, c, 24)
            scene.render(f'{out}/item_{item}.jpg', (1280, 960), SAMPLES)
            for o in [o for o in bpy.data.objects if o.name.startswith('cam')]:
                bpy.data.objects.remove(o)
        continue
    boxes = [np.array(o.bound_box) for o in root.children]
    if hasattr(module, 'HOLD'):
        # Where the tool stands on a picture of 1600 x 900. The rule: nothing above 66% of the height, the bulk right of 60% of the width.
        h = module.HOLD
        m = Matrix.LocRotScale(Vector(h['at']), Euler([math.radians(a) for a in (h['turn'][0], h['turn'][2], h['turn'][1])], 'YXZ'), Vector((S, S, S)))
        some = []
        for p in tool.parts.values():
            co = np.empty(len(p.hi.vertices) * 3, np.float32)
            p.hi.vertices.foreach_get('co', co)
            some.append(co.reshape(-1, 3)[::20])
        co = np.concatenate(some)
        q = co @ np.array(m.to_3x3()).T + np.array(m.translation)
        q = q[q[:, 1] > .05]
        f = 450 / math.tan(math.radians(27.5))
        px, py = 800 + f * q[:, 0] / q[:, 1], 450 - f * q[:, 2] / q[:, 1]
        seen = py < 900
        print(f'{name} on the picture: from x {px[seen].min():.0f} ({px[seen].min() / 16:.0f}%) to {px[seen].max():.0f}, top y {py.min():.0f} ({py.min() / 9:.1f}%), {(px[seen] < 960).mean() * 100:.0f}% of it left of 60%')
    lo, hi = np.min([b.min(0) for b in boxes], 0) * S, np.max([b.max(0) for b in boxes], 0) * S
    for v in views:
        if v == 'fp':
            h = module.HOLD
            root.location = h['at']
            root.rotation_euler = Euler([math.radians(a) for a in (h['turn'][0], h['turn'][2], h['turn'][1])], 'YXZ')
            scene.sky('sluice')
            studio.hall()
            gloves(tool, root)
            studio.camera((0, 0, 0), (0, 1, 0))
        elif v == 'world':
            # As another runner would hold it, close by, in the same hall.
            c, size = Vector((lo + hi) / 2), float(np.linalg.norm(hi - lo))
            root.rotation_euler = Euler((math.radians(4), 0, math.radians(118)))
            root.location = Vector((0, size * 2.0, -.10)) - root.rotation_euler.to_matrix() @ c
            scene.sky('sluice')
            studio.hall()
            studio.camera((0, 0, .06), (0, size * 2.0, -.10), 30)
        else:
            root.location, root.rotation_euler = (0, 0, 0), (0, 0, 0)
            scene.sky('studio')
            c, size = (lo + hi) / 2, float(np.linalg.norm(hi - lo))
            d = Vector(VIEWS[v]).normalized()
            studio.camera(Vector(c) + d * size * 2.2, c, 21 if v in ('left', 'right', 'top') else 24)
            z = float(lo[2])
            studio.link('slab', kit.prism_mesh('f', [(-6, -6), (6, -6), (6, 6), (-6, 6)], z - .06, z - .05, 0, 1, None, 'z'), studio.plain('floor', (.30, .30, .29), .8))
        scene.render(f'{out}/{name}_{v}.jpg', SIZE, SAMPLES)
        for o in [o for o in bpy.data.objects if o.name.startswith(('slab', 'hand', 'cam'))]:
            bpy.data.objects.remove(o)
