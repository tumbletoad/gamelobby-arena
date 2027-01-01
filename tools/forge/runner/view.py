"""Pictures of the finished light mesh with its baked maps, in any frame of any clip.

node tools/forge/blender.mjs tools/forge/runner/view.py <out.png> <WxH> <samples> <columns> <clip@seconds:view[:colour]> ...
A plus sign starts another sheet in the same run.
"""
import os
import pickle
import sys
import numpy as np
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import look                                     # noqa: E402
import skeleton as sk                           # noqa: E402
from build import OUT                           # noqa: E402

TEAM = {'ember': '#FF5A36', 'tide': '#2F9BFF', 'moss': '#7FC04A', 'plum': '#B06BE0', 'white': '#E8E8E8'}


def linear(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)) + (1,)


def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t, l = m.node_tree.nodes, m.node_tree.links
    s = t['Principled BSDF']
    tex = {}
    for k in ('base', 'normal', 'orm', 'mask'):
        n = t.new('ShaderNodeTexImage')
        n.image = bpy.data.images.load(os.path.join(OUT, f'{name}_{k}.png'))
        n.image.colorspace_settings.name = 'sRGB' if k == 'base' else 'Non-Color'
        tex[k] = n
    team = t.new('ShaderNodeRGB')
    team.name = 'team'
    mul = t.new('ShaderNodeMix')
    mul.data_type, mul.blend_type = 'RGBA', 'MULTIPLY'
    l.new(tex['base'].outputs[0], mul.inputs[6])
    l.new(team.outputs[0], mul.inputs[7])
    l.new(mul.outputs[2], s.inputs['Base Color'])
    split = t.new('ShaderNodeSeparateColor')
    l.new(tex['mask'].outputs[0], split.inputs[0])
    l.new(split.outputs[0], mul.inputs[0])
    l.new(team.outputs[0], s.inputs['Emission Color'])
    lamp = t.new('ShaderNodeMath')
    lamp.operation = 'MULTIPLY'
    lamp.inputs[1].default_value = 1.85
    l.new(split.outputs[1], lamp.inputs[0])
    l.new(lamp.outputs[0], s.inputs['Emission Strength'])
    sep = t.new('ShaderNodeSeparateColor')
    l.new(tex['orm'].outputs[0], sep.inputs[0])
    l.new(sep.outputs[1], s.inputs['Roughness'])
    l.new(sep.outputs[2], s.inputs['Metallic'])
    nm = t.new('ShaderNodeNormalMap')
    l.new(tex['normal'].outputs[0], nm.inputs['Color'])
    l.new(nm.outputs[0], s.inputs['Normal'])
    return m


class Runner:
    def __init__(self, mats, parts):
        self.obs = {}
        for n, o in parts.items():
            me = bpy.data.meshes.new(n)
            me.vertices.add(len(o['v']))
            me.vertices.foreach_set('co', o['v'].ravel())
            me.loops.add(o['t'].size)
            me.loops.foreach_set('vertex_index', o['t'].astype(np.int32).ravel())
            me.polygons.add(len(o['t']))
            me.polygons.foreach_set('loop_start', np.arange(0, o['t'].size, 3, dtype=np.int32))
            me.polygons.foreach_set('use_smooth', np.ones(len(o['t']), bool))
            me.update()
            me.uv_layers.new(name='uv').uv.foreach_set('vector', o['uv'][o['t']].ravel())
            me.materials.append(mats[{'a': 'body', 'b': 'arms'}[o['sheet']]])
            ob = bpy.data.objects.new(n, me)
            bpy.context.collection.objects.link(ob)
            self.obs[n] = (ob, o)

    def pose(self, P, R):
        M = np.einsum('bij,bkj->bik', R, sk.REST_ROT)
        T = P - np.einsum('bij,bj->bi', M, sk.REST_POS)
        for n, (ob, o) in self.obs.items():
            m = np.einsum('nk,nkij->nij', o['weights'], M[o['joints']])
            t = np.einsum('nk,nki->ni', o['weights'], T[o['joints']])
            v = np.einsum('nij,nj->ni', m, o['v']) + t
            q = np.einsum('nij,nj->ni', m, o['n'])
            q /= np.linalg.norm(q, axis=1)[:, None]
            ob.data.vertices.foreach_set('co', v.astype(np.float32).ravel())
            ob.data.normals_split_custom_set_from_vertices(q.tolist())
            ob.data.update()


def main():
    a, sheets = sys.argv[sys.argv.index('--') + 1:], [[]]
    for x in a:
        if x == '+':
            sheets.append([])
        else:
            sheets[-1].append(x)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    look.gpu(32, 64, 64)
    look.studio('paint')
    mats = {n: material(n) for n in ('body', 'arms')}
    runner = Runner(mats, pickle.load(open(os.path.join(OUT, 'low.pkl'), 'rb')))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.sensor_width = cam.data.sensor_height = 36
    bpy.context.collection.objects.link(cam)
    s = bpy.context.scene
    s.camera = cam
    for sheet in sheets:
        out, size, samples, cols, jobs = os.path.abspath(sheet[0]), sheet[1], int(sheet[2]), int(sheet[3]), sheet[4:]
        w, h = map(int, size.split('x'))
        s.render.resolution_x, s.render.resolution_y, s.cycles.samples = w, h, samples
        cam.data.sensor_fit = 'VERTICAL' if h > w else 'HORIZONTAL'
        tiles = []
        for j in jobs:
            what, view, *rest = j.split(':')
            P, R = look.frame_of(what)
            runner.pose(P, R)
            for m in ('body', 'arms'):
                mats[m].node_tree.nodes['team'].outputs[0].default_value = linear(TEAM[rest[0] if rest and rest[0] else 'ember'])
            look.aim(cam, look.VIEWS[view] if view in look.VIEWS else tuple(map(float, view.split(','))))
            s.render.filepath = out + '.tile.png'
            bpy.ops.render.render(write_still=True)
            tiles.append(look.read(s.render.filepath).copy())
            os.remove(s.render.filepath)
        look.write(out, look.sheet(tiles, cols))
        print('>> drew', out)


if __name__ == '__main__':
    main()
