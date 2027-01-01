"""The shared surfaces as Blender materials, looked up by name, and texture coordinates in metres."""
import json
import os
import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(HERE))
IMAGES = os.path.join(ROOT, '.audit', 'forge', 'surfaces')


def index():
    with open(os.path.join(HERE, 'surfaces', 'surfaces.json'), encoding='utf8') as f:
        return json.load(f)


def _image(name, kind, spec):
    owner = spec.get('shares', {}).get(kind, name)
    path = os.path.join(IMAGES, f'{owner}_{kind}.png')
    if not os.path.exists(path):
        return None
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = 'sRGB' if kind == 'base' else 'Non-Color'
    img.alpha_mode = 'CHANNEL_PACKED'                              # straight colour, as the engine reads it
    return img


def _macro(t):
    """Slow variation in world space, as the engine applies it, that hides the repeat of a tile."""
    path = os.path.join(IMAGES, 'macro_mask.png')
    if not os.path.exists(path):
        return None
    geo, tex, scale = t.nodes.new('ShaderNodeNewGeometry'), t.nodes.new('ShaderNodeTexImage'), t.nodes.new('ShaderNodeVectorMath')
    scale.operation, scale.inputs['Scale'].default_value = 'SCALE', 1 / index()['macro']['tile']
    tex.image = bpy.data.images.load(path, check_existing=True)
    tex.image.colorspace_settings.name = 'Non-Color'
    tex.projection, tex.projection_blend = 'BOX', 0.3
    t.links.new(geo.outputs['Position'], scale.inputs[0])
    t.links.new(scale.outputs[0], tex.inputs[0])
    sep = t.nodes.new('ShaderNodeSeparateColor')
    t.links.new(tex.outputs[0], sep.inputs[0])
    return sep


