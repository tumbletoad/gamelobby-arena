"""Bakes a finished scene.
node tools/forge/blender.mjs --minutes 45 tools/forge/light/bake.py <scene.blend|scene.glb> <folder> <environment> [options]
  --preview            a tenth of the rays, half the texels
  --density 16         texels per metre
  --samples 768        rays per texel
  --spacing 1.5        metres between probes
  --bounds x0,y0,z0,x1,y1,z1   where players can be, in Blender axes
  --sun-mask           also writes the share of the sun
  --cubes 256          also bakes reflection cubes at the spots
In a GLB, materials named after surfaces get those surfaces. Nodes named spot* with a scale become reflection spots."""
import sys
import bpy
from lib import light, scene, surface

args = sys.argv[sys.argv.index('--') + 1:]
options = {}
for name, kind in (('density', float), ('samples', int), ('spacing', float), ('bounds', str), ('cubes', int)):
    if '--' + name in args:
        i = args.index('--' + name)
        options[name] = kind(args[i + 1])
        del args[i:i + 2]
for name in ('preview', 'sun-mask'):
    if '--' + name in args:
        args.remove('--' + name)
        options[name.replace('-', '_')] = True
if 'bounds' in options:
    v = [float(c) for c in options['bounds'].split(',')]
    options['bounds'] = (v[:3], v[3:])
source, out, environment = args
if source.endswith('.blend'):
    bpy.ops.wm.open_mainfile(filepath=source)
    scene.gpu()
else:
    scene.reset()
    bpy.ops.import_scene.gltf(filepath=source)
    known = surface.index()
    done = set()
    for ob in list(bpy.context.scene.objects):
        if ob.type == 'EMPTY' and ob.name.startswith('spot'):
            half = [s / 2 for s in ob.matrix_world.to_scale()]
            at = ob.matrix_world.translation
            ob['spot'] = [*(a - h for a, h in zip(at, half)), *(a + h for a, h in zip(at, half))]
        if ob.type != 'MESH' or ob.data in done:
            continue
        done.add(ob.data)
        me = ob.data
        names = [m.name.split('.')[0] if m else '' for m in me.materials]
        uv = me.uv_layers[0] if me.uv_layers else None
        if uv:                                                          # repeats back to metres
            uv.name = 'UVMap'
            for p in me.polygons:
                spec = known.get(names[p.material_index]) if names else None
                w, h = (spec.get('size', (spec.get('tile', 1),) * 2) if spec else (1, 1))
                for li in p.loop_indices:
                    u, v = uv.data[li].uv
                    uv.data[li].uv = (u * w, v * h)
        for i, n in enumerate(names):
            if n in known:
                me.materials[i].name = 'imported'
                me.materials[i] = surface.material(n)
        surface.colours(me)
light.bake(out, environment, **options)
