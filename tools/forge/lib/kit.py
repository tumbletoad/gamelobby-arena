"""The parts of the kit, by name, for scenes that are built in Blender.

    from lib import kit
    kit.place('girder_4m', (0, 0, 4))
    kit.place('railing_2m', (1, 2, 4), turn=90)

Copies share one mesh. assets/kit/kit.json lists all names with their size."""
import importlib
import math
import os
import sys
import bpy
from . import mesh

FAMILIES = ('structure', 'access', 'pipes', 'machines', 'fittings', 'trims')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'kit'))


def parts():
    """{name: (family, function)}"""
    return {name: (family, make) for family in FAMILIES for name, make in importlib.import_module(family).PARTS.items()}


def make(name, lod=0):
    """The mesh of a part, built once per scene."""
    key = name + ('_lod%d' % lod if lod else '')
    me = bpy.data.meshes.get(key)
    if me is None:
        found = parts().get(name)
        if found is None:
            raise KeyError(f'No part named {name}. Known: ' + ', '.join(parts()))
        p = mesh.Part(key, lod)
        found[1](p)
        ob = p.object()
        me = ob.data
        bpy.data.objects.remove(ob)
        me.name = key
        me.use_fake_user = True
    return me


def place(name, at=(0, 0, 0), turn=0, scale=1, tilt=0, lod=0, collection=None):
    """Adds a part. turn is counter-clockwise in degrees seen from above, tilt is around its own X axis.
    The object remembers its part, so the exporter can write instances."""
    ob = bpy.data.objects.new(name, make(name, lod))
    ob.location = at
    ob.rotation_euler = (math.radians(tilt), 0, math.radians(turn))
    ob.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    ob['part'] = name
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob
