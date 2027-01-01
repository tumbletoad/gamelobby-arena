"""Pictures of a shaped armour in any frame of any clip, for judging it. One run draws several sheets.

node tools/forge/blender.mjs tools/forge/runner/look.py <out.png> <clay|paint|black> <WxH> <samples> <columns> <pose:view> ... [+ <out.png> ...]
A pose is rest, a name from clips.POSES or clip@seconds, with /tool@pitch for hands on a tool. A view is a name from VIEWS or azimuth,elevation,distance,x,y,z,lens.
"""
import os
import sys
import numpy as np
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
CACHE = os.path.abspath(os.path.join(HERE, '..', '..', '..', '.audit', 'runner', 'cache'))

# azimuth 0 looks at the face, 90 at the runner's left side.
VIEWS = {
    'front': (0, 4, 5.2, 0, 0, 0.93, 85), 'left': (90, 4, 5.2, 0, 0, 0.93, 85), 'right': (-90, 4, 5.2, 0, 0, 0.93, 85), 'back': (180, 6, 5.2, 0, 0, 0.93, 85),
    'fl': (38, 6, 5.2, 0, 0, 0.93, 85), 'fr': (-38, 6, 5.2, 0, 0, 0.93, 85), 'bl': (142, 10, 5.2, 0, 0, 0.93, 85), 'br': (-142, 10, 5.2, 0, 0, 0.93, 85),
    'low': (28, -12, 4.2, 0, 0, 0.98, 60),
    'head': (32, 4, 1.7, 0, 0.0, 1.62, 100), 'headf': (0, 2, 1.7, 0, 0.0, 1.62, 100), 'heads': (90, 3, 1.7, 0, 0.0, 1.62, 100), 'headb': (150, 12, 1.7, 0, 0.0, 1.62, 100),
    'chest': (-20, 6, 2.2, 0, 0, 1.33, 85), 'chestl': (35, 6, 2.2, 0, 0, 1.33, 85), 'backu': (165, 10, 2.2, 0, 0, 1.30, 85),
    'ram': (70, 12, 1.9, -0.40, 0.08, 1.08, 85), 'ramf': (15, 5, 1.9, -0.42, 0.08, 1.05, 85), 'hand': (-75, 10, 1.3, 0.50, 0.10, 0.92, 100),
    'legs': (30, 4, 2.9, 0, 0, 0.45, 85), 'legsb': (150, 6, 2.9, 0, 0, 0.45, 85), 'boots': (50, 14, 1.8, 0, 0.05, 0.12, 85), 'hips': (20, 2, 2.2, 0, 0, 0.93, 85),
}
#            base colour            metal rough bump
LOOK = {
    0: ((0.017, 0.019, 0.021), 0.0, 0.92, 0.5), 1: ((0.50, 0.074, 0.040), 0.0, 0.57, 0.0), 2: ((0.27, 0.26, 0.245), 1.0, 0.38, 0.0), 3: ((0.070, 0.070, 0.069), 0.8, 0.50, 0.0),
    4: ((0.0085, 0.009, 0.010), 0.0, 0.58, 0.0), 5: ((0.004, 0.005, 0.006), 0.0, 0.26, 0.0), 6: ((0.055, 0.061, 0.067), 0.0, 0.62, 0.0), 7: ((0.9, 0.2, 0.05), 0.0, 0.3, 0.0),
}


def material(i, style):
    m = bpy.data.materials.new(f'm{i}')
    m.use_nodes = True
    t, l = m.node_tree.nodes, m.node_tree.links
    s = t['Principled BSDF']
    if style == 'black':
        e = t.new('ShaderNodeEmission')
        e.inputs[0].default_value = (0, 0, 0, 1)
        l.new(e.outputs[0], t['Material Output'].inputs[0])
        return m
    c, metal, rough, bump = LOOK[i]
    if style == 'clay':
        c, metal, rough, bump = {0: (0.17, 0.168, 0.165), 4: (0.17, 0.168, 0.165), 5: (0.03, 0.03, 0.03)}.get(i, (0.36, 0.355, 0.345)), 0, 0.6, 0
    s.inputs['Base Color'].default_value = (*c, 1)
    s.inputs['Metallic'].default_value = metal
    s.inputs['Roughness'].default_value = rough
    if style == 'paint' and i in (1, 3, 6):
        # Paint is never quite even: broad, faint changes of tone and gloss.
        n = t.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = 9
        n.inputs['Detail'].default_value = 6
        g = t.new('ShaderNodeTexCoord')
        l.new(g.outputs['Object'], n.inputs['Vector'])
        r = t.new('ShaderNodeMapRange')
        r.inputs[3].default_value, r.inputs[4].default_value = rough - 0.09, rough + 0.09
        l.new(n.outputs[0], r.inputs[0])
        l.new(r.outputs[0], s.inputs['Roughness'])
    if style == 'paint' and bump:
        # Weave of the suit.
        g = t.new('ShaderNodeTexCoord')
        w = t.new('ShaderNodeTexMagic')
        w.inputs['Scale'].default_value = 260
        b = t.new('ShaderNodeBump')
        b.inputs['Strength'].default_value = bump
        b.inputs['Distance'].default_value = 0.0008
        l.new(g.outputs['Object'], w.inputs['Vector'])
        l.new(w.outputs[1], b.inputs['Height'])
        l.new(b.outputs[0], s.inputs['Normal'])
    if style == 'paint' and i == 5:
        f = t.new('ShaderNodeLayerWeight')
        f.inputs[0].default_value = 0.35
        r = t.new('ShaderNodeMapRange')
        r.inputs[1].default_value, r.inputs[2].default_value, r.inputs[3].default_value, r.inputs[4].default_value = 0.0, 0.6, OPTIC, 0.0
        l.new(f.outputs[1], r.inputs[0])
        l.new(r.outputs[0], s.inputs['Emission Strength'])
        s.inputs['Emission Color'].default_value = (1.0, 0.16, 0.04, 1)
        s.inputs['Specular IOR Level'].default_value = 0.25
    return m


