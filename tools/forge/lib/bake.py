"""Bakes a dense model onto a light one: base colour, normal, ORM and curvature."""
import math
import os
import bpy
import numpy as np
from . import image, scene


def prepare_low(ob, angle=35):
    """Smooth shading with hard edges only where the UV islands split, which is what a clean normal bake needs."""
    me = ob.data
    me.shade_smooth()
    uv = me.uv_layers.active
    if uv is None:
        raise ValueError(ob.name + ' has no UV map')
    loops = {}
    for p in me.polygons:
        for a, li in enumerate(p.loop_indices):
            lj = p.loop_indices[(a + 1) % p.loop_total]
            va, vb = me.loops[li].vertex_index, me.loops[lj].vertex_index
            ua, ub = tuple(round(c, 5) for c in uv.data[li].uv), tuple(round(c, 5) for c in uv.data[lj].uv)
            key = (va, vb) if va < vb else (vb, va)
            loops.setdefault(key, []).append((ua, ub) if va < vb else (ub, ua))
    seams = {k for k, v in loops.items() if len(v) != 2 or v[0] != v[1]}
    for e in me.edges:
        if tuple(sorted(e.vertices)) in seams:
            e.use_edge_sharp = True
    return ob


def unwrap(ob, angle=66, margin=0.004, name='UVMap'):
    """Automatic unwrap for a low-poly part. Hand-made seams give better results on hero parts."""
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name=name)
    scene.select([ob])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def _principled(mat):
    for n in mat.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            return n
    raise ValueError(f'{mat.name}: the baker reads one Principled BSDF per material')


class _Emit:
    """Shows one quantity of the materials as emission while it is baked, then restores them."""

    def __init__(self, objects, what, bevel=0.01):
        self.mats = {s.material for o in objects for s in o.material_slots if s.material}
        self.what, self.bevel, self.undo = what, bevel, []

    def _feed(self, tree, socket, target):
        if socket.links:
            tree.links.new(socket.links[0].from_socket, target)
        else:
            v = socket.default_value
            target.default_value = v if not hasattr(target.default_value, '__len__') or hasattr(v, '__len__') else (v, v, v, 1)

    def __enter__(self):
        for m in self.mats:
            t = m.node_tree
            out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)
            old = out.inputs['Surface'].links[0].from_socket if out.inputs['Surface'].links else None
            made = [t.nodes.new('ShaderNodeEmission')]
            em = made[0]
            if self.what == 'base':
                self._feed(t, _principled(m).inputs['Base Color'], em.inputs['Color'])
            elif self.what == 'orm':
                p = _principled(m)
                mix = t.nodes.new('ShaderNodeCombineColor'); made.append(mix)
                mix.inputs[0].default_value = 1
                self._feed(t, p.inputs['Roughness'], mix.inputs[1])
                self._feed(t, p.inputs['Metallic'], mix.inputs[2])
                t.links.new(mix.outputs[0], em.inputs['Color'])
            elif self.what == 'curvature':
                # Convex edges above 0.5, cavities below, measured over `bevel` metres.
                geo, bev = t.nodes.new('ShaderNodeNewGeometry'), t.nodes.new('ShaderNodeBevel')
                ao_in, ao_out = t.nodes.new('ShaderNodeAmbientOcclusion'), t.nodes.new('ShaderNodeAmbientOcclusion')
                made += [geo, bev, ao_in, ao_out]
                bev.inputs['Radius'].default_value = self.bevel
                for a, inside in ((ao_in, True), (ao_out, False)):
                    a.inside, a.only_local = inside, True
                    a.inputs['Distance'].default_value = self.bevel
                    a.samples = 8
                sub = t.nodes.new('ShaderNodeMath'); sub.operation = 'SUBTRACT'
                fit = t.nodes.new('ShaderNodeMath'); fit.operation = 'MULTIPLY_ADD'
                fit.inputs[1].default_value, fit.inputs[2].default_value = 0.5, 0.5
                made += [sub, fit]
                t.links.new(ao_out.outputs['AO'], sub.inputs[0])
                t.links.new(ao_in.outputs['AO'], sub.inputs[1])
                t.links.new(sub.outputs[0], fit.inputs[0])
                t.links.new(fit.outputs[0], em.inputs['Color'])
            elif self.what == 'id':
                c = np.random.default_rng(abs(hash(m.name)) % 2**32).random(3)
                em.inputs['Color'].default_value = (*c, 1)
            t.links.new(em.outputs[0], out.inputs['Surface'])
            self.undo.append((t, out, old, made))
        return self

    def __exit__(self, *_):
        for t, out, old, made in self.undo:
            for n in made:
                t.nodes.remove(n)
            if old:
                t.links.new(old, out.inputs['Surface'])


def _target(objects, img):
    """Gives every material of the receiving objects an active image node. Returns the undo list."""
    made = []
    for ob in objects:
        if not ob.material_slots:
            ob.data.materials.append(bpy.data.materials.new(ob.name + '_bake'))
        for slot in ob.material_slots:
            if slot.material is None:
                slot.material = bpy.data.materials.new(ob.name + '_bake')
            t = slot.material.node_tree
            n = t.nodes.new('ShaderNodeTexImage')
            n.image = img
            t.nodes.active = n
            made.append((t, n))
    return made


def _new_image(name, size, fill):
    img = bpy.data.images.new(name, size[0], size[1], alpha=True, float_buffer=True, is_data=True)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.tile(np.array(fill, np.float32), size[0] * size[1]))
    return img


