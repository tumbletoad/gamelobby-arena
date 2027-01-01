"""Builds a tool for the game: light meshes, one texture sheet, moving nodes.
node tools/forge/blender.mjs tools/forge/tools/make.py <tool,tool> <folder> [size]
Writes <tool>.glb without compression, <tool>_base/normal/orm/glow.png and <tool>.json. assemble.mjs finishes them."""
import importlib
import json
import math
import os
import sys
import time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import kit
import paint
from lib import scene, image

args = sys.argv[sys.argv.index('--') + 1:]
if ',' in args[0]:
    import runpy
    import traceback
    failed = []
    for one in args[0].split(','):
        sys.argv = sys.argv[:sys.argv.index('--') + 1] + [one] + args[1:]
        paint.handles.clear()
        try:
            runpy.run_path(os.path.abspath(__file__), run_name='__main__')
        except SystemExit:
            pass
        except Exception:
            traceback.print_exc()
            failed.append(one)
    sys.exit(f'failed: {failed}' if failed else 0)
name, out = args[0], os.path.abspath(args[1])
print('== ' + name, flush=True)
SIZE = int(args[2]) if len(args) > 2 else 2048  # 0 stops before the bake, to check the mesh and the sheet. 1 gives plain grey steel at once
DRY, PLAIN, SIZE = SIZE == 0, SIZE == 1, 64 if len(args) > 2 and SIZE == 1 else SIZE or 2048
CLEAR = {'glass', 'aqua', 'lens'}
GLOW = {'hot', 'arc', 'filament', 'level', 'pale', 'fuse'}
clock = time.time()


def tick(what):
    print(f'{time.time() - clock:6.1f} s  {what}', flush=True)


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def select(obs, active=None):
    bpy.context.view_layer.update()
    scene.select(obs, active)


def to_gltf(v):
    return [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]


# ---------------------------------------------------------------- build

module = importlib.import_module(name)
os.makedirs(out, exist_ok=True)
scene.reset()
s = bpy.context.scene
s.render.threads_mode, s.render.threads = 'FIXED', 12
tool = kit.Tool(name, 'full', getattr(module, 'VOXEL', .5))
module.build(tool)
parts = tool.parts
opaque = [p for p in parts.values() if p.mat not in CLEAR | GLOW and not p.host]
firsts = [p for p in opaque if p.lo]
tick(f'{len(parts)} parts, {sum(len(p.hi.polygons) for p in parts.values())} dense faces')

# ---------------------------------------------------------------- texture sheet

UV = 'UVMap'
flat = [p for p in firsts if not p.lo.uv_layers]
for p in flat:
    p.lo.uv_layers.new(name=UV)