OPTIC = 0.10


class Figure:
    """The shaped parts, moved by their skin weights."""

    def __init__(self):
        import skeleton as sk
        self.sk, self.parts = sk, []
        d = np.load(os.path.join(CACHE, 'runner.npz'))
        for k in d.files:
            if not k.endswith('/v'):
                continue
            n = k[:-2]
            v, q = d[k], d[n + '/q']
            me = bpy.data.meshes.new(n)
            me.vertices.add(len(v))
            me.vertices.foreach_set('co', v.ravel())
            me.loops.add(q.size)
            me.loops.foreach_set('vertex_index', q.ravel())
            me.polygons.add(len(q))
            me.polygons.foreach_set('loop_start', np.arange(0, q.size, 4, dtype=np.int32))
            me.polygons.foreach_set('use_smooth', np.ones(len(q), bool))
            me.update()
            ob = bpy.data.objects.new(n, me)
            bpy.context.collection.objects.link(ob)
            self.parts.append((me, v, d[n + '/j'].astype(int), d[n + '/w'], int(d[n + '/m'])))

    def dress(self, mats):
        for me, *_, m in self.parts:
            me.materials.clear()
            me.materials.append(mats[m])

    def pose(self, P, R):
        sk = self.sk
        M = np.einsum('bij,bkj->bik', R, sk.REST_ROT)
        T = P - np.einsum('bij,bj->bi', M, sk.REST_POS)
        for me, v, j, w, _ in self.parts:
            if (w[:, 0] > 0.999).all() and (j[:, 0] == j[0, 0]).all():
                out = v @ M[j[0, 0]].T + T[j[0, 0]]
            else:
                out = np.einsum('nk,nkij,nj->ni', w, M[j], v) + np.einsum('nk,nki->ni', w, T[j])
            me.vertices.foreach_set('co', out.astype(np.float32).ravel())
            me.update()


def frame_of(what):
    """Bone places and frames for a pose given by name, see the top of this file."""
    import clips
    import skeleton as sk
    from motion import pose
    move, _, hold = what.partition('/')
    name, _, at = move.partition('@')
    if name == 'rest':
        return sk.REST_POS.copy(), sk.REST_ROT.copy()
    if name in clips.POSES:
        c = dict(clips.POSES[name])
    else:
        k = clips.make(name)
        i = min(int(round(float(at or 0) * k.fps)), k.count - 1)
        c = k.controls(i)
        if not hold and hasattr(k, 'P'):
            return k.P[i], k.R[i]
    if hold:
        import holds
        tool, _, pitch = hold.partition('@')
        c = holds.over(c, tool, float(pitch or 0))
    return pose(c)


