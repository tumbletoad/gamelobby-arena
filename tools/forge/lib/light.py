"""Bakes the light of a map and writes everything the engine needs to show it.

    from lib import light
    light.bake('maps/sluice/assets', 'sluice')            # the open scene, a preset or an environment file

Writes into the folder
    world.glb        large still things with a light map on the second UV set, one node `light_<n>` per map
    props.glb        dense and small things, instanced, lit by the probes
    light_<n>.ktx2   outgoing light of a white surface (irradiance / pi): sky, bounces and lamps, without direct sun
    sun_<n>.ktx2     share of the sun that arrives, one channel, only with sun_mask=True
    light.probes     the grid for moving objects, see src/render/light/volume.ts
    light.json       sizes, reflection spots, budgets

Properties on objects steer it
    light    'map' or 'probe' to overrule the choice, 'shade' for things that only throw shade and are not written
    texels   texels per metre, instead of the density of the bake
    glare    for the case of a lamp, 0 to 1: the share that stays of all light beyond GLARE. Without it iron right beside a lamp is as white as its tubes
Empties made by `spot` become reflection spots."""
import json
import math
import os
import subprocess
import tempfile
import time
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from . import export, heaven, image, scene, surface

F = np.float32
CELL = 4          # texels, the size of a compressed block. Charts never share one.
WIDTH = 4096      # of a light map, at most
GLARE = 0.35      # what a well lit wall has
MEND = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'mend.ts')


def engine(v):
    """Blender axes to those of the engine."""
    return [float(v[0]), float(v[2]), float(-v[1])]


def spot(at, low, high, name='spot'):
    """A place where the engine takes reflections, with the room it stands for, in Blender axes."""
    ob = bpy.data.objects.new(name, None)
    ob.location = at
    ob['spot'] = [*low, *high]
    return scene.link(ob)


# Collecting

class Shape:
    """Triangles of one mesh as arrays, shared by all its instances."""

    def __init__(self, me):
        me.calc_loop_triangles()
        n, t = len(me.vertices), len(me.loop_triangles)
        loops = len(me.loops)
        self.co = np.empty(n * 3, F); me.vertices.foreach_get('co', self.co); self.co = self.co.reshape(-1, 3)
        self.vert = np.empty(loops, np.int32); me.loops.foreach_get('vertex_index', self.vert)
        self.normal = np.empty(loops * 3, F); me.corner_normals.foreach_get('vector', self.normal); self.normal = self.normal.reshape(-1, 3)
        self.tris = np.empty(t * 3, np.int32); me.loop_triangles.foreach_get('loops', self.tris); self.tris = self.tris.reshape(-1, 3)
        self.mat = np.empty(t, np.int32); me.loop_triangles.foreach_get('material_index', self.mat)
        self.uv = np.zeros(loops * 2, F)
        layer = me.uv_layers.get('UVMap') or me.uv_layers.active
        if layer:
            layer.uv.foreach_get('vector', self.uv)
        self.uv = self.uv.reshape(-1, 2)
        self.color = np.tile(np.array([0, 0, 0, 1], F), (loops, 1))
        layer = me.color_attributes.get('Color')
        if layer:
            got = np.empty(len(layer.data) * 4, F); layer.data.foreach_get('color', got); got = got.reshape(-1, 4)
            self.color = got[self.vert] if layer.domain == 'POINT' else got
        self.materials = [m.name if m else '' for m in me.materials] or ['']
        self.charts = {}

    def split(self, size, texels):
        """Charts for this scale and density. See Charts."""
        key = (*(round(abs(s), 3) for s in size), texels)
        if key not in self.charts:
            self.charts[key] = Charts(self, np.array([abs(s) for s in size], F), texels)
        return self.charts[key]