if flat:
    obs = [link(bpy.data.objects.new(p.name, p.lo)) for p in flat]
    select(obs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in obs:
        bpy.data.objects.remove(o)
tick('projected')

# One mesh holds all first parts while the sheet is laid out.
bm = bmesh.new()
spans = []
for p in firsts:
    a = len(bm.faces)
    bm.from_mesh(p.lo)
    spans.append((a, len(bm.faces)))
sheet = bpy.data.meshes.new('sheet')
bm.to_mesh(sheet)
bm.free()
whole = link(bpy.data.objects.new('sheet', sheet))
select([whole])
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')

n_loops = len(sheet.loops)
uv = np.empty(n_loops * 2, np.float32)
sheet.uv_layers[0].uv.foreach_get('vector', uv)
uv = uv.reshape(-1, 2)
loop_vert = np.empty(n_loops, np.int32)
sheet.loops.foreach_get('vertex_index', loop_vert)
face_start = np.empty(len(sheet.polygons), np.int32)
sheet.polygons.foreach_get('loop_start', face_start)
face_total = np.empty(len(sheet.polygons), np.int32)
sheet.polygons.foreach_get('loop_total', face_total)
face_of = np.repeat(np.arange(len(face_total)), face_total)

# Islands: faces that share a vertex at the same place on the sheet.
key = np.stack([loop_vert, np.round(uv[:, 0] * 1e5).astype(np.int64), np.round(uv[:, 1] * 1e5).astype(np.int64)], 1)
_, spot = np.unique(key, axis=0, return_inverse=True)
label = np.arange(len(face_total))
for _ in range(400):
    low = np.full(spot.max() + 1, len(face_total))
    np.minimum.at(low, spot, label[face_of])
    new = label.copy()
    np.minimum.at(new, face_of, low[spot])
    new = new[new]
    if (new == label).all():
        break
    label = new

# What the holder can see gets the texels. The eye moves a little with sway and recoil.
centre = np.empty(len(face_total) * 3, np.float32)
sheet.polygons.foreach_get('center', centre)
centre = centre.reshape(-1, 3)
normal = np.empty(len(face_total) * 3, np.float32)
sheet.polygons.foreach_get('normal', normal)
normal = normal.reshape(-1, 3)
area = np.empty(len(face_total), np.float32)
sheet.polygons.foreach_get('area', area)
seen = np.zeros(len(face_total), bool)
if hasattr(module, 'HOLD'):
    solid = bmesh.new()
    for p in opaque:
        solid.from_mesh(p.lo or kit.placed(parts[p.proto].lo, p.matrix))
    tree = BVHTree.FromBMesh(solid)
    solid.free()
    h = Vector(module.HOLD['at']) * -1000
    for eye in (h, h + Vector((-50, 20, 70)), h + Vector((-90, 0, -10)), h + Vector((40, 0, 60))):
        e = np.array(eye)
        front = np.einsum('ij,ij->i', e - centre, normal) > 0
        for i in np.nonzero(front & ~seen)[0]:
            c = Vector(centre[i]) + Vector(normal[i]) * .4
            d = eye - c
            if tree.ray_cast(c, d.normalized(), d.length)[0] is None:
                seen[i] = True
    tick(f'{seen.mean() * 100:.0f}% of the faces can be seen by the holder')
else:
    seen[:] = True

scale = np.ones(len(face_total), np.float32)
for p, (a, b) in zip(firsts, spans):
    scale[a:b] = p.texel
vis = np.zeros(len(face_total))
tot = np.zeros(len(face_total))
np.add.at(vis, label, area * seen)
np.add.at(tot, label, area)
share = vis[label] / np.maximum(tot[label], 1e-9)
scale *= np.where(share > .04, 1.0, .5)
k = scale[face_of][:, None]
mean = np.zeros((len(face_total), 2))
count = np.zeros(len(face_total))
np.add.at(mean, label[face_of], uv)
np.add.at(count, label[face_of], 1)
mid = (mean / np.maximum(count, 1)[:, None])[label[face_of]]
uv = (mid + (uv - mid) * k).astype(np.float32)
sheet.uv_layers[0].uv.foreach_set('vector', uv.ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
islands = len(np.unique(label))
bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=(1 if SIZE <= 256 else 4.5) / SIZE, shape_method='AABB' if SIZE <= 256 else getattr(module, 'PACK', 'CONCAVE'))
bpy.ops.object.mode_set(mode='OBJECT')
packed = np.empty(n_loops * 2, np.float32)
sheet.uv_layers[0].uv.foreach_get('vector', packed)
packed = packed.reshape(-1, 2)
span = packed.max(0)
tick(f'{islands} islands packed, sheet reaches {span.round(3)}')
cursor = 0
for p in firsts:
    n = len(p.lo.loops)
    p.lo.uv_layers[0].uv.foreach_set('vector', packed[cursor:cursor + n].ravel())
    cursor += n
bpy.data.objects.remove(whole)


def harden(mesh):
    """Hard edges only where the sheet is cut anyway and the corner is sharp."""
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), bool))
    b = bmesh.new()
    b.from_mesh(mesh)
    # Triangles from here on, so the bake and the engine agree on every tangent.
    bmesh.ops.triangulate(b, faces=[f for f in b.faces if len(f.verts) > 3])
    layer = b.loops.layers.uv.active
    for e in b.edges:
        if len(e.link_faces) != 2 or e.calc_face_angle(0) < math.radians(50):
            continue
        l0, l1 = e.link_loops
        same = (l0[layer].uv - l1.link_loop_next[layer].uv).length < 1e-5 and (l0.link_loop_next[layer].uv - l1[layer].uv).length < 1e-5 if layer else False
        e.smooth = same
    b.to_mesh(mesh)
    b.free()


