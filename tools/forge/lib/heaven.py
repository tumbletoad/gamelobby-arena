"""Daylight for Blender from the same description the engine uses, so that baked light and drawn sky agree.

An environment is the `Environment` of src/render/light/rig.ts as JSON. Only `sun` and `sky` matter here.
The sky is computed with the formulas of src/render/light/sky.ts. Change both together."""
import json
import math
import os
import bpy
import numpy as np
from mathutils import Vector
from .surface import linear

F = np.float32
EARTH, AIR = 6371.0, 6471.0
PRESETS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'light', 'presets.json')


def read(source):
    """A dict, a JSON file or the name of a preset in tools/forge/light/presets.json."""
    if isinstance(source, dict):
        return source
    if os.path.exists(source):
        with open(source, encoding='utf8') as f:
            return json.load(f)
    with open(PRESETS, encoding='utf8') as f:
        presets = json.load(f)
    if source not in presets:
        raise KeyError(f'No environment {source}. Give a JSON file or one of: ' + ', '.join(presets))
    return presets[source]


def colour(value):
    return np.array(linear(value) if isinstance(value, str) else value, np.float64)


def towards_sun(environment):
    """Points at the sun, in Blender axes. Azimuth 0 is the engine's -Z, which is Blender's +Y. 90 is +X in both."""
    a, e = math.radians(environment['sun']['azimuth']), math.radians(environment['sun']['elevation'])
    return Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))


# The noise of src/render/tsl.ts

def _hash(x, y, z):
    qx, qy, qz = (np.modf(v * 0.1031)[0] for v in (x, y, z))
    qx, qy, qz = (np.where(q < 0, q + 1, q) for q in (qx, qy, qz))
    d = qx * (qz + 31.32) + qy * (qy + 31.32) + qz * (qx + 31.32)
    v = (qx + d + qy + d) * (qz + d)
    return v - np.floor(v)


def _noise(x, y, z):
    cx, cy, cz = np.floor(x), np.floor(y), np.floor(z)
    wx, wy, wz = ((f := v - c) * f * (3 - 2 * f) for v, c in ((x, cx), (y, cy), (z, cz)))
    out = 0
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1):
                w = (wx if i else 1 - wx) * (wy if j else 1 - wy) * (wz if k else 1 - wz)
                out = out + w * _hash(cx + i, cy + j, cz + k)
    return out


def _fractal(x, y, z, octaves, gain=0.5):
    total, weight, out = 0.0, 1.0, 0
    for i in range(octaves):
        s = 2.03 ** i
        out = out + _noise(x * s + i * 17.3, y * s + i * 17.3, z * s + i * 17.3) * weight
        total += weight
        weight *= gain
    return out / total


def _step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _air(d, sun, haze):
    """One scattering event through a round atmosphere, with an estimate for the rest."""
    rayleigh, ozone = np.array([5.802e-3, 13.558e-3, 33.1e-3]), np.array([0.65e-3, 1.881e-3, 0.085e-3])
    mie = haze * 3.996e-3
    origin = np.array([0, EARTH + 0.2, 0])

    def leave(p, w):
        b = (p * w).sum(-1)
        return np.sqrt(np.maximum(b * b - ((p * p).sum(-1) - AIR * AIR), 0)) - b

    def densities(p):
        h = np.linalg.norm(p, axis=-1) - EARTH
        return np.stack([np.exp(-h / 8), np.exp(-h / 1.2), np.maximum(1 - np.abs(h - 25) / 15, 0)], -1)

    def fade(q):
        return rayleigh * q[..., 0:1] + mie * 1.11 * q[..., 1:2] + ozone * q[..., 2:3]
    reach = leave(np.broadcast_to(origin, d.shape), d)
    cosine = (d * sun).sum(-1)
    g = 0.8
    phase_r = (cosine ** 2 + 1) * 3 / (16 * math.pi)
    phase_m = (1 - g * g) * 3 / (8 * math.pi * (2 + g * g)) * (cosine ** 2 + 1) / (1 + g * g - 2 * g * cosine) ** 1.5
    light, more, depth, before = np.zeros(d.shape), np.zeros(d.shape), np.zeros(d.shape), 0.0
    for i in range(32):
        after = ((i + 1) / 32) ** 2 * reach
        length = after - before
        p = origin + d * (before + length * 0.5)[..., None]
        before = after
        here = densities(p)
        lost = fade(here) * length[..., None]
        through = np.exp(-(depth + lost * 0.5))
        depth = depth + lost
        far = leave(p, sun)
        shade = sum(fade(densities(p + sun * (far * (j + 0.5) / 8)[..., None])) for j in range(8)) * (far / 8)[..., None]
        arrives = np.exp(-shade) * through * length[..., None]
        light += arrives * (rayleigh * here[..., 0:1] * phase_r[..., None] + mie * here[..., 1:2] * phase_m[..., None])
        more += through * length[..., None] * (rayleigh * here[..., 0:1] + mie * here[..., 1:2]) * np.exp(-shade * 0.25)
    return (light + more * 0.022 * _step(-0.1, 0.35, sun[1])) * 20


