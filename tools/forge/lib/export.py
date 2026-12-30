"""glTF export with Arena's conventions: metres, Y up, facing -Z (Blender +Y), meshopt compression."""
import os
import subprocess
import tempfile
import bpy
from . import scene

PACK = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'pack.mjs')


def pack(*args):
    """Runs tools/forge/pack.mjs."""
    done = subprocess.run(['node', PACK, *map(str, args)], capture_output=True, text=True,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    print(done.stdout.strip())
    if done.returncode:
        raise RuntimeError('pack.mjs: ' + done.stderr.strip())


def glb(objects, path, textures='embed', tangents=False, animations=False, extras=True, colors=True, max_size=0, instance=False, grid=0):
    """Writes objects (with their children) to a compressed GLB.

    textures   'embed' turns the images of the materials into KTX2 inside the file.
               'none' keeps only material names, for parts that use the shared surfaces in assets/surfaces.
    tangents   True for meshes with a baked normal map.
    max_size   limits embedded textures to this many pixels.
    instance   True stores repeated meshes under one parent once, with a list of places (EXT_mesh_gpu_instancing).
    grid       steps per metre that points are rounded to, 8192 unless given. A still world looks the same with 2048.
    Modifiers are applied. Custom properties become extras."""
    objects = list(objects)
    todo = list(objects)
    everything = []
    while todo:
        o = todo.pop()
        if o not in everything:
            everything.append(o)
            todo += o.children
    scene.select(everything)
    with tempfile.TemporaryDirectory() as tmp:
        raw = os.path.join(tmp, 'raw.glb')
        bpy.ops.export_scene.gltf(
            filepath=raw, export_format='GLB', use_selection=True, export_apply=not animations, export_yup=True,
            export_tangents=tangents, export_animations=animations, export_extras=extras, export_skins=True,
            export_materials='EXPORT', export_image_format='AUTO' if textures == 'embed' else 'NONE',
            export_vertex_color='ACTIVE' if colors else 'NONE', export_active_vertex_color_when_no_material=True,
            export_lights=False, export_cameras=False, export_morph=True)
        pack('glb', raw, path, '--textures', textures, *(['--max-size', max_size] if max_size else []), *(['--instance'] if instance else []), *(['--grid', grid] if grid else []))
    return path