for p in parts.values():
    if p.lo:
        harden(p.lo)
for p in parts.values():
    if p.matrix is not None:
        p.lo = kit.placed(parts[p.proto].lo, p.matrix)


def joined(title, group, move=None):
    b = bmesh.new()
    for p in group:
        m = p.lo.copy()
        if move:
            m.transform(Matrix.Translation(move[p.name]))
        b.from_mesh(m)
        bpy.data.meshes.remove(m)
    mesh = bpy.data.meshes.new(title)
    b.to_mesh(mesh)
    b.free()
    ob = link(bpy.data.objects.new(title, mesh))
    w = ob.modifiers.new('w', 'WEIGHTED_NORMAL')
    w.keep_sharp = True
    return ob


if DRY:
    from collections import Counter
    count_ = Counter()
    for p in parts.values():
        if p.lo:
            count_[p.proto or p.name] += sum(len(f.vertices) - 2 for f in p.lo.polygons)
    print('triangles', sum(count_.values()), count_.most_common(14))
    raise SystemExit

# ---------------------------------------------------------------- bake

move = {}
side = 5
def extent(mesh):
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    return co.min(0), co.max(0)


gap = max(float(np.max(extent(p.hi)[1] - extent(p.hi)[0])) for p in firsts) + 60
for i, p in enumerate(firsts):
    c = sum(extent(p.lo)) / 2
    move[p.name] = Vector((i % side * gap, i // side % side * gap, i // side ** 2 * gap)) - Vector(c)
low = joined('low', firsts, move)
materials = paint.materials(module.ENAMEL, 1.0)
high = []
for p in parts.values():
    host = p.host or p.name
    if p.proto or host not in move:
        continue
    p.hi.polygons.foreach_set('use_smooth', np.ones(len(p.hi.polygons), bool))
    p.hi.set_sharp_from_angle(angle=math.radians(35))
    ob = link(bpy.data.objects.new(p.name + '.hi', p.hi))
    ob.location = move[host]
    p.hi.materials.clear()
    p.hi.materials.append(materials(p.mat))
    high.append(ob)

s.render.engine = 'CYCLES'
scene.gpu()
s.cycles.use_adaptive_sampling = False
s.cycles.use_denoising = False
s.render.use_persistent_data = True
receiver = bpy.data.materials.new('receiver')
receiver.use_nodes = True
low.data.materials.clear()
low.data.materials.append(receiver)
target = receiver.node_tree.nodes.new('ShaderNodeTexImage')
receiver.node_tree.nodes.active = target
CAGE = getattr(module, 'CAGE', 1.6)


def bake(kind, fill, samples, ob, from_high, **options):
    if PLAIN:
        flat = {'EMIT': (.055, .056, .058, 1) if kind_of[0] == 'base' else (1, .48, .75, 1), 'NORMAL': (.5, .5, 1, 1)}.get(kind, (1, 1, 1, 1))
        return np.tile(np.array(flat, np.float32), (SIZE, SIZE, 1))
    img = bpy.data.images.new('b', SIZE, SIZE, alpha=True, float_buffer=True, is_data=True)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.tile(np.array(fill, np.float32), SIZE * SIZE))
    target.image = img
    s.cycles.samples = samples
    select([ob] + (high if from_high else []), ob)
    bpy.ops.object.bake(type=kind, use_selected_to_active=from_high, use_cage=from_high, cage_extrusion=CAGE, max_ray_distance=CAGE * 3, margin=0, use_clear=False, target='IMAGE_TEXTURES', **options)
    px = image.from_blender(img)
    bpy.data.images.remove(img)
    return px


def flood(px, cover):
    """Spreads the colours into the empty parts of the sheet, so small mip levels and block compression never meet black."""
    levels = [(px * cover[..., None], cover)]
    while levels[-1][1].shape[0] > 1:
        c, w = levels[-1]
        four = lambda a: a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]
        levels.append((four(c), four(w)))
    c, w = levels.pop()
    fill = c / np.maximum(w, 1e-6)[..., None]
    while levels:
        c, w = levels.pop()
        fill = fill.repeat(2, 0).repeat(2, 1)
        k = np.minimum(w, 1)[..., None]
        fill = c / np.maximum(w, 1e-6)[..., None] * k + fill * (1 - k)
    return fill.astype(np.float32)