def paint(environment, width=1024):
    """The sky without the disc of the sun, as an equirect picture for Blender: rows from the bottom up, linear RGB."""
    look = dict(brightness=1, haze=1.5, clouds=0, streaks=0, cloudColor='#c8d0d4', ground='#4a4a46')
    look.update(environment.get('sky', {}))
    height = width // 2
    lon = ((np.arange(width) + 0.5) / width - 0.5) * 2 * math.pi
    polar = math.pi * (1 - (np.arange(height) + 0.5) / height)
    d = np.stack([np.cos(lon)[None] * np.sin(polar)[:, None], np.repeat(np.cos(polar)[:, None], width, 1), np.sin(lon)[None] * np.sin(polar)[:, None]], -1)
    s = towards_sun(environment)
    sun = np.array([s.x, s.z, -s.y])
    up = d.copy()
    up[..., 1] = np.maximum(up[..., 1], 0.004)
    up /= np.linalg.norm(up, axis=-1, keepdims=True)
    y = up[..., 1]
    clear = _air(up, sun, look['haze']) * look['brightness']
    sx, sz = up[..., 0] / (y + 0.12), up[..., 2] / (y + 0.12)
    towards = np.maximum((up * sun).sum(-1), 0)
    if look['streaks']:
        w = _fractal(sx * 0.7, sz * 0.7, np.full_like(sx, 3), 3) * 1.6
        streaks = _step(0.5, 0.86, _fractal(sx * 0.55 + w, sz * 2.6 + w, np.full_like(sx, 7), 5)) * look['streaks'] * _step(0.02, 0.3, y)
        low = np.stack([up[..., 0], np.full_like(y, 0.25), up[..., 2]], -1)
        low /= np.linalg.norm(low, axis=-1, keepdims=True)
        lit = _air(low, sun, look['haze']) * look['brightness'] * 1.5 + np.array([1, 0.82, 0.62]) * (towards ** 6)[..., None] * look['brightness'] * 0.6
        clear = clear + (lit - clear) * (streaks * 0.55)[..., None]
    thickness = _fractal(sx * 0.9, sz * 0.9, np.full_like(sx, 1), 6, 0.55) * 0.6 + _fractal(sx * 0.28, sz * 0.28, np.full_like(sx, 5), 3) * 0.4
    cover = _step(0.72 - 0.75 * look['clouds'], 0.92 - 0.75 * look['clouds'], thickness)
    glow = towards ** 8 * 0.9 + towards ** 48 * 1.1
    shade = (y * 0.75 + 0.55) * (1 - 1.5 * (thickness - 0.5)) + glow * np.maximum(1.25 - 1.2 * thickness, 0.2)
    deck = colour(look['cloudColor']) * shade[..., None]
    above = clear + (deck - clear) * (cover * (_step(0, 0.08, y) * 0.15 + 0.85))[..., None]
    ground = colour(look['ground'])
    return (ground + (above - ground) * _step(-0.03, 0.004, d[..., 1])[..., None]).astype(F)


def light(environment, sun=True, bounce_only=False):
    """Sets the world and the sun lamp. bounce_only leaves the sun out where a surface is lit first hand, so that a bake
    holds only its bounced light. Returns the lamp."""
    environment = read(environment)
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new('world')
    scene.world = world
    picture = paint(environment)
    h, w, _ = picture.shape
    old = bpy.data.images.get('sky')
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new('sky', w, h, float_buffer=True, is_data=True)
    img.pixels.foreach_set(np.dstack([picture, np.ones((h, w), F)]).ravel())
    img.pack()
    t = world.node_tree
    t.nodes.clear()
    out, bg, tex = t.nodes.new('ShaderNodeOutputWorld'), t.nodes.new('ShaderNodeBackground'), t.nodes.new('ShaderNodeTexEnvironment')
    tex.image = img
    t.links.new(tex.outputs[0], bg.inputs['Color'])
    t.links.new(bg.outputs[0], out.inputs[0])
    world.cycles.sampling_method, world.cycles.sample_map_resolution = 'MANUAL', 1024
    old = bpy.data.objects.get('sun')
    if old:
        bpy.data.objects.remove(old)
    if not sun:
        return None
    look = environment['sun']
    lamp = bpy.data.lights.new('sun', 'SUN')
    lamp.energy, lamp.color = look['power'], [max(c, 0) for c in colour(look['color'])]
    lamp.angle = math.radians(0.53 * look.get('softness', 1) ** 2)
    ob = bpy.data.objects.new('sun', lamp)
    ob.rotation_euler = towards_sun(environment).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(ob)
    if bounce_only:
        n = lamp.node_tree
        if n is None:
            lamp.use_nodes = True
            n = lamp.node_tree
        em = next(q for q in n.nodes if q.type == 'EMISSION')
        path, later = n.nodes.new('ShaderNodeLightPath'), n.nodes.new('ShaderNodeMath')
        later.operation, later.inputs[1].default_value = 'GREATER_THAN', 1.5
        n.links.new(path.outputs['Ray Depth'], later.inputs[0])
        n.links.new(later.outputs[0], em.inputs['Strength'])
    return ob