class Charts:
    """Cuts a mesh into flat pieces for the light map. Small faces get no room of their own:
    they take the light of the nearest place on a large face, as a bolt takes the light of its plate."""

    def __init__(self, shape, size, texels):
        co = shape.co * size
        corner = co[shape.vert[shape.tris]]                             # triangle, corner, xyz
        cross = np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])
        double = np.linalg.norm(cross, axis=1)
        flat = cross / np.maximum(double, 1e-12)[:, None]
        self.area = float(double.sum() / 2)
        # Neighbours by position, because hard edges and seams split vertices.
        _, weld = np.unique(np.round(co * 10000).astype(np.int64), axis=0, return_inverse=True)
        v = weld.ravel()[shape.vert[shape.tris]]
        edges = {}
        for t, (a, b, c) in enumerate(v.tolist()):
            for p, q in ((a, b), (b, c), (c, a)):
                edges.setdefault((p, q) if p < q else (q, p), []).append((t, p < q))
        near = [[] for _ in range(len(v))]
        for group in edges.values():
            if 1 < len(group) < 5:
                # Two faces of one skin run along their edge in opposite ways. Any other pair would fold over itself in the map.
                for t, way in group:
                    near[t] += [o for o, other in group if other != way]
        owner = np.full(len(v), -1, np.int32)
        self.frames = []                                                 # origin u v, axes, metres
        fl = flat.tolist()
        spare = double < 1e-10
        for seed in np.argsort(-double):
            if owner[seed] >= 0 or spare[seed]:
                continue
            ident, n = len(self.frames), fl[seed]
            owner[seed] = ident
            todo, mine = [seed], [seed]
            while todo:
                for o in near[todo.pop()]:
                    if owner[o] < 0 and fl[o][0] * n[0] + fl[o][1] * n[1] + fl[o][2] * n[2] > 0.66:
                        owner[o] = ident
                        todo.append(o); mine.append(o)
            self.frames.append(self._frame(corner[mine].reshape(-1, 3), n))
        wide = np.array([f[2] for f in self.frames], F).reshape(-1, 2)
        # A ring or a strip can be large in its frame and still thinner than a texel. Its mean width is twice its area over its outline.
        side = np.sort(np.stack([v, np.roll(v, -1, 1)], 2).reshape(-1, 2), 1)
        length = np.linalg.norm(corner - np.roll(corner, -1, 1), axis=2).ravel()
        whose = np.repeat(owner, 3)
        _, back, times = np.unique(np.column_stack([side, whose]), axis=0, return_inverse=True, return_counts=True)
        rim = (times[back.ravel()] == 1) & (whose >= 0)
        outline = np.bincount(whose[rim], length[rim], len(wide))
        thick = np.bincount(owner[owner >= 0], double[owner >= 0], len(wide)) / np.maximum(outline, 1e-9)
        own = (wide.min(1) >= 0.02) & (wide.max(1) >= 0.12) & (thick >= min(0.6 / texels, 0.08)) if len(wide) else np.zeros(0, bool)
        if not own.any() and len(own):
            own[np.argmax(wide.prod(1))] = True
        self.large = float(sum(double[owner == i].sum() / 2 for i in np.flatnonzero(own) if wide[i].min() > 0.25)) / max(self.area, 1e-9)
        lost = (owner < 0) | ~own[owner] if len(own) else np.ones(len(v), bool)
        if lost.any() and own.any():
            kept = np.flatnonzero(~lost)
            tree = BVHTree.FromPolygons(corner[kept].reshape(-1, 3).tolist(), [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(kept))])
            for t in np.flatnonzero(lost):
                centre = corner[t].mean(0) + flat[t] * 0.002
                hit = tree.find_nearest(Vector(centre.tolist()))[2]
                owner[t] = owner[kept[hit or 0]]
        self.guest = lost
        number = np.full(len(self.frames), -1, np.int32)
        number[own] = np.arange(own.sum())
        self.frames = [f for f, o in zip(self.frames, own) if o]
        self.owner = number[owner]
        # Position of every corner in its chart, 0 to 1.
        base = np.array([f[0] for f in self.frames], F); axes = np.array([f[1] for f in self.frames], F); wide = np.array([f[2] for f in self.frames], F)
        p = np.einsum('tcx,tax->tca', corner, axes[self.owner]) - base[self.owner][:, None]
        self.at = np.clip(p / np.maximum(wide[self.owner], 1e-6)[:, None], 0, 1).astype(F)
        # Room in blocks of four texels. One texel around the chart stays free for filtering.
        self.texels = texels
        want = np.maximum(np.round(wide * texels) + 1, 2)
        self.blocks = np.maximum(np.ceil((want + 2) / CELL), 1).astype(np.int32)

    @staticmethod
    def _frame(points, normal):
        n = Vector(normal)
        up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
        u = up.cross(n).normalized()
        v = n.cross(u)
        best = None
        for degrees in (0, 15, 30, 45, 60, 75):
            a = math.radians(degrees)
            axes = np.array([u * math.cos(a) + v * math.sin(a), v * math.cos(a) - u * math.sin(a)], F)
            p = points @ axes.T
            low, high = p.min(0), p.max(0)
            room = float(np.prod(high - low + 0.05))
            if best is None or room < best[0] * 0.93:
                best = (room, low, axes, high - low)
        return best[1], best[2], best[3]


def _pack(blocks, width):
    """Puts rectangles on pages, `width` blocks wide and high. Returns page, x, y per rectangle and the height of each page."""
    order = np.lexsort((-blocks[:, 0], -blocks[:, 1]))
    skies = []
    out = np.zeros((len(blocks), 3), np.int32)
    for i in order:
        w, h = blocks[i]
        for page in range(len(skies) + 1):
            if page == len(skies):
                skies.append(np.zeros(width, np.int32))
            sky = skies[page]
            top = np.lib.stride_tricks.sliding_window_view(sky, w).max(1)
            x = int(np.argmin(top))
            if top[x] + h <= width:
                out[i] = page, x, top[x]
                sky[x:x + w] = top[x] + h
                break
    return out, [int(s.max()) for s in skies]


# Materials and rays

def _spec(specs, name):
    """What the index says about a surface. A recipe's own copy of one, like decal_marks_ember, counts as that surface."""
    return specs.get(name) or specs.get(max((n for n in specs if name.startswith(n + '_')), key=len, default=''), {})