def spread(px, cover):
    return flood(image.dilate(px, cover, 12), (image.dilate(cover[..., None].repeat(3, -1), cover, 12)[..., 0] > 0).astype(np.float32))


kind_of = ['base']


def show(what):
    kind_of[0] = what
    for key, h in paint.handles.items():
        t = h['material'].node_tree
        o = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL')
        if what == 'shader':
            t.links.new(h['shader'].outputs[0], o.inputs['Surface'])
            continue
        e = t.nodes.get('show') or t.nodes.new('ShaderNodeEmission')
        e.name = 'show'
        g = paint.G(t, 1)
        if what == 'base':
            g.wire(h['base'], e.inputs['Color'])
        else:
            c = t.nodes.new('ShaderNodeCombineColor')
            c.inputs[0].default_value = 1
            g.wire(h['rough'], c.inputs[1])
            g.wire(h['metal'], c.inputs[2])
            t.links.new(c.outputs[0], e.inputs['Color'])
        t.links.new(e.outputs[0], o.inputs['Surface'])


show('base')
base = bake('EMIT', (0, 0, 0, 0), 14, low, True)
tick('base')
show('orm')
orm = bake('EMIT', (1, 1, 0, 0), 14, low, True)
tick('orm')
show('shader')
bent = bake('NORMAL', (.5, .5, 1, 0), 24, low, True, normal_space='TANGENT')
tick('normal')
for o in high:
    o.hide_render = True
bpy.data.objects.remove(low)

# Occlusion is baked on the assembled tool. Moving parts shade themselves, and are shaded, in their rest position.
rest = joined('rest', firsts)
rest.data.materials.clear()
rest.data.materials.append(receiver)
others = [p for p in opaque if p.proto]
shade = joined('shade', others) if others else None
s.world.light_settings.distance = getattr(module, 'REACH', 45)
ao = bake('AO', (1, 1, 1, 0), 192, rest, False)[..., 0]
if getattr(module, 'OPEN', None) and not PLAIN:
    # What a big part covers at rest comes into the light when it moves, so it may not be black. One more look with that part away.
    rest.hide_render = True
    away = joined('away', firsts, {p.name: Vector(module.OPEN.get(p.node, (0, 0, 0))) for p in firsts})
    away.data.materials.clear()
    away.data.materials.append(receiver)
    ao = np.maximum(ao, bake('AO', (1, 1, 1, 0), 128, away, False)[..., 0] * .85)
    bpy.data.objects.remove(away)
    rest.hide_render = False
tick('occlusion')
cover = base[..., 3]

# Light that glowing parts throw on their surroundings, for the emissive map.
lamps = [p for p in parts.values() if p.mat in {'hot', 'arc', 'filament'}]
glow = None
if lamps and getattr(module, 'SPILL', True) and not PLAIN:
    for p in lamps:
        o = link(bpy.data.objects.new(p.name + '.lamp', p.hi))
        p.hi.materials.clear()
        p.hi.materials.append(materials(p.mat))
    next(n for n in s.world.node_tree.nodes if n.type == 'BACKGROUND').inputs[1].default_value = 0
    shader = receiver.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (.8, .8, .8, 1)
    shader.inputs['Roughness'].default_value = 1
    shader.inputs['Specular IOR Level'].default_value = 0
    s.cycles.use_denoising = False
    glow = bake('DIFFUSE', (0, 0, 0, 0), 512, rest, False, pass_filter={'DIRECT', 'INDIRECT'})
    tick('light spill')