def material(name):
    """The surface `name` from surfaces.json. UVs are in metres. The exported GLB only carries the name, and in `surface` where it comes from."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    spec = index().get(name)
    if spec is None:
        raise KeyError(f'No surface named {name}. Known: ' + ', '.join(index()))
    m = bpy.data.materials.new(name)
    m.use_fake_user = True
    m['surface'] = name                                            # stays with a copy under another name, and pack.mjs asks it how large the picture is
    t = m.node_tree
    p = t.nodes['Principled BSDF']
    if 'plain' in spec:                                            # one colour, no images
        q = spec['plain']
        p.inputs['Base Color'].default_value = (*q['color'], 1)
        p.inputs['Roughness'].default_value, p.inputs['Metallic'].default_value = q['rough'], q['metal']
        if 'emission' in q:
            p.inputs['Emission Color'].default_value = (*q['emission'], 1)
            # A lamp may light its surroundings more than it dazzles.
            path, power = t.nodes.new('ShaderNodeLightPath'), t.nodes.new('ShaderNodeMapRange')
            power.inputs['To Min'].default_value, power.inputs['To Max'].default_value = q['strength'] * q.get('throw', 1), q['strength']
            t.links.new(path.outputs['Is Camera Ray'], power.inputs[0])
            t.links.new(power.outputs[0], p.inputs['Emission Strength'])
        return m
    uv, size = t.nodes.new('ShaderNodeUVMap'), t.nodes.new('ShaderNodeVectorMath')
    uv.uv_map = 'UVMap'
    size.operation = 'DIVIDE'
    size.inputs[1].default_value = (*spec.get('size', (spec['tile'],) * 2), 1)
    t.links.new(uv.outputs[0], size.inputs[0])

    def tex(kind):
        img = _image(name, kind, spec)
        if img is None:
            return None
        n = t.nodes.new('ShaderNodeTexImage')
        n.image = img
        t.links.new(size.outputs[0], n.inputs[0])
        return n
    base, normal, orm = tex('base'), tex('normal'), tex('orm')
    if base is None:
        raise FileNotFoundError(f'{name} has no images. Run: node tools/forge/surfaces/build.mjs {name} --png')
    colour = base.outputs[0]
    macro, strength = _macro(t), spec.get('macro', 0.08)
    gain = None
    if macro and strength:
        gain = t.nodes.new('ShaderNodeMapRange')
        gain.inputs['To Min'].default_value, gain.inputs['To Max'].default_value = 1 - strength * 1.6, 1 + strength
        t.links.new(macro.outputs[0], gain.inputs[0])
    sep = t.nodes.new('ShaderNodeSeparateColor')
    if orm:
        t.links.new(orm.outputs[0], sep.inputs[0])
    ao = t.nodes.new('ShaderNodeMapRange')                         # small cavities also darken direct light a little
    ao.inputs['To Min'].default_value = 0.35
    if orm:
        t.links.new(sep.outputs[0], ao.inputs[0])
    else:
        ao.inputs[0].default_value = 1
    marks, mark = t.nodes.new('ShaderNodeVertexColor'), t.nodes.new('ShaderNodeSeparateColor')
    marks.layer_name = 'Color'
    t.links.new(marks.outputs[0], mark.inputs[0])

    def calc(kind, operation, *values):
        n = t.nodes.new(kind)
        n.operation = operation
        for socket, value in zip(n.inputs, values):
            if hasattr(value, 'links'):
                t.links.new(value, socket)
            else:
                socket.default_value = value
        return n.outputs[0]

    def blend(kind, amount, a, b):
        n = t.nodes.new('ShaderNodeMix')
        n.data_type = kind
        slots = [q for q in n.inputs if q.enabled]
        t.links.new(amount, slots[0])
        for socket, value in zip(slots[1:], (a, b)):
            if hasattr(value, 'links'):
                t.links.new(value, socket)
            else:
                socket.default_value = value
        return next(q for q in n.outputs if q.enabled)
    if gain:
        colour = calc('ShaderNodeVectorMath', 'MULTIPLY', colour, gain.outputs[0])
    rough, metal = (sep.outputs[1], sep.outputs[2]) if orm else (0.7, 0.0)
    look = spec.get('look', {})
    if 'tint' in look:
        colour = calc('ShaderNodeVectorMath', 'MULTIPLY', colour, tuple(linear(look['tint'])))
    # Breaks the borders of wear and dirt, as in the engine.
    crumbs = calc('ShaderNodeMath', 'MULTIPLY_ADD', base.outputs[0], 0.6, calc('ShaderNodeMath', 'MULTIPLY', macro.outputs[1], 0.8) if macro else 0.4)
    if 'wear' in look:
        worn = calc('ShaderNodeMath', 'SUBTRACT', calc('ShaderNodeMath', 'MULTIPLY', mark.outputs[0], 1.6), calc('ShaderNodeMath', 'MULTIPLY', crumbs, 0.8))
        worn = calc('ShaderNodeMath', 'SMOOTH_MIN', calc('ShaderNodeMath', 'MULTIPLY', calc('ShaderNodeMath', 'MAXIMUM', calc('ShaderNodeMath', 'SUBTRACT', worn, 0.15), 0.0), 4.0), 1.0, 0.1)
        colour = blend('RGBA', worn, colour, (*linear(look['wear']['color']), 1))
        rough, metal = blend('FLOAT', worn, rough, look['wear']['roughness']), blend('FLOAT', worn, metal, look['wear']['metalness'])
    dirt = calc('ShaderNodeMath', 'SUBTRACT', calc('ShaderNodeMath', 'MULTIPLY', mark.outputs[1], 1.5), calc('ShaderNodeMath', 'MULTIPLY', crumbs, 0.6))
    dirt = calc('ShaderNodeMath', 'MINIMUM', calc('ShaderNodeMath', 'MAXIMUM', calc('ShaderNodeMath', 'DIVIDE', dirt, 0.7), 0.0), 1.0)
    shade = t.nodes.new('ShaderNodeRGB')
    shade.outputs[0].default_value = (*linear(look.get('dirt', {}).get('color', '#8a8172')), 1)
    colour = blend('RGBA', dirt, colour, calc('ShaderNodeVectorMath', 'MULTIPLY', colour, shade.outputs[0]))
    rough = blend('FLOAT', dirt, rough, 0.85)
    for value, socket in ((rough, 'Roughness'), (metal, 'Metallic')):
        t.links.new(value, p.inputs[socket])
    colour = calc('ShaderNodeVectorMath', 'MULTIPLY', colour, ao.outputs[0])
    t.links.new(colour, p.inputs['Base Color'])
    if normal:
        n = t.nodes.new('ShaderNodeNormalMap')
        n.uv_map = 'UVMap'
        t.links.new(normal.outputs[0], n.inputs['Color'])
        t.links.new(n.outputs[0], p.inputs['Normal'])
    if spec.get('alpha'):
        t.links.new(base.outputs[1], p.inputs['Alpha'])
    if spec.get('glass'):
        p.inputs['Transmission Weight'].default_value = spec['glass']
        p.inputs['IOR'].default_value = 1.5
    return m


def linear(colour):
    """A '#rrggbb' colour as three linear numbers."""
    return [((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in (int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5))]


def colours(me, default=(0, 0, 0, 1)):
    """Vertex colours hold marks: red is wear, green dirt, blue water and alpha the light that reaches a corner.
    Every mesh needs them, because a missing layer reads as black without light."""
    a = me.color_attributes.get('Color')
    if a is None:
        a = me.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER')
        a.data.foreach_set('color', np.tile(np.array(default, np.float32), len(a.data)))
    me.color_attributes.active_color = a
    return a


def mark(ob, see):
    """Adds marks by place: see(point, normal) in world space gives wear, dirt and water, 0 to 1. The stronger mark stays."""
    me, m = ob.data, ob.matrix_world
    layer, turn = colours(me), m.to_3x3().inverted_safe().transposed()
    for p in me.polygons:
        n = (turn @ p.normal).normalized()
        for li in p.loop_indices:
            old = layer.data[li].color
            new = see(m @ me.vertices[me.loops[li].vertex_index].co, n)
            layer.data[li].color = (*(max(a, min(1, b)) for a, b in zip(old, new)), old[3])
    return ob


def box_uv(ob, world=True, offset=(0, 0)):
    """UVs in metres from the side a face looks at. Walls keep their height as v, floors use x and y."""
    me = ob.data
    uv = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    mat = ob.matrix_world if world else None
    rot = mat.to_3x3().inverted_safe().transposed() if world else None
    for p in me.polygons:
        n = (rot @ p.normal).normalized() if world else p.normal
        up = Vector((0, 0, 1))
        if abs(n.z) > 0.72:
            u, v = Vector((1, 0, 0)), Vector((0, 1, 0))
        elif abs(n.x) > abs(n.y):
            u, v = Vector((0, 1 if n.x > 0 else -1, 0)), up
        else:
            u, v = Vector((-1 if n.y > 0 else 1, 0, 0)), up
        # Slide the axes into the face so that slopes keep their true length.
        u = (u - n * u.dot(n)).normalized()
        v = (v - n * v.dot(n)); v = (v - u * v.dot(u)).normalized()
        for li in p.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co
            c = mat @ c if world else c
            uv.data[li].uv = (c.dot(u) + offset[0], c.dot(v) + offset[1])
    return ob