def studio(style):
    """Clay stands in a soft studio, paint in neutral daylight: a sun, a pale sky and a grey yard."""
    w = bpy.data.worlds.new('w')
    bpy.context.scene.world = w
    w.use_nodes = True
    t, l = w.node_tree.nodes, w.node_tree.links
    lights = []
    if style == 'paint':
        g, x, r = t.new('ShaderNodeTexCoord'), t.new('ShaderNodeSeparateXYZ'), t.new('ShaderNodeValToRGB')
        l.new(g.outputs['Generated'], x.inputs[0])
        l.new(x.outputs[2], r.inputs[0])
        e = r.color_ramp.elements
        e[0].position, e[0].color = 0.0, (0.44, 0.48, 0.52, 1)
        e[1].position, e[1].color = 0.75, (0.20, 0.28, 0.40, 1)
        l.new(r.outputs[0], t['Background'].inputs[0])
        t['Background'].inputs[1].default_value = 1.0
        sun = bpy.data.lights.new('sun', 'SUN')
        sun.energy, sun.angle, sun.color = 3.6, 0.02, (1, 0.95, 0.88)
        lights.append((sun, (-2.4, 3.0, 3.6)))
    else:
        t['Background'].inputs[0].default_value = (0.36, 0.40, 0.44, 1)
        t['Background'].inputs[1].default_value = 0.55
        for loc, size, power, col in (((-2.6, 3.4, 4.2), 1.6, 330, (1, 0.96, 0.9)), ((4.0, 1.0, 2.2), 2.6, 90, (0.8, 0.9, 1)), ((1.5, -4.0, 3.4), 1.4, 300, (0.92, 0.96, 1)), ((-3.6, -2.4, 1.6), 1.2, 120, (1, 0.95, 0.9))):
            a = bpy.data.lights.new('l', 'AREA')
            a.size, a.energy, a.color = size, power, col
            lights.append((a, loc))
    for a, loc in lights:
        o = bpy.data.objects.new('l', a)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, 1.0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(o)
    bpy.ops.mesh.primitive_plane_add(size=200)
    g = bpy.context.object
    m = bpy.data.materials.new('floor')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.30, 0.31, 0.31, 1) if style != 'paint' else (0.24, 0.235, 0.225, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.85
    g.data.materials.append(m)
    return g


def gpu(samples, w, h):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'
    p.get_devices()
    for d in p.devices:
        d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPTIX'
    s.cycles.max_bounces = 5
    s.render.resolution_x, s.render.resolution_y = w, h
    s.render.use_persistent_data = True
    s.view_settings.view_transform = 'Khronos PBR Neutral'
    s.render.image_settings.file_format = 'PNG'


def aim(cam, v):
    az, el, dist, x, y, z, lens = v
    a, e = np.radians(az), np.radians(el)
    t = Vector((x, y, z))
    # The runner faces +y with its left at -x.
    cam.location = t + Vector((-np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e))) * dist
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens


def read(path):
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1]


def write(path, a):
    h, w = a.shape[:2]
    if a.shape[2] == 3:
        a = np.concatenate([a, np.ones((h, w, 1), np.float32)], 2)
    im = bpy.data.images.new('sheet', w, h)
    im.pixels.foreach_set(a[::-1].astype(np.float32).ravel())
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()
    bpy.data.images.remove(im)


def sheet(tiles, cols, gap=4):
    h, w = tiles[0].shape[:2]
    rows = -(-len(tiles) // cols)
    out = np.ones((rows * h + (rows - 1) * gap, cols * w + (cols - 1) * gap, 4), np.float32)
    for i, t in enumerate(tiles):
        y, x = i // cols * (h + gap), i % cols * (w + gap)
        out[y:y + h, x:x + w] = t
    return out


class Stage:
    """A scene in one style that can draw the figure in many poses and views."""

    def __init__(self, style, samples=48):
        for c in (bpy.data.objects, bpy.data.meshes, bpy.data.lights, bpy.data.materials, bpy.data.worlds):
            for x in list(c):
                if not x.name.startswith('keep'):
                    c.remove(x)
        gpu(samples, 64, 64)
        self.style, self.scene = style, bpy.context.scene
        self.floor = studio(style)
        self.mats = {i: material(i, style) for i in LOOK}
        self.cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        self.cam.data.sensor_width = self.cam.data.sensor_height = 36
        self.cam.data.clip_end = 500
        bpy.context.collection.objects.link(self.cam)
        self.scene.camera = self.cam
        if style == 'black':
            self.floor.hide_render = True
            n = self.scene.world.node_tree.nodes['Background'].inputs
            n[0].default_value, n[1].default_value = (0.55, 0.55, 0.55, 1), 1
            self.scene.view_settings.view_transform = 'Standard'

    def figure(self):
        f = Figure()
        f.dress(self.mats)
        return f

    def shot(self, view, w, h, tmp):
        s = self.scene
        s.render.resolution_x, s.render.resolution_y = w, h
        self.cam.data.sensor_fit = 'VERTICAL' if h > w else 'HORIZONTAL'
        aim(self.cam, VIEWS[view] if view in VIEWS else tuple(map(float, view.split(','))) if isinstance(view, str) else view)
        s.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        t = read(tmp).copy()
        os.remove(tmp)
        return t


def main():
    """Several sheets can share one run, separated by a plus sign."""
    a = sys.argv[sys.argv.index('--') + 1:]
    sheets = [[]]
    for x in a:
        if x == '+':
            sheets.append([])
        else:
            sheets[-1].append(x)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for out, style, size, samples, cols, *jobs in sheets:
        out = os.path.abspath(out)
        w, h = map(int, size.split('x'))
        stage = Stage(style, int(samples))
        figure, now, tiles = stage.figure(), None, []
        for j in jobs:
            what, view = j.split(':')
            if what != now:
                figure.pose(*frame_of(what))
                now = what
            tiles.append(stage.shot(view, w, h, out + '.tile.png'))
        write(out, sheet(tiles, int(cols)))
        print('>> drew', out)


if __name__ == '__main__':
    main()