colour = np.maximum(base[..., :3], 0)
dirt = np.clip((.62 - ao) / .5, 0, 1)[..., None] * .55
grime = np.array((.030, .024, .018), np.float32)
colour = colour * (1 - dirt) + grime * dirt
orm[..., 0] = ao
orm[..., 1] = np.clip(orm[..., 1] + dirt[..., 0] * .18, .04, 1)
v = bent[..., :3] * 2 - 1
v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
prefix = os.path.join(out, name)
image.write(prefix + '_base.png', image.to_srgb(spread(colour, cover)))
image.write(prefix + '_normal.png', spread(v * .5 + .5, bent[..., 3]), bits=16)
image.write(prefix + '_orm.png', spread(orm[..., :3], cover))
if glow is not None:
    g = np.maximum(glow[..., :3], 0) * np.maximum(colour, .03)
    top = np.percentile(g[cover > 0], 99.7)
    image.write(prefix + '_glow.png', image.to_srgb(image.dilate(np.clip(g / top, 0, 1), cover, 12)))
tick(f'images, {(cover > 0).mean() * 100:.0f}% of the sheet used')

# ---------------------------------------------------------------- nodes and export

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
flat_materials = {}


def export_material(kind):
    if kind not in flat_materials:
        m = bpy.data.materials.new(kind)
        m.use_nodes = True
        flat_materials[kind] = m
    return flat_materials[kind]


S = .001
made = {}
items = [n for n, d in tool.nodes.items() if d['parent'] is None]
for node, d in tool.nodes.items():
    mine = [p for p in parts.values() if p.node == node and p.lo]
    pivot = Vector(d['pivot'])
    # Every kind of material on a node becomes its own mesh. The first is the node itself.
    kinds = {}
    for p in mine:
        kinds.setdefault(p.mat if p.mat in CLEAR | GLOW else 'body', []).append(p)
    ob = link(bpy.data.objects.new(node, None))
    made[node] = ob
    base_pivot = Vector(tool.nodes[d['parent']]['pivot']) if d['parent'] else (pivot if len(items) > 1 else Vector())
    ob.location = (pivot - base_pivot) * S
    if d['parent']:
        ob.parent = made[d['parent']]
    for kind, group in kinds.items():
        m = joined(f'{node}.{kind}', group)
        m.data.transform(Matrix.Scale(S, 4) @ Matrix.Translation(-pivot))
        m.data.materials.clear()
        m.data.materials.append(export_material('tool' if kind == 'body' else kind))
        m.parent = ob
        for (part, key), offset in tool.morphs.items():
            if part in [q.name for q in group]:
                m.modifiers.clear()
                co = np.array([v.co[:] for v in m.data.vertices]) / S + np.array(pivot)
                m.shape_key_add(name='Basis')
                k = m.shape_key_add(name=key)
                k.data.foreach_set('co', ((co + offset(co) - np.array(pivot)) * S).astype(np.float32).ravel())

for ob in bpy.data.objects:
    if ob.type == 'MESH' and ob.modifiers:
        dg = bpy.context.evaluated_depsgraph_get()
        mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        ob.modifiers.clear()
        ob.data = mesh
triangles = {}
for ob in bpy.data.objects:
    if ob.type == 'MESH':
        ob.data.calc_loop_triangles()
        triangles[ob.name] = len(ob.data.loop_triangles)
select(list(bpy.data.objects))
bpy.ops.export_scene.gltf(filepath=prefix + '.glb', export_format='GLB', use_selection=True, export_apply=False, export_yup=True, export_tangents=True, export_animations=False, export_materials='EXPORT', export_image_format='NONE', export_vertex_color='NONE', export_morph=True, export_morph_normal=False, export_attributes=False)

axes = {n: to_gltf(d['axis']) for n, d in tool.nodes.items() if 'axis' in d}
info = dict(
    name=name, items=items if len(items) > 1 else None, triangles=triangles, total=sum(triangles.values()), axes=axes,
    points={k: dict(node=p['node'], at=to_gltf(Vector(p['at']) * S), forward=to_gltf(p['dir']), up=to_gltf(p['up'])) for k, p in tool.points.items()},
    clips=getattr(module, 'CLIPS', {}),
)
if hasattr(module, 'HOLD'):
    h = module.HOLD
    info['hold'] = dict(at=to_gltf(h['at']), pitch=h['turn'][0], yaw=h['turn'][1], roll=h['turn'][2])
with open(prefix + '.json', 'w') as f:
    json.dump(info, f, indent=1)
tick(f"{info['total']} triangles exported")