def high_to_low(pairs, out, size=2048, cage=0.02, ray=0.0, samples=32, ao_samples=256, ao_distance=0.4,
                margin=16, curvature=False, together=False, maps=('base', 'normal', 'orm')):
    """Bakes dense meshes onto light ones that share one UV sheet.

    pairs     [(high, low), ...]. high is an object or a list of objects. A single pair may be given as a tuple.
              Every low has an active UV map. All lows of the call share the sheet, so their islands may not overlap.
    out       path prefix. Writes <out>_base.png (sRGB), <out>_normal.png (16 bit, OpenGL +Y),
              <out>_orm.png (occlusion, roughness, metalness) and <out>_curvature.png when asked.
    size      pixels, a number or (width, height)
    cage      metres that the rays start outside the low surface. ray limits their length, 0 means twice the cage.
    together  True lets neighbouring pairs cast occlusion on each other. Off, each pair is baked alone.
    Colour, roughness and metalness come from the Principled BSDF of the high materials.
    Returns a dict of paths."""
    if isinstance(pairs, tuple):
        pairs = [pairs]
    pairs = [(list(h) if isinstance(h, (list, tuple)) else [h], l) for h, l in pairs]
    size = (size, size) if isinstance(size, int) else tuple(size)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    scene.gpu()
    if s.world is None:
        s.world = bpy.data.worlds.new('world')
    s.world.light_settings.distance = ao_distance
    s.cycles.use_adaptive_sampling = False
    s.cycles.use_denoising = False
    lows = [l for _, l in pairs]
    highs = [h for hs, _ in pairs for h in hs]
    for l in lows:
        if not l.data.uv_layers:
            raise ValueError(l.name + ' has no UV map. Call bake.unwrap first or lay it out yourself.')
        l.data.uv_layers.active.active_render = True
    for h in highs:
        for slot in h.material_slots:
            if slot.material:
                _principled(slot.material)
    hidden = {o: o.hide_render for o in s.objects}

    def run(kind, what, fill, count, **options):
        img = _new_image('bake_' + what, size, fill)
        nodes = _target(lows, img)
        s.cycles.samples = count
        for hs, low in pairs:
            for o in hidden:
                if o.type in {'MESH', 'CURVE', 'FONT', 'SURFACE', 'META'}:
                    o.hide_render = not (o in hs or o is low or (together and o in highs))
            for o in (*hs, low):
                o.hide_set(False)
            scene.select([*hs, low], low)
            bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=cage,
                                max_ray_distance=ray or cage * 2, margin=0, use_clear=False, target='IMAGE_TEXTURES',
                                **options)
        px = image.from_blender(img)
        for t, n in nodes:
            t.nodes.remove(n)
        bpy.data.images.remove(img)
        return px

    done = {}
    try:
        cover = None
        if 'base' in maps or 'orm' in maps or curvature:
            with _Emit(highs, 'base'):
                base = run('EMIT', 'base', (0, 0, 0, 0), samples)
            cover = base[..., 3]
            if 'base' in maps:
                px = image.dilate(base[..., :3], cover, margin)
                done['base'] = image.write(out + '_base.png', image.to_srgb(px))
        if 'normal' in maps:
            n = run('NORMAL', 'normal', (0.5, 0.5, 1, 0), samples, normal_space='TANGENT')
            px = image.dilate(n[..., :3], n[..., 3], margin)
            v = px * 2 - 1
            v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
            done['normal'] = image.write(out + '_normal.png', v * 0.5 + 0.5, bits=16)
        if 'orm' in maps:
            with _Emit(highs, 'orm'):
                orm = run('EMIT', 'orm', (1, 1, 0, 0), samples)
            ao = run('AO', 'ao', (1, 1, 1, 0), ao_samples)
            orm[..., 0] = ao[..., 0]
            done['orm'] = image.write(out + '_orm.png', image.dilate(orm[..., :3], cover, margin))
        if curvature:
            with _Emit(highs, 'curvature', bevel=curvature if isinstance(curvature, float) else 0.01):
                c = run('EMIT', 'curvature', (0.5, 0.5, 0.5, 0), ao_samples)
            done['curvature'] = image.write(out + '_curvature.png', image.dilate(c[..., :1], cover, margin))
    finally:
        for o, h in hidden.items():
            o.hide_render = h
    return done


def material(name, prefix, tile=None):
    """A glTF-ready material from <prefix>_base.png, _normal.png and _orm.png. Missing maps are skipped."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    t = m.node_tree
    t.nodes.clear()
    out, p = t.nodes.new('ShaderNodeOutputMaterial'), t.nodes.new('ShaderNodeBsdfPrincipled')
    t.links.new(p.outputs[0], out.inputs[0])

    def tex(kind, data):
        path = f'{prefix}_{kind}.png'
        if not os.path.exists(path):
            return None
        n = t.nodes.new('ShaderNodeTexImage')
        n.image = bpy.data.images.load(os.path.abspath(path), check_existing=True)
        n.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
        return n
    base, normal, orm = tex('base', False), tex('normal', True), tex('orm', True)
    if base:
        t.links.new(base.outputs['Color'], p.inputs['Base Color'])
    if normal:
        n = t.nodes.new('ShaderNodeNormalMap')
        t.links.new(normal.outputs['Color'], n.inputs['Color'])
        t.links.new(n.outputs[0], p.inputs['Normal'])
    if orm:
        sep = t.nodes.new('ShaderNodeSeparateColor')
        t.links.new(orm.outputs['Color'], sep.inputs[0])
        t.links.new(sep.outputs[1], p.inputs['Roughness'])
        t.links.new(sep.outputs[2], p.inputs['Metallic'])
        g = bpy.data.node_groups.get('glTF Material Output')
        if g is None:
            g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
            g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        gn = t.nodes.new('ShaderNodeGroup')
        gn.node_tree = g
        t.links.new(sep.outputs[0], gn.inputs[0])
    return m