class _White:
    """Every receiving surface is white where it is baked and itself where light bounces. what='inside' counts back faces instead.
    what='behind' asks only for the light that comes through glass blocks from their other side. Their material property `passes` says how much of each colour does."""

    def __init__(self, what='light'):
        self.what, self.undo, self.specs = what, [], surface.index()

    def __enter__(self):
        for m in bpy.data.materials:
            t = m.node_tree
            if not t:
                continue
            out = next((n for n in t.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None)
            if not out:
                continue
            old = out.inputs['Surface'].links[0].from_socket if out.inputs['Surface'].links else None
            path, white, mix = (t.nodes.new('ShaderNode' + k) for k in ('LightPath', 'BsdfDiffuse', 'MixShader'))
            white.inputs['Color'].default_value = (1, 1, 1, 1)
            made = [path, white, mix]
            if self.what == 'behind':                                    # everything else is black there and costs next to nothing
                white = t.nodes.new('ShaderNodeBsdfTranslucent' if m.get('passes') else 'ShaderNodeEmission')
                white.inputs['Color'].default_value = (*m.get('passes', (0, 0, 0)), 1)
                made.append(white)
            other = old
            if _spec(self.specs, m.name).get('alpha' if self.what == 'inside' else 'decal'):    # a decal shades nothing, least of all its own wall
                other = t.nodes.new('ShaderNodeBsdfTransparent').outputs[0]
                made.append(other.node)
            elif self.what == 'inside':
                geo, glow = t.nodes.new('ShaderNodeNewGeometry'), t.nodes.new('ShaderNodeEmission')
                t.links.new(geo.outputs['Backfacing'], glow.inputs['Strength'])
                other = glow.outputs[0]
                made += [geo, glow]
            t.links.new(path.outputs['Is Camera Ray'], mix.inputs[0])
            if other:
                t.links.new(other, mix.inputs[1])
            t.links.new(white.outputs[0], mix.inputs[2])
            t.links.new(mix.outputs[0], out.inputs['Surface'])
            self.undo.append((t, out, old, made))
        return self

    def __exit__(self, *_):
        for t, out, old, made in self.undo:
            for n in made:
                t.nodes.remove(n)
            if old:
                t.links.new(old, out.inputs['Surface'])


def _bake(ob, size, samples, bounces, tinted=False):
    """Light that reaches the surface, over the UV set 'Light'. Returns RGBA with alpha as coverage, row 0 on top."""
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    scene.gpu()
    c = s.cycles
    c.samples, c.use_adaptive_sampling, c.use_denoising = samples, False, False
    c.max_bounces = c.diffuse_bounces = bounces
    c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces = 2, 2, 12
    c.sample_clamp_direct, c.sample_clamp_indirect = 0, 12
    c.caustics_reflective = c.caustics_refractive = False
    c.blur_glossy = 1.0
    c.use_light_tree = True
    img = bpy.data.images.new('target', *size, alpha=True, float_buffer=True, is_data=True)
    img.pixels.foreach_set(np.zeros(size[0] * size[1] * 4, F))
    nodes = []
    for m in {slot.material for slot in ob.material_slots}:
        n = m.node_tree.nodes.new('ShaderNodeTexImage')
        n.image = img
        m.node_tree.nodes.active = n
        nodes.append((m.node_tree, n))
    ob.hide_render = False
    ob.hide_set(False)
    scene.select([ob], ob)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', *(['COLOR'] if tinted else [])}, margin=0, use_clear=False, uv_layer='Light', target='IMAGE_TEXTURES')
    px = image.from_blender(img)
    for t, n in nodes:
        t.nodes.remove(n)
    bpy.data.images.remove(img)
    return px


def _denoise(color, normal, albedo, folder):
    """Intel's denoiser, through the compositor, because Blender offers no other way to it."""
    paths = {}
    for name, data in (('color', color), ('normal', normal), ('albedo', albedo)):
        paths[name] = image.write(os.path.join(folder, f'dn_{name}.exr'), data[..., :3], half=False)
    old = bpy.context.window.scene
    s = bpy.data.scenes.new('denoise')
    bpy.context.window.scene = s
    s.render.engine = 'CYCLES'
    s.cycles.samples = 1
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = color.shape[1], color.shape[0], 100
    s.render.use_compositing = True
    s.render.compositor_device = s.render.compositor_denoise_device = 'CPU'     # it would open the graphics card by itself, also in a bake on the processor
    s.camera = bpy.data.objects.new('none', bpy.data.cameras.new('none'))
    s.collection.objects.link(s.camera)
    g = bpy.data.node_groups.new('denoise', 'CompositorNodeTree')
    s.compositing_node_group = g
    dn = g.nodes.new('CompositorNodeDenoise')
    images = []
    for name, socket in (('color', 'Image'), ('normal', 'Normal'), ('albedo', 'Albedo')):
        n = g.nodes.new('CompositorNodeImage')
        n.image = bpy.data.images.load(paths[name])
        n.image.colorspace_settings.name = 'Non-Color'
        images.append(n.image)
        g.links.new(n.outputs[0], dn.inputs[socket])
    out = g.nodes.new('CompositorNodeOutputFile')
    out.directory, out.file_name = folder, 'dn_out'
    out.format.color_depth, out.format.exr_codec = '32', 'ZIP'          # always a file with several layers
    out.file_output_items.new('RGBA', 'c')
    g.links.new(dn.outputs[0], out.inputs[0])
    bpy.ops.render.render(scene=s.name)
    made = max((os.path.join(folder, f) for f in os.listdir(folder) if f.startswith('dn_out')), key=os.path.getmtime)
    px = image.read(made)[..., :3]
    bpy.context.window.scene = old
    for i in images:
        bpy.data.images.remove(i)
    bpy.data.node_groups.remove(g)
    bpy.data.scenes.remove(s)
    for f in os.listdir(folder):
        if f.startswith('dn_'):
            os.remove(os.path.join(folder, f))
    return px


# Meshes

def _mesh(name, co, normal, tris_mat, names, uv, color, lay):
    """A Blender mesh of loose triangles. co, normal, uv, color and lay are per corner."""
    n = len(co)
    me = bpy.data.meshes.new(name)
    me.vertices.add(n); me.loops.add(n); me.polygons.add(n // 3)
    me.vertices.foreach_set('co', co.astype(F).ravel())
    me.loops.foreach_set('vertex_index', np.arange(n, dtype=np.int32))
    me.polygons.foreach_set('loop_start', np.arange(0, n, 3, dtype=np.int32))
    me.polygons.foreach_set('material_index', tris_mat.astype(np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(n // 3, bool))
    for m in names:
        me.materials.append(bpy.data.materials.get(m) or surface.material(m))
    for layer, data in (('UVMap', uv), ('Light', lay)):
        me.uv_layers.new(name=layer).uv.foreach_set('vector', data.astype(F).ravel())
    a = me.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER')
    a.data.foreach_set('color', color.astype(F).ravel())
    me.color_attributes.active_color = a
    me.update()
    me.normals_split_custom_set(normal.astype(np.float64).tolist())
    return bpy.data.objects.new(name, me)


def _fill(values, good):
    """Gives probes inside walls the light of their nearest free neighbours."""
    values, good = values.copy(), good.copy()
    while not good.all() and good.any():
        total, count = np.zeros_like(values), np.zeros(good.shape, F)
        for axis in range(3):
            for way in (1, -1):
                g = np.roll(good, way, axis)
                edge = [slice(None)] * 3
                edge[axis] = 0 if way == 1 else -1
                g[tuple(edge)] = False
                total += np.roll(values, way, axis) * g[..., None, None]
                count += g
        new = ~good & (count > 0)
        values[new] = total[new] / count[new][:, None, None]
        good |= new
    return values


def bake(out, environment, preview=False, density=16, samples=None, bounces=8, spacing=1.5, bounds=None, sun_mask=False,
         cubes=0, cell=24.0, scratch=None, map_id=None, clefts=()):
    """Bakes the open scene. See the top of the file.

    density   texels per metre. 16 shows the soft shade of a railing, 8 is enough for a hillside.
    spacing   metres between probes.
    bounds    ((x, y, z), (x, y, z)) in Blender axes: where players and tools can be. Limits the probes. The scene by default.
    cubes     pixels of baked reflection cubes per spot. The engine draws its own, so 0 is right for the game.
    cell      metres. The world is cut into pieces of this size, so that what is out of sight is not drawn.
    scratch   a folder that keeps the light maps as EXR. Otherwise they are thrown away after packing.
    map_id    the map in maps/ that this is. With it mend.ts repairs small dark faults that a runner can see. It needs the walkable places of the map.
    clefts    materials that are dark on purpose, like cut rock. The repair leaves them alone.
    Returns the content of light.json."""
    began = time.time()
    marks = []

    def lap(what):
        marks.append((what, round(time.time() - began, 1)))
        print(f'[light] {what}: {marks[-1][1]:.0f} s', flush=True)
    environment = heaven.read(environment)
    samples = samples or (96 if preview else 768)
    if preview:
        density, spacing = density / 2, spacing * 1.5
    os.makedirs(out, exist_ok=True)
    if scratch:
        os.makedirs(scratch, exist_ok=True)
    else:                                                               # two maps may bake at the same time
        own = tempfile.TemporaryDirectory(prefix='bake_')
        scratch = own.name
    s = bpy.context.scene
    specs = surface.index()
    graph = bpy.context.evaluated_depsgraph_get()

    # Who takes part, and how
    shapes, world, props, glare = {}, [], [], []
    spots = [o for o in s.objects if o.type == 'EMPTY' and 'spot' in o]
    originals = set()
    for inst in graph.object_instances:
        ob = inst.object
        source = ob.original
        if ob.type != 'MESH' or source.hide_render or not len(ob.data.polygons):
            continue
        if inst.is_instance and inst.parent and inst.parent.original.hide_render:
            continue
        way = source.get('light')
        if way == 'shade':
            continue
        key = source.name if source.modifiers else source.data.name
        shape = shapes.get(key) or shapes.setdefault(key, Shape(ob.data))
        matrix = np.array(inst.matrix_world, np.float64)
        size = np.linalg.norm(matrix[:3, :3], axis=0)
        mats = [_spec(specs, m) for m in shape.materials]
        texels = float(source.get('texels', density)) * (0.5 if preview and 'texels' in source else 1)
        if way is None:
            clear = any(m.get('alpha') and not m.get('decal') for m in mats)
            charts = None if clear else shape.split(size, texels)
            dense = 'part' in source and (len(shape.tris) > 1500 or charts and charts.large < 0.5)
            way = 'probe' if clear or dense else 'map'
        if way == 'probe':
            props.append((source, shape, matrix, key))
        else:
            world.append((shape, matrix, shape.split(size, texels), np.linalg.det(matrix[:3, :3]) < 0))
            glare += [float(source.get('glare', 1))] * len(world[-1][2].blocks)
            if not inst.is_instance:
                originals.add(source)
    if not world:
        raise ValueError('Nothing to bake. Large things need light="map" or no property at all.')
    lap(f'{len(world)} large and {len(props)} small things, {len(shapes)} shapes')

    # Room in the light maps
    blocks = np.concatenate([w[2].blocks for w in world])
    limit = WIDTH // CELL
    blocks = np.minimum(blocks, limit)
    total = int(blocks.prod(1).sum())
    width = max(int(blocks.max()), min(limit, 64 * math.ceil(math.sqrt(total * 1.12) / 64)))
    place, heights = _pack(blocks, width)
    pages = [(width * CELL, h * CELL) for h in heights]
    lap(f'{len(blocks)} charts on ' + ', '.join(f'{w}x{h}' for w, h in pages) + f', {total / sum(width * h for h in heights):.0%} used')

    # One mesh per page for the bake
    names = sorted({m for w in world for m in w[0].materials})
    slot = {n: i for i, n in enumerate(names)}
    parts, guests = [[] for _ in pages], [[] for _ in pages]
    first = 0
    for shape, matrix, charts, mirrored in world:
        t = shape.tris[:, ::-1] if mirrored else shape.tris
        at = charts.at[:, ::-1] if mirrored else charts.at
        loops = t.ravel()
        co = shape.co[shape.vert[loops]] @ matrix[:3, :3].T + matrix[:3, 3]
        turn = np.linalg.inv(matrix[:3, :3])
        normal = shape.normal[loops] @ turn
        normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
        mine = first + charts.owner
        page, x, y = place[mine].T
        room = blocks[mine] * CELL
        # The border of a chart lies on the middle of its outer texels, so neighbours in the world read the same light.
        left, span = np.stack([x, y], 1) * CELL + 1.48, room - 2.96
        pixel = left[:, None] + at * span[:, None]
        size = np.array(pages, F)[page]
        lay = pixel / size[:, None]
        mats = np.array([slot[m] for m in shape.materials])[np.minimum(shape.mat, len(shape.materials) - 1)]
        for p in np.unique(page):
            here = page == p
            corner = np.repeat(here, 3)
            uv = lay[here].reshape(-1, 2).copy()
            uv[:, 1] = 1 - uv[:, 1]
            parts[p].append((co[corner], normal[corner], mats[here], shape.uv[loops][corner], shape.color[loops][corner], uv, mine[here]))
            guests[p].append(charts.guest[here])
        first += len(charts.blocks)
    joined = [[np.concatenate(c) for c in zip(*p)] for p in parts]
    baked, hosts = [], []
    for i, (co, normal, mats, uv, color, lay, chart) in enumerate(joined):
        # What borrows the light of a larger face must not write its own into it.
        guest = np.concatenate(guests[i])
        host = np.repeat(~guest, 3)
        hosts.append((co[host], normal[host], mats[~guest], uv[host], color[host], lay[host], chart[~guest]))
        lay = np.where(host[:, None], lay, F(0))
        ob = scene.link(_mesh(f'light_{i}', co, normal, mats, names, uv, color, lay))
        baked.append(ob)
    hidden = [o for o in originals if not o.hide_render]
    for o in hidden:
        o.hide_render = True
    lap('meshes')

    # Probes: six small white squares each, seen by nothing but the bake
    low, high = (np.array(b, F) for b in bounds) if bounds else (np.min([j[0].min(0) for j in joined], 0), np.max([j[0].max(0) for j in joined], 0))
    count = np.maximum(np.round((high - low) / spacing), 1).astype(int)
    pitch = (high - low) / count
    grid = np.stack(np.meshgrid(*[low[a] + pitch[a] * (np.arange(count[a]) + 0.5) for a in range(3)], indexing='ij'), -1).reshape(-1, 3)
    across = 6 * max(1, math.ceil(math.sqrt(len(grid) / 6)))
    size = (across, math.ceil(len(grid) * 6 / across))
    quads, normals, lays = [], [], []
    for k, n in enumerate(((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))):
        n = np.array(n, F)
        u = np.array((0, 1, 0) if abs(n[0]) else (0, 0, 1) if abs(n[1]) else (1, 0, 0), F)
        v = np.cross(n, u)
        square = [(-1, -1), (1, -1), (1, 1), (-1, -1), (1, 1), (-1, 1)]
        quads.append(np.stack([grid + n * 0.002 + (u * a + v * b) * 0.002 for a, b in square], 1))
        at = np.arange(len(grid)) * 6 + k
        px, py = at % across, at // across
        lays.append(np.stack([np.stack([(px + 0.5 + a * 0.5) / size[0], 1 - (py + 0.5 + b * 0.5) / size[1]], -1) for a, b in square], 1))
        normals.append(np.broadcast_to(n, (len(grid) * 6, 3)))
    co = np.concatenate(quads).reshape(-1, 3)
    if 'light_probe' not in bpy.data.materials:
        bpy.data.materials.new('light_probe')
    probes = scene.link(_mesh('light_probes', co, np.concatenate(normals), np.zeros(len(co) // 3), ['light_probe'], np.zeros((len(co), 2)),
                              np.zeros((len(co), 4)), np.concatenate(lays).reshape(-1, 2)))
    for ray in ('diffuse', 'glossy', 'transmission', 'volume_scatter', 'shadow'):
        setattr(probes, 'visible_' + ray, False)

    # Where a place looks at the back of things, it lies inside a wall. Its light is taken from outside.
    heaven.light(environment, sun=False)
    s.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    # Lamps of the recipe would count as backs here, and as sun in the mask below.
    lamps = [ob for ob in s.objects if ob.type == 'LIGHT' and not ob.hide_render]
    for ob in lamps:
        ob.hide_render = True
    with _White('inside'):
        buried = [_bake(ob, page, 24, 1)[..., 0] for ob, page in zip(baked, pages)]
        inside = _bake(probes, size, 24, 1)[..., 0]
    for ob in lamps:
        ob.hide_render = False
    lap('inside test')

    # What shines through glass blocks counts whole, the sun with it: nothing adds it later.
    glass = [any(slot.material.get('passes') for slot in ob.material_slots) for ob in baked]
    if any(glass):
        heaven.light(environment)
        with _White('behind'):
            behind = [_bake(ob, page, samples, bounces, True)[..., :3] if some else 0 for ob, page, some in zip(baked, pages, glass)]
        lap('light through glass blocks')

    heaven.light(environment, bounce_only=True)
    with _White():
        raw = [_bake(ob, page, samples, bounces) for ob, page in zip(baked, pages)]
        if any(glass):
            for px, more in zip(raw, behind):
                px[..., :3] += more
        lap(f'light, {samples} rays per texel')
        six = _bake(probes, size, max(samples, 256), bounces)[..., :3]
        lap(f'{len(grid)} probes')
        masks = []
        if sun_mask:
            heaven.light(environment)
            s.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
            power = environment['sun']['power'] / math.pi
            for ob in lamps:
                ob.hide_render = True
            masks = [_bake(ob, page, 64, 0) for ob, page in zip(baked, pages)]
            for ob in lamps:
                ob.hide_render = False
            lap('sun mask')

    # Light maps
    budget, jobs, lost, holes = {}, [], [], []
    for i, (px, back, page) in enumerate(zip(raw, buried, pages)):
        covered = px[..., 3] > 0
        good = covered & (back < 0.30)
        albedo, facing = _guides(hosts[i], page)
        # A wall that goes on below a floor takes the light from just above it. Further in, its own light counts: below an open
        # cornice a place sees many backs, too, and there they shine on it like any other face.
        own, inner = _owners(place[place[:, 0] == i], blocks[place[:, 0] == i], page), good.copy()
        color = _edges(_spread(px[..., :3].copy(), inner, own, 6), covered, own)
        color = image.dilate(color, covered, 24)
        if not preview or samples < 400:
            color = _denoise(color, facing, albedo, scratch)
        color = image.dilate(color, covered, 3)
        color = np.clip(np.nan_to_num(color), 0, 1000)
        some, texels = _lost(color, px[..., :3], good, covered & (back < 0.6), hosts[i], page)
        lost += some
        holes += [[i, x, y] for x, y in texels]
        color = _calm(color, np.append(np.array(glare, F)[place[:, 0] == i], F(1))[own])
        half = np.dstack([color, np.ones(color.shape[:2], F)]).astype(np.float16)
        path = os.path.join(scratch, f'light_{i}.half')
        half.tofile(path)
        image.write(os.path.join(scratch, f'light_{i}.exr'), color)
        jobs.append(dict(source=path, out=os.path.join(os.path.abspath(out), f'light_{i}.ktx2'), kind='hdr', width=page[0], height=page[1],
                         model=os.path.join(os.path.abspath(out), 'world.glb'), node=f'light_{i}'))
        if masks:
            # What the lamp gives, divided by what it would give without shade.
            face = np.maximum((facing @ np.array(heaven.towards_sun(environment), F)), 1e-3)
            share = np.where(face > 0.02, masks[i][..., :3].mean(-1) / (face * power * np.mean(surface.linear(environment['sun']['color']))), 0)
            image.write(os.path.join(scratch, f'sun_{i}.png'), image.dilate(np.clip(share, 0, 1)[..., None], good, 8))
            jobs.append(dict(source=os.path.join(scratch, f'sun_{i}.png'), out=os.path.join(os.path.abspath(out), f'sun_{i}.ktx2'), kind='mask'))
    lap('denoised')

    # Probes in the engine's file. Grid order there is x, y up, z towards the viewer.
    six = six.reshape(-1, 3)[:len(grid) * 6].reshape(len(grid), 6, 3)
    good = (inside.reshape(-1)[:len(grid) * 6].reshape(len(grid), 6).mean(1) < 0.25).reshape(*count)
    mean = six.mean(1)
    moment = np.stack([(six[:, 0] - six[:, 1]) / 4, (six[:, 4] - six[:, 5]) / 4, -(six[:, 2] - six[:, 3]) / 4], 1)
    values = np.concatenate([mean[:, None], moment], 1).reshape(*count, 4, 3)
    values = _fill(values, good) if good.any() else values
    values = values[:, ::-1].transpose(4, 1, 2, 0, 3)                 # colour, z, y, x, (mean, moment)
    nx, nz, ny = count
    start = engine((low[0] + pitch[0] / 2, high[1] - pitch[1] / 2, low[2] + pitch[2] / 2))
    with open(os.path.join(out, 'light.probes'), 'wb') as f:
        np.array([0x42525041, 1, nx, ny, nz], '<u4').tofile(f)
        np.array([*start, pitch[0], pitch[2], pitch[1]], '<f4').tofile(f)
        values.astype('<f2').tofile(f)

    # Models
    for ob in (*baked, probes):
        bpy.data.objects.remove(ob)
    roots = []
    for i, (co, normal, mats, uv, color, lay, _) in enumerate(joined):
        root = scene.link(bpy.data.objects.new(f'light_{i}', None))
        middle = co.reshape(-1, 3, 3).mean(1)
        key = np.floor(middle[:, :2] / cell + 0.5).astype(int)                 # a cell has its middle at the origin
        for kx, ky in np.unique(key, axis=0):
            here = (key == (kx, ky)).all(1)
            for m in np.unique(mats[here]):
                mine = here & (mats == m)
                c = np.repeat(mine, 3)
                ob = scene.link(_mesh(f'{names[m]}_{i}_{kx}_{ky}', co[c], normal[c], np.zeros(mine.sum()), [names[m]], uv[c], color[c], lay[c]))
                ob.parent = root
        roots.append(root)
    export.glb(roots, os.path.join(out, 'world.glb'), textures='none', grid=2048)
    pieces = [r for root in roots for r in (*root.children, root)]
    lap('world.glb')
    if props:
        cells, meshes, graph = {}, {}, bpy.context.evaluated_depsgraph_get()
        for source, shape, matrix, key in props:
            k = tuple(np.floor(matrix[:2, 3] / cell + 0.5).astype(int))
            root = cells.get(k) or cells.setdefault(k, scene.link(bpy.data.objects.new(f'props_{k[0]}_{k[1]}', None)))
            if key not in meshes:
                meshes[key] = source.data if not source.modifiers else bpy.data.meshes.new_from_object(source.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
            ob = scene.link(bpy.data.objects.new(source.name, meshes[key]))
            ob.parent = root
            ob.matrix_world = Matrix(matrix.tolist())                   # a plain list would be read column by column
        export.glb(list(cells.values()), os.path.join(out, 'props.glb'), textures='none', instance=True)
        pieces += [o for root in cells.values() for o in (*root.children, root)]
        lap('props.glb')
    for ob in pieces:
        bpy.data.objects.remove(ob)
    for o in hidden:
        o.hide_render = False
    heaven.light(environment)
    if cubes and spots:
        jobs += _cubes(spots, cubes, scratch, out)
        lap('cubes')

    with open(os.path.join(scratch, 'jobs.json'), 'w', encoding='utf8') as f:
        json.dump([j for j in jobs if 'faces' not in j], f)
    export.pack('jobs', os.path.join(scratch, 'jobs.json'))
    for j in jobs:
        if 'faces' in j:
            export.pack('cube', j['out'], *j['faces'])
    lap('packed')
    info = dict(
        maps=[dict(file=f'light_{i}.ktx2', node=f'light_{i}', size=list(p), **({'sun': f'sun_{i}.ktx2'} if sun_mask else {})) for i, p in enumerate(pages)],
        probes=dict(file='light.probes', size=[int(nx), int(ny), int(nz)], buried=int((~good).sum())),
        spots=[dict(at=[round(v, 3) for v in engine(o.location)],
                    min=[round(v, 3) for v in (o['spot'][0], o['spot'][2], -o['spot'][4])],
                    max=[round(v, 3) for v in (o['spot'][3], o['spot'][5], -o['spot'][1])]) for o in spots],
        environment={k: environment[k] for k in ('sun', 'sky') if k in environment}, texels=density, preview=preview, **({'clefts': list(clefts)} if clefts else {}))
    with open(os.path.join(out, 'light.json'), 'w', encoding='utf8', newline='\n') as f:
        json.dump(info, f, indent=1)
        f.write('\n')
    faults = []
    if lost:
        said = f'{len(lost)} places lost their light on the way into the map, for example at ' + ', '.join(f'({x:.1f}, {y:.1f}, {z:.1f})' for x, y, z in lost[:8]) + ' in game axes'
        print(f'[light] {said}', flush=True)
    if map_id:
        faults += _mend(map_id, out, scratch, holes)
        lap('repaired')
    else:
        print('[light] No map is named, so dark faults in sight are not repaired', flush=True)
        if lost:                                                        # nobody can say whether they are in sight
            faults.append(said)
    for f in sorted(os.listdir(out)):
        budget[f] = os.path.getsize(os.path.join(out, f))
        print(f'[light] {budget[f] / 1e6:8.3f} MB  {f}')
    lap('done')
    if faults:
        if not preview:
            raise RuntimeError('. '.join(faults) + '. All files are written, but do not ship them.')
        print('[light] WARNING: ' + '. '.join(faults), flush=True)
    return info


def _owners(place, blocks, page):
    """The chart that every texel of a page belongs to, -1 for none."""
    own = np.full((page[1], page[0]), -1, np.int32)
    for k, ((_, x, y), (w, h)) in enumerate(zip(place, blocks)):
        own[y * CELL:(y + h) * CELL, x * CELL:(x + w) * CELL] = k
    return own


def _calm(color, share):
    """Leaves only a share of the light beyond GLARE. What is darker stays as it is."""
    bright = color @ np.array((0.2126, 0.7152, 0.0722), F)
    return color * (1 - np.maximum(bright - GLARE, 0) * (1 - share) / np.maximum(bright, GLARE))[..., None]


def _spread(color, good, own, steps):
    """Carries the light of good texels a few steps on within their own chart. A neighbour in the map lies somewhere else in the world."""
    for _ in range(steps):
        total, count = np.zeros_like(color), np.zeros(good.shape, F)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            near = np.roll(good, (dy, dx), (0, 1)) & (np.roll(own, (dy, dx), (0, 1)) == own) & (own >= 0)
            total += np.roll(color, (dy, dx), (0, 1)) * near[..., None]
            count += near
        grow = ~good & (count > 0)
        color[grow] = total[grow] / count[grow][:, None]
        good |= grow
    return color


def _edges(color, covered, own):
    """The outer texel of a chart is measured a hair from the edge of its face, often just below the floor or behind the next part,
    and yet it colours half a texel in sight. Where it is almost black beside lit ones of its own chart, it takes the light of those."""
    for _ in range(2):
        grey = color @ np.array((0.2126, 0.7152, 0.0722), F)
        total, count = np.zeros_like(color), np.zeros(grey.shape, F)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            near = np.roll(covered, (dy, dx), (0, 1)) & (np.roll(own, (dy, dx), (0, 1)) == own) & (own >= 0) & (grey < 0.12 * np.roll(grey, (dy, dx), (0, 1)))
            total += np.roll(color, (dy, dx), (0, 1)) * near[..., None]
            count += near
        # One bright neighbour may be noise.
        lift = covered & (count > 1)
        color[lift] = total[lift] / count[lift][:, None]
    return color


def _lost(color, raw, good, free, part, page):
    """Places that are far darker in the map than the rays found them, in game axes, and x and y of all their texels. Where somebody can see one it may not ship:
    it is a black hole on a lit face."""
    grey = np.array((0.2126, 0.7152, 0.0722), F)
    made, found = color @ grey, raw @ grey
    if not good.any():
        return [], []
    dark = free & (found > 0.02 * np.median(found[good])) & (made < 0.1 * found)
    # A single texel is noise. Nine in a square are a hole.
    whole = np.logical_and.reduce([np.roll(dark, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1)])
    ys, xs = np.nonzero(whole)
    if not len(xs):
        return [], []
    texels = np.argwhere(np.logical_or.reduce([np.roll(whole, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1)]))[:, ::-1].tolist()
    px = part[5].reshape(-1, 3, 2) * (page[0], -page[1]) + (0, page[1])
    low, high, corners = px.min(1), px.max(1), part[0].reshape(-1, 3, 3)
    places = {}
    for x, y in zip(xs, ys):
        if any(abs(x - u) < 8 and abs(y - v) < 8 for u, v in places) or len(places) >= 200:
            continue
        hit = np.flatnonzero((low[:, 0] <= x + 1) & (high[:, 0] >= x) & (low[:, 1] <= y + 1) & (high[:, 1] >= y))
        if len(hit):
            # The triangle that the texel lies in, or nearest to, and the place on it.
            a, b, c = px[hit].transpose(1, 0, 2)
            size = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
            size = np.where(np.abs(size) < 1e-9, 1e-9, size)
            s = ((x + 0.5 - a[:, 0]) * (c[:, 1] - a[:, 1]) - (y + 0.5 - a[:, 1]) * (c[:, 0] - a[:, 0])) / size
            t = ((b[:, 0] - a[:, 0]) * (y + 0.5 - a[:, 1]) - (b[:, 1] - a[:, 1]) * (x + 0.5 - a[:, 0])) / size
            share = np.stack([1 - s - t, s, t], 1)
            best = share.min(1).argmax()
            at = np.clip(share[best], 0, 1) @ corners[hit[best]]
            places[x, y] = (float(at[0]), float(at[2]), float(-at[1]))
    return list(places.values()), texels


def _mend(map_id, out, scratch, holes):
    """Lets mend.ts give small dark faults in sight the light beside them. It reads the finished folder and the light from before it was packed, and packs
    it again. Returns what is wrong: too much to repair, and then the light stays as it was baked, so that one can see the fault, or a texel of `holes`,
    which lost its light, in a place that somebody can see."""
    lost = os.path.join(os.path.abspath(scratch), 'lost.json')
    with open(lost, 'w', encoding='utf8') as f:
        json.dump(holes, f)
    done = subprocess.run(['node', MEND, map_id, os.path.abspath(out), '--raw', os.path.abspath(scratch), '--lost', lost, '--out', os.path.abspath(out)],
                          capture_output=True, text=True, encoding='utf8', creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    print(done.stdout.strip(), flush=True)
    return [done.stderr.strip()] if done.returncode else []


def _guides(part, page):
    """What keeps the denoiser from smearing one chart into the next: the direction and a colour of its own for each."""
    co, normal, _, _, _, lay, chart = part
    w, h = page
    albedo, facing = np.full((h, w, 3), 0.5, F), np.zeros((h, w, 3), F)
    tint = np.random.default_rng(1).uniform(0.15, 0.95, (int(chart.max()) + 1, 3)).astype(F)
    px = lay.reshape(-1, 3, 2) * (w, -h) + (0, h)
    low, high = np.floor(px.min(1)).astype(int), np.ceil(px.max(1)).astype(int)
    order = np.argsort(chart, kind='stable')
    edges = np.flatnonzero(np.diff(chart[order])) + 1
    middle = normal.reshape(-1, 3, 3).mean(1)
    for group in np.split(order, edges):
        x0, y0 = np.maximum(low[group].min(0), 0)
        x1, y1 = high[group].max(0) + 1
        albedo[y0:y1, x0:x1] = tint[chart[group[0]]]
        n = middle[group].mean(0)
        facing[y0:y1, x0:x1] = n / max(np.linalg.norm(n), 1e-6)
    return albedo, facing


def _cubes(spots, pixels, scratch, out):
    """Six pictures of the finished scene from every spot, in the order and with the turn of a cube texture."""
    # Engine axes: looks along +X -X +Y -Y +Z -Z, with up -Y for the sides as in WebGL.
    looks = (((1, 0, 0), (0, -1, 0)), ((-1, 0, 0), (0, -1, 0)), ((0, 1, 0), (0, 0, 1)), ((0, -1, 0), (0, 0, -1)), ((0, 0, 1), (0, -1, 0)), ((0, 0, -1), (0, -1, 0)))
    back = lambda v: Vector((v[0], -v[2], v[1]))
    s = bpy.context.scene
    s.render.resolution_x = s.render.resolution_y = pixels
    s.render.resolution_percentage = 100
    s.cycles.samples, s.cycles.use_denoising = 128, True
    s.view_settings.view_transform = 'Raw'
    s.render.image_settings.file_format, s.render.image_settings.color_depth = 'OPEN_EXR', '16'
    jobs = []
    for i, o in enumerate(spots):
        faces = []
        for k, (way, up) in enumerate(looks):
            cam = scene.camera((0, 0, 0), (0, 1, 0), 90)
            z, y = -back(way), back(up)
            x = y.cross(z)
            m = cam.matrix_world.copy()
            for r in range(3):
                m[r][0], m[r][1], m[r][2], m[r][3] = x[r], y[r], z[r], o.location[r]
            cam.matrix_world = m
            s.render.filepath = os.path.join(scratch, f'cube_{i}_{k}.exr')
            bpy.ops.render.render(write_still=True)
            faces.append(s.render.filepath)
            bpy.data.objects.remove(cam)
        jobs.append(dict(out=os.path.join(os.path.abspath(out), f'cube_{i}.ktx2'), faces=faces))
    return jobs
