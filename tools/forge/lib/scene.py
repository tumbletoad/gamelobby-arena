"""Scene setup, light presets and test renders."""
import math
import os
import bpy
import numpy as np
from mathutils import Vector


def reset():
    """An empty metric scene, Cycles on the GPU."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = 'METRIC'
    s.render.engine = 'CYCLES'
    gpu()
    s.world = bpy.data.worlds.new('world')
    s.view_settings.view_transform = 'AgX'
    return s


def gpu():
    if os.environ.get('ARENA_CARD') == 'none':
        bpy.context.scene.cycles.device = 'CPU'
        return 'CPU'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'METAL', 'HIP'):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        found = [d for d in prefs.devices if d.type == kind]
        for d in prefs.devices:
            d.use = d.type == kind
        if found:
            bpy.context.scene.cycles.device = 'GPU'
            return kind
    bpy.context.scene.cycles.device = 'CPU'
    return 'CPU'


# The two skies of the game. Direction points from the ground to the sun, in Blender axes (Z up).
# strength is the irradiance of the sun on a plane that faces it. The sky is scaled by `sky`.
SKIES = {
    'sluice': dict(kind='overcast', azimuth=215, elevation=38, sun_color=(1.0, 0.95, 0.88), strength=1.1, angle=6.0,
                   zenith=(0.62, 0.70, 0.76), horizon=(0.50, 0.55, 0.57), ground=(0.10, 0.11, 0.11), sky=1.0),
    'heliostat': dict(kind='clear', azimuth=232, elevation=24, sun_color=(1.0, 0.80, 0.58), strength=5.2, angle=0.55,
                      sky=0.55, dust=1.6),
    'studio': dict(kind='overcast', azimuth=215, elevation=42, sun_color=(1.0, 0.96, 0.9), strength=3.2, angle=1.0,
                   zenith=(0.75, 0.82, 0.92), horizon=(0.72, 0.74, 0.76), ground=(0.22, 0.21, 0.20), sky=0.75),
}


def sun_direction(preset):
    p = SKIES[preset]
    a, e = math.radians(p['azimuth']), math.radians(p['elevation'])
    return Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))


def sky(preset, sun=True):
    """World light plus one sun lamp named 'sun'. Returns the preset with the direction in both axis systems."""
    p = SKIES[preset]
    w = bpy.context.scene.world or bpy.data.worlds.new('world')
    bpy.context.scene.world = w
    t = w.node_tree
    t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputWorld')
    bg = t.nodes.new('ShaderNodeBackground')
    t.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs['Strength'].default_value = p['sky']
    if p['kind'] == 'clear':
        tex = t.nodes.new('ShaderNodeTexSky')
        tex.sky_type = 'MULTIPLE_SCATTERING'
        tex.sun_disc = False
        tex.sun_elevation = math.radians(p['elevation'])
        tex.sun_rotation = math.radians(p['azimuth'])
        tex.altitude = 1600
        tex.aerosol_density = p.get('dust', 1.0)
        gain = t.nodes.new('ShaderNodeVectorMath')
        gain.operation = 'SCALE'
        gain.inputs['Scale'].default_value = 0.12
        t.links.new(tex.outputs[0], gain.inputs[0])
        t.links.new(gain.outputs[0], bg.inputs['Color'])
    else:
        # An overcast sky is three times brighter overhead than at the horizon.
        geo = t.nodes.new('ShaderNodeTexCoord')
        sep = t.nodes.new('ShaderNodeSeparateXYZ')
        t.links.new(geo.outputs['Generated'], sep.inputs[0])
        ramp = t.nodes.new('ShaderNodeValToRGB')
        span = t.nodes.new('ShaderNodeMapRange')
        span.inputs['From Min'].default_value = -1
        t.links.new(sep.outputs['Z'], span.inputs['Value'])
        t.links.new(span.outputs[0], ramp.inputs[0])
        e = ramp.color_ramp.elements
        e[0].position, e[0].color = 0.0, (*p['ground'], 1)
        e[1].position, e[1].color = 1.0, (*[c * 1.35 for c in p['zenith']], 1)
        mid = e.new(0.485); mid.color = (*p['ground'], 1)
        hor = e.new(0.515); hor.color = (*p['horizon'], 1)
        t.links.new(ramp.outputs[0], bg.inputs['Color'])
    d = sun_direction(preset)
    if sun:
        old = bpy.data.objects.get('sun')
        if old:
            bpy.data.objects.remove(old)
        lamp = bpy.data.lights.new('sun', 'SUN')
        lamp.energy, lamp.color, lamp.angle = p['strength'], p['sun_color'], math.radians(p['angle'])
        ob = bpy.data.objects.new('sun', lamp)
        ob.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        bpy.context.scene.collection.objects.link(ob)
    return dict(p, direction=tuple(d), direction_yup=(d.x, d.z, -d.y))


def camera(position, target, fov=60, name='camera'):
    """Blender axes. fov is horizontal, in degrees."""
    cam = bpy.data.cameras.new(name)
    cam.angle = math.radians(fov)
    cam.clip_start, cam.clip_end = 0.02, 2000
    ob = bpy.data.objects.new(name, cam)
    ob.location = position
    ob.rotation_euler = (Vector(target) - Vector(position)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.scene.camera = ob
    return ob


def render(path, size=(1920, 1080), samples=128, exposure=0.0, look='None', transparent=False):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.render.resolution_x, s.render.resolution_y = size
    s.render.resolution_percentage = 100
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.02
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.cycles.denoising_use_gpu = True
    s.cycles.max_bounces = 8
    s.cycles.sample_clamp_indirect = 8
    s.render.film_transparent = transparent
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = look
    s.view_settings.exposure = exposure
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    s.render.filepath = os.path.abspath(path)
    s.render.image_settings.file_format = 'JPEG' if path.endswith('.jpg') else 'PNG'
    s.render.image_settings.quality = 92
    bpy.ops.render.render(write_still=True)
    return path


def link(ob, collection=None):
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def select(objects, active=None):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or (objects[0] if objects else None)
